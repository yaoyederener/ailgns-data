#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
🔁 AiLGNS GEO/AEO 日更自迭代（tools/geo_iterate.py）

无人值守、可递归、不碰前台 UI：
  1. 读取上次审计分数（tools/geo_iterate_state.json）
  2. 可选：若设置了 DEEPSEEK_API_KEY，尝试生成 1 篇四语专题（--once --no-push）
     失败 / 缺密钥 → 记 skip，退出码仍为 0
  3. 写出本次迭代报告，供 Actions 摘要对比回归

真正的硬失败留给 geo_audit / build / check_guides。
"""
from __future__ import annotations

import argparse
import datetime
import json
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
STATE = ROOT / "tools" / "geo_iterate_state.json"
FACTORY = ROOT / "tools" / "geo-factory" / "factory.py"


def _utc_now():
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _load_state():
    if not STATE.exists():
        return {"version": 1, "runs": []}
    try:
        return json.loads(STATE.read_text(encoding="utf-8"))
    except Exception:
        return {"version": 1, "runs": []}


def _save_state(state):
    STATE.parent.mkdir(parents=True, exist_ok=True)
    STATE.write_text(json.dumps(state, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def score_from_report(path: Path):
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return None
    checks = data.get("checks") or []
    passed = sum(1 for c in checks if c.get("ok"))
    return {
        "passed": passed,
        "total": len(checks),
        "ok": bool(data.get("ok")),
        "warnings": len(data.get("warnings") or []),
        "checked_at": data.get("checked_at"),
    }


def try_topic_once():
    """Optional content-factory iteration. Never raises to caller."""
    key = os.environ.get("DEEPSEEK_API_KEY", "").strip()
    if not key:
        return {"status": "skipped", "reason": "DEEPSEEK_API_KEY not set (routine rebuild still runs)"}
    if not FACTORY.is_file():
        return {"status": "skipped", "reason": "geo-factory missing"}

    state_dir = os.environ.get("GEO_STATE_DIR", str(ROOT / "tools" / ".geo-iterate-state"))
    Path(state_dir).mkdir(parents=True, exist_ok=True)
    env = os.environ.copy()
    env["GEO_STATE_DIR"] = state_dir
    cmd = [sys.executable, str(FACTORY), "--once", "--no-push"]
    try:
        proc = subprocess.run(
            cmd, cwd=str(ROOT), env=env, capture_output=True, text=True, timeout=900,
        )
        tail = ((proc.stdout or "") + "\n" + (proc.stderr or "")).strip()[-1500:]
        if proc.returncode == 0:
            return {"status": "ok", "detail": tail[-500:]}
        return {
            "status": "skipped",
            "reason": "topic generation failed (non-blocking)",
            "detail": tail[-700:],
        }
    except Exception as exc:
        return {"status": "skipped", "reason": "topic generation error: %s" % exc}


def main():
    parser = argparse.ArgumentParser(description="GEO/AEO daily self-iteration (non-blocking)")
    parser.add_argument("--audit-report", help="path to geo_audit JSON (local)")
    parser.add_argument("--try-topic", action="store_true", help="attempt one topic if DEEPSEEK_API_KEY is set")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--report", help="write iteration JSON report")
    args = parser.parse_args()

    state = _load_state()
    prev = None
    for run in reversed(state.get("runs") or []):
        if isinstance(run, dict) and run.get("score"):
            prev = run["score"]
            break

    score = score_from_report(Path(args.audit_report)) if args.audit_report else None
    topic = {"status": "not_requested"}
    if args.try_topic and not args.dry_run:
        topic = try_topic_once()
    elif args.try_topic and args.dry_run:
        topic = {"status": "skipped", "reason": "dry-run"}

    regression = False
    if score and prev and prev.get("total"):
        if score["passed"] < int(prev.get("passed") or 0) - 2:
            regression = True

    rec = {
        "at": _utc_now(),
        "score": score,
        "previous_score": prev,
        "regression": regression,
        "topic": topic,
        "notes": [
            "Routine loop always rebuilds llms/ai-index/aeo/schema/sitemap/feed via tools/build.py.",
            "Missing secrets (DEEPSEEK / BAIDU / webhook) are skipped, never block.",
            "Frontend UI is never modified by this loop.",
        ],
    }
    state.setdefault("runs", []).append(rec)
    state["runs"] = state["runs"][-60:]
    state["updated_utc"] = rec["at"]
    if not args.dry_run:
        _save_state(state)

    print("[geo-iterate] score=%s prev=%s regression=%s topic=%s" % (
        score, prev, regression, topic.get("status"),
    ))
    if topic.get("reason"):
        print("[geo-iterate] topic reason: %s" % topic["reason"])
    if args.report:
        Path(args.report).write_text(json.dumps(rec, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
