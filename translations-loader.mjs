import fs from "node:fs";
import path from "node:path";

import { mergeJedCatalog, parsePo, toJedCatalog } from "./generator-lib.mjs";

/**
 * Collect monolithic `lang/po/<locale>.po` AND/OR modular Crowdin
 * `translations/<locale>/{mods,core}/*.po` entries from an AdmZip archive into
 * `output` (`Map<string, JedCatalog>`).
 *
 * Ordering guarantee for modular shards:
 * `mods/*.po` shards are merged BEFORE `core/*.po` shards so base-game `core`
 * translations always win if a `msgid` appears in both.
 */
export function collectTranslationsFromZip(
  archive,
  output,
  { onlyMissingLocales = false } = {},
) {
  const skippedLocales = onlyMissingLocales
    ? new Set(output.keys())
    : new Set();

  const entries = [];
  for (const entry of archive.getEntries()) {
    if (entry.isDirectory) continue;
    const filename = entry.entryName.replaceAll("\\", "/");

    const monoMatch = /(?:^|\/)lang\/po\/([^/]+)\.po$/i.exec(filename);
    if (monoMatch) {
      const language = monoMatch[1];
      if (!skippedLocales.has(language)) {
        entries.push({
          language,
          tier: 2, // monolithic exact release PO wins
          filename,
          entry,
        });
      }
      continue;
    }

    const modMatch =
      /(?:^|\/)translations\/([^/]+)\/(core|mods)\/([^/]+)\.po$/i.exec(
        filename,
      );
    if (modMatch) {
      const [, language, bucket] = modMatch;
      if (!skippedLocales.has(language)) {
        entries.push({
          language,
          tier: bucket.toLowerCase() === "core" ? 1 : 0,
          filename,
          entry,
        });
      }
    }
  }

  entries.sort(
    (a, b) =>
      a.language.localeCompare(b.language) ||
      a.tier - b.tier ||
      a.filename.localeCompare(b.filename),
  );

  for (const item of entries) {
    const parsed = parsePo(item.entry.getData());
    const existing = output.get(item.language);
    if (existing) {
      mergeJedCatalog(existing, parsed);
    } else {
      output.set(item.language, toJedCatalog(parsed));
    }
  }

  return output;
}

/**
 * Load modular `translations/<locale>/{mods,core}/*.po` from a local directory
 * (used for local testing & fixture generation).
 */
export function collectTranslationsFromDirectory(rootDir, output = new Map()) {
  const translationsDir = path.join(rootDir, "translations");
  if (!fs.existsSync(translationsDir)) return output;

  const locales = fs
    .readdirSync(translationsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();

  for (const locale of locales) {
    let catalog = output.get(locale);
    for (const bucket of ["mods", "core"]) {
      const bucketDir = path.join(translationsDir, locale, bucket);
      if (!fs.existsSync(bucketDir)) continue;
      const files = fs
        .readdirSync(bucketDir)
        .filter((f) => f.endsWith(".po"))
        .sort();
      for (const file of files) {
        const parsed = parsePo(fs.readFileSync(path.join(bucketDir, file)));
        if (catalog) {
          mergeJedCatalog(catalog, parsed);
        } else {
          catalog = toJedCatalog(parsed);
          output.set(locale, catalog);
        }
      }
    }
  }

  return output;
}

/**
 * Deep-clone a `Map<string, JedCatalog>` so cached fallback translations can be
 * reused across multiple releases in a single batch without cross-mutating.
 */
export function cloneTranslationsMap(sourceMap) {
  const out = new Map();
  for (const [locale, catalog] of sourceMap) {
    const copy = {};
    for (const [k, v] of Object.entries(catalog)) {
      if (Array.isArray(v)) copy[k] = [...v];
      else if (v && typeof v === "object") copy[k] = { ...v };
      else copy[k] = v;
    }
    out.set(locale, copy);
  }
  return out;
}
