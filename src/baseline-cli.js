// CLI baseline support: `--baseline <file>` filters accepted findings, `--write-baseline <file>` records them.
//
// Applied after the report exists (local quick scan or gateway response), and the verdict is recomputed from
// the *remaining* findings with the same model the engine uses, so a filtered run cannot report a score that
// contradicts its exit code.

const { BaselineError, fingerprint, loadBaseline, splitFindings, writeBaseline } = require("./baseline.js");

const FINDING_LIST_KEYS = ["isolated_findings", "findings"];

/** Return the finding array a report carries, or null when the shape is unknown. */
function findingsOf(report) {
  for (const key of FINDING_LIST_KEYS) {
    if (Array.isArray(report[key])) return report[key];
  }
  return null;
}

/**
 * Apply a baseline to `report` in place-ish and return the (possibly new) report.
 * `score` and `decide` come from ./scan.js so the verdict matches the engine's model.
 */
function applyBaseline(report, baselinePath, { score, decide, minScore }) {
  const accepted = loadBaseline(baselinePath);
  const findings = findingsOf(report);
  if (findings === null) {
    throw new BaselineError(`report has no findings array (keys: ${Object.keys(report).join(", ")})`);
  }
  const { kept, suppressed } = splitFindings(findings, accepted);
  const scoreValue = score(kept);
  const decision = decide(kept, scoreValue, minScore);
  const next = { ...report, decision, code_health_score: scoreValue };
  for (const key of FINDING_LIST_KEYS) {
    if (Array.isArray(report[key])) next[key] = kept;
  }
  next.baseline = { path: baselinePath, suppressed, reported: kept.length };
  // Keep the summary in step with the findings: a "0 new findings" exit with a "5 findings" line is worse
  // than no baseline at all.
  const bySeverity = {};
  for (const finding of kept) bySeverity[finding.severity] = (bySeverity[finding.severity] || 0) + 1;
  next.summary = { ...(report.summary || {}), total_findings: kept.length, by_severity: bySeverity };
  return next;
}

module.exports = { applyBaseline, findingsOf, fingerprint, loadBaseline, splitFindings, writeBaseline };
