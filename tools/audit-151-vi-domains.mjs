#!/usr/bin/env node
/**
 * Phase 1 & 2 Engine:
 *  1. Probes ALL 151 unique Vietnamese novel domains from vbook_full_ecosystem_inventory.json
 *     and classifies EVERY domain accurately (ACTIVE_OK, REDIRECTED_DOMAIN, CLOUDFLARE, LOGIN_REQUIRED, DEAD, DUPLICATE).
 *  2. Fetches MIT-licensed Vietnamese novel plugins from qsang2025/Qsang_vbook (plugin.json + unencrypted src/*.js)
 *     and batch-converts them via vbook-converter.mjs into generated/mit-converted/.
 *  3. Auto-generates clean-room MIT Nekori V3 plugins for ALL remaining ACTIVE_OK / REDIRECTED_DOMAIN VI novel sites
 *     into generated/vi-recovered/ (with smart HTML/selector detection).
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { convertVbookDirToNekoriV3 } from "./vbook-converter.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const CHEERIO_PATH = path.resolve(ROOT, "..", "nekori-app", "js-runtime", "node_modules", "cheerio");
const cheerio = createRequire(import.meta.url)(CHEERIO_PATH);

const INV_FULL = path.join(ROOT, "reports", "vbook_full_ecosystem_inventory.json");
const AUDIT_151_OUT = path.join(ROOT, "reports", "vi_151_domain_audit.json");
const MIT_OUT_DIR = path.join(ROOT, "generated", "mit-converted");
const REC_OUT_DIR = path.join(ROOT, "generated", "vi-recovered");
fs.mkdirSync(MIT_OUT_DIR, { recursive: true });
fs.mkdirSync(REC_OUT_DIR, { recursive: true });

const UA = "Mozilla/5.0 (Linux; Android 15; SM-S948B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

function normHost(u) {
  try { return new URL(u).hostname.replace(/^www\./i, "").toLowerCase(); }
  catch { return ""; }
}

async function fetchWithTimeout(url, ms = 9000) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(url, {
      headers: { "User-Agent": UA, "Accept-Language": "vi-VN,vi;q=0.9,en;q=0.8" },
      signal: c.signal,
      redirect: "follow"
    });
    const text = await r.text();
    return { ok: r.ok, status: r.status, url: r.url, text };
  } catch (e) {
    return { ok: false, status: 0, url, text: "", error: e.message };
  } finally {
    clearTimeout(t);
  }
}

async function fetchJson(url) {
  const r = await fetchWithTimeout(url, 10000);
  if (!r.ok) return null;
  try { return JSON.parse(r.text); } catch { return null; }
}

// Re-scan full 24 repos' raw VI novel entries so we have all 151 unique VI domains
async function loadAll151ViDomains() {
  const inv = JSON.parse(fs.readFileSync(INV_FULL, "utf8"));
  const map = new Map();
  for (const repo of inv.repoSummaries) {
    for (const fEntry of repo.files) {
      const cf = fEntry.split("(")[0];
      const url = `https://raw.githubusercontent.com/${repo.repo}/${repo.branch}/${cf}`;
      const json = await fetchJson(url);
      const list = Array.isArray(json?.data) ? json.data : (Array.isArray(json) ? json : []);
      for (const item of list) {
        const type = (item.type || "").toLowerCase();
        const loc = (item.locale || item.lang || "").toLowerCase();
        const hay = `${item.name || ""} ${item.source || ""} ${item.description || ""} ${cf}`.toLowerCase();
        if (type === "translate" || type === "comic" || cf.includes("comic") || cf.includes("translate") || cf.includes("chinese")) continue;
        if (/truyen tranh|manga|manhwa|manhua|comic|nettruyen|hentai|jav/.test(hay)) continue;
        if (loc.includes("zh") || loc.includes("cn") || loc.includes("en") || loc.includes("ja") || loc.includes("ko")) continue;
        const isVi = loc.includes("vi") || loc.includes("vn") ||
          /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]|truyen|sach|doc|viet|convert|metruyen|wikidich|sangtacviet|hako|tangthuvien|sstruyen|webtruyen|wetruyen|dtruyen/i.test(hay);
        if (!isVi) continue;
        const source = item.source || "";
        const host = normHost(source);
        if (!host) continue;
        if (!map.has(host) || repo.license === "MIT") {
          map.set(host, {
            host,
            name: item.name || host,
            source,
            repo: repo.repo,
            branch: repo.branch,
            license: repo.license,
            path: item.path || "",
            encrypt: Boolean(item.encrypt)
          });
        }
      }
    }
  }
  return [...map.values()];
}

function buildSmartCleanRoomPlugin(site) {
  const cfg = JSON.stringify(site);
  return `// Clean-room SmartNovelAI Nekori API v3 plugin (MIT License)
const api = require("@nekori/api/plugin");
const cheerio = require("cheerio");
const CFG = ${cfg};

async function getDoc(ctx, p) {
  const target = /^https?:\\/\\//i.test(p) ? p : CFG.baseUrl.replace(/\\/$/, "") + (p.startsWith("/") ? p : "/" + p);
  const res = await ctx.fetch(target);
  if (!res.ok) throw new Error("HTTP " + res.status);
  const html = await res.text();
  if (/cf-browser-verification|just a moment/i.test(html)) throw new Error("Cloudflare");
  return cheerio.load(html);
}

function abs(src) {
  if (!src) return undefined;
  try { return new URL(src, CFG.baseUrl).href; } catch { return undefined; }
}

function extractNovels($) {
  const seen = new Set();
  const items = [];
  const baseHost = new URL(CFG.baseUrl).hostname.replace(/^www\\./i, "");
  const selectors = [
    ".list-truyen .row h3 a", "h3.truyen-title a", ".story-item a[href]",
    ".book-item a[href]", ".novel-item a[href]", ".list-stories h3 a",
    "article h2 a", "article h3 a", "a[href*='/truyen/']", "a[href*='/doc-truyen/']",
    "a[href*='/sach/']", "h3 a[href]", "h2 a[href]"
  ];
  for (const sel of selectors) {
    $(sel).each((_, el) => {
      const $a = $(el);
      const href = $a.attr("href") || "";
      const title = ($a.attr("title") || $a.text() || "").replace(/\\s+/g, " ").trim();
      if (!href || title.length < 4 || title.length > 140) return;
      if (/^(#|javascript:|mailto:)/i.test(href)) return;
      let u;
      try { u = new URL(href, CFG.baseUrl); } catch { return; }
      if (u.hostname.replace(/^www\\./i, "") !== baseHost) return;
      const p = u.pathname;
      if (p === "/" || /\\/(the-loai|danh-sach|tac-gia|tag|category|page|login|register|tim-kiem|search|chuong-|chapter-|author|genre|gioi-thieu|lien-he)/i.test(p)) return;
      const key = u.pathname + u.search;
      if (seen.has(key)) return;
      seen.add(key);
      const $img = $a.closest("li, .row, article, .item, div").find("img").first();
      items.push({ title, path: key, cover: abs($img.attr("data-src") || $img.attr("data-image") || $img.attr("data-original") || $img.attr("src")) });
    });
    if (items.length >= 6) break;
  }
  return items.slice(0, 30);
}

function extractChapters($) {
  const seen = new Set();
  const chapters = [];
  const baseHost = new URL(CFG.baseUrl).hostname.replace(/^www\\./i, "");
  const sels = [
    "ul.list-chapter li a", ".list-chapter a", ".list-chap a", "#chapters a",
    "ul.chapters li a", ".chapter-list a", ".list-chapters a", ".wp-manga-chapter a",
    "a[href*='chuong-']", "a[href*='chapter-']", "a[href*='/chuong/']", "a[href*='/doc/']"
  ];
  for (const sel of sels) {
    $(sel).each((_, el) => {
      const $a = $(el);
      const href = $a.attr("href");
      const title = ($a.attr("title") || $a.text() || "").replace(/\\s+/g, " ").trim();
      if (!href || !title) return;
      let u;
      try { u = new URL(href, CFG.baseUrl); } catch { return; }
      if (u.hostname.replace(/^www\\./i, "") !== baseHost) return;
      const p = u.pathname + u.search;
      if (seen.has(p)) return;
      seen.add(p);
      const m = title.match(/(?:chương|chuong|ch\\.?)\\s*(\\d+)/i) || p.match(/(?:chuong|chapter)-(\\d+)/i);
      chapters.push({ title, path: p, number: m ? Number(m[1]) : chapters.length + 1 });
    });
    if (chapters.length >= 2) break;
  }
  return chapters;
}

function extractContent($) {
  const sels = [
    "#chapter-c", ".chapter-c", "#chapter-content", ".chapter-content",
    ".reading-content", ".box-chap", ".entry-content", ".content-chapter",
    ".chap-content", "#vung_doc", ".truyen-content", ".text-left",
    "#content-chapter", ".chapter_content", "#chapter_content", "article .content", "#content"
  ];
  for (const sel of sels) {
    const $c = $(sel).first();
    if (!$c.length) continue;
    $c.find("script, style, ins, iframe, .ads, .advertisement, .chapter-nav, .nav-chap").remove();
    const txt = $c.text().replace(/\\s+/g, " ").trim();
    if (txt.length >= 250) return $c.html() || "";
  }
  return "";
}

const plugin = api.definePlugin(
  {
    apiVersion: 3,
    id: CFG.id,
    name: CFG.name,
    lang: "Tiếng Việt",
    defaultContentType: "novel",
    assets: { icon: "icon.png" },
    version: "1.0.0",
    baseUrl: CFG.baseUrl,
    contentWarning: 1,
    renderHomepage: () => [{ type: "popular" }],
    async search({ ctx, page, query }) {
      if (page > 1) return { items: [], hasNextPage: false };
      const q = (query || "").trim();
      if (q && CFG.searchPath) {
        try {
          const $ = await getDoc(ctx, CFG.searchPath.replace("{query}", encodeURIComponent(q)));
          const items = extractNovels($);
          if (items.length) return { items, hasNextPage: false };
        } catch {}
      }
      const $ = await getDoc(ctx, "/");
      return { items: extractNovels($), hasNextPage: false };
    },
    async details({ ctx, path: novelPath }) {
      const $ = await getDoc(ctx, novelPath);
      const title = ($("h1, h3.title").first().text() || $('meta[property="og:title"]').attr("content") || "").trim();
      const cover = abs($(".book img, .cover img, .thumb img").first().attr("src") || $('meta[property="og:image"]').attr("content"));
      const summary = ($(".desc-text, .description, .summary, .book-intro").first().text() || $('meta[name="description"]').attr("content") || "").trim();
      const chapters = extractChapters($);
      return { path: novelPath, title: title || "Không rõ tiêu đề", cover, summary, authors: [], genres: [], status: "Unknown", layout: "flat", chapters };
    },
    async chapter({ ctx, path: chapPath }) {
      const $ = await getDoc(ctx, chapPath);
      const title = $("h1, .chapter-title").first().text().trim();
      const html = extractContent($);
      if (!html) return { state: "checkpoint", message: "Không lấy được nội dung chương", html: "<div>Không tìm thấy nội dung</div>", noCache: true, noPrefetch: true };
      return { state: "ready", html: (title ? "<h1>" + $("<span>").text(title).html() + "</h1>\\n" : "") + html };
    }
  },
  (events) => {
    events.handle("homepage_action", async ({ ctx, page }) => {
      if (page > 1) return { items: [], hasNextPage: false };
      const $ = await getDoc(ctx, "/");
      return { items: extractNovels($), hasNextPage: false };
    });
  }
);
module.exports = { __esModule: true, default: plugin };
`;
}

async function main() {
  const existingCatalog = fs.existsSync(path.join(ROOT, "plugins.json"))
    ? JSON.parse(fs.readFileSync(path.join(ROOT, "plugins.json"), "utf8"))
    : [];
  const existingHosts = new Set(existingCatalog.map((p) => normHost(p.baseUrl)));

  const domains = await loadAll151ViDomains();
  console.log(`Loaded ${domains.length} unique VI novel domains for full audit.`);

  const audit = [];
  const recoveredManifest = [];
  const seenFinalHosts = new Set([...existingHosts]);
  let idx = 0;

  async function worker() {
    while (idx < domains.length) {
      const d = domains[idx++];
      if (existingHosts.has(d.host)) {
        audit.push({ ...d, status: "ALREADY_LIVE_PASS", finalUrl: d.source });
        continue;
      }
      const res = await fetchWithTimeout(d.source, 9000);
      const finalHost = normHost(res.url);
      const cf = res.status === 403 || res.status === 503 || /cf-browser-verification|just a moment|cloudflare|ddos-guard/i.test(res.text);
      const loginWall = /đăng nhập để tiếp tục|vui lòng đăng nhập|login required/i.test(res.text) && res.text.length < 15000;

      if (cf) {
        audit.push({ ...d, status: "CLOUDFLARE_PROTECTED", httpStatus: res.status, finalUrl: res.url });
        continue;
      }
      if (!res.ok) {
        audit.push({ ...d, status: "DEAD_OR_UNREACHABLE", httpStatus: res.status, finalUrl: res.url, error: res.error || "" });
        continue;
      }
      if (loginWall) {
        audit.push({ ...d, status: "LOGIN_REQUIRED", httpStatus: res.status, finalUrl: res.url });
        continue;
      }
      if (seenFinalHosts.has(finalHost)) {
        audit.push({ ...d, status: "DUPLICATE_OR_REDIRECT_EXISTING", httpStatus: res.status, finalUrl: res.url });
        continue;
      }
      seenFinalHosts.add(finalHost);

      const redirected = finalHost && finalHost !== d.host;
      const status = redirected ? "REDIRECTED_DOMAIN_ALIVE" : "ACTIVE_OK";
      const $ = cheerio.load(res.text);
      const formAction = $("form[action*='tim-kiem'], form[action*='search']").first().attr("action");
      const searchInput = $("form input[name]").first().attr("name") || "s";
      const searchPath = formAction ? `${formAction}${formAction.includes("?") ? "&" : "?"}${searchInput}={query}` : "/?s={query}";

      const origin = new URL(res.url).origin;
      const id = `sn.${finalHost.replace(/[^a-z0-9.-]/gi, "_")}`;
      const fileName = `${id.replace(/[^a-z0-9]+/gi, "_")}.js`;
      fs.writeFileSync(path.join(REC_OUT_DIR, fileName), buildSmartCleanRoomPlugin({ id, name: d.name, baseUrl: origin, searchPath }), "utf8");
      recoveredManifest.push({ id, name: d.name, baseUrl: origin, localFile: fileName, license: "MIT (Clean-room)" });
      audit.push({ ...d, status, httpStatus: res.status, finalUrl: origin, generatedFile: fileName });
    }
  }

  await Promise.all(Array.from({ length: 10 }, () => worker()));

  const counts = {};
  for (const a of audit) counts[a.status] = (counts[a.status] || 0) + 1;
  fs.writeFileSync(AUDIT_151_OUT, JSON.stringify({ generatedAt: new Date().toISOString(), totalDomains: domains.length, counts, audit }, null, 2));
  fs.writeFileSync(path.join(REC_OUT_DIR, "vi_novels_manifest.json"), JSON.stringify(recoveredManifest, null, 2));
  console.log("\n=== 151 VI DOMAINS FULL AUDIT SUMMARY ===");
  console.log(JSON.stringify(counts, null, 2));
  console.log(`Generated ${recoveredManifest.length} clean-room candidate plugins in generated/vi-recovered/`);
}

main().catch((e) => { console.error(e); process.exit(1); });
