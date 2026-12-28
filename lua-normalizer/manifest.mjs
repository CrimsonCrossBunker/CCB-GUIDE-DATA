import fs from "node:fs";
import path from "node:path";

const LUA_SUFFIX = ".data.lua";
const JSON_SUFFIX = ".json";
const PART_MARKER = ".data-part-";
const UINT32_MAX = 0xffffffff;

/**
 * Compute CCB's `slot_order` tuple `(stem + ".json", position, isLua)` from
 * `src/domains/systems/filesystem.cpp:get_ordered_mod_data_files`.
 */
export function computeSlotOrder(filePath) {
  const base = path.posix.basename(filePath);
  const isLua = base.endsWith(LUA_SUFFIX);
  const suffix = isLua ? LUA_SUFFIX : JSON_SUFFIX;
  let stem = base.slice(0, base.length - suffix.length);
  let position = isLua ? UINT32_MAX : 0;

  const partIdx = stem.lastIndexOf(PART_MARKER);
  if (partIdx !== -1) {
    const digits = stem.slice(partIdx + PART_MARKER.length);
    if (/^\d{6}$/.test(digits)) {
      position = Number(digits) + 1;
      stem = stem.slice(0, partIdx);
    }
  }
  return {
    slotName: `${stem}.json`,
    position,
    isLua: isLua ? 1 : 0,
  };
}

function compareLexical(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function compareSlotOrder(lhsPath, rhsPath) {
  const a = computeSlotOrder(lhsPath);
  const b = computeSlotOrder(rhsPath);
  return (
    compareLexical(a.slotName, b.slotName) ||
    a.position - b.position ||
    a.isLua - b.isLua ||
    compareLexical(lhsPath, rhsPath)
  );
}

/**
 * Exact JavaScript port of CCB's `get_ordered_mod_data_files(root_path, exclude_interactions)`:
 * BFS directory traversal (lexically sorted subdirectories per level) with per-directory
 * `slot_order` sorting of `.json` and `.data.lua` files.
 */
export function getOrderedModDataFiles(
  repoRoot,
  relRoot,
  { excludeInteractions = true } = {},
) {
  const startAbs = path.join(repoRoot, relRoot);
  if (!fs.existsSync(startAbs) || !fs.statSync(startAbs).isDirectory()) {
    return [];
  }

  const results = [];
  const dirQueue = [relRoot.replaceAll("\\", "/")];

  for (let qi = 0; qi < dirQueue.length; qi++) {
    const currentRel = dirQueue[qi];
    if (
      excludeInteractions &&
      currentRel.split("/").includes("mod_interactions")
    ) {
      continue;
    }

    const currentAbs = path.join(repoRoot, currentRel);
    const entries = fs.readdirSync(currentAbs, { withFileTypes: true });
    const subDirs = [];
    const matchedFiles = [];

    for (const entry of entries) {
      const childRel = `${currentRel}/${entry.name}`;
      if (
        excludeInteractions &&
        (entry.name === "mod_interactions" ||
          childRel.includes("mod_interactions"))
      ) {
        continue;
      }
      if (entry.isDirectory()) {
        subDirs.push(childRel);
      } else if (entry.isFile()) {
        if (
          entry.name.endsWith(JSON_SUFFIX) ||
          entry.name.endsWith(LUA_SUFFIX)
        ) {
          matchedFiles.push(childRel);
        }
      }
    }

    subDirs.sort(compareLexical);
    matchedFiles.sort(compareSlotOrder);
    dirQueue.push(...subDirs);
    results.push(...matchedFiles);
  }

  return results;
}

/**
 * Build the base-game content discovery plan for a CCB source tree:
 * - `jsonFiles`: ordered `.json` files under `data/core` and `data/json` (excluding `modinfo.json`)
 * - `luaManifestLines`: `@ROOT:<dir>` + ordered `.data.lua` + `main.lua` lines for `lua-extractor.lua`
 */
export function buildBaseGameLoadPlan(repoRoot) {
  const jsonFiles = [];
  const luaManifestLines = [];

  const addRoot = (relDir, { includeJson = true, includeMainLua = true } = {}) => {
    const absDir = path.join(repoRoot, relDir);
    if (!fs.existsSync(absDir) || !fs.statSync(absDir).isDirectory()) {
      return;
    }

    const ordered = getOrderedModDataFiles(repoRoot, relDir, {
      excludeInteractions: true,
    });
    const luaOrdered = [];
    for (const relFile of ordered) {
      if (relFile.endsWith(LUA_SUFFIX)) {
        luaOrdered.push(relFile);
      } else if (
        includeJson &&
        relFile.endsWith(JSON_SUFFIX) &&
        path.posix.basename(relFile) !== "modinfo.json"
      ) {
        jsonFiles.push(relFile);
      }
    }

    const mainLuaRel = `${relDir}/main.lua`;
    const hasMainLua =
      includeMainLua && fs.existsSync(path.join(repoRoot, mainLuaRel));

    if (luaOrdered.length > 0 || hasMainLua) {
      luaManifestLines.push(`@ROOT:${relDir}`);
      luaManifestLines.push(...luaOrdered);
      if (hasMainLua) {
        luaManifestLines.push(mainLuaRel);
      }
    }
  };

  // 1. Core sentinels, external options, damage indicators, core/main.lua
  addRoot("data/core", { includeJson: false, includeMainLua: true });
  // 2. Base game ordered data files (data/mods/dda/mod.lua -> data_path = "../../json")
  addRoot("data/json", { includeJson: true, includeMainLua: false });
  // 3. Base game Lua Platform v1 content builders (data/mods/dda/main.lua + any ordered .data.lua)
  addRoot("data/mods/dda", { includeJson: false, includeMainLua: true });

  return { jsonFiles, luaManifestLines };
}
