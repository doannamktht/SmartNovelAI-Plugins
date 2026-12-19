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
  const srcRoot = path.join(vbookDir, "src");
  const readScript = (rel) => {
    if (!rel) return "";
    const p = path.join(srcRoot, rel);
    return fs.existsSync(p) ? fs.readFileSync(p, "utf8") : "";
  };

  // Recursively inline ALL load("*.js") calls from src/
  const inlineLoads = (code, visited = new Set()) => {
    if (!code) return "";
    return code.replace(/\bload\s*\(\s*["']([^"']+)["']\s*\)\s*;?/g, (_, file) => {
      if (visited.has(file)) return "";
      visited.add(file);
      const sub = readScript(file);
      return sub ? `\n/* inlined: ${file} */\n${inlineLoads(sub, visited)}\n` : "";
    });
  };

  // Fixed-point analysis: ONLY mark functions async if they directly or transitively call fetch(
  const prep = (code) => {
    if (!code) return "";
    let out = inlineLoads(code);
    // Parse declared function names and approximate bodies
    const fnBodies = new Map();
    const fnRe = /\bfunction\s+([A-Za-z0-9_$]+)\s*\([^)]*\)\s*\{/g;
    let m;
    while ((m = fnRe.exec(out)) !== null) {
      const name = m[1];
      let depth = 1, i = m.index + m[0].length;
      while (i < out.length && depth > 0) {
        if (out[i] === "{") depth++;
        else if (out[i] === "}") depth--;
        i++;
      }
      fnBodies.set(name, out.slice(m.index, i));
    }
    const asyncFns = new Set(["execute"]);
    for (const [name, body] of fnBodies) {
      if (/(?<!\.)\bfetch\s*\(/.test(body)) asyncFns.add(name);
    }
    let changed = true;
    while (changed) {
      changed = false;
      for (const [name, body] of fnBodies) {
        if (asyncFns.has(name)) continue;
        for (const af of asyncFns) {
          if (new RegExp(`(?<!\\.)\\b${af}\\s*\\(`).test(body)) {
            asyncFns.add(name);
            changed = true;
            break;
          }
        }
      }
    }
    // Rewrite ONLY asyncFns declarations to async function
    for (const fn of asyncFns) {
      const declRe = new RegExp(`\\b(?<!async\\s)function\\s+${fn}\\s*\\(`, "g");
      out = out.replace(declRe, `async function ${fn}(`);
    }
    // Rewrite fetch( -> await __vfetch(
    out = out.replace(/(?<!await\s)(?<!\.)\bfetch\s*\(/g, "await __vfetch(");
    // Rewrite calls to asyncFns (except execute) -> await fn(
    for (const fn of asyncFns) {
      if (fn === "execute") continue;
      const callRe = new RegExp(`(?<!async\\s+function\\s+)(?<!function\\s+)(?<!await\\s+)(?<!\\.)\\b${fn}\\s*\\(`, "g");
      out = out.replace(callRe, `await ${fn}(`);
    }
    return out;
  };

  const bundle = {
    id: (options.id || meta.source || meta.name || "vbook_plugin").replace(/^https?:\/\//i, "").replace(/[^a-z0-9._-]/gi, "_").toLowerCase(),
    name: meta.name || "Converted Plugin",
    baseUrl: meta.source || "",
    version: String(meta.version || "1.0.0"),
    scripts: {
      home: prep(readScript(scripts.home)),
      search: prep(readScript(scripts.search)),
      detail: prep(readScript(scripts.detail)),
      toc: prep(readScript(scripts.toc)),
      chap: prep(readScript(scripts.chap))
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
    outerHtml: () => $.html($el) || "",
    attr: (k) => $el.attr(k) || "",
    remove: () => { $el.remove(); return wrapEl($, el); },
    select: (sel) => {
      const arr = [];
      $el.find(sel).each((_, n) => arr.push(wrapEl($, n)));
      arr.first = () => arr[0] || null;
      arr.last = () => arr[arr.length - 1] || null;
      arr.get = (i) => arr[i] || null;
      arr.size = () => arr.length;
      arr.text = () => arr.map((x) => x.text()).join(" ").trim();
      arr.html = () => arr.map((x) => x.html()).join("");
      arr.attr = (k) => (arr[0] ? arr[0].attr(k) : "");
      arr.remove = () => { $el.find(sel).remove(); return arr; };
      arr.select = (s2) => {
        const sub = [];
        $el.find(sel).find(s2).each((_, n) => sub.push(wrapEl($, n)));
        sub.first = () => sub[0] || null;
        sub.get = (i) => sub[i] || null;
        sub.size = () => sub.length;
        sub.text = () => sub.map((x) => x.text()).join(" ").trim();
        sub.attr = (k) => (sub[0] ? sub[0].attr(k) : "");
        return sub;
      };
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
    const fn = new Function("__vfetch", "Html", "Response", "load", "BASE_URL", "return (async (q, p) => { " + BUNDLE.scripts.search + "; return typeof execute==='function' ? await execute(q, p) : null; });");
    await fn(env.fetch, env.Html, env.Response, () => {}, BUNDLE.baseUrl)(query || "", String(page || 1));
    const list = env.getResult()?.data || [];
    return { items: list.map((x) => ({ title: x.name, path: x.link, cover: x.cover })), hasNextPage: Boolean(env.getResult()?.next) };
  },
  async details({ ctx, path: novelPath }) {
    const fullUrl = /^https?:\\/\\//i.test(novelPath) ? novelPath : BUNDLE.baseUrl.replace(/\\/$/, "") + "/" + novelPath.replace(/^\\//, "");
    const env = createVbookEnv(ctx);
    const fnD = new Function("__vfetch", "Html", "Response", "load", "BASE_URL", "return (async (u) => { " + BUNDLE.scripts.detail + "; return typeof execute==='function' ? await execute(u) : null; });");
    await fnD(env.fetch, env.Html, env.Response, () => {}, BUNDLE.baseUrl)(fullUrl);
    const d = env.getResult()?.data || {};
    const envT = createVbookEnv(ctx);
    const fnT = new Function("__vfetch", "Html", "Response", "load", "BASE_URL", "return (async (u) => { " + BUNDLE.scripts.toc + "; return typeof execute==='function' ? await execute(u) : null; });");
    await fnT(envT.fetch, envT.Html, envT.Response, () => {}, BUNDLE.baseUrl)(fullUrl);
    const chaps = (envT.getResult()?.data || []).map((c, idx) => ({ title: c.name, path: c.url, number: idx + 1 }));
    return { path: novelPath, title: d.name || "Không rõ tiêu đề", cover: d.cover, summary: d.description || "", authors: d.author ? [d.author] : [], genres: [], status: "Unknown", layout: "flat", chapters: chaps };
  },
  async chapter({ ctx, path: chapPath }) {
    const fullUrl = /^https?:\\/\\//i.test(chapPath) ? chapPath : BUNDLE.baseUrl.replace(/\\/$/, "") + "/" + chapPath.replace(/^\\//, "");
    const env = createVbookEnv(ctx);
    const fn = new Function("__vfetch", "Html", "Response", "load", "BASE_URL", "return (async (u) => { " + BUNDLE.scripts.chap + "; return typeof execute==='function' ? await execute(u) : null; });");
    await fn(env.fetch, env.Html, env.Response, () => {}, BUNDLE.baseUrl)(fullUrl);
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
