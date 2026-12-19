// Clean-room auto-onboarded Nekori API v3 plugin for SmartNovelAI (MIT License)
const api = require("@nekori/api/plugin");
const cheerio = require("cheerio");
const CFG = {"id":"sn.truyendich.vn","name":"truyendich.vn","baseUrl":"https://truyendich.vn","searchPath":"https://truyendich.vn/tim-kiem?search={query}"};

async function getDoc(ctx, p) {
  const target = /^https?:\/\//i.test(p) ? p : CFG.baseUrl.replace(/\/$/, "") + (p.startsWith("/") ? p : "/" + p);
  const res = await ctx.fetch(target);
  if (!res.ok) throw new Error("HTTP " + res.status);
  const html = await res.text();
  if (/cf-browser-verification|just a moment/i.test(html)) throw new Error("Cloudflare");
  return cheerio.load(html);
}

function rel(href) {
  try { const u = new URL(href, CFG.baseUrl); return u.pathname + u.search; } catch { return href; }
}
function abs(src) {
  if (!src) return undefined;
  try { return new URL(src, CFG.baseUrl).href; } catch { return undefined; }
}

function extractNovels($) {
  const seen = new Set();
  const items = [];
  const baseHost = new URL(CFG.baseUrl).hostname;
  $("a[href]").each((_, el) => {
    const $a = $(el);
    const href = $a.attr("href") || "";
    const title = ($a.attr("title") || $a.text() || "").replace(/\s+/g, " ").trim();
    if (!href || title.length < 4 || title.length > 140) return;
    if (/^(#|javascript:|mailto:)/i.test(href)) return;
    let u;
    try { u = new URL(href, CFG.baseUrl); } catch { return; }
    if (u.hostname !== baseHost) return;
    const p = u.pathname;
    if (p === "/" || /\/(the-loai|danh-sach|tac-gia|tag|category|page|login|register|tim-kiem|search|chuong-|chapter-)/i.test(p)) return;
    const isLikelyNovel = $a.closest("h2, h3, h4, .truyen-title, .book-title, .story-item, .list-truyen, .novel-item, article").length > 0 ||
      /\/(truyen|novel|story|doc-truyen|book)\//i.test(p);
    if (!isLikelyNovel) return;
    const key = u.pathname + u.search;
    if (seen.has(key)) return;
    seen.add(key);
    const $img = $a.closest("li, .row, article, div").find("img").first();
    items.push({ title, path: key, cover: abs($img.attr("data-src") || $img.attr("data-image") || $img.attr("src")) });
  });
  return items.slice(0, 30);
}

function extractChapters($) {
  const seen = new Set();
  const chapters = [];
  const baseHost = new URL(CFG.baseUrl).hostname;
  const sels = [
    "ul.list-chapter li a", ".list-chapter a", ".list-chap a", "#chapters a",
    "ul.chapters li a", ".chapter-list a", "a[href*='chuong-']", "a[href*='chapter-']"
  ];
  for (const sel of sels) {
    $(sel).each((_, el) => {
      const $a = $(el);
      const href = $a.attr("href");
      const title = ($a.attr("title") || $a.text() || "").replace(/\s+/g, " ").trim();
      if (!href || !title) return;
      let u;
      try { u = new URL(href, CFG.baseUrl); } catch { return; }
      if (u.hostname !== baseHost) return;
      const p = u.pathname + u.search;
      if (seen.has(p)) return;
      seen.add(p);
      const m = title.match(/(?:chương|chuong|ch\.?)\s*(\d+)/i) || p.match(/(?:chuong|chapter)-(\d+)/i);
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
    ".chap-content", "#vung_doc", "#content", "article .content"
  ];
  for (const sel of sels) {
    const $c = $(sel).first();
    if (!$c.length) continue;
    $c.find("script, style, ins, iframe, .ads, .advertisement, .chapter-nav").remove();
    const txt = $c.text().replace(/\s+/g, " ").trim();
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
      return { state: "ready", html: (title ? "<h1>" + $("<span>").text(title).html() + "</h1>\n" : "") + html };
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
