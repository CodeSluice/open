# codesluice-mcp

A Model Context Protocol server that lets **Claude Desktop, Cursor and Windsurf** call the vibe-coding gate
*before* they write code — so the model asks for a check instead of shipping a `eval()` in an Express
handler. Part of [CodeSluice](https://codesluice.de).

```bash
npx codesluice-mcp
```

## Setup

The server speaks MCP over stdio. Add it to your client's config:

**Claude Desktop** (`claude_desktop_config.json`)

```json
{
  "mcpServers": {
    "codesluice": {
      "command": "npx",
      "args": ["codesluice-mcp"],
      "env": { "CODESLUICE_API_KEY": "codesluice_live_…", "CODESLUICE_SERVER": "https://your-gateway", "CODESLUICE_EMAIL": "dev@example.com" }
    }
  }
}
```

**Cursor / Windsurf** — same block under `mcpServers` in their MCP settings file.

## Two modes

| Mode | Needs | What it scans with |
|---|---|---|
| **Local** (default) | nothing | the bundled quick-scan rule set — no network, no key |
| **Gateway** | `CODESLUICE_API_KEY` (+ optional `CODESLUICE_SERVER`, `CODESLUICE_EMAIL`) | the full 144-vector deterministic 3-phase scan; the LLM deep audit is added only where a partner/Enterprise deployment enables BYOK and the account has a provider key stored |

Falling back is deliberate: an agent in a fresh container still gets a meaningful answer, and adding a key
upgrades the same tool rather than switching to a different one.

## Tools

| Tool | Arguments | Returns |
|---|---|---|
| `codesluice_scan` | `files` (object: path → content), optional `min_score` (0–100 gate threshold), optional local `scanners` | findings, health score, `ALLOW` / `WARN` / `BLOCK` |

```json
{
  "name": "codesluice_scan",
  "arguments": { "files": { "src/server.js": "app.get('/user', (req,res)=> db.query(`SELECT * FROM users WHERE id=${req.query.id}`))" } }
}
```

In local mode, `scanners` can be `none` (default), `auto`, or a comma list of `opengrep`, `gitleaks`
and `osv-scanner`. The tools run on a temporary copy of the submitted files, so the result is labelled
`scope=file-payload`, `complete_repo=false`; missing tools are `not-installed`, never clean. The
argument is rejected in gateway mode — enable `CODESLUICE_EXTERNAL_SCANNERS` on the gateway instead.

A `BLOCK` should stop the agent and make it fix the finding before continuing — that is the point of the
integration. The partner/Enterprise deep audit's selection and failure behaviour are documented in
[`docs/deep-audit.md`](https://github.com/CodeSluice/open/blob/main/docs/deep-audit.md).

## Config

| Variable | Meaning |
|---|---|
| `CODESLUICE_API_KEY` | account key; its presence selects gateway mode |
| `CODESLUICE_SERVER` | gateway URL (default `http://localhost:8000`) |
| `CODESLUICE_EMAIL` | optional, recorded with the gateway scan for attribution |

MIT licensed. Node 18+.
