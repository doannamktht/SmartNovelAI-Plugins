#!/usr/bin/env node
/**
 * Clean-Room vBook-to-Nekori API v3 Auto-Converter (MIT License).
 * Converts permissively-licensed, UNENCRYPTED vBook plugin directories (plugin.json + src/*.js)
 * into Nekori API v3 compatible JS plugins using a lightweight cheerio/fetch runtime bridge.
 *
 * Strictly refuses encrypted plugins (encrypt: true) or unlicensed third-party sources.
 */
import fs from "node:fs";
import path from "node:path";

export function convertVbookDirToNekoriV3(vbookDir, options = {}) {
  const manifestPath = path.join(vbookDir, "plugin.json");
  if (!fs.existsSync(manifestPath)) throw new Error("Missing plugin.json in " + vbookDir);
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const meta = manifest.metadata || {};
  if (meta.encrypt === true) {
    throw new Error(`BLOCKED: Plugin ${meta.name || vbookDir} is encrypted (encrypt: true)`);
  }
  const license = options.license || meta.license || "NONE";
  if (options.strictLicense !== false && !["MIT", "Apache-2.0", "BSD-3-Clause", "ISC"].includes(license)) {
    throw new Error(`BLOCKED: License "${license}" is not permissive for redistribution`);
  }

  const scripts = manifest.script || {};
  const readScript = (rel) => (rel && fs.existsSync(path.join(vbookDir, "src", rel))
    ? fs.readFileSync(path.join(vbookDir, "src", rel), "utf8")
    : "");

  const bundle = {
    id: (options.id || meta.source || meta.name || "vbook_plugin").replace(/^https?:\/\//i, "").replace(/[^a-z0-9._-]/gi, "_").toLowerCase(),
    name: meta.name || "Converted Plugin",
    baseUrl: meta.source || "",
    version: String(meta.version || "1.0.0"),
    scripts: {
      home: readScript(scripts.home),
      search: readScript(scripts.search),
      detail: readScript(scripts.detail),
      toc: readScript(scripts.toc),
      chap: readScript(scripts.chap)
    }
  };

  return `// Auto-converted from permissive unencrypted vBook plugin to Nekori API v3 (SmartNovelAI Bridge)
const api = require("@nekori/api/plugin");
const cheerio = require("cheerio");
const BUNDLE = ${JSON.stringify(bundle)};

function wrapEl($, el) {
  const $el = $(el);
  return {
    text: () => $el.text(),
    html: () => $el.html() || "",
    attr: (k) => $el.attr(k) || "",
    select: (sel) => {
      const arr = [];
      $el.find(sel).each((_, n) => arr.push(wrapEl($, n)));
      arr.first = () => arr[0] || null;
      arr.size = () => arr.length;
      return arr;
    },
    selectFirst: (sel) => {
      const f = $el.find(sel).first();
      return f.length ? wrapEl($, f[0]) : null;
    }
  };
}

function createVbookEnv(ctx) {
  let result = null;
  const Response = {
    success(data, next) { result = { ok: true, data, next }; return result; },
    error(msg) { result = { ok: false, error: msg }; return result; }
  };
  const Html = {
    parse(html) {
      const $ = cheerio.load(String(html || ""));
      return wrapEl($, $.root());
    }
  };
  async function vfetch(url, init) {
    const res = await ctx.fetch(url, init);
    const body = await res.text();
    return {
      ok: res.ok,
      status: res.status,
      text: () => body,
      html: () => Html.parse(body),
      json: () => JSON.parse(body)
    };
  }
  return { Response, Html, fetch: vfetch, getResult: () => result };
}

const plugin = api.definePlugin({
  apiVersion: 3,
  id: BUNDLE.id,
  name: BUNDLE.name,
  lang: "Tiếng Việt",
  defaultContentType: "novel",
  assets: { icon: "icon.png" },
  version: BUNDLE.version,
  baseUrl: BUNDLE.baseUrl,
  contentWarning: 1,
  renderHomepage: () => [{ type: "popular" }],
  async search({ ctx, page, query }) {
    if (!BUNDLE.scripts.search) return { items: [], hasNextPage: false };
    const env = createVbookEnv(ctx);
    const fn = new Function("fetch", "Html", "Response", "load", BUNDLE.scripts.search + "; return typeof execute==='function'?execute(arguments[4], arguments[5]):null;");
    await fn(env.fetch, env.Html, env.Response, () => {}, query || "", String(page || 1));
    const list = env.getResult()?.data || [];
    return { items: list.map((x) => ({ title: x.name, path: x.link, cover: x.cover })), hasNextPage: Boolean(env.getResult()?.next) };
  },
  async details({ ctx, path: novelPath }) {
    const env = createVbookEnv(ctx);
    const fnD = new Function("fetch", "Html", "Response", "load", BUNDLE.scripts.detail + "; return typeof execute==='function'?execute(arguments[4]):null;");
    await fnD(env.fetch, env.Html, env.Response, () => {}, novelPath);
    const d = env.getResult()?.data || {};
    const envT = createVbookEnv(ctx);
    const fnT = new Function("fetch", "Html", "Response", "load", BUNDLE.scripts.toc + "; return typeof execute==='function'?execute(arguments[4]):null;");
    await fnT(envT.fetch, envT.Html, envT.Response, () => {}, novelPath);
    const chaps = (envT.getResult()?.data || []).map((c, idx) => ({ title: c.name, path: c.url, number: idx + 1 }));
    return { path: novelPath, title: d.name || "Không rõ tiêu đề", cover: d.cover, summary: d.description || "", authors: d.author ? [d.author] : [], genres: [], status: "Unknown", layout: "flat", chapters: chaps };
  },
  async chapter({ ctx, path: chapPath }) {
    const env = createVbookEnv(ctx);
    const fn = new Function("fetch", "Html", "Response", "load", BUNDLE.scripts.chap + "; return typeof execute==='function'?execute(arguments[4]):null;");
    await fn(env.fetch, env.Html, env.Response, () => {}, chapPath);
    const html = env.getResult()?.data || "";
    return { state: html ? "ready" : "checkpoint", html: String(html) };
  }
});

module.exports = { __esModule: true, default: plugin };
`;
}

if (import.meta.url === `file:///${process.argv[1]?.replace(/\\/g, "/")}`) {
  const dir = process.argv[2];
  if (!dir) {
    console.log("Usage: node tools/vbook-converter.mjs <path-to-unencrypted-permissive-vbook-plugin-dir> [output.js]");
    process.exit(0);
  }
  const code = convertVbookDirToNekoriV3(dir);
  const out = process.argv[3] || path.basename(dir) + ".nekori.js";
  fs.writeFileSync(out, code, "utf8");
  console.log("Converted:", out);
}
