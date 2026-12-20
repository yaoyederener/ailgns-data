#!/usr/bin/env bash
# 一键同步 AiLGNS 四语长视频工厂到本机 ~/.ailgns-video-factory/app（绕开 macOS Documents TCC 弹窗限制）并重启 launchd 守护与三天定期清理
set -euo pipefail
SRC_DIR="$(cd "$(dirname "$0")" && pwd)"
APP_DIR="$HOME/.ailgns-video-factory/app"
mkdir -p "$APP_DIR/assets" "$HOME/.ailgns-video-factory/longvideo" "$HOME/Library/LaunchAgents"

cp -f "$SRC_DIR/longvideo_renderer.py" "$SRC_DIR/longvideo_yt.py" "$SRC_DIR/longvideo_social.py" "$SRC_DIR/longvideo_factory.py" "$APP_DIR/"
cp -f "$SRC_DIR/assets/"* "$APP_DIR/assets/"
cp -f "$SRC_DIR/launchd/com.ailgns.longvideo-factory.plist" "$HOME/Library/LaunchAgents/"
cp -f "$SRC_DIR/launchd/com.ailgns.longvideo-cleanup.plist" "$HOME/Library/LaunchAgents/"

UID_NUM="$(id -u)"
launchctl bootout "gui/$UID_NUM" "$HOME/Library/LaunchAgents/com.ailgns.longvideo-factory.plist" 2>/dev/null || true
launchctl bootout "gui/$UID_NUM" "$HOME/Library/LaunchAgents/com.ailgns.longvideo-cleanup.plist" 2>/dev/null || true
launchctl bootstrap "gui/$UID_NUM" "$HOME/Library/LaunchAgents/com.ailgns.longvideo-factory.plist"
launchctl bootstrap "gui/$UID_NUM" "$HOME/Library/LaunchAgents/com.ailgns.longvideo-cleanup.plist"
echo "✅ 本地 Mac 四语长视频常驻守护 & 三天自动清理服务已部署启动！"
