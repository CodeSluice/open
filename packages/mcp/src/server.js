"use strict";

/**
 * CodeSluice MCP server (W5.1/W5.2) — stdio, JSON-RPC 2.0, zero extra deps.
 *
 * Exposes one tool: codesluice_scan
 *   - With CODESLUICE_API_KEY + CODESLUICE_SERVER set -> full deterministic 3-phase gateway scan (Pro)
 *   - Otherwise -> free local quick scan (same rule set as the CLI)
 *
 * Protocol: initialize -> notifications/initialized -> tools/list -> tools/call.
 * BLOCK results are returned with isError:true so the model sees the gate fire.
 */

const readline = require("readline");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { buildReport } = require("codesluice/src/scan.js");
const { gatewayScanFiles } = require("codesluice/src/gateway.js");

const VERSION = require("../package.json").version;

// Negotiation, not a hardcoded answer. The lifecycle spec says: if the server supports the version the client
// asked for it MUST answer with that same version; otherwise it MUST answer with a version it does support and
// SHOULD pick its newest. Hardcoding one revision was the documented bug pattern — a client that speaks only a
// newer revision receives an older counter-offer and disconnects.
//
// The surface here (initialize / tools/list / tools/call / ping) is identical across these revisions, so
// supporting the whole legacy set is honest rather than optimistic. The modern era (2026-07-28) is a different
// shape — it removes `initialize`, carries the version in per-request `_meta` and expects `server/discover` —
// which this server does not implement and therefore does not claim.
const SUPPORTED_PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

const TOOL = {
  name: "codesluice_scan",
  description:
    "Scan code against 144 vibe-coding failure vectors (security, N+1 loops, hardcoded secrets, missing auth, bill-shock loops, LLM/agentic risks) BEFORE applying changes. Pass files as a map of path -> content. Returns a report with code_health_score, decision (ALLOW/BLOCK) and findings with fixes.",
  inputSchema: {
    type: "object",
    properties: {
      files: { type: "object", description: "Map of file paths to content strings." },
      min_score: { type: "integer", description: "Optional gate threshold 0-100 (defaults to the server's configured minimum)." },
      scanners: {
        type: "string",
        description:
          "Local mode only: none (default), auto, or a comma list of opengrep, gitleaks and osv-scanner. The tools run on a temporary copy of the submitted files; results are scope=file-payload.",
      },
    },
    required: ["files"],
  },
};

function scanFiles(files, minScore, scanners) {
  if (!files || typeof files !== "object" || Array.isArray(files)) {
    throw new Error("arguments.files must be a non-empty object mapping paths to content");
  }
  const configured = scanners === undefined || scanners === null ? "" : String(scanners).trim();
  const apiKey = process.env.CODESLUICE_API_KEY;
  if (apiKey) {
    if (configured && configured.toLowerCase() !== "none") {
      throw new Error("scanners is local-mode only; gateway scans use the server's CODESLUICE_EXTERNAL_SCANNERS setting");
    }
    // Pro: full deterministic 3-phase scan through the user's gateway.
    return gatewayScanFiles({
      files,
      apiKey,
      server: process.env.CODESLUICE_SERVER,
      minScore,
      userEmail: process.env.CODESLUICE_EMAIL,
      channel: "mcp",
    });
  }
  // Free tier: local quick scan with the same rule set as the CLI.
  const report = buildReport(quickScanFromFiles(files).findings, 60);
  if (!configured || configured.toLowerCase() === "none") return Promise.resolve(report);
  return Promise.resolve(addLocalScanners(files, report, configured));
}

const MAX_LOCAL_FILE_CHARS = 200_000; // bound the free-tier regex work per file

function safeRelativePath(raw) {
  const text = String(raw || "").replace(/\\/g, "/").replace(/\/+$/, "");
  if (!text || text.startsWith("/") || text.includes(":") || text.includes("\0")) return null;
  const parts = text.split("/").filter((part) => part && part !== ".");
  if (!parts.length || parts.includes("..")) return null;
  return parts.join("/");
}

function addLocalScanners(files, report, configured) {
  const { mergeFindings, runExternalScanners } = require("codesluice/src/scanners.js");
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "codesluice-mcp-"));
  let written = 0;
  let skipped = 0;
  try {
    for (const [relative, content] of Object.entries(files)) {
      if (typeof content !== "string" || content.length > MAX_LOCAL_FILE_CHARS) {
        skipped += 1;
        continue;
      }
      const safe = safeRelativePath(relative);
      if (!safe) {
        skipped += 1;
        continue;
      }
      const destination = path.join(temporary, ...safe.split("/"));
      try {
        fs.mkdirSync(path.dirname(destination), { recursive: true });
        fs.writeFileSync(destination, content, "utf8");
      } catch {
        skipped += 1;
        continue;
      }
      written += 1;
    }
    if (written === 0) {
      return {
        ...report,
        scanner: {
          mode: configured.toLowerCase() === "auto" ? "auto" : "explicit",
          tools: {},
          findings: 0,
          error: "no safe payload paths",
          scope: "file-payload",
          complete_repo: false,
          files_written: 0,
          files_skipped: skipped,
        },
      };
    }
    const external = runExternalScanners(temporary, configured);
    const merged = mergeFindings(report.isolated_findings, external.findings);
    const rebuilt = buildReport(merged, 60);
    rebuilt.scanner = {
      ...external.status,
      scope: "file-payload",
      complete_repo: false,
      files_written: written,
      files_skipped: skipped,
      kept: merged.filter((finding) => finding.source && finding.source !== "native").length,
    };
    return rebuilt;
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
}

// Local path: reuse the CLI rules against an in-memory file map (no disk walk).
function quickScanFromFiles(files) {
  const { RULES, LANGS, lineOf } = require("codesluice/src/rules.js");
  const findings = [];
  for (const [rel, content] of Object.entries(files)) {
    if (content.length > MAX_LOCAL_FILE_CHARS) continue; // hostile/oversized input — skip
    const base = rel.split("/").pop();
    const ext = "." + base.split(".").pop();
    const language = LANGS.get(ext);
    if (!language) continue;
    for (const rule of RULES) {
      if (!rule.languages.includes(language)) continue;
      let hits = [];
      try {
        hits = rule.test(rel, content, language);
      } catch {
        continue;
      }
      for (const hit of hits) {
        findings.push({ vector: rule.vector, name: rule.name, file: rel, line: hit.line, severity: hit.severity, flaw: hit.flaw, fix: hit.fix });
      }
    }
  }
  return { findings };
}

// --- JSON-RPC handling ------------------------------------------------------

function negotiateProtocolVersion(params) {
  const requested = params && typeof params.protocolVersion === "string" ? params.protocolVersion : "";
  // Echo what the client asked for when we can speak it; otherwise counter-offer our newest.
  return SUPPORTED_PROTOCOL_VERSIONS.includes(requested) ? requested : SUPPORTED_PROTOCOL_VERSIONS[0];
}

function handle(method, params) {
  switch (method) {
    case "initialize":
      return {
        protocolVersion: negotiateProtocolVersion(params),
        capabilities: { tools: {} },
        serverInfo: { name: "codesluice-mcp", version: VERSION },
      };
    case "notifications/initialized":
    case "notifications/cancelled":
      return null; // notification — no response
    case "ping":
      return {};
    case "tools/list":
      return { tools: [TOOL] };
    case "tools/call":
      return callTool(params);
    default:
      return { __error: { code: -32601, message: `method not found: ${method}` } };
  }
}

async function callTool(params) {
  const { name, arguments: args } = params || {};
  if (name !== TOOL.name) {
    return { __error: { code: -32602, message: `unknown tool: ${name}` } };
  }
  try {
    const report = await scanFiles(args && args.files, args && args.min_score, args && args.scanners);
    return {
      content: [{ type: "text", text: JSON.stringify(report, null, 2) }],
      isError: report.decision === "BLOCK",
    };
  } catch (err) {
    return {
      content: [{ type: "text", text: `CodeSluice scan failed: ${err.message}` }],
      isError: true,
    };
  }
}

async function dispatch(line) {
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return;
  }
  if (msg.method === "notifications/initialized" || msg.method === "notifications/cancelled") {
    return; // never respond to notifications
  }
  let result;
  try {
    result = await handle(msg.method, msg.params);
  } catch (err) {
    result = { __error: { code: -32603, message: String(err.message || err) } };
  }
  if (result === null) return;
  if (result.__error) {
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id ?? null, error: result.__error }) + "\n");
    return;
  }
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id ?? null, result }) + "\n");
}

function main() {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on("line", (line) => {
    if (!line.trim()) return;
    dispatch(line).catch((err) => console.error("MCP dispatch error:", err));
  });
  process.stdin.on("end", () => process.exit(0));
}

module.exports = { main, handle, scanFiles, TOOL };
