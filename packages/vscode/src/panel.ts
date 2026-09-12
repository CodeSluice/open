/**
 * "Fix with VibeGuard" webview (W6.4) — flawed finding + prompt-ready blueprint,
 * copy-to-clipboard via the extension host (vscode.env.clipboard).
 */

import * as vscode from "vscode";
import type { Finding } from "./scan.js";

const SEV_COLOR: Record<string, string> = {
  CRITICAL: "#f87171",
  HIGH: "#fbbf24",
  MEDIUM: "#facc15",
  LOW: "#94a3b8",
};

function renderHtml(report: { code_health_score: number; decision: string; isolated_findings: Finding[] }): string {
  const findings = report.isolated_findings || [];
  const decisionColor = report.decision === "BLOCK" ? "#f87171" : "#34d399";
  const cards = findings
    .map(
      (f, i) => `
    <div class="card">
      <div class="card-head">
        <span class="sev" style="border-color:${SEV_COLOR[f.severity] || "#94a3b8"};color:${SEV_COLOR[f.severity] || "#94a3b8"}">${f.severity}</span>
        <span class="vec">Vector #${f.vector}</span>
        <span class="file">${f.file}${f.line ? ":" + f.line : ""}</span>
      </div>
      <p class="flaw">${escapeHtml(f.flaw)}</p>
      ${f.fix ? `<button class="copy" data-idx="${i}">Copy prompt-ready fix</button>
      <pre class="fix" id="fix-${i}">${escapeHtml(f.fix)}</pre>` : ""}
    </div>`
    )
    .join("\n");
  return `<!doctype html>
<html>
<head>
<style>
  body { font-family: system-ui, sans-serif; background: #0f172a; color: #e2e8f0; padding: 16px; }
  h1 { font-size: 16px; }
  .score { font-size: 32px; font-weight: 800; color: ${decisionColor}; }
  .card { border: 1px solid #334155; border-radius: 8px; padding: 12px; margin-top: 12px; background: #1e293b; }
  .card-head { display: flex; gap: 8px; align-items: center; }
  .sev { border: 1px solid; border-radius: 4px; padding: 1px 6px; font-size: 10px; font-weight: 700; }
  .vec { color: #818cf8; font-family: monospace; font-size: 11px; }
  .file { margin-left: auto; color: #64748b; font-family: monospace; font-size: 11px; }
  .flaw { font-size: 13px; }
  .fix { background: #0f172a; border: 1px solid #334155; border-radius: 6px; padding: 10px;
         white-space: pre-wrap; font-family: monospace; font-size: 12px; color: #6ee7b7; }
  .copy { background: #4f46e5; border: 0; color: white; border-radius: 6px; padding: 6px 12px;
          font-size: 12px; cursor: pointer; margin-top: 8px; }
  .copy:hover { background: #6366f1; }
</style>
</head>
<body>
  <h1>VibeGuardGate — <span class="score">${report.code_health_score}%</span> · ${report.decision}</h1>
  <p>${findings.length} finding(s). Copy a fix and paste it into your AI assistant.</p>
  ${cards}
<script>
  const vscode = acquireVsCodeApi();
  document.querySelectorAll(".copy").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = btn.dataset.idx;
      const text = document.getElementById("fix-" + idx).textContent;
      vscode.postMessage({ type: "copy", text });
    });
  });
</script>
</body>
</html>`;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function showFixesPanel(report: { code_health_score: number; decision: string; isolated_findings: Finding[] }): void {
  const panel = vscode.window.createWebviewPanel(
    "vibeguardgate.fixes",
    "VibeGuardGate — Fixes",
    vscode.ViewColumn.Beside,
    { enableScripts: true }
  );
  panel.webview.html = renderHtml(report);
  panel.webview.onDidReceiveMessage(async (msg) => {
    if (msg.type === "copy" && typeof msg.text === "string") {
      await vscode.env.clipboard.writeText(msg.text);
      void vscode.window.showInformationMessage("Fix copied to clipboard — paste into Cursor/Claude.");
    }
  });
}
