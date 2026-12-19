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

const ROOT = path.resolve(import.meta.dirname, "..");
const OUT_PLUGINS_DIR = path.join(ROOT, "plugins", "vietnamese");
fs.mkdirSync(OUT_PLUGINS_DIR, { recursive: true });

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

function main() {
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

  const manifestByFile = new Map();
  for (const mPath of [
    path.join(ROOT, "upstream", "nekori-vi", "vi_novels_manifest.json"),
    path.join(ROOT, "generated", "vietnamese", "vi_novels_manifest.json")
  ]) {
    for (const item of loadJsonSafe(mPath)) {
      manifestByFile.set(item.localFile, item);
    }
  }

  const allResults = [...upstreamResults, ...generatedResults];
  const seenHosts = new Set();
  const publishedCatalog = [];
  const passedRows = [];
  const failedRows = [];

  // Clear old published plugins before rebuilding cleanly
  for (const f of fs.readdirSync(OUT_PLUGINS_DIR)) {
    if (f.endsWith(".js")) fs.unlinkSync(path.join(OUT_PLUGINS_DIR, f));
  }

  for (const r of allResults) {
    if (r.id === "vnexpress.net") {
      failedRows.push({ ...r, status: "EXCLUDED_NON_NOVEL", reason: "News site, not novel" });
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
      const dstFile = path.join(OUT_PLUGINS_DIR, r.file);
      fs.copyFileSync(srcFile, dstFile);

      const meta = manifestByFile.get(r.file) || {};
      const entry = {
        id: r.id,
        name: r.name,
        baseUrl: r.baseUrl,
        lang: "Tiếng Việt",
        version: meta.version || "1.0.0",
        url: `${REPO_RAW_BASE}/plugins/vietnamese/${r.file}`,
        assets: meta.assets || {},
        contentWarning: typeof meta.contentWarning === "number" ? meta.contentWarning : 0,
        defaultContentType: "novel",
        apiVersion: 3
      };
      publishedCatalog.push(entry);
      passedRows.push(r);
    } else {
      failedRows.push(r);
    }
  }

  // Sort alphabetically by name
  publishedCatalog.sort((a, b) => a.name.localeCompare(b.name, "vi"));
  fs.writeFileSync(path.join(ROOT, "plugins.min.json"), JSON.stringify(publishedCatalog));
  fs.writeFileSync(path.join(ROOT, "plugins.json"), JSON.stringify(publishedCatalog, null, 2));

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

main();
