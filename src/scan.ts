/**
 * Scan adapter (W6.2) — same engine as the CLI/MCP:
 *   - apiKey set  -> full deterministic 3-phase gateway scan (Pro)
 *   - apiKey empty -> free local quick scan (13 vectors)
 */

import { gatewayScan } from "codesluice/src/gateway.js";
import { buildReport, quickScan } from "codesluice/src/scan.js";
import { mergeFindings, runExternalScanners } from "codesluice/src/scanners.js";
import type { ScannerStatus } from "codesluice/src/scanners.js";

export interface ScanOpts {
  apiKey: string;
  server: string;
  minScore: number;
  scanners?: string;
}

export interface ScanResult {
  decision: string;
  code_health_score: number;
  isolated_findings: Finding[];
  summary: { total_findings: number; mode: string };
  scanner?: ScannerStatus;
}

export interface Finding {
  vector: number;
  severity: string;
  file: string;
  line?: number | null;
  flaw: string;
  fix?: string;
  source?: string;
  rule_id?: string;
  cwe?: string;
}

export async function scanWorkspace(root: string, opts: ScanOpts): Promise<ScanResult> {
  const configured = (opts.scanners || "").trim();
  if (opts.apiKey) {
    if (configured && configured.toLowerCase() !== "none") {
      throw new Error("scanners is local-mode only; gateway scans use the server's CODESLUICE_EXTERNAL_SCANNERS setting");
    }
    const report = await gatewayScan({
      root,
      apiKey: opts.apiKey,
      server: opts.server || "http://localhost:8000",
      minScore: opts.minScore,
      userEmail: undefined,
      channel: "vscode",
    });
    return report as ScanResult;
  }
  let findings = quickScan(root).findings;
  let scanner: ScannerStatus | undefined;
  if (configured && configured.toLowerCase() !== "none") {
    const external = runExternalScanners(root, configured);
    findings = mergeFindings(findings, external.findings);
    scanner = {
      ...external.status,
      scope: "workspace",
      complete_repo: false,
      kept: findings.filter((finding) => finding.source && finding.source !== "native").length,
    };
  }
  const report = buildReport(findings, opts.minScore);
  return scanner ? { ...report, scanner } : (report as ScanResult);
}
