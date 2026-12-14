#!/usr/bin/env bash
set -euo pipefail
mkdir -p /opt/ailgns-video-factory/data/flagship/logs
LOG="/opt/ailgns-video-factory/data/flagship/logs/daily_$(date -u +%Y%m%d_%H%M%S).log"
docker run --rm \
  --name ailgns-flagship-daily-job \
  --env-file /opt/ailgns-video-factory/.env \
  -e FLAGSHIP_DATA_DIR=/data/flagship \
  -e FLAGSHIP_CRED_DIR=/credentials \
  -e FLAGSHIP_ACCOUNTS_PATH=/app/accounts.json \
  -v /opt/ailgns-video-factory/flagship_studio:/opt/ailgns-video-factory/flagship_studio:ro \
  -v /opt/ailgns-video-factory/growth_studio:/app/growth_studio:ro \
  -v /opt/ailgns-video-factory/credentials:/credentials \
  -v /opt/ailgns-video-factory/accounts.json:/app/accounts.json:ro \
  -v /opt/ailgns-video-factory/data:/data \
  --entrypoint python3 \
  ailgns-video-factory-video-factory \
  /opt/ailgns-video-factory/flagship_studio/daily_runner.py "$@" > "$LOG" 2>&1
