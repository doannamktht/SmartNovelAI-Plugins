#!/usr/bin/env node
/**
 * Fetches upstream MIT-licensed Nekori V3 catalog and downloads Vietnamese novel plugins
 * for live verification in SmartNovelAI-Plugins.
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const UPSTREAM_DIR = path.join(ROOT, "upstream", "nekori-vi");
fs.mkdirSync(UPSTREAM_DIR, { recursive: true });

const NEKORI_INDEX_URLS = [
  "https://raw.githubusercontent.com/Yuneko-dev/Nekori-plugins/nekori/v3/plugins.min.json",
  "https://raw.githubusercontent.com/Yuneko-dev/Nekori-plugins/plugins/v3/.dist/plugins.min.json",
  "https://raw.githubusercontent.com/Yuneko-dev/Nekori-plugins/nekori/v3/.dist/plugins.min.json"
];
const LOCAL_NEKORI_CATALOG = path.resolve(ROOT, "..", "research", "dot", "handoff_v1", "catalog", "nekori.json");

const NON_NOVEL_KEYWORDS = [
  "anime", "phim", "hentai", "4kav", "nguonc", "motchill", "baomoi",
  "shorttv", "shortmax", "yanhh3d", "yurineko", "cosplay", "kkphim", "anidoki"
];

function isViNovelCandidate(p) {
  const lang = (p.lang || "").toLowerCase();
  if (!lang.includes("việt") && !lang.includes("viet")) return false;
  if (p.defaultContentType && p.defaultContentType !== "novel") return false;
  const hay = `${p.id} ${p.name} ${p.baseUrl}`.toLowerCase();
  if (NON_NOVEL_KEYWORDS.some((kw) => hay.includes(kw))) return false;
  return true;
}

async function main() {
  let allPlugins = null;
  for (const url of NEKORI_INDEX_URLS) {
    console.log("Trying Nekori V3 catalog:", url);
    try {
      const res = await fetch(url, { headers: { "User-Agent": "SmartNovelAI-PluginBuilder/1.0" } });
      if (res.ok) {
        allPlugins = await res.json();
        console.log("Loaded live catalog from:", url);
        break;
      }
    } catch {}
  }
  if (!allPlugins && fs.existsSync(LOCAL_NEKORI_CATALOG)) {
    console.log("Using verified local catalog:", LOCAL_NEKORI_CATALOG);
    allPlugins = JSON.parse(fs.readFileSync(LOCAL_NEKORI_CATALOG, "utf8"));
  }
  if (!allPlugins) throw new Error("Unable to load Nekori catalog");
  fs.writeFileSync(path.join(UPSTREAM_DIR, "nekori_full_index.json"), JSON.stringify(allPlugins, null, 2));

  const viNovels = allPlugins.filter(isViNovelCandidate);
  console.log(`Total upstream plugins: ${allPlugins.length} | VI Novel candidates: ${viNovels.length}`);

  const downloaded = [];
  for (const p of viNovels) {
    const fileName = path.basename(new URL(p.url).pathname);
    const outPath = path.join(UPSTREAM_DIR, fileName);
    try {
      const jsRes = await fetch(p.url, { headers: { "User-Agent": "SmartNovelAI-PluginBuilder/1.0" } });
      if (!jsRes.ok) {
        console.warn(`  [SKIP] ${p.id}: HTTP ${jsRes.status}`);
        continue;
      }
      const code = await jsRes.text();
      fs.writeFileSync(outPath, code, "utf8");
      downloaded.push({ ...p, localFile: fileName });
      console.log(`  [OK] ${p.id} (${p.name}) -> ${fileName} (${code.length} bytes)`);
    } catch (err) {
      console.warn(`  [ERR] ${p.id}: ${err.message}`);
    }
  }

  fs.writeFileSync(path.join(UPSTREAM_DIR, "vi_novels_manifest.json"), JSON.stringify(downloaded, null, 2));
  console.log(`Done. Downloaded ${downloaded.length}/${viNovels.length} VI novel plugins.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
