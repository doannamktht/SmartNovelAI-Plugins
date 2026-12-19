#!/usr/bin/env node
/**
 * Real Batch Converter for MIT-licensed vBook repository (qsang2025/Qsang_vbook).
 *  - Downloads each unencrypted MIT Vietnamese novel plugin.zip
 *  - Extracts plugin.json + src/*.js in pure Node.js (zlib.inflateRawSync)
 *  - Detects unsupported vBook APIs (Engine.newBrowser, WebSocket, localDatabase)
 *  - Converts compatible plugins via vbook-converter.mjs -> generated/mit-converted/
 *  - Audits every converted plugin with security-gate.mjs
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { convertVbookDirToNekoriV3 } from "./vbook-converter.mjs";
import { auditPluginFile } from "./security-gate.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const AUDIT_PATH = path.join(ROOT, "reports", "v22_deep_audit.json");
const TMP_DIR = path.join(ROOT, "upstream", "qsang-mit-raw");
const OUT_DIR = path.join(ROOT, "generated", "mit-converted");
const CONV_REPORT = path.join(ROOT, "reports", "qsang_mit_conversion_report.json");
fs.mkdirSync(TMP_DIR, { recursive: true });
fs.mkdirSync(OUT_DIR, { recursive: true });

// Minimal pure-Node ZIP extractor (handles store=0 & deflate=8)
function extractZip(buf, destDir) {
  let offset = 0;
  while (offset + 30 <= buf.length) {
    if (buf.readUInt32LE(offset) !== 0x04034b50) break;
    const method = buf.readUInt16LE(offset + 8);
    const compSize = buf.readUInt32LE(offset + 18);
    const nameLen = buf.readUInt16LE(offset + 26);
    const extraLen = buf.readUInt16LE(offset + 28);
    const name = buf.toString("utf8", offset + 30, offset + 30 + nameLen);
    const dataStart = offset + 30 + nameLen + extraLen;
    const compData = buf.subarray(dataStart, dataStart + compSize);
    offset = dataStart + compSize;

    if (name.endsWith("/") || name.includes("..")) continue;
    const outPath = path.join(destDir, name);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    if (method === 0) {
      fs.writeFileSync(outPath, compData);
    } else if (method === 8) {
      fs.writeFileSync(outPath, zlib.inflateRawSync(compData));
    }
  }
}

async function main() {
  const audit = JSON.parse(fs.readFileSync(AUDIT_PATH, "utf8"));
  const items = audit.qsang?.sampleViNovels || [];
  const existing = fs.existsSync(path.join(ROOT, "plugins.json"))
    ? JSON.parse(fs.readFileSync(path.join(ROOT, "plugins.json"), "utf8"))
    : [];
  const existingHosts = new Set(existing.map((p) => { try { return new URL(p.baseUrl).hostname.replace(/^www\./i, "").toLowerCase(); } catch { return ""; } }));

  console.log(`Batch-converting ${items.length} MIT VI novel plugins from qsang2025/Qsang_vbook...`);
  const manifest = [];
  const report = [];

  for (const item of items) {
    const host = (() => { try { return new URL(item.source).hostname.replace(/^www\./i, "").toLowerCase(); } catch { return ""; } })();
    if (!host || existingHosts.has(host)) {
      report.push({ name: item.name, source: item.source, status: "SKIP_ALREADY_STABLE" });
      continue;
    }
    if (item.encrypt) {
      report.push({ name: item.name, source: item.source, status: "BLOCKED_ENCRYPTED" });
      continue;
    }
    try {
      const r = await fetch(item.path, { headers: { "User-Agent": "SmartNovelAI-Converter/1.0" } });
      if (!r.ok) {
        report.push({ name: item.name, source: item.source, status: "DOWNLOAD_FAIL", reason: `HTTP ${r.status}` });
        continue;
      }
      const buf = Buffer.from(await r.arrayBuffer());
      const slug = host.replace(/[^a-z0-9.-]/gi, "_");
      const dir = path.join(TMP_DIR, slug);
      fs.rmSync(dir, { recursive: true, force: true });
      fs.mkdirSync(dir, { recursive: true });
      extractZip(buf, dir);

      const pJson = path.join(dir, "plugin.json");
      if (!fs.existsSync(pJson)) {
        report.push({ name: item.name, source: item.source, status: "INVALID_ZIP", reason: "Missing plugin.json" });
        continue;
      }
      // Check unsupported vBook APIs across src/*.js
      const srcDir = path.join(dir, "src");
      let combinedSrc = "";
      if (fs.existsSync(srcDir)) {
        for (const sf of fs.readdirSync(srcDir).filter((x) => x.endsWith(".js"))) {
          combinedSrc += fs.readFileSync(path.join(srcDir, sf), "utf8") + "\n";
        }
      }
      const unsupported = [];
      if (/Engine\.newBrowser\s*\(/i.test(combinedSrc)) unsupported.push("Engine.newBrowser");
      if (/CryptoJS/i.test(combinedSrc)) unsupported.push("CryptoJS");
      if (/\bload\s*\(\s*["']/.test(combinedSrc)) unsupported.push("load()");
      if (/localDatabase|WebSocket/i.test(combinedSrc)) unsupported.push("localDatabase/WebSocket");

      const id = `vb.${slug}`;
      const code = convertVbookDirToNekoriV3(dir, { id, license: "MIT", strictLicense: true });
      const fileName = `${id.replace(/[^a-z0-9]+/gi, "_")}.js`;
      const outPath = path.join(OUT_DIR, fileName);
      fs.writeFileSync(outPath, code, "utf8");

      const sec = auditPluginFile(outPath);
      if (!sec.ok) {
        fs.unlinkSync(outPath);
        report.push({ name: item.name, source: item.source, status: "SECURITY_REJECTED", reason: sec.issues.join(", ") });
        continue;
      }

      manifest.push({ id, name: item.name, baseUrl: item.source, localFile: fileName, license: "MIT (Converted from Qsang_vbook)", unsupported });
      report.push({ name: item.name, source: item.source, status: "CONVERTED", file: fileName, unsupported });
    } catch (e) {
      report.push({ name: item.name, source: item.source, status: "CONVERT_ERROR", reason: e.message });
    }
  }

  fs.writeFileSync(path.join(OUT_DIR, "vi_novels_manifest.json"), JSON.stringify(manifest, null, 2));
  fs.writeFileSync(CONV_REPORT, JSON.stringify({ generatedAt: new Date().toISOString(), total: items.length, converted: manifest.length, report }, null, 2));
  console.log(`Converted ${manifest.length}/${items.length} MIT vBook plugins into generated/mit-converted/`);
}

main().catch((e) => { console.error(e); process.exit(1); });
