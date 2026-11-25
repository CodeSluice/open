# VibeGuardGate — VS Code / Cursor Extension

Scan your vibe-coded workspace against the **140 Vibe-Coding Failure Vectors** — 113 classic
(categories 1–10) plus 27 LLM/agentic & AI-code-smell vectors (11–12), 69 of them with a deterministic
detector — for security holes, N+1 loops, hardcoded secrets, missing auth and serverless
bill-shocks, directly in the editor.

## Commands

| Command | Keybinding | What it does |
|---|---|---|
| `VibeGuardGate: Scan Workspace` (`vibeguardgate.scanWorkspace`) | `Ctrl+Shift+V` / `Cmd+Shift+V` | scans the workspace and publishes the findings as diagnostics |
| `VibeGuardGate: Show Fixes` (`vibeguardgate.showFixes`) | — (Command Palette) | opens the Fix panel beside the editor |

The keybinding only fires when an editor has focus and the language is not Markdown, so it does not
collide with paste-with-history in prose files.

## Features

- Findings appear as **editor diagnostics** (squiggles) with vector ids.
- The **Fix panel** opens beside the editor: flawed code + prompt-ready blueprint,
  one click to copy and paste into Cursor/Claude.
- **Two modes:**
  - *Free*: local quick scan (13 rules, zero cost, no key, no network).
  - *Pro (BYOK)*: set `vibeguardgate.apiKey` (+ `apiUrl`) for the full 140-vector
    3-phase scan through your self-hosted gateway, plus the LLM deep audit on your own
    provider key — what that sends is documented in
    [`docs/deep-audit.md`](https://github.com/VibeGuardGate/VibeGuardGate/blob/main/docs/deep-audit.md).

## Settings

| Setting | Default | Purpose |
|---|---|---|
| `vibeguardgate.apiKey` | *(empty)* | X-VibeGuard-Key — empty means the local quick scan, no network |
| `vibeguardgate.apiUrl` | *(empty)* | Your self-hosted gateway URL; empty falls back to `http://localhost:8000` (or `$VGG_SERVER`) |
| `vibeguardgate.minScore` | `60` | BLOCK threshold |

## Development

The extension imports the CLI engine at runtime (`out/scan.js` →
`vibeguardgate/src/{scan,gateway}.js`), and `vibeguardgate` is **not published to npm
yet**. So install the local tarball **first** — the reverse order fails with
`E404 … 'vibeguardgate@^0.1.0' could not be found` (verified 2026-10-11 on a clean copy):

```bash
cd ../cli && npm pack            # -> cli/vibeguardgate-0.1.0.tgz
cd ../vscode
npm install --package-lock=false ../cli/vibeguardgate-0.1.0.tgz   # satisfies ^0.1.0 locally
npm install                      # now resolves the rest; leaves the dep alone
npm run compile                  # tsc -> out/
npm test                         # unit tests for scan + diagnostics mapping (no VS Code host needed)
npx vsce package                 # -> vibeguardgate-vscode-0.1.0.vsix (installable locally)
```

`.vscodeignore` deliberately keeps `node_modules/**` excluded **except**
`node_modules/vibeguardgate/**`: the packaged extension must carry that one package or it
throws `MODULE_NOT_FOUND` on activation. Never package with `--no-dependencies`. Once the
CLI is on npm, the two install lines collapse into a plain `npm install`.

Run the extension in VS Code: press `F5` in this folder (Extension Development Host).
