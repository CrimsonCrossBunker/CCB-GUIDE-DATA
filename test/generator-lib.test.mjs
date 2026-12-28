import assert from "node:assert/strict";
import test from "node:test";
import gettextParser from "gettext-parser";

import {
  DATA_FORMAT_VERSION,
  buildRecord,
  gitBlobId,
  mergeBuilds,
  mergeJedCatalog,
  parsePo,
  parseReleaseBatchSize,
  selectPendingReleases,
  toJedCatalog,
} from "../generator-lib.mjs";

test("toJedCatalog accepts an empty legacy PO without headers", () => {
  const parsed = gettextParser.po.parse(Buffer.from(""));
  assert.deepEqual(toJedCatalog(parsed), {
    "": { language: "", "plural-forms": "" },
  });
});

test("toJedCatalog preserves a one-form plural as an array", () => {
  const parsed = gettextParser.po.parse(
    Buffer.from(`msgid ""
msgstr ""
"Language: zh_CN\\n"
"Plural-Forms: nplurals=1; plural=0;\\n"
"Content-Type: text/plain; charset=UTF-8\\n"

msgid ".22 LR"
msgid_plural ".22 LR"
msgstr[0] ".22 LR 弹"

msgid "flashlight"
msgstr "手电筒"
`),
  );
  const catalog = toJedCatalog(parsed);

  assert.deepEqual(catalog[".22 LR"], [".22 LR 弹"]);
  assert.equal(catalog.flashlight, "手电筒");
});

test("mergeJedCatalog combines modular Crowdin PO shards for one locale", () => {
  const part1 = parsePo(
    Buffer.from(`msgid ""
msgstr ""
"Language: zh_CN\\n"
"Plural-Forms: nplurals=1; plural=0;\\n"

msgid "clean water"
msgid_plural "clean water"
msgstr[0] "净水"
`),
  );
  const part2 = parsePo(
    Buffer.from(`msgid ""
msgstr ""

msgid "zombie"
msgid_plural "zombies"
msgstr[0] "丧尸"
`),
  );
  const catalog = toJedCatalog(part1);
  mergeJedCatalog(catalog, part2);
  assert.equal(catalog[""].language, "zh_CN");
  assert.deepEqual(catalog["clean water"], ["净水"]);
  assert.deepEqual(catalog.zombie, ["丧尸"]);
});

test("toJedCatalog retains context and ignores empty translations", () => {
  const catalog = toJedCatalog({
    headers: {},
    translations: {
      menu: {
        Open: {
          msgid: "Open",
          msgstr: ["打开"],
        },
        Missing: {
          msgid: "Missing",
          msgstr: [""],
        },
      },
    },
  });

  assert.equal(catalog["menu\u0004Open"], "打开");
  assert.equal("menu\u0004Missing" in catalog, false);
});

test("selectPendingReleases upgrades Lua-era v2 builds while preserving pre-Lua v2 builds", () => {
  const releases = [
    release("new", "2026-12-28T07:00:00Z"),
    release("lua-era-v2", "2026-12-20T07:00:00Z"),
    release("current", "2026-12-27T07:00:00Z"),
    release("pre-lua-v2", "2026-11-01T07:00:00Z"),
    release("pre-lua-v1", "2026-10-01T07:00:00Z"),
  ];
  const builds = [
    { ...build("lua-era-v2", "2026-12-20T07:00:00Z"), data_format_version: 2 },
    {
      ...build("current", "2026-12-27T07:00:00Z"),
      data_format_version: DATA_FORMAT_VERSION,
    },
    { ...build("pre-lua-v2", "2026-11-01T07:00:00Z"), data_format_version: 2 },
    { ...build("pre-lua-v1", "2026-10-01T07:00:00Z"), data_format_version: 1 },
  ];

  assert.deepEqual(
    selectPendingReleases(releases, builds, 5).map(
      (candidate) => candidate.tag_name,
    ),
    ["new", "lua-era-v2", "pre-lua-v1"],
  );
});

test("mergeBuilds replaces regenerated builds and keeps newest first", () => {
  const translations = new Map([["zh_CN", {}]]);
  const regenerated = buildRecord(
    release("new", "2026-07-28T04:26:07Z"),
    translations,
  );
  const builds = mergeBuilds(
    [
      build("old", "2026-07-26T04:26:07Z"),
      build("new", "2026-07-27T04:26:07Z"),
    ],
    [regenerated],
  );

  assert.deepEqual(
    builds.map((candidate) => candidate.build_number),
    ["new", "old"],
  );
  assert.deepEqual(builds[0].langs, ["zh_CN"]);
  assert.equal(builds[0].data_format_version, DATA_FORMAT_VERSION);
});

test("parseReleaseBatchSize validates workflow input", () => {
  assert.equal(parseReleaseBatchSize(undefined), 16);
  assert.equal(parseReleaseBatchSize("12"), 12);
  assert.throws(() => parseReleaseBatchSize("0"), /between 1 and 50/);
  assert.throws(() => parseReleaseBatchSize("51"), /between 1 and 50/);
  assert.throws(() => parseReleaseBatchSize("many"), /between 1 and 50/);
});

test("gitBlobId matches Git hash-object for UTF-8 content", () => {
  assert.equal(gitBlobId("中文\n"), "0c3dd90b19be56e9cd94f052f74526aac2458521");
  assert.equal(gitBlobId(""), "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391");
});

function release(tag_name, created_at = "2026-12-28T04:26:07Z") {
  return {
    tag_name,
    prerelease: true,
    created_at,
  };
}

function build(build_number, created_at = "2026-12-28T04:26:07Z") {
  return {
    build_number,
    prerelease: true,
    created_at,
    langs: [],
  };
}
