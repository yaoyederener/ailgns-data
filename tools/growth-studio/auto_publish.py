#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
🤖 局长 OTC · YouTube + X 全自动引流发布总控 (Auto Growth Orchestrator)

用法：
  python3 tools/growth-studio/auto_publish.py --status
  python3 tools/growth-studio/auto_publish.py --dry-run
  python3 tools/growth-studio/auto_publish.py --publish-next --platforms youtube,x
  python3 tools/growth-studio/auto_publish.py --only short_01_zero_fee --platforms youtube,x
"""
import argparse
import datetime
import json
import os
import subprocess
import sys
import urllib.request

STUDIO_DIR = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, STUDIO_DIR)

from promo_catalog import SHORTS  # noqa: E402
from publishers import telegram_pub, tiktok_pub, x_pub, youtube_pub  # noqa: E402

STUDIO_HOME = os.environ.get("AILGNS_GROWTH_HOME", os.path.expanduser("~/.ailgns-growth-studio"))
OUT_DIR = os.path.join(STUDIO_HOME, "out")
STATE_DIR = os.path.join(STUDIO_HOME, "state")
CRED_DIR = os.path.join(STUDIO_HOME, "credentials")
LEDGER_PATH = os.path.join(STATE_DIR, "published.json")
TG_CRED_PATH = os.path.join(CRED_DIR, "telegram.json")


def log(msg):
    ts = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    print(f"[{ts}] {msg}", flush=True)


def load_ledger():
    if os.path.exists(LEDGER_PATH):
        with open(LEDGER_PATH, "r", encoding="utf-8") as f:
            return json.load(f)
    return {"items": {}}


def save_ledger(data):
    os.makedirs(STATE_DIR, exist_ok=True)
    tmp = LEDGER_PATH + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
    os.replace(tmp, LEDGER_PATH)


def notify_telegram(text):
    if not os.path.exists(TG_CRED_PATH):
        return
    try:
        with open(TG_CRED_PATH, "r", encoding="utf-8") as f:
            cfg = json.load(f)
        token, chat_id = cfg.get("bot_token"), cfg.get("chat_id")
        if not token or not chat_id:
            return
        url = f"https://api.telegram.org/bot{token}/sendMessage"
        data = json.dumps({"chat_id": chat_id, "text": text, "disable_web_page_preview": True}).encode("utf-8")
        req = urllib.request.Request(url, data=data, headers={"Content-Type": "application/json"}, method="POST")
        with urllib.request.urlopen(req, timeout=15):
            pass
    except Exception as e:
        log(f"⚠️ Telegram 通知发送失败（不影响主流程）: {e}")


def media_paths(short):
    slug = short["slug"]
    return (
        os.path.join(OUT_DIR, f"{slug}.mp4"),
        os.path.join(OUT_DIR, f"{slug}.jpg"),
        os.path.join(OUT_DIR, f"{slug}.json"),
    )


def ensure_rendered(slug):
    mp4 = os.path.join(OUT_DIR, f"{slug}.mp4")
    if os.path.exists(mp4) and os.path.getsize(mp4) > 50_000:
        return
    log(f"🎬 尚未生成视频 {slug}，自动触发实拍渲染…")
    subprocess.run(
        [sys.executable, os.path.join(STUDIO_DIR, "render_shorts.py"), "--only", slug],
        check=True,
    )


def show_status():
    yt_st, yt_msg = youtube_pub.status_summary()
    x_st, x_msg = x_pub.status_summary()
    tt_st, tt_msg = tiktok_pub.status_summary()
    tg_st, tg_msg = telegram_pub.status_summary()
    ledger = load_ledger()
    print("=== 🤖 AiLGNS 全自动引流工坊状态 ===")
    print(f"  📺 YouTube : [{yt_st}] {yt_msg}")
    print(f"  𝕏  X/推特  : [{x_st}] {x_msg}")
    print(f"  🎵 TikTok  : [{tt_st}] {tt_msg}")
    print(f"  ✈️ Telegram: [{tg_st}] {tg_msg}")
    print("\n=== 🎬 短视频素材与发布台账 ===")
    for s in SHORTS:
        mp4, jpg, _ = media_paths(s)
        mb = f"{os.path.getsize(mp4)/1024/1024:.2f} MB" if os.path.exists(mp4) else "未生成"
        rec = ledger.get("items", {}).get(s["slug"], {})
        yt_u = (rec.get("youtube") or {}).get("url", "待发")
        x_u = (rec.get("x") or {}).get("url", "待发")
        tt_u = (rec.get("tiktok") or {}).get("url", "待发")
        tg_u = (rec.get("telegram") or {}).get("url", "待发")
        print(f"  - {s['slug']} [{s['pillar']} | {mb}]")
        print(f"      YouTube : {yt_u}")
        print(f"      X       : {x_u}")
        print(f"      TikTok  : {tt_u}")
        print(f"      Telegram: {tg_u}")


def run_publish(platforms, only_slug=None, dry_run=False, force=False):
    ledger = load_ledger()
    items = ledger.setdefault("items", {})
    results = []

    for plat in platforms:
        if plat == "youtube" and not dry_run and not youtube_pub.is_configured():
            st, msg = youtube_pub.status_summary()
            log(f"⏭️ 跳过 YouTube（{st}: {msg}）")
            continue
        if plat == "x" and not dry_run and not x_pub.is_configured():
            st, msg = x_pub.status_summary()
            log(f"⏭️ 跳过 X（{st}: {msg}）")
            continue
        if plat == "tiktok" and not dry_run and not tiktok_pub.is_configured():
            st, msg = tiktok_pub.status_summary()
            log(f"⏭️ 跳过 TikTok（{st}: {msg}）")
            continue
        if plat == "telegram" and not dry_run and not telegram_pub.is_configured():
            st, msg = telegram_pub.status_summary()
            log(f"⏭️ 跳过 Telegram（{st}: {msg}）")
            continue

        # Pick target short: either explicit --only or next unpublished in catalog
        target = None
        for s in SHORTS:
            if only_slug and s["slug"] != only_slug:
                continue
            already = bool((items.get(s["slug"]) or {}).get(plat))
            if already and not force:
                continue
            target = s
            break

        if not target:
            log(f"✅ 平台 {plat} 队列中所有当前短视频均已发布（可向 promo_catalog.py 添加新剧本继续排期）")
            continue

        ensure_rendered(target["slug"])
        mp4, jpg, meta_json = media_paths(target)
        sz_mb = os.path.getsize(mp4) / 1024 / 1024
        tt_caption = target.get("tt_text") or target["x_text"].replace("?from=x_zh", "?from=tt_zh")
        tg_caption = target.get("tg_text") or target["x_text"].replace("?from=x_zh", "?from=tg")

        if dry_run:
            log(f"🧪 [DRY-RUN] {plat} ← {target['slug']} ({sz_mb:.2f} MB)")
            if plat == "youtube":
                log(f"    Title  : {target['yt_title']}")
                log(f"    Comment: {target['yt_comment'].splitlines()[0]} …")
            elif plat == "x":
                log(f"    Tweet  : {target['x_text'].splitlines()[0]} …")
            elif plat == "tiktok":
                log(f"    Caption: {tt_caption.splitlines()[0]} …")
            else:
                log(f"    TG Cap : {tg_caption.splitlines()[0]} …")
            results.append({"platform": plat, "slug": target["slug"], "dry_run": True})
            continue

        log(f"🚀 正在发布至 {plat}: {target['slug']} ({sz_mb:.2f} MB)…")
        if plat == "youtube":
            res = youtube_pub.upload_video(
                video_path=mp4,
                title=target["yt_title"],
                description=target["yt_desc"],
                tags=target.get("yt_tags"),
                thumb_path=jpg if os.path.exists(jpg) else None,
                comment_text=target.get("yt_comment"),
                privacy="public",
            )
        elif plat == "x":
            res = x_pub.post_video_tweet(video_path=mp4, text=target["x_text"])
        elif plat == "tiktok":
            res = tiktok_pub.post_video(video_path=mp4, caption=tt_caption, slug=target["slug"])
        elif plat == "telegram":
            res = telegram_pub.post_video(video_path=mp4, caption=tg_caption, thumb_path=jpg if os.path.exists(jpg) else None)
        else:
            raise ValueError(f"不支持的平台: {plat}")

        res["published_at"] = datetime.datetime.now().isoformat(timespec="seconds")
        items.setdefault(target["slug"], {})[plat] = res
        save_ledger(ledger)
        log(f"✅ 发布成功 [{plat}] → {res.get('url')}")
        notify_telegram(f"🎬 AiLGNS 全自动引流发布成功！\n平台：{plat}\n视频：{target['slug']}（{target['pillar']}）\n链接：{res.get('url')}")
        results.append({"platform": plat, "slug": target["slug"], **res})

    return results


def main():
    ap = argparse.ArgumentParser(description="AiLGNS YouTube + X 全自动引流发布总控")
    ap.add_argument("--status", action="store_true", help="查看凭证、成片与发布台账状态")
    ap.add_argument("--dry-run", action="store_true", help="演练下一条待发内容，不实际上传")
    ap.add_argument("--publish-next", action="store_true", help="自动发布每个平台的下一条未发短视频")
    ap.add_argument("--only", default="", help="指定发布某条 slug（例如 short_01_zero_fee）")
    ap.add_argument("--platforms", default="youtube,x,tiktok,telegram", help="逗号分隔平台列表：youtube,x,tiktok,telegram")
    ap.add_argument("--force", action="store_true", help="强制重发已发过的条目")
    args = ap.parse_args()

    if args.status:
        show_status()
        return

    plats = [p.strip().lower() for p in args.platforms.split(",") if p.strip()]
    if args.dry_run:
        run_publish(plats, only_slug=args.only or None, dry_run=True, force=args.force)
    elif args.publish_next or args.only:
        run_publish(plats, only_slug=args.only or None, dry_run=False, force=args.force)
    else:
        show_status()


if __name__ == "__main__":
    main()
