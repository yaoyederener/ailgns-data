#!/usr/bin/env bash
set -euo pipefail

STUDIO_HOME="${AILGNS_GROWTH_HOME:-$HOME/.ailgns-growth-studio}"
LOG_DIR="$STUDIO_HOME/logs"
mkdir -p "$LOG_DIR"

PYTHON="$HOME/.ailgns-tutorial-studio/venv/bin/python"
SCRIPT="/Users/libai/.gemini/antigravity/scratch/ailgns-data/tools/growth-studio/auto_publish.py"

STAMP="$(date '+%Y-%m-%d_%H%M%S')"
LOG_FILE="$LOG_DIR/run_${STAMP}.log"

{
  echo "=== AiLGNS Auto Growth Run @ $(date '+%Y-%m-%d %H:%M:%S') ==="
  "$PYTHON" "$SCRIPT" --publish-next --platforms youtube,x,tiktok,telegram
  echo "=== Done @ $(date '+%Y-%m-%d %H:%M:%S') ==="
} 2>&1 | tee "$LOG_FILE"
