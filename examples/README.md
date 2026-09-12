# Examples

Runnable ways to put the VibeGuardGate gate in front of AI-generated code.

- [`github-actions/`](github-actions) — block a PR that introduces critical findings.
- [`pre-commit/`](pre-commit) — gate local commits before they leave your machine.

No global install required — `npx vibeguardgate` fetches the CLI on demand.

```bash
# Local scan (free, deterministic)
npx --yes vibeguardgate scan .
# CI / pre-commit gate (non-zero exit on a BLOCK)
npx --yes vibeguardgate gate .
```
