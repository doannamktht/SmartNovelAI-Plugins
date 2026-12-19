#!/usr/bin/env node
/**
 * Real Live Tester for Nekori API v3 plugins (NO MOCKS).
 * Executes actual HTTP requests against live websites:
 *   1. Search ("tiên") or Homepage Popular
 *   2. Novel Details + Chapter List
 *   3. Chapter 1 content (Vietnamese text & length check)
 *   4. Chapter 2 content (next chapter navigation & distinct content check)
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import nodeCrypto from "node:crypto";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const ROOT = path.resolve(import.meta.dirname, "..");
const RUNTIME_NM = path.resolve(ROOT, "..", "nekori-app", "js-runtime", "node_modules");
const req = createRequire(import.meta.url);
const cheerio = fs.existsSync(path.join(RUNTIME_NM, "cheerio")) ? req(path.join(RUNTIME_NM, "cheerio")) : req("cheerio");
const NEKORI_SDK_FILE = path.join(RUNTIME_NM, "@nekori", "api", "dist", "sdk.js");
const RealNekoriSdk = fs.existsSync(NEKORI_SDK_FILE) ? await import(pathToFileURL(NEKORI_SDK_FILE).href) : {};

const NekoriApiShim = {
  ...RealNekoriSdk,
  ContentType: RealNekoriSdk.ContentType || { Novel: "novel", Image: "image", Video: "video", Mixed: "mixed" },
  checkResponse(res, label = "") {
    if (!res || !res.ok) {
      throw new Error(`HTTP ${res?.status ?? "ERR"}${label ? ` (${label})` : ""}`);
    }
    return res;
  },
  assertNoChallenge(res, body = "") {
    if (res?.status === 403 || res?.status === 503 || /cf-browser-verification|just a moment|cloudflare/i.test(String(body))) {
      throw new Error("Cloudflare / Challenge detected");
    }
    return body;
  },
  isCloudflareResponse(res, body = "") {
    return res?.status === 403 || res?.status === 503 || /cf-browser-verification|just a moment|cloudflare/i.test(String(body));
  },
  resolveUrl(url, base) {
    if (!url) return "";
    try { return new URL(url, base).href; } catch { return url; }
  },
  definePlugin(def, registerEvents) {
    const handlers = {};
    if (typeof registerEvents === "function") {
      registerEvents({
        handle(evt, fn) { handlers[evt] = fn; },
        on(evt, fn) { handlers[evt] = fn; }
      });
    }
    return { ...def, __handlers: handlers };
  }
};

const NekoriUtilsShim = {
  Buffer,
  NodeCrypto: nodeCrypto,
  crypto: nodeCrypto,
  cleanHtml: (h) => String(h || "").replace(/<script[\s\S]*?<\/script>/gi, "").replace(/<style[\s\S]*?<\/style>/gi, ""),
  stripHtml: (h) => stripHtml(h),
  resolveUrl: NekoriApiShim.resolveUrl,
  checkResponse: NekoriApiShim.checkResponse,
  assertNoChallenge: NekoriApiShim.assertNoChallenge,
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  decodeEntities: (s) => cheerio.load(`<span>${s || ""}</span>`).text(),
  decodeHtmlEntities: (s) => cheerio.load(`<span>${s || ""}</span>`).text(),
  encodeHtmlEntities: (s) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"),
  getUserAgent: () => "Mozilla/5.0 (Linux; Android 15; SM-S948B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  normalizeUrl: NekoriApiShim.resolveUrl,
  absUrl: NekoriApiShim.resolveUrl
};

const NodeHtmlMarkdownShim = {
  NodeHtmlMarkdown: {
    translate: (html) => stripHtml(html)
  }
};

const NekoriCookieShim = {
  get: async () => "",
  set: async () => {},
  getCookie: async () => "",
  getCookies: async () => ({}),
  setCookie: async () => {},
  clearCookies: async () => {},
  parseCookies: () => ({})
};

function stripHtml(html) {
  if (!html) return "";
  return cheerio.load(html).text().replace(/\s+/g, " ").trim();
}

function vietnameseDiacriticRatio(text) {
  if (!text) return 0;
  const matches = text.match(/[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/gi);
  return (matches ? matches.length : 0) / Math.max(1, text.length);
}

function isErrorOrJunkPage(text) {
  const low = text.toLowerCase();
  if (/(404 not found|page not found|trang không tồn tại|không tìm thấy chương|access denied|just a moment|enable javascript and cookies)/i.test(low) && text.length < 1800) {
    return true;
  }
  if (/[\uFFFD]{3,}/.test(text)) return true; // mojibake / broken encoding
  return false;
}

function loadPluginFromFile(filePath) {
  const code = fs.readFileSync(filePath, "utf8");
  const mod = { exports: {} };
  const customRequire = (name) => {
    if (name === "@nekori/api/plugin" || name.startsWith("@nekori/api")) return NekoriApiShim;
    if (name === "@nekori/utils" || name.startsWith("@nekori/utils")) return NekoriUtilsShim;
    if (name === "@nekori/cookie" || name.startsWith("@nekori/cookie")) return NekoriCookieShim;
    if (name === "node-html-markdown") return NodeHtmlMarkdownShim;
    if (name === "cheerio") return cheerio;
    try {
      return req(path.resolve(ROOT, "..", "nekori-app", "js-runtime", "node_modules", name));
    } catch {
      return req(name);
    }
  };
  const sandbox = {
    module: mod,
    exports: mod.exports,
    require: customRequire,
    console: { log() {}, warn() {}, error() {}, debug() {} },
    URL,
    URLSearchParams,
    Headers,
    Response,
    Request,
    TextDecoder,
    TextEncoder,
    Buffer,
    setTimeout,
    clearTimeout,
    atob: (s) => Buffer.from(s, "base64").toString("binary"),
    btoa: (s) => Buffer.from(s, "binary").toString("base64"),
    fetch: globalThis.fetch
  };
  vm.runInNewContext(code, sandbox, { filename: path.basename(filePath), timeout: 10000 });
  const exported = mod.exports.default || mod.exports;
  return typeof exported === "function" ? exported() : exported;
}

function createCtx(baseUrl) {
  return {
    baseUrl: baseUrl.replace(/\/$/, ""),
    settings: {},
    async fetch(url, init = {}) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 14000);
      try {
        const headers = {
          "User-Agent": "Mozilla/5.0 (Linux; Android 15; SM-S948B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
          "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "vi-VN,vi;q=0.9,en;q=0.8",
          ...(init.headers || {})
        };
        const fullUrl = /^https?:\/\//i.test(url) ? url : new URL(url, baseUrl).href;
        return await fetch(fullUrl, { ...init, headers, signal: controller.signal, redirect: "follow" });
      } finally {
        clearTimeout(timer);
      }
    }
  };
}

async function testOnePlugin(filePath, meta = {}) {
  const started = Date.now();
  const result = {
    file: path.basename(filePath),
    id: meta.id || path.basename(filePath, ".js"),
    name: meta.name || path.basename(filePath, ".js"),
    baseUrl: meta.baseUrl || "",
    status: "ERROR",
    reason: "",
    latencyMs: 0,
    searchCount: 0,
    sampleNovel: "",
    chapterCount: 0,
    ch1Chars: 0,
    ch2Chars: 0,
    vietnameseOk: false,
    ch1Preview: ""
  };

  try {
    const plugin = loadPluginFromFile(filePath);
    if (!plugin || plugin.apiVersion !== 3) {
      result.status = "INVALID_API";
      result.reason = `apiVersion=${plugin?.apiVersion}`;
      return result;
    }
    result.id = plugin.id || result.id;
    result.name = plugin.name || result.name;
    result.baseUrl = plugin.baseUrl || result.baseUrl;

    const ctx = createCtx(result.baseUrl);

    // Step 1: Search ("tiên") -> fallback HomepageAction
    let items = [];
    if (typeof plugin.search === "function") {
      try {
        const sRes = await plugin.search({ ctx, page: 1, query: "tiên", filters: {} });
        items = sRes?.items || [];
      } catch (e) {
        result.reason = `search_err: ${e.message}`;
      }
    }
    if (!items.length && plugin.__handlers?.[NekoriApiShim.NekoriEvents.HomepageAction]) {
      try {
        const hRes = await plugin.__handlers[NekoriApiShim.NekoriEvents.HomepageAction]({
          ctx, page: 1, action: { type: "popular" }, type: "popular"
        });
        items = hRes?.items || [];
      } catch (e) {
        if (!result.reason) result.reason = `home_err: ${e.message}`;
      }
    }
    result.searchCount = items.length;
    if (!items.length) {
      result.status = "NO_ITEMS";
      result.reason = result.reason || "Search & Homepage returned 0 items (likely CF or changed HTML)";
      return result;
    }

    // Step 2: Novel Details + Chapter List (try up to 3 novels to find one with >= 2 chapters)
    let chapters = [];
    for (const candidate of items.slice(0, 3)) {
      result.sampleNovel = candidate.title || candidate.path;
      const details = await plugin.details({ ctx, path: candidate.path });
      let chs = details?.chapters || [];
      if (!chs.length && typeof plugin.getChapterPage === "function") {
        const cp = await plugin.getChapterPage({ ctx, path: candidate.path, page: 1 });
        chs = cp?.chapters || [];
      }
      if (chs.length >= 2) {
        chapters = chs;
        break;
      }
      if (chs.length > chapters.length) chapters = chs;
    }
    result.chapterCount = chapters.length;
    if (chapters.length < 1) {
      result.status = "NO_CHAPTERS";
      result.reason = "Details returned 0 chapters";
      return result;
    }

    // Step 3: Chapter 1 content
    const ch1Res = await plugin.chapter({ ctx, path: chapters[0].path });
    if (ch1Res?.state === "checkpoint" || ch1Res?.noCache) {
      result.status = "CHECKPOINT_CF";
      result.reason = ch1Res?.message || "Checkpoint / Cloudflare required";
      return result;
    }
    const ch1Html = ch1Res?.html || "";
    const ch1Text = stripHtml(ch1Html);
    result.ch1Chars = ch1Text.length;
    const viRatio1 = vietnameseDiacriticRatio(ch1Text);
    result.vietnameseOk = viRatio1 >= 0.04 && !isErrorOrJunkPage(ch1Text);
    result.ch1Preview = ch1Text.slice(0, 140);
    if (ch1Text.length < 600 || !result.vietnameseOk) {
      result.status = "CHAPTER_QUALITY_FAIL";
      result.reason = `ch1Chars=${ch1Text.length}, viRatio=${(viRatio1 * 100).toFixed(1)}%, junk=${isErrorOrJunkPage(ch1Text)}`;
      return result;
    }

    // Step 4: Next Chapter (Chapter 2) — must be distinct & valid prose
    if (chapters.length < 2) {
      result.status = "SINGLE_CHAPTER_ONLY";
      result.reason = "Fewer than 2 chapters available for next-chapter verification";
      return result;
    }
    const ch2Res = await plugin.chapter({ ctx, path: chapters[1].path });
    const ch2Text = stripHtml(ch2Res?.html || "");
    result.ch2Chars = ch2Text.length;
    const viRatio2 = vietnameseDiacriticRatio(ch2Text);
    const samePrefix = ch1Text.slice(0, 200) === ch2Text.slice(0, 200);
    if (ch2Text.length < 500 || viRatio2 < 0.04 || isErrorOrJunkPage(ch2Text) || samePrefix) {
      result.status = "NEXT_CH_FAIL";
      result.reason = `ch2Chars=${ch2Text.length}, viRatio=${(viRatio2 * 100).toFixed(1)}%, samePrefix=${samePrefix}`;
      return result;
    }

    result.status = "LIVE_PASS";
    result.reason = "OK";
    return result;
  } catch (err) {
    result.status = "ERROR";
    result.reason = err?.message || String(err);
    return result;
  } finally {
    result.latencyMs = Date.now() - started;
  }
}

async function runBatch(dirPath, outJsonPath) {
  const files = fs.readdirSync(dirPath).filter((f) => f.endsWith(".js")).sort();
  const manifestPath = path.join(dirPath, "vi_novels_manifest.json");
  const metaMap = new Map();
  if (fs.existsSync(manifestPath)) {
    for (const m of JSON.parse(fs.readFileSync(manifestPath, "utf8"))) {
      metaMap.set(m.localFile, m);
    }
  }

  console.log(`Live-testing ${files.length} plugins in ${dirPath}...`);
  const results = [];
  const CONCURRENCY = 5;
  let idx = 0;

  async function worker() {
    while (idx < files.length) {
      const i = idx++;
      const f = files[i];
      const r = await testOnePlugin(path.join(dirPath, f), metaMap.get(f) || {});
      results[i] = r;
      const icon = r.status === "LIVE_PASS" ? "PASS" : r.status;
      console.log(`  [${icon.padEnd(13)}] ${r.id.padEnd(22)} | ${String(r.ch1Chars).padStart(5)}c / ${String(r.ch2Chars).padStart(5)}c | ${r.latencyMs}ms | ${r.reason.slice(0, 60)}`);
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
  fs.mkdirSync(path.dirname(outJsonPath), { recursive: true });
  fs.writeFileSync(outJsonPath, JSON.stringify(results, null, 2));

  const passed = results.filter((r) => r.status === "LIVE_PASS");
  console.log(`\nSummary: ${passed.length}/${results.length} LIVE_PASS`);
}

const targetDir = process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, "upstream", "nekori-vi");
const outFile = process.argv[3] ? path.resolve(process.argv[3]) : path.join(ROOT, "reports", "upstream_live_test.json");
runBatch(targetDir, outFile).catch((e) => { console.error(e); process.exit(1); });
