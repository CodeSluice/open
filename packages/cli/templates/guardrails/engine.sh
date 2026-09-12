#!/usr/bin/env bash
# VibeGuardGate guardrail engine — universal executor for local, IDE and CI.
# Safe to run from pre-commit, VS Code tasks, and GitHub Actions.
set -euo pipefail

TARGET="${1:-.}"

echo "=================================================="
echo "🚀 VibeGuardGate pipeline security audit"
echo "=================================================="

# Free tier: local quick scan. Add your gateway for the full 3-phase scan:
#   npx vibeguardgate scan "$TARGET" --key "$VGG_API_KEY" --server "$VGG_SERVER"
npx --yes vibeguardgate scan "$TARGET" --json

EXIT_CODE=$?
if [ "$EXIT_CODE" -eq 1 ]; then
  echo "❌ [GATE BLOCK]: vibe-coding vectors detected. Push/merge rejected."
  exit 1
fi
echo "✅ Guardrails clean."
exit 0
