#!/bin/bash
# 🎬 局长 OTC 全自动视频教程工坊入口（供定时任务 launchd 或手工一键调用）
set -euo pipefail

STUDIO_HOME="${AILGNS_STUDIO_HOME:-$HOME/.ailgns-tutorial-studio}"
REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
LOCK_DIR="$STUDIO_HOME/run.lock"
LOG_DIR="$STUDIO_HOME/logs"
mkdir -p "$LOG_DIR"

if ! mkdir "$LOCK_DIR" 2>/dev/null; then
  echo "[$(date '+%F %T')] 已有另一个教程更新任务正在运行，本次跳过。"
  exit 0
fi
trap 'rmdir "$LOCK_DIR" 2>/dev/null || true' EXIT

LOG_FILE="$LOG_DIR/auto_$(date '+%Y%m%d_%H%M%S').log"
# 保留最近 14 份日志
ls -1t "$LOG_DIR"/auto_*.log 2>/dev/null | tail -n +15 | xargs rm -f 2>/dev/null || true

export PATH="/usr/local/bin:/usr/bin:/bin:/opt/homebrew/bin:$PATH"
echo "[$(date '+%F %T')] 启动全自动视频教程检查与同步…" | tee -a "$LOG_FILE"
"$STUDIO_HOME/venv/bin/python" "$REPO_ROOT/tools/tutorial-studio/auto_tutorials.py" "$@" 2>&1 | tee -a "$LOG_FILE"
