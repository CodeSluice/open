#!/usr/bin/env bash
# Publish the extension to the VS Code Marketplace + Open VSX (from launch.md).
set -euo pipefail

# The scanner imports the CLI engine at runtime (out/scan.js -> vibeguardgate/src/*.js).
# Without that package in node_modules the vsix packages fine but throws MODULE_NOT_FOUND
# on activation, so refuse to build a broken artefact.
if [ ! -f node_modules/vibeguardgate/src/scan.js ]; then
  echo "ERROR: node_modules/vibeguardgate is missing — the packaged extension cannot scan." >&2
  echo "       Install it first: npm install --package-lock=false ../cli/vibeguardgate-0.1.0.tgz" >&2
  echo "       (see README 'Development': pack the CLI, install the tgz, then npm install)" >&2
  exit 1
fi

echo "==> Compiling TypeScript..."
npm run compile

echo "==> Packaging .vsix..."
npx vsce package

# Prove the artefact is self-contained before uploading it anywhere.
# NB: `unzip -p <missing path>` exits 0 on some builds, so test the listing with grep,
# which does discriminate (verified against a deps-less build that must fail this check).
echo "==> Verifying the vsix ships the engine..."
if ! unzip -l vibeguardgate-vscode-*.vsix | grep -q "extension/node_modules/vibeguardgate/src/scan.js"; then
  echo "ERROR: the vsix does not contain the CLI engine — aborting." >&2
  exit 1
fi

if [ -n "${VSCE_TOKEN:-}" ]; then
  echo "==> Publishing to Microsoft VS Code Marketplace..."
  npx vsce publish -p "$VSCE_TOKEN"
else
  echo "⚠️  VSCE_TOKEN not set — package built, upload skipped."
fi

if [ -n "${OVSX_TOKEN:-}" ]; then
  echo "==> Publishing to Open VSX..."
  npx ovsx publish -p "$OVSX_TOKEN"
else
  echo "⚠️  OVSX_TOKEN not set — Open VSX upload skipped."
fi

echo "✅ Done. Install the .vsix manually with: code --install-extension vibeguardgate-vscode-*.vsix"
