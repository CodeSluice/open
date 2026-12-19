"use strict";

const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { test } = require("node:test");

const { extractHookTarget, hookConfig, installHookConfig, scanHookTarget } = require("../src/hooks.js");

const CLI = path.join(__dirname, "..", "bin", "codesluice.js");

function workspace() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "codesluice-hooks-"));
}

test("Claude Write payload scans the proposed content before it lands", () => {
  const cwd = workspace();
  try {
    const payload = {
      hook_event_name: "PreToolUse",
      tool_name: "Write",
      cwd,
      tool_input: { file_path: "app.js", content: "jwt.decode(token);\n" },
    };
    const report = scanHookTarget(extractHookTarget(payload));
    assert.strictEqual(report.decision, "BLOCK");
    assert.ok(report.isolated_findings.some((finding) => finding.vector === 144));
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
});

test("Claude Edit payload reconstructs the proposed file content", () => {
  const cwd = workspace();
  try {
    const file = path.join(cwd, "app.js");
    fs.writeFileSync(file, "const token = trust();\n", "utf8");
    const payload = {
      hook_event_name: "PreToolUse",
      tool_name: "Edit",
      cwd,
      tool_input: { file_path: "app.js", old_string: "trust()", new_string: "jwt.decode(token)" },
    };
    const report = scanHookTarget(extractHookTarget(payload));
    assert.strictEqual(report.decision, "BLOCK");
    assert.ok(report.isolated_findings.some((finding) => finding.vector === 144));
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
});

test("Cursor afterFileEdit scans the file already on disk", () => {
  const cwd = workspace();
  try {
    const file = path.join(cwd, "app.js");
    fs.writeFileSync(file, "jwt.decode(token);\n", "utf8");
    const payload = {
      file_path: file,
      edits: [{ old_string: "trust()", new_string: "jwt.decode(token)" }],
    };
    const report = scanHookTarget(extractHookTarget(payload));
    assert.strictEqual(report.decision, "BLOCK");
    assert.ok(report.isolated_findings.some((finding) => finding.vector === 144));
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
});

test("a payload with no file path is ignored", () => {
  assert.strictEqual(extractHookTarget({ hook_event_name: "PreToolUse", tool_name: "Read" }), null);
});

test("hookConfig exposes the agent hook contract", () => {
  assert.ok(hookConfig("claude").hooks.PreToolUse[0].hooks[0].command.includes("hook --agent claude"));
  assert.ok(hookConfig("cursor").hooks.afterFileEdit[0].command.includes("hook --agent cursor"));
  assert.ok(hookConfig("copilot").hooks.PostToolUse[0].command.includes("hook --agent copilot"));
  assert.throws(() => hookConfig("unknown"), /unsupported hook agent/);
});

test("hooks install merges existing settings and dedupes its own entry", () => {
  const cwd = workspace();
  try {
    const settings = path.join(cwd, ".claude", "settings.json");
    fs.mkdirSync(path.dirname(settings), { recursive: true });
    fs.writeFileSync(
      settings,
      JSON.stringify({
        theme: "dark",
        hooks: {
          PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "other-tool" }] }],
        },
      }),
      "utf8",
    );
    installHookConfig(cwd, "claude");
    installHookConfig(cwd, "claude");
    const config = JSON.parse(fs.readFileSync(settings, "utf8"));
    assert.strictEqual(config.theme, "dark");
    assert.strictEqual(config.hooks.PreToolUse.length, 2);
    assert.ok(config.hooks.PreToolUse.some((entry) => entry.matcher === "Bash"));
    assert.strictEqual(
      config.hooks.PreToolUse.filter((entry) => JSON.stringify(entry).includes("codesluice hook")).length,
      1,
    );
    assert.ok(fs.existsSync(installHookConfig(cwd, "cursor")));
    assert.ok(fs.existsSync(installHookConfig(cwd, "copilot")));
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
});

test("the hook CLI exits 2 with a prompt on a blocked write", () => {
  const payload = {
    hook_event_name: "PreToolUse",
    tool_name: "Write",
    cwd: process.cwd(),
    tool_input: { file_path: "app.js", content: "jwt.decode(token);\n" },
  };
  const result = spawnSync(process.execPath, [CLI, "hook", "--agent", "claude"], {
    input: JSON.stringify(payload),
    encoding: "utf8",
  });
  assert.strictEqual(result.status, 2);
  assert.match(result.stderr, /BLOCKED/);
  assert.match(result.stderr, /V144/);
});

test("the hook CLI allows a clean write", () => {
  const payload = {
    hook_event_name: "PreToolUse",
    tool_name: "Write",
    cwd: process.cwd(),
    tool_input: { file_path: "app.js", content: "const answer = 42;\n" },
  };
  const result = spawnSync(process.execPath, [CLI, "hook", "--agent", "claude"], {
    input: JSON.stringify(payload),
    encoding: "utf8",
  });
  assert.strictEqual(result.status, 0);
  assert.strictEqual(result.stderr, "");
});
