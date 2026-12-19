#!/usr/bin/env node
/**
 * Automated Ecosystem Discovery for SmartNovelAI-Plugins:
 *  - Searches public GitHub repositories for vBook, Nekori, and LNReader Vietnamese novel extensions
 *  - Checks repository LICENSE (SPDX)
 *  - Fetches plugin.json / plugins.min.json catalogs
 *  - Filters Vietnamese novel sources & deduplicates by domain
 *  - Writes reports/ecosystem_inventory.json
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const REPORT_PATH = path.join(ROOT, "reports", "ecosystem_inventory.json");
fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });

const GH_HEADERS = {
  "User-Agent": "SmartNovelAI-Ecosystem-Discovery/1.0",
  "Accept": "application/vnd.github+json"
};

const QUERIES = [
  "vbook-extensions in:name,description",
  "vbook extension in:name,description",
  "nekori plugins in:name,description"
];

const KNOWN_REPOS = [
  "Darkrai9x/vbook-extensions",
  "dat-bi/ext-vbook",
  "Yuneko-dev/Nekori-plugins",
  "lnreader/lnreader-plugins"
];

async function fetchJson(url) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), 12000);
  try {
    const r = await fetch(url, { headers: GH_HEADERS, signal: c.signal });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

async function fetchPluginJson(ownerRepo, branch) {
  const candidates = [
    `https://raw.githubusercontent.com/${ownerRepo}/${branch}/plugin.json`,
    `https://raw.githubusercontent.com/${ownerRepo}/${branch}/plugins.min.json`,
    `https://raw.githubusercontent.com/${ownerRepo}/${branch}/.dist/plugins.min.json`
  ];
  for (const url of candidates) {
    const data = await fetchJson(url);
    if (data) return { url, data };
  }
  return null;
}

function normalizeHost(u) {
  try { return new URL(u).hostname.replace(/^www\./i, "").toLowerCase(); }
  catch { return ""; }
}

function isViNovelVbook(item) {
  if (!item || typeof item !== "object") return false;
  if (item.type && item.type !== "novel") return false;
  const loc = (item.locale || item.lang || "").toLowerCase();
  if (loc && !loc.includes("vi") && !loc.includes("vn")) return false;
  const hay = `${item.name || ""} ${item.source || ""} ${item.description || ""}`.toLowerCase();
  if (/truyen tranh|manga|comic|anime|phim|hentai|jav|video/.test(hay)) return false;
  return true;
}

async function main() {
  const repoSet = new Set(KNOWN_REPOS);
  for (const q of QUERIES) {
    const res = await fetchJson(`https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&sort=stars&per_page=10`);
    for (const item of res?.items || []) {
      if (item.full_name) repoSet.add(item.full_name);
    }
  }

  console.log(`Discovered ${repoSet.size} candidate GitHub repositories.`);
  const repos = [];
  const allViSources = [];
  const seenDomains = new Map();

  for (const fullName of repoSet) {
    const info = await fetchJson(`https://api.github.com/repos/${fullName}`);
    if (!info) continue;
    const license = info.license?.spdx_id || "NONE";
    const branch = info.default_branch || "main";
    const catalog = await fetchPluginJson(fullName, branch);

    let entries = [];
    let format = "unknown";
    if (catalog?.data) {
      if (Array.isArray(catalog.data.data)) {
        format = "vbook";
        entries = catalog.data.data.filter(isViNovelVbook);
      } else if (Array.isArray(catalog.data)) {
        format = catalog.data[0]?.apiVersion === 3 ? "nekori-v3" : "lnreader";
        entries = catalog.data.filter((x) => {
          const lang = (x.lang || "").toLowerCase();
          return (lang.includes("vi") || lang.includes("việt")) && (!x.defaultContentType || x.defaultContentType === "novel");
        });
      }
    }

    repos.push({
      repo: fullName,
      stars: info.stargazers_count || 0,
      license,
      branch,
      format,
      catalogUrl: catalog?.url || null,
      viNovelCount: entries.length
    });
    console.log(`  [${format.padEnd(9)}] ${fullName.padEnd(36)} | license=${license.padEnd(12)} | VI novels=${entries.length}`);

    for (const e of entries) {
      const sourceUrl = e.source || e.baseUrl || e.site || "";
      const host = normalizeHost(sourceUrl);
      const record = {
        repo: fullName,
        license,
        format,
        name: e.name || e.id || "Unknown",
        id: e.id || host || e.name,
        sourceUrl,
        host,
        path: e.path || e.url || "",
        version: e.version || "1.0.0",
        encrypt: Boolean(e.encrypt),
        tag: e.tag || ""
      };
      allViSources.push(record);
      if (host && !seenDomains.has(host)) {
        seenDomains.set(host, record);
      }
    }
  }

  const summary = {
    generatedAt: new Date().toISOString(),
    reposScanned: repos.length,
    totalViEntriesFound: allViSources.length,
    uniqueViDomains: seenDomains.size,
    permissiveLicenseEntries: allViSources.filter((s) => ["MIT", "Apache-2.0", "BSD-3-Clause", "ISC"].includes(s.license)).length,
    encryptedEntries: allViSources.filter((s) => s.encrypt).length,
    repos,
    uniqueDomainsList: [...seenDomains.values()]
  };

  fs.writeFileSync(REPORT_PATH, JSON.stringify(summary, null, 2));
  console.log(`\nInventory complete: ${summary.totalViEntriesFound} VI novel entries across ${summary.reposScanned} repos -> ${summary.uniqueViDomains} unique domains (${summary.permissiveLicenseEntries} permissive-licensed, ${summary.encryptedEntries} encrypted).`);
}

main().catch((e) => { console.error(e); process.exit(1); });
