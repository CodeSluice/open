# CodeSluice — open ecosystem

Gate AI-generated ("vibe-coded") code **before** it ships.

This is the **developer-facing** side of CodeSluice: the CLI, the MCP server, the VS Code
extension, the Python SDK, and the developer docs. The gate **engine**, its **detector
implementations**, and the platform backend are proprietary and live in a separate private
repository. This repository ships the vector **index** the CLI reports against — `id`,
`name`, `category`, `category_name`, `severity` and `domains` for all 144 vectors — plus the
free-tier quick-scan rules. The per-vector descriptions, detection strategies and the
detectors themselves stay private.

The public product is deterministic. The optional partner/Enterprise BYOK deep audit is a
separate capability and is not part of the public Pro, Team or Evidence tiers.

## Packages

| Package | Registry | What it is |
| --- | --- | --- |
| [`packages/cli`](packages/cli) | npm **`codesluice`** | The CLI — a free, deterministic gate you can run locally or in CI. |
| [`packages/mcp`](packages/mcp) | npm **`codesluice-mcp`** | An MCP server so Claude / Cursor / Windsurf can scan before writing code. |
| [`packages/vscode`](packages/vscode) | VS Code Marketplace | Editor extension: inline diagnostics + prompt-ready fixes. |
| [`packages/python-sdk`](packages/python-sdk) | pip (from this repo — PyPI release pending) | Python client for the CodeSluice gateway. |

## Quick start

```bash
# Zero-install local quick scan (24 rules) — no account, no network
npx codesluice scan .

# Full 95-detector local engine (install the Python engine first)
pip install codesluice-engine
npx codesluice scan . --full

# Agent integration: MCP server and automatic hooks
npx codesluice-mcp
npx codesluice hooks install claude

# Full 144-vector deterministic 3-phase scan through your gateway
npx codesluice scan . --key <K> --server <url>
```

Exit codes are the contract: **0** ALLOW · **1** BLOCK · **2** usage error. A pre-commit or
agent-hook block uses exit **2** in the agent-hook runtime.

## Repository layout

```
packages/
  cli/          # npm "codesluice"
  mcp/          # npm "codesluice-mcp"
  vscode/       # "codesluice-vscode"
  python-sdk/   # pip: codesluice (installed from this repo; PyPI pending)
examples/       # CI and pre-commit examples
website/        # Astro developer docs (CLI, MCP, VS Code, API) → GitHub Pages
```

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## Security

See [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) © CodeSluice for the packages, examples and developer docs. The vendored Ink & Paper design
system under `website/vendor/ink-paper/` has its own proprietary [LICENSE](website/vendor/ink-paper/LICENSE)
and is excluded from the MIT grant.

## Documentation

Developer docs (CLI, MCP, VS Code extension, gateway API, account lifecycle, security and plans) live under
[`website/`](website) and are published to GitHub Pages:

**https://codesluice.github.io/open/**
