/**
 * Minimal type declarations for the codesluice package (plain JS, no types).
 */

declare module "codesluice/src/scan.js" {
  export interface QuickFinding {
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
  export function quickScan(root: string, opts?: Record<string, unknown>): { findings: QuickFinding[] };
  export function buildReport(findings: QuickFinding[], minScore: number): {
    code_health_score: number;
    decision: string;
    isolated_findings: QuickFinding[];
    summary: { total_findings: number; mode: string };
  };
}

declare module "codesluice/src/scanners.js" {
  import type { QuickFinding } from "codesluice/src/scan.js";
  export interface ScannerStatus {
    mode?: string;
    tools?: Record<string, unknown>;
    findings?: number;
    kept?: number;
    scope?: string;
    complete_repo?: boolean;
    files_written?: number;
    files_skipped?: number;
    error?: string;
    [key: string]: unknown;
  }
  export function mergeFindings(native: QuickFinding[], external: QuickFinding[]): QuickFinding[];
  export function runExternalScanners(root: string, tools: string | string[]): {
    findings: QuickFinding[];
    status: ScannerStatus;
  };
}

declare module "codesluice/src/gateway.js" {
  import type { QuickFinding } from "codesluice/src/scan.js";
  export function gatewayScan(opts: {
    root: string;
    apiKey: string;
    server: string;
    minScore?: number;
    userEmail?: string;
    channel?: string;
  }): Promise<{
    code_health_score: number;
    decision: string;
    isolated_findings: QuickFinding[];
    summary: { total_findings: number; mode: string };
  }>;
}
