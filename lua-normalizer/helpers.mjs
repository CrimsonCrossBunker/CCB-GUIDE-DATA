/**
 * Shared helpers for converting CCB Lua Platform v1 content records (from
 * lua-extractor.lua) into CCB-GUIDE / CDDA-schema JSON objects.
 */

export function isPlainObject(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

/**
 * Normalize a CCB LocalizedText marker (`{ __t: "s"|"p"|"g", str, str_pl?, ctxt? }`)
 * or plain string into a CDDA `Translation` value (`string | { str, str_pl?, ctxt? } | { str_sp, ctxt? }`).
 */
export function normText(val, { allowPlural = false } = {}) {
  if (val == null) return undefined;
  if (typeof val === "string") return val;
  if (typeof val === "number" || typeof val === "boolean") return String(val);
  if (isPlainObject(val)) {
    if (val.__t === "p") {
      const sg = val.str ?? "";
      const pl = val.str_pl;
      const out = {};
      if (val.ctxt) out.ctxt = val.ctxt;
      if (pl !== undefined && pl === sg) {
        out.str_sp = sg;
        return out;
      }
      out.str = sg;
      if (pl !== undefined) out.str_pl = pl;
      return out;
    }
    if (val.__t === "s") {
      if (val.ctxt) {
        return { ctxt: val.ctxt, str: val.str ?? "" };
      }
      if (allowPlural) {
        return { str: val.str ?? "" };
      }
      return val.str ?? "";
    }
    if (val.__t === "g") {
      return val.str ?? "";
    }
    if (typeof val.str === "string" || typeof val.str_sp === "string") {
      return val;
    }
  }
  return undefined;
}

/**
 * Format `__filename` pointer matching CCB-GUIDE's GitHub View/Edit link format.
 */
export function formatFilename(rec) {
  if (!rec?.file || rec.file === "unknown") return "";
  return rec.line ? `${rec.file}#L${rec.line}` : rec.file;
}

/**
 * Copy simple scalar/array fields via `{ luaKey: jsonKey }` mapping when defined.
 */
export function copyMappedFields(src, dst, fieldMap) {
  if (!isPlainObject(src)) return dst;
  for (const [luaKey, jsonKey] of Object.entries(fieldMap)) {
    if (src[luaKey] !== undefined && src[luaKey] !== null) {
      dst[jsonKey] = src[luaKey];
    }
  }
  return dst;
}

/**
 * Convert milliseconds / turns / seconds / moves into CDDA duration strings.
 */
export function movesToDuration(moves) {
  if (typeof moves === "string") return moves;
  if (typeof moves !== "number") return undefined;
  if (moves % 100 === 0) return `${moves / 100} s`;
  return moves;
}

export function turnsToDuration(turns) {
  if (typeof turns === "string") return turns;
  if (typeof turns !== "number") return undefined;
  return `${turns} s`;
}

export function gramsToMass(g) {
  if (typeof g === "string") return g;
  if (typeof g !== "number") return undefined;
  return `${g} g`;
}

export function milligramsToMass(mg) {
  if (typeof mg === "string") return mg;
  if (typeof mg !== "number") return undefined;
  if (mg % 1000 === 0) return `${mg / 1000} g`;
  return `${mg} mg`;
}

export function microgramsToMass(ug) {
  if (typeof ug === "string") return ug;
  if (typeof ug !== "number") return undefined;
  if (ug % 1000 === 0) return `${ug / 1000} mg`;
  return `${ug} ug`;
}

export function mlToVolume(ml) {
  if (typeof ml === "string") return ml;
  if (typeof ml !== "number") return undefined;
  return `${ml} ml`;
}

export function mmToLength(mm) {
  if (typeof mm === "string") return mm;
  if (typeof mm !== "number") return undefined;
  if (mm % 10 === 0) return `${mm / 10} cm`;
  return `${mm} mm`;
}

export function millijoulesToEnergy(mj) {
  if (typeof mj === "string") return mj;
  if (typeof mj !== "number") return undefined;
  if (mj % 1_000_000 === 0) return `${mj / 1_000_000} kJ`;
  if (mj % 1_000 === 0) return `${mj / 1_000} J`;
  return `${mj} mJ`;
}

/**
 * Apply inheritance fields (`copy_from` -> `copy-from`, `abstract`, `relative`,
 * `proportional`, `extend`, `delete`) consistently.
 */
export function applyCommonInheritance(opts, out) {
  if (!isPlainObject(opts)) return out;
  if (opts.id !== undefined) out.id = opts.id;
  if (opts.abstract !== undefined) {
    if (typeof opts.abstract === "string") {
      out.abstract = opts.abstract;
    } else if (opts.abstract === true && typeof opts.id === "string") {
      out.abstract = opts.id;
      delete out.id;
    }
  }
  const cf = opts.copy_from ?? opts["copy-from"];
  if (cf !== undefined) out["copy-from"] = cf;
  return out;
}
