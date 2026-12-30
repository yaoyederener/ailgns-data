#!/usr/bin/env python3
"""
🛰️ AiLGNS 新加坡主控双向看门狗与全量服务资产上报脚本（低权限纯只读 · L2 加固版）
加固要点：
  1. 扫描所有非系统基线的 systemd service/timer，严格输出 complete: bool（任一命令异常或超 300 项截断则 complete=False，杜绝误报下线）；
  2. 使用专属 COCKPIT_INGEST_SECRET 对 METHOD+PATH+TS+NONCE+SHA256(BODY) 做 HMAC-SHA256 签名；
  3. 仅在 send_direct_email 真实返回 True 后才进入 30 分钟冷却，杜绝邮件发送失败却静默吞告警！
"""
import hashlib
import hmac
import json
import os
import re
import secrets
import smtplib
import subprocess
import sys
import time
import urllib.error
import urllib.request
from email.mime.text import MIMEText
from pathlib import Path

STATE_DIR = Path(os.environ.get("STATE_DIRECTORY", "/var/lib/ailgns-cockpit-watchdog"))
STATE_FILE = STATE_DIR / "state.json"
UNIT_NAME_RE = re.compile(r"^[a-zA-Z0-9@._-]{1,64}\.(service|timer)$")
MAX_UNITS = 300

OS_BASELINE_PREFIXES = (
    "systemd-", "apt-", "dpkg-", "snap", "cloud-", "ssh", "cron", "rsyslog",
    "dbus", "getty@", "serial-getty@", "user@", "user-runtime-dir@", "networkd-",
    "unattended-upgrades", "ufw", "polkit", "multipathd", "ModemManager",
    "udisks2", "irqbalance", "lvm2-", "dm-event", "e2scrub", "fstrim",
    "logrotate", "man-db", "motd-", "sysstat", "apport", "ua-timer",
    "update-notifier", "fwupd", "chrony", "ntpd", "packagekit", "accounts-daemon",
    "finalrd", "grub-", "kmod-", "plymouth", "setvtrgb", "console-setup",
)


def load_env_file(path="/etc/ailgns-cockpit-watchdog.env"):
    p = Path(path)
    if not p.exists():
        return
    for line in p.read_text(encoding="utf-8", errors="ignore").splitlines():
        s = line.strip()
        if not s or s.startswith("#") or "=" not in s:
            continue
        k, v = s.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def is_os_baseline(name: str) -> bool:
    for pref in OS_BASELINE_PREFIXES:
        if name.startswith(pref):
            return True
    return False


def collect_custom_units():
    units = []
    seen = set()
    complete = True
    for utype in ("service", "timer"):
        try:
            out = subprocess.check_output(
                ["systemctl", "list-units", f"--type={utype}", "--all", "--no-pager", "--no-legend", "--plain"],
                text=True,
                timeout=8,
            )
        except Exception:
            complete = False
            continue
        for line in out.splitlines():
            parts = line.split()
            if len(parts) < 4:
                continue
            name, _load, active_st, _sub = parts[0], parts[1], parts[2], parts[3]
            if not UNIT_NAME_RE.match(name) or is_os_baseline(name) or name in seen:
                continue
            seen.add(name)
            units.append({"name": name, "state": active_st.lower(), "age_s": 0})
    units.sort(key=lambda x: x["name"])
    if len(units) > MAX_UNITS:
        complete = False
        units = units[:MAX_UNITS]
    return units, complete


def sign_hmac(secret: str, method: str, pathname: str, ts_sec: int, nonce: str, body_text: str) -> str:
    body_hash = hashlib.sha256(body_text.encode("utf-8")).hexdigest()
    payload = f"{method.upper()}\n{pathname}\n{ts_sec}\n{nonce}\n{body_hash}"
    return hmac.new(secret.encode("utf-8"), payload.encode("utf-8"), hashlib.sha256).hexdigest()


def load_state():
    try:
        return json.loads(STATE_FILE.read_text(encoding="utf-8"))
    except Exception:
        return {"fail_streak": 0, "last_alert_ts": 0}


def save_state(st):
    try:
        STATE_DIR.mkdir(parents=True, exist_ok=True)
        tmp = STATE_FILE.with_suffix(".tmp")
        tmp.write_text(json.dumps(st), encoding="utf-8")
        tmp.replace(STATE_FILE)
    except Exception as exc:
        print(f"[watchdog] ERROR: failed to persist state to {STATE_FILE}: {exc}", file=sys.stderr)


def send_direct_email(subject: str, body: str) -> bool:
    host = os.environ.get("ALERT_SMTP_HOST", "").strip()
    port = int(os.environ.get("ALERT_SMTP_PORT", "587") or "587")
    user = os.environ.get("ALERT_SMTP_USER", "").strip()
    pwd = os.environ.get("ALERT_SMTP_PASS", "").strip()
    to_addr = os.environ.get("ALERT_EMAIL_TO", "juzhang666888@gmail.com").strip()
    from_addr = os.environ.get("ALERT_EMAIL_FROM", user).strip()
    if not (host and user and pwd and to_addr):
        print(f"[watchdog] WARN: SMTP not configured; alert not sent: {subject}", file=sys.stderr)
        return False
    msg = MIMEText(body, "plain", "utf-8")
    msg["Subject"] = subject
    msg["From"] = from_addr
    msg["To"] = to_addr
    try:
        with smtplib.SMTP(host, port, timeout=12) as srv:
            srv.starttls()
            srv.login(user, pwd)
            srv.sendmail(from_addr, [to_addr], msg.as_string())
        return True
    except Exception as exc:
        print(f"[watchdog] SMTP error: {exc}", file=sys.stderr)
        return False


def main():
    load_env_file()
    secret = os.environ.get("COCKPIT_INGEST_SECRET", "").strip()
    base = os.environ.get("COCKPIT_SITE_BASE", "https://ailgns.dev").rstrip("/")
    if not secret:
        print("[watchdog] missing COCKPIT_INGEST_SECRET", file=sys.stderr)
        sys.exit(2)

    units, complete = collect_custom_units()
    body_text = json.dumps({"complete": complete, "units": units}, separators=(",", ":"))
    pathname = "/api/cockpit-ingest"
    ts_sec = int(time.time())
    nonce = secrets.token_hex(16)
    sig = sign_hmac(secret, "POST", pathname, ts_sec, nonce, body_text)

    req = urllib.request.Request(
        base + pathname,
        data=body_text.encode("utf-8"),
        method="POST",
        headers={
            "Content-Type": "application/json; charset=utf-8",
            "User-Agent": "AiLGNS-SG-Watchdog/1.1",
            "x-ck-ts": str(ts_sec),
            "x-ck-nonce": nonce,
            "x-ck-sig": sig,
        },
    )

    st = load_state()
    now_sec = int(time.time())
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            raw = resp.read().decode("utf-8", errors="ignore")
            data = json.loads(raw)
        if not data.get("ok"):
            raise RuntimeError(f"api_not_ok:{data.get('error')}")
        tick_age = int(data.get("tickAgeSec", -1))
        unacked_p0 = int(data.get("unackedP0AgeSec", 0))
        if tick_age > 300 or tick_age < 0:
            st["fail_streak"] = int(st.get("fail_streak", 0)) + 1
            reason = f"Cloudflare 定时评估器已停摆 {tick_age} 秒"
        else:
            st["fail_streak"] = 0
            reason = ""
        if unacked_p0 >= 600 and now_sec - int(st.get("last_alert_ts", 0)) >= 1800:
            if send_direct_email(
                "[AiLGNS 新加坡兜底] P0 止血超过 10 分钟未确认",
                f"新加坡看门狗检测到主站存在未确认 P0 止血项已达 {unacked_p0} 秒，请立即打开 https://ailgns.dev/cockpit/enter 处理。",
            ):
                st["last_alert_ts"] = now_sec
        if reason and st["fail_streak"] >= 3 and now_sec - int(st.get("last_alert_ts", 0)) >= 1800:
            if send_direct_email(
                "[AiLGNS 新加坡兜底] 云端作战台评估器停摆",
                f"连续 {st['fail_streak']} 次探测异常：{reason}\n请立即检查 Cloudflare Workers 与主站可用性。",
            ):
                st["last_alert_ts"] = now_sec
        save_state(st)
        print(json.dumps({"ok": True, "complete": complete, "units": len(units), "tickAgeSec": tick_age, "unackedP0AgeSec": unacked_p0, "reconcile": data.get("reconcile")}))
    except Exception as exc:
        st["fail_streak"] = int(st.get("fail_streak", 0)) + 1
        if st["fail_streak"] >= 3 and now_sec - int(st.get("last_alert_ts", 0)) >= 1800:
            if send_direct_email(
                "[AiLGNS 新加坡兜底] 主站 ailgns.dev 连续 3 次探测失败",
                f"新加坡看门狗连续 {st['fail_streak']} 次无法连接 https://ailgns.dev/api/cockpit-ingest。\n错误信息：{str(exc)[:200]}",
            ):
                st["last_alert_ts"] = now_sec
        save_state(st)
        print(f"[watchdog] probe failed ({st['fail_streak']}): {exc}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
