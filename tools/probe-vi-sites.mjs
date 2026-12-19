#!/usr/bin/env node
/**
 * Probes candidate Vietnamese convert novel domains to discover live, non-Cloudflare sites
 * for clean-room Template Generator expansion (Batch 2).
 */
const CANDIDATES = [
  "https://bachngocsach.com.vn",
  "https://truyenfull.io",
  "https://truyenfull.com",
  "https://truyenchuhay.vn",
  "https://truyendocviet.vn",
  "https://truyenvn.me",
  "https://metruyenchu.com.vn",
  "https://truyenhd.org",
  "https://webtruyen.com",
  "https://truyencv.net",
  "https://truyenyy.pro",
  "https://truyenconvert.net",
  "https://truyen35.vn",
  "https://truyendich.net",
  "https://nhasachmienphi.com",
  "https://truyenplus.vn",
  "https://truyencuatui.net",
  "https://truyenhay.vn",
  "https://docln.net",
  "https://truyenqq.com"
];

async function probe(url) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), 8000);
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Linux; Android 15; SM-S948B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
        "Accept-Language": "vi-VN,vi;q=0.9"
      },
      signal: c.signal,
      redirect: "follow"
    });
    const text = await res.text();
    const cf = res.status === 403 || res.status === 503 || /cf-browser-verification|just a moment/i.test(text);
    const title = (text.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "").replace(/\s+/g, " ").trim().slice(0, 60);
    console.log(`${res.ok && !cf ? "[ALIVE]" : "[BLOCK]"} ${res.status} ${url.padEnd(32)} -> ${res.url} | ${title}`);
  } catch (e) {
    console.log(`[DEAD ] ERR ${url.padEnd(32)} -> ${e.message.slice(0, 50)}`);
  } finally {
    clearTimeout(t);
  }
}

await Promise.all(CANDIDATES.map(probe));
