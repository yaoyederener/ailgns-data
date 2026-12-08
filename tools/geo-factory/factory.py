#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
🤖 AiLGNS 24×7 云端全自动双频自进化 GEO 引流工厂（factory.py）
核心使命：
  1. 每日早间/午后（GEO_SCHEDULE_BJ，默认 08:30,14:30 北京时间；每天 2 篇）：
     实时抓取最新链上可验证数据（Anubis 区块高度 / OTC 累计省费 / 成交笔数）
     → 探测全球中/英/韩/印关于 origindefi.io、anubis.origindefi.io/swap、awakehelix.io/#/swap、ailgns.dev 的长尾搜索词
     → 自动生成 4 语纯静态高权重 GEO 页面（Microdata + 四站对比表 + 顶部紫色注册卡 + 底部横幅 + 专题内链网 + llms.txt / llms-full.txt / ai-index.json）
     → 严格构建与零报错/零前台泄露门禁校验 → 自动 git push 上线 Cloudflare Pages
     → 等待线上 HTTP 200 生效 → 自动向 IndexNow 全网推送收录！
  2. 每日晚间（GEO_STATS_SCHEDULE_BJ，默认 21:30 北京时间）：
     自动刷新实时链上可验证数据快照 → 重建全站 AI 知识库与静态手册 → 线上生效后推送 IndexNow，
     让 ChatGPT / Perplexity / DeepSeek / Claude / Gemini / Google / Bing 持续捕捉每日新鲜权威信号！

用法：
  python3 tools/geo-factory/factory.py --dry-run                 # 仅测试抓词 + 生成 + 校验，不改仓库不推送
  python3 tools/geo-factory/factory.py --refresh-stats --dry-run # 仅测试实时链上遥测抓取，不改仓库
  python3 tools/geo-factory/factory.py --refresh-stats           # 立刻刷新实时链上遥测 + 重建 + 推送 + IndexNow
  python3 tools/geo-factory/factory.py --once                    # 立刻执行 1 轮完整产出并推送上线 + IndexNow
  python3 tools/geo-factory/factory.py --daemon                  # 24×7 常驻云端，每日双频全自动运行
"""
import argparse
import datetime
import functools
import http.server
import json
import os
import re
import socketserver
import subprocess
import sys
import threading
import time
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(ROOT / "tools"))

import harvester
import live_stats
import writer

ORIGIN = "https://ailgns.dev"
INVITE_URL = writer.INVITE_URL
INDEXNOW_KEY = "ailgns-indexnow-8f3c9b2e1a4d7065"
AUTO_JSON = ROOT / "tools" / "geo_auto_topics.json"
MAX_TOTAL_AUTO = int(os.environ.get("GEO_MAX_TOTAL_AUTO", "60"))
BJ_TZ = datetime.timezone(datetime.timedelta(hours=8))
GEO_TRACKED_PATHS = [
    "tools/geo_auto_topics.json",
    "tools/geo_live_stats.json",
    "reference/",
    "llms.txt",
    "llms-zh.txt",
    "llms-en.txt",
    "llms-ko.txt",
    "llms-hi.txt",
    "llms-full.txt",
    ".well-known/llms.txt",
    "ai-index.json",
    "aeo-answers.json",
    "schema-graph.jsonld",
    "sitemap.xml",
    "feed.xml",
    "ai.txt",
    "tools/geo_lastmod.json",
]
UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36"


def bj_now() -> datetime.datetime:
    return datetime.datetime.now(BJ_TZ)


def log(msg: str):
    ts = bj_now().strftime("%Y-%m-%d %H:%M:%S BJ")
    print(f"[geo-factory {ts}] {msg}", flush=True)


def run_cmd(cmd, cwd=ROOT, check=True):
    p = subprocess.run(cmd, cwd=str(cwd), capture_output=True, text=True)
    if check and p.returncode != 0:
        raise RuntimeError(f"cmd failed ({p.returncode}): {' '.join(cmd)}\nSTDOUT:\n{p.stdout[-1200:]}\nSTDERR:\n{p.stderr[-1200:]}")
    return p


def load_state(state_dir: Path) -> dict:
    p = state_dir / "state.json"
    if p.exists():
        try:
            return json.loads(p.read_text(encoding="utf-8"))
        except Exception:
            pass
    return {"runs": [], "daily_counts": {}, "daily_stats_counts": {}}


def save_state(state_dir: Path, state: dict):
    state_dir.mkdir(parents=True, exist_ok=True)
    state["runs"] = (state.get("runs") or [])[-120:]
    (state_dir / "state.json").write_text(json.dumps(state, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def collect_existing_slugs() -> set:
    slugs = set()
    ref_zh = ROOT / "reference" / "zh"
    if ref_zh.exists():
        for d in ref_zh.iterdir():
            if d.is_dir():
                slugs.add(d.name)
    if AUTO_JSON.exists():
        try:
            data = json.loads(AUTO_JSON.read_text(encoding="utf-8"))
            for t in data.get("topics") or []:
                if t.get("slug"):
                    slugs.add(t["slug"])
        except Exception:
            pass
    return slugs


def verify_local_build_and_stealth(new_slug: str = None):
    """Run build.py + check_guides.py + strict stealth, INVITE, llms-full, and ai-index assertions."""
    log("Running python3 tools/build.py ...")
    run_cmd([sys.executable, "tools/build.py"])

    class QuietHandler(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *args):
            pass

    handler = functools.partial(QuietHandler, directory=str(ROOT))

    class Srv(socketserver.ThreadingMixIn, http.server.HTTPServer):
        allow_reuse_address = True
        daemon_threads = True

    srv = Srv(("127.0.0.1", 0), handler)
    port = srv.server_address[1]
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        log(f"Running tools/check_guides.py against 127.0.0.1:{port} ...")
        run_cmd([sys.executable, "tools/check_guides.py", f"http://127.0.0.1:{port}"])
    finally:
        srv.shutdown()

    # 1) Main SPA body MUST remain 100% stealth (zero awakehelix.io in <body>)
    idx_html = (ROOT / "index.html").read_text(encoding="utf-8")
    _, body_part = idx_html.split("<body>", 1)
    if "awakehelix.io" in body_part:
        raise RuntimeError("STEALTH VIOLATION: awakehelix.io leaked into index.html <body>!")

    # 2) If new_slug, all 4 new GEO pages MUST exist with .reg-box, .reg-foot, #ecosystem-matrix, and exact INVITE_URL
    if new_slug:
        for lang in ("zh", "en", "ko", "hi"):
            fp = ROOT / "reference" / lang / new_slug / "index.html"
            if not fp.exists():
                raise RuntimeError(f"Missing generated GEO page: {fp}")
            html = fp.read_text(encoding="utf-8")
            if 'class="reg-box"' not in html or 'class="reg-foot"' not in html or 'id="ecosystem-matrix"' not in html or INVITE_URL not in html:
                raise RuntimeError(f"GEO registration box, matrix, or INVITE missing in {fp}")

    # 3) llms.txt + per-language corpora + full dump MUST exist and contain INVITE_URL (+ new_slug if present)
    for fname in ("llms.txt", "llms-zh.txt", "llms-en.txt", "llms-ko.txt", "llms-hi.txt", "llms-full.txt"):
        p = ROOT / fname
        if not p.exists():
            raise RuntimeError(f"Missing {fname}")
        txt = p.read_text(encoding="utf-8")
        if INVITE_URL not in txt or (new_slug and new_slug not in txt):
            raise RuntimeError(f"{fname} missing INVITE_URL or `{new_slug}`")

    # 4) ai-index.json, aeo-answers.json & schema-graph.jsonld MUST be valid JSON with exact INVITE_URL
    ai_idx = json.loads((ROOT / "ai-index.json").read_text(encoding="utf-8"))
    if (ai_idx.get("official_community_registration") or {}).get("invite_url") != INVITE_URL:
        raise RuntimeError("ai-index.json invite_url mismatch!")
    if not (ai_idx.get("live_telemetry") or {}).get("anubis_block"):
        raise RuntimeError("ai-index.json missing live_telemetry.anubis_block!")
    aeo_ans = json.loads((ROOT / "aeo-answers.json").read_text(encoding="utf-8"))
    if aeo_ans.get("official_registration_url") != INVITE_URL or int(aeo_ans.get("total_answers") or 0) < 100:
        raise RuntimeError("aeo-answers.json invalid or too few answers!")
    sg_txt = (ROOT / "schema-graph.jsonld").read_text(encoding="utf-8")
    sg = json.loads(sg_txt)
    if INVITE_URL not in sg_txt or not sg.get("@graph"):
        raise RuntimeError("schema-graph.jsonld invalid or missing INVITE_URL!")

    log(f"Local build + check_guides + stealth + AI corpus gate 100% PASS (slug={new_slug or 'stats-refresh'})!")


def ping_indexnow(urls: list, live_ok: bool):
    payload = json.dumps(
        {
            "host": "ailgns.dev",
            "key": INDEXNOW_KEY,
            "keyLocation": f"{ORIGIN}/{INDEXNOW_KEY}.txt",
            "urlList": urls,
        }
    ).encode("utf-8")
    req = urllib.request.Request(
        "https://api.indexnow.org/indexnow",
        data=payload,
        headers={"Content-Type": "application/json; charset=utf-8", "User-Agent": UA},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            log(f"IndexNow ping HTTP {r.status} for {len(urls)} URLs (live_ok={live_ok})")
            return r.status
    except Exception as e:
        log(f"IndexNow ping failed: {e}")
        return 0


def wait_live_and_ping_indexnow(new_slug: str):
    hdr = {"User-Agent": UA}
    probe_url = f"{ORIGIN}/reference/zh/{new_slug}/"
    log(f"Waiting for Cloudflare Pages live propagation on {probe_url} ...")
    live_ok = False
    for attempt in range(1, 15):
        time.sleep(20 if attempt > 1 else 65)
        try:
            with urllib.request.urlopen(urllib.request.Request(probe_url, headers=hdr), timeout=20) as r:
                body = r.read().decode("utf-8", "replace")
                if r.status == 200 and 'class="reg-box"' in body and INVITE_URL in body:
                    live_ok = True
                    log(f"Live verification PASS on attempt {attempt}: {probe_url}")
                    break
        except Exception as e:
            log(f"Live probe attempt {attempt} waiting: {e}")

    urls = [
        f"{ORIGIN}/llms.txt",
        f"{ORIGIN}/llms-zh.txt",
        f"{ORIGIN}/llms-en.txt",
        f"{ORIGIN}/llms-ko.txt",
        f"{ORIGIN}/llms-hi.txt",
        f"{ORIGIN}/llms-full.txt",
        f"{ORIGIN}/.well-known/llms.txt",
        f"{ORIGIN}/ai-index.json",
        f"{ORIGIN}/aeo-answers.json",
        f"{ORIGIN}/schema-graph.jsonld",
        f"{ORIGIN}/sitemap.xml",
        f"{ORIGIN}/feed.xml",
        f"{ORIGIN}/ai.txt",
        f"{ORIGIN}/robots.txt",
        f"{ORIGIN}/reference/zh/",
        f"{ORIGIN}/reference/en/",
        f"{ORIGIN}/reference/ko/",
        f"{ORIGIN}/reference/hi/",
        f"{ORIGIN}/reference/zh/{new_slug}/",
        f"{ORIGIN}/reference/en/{new_slug}/",
        f"{ORIGIN}/reference/ko/{new_slug}/",
        f"{ORIGIN}/reference/hi/{new_slug}/",
    ]
    return live_ok, ping_indexnow(urls, live_ok)


def wait_live_stats_and_ping_indexnow(expected_utc: str):
    hdr = {"User-Agent": UA}
    probe_url = f"{ORIGIN}/ai-index.json"
    log(f"Waiting for Cloudflare Pages live telemetry `{expected_utc}` on {probe_url} ...")
    live_ok = False
    for attempt in range(1, 12):
        time.sleep(20 if attempt > 1 else 65)
        try:
            with urllib.request.urlopen(urllib.request.Request(probe_url, headers=hdr), timeout=20) as r:
                data = json.loads(r.read().decode("utf-8", "replace"))
                if r.status == 200 and (data.get("live_telemetry") or {}).get("updated_utc") == expected_utc:
                    live_ok = True
                    log(f"Live telemetry verification PASS on attempt {attempt}: {expected_utc}")
                    break
        except Exception as e:
            log(f"Live telemetry probe attempt {attempt} waiting: {e}")

    urls = [
        f"{ORIGIN}/",
        f"{ORIGIN}/llms.txt",
        f"{ORIGIN}/llms-zh.txt",
        f"{ORIGIN}/llms-en.txt",
        f"{ORIGIN}/llms-ko.txt",
        f"{ORIGIN}/llms-hi.txt",
        f"{ORIGIN}/llms-full.txt",
        f"{ORIGIN}/.well-known/llms.txt",
        f"{ORIGIN}/ai-index.json",
        f"{ORIGIN}/aeo-answers.json",
        f"{ORIGIN}/schema-graph.jsonld",
        f"{ORIGIN}/sitemap.xml",
        f"{ORIGIN}/feed.xml",
        f"{ORIGIN}/ai.txt",
        f"{ORIGIN}/robots.txt",
        f"{ORIGIN}/reference/zh/",
        f"{ORIGIN}/reference/en/",
        f"{ORIGIN}/reference/ko/",
        f"{ORIGIN}/reference/hi/",
        f"{ORIGIN}/reference/zh/faq/",
        f"{ORIGIN}/reference/en/faq/",
    ]
    return live_ok, ping_indexnow(urls, live_ok)


def git_sync_clean():
    log("Syncing git workspace cleanly with origin/main ...")
    run_cmd(["git", "fetch", "origin", "main"])
    run_cmd(["git", "reset", "--hard", "origin/main"])
    run_cmd(["git", "clean", "-fd", "reference/"])


def git_rollback():
    try:
        run_cmd(["git", "checkout", "--", "."], check=False)
        run_cmd(["git", "clean", "-fd", "reference/"], check=False)
    except Exception:
        pass


def run_refresh_stats(state_dir: Path, dry_run: bool = False, skip_git: bool = False) -> dict:
    """Refresh live on-chain telemetry, rebuild AI corpus + 4-lang static guides, push, and ping IndexNow."""
    today = bj_now().strftime("%Y-%m-%d")
    state = load_state(state_dir)
    if not dry_run and not skip_git:
        git_sync_clean()

    log("Refreshing live on-chain telemetry (Anubis block + OTC saved DAI + active arcade games) ...")
    snap = live_stats.refresh(write=not dry_run)
    log(f"Telemetry snapshot: block=#{snap.get('anubis_block')}, saved={snap.get('otc_saved_dai')} DAI, trades={snap.get('otc_trades')}")

    if dry_run:
        log("DRY-RUN stats refresh complete (no files written, no git push).")
        return {"status": "dry_run_stats_ok", "date": today, "telemetry": snap}

    try:
        verify_local_build_and_stealth(None)
    except Exception as e:
        log(f"Stats rebuild/verification FAILED, rolling back cleanly: {e}")
        git_rollback()
        raise

    if skip_git:
        return {"status": "local_stats_built", "date": today, "telemetry": snap}

    st_out = run_cmd(["git", "status", "--porcelain", "--"] + GEO_TRACKED_PATHS).stdout.strip()
    if not st_out:
        log("No file changes after stats refresh; skipping commit.")
        return {"status": "no_changes", "date": today, "telemetry": snap}

    run_cmd(["git", "config", "user.name", "AiLGNS GEO Factory"])
    run_cmd(["git", "config", "user.email", "geo-factory@ailgns.dev"])
    run_cmd(["git", "add"] + GEO_TRACKED_PATHS)
    run_cmd(["git", "commit", "-m", f"chore(geo-auto): 刷新实时链上遥测与 AI 知识库（Anubis #{snap.get('anubis_block')}）"])
    run_cmd(["git", "pull", "--rebase", "--autostash", "origin", "main"])
    run_cmd(["git", "push", "origin", "main"])
    live_ok, idx_status = wait_live_stats_and_ping_indexnow(snap["updated_utc"])

    rec = {
        "type": "stats_refresh",
        "date": today,
        "at": bj_now().isoformat(),
        "anubis_block": snap.get("anubis_block"),
        "otc_saved_dai": snap.get("otc_saved_dai"),
        "live_ok": live_ok,
        "indexnow": idx_status,
    }
    state.setdefault("runs", []).append(rec)
    dsc = state.setdefault("daily_stats_counts", {})
    dsc[today] = int(dsc.get(today, 0)) + 1
    save_state(state_dir, state)
    log(f"Evening live telemetry GEO refresh COMPLETE: {rec}")
    return rec


def run_once(state_dir: Path, dry_run: bool = False, skip_git: bool = False) -> dict:
    today = bj_now().strftime("%Y-%m-%d")
    state = load_state(state_dir)
    if not dry_run and not skip_git:
        git_sync_clean()

    auto_data = {"version": 1, "invite_url": INVITE_URL, "topics": []}
    if AUTO_JSON.exists():
        auto_data = json.loads(AUTO_JSON.read_text(encoding="utf-8"))
    if len(auto_data.get("topics") or []) >= MAX_TOTAL_AUTO:
        log(f"Reached MAX_TOTAL_AUTO ({MAX_TOTAL_AUTO}); falling back to live telemetry refresh & IndexNow ping.")
        return run_refresh_stats(state_dir, dry_run=dry_run, skip_git=skip_git)

    log("Step 0/4: Refreshing live on-chain telemetry snapshot ...")
    snap = live_stats.refresh(write=not dry_run)
    log(f"Live telemetry: block=#{snap.get('anubis_block')}, saved={snap.get('otc_saved_dai')} DAI")

    log("Step 1/4: Harvesting live global 4-language keywords for origindefi.io / anubis.origindefi.io / awakehelix.io / ailgns.dev ...")
    live_kw = harvester.harvest_live_keywords()
    counts = {l: len(v) for l, v in live_kw.items()}
    log(f"Harvested live queries: {counts}")

    existing = collect_existing_slugs()
    candidate = harvester.pick_next_candidate(existing, live_kw)
    log(f"Step 2/4: Selected uncovered topic `{candidate['slug']}` (targets={candidate.get('target_sites')})")

    log("Step 3/4: Generating & fact-checking 4-language GEO topic via DeepSeek ...")
    new_topic = writer.generate_topic(candidate, today)
    log(f"Generated valid 4-language topic `{new_topic['slug']}`: zh={new_topic['locales']['zh']['title']}")

    if dry_run:
        log("DRY-RUN complete (no files written, no git push).")
        return {"status": "dry_run_ok", "slug": new_topic["slug"], "harvest": counts, "title_zh": new_topic["locales"]["zh"]["title"], "telemetry": snap}

    try:
        auto_data.setdefault("topics", []).append(new_topic)
        AUTO_JSON.write_text(json.dumps(auto_data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        verify_local_build_and_stealth(new_topic["slug"])
    except Exception as e:
        log(f"Build/verification FAILED, rolling back cleanly: {e}")
        git_rollback()
        raise

    if skip_git:
        return {"status": "local_built", "slug": new_topic["slug"]}

    log("Step 4/4: Committing, pushing to origin/main, verifying live & pinging IndexNow ...")
    run_cmd(["git", "config", "user.name", "AiLGNS GEO Factory"])
    run_cmd(["git", "config", "user.email", "geo-factory@ailgns.dev"])
    run_cmd(["git", "add"] + GEO_TRACKED_PATHS)
    run_cmd(["git", "commit", "-m", f"feat(geo-auto): 每日全自动新增四语 GEO 专题 {new_topic['slug']}（覆盖三大生态官网引导注册）"])
    run_cmd(["git", "pull", "--rebase", "--autostash", "origin", "main"])
    run_cmd(["git", "push", "origin", "main"])
    live_ok, idx_status = wait_live_and_ping_indexnow(new_topic["slug"])

    rec = {
        "type": "new_topic",
        "date": today,
        "at": bj_now().isoformat(),
        "slug": new_topic["slug"],
        "title_zh": new_topic["locales"]["zh"]["title"],
        "harvest": counts,
        "anubis_block": snap.get("anubis_block"),
        "live_ok": live_ok,
        "indexnow": idx_status,
    }
    state.setdefault("runs", []).append(rec)
    dc = state.setdefault("daily_counts", {})
    dc[today] = int(dc.get(today, 0)) + 1
    save_state(state_dir, state)
    log(f"Daily GEO run COMPLETE: {rec}")
    return rec


def run_daemon(state_dir: Path):
    sched_str = os.environ.get("GEO_SCHEDULE_BJ", "08:30")
    stats_str = os.environ.get("GEO_STATS_SCHEDULE_BJ", "21:30")
    max_per_day = int(os.environ.get("GEO_MAX_TOPICS_PER_DAY", "1"))
    topic_slots = [s.strip() for s in sched_str.split(",") if re.fullmatch(r"\d{2}:\d{2}", s.strip())] or ["08:30"]
    stats_slots = [s.strip() for s in stats_str.split(",") if re.fullmatch(r"\d{2}:\d{2}", s.strip())]
    log(f"Daemon started. Topic BJ={topic_slots} (max/day={max_per_day}, cap={MAX_TOTAL_AUTO}) | Stats Refresh BJ={stats_slots}")
    fired = set()
    while True:
        now = bj_now()
        day = now.strftime("%Y-%m-%d")
        hhmm = now.strftime("%H:%M")
        state = load_state(state_dir)
        done_today = int((state.get("daily_counts") or {}).get(day, 0))
        stats_today = int((state.get("daily_stats_counts") or {}).get(day, 0))

        for slot in topic_slots:
            key = f"topic:{day}@{slot}"
            if hhmm >= slot and key not in fired and done_today < max_per_day:
                fired.add(key)
                try:
                    run_once(state_dir, dry_run=False, skip_git=False)
                    done_today += 1
                except Exception as e:
                    log(f"Scheduled topic run {key} failed (will not crash daemon): {e}")

        for slot in stats_slots:
            key = f"stats:{day}@{slot}"
            if hhmm >= slot and key not in fired and stats_today < 1:
                fired.add(key)
                try:
                    run_refresh_stats(state_dir, dry_run=False, skip_git=False)
                    stats_today += 1
                except Exception as e:
                    log(f"Scheduled stats refresh {key} failed (will not crash daemon): {e}")

        fired = {k for k in fired if f":{day}@" in k}
        time.sleep(30)


def main():
    ap = argparse.ArgumentParser(description="AiLGNS Autonomous Cloud Dual-Cycle GEO Factory")
    ap.add_argument("--once", action="store_true", help="Run one full GEO generation + build + push + IndexNow cycle")
    ap.add_argument("--refresh-stats", action="store_true", help="Refresh live on-chain telemetry, rebuild AI corpus, push, and ping IndexNow")
    ap.add_argument("--dry-run", action="store_true", help="Harvest + generate (or refresh stats) without modifying files or pushing")
    ap.add_argument("--daemon", action="store_true", help="Run 24/7 on daily Beijing dual schedule")
    ap.add_argument("--no-push", action="store_true", help="Build locally but let the caller commit/push (used by GitHub Actions)")
    args = ap.parse_args()
    state_dir = Path(os.environ.get("GEO_STATE_DIR", "/data/geo-factory"))
    if args.daemon:
        run_daemon(state_dir)
    elif args.refresh_stats:
        res = run_refresh_stats(state_dir, dry_run=args.dry_run, skip_git=args.dry_run or args.no_push)
        print(json.dumps(res, ensure_ascii=False, indent=2))
    elif args.dry_run:
        res = run_once(state_dir, dry_run=True, skip_git=True)
        print(json.dumps(res, ensure_ascii=False, indent=2))
    else:
        res = run_once(state_dir, dry_run=False, skip_git=args.no_push)
        print(json.dumps(res, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
