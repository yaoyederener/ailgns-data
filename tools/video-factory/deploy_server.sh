#!/usr/bin/env bash
# 一键部署 AiLGNS 云端会议视频工厂到全新 Ubuntu 24.04 海外云主机（推荐 8C16G / 160GB+ SSD）
# 用法：在目标服务器上运行 bash deploy_server.sh
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/ailgns-video-factory}"

echo "=== [1/4] 检查/安装 Docker 与 Docker Compose ==="
if ! command -v docker >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sh
  systemctl enable --now docker
fi

echo "=== [2/4] 准备工作目录 $APP_DIR ==="
mkdir -p "$APP_DIR/data/work" "$APP_DIR/data/out" "$APP_DIR/data/state"
if [ ! -f "$APP_DIR/.env" ]; then
  cp "$(dirname "$0")/.env.example" "$APP_DIR/.env"
  chmod 600 "$APP_DIR/.env"
  echo "⚠️ 已生成 $APP_DIR/.env，请先填入 GROQ_API_KEY / DEEPSEEK_API_KEY / R2 / ZERNIO_API_KEY 后再运行 docker compose up -d"
fi
if [ ! -f "$APP_DIR/accounts.json" ]; then
  cp "$(dirname "$0")/accounts.example.json" "$APP_DIR/accounts.json"
  echo "⚠️ 已生成 $APP_DIR/accounts.json，请填入你的矩阵账号 ID"
fi

echo "=== [3/4] 同步源码并构建镜像 ==="
cp -f "$(dirname "$0")"/*.py "$(dirname "$0")"/Dockerfile "$(dirname "$0")"/docker-compose.yml "$(dirname "$0")"/requirements.txt "$APP_DIR/"
cd "$APP_DIR"
docker compose build

echo "=== [4/4] 启动 24/7 云端加工与分发服务 ==="
docker compose up -d
docker compose ps
echo "✅ 部署完成！查看实时日志：cd $APP_DIR && docker compose logs -f"
