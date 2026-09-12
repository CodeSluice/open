#!/usr/bin/env bash
# Publish the extension to the VS Code Marketplace + Open VSX (from launch.md).
set -euo pipefail

echo "==> Compiling TypeScript..."
npm run compile

echo "==> Packaging .vsix..."
npx vsce package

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
