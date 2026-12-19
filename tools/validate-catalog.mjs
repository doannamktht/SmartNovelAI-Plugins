#!/usr/bin/env node
/**
 * Validates plugins.min.json using SmartNovelAI / Nekori's EXACT catalog validator
 * (@nekori/api/dist/catalog/validation.js -> catalogEntry).
 * Exits non-zero if ANY entry fails validation.
 */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = path.resolve(import.meta.dirname, "..");
const VALIDATION_JS = path.resolve(
  ROOT, "..", "nekori-app", "js-runtime", "node_modules", "@nekori", "api", "dist", "catalog", "validation.js"
);
const CATALOG_PATH = process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, "plugins.min.json");

const { catalogEntry } = await import(pathToFileURL(VALIDATION_JS).href);

const raw = JSON.parse(fs.readFileSync(CATALOG_PATH, "utf8"));
if (!Array.isArray(raw) || raw.length === 0) {
  throw new Error("Catalog must be a non-empty JSON array");
}

const seenIds = new Set();
for (let i = 0; i < raw.length; i++) {
  const entry = raw[i];
  try {
    // Run BOTH strict authored validation (canonical=false) and canonical cache validation (canonical=true)
    const normalized = catalogEntry(entry, false);
    catalogEntry(normalized, true);
    if (seenIds.has(normalized.id)) {
      throw new Error(`Duplicate plugin id: ${normalized.id}`);
    }
    seenIds.add(normalized.id);
  } catch (err) {
    console.error(`CATALOG_FAIL at Plugin entry ${i} (${entry?.id || "unknown"}): ${err.message}`);
    process.exit(1);
  }
}

console.log(`CATALOG_PASS: ${raw.length}/${raw.length} entries validated with SmartNovelAI @nekori/api catalogEntry()`);
