#!/usr/bin/env bash
# CodeSluice guardrail engine — universal executor for local, IDE and CI.
# Safe to run from pre-commit, VS Code tasks, and GitHub Actions.
set -euo pipefail

TARGET="${1:-.}"

echo "=================================================="
echo "🚀 CodeSluice pipeline security audit"
echo "=================================================="

# Free tier: local quick scan. Add your gateway for the full 3-phase scan:
#   npx codesluice scan "$TARGET" --key "$CODESLUICE_API_KEY" --server "$CODESLUICE_SERVER"
npx --yes codesluice scan "$TARGET" --json

EXIT_CODE=$?
if [ "$EXIT_CODE" -eq 1 ]; then
  echo "❌ [GATE BLOCK]: vibe-coding vectors detected. Push/merge rejected."
  exit 1
fi
echo "✅ Guardrails clean."
exit 0
