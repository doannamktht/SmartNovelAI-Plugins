#!/usr/bin/env node
/**
 * Deep Full-Ecosystem Inventory of vBook Extensions (Official + Community Repos).
 * Classifies ALL discovered extensions into:
 *   - VI Novel (tiếng Việt)
 *   - Foreign Novel (Trung/Anh/Nhật/Hàn)
 *   - Comic / Manga (truyện tranh)
 *   - Translate / Other
 *   - Duplicates, Encrypted (encrypt: true), Licenses
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const OUT = path.join(ROOT, "reports", "vbook_full_ecosystem_inventory.json");

const REPOS = [
  "Darkrai9x/vbook-extensions",
  "dat-bi/ext-vbook",
  "khoa301020/vbook-ext",
  "Moleys/vbook-ext",
  "kur21/vbook-ext",
  "lethituyen/vbooks-extension",
  "hieu45666/vbook_ext",
  "DuongKhang2810/vbook-extensions",
  "mizhm/vbook-extensions",
  "SoulGodEve9x9/Vbook-ext",
  "iChickn/vbook-extensions",
  "TuanHai03/vbook-extensions",
  "phucanh08/vbook-extensions",
  "ntdcong/vBook-Extension",
  "BinhMinh1412/vbook-extensions",
  "vbook-extensions/vbook-extensions"
];

const CATALOG_FILES = [
  "plugin.json",
  "chinese_plugin.json",
  "comic_plugin.json",
  "translate.json",
  "vi_plugin.json",
  "extensions.json"
];

const GH_HEADERS = { "User-Agent": "SmartNovelAI-FullInventory/1.0", "Accept": "application/vnd.github+json" };

async function getJson(url) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), 10000);
  try {
    const r = await fetch(url, { headers: GH_HEADERS, signal: c.signal });
    if (!r.ok) return null;
    return await r.json();
  } catch { return null; }
  finally { clearTimeout(t); }
}

function normHost(u) {
  try { return new URL(u).hostname.replace(/^www\./i, "").toLowerCase(); }
  catch { return ""; }
}

function classify(item, fileName) {
  const type = (item.type || "").toLowerCase();
  const loc = (item.locale || item.lang || "").toLowerCase();
  const hay = `${item.name || ""} ${item.source || ""} ${item.description || ""} ${fileName}`.toLowerCase();
  if (type === "translate" || fileName.includes("translate")) return "translate";
  if (type === "comic" || fileName.includes("comic") || /truyen tranh|manga|manhwa|manhua|comic|nettruyen|hentai/.test(hay)) return "comic";
  if (loc.includes("zh") || loc.includes("cn") || fileName.includes("chinese") || /qidian|biquge|69shu|faloo|fanqie|uukanshu|piaotia|shuquge|ptwxz|ciweimao|tadu|jjwxc|zongheng|17k/.test(hay)) return "foreign_novel";
  if (loc.includes("en") || loc.includes("ja") || loc.includes("ko") || /wuxiaworld|syosetu|kakuyomu|royalroad|novelupdates/.test(hay)) return "foreign_novel";
  if (loc.includes("vi") || loc.includes("vn") || type === "novel" || type === "") {
    if (/[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]|truyen|sach|doc|viet|convert|tienhiep|metruyen|wikidich|sangtacviet|hako|tangthuvien|sstruyen|webtruyen|wetruyen|dtruyen/i.test(hay)) {
      return "vi_novel";
    }
    return loc.includes("vi") ? "vi_novel" : "foreign_novel";
  }
  return "other";
}

async function main() {
  // Also search GitHub for any additional repos containing "plugin.json" & vbook
  const extra = await getJson("https://api.github.com/search/repositories?q=vbook+ext+OR+vbook-extensions&sort=updated&per_page=15");
  const repoSet = new Set(REPOS);
  for (const r of extra?.items || []) if (r.full_name) repoSet.add(r.full_name);

  const repoSummaries = [];
  const allEntries = [];
  const uniqueByCategory = { vi_novel: new Map(), foreign_novel: new Map(), comic: new Map(), translate: new Map(), other: new Map() };

  for (const fullName of repoSet) {
    const info = await getJson(`https://api.github.com/repos/${fullName}`);
    if (!info) continue;
    const license = info.license?.spdx_id || "NONE";
    const branch = info.default_branch || "main";
    let repoCount = 0;
    const foundFiles = [];

    for (const cf of CATALOG_FILES) {
      const url = `https://raw.githubusercontent.com/${fullName}/${branch}/${cf}`;
      const json = await getJson(url);
      const list = Array.isArray(json?.data) ? json.data : (Array.isArray(json) ? json : null);
      if (!list || !list.length) continue;
      foundFiles.push(`${cf}(${list.length})`);
      repoCount += list.length;
      for (const item of list) {
        const cat = classify(item, cf);
        const source = item.source || item.baseUrl || "";
        const host = normHost(source);
        const rec = {
          repo: fullName,
          license,
          file: cf,
          name: item.name || "",
          source,
          host,
          path: item.path || "",
          locale: item.locale || "",
          type: item.type || "",
          encrypt: Boolean(item.encrypt),
          category: cat
        };
        allEntries.push(rec);
        const key = host || `${cat}:${(item.name || "").toLowerCase()}`;
        if (!uniqueByCategory[cat].has(key)) uniqueByCategory[cat].set(key, rec);
      }
    }

    if (repoCount > 0) {
      repoSummaries.push({ repo: fullName, stars: info.stargazers_count || 0, license, branch, count: repoCount, files: foundFiles });
      console.log(`  ${fullName.padEnd(34)} | lic=${license.padEnd(10)} | total=${String(repoCount).padStart(4)} | ${foundFiles.join(", ")}`);
    }
  }

  const totalRaw = allEntries.length;
  const counts = {
    totalRawEntries: totalRaw,
    viNovelRaw: allEntries.filter((x) => x.category === "vi_novel").length,
    viNovelUniqueDomains: uniqueByCategory.vi_novel.size,
    foreignNovelRaw: allEntries.filter((x) => x.category === "foreign_novel").length,
    foreignNovelUniqueDomains: uniqueByCategory.foreign_novel.size,
    comicRaw: allEntries.filter((x) => x.category === "comic").length,
    comicUniqueDomains: uniqueByCategory.comic.size,
    translateRaw: allEntries.filter((x) => x.category === "translate").length,
    otherRaw: allEntries.filter((x) => x.category === "other").length,
    encryptedRaw: allEntries.filter((x) => x.encrypt).length,
    permissiveLicenseRepos: repoSummaries.filter((r) => ["MIT", "Apache-2.0", "BSD-3-Clause", "ISC"].includes(r.license)).length,
    totalReposWithCatalogs: repoSummaries.length
  };

  fs.writeFileSync(OUT, JSON.stringify({ generatedAt: new Date().toISOString(), counts, repoSummaries }, null, 2));
  console.log("\n=== FULL VBOOK ECOSYSTEM SUMMARY ===");
  console.log(JSON.stringify(counts, null, 2));
}

main().catch((e) => { console.error(e); process.exit(1); });
