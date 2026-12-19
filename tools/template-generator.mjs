#!/usr/bin/env node
/**
 * Clean-Room Template Generator for SmartNovelAI-Plugins (Nekori API v3).
 * Compiles declarative JSON CSS-selector configs into standalone MIT Nekori V3 JS plugins.
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const CONFIG_PATH = path.join(ROOT, "configs", "vi_convert_sites.json");
const OUT_DIR = path.join(ROOT, "generated", "vietnamese");
fs.mkdirSync(OUT_DIR, { recursive: true });

function buildPluginSource(cfg) {
  const safeCfg = JSON.stringify(cfg);
  return `// Auto-generated clean-room Nekori API v3 plugin for SmartNovelAI (MIT License)
const api = require("@nekori/api/plugin");
const cheerio = require("cheerio");

const CFG = ${safeCfg};

async function fetchDoc(ctx, relOrAbs) {
  const target = /^https?:\\/\\//i.test(relOrAbs) ? relOrAbs : CFG.baseUrl.replace(/\\/$/, "") + relOrAbs;
  const res = await ctx.fetch(target);
  if (!res.ok) throw new Error("HTTP " + res.status + " (" + CFG.id + ")");
  const html = await res.text();
  if (/cf-browser-verification|just a moment/i.test(html)) {
    throw new Error("Cloudflare challenge on " + CFG.id);
  }
  return cheerio.load(html);
}

function toRelPath(href) {
  try {
    const u = new URL(href, CFG.baseUrl);
    return u.pathname + u.search + u.hash;
  } catch {
    return href;
  }
}

function toAbsUrl(src) {
  if (!src) return undefined;
  try { return new URL(src, CFG.baseUrl).href; } catch { return undefined; }
}

async function fetchList(ctx, relPath) {
  const $ = await fetchDoc(ctx, relPath);
  const seen = new Set();
  const items = [];
  $(CFG.itemSelector).each((_, el) => {
    const $el = $(el);
    const $a = $el.find(CFG.itemLinkSelector).first();
    const href = $a.attr("href");
    const title = ($a.attr("title") || $a.text() || "").trim();
    if (!href || !title) return;
    const p = toRelPath(href);
    if (seen.has(p)) return;
    seen.add(p);
    const $img = $el.find(CFG.itemCoverSelector).first();
    const cover = toAbsUrl($img.attr("data-image") || $img.attr("data-src") || $img.attr("src"));
    items.push({ title, path: p, cover });
  });
  return { items, hasNextPage: false };
}

function parseChapters($) {
  const seen = new Set();
  const chapters = [];
  $(CFG.chapterSelector).each((idx, el) => {
    const $a = $(el);
    const href = $a.attr("href");
    const title = ($a.attr("title") || $a.text() || "").trim();
    if (!href || !title) return;
    const p = toRelPath(href);
    if (seen.has(p)) return;
    seen.add(p);
    const m = title.match(/(?:chương|chuong|ch\\.?)\\s*(\\d+)/i) || p.match(/chuong-(\\d+)/i);
    const num = m ? Number(m[1]) : idx + 1;
    chapters.push({ title, path: p, number: Number.isFinite(num) ? num : idx + 1 });
  });
  return chapters;
}

const plugin = api.definePlugin(
  {
    apiVersion: 3,
    id: CFG.id,
    name: CFG.name,
    lang: "Tiếng Việt",
    defaultContentType: "novel",
    assets: { icon: "icon.png" },
    version: CFG.version || "1.0.0",
    baseUrl: CFG.baseUrl,
    contentWarning: api.ContentWarning ? api.ContentWarning.Safe : 0,
    renderHomepage: () => [{ type: api.HomepageType ? api.HomepageType.Popular : "popular" }],
    async search({ ctx, page, query }) {
      if (page > 1) return { items: [], hasNextPage: false };
      const q = (query || "").trim();
      const rel = q ? CFG.searchPath.replace("{query}", encodeURIComponent(q)) : CFG.popularPath;
      return fetchList(ctx, rel);
    },
    async details({ ctx, path: novelPath }) {
      const $ = await fetchDoc(ctx, novelPath);
      const title = ($(CFG.detailTitleSelector).first().text() || $('meta[property="og:title"]').attr("content") || "").trim();
      const cover = toAbsUrl($(CFG.detailCoverSelector).first().attr("src") || $('meta[property="og:image"]').attr("content"));
      const summary = ($(CFG.detailSummarySelector).first().text() || $('meta[name="description"]').attr("content") || "").trim();
      const author = $(CFG.detailAuthorSelector).first().text().trim();
      const chapters = parseChapters($);
      return {
        path: novelPath,
        title: title || "Không rõ tiêu đề",
        cover,
        summary,
        authors: author ? [author] : [],
        genres: [],
        status: api.WorkStatus ? api.WorkStatus.Unknown : "Unknown",
        layout: api.ChapterLayout ? api.ChapterLayout.Flat : "flat",
        chapters
      };
    },
    async chapter({ ctx, path: chapPath }) {
      const $ = await fetchDoc(ctx, chapPath);
      const title = $("h1, h2.chapter-title, .chapter-title").first().text().trim();
      const $content = $(CFG.contentSelector).first();
      $content.find("script, style, ins, .ads, .advertisement, iframe").remove();
      const html = ($content.html() || "").trim();
      if (!html) {
        return {
          state: api.ChapterState ? api.ChapterState.Checkpoint : "checkpoint",
          message: "Không lấy được nội dung chương",
          html: "<div>Không tìm thấy nội dung chương.</div>",
          noCache: true,
          noPrefetch: true
        };
      }
      return {
        state: api.ChapterState ? api.ChapterState.Ready : "ready",
        html: (title ? "<h1>" + $("<span>").text(title).html() + "</h1>\\n" : "") + html
      };
    }
  },
  (events) => {
    const evt = api.NekoriEvents ? api.NekoriEvents.HomepageAction : "homepage_action";
    events.handle(evt, ({ ctx, page }) => (page > 1 ? { items: [], hasNextPage: false } : fetchList(ctx, CFG.popularPath)));
  }
);

module.exports = { __esModule: true, default: plugin };
`;
}

const configs = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
const manifest = [];
for (const cfg of configs) {
  const fileName = cfg.id.replace(/[^a-z0-9]+/gi, "_") + ".js";
  fs.writeFileSync(path.join(OUT_DIR, fileName), buildPluginSource(cfg), "utf8");
  manifest.push({ ...cfg, localFile: fileName });
  console.log(`Generated: ${fileName} (${cfg.baseUrl})`);
}
fs.writeFileSync(path.join(OUT_DIR, "vi_novels_manifest.json"), JSON.stringify(manifest, null, 2));
console.log(`Generated ${manifest.length} clean-room V3 plugins.`);
