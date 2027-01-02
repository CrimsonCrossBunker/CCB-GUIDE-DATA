export const ITEM_OBJECT_TYPES = new Set([
  "ITEM",
  "AMMO",
  "GUN",
  "ARMOR",
  "PET_ARMOR",
  "TOOL",
  "TOOLMOD",
  "TOOL_ARMOR",
  "BOOK",
  "COMESTIBLE",
  "ENGINE",
  "WHEEL",
  "GUNMOD",
  "MAGAZINE",
  "BATTERY",
  "GENERIC",
  "BIONIC_ITEM",
]);

const ITEM_SUMMARY_KEYS = [
  "type",
  "subtypes",
  "id",
  "alias",
  "abstract",
  "copy-from",
  "name",
  "category",
  "symbol",
  "sym",
  "color",
  "bgcolor",
  "looks_like",
  "bashing",
  "cutting",
  "comestible_type",
];

function summarizeObject(object) {
  if (object?.type === "ITEM_CATEGORY") {
    const out = { type: "ITEM_CATEGORY" };
    if (object.id !== undefined) out.id = object.id;
    if (object["copy-from"] !== undefined)
      out["copy-from"] = object["copy-from"];
    if (object.name !== undefined) out.name = object.name;
    if (object.sort_rank !== undefined) out.sort_rank = object.sort_rank;
    return out;
  }
  const out = {};
  for (const key of ITEM_SUMMARY_KEYS) {
    if (object[key] !== undefined) out[key] = object[key];
  }
  return out;
}

export function buildItemCatalogPack(gameData, buildNumber, release) {
  const data = [];
  for (const object of gameData) {
    if (!object || typeof object !== "object") continue;
    if (
      ITEM_OBJECT_TYPES.has(object.type) ||
      object.type === "ITEM_CATEGORY"
    ) {
      data.push(summarizeObject(object));
    }
  }
  return {
    build_number: buildNumber,
    release,
    data,
  };
}

function collectNameKeys(name, outKeys) {
  if (!name) return;
  if (Array.isArray(name)) {
    for (const entry of name) collectNameKeys(entry, outKeys);
    return;
  }
  if (typeof name === "string") {
    outKeys.add(name);
    return;
  }
  if (typeof name === "object") {
    const ctxt = typeof name.ctxt === "string" ? name.ctxt : "";
    for (const field of ["str", "str_sp", "str_pl"]) {
      const value = name[field];
      if (typeof value === "string" && value) {
        outKeys.add(ctxt ? `${ctxt}\u0004${value}` : value);
        if (ctxt) outKeys.add(value);
      }
    }
    if (name.male) collectNameKeys(name.male, outKeys);
    if (name.female) collectNameKeys(name.female, outKeys);
  }
}

export function filterCatalogTranslations(catalogObjects, catalog) {
  const keys = new Set();
  for (const object of catalogObjects) {
    if (object && typeof object === "object") {
      collectNameKeys(object.name, keys);
    }
  }
  const output = { "": catalog[""] };
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(catalog, key)) {
      output[key] = catalog[key];
    }
  }
  return output;
}
