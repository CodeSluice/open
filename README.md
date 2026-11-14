# vibeguardgate-mcp

A Model Context Protocol server that lets **Claude Desktop, Cursor and Windsurf** call the vibe-coding gate
*before* they write code — so the model asks for a check instead of shipping a `eval()` in an Express
handler. Part of [VibeGuardGate](https://vibeguardgate.com).

```bash
npx vibeguardgate-mcp
```

## Setup

The server speaks MCP over stdio. Add it to your client's config:

**Claude Desktop** (`claude_desktop_config.json`)

```json
{
  "mcpServers": {
    "vibeguardgate": {
      "command": "npx",
      "args": ["vibeguardgate-mcp"],
      "env": { "VGG_API_KEY": "vgg_live_…", "VGG_SERVER": "https://your-gateway", "VGG_EMAIL": "dev@example.com" }
    }
  }
}
```

**Cursor / Windsurf** — same block under `mcpServers` in their MCP settings file.

## Two modes

| Mode | Needs | What it scans with |
|---|---|---|
| **Local** (default) | nothing | the bundled quick-scan rule set — no network, no key |
| **Gateway** | `VGG_API_KEY` (+ optional `VGG_SERVER`, `VGG_EMAIL`) | the full 140-vector 3-phase scan, plus the LLM deep audit if the account has a provider key stored |

Falling back is deliberate: an agent in a fresh container still gets a meaningful answer, and adding a key
upgrades the same tool rather than switching to a different one.

## Tools

| Tool | Arguments | Returns |
|---|---|---|
| `vibeguard_gate_scan` | `files` (object: path → content), optional `min_score` (0–100 gate threshold) | findings, health score, `ALLOW` / `WARN` / `BLOCK` |

```json
{
  "name": "vibeguard_gate_scan",
  "arguments": { "files": { "src/server.js": "app.get('/user', (req,res)=> db.query(`SELECT * FROM users WHERE id=${req.query.id}`))" } }
}
```

A `BLOCK` should stop the agent and make it fix the finding before continuing — that is the point of the
integration. The deep audit's selection and failure behaviour are documented in
[`docs/deep-audit.md`](https://github.com/VibeGuardGate/VibeGuardGate/blob/main/docs/deep-audit.md).

## Config

| Variable | Meaning |
|---|---|
| `VGG_API_KEY` | account key; its presence selects gateway mode |
| `VGG_SERVER` | gateway URL (default `http://localhost:8000`) |
| `VGG_EMAIL` | optional, recorded with the gateway scan for attribution |

MIT licensed. Node 18+.
