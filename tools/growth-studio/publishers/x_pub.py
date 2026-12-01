#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
𝕏 X (Twitter) 官方 API 全自动短视频发布器（纯 Python 标准库，零外部依赖）

实现完整的官方流程：
  1. RFC 5849 OAuth 1.0a HMAC-SHA1 请求签名
  2. v1.1 Chunked Media Upload (INIT → 4MB APPEND → FINALIZE → STATUS 轮询完成)
  3. v2 POST https://api.x.com/2/tweets 带 media_ids 发布带原生视频的推文

凭证存放位置（默认，chmod 600）：
  ~/.ailgns-growth-studio/credentials/x_credentials.json
  格式示例：
  {
    "api_key": "你的 Consumer API Key",
    "api_secret": "你的 Consumer API Secret",
    "access_token": "你的 Access Token（需 Read and Write 权限）",
    "access_token_secret": "你的 Access Token Secret"
  }
"""
import argparse
import base64
import hashlib
import hmac
import json
import os
import secrets
import time
import urllib.error
import urllib.parse
import urllib.request

STUDIO_HOME = os.environ.get("AILGNS_GROWTH_HOME", os.path.expanduser("~/.ailgns-growth-studio"))
CRED_DIR = os.path.join(STUDIO_HOME, "credentials")
X_CRED_PATH = os.path.join(CRED_DIR, "x_credentials.json")

UPLOAD_URL = "https://upload.twitter.com/1.1/media/upload.json"
TWEET_URL = "https://api.x.com/2/tweets"
ME_URL = "https://api.x.com/2/users/me"
CHUNK_SIZE = 4 * 1024 * 1024


def _pct(s):
    return urllib.parse.quote(str(s), safe="~")


def _load_creds():
    if not os.path.exists(X_CRED_PATH):
        raise FileNotFoundError(
            f"未找到 X API 凭证文件：{X_CRED_PATH}\n"
            "请在 developer.x.com 创建 Read+Write 应用并将 4 个 Key 保存到该 JSON 文件。"
        )
    with open(X_CRED_PATH, "r", encoding="utf-8") as f:
        c = json.load(f)
    for k in ("api_key", "api_secret", "access_token", "access_token_secret"):
        if not c.get(k) or str(c.get(k)).startswith("YOUR_"):
            raise ValueError(f"x_credentials.json 缺少有效字段: {k}")
    return c


def is_configured():
    try:
        _load_creds()
        return True
    except Exception:
        return False


def status_summary():
    if is_configured():
        return "ready", "X API OAuth 1.0a 4项凭证已就绪"
    if os.path.exists(X_CRED_PATH):
        return "incomplete", f"已存在模板但尚未填入真实密钥：{X_CRED_PATH}"
    return "missing", f"待填入 {X_CRED_PATH}"


def _oauth_header(method, url, creds, extra_params=None):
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

    header_val = ", ".join(f'{_pct(k)}="{_pct(v)}"' for k, v in sorted(oauth_params.items()))
    return f"OAuth {header_val}"


def _req(method, url, creds, form_params=None, json_body=None, multipart=None, timeout=120):
    headers = {"User-Agent": "AiLGNS-Growth-Studio/1.0"}
    data = None

    if form_params is not None:
        headers["Authorization"] = _oauth_header(method, url, creds, extra_params=form_params)
        headers["Content-Type"] = "application/x-www-form-urlencoded"
        data = urllib.parse.urlencode(form_params).encode("utf-8")
    elif multipart is not None:
        boundary = "----AiLGNSBoundary" + secrets.token_hex(8)
        parts = []
        for k, v in multipart["fields"].items():
            parts.append(f"--{boundary}\r\nContent-Disposition: form-data; name=\"{k}\"\r\n\r\n{v}\r\n".encode("utf-8"))
        fname, fbytes = multipart["file"]
        parts.append(
            f"--{boundary}\r\nContent-Disposition: form-data; name=\"media\"; filename=\"{fname}\"\r\n"
            f"Content-Type: application/octet-stream\r\n\r\n".encode("utf-8") + fbytes + b"\r\n"
        )
        parts.append(f"--{boundary}--\r\n".encode("utf-8"))
        data = b"".join(parts)
        headers["Authorization"] = _oauth_header(method, url, creds)
        headers["Content-Type"] = f"multipart/form-data; boundary={boundary}"
    elif json_body is not None:
        headers["Authorization"] = _oauth_header(method, url, creds)
        headers["Content-Type"] = "application/json"
        data = json.dumps(json_body, ensure_ascii=False).encode("utf-8")
    else:
        headers["Authorization"] = _oauth_header(method, url, creds)

    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            body = r.read().decode("utf-8", errors="replace")
            return r.status, (json.loads(body) if body.strip() else {})
    except urllib.error.HTTPError as e:
        err_body = e.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"X API HTTP {e.code}: {err_body[:600]}") from e


def verify_account():
    creds = _load_creds()
    _, res = _req("GET", ME_URL, creds)
    return res.get("data") or res


def upload_video_media(video_path, creds):
    total_bytes = os.path.getsize(video_path)
    # 1. INIT
    _, init_res = _req("POST", UPLOAD_URL, creds, form_params={
        "command": "INIT",
        "total_bytes": str(total_bytes),
        "media_type": "video/mp4",
        "media_category": "tweet_video",
    })
    media_id = str(init_res["media_id_string"])

    # 2. APPEND chunks
    with open(video_path, "rb") as f:
        seg = 0
        while True:
            chunk = f.read(CHUNK_SIZE)
            if not chunk:
                break
            _req("POST", UPLOAD_URL, creds, multipart={
                "fields": {"command": "APPEND", "media_id": media_id, "segment_index": str(seg)},
                "file": (os.path.basename(video_path), chunk),
            }, timeout=180)
            seg += 1

    # 3. FINALIZE
    _, fin_res = _req("POST", UPLOAD_URL, creds, form_params={
        "command": "FINALIZE",
        "media_id": media_id,
    })

    # 4. Poll processing_info if async transcode
    proc = fin_res.get("processing_info")
    deadline = time.time() + 180
    while proc and proc.get("state") in ("pending", "in_progress"):
        if time.time() > deadline:
            raise RuntimeError("X 视频后台转码超时")
        wait_s = max(2, min(15, int(proc.get("check_after_secs", 4))))
        time.sleep(wait_s)
        st_url = f"{UPLOAD_URL}?command=STATUS&media_id={media_id}"
        _, st_res = _req("GET", st_url, creds)
        proc = st_res.get("processing_info")

    if proc and proc.get("state") == "failed":
        raise RuntimeError(f"X 视频处理失败: {proc.get('error')}")
    return media_id


def post_video_tweet(video_path, text):
    creds = _load_creds()
    media_id = upload_video_media(video_path, creds)
    _, res = _req("POST", TWEET_URL, creds, json_body={
        "text": text,
        "media": {"media_ids": [media_id]},
    })
    tid = (res.get("data") or {}).get("id")
    if not tid:
        raise RuntimeError(f"X 发推响应异常: {res}")
    return {"tweet_id": tid, "media_id": media_id, "url": f"https://x.com/i/web/status/{tid}"}


def main():
    ap = argparse.ArgumentParser(description="X (Twitter) 官方视频发布工具")
    ap.add_argument("--verify", action="store_true", help="测试当前 X API 凭证并显示绑定账号")
    ap.add_argument("--init-template", action="store_true", help="生成空白凭证模板文件")
    args = ap.parse_args()
    if args.init_template:
        os.makedirs(CRED_DIR, exist_ok=True)
        if not os.path.exists(X_CRED_PATH):
            with open(X_CRED_PATH, "w", encoding="utf-8") as f:
                json.dump({
                    "api_key": "YOUR_CONSUMER_API_KEY",
                    "api_secret": "YOUR_CONSUMER_API_SECRET",
                    "access_token": "YOUR_ACCESS_TOKEN_READ_WRITE",
                    "access_token_secret": "YOUR_ACCESS_TOKEN_SECRET",
                }, f, indent=2, ensure_ascii=False)
            os.chmod(X_CRED_PATH, 0o600)
        print(f"模板已就绪：{X_CRED_PATH}")
    elif args.verify:
        u = verify_account()
        print(f"𝕏 已验证账号：@{u.get('username')} ({u.get('name')}, ID: {u.get('id')})")
    else:
        st, msg = status_summary()
        print(f"X 状态: {st} — {msg}")


if __name__ == "__main__":
    main()
