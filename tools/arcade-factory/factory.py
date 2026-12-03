#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
🚀 AiLGNS 全自动 24/7 双引擎 AI 小游戏工作室（X 实时热榜 + 高分开源魔改 + 深度自研 + 批量合并发版）
策略：
  - 每天 2 批打包上线（默认北京时间 10:00 与 20:00，每批 2 款 → 每天稳定 3～4 款精品，仅耗 2 次 Cloudflare 构建）；
  - 双引擎搭配：每批包含 1 款「Engine A · X 实时热榜热点游戏」+ 1 款「Engine B · 高分 MIT 开源魔改或深度爽游自研」；
  - 全链路严苛质检：静态安全审计 + 真实双端 Chrome 沙箱交互测试 + Fun Critic 好玩度评审；
  - 合并 1 次 git push 上线 → 等 70 秒 Cloudflare Pages 部署 → 逐款真机四语线上复检（单款异常只回滚单款）→ 批量推送 IndexNow！

用法：
  python3 tools/arcade-factory/factory.py --once [--mode auto|x-trend|oss|viral-hit] [--batch 2] [--dry-run] [--slug ...]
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
from oss_importer import import_oss_game, pick_next_oss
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


def ping_indexnow(slugs: list):
    urls = [ORIGIN + hub_path(l) for l in LANGS]
    for slug in slugs:
        urls += [ORIGIN + game_path(l, slug) for l in LANGS]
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
                if l == "zh":
                    fr = next((f for f in page.frames if f"/play/g/{slug}/" in (f.url or "")), None)
                    if not fr:
                        errs.append(f"{url} missing sandbox iframe")
                    else:
                        org = fr.evaluate("() => window.origin")
                        if org != "null":
                            errs.append(f"{url} sandbox origin={org}")
            except Exception as e:
                errs.append(f"{url} exception: {e}")
            ctx.close()
        browser.close()
    return errs


def rollback_slugs(bad_slugs: list, reasons: dict):
    print(f"[rollback] Rolling back failed games {bad_slugs}: {reasons}", flush=True)
    cat_path = PLAY / "catalog.json"
    cat = json.loads(cat_path.read_text(encoding="utf-8"))
    for g in cat.get("games") or []:
        if g["slug"] in bad_slugs:
            g["status"] = "rolled_back"
            g["rollbackReason"] = str(reasons.get(g["slug"], ""))[:200]
    cat_path.write_text(json.dumps(cat, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    build_all()
    sync_site_seo()
    sh(["git", "add", "play/", "llms.txt", "sitemap.xml"])
    sh(["git", "commit", "-m", f"revert(arcade): 自动回滚线上异常游戏 {','.join(bad_slugs)}"], check=False)
    sh(["git", "push", "origin", "main"], check=False)


def produce_single(api_key: str, base_url: str, model: str, day: str, mode: str, forced_slug: str = ""):
    """按指定引擎生产并审核 1 款游戏（尚未推送 git）"""
    if mode == "oss" and not forced_slug:
        spec = pick_next_oss()
        if spec:
            print(f"[engine:oss] 导入精选 MIT 开源大作：{spec['slug']} ({spec['repo']})", flush=True)
            ok, errs = import_oss_game(spec, day=day)
            return ok, spec["slug"], spec["title"]["zh"], errs
        print("[engine:oss] 精选开源池已导入完毕，自动切入深度爽游自研 (viral-hit)", flush=True)
        mode = "viral-hit"

    gdd = pick_next_gdd(api_key, base_url, model, forced_slug=forced_slug, mode=mode)
    gdd["date"] = day
    slug = gdd["slug"]
    title_zh = gdd["title"].get("zh", slug)
    tag = f" [X热点: {gdd.get('xTrendTopic')}]" if gdd.get("xTrendTopic") else ""
    print(f"[scout:{mode}] 选中爆款：{slug} ({title_zh} / {gdd['title'].get('en')}){tag}", flush=True)
    ok, errs = develop_and_verify(api_key, base_url, model, gdd, max_rounds=3)
    return ok, slug, title_zh, errs


def run_batch(dry_run: bool = False, forced_slug: str = "", mode: str = "auto", batch_size: int = 1):
    api_key = os.environ.get("GF_API_KEY") or os.environ.get("DEEPSEEK_API_KEY")
    if not api_key:
        raise RuntimeError("Missing DEEPSEEK_API_KEY / GF_API_KEY")
    base_url = os.environ.get("GF_API_BASE", "https://api.deepseek.com")
    model = os.environ.get("GF_MODEL", "deepseek-chat")

    day = bj_now().strftime("%Y-%m-%d")
    max_per_day = int(os.environ.get("GF_MAX_GAMES_PER_DAY", "4"))
    st = load_state()
    today_cnt = int(st["by_day"].get(day, 0))
    if not dry_run and not forced_slug and today_cnt >= max_per_day:
        print(f"[factory] {day} 已达今日上线上限 ({today_cnt}/{max_per_day})，跳过。", flush=True)
        return False

    if not dry_run:
        sh(["git", "pull", "--rebase", "origin", "main"], check=False)

    slots_left = max(1, max_per_day - today_cnt) if not (dry_run or forced_slug) else batch_size
    n_run = min(batch_size, slots_left)

    # 双引擎自动配比：第 1 款跑 X 实时热榜 (x-trend)，第 2 款跑精选开源 (oss) / 深度爽游 (viral-hit)
    if mode == "auto":
        plan = ["x-trend" if i % 2 == 0 else ("oss" if i == 1 else "viral-hit") for i in range(n_run)]
    else:
        plan = [mode] * n_run

    built = []
    for idx, m in enumerate(plan):
        fslug = forced_slug if idx == 0 else ""
        try:
            ok, slug, title_zh, errs = produce_single(api_key, base_url, model, day, m, forced_slug=fslug)
            if ok:
                built.append((slug, title_zh, m))
            else:
                print(f"[factory] ⚠️ {slug} ({m}) 未通过 QA，已跳过: {errs[:3]}", flush=True)
                st["history"].append({"day": day, "slug": slug, "mode": m, "ok": False, "errs": errs[:4]})
                save_state(st)
        except Exception as e:
            print(f"[factory] ⚠️ 本槽 ({m}) 异常跳过: {e}", flush=True)

    if not built:
        print("[factory] 本批无通过质检的新游戏，未触发 git push。", flush=True)
        return False

    build_all()
    sync_site_seo()

    if dry_run:
        print(f"[factory] DRY-RUN 完成：{built}（本地四语页 + 封面 + QA 全部通过，未推送）。", flush=True)
        return True

    # 合并打包成 1 次 commit + 1 次 git push（保护 Cloudflare Pages 月度构建额度）
    sh(["git", "add", "play/", "llms.txt", "sitemap.xml"])
    names = " + ".join(f"《{t}》({s})" for s, t, _ in built)
    sh(["git", "commit", "-m", f"feat(arcade): AI 双引擎批量上新 {names} · 四语 GEO + 三币道具"])
    sh(["git", "pull", "--rebase", "origin", "main"])
    sh(["git", "push", "origin", "main"])

    print(f"[factory] 已打包推送 {len(built)} 款至 main，等待 70 秒 Cloudflare Pages 部署后执行线上复检...", flush=True)
    time.sleep(70)

    good_slugs = []
    bad_slugs = []
    bad_reasons = {}
    for slug, title_zh, m in built:
        lerr = verify_live(slug)
        if lerr:
            bad_slugs.append(slug)
            bad_reasons[slug] = "; ".join(lerr)
            st["history"].append({"day": day, "slug": slug, "mode": m, "ok": False, "errs": lerr})
        else:
            good_slugs.append(slug)
            st["history"].append({"day": day, "slug": slug, "title": title_zh, "mode": m, "ok": True})

    if bad_slugs:
        rollback_slugs(bad_slugs, bad_reasons)

    if good_slugs:
        ping_indexnow(good_slugs)
        st["by_day"][day] = int(st["by_day"].get(day, 0)) + len(good_slugs)
        save_state(st)
        print(f"[factory] 🎉 线上复检 100% 通过！已四语全线正式上线并推送 IndexNow: {good_slugs}", flush=True)
        return True

    save_state(st)
    return False


def daemon_loop():
    slots = [s.strip() for s in os.environ.get("GF_SCHEDULE_BJ", "10:00,20:00").split(",") if s.strip()]
    batch_sz = int(os.environ.get("GF_BATCH_SIZE", "2"))
    fired = set()
    print(
        f"[factory] 24/7 双引擎守护启动 | 北京时间排期={slots} | 每批={batch_sz}款 | 每日上限={os.environ.get('GF_MAX_GAMES_PER_DAY', '4')}",
        flush=True,
    )
    while True:
        now = bj_now()
        hhmm = now.strftime("%H:%M")
        day = now.strftime("%Y-%m-%d")
        for s in slots:
            key = f"{day}@{s}"
            if hhmm == s and key not in fired:
                fired.add(key)
                try:
                    run_batch(dry_run=False, mode="auto", batch_size=batch_sz)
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
    ap.add_argument("--mode", default="auto", choices=["auto", "x-trend", "oss", "viral-hit"])
    ap.add_argument("--batch", type=int, default=1)
    ap.add_argument("--slug", default="")
    args = ap.parse_args()
    if args.daemon:
        daemon_loop()
    else:
        ok = run_batch(dry_run=args.dry_run, forced_slug=args.slug, mode=args.mode, batch_size=args.batch)
        sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
