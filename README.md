# vibeguardgate

Scan AI-generated ("vibe-coded") code against **140 failure vectors** — from your terminal, with **zero
dependencies**. Part of [VibeGuardGate](https://vibeguardgate.com).

```bash
npx vibeguardgate scan .
```

Exit codes are the contract: **0** ALLOW · **1** BLOCK · **2** usage error. That makes it a one-liner in CI
and in a pre-commit hook.

## Commands

```bash
npx vibeguardgate scan [path] [--key K] [--server URL] [--min-score N] [--json]
npx vibeguardgate gate [path] [options]   # pre-commit alias, same semantics
npx vibeguardgate vectors                 # list the vectors the local quick scan covers
npx vibeguardgate --version | --help
```

## Two modes, same verdict language

**Local quick scan** — no key, no network, instant. A curated subset of the 140 vectors implemented as
lightweight rules, enough to catch the classics on the way into a commit: hardcoded keys, `except: pass`,
`innerHTML` with interpolated data, missing authorization, unbounded loops, N+1 queries.

**Gateway mode** — add your API key and gateway URL for the full deterministic catalog (140 vectors, 3 phases,
cross-domain cascades, FinOps estimates). Report detail (file, line, fix) and the CycloneDX SBOM come with it:

```bash
npx vibeguardgate scan . --key <apiKey> --server https://your-gateway
```

The gateway keeps its own record of every scan, and the deep audit runs whenever a provider key is stored
there — what it sends is documented in
[`docs/deep-audit.md`](https://github.com/VibeGuardGate/VibeGuardGate/blob/main/docs/deep-audit.md).

## Pre-commit hook

```bash
# .git/hooks/pre-commit
#!/bin/sh
npx vibeguardgate gate . --min-score 60 || exit 1
```

Fail-closed by design: if the scan cannot run, the commit does not happen.

## Config

| Variable | Effect |
|---|---|
| `VGG_SERVER` | default gateway URL for `--server` (else `http://localhost:8000`) |
| `NO_COLOR` | disable ANSI colour in the terminal report |

`--min-score` / `--key` have no environment equivalents on purpose: the threshold and the credential should
be explicit at the call site that depends on them. `--json` prints the full report for your own tooling; the
report shape is the engine's, documented in the
[engine README](https://github.com/VibeGuardGate/VibeGuardGate/blob/main/engine/README.md).

## What is inside

- **Zero runtime dependencies** — nothing to audit, nothing to break on install.
- **Curated rules**, readable in `src/rules.js`; the gateway-side engine holds the full catalog.
- **Deterministic** — same tree, same verdict, no model in the hot path.

MIT licensed. Node 18+.
