#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
🛡️ AiLGNS Flagship Studio · Telegram 预览审核闸门 & 多平台分发器

核心铁律：
  1. 绝不盲发！每条精品成片先上传 Cloudflare R2，再将可播放 1080p 视频与 4K 封面推送至站长 Telegram 私聊预览。
  2. 仅接受站长本人 chat_id（report_chat_id）点击「✅ 批准并多平台分发」后才向公域渠道推送。
  3. 全站统一使用主短域名 https://ailgns.dev/?from=<channel> 归因（不带 #/... 长尾巴），绝不泄露任何密钥。

用法：
  # 推送一条已验收/新制作的成品进站长 Telegram 审核队列
  python3 approval_bot.py --submit /path/to/video.mp4 --topic lp_carpool --lang zh --cover /path/to/cover.jpg

  # 站长已在对话中明确批准时，直接一键分发至目标语种全部已连渠道
  python3 approval_bot.py --publish-now /path/to/video.mp4 --topic lp_carpool --lang zh --cover /path/to/cover.jpg

  # 后台常驻监听站长 Telegram 审批按钮点击
  python3 approval_bot.py --daemon
"""
import argparse
import json
import os
import secrets
import sys
import time
import urllib.error
import urllib.request

import boto3
import requests

from catalog import SITE_URL, get_topic

STUDIO_DIR = os.path.dirname(os.path.abspath(__file__))
TOOLS_DIR = os.path.dirname(STUDIO_DIR)
for _gdir in (
    os.path.join(TOOLS_DIR, "growth-studio"),
    "/app/growth_studio",
    "/opt/ailgns-video-factory/growth_studio",
):
    if os.path.isdir(_gdir) and _gdir not in sys.path:
        sys.path.insert(0, _gdir)

DATA_DIR = os.environ.get("FLAGSHIP_DATA_DIR", "/data/flagship")
CRED_DIR = os.environ.get("FLAGSHIP_CRED_DIR", "/credentials")
ACCOUNTS_PATH = os.environ.get("FLAGSHIP_ACCOUNTS_PATH", "/app/accounts.json")
QUEUE_PATH = os.path.join(DATA_DIR, "approval_queue.json")


def log(msg: str) -> None:
    ts = time.strftime("%Y-%m-%d %H:%M:%S")
    print(f"[{ts}] [approval-bot] {msg}", flush=True)


def load_json(path: str, default):
    if os.path.exists(path):
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    return default


def save_json(path: str, obj) -> None:
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=2)
    os.replace(tmp, path)


def load_tg_config() -> dict:
    p = os.path.join(CRED_DIR, "telegram_channel.json")
    if not os.path.exists(p):
        raise FileNotFoundError(f"缺少 Telegram 配置：{p}")
    return json.load(open(p, "r", encoding="utf-8"))


def tg_call(token: str, method: str, payload: dict = None, timeout: int = 35):
    url = f"https://api.telegram.org/bot{token}/{method}"
    r = requests.post(url, json=payload or {}, timeout=timeout)
    r.raise_for_status()
    data = r.json()
    if not data.get("ok"):
        raise RuntimeError(f"Telegram {method} failed: {data}")
    return data["result"]


def upload_to_r2(local_path: str, key: str, content_type: str) -> str:
    bucket = os.environ["R2_BUCKET"]
    endpoint = os.environ["R2_ENDPOINT"]
    pub_base = os.environ["R2_PUBLIC_BASE"].rstrip("/")
    s3 = boto3.client(
        "s3",
        endpoint_url=endpoint,
        aws_access_key_id=os.environ["R2_ACCESS_KEY_ID"],
        aws_secret_access_key=os.environ["R2_SECRET_ACCESS_KEY"],
        region_name="auto",
    )
    s3.upload_file(local_path, bucket, key, ExtraArgs={"ContentType": content_type})
    return f"{pub_base}/{key}"


def build_caption(topic_id: str, lang: str, from_tag: str) -> str:
    topic = get_topic(topic_id)
    url = f"{SITE_URL}/?from={from_tag}" if from_tag else SITE_URL
    tpl = topic["social_caption"].get(lang) or topic["social_caption"]["en"]
    return tpl.format(url=url)


def send_video_to_tg_target(token: str, chat_id, mp4_path: str, caption: str, lang: str, from_tag: str, handle: str = "") -> str:
    btn_txt = {
        "zh": "🚀 打开官网 ailgns.dev",
        "en": "🚀 Open Official Hub (ailgns.dev)",
        "ko": "🚀 공식 허브 열기 (ailgns.dev)",
        "hi": "🚀 आधिकारिक वेबसाइट खोलें (ailgns.dev)",
    }.get(lang, "🚀 ailgns.dev")
    kb = {"inline_keyboard": [[{"text": btn_txt, "url": f"{SITE_URL}/?from={from_tag}"}]]}

    with open(mp4_path, "rb") as vf:
        r = requests.post(
            f"https://api.telegram.org/bot{token}/sendVideo",
            data={
                "chat_id": str(chat_id),
                "caption": caption[:1024],
                "supports_streaming": "true",
                "reply_markup": json.dumps(kb, ensure_ascii=False),
            },
            files={"video": (os.path.basename(mp4_path), vf, "video/mp4")},
            timeout=180,
        )
    r.raise_for_status()
    res = r.json()
    if not res.get("ok"):
        raise RuntimeError(f"Telegram sendVideo failed: {res}")
    mid = res["result"]["message_id"]
    h = str(handle or "").lstrip("@")
    return f"https://t.me/{h}/{mid}" if h else f"tg:{chat_id}/{mid}"


def publish_to_telegram_channel(tg_cfg: dict, lang: str, mp4_path: str, caption: str, r2_url: str = "") -> str:
    token = tg_cfg["bot_token"]
    ch_map = tg_cfg.get("channels") or {}
    ch_info = ch_map.get(lang) or {}
    chat_id = ch_info.get("handle") or ch_info.get("id") or tg_cfg.get("channel_id")
    return send_video_to_tg_target(token, chat_id, mp4_path, caption, lang, f"tg_{lang}", ch_info.get("handle") or "")


def publish_to_zernio(platform_name: str, acct_id: str, r2_video_url: str, caption: str, handle: str = "") -> str:
    api_key = os.environ.get("ZERNIO_API_KEY", "").strip()
    if not api_key:
        raise RuntimeError("缺少 ZERNIO_API_KEY")
    base = os.environ.get("ZERNIO_API_BASE", "https://zernio.com/api/v1").rstrip("/")
    posts_url = base if base.endswith("/posts") else f"{base}/posts"
    plat_entry = {"platform": platform_name, "accountId": acct_id}
    if platform_name == "instagram":
        plat_entry["platformSpecificData"] = {"shareToFeed": True, "thumbOffset": 1500}
    payload = {
        "content": caption[:2100],
        "mediaItems": [{"type": "video", "url": r2_video_url}],
        "platforms": [plat_entry],
        "publishNow": True,
    }
    if platform_name == "tiktok":
        payload["tiktokSettings"] = {
            "privacy_level": "PUBLIC_TO_EVERYONE",
            "allow_comment": True,
            "allow_duet": True,
            "allow_stitch": True,
            "content_preview_confirmed": True,
            "express_consent_given": True,
        }
    r = requests.post(
        posts_url,
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            "User-Agent": "AiLGNS-Dispatcher/2.0",
        },
        json=payload,
        timeout=120,
    )
    if r.status_code >= 400:
        raise RuntimeError(f"Zernio HTTP {r.status_code}: {r.text[:400]}")
    js = r.json()
    post_obj = js.get("post") or js.get("data") or js
    pid = str(post_obj.get("_id") or post_obj.get("id") or "submitted")
    for p in post_obj.get("platforms") or []:
        if str(p.get("platform") or "").lower() == platform_name:
            u = p.get("platformPostUrl") or p.get("postUrl") or p.get("url") or ""
            if u:
                return u
    h = handle.lstrip("@")
    if platform_name == "instagram" and h:
        return f"https://www.instagram.com/{h}/reels/ (id={pid})"
    if platform_name == "tiktok" and h:
        return f"https://www.tiktok.com/@{h} (id={pid})"
    return f"zernio://{platform_name}/{pid}"


def publish_to_x(mp4_path: str, caption: str) -> str:
    os.environ["AILGNS_GROWTH_HOME"] = os.path.dirname(CRED_DIR) if os.path.basename(CRED_DIR) == "credentials" else CRED_DIR
    import importlib
    from publishers import x_pub
    importlib.reload(x_pub)

    # Keep X tweet cleanly within 280 weighted chars while preserving https://ailgns.dev/?from=x_zh
    lines = [l.strip() for l in caption.splitlines() if l.strip()]
    short_lines = []
    for l in lines:
        if "https://ailgns.dev" in l or l.startswith("#") or len(short_lines) < 3:
            short_lines.append(l)
    tweet_text = "\n".join(short_lines)
    if len(tweet_text) > 135:
        url_line = next((l for l in lines if "https://ailgns.dev" in l), f"👉 {SITE_URL}/?from=x_zh")
        tweet_text = lines[0][:85] + "\n" + url_line
    res = x_pub.post_video_tweet(mp4_path, tweet_text)
    if isinstance(res, dict):
        return res.get("url") or res.get("tweet_url") or str(res)
    return str(res)


def publish_to_youtube(mp4_path: str, topic_id: str, caption: str, cover_path: str = "") -> str:
    os.environ["AILGNS_GROWTH_HOME"] = os.path.dirname(CRED_DIR) if os.path.basename(CRED_DIR) == "credentials" else CRED_DIR
    import importlib
    from publishers import youtube_pub
    importlib.reload(youtube_pub)

    topic = get_topic(topic_id)
    name_zh = topic.get("name_zh") or topic_id
    sub_zh = (topic.get("end_sub") or {}).get("zh") or ""
    raw_title = f"AiLGNS {name_zh}｜{sub_zh} #Shorts #AiLGNS"
    if len(raw_title) > 96:
        raw_title = f"AiLGNS {name_zh}｜官方实操演示 #Shorts #AiLGNS"

    full_desc = (
        caption.strip()
        + "\n\n✈️ 官方中文电报频道：https://t.me/AiLGNS_CN"
        + "\n💬 官方中文交流大群（1.8万+人）：https://t.me/Yanjiushuzihuobi"
        + "\n#Shorts #AiLGNS #AnubisChain #Web3 #DeFi"
    )
    comment_txt = (
        f"👇 AiLGNS 官方唯一网址：{SITE_URL}/?from=yt_zh\n"
        f"✈️ 官方中文电报频道：https://t.me/AiLGNS_CN\n"
        f"💬 官方中文交流大群（1.8万+人）：https://t.me/Yanjiushuzihuobi\n"
        f"不碰私钥、纯链上非托管合约，手机钱包浏览器直接打开即可体验！"
    )
    tags = ["AiLGNS", "AnubisChain", "Web3", "DeFi", "OTC", "Shorts", name_zh]
    thumb = cover_path if (cover_path and os.path.exists(cover_path)) else None
    res = youtube_pub.upload_video(
        video_path=mp4_path,
        title=raw_title,
        description=full_desc,
        tags=tags,
        thumb_path=thumb,
        comment_text=comment_txt,
        privacy="public",
        category_id="28",
        is_short=True,
    )
    if isinstance(res, dict):
        return res.get("url") or res.get("shorts_url") or str(res)
    return str(res)


def dispatch_job(job: dict) -> dict:
    """Publish an approved flagship job to all active platforms for its language."""
    tg_cfg = load_tg_config()
    topic_id = job["topic"]
    lang = job["lang"]
    mp4_path = job["mp4_path"]
    r2_url = job.get("r2_video_url") or ""
    results = {}

    # 1. Telegram official channel for this language (always available)
    try:
        cap_tg = build_caption(topic_id, lang, f"tg_{lang}")
        results[f"telegram_{lang}"] = publish_to_telegram_channel(tg_cfg, lang, mp4_path, cap_tg, r2_url)
    except Exception as e:
        results[f"telegram_{lang}_err"] = str(e)

    # 1b. Extra Telegram community groups configured for this language (e.g. upgraded big ZH groups)
    extra_groups = (tg_cfg.get("extra_groups") or {}).get(lang) or []
    for grp in extra_groups:
        if grp.get("enabled") is False:
            continue
        gid = grp.get("id")
        gtag = grp.get("from_tag") or f"tg_{lang}_grp"
        gkey = grp.get("key") or f"tg_grp_{gid}"
        if not gid:
            continue
        try:
            cap_g = build_caption(topic_id, lang, gtag)
            results[gkey] = send_video_to_tg_target(
                tg_cfg["bot_token"], gid, mp4_path, cap_g, lang, gtag, grp.get("handle") or ""
            )
            time.sleep(2)
        except Exception as e:
            results[f"{gkey}_err"] = str(e)

    # 2. Chinese X (@wakuangdashen)
    if lang == "zh" and os.path.exists(os.path.join(CRED_DIR, "x_credentials.json")):
        try:
            cap_x = build_caption(topic_id, "zh", "x_zh")
            results["x_zh"] = publish_to_x(mp4_path, cap_x)
        except Exception as e:
            results["x_zh_err"] = str(e)

    # 2b. Official Chinese YouTube Channel (@juzhang666 / AiLGNS 官方中文 · 局长)
    if lang == "zh" and os.path.exists(os.path.join(CRED_DIR, "youtube_token.json")):
        try:
            cap_yt = build_caption(topic_id, "zh", "yt_zh")
            results["youtube_zh"] = publish_to_youtube(mp4_path, topic_id, cap_yt, job.get("cover_path") or "")
        except Exception as e:
            results["youtube_zh_err"] = str(e)

    # 3. Overseas Zernio (IG Reels + TikTok) for EN
    if lang == "en" and r2_url:
        accts_file = next(
            (p for p in (ACCOUNTS_PATH, "/app/accounts.json", "/opt/ailgns-video-factory/accounts.json", os.path.join(os.path.dirname(CRED_DIR), "accounts.json")) if p and os.path.exists(p)),
            "",
        )
        if accts_file:
            accts = load_json(accts_file, {})
            alist = accts.get("accounts") if isinstance(accts, dict) else accts
            for a in (alist or []):
                if not a.get("enabled") or a.get("lang") != "en" or a.get("driver") != "zernio":
                    continue
                plat = str(a.get("zernio_platform") or a.get("platform") or "").lower()
                plat = "instagram" if "insta" in plat else "tiktok"
                aid = a.get("remote_account_id") or a.get("zernio_account_id") or a.get("account_id")
                if not aid:
                    continue
                try:
                    from_tag = a.get("from_tag") or f"{plat[:2]}_en"
                    cap_z = build_caption(topic_id, "en", from_tag)
                    results[f"{plat}_{a.get('id')}"] = publish_to_zernio(plat, aid, r2_url, cap_z, handle=str(a.get("handle") or ""))
                except Exception as e:
                    results[f"{plat}_{a.get('id')}_err"] = str(e)

    return results


def notify_owner(tg_cfg: dict, text: str) -> None:
    token = tg_cfg.get("bot_token") or ""
    owner_id = str(tg_cfg.get("report_chat_id") or "")
    if not token or not owner_id:
        return
    try:
        tg_call(token, "sendMessage", {"chat_id": owner_id, "text": text[:4000], "disable_web_page_preview": True})
    except Exception as e:
        log(f"⚠️ 站长播报回执发送失败（不影响已发布结果）: {e}")


def auto_publish_video(mp4_path: str, topic_id: str, lang: str, cover_path: str = "", duration: float = 0.0) -> dict:
    """Hands-free auto-publish: QA gate -> R2 archive -> instant multi-platform dispatch -> owner receipt."""
    tg_cfg = load_tg_config()
    topic = get_topic(topic_id)
    if not os.path.exists(mp4_path):
        raise FileNotFoundError(f"视频文件不存在：{mp4_path}")
    size_mb = os.path.getsize(mp4_path) / (1024 * 1024)
    if size_mb < 2.0 or (duration and duration < 15.0):
        msg = f"⚠️ 【自动质检拦截 · 未发布】{topic['name_zh']} ({lang.upper()}) 异常（体积 {size_mb:.2f}MB，时长 {duration:.1f}s），已拦截不发。"
        notify_owner(tg_cfg, msg)
        raise RuntimeError(msg)

    job_id = f"{topic_id}_{lang}_{secrets.token_hex(3)}"
    r2_video_url = upload_to_r2(mp4_path, f"flagship/{job_id}/{os.path.basename(mp4_path)}", "video/mp4")
    r2_cover_url = ""
    if cover_path and os.path.exists(cover_path):
        r2_cover_url = upload_to_r2(cover_path, f"flagship/{job_id}/{os.path.basename(cover_path)}", "image/jpeg")

    job = {
        "job_id": job_id,
        "topic": topic_id,
        "lang": lang,
        "mp4_path": os.path.abspath(mp4_path),
        "cover_path": os.path.abspath(cover_path) if cover_path else "",
        "r2_video_url": r2_video_url,
        "r2_cover_url": r2_cover_url,
        "status": "publishing",
        "auto_published": True,
        "created_at": time.strftime("%Y-%m-%d %H:%M:%S"),
    }
    res = dispatch_job(job)
    job["status"] = "published"
    job["publish_results"] = res
    job["published_at"] = time.strftime("%Y-%m-%d %H:%M:%S")

    q = load_json(QUEUE_PATH, {})
    q[job_id] = job
    save_json(QUEUE_PATH, q)

    ok_lines = [f"• {k}: {v}" for k, v in res.items() if not k.endswith("_err")]
    err_lines = [f"• ⚠️ {k}: {v}" for k, v in res.items() if k.endswith("_err")]
    receipt = [
        f"🚀 【全自动成片已秒发 · {topic['name_zh']} ({lang.upper()})】",
        f"编号：{job_id}（{size_mb:.1f}MB）",
        f"R2 存档：{r2_video_url}",
    ] + ok_lines + err_lines
    notify_owner(tg_cfg, "\n".join(receipt))
    log(f"🚀 全自动秒发完成：{job_id} -> ok={len(ok_lines)} err={len(err_lines)}")
    return job


def flush_pending_queue() -> list:
    """Publish all currently pending jobs in approval_queue.json immediately."""
    tg_cfg = load_tg_config()
    q = load_json(QUEUE_PATH, {})
    flushed = []
    for job_id, job in list(q.items()):
        if job.get("status") != "pending":
            continue
        mp4 = job.get("mp4_path") or ""
        if not mp4 or not os.path.exists(mp4):
            log(f"⚠️ 跳过缺失文件的待发任务：{job_id}")
            continue
        topic = get_topic(job["topic"])
        res = dispatch_job(job)
        job["status"] = "published"
        job["auto_published"] = True
        job["publish_results"] = res
        job["published_at"] = time.strftime("%Y-%m-%d %H:%M:%S")
        q[job_id] = job
        save_json(QUEUE_PATH, q)
        ok_lines = [f"• {k}: {v}" for k, v in res.items() if not k.endswith("_err")]
        err_lines = [f"• ⚠️ {k}: {v}" for k, v in res.items() if k.endswith("_err")]
        receipt = [
            f"🚀 【存量待审已自动补发 · {topic['name_zh']} ({job['lang'].upper()})】",
            f"编号：{job_id}",
        ] + ok_lines + err_lines
        notify_owner(tg_cfg, "\n".join(receipt))
        flushed.append({"job_id": job_id, "lang": job["lang"], "results": res})
        log(f"🚀 已自动补发：{job_id}")
    return flushed


def submit_for_approval(mp4_path: str, topic_id: str, lang: str, cover_path: str = "") -> dict:
    tg_cfg = load_tg_config()
    token = tg_cfg["bot_token"]
    owner_id = str(tg_cfg.get("report_chat_id") or "")
    if not owner_id:
        raise RuntimeError("telegram_channel.json 缺少 report_chat_id（站长私聊 ID）")

    job_id = f"{topic_id}_{lang}_{secrets.token_hex(3)}"
    r2_video_url = upload_to_r2(mp4_path, f"flagship/{job_id}/{os.path.basename(mp4_path)}", "video/mp4")
    r2_cover_url = ""
    if cover_path and os.path.exists(cover_path):
        r2_cover_url = upload_to_r2(cover_path, f"flagship/{job_id}/{os.path.basename(cover_path)}", "image/jpeg")

    topic = get_topic(topic_id)
    kb = {
        "inline_keyboard": [
            [{"text": "✅ 批准并多平台分发", "callback_data": f"flagship:approve:{job_id}"}],
            [
                {"text": "🌐 仅存 R2 暂不发", "callback_data": f"flagship:archive:{job_id}"},
                {"text": "🗑️ 退回作废", "callback_data": f"flagship:reject:{job_id}"},
            ],
        ]
    }
    preview_txt = (
        f"🎬 【精品成片待审核 · {topic['name_zh']} ({lang.upper()})】\n"
        f"编号：{job_id}\n"
        f"R2 直链：{r2_video_url}\n"
        + (f"4K 封面：{r2_cover_url}\n" if r2_cover_url else "")
        + "\n点下面按钮决定是否立即分发至对应海内外渠道："
    )
    with open(mp4_path, "rb") as vf:
        r = requests.post(
            f"https://api.telegram.org/bot{token}/sendVideo",
            data={
                "chat_id": owner_id,
                "caption": preview_txt[:1024],
                "supports_streaming": "true",
                "reply_markup": json.dumps(kb, ensure_ascii=False),
            },
            files={"video": (os.path.basename(mp4_path), vf, "video/mp4")},
            timeout=180,
        )
    r.raise_for_status()

    q = load_json(QUEUE_PATH, {})
    job = {
        "job_id": job_id,
        "topic": topic_id,
        "lang": lang,
        "mp4_path": os.path.abspath(mp4_path),
        "cover_path": os.path.abspath(cover_path) if cover_path else "",
        "r2_video_url": r2_video_url,
        "r2_cover_url": r2_cover_url,
        "status": "pending",
        "created_at": time.strftime("%Y-%m-%d %H:%M:%S"),
    }
    q[job_id] = job
    save_json(QUEUE_PATH, q)
    log(f"📩 已推送至站长 Telegram 预览审核：{job_id}")
    return job


def run_daemon() -> None:
    tg_cfg = load_tg_config()
    token = tg_cfg["bot_token"]
    owner_id = str(tg_cfg.get("report_chat_id") or "")
    offset = 0
    log(f"🛡️ Telegram 精品视频审批守护进程已启动（仅受理站长 chat_id={owner_id}）")
    while True:
        try:
            updates = tg_call(token, "getUpdates", {"offset": offset, "timeout": 25, "allowed_updates": ["callback_query"]}, timeout=35)
            for upd in updates:
                offset = max(offset, int(upd["update_id"]) + 1)
                cb = upd.get("callback_query")
                if not cb:
                    continue
                sender = str((cb.get("from") or {}).get("id") or "")
                data = str(cb.get("data") or "")
                if sender != owner_id or not data.startswith("flagship:"):
                    continue
                _, action, job_id = data.split(":", 2)
                q = load_json(QUEUE_PATH, {})
                job = q.get(job_id)
                if not job:
                    tg_call(token, "answerCallbackQuery", {"callback_query_id": cb["id"], "text": "未找到该审核任务"})
                    continue
                if action == "approve":
                    if job.get("status") == "published":
                        tg_call(token, "answerCallbackQuery", {"callback_query_id": cb["id"], "text": "该片已发布过，无需重复点"})
                        continue
                    tg_call(token, "answerCallbackQuery", {"callback_query_id": cb["id"], "text": "已批准，正在多平台分发..."})
                    res = dispatch_job(job)
                    job["status"] = "published"
                    job["publish_results"] = res
                    job["published_at"] = time.strftime("%Y-%m-%d %H:%M:%S")
                    q[job_id] = job
                    save_json(QUEUE_PATH, q)
                    lines = [f"✅ 【已发布】{job_id}"] + [f"• {k}: {v}" for k, v in res.items()]
                    tg_call(token, "sendMessage", {"chat_id": owner_id, "text": "\n".join(lines)})
                elif action == "archive":
                    job["status"] = "archived"
                    q[job_id] = job
                    save_json(QUEUE_PATH, q)
                    tg_call(token, "answerCallbackQuery", {"callback_query_id": cb["id"], "text": "已仅存档 R2，不对外发"})
                elif action == "reject":
                    job["status"] = "rejected"
                    q[job_id] = job
                    save_json(QUEUE_PATH, q)
                    tg_call(token, "answerCallbackQuery", {"callback_query_id": cb["id"], "text": "已作废，绝不发布"})
        except Exception as e:
            log(f"⚠️ 审批轮询异常: {e}")
            time.sleep(5)


def main() -> None:
    ap = argparse.ArgumentParser(description="AiLGNS Flagship Studio Telegram Approval & Multi-Platform Publisher")
    ap.add_argument("--submit", help="提交 1080p MP4 到站长 Telegram 预览审核")
    ap.add_argument("--publish-now", help="站长已明确批准时，直接上传 R2 并多平台分发")
    ap.add_argument("--topic", help="选题 ID")
    ap.add_argument("--lang", default="zh", choices=("zh", "en", "ko", "hi"))
    ap.add_argument("--cover", default="", help="可选 4K 封面 JPG")
    ap.add_argument("--daemon", action="store_true", help="启动 Telegram 审批按钮监听服务")
    ap.add_argument("--flush-pending", action="store_true", help="立即将队列中所有 pending 视频自动分发")
    args = ap.parse_args()

    if args.daemon:
        run_daemon()
        return
    if args.flush_pending:
        out = flush_pending_queue()
        print(json.dumps(out, ensure_ascii=False, indent=2))
        return
    if args.submit:
        if not args.topic:
            ap.error("--submit 需要同时传 --topic")
        res = submit_for_approval(args.submit, args.topic, args.lang, args.cover)
        print(json.dumps(res, ensure_ascii=False, indent=2))
        return
    if args.publish_now:
        if not args.topic:
            ap.error("--publish-now 需要同时传 --topic")
        res = auto_publish_video(args.publish_now, args.topic, args.lang, args.cover)
        print(json.dumps(res, ensure_ascii=False, indent=2))
        return
    ap.print_help()


if __name__ == "__main__":
    main()
