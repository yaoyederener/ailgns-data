#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
AiLGNS 6-Agent 24x7 SEO + GEO Growth OS Orchestrator (orchestrator.py)
Single-instance file-locked scheduler coordinating Agents 1-6 across:
  - ailgns.dev (Option A: STRICTLY /reference/ static guides & AI corpora only)
  - anubispulse.com (Full-auto live data intel & tools)
  - lgnswiki.org (Full-auto encyclopedia & anti-scam wiki)

CLI Modes:
  --sync-only     Pull satellite telemetry & push fresh sites/indexHealth to ailgns.dev/api/ai-report
  --radar-only    Run Agent 1 (Telemetry + GSC + Bing + Autocomplete + AI SOV) + Agent 6 & push to dashboard
  --dry-run       Run full Agents 1->2->3->4 simulation without writing/pushing repos
  --once          Run 1 full collaborative cycle (Agents 1->6) and publish + push dashboard
  --daemon        24x7 continuous cloud orchestrator
"""
import argparse
import fcntl
import json
import os
import sys
import time
from pathlib import Path
from typing import Dict, Set

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from agent1_radar import collect_existing_corpus, run_radar
from agent2_router import route_tasks
from agent3_writer import fetch_live_chain_context, generate_content
from agent4_auditor import audit_content
from agent5_publisher import generate_syndication_drafts, publish_content
from agent6_evolution import (
    build_agent_ops_payload,
    evaluate_roi,
    load_ledger,
    record_action,
    save_ledger,
    update_agent_status,
)
from config import STATE_DIR, bj_now, bj_stamp
from crypto_client import fetch_satellite_metrics, push_growth_hub


def log(msg: str) -> None:
    print(f"[growth-os {bj_stamp()} BJ] {msg}", flush=True)


def _acquire_lock():
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    fp = open(STATE_DIR / "growth_os.lock", "a+")
    try:
        fcntl.flock(fp.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        fp.close()
        raise SystemExit("Another growth-os instance already holds growth_os.lock; exiting cleanly.")
    return fp


def _existing_slugs_by_site() -> Dict[str, Set[str]]:
    corpus = collect_existing_corpus()
    return {
        "ailgns": {d["slug"] for d in corpus.get("ailgns.dev") or [] if d.get("slug")},
        "anubispulse": {d["slug"] for d in corpus.get("anubispulse.com") or [] if d.get("slug")},
        "lgnswiki": {d["slug"] for d in corpus.get("lgnswiki.org") or [] if d.get("slug")},
    }


def run_telemetry_sync() -> None:
    """Fast 30-min telemetry rollup sync from anubispulse & lgnswiki -> ailgns.dev dashboard."""
    sat_pulse = fetch_satellite_metrics("anubispulse", days=7)
    sat_wiki = fetch_satellite_metrics("lgnswiki", days=7)
    sites = {k: v for k, v in (("anubispulse", sat_pulse), ("lgnswiki", sat_wiki)) if v}
    if not sites:
        log("Telemetry sync: no satellite payloads available yet")
        return
    ok, msg = push_growth_hub({"sites": sites})
    log(f"Telemetry sync pushed ({list(sites.keys())}): ok={ok} {msg}")


def run_radar_and_push(run_sov: bool = True) -> dict:
    ledger = load_ledger()
    radar = run_radar(run_sov=run_sov, days=7)
    kr_s = (radar.get("keywordRadar") or {}).get("summary") or {}
    sov_pct = (radar.get("aiSov") or {}).get("overallSovPct", 0)
    update_agent_status(
        ledger,
        "agent1",
        "active",
        f"{kr_s.get('totalTracked', 0)} 词 · {kr_s.get('uncoveredPotentialCount', 0)} 蓝海 · SOV {sov_pct}%",
    )
    evaluate_roi(ledger, radar)
    ledger["lastRadar"] = {
        "at": bj_stamp(),
        "summary": kr_s,
        "gscConnected": (radar.get("seo") or {}).get("gscConnected", False),
        "bingConnected": (radar.get("seo") or {}).get("bingConnected", False),
    }
    save_ledger(ledger)

    payload = {
        "seo": radar["seo"],
        "keywordRadar": radar["keywordRadar"],
        "indexHealth": radar["indexHealth"],
        "agentOps": build_agent_ops_payload(ledger),
    }
    if radar.get("sites"):
        payload["sites"] = radar["sites"]
    if radar.get("aiSov") is not None:
        payload["aiSov"] = radar["aiSov"]

    ok, msg = push_growth_hub(payload)
    log(f"Radar + Agent 6 push: ok={ok} {msg}")
    return radar


def run_publish_cycle(dry_run: bool = False, max_tasks: int = 1, run_sov: bool = True) -> None:
    ledger = load_ledger()
    log(f"Starting 6-Agent collaborative cycle (dry_run={dry_run}, max_tasks={max_tasks}) ...")

    # Agent 1: Radar
    radar = run_radar(run_sov=run_sov, days=7)
    kr = radar["keywordRadar"]
    kr_s = kr.get("summary") or {}
    update_agent_status(
        ledger,
        "agent1",
        "active",
        f"{kr_s.get('totalTracked', 0)} 词 · {kr_s.get('uncoveredPotentialCount', 0)} 蓝海",
    )

    # Agent 2: Anti-Cannibalization Router
    recent_kws = {
        a.get("targetKw", "")
        for a in (ledger.get("recentActions") or [])[:40]
        if isinstance(a, dict) and isinstance(a.get("targetKw"), str) and a.get("targetKw")
    }
    tasks = route_tasks(kr, _existing_slugs_by_site(), recent_kws, max_tasks=max_tasks)
    update_agent_status(ledger, "agent2", "active", f"本轮路由 {len(tasks)} 项任务")
    log(f"Agent 2 routed {len(tasks)} tasks: {[(t['siteId'], t['actionType'], t['slug']) for t in tasks]}")

    live_ctx = fetch_live_chain_context()
    published_items = []
    passed_cnt = 0
    total_attempts = 0

    for task in tasks:
        sid = task["siteId"]
        feedback = ""
        final_content = None
        final_audit = None
        for attempt in range(1, 3):
            total_attempts += 1
            log(f"Agent 3 writing [{sid}] slug={task['slug']} (attempt {attempt}) ...")
            try:
                content = generate_content(task, live_ctx, feedback=feedback)
            except Exception as e:
                log(f"Agent 3 failed: {e}")
                break
            try:
                audit = audit_content(sid, content, expected_slug=task["slug"], is_rewrite=(task["actionType"] == "rewrite"))
            except Exception as ae:
                audit = {"passed": False, "score": 0, "similarityMax": 1.0, "issues": [f"audit exception: {ae}"]}
            log(f"Agent 4 audit [{sid}/{task['slug']}]: passed={audit['passed']} score={audit['score']} sim={audit['similarityMax']} issues={audit['issues']}")
            if audit["passed"]:
                final_content = content
                final_audit = audit
                passed_cnt += 1
                break
            feedback = "; ".join(audit["issues"])

        if not final_content or not final_audit:
            log(f"Skipping [{sid}/{task['slug']}]: failed Agent 4 quality gate after retries")
            continue

        title_zh = (
            (final_content.get("zh") or {}).get("title")
            if sid == "ailgns"
            else ((final_content.get("locales") or {}).get("zh") or {}).get("title")
        ) or task["slug"]
        now_ts = bj_stamp()
        act_rec = {
            "actionId": f"{task['domain']}:{task['slug']}:{now_ts}",
            "at": now_ts,
            "site": task["domain"],
            "actionType": task["actionType"],
            "slug": task["slug"],
            "title": title_zh,
            "targetKw": task["targetKw"],
            "qualityScore": final_audit["score"],
            "similarityMax": final_audit["similarityMax"],
            "liveUrl": "",
            "commitSha": "",
            "state": "pending",
            "indexNowStatus": 0,
            "roi7d": "dry-run 演练" if dry_run else "发布中…",
        }

        def _on_before(sha: str, url: str) -> None:
            act_rec["commitSha"] = sha
            act_rec["liveUrl"] = url
            act_rec["state"] = "pending_push"
            record_action(ledger, act_rec)
            save_ledger(ledger)

        def _on_after(sha: str, url: str) -> bool:
            act_rec["commitSha"] = sha
            act_rec["liveUrl"] = url
            act_rec["state"] = "pushed"
            act_rec["roi7d"] = "已推送待验证"
            record_action(ledger, act_rec)
            save_ledger(ledger)
            return True

        # Agent 5: Publish + Live Verify + IndexNow
        try:
            pub = publish_content(
                sid,
                final_content,
                task,
                dry_run=dry_run,
                on_before_push=None if dry_run else _on_before,
                on_after_push=None if dry_run else _on_after,
            )
        except Exception as e:
            log(f"Agent 5 publish failed for [{sid}/{task['slug']}]: {e}")
            if act_rec.get("state") == "pushed":
                act_rec["roi7d"] = "已推送(上线验证异常)"
            elif act_rec.get("state") == "pending_push" or "Ambiguous push state (UNKNOWN)" in str(e):
                act_rec["state"] = "unknown_reconcile"
                act_rec["roi7d"] = "推送结果待对账"
            else:
                act_rec["state"] = "failed"
                act_rec["roi7d"] = "发布失败已回滚"
            if not dry_run:
                try:
                    record_action(ledger, act_rec)
                    save_ledger(ledger)
                except Exception as le:
                    log(f"Warning saving failed action record ({task['slug']}): {le}")
            update_agent_status(ledger, "agent5", "error", f"{sid} 发布异常")
            continue

        act_rec["liveUrl"] = pub.get("liveUrl") or act_rec["liveUrl"]
        act_rec["commitSha"] = pub.get("commitSha") or act_rec["commitSha"]
        act_rec["indexNowStatus"] = pub.get("indexNowStatus", 0)
        act_rec["state"] = "verified" if pub.get("liveOk") else ("dry_run" if dry_run else "pushed")
        act_rec["roi7d"] = "dry-run 演练" if dry_run else ("已上线追踪中" if pub.get("liveOk") else "已推送等待生效")
        published_items.append(act_rec)
        if not dry_run:
            try:
                record_action(ledger, act_rec)
                save_ledger(ledger)
            except Exception as le:
                log(f"Warning persisting post-verify ledger update ({task['slug']}): {le}")

    update_agent_status(ledger, "agent3", "active", f"本轮产出 {len(published_items)} 篇四语内容")
    rate = round((passed_cnt / max(1, total_attempts)) * 100)
    update_agent_status(ledger, "agent4", "active", f"门禁通过率 {rate}% (相似<0.25)")
    if published_items:
        inow = published_items[0].get("indexNowStatus", 0)
        update_agent_status(ledger, "agent5", "active", f"已发 {len(published_items)} 篇 · IndexNow {inow}")
        try:
            drafts = generate_syndication_drafts(published_items)
            if drafts and not dry_run:
                ledger["syndicationDrafts"] = (drafts + (ledger.get("syndicationDrafts") or []))[:12]
        except Exception as de:
            log(f"Post-publish syndication drafts warning: {de}")

    try:
        evaluate_roi(ledger, radar)
    except Exception as re_err:
        log(f"Post-publish ROI evaluation warning: {re_err}")

    if not dry_run:
        save_ledger(ledger)
        try:
            payload = {
                "seo": radar.get("seo") or {},
                "keywordRadar": radar.get("keywordRadar") or {},
                "indexHealth": radar.get("indexHealth") or {},
                "agentOps": build_agent_ops_payload(ledger),
            }
            if radar.get("sites"):
                payload["sites"] = radar["sites"]
            if radar.get("aiSov") is not None:
                payload["aiSov"] = radar["aiSov"]
            ok, msg = push_growth_hub(payload)
            log(f"Cycle complete & pushed to dashboard: ok={ok} {msg}")
        except Exception as pe:
            log(f"Post-publish dashboard push warning (articles already published & saved): {pe}")
    else:
        log(f"DRY-RUN COMPLETE: {json.dumps(published_items, ensure_ascii=False)}")


def _load_completed_slots(day: str) -> Set[str]:
    ledger = load_ledger()
    raw = ledger.get("completedSlots")
    if not isinstance(raw, list):
        return set()
    return {str(s) for s in raw if isinstance(s, str) and s.startswith(day + ":")}


def _mark_slot_completed(day: str, key: str) -> None:
    ledger = load_ledger()
    cur = [str(s) for s in (ledger.get("completedSlots") or []) if isinstance(s, str) and s.startswith(day + ":")]
    if key not in cur:
        cur.append(key)
    ledger["completedSlots"] = cur
    save_ledger(ledger)


def run_daemon() -> None:
    log("AiLGNS 6-Agent Growth OS daemon started (Option A · 3-site collaborative mode)")
    radar_slots = [s.strip() for s in os.environ.get("GROWTH_RADAR_BJ", "08:00,20:00").split(",") if s.strip()]
    pub_slots = [s.strip() for s in os.environ.get("GROWTH_PUBLISH_BJ", "08:30,14:30,20:30").split(",") if s.strip()]
    max_per_slot = int(os.environ.get("GROWTH_MAX_TASKS_PER_SLOT", "1"))
    last_sync_ts = 0.0
    last_tg_try_ts = 0.0

    # On startup, mark already-past publish slots for today as skipped so restarts never burst-publish;
    # run one fresh radar sync to populate live dashboard telemetry immediately.
    boot_now = bj_now()
    boot_day = boot_now.strftime("%Y-%m-%d")
    boot_hhmm = boot_now.strftime("%H:%M")
    completed = _load_completed_slots(boot_day)
    for slot in pub_slots:
        key = f"{boot_day}:pub:{slot}"
        if boot_hhmm > slot and key not in completed:
            _mark_slot_completed(boot_day, key)
            completed.add(key)

    try:
        run_radar_and_push(run_sov=True)
        last_sync_ts = time.time()
        for slot in radar_slots:
            key = f"{boot_day}:radar:{slot}"
            if boot_hhmm >= slot and key not in completed:
                _mark_slot_completed(boot_day, key)
                completed.add(key)
    except Exception as e:
        log(f"Initial startup radar error: {e}")

    while True:
        now = bj_now()
        day = now.strftime("%Y-%m-%d")
        hhmm = now.strftime("%H:%M")

        # 1) Every 30 minutes: isolated fast satellite telemetry sync (never starves radar/publish)
        if time.time() - last_sync_ts >= 1800:
            try:
                run_telemetry_sync()
                last_sync_ts = time.time()
            except Exception as e:
                log(f"Telemetry sync error: {e}")

        # 2) Scheduled Radar + AI SOV sweeps (strict at-most-once slot persistence BEFORE execution)
        try:
            completed = _load_completed_slots(day)
            for slot in radar_slots:
                key = f"{day}:radar:{slot}"
                if hhmm >= slot and key not in completed:
                    _mark_slot_completed(day, key)
                    completed.add(key)
                    try:
                        run_radar_and_push(run_sov=True)
                        last_sync_ts = time.time()
                    except Exception as e:
                        log(f"Radar slot {key} error (slot marked at-most-once): {e}")
        except Exception as e:
            log(f"Radar scheduler ledger error (fail-closed): {e}")

        # 3) Scheduled 6-Agent collaborative publish/rewrite slots (strict at-most-once slot persistence BEFORE execution)
        try:
            completed = _load_completed_slots(day)
            for slot in pub_slots:
                key = f"{day}:pub:{slot}"
                if hhmm >= slot and key not in completed:
                    _mark_slot_completed(day, key)
                    completed.add(key)
                    try:
                        run_publish_cycle(dry_run=False, max_tasks=max_per_slot, run_sov=False)
                        last_sync_ts = time.time()
                    except Exception as e:
                        log(f"Publish slot {key} error (slot marked at-most-once): {e}")
        except Exception as e:
            log(f"Publish scheduler ledger error (fail-closed): {e}")

        # 4) Daily Autonomous AI+Crypto Micro-Product Lab slot (11:00 BJ, alternating anubispulse / lgnswiki)
        try:
            lab_slot = os.environ.get("GROWTH_LAB_BJ", "11:00").strip()
            if lab_slot:
                completed = _load_completed_slots(day)
                lkey = f"{day}:lab:{lab_slot}"
                if hhmm >= lab_slot and lkey not in completed:
                    _mark_slot_completed(day, lkey)
                    completed.add(lkey)
                    try:
                        from agent_product_lab import autonomous_build_one_product, build_and_push_ailab_report
                        target_site = "anubispulse" if (int(day.split("-")[-1]) % 2 == 0) else "lgnswiki"
                        res = autonomous_build_one_product(target_site, dry_run=False)
                        log(f"AI Product Lab ({target_site}): {res}")
                        ok_l, msg_l = build_and_push_ailab_report()
                        log(f"AI Lab dashboard push: ok={ok_l} {msg_l}")
                    except Exception as le:
                        log(f"AI Product Lab slot {lkey} error (slot marked at-most-once): {le}")
        except Exception as e:
            log(f"AI Lab scheduler error: {e}")

        # 5) Daily All-Backend Ops Digest to Telegram Ops Group (09:05 BJ once/day; 30-min backoff, max 6 retries/day)
        try:
            tg_slot = os.environ.get("TG_DIGEST_BJ", "09:05").strip()
            if tg_slot and hhmm >= tg_slot and (time.time() - last_tg_try_ts >= 1800):
                completed = _load_completed_slots(day)
                tg_done_key = f"{day}:tg_digest:done"
                if tg_done_key not in completed:
                    attempt_keys = [k for k in completed if k.startswith(f"{day}:tg_digest:try:")]
                    if len(attempt_keys) < 6:
                        last_tg_try_ts = time.time()
                        try_key = f"{day}:tg_digest:try:{len(attempt_keys) + 1}"
                        _mark_slot_completed(day, try_key)
                        completed.add(try_key)
                        try:
                            from agent_tg_digest import run_daily_ops_digest
                            ok_tg, msg_tg = run_daily_ops_digest(dry_run=False, force=False)
                            log(f"Daily Telegram Ops Digest: ok={ok_tg} {msg_tg}")
                            if ok_tg:
                                _mark_slot_completed(day, tg_done_key)
                                completed.add(tg_done_key)
                        except Exception as tge:
                            log(f"Daily Telegram Ops Digest attempt error: {tge}")
        except Exception as e:
            log(f"Daily Telegram Digest scheduler error: {e}")

        time.sleep(30)


def main() -> None:
    ap = argparse.ArgumentParser(description="AiLGNS 6-Agent SEO+GEO Growth OS")
    ap.add_argument("--sync-only", action="store_true", help="Sync satellite telemetry to dashboard")
    ap.add_argument("--radar-only", action="store_true", help="Run Agent 1 Radar + SOV + Agent 6 push")
    ap.add_argument("--no-sov", action="store_true", help="Skip live AI SOV probe during radar/once")
    ap.add_argument("--dry-run", action="store_true", help="Simulate full 6-Agent pipeline without modifying repos")
    ap.add_argument("--once", action="store_true", help="Execute one full 6-Agent publish cycle now")
    ap.add_argument("--max-tasks", type=int, default=1, help="Max tasks per publish cycle (default 1)")
    ap.add_argument("--daemon", action="store_true", help="Run 24x7 continuous scheduler")
    args = ap.parse_args()

    lock_fp = _acquire_lock()
    try:
        if args.sync_only:
            run_telemetry_sync()
        elif args.radar_only:
            run_radar_and_push(run_sov=not args.no_sov)
        elif args.dry_run:
            run_publish_cycle(dry_run=True, max_tasks=args.max_tasks, run_sov=not args.no_sov)
        elif args.once:
            run_publish_cycle(dry_run=False, max_tasks=args.max_tasks, run_sov=not args.no_sov)
        elif args.daemon:
            run_daemon()
        else:
            ap.print_help()
    finally:
        lock_fp.close()


if __name__ == "__main__":
    main()
