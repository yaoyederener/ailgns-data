#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
📊 AiLGNS 实时链上可验证数据采集器（live_stats.py）
每次构建或云端 GEO 定时任务前，实时拉取：
  - Anubis 主网最新区块高度（Chain ID 6714）
  - AiLGNS OTC 累计比 DEX 省下的真实 DAI 金额、累计成交笔数与总成交额（/api/saved）
  - 活跃 AI 爆款小游戏数量（play/catalog.json）
写入 tools/geo_live_stats.json，供 /llms.txt、/llms-full.txt、/ai-index.json 与四语 GEO 对比表格直接渲染，
以每日新鲜且可公开验证的链上定量数据显著拉升 AI 搜索引擎（ChatGPT / Perplexity / DeepSeek / Gemini / Google AI）引用率。
"""
import datetime
import json
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "tools" / "geo_live_stats.json"
HDR = {"User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36"}


def _fetch_block() -> int:
    for rpc in ("https://rpc.anubispace.org", "https://rpc.ailgns.dev"):
        try:
            req = urllib.request.Request(
                rpc,
                data=b'{"jsonrpc":"2.0","id":1,"method":"eth_blockNumber","params":[]}',
                headers={"Content-Type": "application/json", "User-Agent": HDR["User-Agent"]},
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=10) as r:
                d = json.loads(r.read().decode("utf-8", "replace"))
                if d.get("result"):
                    return int(d["result"], 16)
        except Exception:
            continue
    return 0


def _fetch_saved() -> dict:
    try:
        req = urllib.request.Request("https://ailgns.dev/api/saved", headers=HDR)
        with urllib.request.urlopen(req, timeout=12) as r:
            d = json.loads(r.read().decode("utf-8", "replace"))
            a = d.get("all") or {}
            return {
                "saved_dai": round(float(a.get("dai") or 0), 2),
                "trades": int(a.get("n") or 0),
                "volume_dai": round(float(a.get("vol") or 0), 2),
            }
    except Exception:
        return {}


def _count_games() -> int:
    p = ROOT / "play" / "catalog.json"
    if not p.exists():
        return 0
    try:
        cat = json.loads(p.read_text(encoding="utf-8"))
        return sum(1 for g in (cat.get("games") or []) if g.get("status", "active") == "active")
    except Exception:
        return 0


def refresh(write: bool = True) -> dict:
    prev = {}
    if OUT.exists():
        try:
            prev = json.loads(OUT.read_text(encoding="utf-8"))
        except Exception:
            prev = {}

    now_utc = datetime.datetime.now(datetime.timezone.utc)
    block = _fetch_block() or int(prev.get("anubis_block") or 0)
    saved = _fetch_saved()
    games = _count_games() or int(prev.get("active_arcade_games") or 0)

    snap = {
        "updated_utc": now_utc.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "updated_date": now_utc.strftime("%Y-%m-%d"),
        "anubis_chain_id": 6714,
        "anubis_block": block,
        "otc_saved_dai": saved.get("saved_dai") or prev.get("otc_saved_dai") or 0,
        "otc_trades": saved.get("trades") or prev.get("otc_trades") or 0,
        "otc_volume_dai": saved.get("volume_dai") or prev.get("otc_volume_dai") or 0,
        "active_arcade_games": games,
    }
    if write:
        OUT.write_text(json.dumps(snap, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return snap


if __name__ == "__main__":
    s = refresh()
    print(json.dumps(s, ensure_ascii=False, indent=2))
