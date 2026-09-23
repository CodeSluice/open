# VibeGuardGate — open ecosystem

Gate AI-generated ("vibe-coded") code **before** it ships.

This is the **developer-facing** side of VibeGuardGate: the CLI, the MCP server,
the VS Code extension, the Python SDK, and the developer docs. The gate **engine**,
its **detector implementations**, and the platform backend are proprietary and live
in a separate private repository. This repository ships the vector **index** the CLI
reports against — `id`, `name`, `category`, `category_name`, `severity` and `domains`
for all 140 vectors — plus the free-tier quick-scan rules. The per-vector
descriptions, detection strategies and the detectors themselves stay private.

## Packages

| Package | Registry | What it is |
| --- | --- | --- |
| [`packages/cli`](packages/cli) | npm **`vibeguardgate`** | The CLI — a free, deterministic gate you can run locally or in CI. |
| [`packages/mcp`](packages/mcp) | npm **`vibeguardgate-mcp`** | An MCP server so Claude / Cursor / Windsurf can scan before writing code. |
| [`packages/vscode`](packages/vscode) | VS Code Marketplace | Editor extension: inline diagnostics + prompt-ready fixes. |
| [`packages/python-sdk`](packages/python-sdk) | pip (from this repo — PyPI release pending) | Python client for the VibeGuardGate gateway. |

## Quick start

```bash
# Free local scan — no account, no tokens
npx vibeguardgate scan .

# Pre-commit / CI gate (exits non-zero on a BLOCK)
npx vibeguardgate gate .
```

Connect an editor agent (Claude, Cursor, Windsurf) via the MCP server — see
[`packages/mcp`](packages/mcp). A gateway (BYOK) scan adds the deep audit and
FinOps projections on top of the free deterministic pass — see the CLI.

## Repository layout

```
packages/
  cli/          # npm "vibeguardgate"
  mcp/          # npm "vibeguardgate-mcp"
  vscode/       # "vibeguardgate-vscode"
  python-sdk/   # pip: vibeguardgate (installed from this repo; PyPI pending)
examples/       # CI, pre-commit and agent integration examples
website/        # Astro developer docs (CLI, MCP, VS Code, API) → GitHub Pages
```

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## Security

See [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) © VibeGuardGate

## Documentation

Developer docs (CLI, MCP, VS Code extension, gateway API) live under
[`website/`](website) and are published to GitHub Pages:

**https://vibeguardgate.github.io/open/**
