## What & why

<!-- One concern per PR. Describe the change and the problem it solves. -->

## Checklist

- [ ] `npm test` passes in every package I touched (`packages/cli`, `packages/mcp`,
      `packages/vscode`); for the docs site, `cd website && npm run build`
- [ ] `packages/python-sdk` still mirrors `packages/cli/python/vibeguardgate_sdk.py`
      (the `python-sdk` CI job diffs them)
- [ ] no secrets, tokens, customer code or private-repo content in the diff
- [ ] docs updated if behaviour changed (`website/src/content/docs/`)

<!-- Reminder: the vector catalog's descriptions, detection strategies and the detectors
     themselves are proprietary. This repository only carries the index the CLI ships. -->
