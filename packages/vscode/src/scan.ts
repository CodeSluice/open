/**
 * Scan adapter (W6.2) — same engine as the CLI/MCP:
 *   - apiKey set  -> full 3-phase gateway scan (Pro/BYOK)
 *   - apiKey empty -> free local quick scan (13 vectors)
 */

import { gatewayScan } from "vibeguardgate/src/gateway.js";
import { buildReport, quickScan } from "vibeguardgate/src/scan.js";

export interface ScanOpts {
  apiKey: string;
  server: string;
  minScore: number;
}

export interface ScanResult {
  decision: string;
  code_health_score: number;
  isolated_findings: Finding[];
  summary: { total_findings: number; mode: string };
}

export interface Finding {
  vector: number;
  severity: string;
  file: string;
  line?: number;
  flaw: string;
  fix?: string;
}

export async function scanWorkspace(root: string, opts: ScanOpts): Promise<ScanResult> {
  if (opts.apiKey) {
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
  const local = quickScan(root);
  const report = buildReport(local.findings, opts.minScore);
  return report as ScanResult;
}
