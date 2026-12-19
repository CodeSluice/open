# Contributing

Thanks for helping improve the CodeSluice developer tools.

## Packages

- `packages/cli` — npm `codesluice` (Node).
- `packages/mcp` — npm `codesluice-mcp` (Node).
- `packages/vscode` — VS Code extension (TypeScript).
- `packages/python-sdk` — Python client.

## Development

```bash
cd packages/cli    && npm install && npm test
cd packages/mcp    && npm install && npm test
cd packages/vscode && npm install && npm run compile
```

## Pull requests

- One concern per PR; conventional commit messages (`feat:`, `fix:`, `docs:`, `chore:`).
- Add or adjust tests for behavior changes.
- Keep the public surface documented.

## Reporting issues

Open an issue with reproduction steps, expected vs. actual behavior, and the tool version.
