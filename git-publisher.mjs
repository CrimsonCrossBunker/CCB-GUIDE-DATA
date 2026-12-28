import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * Publish a batch of generated files (`[{ path, content }]` or deduplicated via
 * `{ path, sha }` / `{ path, content }`) to a Git branch using a shallow,
 * blobless bare repository (`--bare --filter=blob:none --depth 1`).
 *
 * Why this exists:
 * - GitHub's REST `git.createBlob` endpoint fails with HTTP 422
 *   (`Sorry, your input was too large to process`) once `all.json` exceeds ~40 MB.
 * - A normal `git clone` of `CCB-GUIDE-DATA`'s `main` branch would download 20+ GB
 *   of historical `data/<tag>/all.json` files.
 * - With `--bare --filter=blob:none --depth 1`, Git downloads only the tip commit
 *   and root/subtree objects (< 500 KB), hashes new blobs locally via
 *   `git hash-object -w`, updates the index via `git read-tree` + `git update-index`,
 *   writes the new tree & commit, and pushes only the new packfile over Git smart HTTP/SSH.
 */
export function publishFilesViaGit({
  remoteUrl,
  branch = "main",
  files,
  commitMessage,
  authorName = "CCB Guide Data Bot",
  authorEmail = "ccb-guide-data@users.noreply.github.com",
  authToken = "",
}) {
  if (!Array.isArray(files) || files.length === 0) {
    throw new Error("publishFilesViaGit requires at least one file entry");
  }

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "ccb-guide-gitpub-"));
  const bareDir = path.join(tmpRoot, "repo.git");
  const blobTmpDir = path.join(tmpRoot, "blobs");
  fs.mkdirSync(blobTmpDir, { recursive: true });

  const gitEnv = {
    ...process.env,
    GIT_TERMINAL_PROMPT: "0",
    GIT_AUTHOR_NAME: authorName,
    GIT_AUTHOR_EMAIL: authorEmail,
    GIT_COMMITTER_NAME: authorName,
    GIT_COMMITTER_EMAIL: authorEmail,
  };

  // Pass GitHub token via HTTP extraheader rather than embedding secrets in argv/logs
  const authArgs = [];
  if (authToken && /^https:\/\/github\.com\//i.test(remoteUrl)) {
    const basic = Buffer.from(`x-access-token:${authToken}`, "utf8").toString(
      "base64",
    );
    authArgs.push(
      "-c",
      `http.https://github.com/.extraheader=AUTHORIZATION: basic ${basic}`,
    );
  }

  const runGit = (args, opts = {}) =>
    execFileSync("git", [...authArgs, ...args], {
      env: gitEnv,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      stdio: ["pipe", "pipe", "pipe"],
      ...opts,
    }).trim();

  try {
    let hasExistingBranch = true;
    try {
      runGit([
        "clone",
        "--bare",
        "--filter=blob:none",
        "--depth",
        "1",
        "--single-branch",
        "--branch",
        branch,
        remoteUrl,
        bareDir,
      ]);
    } catch (err) {
      const stderr = String(err?.stderr ?? err?.message ?? "");
      if (
        /Remote branch .* not found/i.test(stderr) ||
        /warning: You appear to have cloned an empty repository/i.test(stderr)
      ) {
        hasExistingBranch = false;
        fs.rmSync(bareDir, { recursive: true, force: true });
        fs.mkdirSync(bareDir, { recursive: true });
        runGit(["-C", bareDir, "init", "--bare"]);
        runGit(["-C", bareDir, "remote", "add", "origin", remoteUrl]);
      } else {
        throw err;
      }
    }

    let parentSha = null;
    if (hasExistingBranch) {
      try {
        parentSha = runGit(["-C", bareDir, "rev-parse", `refs/heads/${branch}`]);
        runGit(["-C", bareDir, "read-tree", parentSha]);
      } catch {
        parentSha = null;
      }
    }

    // Deduplicate identical content buffers/strings so we only hash-object once
    const shaByContentRef = new Map();
    const indexLines = [];
    let blobCounter = 0;

    for (const entry of files) {
      const relPath = entry.path.replace(/^\/+/, "");
      let sha = entry.sha;
      if (!sha) {
        const content = entry.content;
        sha = shaByContentRef.get(content);
        if (!sha) {
          const tmpFile = path.join(blobTmpDir, `blob-${blobCounter++}.dat`);
          fs.writeFileSync(tmpFile, content);
          sha = runGit(["-C", bareDir, "hash-object", "-w", tmpFile]);
          fs.rmSync(tmpFile, { force: true });
          shaByContentRef.set(content, sha);
        }
      }
      indexLines.push(`100644 blob ${sha}\t${relPath}`);
    }

    runGit(["-C", bareDir, "update-index", "--index-info"], {
      input: `${indexLines.join("\n")}\n`,
    });

    const treeSha = runGit(["-C", bareDir, "write-tree"]);
    const commitArgs = ["-C", bareDir, "commit-tree", treeSha];
    if (parentSha) {
      commitArgs.push("-p", parentSha);
    }
    commitArgs.push("-m", commitMessage);
    const commitSha = runGit(commitArgs);

    runGit([
      "-C",
      bareDir,
      "push",
      "origin",
      `${commitSha}:refs/heads/${branch}`,
    ]);

    return { commitSha, treeSha, parentSha };
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}
