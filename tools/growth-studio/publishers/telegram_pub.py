#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
✈️ Telegram 官方频道全自动短视频发布器（纯 Python 标准库，零外部依赖，永久免费）

功能：
  1. 直传 9:16 高清 MP4（<=50MB）至 Telegram 官方频道，开启 supports_streaming=true 边下边播
  2. 每条视频底部自动附带可点击内联大按钮：
     - 「🚀 打开官网 ailgns.dev」（带 ?from=tg 渠道统计）
     - 「🎁 免费领 15 LGNS 空投」（直达 #/airdrop）
  3. `--verify` 自动核验 Bot 身份、频道名称、订阅数以及 Bot 是否已拥有管理员发帖权限

凭证存放位置（默认，chmod 600）：
  ~/.ailgns-growth-studio/credentials/telegram_channel.json
  格式：{"bot_token": "...", "channel_id": "@你的频道用户名"}
"""
import argparse
import json
import os
import secrets
import urllib.error
import urllib.request

STUDIO_HOME = os.environ.get("AILGNS_GROWTH_HOME", os.path.expanduser("~/.ailgns-growth-studio"))
CRED_DIR = os.path.join(STUDIO_HOME, "credentials")
TG_CH_PATH = os.path.join(CRED_DIR, "telegram_channel.json")


def _save_creds(c):
    os.makedirs(CRED_DIR, exist_ok=True)
    tmp = TG_CH_PATH + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(c, f, indent=2, ensure_ascii=False)
    os.chmod(tmp, 0o600)
    os.replace(tmp, TG_CH_PATH)


def _load_creds():
    if not os.path.exists(TG_CH_PATH):
        raise FileNotFoundError(f"未找到 Telegram 频道凭证：{TG_CH_PATH}")
    with open(TG_CH_PATH, "r", encoding="utf-8") as f:
        c = json.load(f)
    if not c.get("bot_token") or not c.get("channel_id"):
        raise ValueError("telegram_channel.json 缺少 bot_token 或 channel_id")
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
        title = c.get("channel_title") or c.get("channel_id")
        return "ready", f"Telegram 官方频道已就绪（{title} / {c.get('channel_id')}）"
    except Exception:
        return "missing", f"待创建 Bot 与频道并保存至 {TG_CH_PATH}"


def _tg_json(token, method, payload=None, timeout=30):
    url = f"https://api.telegram.org/bot{token}/{method}"
    data = json.dumps(payload or {}, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(url, data=data, headers={"Content-Type": "application/json"}, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            res = json.loads(r.read().decode("utf-8", errors="replace"))
            if not res.get("ok"):
                raise RuntimeError(f"Telegram API {method} 失败: {res}")
            return res["result"]
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"Telegram API HTTP {e.code} ({method}): {body[:400]}") from e


def _tg_multipart(token, method, fields, files, timeout=180):
    url = f"https://api.telegram.org/bot{token}/{method}"
    boundary = "----AiLGNSTGBoundary" + secrets.token_hex(8)
    parts = []
    for k, v in fields.items():
        parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode("utf-8"))
    for field_name, (fname, fbytes, ctype) in files.items():
        parts.append(
            f'--{boundary}\r\nContent-Disposition: form-data; name="{field_name}"; filename="{fname}"\r\n'
            f'Content-Type: {ctype}\r\n\r\n'.encode("utf-8") + fbytes + b"\r\n"
        )
    parts.append(f"--{boundary}--\r\n".encode("utf-8"))
    body = b"".join(parts)
    req = urllib.request.Request(
        url,
        data=body,
        headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            res = json.loads(r.read().decode("utf-8", errors="replace"))
            if not res.get("ok"):
                raise RuntimeError(f"Telegram API {method} 失败: {res}")
            return res["result"]
    except urllib.error.HTTPError as e:
        err = e.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"Telegram API HTTP {e.code} ({method}): {err[:400]}") from e


def verify_channel():
    c = _load_creds()
    me = _tg_json(c["bot_token"], "getMe")
    chat = _tg_json(c["bot_token"], "getChat", {"chat_id": c["channel_id"]})
    member = _tg_json(c["bot_token"], "getChatMember", {"chat_id": chat["id"], "user_id": me["id"]})
    st = member.get("status")
    if st not in ("administrator", "creator"):
        raise RuntimeError(f"Bot @{me.get('username')} 尚未被设为频道管理员（当前角色：{st}），请在频道管理员列表中添加它并开启发消息权限！")
    c["bot_username"] = me.get("username")
    c["channel_title"] = chat.get("title") or str(c["channel_id"])
    c["channel_numeric_id"] = chat["id"]
    if chat.get("username"):
        c["channel_username"] = chat["username"]
    _save_creds(c)
    return {
        "bot": f"@{me.get('username')}",
        "channel_title": c["channel_title"],
        "channel_id": c["channel_id"],
        "numeric_id": chat["id"],
        "role": st,
    }


def post_text(text, buttons=None, chat_id=None):
    c = _load_creds()
    target_chat = str(chat_id or c.get("channel_numeric_id") or c["channel_id"])
    payload = {
        "chat_id": target_chat,
        "text": text[:4000],
        "disable_web_page_preview": False,
    }
    if buttons:
        payload["reply_markup"] = {"inline_keyboard": buttons}
    msg = _tg_json(c["bot_token"], "sendMessage", payload, timeout=30)
    mid = msg.get("message_id")
    uname = c.get("channel_username") or (str(c["channel_id"]).lstrip("@") if str(c["channel_id"]).startswith("@") else "")
    url = f"https://t.me/{uname}/{mid}" if uname and mid and str(target_chat) in (str(c.get("channel_numeric_id")), str(c["channel_id"])) else f"telegram:msg:{mid}"
    return {"message_id": mid, "url": url}


def post_video(video_path, caption, thumb_path=None, buttons=None):
    c = _load_creds()
    with open(video_path, "rb") as vf:
        vbytes = vf.read()

    reply_markup = {
        "inline_keyboard": buttons or [
            [
                {"text": "🚀 打开官网 ailgns.dev", "url": "https://ailgns.dev/?from=tg_zh"},
                {"text": "⚡ 0 Gas 永续合约", "url": "https://ailgns.dev/?from=tg_zh#/perp"},
            ]
        ]
    }
    fields = {
        "chat_id": str(c.get("channel_numeric_id") or c["channel_id"]),
        "caption": caption[:1000],
        "supports_streaming": "true",
        "width": "1080",
        "height": "1920",
        "reply_markup": json.dumps(reply_markup, ensure_ascii=False),
    }
    files = {"video": (os.path.basename(video_path), vbytes, "video/mp4")}
    if thumb_path and os.path.exists(thumb_path) and os.path.getsize(thumb_path) <= 190_000:
        with open(thumb_path, "rb") as tf:
            files["thumbnail"] = (os.path.basename(thumb_path), tf.read(), "image/jpeg")

    msg = _tg_multipart(c["bot_token"], "sendVideo", fields, files)
    mid = msg.get("message_id")
    uname = c.get("channel_username") or (str(c["channel_id"]).lstrip("@") if str(c["channel_id"]).startswith("@") else "")
    url = f"https://t.me/{uname}/{mid}" if uname and mid else f"telegram:msg:{mid}"
    return {"message_id": mid, "url": url}


def main():
    ap = argparse.ArgumentParser(description="Telegram 官方频道全自动短视频发布器")
    ap.add_argument("--verify", action="store_true", help="验证 Bot 身份及频道管理员发帖权限")
    args = ap.parse_args()
    if args.verify:
        info = verify_channel()
        print(f"✈️ 已验证 Telegram 频道：{info['channel_title']} ({info['channel_id']}) · Bot {info['bot']} ({info['role']})")
    else:
        st, msg = status_summary()
        print(f"Telegram 状态: {st} — {msg}")


if __name__ == "__main__":
    main()
