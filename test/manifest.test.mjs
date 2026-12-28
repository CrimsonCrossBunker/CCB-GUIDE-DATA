import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  buildBaseGameLoadPlan,
  computeSlotOrder,
  getOrderedModDataFiles,
} from "../lua-normalizer/manifest.mjs";

test("computeSlotOrder orders unnumbered JSON before numbered data-parts before unnumbered .data.lua", () => {
  const files = [
    "data/json/items/tools.data.lua",
    "data/json/items/tools.data-part-000002.data.lua",
    "data/json/items/tools.data-part-000001.json",
    "data/json/items/tools.json",
  ];
  files.sort((a, b) => {
    const sa = computeSlotOrder(a);
    const sb = computeSlotOrder(b);
    return (
      sa.slotName.localeCompare(sb.slotName) ||
      sa.position - sb.position ||
      sa.isLua - sb.isLua
    );
  });
  assert.deepEqual(files, [
    "data/json/items/tools.json",
    "data/json/items/tools.data-part-000001.json",
    "data/json/items/tools.data-part-000002.data.lua",
    "data/json/items/tools.data.lua",
  ]);
});

test("buildBaseGameLoadPlan traverses directories in BFS order and skips mod_interactions", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ccb-manifest-test-"));
  try {
    fs.mkdirSync(path.join(tmp, "data/core"), { recursive: true });
    fs.writeFileSync(path.join(tmp, "data/core/sentinels.data.lua"), "");
    fs.writeFileSync(path.join(tmp, "data/core/main.lua"), "");

    fs.mkdirSync(path.join(tmp, "data/json/b"), { recursive: true });
    fs.mkdirSync(path.join(tmp, "data/json/a/sub"), { recursive: true });
    fs.mkdirSync(path.join(tmp, "data/json/mod_interactions/magic"), {
      recursive: true,
    });
    fs.writeFileSync(path.join(tmp, "data/json/root.data.lua"), "");
    fs.writeFileSync(path.join(tmp, "data/json/a/first.data.lua"), "");
    fs.writeFileSync(path.join(tmp, "data/json/b/second.data.lua"), "");
    fs.writeFileSync(path.join(tmp, "data/json/a/sub/third.data.lua"), "");
    fs.writeFileSync(
      path.join(tmp, "data/json/mod_interactions/magic/skip.data.lua"),
      "",
    );

    fs.mkdirSync(path.join(tmp, "data/mods/dda"), { recursive: true });
    fs.writeFileSync(path.join(tmp, "data/mods/dda/main.lua"), "");

    const plan = buildBaseGameLoadPlan(tmp);
    assert.deepEqual(plan.luaManifestLines, [
      "@ROOT:data/core",
      "data/core/sentinels.data.lua",
      "data/core/main.lua",
      "@ROOT:data/json",
      "data/json/root.data.lua",
      "data/json/a/first.data.lua",
      "data/json/b/second.data.lua",
      "data/json/a/sub/third.data.lua",
      "@ROOT:data/mods/dda",
      "data/mods/dda/main.lua",
    ]);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
