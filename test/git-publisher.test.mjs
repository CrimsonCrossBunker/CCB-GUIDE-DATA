import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { publishFilesViaGit } from "../git-publisher.mjs";

test("publishFilesViaGit creates and updates a branch in a blobless bare clone while preserving untouched files", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ccb-gitpub-test-"));
  const originDir = path.join(tmpDir, "origin.git");
  try {
    execFileSync("git", ["init", "--bare", originDir]);

    // 1. Initial publish to empty branch
    const first = publishFilesViaGit({
      remoteUrl: originDir,
      branch: "main",
      commitMessage: "Initial data commit",
      files: [
        { path: "builds.json", content: '[{"build_number":"2026-12-01"}]\n' },
        { path: "data/2026-12-01/all.json", content: '{"data":[1,2,3]}\n' },
      ],
    });
    assert.match(first.commitSha, /^[0-9a-f]{40}$/);

    // 2. Incremental publish preserves data/2026-12-01/all.json while updating builds.json and adding data/latest/all.json
    const latestPayload = '{"data":["clean_water"]}\n';
    const second = publishFilesViaGit({
      remoteUrl: originDir,
      branch: "main",
      commitMessage: "Second data commit",
      files: [
        {
          path: "builds.json",
          content: '[{"build_number":"2026-12-28"},{"build_number":"2026-12-01"}]\n',
        },
        { path: "data/2026-12-28/all.json", content: latestPayload },
        { path: "data/latest/all.json", content: latestPayload },
      ],
    });
    assert.equal(second.parentSha, first.commitSha);

    const preserved = execFileSync(
      "git",
      ["-C", originDir, "show", "refs/heads/main:data/2026-12-01/all.json"],
      { encoding: "utf8" },
    );
    assert.equal(preserved, '{"data":[1,2,3]}\n');

    const latest = execFileSync(
      "git",
      ["-C", originDir, "show", "refs/heads/main:data/latest/all.json"],
      { encoding: "utf8" },
    );
    assert.equal(latest, latestPayload);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
