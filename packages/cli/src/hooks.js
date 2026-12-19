"use strict";

/**
 * Agent-loop hooks: Claude Code PreToolUse, Cursor afterFileEdit, Copilot CLI.
 *
 * The hook is deliberately small: parse the agent's stdin payload, scan only the file
 * being written, and exit 2 with a short prompt if the gate blocks. Exit 2 is the
 * cross-agent "stop" contract; a normal CLI scan keeps its 0/1 contract.
 */

const fs = require("fs");
const path = require("path");
const { buildReport, quickScanContent, quickScanFile } = require("./scan.js");

const DEFAULT_HOOK_MIN_SCORE = 90;

function firstString(...values) {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

function readText(filePath) {
  try {
    return fs.readFileSync(filePath, "utf8");
  } catch {
    return null;
  }
}

function applyEdits(content, edits, replaceAll = false) {
  let next = content;
  for (const edit of edits) {
    if (!edit || typeof edit !== "object") continue;
    const before = firstString(edit.old_string, edit.oldString);
    const after = firstString(edit.new_string, edit.newString);
    if (!before && !after) continue;
    if (before && next.includes(before)) {
      const replacement = after || "";
      next = replaceAll ? next.split(before).join(replacement) : next.replace(before, replacement);
    } else if (after) {
      next += after;
    }
  }
  return next;
}

function extractHookTarget(payload, fallbackCwd = process.cwd()) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const toolInput = payload.tool_input || payload.toolInput || {};
  const filePath = firstString(
    toolInput.file_path,
    toolInput.filePath,
    toolInput.path,
    payload.file_path,
    payload.filePath,
    payload.path,
    payload.file && payload.file.path,
  );
  if (!filePath) return null;
  const cwd = firstString(payload.cwd, payload.workspace_root, payload.project_dir, payload.projectDir) || fallbackCwd;
  const resolved = path.isAbsolute(filePath) ? filePath : path.resolve(cwd, filePath);
  const relative = path.relative(cwd, resolved);
  const rel = relative && !relative.startsWith("..") && !path.isAbsolute(relative)
    ? relative.split(path.sep).join("/")
    : path.basename(resolved);
  const event = firstString(payload.hook_event_name, payload.hookEventName, payload.event, payload.type);
  const edits = Array.isArray(toolInput.edits) ? toolInput.edits : Array.isArray(payload.edits) ? payload.edits : [];
  const content = payload.content !== undefined ? payload.content : toolInput.content;
  const oldString = firstString(toolInput.old_string, toolInput.oldString, payload.old_string, payload.oldString);
  const newString = firstString(toolInput.new_string, toolInput.newString, payload.new_string, payload.newString);
  // Cursor's afterFileEdit payload has {file_path, edits} without a tool_input wrapper and may
  // not carry an event name. The file is already on disk; applying the edits again would scan
  // content that does not exist. Only Claude/Copilot PreToolUse payloads carry tool_input.
  const hasToolInput = payload.tool_input !== undefined || payload.toolInput !== undefined;
  const afterWrite = /^(posttooluse|afterfileedit|post)/i.test(event) || (!hasToolInput && edits.length > 0);
  if (typeof content === "string" && content.length >= 0) {
    return { filePath: resolved, rel, content, event };
  }
  const current = readText(resolved);
  if (edits.length && !afterWrite) {
    return { filePath: resolved, rel, content: applyEdits(current || "", edits, Boolean(toolInput.replace_all)), event };
  }
  if (oldString && !afterWrite) {
    return {
      filePath: resolved,
      rel,
      content: applyEdits(current || "", [{ old_string: oldString, new_string: newString }], Boolean(toolInput.replace_all)),
      event,
    };
  }
  if (current !== null) return { filePath: resolved, rel, content: current, event };
  return null;
}

function scanHookTarget(target, { minScore = DEFAULT_HOOK_MIN_SCORE } = {}) {
  if (!target) return null;
  const result = target.content !== undefined
    ? quickScanContent(target.rel, target.content)
    : quickScanFile(target.filePath);
  return buildReport(result.findings, minScore);
}

function formatHookBlock(report) {
  const findings = report.isolated_findings || [];
  const shown = findings.slice(0, 8).map(
    (finding) => `  V${finding.vector} ${finding.severity} ${finding.file}:${finding.line ?? 1} — ${finding.flaw}`,
  );
  const fix = findings[0] && findings[0].fix ? `\nFix: ${findings[0].fix}` : "";
  return [
    `[CodeSluice] BLOCKED: ${findings.length} finding(s), score ${report.code_health_score}.`,
    ...shown,
    fix,
    "",
  ].filter(Boolean).join("\n");
}

function hookConfig(agent) {
  const name = String(agent || "").toLowerCase();
  if (name === "claude") {
    return {
      hooks: {
        PreToolUse: [
          {
            matcher: "Write|Edit|MultiEdit",
            hooks: [{ type: "command", command: "npx -y codesluice hook --agent claude" }],
          },
        ],
      },
    };
  }
  if (name === "cursor") {
    return {
      version: 1,
      hooks: {
        afterFileEdit: [{ command: "npx -y codesluice hook --agent cursor" }],
      },
    };
  }
  if (name === "copilot") {
    return {
      version: 1,
      hooks: {
        PostToolUse: [
          {
            type: "command",
            command: 'npx -y codesluice hook --agent copilot "$TOOL_INPUT_FILE_PATH"',
          },
        ],
      },
    };
  }
  throw new Error(`unsupported hook agent: ${name} (use claude, cursor or copilot)`);
}

function configLocation(targetDir, agent) {
  const name = String(agent || "").toLowerCase();
  if (name === "claude") return path.join(targetDir, ".claude", "settings.json");
  if (name === "cursor") return path.join(targetDir, ".cursor", "hooks.json");
  if (name === "copilot") return path.join(targetDir, ".github", "hooks", "codesluice.json");
  throw new Error(`unsupported hook agent: ${agent} (use claude, cursor or copilot)`);
}

function mergeHookList(list, entry, marker) {
  const next = Array.isArray(list) ? [...list] : [];
  const serialized = JSON.stringify(entry);
  if (!next.some((item) => JSON.stringify(item).includes(marker))) next.push(entry);
  return next;
}

function installHookConfig(targetDir, agent) {
  const name = String(agent || "").toLowerCase();
  const file = configLocation(targetDir, name);
  let existing = {};
  if (fs.existsSync(file)) {
    try {
      existing = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (err) {
      throw new Error(`${file} is not valid JSON: ${err.message}`);
    }
    if (!existing || typeof existing !== "object" || Array.isArray(existing)) {
      throw new Error(`${file} must contain a JSON object`);
    }
  }
  const config = hookConfig(name);
  const hooks = existing.hooks && typeof existing.hooks === "object" ? existing.hooks : {};
  if (name === "claude") {
    existing.hooks = {
      ...hooks,
      PreToolUse: mergeHookList(hooks.PreToolUse, config.hooks.PreToolUse[0], "codesluice hook"),
    };
  } else if (name === "cursor") {
    existing.version = existing.version || config.version;
    existing.hooks = {
      ...hooks,
      afterFileEdit: mergeHookList(hooks.afterFileEdit, config.hooks.afterFileEdit[0], "codesluice hook"),
    };
  } else {
    existing.version = existing.version || config.version;
    existing.hooks = {
      ...hooks,
      PostToolUse: mergeHookList(hooks.PostToolUse, config.hooks.PostToolUse[0], "codesluice hook"),
    };
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(existing, null, 2)}\n`, "utf8");
  return file;
}

module.exports = {
  DEFAULT_HOOK_MIN_SCORE,
  extractHookTarget,
  scanHookTarget,
  formatHookBlock,
  hookConfig,
  installHookConfig,
  configLocation,
  applyEdits,
};
