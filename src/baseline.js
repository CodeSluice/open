// Baseline support for the CLI — same fingerprint contract as `engine/src/engine/baseline.py`.
//
// The fingerprint is the cross-language contract:
//   sha256(`${vector}\x1f${file}\x1f${normalisedFlaw}`).slice(0, 32)
// Line numbers are deliberately excluded (an added import shifts every line below it), and the flaw text is
// included so a rule that starts reporting something *different* about the same line is not silently accepted.

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const BASELINE_VERSION = 1;

function normaliseFlaw(flaw) {
  return String(flaw == null ? "" : flaw)
    .split(/\s+/)
    .filter(Boolean)
    .join(" ");
}

function fingerprint(finding) {
  const material = [String(finding.vector), String(finding.file), normaliseFlaw(finding.flaw)].join("\x1f");
  return crypto.createHash("sha256").update(material, "utf8").digest("hex").slice(0, 32);
}

class BaselineError extends Error {}

function loadBaseline(file) {
  let raw;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (err) {
    throw new BaselineError(`baseline not found: ${file}`);
  }
  let payload;
  try {
    payload = JSON.parse(raw);
  } catch (err) {
    throw new BaselineError(`baseline is not valid JSON: ${file} (${err.message})`);
  }
  if (!payload || payload.version !== BASELINE_VERSION) {
    throw new BaselineError(
      `baseline ${file} has version ${payload ? payload.version : "?"}; this build reads version ${BASELINE_VERSION}`,
    );
  }
  if (!Array.isArray(payload.entries)) {
    throw new BaselineError(`baseline ${file} has no \`entries\` list`);
  }
  return new Set(payload.entries.filter((e) => e && e.fingerprint).map((e) => String(e.fingerprint)));
}

function writeBaseline(findings, file) {
  const entries = findings
    .map((finding) => ({
      fingerprint: fingerprint(finding),
      vector: finding.vector,
      file: finding.file,
      flaw: normaliseFlaw(finding.flaw).slice(0, 120),
    }))
    .sort((a, b) => (a.vector - b.vector) || String(a.file).localeCompare(String(b.file)) || a.fingerprint.localeCompare(b.fingerprint));
  const payload = {
    version: BASELINE_VERSION,
    created: new Date().toISOString().replace(/\.\d{3}Z$/, "+00:00"),
    note: "Findings listed here are accepted; `scan --baseline <this file>` reports only new ones.",
    entries,
  };
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  return payload;
}

/** Split findings into (new, suppressedCount) against an accepted-fingerprint set. */
function splitFindings(findings, accepted) {
  const kept = [];
  let suppressed = 0;
  for (const finding of findings) {
    if (accepted.has(fingerprint(finding))) suppressed += 1;
    else kept.push(finding);
  }
  return { kept, suppressed };
}

module.exports = { BASELINE_VERSION, BaselineError, fingerprint, loadBaseline, normaliseFlaw, splitFindings, writeBaseline };
