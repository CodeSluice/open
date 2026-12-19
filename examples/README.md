# Examples

Runnable ways to put the CodeSluice gate in front of AI-generated code.

- [`github-actions/`](github-actions) — block a PR that introduces critical findings.
- [`pre-commit/`](pre-commit) — gate local commits before they leave your machine.

No global install required — `npx codesluice` fetches the CLI on demand.

```bash
# Local scan (free, deterministic)
npx --yes codesluice scan .
# CI / pre-commit gate (non-zero exit on a BLOCK)
npx --yes codesluice gate .
```
