#!/usr/bin/env bash
# Run from a trusted, private checkout under Linux or WSL2.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
if ! command -v node >/dev/null || ! node -e 'const [major,minor]=process.versions.node.split(".").map(Number); process.exit(major>22||major===22&&minor>=14?0:1)'; then
  echo "GeoFlow requires Node.js 22.14+ with npm" >&2
  exit 2
fi
action="${1:-start}"
case "$action" in
  setup|start|check|mcp|benchmark) ;;
  *) echo "Usage: bash scripts/local-v7.sh setup|start|check|mcp|benchmark" >&2; exit 2 ;;
esac
if [[ "$action" == setup && ! -e .venv ]]; then
  python3.12 -m venv .venv
fi
if [[ ! -x .venv/bin/python || ! -f .venv/pyvenv.cfg ]]; then
  echo "Run bash scripts/local-v7.sh setup in a fresh checkout first." >&2
  exit 2
fi
export VIRTUAL_ENV="$PWD/.venv"
export PATH="$VIRTUAL_ENV/bin:$PATH"
export GEOFLOW_PYTHON="$VIRTUAL_ENV/bin/python"
export OMP_NUM_THREADS=1 MKL_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1
case "$action" in
  setup)
    python -c 'import sys; sys.exit("Python 3.12 required") if sys.version_info[:2] != (3,12) else None'
    npm run setup
    python -m pip check
    npm run verify:site ;;
  start) exec npm run dev -- --host 127.0.0.1 ;;
  check) npm test && npm run verify:site && npm run verify:monitoring ;;
  mcp) exec node mcp/server.mjs ;;
  benchmark) exec npm run benchmark:v7 ;;
esac
