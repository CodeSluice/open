// The dependency verdict must reach a CI log: "clean" and "unchecked" cannot look alike.
const assert = require("node:assert");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { test } = require("node:test");

const BIN = path.join(__dirname, "..", "bin", "vibeguardgate.js");
const CLEAN = path.join(__dirname, "..", "tests", "fixtures", "clean");

function run(args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, { encoding: "utf8" });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("close", (status) => resolve({ status, stdout, stderr }));
  });
}

function gateway(status, sca) {
  const server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          scan_id: "s1",
          gate_decision: "ALLOW",
          health_score: 100,
          channel_processed: "cli",
          llm_used: false,
          sca,
          report: { decision: "ALLOW", code_health_score: 100, min_score: 60, isolated_findings: [], summary: {}, sca },
        })
      );
    });
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve({ server, port: server.address().port }));
  });
}

test("a matched feed is reported with its counts", async () => {
  const { server, port } = await gateway("matched", { status: "matched", advisories: 1400, components: 623 });
  try {
    const result = await run([BIN, "scan", CLEAN, "--key", "k", "--server", `http://127.0.0.1:${port}`]);
    assert.match(result.stderr, /623 component\(s\) checked against 1400 advisory/i);
  } finally {
    server.close();
  }
});

test("a missing feed says the dependencies were NOT checked", async () => {
  const { server, port } = await gateway("no-definitions", { status: "no-definitions", advisories: 0, components: 42 });
  try {
    const result = await run([BIN, "scan", CLEAN, "--key", "k", "--server", `http://127.0.0.1:${port}`]);
    assert.match(result.stderr, /known vulnerabilities were NOT checked/i);
    assert.match(result.stderr, /42 component/);
  } finally {
    server.close();
  }
});

test("no lockfile is its own message", async () => {
  const { server, port } = await gateway("no-lockfile", { status: "no-lockfile", advisories: 0, components: 0 });
  try {
    const result = await run([BIN, "scan", CLEAN, "--key", "k", "--server", `http://127.0.0.1:${port}`]);
    assert.match(result.stderr, /no lockfile in the scanned tree/i);
  } finally {
    server.close();
  }
});

test("stdout stays machine-parseable with --json", async () => {
  const { server, port } = await gateway("matched", { status: "matched", advisories: 1, components: 1 });
  try {
    const result = await run([BIN, "scan", CLEAN, "--key", "k", "--server", `http://127.0.0.1:${port}`, "--json"]);
    JSON.parse(result.stdout); // the verdict goes to stderr, so this must not throw
    assert.match(result.stderr, /sca:/);
  } finally {
    server.close();
  }
});
