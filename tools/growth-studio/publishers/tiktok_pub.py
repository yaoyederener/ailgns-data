#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
🎵 TikTok 无人值守全自动公开发布器（基于已过 TikTok 官方审核的 Zernio REST API v1）

全自动流程（纯 Python 标准库，零外部依赖）：
  1. 自动将本地 9:16 高清 MP4 推送到香港 CN2 静态目录 `/var/www/ailgns-tutorials/shorts/{slug}.mp4`
     （通过现成 HTTPS 直链 `https://ailgns.dev/tutorials/shorts/{slug}.mp4` 供 Zernio 高速拉取）
  2. 调用 Zernio `POST https://zernio.com/api/v1/posts` 执行 TikTok 官方公开发布 (`PUBLIC_TO_EVERYONE`)
  3. 支持 `--verify` 自动读取并缓存已绑定的 TikTok `accountId` 与用户名

凭证存放位置（默认，chmod 600）：
  ~/.ailgns-growth-studio/credentials/tiktok_zernio.json
"""
import argparse
import json
import os
import subprocess
import urllib.error
import urllib.request

STUDIO_HOME = os.environ.get("AILGNS_GROWTH_HOME", os.path.expanduser("~/.ailgns-growth-studio"))
CRED_DIR = os.path.join(STUDIO_HOME, "credentials")
TIKTOK_CRED_PATH = os.path.join(CRED_DIR, "tiktok_zernio.json")

API_BASE = os.environ.get("ZERNIO_API_BASE", "https://zernio.com/api/v1")
HK_HOST = os.environ.get("AILGNS_HK_HOST", "root@191.222.216.149")
HK_SHORTS_DIR = "/var/www/ailgns-tutorials/shorts"
PUBLIC_SHORTS_BASE = "https://ailgns.dev/tutorials/shorts"


def _save_creds(c):
    os.makedirs(CRED_DIR, exist_ok=True)
    tmp = TIKTOK_CRED_PATH + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(c, f, indent=2, ensure_ascii=False)
    os.chmod(tmp, 0o600)
    os.replace(tmp, TIKTOK_CRED_PATH)


def _load_creds():
    if not os.path.exists(TIKTOK_CRED_PATH):
        raise FileNotFoundError(f"未找到 Zernio TikTok 凭证：{TIKTOK_CRED_PATH}")
    with open(TIKTOK_CRED_PATH, "r", encoding="utf-8") as f:
        c = json.load(f)
    if not c.get("api_key") or str(c["api_key"]).startswith("YOUR_"):
        raise ValueError("tiktok_zernio.json 尚未填入有效的 Zernio API Key")
    return c


def is_configured():
    try:
        _load_creds()
        return True
    except Exception:
        return False


def status_summary():
    try:
        c = _load_creds()
        uname = c.get("username") or c.get("account_id") or "待首次 verify"
        return "ready", f"Zernio TikTok API 已就绪（账号: {uname}）"
    except Exception:
        return "missing", f"待在 zernio.com 绑定 TikTok 并保存 API Key 至 {TIKTOK_CRED_PATH}"


def _api(method, path, api_key, json_body=None, timeout=60):
    url = f"{API_BASE.rstrip('/')}/{path.lstrip('/')}"
    headers = {
        "Authorization": f"Bearer {api_key}",
        "User-Agent": "AiLGNS-Growth-Studio/2.0",
    }
    data = None
    if json_body is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(json_body, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            body = r.read().decode("utf-8", errors="replace")
            return r.status, (json.loads(body) if body.strip() else {})
    except urllib.error.HTTPError as e:
        err_body = e.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"Zernio API HTTP {e.code} ({method} {url}): {err_body[:600]}") from e


def verify_account():
    c = _load_creds()
    _, res = _api("GET", "/accounts", c["api_key"])
    accounts = res.get("accounts") or res.get("data") or (res if isinstance(res, list) else [])
    tt = None
    for a in accounts:
        plat = str(a.get("platform") or "").lower()
        if plat == "tiktok":
            tt = a
            break
    if not tt:
        raise RuntimeError(f"Zernio 中暂未发现已连接的 TikTok 账号（当前已连平台：{[a.get('platform') for a in accounts]}）")
    acc_id = str(tt.get("_id") or tt.get("id") or tt.get("accountId") or "")
    uname = tt.get("username") or tt.get("displayName") or tt.get("name") or acc_id
    if acc_id:
        c["account_id"] = acc_id
        c["username"] = uname
        _save_creds(c)
    return {"account_id": acc_id, "username": uname, "raw_platform": tt.get("platform")}


def stage_video_to_hk(video_path, slug):
    fname = f"{slug}.mp4"
    subprocess.run(["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=15", HK_HOST, f"mkdir -p {HK_SHORTS_DIR}"], check=True)
    subprocess.run(
        ["scp", "-o", "BatchMode=yes", "-o", "ConnectTimeout=15", video_path, f"{HK_HOST}:{HK_SHORTS_DIR}/{fname}.tmp"],
        check=True,
    )
    subprocess.run(
        ["ssh", "-o", "BatchMode=yes", HK_HOST, f"chmod 644 {HK_SHORTS_DIR}/{fname}.tmp && mv {HK_SHORTS_DIR}/{fname}.tmp {HK_SHORTS_DIR}/{fname}"],
        check=True,
    )
    public_url = f"{PUBLIC_SHORTS_BASE}/{fname}"
    req = urllib.request.Request(public_url, method="HEAD", headers={"User-Agent": "AiLGNS-Growth-Studio/2.0"})
    with urllib.request.urlopen(req, timeout=20) as r:
        if r.status != 200:
            raise RuntimeError(f"香港机视频直链校验失败 HTTP {r.status}: {public_url}")
    return public_url


def post_video(video_path, caption, slug):
    c = _load_creds()
    if not c.get("account_id"):
        verify_account()
        c = _load_creds()
    acc_id = c["account_id"]
    public_url = stage_video_to_hk(video_path, slug)

    payload = {
        "content": caption[:2100],
        "mediaItems": [{"type": "video", "url": public_url}],
        "platforms": [{"platform": "tiktok", "accountId": acc_id}],
        "tiktokSettings": {
            "privacy_level": "PUBLIC_TO_EVERYONE",
            "allow_comment": True,
            "allow_duet": True,
            "allow_stitch": True,
            "content_preview_confirmed": True,
            "express_consent_given": True,
        },
        "publishNow": True,
    }
    _, res = _api("POST", "/posts", c["api_key"], json_body=payload, timeout=120)
    post_obj = res.get("post") or res.get("data") or res
    pid = str(post_obj.get("_id") or post_obj.get("id") or "")
    plat_url = ""
    for p in post_obj.get("platforms") or []:
        if str(p.get("platform") or "").lower() == "tiktok":
            plat_url = p.get("platformPostUrl") or p.get("postUrl") or p.get("url") or ""
    return {
        "post_id": pid,
        "media_url": public_url,
        "url": plat_url or f"https://www.tiktok.com/@{str(c.get('username') or '').lstrip('@')}",
        "status": post_obj.get("status") or "published",
    }


def main():
    ap = argparse.ArgumentParser(description="TikTok 全自动公开发布器 (Zernio API v1)")
    ap.add_argument("--verify", action="store_true", help="验证 Zernio API Key 并读取已绑定的 TikTok 账号")
    args = ap.parse_args()
    if args.verify:
        info = verify_account()
        print(f"🎵 已验证 TikTok 账号：{info['username']} (account_id: {info['account_id']})")
    else:
        st, msg = status_summary()
        print(f"TikTok 状态: {st} — {msg}")


if __name__ == "__main__":
    main()
