import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import AdmZip from "adm-zip";
import test from "node:test";

import {
  collectTranslationsFromDirectory,
  collectTranslationsFromZip,
} from "../translations-loader.mjs";

test("collectTranslationsFromZip merges modular Crowdin shards with core overriding mods", () => {
  const zip = new AdmZip();
  zip.addFile(
    "repo-root/translations/zh_CN/mods/Magiclysm.po",
    Buffer.from(
      `msgid ""
msgstr ""
"Language: zh_CN\\n"
"Plural-Forms: nplurals=1; plural=0;\\n"

msgid "clean water"
msgstr "魔法净水"

msgid "mana potion"
msgstr "法力药水"
`,
      "utf8",
    ),
  );
  zip.addFile(
    "repo-root/translations/zh_CN/core/items.po",
    Buffer.from(
      `msgid ""
msgstr ""

msgid "clean water"
msgstr "净水"
`,
      "utf8",
    ),
  );

  const output = collectTranslationsFromZip(zip, new Map());
  assert.equal(output.has("zh_CN"), true);
  assert.equal(output.get("zh_CN")["clean water"], "净水");
  assert.equal(output.get("zh_CN")["mana potion"], "法力药水");
});

test("collectTranslationsFromDirectory loads local translations/<locale>/{mods,core}/*.po", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ccb-trdir-test-"));
  try {
    fs.mkdirSync(path.join(tmp, "translations/zh_CN/core"), {
      recursive: true,
    });
    fs.mkdirSync(path.join(tmp, "translations/zh_CN/mods"), {
      recursive: true,
    });
    fs.writeFileSync(
      path.join(tmp, "translations/zh_CN/mods/a.po"),
      'msgid "flashlight"\nmsgstr "旧手电筒"\n',
      "utf8",
    );
    fs.writeFileSync(
      path.join(tmp, "translations/zh_CN/core/items.po"),
      'msgid "flashlight"\nmsgstr "手电筒"\n',
      "utf8",
    );

    const output = collectTranslationsFromDirectory(tmp);
    assert.equal(output.get("zh_CN")?.flashlight, "手电筒");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
