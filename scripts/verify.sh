#!/usr/bin/env bash
set -euo pipefail

# Unified local and CI verification script for Nash0984/partner-change-reporting.
# Usage: ./scripts/verify.sh [--fast] [--with-py]

FAST=0
WITH_PY=0
for arg in "$@"; do
  case "$arg" in
    --fast) FAST=1 ;;
    --with-py) WITH_PY=1 ;;
    -h|--help) echo "Usage: ./scripts/verify.sh [--fast] [--with-py]"; exit 0 ;;
    *) echo "Unknown option: $arg" >&2; exit 1 ;;
  esac
done

cd "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
pnpm run lint
pnpm run typecheck
if [[ "$FAST" -eq 0 ]]; then
  pnpm run build
  pnpm run test
  pnpm run test:videos
fi
if [[ "$WITH_PY" -eq 1 ]]; then
  if command -v uv >/dev/null 2>&1; then
    uv run python -m py_compile scripts/publish-check-rules.py
  else
    python3 -m py_compile scripts/publish-check-rules.py
  fi
fi
echo "==> partner-change-reporting verification passed."
