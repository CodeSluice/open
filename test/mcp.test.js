"use strict";

/** MCP protocol tests (W5.1/W5.2): spawn the real stdio server, speak JSON-RPC. */

const { test } = require("node:test");
const assert = require("node:assert");
const { spawn } = require("node:child_process");
const path = require("path");

const SERVER = path.join(__dirname, "..", "bin", "codesluice-mcp.js");

function spawnServer(env) {
  const child = spawn(process.execPath, [SERVER], {
    env: { ...process.env, ...env },
    stdio: ["pipe", "pipe", "pipe"],
  });
  let buf = "";
  const pending = [];
  const requests = [];
  child.stdout.on("data", (chunk) => {
    buf += chunk.toString();
    let idx;
    while ((idx = buf.indexOf("\n")) !== -1) {
      const line = buf.slice(0, idx);
      buf = buf.slice(idx + 1);
      if (!line.trim()) continue;
      const msg = JSON.parse(line);
      const waiter = pending.shift();
      if (waiter) waiter.resolve(msg);
    }
  });
  return {
    child,
    call(method, params, id = requests.length + 1) {
      requests.push(id);
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`timeout for ${method}`)), 5000);
        pending.push({ resolve: (m) => { clearTimeout(timer); resolve(m); } });
      });
    },
    close() {
      child.stdin.end();
    },
  };
}

const DIRTY = {
  "backend/api.py": "from fastapi import FastAPI\napp = FastAPI()\nSECRET_KEY = \"super_secret_jwt_2026\"\n@app.get(\"/users\")\ndef get_users():\n    try:\n        for uid in ids:\n            db.execute(\"SELECT * FROM users WHERE id = \" + str(uid))\n    except:\n        pass\n",
  "database/schema.sql": "CREATE TABLE orders (id INT, user_id INT REFERENCES users(id));\nDELETE FROM orders;\n",
};
const CLEAN = { "backend/api.py": "import os\nSECRET_KEY = os.getenv(\"JWT_SECRET_KEY\")\ndef ok():\n    return 1\n" };

test("initialize returns protocol + server info", async () => {
  const s = spawnServer({});
  try {
    const resp = await s.call("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "test", version: "1" } });
    assert.strictEqual(resp.jsonrpc, "2.0");
    assert.ok(resp.id);
    assert.strictEqual(resp.result.serverInfo.name, "codesluice-mcp");
    assert.strictEqual(resp.result.protocolVersion, "2024-11-05");
    assert.ok(resp.result.capabilities.tools);
  } finally {
    s.close();
  }
});

// Version negotiation — the lifecycle spec requires echoing a version the server supports and counter-offering
// otherwise. Hardcoding one revision meant a client that speaks only a newer revision got an older answer and
// disconnected; today's clients ask for far newer than the oldest revision this server used to advertise.
test("initialize echoes every supported protocol version", async () => {
  for (const version of ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"]) {
    const s = spawnServer({});
    try {
      const resp = await s.call("initialize", { protocolVersion: version, capabilities: {}, clientInfo: { name: "test", version: "1" } });
      assert.strictEqual(resp.result.protocolVersion, version, `must echo ${version}`);
    } finally {
      s.close();
    }
  }
});

test("initialize counter-offers the newest supported version for an unknown one", async () => {
  const s = spawnServer({});
  try {
    const resp = await s.call("initialize", { protocolVersion: "2026-07-28", capabilities: {}, clientInfo: { name: "test", version: "1" } });
    // The modern era is stateless (no `initialize` at all); this server is legacy-only, so it answers with its
    // newest legacy revision and the client decides whether to continue — the spec's counter-offer rule.
    assert.strictEqual(resp.result.protocolVersion, "2025-11-25");
  } finally {
    s.close();
  }
});

test("initialize without a version string counter-offers instead of crashing", async () => {
  const s = spawnServer({});
  try {
    const resp = await s.call("initialize", { capabilities: {} });
    assert.strictEqual(resp.result.protocolVersion, "2025-11-25");
  } finally {
    s.close();
  }
});

test("tools/list exposes codesluice_scan", async () => {
  const s = spawnServer({});
  try {
    const resp = await s.call("tools/list", {});
    const tools = resp.result.tools;
    assert.strictEqual(tools.length, 1);
    assert.strictEqual(tools[0].name, "codesluice_scan");
    assert.ok(tools[0].inputSchema.properties.files);
    assert.ok(tools[0].inputSchema.properties.scanners);
  } finally {
    s.close();
  }
});

test("tools/call BLOCKs dirty files locally (free tier, isError true)", async () => {
  const s = spawnServer({});
  try {
    const resp = await s.call("tools/call", { name: "codesluice_scan", arguments: { files: DIRTY } });
    assert.strictEqual(resp.result.isError, true);
    const report = JSON.parse(resp.result.content[0].text);
    assert.strictEqual(report.decision, "BLOCK");
    const vectors = new Set(report.isolated_findings.map((f) => f.vector));
    assert.ok(vectors.has(38) && vectors.has(13));
  } finally {
    s.close();
  }
});

test("tools/call ALLOWs clean files locally", async () => {
  const s = spawnServer({});
  try {
    const resp = await s.call("tools/call", { name: "codesluice_scan", arguments: { files: CLEAN } });
    assert.strictEqual(resp.result.isError, false);
    const report = JSON.parse(resp.result.content[0].text);
    assert.strictEqual(report.decision, "ALLOW");
  } finally {
    s.close();
  }
});

test("local scanner mode labels the payload and reports invalid tool names", async () => {
  const s = spawnServer({});
  try {
    const resp = await s.call("tools/call", {
      name: "codesluice_scan",
      arguments: { files: CLEAN, scanners: "not-a-scanner" },
    });
    const report = JSON.parse(resp.result.content[0].text);
    assert.strictEqual(report.scanner.scope, "file-payload");
    assert.strictEqual(report.scanner.complete_repo, false);
    assert.strictEqual(report.scanner.files_written, 1);
    assert.strictEqual(report.scanner.files_skipped, 0);
    assert.match(report.scanner.error, /unsupported scanner/);
  } finally {
    s.close();
  }
});

test("local scanner mode refuses an escaping payload path", async () => {
  const s = spawnServer({});
  try {
    const resp = await s.call("tools/call", {
      name: "codesluice_scan",
      arguments: { files: { "../escape.py": "x = 1\n", "good.py": "x = 1\n" }, scanners: "not-a-scanner" },
    });
    const report = JSON.parse(resp.result.content[0].text);
    assert.strictEqual(report.scanner.files_written, 1);
    assert.strictEqual(report.scanner.files_skipped, 1);
  } finally {
    s.close();
  }
});

test("local scanners are rejected in gateway mode", async () => {
  const s = spawnServer({ CODESLUICE_API_KEY: "vg_test_key", CODESLUICE_SERVER: "http://127.0.0.1:9" });
  try {
    const resp = await s.call("tools/call", {
      name: "codesluice_scan",
      arguments: { files: { "a.py": "x = 1\n" }, scanners: "opengrep" },
    });
    assert.strictEqual(resp.result.isError, true);
    assert.match(resp.result.content[0].text, /local-mode only/);
  } finally {
    s.close();
  }
});

test("tools/call with missing files returns a tool error", async () => {
  const s = spawnServer({});
  try {
    const resp = await s.call("tools/call", { name: "codesluice_scan", arguments: {} });
    assert.strictEqual(resp.result.isError, true);
  } finally {
    s.close();
  }
});

test("ping responds", async () => {
  const s = spawnServer({});
  try {
    const resp = await s.call("ping", {});
    assert.deepStrictEqual(resp.result, {});
  } finally {
    s.close();
  }
});

test("unknown method returns JSON-RPC error", async () => {
  const s = spawnServer({});
  try {
    const resp = await s.call("bogus/method", {});
    assert.strictEqual(resp.error.code, -32601);
  } finally {
    s.close();
  }
});

test("gateway mode calls the remote API with the user's key (W5.2)", async () => {
  const http = require("node:http");
  const captured = [];
  const httpServer = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      captured.push({ url: req.url, headers: req.headers, body: JSON.parse(body) });
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({
        gate_decision: "BLOCK",
        health_score: 30,
        llm_used: true,
        report: { isolated_findings: [{ vector: 77, severity: "HIGH", flaw: "llm-found", fix: "x" }], summary: { total_findings: 1 } },
      }));
    });
  });
  await new Promise((r) => httpServer.listen(0, "127.0.0.1", r));
  const port = httpServer.address().port;

  try {
    const s = spawnServer({ CODESLUICE_API_KEY: "vg_test_key", CODESLUICE_SERVER: `http://127.0.0.1:${port}` });
    try {
      const resp = await s.call("tools/call", { name: "codesluice_scan", arguments: { files: { "a.py": "x" } } });
      assert.strictEqual(resp.result.isError, true); // BLOCK surfaced
      assert.strictEqual(captured.length, 1);
      assert.strictEqual(captured[0].url, "/v1/gateway/scan");
      assert.strictEqual(captured[0].headers["x-codesluice-key"], "vg_test_key");
      assert.strictEqual(captured[0].body.channel, "mcp");
    } finally {
      s.close();
    }
  } finally {
    httpServer.close();
  }
});
