"use strict";

/** Terminal formatting (hand-rolled ANSI — zero dependencies) and JSON output. */

const USE_COLOR = process.stdout.isTTY && !process.env.NO_COLOR;
const C = {
  reset: "\x1b[0m",
  red: "\x1b[31m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  indigo: "\x1b[38;5;69m",
  bold: "\x1b[1m",
};

function color(text, code) {
  return USE_COLOR ? `${code}${text}${C.reset}` : text;
}

const SEV_COLOR = { CRITICAL: C.red, HIGH: C.yellow, MEDIUM: C.yellow, LOW: C.reset };

function printReport(report) {
  const { decision, code_health_score: score, isolated_findings: findings } = report;
  console.log("=".repeat(64));
  console.log(
    ` VibeGuardGate — code health score: ${color(`${score}%`, decision === "ALLOW" ? C.green : C.red)}`
  );
  console.log(` Gate decision: ${color(decision, decision === "ALLOW" ? C.green : C.red)}`);
  console.log("=".repeat(64));
  if (findings.length === 0) {
    console.log(color(" ✅ No findings. Clean code passes the gate.", C.green));
  }
  for (const f of findings) {
    const loc = `${f.file}${f.line ? `:${f.line}` : ""}`;
    console.log(color(` 🚨 [${f.severity.padEnd(8)}] V${String(f.vector).padStart(3)} ${loc}`, SEV_COLOR[f.severity] || C.reset));
    console.log(`     ${f.flaw}`);
    if (f.fix) console.log(`     fix: ${f.fix}`);
  }
  const { by_severity: bySeverity, mode } = report.summary;
  console.log(color(`\n ${mode} · ${report.summary.total_findings} finding(s)`, C.reset));
  if (mode === "local-quick-scan") {
    console.log(
      color(
        " ⚠️  Local quick scan covers a lightweight rule subset. Run with --key <apiKey> --server <url> for the full 3-phase gateway scan.",
        C.yellow
      )
    );
  }
}

function printVectors() {
  // The CLI ships the vector id list; full descriptions live on the dashboard.
  const ids = [10, 11, 13, 14, 21, 25, 38, 61, 67, 69, 71, 75, 82];
  console.log("Local quick-scan vectors (free tier):");
  for (const id of ids) console.log(`  V${String(id).padStart(3)}`);
  console.log("\nFull 100-vector catalog: vibeguardgate.com (or your self-hosted gateway).");
}

module.exports = { printReport, printVectors, color };
