# VibeGuardGate — VS Code / Cursor Extension

Scan your vibe-coded workspace against the 140 Vibe-Coding Failure Vectors (100 classic + 27 LLM/agentic & AI-code-smell + 13 classic web-app security)
(security holes, N+1 loops, hardcoded secrets, missing auth, serverless bill-shocks)
directly in the editor.

## Features

- **`Ctrl+Shift+V` / `Cmd+Shift+V`** — scan the current workspace.
- Findings appear as **editor diagnostics** (squiggles) with vector ids.
- The **Fix panel** opens beside the editor: flawed code + prompt-ready blueprint,
  one click to copy and paste into Cursor/Claude.
- **Two modes:**
  - *Free*: local quick scan (13 vectors, zero cost, no key).
  - *Pro (BYOK)*: set `vibeguardgate.apiKey` (+ `apiUrl`) for the full 140-vector
    3-phase scan through your self-hosted gateway, billed to your own AI key.

## Settings

| Setting | Default | Purpose |
|---|---|---|
| `vibeguardgate.apiKey` | *(empty)* | X-VibeGuard-Key — empty = local quick scan |
| `vibeguardgate.apiUrl` | `http://localhost:8000` | Your self-hosted gateway URL |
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
