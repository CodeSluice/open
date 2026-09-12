/**
 * Finding -> VS Code Diagnostic mapping (W6.3). Pure function, unit-testable.
 * CRITICAL/HIGH -> error, MEDIUM -> warning, LOW -> information.
 */

import type { Finding } from "./scan.js";

export interface MappedDiagnostic {
  file: string;
  line: number;
  severity: "error" | "warning" | "information";
  message: string;
  vector: number;
  fix?: string;
}

export function mapToDiagnostics(findings: Finding[]): MappedDiagnostic[] {
  return findings.map((f) => {
    const severity =
      f.severity === "CRITICAL" || f.severity === "HIGH"
        ? "error"
        : f.severity === "MEDIUM"
          ? "warning"
          : "information";
    return {
      file: f.file,
      line: f.line ?? 1,
      severity,
      message: `[VibeGuardGate V${f.vector}] ${f.flaw}`,
      vector: f.vector,
      fix: f.fix,
    };
  });
}
