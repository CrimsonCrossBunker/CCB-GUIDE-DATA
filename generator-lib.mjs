import { createHash } from "node:crypto";
import gettextParser from "gettext-parser";

export const DATA_FORMAT_VERSION = 3;
export const LUA_ERA_CUTOFF = "2026-12-08T00:00:00Z";

export function parsePo(input) {
  const text = Buffer.isBuffer(input) ? input.toString("utf8") : String(input);
  return gettextParser.po.parse(text, { defaultCharset: "utf8" });
}

export function toJedCatalog(parsed) {
  const catalog = {
    "": {
      language: parsed.headers?.Language ?? "",
      "plural-forms": parsed.headers?.["Plural-Forms"] ?? "",
    },
  };
  return mergeJedCatalog(catalog, parsed);
}

export function mergeJedCatalog(catalog, parsed) {
  if (!catalog[""]) {
    catalog[""] = { language: "", "plural-forms": "" };
  }
  if (!catalog[""].language && parsed.headers?.Language) {
    catalog[""].language = parsed.headers.Language;
  }
  if (!catalog[""]["plural-forms"] && parsed.headers?.["Plural-Forms"]) {
    catalog[""]["plural-forms"] = parsed.headers["Plural-Forms"];
  }
  for (const [context, messages] of Object.entries(parsed.translations ?? {})) {
    for (const [messageId, message] of Object.entries(messages)) {
      if (!messageId || message.msgstr.every((value) => !value)) continue;
      const key = context ? `${context}\u0004${messageId}` : messageId;
      const isPlural =
        Boolean(message.msgid_plural) || message.msgstr.length > 1;
      catalog[key] = isPlural ? message.msgstr : message.msgstr[0];
    }
  }
  return catalog;
}

export function buildRecord(release, translations) {
  return {
    build_number: release.tag_name,
    prerelease: release.prerelease,
    created_at: release.created_at,
    langs: [...translations.keys()].sort(),
    data_format_version: DATA_FORMAT_VERSION,
  };
}

export function mergeBuilds(existingBuilds, generatedBuilds) {
  const buildsByNumber = new Map(
    existingBuilds.map((build) => [build.build_number, build]),
  );
  for (const build of generatedBuilds) {
    buildsByNumber.set(build.build_number, build);
  }
  return [...buildsByNumber.values()].sort(
    (a, b) =>
      Date.parse(b.created_at) - Date.parse(a.created_at) ||
      b.build_number.localeCompare(a.build_number),
  );
}

export function isBuildCurrent(release, existingBuild) {
  if (!existingBuild) return false;
  if (existingBuild.data_format_version === DATA_FORMAT_VERSION) return true;
  // Pre-Lua legacy JSON builds that already reached format v2 keep their v2 payload
  // instead of forcing 550+ historical 40 MB JSON blobs to be re-uploaded.
  const createdMs = Date.parse(release.created_at ?? "");
  const cutoffMs = Date.parse(LUA_ERA_CUTOFF);
  if (
    Number.isFinite(createdMs) &&
    createdMs < cutoffMs &&
    (existingBuild.data_format_version ?? 0) >= 2
  ) {
    return true;
  }
  return false;
}

export function selectPendingReleases(releases, existingBuilds, batchSize) {
  const buildsByNumber = new Map(
    existingBuilds.map((build) => [build.build_number, build]),
  );
  return releases
    .filter(
      (release) =>
        !isBuildCurrent(release, buildsByNumber.get(release.tag_name)),
    )
    .slice(0, batchSize);
}

export function parseReleaseBatchSize(value, fallback = 16, maximum = 50) {
  const parsed = value == null || value === "" ? fallback : Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > maximum) {
    throw new Error(
      `RELEASE_BATCH_SIZE must be an integer between 1 and ${maximum}`,
    );
  }
  return parsed;
}

export function gitBlobId(content) {
  return createHash("sha1")
    .update(`blob ${Buffer.byteLength(content, "utf8")}\0`)
    .update(content, "utf8")
    .digest("hex");
}
