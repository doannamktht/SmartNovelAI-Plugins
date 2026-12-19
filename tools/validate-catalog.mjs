#!/usr/bin/env node
/**
 * Validates plugins.min.json using SmartNovelAI / Nekori's EXACT catalog validator
 * (@nekori/api/dist/catalog/validation.js -> catalogEntry) when running locally in workspace,
 * with a strict 1:1 schema fallback when running standalone in GitHub Actions CI.
 */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = path.resolve(import.meta.dirname, "..");
const VALIDATION_JS = path.resolve(
  ROOT, "..", "nekori-app", "js-runtime", "node_modules", "@nekori", "api", "dist", "catalog", "validation.js"
);
const CATALOG_PATH = process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, "plugins.min.json");

function isValidHttpUrl(v) {
  if (typeof v !== "string" || !v.trim()) return false;
  try {
    const u = new URL(v);
    return (u.protocol === "http:" || u.protocol === "https:") && Boolean(u.hostname);
  } catch {
    return false;
  }
}

function fallbackValidateEntry(entry) {
  if (!entry || typeof entry !== "object") throw new Error("Catalog entry must be an object");
  if (entry.apiVersion !== 3) throw new Error("Catalog apiVersion must be 3");
  for (const k of ["id", "name", "version", "lang"]) {
    if (typeof entry[k] !== "string" || !entry[k].trim()) throw new Error(`Missing or blank ${k}`);
  }
  if (entry.id.includes("/") || entry.id.includes("\\") || entry.id === "." || entry.id === "..") {
    throw new Error("Plugin id must be one safe path component");
  }
  if (!["novel", "image", "video", "mixed"].includes(entry.defaultContentType)) {
    throw new Error("Invalid defaultContentType");
  }
  if (![0, 1, 2, 3].includes(entry.contentWarning)) {
    throw new Error("Invalid contentWarning");
  }
  if (!isValidHttpUrl(entry.baseUrl)) throw new Error("Catalog baseUrl must be a valid HTTP(S) URL");
  if (!isValidHttpUrl(entry.url)) throw new Error("Catalog download URL must be a valid HTTP(S) URL");
  if (!entry.assets || typeof entry.assets !== "object") throw new Error("Catalog assets must be an object");
  if (!isValidHttpUrl(entry.assets.iconUrl)) throw new Error("Catalog icon URL must be a nonblank string");
  return entry;
}

let validator = fallbackValidateEntry;
let mode = "standalone-ci";
if (fs.existsSync(VALIDATION_JS)) {
  const { catalogEntry } = await import(pathToFileURL(VALIDATION_JS).href);
  validator = (e) => {
    const norm = catalogEntry(e, false);
    catalogEntry(norm, true);
    return norm;
  };
  mode = "@nekori/api";
}

const raw = JSON.parse(fs.readFileSync(CATALOG_PATH, "utf8"));
if (!Array.isArray(raw) || raw.length === 0) {
  throw new Error("Catalog must be a non-empty JSON array");
}

const seenIds = new Set();
for (let i = 0; i < raw.length; i++) {
  const entry = raw[i];
  try {
    const normalized = validator(entry);
    if (seenIds.has(normalized.id)) throw new Error(`Duplicate plugin id: ${normalized.id}`);
    seenIds.add(normalized.id);
  } catch (err) {
    console.error(`CATALOG_FAIL at Plugin entry ${i} (${entry?.id || "unknown"}): ${err.message}`);
    process.exit(1);
  }
}

console.log(`CATALOG_PASS (${mode}): ${raw.length}/${raw.length} entries validated in ${path.basename(CATALOG_PATH)}`);
