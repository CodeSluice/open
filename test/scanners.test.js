"use strict";

const assert = require("node:assert");
const { test } = require("node:test");
const { spawnSync } = require("node:child_process");
const path = require("node:path");
const { parseOpengrep, parseGitleaks, parseOsv, resolveTools, mergeFindings } = require("../src/scanners.js");

const CLI = path.join(__dirname, "..", "bin", "codesluice.js");
const CLEAN = path.join(__dirname, "..", "tests", "fixtures", "clean");

function run(args) {
  return spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8" });
}

test("resolveTools understands none, auto and a list", () => {
  assert.deepStrictEqual(resolveTools("none"), []);
  assert.deepStrictEqual(resolveTools("auto"), ["opengrep", "gitleaks", "osv-scanner"]);
  assert.deepStrictEqual(resolveTools("gitleaks,opengrep"), ["gitleaks", "opengrep"]);
  assert.deepStrictEqual(resolveTools("osv"), ["osv-scanner"]);
  assert.throws(() => resolveTools("semgrep"), /unsupported scanner/);
});

test("Opengrep findings map to a vector, CWE and source", () => {
  const parsed = parseOpengrep(
    {
      results: [
        {
          check_id: "js-tls-reject-unauthorized-false",
          path: "app.js",
          start: { line: 4 },
          extra: { message: "TLS check disabled", severity: "ERROR" },
        },
      ],
    },
    ".",
  );
  assert.deepStrictEqual(parsed.unmapped, []);
  assert.strictEqual(parsed.findings.length, 1);
  const finding = parsed.findings[0];
  assert.strictEqual(finding.vector, 142);
  assert.strictEqual(finding.source, "opengrep");
  assert.strictEqual(finding.rule_id, "js-tls-reject-unauthorized-false");
  assert.match(finding.cwe, /CWE-295/);
  assert.strictEqual(finding.severity, "HIGH");
});

test("Opengrep's pack-path prefix is stripped from the rule id", () => {
  const parsed = parseOpengrep(
    {
      results: [
        {
          check_id: "engine.src.engine.scanners.opengrep.js-tls-reject-unauthorized-false",
          path: "app.js",
          start: { line: 1 },
          extra: { message: "TLS check disabled", severity: "ERROR" },
        },
      ],
    },
    ".",
  );
  assert.deepStrictEqual(parsed.unmapped, []);
  assert.strictEqual(parsed.findings[0].rule_id, "js-tls-reject-unauthorized-false");
  assert.strictEqual(parsed.findings[0].vector, 142);
});

test("unknown Opengrep rules are reported, not silently ignored", () => {
  const parsed = parseOpengrep({ results: [{ check_id: "custom-unknown", path: "a.js", start: { line: 1 } }] }, ".");
  assert.deepStrictEqual(parsed.findings, []);
  assert.deepStrictEqual(parsed.unmapped, ["custom-unknown"]);
});

test("Gitleaks findings never reproduce the secret value", () => {
  const findings = parseGitleaks(
    [
      {
        RuleID: "aws-access-token",
        Description: "AWS Access Token",
        File: "config.py",
        StartLine: 1,
        Secret: "AKIA1234567890ABCDEF",
        Match: "AKIA1234567890ABCDEF",
      },
      {
        RuleID: "aws-access-token",
        Description: "AWS Access Token",
        File: "docs/README.md",
        StartLine: 10,
        Secret: "AKIA1234567890ABCDEF",
        Match: "AKIA1234567890ABCDEF",
      },
    ],
    ".",
  );
  assert.strictEqual(findings.length, 1);
  assert.strictEqual(findings[0].vector, 11);
  assert.strictEqual(findings[0].source, "gitleaks");
  assert.ok(!JSON.stringify(findings[0]).includes("AKIA1234567890ABCDEF"));
});

test("OSV-Scanner findings map to V12 with severity, CWE and a fix", () => {
  const parsed = parseOsv(
    {
      results: [
        {
          source: { path: "package-lock.json" },
          packages: [
            {
              package: { name: "lodash", version: "4.17.15", ecosystem: "npm" },
              groups: [{ ids: ["GHSA-test-0001"], aliases: ["CVE-2026-0001"], max_severity: "7.2" }],
              vulnerabilities: [
                {
                  id: "GHSA-test-0001",
                  summary: "Test advisory",
                  aliases: ["CVE-2026-0001"],
                  database_specific: { severity: "HIGH", cwe_ids: ["CWE-77"] },
                  affected: [
                    {
                      package: { name: "lodash", ecosystem: "npm" },
                      ranges: [{ events: [{ fixed: "4.17.21" }] }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
    ".",
  );
  assert.strictEqual(parsed.truncated, false);
  assert.strictEqual(parsed.findings.length, 1);
  const finding = parsed.findings[0];
  assert.strictEqual(finding.vector, 12);
  assert.strictEqual(finding.severity, "HIGH");
  assert.strictEqual(finding.rule_id, "GHSA-test-0001");
  assert.strictEqual(finding.cwe, "CWE-77");
  assert.match(finding.fix, /4\.17\.21/);
});

test("line-less external advisories on one lockfile are all kept", () => {
  const one = { vector: 12, file: "package-lock.json", line: null, rule_id: "A", flaw: "a" };
  const two = { vector: 12, file: "package-lock.json", line: null, rule_id: "B", flaw: "b" };
  assert.deepStrictEqual(mergeFindings([], [one, two]), [one, two]);
});

test("native findings win at the same vector/file/line", () => {
  const native = [{ vector: 11, file: "a.py", line: 2, source: "native" }];
  const external = [{ vector: 11, file: "a.py", line: 2, source: "gitleaks" }];
  assert.deepStrictEqual(mergeFindings(native, external), native);
});

test("--scanners reports tool status in the local JSON report", () => {
  const result = run(["scan", CLEAN, "--json", "--scanners", "auto"]);
  assert.ok([0, 1].includes(result.status), result.stderr);
  const report = JSON.parse(result.stdout);
  assert.strictEqual(report.scanner.mode, "auto");
  assert.ok("opengrep" in report.scanner.tools);
  assert.ok("gitleaks" in report.scanner.tools);
});

test("--scanners is rejected with a gateway key instead of being ignored", () => {
  const result = run(["scan", CLEAN, "--key", "k", "--server", "http://127.0.0.1:1", "--scanners", "auto"]);
  assert.strictEqual(result.status, 2);
  assert.match(result.stderr, /local mode/i);
});
