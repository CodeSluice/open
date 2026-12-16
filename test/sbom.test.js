// `--sbom` in the Node CLI: gateway mode writes the document the response already carries, local mode refuses with a
// pointer to the engine that owns the lockfile parsers (never an empty inventory).
const assert = require("node:assert");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { test } = require("node:test");

const BIN = path.join(__dirname, "..", "bin", "codesluice.js");
// Scan fixtures live in `cli/tests/fixtures` — outside `test/`, so `node --test` does not collect them.
const CLEAN = path.join(__dirname, "..", "tests", "fixtures", "clean");

const SBOM = {
  bomFormat: "CycloneDX",
  specVersion: "1.5",
  version: 1,
  components: [{ type: "library", name: "lodash", version: "4.17.21", purl: "pkg:npm/lodash@4.17.21" }],
};

function gateway(body) {
  const server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    });
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve({ server, port: server.address().port }));
  });
}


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

test("gateway mode writes the SBOM the response carries", async () => {
  const { server, port } = await gateway({
    scan_id: "scan-1",
    gate_decision: "ALLOW",
    health_score: 100,
    channel_processed: "cli",
    llm_used: false,
    sca: { status: "matched", advisories: 1, components: 1 },
    report: {
      status: "completed",
      decision: "ALLOW",
      code_health_score: 100,
      min_score: 60,
      isolated_findings: [],
      summary: { total_findings: 0 },
      sca: { status: "matched", advisories: 1, components: 1 },
      sbom: SBOM,
    },
  });

  const target = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "codesluice-sbom-")), "nested", "sbom.cdx.json");
  try {
    const result = await run([
      BIN,
      "scan",
      CLEAN,
      "--key",
      "k",
      "--server",
      `http://127.0.0.1:${port}`,
      "--sbom",
      target,
    ]);
    assert.strictEqual(result.status, 0, result.stderr);
    const written = JSON.parse(fs.readFileSync(target, "utf8"));
    assert.strictEqual(written.bomFormat, "CycloneDX");
    assert.strictEqual(written.components[0].purl, "pkg:npm/lodash@4.17.21");
    assert.match(result.stderr, /1 component\(s\), CycloneDX 1\.5/);
  } finally {
    server.close();
  }
});

test("local mode refuses instead of writing an empty inventory", async () => {
  const target = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "codesluice-sbom-")), "sbom.cdx.json");
  const result = await run([BIN, "scan", CLEAN, "--sbom", target]);
  assert.strictEqual(result.status, 2, "a usage error, not a gate verdict");
  assert.match(result.stderr, /no lockfile parsers/i);
  assert.ok(!fs.existsSync(target), "nothing written");
});
