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

```bash
npm install            # + install cli tgz: npm install ../cli/vibeguardgate-0.1.0.tgz --no-save
npm run compile        # tsc -> out/
npm test               # unit tests for scan + diagnostics mapping (no VS Code host needed)
npx vsce package       # -> vibeguardgate-vscode-0.1.0.vsix (installable locally)
```

Run the extension in VS Code: press `F5` in this folder (Extension Development Host).
