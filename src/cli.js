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
const { spawnSync } = require("child_process");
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
    full: false,
    fix: false,
    write: false,
    format: "",
    osv: "",
    failOnConfidence: "",
    pr: false,
    base: "",
    remote: "origin",
    title: "",
    body: "",
    branch: "",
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
    "--full": () => (opts.full = true),
    "--fix": () => (opts.fix = true),
    "--write": () => (opts.write = true),
    "--format": (v) => (opts.format = v),
    "--osv": (v) => (opts.osv = v),
    "--fail-on-confidence": (v) => (opts.failOnConfidence = v),
    "--pr": () => (opts.pr = true),
    "--base": (v) => (opts.base = v),
    "--remote": (v) => (opts.remote = v),
    "--title": (v) => (opts.title = v),
    "--body": (v) => (opts.body = v),
    "--branch": (v) => (opts.branch = v),
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") return { help: true };
    if (arg === "--version" || arg === "-v") return { version: true };
    if (flags[arg]) {
      const val = argv[i + 1];
      const takesValue = ["--key", "--server", "--min-score", "--email", "--baseline", "--write-baseline", "--sbom", "--scanners", "--agent", "--format", "--osv", "--fail-on-confidence", "--base", "--remote", "--title", "--body", "--branch"].includes(arg);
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

function findFullEngine() {
  const engineSrc =
    process.env.CODESLUICE_ENGINE_PATH || path.resolve(__dirname, "../../engine/src");
  const env = { ...process.env };
  if (engineSrc && fs.existsSync(path.join(engineSrc, "engine", "codesluice_engine.py"))) {
    env.PYTHONPATH = [engineSrc, process.env.PYTHONPATH].filter(Boolean).join(path.delimiter);
  }
  const candidates = [];
  if (process.env.CODESLUICE_PYTHON) candidates.push({ command: process.env.CODESLUICE_PYTHON, prefix: [] });
  if (process.platform === "win32") candidates.push({ command: "py", prefix: ["-3"] });
  candidates.push({ command: "python3", prefix: [] }, { command: "python", prefix: [] });
  for (const candidate of candidates) {
    const probe = spawnSync(candidate.command, [...candidate.prefix, "-c", "import engine.codesluice_engine"], {
      env,
      encoding: "utf8",
    });
    if (probe.status === 0) return { ...candidate, env };
  }
  return null;
}

function runFullEngine(opts, root) {
  const engine = findFullEngine();
  if (!engine) {
    console.error(
      "error: --full needs Python 3.11+ and the CodeSluice engine. From a checkout run " +
        "`pip install -e \"engine[dev]\"`; set CODESLUICE_ENGINE_PATH to engine/src or " +
        "CODESLUICE_PYTHON to the interpreter if it is not discoverable.",
    );
    process.exitCode = 2;
    return;
  }
  const args = ["-m", "engine.codesluice_engine", "scan", root];
  if (opts.minScoreExplicit) args.push("--min-score", String(opts.minScore));
  if (opts.baseline) args.push("--baseline", opts.baseline);
  if (opts.writeBaseline) args.push("--write-baseline", opts.writeBaseline);
  if (opts.sbom) args.push("--sbom", opts.sbom);
  if (opts.osv) args.push("--osv", opts.osv);
  if (opts.failOnConfidence) args.push("--fail-on-confidence", opts.failOnConfidence);
  if (opts.scanners && String(opts.scanners).toLowerCase() !== "none") args.push("--scanners", opts.scanners);
  if (opts.format) args.push("--format", opts.format);
  if (opts.json) args.push("--json");
  if (opts.fix) args.push("--fix");
  if (opts.write) args.push("--write");
  const result = spawnSync(engine.command, [...engine.prefix, ...args], {
    env: engine.env,
    stdio: "inherit",
  });
  if (result.error) {
    console.error(`error: could not start the full engine: ${result.error.message}`);
    process.exitCode = 2;
    return;
  }
  process.exitCode = result.status === null ? 2 : result.status;
}

function spawnCaptured(command, args, cwd) {
  return spawnSync(command, args, { cwd, encoding: "utf8" });
}

function runFix(opts) {
  const root = path.resolve(opts.positional[1] || ".");
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    console.error(`error: not a directory: ${root}`);
    process.exitCode = 2;
    return;
  }
  const engine = findFullEngine();
  if (!engine) {
    console.error(
      "error: `codesluice fix` needs Python 3.11+ and the CodeSluice engine. " +
        "Install it with `pip install -e \"engine[dev]\"` from a checkout.",
    );
    process.exitCode = 2;
    return;
  }
  const engineArgs = ["-m", "engine.codesluice_engine", "scan", root, "--fix"];
  if (opts.minScoreExplicit) engineArgs.push("--min-score", String(opts.minScore));
  if (opts.baseline) engineArgs.push("--baseline", opts.baseline);
  if (opts.write || opts.pr) engineArgs.push("--write");
  if (!opts.pr) {
    const result = spawnSync(engine.command, [...engine.prefix, ...engineArgs], {
      env: engine.env,
      stdio: "inherit",
    });
    if (result.error) {
      console.error(`error: could not start the full engine: ${result.error.message}`);
      process.exitCode = 2;
      return;
    }
    process.exitCode = result.status === null ? 2 : result.status;
    return;
  }

  const status = spawnCaptured("git", ["status", "--porcelain"], root);
  if (status.error || status.status !== 0) {
    console.error("error: --pr needs a git worktree with a clean working tree");
    process.exitCode = 2;
    return;
  }
  if (status.stdout.trim()) {
    console.error("error: --pr needs a clean working tree; commit or stash your changes first");
    process.exitCode = 2;
    return;
  }
  const current = spawnCaptured("git", ["rev-parse", "--abbrev-ref", "HEAD"], root);
  const currentBranch = current.status === 0 ? current.stdout.trim() : "";
  if (!currentBranch || currentBranch === "HEAD") {
    console.error("error: --pr needs a checked-out branch, not a detached HEAD");
    process.exitCode = 2;
    return;
  }
  const remote = opts.remote || "origin";
  if (spawnCaptured("git", ["remote", "get-url", remote], root).status !== 0) {
    console.error(`error: git remote not found: ${remote}`);
    process.exitCode = 2;
    return;
  }
  const gh = spawnCaptured("gh", ["auth", "status"], root);
  if (gh.error || gh.status !== 0) {
    console.error("error: --pr needs the GitHub CLI (`gh`) authenticated");
    process.exitCode = 2;
    return;
  }
  const base = opts.base || currentBranch;
  const head = spawnCaptured("git", ["rev-parse", "--short", "HEAD"], root);
  let branch = opts.branch || `codesluice/autofix-${head.status === 0 ? head.stdout.trim() : "fix"}`;
  if (spawnCaptured("git", ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`], root).status === 0) {
    branch = `${branch}-${Date.now()}`;
  }
  const switched = spawnCaptured("git", ["switch", "-c", branch], root);
  if (switched.error || switched.status !== 0) {
    console.error(`error: could not create branch ${branch}: ${switched.stderr.trim()}`);
    process.exitCode = 2;
    return;
  }

  const fixed = spawnSync(engine.command, [...engine.prefix, ...engineArgs], {
    env: engine.env,
    stdio: "inherit",
  });
  if (fixed.error || fixed.status === 2) {
    console.error("error: the full engine could not produce fixes");
    process.exitCode = 2;
    return;
  }
  const changed = spawnCaptured("git", ["status", "--porcelain"], root);
  if (!changed.stdout.trim()) {
    console.error("no mechanical fixes available — removing the empty branch");
    spawnCaptured("git", ["switch", base], root);
    spawnCaptured("git", ["branch", "-D", branch], root);
    process.exitCode = 0;
    return;
  }
  const add = spawnCaptured("git", ["add", "-A"], root);
  if (add.error || add.status !== 0) {
    console.error(`error: could not stage fixes: ${add.stderr.trim()}`);
    process.exitCode = 2;
    return;
  }
  const commit = spawnCaptured(
    "git",
    ["commit", "-m", "chore(codesluice): apply deterministic autofixes"],
    root,
  );
  if (commit.error || commit.status !== 0) {
    console.error(`error: could not commit fixes: ${commit.stderr.trim()}`);
    process.exitCode = 2;
    return;
  }
  const push = spawnCaptured("git", ["push", "-u", remote, branch], root);
  if (push.error || push.status !== 0) {
    console.error(`error: could not push ${branch}: ${push.stderr.trim()}`);
    process.exitCode = 2;
    return;
  }
  const title = opts.title || "chore: apply CodeSluice deterministic autofixes";
  const body =
    opts.body ||
    "Automated mechanical fixes from the CodeSluice full engine.\n\n" +
      "Generated with `codesluice fix --pr`; review the diff before merging.";
  const pr = spawnSync(
    "gh",
    ["pr", "create", "--base", base, "--head", branch, "--title", title, "--body", body],
    { cwd: root, stdio: "inherit" },
  );
  process.exitCode = pr.status === 0 ? 0 : 2;
}

async function runScan(opts, command) {
  const root = path.resolve(opts.positional[0] || ".");
  if (!fs.existsSync(root)) {
    console.error(`error: not a directory: ${root}`);
    process.exitCode = 2;
    return;
  }
  const isFile = fs.statSync(root).isFile();
  if ((opts.fix || opts.write || opts.format || opts.osv || opts.failOnConfidence) && !opts.full) {
    console.error("error: --fix, --write, --format, --osv and --fail-on-confidence require --full");
    process.exitCode = 2;
    return;
  }
  if (opts.full) {
    if (opts.apiKey) {
      console.error("error: --full runs the local engine; remove --key for a gateway scan");
      process.exitCode = 2;
      return;
    }
    if (isFile) {
      console.error("error: --full needs a directory, not a single file");
      process.exitCode = 2;
      return;
    }
    runFullEngine(opts, root);
    return;
  }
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
  codesluice scan [path] --full      Run the full 144-vector Python engine locally
  codesluice gate  [path] [options]  Same as scan — use in pre-commit hooks
  codesluice hook [path] [options]   Agent hook: scan a file written/edited by Claude/Cursor/Copilot
  codesluice hooks install <agent>   Install the agent hook config (claude, cursor or copilot)
  codesluice hook-config <agent>     Print the hook config for claude, cursor or copilot
  codesluice init [path]            Install the guardrails pack (.github, .guardrails, pre-commit, .vscode)
  codesluice vectors                 List vectors covered by the local quick scan
  codesluice fix [path] [--write]    Show or apply the full engine's mechanical fixes
  codesluice fix [path] --pr         Apply fixes on a branch and open a pull request
  codesluice --version | --help

Options:
  --key <key>         X-CodeSluice-Key — switches to full 3-phase gateway scan (Pro)
  --server <url>      Gateway URL (default: $CODESLUICE_SERVER or http://localhost:8000)
  --min-score <n>     BLOCK threshold (default 60; hook default 90)
  --email <addr>      User email (for gateway alerts)
  --sbom <path>       Write the CycloneDX SBOM (gateway or --full local mode)
  --scanners <list>   Local external scanners: none, auto, or opengrep,gitleaks,osv-scanner
  --full              Run the full engine locally; requires Python 3.11+ and the engine package
  --fix               With --full, print mechanical fix diffs (dry run)
  --write             With --full --fix, apply the diffs to disk
  --format <fmt>      With --full, output text, json or sarif
  --osv <path>        With --full, match against an offline OSV export
  --fail-on-confidence <low|medium|high>  With --full, only findings at/above this confidence block
  --pr                With fix, apply fixes on a branch and open a pull request
  --base <branch>     PR base branch (default: current branch)
  --remote <name>     Git remote to push the fix branch (default: origin)
  --branch <name>     Fix branch name (default: codesluice/autofix-<shortsha>)
  --title <text>      PR title (default: chore: apply CodeSluice deterministic autofixes)
  --body <text>       PR body
  --install-hook      Install the pre-commit gate hook into .git/hooks/
  --agent <name>      Hook profile: claude, cursor or copilot
  --json              Machine-readable JSON output

The full engine owns the vector catalog, cross-domain checks, SBOM/OSV matching and mechanical fixes:
  python -m engine.codesluice_engine scan . --sbom sbom.cdx.json [--osv osv.json]
'codesluice scan . --full' delegates to that engine when Python 3.11+ and the engine are available
(install from a checkout with pip install -e "engine[dev]").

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
  if (first === "fix") {
    runFix(opts);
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

module.exports = { main, parseArgs, buildReport, findFullEngine, runFix };
