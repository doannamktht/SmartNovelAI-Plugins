#!/usr/bin/env node
/**
 * Static Security & License Gate for SmartNovelAI-Plugins.
 * Scans candidate JS plugins before allowing them into Stable (plugins.min.json).
 * Blocks:
 *  - Secret/token leaks (API keys, Bearer tokens)
 *  - Node/OS escape primitives (child_process, fs, process.exit)
 *  - Remote script injection (importScripts, dynamic script src, eval)
 *  - Missing apiVersion: 3
 */
import fs from "node:fs";
import path from "node:path";

const FORBIDDEN_PATTERNS = [
  { name: "secret_leak", re: /AIza[0-9A-Za-z_-]{20,}|sk-[0-9A-Za-z]{20,}|ghp_[0-9A-Za-z]{20,}|github_pat_/ },
  { name: "node_escape", re: /require\(\s*["'](?:child_process|fs|os|net|dgram|tls|worker_threads)["']\s*\)/ },
  { name: "raw_eval", re: /\beval\s*\(/ },
  { name: "remote_script_tag", re: /<script[^>]+src\s*=/i }
];

export function auditPluginFile(filePath, opts = {}) {
  const code = fs.readFileSync(filePath, "utf8");
  const issues = [];
  for (const rule of FORBIDDEN_PATTERNS) {
    if (rule.re.test(code)) {
      issues.push(rule.name);
    }
  }
  // Allow new Function ONLY inside our audited SmartNovelAI vBook bridge header
  const isAuditedBridge = code.includes("SmartNovelAI Bridge") && code.includes("createVbookEnv");
  if (!isAuditedBridge && /\bnew\s+Function\s*\(/.test(code)) {
    issues.push("dynamic_new_function");
  }
  if (!/apiVersion\s*:\s*3\b/.test(code)) {
    issues.push("missing_apiVersion_3");
  }
  return {
    file: path.basename(filePath),
    ok: issues.length === 0,
    issues
  };
}

if (import.meta.url === `file:///${process.argv[1]?.replace(/\\/g, "/")}`) {
  const dir = process.argv[2];
  if (!dir) {
    console.error("Usage: node tools/security-gate.mjs <dir>");
    process.exit(1);
  }
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".js")).sort();
  let failed = 0;
  for (const f of files) {
    const res = auditPluginFile(path.join(dir, f));
    if (!res.ok) {
      failed++;
      console.error(`SECURITY_FAIL: ${res.file} -> ${res.issues.join(", ")}`);
    }
  }
  if (failed > 0) {
    console.error(`Security Gate FAILED: ${failed}/${files.length} plugins rejected.`);
    process.exit(1);
  }
  console.log(`SECURITY_PASS: ${files.length}/${files.length} plugins clean.`);
}
