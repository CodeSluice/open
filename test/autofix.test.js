"use strict";

const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync, spawnSync } = require("node:child_process");
const { findFullEngine } = require("../src/cli.js");

const CLI = path.join(__dirname, "..", "bin", "codesluice.js");
const DIRTY = path.join(__dirname, "..", "tests", "fixtures", "dirty");
const engineSkip = findFullEngine() ? false : "full Python engine not installed";

test("fix prints the mechanical diff without writing", { skip: engineSkip }, () => {
  const before = fs.readFileSync(path.join(DIRTY, "frontend", "App.tsx"), "utf8");
  const result = spawnSync(process.execPath, [CLI, "fix", DIRTY], { encoding: "utf8" });
  assert.strictEqual(result.status, 0);
  assert.match(result.stdout, /AbortSignal\.timeout/);
  assert.strictEqual(fs.readFileSync(path.join(DIRTY, "frontend", "App.tsx"), "utf8"), before);
});

test("fix --pr refuses a dirty working tree", { skip: engineSkip }, () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "codesluice-fixpr-"));
  try {
    execFileSync("git", ["init", "-q"], { cwd: repo });
    execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: repo });
    execFileSync("git", ["config", "user.name", "Test"], { cwd: repo });
    fs.writeFileSync(path.join(repo, "app.py"), "x = 1\n");
    execFileSync("git", ["add", "app.py"], { cwd: repo });
    execFileSync("git", ["commit", "-q", "-m", "init"], { cwd: repo });
    fs.writeFileSync(path.join(repo, "app.py"), "x = 2\n");
    const result = spawnSync(process.execPath, [CLI, "fix", repo, "--pr"], { encoding: "utf8" });
    assert.strictEqual(result.status, 2);
    assert.match(result.stderr, /clean working tree/);
  } finally {
    if (process.platform === "win32") {
      spawnSync("cmd", ["/c", "rmdir", "/s", "/q", repo], { stdio: "ignore" });
    } else {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  }
});
