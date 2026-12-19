"use strict";

/**
 * Local quick-scan engine: walk a directory, run the free rule set, score.
 * Score model matches engine/report.py: CRITICAL -25, HIGH -15, MEDIUM -8, LOW -3.
 */

const fs = require("fs");
const path = require("path");
const { RULES, LANGS, SKIP_FILES, isSkippedDir, isGeneratedContent, lineOf } = require("./rules.js");

const PENALTIES = { CRITICAL: 25, HIGH: 15, MEDIUM: 8, LOW: 3 };
const MAX_FILE_BYTES = 1024 * 1024;

function walk(root) {
  const files = [];
  (function rec(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (isSkippedDir(entry.name)) continue;
        rec(path.join(dir, entry.name));
      } else if (entry.isFile()) {
        if (SKIP_FILES.has(entry.name)) continue;
        const rel = path.relative(root, path.join(dir, entry.name)).split(path.sep).join("/");
        files.push(rel);
      }
    }
  })(root);
  return files.sort();
}

function readFile(root, rel) {
  try {
    const full = path.join(root, rel.split("/").join(path.sep));
    const stat = fs.statSync(full);
    if (stat.size > MAX_FILE_BYTES) return null;
    return fs.readFileSync(full, "utf8");
  } catch {
    return null;
  }
}

function languageOf(rel) {
  const base = rel.split("/").pop();
  const ext = "." + base.split(".").pop();
  return LANGS.get(ext) || null;
}

function scanContent(rel, content, language, { limitVectors } = {}) {
  const findings = [];
  for (const rule of RULES) {
    if (rule.languages.includes(language)) {
      if (limitVectors && !limitVectors.has(rule.vector)) continue;
      let hits = [];
      try {
        hits = rule.test(rel, content, language);
      } catch {
        continue; // a rule must never crash the scan
      }
      const seen = new Set();
      for (const hit of hits) {
        // One finding per rule/location; two regex branches can describe the same defect
        // (for example httpOnly and secure both missing on the same cookie line).
        const key = `${rule.vector}|${rel}|${hit.line}`;
        if (seen.has(key)) continue;
        seen.add(key);
        findings.push({ vector: rule.vector, name: rule.name, file: rel, line: hit.line, severity: hit.severity, flaw: hit.flaw, fix: hit.fix });
      }
    }
  }
  return findings;
}

function quickScan(root, { limitVectors } = {}) {
  const files = walk(root);
  const findings = [];
  const byFile = {};

  for (const rel of files) {
    const language = languageOf(rel);
    if (!language) continue;
    const content = readFile(root, rel);
    if (content === null) continue;
    // Every rule here is regex-based, so a minified bundle only produces noise
    // (and every match would be reported on "line 1").
    if (isGeneratedContent(content)) continue;
    for (const finding of scanContent(rel, content, language, { limitVectors })) {
      findings.push(finding);
      (byFile[rel] ||= []).push(finding);
    }
  }
  return { findings, byFile };
}

// R5 — agent-loop guard: scan one file/content without walking the repository.
function quickScanContent(rel, content, { limitVectors } = {}) {
  const language = languageOf(rel);
  if (!language || isGeneratedContent(content)) return { findings: [], byFile: {} };
  const findings = scanContent(rel, content, language, { limitVectors });
  return { findings, byFile: { [rel]: findings } };
}

function quickScanFile(filePath, { limitVectors } = {}) {
  let content;
  try {
    content = fs.readFileSync(filePath, "utf8");
  } catch {
    return { findings: [], byFile: {} };
  }
  return quickScanContent(path.basename(filePath), content, { limitVectors });
}

function score(findings) {
  let penalty = 0;
  for (const f of findings) penalty += PENALTIES[f.severity] || 10;
  return Math.max(0, 100 - penalty);
}

function decide(findings, scoreValue, minScore) {
  if (findings.some((f) => f.severity === "CRITICAL")) return "BLOCK";
  if (scoreValue < minScore) return "BLOCK";
  return "ALLOW";
}

function buildReport(findings, minScore) {
  const s = score(findings);
  const bySeverity = {};
  for (const f of findings) bySeverity[f.severity] = (bySeverity[f.severity] || 0) + 1;
  return {
    status: "completed",
    code_health_score: s,
    decision: decide(findings, s, minScore),
    min_score: minScore,
    isolated_findings: findings,
    summary: { total_findings: findings.length, by_severity: bySeverity, mode: "local-quick-scan" },
  };
}

module.exports = { walk, readFile, quickScan, quickScanFile, quickScanContent, score, decide, buildReport, languageOf, lineOf };
