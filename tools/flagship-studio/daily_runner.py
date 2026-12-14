#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
🎬 AiLGNS Flagship Studio · Daily Cloud Producer (1 Business Topic x 4 Languages / Day · Full Autopilot)

Schedule (configured on Hetzner 5.222.0.5):
  - Runs once daily at Beijing 10:00 (02:00 UTC)
  - Rotates cleanly through all 8 verified topics in catalog.py
  - Plan C: generates 4 brand-new localized beauties daily (Nano Banana Pro + Hailuo 2.3 Fast) + 2x Retina UI + 3D helix vault
  - Full Autopilot (2026-12-10 owner confirmed): passes built-in QA gate (>=2MB, >=15s) -> uploads R2 -> IMMEDIATELY auto-publishes
    to all configured channels per language (TG 4 channels + 3 ZH big groups + X + YouTube Shorts + IG Reels + TikTok),
    then sends a concise completion receipt to owner's Telegram DM (no manual approval required).
"""
import argparse
import json
import os
import sys
import time

STUDIO_DIR = os.path.dirname(os.path.abspath(__file__))
if STUDIO_DIR not in sys.path:
    sys.path.insert(0, STUDIO_DIR)

from catalog import TOPICS
from modular_engine import produce_video
from approval_bot import auto_publish_video, submit_for_approval

DATA_DIR = os.environ.get("FLAGSHIP_DATA_DIR", "/data/flagship")
STATE_PATH = os.path.join(DATA_DIR, "daily_rotation_state.json")

# Rotation order starting from fresh topics (since lp_carpool & perp_anubis are Day 0 launch wave!)
ROTATION_ORDER = [
    "otc_escrow",
    "agg_swap",
    "turbine_power",
    "ailgns_names",
    "liquidity_helper",
    "bridge_ledger",
    "lp_carpool",
    "perp_anubis",
]


def load_state() -> dict:
    if os.path.exists(STATE_PATH):
        try:
            return json.load(open(STATE_PATH, "r", encoding="utf-8"))
        except Exception:
            pass
    return {"next_index": 0, "history": []}


def save_state(st: dict) -> None:
    os.makedirs(os.path.dirname(os.path.abspath(STATE_PATH)), exist_ok=True)
    tmp = STATE_PATH + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(st, f, ensure_ascii=False, indent=2)
    os.replace(tmp, STATE_PATH)


def run_once(
    explicit_topic: str = "",
    langs: tuple = ("zh", "en", "ko", "hi"),
    auto_publish: bool = True,
    require_approval: bool = False,
    fresh_model: bool = True,
) -> dict:
    st = load_state()
    if explicit_topic:
        topic_id = explicit_topic
    else:
        idx = int(st.get("next_index", 0)) % len(ROTATION_ORDER)
        topic_id = ROTATION_ORDER[idx]

    day_tag = time.strftime("%Y%m%d_%H%M")
    base_out = os.path.join(DATA_DIR, "daily", f"{day_tag}_{topic_id}")
    os.makedirs(base_out, exist_ok=True)

    results = []
    for lang in langs:
        out_dir = os.path.join(base_out, lang)
        try:
            # Plan C: Each language gets its own brand-new one-time localized Nano Banana Pro beauty + Hailuo 6s intro!
            res = produce_video(topic_id, lang, out_dir, fresh_model=fresh_model)
            if auto_publish and not require_approval:
                job = auto_publish_video(
                    res["mp4_path"],
                    topic_id,
                    lang,
                    res["cover_path"],
                    duration=float(res.get("duration") or 0.0),
                )
                res["job_id"] = job["job_id"]
                res["r2_video_url"] = job["r2_video_url"]
                res["published"] = job.get("publish_results") or {}
            elif require_approval:
                job = submit_for_approval(res["mp4_path"], topic_id, lang, res["cover_path"])
                res["approval_job_id"] = job["job_id"]
                res["r2_video_url"] = job["r2_video_url"]
            results.append(res)
        except Exception as e:
            print(f"[daily-runner] ERROR {topic_id}/{lang}: {e}", flush=True)
            results.append({"topic": topic_id, "lang": lang, "error": str(e)})

    if not explicit_topic:
        st["next_index"] = (int(st.get("next_index", 0)) + 1) % len(ROTATION_ORDER)
    st.setdefault("history", []).append({
        "ts": time.strftime("%Y-%m-%d %H:%M:%S"),
        "topic": topic_id,
        "mode": "auto_publish" if (auto_publish and not require_approval) else ("approval" if require_approval else "render_only"),
        "count_ok": sum(1 for r in results if "error" not in r),
        "langs": list(langs),
    })
    st["history"] = st["history"][-60:]
    save_state(st)
    return {"topic": topic_id, "results": results}


def main():
    ap = argparse.ArgumentParser(description="AiLGNS Flagship Studio Daily Runner (Full Autopilot)")
    ap.add_argument("--topic", default="", help="Optional explicit topic ID")
    ap.add_argument("--langs", default="zh,en,ko,hi", help="Comma-separated languages")
    ap.add_argument("--no-publish", "--no-submit", dest="no_publish", action="store_true", help="Render only without publishing")
    ap.add_argument("--require-approval", action="store_true", help="Send to Telegram approval instead of instant auto-publish")
    ap.add_argument("--reuse-vault", action="store_true", help="Reuse vault intros instead of Plan C fresh daily models")
    args = ap.parse_args()
    langs = tuple(x.strip() for x in args.langs.split(",") if x.strip())
    out = run_once(
        args.topic,
        langs,
        auto_publish=not args.no_publish,
        require_approval=args.require_approval,
        fresh_model=not args.reuse_vault,
    )
    print(json.dumps(out, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
