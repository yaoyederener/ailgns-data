#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
𝕏 X (Twitter) 官方 API v2 全自动短视频发布器（纯 Python 标准库，零外部依赖）

原生支持 2026 最新版 X API v2 OAuth 2.0（2026-12-01 起新建 App 仅支持 OAuth 2.0）：
  1. 自动刷新 OAuth 2.0 Access Token（并原子保存 X 轮换后的新 Refresh Token，chmod 600）
  2. 官方 X API v2 分片视频上传：
     - POST https://api.x.com/2/media/upload/initialize
     - POST https://api.x.com/2/media/upload/{id}/append (4MB 分片)
     - POST https://api.x.com/2/media/upload/{id}/finalize
     - GET  https://api.x.com/2/media/upload?command=STATUS&media_id={id} 轮询转码完成
  3. POST https://api.x.com/2/tweets 带 media_ids 发布原生视频推文
  4. 同时向后兼容老 App 的 OAuth 1.0a 4 密钥模式

凭证存放位置（默认，chmod 600）：
  ~/.ailgns-growth-studio/credentials/x_credentials.json
"""
import argparse
import base64
import hashlib
import hmac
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
X_CRED_PATH = os.path.join(CRED_DIR, "x_credentials.json")

AUTH_URL = "https://x.com/i/oauth2/authorize"
REDIRECT_PORT = 8766
REDIRECT_URI = f"http://127.0.0.1:{REDIRECT_PORT}/callback"
OAUTH2_SCOPES = ["tweet.read", "tweet.write", "users.read", "media.write", "offline.access"]
TOKEN_URL = "https://api.x.com/2/oauth2/token"
V2_MEDIA_INIT = "https://api.x.com/2/media/upload/initialize"
V2_MEDIA_BASE = "https://api.x.com/2/media/upload"
V1_UPLOAD_URL = "https://upload.twitter.com/1.1/media/upload.json"
TWEET_URL = "https://api.x.com/2/tweets"
ME_URL = "https://api.x.com/2/users/me"
CHUNK_SIZE = 4 * 1024 * 1024


def _pct(s):
    return urllib.parse.quote(str(s), safe="~")


def _save_creds(c):
    os.makedirs(CRED_DIR, exist_ok=True)
    tmp = X_CRED_PATH + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(c, f, indent=2, ensure_ascii=False)
    os.chmod(tmp, 0o600)
    os.replace(tmp, X_CRED_PATH)


def _load_creds():
    if not os.path.exists(X_CRED_PATH):
        raise FileNotFoundError(f"未找到 X API 凭证文件：{X_CRED_PATH}")
    with open(X_CRED_PATH, "r", encoding="utf-8") as f:
        c = json.load(f)
    # OAuth 2.0 mode (2026+ apps)
    if c.get("refresh_token") and c.get("client_id") and c.get("client_secret"):
        return c, "oauth2"
    # Legacy OAuth 1.0a mode
    if all(c.get(k) and not str(c.get(k)).startswith("YOUR_") for k in ("api_key", "api_secret", "access_token", "access_token_secret")):
        return c, "oauth1"
    raise ValueError("x_credentials.json 尚未填入有效的 OAuth 2.0 或 OAuth 1.0a 凭证")


def is_configured():
    try:
        _load_creds()
        return True
    except Exception:
        return False


def status_summary():
    try:
        c, mode = _load_creds()
        scopes = c.get("oauth2_scopes") or []
        if mode == "oauth2":
            has_mw = "media.write" in scopes if scopes else True
            note = "（已含 media.write 视频上传权限）" if has_mw else "（⚠️ 缺少 media.write 权限，无法传视频）"
            return "ready", f"X API v2 OAuth 2.0 凭证与自动续期已就绪 {note}"
        return "ready", "X API OAuth 1.0a 凭证已就绪"
    except Exception:
        if os.path.exists(X_CRED_PATH):
            return "incomplete", f"已存在模板但尚未填入真实密钥：{X_CRED_PATH}"
        return "missing", f"待填入 {X_CRED_PATH}"


def _build_multipart(fields, file_field, fname, fbytes):
    boundary = "----AiLGNSBoundary" + secrets.token_hex(8)
    parts = []
    for k, v in (fields or {}).items():
        parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode("utf-8"))
    parts.append(
        f'--{boundary}\r\nContent-Disposition: form-data; name="{file_field}"; filename="{fname}"\r\n'
        f'Content-Type: application/octet-stream\r\n\r\n'.encode("utf-8") + fbytes + b"\r\n"
    )
    parts.append(f"--{boundary}--\r\n".encode("utf-8"))
    return b"".join(parts), f"multipart/form-data; boundary={boundary}"


def _http_call(method, url, headers=None, data=None, timeout=120):
    hdrs = {"User-Agent": "AiLGNS-Growth-Studio/2.0"}
    if headers:
        hdrs.update(headers)
    req = urllib.request.Request(url, data=data, headers=hdrs, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            body = r.read().decode("utf-8", errors="replace")
            return r.status, (json.loads(body) if body.strip() else {})
    except urllib.error.HTTPError as e:
        err_body = e.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"X API HTTP {e.code} ({method} {url}): {err_body[:600]}") from e


# ---------------------------------------------------------------------------
# OAuth 2.0 (2026 X API v2) with automatic refresh token rotation
# ---------------------------------------------------------------------------
def _refresh_oauth2(creds):
    basic = base64.b64encode(f"{creds['client_id']}:{creds['client_secret']}".encode("utf-8")).decode("ascii")
    form = urllib.parse.urlencode({
        "grant_type": "refresh_token",
        "refresh_token": creds["refresh_token"],
    }).encode("utf-8")
    _, tok = _http_call(
        "POST",
        TOKEN_URL,
        headers={
            "Authorization": f"Basic {basic}",
            "Content-Type": "application/x-www-form-urlencoded",
        },
        data=form,
        timeout=30,
    )
    creds["access_token"] = tok["access_token"]
    if tok.get("refresh_token"):
        creds["refresh_token"] = tok["refresh_token"]
    if tok.get("scope"):
        creds["oauth2_scopes"] = tok["scope"].split()
    creds["expires_at"] = int(time.time()) + int(tok.get("expires_in", 7200)) - 120
    _save_creds(creds)
    return creds["access_token"]


def _get_oauth2_bearer(creds, force_refresh=False):
    if not force_refresh and creds.get("access_token") and time.time() < creds.get("expires_at", 0):
        return creds["access_token"]
    return _refresh_oauth2(creds)


def _req_oauth2(method, url, creds, json_body=None, multipart=None, timeout=120):
    token = _get_oauth2_bearer(creds)
    for attempt in range(2):
        headers = {"Authorization": f"Bearer {token}"}
        data = None
        if json_body is not None:
            headers["Content-Type"] = "application/json"
            data = json.dumps(json_body, ensure_ascii=False).encode("utf-8")
        elif multipart is not None:
            data, ctype = _build_multipart(multipart["fields"], "media", multipart["file"][0], multipart["file"][1])
            headers["Content-Type"] = ctype
        try:
            return _http_call(method, url, headers=headers, data=data, timeout=timeout)
        except RuntimeError as e:
            if attempt == 0 and "HTTP 401" in str(e):
                token = _get_oauth2_bearer(creds, force_refresh=True)
                continue
            raise


def _upload_video_v2(video_path, creds):
    total_bytes = os.path.getsize(video_path)
    # 1. Initialize
    _, init_res = _req_oauth2("POST", V2_MEDIA_INIT, creds, json_body={
        "media_type": "video/mp4",
        "total_bytes": total_bytes,
        "media_category": "tweet_video",
    })
    payload = init_res.get("data") or init_res
    media_id = str(payload.get("id") or payload.get("media_id_string"))
    if not media_id or media_id == "None":
        raise RuntimeError(f"X v2 media initialize 未返回 id: {init_res}")

    # 2. Append chunks
    with open(video_path, "rb") as f:
        seg = 0
        while True:
            chunk = f.read(CHUNK_SIZE)
            if not chunk:
                break
            _req_oauth2(
                "POST",
                f"{V2_MEDIA_BASE}/{media_id}/append",
                creds,
                multipart={"fields": {"segment_index": str(seg)}, "file": (os.path.basename(video_path), chunk)},
                timeout=180,
            )
            seg += 1

    # 3. Finalize
    _, fin_res = _req_oauth2("POST", f"{V2_MEDIA_BASE}/{media_id}/finalize", creds)
    fin_data = fin_res.get("data") or fin_res

    # 4. Poll processing_info
    proc = fin_data.get("processing_info")
    deadline = time.time() + 180
    while proc and proc.get("state") in ("pending", "in_progress"):
        if time.time() > deadline:
            raise RuntimeError("X v2 视频后台转码超时")
        wait_s = max(2, min(15, int(proc.get("check_after_secs", 4))))
        time.sleep(wait_s)
        _, st_res = _req_oauth2("GET", f"{V2_MEDIA_BASE}?command=STATUS&media_id={media_id}", creds)
        st_data = st_res.get("data") or st_res
        proc = st_data.get("processing_info")

    if proc and proc.get("state") == "failed":
        raise RuntimeError(f"X v2 视频处理失败: {proc.get('error')}")
    return media_id


# ---------------------------------------------------------------------------
# Legacy OAuth 1.0a fallback
# ---------------------------------------------------------------------------
def _oauth1_header(method, url, creds, extra_params=None):
    parsed = urllib.parse.urlsplit(url)
    base_url = f"{parsed.scheme}://{parsed.netloc}{parsed.path}"
    query_params = urllib.parse.parse_qsl(parsed.query, keep_blank_values=True)
    oauth_params = {
        "oauth_consumer_key": creds["api_key"],
        "oauth_nonce": secrets.token_hex(16),
        "oauth_signature_method": "HMAC-SHA1",
        "oauth_timestamp": str(int(time.time())),
        "oauth_token": creds["access_token"],
        "oauth_version": "1.0",
    }
    sig_params = list(query_params) + list(oauth_params.items())
    if extra_params:
        sig_params.extend(extra_params.items())
    encoded = sorted((_pct(k), _pct(v)) for k, v in sig_params)
    param_str = "&".join(f"{k}={v}" for k, v in encoded)
    base_string = "&".join([method.upper(), _pct(base_url), _pct(param_str)])
    signing_key = f"{_pct(creds['api_secret'])}&{_pct(creds['access_token_secret'])}"
    digest = hmac.new(signing_key.encode("utf-8"), base_string.encode("utf-8"), hashlib.sha1).digest()
    oauth_params["oauth_signature"] = base64.b64encode(digest).decode("ascii")
    return "OAuth " + ", ".join(f'{_pct(k)}="{_pct(v)}"' for k, v in sorted(oauth_params.items()))


def _req_oauth1(method, url, creds, form_params=None, json_body=None, multipart=None, timeout=120):
    headers = {}
    data = None
    if form_params is not None:
        headers["Authorization"] = _oauth1_header(method, url, creds, extra_params=form_params)
        headers["Content-Type"] = "application/x-www-form-urlencoded"
        data = urllib.parse.urlencode(form_params).encode("utf-8")
    elif multipart is not None:
        data, ctype = _build_multipart(multipart["fields"], "media", multipart["file"][0], multipart["file"][1])
        headers["Authorization"] = _oauth1_header(method, url, creds)
        headers["Content-Type"] = ctype
    elif json_body is not None:
        headers["Authorization"] = _oauth1_header(method, url, creds)
        headers["Content-Type"] = "application/json"
        data = json.dumps(json_body, ensure_ascii=False).encode("utf-8")
    else:
        headers["Authorization"] = _oauth1_header(method, url, creds)
    return _http_call(method, url, headers=headers, data=data, timeout=timeout)


def _upload_video_v1(video_path, creds):
    total_bytes = os.path.getsize(video_path)
    _, init_res = _req_oauth1("POST", V1_UPLOAD_URL, creds, form_params={
        "command": "INIT", "total_bytes": str(total_bytes), "media_type": "video/mp4", "media_category": "tweet_video",
    })
    media_id = str(init_res["media_id_string"])
    with open(video_path, "rb") as f:
        seg = 0
        while True:
            chunk = f.read(CHUNK_SIZE)
            if not chunk:
                break
            _req_oauth1("POST", V1_UPLOAD_URL, creds, multipart={
                "fields": {"command": "APPEND", "media_id": media_id, "segment_index": str(seg)},
                "file": (os.path.basename(video_path), chunk),
            }, timeout=180)
            seg += 1
    _, fin_res = _req_oauth1("POST", V1_UPLOAD_URL, creds, form_params={"command": "FINALIZE", "media_id": media_id})
    proc = fin_res.get("processing_info")
    deadline = time.time() + 180
    while proc and proc.get("state") in ("pending", "in_progress"):
        if time.time() > deadline:
            raise RuntimeError("X v1 视频后台转码超时")
        time.sleep(max(2, min(15, int(proc.get("check_after_secs", 4)))))
        _, st_res = _req_oauth1("GET", f"{V1_UPLOAD_URL}?command=STATUS&media_id={media_id}", creds)
        proc = st_res.get("processing_info")
    if proc and proc.get("state") == "failed":
        raise RuntimeError(f"X v1 视频处理失败: {proc.get('error')}")
    return media_id


# ---------------------------------------------------------------------------
# Unified Public API
# ---------------------------------------------------------------------------
def verify_account():
    creds, mode = _load_creds()
    if mode == "oauth2":
        _, res = _req_oauth2("GET", ME_URL, creds)
    else:
        _, res = _req_oauth1("GET", ME_URL, creds)
    data = res.get("data") or res
    data["_auth_mode"] = mode
    data["_scopes"] = creds.get("oauth2_scopes") or []
    return data


def post_text_tweet(text):
    creds, mode = _load_creds()
    if mode == "oauth2":
        _, res = _req_oauth2("POST", TWEET_URL, creds, json_body={"text": text})
    else:
        _, res = _req_oauth1("POST", TWEET_URL, creds, json_body={"text": text})
    tid = (res.get("data") or {}).get("id")
    if not tid:
        raise RuntimeError(f"X 发推响应异常: {res}")
    return {"tweet_id": tid, "url": f"https://x.com/i/web/status/{tid}"}


def post_video_tweet(video_path, text):
    creds, mode = _load_creds()
    if mode == "oauth2":
        media_id = _upload_video_v2(video_path, creds)
        _, res = _req_oauth2("POST", TWEET_URL, creds, json_body={"text": text, "media": {"media_ids": [media_id]}})
    else:
        media_id = _upload_video_v1(video_path, creds)
        _, res = _req_oauth1("POST", TWEET_URL, creds, json_body={"text": text, "media": {"media_ids": [media_id]}})
    tid = (res.get("data") or {}).get("id")
    if not tid:
        raise RuntimeError(f"X 发推响应异常: {res}")
    return {"tweet_id": tid, "media_id": media_id, "url": f"https://x.com/i/web/status/{tid}"}


def authorize_oauth2_interactive():
    creds, _ = _load_creds()
    cid, csec = creds.get("client_id"), creds.get("client_secret")
    if not cid or not csec:
        raise RuntimeError("x_credentials.json 缺少 client_id / client_secret")

    verifier = secrets.token_urlsafe(48)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode("ascii")).digest()).rstrip(b"=").decode("ascii")
    state = secrets.token_urlsafe(16)
    params = {
        "response_type": "code",
        "client_id": cid,
        "redirect_uri": REDIRECT_URI,
        "scope": " ".join(OAUTH2_SCOPES),
        "state": state,
        "code_challenge": challenge,
        "code_challenge_method": "S256",
    }
    url = f"{AUTH_URL}?{urllib.parse.urlencode(params)}"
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
                self.wfile.write("<html><body style='font-family:sans-serif;padding:40px;text-align:center'><h2>⚠️ 这是旧标签页，请切到刚弹出的 X 授权页完成授权。</h2></body></html>".encode("utf-8"))
                return
            if "error" in q:
                result["error"] = q["error"][0]
            else:
                result["code"] = q.get("code", [None])[0]
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.end_headers()
            msg = "✅ X (Twitter) 视频发布授权成功！可以关闭此页面回到终端。" if result["code"] else f"❌ 授权失败：{result['error']}"
            self.wfile.write(f"<html><body style='font-family:sans-serif;padding:40px;text-align:center'><h2>{msg}</h2></body></html>".encode("utf-8"))

        def log_message(self, fmt, *args):
            pass

    srv = http.server.HTTPServer(("127.0.0.1", REDIRECT_PORT), Handler)
    print(f"🔗 正在打开浏览器进行 X (Twitter) OAuth 2.0（含视频上传 media.write）一次性授权...\n如果浏览器没自动打开，请手动访问：\n{url}\n", flush=True)
    webbrowser.open(url)
    while result["code"] is None and result["error"] is None:
        srv.handle_request()
    srv.server_close()

    if not result["code"]:
        raise RuntimeError(f"X OAuth 2.0 授权未完成: {result['error']}")

    basic = base64.b64encode(f"{cid}:{csec}".encode("utf-8")).decode("ascii")
    form = urllib.parse.urlencode({
        "code": result["code"],
        "grant_type": "authorization_code",
        "redirect_uri": REDIRECT_URI,
        "code_verifier": verifier,
    }).encode("utf-8")
    _, tok = _http_call(
        "POST",
        TOKEN_URL,
        headers={"Authorization": f"Basic {basic}", "Content-Type": "application/x-www-form-urlencoded"},
        data=form,
        timeout=30,
    )
    creds["auth_type"] = "oauth2"
    creds["access_token"] = tok["access_token"]
    if tok.get("refresh_token"):
        creds["refresh_token"] = tok["refresh_token"]
    creds["oauth2_scopes"] = (tok.get("scope") or " ".join(OAUTH2_SCOPES)).split()
    creds["expires_at"] = int(time.time()) + int(tok.get("expires_in", 7200)) - 120
    _save_creds(creds)
    print(f"✅ X 授权完成！含 media.write 权限的自动续期凭证已安全保存至 {X_CRED_PATH}", flush=True)
    return creds


def main():
    ap = argparse.ArgumentParser(description="X (Twitter) 官方视频发布工具（支持 OAuth 2.0 & OAuth 1.0a）")
    ap.add_argument("--auth", action="store_true", help="打开浏览器完成 OAuth 2.0（含 media.write 视频权限）一次性授权")
    ap.add_argument("--verify", action="store_true", help="验证当前 X API 凭证与账号")
    ap.add_argument("--init-template", action="store_true", help="生成空白凭证模板文件")
    args = ap.parse_args()
    if args.auth:
        authorize_oauth2_interactive()
        u = verify_account()
        print(f"𝕏 已绑定账号：@{u.get('username')} ({u.get('name')}, ID: {u.get('id')}, Scopes: {u.get('_scopes')})", flush=True)
    elif args.init_template:
        os.makedirs(CRED_DIR, exist_ok=True)
        if not os.path.exists(X_CRED_PATH):
            _save_creds({
                "auth_type": "oauth2",
                "client_id": "YOUR_OAUTH2_CLIENT_ID",
                "client_secret": "YOUR_OAUTH2_CLIENT_SECRET",
                "access_token": "YOUR_OAUTH2_ACCESS_TOKEN",
                "refresh_token": "YOUR_OAUTH2_REFRESH_TOKEN",
            })
        print(f"模板已就绪：{X_CRED_PATH}")
    elif args.verify:
        u = verify_account()
        print(f"𝕏 已验证账号：@{u.get('username')} ({u.get('name')}, ID: {u.get('id')}, 模式: {u.get('_auth_mode')}, Scopes: {u.get('_scopes')})")
    else:
        st, msg = status_summary()
        print(f"X 状态: {st} — {msg}")


if __name__ == "__main__":
    main()
