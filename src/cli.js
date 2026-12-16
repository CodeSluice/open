"use strict";

/**
 * codesluice CLI — zero-dependency.
 *
 *   codesluice scan [path] [--key K] [--server URL] [--min-score N] [--json]
 *   codesluice gate [path] [options]        (pre-commit alias, same semantics)
 *   codesluice vectors                      (list local quick-scan vectors)
 *   codesluice --version | --help
 *
 * Exit codes: 0 = ALLOW, 1 = BLOCK, 2 = usage error.
 */

const fs = require("fs");
const path = require("path");
const { quickScan, quickScanFile, buildReport } = require("./scan.js");
const { mergeFindings, runExternalScanners } = require("./scanners.js");
const { gatewayScan, gatewayScanFiles } = require("./gateway.js");
const { printReport, printVectors } = require("./format.js");
const {
  DEFAULT_HOOK_MIN_SCORE,
  extractHookTarget,
  formatHookBlock,
  hookConfig,
  installHookConfig,
  scanHookTarget,
} = require("./hooks.js");

const VERSION = require("../package.json").version;

function parseArgs(argv) {
  const opts = {
    positional: [],
    minScore: 60,
    json: false,
    installHook: false,
    minScoreExplicit: false,
    scanners: process.env.CODESLUICE_SCANNERS || "none",
    agent: "",
  };
  const flags = {
    "--key": (v) => (opts.apiKey = v),
    "--server": (v) => (opts.server = v),
    "--min-score": (v) => {
      opts.minScore = parseInt(v, 10) || 60;
      opts.minScoreExplicit = true;
    },
    "--baseline": (v) => (opts.baseline = v),
    "--write-baseline": (v) => (opts.writeBaseline = v),
    "--json": () => (opts.json = true),
    "--install-hook": () => (opts.installHook = true),
    "--email": (v) => (opts.userEmail = v),
    "--sbom": (v) => (opts.sbom = v),
    "--scanners": (v) => (opts.scanners = v),
    "--agent": (v) => (opts.agent = v),
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") return { help: true };
    if (arg === "--version" || arg === "-v") return { version: true };
    if (flags[arg]) {
      const val = argv[i + 1];
      const takesValue = ["--key", "--server", "--min-score", "--email", "--baseline", "--write-baseline", "--sbom", "--scanners", "--agent"].includes(arg);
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

function readStdin() {
  return new Promise((resolve, reject) => {
    let data = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => {
      data += chunk;
    });
    process.stdin.on("end", () => resolve(data));
    process.stdin.on("error", reject);
  });
}

async function runHook(opts, targetArg) {
  const minScore = opts.minScoreExplicit ? opts.minScore : DEFAULT_HOOK_MIN_SCORE;
  let target = null;
  if (targetArg && targetArg.trim()) {
    const filePath = path.resolve(targetArg);
    target = { filePath, rel: path.basename(filePath) };
  } else {
    if (process.stdin.isTTY) {
      console.error("error: codesluice hook expects agent JSON on stdin or a file path argument");
      process.exitCode = 2;
      return;
    }
    const raw = await readStdin();
    if (!raw.trim()) {
      process.exitCode = 0;
      return;
    }
    let payload;
    try {
      payload = JSON.parse(raw);
    } catch (err) {
      console.error(`[CodeSluice] hook input was not valid JSON: ${err.message}`);
      process.exitCode = 2;
      return;
    }
    target = extractHookTarget(payload);
    if (!target) {
      // A hook can fire for a tool that does not touch source (Read, Bash, ...). No file means
      // there is nothing for this gate to judge; stay silent and let the agent continue.
      process.exitCode = 0;
      return;
    }
  }
  const report = scanHookTarget(target, { minScore });
  if (!report) {
    process.exitCode = 0;
    return;
  }
  if (opts.json) console.log(JSON.stringify(report, null, 2));
  if (report.decision === "BLOCK") {
    process.stderr.write(formatHookBlock(report));
    process.exitCode = 2;
    return;
  }
  process.exitCode = 0;
}

function installPreCommitHook(targetDir) {
  const hooksDir = path.join(targetDir, ".git", "hooks");
  if (!fs.existsSync(hooksDir)) {
    console.error(`✗ no .git/hooks in ${targetDir} — run this inside a git repo`);
    return false;
  }
  const hookPath = path.join(hooksDir, "pre-commit");
  const content = `#!/bin/sh
# CodeSluice pre-commit gate (installed by codesluice gate --install-hook)
exec npx --yes codesluice gate "$PWD" --json >/dev/null 2>&1 || { echo "[CodeSluice] BLOCKED: vibe-coding vectors found. Run: npx codesluice gate"; exit 1; }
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
  console.log(`\nCodeSluice guardrails installed (${count} files).`);
  console.log("Next steps:");
  console.log("  git add .guardrails .github .pre-commit-config.yaml .vscode");
  console.log("  npx codesluice gate --install-hook   # optional local pre-commit gate");
  console.log("  npx codesluice hooks install claude  # optional agent-loop gate (cursor/copilot too)");
  console.log("  # push — the GitHub Action gate runs on every PR/push");
  return true;
}

// `sca.status` is matched / no-definitions / no-lockfile. "Clean" and "unchecked" must not look alike in a CI log.
function printScaVerdict(report) {
  const sca = report && report.sca;
  if (!sca || !sca.status) return;
  const components = sca.components ?? 0;
  const advisories = sca.advisories ?? 0;
  let line;
  if (sca.status === "matched") {
    line = `sca: ${components} component(s) checked against ${advisories} advisory entr(ies)`;
  } else if (sca.status === "no-definitions") {
    line = `sca: ${components} component(s) inventoried, but no advisory feed was installed — known vulnerabilities were NOT checked`;
  } else if (sca.status === "no-lockfile") {
    line = "sca: no lockfile in the scanned tree — nothing was inventoried";
  } else {
    return;
  }
  console.error(line);
}

// The gateway scan response carries the CycloneDX document. Local mode has no lockfile parsers (they live in the
// Python engine), so it says where to get one instead of writing an empty inventory.
function writeSbom(report, target) {
  const document = report && report.sbom;
  if (!document) {
    console.error(
      "sbom: not written — no dependency inventory in this report (local scans have no lockfile parsers; " +
        "use --key for a gateway scan, or `python -m engine.codesluice_engine scan . --sbom <path>`)"
    );
    process.exitCode = 2;
    return;
  }
  const resolved = path.resolve(target);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.writeFileSync(resolved, JSON.stringify(document, null, 2) + "\n", "utf8");
  console.error(
    `sbom: ${resolved} (${document.components ? document.components.length : 0} component(s), ` +
      `CycloneDX ${document.specVersion})`
  );
}

async function runScan(opts, command) {
  const root = path.resolve(opts.positional[0] || ".");
  if (!fs.existsSync(root)) {
    console.error(`error: not a directory: ${root}`);
    process.exitCode = 2;
    return;
  }
  const isFile = fs.statSync(root).isFile();
  const scannerMode = String(opts.scanners || "none").trim().toLowerCase();
  const wantsScanners = scannerMode !== "none" && scannerMode !== "";
  if (opts.apiKey && wantsScanners) {
    console.error("error: --scanners runs external tools in local mode; remove --key or run the scan locally");
    process.exitCode = 2;
    return;
  }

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
      let findings = isFile ? quickScanFile(root).findings : quickScan(root).findings;
      let scannerStatus = null;
      if (wantsScanners) {
        if (isFile) {
          scannerStatus = {
            mode: scannerMode === "auto" ? "auto" : "explicit",
            tools: {},
            findings: 0,
            skipped: "external scanners require a directory",
          };
        } else {
          const external = runExternalScanners(root, opts.scanners);
          if (external.status.error) {
            console.error(`error: ${external.status.error}`);
            process.exitCode = 2;
            return;
          }
          const before = findings.length;
          findings = mergeFindings(findings, external.findings);
          external.status.kept = findings.length - before;
          scannerStatus = external.status;
        }
      }
      report = buildReport(findings, opts.minScore);
      if (scannerStatus) report.scanner = scannerStatus;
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
            fix: "Check CODESLUICE_SERVER / your X-CodeSluice-Key, then re-run the scan.",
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

  printScaVerdict(report);

  if (opts.sbom) {
    writeSbom(report, opts.sbom);
  }

  if (opts.json) {
    process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  } else {
    printReport(report);
  }
  // A failed SBOM write is a usage error (2) and must not be masked by the gate verdict.
  if (process.exitCode !== 2) {
    process.exitCode = report.decision === "ALLOW" ? 0 : 1;
  }
}

async function main(argv) {
  const parsed = parseArgs(argv);
  if (parsed.error) {
    console.error(`error: ${parsed.error}\nrun \`codesluice --help\` for usage`);
    process.exitCode = 2;
    return;
  }
  if (parsed.version) {
    console.log(VERSION);
    return;
  }
  if (parsed.help) {
    console.log(`CodeSluice CLI v${VERSION} — scan AI-generated code against vibe-coding failure vectors.

Usage:
  codesluice scan [path] [options]   Scan a project (local quick scan by default)
  codesluice gate  [path] [options]  Same as scan — use in pre-commit hooks
  codesluice hook [path] [options]   Agent hook: scan a file written/edited by Claude/Cursor/Copilot
  codesluice hooks install <agent>   Install the agent hook config (claude, cursor or copilot)
  codesluice hook-config <agent>     Print the hook config for claude, cursor or copilot
  codesluice init [path]            Install the guardrails pack (.github, .guardrails, pre-commit, .vscode)
  codesluice vectors                 List vectors covered by the local quick scan
  codesluice --version | --help

Options:
  --key <key>         X-CodeSluice-Key — switches to full 3-phase gateway scan (Pro)
  --server <url>      Gateway URL (default: $CODESLUICE_SERVER or http://localhost:8000)
  --min-score <n>     BLOCK threshold (default 60; hook default 90)
  --email <addr>      User email (for gateway alerts)
  --sbom <path>       Write the CycloneDX SBOM (gateway mode; local scans have no lockfile parsers)
  --scanners <list>   Local external scanners: none, auto, or opengrep,gitleaks,osv-scanner
  --install-hook      Install the pre-commit gate hook into .git/hooks/
  --agent <name>      Hook profile: claude, cursor or copilot
  --json              Machine-readable JSON output

An SBOM (CycloneDX) and offline vulnerability matching need the full engine, which owns the lockfile parsers:
  python -m engine.codesluice_engine scan . --sbom sbom.cdx.json [--osv osv.json]

Exit codes: scan/gate 0 = ALLOW, 1 = BLOCK, 2 = usage error; hook 0 = allow, 2 = block.`);
    return;
  }

  const { opts } = parsed;
  const first = opts.positional[0];
  if (first === "hook") {
    await runHook(opts, opts.positional[1] || "");
    return;
  }
  if (first === "hook-config") {
    try {
      const config = hookConfig(opts.agent || opts.positional[1] || "");
      console.log(JSON.stringify(config, null, 2));
    } catch (err) {
      console.error(`error: ${err.message}`);
      process.exitCode = 2;
    }
    return;
  }
  if (first === "hooks") {
    const action = opts.positional[1];
    const agent = opts.positional[2] || opts.agent;
    const targetDir = path.resolve(opts.positional[3] || ".");
    if (action !== "install" && action !== "print") {
      console.error("error: use `codesluice hooks install <agent> [path]` or `hooks print <agent>`");
      process.exitCode = 2;
      return;
    }
    try {
      if (action === "install") {
        const file = installHookConfig(targetDir, agent);
        console.log(`✓ agent hook installed: ${file}`);
        console.log("Restart the agent session to load it.");
      } else {
        console.log(JSON.stringify(hookConfig(agent), null, 2));
      }
    } catch (err) {
      console.error(`error: ${err.message}`);
      process.exitCode = 2;
    }
    return;
  }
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
