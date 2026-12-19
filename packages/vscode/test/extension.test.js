/**
 * Unit tests for the pure scan + diagnostics logic (compiled from TS).
 * Runs with `node --test out/test/` — no VS Code host required.
 */

const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const { mapToDiagnostics } = require("../out/mapToDiagnostics.js");
const { scanWorkspace } = require("../out/scan.js");

/**
 * The scan fixtures live at `<repo>/tests/fixtures` in the monorepo, but in the split
 * `open` repo this package sits under `packages/vscode`, where the same files live at
 * `<repo>/packages/cli/tests/fixtures`. Resolve whichever layout we are checked out in
 * so the extension's tests pass in both (they failed the `vscode` CI job in `open` with
 * ENOENT on `packages/tests/fixtures`).
 */
function fixturesRoot() {
  const candidates = [
    path.join(__dirname, "..", "..", "tests", "fixtures"),
    path.join(__dirname, "..", "..", "cli", "tests", "fixtures"),
    path.join(__dirname, "..", "..", "..", "tests", "fixtures"),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, "dirty"))) return dir;
  }
  throw new Error("scan fixtures not found; tried: " + candidates.join(", "));
}

const FIXTURES = fixturesRoot();
const DIRTY = path.join(FIXTURES, "dirty");
const CLEAN = path.join(FIXTURES, "clean");

test("mapToDiagnostics maps severities and lines", () => {
  const out = mapToDiagnostics([
    { vector: 38, severity: "CRITICAL", file: "backend/api.py", line: 5, flaw: "except pass", fix: "log it" },
    { vector: 69, severity: "MEDIUM", file: "frontend/App.tsx", flaw: "polling" },
  ]);
  assert.strictEqual(out.length, 2);
  assert.strictEqual(out[0].severity, "error");
  assert.strictEqual(out[0].line, 5);
  assert.ok(out[0].message.includes("V38"));
  assert.strictEqual(out[1].severity, "warning");
  assert.strictEqual(out[1].line, 1); // default when no line
  assert.strictEqual(out[0].fix, "log it");
});

test("mapToDiagnostics maps HIGH to error, LOW to information", () => {
  const out = mapToDiagnostics([
    { vector: 21, severity: "HIGH", file: "a.py", flaw: "n+1" },
    { vector: 7, severity: "LOW", file: "b.py", flaw: "smell" },
  ]);
  assert.strictEqual(out[0].severity, "error");
  assert.strictEqual(out[1].severity, "information");
});

test("scanWorkspace blocks dirty fixture locally (free tier)", async () => {
  const report = await scanWorkspace(DIRTY, { apiKey: "", server: "", minScore: 60 });
  assert.strictEqual(report.decision, "BLOCK");
  const vectors = new Set(report.isolated_findings.map((f) => f.vector));
  assert.ok(vectors.has(38) && vectors.has(13));
});

test("scanWorkspace allows clean fixture locally", async () => {
  const report = await scanWorkspace(CLEAN, { apiKey: "", server: "", minScore: 60 });
  assert.strictEqual(report.decision, "ALLOW");
  assert.strictEqual(report.code_health_score, 100);
});

test("scanWorkspace local scanner mode labels the workspace and reports invalid tools", async () => {
  const report = await scanWorkspace(CLEAN, { apiKey: "", server: "", minScore: 60, scanners: "not-a-scanner" });
  assert.strictEqual(report.scanner.scope, "workspace");
  assert.strictEqual(report.scanner.complete_repo, false);
  assert.match(report.scanner.error, /unsupported scanner/);
});

test("scanWorkspace rejects local scanners in gateway mode", async () => {
  await assert.rejects(
    () => scanWorkspace(CLEAN, { apiKey: "vg_test_key", server: "http://127.0.0.1:9", minScore: 60, scanners: "opengrep" }),
    /local-mode only/,
  );
});

test("scanWorkspace gateway mode calls the gateway with the key", async () => {
  const http = require("node:http");
  const captured = [];
  const httpServer = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      captured.push({ url: req.url, headers: req.headers, body: JSON.parse(body) });
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({
        gate_decision: "ALLOW",
        health_score: 90,
        llm_used: false,
        report: { isolated_findings: [], summary: { total_findings: 0, mode: "gateway-3-phase" } },
      }));
    });
  });
  await new Promise((r) => httpServer.listen(0, "127.0.0.1", r));
  const port = httpServer.address().port;
  try {
    const report = await scanWorkspace(CLEAN, {
      apiKey: "vg_test_key",
      server: `http://127.0.0.1:${port}`,
      minScore: 60,
    });
    assert.strictEqual(report.decision, "ALLOW");
    assert.strictEqual(captured.length, 1);
    assert.strictEqual(captured[0].url, "/v1/gateway/scan");
    assert.strictEqual(captured[0].headers["x-codesluice-key"], "vg_test_key");
    assert.strictEqual(captured[0].body.channel, "vscode");
    assert.strictEqual(captured[0].body.min_score, 60); // gate threshold forwarded
  } finally {
    httpServer.close();
  }
});
