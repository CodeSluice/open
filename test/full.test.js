"use strict";

const { test } = require("node:test");
const assert = require("node:assert");
const path = require("path");
const { execFileSync } = require("node:child_process");
const { findFullEngine } = require("../src/cli.js");

const CLI = path.join(__dirname, "..", "bin", "codesluice.js");
const DIRTY = path.join(__dirname, "..", "tests", "fixtures", "dirty");
const CLEAN = path.join(__dirname, "..", "tests", "fixtures", "clean");

function run(args, opts = {}) {
  try {
    return { code: 0, stdout: execFileSync(process.execPath, [CLI, ...args], { encoding: "utf8", ...opts }) };
  } catch (err) {
    return { code: err.status ?? 1, stdout: err.stdout || "" };
  }
}

const engineSkip = findFullEngine() ? false : "full Python engine not installed";

test("--full delegates a dirty directory to the full engine", { skip: engineSkip }, () => {
  const { code, stdout } = run(["scan", DIRTY, "--full", "--json"]);
  assert.strictEqual(code, 1);
  const report = JSON.parse(stdout);
  assert.strictEqual(report.decision, "BLOCK");
  assert.ok(report.isolated_findings.length >= 8);
});

test("--full allows a clean directory", { skip: engineSkip }, () => {
  const { code, stdout } = run(["scan", CLEAN, "--full", "--json"]);
  assert.strictEqual(code, 0);
  assert.strictEqual(JSON.parse(stdout).decision, "ALLOW");
});

test("--full rejects a gateway key instead of silently scanning locally", () => {
  const { code } = run(["scan", CLEAN, "--full", "--key", "vg_test_key"]);
  assert.strictEqual(code, 2);
});
