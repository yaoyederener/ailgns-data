#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
📡 AiLGNS 多账号错峰全自动分发调度器 (Cloud 24x7 Multi-Platform Dispatcher)

支持驱动（全部走官方/合规 API，纯云端运行，零本机依赖）：
  - telegram      : Telegram Bot API（<=48MB 流式直传高清竖屏视频 + 多语内联 CTA 按钮；>48MB 完整版自动发带直链与按钮的富文本卡片）
  - zernio        : Zernio REST API v1（同时支持 TikTok 与 Instagram Reels 官方 OAuth 直发）
  - youtube_oauth : Google YouTube Data API v3 官方 8MB 流式分片上传（支持短视频 #Shorts 与 200MB+ 完整长视频 + 自动首条 CTA 评论）
  - x_oauth2      : X (Twitter) API v2 OAuth 2.0 分片视频发推

风控与增长特性：
  - 按语种（en / ko / hi）与类型（full 长视频 / clip 竖屏短片）自动匹配对应账号池
  - 新号自动预热（warmup_days / warmup_cap）：前 N 天低频稳起号，随后自动平滑提速至 daily_cap
  - 同账号最小发帖间隔（min_interval_min）+ 目标地区黄金时段 + 并发随机抖动（8~25 秒），防限流防封号
  - 自动拼接渠道归因参数 https://ailgns.dev/?from=<platform>_<lang>_<account_id>
  - 每次发帖自动推送带直链的 Telegram 站长私聊战报（TG_REPORT_CHAT_ID）
"""
import argparse
import datetime
import json
import os
import random
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from zoneinfo import ZoneInfo

import requests

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, SCRIPT_DIR)
from config import LANG_META, SITE_SHORT_URL  # noqa: E402

STATE_DIR = os.environ.get("VF_STATE_DIR", os.path.expanduser("~/.ailgns-video-factory/state"))
CRED_DIR = os.environ.get("VF_CRED_DIR", "/credentials")
ACCOUNTS_FILE = os.environ.get("VF_ACCOUNTS_FILE", os.path.join(SCRIPT_DIR, "accounts.json"))
QUEUE_PATH = os.path.join(STATE_DIR, "queue.jsonl")
LEDGER_PATH = os.path.join(STATE_DIR, "dispatch_ledger.json")

HTTP_UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
TG_MAX_UPLOAD_BYTES = 48 * 1024 * 1024  # Telegram Bot API limit is 50 MB
YT_CHUNK_SIZE = 8 * 1024 * 1024  # 8 MB chunked resumable upload (safe for 1GB container)

TG_CTA_LABELS = {
    "en": ("🚀 Open ailgns.dev", "⚡ 0-Gas Perps & OTC"),
    "ko": ("🚀 ailgns.dev 열기", "⚡ 0-Gas 선물 & OTC"),
    "hi": ("🚀 ailgns.dev खोलें", "⚡ 0-Gas परप & OTC"),
    "zh": ("🚀 打开官网 ailgns.dev", "⚡ 0 Gas 永续 & OTC"),
}

TG_CHANNEL_PROMO = {
    "en": "✈️ Free Daily Crypto & Perps Alpha (Telegram): https://t.me/AiLGNSGlobal",
    "ko": "✈️ 매일 코인 시황·선물 텔레그램 채널: https://t.me/AiLGNSKorea",
    "hi": "✈️ डेली क्रिप्टो और Web3 हिन्दी टेलीग्राम: https://t.me/AiLGNS_India",
    "zh": "✈️ 实时行情与空投播报电报频道：https://t.me/AiLGNS_CN",
}

YT_COMMENT_TEMPLATES = {
    "en": (
        "🚀 Official AiLGNS Hub (0-Gas Perps · 6-Chain Aggregator · 0-Fee OTC):\n"
        "{link}\n"
        "🌐 Official Community Invite:\n"
        "https://awakehelix.io/#/community?ref=0x5505d382bf5D705c5D3Ec0cBFc17a3DDe394B322\n"
        "✈️ Telegram Global Channel: https://t.me/AiLGNSGlobal"
    ),
    "ko": (
        "🚀 AiLGNS 공식 허브 (0-Gas 무기한 선물 · 6체인 스왑 · 수수료 0% OTC):\n"
        "{link}\n"
        "🌐 공식 커뮤니티 초대 가입:\n"
        "https://awakehelix.io/#/community?ref=0x5505d382bf5D705c5D3Ec0cBFc17a3DDe394B322\n"
        "✈️ 공식 한국어 텔레그램: https://t.me/AiLGNSKorea"
    ),
    "hi": (
        "🚀 आधिकारिक AiLGNS हब (0-Gas Perps · 6-चेन स्वैप · 0% फीस OTC):\n"
        "{link}\n"
        "🌐 आधिकारिक कम्युनिटी आमंत्रण:\n"
        "https://awakehelix.io/#/community?ref=0x5505d382bf5D705c5D3Ec0cBFc17a3DDe394B322\n"
        "✈️ Telegram India चैनल: https://t.me/AiLGNS_India"
    ),
}


def log(msg: str) -> None:
    ts = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    print(f"[{ts}] [dispatcher] {msg}", flush=True)


def load_json(path: str, default):
    if os.path.exists(path):
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    return default


def save_json(path: str, obj, mode: int | None = None) -> None:
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=2)
    if mode is not None:
        os.chmod(tmp, mode)
    os.replace(tmp, path)


def read_queue() -> list:
    if not os.path.exists(QUEUE_PATH):
        return []
    out = []
    seen = set()
    with open(QUEUE_PATH, "r", encoding="utf-8") as f:
        for line in f:
            s = line.strip()
            if not s:
                continue
            try:
                d = json.loads(s)
                if d.get("id") and d["id"] not in seen:
                    seen.add(d["id"])
                    out.append(d)
            except Exception:
                pass
    return out


def today_in_tz(tz_name: str) -> tuple:
    now = datetime.datetime.now(ZoneInfo(tz_name))
    return now.strftime("%Y-%m-%d"), now.hour


def attr_link(acct: dict) -> str:
    tag = acct.get("from_tag") or f"{acct['platform']}_{acct['lang']}_{acct['id']}"
    return f"{SITE_SHORT_URL}?from={tag}"


def build_caption(item: dict, acct: dict) -> str:
    link = attr_link(acct)
    desc = item.get("description") or item.get("title") or ""
    if SITE_SHORT_URL in desc:
        out = desc.replace(SITE_SHORT_URL, link)
    else:
        bare = SITE_SHORT_URL.rstrip("/")
        out = desc.replace(bare, link) if bare in desc else f"{desc}\n\n👉 {link}".strip()
    # 站外公域平台（IG / TikTok / YouTube）自动附带对应语种电报入口，沉淀私域铁粉
    if acct.get("platform") != "telegram":
        tg_line = TG_CHANNEL_PROMO.get(acct.get("lang", "en"), "")
        if tg_line and "t.me/" not in out:
            out = f"{out}\n{tg_line}"
    return out


def _get_report_config() -> tuple[str, str]:
    token = os.environ.get("TG_BOT_TOKEN", "").strip()
    chat_id = os.environ.get("TG_REPORT_CHAT_ID", "").strip()
    tg_cred = os.path.join(CRED_DIR, "telegram_channel.json")
    if (not token or not chat_id) and os.path.exists(tg_cred):
        try:
            cfg = load_json(tg_cred, {})
            token = token or str(cfg.get("bot_token") or "").strip()
            chat_id = chat_id or str(cfg.get("report_chat_id") or "").strip()
        except Exception:
            pass
    return token, chat_id


def notify_boss(text: str) -> None:
    token, chat_id = _get_report_config()
    if not (token and chat_id):
        return
    try:
        requests.post(
            f"https://api.telegram.org/bot{token}/sendMessage",
            json={
                "chat_id": chat_id,
                "text": text[:3900],
                "disable_web_page_preview": True,
            },
            timeout=15,
        )
    except Exception as e:
        log(f"⚠️ 站长战报发送失败（不影响主流程）: {e}")


def head_content_length(url: str) -> int:
    try:
        r = requests.head(url, headers={"User-Agent": HTTP_UA}, allow_redirects=True, timeout=20)
        if r.status_code == 200:
            return int(r.headers.get("Content-Length") or 0)
    except Exception:
        pass
    return 0


def ensure_local_video(item: dict) -> tuple[str, bool]:
    """返回 (本地视频路径, 是否为临时下载文件需要清理)。"""
    lp = item.get("local_path", "")
    if lp and os.path.exists(lp) and os.path.getsize(lp) > 10_000:
        return lp, False
    r2_url = item.get("r2_url", "")
    if not r2_url.startswith("https://"):
        raise RuntimeError("本地文件已清理且缺少 R2 HTTPS 直链")
    fd, tmp_path = tempfile.mkstemp(prefix=f"vf_{item.get('id', 'vid')}_", suffix=".mp4")
    os.close(fd)
    try:
        with requests.get(r2_url, headers={"User-Agent": HTTP_UA}, stream=True, timeout=180) as r:
            r.raise_for_status()
            with open(tmp_path, "wb") as f:
                for chunk in r.iter_content(chunk_size=1024 * 1024):
                    if chunk:
                        f.write(chunk)
        if os.path.getsize(tmp_path) < 10_000:
            raise RuntimeError(f"R2 下载文件异常过小: {os.path.getsize(tmp_path)} bytes")
        return tmp_path, True
    except Exception:
        if os.path.exists(tmp_path):
            os.remove(tmp_path)
        raise


def _tg_post_url(acct: dict, msg_id: int) -> str:
    uname = str(acct.get("channel_username") or "").lstrip("@")
    if not uname and str(acct.get("chat_id", "")).startswith("@"):
        uname = str(acct["chat_id"]).lstrip("@")
    if uname and msg_id:
        return f"https://t.me/{uname}/{msg_id}"
    return f"tg://{acct.get('chat_id')}/{msg_id}"


def publish_telegram_video(item: dict, acct: dict, caption: str, ledger: dict | None = None) -> dict:
    token = os.environ.get(acct.get("token_env", "TG_BOT_TOKEN"), "").strip()
    if not token:
        tg_cred = os.path.join(CRED_DIR, "telegram_channel.json")
        if os.path.exists(tg_cred):
            token = str(load_json(tg_cred, {}).get("bot_token") or "").strip()
    chat_id = str(acct.get("chat_id", "")).strip()
    if not (token and chat_id):
        raise RuntimeError("缺少 TG_BOT_TOKEN 或 chat_id")

    proxies = {"https": acct["proxy"], "http": acct["proxy"]} if acct.get("proxy") else None
    link = attr_link(acct)
    lang = acct.get("lang", "en")
    btn1, btn2 = TG_CTA_LABELS.get(lang, TG_CTA_LABELS["en"])
    reply_markup = {
        "inline_keyboard": [
            [
                {"text": btn1, "url": link},
                {"text": btn2, "url": f"{link}#/perp"},
            ]
        ]
    }

    lp = item.get("local_path", "")
    r2_url = item.get("r2_url", "")
    file_size = os.path.getsize(lp) if (lp and os.path.exists(lp)) else (head_content_length(r2_url) if r2_url else 0)

    # > 48MB 完整版会议视频：Telegram Bot API 限 50MB，改发带高清直链与按钮的富文本卡片
    if file_size > TG_MAX_UPLOAD_BYTES:
        watch_url = r2_url
        # 若同条目已发过 YouTube 长视频，优先附 YouTube 观看链接
        if ledger:
            for sk, sv in (ledger.get("sent") or {}).items():
                if sk.startswith(f"{item['id']}::") and "youtube.com" in str(sv.get("url", "")):
                    watch_url = sv["url"]
                    break
        kb = [[{"text": "▶️ Watch Full HD Video", "url": watch_url}], reply_markup["inline_keyboard"][0]]
        text = f"🎬 {caption[:3200]}\n\n▶️ HD Full Video: {watch_url}"
        r = requests.post(
            f"https://api.telegram.org/bot{token}/sendMessage",
            json={
                "chat_id": chat_id,
                "text": text[:4000],
                "disable_web_page_preview": False,
                "reply_markup": {"inline_keyboard": kb},
            },
            proxies=proxies,
            timeout=60,
        )
        r.raise_for_status()
        js = r.json()
        if not js.get("ok"):
            raise RuntimeError(str(js))
        return {"url": _tg_post_url(acct, js["result"]["message_id"]), "mode": "link_card"}

    # <= 48MB：下载至 /tmp 后 multipart 上传（彻底避免 Telegram 服务器被 R2 UA 403 拦截）
    local_file, is_tmp = ensure_local_video(item)
    try:
        is_clip = item.get("kind") == "clip"
        data = {
            "chat_id": chat_id,
            "caption": caption[:1000],
            "supports_streaming": "true",
            "reply_markup": json.dumps(reply_markup, ensure_ascii=False),
        }
        if is_clip:
            data["width"] = "1080"
            data["height"] = "1920"
        with open(local_file, "rb") as vf:
            r = requests.post(
                f"https://api.telegram.org/bot{token}/sendVideo",
                data=data,
                files={"video": (f"{item['id']}.mp4", vf, "video/mp4")},
                proxies=proxies,
                timeout=180,
            )
        r.raise_for_status()
        js = r.json()
        if not js.get("ok"):
            raise RuntimeError(str(js))
        return {"url": _tg_post_url(acct, js["result"]["message_id"]), "mode": "video"}
    finally:
        if is_tmp and os.path.exists(local_file):
            os.remove(local_file)


def publish_zernio(item: dict, acct: dict, caption: str) -> dict:
    """Zernio REST API v1 官方聚合发布（同时支持 TikTok 与 Instagram Reels）。"""
    api_key = os.environ.get(acct.get("api_key_env", "ZERNIO_API_KEY"), "").strip()
    if not api_key:
        raise RuntimeError("缺少 ZERNIO_API_KEY")
    media_url = item.get("r2_url", "")
    if not media_url or not media_url.startswith("https://"):
        raise RuntimeError("Zernio 发布需要 R2 HTTPS 成片直链")

    base = os.environ.get("ZERNIO_API_BASE", "https://zernio.com/api/v1").rstrip("/")
    posts_url = base if base.endswith("/posts") else f"{base}/posts"
    platform = str(acct.get("zernio_platform") or acct.get("platform") or "").lower()
    if platform in ("instagram_reels", "ig", "ig_reels"):
        platform = "instagram"
    elif platform in ("tt", "tiktok_short"):
        platform = "tiktok"

    plat_entry = {
        "platform": platform,
        "accountId": acct["remote_account_id"],
    }
    payload = {
        "content": caption[:2100],
        "mediaItems": [{"type": "video", "url": media_url}],
        "platforms": [plat_entry],
        "publishNow": True,
    }
    if platform == "tiktok":
        payload["tiktokSettings"] = {
            "privacy_level": "PUBLIC_TO_EVERYONE",
            "allow_comment": True,
            "allow_duet": True,
            "allow_stitch": True,
            "content_preview_confirmed": True,
            "express_consent_given": True,
        }
    elif platform == "instagram":
        plat_entry["platformSpecificData"] = {
            "shareToFeed": True,
            "thumbOffset": 1500,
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
        raise RuntimeError(f"Zernio HTTP {r.status_code}: {r.text[:500]}")
    js = r.json()
    post_obj = js.get("post") or js.get("data") or js
    pid = str(post_obj.get("_id") or post_obj.get("id") or "")
    plat_url = ""
    for p in post_obj.get("platforms") or []:
        if str(p.get("platform") or "").lower() == platform:
            plat_url = p.get("platformPostUrl") or p.get("postUrl") or p.get("url") or ""
            break
    if not plat_url:
        handle = str(acct.get("handle") or "").lstrip("@")
        if platform == "instagram" and handle:
            plat_url = f"https://www.instagram.com/{handle}/reels/"
        elif platform == "tiktok" and handle:
            plat_url = f"https://www.tiktok.com/@{handle}"
        else:
            plat_url = f"zernio://{platform}/{pid}"
    return {"url": plat_url, "post_id": pid, "status": post_obj.get("status") or "submitted"}


def _resolve_cred_path(rel_or_abs: str) -> str:
    if not rel_or_abs:
        return ""
    if os.path.isabs(rel_or_abs):
        return rel_or_abs
    return os.path.join(CRED_DIR, rel_or_abs)


def _yt_get_access_token(client_secret_path: str, token_path: str) -> str:
    if not os.path.exists(client_secret_path):
        raise FileNotFoundError(f"缺少 YouTube client_secret: {client_secret_path}")
    if not os.path.exists(token_path):
        raise FileNotFoundError(f"缺少 YouTube token 文件: {token_path}")
    raw_secret = load_json(client_secret_path, {})
    cfg = raw_secret.get("installed") or raw_secret.get("web") or raw_secret
    tok = load_json(token_path, {})
    if tok.get("access_token") and time.time() < float(tok.get("expires_at") or 0):
        return tok["access_token"]
    refresh = tok.get("refresh_token")
    if not refresh:
        raise RuntimeError(f"{token_path} 缺少 refresh_token")
    r = requests.post(
        cfg.get("token_uri", "https://oauth2.googleapis.com/token"),
        data={
            "client_id": cfg["client_id"],
            "client_secret": cfg["client_secret"],
            "refresh_token": refresh,
            "grant_type": "refresh_token",
        },
        timeout=30,
    )
    if r.status_code >= 400:
        raise RuntimeError(f"YouTube Token 刷新失败 HTTP {r.status_code}: {r.text[:400]}")
    refreshed = r.json()
    tok["access_token"] = refreshed["access_token"]
    tok["expires_at"] = int(time.time()) + int(refreshed.get("expires_in", 3600)) - 90
    save_json(token_path, tok, mode=0o600)
    return tok["access_token"]


def publish_youtube_oauth(item: dict, acct: dict, caption: str) -> dict:
    """YouTube Data API v3 官方 8MB 流式分片上传（支持短视频 #Shorts 与 200MB+ 长视频）。"""
    secret_path = _resolve_cred_path(acct.get("client_secret_file") or "youtube_client_secret.json")
    token_path = _resolve_cred_path(acct.get("token_file") or "")
    if not token_path:
        raise RuntimeError(f"账号 {acct['id']} 未配置 token_file")
    access = _yt_get_access_token(secret_path, token_path)

    is_short = item.get("kind") == "clip"
    raw_title = (item.get("title") or caption.splitlines()[0] or "AiLGNS Global Update").strip()
    if is_short and "#shorts" not in raw_title.lower():
        title = (raw_title[:91].rstrip() + " #Shorts")[:100]
    else:
        title = raw_title[:100]

    lang = acct.get("lang", "en")
    default_tags = [t.lstrip("#") for t in LANG_META.get(lang, LANG_META["en"])["hashtags"].split() if t.startswith("#")]
    if is_short and "Shorts" not in default_tags:
        default_tags.append("Shorts")

    local_file, is_tmp = ensure_local_video(item)
    try:
        fsize = os.path.getsize(local_file)
        meta = {
            "snippet": {
                "title": title,
                "description": caption[:4900],
                "tags": default_tags[:25],
                "categoryId": str(acct.get("category_id") or "28"),
                "defaultLanguage": lang,
            },
            "status": {
                "privacyStatus": acct.get("privacy", "public"),
                "selfDeclaredMadeForKids": False,
            },
        }
        init_r = requests.post(
            "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",
            headers={
                "Authorization": f"Bearer {access}",
                "Content-Type": "application/json; charset=UTF-8",
                "X-Upload-Content-Length": str(fsize),
                "X-Upload-Content-Type": "video/mp4",
            },
            json=meta,
            timeout=60,
        )
        if init_r.status_code >= 400:
            raise RuntimeError(f"YouTube init 失败 HTTP {init_r.status_code}: {init_r.text[:500]}")
        upload_url = init_r.headers.get("Location") or init_r.headers.get("location")
        if not upload_url:
            raise RuntimeError("YouTube resumable upload 未返回 Location")

        # 8MB 流式分片上传，大文件（200MB+ full）在 1GB 内存容器里也能稳如泰山
        vid = ""
        with open(local_file, "rb") as f:
            offset = 0
            while offset < fsize:
                chunk = f.read(YT_CHUNK_SIZE)
                if not chunk:
                    break
                end = offset + len(chunk) - 1
                put_r = requests.put(
                    upload_url,
                    data=chunk,
                    headers={
                        "Authorization": f"Bearer {access}",
                        "Content-Type": "video/mp4",
                        "Content-Length": str(len(chunk)),
                        "Content-Range": f"bytes {offset}-{end}/{fsize}",
                    },
                    timeout=300,
                )
                if put_r.status_code in (200, 201):
                    vid = (put_r.json() or {}).get("id", "")
                    break
                if put_r.status_code == 308:
                    offset = end + 1
                    continue
                raise RuntimeError(f"YouTube 分片上传失败 HTTP {put_r.status_code} at {offset}: {put_r.text[:400]}")

        if not vid:
            raise RuntimeError("YouTube 上传完成但未返回 video_id")

        out = {
            "video_id": vid,
            "url": (f"https://www.youtube.com/shorts/{vid}" if is_short else f"https://www.youtube.com/watch?v={vid}"),
        }

        # 自动发首条置顶引流评论（带渠道归因链接）
        if acct.get("auto_comment", True):
            tmpl = YT_COMMENT_TEMPLATES.get(lang, YT_COMMENT_TEMPLATES["en"])
            comment_text = tmpl.format(link=attr_link(acct))
            try:
                cm_r = requests.post(
                    "https://www.googleapis.com/youtube/v3/commentThreads?part=snippet",
                    headers={
                        "Authorization": f"Bearer {access}",
                        "Content-Type": "application/json; charset=UTF-8",
                    },
                    json={
                        "snippet": {
                            "videoId": vid,
                            "topLevelComment": {"snippet": {"textOriginal": comment_text}},
                        }
                    },
                    timeout=30,
                )
                if cm_r.status_code < 400:
                    out["comment_id"] = (cm_r.json() or {}).get("id")
            except Exception as ce:
                out["comment_warn"] = str(ce)[:200]
        return out
    finally:
        if is_tmp and os.path.exists(local_file):
            os.remove(local_file)


def effective_daily_cap(acct: dict, ledger: dict, now_ts: int) -> int:
    base_cap = int(acct.get("daily_cap", 4))
    w_days = int(acct.get("warmup_days") or 0)
    w_cap = int(acct.get("warmup_cap") or 1)
    if w_days <= 0:
        return base_cap
    first_map = ledger.setdefault("acct_first_seen", {})
    aid = acct["id"]
    if aid not in first_map:
        first_map[aid] = now_ts
        return min(base_cap, w_cap)
    elapsed_days = (now_ts - int(first_map[aid])) / 86400.0
    if elapsed_days < w_days:
        return min(base_cap, w_cap)
    return base_cap


def dispatch_one(item: dict, acct: dict, ledger: dict, dry_run: bool = False) -> dict:
    caption = build_caption(item, acct)
    if dry_run:
        log(
            f"[DRY-RUN] {item['id']} ({item.get('kind')}) -> {acct['platform']}:{acct['id']} "
            f"[{acct.get('driver','zernio')}] ({acct['lang']}) | {caption.splitlines()[0][:65]}"
        )
        return {"url": f"dry-run://{acct['platform']}/{acct['id']}/{item['id']}"}
    driver = acct.get("driver", "zernio")
    if driver == "telegram":
        return publish_telegram_video(item, acct, caption, ledger=ledger)
    if driver == "zernio":
        return publish_zernio(item, acct, caption)
    if driver == "youtube_oauth":
        return publish_youtube_oauth(item, acct, caption)
    raise RuntimeError(f"未知的发布驱动：{driver}（支持 telegram / zernio / youtube_oauth）")


def run_cycle(dry_run: bool = False, only_account: str = "", force_window: bool = False) -> int:
    accts_cfg = load_json(ACCOUNTS_FILE, {"accounts": []})
    accounts = [a for a in accts_cfg.get("accounts", []) if a.get("enabled", True)]
    if only_account:
        accounts = [a for a in accounts if a.get("id") == only_account]
    if not accounts:
        log(f"⚠️ 未找到可用账号配置：{ACCOUNTS_FILE} (filter={only_account or 'all'})")
        return 0

    queue = read_queue()
    if not queue:
        log(f"⚠️ 队列为空：{QUEUE_PATH}")
        return 0

    ledger = load_json(LEDGER_PATH, {"sent": {}, "daily": {}, "last_post_at": {}, "acct_first_seen": {}})
    ledger.setdefault("sent", {})
    ledger.setdefault("daily", {})
    ledger.setdefault("last_post_at", {})
    ledger.setdefault("acct_first_seen", {})

    now_ts = int(time.time())
    dispatched = 0

    for acct in accounts:
        aid = acct["id"]
        lang = acct["lang"]
        tz = acct.get("tz") or LANG_META.get(lang, LANG_META["en"])["tz"]
        golden = acct.get("golden_hours") or LANG_META.get(lang, LANG_META["en"])["golden_hours"]
        day_str, hour = today_in_tz(tz)

        if not dry_run and not force_window and hour not in golden:
            continue

        day_key = f"{day_str}:{aid}"
        used = int(ledger["daily"].get(day_key, 0))
        cap = effective_daily_cap(acct, ledger, now_ts)
        if used >= cap:
            continue

        min_gap_sec = int(acct.get("min_interval_min", 150)) * 60
        last_ts = int(ledger["last_post_at"].get(aid, 0))
        if not dry_run and not force_window and last_ts and (now_ts - last_ts) < min_gap_sec:
            continue

        allow_kinds = set(acct.get("kinds") or (["full"] if acct["platform"] == "youtube_long" else ["clip"]))
        sort_order = acct.get("sort_order", "newest_first")
        candidates = list(reversed(queue)) if sort_order == "newest_first" else queue

        for item in candidates:
            if item.get("lang") != lang or item.get("kind") not in allow_kinds:
                continue
            sent_key = f"{item['id']}::{aid}"
            if sent_key in ledger["sent"]:
                continue
            if not os.path.exists(item.get("local_path", "")) and not str(item.get("r2_url", "")).startswith("https://"):
                continue
            try:
                res = dispatch_one(item, acct, ledger=ledger, dry_run=dry_run)
                if not dry_run:
                    ledger["sent"][sent_key] = {"at": int(time.time()), "url": res.get("url", ""), "meta": res}
                    ledger["daily"][day_key] = used + 1
                    ledger["last_post_at"][aid] = int(time.time())
                    save_json(LEDGER_PATH, ledger)
                dispatched += 1
                log(f"✅ 已分发 {item['id']} -> {acct['platform']}/{aid} ({used + 1}/{cap}) | {res.get('url', '')}")
                if not dry_run:
                    notify_boss(
                        f"📡 AiLGNS 海外矩阵自动发布成功\n"
                        f"渠道：{acct['platform']} / {aid} ({lang.upper()})\n"
                        f"素材：{item['id']} ({item.get('kind')})\n"
                        f"标题：{(item.get('title') or '')[:80]}\n"
                        f"链接：{res.get('url', '')}\n"
                        f"今日配额：{used + 1}/{cap}"
                    )
                    time.sleep(random.uniform(8.0, 20.0))
                break
            except Exception as e:
                log(f"❌ 分发失败 {item['id']} -> {aid}: {e}")
                if not dry_run:
                    notify_boss(f"⚠️ AiLGNS 海外分发异常\n渠道：{acct['platform']}/{aid}\n素材：{item['id']}\n原因：{str(e)[:280]}")
                break
    return dispatched


def show_status() -> None:
    accts_cfg = load_json(ACCOUNTS_FILE, {"accounts": []})
    queue = read_queue()
    ledger = load_json(LEDGER_PATH, {"sent": {}, "daily": {}, "last_post_at": {}, "acct_first_seen": {}})
    now_ts = int(time.time())
    print(f"=== 📡 AiLGNS 海外多平台分发状态（队列共 {len(queue)} 条，累计已发 {len(ledger.get('sent', {}))} 次）===")
    for a in accts_cfg.get("accounts", []):
        aid = a["id"]
        lang = a["lang"]
        tz = a.get("tz") or LANG_META.get(lang, LANG_META["en"])["tz"]
        day_str, hour = today_in_tz(tz)
        used = int(ledger.get("daily", {}).get(f"{day_str}:{aid}", 0))
        cap = effective_daily_cap(a, ledger, now_ts)
        en = "ON" if a.get("enabled", True) else "OFF"
        sent_cnt = sum(1 for k in ledger.get("sent", {}) if k.endswith(f"::{aid}"))
        print(
            f"  [{en:3}] {aid:12} | {a['platform']:12} | {a.get('driver','zernio'):13} | {lang} | "
            f"kinds={a.get('kinds')} | 今日 {used}/{cap} | 累计 {sent_cnt} | 当地 {hour:02d}h"
        )


def main():
    ap = argparse.ArgumentParser(description="AiLGNS 多账号错峰分发调度器")
    ap.add_argument("--status", action="store_true", help="查看账号池、配额与发帖统计")
    ap.add_argument("--once", action="store_true", help="执行单轮调度")
    ap.add_argument("--dry-run", action="store_true", help="仅模拟排期不实际发帖")
    ap.add_argument("--force-window", action="store_true", help="忽略黄金时段与间隔限制（单次测试用）")
    ap.add_argument("--account", default="", help="仅针对指定账号 id 调度")
    ap.add_argument("--daemon", action="store_true", help="持续守护运行（每 10 分钟检查一次黄金时段窗口）")
    args = ap.parse_args()

    if args.status:
        show_status()
        return

    if args.daemon:
        log("🚀 多账号全自动分发守护进程已启动（每 10 分钟巡检黄金窗口）")
        while True:
            try:
                run_cycle(dry_run=args.dry_run, only_account=args.account, force_window=args.force_window)
            except Exception as e:
                log(f"❌ 守护轮次异常：{e}")
            time.sleep(600)
    else:
        n = run_cycle(dry_run=args.dry_run, only_account=args.account, force_window=args.force_window)
        log(f"本轮调度完成，共分发 {n} 条")


if __name__ == "__main__":
    main()
