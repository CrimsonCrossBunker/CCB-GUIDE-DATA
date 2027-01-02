import assert from "node:assert/strict";
import test from "node:test";
import {
  buildItemCatalogPack,
  filterCatalogTranslations,
} from "../catalog-split.mjs";

test("buildItemCatalogPack keeps item summaries, abstracts, and ITEM_CATEGORY only", () => {
  const input = [
    {
      type: "ITEM_CATEGORY",
      id: "tools",
      name: { str: "Tools" },
      sort_rank: 10,
      extra_unused: true,
    },
    {
      type: "TOOL",
      abstract: "base_hammer",
      symbol: ";",
      color: "brown",
      description: "dropped from summary",
    },
    {
      type: "ITEM",
      subtypes: ["TOOL"],
      id: "hammer",
      "copy-from": "base_hammer",
      name: { str: "hammer", str_pl: "hammers" },
      category: "tools",
      bashing: 10,
      weight: "500 g",
    },
    {
      type: "RECIPE",
      result: "hammer",
      components: [],
    },
  ];

  const pack = buildItemCatalogPack(input, "2027-01-02-0001", {
    tag_name: "2027-01-02-0001",
  });

  assert.equal(pack.build_number, "2027-01-02-0001");
  assert.equal(pack.data.length, 3);
  assert.deepEqual(pack.data[0], {
    type: "ITEM_CATEGORY",
    id: "tools",
    name: { str: "Tools" },
    sort_rank: 10,
  });
  assert.deepEqual(pack.data[1], {
    type: "TOOL",
    abstract: "base_hammer",
    symbol: ";",
    color: "brown",
  });
  assert.deepEqual(pack.data[2], {
    type: "ITEM",
    subtypes: ["TOOL"],
    id: "hammer",
    "copy-from": "base_hammer",
    name: { str: "hammer", str_pl: "hammers" },
    category: "tools",
    bashing: 10,
  });
});

test("filterCatalogTranslations keeps header and only referenced item/context keys", () => {
  const objects = [
    { type: "ITEM_CATEGORY", id: "weapons", name: { str: "Weapons" } },
    {
      type: "GENERIC",
      id: "pike",
      name: { ctxt: "weapon", str: "pike", str_pl: "pikes" },
    },
    { type: "AMMO", id: "22_lr", name: { str_sp: ".22 LR" } },
    { type: "GENERIC", id: "multi", name: [{ str: "First" }, { str: "Second" }] },
  ];
  const fullCatalog = {
    "": { language: "zh", "plural-forms": "nplurals=1; plural=0;" },
    Weapons: "武器",
    "weapon\u0004pike": ["长矛"],
    ".22 LR": [".22 LR 弹"],
    First: "第一",
    "unrelated recipe text": "无关配方文本",
  };

  const filtered = filterCatalogTranslations(objects, fullCatalog);
  assert.deepEqual(filtered, {
    "": { language: "zh", "plural-forms": "nplurals=1; plural=0;" },
    Weapons: "武器",
    "weapon\u0004pike": ["长矛"],
    ".22 LR": [".22 LR 弹"],
    First: "第一",
  });
});
