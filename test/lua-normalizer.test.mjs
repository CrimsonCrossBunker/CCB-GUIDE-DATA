import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { collectBaseGameObjects } from "../generate-data.mjs";

test("collectBaseGameObjects extracts Lua Platform v1 content end-to-end via lua5.4", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ccb-luanorm-e2e-"));
  try {
    fs.mkdirSync(path.join(tmp, "data/core"), { recursive: true });
    fs.mkdirSync(path.join(tmp, "data/json/items"), { recursive: true });
    fs.mkdirSync(path.join(tmp, "data/mods/dda"), { recursive: true });

    fs.writeFileSync(
      path.join(tmp, "data/core/sentinels.data.lua"),
      `local ccb = require("ccb")
ccb.content.define_ammunition_type {
    id = "NULL",
    name = ccb.content.text("none"),
    default_ammotype = "null",
}
`,
      "utf8",
    );

    fs.writeFileSync(
      path.join(tmp, "data/json/items/water.data.lua"),
      `local ccb = require("ccb")
ccb.content.define_item {
    id = "water_clean",
    name = ccb.content.plural_text("clean water", "clean water"),
    description = ccb.content.text("Fresh, boiled water."),
    symbol = "~",
    color = "light_blue",
    weight = "250 g",
    volume = "250 ml",
    comestible = {
        comestible_type = "DRINK",
        quench = 50,
    },
}
`,
      "utf8",
    );

    fs.writeFileSync(
      path.join(tmp, "data/mods/dda/main.lua"),
      `local ccb = require("ccb")
local content = ccb.content

content.upsert_ammunition_type(content.AmmunitionType {
    id = "water",
    name = content.text("water"),
    default = "water_clean",
})

local dt = content.DamageType {
    id = "bash",
    name = content.text("bash", { context = "damage_type" }),
    physical = true,
}
content.add(dt)

local blade = content.Item {
    id = "test_blade",
    name = content.plural_text("test blade", "test blades"),
    description = content.text("A test blade."),
    symbol = "/",
    color = "light_gray",
    category = "weapons",
}
blade:mass_grams(350)
blade:volume_ml(250)
blade:material("steel", 1)
blade:melee_damage("cut", 12)
blade:flag("DURABLE_MELEE")
content.add(blade)

-- Self-copying replace should merge into test_blade without creating a copy-from self-cycle
local patch_blade = content.Item {
    id = "test_blade",
    copy_from = "test_blade",
}
patch_blade:flag("SHEATH_KNIFE")
content.replace(patch_blade)

local req = content.Requirement { id = "req_cordage" }
req:component("rope_6", 1)
content.add(req)

local req_base = content.Requirement { id = "req_cordage" }
req_base:component("rope_6", 1)
local req_alt = content.Requirement { id = "req_cordage" }
req_alt:component("string_36", 6)
content.merge_requirement(req_base, req_alt)

local rec = content.Recipe {
    result = "water_clean",
    category = "CC_FOOD",
    subcategory = "CSC_FOOD_DRINKS",
    skill = "cooking",
    difficulty = 0,
    duration_moves = 6000,
    activity_level = "NO_EXERCISE",
}
rec:learn_automatically()
rec:component("water", 1)
content.add(rec)
`,
      "utf8",
    );

    const objects = await collectBaseGameObjects(tmp);
    const byTypeAndId = new Map(
      objects.map((o) => [`${o.type}:${o.id ?? o.result}`, o]),
    );

    assert.equal(byTypeAndId.has("ammunition_type:water"), true);
    assert.equal(byTypeAndId.get("ammunition_type:water").default, "water_clean");

    const bashDt = byTypeAndId.get("damage_type:bash");
    assert.ok(bashDt);
    assert.deepEqual(bashDt.name, { ctxt: "damage_type", str: "bash" });

    const water = byTypeAndId.get("ITEM:water_clean");
    assert.ok(water);
    assert.deepEqual(water.name, { str_sp: "clean water" });

    const blades = objects.filter(
      (o) => o.type === "ITEM" && o.id === "test_blade",
    );
    assert.equal(blades.length, 1, "Self-copying replace must not duplicate ITEM");
    assert.equal("copy-from" in blades[0], false, "Self-copy must be stripped");

    const reqs = objects.filter(
      (o) => o.type === "requirement" && o.id === "req_cordage",
    );
    assert.equal(reqs.length, 1, "merge_requirement must update requirement in place");
    assert.equal(reqs[0].components[0].length, 2);

    const recipe = byTypeAndId.get("recipe:water_clean");
    assert.ok(recipe);
    assert.equal(recipe.skill_used, "cooking");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
