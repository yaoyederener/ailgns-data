#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
🚀 AiLGNS 全自动 24/7 AI 小游戏工厂总控（Agent 1~5 全流程无人值守）
功能：
  1. 定时调度（默认北京时间 10:00 和 20:00，每天上线 1～2 款，受 GF_MAX_GAMES_PER_DAY 硬上限保护）；
  2. git pull --rebase 同步主分支 → Agent 1 全球热榜选品 → Agent 2 写游戏 + Agent 3 无头 Chrome 真机审核与返修（最多 3 轮）；
  3. 自动生成 4 语 GEO/SEO 静态页 + 封面 + play/sitemap.xml + 同步主站 llms.txt & sitemap.xml；
  4. 推送 main → 等 70s Cloudflare Pages 部署 → 实测线上 https://ailgns.dev/play/<slug>/（4 语 + 0 报错）；
  5. 若线上复检不过，自动单款回滚；通过后自动调用 IndexNow 推送给 Bing/Naver/Yandex 加速收录！

用法：
  python3 tools/arcade-factory/factory.py --once [--dry-run] [--slug hexa-sort-neon]
  python3 tools/arcade-factory/factory.py --daemon
"""
import argparse
import datetime
import json
import os
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

from coder import develop_and_verify
from gen_pages import LANGS, ORIGIN, build_all, game_path, hub_path
from scout import pick_next_gdd

ROOT = Path(__file__).resolve().parents[2]
PLAY = ROOT / "play"
STATE_DIR = Path(os.environ.get("GF_STATE_DIR", "/data/game-factory"))
INDEXNOW_KEY = "ailgns-indexnow-8f3c9b2e1a4d7065"


def bj_now():
    return datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=8)))


def sh(cmd, check=True, cwd=None):
    print("$", " ".join(cmd), flush=True)
    r = subprocess.run(cmd, cwd=str(cwd or ROOT), text=True, capture_output=True)
    if r.stdout:
        print(r.stdout[-1200:], flush=True)
    if r.stderr:
        print(r.stderr[-800:], flush=True)
    if check and r.returncode != 0:
        raise RuntimeError(f"Command failed ({r.returncode}): {' '.join(cmd)}")
    return r


def load_state():
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    sp = STATE_DIR / "state.json"
    if sp.exists():
        return json.loads(sp.read_text(encoding="utf-8"))
    return {"by_day": {}, "history": []}


def save_state(st):
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    (STATE_DIR / "state.json").write_text(json.dumps(st, ensure_ascii=False, indent=2), encoding="utf-8")


def sync_site_seo():
    """重建主站 llms.txt 与 sitemap.xml，保持与 tools/build.py 完全一致"""
    sh([sys.executable, "tools/build_guides.py"])


def ping_indexnow(slug: str):
    urls = [ORIGIN + hub_path(l) for l in LANGS] + [ORIGIN + game_path(l, slug) for l in LANGS]
    payload = json.dumps({
        "host": "ailgns.dev",
        "key": INDEXNOW_KEY,
        "keyLocation": f"{ORIGIN}/{INDEXNOW_KEY}.txt",
        "urlList": urls,
    }).encode("utf-8")
    try:
        req = urllib.request.Request(
            "https://api.indexnow.org/indexnow",
            data=payload,
            headers={"Content-Type": "application/json; charset=utf-8"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=15) as r:
            print(f"[indexnow] submitted {len(urls)} URLs -> HTTP {r.status}", flush=True)
    except Exception as e:
        print(f"[indexnow] warn: {e}", flush=True)


def verify_live(slug: str) -> list:
    from playwright.sync_api import sync_playwright

    errs = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True)
        for l in LANGS:
            url = ORIGIN + game_path(l, slug)
            ctx = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
            page = ctx.new_page()
            perr = []
            page.on("pageerror", lambda e: perr.append(str(e)[:160]))
            try:
                r = page.goto(url, wait_until="domcontentloaded", timeout=25000)
                page.wait_for_timeout(1800)
                if not r or r.status != 200:
                    errs.append(f"{url} HTTP {r.status if r else 'none'}")
                if perr:
                    errs.append(f"{url} pageerror: {perr}")
            except Exception as e:
                errs.append(f"{url} exception: {e}")
            ctx.close()
        browser.close()
    return errs


def rollback_slug(slug: str, reason: str):
    print(f"[rollback] Rolling back {slug}: {reason}", flush=True)
    cat_path = PLAY / "catalog.json"
    cat = json.loads(cat_path.read_text(encoding="utf-8"))
    for g in cat.get("games") or []:
        if g["slug"] == slug:
            g["status"] = "rolled_back"
            g["rollbackReason"] = reason[:200]
    cat_path.write_text(json.dumps(cat, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    build_all()
    sync_site_seo()
    sh(["git", "add", "play/", "llms.txt", "sitemap.xml"])
    sh(["git", "commit", "-m", f"revert(arcade): 自动回滚异常游戏 {slug}"], check=False)
    sh(["git", "push", "origin", "main"], check=False)


def run_one(dry_run: bool = False, forced_slug: str = ""):
    api_key = os.environ.get("GF_API_KEY") or os.environ.get("DEEPSEEK_API_KEY")
    if not api_key:
        raise RuntimeError("Missing DEEPSEEK_API_KEY / GF_API_KEY")
    base_url = os.environ.get("GF_API_BASE", "https://api.deepseek.com")
    model = os.environ.get("GF_MODEL", "deepseek-chat")

    day = bj_now().strftime("%Y-%m-%d")
    max_per_day = int(os.environ.get("GF_MAX_GAMES_PER_DAY", "2"))
    st = load_state()
    today_cnt = int(st["by_day"].get(day, 0))
    if not dry_run and not forced_slug and today_cnt >= max_per_day:
        print(f"[factory] {day} 已达今日上线上限 ({today_cnt}/{max_per_day})，跳过。", flush=True)
        return False

    if not dry_run:
        sh(["git", "pull", "--rebase", "origin", "main"], check=False)

    gdd = pick_next_gdd(api_key, base_url, model, forced_slug=forced_slug)
    gdd["date"] = day
    slug = gdd["slug"]
    print(f"[scout] 选中爆款：{slug} ({gdd['title'].get('zh')} / {gdd['title'].get('en')})", flush=True)

    ok, errs = develop_and_verify(api_key, base_url, model, gdd, max_rounds=3)
    if not ok:
        print(f"[factory] ⚠️ {slug} 连续 3 轮未通过严苛 QA，已放弃上线: {errs}", flush=True)
        st["history"].append({"day": day, "slug": slug, "ok": False, "errs": errs[:5]})
        save_state(st)
        return False

    sync_site_seo()
    if dry_run:
        print(f"[factory] DRY-RUN 完成：{slug} 本地四语页 + 封面 + QA 100% 通过（未推送）。", flush=True)
        return True

    # 提交并推送（仅动白名单路径 play/ + llms.txt + sitemap.xml）
    sh(["git", "add", "play/", "llms.txt", "sitemap.xml"])
    title_zh = gdd["title"].get("zh", slug)
    sh(["git", "commit", "-m", f"feat(arcade): AI 自动研发上线《{title_zh}》({slug}) · 四语 GEO + 三币道具"])
    sh(["git", "pull", "--rebase", "origin", "main"])
    sh(["git", "push", "origin", "main"])

    # 等待 Cloudflare Pages 部署（70 秒）后真机线上复检
    print("[factory] 已推送 main，等待 70 秒 Cloudflare Pages 部署后执行线上复检...", flush=True)
    time.sleep(70)
    live_errs = verify_live(slug)
    if live_errs:
        rollback_slug(slug, "; ".join(live_errs))
        st["history"].append({"day": day, "slug": slug, "ok": False, "errs": live_errs})
        save_state(st)
        return False

    ping_indexnow(slug)
    st["by_day"][day] = today_cnt + 1
    st["history"].append({"day": day, "slug": slug, "title": title_zh, "ok": True})
    save_state(st)
    print(f"[factory] 🎉 线上复检 100% 通过！《{title_zh}》已在四语全线正式上线并推送 IndexNow。", flush=True)
    return True


def daemon_loop():
    slots = [s.strip() for s in os.environ.get("GF_SCHEDULE_BJ", "10:00,20:00").split(",") if s.strip()]
    fired = set()
    print(f"[factory] 24/7 守护启动 | 北京时间排期={slots} | 每日上限={os.environ.get('GF_MAX_GAMES_PER_DAY', '2')}", flush=True)
    while True:
        now = bj_now()
        hhmm = now.strftime("%H:%M")
        day = now.strftime("%Y-%m-%d")
        for s in slots:
            key = f"{day}@{s}"
            if hhmm == s and key not in fired:
                fired.add(key)
                try:
                    run_one(dry_run=False)
                except Exception as e:
                    print(f"[factory] ERROR in slot {key}: {e}", flush=True)
        if len(fired) > 40:
            fired = {k for k in fired if k.startswith(day)}
        time.sleep(30)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--once", action="store_true")
    ap.add_argument("--daemon", action="store_true")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--slug", default="")
    args = ap.parse_args()
    if args.daemon:
        daemon_loop()
    else:
        ok = run_one(dry_run=args.dry_run, forced_slug=args.slug)
        sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
