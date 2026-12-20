#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
📺 AiLGNS YouTube 大号 1–2 小时四语长视频专业发布器（纯标准库 · 16MB 真流式分片上传）

能力清单：
  1. 16MB 真正流式 Resumable Upload（支持 1GB–5GB 长视频零内存爆炸，单片断网自动重试 5 次）
  2. 精准控制 notifySubscribers（中文旗舰版 True 推送现有粉丝；英/韩/印 False 不打扰中文老粉订阅流）
  3. 自动创建并归入四语专属播放列表（Playlists）
  4. 自动上传 1280×720 自定义封面图（thumbnails/set）
  5. 自动挂载对应语种 SRT 隐藏式字幕轨（captions/insert，让 YouTube 索引整场万字关键词）
  6. 自动发表首条多语归因引流评论（https://ailgns.dev/?from=yt_long_<lang>）
  7. 支持一键将验收通过的不公开（unlisted）预览视频批量切为公开（public）
"""
import argparse
import http.server
import json
import os
import secrets
import time
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
from pathlib import Path

STUDIO_HOME = os.environ.get("AILGNS_GROWTH_HOME", os.path.expanduser("~/.ailgns-growth-studio"))
CRED_DIR = os.environ.get("VF_CRED_DIR", os.path.join(STUDIO_HOME, "credentials"))
CLIENT_SECRET_PATH = os.path.join(CRED_DIR, "youtube_client_secret.json")
TOKEN_PATH = os.path.join(CRED_DIR, "youtube_token.json")

SCOPES = [
    "https://www.googleapis.com/auth/youtube.upload",
    "https://www.googleapis.com/auth/youtube.force-ssl",
]
REDIRECT_PORT = 8765
REDIRECT_URI = f"http://127.0.0.1:{REDIRECT_PORT}/callback"
CHUNK_BYTES = 16 * 1024 * 1024  # 16 MB (must be multiple of 256 KB)

PLAYLIST_SPECS = {
    "zh": {
        "title": "AiLGNS 社区深度会议完整版（中文原声精修）",
        "desc": "每日 1–2 小时 AiLGNS / Anubis / Helix 社区深度会议广播级精修完整回放 · 含完整章节时间轴与实时字幕 · 官网 https://ailgns.dev/",
    },
    "en": {
        "title": "AiLGNS Global Full Briefings (English Studio Edition)",
        "desc": "Full 1–2 hour AiLGNS & Anubis Chain institutional briefings in studio English dub with chapter navigation & verified on-chain hub: https://ailgns.dev/?from=yt_pl_en",
    },
    "ko": {
        "title": "AiLGNS 글로벌 심층 브리핑 풀버전 (한국어 더빙)",
        "desc": "1~2시간 AiLGNS · Anubis 체인 공식 심층 컨퍼런스 한국어 스튜디오 풀버전 · 공식 허브 https://ailgns.dev/?from=yt_pl_ko",
    },
    "hi": {
        "title": "AiLGNS ग्लोबल डीप ब्रीफिंग (हिन्दी फुल वर्ज़न)",
        "desc": "1–2 घंटे के AiLGNS और Anubis चेन डीप ब्रीफिंग्स शुद्ध हिन्दी स्टूडियो डब में · आधिकारिक हब https://ailgns.dev/?from=yt_pl_hi",
    },
}

LANG_YT_CODE = {"zh": "zh-Hans", "en": "en", "ko": "ko", "hi": "hi"}

COMMENT_TEMPLATES = {
    "zh": (
        "📌 本场 1–2 小时深度会议完整精修版｜点击上方进度条章节可直接跳转核心干货\n"
        "🌐 AiLGNS 官方一站式平台（0 费 OTC · LP 拼车 · 一键涡轮 · 自带中文链上账本）：\n"
        "https://ailgns.dev/?from=yt_long_zh\n"
        "🔗 官方社区邀请入口：\n"
        "https://awakehelix.io/#/community?ref=0x5505d382bf5D705c5D3Ec0cBFc17a3DDe394B322"
    ),
    "en": (
        "📌 Full 1–2H Studio English Edition | Use the chapter markers on the timeline to jump to key segments.\n"
        "🚀 Official AiLGNS Web3 Hub (0-Fee OTC · LP Pool Match · 6-Chain Swap · On-Chain Explorer):\n"
        "https://ailgns.dev/?from=yt_long_en\n"
        "🌐 Official Community Invite:\n"
        "https://awakehelix.io/#/community?ref=0x5505d382bf5D705c5D3Ec0cBFc17a3DDe394B322\n"
        "✈️ Global Telegram: https://t.me/AiLGNSGlobal"
    ),
    "ko": (
        "📌 1~2시간 한국어 스튜디오 풀버전 | 타임라인 챕터로 원하는 핵심 구간으로 바로 이동하세요.\n"
        "🚀 AiLGNS 공식 웹3 허브 (수수료 0% OTC · LP 풀 매칭 · 6체인 스왑):\n"
        "https://ailgns.dev/?from=yt_long_ko\n"
        "🌐 공식 커뮤니티 초대 가입:\n"
        "https://awakehelix.io/#/community?ref=0x5505d382bf5D705c5D3Ec0cBFc17a3DDe394B322\n"
        "✈️ 한국어 공식 텔레그램: https://t.me/AiLGNSKorea"
    ),
    "hi": (
        "📌 1–2 घंटे का पूर्ण हिन्दी स्टूडियो संस्करण | टाइमलाइन चैप्टर्स से सीधे मुख्य हिस्से देखें।\n"
        "🚀 आधिकारिक AiLGNS Web3 हब (0% फीस OTC · LP पूल मैचिंग · 6-चेन स्वैप):\n"
        "https://ailgns.dev/?from=yt_long_hi\n"
        "🌐 आधिकारिक कम्युनिटी आमंत्रण:\n"
        "https://awakehelix.io/#/community?ref=0x5505d382bf5D705c5D3Ec0cBFc17a3DDe394B322\n"
        "✈️ Telegram India: https://t.me/AiLGNS_India"
    ),
}


def _load_client_cfg(secret_path: str = None) -> dict:
    sp = secret_path or CLIENT_SECRET_PATH
    with open(sp, "r", encoding="utf-8") as f:
        raw = json.load(f)
    return raw.get("installed") or raw.get("web") or raw


def _http_json(url: str, data: bytes = None, headers: dict = None, method: str = None, timeout: int = 90):
    req = urllib.request.Request(url, data=data, headers=headers or {}, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            body = r.read().decode("utf-8", errors="replace")
            return r.status, dict(r.headers), (json.loads(body) if body.strip() else {})
    except urllib.error.HTTPError as e:
        err_body = e.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"YouTube API HTTP {e.code}: {err_body[:700]}") from e


def get_access_token(token_path: str = None, secret_path: str = None) -> str:
    tp = token_path or TOKEN_PATH
    cfg = _load_client_cfg(secret_path)
    if not os.path.exists(tp):
        raise FileNotFoundError(f"未找到 YouTube 授权令牌：{tp}，请先运行 --auth 完成大号授权")
    with open(tp, "r", encoding="utf-8") as f:
        tok = json.load(f)
    if tok.get("access_token") and time.time() < float(tok.get("expires_at", 0)) - 90:
        return tok["access_token"]
    refresh = tok.get("refresh_token")
    if not refresh:
        raise RuntimeError(f"{tp} 缺少 refresh_token，请重新运行 --auth")
    form = urllib.parse.urlencode({
        "client_id": cfg["client_id"],
        "client_secret": cfg["client_secret"],
        "refresh_token": refresh,
        "grant_type": "refresh_token",
    }).encode("utf-8")
    _, _, refreshed = _http_json(
        cfg.get("token_uri", "https://oauth2.googleapis.com/token"),
        data=form,
        headers={"Content-Type": "application/x-www-form-urlencoded"},
        timeout=30,
    )
    tok["access_token"] = refreshed["access_token"]
    tok["expires_at"] = int(time.time()) + int(refreshed.get("expires_in", 3600)) - 60
    os.makedirs(os.path.dirname(os.path.abspath(tp)), exist_ok=True)
    with open(tp, "w", encoding="utf-8") as f:
        json.dump(tok, f, indent=2, ensure_ascii=False)
    os.chmod(tp, 0o600)
    return tok["access_token"]


def verify_channel(token_path: str = None, secret_path: str = None) -> dict:
    access = get_access_token(token_path, secret_path)
    _, _, data = _http_json(
        "https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics,status&mine=true",
        headers={"Authorization": f"Bearer {access}"},
    )
    items = data.get("items") or []
    if not items:
        raise RuntimeError("该 Google 账号下未查到 YouTube 频道")
    ch = items[0]
    return {
        "id": ch["id"],
        "title": ch["snippet"]["title"],
        "customUrl": ch["snippet"].get("customUrl", ""),
        "subs": ch.get("statistics", {}).get("subscriberCount", "0"),
        "videos": ch.get("statistics", {}).get("videoCount", "0"),
        "longUploadsStatus": ch.get("status", {}).get("longUploadsStatus", "unknown"),
    }


def authorize_interactive(token_path: str = None, secret_path: str = None) -> dict:
    tp = token_path or TOKEN_PATH
    cfg = _load_client_cfg(secret_path)
    state = secrets.token_urlsafe(16)
    params = {
        "client_id": cfg["client_id"],
        "redirect_uri": REDIRECT_URI,
        "response_type": "code",
        "scope": " ".join(SCOPES),
        "access_type": "offline",
        "prompt": "consent select_account",
        "state": state,
    }
    url = f"{cfg.get('auth_uri', 'https://accounts.google.com/o/oauth2/auth')}?{urllib.parse.urlencode(params)}"
    result = {"code": None, "error": None}

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            parsed = urllib.parse.urlparse(self.path)
            if parsed.path != "/callback":
                self.send_response(204)
                self.end_headers()
                return
            q = urllib.parse.parse_qs(parsed.query)
            if q.get("state", [""])[0] != state:
                self.send_response(400)
                self.end_headers()
                return
            if "error" in q:
                result["error"] = q["error"][0]
            else:
                result["code"] = q.get("code", [None])[0]
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.end_headers()
            msg = "✅ YouTube 大号授权成功！可以关闭此标签页。" if result["code"] else f"❌ 授权失败：{result['error']}"
            self.wfile.write(f"<html><body style='font-family:sans-serif;padding:48px;text-align:center'><h2>{msg}</h2></body></html>".encode("utf-8"))

        def log_message(self, fmt, *args):
            pass

    srv = http.server.HTTPServer(("127.0.0.1", REDIRECT_PORT), Handler)
    print(f"AUTH_URL: {url}", flush=True)
    webbrowser.open(url)
    while result["code"] is None and result["error"] is None:
        srv.handle_request()
    srv.server_close()
    if not result["code"]:
        raise RuntimeError(f"授权未完成: {result['error']}")

    form = urllib.parse.urlencode({
        "code": result["code"],
        "client_id": cfg["client_id"],
        "client_secret": cfg["client_secret"],
        "redirect_uri": REDIRECT_URI,
        "grant_type": "authorization_code",
    }).encode("utf-8")
    _, _, tok = _http_json(
        cfg.get("token_uri", "https://oauth2.googleapis.com/token"),
        data=form,
        headers={"Content-Type": "application/x-www-form-urlencoded"},
    )
    tok["expires_at"] = int(time.time()) + int(tok.get("expires_in", 3600)) - 60
    os.makedirs(os.path.dirname(os.path.abspath(tp)), exist_ok=True)
    with open(tp, "w", encoding="utf-8") as f:
        json.dump(tok, f, indent=2, ensure_ascii=False)
    os.chmod(tp, 0o600)
    return verify_channel(tp, secret_path)


def ensure_playlist(access: str, lang: str, cache_path: Path = None) -> str:
    spec = PLAYLIST_SPECS[lang]
    cache = {}
    if cache_path and cache_path.exists():
        try:
            cache = json.loads(cache_path.read_text(encoding="utf-8"))
        except Exception:
            cache = {}
    if cache.get(lang):
        return cache[lang]

    # Search existing playlists on channel first
    _, _, data = _http_json(
        "https://www.googleapis.com/youtube/v3/playlists?part=snippet&mine=true&maxResults=50",
        headers={"Authorization": f"Bearer {access}"},
    )
    for item in data.get("items") or []:
        if (item.get("snippet") or {}).get("title") == spec["title"]:
            pid = item["id"]
            cache[lang] = pid
            if cache_path:
                cache_path.write_text(json.dumps(cache, ensure_ascii=False, indent=2), encoding="utf-8")
            return pid

    # Create new playlist
    body = {
        "snippet": {
            "title": spec["title"],
            "description": spec["desc"],
            "defaultLanguage": LANG_YT_CODE[lang],
        },
        "status": {"privacyStatus": "public"},
    }
    _, _, created = _http_json(
        "https://www.googleapis.com/youtube/v3/playlists?part=snippet,status",
        data=json.dumps(body, ensure_ascii=False).encode("utf-8"),
        headers={"Authorization": f"Bearer {access}", "Content-Type": "application/json; charset=UTF-8"},
        method="POST",
    )
    pid = created["id"]
    cache[lang] = pid
    if cache_path:
        cache_path.write_text(json.dumps(cache, ensure_ascii=False, indent=2), encoding="utf-8")
    return pid


def upload_long_video(video_path: str, lang: str, title: str, description: str, tags: list,
                      thumb_path: str = None, srt_path: str = None,
                      privacy: str = "unlisted", notify_subscribers: bool = None,
                      post_comment: bool = True, playlist_cache: Path = None,
                      token_path: str = None, secret_path: str = None, log_fn=print) -> dict:
    """真正 16MB 流式分片上传 1–2 小时大视频 + 封面 + 播放列表 + SRT 字幕 + 首评"""
    access = get_access_token(token_path, secret_path)
    fsize = os.path.getsize(video_path)
    if notify_subscribers is None:
        notify_subscribers = (lang == "zh")

    yt_lang = LANG_YT_CODE.get(lang, "en")
    meta = {
        "snippet": {
            "title": title[:100],
            "description": description[:4900],
            "tags": [str(t)[:60] for t in (tags or [])][:25],
            "categoryId": "28",  # Science & Technology
            "defaultLanguage": yt_lang,
            "defaultAudioLanguage": yt_lang,
        },
        "status": {
            "privacyStatus": privacy,
            "selfDeclaredMadeForKids": False,
        },
    }
    notify_q = "true" if notify_subscribers else "false"
    init_url = (
        f"https://www.googleapis.com/upload/youtube/v3/videos"
        f"?uploadType=resumable&part=snippet,status&notifySubscribers={notify_q}"
    )
    _, hdrs, _ = _http_json(
        init_url,
        data=json.dumps(meta, ensure_ascii=False).encode("utf-8"),
        headers={
            "Authorization": f"Bearer {access}",
            "Content-Type": "application/json; charset=UTF-8",
            "X-Upload-Content-Length": str(fsize),
            "X-Upload-Content-Type": "video/mp4",
        },
        method="POST",
    )
    upload_url = hdrs.get("Location") or hdrs.get("location")
    if not upload_url:
        raise RuntimeError("YouTube resumable upload 未返回 Location 头")

    log_fn(f"  [YT:{lang}] 开始流式分片上传 ({fsize / (1024 * 1024):.1f} MB, privacy={privacy}, notify={notify_q})...")
    vid = None
    with open(video_path, "rb") as f:
        offset = 0
        while offset < fsize:
            f.seek(offset)
            chunk = f.read(min(CHUNK_BYTES, fsize - offset))
            end_byte = offset + len(chunk) - 1
            for attempt in range(1, 6):
                # Refresh access token mid-upload if uploading a huge file takes >45m
                access = get_access_token(token_path, secret_path)
                req = urllib.request.Request(
                    upload_url,
                    data=chunk,
                    headers={
                        "Authorization": f"Bearer {access}",
                        "Content-Type": "video/mp4",
                        "Content-Length": str(len(chunk)),
                        "Content-Range": f"bytes {offset}-{end_byte}/{fsize}",
                    },
                    method="PUT",
                )
                try:
                    with urllib.request.urlopen(req, timeout=180) as r:
                        body = r.read().decode("utf-8", errors="replace")
                        res = json.loads(body) if body.strip() else {}
                        vid = res.get("id")
                        break
                except urllib.error.HTTPError as e:
                    if e.code == 308:
                        # Chunk accepted, advance offset
                        rng = e.headers.get("Range") or e.headers.get("range")
                        if rng and "-" in rng:
                            offset = int(rng.split("-")[-1]) + 1
                        else:
                            offset = end_byte + 1
                        break
                    err_txt = e.read().decode("utf-8", errors="replace")
                    if attempt == 5 or e.code in (400, 401, 403):
                        raise RuntimeError(f"YouTube 分片上传失败 HTTP {e.code}: {err_txt[:500]}") from e
                    time.sleep(attempt * 3)
                except Exception as e:
                    if attempt == 5:
                        raise
                    time.sleep(attempt * 3)
            if vid:
                break
            pct = (offset / fsize) * 100.0
            if int(pct) % 20 == 0 or offset >= fsize:
                log_fn(f"  [YT:{lang}] 上传进度 {pct:.1f}%")

    if not vid:
        raise RuntimeError("YouTube 分片上传结束但未返回视频 ID")
    out = {"video_id": vid, "url": f"https://www.youtube.com/watch?v={vid}", "lang": lang, "privacy": privacy}
    log_fn(f"  ✅ [YT:{lang}] 视频上传完成: {out['url']}")

    # 1) Custom 1280x720 thumbnail
    if thumb_path and os.path.exists(thumb_path):
        try:
            ext = Path(thumb_path).suffix.lower()
            mime = "image/png" if ext == ".png" else "image/jpeg"
            _http_json(
                f"https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId={vid}&uploadType=media",
                data=Path(thumb_path).read_bytes(),
                headers={"Authorization": f"Bearer {access}", "Content-Type": mime},
                method="POST",
            )
            out["thumb_ok"] = True
        except Exception as e:
            out["thumb_err"] = str(e)[:200]

    # 2) Add to language playlist
    try:
        pid = ensure_playlist(access, lang, playlist_cache)
        for p_try in range(1, 4):
            try:
                _http_json(
                    "https://www.googleapis.com/youtube/v3/playlistItems?part=snippet",
                    data=json.dumps({
                        "snippet": {"playlistId": pid, "resourceId": {"kind": "youtube#video", "videoId": vid}}
                    }).encode("utf-8"),
                    headers={"Authorization": f"Bearer {access}", "Content-Type": "application/json; charset=UTF-8"},
                    method="POST",
                )
                break
            except Exception as pe:
                if "409" in str(pe) or p_try == 3:
                    if "409" not in str(pe):
                        raise
                    break
                time.sleep(2)
        out["playlist_id"] = pid
    except Exception as e:
        out["playlist_err"] = str(e)[:200]

    # 3) Upload native SRT CC caption track for YouTube Search SEO indexing
    if srt_path and os.path.exists(srt_path):
        try:
            boundary = "ailgns_" + secrets.token_hex(8)
            cap_meta = json.dumps({
                "snippet": {"videoId": vid, "language": yt_lang, "name": lang.upper(), "isDraft": False}
            }).encode("utf-8")
            srt_bytes = Path(srt_path).read_bytes()
            mp_body = (
                f"--{boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n".encode("utf-8")
                + cap_meta
                + f"\r\n--{boundary}\r\nContent-Type: application/octet-stream\r\n\r\n".encode("utf-8")
                + srt_bytes
                + f"\r\n--{boundary}--\r\n".encode("utf-8")
            )
            _http_json(
                "https://www.googleapis.com/upload/youtube/v3/captions?part=snippet&uploadType=multipart",
                data=mp_body,
                headers={"Authorization": f"Bearer {access}", "Content-Type": f"multipart/related; boundary={boundary}"},
                method="POST",
            )
            out["caption_ok"] = True
        except Exception as e:
            out["caption_err"] = str(e)[:200]

    # 4) First attribution comment
    if post_comment:
        try:
            ctext = COMMENT_TEMPLATES.get(lang, COMMENT_TEMPLATES["en"])
            _http_json(
                "https://www.googleapis.com/youtube/v3/commentThreads?part=snippet",
                data=json.dumps({
                    "snippet": {"videoId": vid, "topLevelComment": {"snippet": {"textOriginal": ctext}}}
                }, ensure_ascii=False).encode("utf-8"),
                headers={"Authorization": f"Bearer {access}", "Content-Type": "application/json; charset=UTF-8"},
                method="POST",
            )
            out["comment_ok"] = True
        except Exception as e:
            out["comment_err"] = str(e)[:200]

    return out


def update_video_metadata(video_id: str, lang: str, title: str, description: str, tags: list,
                          token_path: str = None, secret_path: str = None) -> dict:
    """原地更新已上传视频的霸屏标题、顶部双链简介与标签（不重新上传视频文件，1秒生效）"""
    access = get_access_token(token_path, secret_path)
    yt_lang = LANG_YT_CODE.get(lang, "en")
    body = {
        "id": video_id,
        "snippet": {
            "title": title[:100],
            "description": description[:4900],
            "tags": [str(t)[:60] for t in (tags or [])][:25],
            "categoryId": "28",
            "defaultLanguage": yt_lang,
            "defaultAudioLanguage": yt_lang,
        },
    }
    _, _, res = _http_json(
        "https://www.googleapis.com/youtube/v3/videos?part=snippet",
        data=json.dumps(body, ensure_ascii=False).encode("utf-8"),
        headers={"Authorization": f"Bearer {access}", "Content-Type": "application/json; charset=UTF-8"},
        method="PUT",
    )
    return {"id": video_id, "title": (res.get("snippet") or {}).get("title", "")}


def delete_video(video_id: str, token_path: str = None, secret_path: str = None) -> bool:
    access = get_access_token(token_path, secret_path)
    _http_json(
        f"https://www.googleapis.com/youtube/v3/videos?id={urllib.parse.quote(video_id)}",
        headers={"Authorization": f"Bearer {access}"},
        method="DELETE",
    )
    return True


def set_videos_privacy(video_ids: list, privacy: str = "public", token_path: str = None, secret_path: str = None) -> list:
    access = get_access_token(token_path, secret_path)
    results = []
    for vid in video_ids:
        body = {"id": vid, "status": {"privacyStatus": privacy, "selfDeclaredMadeForKids": False}}
        _, _, res = _http_json(
            "https://www.googleapis.com/youtube/v3/videos?part=status",
            data=json.dumps(body).encode("utf-8"),
            headers={"Authorization": f"Bearer {access}", "Content-Type": "application/json; charset=UTF-8"},
            method="PUT",
        )
        results.append({"id": vid, "privacy": (res.get("status") or {}).get("privacyStatus")})
    return results


def main():
    ap = argparse.ArgumentParser(description="AiLGNS YouTube 长视频发布与授权工具")
    ap.add_argument("--auth", action="store_true", help="打开浏览器完成大号永久 OAuth 授权")
    ap.add_argument("--verify", action="store_true", help="核验已授权频道信息与长视频权限")
    ap.add_argument("--publish", nargs="+", help="将指定 video_id 列表一键切为公开 (public)")
    ap.add_argument("--token-file", default="")
    ap.add_argument("--secret-file", default="")
    args = ap.parse_args()
    tp = args.token_file or None
    sp = args.secret_file or None
    if args.auth:
        ch = authorize_interactive(tp, sp)
        print("✅ 已绑定频道:", json.dumps(ch, ensure_ascii=False))
    elif args.verify:
        ch = verify_channel(tp, sp)
        print("✅ 频道状态正常:", json.dumps(ch, ensure_ascii=False))
    elif args.publish:
        res = set_videos_privacy(args.publish, "public", tp, sp)
        print("✅ 已切换为公开:", json.dumps(res, ensure_ascii=False))
    else:
        ap.print_help()


if __name__ == "__main__":
    main()
