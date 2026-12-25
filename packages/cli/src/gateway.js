"use strict";

/** Remote gateway scan (Pro tier): POST /v1/gateway/scan with the user's key. */

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { walk, readFile } = require("./scan.js");

const MAX_FILES = 200;
const MAX_BYTES_TOTAL = 3 * 1024 * 1024;

// Lockfiles are inventory, not code: `walk()` skips them (they are noise to the rules), but the gateway needs one to
// build the CycloneDX document and to match advisories. They are appended deliberately, within the same byte budget.
const LOCKFILES = [
  "package-lock.json",
  "npm-shrinkwrap.json",
  "yarn.lock",
  "pnpm-lock.yaml",
  "requirements.txt",
  "requirements.lock",
  "poetry.lock",
  "Pipfile.lock",
  "go.sum",
  "Cargo.lock",
  "composer.lock",
];

function collectLockfiles(root, files, budget) {
  for (const name of LOCKFILES) {
    if (files[name] !== undefined) continue;
    const content = readFile(root, name);
    if (content === null) continue;
    const size = Buffer.byteLength(content);
    if (budget.used + size > budget.limit) continue; // never blow the payload cap for an inventory
    files[name] = content;
    budget.used += size;
  }
  return files;
}

function collectFiles(root) {
  const all = walk(root);
  if (all.length > MAX_FILES) {
    console.warn(`[codesluice] truncated corpus: ${all.length} files found, scanning the first ${MAX_FILES} (gate reflects only the scanned subset)`);
  }
  const rels = all.slice(0, MAX_FILES);
  const files = {};
  let total = 0;
  for (const rel of rels) {
    const content = readFile(root, rel);
    if (content === null) continue;
    total += Buffer.byteLength(content);
    if (total > MAX_BYTES_TOTAL) break;
    files[rel] = content;
  }
  collectLockfiles(root, files, { used: total, limit: MAX_BYTES_TOTAL });
  return files;
}

/** `owner/name` of the `origin` remote, or undefined. The gateway keeps exceptions per repository. */
function repositoryName(root) {
  const git = (...args) => {
    const result = spawnSync("git", args, { cwd: root, encoding: "utf8", timeout: 5000 });
    return result.status === 0 ? result.stdout.trim() : "";
  };
  // Only at the top of the checkout: from a subfolder the file paths would not match the repository's.
  if (git("rev-parse", "--show-prefix") !== "") return undefined;
  // Take the last two path segments only, so a token inside the URL never leaves this machine.
  const match = /[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(git("remote", "get-url", "origin"));
  return match ? match[1].toLowerCase() : undefined;
}

async function gatewayScanFiles({ files, apiKey, server, userEmail, channel, minScore, repository }) {
  const base = (server || process.env.CODESLUICE_SERVER || "http://localhost:8000").replace(/\/+$/, "");
  const resp = await fetch(`${base}/v1/gateway/scan`, {
    signal: AbortSignal.timeout(30_000),
    method: "POST",
    headers: { "Content-Type": "application/json", "X-CodeSluice-Key": apiKey },
    body: JSON.stringify({ channel: channel || "cli", files, user_email: userEmail, min_score: minScore, repository }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const msg = (data.detail && data.detail.message) || data.detail || JSON.stringify(data);
    const checkout = data.detail && data.detail.checkout_url;
    const hint = checkout ? ` — upgrade: ${checkout}` : "";
    throw new Error(`gateway error ${resp.status}: ${msg}${hint}`);
  }
  return {
    code_health_score: data.health_score,
    decision: data.gate_decision,
    min_score: data.report && data.report.min_score,
    isolated_findings: (data.report && data.report.isolated_findings) || [],
    // Kept, not dropped: `--sbom` writes the invoice's own inventory, and `sca` says whether a feed was available.
    sbom: data.report && data.report.sbom,
    sca: data.sca || (data.report && data.report.sca),
    exceptions: data.report && data.report.exceptions,
    summary: {
      total_findings: ((data.report && data.report.summary && data.report.summary.total_findings) || 0),
      mode: "gateway-3-phase",
      llm_used: data.llm_used || false,
    },
  };
}

async function gatewayScan({ root, apiKey, server, minScore, userEmail, channel }) {
  return gatewayScanFiles({
    files: collectFiles(root),
    repository: repositoryName(root),
    apiKey,
    server,
    minScore,
    userEmail,
    channel,
  });
}

module.exports = { gatewayScan, gatewayScanFiles, repositoryName };
