# CodeSluice — VS Code / Cursor Extension

Scan your vibe-coded workspace against the **144 Vibe-Coding Failure Vectors** — 117 classic
(categories 1–10) plus 27 LLM/agentic & AI-code-smell vectors (11–12), 95 of them with a deterministic
detector — for security holes, N+1 loops, hardcoded secrets, missing auth and serverless
bill-shocks, directly in the editor.

## Commands

| Command | Keybinding | What it does |
|---|---|---|
| `CodeSluice: Scan Workspace` (`codesluice.scanWorkspace`) | `Ctrl+Shift+V` / `Cmd+Shift+V` | scans the workspace and publishes the findings as diagnostics |
| `CodeSluice: Show Fixes` (`codesluice.showFixes`) | — (Command Palette) | opens the Fix panel beside the editor |

The keybinding only fires when an editor has focus and the language is not Markdown, so it does not
collide with paste-with-history in prose files.

## Features

- Findings appear as **editor diagnostics** (squiggles) with vector ids.
- The **Fix panel** opens beside the editor: flawed code + prompt-ready blueprint,
  one click to copy and paste into Cursor/Claude.
- **Two modes:**
  - *Free*: local quick scan (24 rules, zero cost, no key, no network by default).
  - *Pro*: set `codesluice.apiKey` (+ `apiUrl`) for the full 144-vector deterministic
    3-phase scan through your gateway. A partner/Enterprise deployment with BYOK enabled
    can add the LLM deep audit; it is not part of the public Pro or Team tiers. What it
    sends is documented in
    [`docs/deep-audit.md`](https://github.com/CodeSluice/open/blob/main/docs/deep-audit.md).

## Settings

| Setting | Default | Purpose |
|---|---|---|
| `codesluice.apiKey` | *(empty)* | X-CodeSluice-Key — empty means the local quick scan, no network |
| `codesluice.apiUrl` | *(empty)* | Your private gateway URL; empty falls back to `http://localhost:8000` (or `$CODESLUICE_SERVER`) |
| `codesluice.minScore` | `60` | BLOCK threshold |
| `codesluice.scanners` | `none` | Local-mode optional external scanners: `none`, `auto`, or a comma list of `opengrep`, `gitleaks` and `osv-scanner`. Results are `scope=workspace`, `complete_repo=false`; gateway mode rejects this setting |

## Development

The extension imports the CLI engine at runtime (`out/scan.js` →
`codesluice/src/{scan,gateway}.js`), and `codesluice` is **not published to npm
yet**. So install the local tarball **first** — the reverse order fails with
`E404 … 'codesluice@^0.1.0' could not be found` (verified 2026-10-11 on a clean copy):

```bash
cd ../cli && npm pack            # -> cli/codesluice-0.1.0.tgz
cd ../vscode
npm install --package-lock=false ../cli/codesluice-0.1.0.tgz   # satisfies ^0.1.0 locally
npm install                      # now resolves the rest; leaves the dep alone
npm run compile                  # tsc -> out/
npm test                         # unit tests for scan + diagnostics mapping (no VS Code host needed)
npx vsce package                 # -> codesluice-vscode-0.1.0.vsix (installable locally)
```

`.vscodeignore` deliberately keeps `node_modules/**` excluded **except**
`node_modules/codesluice/**`: the packaged extension must carry that one package or it
throws `MODULE_NOT_FOUND` on activation. Never package with `--no-dependencies`. Once the
CLI is on npm, the two install lines collapse into a plain `npm install`.

Run the extension in VS Code: press `F5` in this folder (Extension Development Host).
