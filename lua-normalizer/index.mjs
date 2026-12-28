import { spawn } from "node:child_process";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

import { isPlainObject, normText } from "./helpers.mjs";
import * as normCreatures from "./norm-creatures-character.mjs";
import * as normItems from "./norm-items.mjs";
import * as normRecipes from "./norm-recipes-construction.mjs";
import * as normWorld from "./norm-world-vehicles.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LUA_EXTRACTOR_PATH = path.resolve(__dirname, "..", "lua-extractor.lua");

const DOMAIN_MODULES = [
  normItems,
  normRecipes,
  normCreatures,
  normWorld,
];

function resetAllDomainStates() {
  for (const mod of DOMAIN_MODULES) {
    if (typeof mod.resetDomainState === "function") {
      mod.resetDomainState();
    }
  }
}

/**
 * Recursively strip `"__lua_fn__"` sentinels and convert any residual
 * `{ __t: "s"|"p"|"g", ... }` text markers into CDDA `Translation` values.
 */
function sanitizeFinalObject(val) {
  if (val === "__lua_fn__") return undefined;
  if (Array.isArray(val)) {
    const out = [];
    for (const elem of val) {
      const cleaned = sanitizeFinalObject(elem);
      if (cleaned !== undefined) out.push(cleaned);
    }
    return out;
  }
  if (isPlainObject(val)) {
    if (val.__t === "s" || val.__t === "p" || val.__t === "g") {
      return normText(val);
    }
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      const cleaned = sanitizeFinalObject(v);
      if (cleaned !== undefined) {
        out[k] = cleaned;
      }
    }
    return out;
  }
  return val;
}

function canonicalTypeBucket(type) {
  if (typeof type !== "string") return "";
  return type;
}

function computeIdentityKeys(obj) {
  if (!isPlainObject(obj) || typeof obj.type !== "string") return [];
  const bucket = canonicalTypeBucket(obj.type);

  // Mapgen records are additive / multi-variant and never replace by id
  if (bucket === "mapgen" || bucket === "MIGRATION") return [];

  if (
    (bucket === "recipe" || bucket === "uncraft" || bucket === "practice") &&
    typeof obj.result === "string"
  ) {
    const recipeKey =
      obj.result +
      (obj.variant && !obj.abstract ? `_${obj.variant}` : "") +
      (obj.id_suffix ? `_${obj.id_suffix}` : "");
    return [`${bucket}\0${recipeKey}`];
  }

  if (bucket === "monstergroup" && typeof obj.name === "string") {
    // Notice multiple monstergroup declarations with the same `name` are additive in CDDA/CCB
    // (`CddaData` and `Monster.svelte` inspect all entries or merged groups), except explicit replace.
    return [`${bucket}\0${obj.name}`];
  }

  if (typeof obj.abstract === "string") {
    return [`${bucket}#abstract\0${obj.abstract}`];
  }

  if (typeof obj.id === "string") {
    return [`${bucket}\0${obj.id}`];
  }
  if (Array.isArray(obj.id)) {
    return obj.id
      .filter((x) => typeof x === "string")
      .map((id) => `${bucket}\0${id}`);
  }
  return [];
}

function isInPlaceUpdateRecord(rec, obj) {
  const op = rec?.op ?? "";
  const kind = String(rec?.kind ?? "");
  if (
    op === "replace" ||
    op === "upsert" ||
    op === "edit" ||
    op === "merge_requirement" ||
    op === "patch_overmap_terrain" ||
    op === "patch_construction" ||
    op === "patch_recipe_category" ||
    op === "upsert_uncraft" ||
    kind.startsWith("upsert_") ||
    kind.startsWith("edit_")
  ) {
    return true;
  }
  if (
    typeof obj?.id === "string" &&
    typeof obj?.["copy-from"] === "string" &&
    obj.id === obj["copy-from"]
  ) {
    return true;
  }
  return false;
}

function mergeSelfCopyOverride(prev, next, rec) {
  const merged = { ...prev };
  const calls = Array.isArray(rec?.calls) ? rec.calls : [];
  if (calls.some((c) => Array.isArray(c) && c[0] === "clear_use_actions")) {
    delete merged.use_action;
  }
  if (calls.some((c) => Array.isArray(c) && c[0] === "clear_flags")) {
    delete merged.flags;
  }
  if (calls.some((c) => Array.isArray(c) && c[0] === "clear_melee_damage")) {
    delete merged.melee_damage;
  }

  for (const [k, v] of Object.entries(next)) {
    if (k === "copy-from" && v === prev.id) {
      // Preserve `prev["copy-from"]` (or omit if `prev` had none) so `CddaData._flatten`
      // never encounters a self-referential `parent === obj` cycle!
      continue;
    }
    merged[k] = v;
  }
  return merged;
}

/**
 * Normalize an array or async iterable of parsed NDJSON records from `lua-extractor.lua`,
 * merging onto `initialObjects` (if any `.json` objects preceded Lua).
 */
export async function normalizeLuaRecordStream(recordIterable, initialObjects = []) {
  resetAllDomainStates();

  const output = [];
  const indexByKey = new Map();

  for (const jsonObj of initialObjects) {
    const idx = output.length;
    output.push(jsonObj);
    for (const key of computeIdentityKeys(jsonObj)) {
      indexByKey.set(key, idx);
    }
  }

  for await (const rec of recordIterable) {
    let normalized = null;
    for (const mod of DOMAIN_MODULES) {
      normalized = mod.normalizeDomainRecord(rec);
      if (normalized !== null && normalized !== undefined) {
        break;
      }
    }
    if (!normalized) continue;

    const items = Array.isArray(normalized) ? normalized : [normalized];
    for (const rawItem of items) {
      if (!isPlainObject(rawItem) || typeof rawItem.type !== "string") continue;
      const obj = sanitizeFinalObject(rawItem);
      const keys = computeIdentityKeys(obj);
      const isUpdate = isInPlaceUpdateRecord(rec, obj);

      if (isUpdate && keys.length === 1 && indexByKey.has(keys[0])) {
        const prevIdx = indexByKey.get(keys[0]);
        const prev = output[prevIdx];
        const isSelfCopy =
          (typeof obj.id === "string" && obj["copy-from"] === obj.id) ||
          rec.op === "edit" ||
          String(rec.kind ?? "").startsWith("edit_") ||
          rec.op === "patch_overmap_terrain";
        output[prevIdx] = isSelfCopy
          ? mergeSelfCopyOverride(prev, obj, rec)
          : obj;
        continue;
      }

      // Guard against accidental self-copy even when no prior entry existed
      if (typeof obj.id === "string" && obj["copy-from"] === obj.id) {
        delete obj["copy-from"];
      }

      const idx = output.length;
      output.push(obj);
      for (const key of keys) {
        indexByKey.set(key, idx);
      }
    }
  }

  return output;
}

/**
 * Execute `lua5.4 lua-extractor.lua <repoRoot>` with `manifestLines` on stdin,
 * stream NDJSON output, and return normalized CCB-GUIDE gameData objects.
 */
export async function extractLuaGameData(
  repoRoot,
  manifestLines,
  initialObjects = [],
) {
  if (!manifestLines || manifestLines.length === 0) {
    return [...initialObjects];
  }

  const luaBin = process.env.LUA_BIN || "lua5.4";
  const child = spawn(luaBin, [LUA_EXTRACTOR_PATH, repoRoot], {
    stdio: ["pipe", "pipe", "pipe"],
  });

  let stderrText = "";
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk) => {
    stderrText += chunk;
  });

  const exitPromise = new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else {
        reject(
          new Error(
            `lua-extractor.lua exited with code ${code}: ${stderrText.trim()}`,
          ),
        );
      }
    });
  });

  child.stdin.end(`${manifestLines.join("\n")}\n`);

  const rl = readline.createInterface({
    input: child.stdout,
    crlfDelay: Infinity,
  });

  async function* parsedRecords() {
    for await (const line of rl) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      yield JSON.parse(trimmed);
    }
  }

  const objects = await normalizeLuaRecordStream(
    parsedRecords(),
    initialObjects,
  );
  await exitPromise;
  return objects;
}
