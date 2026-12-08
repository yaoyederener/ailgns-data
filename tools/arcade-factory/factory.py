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
GAME_TRACKED_PATHS = [
    "play/",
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
]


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
    """重建主站 llms*.txt / ai-index / aeo-answers / schema-graph / sitemap.xml，保持与 tools/build.py 完全一致"""
    sh([sys.executable, "tools/build_guides.py"])


def git_sync_clean():
    """每次生产前把工作区干净对齐到最新 origin/main，防止历史残留脏文件阻断 rebase"""
    sh(["git", "rebase", "--abort"], check=False)
    sh(["git", "fetch", "origin", "main"])
    sh(["git", "reset", "--hard", "origin/main"])
    sh(["git", "clean", "-fd", "play/", "reference/"])


def git_cleanup_worktree():
    """异常或无产出时清理工作区，避免脏状态污染下一批次"""
    sh(["git", "rebase", "--abort"], check=False)
    sh(["git", "checkout", "--", "."], check=False)
    sh(["git", "clean", "-fd", "play/", "reference/"])


def git_stage_and_push(commit_msg: str) -> bool:
    """先仅提交 play/ 并 rebase 到最新 origin/main，再重建全套 AEO/GEO 语料并合并推送，彻底杜绝 unstaged 与语料冲突"""
    sh(["git", "config", "user.name", "AiLGNS Game Factory"])
    sh(["git", "config", "user.email", "arcade-bot@ailgns.dev"])
    sh(["git", "add", "play/"])
    if sh(["git", "diff", "--cached", "--quiet"], check=False).returncode == 0:
        return False
    sh(["git", "commit", "-m", commit_msg])
    sh(["git", "pull", "--rebase", "origin", "main"])

    # 在最新 origin/main 之上重建全站游戏页与 AEO×GEO 2.0 全部产物
    build_all()
    sync_site_seo()
    tracked = [p for p in GAME_TRACKED_PATHS if (ROOT / p).exists()]
    sh(["git", "add", "--"] + tracked)
    sh(["git", "commit", "--amend", "--no-edit"])

    r = sh(["git", "push", "origin", "main"], check=False)
    if r.returncode != 0:
        # 极低概率并发窗口：重建期间 origin/main 有新提交 → 剥离语料产物重新 rebase 后重建再推
        sh(["git", "fetch", "origin", "main"])
        seo_only = [p for p in tracked if p != "play/"]
        if seo_only:
            sh(["git", "checkout", "HEAD~1", "--"] + seo_only, check=False)
            sh(["git", "commit", "--amend", "--no-edit"], check=False)
        sh(["git", "rebase", "origin/main"])
        build_all()
        sync_site_seo()
        sh(["git", "add", "--"] + tracked)
        sh(["git", "commit", "--amend", "--no-edit"])
        sh(["git", "push", "origin", "main"])
    return True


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
    try:
        git_stage_and_push(f"revert(arcade): 自动回滚线上异常游戏 {','.join(bad_slugs)}")
    except Exception as e:
        print(f"[rollback] ERROR pushing rollback for {bad_slugs}: {e}", flush=True)
        git_cleanup_worktree()


def recent_cooldown_slugs(st: dict, today: str, fail_threshold: int = 2, cooldown_days: int = 7) -> set:
    """统计最近 N 天内连续失败 >= fail_threshold 次且未曾成功上线的题材，自动冷却跳过，防止死磕同一款失败游戏"""
    try:
        today_dt = datetime.date.fromisoformat(today)
    except Exception:
        return set()
    fail_counts = {}
    for h in st.get("history") or []:
        slug = str(h.get("slug") or "").strip()
        if not slug:
            continue
        if h.get("ok"):
            fail_counts.pop(slug, None)
            continue
        try:
            d = datetime.date.fromisoformat(str(h.get("day") or ""))
            if (today_dt - d).days <= cooldown_days:
                fail_counts[slug] = fail_counts.get(slug, 0) + 1
        except Exception:
            continue
    return {s for s, cnt in fail_counts.items() if cnt >= fail_threshold}


def verify_live_with_retry(slug: str, max_attempts: int = 6, retry_wait: int = 25) -> list:
    """轮询等待 Cloudflare Pages 部署生效后再做最终判定，避免构建耗时 >70s 时误回滚"""
    last_errs = []
    for attempt in range(1, max_attempts + 1):
        last_errs = verify_live(slug)
        if not last_errs:
            if attempt > 1:
                print(f"[verify_live] {slug} 第 {attempt} 次线上复检通过！", flush=True)
            return []
        if attempt < max_attempts:
            print(f"[verify_live] {slug} 第 {attempt}/{max_attempts} 次复检等待部署生效（{retry_wait}s 后重试）: {last_errs[:2]}", flush=True)
            time.sleep(retry_wait)
    return last_errs


def produce_single(api_key: str, base_url: str, model: str, day: str, mode: str, forced_slug: str = "", skip_slugs=None):
    """按指定引擎生产并审核 1 款游戏（尚未推送 git）"""
    if mode == "oss" and not forced_slug:
        spec = pick_next_oss()
        if spec:
            print(f"[engine:oss] 导入精选 MIT 开源大作：{spec['slug']} ({spec['repo']})", flush=True)
            ok, errs = import_oss_game(spec, day=day)
            return ok, spec["slug"], spec["title"]["zh"], errs
        print("[engine:oss] 精选开源池已导入完毕，自动切入深度爽游自研 (viral-hit)", flush=True)
        mode = "viral-hit"

    gdd = pick_next_gdd(api_key, base_url, model, forced_slug=forced_slug, mode=mode, skip_slugs=skip_slugs)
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
    max_per_day = int(os.environ.get("GF_MAX_GAMES_PER_DAY", "2"))
    st = load_state()
    today_cnt = int(st["by_day"].get(day, 0))
    if not dry_run and not forced_slug and today_cnt >= max_per_day:
        print(f"[factory] {day} 已达今日上线上限 ({today_cnt}/{max_per_day})，跳过。", flush=True)
        return False

    if not dry_run:
        git_sync_clean()

    slots_left = max(1, max_per_day - today_cnt) if not (dry_run or forced_slug) else batch_size
    n_run = min(batch_size, slots_left)

    # S 级商业精造节奏（每天 1～2 款）：优先使用顶级高付费黄金模式 + Fal.ai 3D 商业美术 + 永久云存档
    if mode == "auto":
        plan = ["s-tier" if (today_cnt + i) % 2 == 0 else "x-trend" for i in range(n_run)]
    else:
        plan = [mode] * n_run

    skip_slugs = set() if forced_slug else recent_cooldown_slugs(st, day)
    if skip_slugs:
        print(f"[factory] 自动跳过近期连续失败冷却中的题材: {sorted(skip_slugs)}", flush=True)

    max_attempts_per_slot = 1 if forced_slug else int(os.environ.get("GF_MAX_ATTEMPTS", "3"))
    built = []
    for idx, base_mode in enumerate(plan):
        fslug = forced_slug if idx == 0 else ""
        for attempt in range(1, max_attempts_per_slot + 1):
            cur_mode = base_mode if attempt < max_attempts_per_slot else ("x-trend" if base_mode == "s-tier" else base_mode)
            try:
                ok, slug, title_zh, errs = produce_single(
                    api_key, base_url, model, day, cur_mode, forced_slug=fslug, skip_slugs=skip_slugs
                )
                skip_slugs.add(slug)
                if ok:
                    built.append((slug, title_zh, cur_mode))
                    break
                print(
                    f"[factory] ⚠️ {slug} ({cur_mode}, 尝试 {attempt}/{max_attempts_per_slot}) 未通过 QA，已跳过: {errs[:3]}",
                    flush=True,
                )
                st["history"].append({"day": day, "slug": slug, "mode": cur_mode, "ok": False, "errs": errs[:4]})
                save_state(st)
                if not built and not dry_run:
                    git_cleanup_worktree()
            except Exception as e:
                print(f"[factory] ⚠️ 本槽 ({cur_mode}, 尝试 {attempt}/{max_attempts_per_slot}) 异常跳过: {e}", flush=True)
                if not built and not dry_run:
                    git_cleanup_worktree()

    if not built:
        print("[factory] 本批无通过质检的新游戏，未触发 git push。", flush=True)
        if not dry_run:
            git_cleanup_worktree()
        return False

    if dry_run:
        build_all()
        sync_site_seo()
        print(f"[factory] DRY-RUN 完成：{built}（本地四语页 + 封面 + QA 全部通过，未推送）。", flush=True)
        return True

    # 合并打包成 1 次 commit + 1 次 git push（保护 Cloudflare Pages 月度构建额度，并完整包含 AEO×GEO 2.0 全部语料产物）
    names = " + ".join(f"《{t}》({s})" for s, t, _ in built)
    git_stage_and_push(f"feat(arcade): AI 双引擎批量上新 {names} · 四语 GEO + 三币道具")

    print(f"[factory] 已打包推送 {len(built)} 款至 main，等待 65 秒 Cloudflare Pages 部署后执行带重试的线上复检...", flush=True)
    time.sleep(65)

    good_slugs = []
    bad_slugs = []
    bad_reasons = {}
    for slug, title_zh, m in built:
        lerr = verify_live_with_retry(slug)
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
    batch_sz = int(os.environ.get("GF_BATCH_SIZE", "1"))
    fired = set()
    print(
        f"[factory] 24/7 S级商业游戏工坊启动 | 北京时间排期={slots} | 每批={batch_sz}款 | 每日上限={os.environ.get('GF_MAX_GAMES_PER_DAY', '2')}",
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
                    git_cleanup_worktree()
        if len(fired) > 40:
            fired = {k for k in fired if k.startswith(day)}
        time.sleep(30)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--once", action="store_true")
    ap.add_argument("--daemon", action="store_true")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--mode", default="auto", choices=["auto", "s-tier", "x-trend", "oss", "viral-hit"])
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
