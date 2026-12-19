#!/usr/bin/env node
/**
 * V2.2 Deep Diagnostic & MIT Conversion Inspector:
 *  1. Checks real GitHub Actions run status on doannamktht/SmartNovelAI-Plugins
 *  2. Inspects MIT-licensed qsang2025/Qsang_vbook (143 entries) for VI novel plugins & convertibility
 *  3. Diagnoses CMS / HTML structure of every genuine VI novel site among the 50 non-PASS alive sites
 *  4. Re-probes the 58 DEAD_OR_UNREACHABLE domains with retry & exact error classification
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const ROOT = path.resolve(import.meta.dirname, "..");
const RUNTIME_NM = path.resolve(ROOT, "..", "nekori-app", "js-runtime", "node_modules");
const cheerio = createRequire(import.meta.url)(path.join(RUNTIME_NM, "cheerio"));

const UA = "Mozilla/5.0 (Linux; Android 15; SM-S948B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

const NON_VI_NOVEL_PATTERNS = /youtube|github|missav|vlxx|viet69|sex|cogiaothao|truyennung|tsumino|madou|balbums|hhkungfu|hhtq|hhpanda|hhhtq|phimai|otofun|vnexpress|chillaudio|wuxiaworld|ciweimao|tadu|dingdian|xinyushuwu|faloo|novelbuddy|saltyvixen|bizqnorh|cnnovel|lonoapp/i;

async function fetchTimed(url, ms = 10000) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(url, { headers: { "User-Agent": UA, "Accept-Language": "vi-VN,vi;q=0.9" }, signal: c.signal, redirect: "follow" });
    const text = await r.text();
    return { ok: r.ok, status: r.status, url: r.url, text };
  } catch (e) {
    return { ok: false, status: 0, url, text: "", error: e?.cause?.code || e?.name || e.message };
  } finally { clearTimeout(t); }
}

async function checkGhActions() {
  const r = await fetchTimed("https://api.github.com/repos/doannamktht/SmartNovelAI-Plugins/actions/runs?per_page=5", 10000);
  if (!r.ok) return { ok: false, status: r.status };
  const data = JSON.parse(r.text);
  return {
    totalRuns: data.total_count || 0,
    latest: (data.workflow_runs || []).slice(0, 3).map((w) => ({
      id: w.id, name: w.name, status: w.status, conclusion: w.conclusion, headSha: w.head_sha?.slice(0, 7), url: w.html_url
    }))
  };
}

async function inspectQsangMit() {
  const r = await fetchTimed("https://raw.githubusercontent.com/qsang2025/Qsang_vbook/main/plugin.json", 10000);
  const r2 = r.ok ? r : await fetchTimed("https://raw.githubusercontent.com/qsang2025/Qsang_vbook/master/plugin.json", 10000);
  if (!r2.ok) return { error: `HTTP ${r2.status}` };
  const json = JSON.parse(r2.text);
  const list = Array.isArray(json?.data) ? json.data : [];
  const viNovels = list.filter((x) => {
    const type = (x.type || "").toLowerCase();
    const loc = (x.locale || "").toLowerCase();
    const hay = `${x.name} ${x.source} ${x.description || ""}`.toLowerCase();
    if (type && type !== "novel") return false;
    if (NON_VI_NOVEL_PATTERNS.test(hay)) return false;
    return loc.includes("vi") || /truyen|sach|viet|convert|metruyen|wikidich|sangtacviet|hako|tangthuvien|sstruyen|wetruyen|dtruyen/i.test(hay);
  });
  return {
    totalInQsang: list.length,
    viNovelCount: viNovels.length,
    encryptedCount: viNovels.filter((x) => x.encrypt).length,
    sampleViNovels: viNovels.map((x) => ({ name: x.name, source: x.source, path: x.path, encrypt: Boolean(x.encrypt) }))
  };
}

function fingerprintSite(html, url) {
  const $ = cheerio.load(html);
  const clues = [];
  if (/__NEXT_DATA__|\/_next\/static/i.test(html)) clues.push("NEXT_JS_SSR_SPA");
  if (/wp-content|wp-includes/i.test(html)) clues.push("WORDPRESS");
  if (/wp-manga|madara/i.test(html)) clues.push("WP_MADARA");
  if (/list-truyen|truyen-title|chapter-c/i.test(html)) clues.push("TRUYENFULL_CLONE");
  if (/nuxt|__NUXT__/i.test(html)) clues.push("NUXT_SPA");
  if (/livewire|csrf-token/i.test(html)) clues.push("LARAVEL");
  const h1 = $("h1").first().text().trim().slice(0, 60);
  const title = $("title").text().trim().slice(0, 60);
  const sampleLinks = [];
  $("a[href]").each((_, el) => {
    const href = $(el).attr("href") || "";
    const txt = $(el).text().replace(/\s+/g, " ").trim();
    if (txt.length >= 6 && txt.length <= 80 && !href.startsWith("#") && !href.startsWith("javascript")) {
      if (sampleLinks.length < 6) sampleLinks.push({ txt: txt.slice(0, 40), href: href.slice(0, 70) });
    }
  });
  return { title, h1, clues, htmlLen: html.length, sampleLinks };
}

async function main() {
  console.log("1. Checking GitHub Actions live runs...");
  const ghActions = await checkGhActions();
  console.log("   GitHub Actions:", JSON.stringify(ghActions));

  console.log("2. Inspecting MIT repo qsang2025/Qsang_vbook...");
  const qsang = await inspectQsangMit();
  console.log(`   Qsang_vbook: total=${qsang.totalInQsang}, viNovels=${qsang.viNovelCount}, encrypted=${qsang.encryptedCount}`);

  const audit151 = JSON.parse(fs.readFileSync(path.join(ROOT, "reports", "vi_151_domain_audit.json"), "utf8"));
  const aliveAll = audit151.audit.filter((a) => a.status === "ACTIVE_OK" || a.status === "REDIRECTED_DOMAIN_ALIVE");
  const genuineViAlive = aliveAll.filter((a) => !NON_VI_NOVEL_PATTERNS.test(`${a.name} ${a.finalUrl}`));
  const nonNovelAlive = aliveAll.filter((a) => NON_VI_NOVEL_PATTERNS.test(`${a.name} ${a.finalUrl}`));
  console.log(`3. Alive breakdown (56 total): ${genuineViAlive.length} genuine VI novel candidates | ${nonNovelAlive.length} non-novel/NSFW/foreign/video`);

  const cmsDiag = [];
  for (const s of genuineViAlive) {
    const r = await fetchTimed(s.finalUrl, 9000);
    if (!r.ok) {
      cmsDiag.push({ name: s.name, url: s.finalUrl, error: r.error || `HTTP_${r.status}` });
    } else {
      cmsDiag.push({ name: s.name, url: r.url, ...fingerprintSite(r.text, r.url) });
    }
  }

  console.log("4. Re-probing 58 DEAD_OR_UNREACHABLE domains with retry & exact error cause...");
  const deadList = audit151.audit.filter((a) => a.status === "DEAD_OR_UNREACHABLE");
  const deadDiag = [];
  let idx = 0;
  async function deadWorker() {
    while (idx < deadList.length) {
      const d = deadList[idx++];
      let r = await fetchTimed(d.source, 9000);
      if (!r.ok) r = await fetchTimed(d.source, 11000); // 2nd retry
      let cause = "ALIVE_ON_RETRY";
      if (!r.ok) {
        if (r.status >= 500) cause = `SERVER_ERROR_${r.status}`;
        else if (r.status === 403 || r.status === 503) cause = `BLOCKED_OR_CF_${r.status}`;
        else if (r.status >= 400) cause = `CLIENT_ERROR_${r.status}`;
        else if (/ENOTFOUND|EAI_AGAIN/i.test(String(r.error))) cause = "DNS_NXDOMAIN";
        else if (/AbortError/i.test(String(r.error))) cause = "TIMEOUT_2X";
        else if (/CERT|SSL|TLS|UNABLE_TO_VERIFY/i.test(String(r.error))) cause = "TLS_CERT_ERROR";
        else if (/ECONNREFUSED|ECONNRESET|UND_ERR/i.test(String(r.error))) cause = "CONN_RESET_OR_BLOCKED";
        else cause = `NET_ERR_${r.error}`;
      }
      deadDiag.push({ name: d.name, source: d.source, cause, httpStatus: r.status, finalUrl: r.url });
    }
  }
  await Promise.all(Array.from({ length: 10 }, () => deadWorker()));

  const deadCounts = {};
  for (const x of deadDiag) deadCounts[x.cause] = (deadCounts[x.cause] || 0) + 1;
  console.log("   Dead re-probe classification:", JSON.stringify(deadCounts));

  const out = {
    generatedAt: new Date().toISOString(),
    ghActions,
    qsang,
    aliveClassification: {
      totalAlive: aliveAll.length,
      genuineViNovelCount: genuineViAlive.length,
      nonNovelOrNsfwOrForeignCount: nonNovelAlive.length,
      nonNovelList: nonNovelAlive.map((x) => `${x.name} (${x.finalUrl})`)
    },
    cmsDiag,
    deadReprobeSummary: deadCounts,
    deadDiag
  };
  fs.writeFileSync(path.join(ROOT, "reports", "v22_deep_audit.json"), JSON.stringify(out, null, 2));
  console.log("Saved reports/v22_deep_audit.json");
}

main().catch((e) => { console.error(e); process.exit(1); });
