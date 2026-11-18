"use strict";

/**
 * vibeguardgate CLI — zero-dependency.
 *
 *   vibeguardgate scan [path] [--key K] [--server URL] [--min-score N] [--json]
 *   vibeguardgate gate [path] [options]        (pre-commit alias, same semantics)
 *   vibeguardgate vectors                      (list local quick-scan vectors)
 *   vibeguardgate --version | --help
 *
 * Exit codes: 0 = ALLOW, 1 = BLOCK, 2 = usage error.
 */

const fs = require("fs");
const path = require("path");
const { quickScan, quickScanFile, buildReport } = require("./scan.js");
const { gatewayScan, gatewayScanFiles } = require("./gateway.js");
const { printReport, printVectors } = require("./format.js");

const VERSION = require("../package.json").version;

function parseArgs(argv) {
  const opts = { positional: [], minScore: 60, json: false, installHook: false };
  const flags = {
    "--key": (v) => (opts.apiKey = v),
    "--server": (v) => (opts.server = v),
    "--min-score": (v) => (opts.minScore = parseInt(v, 10) || 60),
  "--baseline": (v) => (opts.baseline = v),
  "--write-baseline": (v) => (opts.writeBaseline = v),
    "--json": () => (opts.json = true),
    "--install-hook": () => (opts.installHook = true),
    "--email": (v) => (opts.userEmail = v),
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") return { help: true };
    if (arg === "--version" || arg === "-v") return { version: true };
    if (flags[arg]) {
      const val = argv[i + 1];
      const takesValue = ["--key", "--server", "--min-score", "--email", "--baseline", "--write-baseline"].includes(arg);
      if (takesValue) {
        if (val === undefined || val.startsWith("--")) return { error: `missing value for ${arg}` };
        flags[arg](val);
        i++;
      } else {
        flags[arg]();
      }
    } else if (arg.startsWith("--")) {
      return { error: `unknown option: ${arg}` };
    } else {
      opts.positional.push(arg);
    }
  }
  return { opts };
}

function installPreCommitHook(targetDir) {
  const hooksDir = path.join(targetDir, ".git", "hooks");
  if (!fs.existsSync(hooksDir)) {
    console.error(`✗ no .git/hooks in ${targetDir} — run this inside a git repo`);
    return false;
  }
  const hookPath = path.join(hooksDir, "pre-commit");
  const content = `#!/bin/sh
# VibeGuardGate pre-commit gate (installed by vibeguardgate gate --install-hook)
exec npx --yes vibeguardgate gate "$PWD" --json >/dev/null 2>&1 || { echo "[VibeGuardGate] BLOCKED: vibe-coding vectors found. Run: npx vibeguardgate gate"; exit 1; }
`;
  try {
    fs.writeFileSync(hookPath, content, { mode: 0o755 });
    console.log(`✓ pre-commit hook installed: ${hookPath}`);
    return true;
  } catch (err) {
    console.error(`✗ failed to write hook: ${err.message}`);
    return false;
  }
}

const TEMPLATE_FILES = {
  ".guardrails/engine.sh": "engine.sh",
  ".guardrails/rules.json": "rules.json",
  ".github/workflows/vibe-guardrails.yml": "vibe-guardrails.yml",
  ".pre-commit-config.yaml": "pre-commit-config.yaml",
  ".vscode/tasks.json": "vscode-tasks.json",
};

function initGuardrails(targetDir) {
  const templates = path.join(__dirname, "..", "templates", "guardrails");
  if (!fs.existsSync(templates)) {
    console.error("✗ guardrails templates not found in this package.");
    return false;
  }
  let count = 0;
  for (const [rel, tpl] of Object.entries(TEMPLATE_FILES)) {
    const dest = path.join(targetDir, rel.split("/").join(path.sep));
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(path.join(templates, tpl), dest);
    console.log(`✓ wrote ${rel}`);
    count++;
  }
  console.log(`\nVibeGuardGate guardrails installed (${count} files).`);
  console.log("Next steps:");
  console.log("  git add .guardrails .github .pre-commit-config.yaml .vscode");
  console.log("  npx vibeguardgate gate --install-hook   # optional local pre-commit gate");
  console.log("  # push — the GitHub Action gate runs on every PR/push");
  return true;
}

async function runScan(opts, command) {
  const root = path.resolve(opts.positional[0] || ".");
  if (!fs.existsSync(root)) {
    console.error(`error: not a directory: ${root}`);
    process.exitCode = 2;
    return;
  }
  const isFile = fs.statSync(root).isFile();

  let report;
  try {
    if (opts.apiKey) {
      // R5 — single-file agent-loop guard also works in gateway mode.
      report = isFile
        ? await gatewayScanFiles({
            files: { [path.basename(root)]: fs.readFileSync(root, "utf8") },
            apiKey: opts.apiKey,
            server: opts.server,
            userEmail: opts.userEmail,
            channel: command,
          })
        : await gatewayScan({
            root,
            apiKey: opts.apiKey,
            server: opts.server,
            minScore: opts.minScore,
            userEmail: opts.userEmail,
            channel: command,
          });
    } else {
      report = buildReport(
        isFile ? quickScanFile(root).findings : quickScan(root).findings,
        opts.minScore
      );
    }
  } catch (err) {
    if (opts.apiKey) {
      // Gateway unreachable in --key mode: FAIL CLOSED (vector 60), matching the
      // backend's provider-failure policy — a gate that can't be reached must
      // block, not pass. Exit 1 (BLOCK), never 2 (usage error).
      report = {
        status: "completed",
        code_health_score: 0,
        decision: "BLOCK",
        min_score: opts.minScore,
        isolated_findings: [
          {
            vector: 60,
            name: "The Vibe Collapse",
            file: "<gateway>",
            line: null,
            severity: "CRITICAL",
            flaw: `Gateway unreachable — fail-closed BLOCK: ${err.message}`,
            fix: "Check VGG_SERVER / your X-VibeGuard-Key, then re-run the scan.",
          },
        ],
        summary: { total_findings: 1, by_severity: { CRITICAL: 1 }, mode: "gateway-fail-closed" },
      };
    } else {
      console.error(`error: ${err.message}`);
      process.exitCode = 2;
      return;
    }
  }

  if (opts.writeBaseline) {
    const { writeBaseline } = require("./baseline-cli.js");
    const payload = writeBaseline(report.isolated_findings || report.findings || [], opts.writeBaseline);
    console.error(`baseline written: ${opts.writeBaseline} (${payload.entries.length} accepted finding(s))`);
    process.exitCode = 0;
    return;
  }

  if (opts.baseline) {
    const { applyBaseline } = require("./baseline-cli.js");
    const scanModel = require("./scan.js");
    try {
      report = applyBaseline(report, opts.baseline, {
        score: scanModel.score,
        decide: scanModel.decide,
        minScore: opts.minScore || 60,
      });
    } catch (err) {
      console.error(`error: ${err.message}`);
      process.exitCode = 2;
      return;
    }
    console.error(
      `baseline: ${report.baseline.suppressed} accepted finding(s) suppressed, ${report.baseline.reported} new`,
    );
  }

  if (opts.json) {
    process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  } else {
    printReport(report);
  }
  process.exitCode = report.decision === "ALLOW" ? 0 : 1;
}

async function main(argv) {
  const parsed = parseArgs(argv);
  if (parsed.error) {
    console.error(`error: ${parsed.error}\nrun \`vibeguardgate --help\` for usage`);
    process.exitCode = 2;
    return;
  }
  if (parsed.version) {
    console.log(VERSION);
    return;
  }
  if (parsed.help) {
    console.log(`VibeGuardGate CLI v${VERSION} — scan AI-generated code against vibe-coding failure vectors.

Usage:
  vibeguardgate scan [path] [options]   Scan a project (local quick scan by default)
  vibeguardgate gate  [path] [options]  Same as scan — use in pre-commit hooks
  vibeguardgate init [path]            Install the guardrails pack (.github, .guardrails, pre-commit, .vscode)
  vibeguardgate vectors                 List vectors covered by the local quick scan
  vibeguardgate --version | --help

Options:
  --key <key>         X-VibeGuard-Key — switches to full 3-phase gateway scan (Pro)
  --server <url>      Gateway URL (default: $VGG_SERVER or http://localhost:8000)
  --min-score <n>     BLOCK threshold (default 60)
  --email <addr>      User email (for gateway alerts)
  --install-hook      Install the pre-commit gate hook into .git/hooks/
  --json              Machine-readable JSON output

Exit codes: 0 = ALLOW, 1 = BLOCK, 2 = usage error.`);
    return;
  }

  const { opts } = parsed;
  const first = opts.positional[0];
  const command = first === "scan" || first === "gate" ? opts.positional.shift() : "scan";

  if (opts.installHook) {
    const ok = installPreCommitHook(path.resolve(opts.positional[0] || "."));
    process.exitCode = ok ? 0 : 2;
    return;
  }
  if (first === "init") {
    const ok = initGuardrails(path.resolve(opts.positional[1] || "."));
    process.exitCode = ok ? 0 : 2;
    return;
  }
  if (first === "vectors") {
    printVectors();
    return;
  }

  await runScan(opts, command);
}

module.exports = { main, parseArgs, buildReport };
