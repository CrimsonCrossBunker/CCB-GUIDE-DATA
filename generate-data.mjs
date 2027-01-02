import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import AdmZip from "adm-zip";
import { Octokit } from "octokit";
import { pinyin } from "pinyin-pro";

import {
  buildItemCatalogPack,
  filterCatalogTranslations,
} from "./catalog-split.mjs";
import {
  buildRecord,
  mergeBuilds,
  parseReleaseBatchSize,
  selectPendingReleases,
} from "./generator-lib.mjs";
import { publishFilesViaGit } from "./git-publisher.mjs";
import { buildBaseGameLoadPlan } from "./lua-normalizer/manifest.mjs";
import {
  collectTranslationsFromDirectory,
  collectTranslationsFromZip,
} from "./translations-loader.mjs";

const source = {
  owner: "CrimsonCrossBunker",
  repo: "Cataclysm-Cleanwater-Bomb",
};
const translationsRepo = {
  owner: "CrimsonCrossBunker",
  repo: "CCB-Translations",
  ref: "main",
};
const destination = {
  owner: "CrimsonCrossBunker",
  repo: "CCB-GUIDE-DATA",
};
const dataBranch = "main";
const MIN_EXPECTED_LOCALES = 20;

export function extractObjects(text) {
  const records = [];
  let depth = 0;
  let start = -1;
  let startLine = 0;
  let line = 1;
  let inString = false;
  let escaped = false;

  for (let index = 0; index < text.length; index++) {
    const character = text[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === '"') inString = false;
    } else if (character === '"') {
      inString = true;
    } else if (character === "{") {
      if (depth === 0) {
        start = index;
        startLine = line;
      }
      depth++;
    } else if (character === "}") {
      depth--;
      if (depth === 0 && start >= 0) {
        records.push({
          value: JSON.parse(text.slice(start, index + 1)),
          start: startLine,
          end: line,
        });
        start = -1;
      }
    }
    if (character === "\n") line++;
  }
  return records;
}

export async function collectBaseGameObjects(repoRoot) {
  const plan = buildBaseGameLoadPlan(repoRoot);
  const jsonObjects = [];

  for (const relFile of plan.jsonFiles) {
    const fullPath = path.join(repoRoot, relFile);
    const text = fs.readFileSync(fullPath, "utf8");
    for (const record of extractObjects(text)) {
      record.value.__filename = `${relFile}#L${record.start}-L${record.end}`;
      jsonObjects.push(record.value);
    }
  }

  if (plan.luaManifestLines.length === 0) {
    return jsonObjects;
  }

  const { extractLuaGameData } = await import("./lua-normalizer/index.mjs");
  return extractLuaGameData(repoRoot, plan.luaManifestLines, jsonObjects);
}

export function toPinyinCatalog(data, catalog) {
  const output = { "": catalog[""] };
  const names = new Set();
  for (const object of data) {
    const name = object?.name;
    if (typeof name === "string") names.add(name);
    else if (name && typeof name === "object") {
      for (const key of ["str", "str_sp", "str_pl"]) {
        if (typeof name[key] === "string") names.add(name[key]);
      }
    }
  }
  for (const name of names) {
    if (!name) continue;
    const translated = catalog[name];
    if (!translated) continue;
    if (Array.isArray(translated)) {
      output[name] = translated
        .filter((value) => typeof value === "string")
        .map(pinyinify);
    } else if (typeof translated === "string") {
      output[name] = pinyinify(translated);
    }
  }
  return output;
}

function pinyinify(text) {
  const result = pinyin(text, { toneType: "none", type: "array" });
  return Array.isArray(result) ? result.join(" ") : String(result);
}

function stripArchiveRoot(filename) {
  return filename.replaceAll("\\", "/").split("/").slice(1).join("/");
}

function extractRelevantDataTree(zip, targetRoot) {
  const relevantPrefix =
    /^(?:data\/core\/|data\/lua\/|data\/json\/|data\/mods\/dda\/)/;
  for (const entry of zip.getEntries()) {
    if (entry.isDirectory) continue;
    const rel = stripArchiveRoot(entry.entryName);
    if (!relevantPrefix.test(rel)) continue;
    if (rel.split("/").includes("mod_interactions")) continue;
    const destPath = path.join(targetRoot, rel);
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    fs.writeFileSync(destPath, entry.getData());
  }
}

async function retry(operation, attempts = 6) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (attempt < attempts) {
        await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
      }
    }
  }
  throw lastError;
}

async function main() {
  if (!process.env.GITHUB_TOKEN) {
    throw new Error("GITHUB_TOKEN is required");
  }
  const github = new Octokit({ auth: process.env.GITHUB_TOKEN });

  const releases = (
    await github.paginate(github.rest.repos.listReleases, {
      ...source,
      per_page: 100,
    })
  ).filter((release) => !release.draft);
  if (!releases.length) {
    throw new Error("The Cleanwater Bomb repository has no releases");
  }

  const existingBuilds = await readJson(github, "builds.json", []);
  const batchSize = parseReleaseBatchSize(process.env.RELEASE_BATCH_SIZE);
  const pendingReleases = selectPendingReleases(
    releases,
    existingBuilds,
    batchSize,
  );
  if (!pendingReleases.length) {
    console.log(`Guide data is already current at ${releases[0].tag_name}`);
    return;
  }

  console.log(
    `Generating ${pendingReleases.length} release(s): ${pendingReleases
      .map((release) => release.tag_name)
      .join(", ")}`,
  );

  let cachedArtifactList = null;
  const getTranslationArtifacts = async () => {
    if (!cachedArtifactList) {
      const { data: artifactList } = await retry(() =>
        github.rest.actions.listArtifactsForRepo({
          ...source,
          name: "translations",
          per_page: 100,
        }),
      );
      cachedArtifactList = artifactList.artifacts ?? [];
    }
    return cachedArtifactList;
  };

  let cachedFallbackTranslations = null;
  const serializedFallbackCatalogs = new Map();
  const getCrowdinFallback = async () => {
    if (!cachedFallbackTranslations) {
      const localDir = process.env.LOCAL_CCB_TRANSLATIONS_DIR;
      if (localDir && fs.existsSync(localDir)) {
        console.log(`Loading fallback Crowdin translations from ${localDir}`);
        cachedFallbackTranslations = collectTranslationsFromDirectory(localDir);
      } else {
        console.log(
          `Downloading fallback Crowdin translations from ${translationsRepo.owner}/${translationsRepo.repo}@${translationsRepo.ref}`,
        );
        const { data: trArchive } = await retry(() =>
          github.rest.repos.downloadZipballArchive(translationsRepo),
        );
        cachedFallbackTranslations = collectTranslationsFromZip(
          new AdmZip(Buffer.from(trArchive)),
          new Map(),
        );
      }
      for (const [lang, catalog] of cachedFallbackTranslations) {
        serializedFallbackCatalogs.set(lang, JSON.stringify(catalog));
      }
      console.log(
        `Loaded ${cachedFallbackTranslations.size} fallback Crowdin locales`,
      );
    }
    return {
      catalogs: cachedFallbackTranslations,
      serialized: serializedFallbackCatalogs,
    };
  };

  const latestRelease = releases[0];
  const generatedBuilds = [];
  const filesToPublish = [];

  for (const release of pendingReleases) {
    const { gameData, translations, fallbackUsedLocales } =
      await generateRelease({
        github,
        release,
        getTranslationArtifacts,
        getCrowdinFallback,
      });

    if (!gameData.length) {
      throw new Error(
        `Refusing to publish empty gameData (0 objects) for release ${release.tag_name}`,
      );
    }

    generatedBuilds.push(buildRecord(release, translations));

    const allJson = JSON.stringify({
      build_number: release.tag_name,
      release,
      data: gameData,
    });
    filesToPublish.push({
      path: `data/${release.tag_name}/all.json`,
      content: allJson,
    });
    if (release.tag_name === latestRelease.tag_name) {
      filesToPublish.push({ path: "data/latest/all.json", content: allJson });
    }

    const itemCatalogPack = buildItemCatalogPack(
      gameData,
      release.tag_name,
      release,
    );
    const itemCatalogJson = JSON.stringify(itemCatalogPack);
    filesToPublish.push({
      path: `data/${release.tag_name}/catalog_items.json`,
      content: itemCatalogJson,
    });
    if (release.tag_name === latestRelease.tag_name) {
      filesToPublish.push({
        path: "data/latest/catalog_items.json",
        content: itemCatalogJson,
      });
    }

    for (const [language, catalog] of translations) {
      const json = fallbackUsedLocales.has(language)
        ? serializedFallbackCatalogs.get(language)
        : JSON.stringify(catalog);
      filesToPublish.push({
        path: `data/${release.tag_name}/lang/${language}.json`,
        content: json,
      });
      if (release.tag_name === latestRelease.tag_name) {
        filesToPublish.push({
          path: `data/latest/lang/${language}.json`,
          content: json,
        });
      }
      const itemLangJson = JSON.stringify(
        filterCatalogTranslations(itemCatalogPack.data, catalog),
      );
      filesToPublish.push({
        path: `data/${release.tag_name}/lang/${language}_items.json`,
        content: itemLangJson,
      });
      if (release.tag_name === latestRelease.tag_name) {
        filesToPublish.push({
          path: `data/latest/lang/${language}_items.json`,
          content: itemLangJson,
        });
      }
      if (language.startsWith("zh_")) {
        const pinyinJson = JSON.stringify(toPinyinCatalog(gameData, catalog));
        filesToPublish.push({
          path: `data/${release.tag_name}/lang/${language}_pinyin.json`,
          content: pinyinJson,
        });
        if (release.tag_name === latestRelease.tag_name) {
          filesToPublish.push({
            path: `data/latest/lang/${language}_pinyin.json`,
            content: pinyinJson,
          });
        }
        const itemPinyinJson = JSON.stringify(
          toPinyinCatalog(itemCatalogPack.data, catalog),
        );
        filesToPublish.push({
          path: `data/${release.tag_name}/lang/${language}_items_pinyin.json`,
          content: itemPinyinJson,
        });
        if (release.tag_name === latestRelease.tag_name) {
          filesToPublish.push({
            path: `data/latest/lang/${language}_items_pinyin.json`,
            content: itemPinyinJson,
          });
        }
      }
    }
  }

  const builds = mergeBuilds(existingBuilds, generatedBuilds);
  const buildsJson = JSON.stringify(builds);
  filesToPublish.push({ path: "all-builds.json", content: buildsJson });
  filesToPublish.push({ path: "builds.json", content: buildsJson });

  const remoteUrl =
    process.env.GUIDE_DATA_REMOTE_URL ||
    `https://github.com/${destination.owner}/${destination.repo}.git`;
  const commitMessage =
    pendingReleases.length === 1
      ? `Generate guide data for ${pendingReleases[0].tag_name}`
      : `Generate ${pendingReleases.length} guide data releases`;

  console.log(
    `Publishing ${filesToPublish.length} file path(s) across ${pendingReleases.length} release(s) via Git packfile...`,
  );
  const { commitSha } = publishFilesViaGit({
    remoteUrl,
    branch: dataBranch,
    files: filesToPublish,
    commitMessage,
    authToken: process.env.GITHUB_TOKEN,
  });
  console.log(
    `Published ${pendingReleases.length} release(s) to ${destination.owner}/${destination.repo}@${dataBranch} (${commitSha})`,
  );
}

async function readJson(github, filePath, fallback) {
  try {
    const response = await github.request(
      "GET /repos/{owner}/{repo}/contents/{path}",
      {
        ...destination,
        path: filePath,
        ref: dataBranch,
        headers: { accept: "application/vnd.github.raw+json" },
      },
    );
    const text = Buffer.isBuffer(response.data)
      ? response.data.toString("utf8")
      : String(response.data);
    return JSON.parse(text);
  } catch (error) {
    if (error?.status === 404) return fallback;
    throw error;
  }
}

async function generateRelease({
  github,
  release,
  getTranslationArtifacts,
  getCrowdinFallback,
}) {
  console.log(`Generating guide data for ${release.tag_name}`);
  const { data: archive } = await retry(() =>
    github.rest.repos.downloadZipballArchive({
      ...source,
      ref: release.tag_name,
    }),
  );
  const zip = new AdmZip(Buffer.from(archive));

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ccb-guide-src-"));
  let gameData;
  try {
    extractRelevantDataTree(zip, tmpDir);
    gameData = await collectBaseGameObjects(tmpDir);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
  console.log(
    `Collected ${gameData.length} base-game objects for ${release.tag_name}`,
  );

  const translations = new Map();
  const fallbackUsedLocales = new Set();
  collectTranslationsFromZip(zip, translations);

  if (translations.size < MIN_EXPECTED_LOCALES || !translations.has("zh_CN")) {
    const artifacts = await getTranslationArtifacts();
    const artifact = artifacts.find(
      (candidate) =>
        !candidate.expired &&
        candidate.workflow_run?.head_sha === release.target_commitish,
    );
    if (artifact) {
      console.log(
        `Supplementing translations from Actions artifact #${artifact.id}`,
      );
      const { data: artifactArchive } = await retry(() =>
        github.rest.actions.downloadArtifact({
          ...source,
          artifact_id: artifact.id,
          archive_format: "zip",
        }),
      );
      collectTranslationsFromZip(
        new AdmZip(Buffer.from(artifactArchive)),
        translations,
        { onlyMissingLocales: true },
      );
    }
  }

  if (translations.size < MIN_EXPECTED_LOCALES || !translations.has("zh_CN")) {
    const { catalogs: fallbackCatalogs } = await getCrowdinFallback();
    for (const [locale, catalog] of fallbackCatalogs) {
      if (!translations.has(locale)) {
        translations.set(locale, catalog);
        fallbackUsedLocales.add(locale);
      }
    }
  }
  console.log(
    `Collected ${translations.size} language catalogs (${fallbackUsedLocales.size} from CCB-Translations)`,
  );

  return { gameData, translations, fallbackUsedLocales };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  await main();
}
