#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
AiLGNS 工单全自动批处理 CLI（仅使用 Python 标准库）

凭证存放：~/.ailgns-ticket-bot/env（0600 权限，绝不输出任何口令或 Token）
Telegram 通知读取：~/.ailgns-growth-studio/credentials/telegram_channel.json
"""
import argparse
import datetime
import getpass
import json
import os
import pathlib
import re
import secrets
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request

BASE_DIR = pathlib.Path.home() / ".ailgns-ticket-bot"
ENV_PATH = BASE_DIR / "env"
CACHE_DIR = BASE_DIR / "cache"
AUDIT_PATH = BASE_DIR / "audit.jsonl"
API_BASE = "https://ailgns.dev/api/feedback"
RPC_URL = "https://rpc.anubispace.org"
TG_CRED_PATH = pathlib.Path.home() / ".ailgns-growth-studio" / "credentials" / "telegram_channel.json"
TZ_BJ = datetime.timezone(datetime.timedelta(hours=8))

AILGNS_ADDR = "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb"
LGNS_ADDR = "0x4d1d808a081fdac440703b3765fc61f8028c06b8"


def sanitize(text: str) -> str:
    """脱敏报错文本，避免把 URL query 里的 key= 或 bot token 打到终端/日志。"""
    s = str(text or "")
    s = re.sub(r"(key=)[^&\s\"']+", r"\1<REDACTED>", s)
    s = re.sub(r"(bot)\d+:[A-Za-z0-9_-]+", r"\1<REDACTED>", s)
    return s


def ensure_dirs() -> None:
    BASE_DIR.mkdir(parents=True, exist_ok=True)
    os.chmod(BASE_DIR, 0o700)
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    os.chmod(CACHE_DIR, 0o700)


def read_env_file() -> dict:
    if not ENV_PATH.exists():
        return {}
    out = {}
    for line in ENV_PATH.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        out[k.strip()] = v.strip()
    return out


def write_env_file(data: dict) -> None:
    ensure_dirs()
    lines = [f"{k}={v}" for k, v in data.items() if v]
    ENV_PATH.write_text("\n".join(lines) + "\n", encoding="utf-8")
    os.chmod(ENV_PATH, 0o600)


def load_key() -> str:
    """按环境变量 -> env 文件（优先 ACTIVE_KEY，否则 FEEDBACK_KEY，再到 TICKET_BOT_KEY）读取口令。"""
    k = (os.environ.get("TICKET_BOT_KEY") or os.environ.get("FEEDBACK_KEY") or "").strip()
    if k:
        return k
    env = read_env_file()
    active = env.get("ACTIVE_KEY", "")
    if active and env.get(active):
        return env[active]
    return (env.get("FEEDBACK_KEY") or env.get("TICKET_BOT_KEY") or "").strip()


def http_get_json(params: dict, timeout: int = 20) -> dict:
    qs = urllib.parse.urlencode(params)
    req = urllib.request.Request(f"{API_BASE}?{qs}", headers={"User-Agent": "ailgns-ticket-ops/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        body = ""
        try:
            body = e.read().decode("utf-8", errors="ignore")[:200]
        except Exception:
            pass
        raise RuntimeError(f"HTTP {e.code}: {sanitize(body)}")
    except Exception as e:
        raise RuntimeError(sanitize(str(e)))


def http_post_json(payload: dict, timeout: int = 25) -> dict:
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        API_BASE,
        data=data,
        method="POST",
        headers={"content-type": "application/json", "User-Agent": "ailgns-ticket-ops/1.0"},
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        body = ""
        try:
            body = e.read().decode("utf-8", errors="ignore")[:200]
        except Exception:
            pass
        raise RuntimeError(f"HTTP {e.code}: {sanitize(body)}")
    except Exception as e:
        raise RuntimeError(sanitize(str(e)))


def download_img(tk_id: int, idx: int, key: str) -> str:
    qs = urllib.parse.urlencode({"img": f"{tk_id}:{idx}", "key": key})
    req = urllib.request.Request(f"{API_BASE}?{qs}", headers={"User-Agent": "ailgns-ticket-ops/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            ct = (resp.headers.get("content-type") or "image/jpeg").lower()
            ext = ".png" if "png" in ct else ".webp" if "webp" in ct else ".jpg"
            dest = CACHE_DIR / f"tk_{tk_id}_{idx}{ext}"
            dest.write_bytes(resp.read())
            return str(dest)
    except Exception:
        return ""


def fmt_bj(ms: int) -> str:
    if not ms:
        return ""
    dt = datetime.datetime.fromtimestamp(ms / 1000.0, tz=TZ_BJ)
    return dt.strftime("%Y-%m-%d %H:%M")


def enrich_ticket(t: dict, key: str, download_imgs: bool) -> dict:
    out = dict(t)
    out["time_bj"] = fmt_bj(int(t.get("t") or 0))
    out["updated_bj"] = fmt_bj(int(t.get("up") or 0)) if t.get("up") else ""
    out["url"] = f"https://ailgns.dev/#/feedback/admin/{t.get('id')}"
    if download_imgs and int(t.get("n") or 0) > 0:
        files = []
        for i in range(int(t["n"])):
            p = download_img(int(t["id"]), i, key)
            if p:
                files.append(p)
        out["img_files"] = files
    return out


def cmd_set_key(_args) -> int:
    k = getpass.getpass("请输入工单后台口令（输入不回显）: ").strip()
    if not k:
        print(json.dumps({"ok": False, "error": "口令不能为空"}, ensure_ascii=False))
        return 1
    try:
        res = http_get_json({"list": "1", "st": "new", "key": k})
    except Exception as e:
        print(json.dumps({"ok": False, "error": f"校验失败: {sanitize(str(e))}"}, ensure_ascii=False))
        return 1
    if res.get("error"):
        print(json.dumps({"ok": False, "error": res.get("error")}, ensure_ascii=False))
        return 1
    env = read_env_file()
    env["FEEDBACK_KEY"] = k
    env["ACTIVE_KEY"] = "FEEDBACK_KEY"
    write_env_file(env)
    print(json.dumps({
        "ok": True,
        "saved": "~/.ailgns-ticket-bot/env",
        "cnt": res.get("cnt"),
    }, ensure_ascii=False))
    return 0


def cmd_init_key(_args) -> int:
    env = read_env_file()
    val = env.get("TICKET_BOT_KEY") or secrets.token_hex(32)
    env["TICKET_BOT_KEY"] = val
    env.setdefault("ACTIVE_KEY", "TICKET_BOT_KEY")
    write_env_file(env)
    copied = False
    try:
        subprocess.run(["pbcopy"], input=val.encode("utf-8"), check=True)
        copied = True
    except Exception:
        pass
    print(json.dumps({
        "ok": True,
        "saved": "~/.ailgns-ticket-bot/env",
        "copied_to_clipboard": copied,
    }, ensure_ascii=False))
    return 0


def cmd_check_auth(_args) -> int:
    key = load_key()
    if not key:
        print(json.dumps({"ok": False, "error": "未配置工单口令，请先运行 set-key"}, ensure_ascii=False))
        return 1
    res = http_get_json({"list": "1", "st": "new", "key": key})
    if res.get("error"):
        print(json.dumps({"ok": False, "error": res.get("error")}, ensure_ascii=False))
        return 1
    print(json.dumps({
        "ok": True,
        "boss": bool(res.get("boss")),
        "cnt": res.get("cnt"),
        "open_new": len(res.get("list") or []),
    }, ensure_ascii=False))
    return 0


def cmd_list(args) -> int:
    key = load_key()
    if not key:
        print(json.dumps({"ok": False, "error": "未配置工单口令，请先运行 set-key"}, ensure_ascii=False))
        return 1
    ensure_dirs()
    params = {"list": "1", "key": key}
    if args.st in ("new", "doing", "done", "skip", "del"):
        params["st"] = args.st
    res = http_get_json(params)
    if res.get("error"):
        print(json.dumps({"ok": False, "error": res.get("error")}, ensure_ascii=False))
        return 1
    raw_list = res.get("list") or []
    if args.st == "open":
        raw_list = [t for t in raw_list if t.get("st") in ("new", "doing")]
    if args.limit and args.limit > 0:
        raw_list = raw_list[: args.limit]
    tickets = [enrich_ticket(t, key, args.download_imgs) for t in raw_list]
    out = {
        "ok": True,
        "fetched_at_bj": datetime.datetime.now(TZ_BJ).strftime("%Y-%m-%d %H:%M:%S"),
        "boss": bool(res.get("boss")),
        "cnt": res.get("cnt"),
        "count": len(tickets),
        "tickets": tickets,
    }
    cache_file = CACHE_DIR / "tickets_latest.json"
    cache_file.write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")
    os.chmod(cache_file, 0o600)
    print(json.dumps(out, ensure_ascii=False))
    return 0


def cmd_get(args) -> int:
    key = load_key()
    if not key:
        print(json.dumps({"ok": False, "error": "未配置工单口令"}, ensure_ascii=False))
        return 1
    ensure_dirs()
    res = http_get_json({"tk": str(args.id), "key": key})
    if res.get("error") or res.get("none") or not res.get("t"):
        print(json.dumps({"ok": False, "none": res.get("none"), "error": res.get("error") or "未找到工单"}, ensure_ascii=False))
        return 1
    out = {"ok": True, "boss": bool(res.get("boss")), "ticket": enrich_ticket(res["t"], key, args.download_imgs)}
    print(json.dumps(out, ensure_ascii=False))
    return 0


def cmd_reply(args) -> int:
    key = load_key()
    if not key:
        print(json.dumps({"ok": False, "error": "未配置工单口令"}, ensure_ascii=False))
        return 1
    st = args.st
    if st not in ("new", "doing", "done", "skip"):
        print(json.dumps({"ok": False, "error": f"不允许的状态: {st}"}, ensure_ascii=False))
        return 1
    if args.note_file:
        note = pathlib.Path(args.note_file).read_text(encoding="utf-8").strip()
    else:
        note = (args.note or "").strip()
    if st == "done" and not note:
        print(json.dumps({"ok": False, "error": "标记 done 时必须提供非空 --note 回复"}, ensure_ascii=False))
        return 1
    payload = {"action": "set", "key": key, "id": int(args.id), "st": st}
    if note:
        payload["note"] = note[:2000]
    res = http_post_json(payload)
    if not res.get("ok"):
        print(json.dumps({"ok": False, "error": res.get("error") or "提交失败"}, ensure_ascii=False))
        return 1
    ensure_dirs()
    audit = {
        "at_bj": datetime.datetime.now(TZ_BJ).strftime("%Y-%m-%d %H:%M:%S"),
        "id": int(args.id),
        "st": st,
        "note_len": len(note),
        "note_preview": note[:120],
    }
    with AUDIT_PATH.open("a", encoding="utf-8") as fh:
        fh.write(json.dumps(audit, ensure_ascii=False) + "\n")
    os.chmod(AUDIT_PATH, 0o600)
    print(json.dumps({"ok": True, "id": int(args.id), "st": st}, ensure_ascii=False))
    return 0


def split_chunks(text: str, limit: int = 3800) -> list:
    chunks = []
    cur = []
    cur_len = 0
    for line in text.splitlines(keepends=True):
        if len(line) > limit:
            if cur:
                chunks.append("".join(cur))
                cur, cur_len = [], 0
            for i in range(0, len(line), limit):
                chunks.append(line[i : i + limit])
            continue
        if cur_len + len(line) > limit and cur:
            chunks.append("".join(cur))
            cur, cur_len = [], 0
        cur.append(line)
        cur_len += len(line)
    if cur:
        chunks.append("".join(cur))
    return chunks or [text[:limit]]


def cmd_batch_set(args) -> int:
    key = load_key()
    if not key:
        print(json.dumps({"ok": False, "error": "未配置工单口令"}, ensure_ascii=False))
        return 1
    ids, bad = [], []
    seen = set()
    for raw in str(args.ids or "").split(","):
        tok = raw.strip()
        if not tok:
            continue
        if not (tok.isascii() and tok.isdigit()):
            bad.append(tok)
            continue
        val = int(tok)
        if val <= 0 or val > 10**9:
            bad.append(tok)
            continue
        if val not in seen:
            seen.add(val)
            ids.append(val)
    if bad:
        print(json.dumps({"ok": False, "error": f"存在无效工单号: {', '.join(bad[:10])}"}, ensure_ascii=False))
        return 1
    if not ids:
        print(json.dumps({"ok": False, "error": "请通过 --ids 提供逗号分隔的工单号"}, ensure_ascii=False))
        return 1
    if len(ids) > 50:
        print(json.dumps({"ok": False, "error": f"单次最多批量处理 50 张工单（当前 {len(ids)} 张）"}, ensure_ascii=False))
        return 1
    note = (args.note or "").strip()
    if args.note_file:
        try:
            note = pathlib.Path(args.note_file).read_text(encoding="utf-8").strip()
        except Exception as e:
            print(json.dumps({"ok": False, "error": f"读取 --note-file 失败: {e}"}, ensure_ascii=False))
            return 1
    if args.st == "new" and note:
        print(json.dumps({"ok": False, "error": "--st new 重入 AI 队列不支持同时传 --note"}, ensure_ascii=False))
        return 1
    payload = {"action": "batch_set", "key": key, "ids": ids, "st": args.st}
    if note:
        payload["note"] = note[:2000]
    if args.silent:
        payload["silent"] = 1
    if args.expect_st:
        payload["expectSt"] = args.expect_st
    try:
        res = http_post_json(payload)
    except Exception as e:
        print(json.dumps({"ok": False, "error": sanitize(str(e))}, ensure_ascii=False))
        return 1
    print(json.dumps(res, ensure_ascii=False))
    return 0 if res.get("ok") else 1


def cmd_notify_boss(args) -> int:
    if not TG_CRED_PATH.exists():
        print(json.dumps({"ok": False, "error": "缺少 Telegram 凭证文件"}, ensure_ascii=False))
        return 1
    cred = json.loads(TG_CRED_PATH.read_text(encoding="utf-8"))
    bot_token = str(cred.get("bot_token") or "").strip()
    chat_id = str(cred.get("report_chat_id") or "").strip()
    if not bot_token or not chat_id:
        print(json.dumps({"ok": False, "error": "Telegram bot_token 或 report_chat_id 为空"}, ensure_ascii=False))
        return 1
    if args.file:
        text = pathlib.Path(args.file).read_text(encoding="utf-8").strip()
    else:
        text = (args.text or "").strip()
    if not text:
        print(json.dumps({"ok": False, "error": "消息正文为空"}, ensure_ascii=False))
        return 1
    chunks = split_chunks(text, 3800)
    url = f"https://api.telegram.org/bot{bot_token}/sendMessage"
    for idx, chunk in enumerate(chunks, 1):
        prefix = f"[{idx}/{len(chunks)}]\n" if len(chunks) > 1 else ""
        body = json.dumps({
            "chat_id": chat_id,
            "text": prefix + chunk,
            "disable_web_page_preview": True,
        }).encode("utf-8")
        req = urllib.request.Request(url, data=body, method="POST", headers={"content-type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=20) as resp:
                r = json.loads(resp.read().decode("utf-8"))
                if not r.get("ok"):
                    raise RuntimeError(r.get("description") or "Telegram sendMessage failed")
        except Exception as e:
            print(json.dumps({"ok": False, "error": sanitize(str(e))}, ensure_ascii=False))
            return 1
    print(json.dumps({"ok": True, "chunks": len(chunks)}, ensure_ascii=False))
    return 0


def rpc_call(method: str, params: list):
    body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode("utf-8")
    req = urllib.request.Request(
        RPC_URL,
        data=body,
        method="POST",
        headers={"content-type": "application/json", "User-Agent": "ailgns-ticket-ops/1.0"},
    )
    with urllib.request.urlopen(req, timeout=15) as resp:
        j = json.loads(resp.read().decode("utf-8"))
    if "error" in j:
        raise RuntimeError(str(j["error"]))
    return j.get("result")


def cmd_rpc_check(args) -> int:
    target = args.target.strip().lower()
    if re.fullmatch(r"0x[0-9a-f]{64}", target):
        tx = rpc_call("eth_getTransactionByHash", [target])
        rc = rpc_call("eth_getTransactionReceipt", [target])
        if not tx:
            print(json.dumps({"ok": False, "type": "tx", "hash": target, "error": "链上未找到该交易"}, ensure_ascii=False))
            return 0
        out = {
            "ok": True,
            "type": "tx",
            "hash": target,
            "from": tx.get("from"),
            "to": tx.get("to"),
            "value_dai": round(int(tx.get("value") or "0x0", 16) / 1e18, 6),
            "blockNumber": int(tx["blockNumber"], 16) if tx.get("blockNumber") else None,
            "status": (int(rc["status"], 16) == 1) if rc and rc.get("status") else None,
            "logs_count": len(rc.get("logs") or []) if rc else 0,
        }
        print(json.dumps(out, ensure_ascii=False))
        return 0
    if re.fullmatch(r"0x[0-9a-f]{40}", target):
        padded = "0x70a08231" + target[2:].rjust(64, "0")
        dai_hex = rpc_call("eth_getBalance", [target, "latest"]) or "0x0"
        ail_hex = rpc_call("eth_call", [{"to": AILGNS_ADDR, "data": padded}, "latest"]) or "0x0"
        lgns_hex = rpc_call("eth_call", [{"to": LGNS_ADDR, "data": padded}, "latest"]) or "0x0"
        out = {
            "ok": True,
            "type": "address",
            "address": target,
            "dai": round(int(dai_hex, 16) / 1e18, 6),
            "ailgns": round(int(ail_hex, 16) / 1e18, 6),
            "lgns": round(int(lgns_hex, 16) / 1e9, 6),
        }
        print(json.dumps(out, ensure_ascii=False))
        return 0
    print(json.dumps({"ok": False, "error": "请输入 42 位钱包地址或 66 位交易哈希"}, ensure_ascii=False))
    return 1


def main() -> int:
    ap = argparse.ArgumentParser(description="AiLGNS 工单全自动批处理 CLI")
    sub = ap.add_subparsers(dest="cmd", required=True)

    sub.add_parser("set-key", help="安全录入并校验工单后台口令（写入 ~/.ailgns-ticket-bot/env，600 权限）")
    sub.add_parser("init-key", help="生成独立 TICKET_BOT_KEY 写入 ~/.ailgns-ticket-bot/env 并复制到剪贴板")
    sub.add_parser("check-auth", help="校验当前口令是否可用")

    p_list = sub.add_parser("list", help="拉取工单列表（默认仅未完成 open=new+doing）")
    p_list.add_argument("--st", default="open", choices=["open", "new", "doing", "done", "skip", "del", "all"])
    p_list.add_argument("--limit", type=int, default=200)
    p_list.add_argument("--download-imgs", action="store_true")

    p_get = sub.add_parser("get", help="按编号查看单张工单详情")
    p_get.add_argument("id", type=int)
    p_get.add_argument("--download-imgs", action="store_true")

    p_rep = sub.add_parser("reply", help="更新工单状态并写客服回复")
    p_rep.add_argument("id", type=int)
    p_rep.add_argument("--st", required=True, choices=["new", "doing", "done", "skip"])
    p_rep.add_argument("--note", default="")
    p_rep.add_argument("--note-file", default="")

    p_bset = sub.add_parser("batch-set", help="批量更新工单状态（如批量重跑 AI / 批量标已解决 / 批量标无效）")
    p_bset.add_argument("--ids", required=True, help="逗号分隔工单号，如 1209,1203,1195")
    p_bset.add_argument("--st", required=True, choices=["new", "doing", "done", "skip"])
    p_bset.add_argument("--note", default="")
    p_bset.add_argument("--note-file", default="")
    p_bset.add_argument("--expect-st", default="", choices=["", "new", "doing", "done", "skip"])
    p_bset.add_argument("--silent", action="store_true")

    p_tg = sub.add_parser("notify-boss", help="发送汇总或待审核报告到站长 Telegram")
    p_tg.add_argument("--text", default="")
    p_tg.add_argument("--file", default="")

    p_rpc = sub.add_parser("rpc-check", help="查询 Anubis 链上地址余额或交易详情")
    p_rpc.add_argument("target")

    args = ap.parse_args()
    handlers = {
        "set-key": cmd_set_key,
        "init-key": cmd_init_key,
        "check-auth": cmd_check_auth,
        "list": cmd_list,
        "get": cmd_get,
        "reply": cmd_reply,
        "batch-set": cmd_batch_set,
        "notify-boss": cmd_notify_boss,
        "rpc-check": cmd_rpc_check,
    }
    return handlers[args.cmd](args)


if __name__ == "__main__":
    sys.exit(main())
