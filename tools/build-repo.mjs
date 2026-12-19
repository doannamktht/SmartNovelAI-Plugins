#!/usr/bin/env node
/**
 * Builds the verified SmartNovelAI-Plugins repository:
 *  - Merges live-test results from upstream MIT Nekori VI plugins + clean-room generated plugins
 *  - Deduplicates by normalized domain
 *  - Publishes ONLY LIVE_PASS plugins into plugins/vietnamese/ and plugins.min.json
 *  - Generates CATALOG_STATUS.md distinguishing LIVE_PASS, FAILED/CF, and UNTESTED sources
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { pathToFileURL } from "node:url";
import { auditPluginFile } from "./security-gate.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const OUT_PLUGINS_DIR = path.join(ROOT, "plugins", "vietnamese");
const OUT_EXP_PLUGINS_DIR = path.join(ROOT, "experimental", "plugins");
const OUT_ICONS_DIR = path.join(ROOT, "icons");
fs.mkdirSync(OUT_PLUGINS_DIR, { recursive: true });
fs.mkdirSync(OUT_EXP_PLUGINS_DIR, { recursive: true });
fs.mkdirSync(OUT_ICONS_DIR, { recursive: true });

// Minimal standards-compliant PNG generator (solid rounded-feel color tile with inner book stripe)
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

function createBadgePng(seedStr) {
  const palette = [
    [30, 58, 138], [109, 40, 217], [15, 118, 110], [180, 83, 9],
    [159, 18, 57], [29, 78, 216], [6, 95, 70], [124, 45, 18]
  ];
  let hash = 0;
  for (let i = 0; i < seedStr.length; i++) hash = ((hash << 5) - hash + seedStr.charCodeAt(i)) | 0;
  const [r, g, b] = palette[Math.abs(hash) % palette.length];
  const w = 64, h = 64;
  const raw = Buffer.alloc(h * (1 + w * 4));
  for (let y = 0; y < h; y++) {
    const rowOff = y * (1 + w * 4);
    raw[rowOff] = 0;
    for (let x = 0; x < w; x++) {
      const px = rowOff + 1 + x * 4;
      const isBook = x >= 16 && x <= 47 && y >= 12 && y <= 51;
      const isSpine = x >= 16 && x <= 21 && y >= 12 && y <= 51;
      const isLine = isBook && !isSpine && (y === 24 || y === 31 || y === 38) && x >= 25 && x <= 42;
      if (isSpine) { raw[px] = 253; raw[px + 1] = 230; raw[px + 2] = 138; raw[px + 3] = 255; }
      else if (isLine) { raw[px] = r; raw[px + 1] = g; raw[px + 2] = b; raw[px + 3] = 255; }
      else if (isBook) { raw[px] = 250; raw[px + 1] = 248; raw[px + 2] = 245; raw[px + 3] = 255; }
      else { raw[px] = r; raw[px + 1] = g; raw[px + 2] = b; raw[px + 3] = 255; }
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", zlib.deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0))
  ]);
}

// Default base URL placeholder (override via --base-url=https://raw.githubusercontent.com/<user>/SmartNovelAI-Plugins/main)
const argBase = process.argv.find((a) => a.startsWith("--base-url="));
const REPO_RAW_BASE = (
  argBase ? argBase.slice("--base-url=".length) : "https://raw.githubusercontent.com/OWNER/SmartNovelAI-Plugins/main"
).replace(/\/$/, "");

function normalizeHost(urlStr) {
  try {
    return new URL(urlStr).hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return String(urlStr || "").toLowerCase();
  }
}

function loadJsonSafe(p) {
  return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, "utf8")) : [];
}

async function main() {
  const upstreamResults = loadJsonSafe(path.join(ROOT, "reports", "upstream_live_test.json")).map((r) => ({
    ...r,
    origin: "Nekori V3 (MIT)",
    srcDir: path.join(ROOT, "upstream", "nekori-vi"),
    manifestPath: path.join(ROOT, "upstream", "nekori-vi", "vi_novels_manifest.json")
  }));

  const generatedResults = loadJsonSafe(path.join(ROOT, "reports", "generated_live_test.json")).map((r) => ({
    ...r,
    origin: "SmartNovelAI Template (MIT)",
    srcDir: path.join(ROOT, "generated", "vietnamese"),
    manifestPath: path.join(ROOT, "generated", "vietnamese", "vi_novels_manifest.json")
  }));

  const autoResults = loadJsonSafe(path.join(ROOT, "reports", "auto_onboard_live_test.json")).map((r) => ({
    ...r,
    origin: "SmartNovelAI Auto-Onboard (MIT)",
    srcDir: path.join(ROOT, "generated", "auto-onboard"),
    manifestPath: path.join(ROOT, "generated", "auto-onboard", "vi_novels_manifest.json")
  }));

  const recoveredResults = loadJsonSafe(path.join(ROOT, "reports", "vi_recovered_live_test.json")).map((r) => ({
    ...r,
    origin: "SmartNovelAI Clean-Room Recovery (MIT)",
    srcDir: path.join(ROOT, "generated", "vi-recovered"),
    manifestPath: path.join(ROOT, "generated", "vi-recovered", "vi_novels_manifest.json")
  }));

  const mitConvertedResults = loadJsonSafe(path.join(ROOT, "reports", "mit_converted_live_test.json")).map((r) => ({
    ...r,
    origin: "MIT vBook Auto-Converted (Qsang_vbook)",
    srcDir: path.join(ROOT, "generated", "mit-converted"),
    manifestPath: path.join(ROOT, "generated", "mit-converted", "vi_novels_manifest.json")
  }));

  const manifestByFile = new Map();
  for (const mPath of [
    path.join(ROOT, "upstream", "nekori-vi", "vi_novels_manifest.json"),
    path.join(ROOT, "generated", "vietnamese", "vi_novels_manifest.json"),
    path.join(ROOT, "generated", "auto-onboard", "vi_novels_manifest.json"),
    path.join(ROOT, "generated", "vi-recovered", "vi_novels_manifest.json"),
    path.join(ROOT, "generated", "mit-converted", "vi_novels_manifest.json")
  ]) {
    for (const item of loadJsonSafe(mPath)) {
      manifestByFile.set(item.localFile, item);
    }
  }

  const allResults = [...upstreamResults, ...generatedResults, ...autoResults, ...recoveredResults, ...mitConvertedResults];
  const seenHosts = new Set();
  const seenExpHosts = new Set();
  const publishedCatalog = [];
  const experimentalCatalog = [];
  const passedRows = [];
  const failedRows = [];

  // Clear old published plugins before rebuilding cleanly
  for (const dir of [OUT_PLUGINS_DIR, OUT_EXP_PLUGINS_DIR]) {
    for (const f of fs.readdirSync(dir)) {
      if (f.endsWith(".js")) fs.unlinkSync(path.join(dir, f));
    }
  }

  for (const r of allResults) {
    if (r.id === "vnexpress.net" || /cogiaothao|sex|vlxx|viet69|missav|hentai|pornhub|truyennung/i.test(`${r.id} ${r.baseUrl}`)) {
      failedRows.push({ ...r, status: "EXCLUDED_POLICY", reason: "Non-novel or NSFW site excluded from Stable" });
      continue;
    }
    const host = normalizeHost(r.baseUrl);
    if (r.status === "LIVE_PASS") {
      if (host && seenHosts.has(host)) {
        failedRows.push({ ...r, status: "DUPLICATE_DOMAIN", reason: `Duplicate of ${host}` });
        continue;
      }
      if (host) seenHosts.add(host);

      const srcFile = path.join(r.srcDir, r.file);
      const sec = auditPluginFile(srcFile);
      if (!sec.ok) {
        failedRows.push({ ...r, status: "SECURITY_REJECTED", reason: sec.issues.join(", ") });
        continue;
      }
      const dstFile = path.join(OUT_PLUGINS_DIR, r.file);
      fs.copyFileSync(srcFile, dstFile);

      const iconFile = `${r.id.replace(/[^a-z0-9._-]/gi, "_")}.png`;
      const iconPath = path.join(OUT_ICONS_DIR, iconFile);
      if (!fs.existsSync(iconPath)) {
        fs.writeFileSync(iconPath, createBadgePng(r.id));
      }

      const meta = manifestByFile.get(r.file) || {};
      const iconUrl = (meta.assets && typeof meta.assets.iconUrl === "string" && /^https?:\/\//i.test(meta.assets.iconUrl))
        ? meta.assets.iconUrl
        : `${REPO_RAW_BASE}/icons/${iconFile}`;

      const assets = { iconUrl };
      if (meta.assets?.customJSUrl && /^https?:\/\//i.test(meta.assets.customJSUrl)) {
        assets.customJSUrl = meta.assets.customJSUrl;
      }
      if (meta.assets?.customCSSUrl && /^https?:\/\//i.test(meta.assets.customCSSUrl)) {
        assets.customCSSUrl = meta.assets.customCSSUrl;
      }

      const entry = {
        id: r.id,
        name: r.name,
        baseUrl: r.baseUrl,
        lang: "Tiếng Việt",
        version: meta.version || "1.0.0",
        url: `${REPO_RAW_BASE}/plugins/vietnamese/${r.file}`,
        assets,
        contentWarning: typeof meta.contentWarning === "number" ? meta.contentWarning : 1,
        defaultContentType: "novel",
        apiVersion: 3
      };
      publishedCatalog.push(entry);
      passedRows.push(r);
    } else {
      failedRows.push(r);
      // Put valid upstream MIT Nekori V3 plugins that need WebView/CF into separate experimental catalog
      if (
        r.origin === "Nekori V3 (MIT)" &&
        r.baseUrl &&
        /^https?:\/\//i.test(r.baseUrl) &&
        host &&
        !seenHosts.has(host) &&
        !seenExpHosts.has(host)
      ) {
        seenExpHosts.add(host);
        const srcFile = path.join(r.srcDir, r.file);
        const dstFile = path.join(OUT_EXP_PLUGINS_DIR, r.file);
        if (fs.existsSync(srcFile)) {
          fs.copyFileSync(srcFile, dstFile);
          const iconFile = `${r.id.replace(/[^a-z0-9._-]/gi, "_")}.png`;
          const iconPath = path.join(OUT_ICONS_DIR, iconFile);
          if (!fs.existsSync(iconPath)) fs.writeFileSync(iconPath, createBadgePng(r.id));
          const meta = manifestByFile.get(r.file) || {};
          experimentalCatalog.push({
            id: r.id,
            name: `${r.name} [Thử nghiệm]`,
            baseUrl: r.baseUrl,
            lang: "Tiếng Việt",
            version: meta.version || "1.0.0",
            url: `${REPO_RAW_BASE}/experimental/plugins/${r.file}`,
            assets: { iconUrl: `${REPO_RAW_BASE}/icons/${iconFile}` },
            contentWarning: typeof meta.contentWarning === "number" ? meta.contentWarning : 1,
            defaultContentType: "novel",
            apiVersion: 3
          });
        }
      }
    }
  }

  // Sort alphabetically by name
  publishedCatalog.sort((a, b) => a.name.localeCompare(b.name, "vi"));
  experimentalCatalog.sort((a, b) => a.name.localeCompare(b.name, "vi"));

  // Hard gate: validate EVERY entry in BOTH official & experimental catalogs with SmartNovelAI's @nekori/api validator
  const validationJs = path.resolve(
    ROOT, "..", "nekori-app", "js-runtime", "node_modules", "@nekori", "api", "dist", "catalog", "validation.js"
  );
  if (fs.existsSync(validationJs)) {
    const { catalogEntry } = await import(pathToFileURL(validationJs).href);
    for (const list of [publishedCatalog, experimentalCatalog]) {
      for (let i = 0; i < list.length; i++) {
        const normalized = catalogEntry(list[i], false);
        catalogEntry(normalized, true);
      }
    }
    console.log(`CATALOG_PASS: official=${publishedCatalog.length}/${publishedCatalog.length}, experimental=${experimentalCatalog.length}/${experimentalCatalog.length}`);
  }

  fs.writeFileSync(path.join(ROOT, "plugins.min.json"), JSON.stringify(publishedCatalog));
  fs.writeFileSync(path.join(ROOT, "plugins.json"), JSON.stringify(publishedCatalog, null, 2));
  fs.writeFileSync(path.join(ROOT, "experimental", "plugins.min.json"), JSON.stringify(experimentalCatalog));
  fs.writeFileSync(path.join(ROOT, "experimental", "plugins.json"), JSON.stringify(experimentalCatalog, null, 2));

  const md = [
    "# SmartNovelAI-Plugins — Trạng thái kiểm thử thực tế (Live Verified)",
    "",
    `- **Ngày cập nhật:** ${new Date().toISOString()}`,
    `- **Tổng nguồn đã kiểm thử thực tế:** ${allResults.length}`,
    `- **Đạt kiểm thử & phát hành trong \`plugins.min.json\` (\`LIVE_PASS\`):** **${passedRows.length}**`,
    `- **Lỗi / Cloudflare / Trùng tên miền (chưa đưa vào \`plugins.min.json\`):** ${failedRows.length}`,
    `- **Base URL cấu hình trong \`plugins.min.json\`:** \`${REPO_RAW_BASE}\``,
    "",
    "## 1. Nguồn ĐẠT kiểm thử thực tế (`LIVE_PASS` — Đã đưa vào `plugins.min.json`)",
    "",
    "| ID | Tên nguồn | Tên miền | Nguồn gốc | Ch.1 / Ch.2 (ký tự) | Độ trễ | Truyện mẫu kiểm thử |",
    "| :--- | :--- | :--- | :--- | ---: | ---: | :--- |",
    ...passedRows.map(
      (r) =>
        `| \`${r.id}\` | ${r.name} | ${r.baseUrl} | ${r.origin} | ${r.ch1Chars} / ${r.ch2Chars} | ${r.latencyMs}ms | ${String(r.sampleNovel || "").replace(/\|/g, "/").slice(0, 40)} |`
    ),
    "",
    "## 2. Nguồn KHÔNG ĐẠT kiểm thử (Chưa phát hành — Cần xử lý hoặc bị Cloudflare/Chết site)",
    "",
    "| ID | Tên nguồn | Tên miền | Trạng thái | Nguyên nhân thực tế |",
    "| :--- | :--- | :--- | :--- | :--- |",
    ...failedRows.map(
      (r) =>
        `| \`${r.id}\` | ${r.name} | ${r.baseUrl} | \`${r.status}\` | ${String(r.reason || "").replace(/\r?\n/g, " ").replace(/\|/g, "/").slice(0, 90)} |`
    ),
    ""
  ].join("\n");

  fs.writeFileSync(path.join(ROOT, "CATALOG_STATUS.md"), md, "utf8");
  console.log(`Built SmartNovelAI-Plugins: ${publishedCatalog.length} LIVE_PASS plugins written to plugins.min.json`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
