"use strict";

/**
 * Optional external scanners for the local CLI.
 *
 * The free quick scan stays zero-dependency. When Opengrep, Gitleaks or OSV-Scanner is installed, this module
 * adds their findings through the same report shape and score model. Every tool's real state is
 * returned in `scanner`; a missing tool is `not-installed`, never a clean result. Raw secret values
 * are never copied into a finding.
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("node:child_process");

const SUPPORTED = ["opengrep", "gitleaks", "osv-scanner"];
const ROOT = path.join(__dirname, "..", "templates");
const RULE_DIR = path.join(ROOT, "opengrep");
const RULE_MAP = JSON.parse(fs.readFileSync(path.join(RULE_DIR, "rule_map.json"), "utf8"));
const NAMES = new Map(JSON.parse(fs.readFileSync(path.join(ROOT, "guardrails", "rules.json"), "utf8")).map((v) => [v.id, v.name]));

const SEVERITY = { ERROR: "HIGH", WARNING: "MEDIUM", INFO: "LOW" };

function resolveTools(value) {
  if (value === undefined || value === null) return [];
  const cleaned = String(value).trim().toLowerCase();
  if (!cleaned) return [];
  if (cleaned === "none") return [];
  if (cleaned === "auto") return [...SUPPORTED];
  const names = cleaned.split(",").map((s) => s.trim()).filter(Boolean).map((name) => (name === "osv" ? "osv-scanner" : name));
  const unknown = names.filter((name) => !SUPPORTED.includes(name));
  if (unknown.length) throw new Error(`unsupported scanner(s): ${unknown.join(", ")}`);
  return [...new Set(names)];
}

function relativePath(raw, root) {
  const text = String(raw || "").replace(/\\/g, "/");
  if (!text) return "";
  const rootPosix = path.resolve(root).replace(/\\/g, "/").replace(/\/$/, "");
  if (text === rootPosix) return "";
  if (text.startsWith(rootPosix + "/")) return text.slice(rootPosix.length + 1);
  if (path.isAbsolute(text)) {
    const rel = path.relative(path.resolve(root), text);
    if (!rel.startsWith("..")) return rel.replace(/\\/g, "/");
    return text.replace(/^\/+/, "");
  }
  return text;
}

function isExampleSecret(filePath, secret, match) {
  const lower = `${secret || ""} ${match || ""}`.toLowerCase();
  if (lower.includes("placeholder") || lower.includes("example")) return true;
  if (["your_", "your-", "<api", "<token", "change-me"].some((marker) => lower.includes(marker))) return true;
  const file = String(filePath || "").replace(/\\/g, "/").toLowerCase();
  if (file.startsWith("docs/") || file.includes("/docs/") || file.endsWith("readme.md") || file.endsWith("getting-started.astro")) return true;
  return /\.(md|mdx|rst)$/.test(file) && (lower.trim().startsWith("eyj") || lower.includes("authorization:"));
}

function parseOpengrep(payload, root) {
  const rules = RULE_MAP.rules || {};
  const findings = [];
  const unmapped = [];
  for (const item of (payload && payload.results) || []) {
    if (!item || typeof item !== "object") continue;
    let ruleId = String(item.check_id || "");
    let entry = rules[ruleId];
    if (!entry) {
      const suffix = Object.keys(rules).find((key) => ruleId.endsWith(`.${key}`) || ruleId.endsWith(`/${key}`));
      if (suffix) {
        ruleId = suffix;
        entry = rules[suffix];
      }
    }
    if (!entry) {
      if (ruleId) unmapped.push(ruleId);
      continue;
    }
    const extra = item.extra || {};
    const start = item.start || {};
    findings.push({
      vector: Number(entry.vector),
      name: NAMES.get(Number(entry.vector)) || "",
      file: relativePath(item.path, root),
      line: Number.isInteger(start.line) ? start.line : null,
      severity: SEVERITY[String(extra.severity || "").toUpperCase()] || "MEDIUM",
      flaw: `${String(extra.message || "").trim()} [rule ${ruleId}]`.trim(),
      fix: null,
      source: "opengrep",
      rule_id: ruleId,
      cwe: entry.cwe || "",
    });
  }
  return { findings, unmapped: [...new Set(unmapped)].sort() };
}

function parseGitleaks(payload, root) {
  const config = RULE_MAP.gitleaks || { vector: 11, cwe: "CWE-798: Use of Hard-coded Credentials" };
  const findings = [];
  if (!Array.isArray(payload)) return findings;
  for (const item of payload) {
    if (!item || typeof item !== "object") continue;
    if (isExampleSecret(item.File, item.Secret, item.Match)) continue;
    const ruleId = String(item.RuleID || item.ruleID || "gitleaks");
    findings.push({
      vector: Number(config.vector || 11),
      name: NAMES.get(Number(config.vector || 11)) || "",
      file: relativePath(item.File || item.file || "", root),
      line: Number.isInteger(item.StartLine) ? item.StartLine : null,
      severity: "CRITICAL",
      flaw: `Gitleaks rule ${ruleId}: ${item.Description || "secret-like value detected"}. The detected value is intentionally not reproduced.`,
      fix: "Revoke the exposed credential, rotate it, and load the replacement from a secret store or environment variable.",
      source: "gitleaks",
      rule_id: ruleId,
      cwe: config.cwe || "",
    });
  }
  return findings;
}

function osvSeverity(vulnerability, group) {
  const database = vulnerability.database_specific || {};
  const labels = { CRITICAL: "CRITICAL", HIGH: "HIGH", MODERATE: "MEDIUM", MEDIUM: "MEDIUM", LOW: "LOW" };
  const label = labels[String(database.severity || "").toUpperCase()];
  if (label) return label;
  const score = Number(group.max_severity);
  if (Number.isFinite(score)) {
    if (score >= 9) return "CRITICAL";
    if (score >= 7) return "HIGH";
    if (score >= 4) return "MEDIUM";
    return "LOW";
  }
  return "MEDIUM";
}

function osvFixedVersion(vulnerability, name, ecosystem) {
  for (const affected of vulnerability.affected || []) {
    const pkg = affected.package || {};
    if (pkg.name !== name || pkg.ecosystem !== ecosystem) continue;
    for (const range of affected.ranges || []) {
      for (const event of range.events || []) {
        if (event.fixed) return String(event.fixed);
      }
    }
  }
  return "";
}

function parseOsv(payload, root, limit = 300) {
  const findings = [];
  const seen = new Set();
  let truncated = false;
  for (const result of (payload && payload.results) || []) {
    const file = relativePath((result.source || {}).path, root);
    for (const packageEntry of result.packages || []) {
      const pkg = packageEntry.package || {};
      const name = String(pkg.name || "");
      const version = String(pkg.version || "");
      const ecosystem = String(pkg.ecosystem || "");
      if (!name || !version) continue;
      const groupById = new Map();
      for (const group of packageEntry.groups || []) {
        for (const id of group.ids || []) groupById.set(String(id), group);
        for (const alias of group.aliases || []) if (!groupById.has(String(alias))) groupById.set(String(alias), group);
      }
      for (const vulnerability of packageEntry.vulnerabilities || []) {
        const advisory = String(vulnerability.id || "").trim();
        if (!advisory) continue;
        const key = `${file}|${name}|${version}|${advisory}`;
        if (seen.has(key)) continue;
        if (findings.length >= limit) {
          truncated = true;
          break;
        }
        seen.add(key);
        const group = groupById.get(advisory) || {};
        const aliases = (vulnerability.aliases || []).filter((alias) => alias !== advisory);
        const database = vulnerability.database_specific || {};
        const cwes = database.cwe_ids || [];
        const fixed = osvFixedVersion(vulnerability, name, ecosystem);
        findings.push({
          vector: 12,
          name: NAMES.get(12) || "",
          file,
          line: null,
          severity: osvSeverity(vulnerability, group),
          flaw: `${name} ${version} (${ecosystem}) is affected by ${advisory}: ${vulnerability.summary || "vulnerability advisory"}${aliases.length ? ` (${aliases.slice(0, 3).join(", ")})` : ""}`,
          fix: fixed ? `Upgrade ${name} to ${fixed} or later.` : `No fixed version is listed for ${advisory}; isolate the package or apply its mitigation.`,
          source: "osv-scanner",
          rule_id: advisory,
          cwe: cwes[0] ? String(cwes[0]) : "",
        });
      }
      if (truncated) break;
    }
    if (truncated) break;
  }
  return { findings, truncated };
}

function mergeFindings(native, external) {
  const keyOf = (f) =>
    f.line != null
      ? `${f.vector}|${f.file}|${f.line}`
      : `${f.vector}|${f.file}|${f.rule_id || f.flaw || ""}`;
  const seen = new Set(native.map(keyOf));
  const merged = [...native];
  for (const finding of external) {
    const key = keyOf(finding);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(finding);
  }
  return merged;
}

function run(command, args, options = {}) {
  return spawnSync(command, args, {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    ...options,
  });
}

function toolVersion(command, flag) {
  const result = run(command, [flag]);
  if (result.error || !result.stdout) return "";
  return String(result.stdout).trim().split(/\r?\n/)[0].slice(0, 80);
}

function runOpengrep(root) {
  const result = run("opengrep", [`--config=${RULE_DIR}`, "--json", "--quiet", "--disable-version-check", root]);
  if (result.error && result.error.code === "ENOENT") return { findings: [], status: { status: "not-installed", findings: 0 } };
  if (result.error) return { findings: [], status: { status: "failed", error: String(result.error.message || result.error).slice(0, 300) } };
  if (![0, 1].includes(result.status)) {
    return { findings: [], status: { status: "failed", error: String(result.stderr || result.stdout || `exit ${result.status}`).slice(0, 300) } };
  }
  let payload;
  try {
    payload = JSON.parse(result.stdout || "{}");
  } catch (err) {
    return { findings: [], status: { status: "failed", error: `Opengrep output was not JSON: ${err.message}` } };
  }
  const parsed = parseOpengrep(payload, root);
  const status = {
    status: "ran",
    version: toolVersion("opengrep", "--version"),
    rules: Object.keys(RULE_MAP.rules || {}).length,
    findings: parsed.findings.length,
  };
  if (parsed.unmapped.length) status.unmapped_rules = parsed.unmapped;
  return { findings: parsed.findings, status };
}

function runGitleaks(root) {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "codesluice-gitleaks-"));
  const report = path.join(temporary, "gitleaks.json");
  try {
    const result = run("gitleaks", [
      "detect", "--source", root, "--no-git", "--report-format", "json", "--report-path", report, "--redact",
    ]);
    if (result.error && result.error.code === "ENOENT") return { findings: [], status: { status: "not-installed", findings: 0 } };
    if (result.error) return { findings: [], status: { status: "failed", error: String(result.error.message || result.error).slice(0, 300) } };
    if (![0, 1].includes(result.status)) {
      return { findings: [], status: { status: "failed", error: String(result.stderr || result.stdout || `exit ${result.status}`).slice(0, 300) } };
    }
    if (!fs.existsSync(report)) return { findings: [], status: { status: "failed", error: "Gitleaks produced no report file" } };
    let payload;
    try {
      payload = JSON.parse(fs.readFileSync(report, "utf8"));
    } catch (err) {
      return { findings: [], status: { status: "failed", error: `Gitleaks report was not JSON: ${err.message}` } };
    }
    const findings = parseGitleaks(payload, root);
    return {
      findings,
      status: { status: "ran", version: toolVersion("gitleaks", "version"), findings: findings.length },
    };
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
}

function runOsvScanner(root) {
  const result = run("osv-scanner", ["scan", "source", "--format=json", "--recursive", root]);
  if (result.error && result.error.code === "ENOENT") return { findings: [], status: { status: "not-installed", findings: 0 } };
  if (result.error) return { findings: [], status: { status: "failed", error: String(result.error.message || result.error).slice(0, 300) } };
  if (![0, 1].includes(result.status)) {
    return { findings: [], status: { status: "failed", error: String(result.stderr || result.stdout || `exit ${result.status}`).slice(0, 300) } };
  }
  let payload;
  try {
    payload = JSON.parse(result.stdout || "{}");
  } catch (err) {
    return { findings: [], status: { status: "failed", error: `OSV-Scanner output was not JSON: ${err.message}`, network: true } };
  }
  const parsed = parseOsv(payload, root);
  const status = {
    status: "ran",
    version: toolVersion("osv-scanner", "--version"),
    findings: parsed.findings.length,
    network: true,
  };
  if (parsed.truncated) status.truncated = true;
  return { findings: parsed.findings, status };
}

function runExternalScanners(root, tools) {
  let requested;
  try {
    requested = resolveTools(tools);
  } catch (err) {
    return { findings: [], status: { mode: "explicit", tools: {}, findings: 0, error: err.message } };
  }
  if (!requested.length) return { findings: [], status: { mode: "none", tools: {}, findings: 0 } };
  const status = { mode: String(tools).trim().toLowerCase() === "auto" ? "auto" : "explicit", tools: {}, findings: 0 };
  const findings = [];
  for (const tool of requested) {
    try {
      const result =
        tool === "gitleaks" ? runGitleaks(root) : tool === "osv-scanner" ? runOsvScanner(root) : runOpengrep(root);
      status.tools[tool] = result.status;
      findings.push(...result.findings);
    } catch (err) {
      status.tools[tool] = { status: "failed", error: String(err.message || err).slice(0, 300) };
    }
  }
  const unique = [];
  const seen = new Set();
  for (const finding of findings) {
    const key = `${finding.source}|${finding.rule_id}|${finding.file}|${finding.line ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(finding);
  }
  status.findings = unique.length;
  return { findings: unique, status };
}

module.exports = { resolveTools, parseOpengrep, parseGitleaks, parseOsv, mergeFindings, runExternalScanners };
