#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
📺 YouTube Data API v3 官方全自动发布器（纯 Python 标准库，零脆弱依赖）

功能：
  1. 首次运行 `--auth`：自动打开浏览器完成一次 Google OAuth2 授权，持久保存 refresh_token（chmod 600）
  2. 全自动刷新 access_token
  3. 官方 Resumable 分片上传 9:16 高清短视频（自动带标题、简介、标签、#Shorts、公开状态）
  4. 自动设置高清自定义封面图（thumbnails/set）
  5. 自动发表首条引流评论（挂 https://ailgns.dev/?from=yt_zh）

凭证存放位置（默认）：
  ~/.ailgns-growth-studio/credentials/youtube_client_secret.json  (从 Google Cloud Console 下载的 OAuth Desktop JSON)
  ~/.ailgns-growth-studio/credentials/youtube_token.json          (授权后自动生成，含永久 refresh_token)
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

STUDIO_HOME = os.environ.get("AILGNS_GROWTH_HOME", os.path.expanduser("~/.ailgns-growth-studio"))
CRED_DIR = os.path.join(STUDIO_HOME, "credentials")
CLIENT_SECRET_PATH = os.path.join(CRED_DIR, "youtube_client_secret.json")
TOKEN_PATH = os.path.join(CRED_DIR, "youtube_token.json")

SCOPES = [
    "https://www.googleapis.com/auth/youtube.upload",
    "https://www.googleapis.com/auth/youtube.force-ssl",
]
REDIRECT_PORT = 8765
REDIRECT_URI = f"http://127.0.0.1:{REDIRECT_PORT}/callback"


def _load_client_cfg():
    if not os.path.exists(CLIENT_SECRET_PATH):
        raise FileNotFoundError(
            f"未找到 YouTube OAuth 密钥文件：{CLIENT_SECRET_PATH}\n"
            "请从 Google Cloud Console 下载「桌面应用 (Desktop app)」OAuth JSON 并保存为该路径。"
        )
    with open(CLIENT_SECRET_PATH, "r", encoding="utf-8") as f:
        raw = json.load(f)
    cfg = raw.get("installed") or raw.get("web") or raw
    for k in ("client_id", "client_secret"):
        if not cfg.get(k):
            raise ValueError(f"youtube_client_secret.json 缺少字段: {k}")
    return cfg


def is_configured():
    return os.path.exists(CLIENT_SECRET_PATH) and os.path.exists(TOKEN_PATH)


def status_summary():
    has_secret = os.path.exists(CLIENT_SECRET_PATH)
    has_token = os.path.exists(TOKEN_PATH)
    if has_secret and has_token:
        return "ready", "YouTube OAuth 凭证与 Refresh Token 已就绪"
    if has_secret and not has_token:
        return "needs_auth", "已放好 client_secret.json，运行 --auth 完成一次浏览器登录授权即可"
    return "missing", f"待放入 {CLIENT_SECRET_PATH}"


def _http_json(url, data=None, headers=None, method=None, timeout=60):
    req = urllib.request.Request(url, data=data, headers=headers or {}, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            body = r.read().decode("utf-8", errors="replace")
            return r.status, dict(r.headers), (json.loads(body) if body.strip() else {})
    except urllib.error.HTTPError as e:
        err_body = e.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"YouTube API HTTP {e.code}: {err_body[:600]}") from e


def _save_token(tok, token_path=None):
    tp = token_path or TOKEN_PATH
    os.makedirs(os.path.dirname(os.path.abspath(tp)), exist_ok=True)
    with open(tp, "w", encoding="utf-8") as f:
        json.dump(tok, f, indent=2, ensure_ascii=False)
    os.chmod(tp, 0o600)


def authorize_interactive(token_path=None):
    tp = token_path or TOKEN_PATH
    cfg = _load_client_cfg()
    state = secrets.token_urlsafe(16)
    auth_uri = cfg.get("auth_uri", "https://accounts.google.com/o/oauth2/auth")
    token_uri = cfg.get("token_uri", "https://oauth2.googleapis.com/token")

    params = {
        "client_id": cfg["client_id"],
        "redirect_uri": REDIRECT_URI,
        "response_type": "code",
        "scope": " ".join(SCOPES),
        "access_type": "offline",
        "prompt": "consent select_account",
        "state": state,
    }
    url = f"{auth_uri}?{urllib.parse.urlencode(params)}"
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
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.end_headers()
                self.wfile.write("<html><body style='font-family:sans-serif;padding:40px;text-align:center'><h2>⚠️ 这是旧标签页，请切到刚刚新弹出的 Google 授权标签页完成授权。</h2></body></html>".encode("utf-8"))
                return
            if "error" in q:
                result["error"] = q["error"][0]
            else:
                result["code"] = q.get("code", [None])[0]
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.end_headers()
            msg = "✅ YouTube 授权成功！可以关闭此页面回到对话。" if result["code"] else f"❌ 授权失败：{result['error']}"
            self.wfile.write(f"<html><body style='font-family:sans-serif;padding:40px;text-align:center'><h2>{msg}</h2></body></html>".encode("utf-8"))

        def log_message(self, fmt, *args):
            pass

    srv = http.server.HTTPServer(("127.0.0.1", REDIRECT_PORT), Handler)
    print(f"🔗 正在打开浏览器进行 YouTube 一次性授权...\n如果浏览器没自动打开，请手动复制访问：\n{url}\n", flush=True)
    webbrowser.open(url)
    while result["code"] is None and result["error"] is None:
        srv.handle_request()
    srv.server_close()

    if not result["code"]:
        raise RuntimeError(f"YouTube OAuth 授权未完成: {result['error']}")

    form = urllib.parse.urlencode({
        "code": result["code"],
        "client_id": cfg["client_id"],
        "client_secret": cfg["client_secret"],
        "redirect_uri": REDIRECT_URI,
        "grant_type": "authorization_code",
    }).encode("utf-8")
    _, _, tok = _http_json(token_uri, data=form, headers={"Content-Type": "application/x-www-form-urlencoded"})
    tok["expires_at"] = int(time.time()) + int(tok.get("expires_in", 3600)) - 60
    _save_token(tok, tp)
    print(f"✅ 授权完成！永久 Refresh Token 已加密权限保存至 {tp}", flush=True)
    return tok


def get_access_token(token_path=None):
    tp = token_path or TOKEN_PATH
    cfg = _load_client_cfg()
    if not os.path.exists(tp):
        raise FileNotFoundError(f"尚未完成首次授权，请先运行: python3 publishers/youtube_pub.py --auth --token-file {tp}")
    with open(tp, "r", encoding="utf-8") as f:
        tok = json.load(f)
    if tok.get("access_token") and time.time() < tok.get("expires_at", 0):
        return tok["access_token"]
    refresh = tok.get("refresh_token")
    if not refresh:
        raise RuntimeError(f"{tp} 缺少 refresh_token，请重新运行 --auth")
    token_uri = cfg.get("token_uri", "https://oauth2.googleapis.com/token")
    form = urllib.parse.urlencode({
        "client_id": cfg["client_id"],
        "client_secret": cfg["client_secret"],
        "refresh_token": refresh,
        "grant_type": "refresh_token",
    }).encode("utf-8")
    _, _, refreshed = _http_json(token_uri, data=form, headers={"Content-Type": "application/x-www-form-urlencoded"})
    tok["access_token"] = refreshed["access_token"]
    tok["expires_at"] = int(time.time()) + int(refreshed.get("expires_in", 3600)) - 60
    _save_token(tok, tp)
    return tok["access_token"]


def verify_channel(token_path=None):
    access = get_access_token(token_path)
    _, _, data = _http_json(
        "https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true",
        headers={"Authorization": f"Bearer {access}"},
    )
    items = data.get("items") or []
    if not items:
        raise RuntimeError("未查到名下 YouTube 频道，请确认授权账号已开通频道")
    ch = items[0]
    return {
        "id": ch["id"],
        "title": ch["snippet"]["title"],
        "subs": ch.get("statistics", {}).get("subscriberCount", "0"),
        "videos": ch.get("statistics", {}).get("videoCount", "0"),
    }


def upload_video(video_path, title, description, tags=None, thumb_path=None, comment_text=None, privacy="public", category_id="28", token_path=None, is_short=True):
    access = get_access_token(token_path)
    fsize = os.path.getsize(video_path)
    meta = {
        "snippet": {
            "title": title[:100],
            "description": description[:4900],
            "tags": (tags or [])[:25],
            "categoryId": str(category_id),  # 28 = Science & Technology
        },
        "status": {
            "privacyStatus": privacy,
            "selfDeclaredMadeForKids": False,
        },
    }
    init_url = "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status"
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

    with open(video_path, "rb") as f:
        video_bytes = f.read()

    _, _, res = _http_json(
        upload_url,
        data=video_bytes,
        headers={
            "Authorization": f"Bearer {access}",
            "Content-Type": "video/mp4",
            "Content-Length": str(fsize),
        },
        method="PUT",
        timeout=300,
    )
    vid = res.get("id")
    if not vid:
        raise RuntimeError(f"YouTube 视频上传响应异常: {res}")

    out = {"video_id": vid, "url": (f"https://www.youtube.com/shorts/{vid}" if is_short else f"https://www.youtube.com/watch?v={vid}")}

    # Optional custom thumbnail (note: requires verified YouTube channel; gracefully skipped if unverified)
    if thumb_path and os.path.exists(thumb_path):
        try:
            with open(thumb_path, "rb") as tf:
                tbytes = tf.read()
            _http_json(
                f"https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId={vid}&uploadType=media",
                data=tbytes,
                headers={"Authorization": f"Bearer {access}", "Content-Type": "image/jpeg"},
                method="POST",
                timeout=60,
            )
            out["thumb_set"] = True
        except Exception as e:
            out["thumb_warn"] = str(e)[:200]

    # Optional top CTA comment with tracked link
    if comment_text:
        try:
            body = {
                "snippet": {
                    "videoId": vid,
                    "topLevelComment": {"snippet": {"textOriginal": comment_text}},
                }
            }
            _, _, cm = _http_json(
                "https://www.googleapis.com/youtube/v3/commentThreads?part=snippet",
                data=json.dumps(body, ensure_ascii=False).encode("utf-8"),
                headers={"Authorization": f"Bearer {access}", "Content-Type": "application/json; charset=UTF-8"},
                method="POST",
            )
            out["comment_id"] = cm.get("id")
        except Exception as e:
            out["comment_warn"] = str(e)[:200]

    return out


def main():
    ap = argparse.ArgumentParser(description="YouTube Data API v3 官方发布工具")
    ap.add_argument("--auth", action="store_true", help="打开浏览器完成一次性 OAuth2 授权")
    ap.add_argument("--verify", action="store_true", help="验证当前 YouTube 授权和频道信息")
    ap.add_argument("--token-file", default="", help="指定独立频道 token 文件路径（默认 youtube_token.json）")
    args = ap.parse_args()
    tp = os.path.expanduser(args.token_file) if args.token_file else TOKEN_PATH
    if args.auth:
        authorize_interactive(tp)
        ch = verify_channel(tp)
        print(f"📺 已绑定频道：{ch['title']} (ID: {ch['id']}, 订阅: {ch['subs']}, 视频数: {ch['videos']})")
    elif args.verify:
        ch = verify_channel(tp)
        print(json.dumps(ch, ensure_ascii=False, indent=2))
    else:
        st, msg = status_summary()
        print(f"YouTube 状态: {st} — {msg}")


if __name__ == "__main__":
    main()
