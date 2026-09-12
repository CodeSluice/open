/**
 * Unit tests for the pure scan + diagnostics logic (compiled from TS).
 * Runs with `node --test out/test/` — no VS Code host required.
 */

const { test } = require("node:test");
const assert = require("node:assert");
const path = require("node:path");

const { mapToDiagnostics } = require("../out/mapToDiagnostics.js");
const { scanWorkspace } = require("../out/scan.js");

const DIRTY = path.join(__dirname, "..", "..", "tests", "fixtures", "dirty");
const CLEAN = path.join(__dirname, "..", "..", "tests", "fixtures", "clean");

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
    assert.strictEqual(captured[0].headers["x-vibeguard-key"], "vg_test_key");
    assert.strictEqual(captured[0].body.channel, "vscode");
    assert.strictEqual(captured[0].body.min_score, 60); // gate threshold forwarded
  } finally {
    httpServer.close();
  }
});
