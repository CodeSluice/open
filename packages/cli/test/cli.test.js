"use strict";

const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("node:child_process");

const CLI = path.join(__dirname, "..", "bin", "codesluice.js");
// Fixtures live INSIDE the package (under tests/, which `node --test` ignores)
// so the subtree split keeps them for the open repo. The `tests/` prefix also
// keeps our own engine from scanning intentionally-dirty fixtures (dogfood).
const DIRTY = path.join(__dirname, "..", "tests", "fixtures", "dirty");
const CLEAN = path.join(__dirname, "..", "tests", "fixtures", "clean");

function run(args, opts = {}) {
  try {
    const stdout = execFileSync(process.execPath, [CLI, ...args], { encoding: "utf8", ...opts });
    return { code: 0, stdout };
  } catch (err) {
    return { code: err.status ?? 1, stdout: err.stdout || "" };
  }
}

test("dirty fixture blocks (exit 1) with known vectors", () => {
  const { code, stdout } = run(["scan", DIRTY]);
  assert.strictEqual(code, 1);
  for (const v of [11, 38, 69, 13, 82, 21]) {
    assert.ok(new RegExp(`V\\s*${v}\\b`).test(stdout), `expected vector ${v} in output:\n${stdout}`);
  }
});

test("clean fixture allows (exit 0)", () => {
  const { code } = run(["scan", CLEAN]);
  assert.strictEqual(code, 0);
});

test("--json emits a parseable report", () => {
  const { code, stdout } = run(["scan", DIRTY, "--json"]);
  assert.strictEqual(code, 1);
  const report = JSON.parse(stdout);
  assert.strictEqual(report.decision, "BLOCK");
  assert.ok(report.isolated_findings.length >= 8);
  assert.ok(report.code_health_score <= 60);
});

test("min-score threshold can flip a borderline scan", () => {
  const { code } = run(["scan", DIRTY, "--min-score", "5"]);
  assert.strictEqual(code, 1); // still BLOCK: CRITICALs present
});

test("version flag prints semver", () => {
  const { code, stdout } = run(["--version"]);
  assert.strictEqual(code, 0);
  assert.match(stdout.trim(), /^\d+\.\d+\.\d+$/);
});

test("unknown option is a usage error (exit 2)", () => {
  const { code } = run(["scan", "--bogus"]);
  assert.strictEqual(code, 2);
});

test("nonexistent path is a usage error (exit 2)", () => {
  const { code } = run(["scan", "/nonexistent"]);
  assert.strictEqual(code, 2);
});

test("gateway unreachable in --key mode fails CLOSED (exit 1, BLOCK, vector 60)", () => {
  const { code, stdout } = run(["scan", CLEAN, "--key", "vg_test_key", "--server", "http://127.0.0.1:1", "--json"]);
  assert.strictEqual(code, 1); // BLOCK, not usage error
  const report = JSON.parse(stdout);
  assert.strictEqual(report.decision, "BLOCK");
  assert.strictEqual(report.code_health_score, 0);
  const vectors = new Set(report.isolated_findings.map((f) => f.vector));
  assert.ok(vectors.has(60)); // fail-closed vector-60 finding
});

test("single-file scan works (R5 agent-loop guard)", () => {
  const dirtyFile = path.join(DIRTY, "backend", "api.py");
  const { code, stdout } = run(["scan", dirtyFile, "--json"]);
  assert.strictEqual(code, 1);
  const report = JSON.parse(stdout);
  assert.strictEqual(report.decision, "BLOCK");
  assert.ok(report.isolated_findings.length >= 3);

  const cleanFile = path.join(CLEAN, "backend", "llm_ok.py");
  const clean = run(["scan", cleanFile, "--json"]);
  assert.strictEqual(clean.code, 0);
  assert.strictEqual(JSON.parse(clean.stdout).code_health_score, 100);
});

test("init installs the guardrails pack into a target dir", () => {
  const fs = require("node:fs");
  const os = require("node:os");
  const target = fs.mkdtempSync(path.join(os.tmpdir(), "codesluice-init-"));
  const { code, stdout } = run(["init", target]);
  assert.strictEqual(code, 0);
  for (const rel of [
    ".guardrails/engine.sh",
    ".guardrails/rules.json",
    ".github/workflows/vibe-guardrails.yml",
    ".pre-commit-config.yaml",
    ".vscode/tasks.json",
  ]) {
    assert.ok(fs.existsSync(path.join(target, rel)), `missing ${rel}`);
  }
  const rules = JSON.parse(fs.readFileSync(path.join(target, ".guardrails/rules.json"), "utf8"));
  assert.strictEqual(rules.length, 144); // full vector catalog — matches engine/src/engine/vectors/vectors.json
  assert.ok(stdout.includes("guardrails installed"));
  fs.rmSync(target, { recursive: true, force: true });
});

test("gateway scan forwards min_score in the payload", async () => {
  const http = require("node:http");
  let captured = null;
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      captured = JSON.parse(body);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({
        health_score: 80, gate_decision: "BLOCK",
        report: { min_score: 75, isolated_findings: [], summary: { total_findings: 1 } },
        llm_used: false,
      }));
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  try {
    const { gatewayScanFiles } = require("../src/gateway.js");
    const report = await gatewayScanFiles({
      files: { "a.py": "x = 1" }, apiKey: "k", server: `http://127.0.0.1:${port}`, minScore: 75, repository: "acme/shop",
    });
    assert.strictEqual(captured.min_score, 75);
    assert.strictEqual(captured.repository, "acme/shop");
    assert.strictEqual(report.min_score, 75);
  } finally {
    server.close();
  }
});

test("the repository name comes from the origin remote, without credentials", () => {
  const { repositoryName } = require("../src/gateway.js");
  const { spawnSync } = require("node:child_process");
  const os = require("node:os");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "codesluice-repo-"));
  const git = (...args) => spawnSync("git", args, { cwd: root });
  try {
    assert.strictEqual(repositoryName(root), undefined); // not a checkout
    git("init", "-q");
    assert.strictEqual(repositoryName(root), undefined); // no remote
    git("remote", "add", "origin", "git@github.com:Acme/Shop.git");
    assert.strictEqual(repositoryName(root), "acme/shop");
    git("remote", "set-url", "origin", "https://user:s3cret-token@github.com/acme/web.app.git");
    assert.strictEqual(repositoryName(root), "acme/web.app");
    git("remote", "set-url", "origin", "https://s3cret-token@github.com/");
    assert.ok(!String(repositoryName(root)).includes("s3cret"));
    fs.mkdirSync(path.join(root, "sub"));
    assert.strictEqual(repositoryName(path.join(root, "sub")), undefined); // paths would not match
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
