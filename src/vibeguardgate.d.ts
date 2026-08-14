/**
 * Minimal type declarations for the vibeguardgate package (plain JS, no types).
 */

declare module "vibeguardgate/src/scan.js" {
  export interface QuickFinding {
    vector: number;
    severity: string;
    file: string;
    line?: number;
    flaw: string;
    fix?: string;
  }
  export function quickScan(root: string, opts?: Record<string, unknown>): { findings: QuickFinding[] };
  export function buildReport(findings: QuickFinding[], minScore: number): {
    code_health_score: number;
    decision: string;
    isolated_findings: QuickFinding[];
    summary: { total_findings: number; mode: string };
  };
}

declare module "vibeguardgate/src/gateway.js" {
  import type { QuickFinding } from "vibeguardgate/src/scan.js";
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
