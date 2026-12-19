/**
 * Extension entry (W6.1-W6.4): activates on startup, registers the scan command,
 * pushes findings into editor diagnostics, opens the fix webview.
 */

import * as vscode from "vscode";
import * as path from "path";
import { mapToDiagnostics } from "./mapToDiagnostics.js";
import { showFixesPanel } from "./panel.js";
import { scanWorkspace } from "./scan.js";

let lastReport: Awaited<ReturnType<typeof scanWorkspace>> | null = null;
const diagnostics = vscode.languages.createDiagnosticCollection("codesluice");

function configValue<T>(key: string, fallback: T): T {
  return vscode.workspace.getConfiguration("codesluice").get<T>(key, fallback);
}

export function activate(context: vscode.ExtensionContext): void {
  const scanCmd = vscode.commands.registerCommand("codesluice.scanWorkspace", async () => {
    const folder = vscode.workspace.workspaceFolders?.[0];
    if (!folder) {
      void vscode.window.showWarningMessage("CodeSluice: open a workspace folder first.");
      return;
    }
    const root = folder.uri.fsPath;
    const apiKey = configValue("apiKey", "");
    const server = configValue("apiUrl", "http://localhost:8000");
    const minScore = configValue("minScore", 60);
    const scanners = configValue("scanners", "none");

    void vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: "CodeSluice: scanning workspace…" }, async () => {
      const report = await scanWorkspace(root, { apiKey, server, minScore, scanners });
      lastReport = report;

      // W6.3 — editor diagnostics (squiggles)
      diagnostics.clear();
      const byFile = new Map<string, vscode.Diagnostic[]>();
      for (const d of mapToDiagnostics(report.isolated_findings)) {
        const range = new vscode.Range(d.line - 1, 0, d.line - 1, 0);
        const diag = new vscode.Diagnostic(
          range,
          d.message,
          d.severity === "error" ? vscode.DiagnosticSeverity.Error
            : d.severity === "warning" ? vscode.DiagnosticSeverity.Warning
            : vscode.DiagnosticSeverity.Information
        );
        diag.code = `V${d.vector}`;
        diag.source = "codesluice";
        const bucket = byFile.get(d.file) || [];
        bucket.push(diag);
        byFile.set(d.file, bucket);
      }
      for (const [rel, diags] of byFile) {
        const uri = vscode.Uri.file(path.join(root, rel.split("/").join(path.sep)));
        diagnostics.set(uri, diags);
      }

      const mode = report.summary.mode || "local-quick-scan";
      if (report.decision === "BLOCK") {
        void vscode.window.showErrorMessage(`CodeSluice: BLOCKED — ${report.summary.total_findings} finding(s), score ${report.code_health_score}% (${mode}).`);
      } else {
        void vscode.window.showInformationMessage(`CodeSluice: ALLOW — score ${report.code_health_score}% (${mode}).`);
      }
      void vscode.commands.executeCommand("codesluice.showFixes");
    });
  });

  const fixesCmd = vscode.commands.registerCommand("codesluice.showFixes", () => {
    if (!lastReport) {
      void vscode.window.showInformationMessage("CodeSluice: run a scan first (Ctrl+Shift+V).");
      return;
    }
    showFixesPanel(lastReport);
  });

  context.subscriptions.push(scanCmd, fixesCmd, diagnostics);
}

export function deactivate(): void {
  diagnostics.dispose();
}
