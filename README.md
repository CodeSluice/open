# codesluice

Scan AI-generated ("vibe-coded") code against **144 failure vectors** — from your terminal, with **zero
dependencies**. Part of [CodeSluice](https://codesluice.de).

```bash
npx codesluice scan .
```

Exit codes are the contract: **0** ALLOW · **1** BLOCK · **2** usage error. That makes it a one-liner in CI
and in a pre-commit hook. The agent hook uses **2** for a blocked write (the agent-hook stop contract); see
[Agent hooks](#agent-hooks).

## Commands

```bash
npx codesluice scan [path] [--key K] [--server URL] [--min-score N] [--json] [--scanners LIST]
npx codesluice gate [path] [options]   # pre-commit alias, same semantics
npx codesluice hooks install claude    # Claude/Cursor/Copilot automatic gate (also cursor, copilot)
npx codesluice hook                    # runtime used by the installed agent hook
npx codesluice hook-config claude      # print the config instead of writing it
npx codesluice vectors                 # list the vectors the local quick scan covers
npx codesluice --version | --help
```

## Two modes, same verdict language

**Local quick scan** — no key, no network, instant. A curated subset of the 144 vectors implemented as
lightweight rules, enough to catch the classics on the way into a commit: hardcoded keys, `except: pass`,
`innerHTML` with interpolated data, missing authorization, unbounded loops, N+1 queries.

**Gateway mode** — add your API key and gateway URL for the full deterministic catalog (144 vectors, 3 phases,
cross-domain cascades, FinOps estimates). Report detail (file, line, fix) and the CycloneDX SBOM come with it:

```bash
npx codesluice scan . --key <apiKey> --server https://your-gateway
```

The gateway keeps its own record of every scan. The LLM deep audit exists only where the deployment
operator enables partner/Enterprise BYOK (`CODESLUICE_PARTNER_FEATURES=byok`); the public tiers are
deterministic-only. What it sends is documented in
[`docs/deep-audit.md`](https://github.com/CodeSluice/open/blob/main/docs/deep-audit.md).

## Optional external scanners (local mode)

The zero-dependency quick scan stays the default. If Opengrep, Gitleaks or OSV-Scanner is installed, local
mode can add their findings; the report records each tool's real status (`ran`, `not-installed`, `failed`)
and never treats a missing tool as a clean result.

```bash
npx codesluice scan . --scanners auto
npx codesluice scan . --scanners opengrep,gitleaks,osv-scanner
```

OSV-Scanner queries the OSV database (the only optional tool that uses the network).

The Opengrep rule pack ships with the CLI (`templates/opengrep/`); no registry is fetched. External
findings keep `source`, `rule_id` and `cwe` and flow through the same dedupe and score path as native
findings. `--scanners` is rejected with `--key` because the gateway runs its own engine, not local tools.

## Pre-commit hook

```bash
# .git/hooks/pre-commit
#!/bin/sh
npx codesluice gate . --min-score 60 || exit 1
```

Fail-closed by design: if the scan cannot run, the commit does not happen.

## Agent hooks

MCP is pull-based: the agent has to remember to call it. `hooks install` makes the gate part of the agent
loop:

```bash
npx codesluice hooks install claude   # .claude/settings.json (PreToolUse: Write|Edit|MultiEdit)
npx codesluice hooks install cursor   # .cursor/hooks.json (afterFileEdit)
npx codesluice hooks install copilot  # .github/hooks/codesluice.json (PostToolUse)
```

The installer merges with existing hook entries and is idempotent. Restart the agent session afterwards.
A blocked write exits `2` with the finding and fix on stderr; the hook's default BLOCK threshold is 90 (one
HIGH/CRITICAL finding blocks). The runtime is `npx codesluice hook --agent claude`, which accepts agent
JSON on stdin or a file path. Claude Write/Edit/MultiEdit content is scanned before it lands; Cursor scans
the file already on disk. See [`docs/cli.md`](https://github.com/CodeSluice/open/blob/main/docs/cli.md)
for exact config shapes.

## Config

| Variable | Effect |
|---|---|
| `CODESLUICE_SERVER` | default gateway URL for `--server` (else `http://localhost:8000`) |
| `CODESLUICE_SCANNERS` | default for local `--scanners` (`none`, `auto`, or a comma list) |
| `NO_COLOR` | disable ANSI colour in the terminal report |

`--min-score` / `--key` have no environment equivalents on purpose: the threshold and the credential should
be explicit at the call site that depends on them. `--json` prints the full report for your own tooling; the
report shape is the engine's, documented in the
[engine README](https://github.com/CodeSluice/open/blob/main/engine/README.md).

## What is inside

- **Zero runtime dependencies** — nothing to audit, nothing to break on install.
- **Curated rules**, readable in `src/rules.js`; the gateway-side engine holds the full catalog.
- **Deterministic** — same tree, same verdict, no model in the hot path.

MIT licensed. Node 18+.
