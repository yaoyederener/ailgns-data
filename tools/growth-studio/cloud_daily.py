#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
🤖 AiLGNS 中文区 24×7 云端全自动增长引擎 (Cloud CN Growth Engine)

脱离 Mac 本机，直接在海外云服务器 Docker 中 24×7 无人值守运行：
  1. 𝕏 X (@wakuangdashen)：每天 2 条（北京时间 10:00 / 15:00 / 20:00 窗口错峰），
     自动拉取 https://ailgns.dev/api/perp?a=markets + /api/guide 实时行情与盘口，
     轮换四大创收支柱（0 Gas 永续合约 / 六链聚合闪兑&美股 / 0 卖税 OTC&跨链桥 / 空投&娱乐模拟桌），
     并穿插发布 9:16 实拍高清旗舰短视频；严格内置 X 280 加权字符数校验与合规词过滤。
  2. ✈️ Telegram 中文官方频道 (@AiLGNS_CN)：每天 2 条，附带可点击内联大按钮（直达官网/永续/闪兑），
     同步穿插推送高清竖屏短视频。
  3. 📺 YouTube 中文主号 (@juzhang666 / 局长)：每天 1 条 9:16 旗舰短视频（自动配高清封面 + 首条置顶引流评论）。
  4. 📡 每次发布完成自动向站长 Telegram 私聊推送带直链战报（TG_REPORT_CHAT_ID）。

用法：
  python3 cloud_daily.py --status
  python3 cloud_daily.py --dry-run
  python3 cloud_daily.py --once --channel x_zh --force-window
  python3 cloud_daily.py --daemon
"""
import argparse
import datetime
import hashlib
import json
import os
import random
import re
import sys
import time
import urllib.request
from zoneinfo import ZoneInfo

STUDIO_DIR = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, STUDIO_DIR)

from promo_catalog import SHORTS  # noqa: E402
from publishers import telegram_pub, x_pub, youtube_pub  # noqa: E402

STUDIO_HOME = os.environ.get("AILGNS_GROWTH_HOME", os.path.expanduser("~/.ailgns-growth-studio"))
OUT_DIR = os.path.join(STUDIO_HOME, "out")
STATE_DIR = os.path.join(STUDIO_HOME, "state")
CRED_DIR = os.path.join(STUDIO_HOME, "credentials")
LEDGER_PATH = os.path.join(STATE_DIR, "cn_growth_ledger.json")

TZ_CN = ZoneInfo("Asia/Shanghai")
HTTP_UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
R2_SHORTS_BASE = os.environ.get(
    "CN_SHORTS_R2_BASE",
    "https://pub-3c0af232b81b45248248c89060b991f5.r2.dev/cn_shorts",
).rstrip("/")

BANNED_WORDS = ("保本", "稳赚", "必涨", "躺赚", "暴富", "百倍", "guaranteed", "risk-free")

URL_RE = re.compile(r"https?://\S+")


def log(msg: str) -> None:
    ts = datetime.datetime.now(TZ_CN).strftime("%Y-%m-%d %H:%M:%S")
    print(f"[{ts} CST] [cn-growth] {msg}", flush=True)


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


def x_weighted_len(text: str) -> int:
    """精确计算 X (Twitter) 280 加权字符数：每个 URL 固定 23，中日韩与 Emoji 计 2，ASCII 计 1。"""
    urls = URL_RE.findall(text)
    stripped = URL_RE.sub("", text)
    total = len(urls) * 23
    for ch in stripped:
        total += 2 if ord(ch) > 0x10FF else 1
    return total


def sanitize_copy(text: str) -> str:
    out = text
    for w in BANNED_WORDS:
        out = out.replace(w, "")
    return out.strip()


def trim_for_x(text: str, limit: int = 274) -> str:
    text = sanitize_copy(text)
    if x_weighted_len(text) <= limit:
        return text
    lines = text.splitlines()
    # 绝不删含官网链接的行：优先从中间不含链接的描述行精简，其次精简末尾标签行
    while len(lines) > 2 and x_weighted_len("\n".join(lines)) > limit:
        drop_idx = None
        for i in range(len(lines) - 1, 0, -1):
            if "https://" not in lines[i] and "http://" not in lines[i]:
                drop_idx = i
                break
        if drop_idx is None:
            break
        lines.pop(drop_idx)
    res = "\n".join(lines)
    if x_weighted_len(res) <= limit:
        return res
    urls = URL_RE.findall(res)
    tail = ("\n👉 " + urls[-1]) if urls else ""
    body = URL_RE.sub("", res).strip()
    while body and x_weighted_len(body + "…" + tail) > limit:
        body = body[:-1]
    return (body + "…" + tail).strip()


def _http_get_json(url: str, timeout: int = 15) -> dict:
    req = urllib.request.Request(url, headers={"User-Agent": HTTP_UA})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8", errors="replace"))


def fetch_live_snapshot() -> dict:
    snap = {"markets": {}, "top_mover": None, "guide": {}}
    try:
        d = _http_get_json("https://ailgns.dev/api/perp?a=markets", timeout=15)
        mkts = d.get("markets") or []
        by_name = {m.get("n"): m for m in mkts if m.get("n")}
        for sym in ("BTC", "ETH", "SOL", "HYPE"):
            if sym in by_name:
                snap["markets"][sym] = by_name[sym]
        ranked = [m for m in mkts if float(m.get("vol") or 0) > 20_000_000 and m.get("chg") is not None]
        if ranked:
            snap["top_mover"] = max(ranked, key=lambda x: abs(float(x.get("chg") or 0)))
    except Exception as e:
        log(f"⚠️ 拉取永续实时行情失败（使用保底文案）: {e}")
    try:
        g = _http_get_json("https://ailgns.dev/api/guide", timeout=15)
        if isinstance(g, dict):
            snap["guide"] = g
    except Exception as e:
        log(f"⚠️ 拉取 OTC 指导价失败（使用保底文案）: {e}")
    return snap


def _fmt_px(px) -> str:
    val = float(px or 0)
    if val >= 1000:
        return f"${val:,.0f}"
    if val >= 10:
        return f"${val:,.2f}"
    return f"${val:.4f}"


def _fmt_chg(chg) -> str:
    v = float(chg or 0)
    return f"+{v:.1f}%" if v >= 0 else f"{v:.1f}%"


def build_daily_post(pillar: str, snap: dict, channel: str) -> tuple[str, list]:
    """根据创收支柱 + 实时行情生成中文帖子与 Telegram 内联按钮。"""
    now_cn = datetime.datetime.now(TZ_CN)
    slot_tag = now_cn.strftime("%m/%d %H:%M")
    from_prefix = "x_zh" if channel == "x_zh" else "tg_zh"
    mkts = snap.get("markets") or {}
    guide = snap.get("guide") or {}

    btc = mkts.get("BTC")
    eth = mkts.get("ETH")
    sol = mkts.get("SOL")
    mover = snap.get("top_mover")

    if pillar == "perp_live":
        quote_line = ""
        if btc and eth:
            parts = [f"BTC {_fmt_px(btc['px'])}({_fmt_chg(btc['chg'])})", f"ETH {_fmt_px(eth['px'])}({_fmt_chg(eth['chg'])})"]
            if sol:
                parts.append(f"SOL {_fmt_px(sol['px'])}({_fmt_chg(sol['chg'])})")
            quote_line = "📊 " + " · ".join(parts) + "\n"
        if mover and mover.get("n") not in ("BTC", "ETH", "SOL"):
            mover_line = f"🔥 异动榜：{mover['n']} 24h {_fmt_chg(mover['chg'])}（最高 {mover.get('lev', 20)}x）\n"
        else:
            mover_line = ""
        link = f"https://ailgns.dev/?from={from_prefix}_perp#/perp"
        if channel == "x_zh":
            text = (
                f"⚡ 永续实时盘面 [{slot_tag}]\n"
                f"{quote_line}{mover_line}"
                f"✅ Anubis DAI/AiLGNS 0 Gas 25秒直达，40x多空\n"
                f"✅ 盈利随时提回 Anubis DAI 或 BSC/Pol USDT\n"
                f"直达👉 {link}\n#AiLGNS #Web3"
            )
        else:
            text = (
                f"⚡ AiLGNS 永续合约实时快讯 · {slot_tag}（北京时间）\n\n"
                f"{quote_line}{mover_line}\n"
                f"🔥 为什么老玩家都切到 AiLGNS 永续？\n"
                f"• 支持 Anubis 链 DAI / AiLGNS / LGNS 全自动 0 Gas 充值，25 秒到账开仓\n"
                f"• 直连 Hyperliquid 顶级深度，BTC/ETH/SOL 最高 40x 双向做多做空\n"
                f"• 止盈出金 3 通道可选：一键 0 Gas 提回 Anubis DAI，或秒提 BSC / Polygon USDT\n\n"
                f"👉 手机钱包直接打开：{link}"
            )
        buttons = [
            [{"text": "⚡ 0 Gas 开永续合约", "url": link}],
            [{"text": "🚀 六链聚合闪兑", "url": f"https://ailgns.dev/?from={from_prefix}_perp#/swap"}],
        ]
        return (trim_for_x(text) if channel == "x_zh" else sanitize_copy(text)), buttons

    if pillar == "swap_stocks":
        link_swap = f"https://ailgns.dev/?from={from_prefix}_swap#/swap"
        link_stk = f"https://ailgns.dev/?from={from_prefix}_stk#/stocks"
        if channel == "x_zh":
            text = (
                f"🚀 六链 5 路聚合闪兑 & 24×7 链上美股 [{slot_tag}]\n"
                f"Pol/BSC/Arb/Base/Sol/Anubis 实时比价省滑点，直买英伟达/特斯拉/苹果不碰私钥\n"
                f"体验👉 {link_swap}\n"
                f"✈️ 电报实时行情: https://t.me/AiLGNS_CN #AiLGNS"
            )
        else:
            text = (
                f"🚀 六链 5 路聚合闪兑 & 24×7 链上美股 · {slot_tag}\n\n"
                f"还在一个个去中心化交易所来回切网、交冤枉滑点？\n"
                f"• 🔀 聚合闪兑：Polygon / BSC / Arbitrum / Base / Solana / Anubis 六链 5 路实时比价，自动挑最优汇率\n"
                f"• 📈 链上美股：24 小时直买英伟达 NVDA、特斯拉 TSLA、苹果 AAPL、标普 SPY，零门槛不碰私钥\n"
                f"• 🌉 0 费跨链桥：USDT/DAI 双向跨链 0 平台费\n\n"
                f"👉 官网聚合闪兑：{link_swap}\n"
                f"👉 链上美股入口：{link_stk}"
            )
        buttons = [
            [
                {"text": "🔀 六链比价闪兑", "url": link_swap},
                {"text": "📈 24×7 链上美股", "url": link_stk},
            ]
        ]
        return (trim_for_x(text) if channel == "x_zh" else sanitize_copy(text)), buttons

    if pillar == "otc_bridge":
        ai = guide.get("ailgns") or {}
        lg = guide.get("lgns") or {}
        otc_line = ""
        if ai.get("buy") and lg.get("buy"):
            otc_line = (
                f"📌 实时 OTC 指导价：AiLGNS ≈ ${float(ai['buy']):.4f}（挂单 {(ai.get('n') or {}).get('sell', 0)} 笔）"
                f" · LGNS ≈ ${float(lg['buy']):.4f}\n"
            )
        link = f"https://ailgns.dev/?from={from_prefix}_otc#/otc"
        if channel == "x_zh":
            text = (
                f"🛡️ 省下每一分卖税和跨链费！[{slot_tag}]\n"
                f"{otc_line}"
                f"✅ 0 卖税 OTC 合约托管 + 0 费跨链桥 + 一键涡轮\n"
                f"官网👉 {link}\n"
                f"✈️ 电报行情播报: https://t.me/AiLGNS_CN #AiLGNS"
            )
        else:
            text = (
                f"🛡️ AiLGNS 0 卖税 OTC 实时盘口 · {slot_tag}\n\n"
                f"{otc_line}\n"
                f"✅ OTC 合约担保撮合：挂单 0 手续费、0 滑点、0 卖税，到期自动退回\n"
                f"✅ 0 费双向跨链桥：Polygon / BSC ↔ Anubis 发多少到多少\n"
                f"✅ 一键涡轮助手：官方 3 页合 1 页，小白 30 秒直调官方合约\n\n"
                f"👉 立即查看实时盘口：{link}"
            )
        buttons = [
            [
                {"text": "🛡️ 0 税 OTC 盘口", "url": link},
                {"text": "🌉 0 费跨链桥", "url": f"https://ailgns.dev/?from={from_prefix}_otc#/usdt"},
            ]
        ]
        return (trim_for_x(text) if channel == "x_zh" else sanitize_copy(text)), buttons

    # pillar == "airdrop_games"
    link_ddz = f"https://ailgns.dev/?from={from_prefix}_fun#/ddz"
    link_air = f"https://ailgns.dev/?from={from_prefix}_fun#/airdrop"
    if channel == "x_zh":
        text = (
            f"🃏 看盘累了来两把！[{slot_tag}]\n"
            f"每桌 9~11 炸的川普斗地主免钱包模拟桌免费炸；热钱包公开 15 LGNS 空投 3 秒直发\n"
            f"来玩👉 {link_ddz}\n"
            f"✈️ 电报领快讯: https://t.me/AiLGNS_CN #AiLGNS"
        )
    else:
        text = (
            f"🃏 交易放松 + 透明空投福利 · {slot_tag}\n\n"
            f"• 🔥 川普语音不洗牌斗地主：每桌 9~11 个炸弹！全新「免费模拟体验桌」不连钱包、0 Gas，点开直接发 1000 模拟豆爽玩\n"
            f"• 🌱 0 Gas 开心农场：进场白送 200 金币 + 6 块地种菜偷菜\n"
            f"• 🎁 免费领 15 LGNS：独立热钱包余额全网公开，0 授权不碰私钥，审核通过 3 秒链上直发\n\n"
            f"👉 免费开玩斗地主：{link_ddz}\n"
            f"👉 免费领 15 LGNS：{link_air}"
        )
    buttons = [
        [
            {"text": "🃏 免钱包斗地主", "url": link_ddz},
            {"text": "🎁 免费领 15 LGNS", "url": link_air},
        ]
    ]
    return (trim_for_x(text) if channel == "x_zh" else sanitize_copy(text)), buttons


def _get_report_config() -> tuple[str, str]:
    token = os.environ.get("TG_BOT_TOKEN", "").strip()
    chat_id = os.environ.get("TG_REPORT_CHAT_ID", "").strip()
    tg_path = os.path.join(CRED_DIR, "telegram_channel.json")
    if os.path.exists(tg_path):
        try:
            cfg = load_json(tg_path, {})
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
        data = json.dumps({"chat_id": chat_id, "text": text[:3900], "disable_web_page_preview": True}).encode("utf-8")
        req = urllib.request.Request(
            f"https://api.telegram.org/bot{token}/sendMessage",
            data=data,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=15):
            pass
    except Exception as e:
        log(f"⚠️ 站长战报发送失败（不影响主流程）: {e}")


def ensure_short_media(slug: str) -> tuple[str, str]:
    """确保中文短视频 MP4 与 JPG 封面在本地 OUT_DIR（不存在时自动从 R2 cn_shorts/ 拉取）。"""
    os.makedirs(OUT_DIR, exist_ok=True)
    mp4 = os.path.join(OUT_DIR, f"{slug}.mp4")
    jpg = os.path.join(OUT_DIR, f"{slug}.jpg")
    for ext, local_p in (("mp4", mp4), ("jpg", jpg)):
        if os.path.exists(local_p) and os.path.getsize(local_p) > 5_000:
            continue
        url = f"{R2_SHORTS_BASE}/{slug}.{ext}"
        try:
            req = urllib.request.Request(url, headers={"User-Agent": HTTP_UA})
            with urllib.request.urlopen(req, timeout=120) as r:
                body = r.read()
            if len(body) > 5_000:
                with open(local_p, "wb") as f:
                    f.write(body)
        except Exception as e:
            if ext == "mp4":
                raise RuntimeError(f"短视频 {slug}.mp4 本地与 R2 均不可用 ({url}): {e}") from e
    return mp4, (jpg if os.path.exists(jpg) else "")


def pick_next_short(ledger: dict, plat: str) -> dict | None:
    sent_shorts = ledger.setdefault("shorts", {})
    # 优先推最新创收旗舰短片（永续合约 & 六链闪兑美股），再推 OTC / 斗地主 / 空投
    ordered = sorted(
        [s for s in SHORTS if s.get("lang", "zh") == "zh"],
        key=lambda s: (0 if s["slug"].startswith(("short_04", "short_05")) else 1, s["slug"]),
    )
    for s in ordered:
        if not (sent_shorts.get(s["slug"]) or {}).get(plat):
            return s
    return None


def run_cycle(dry_run: bool = False, only_channel: str = "", force_window: bool = False) -> int:
    ledger = load_json(
        LEDGER_PATH,
        {"daily": {}, "last_post_at": {}, "pillar_idx": {}, "hashes": [], "shorts": {}},
    )
    for k, dv in (("daily", {}), ("last_post_at", {}), ("pillar_idx", {}), ("hashes", []), ("shorts", {})):
        ledger.setdefault(k, dv)

    now_cn = datetime.datetime.now(TZ_CN)
    day_str = now_cn.strftime("%Y-%m-%d")
    hour = now_cn.hour
    now_ts = int(time.time())
    pillars = ["perp_live", "swap_stocks", "otc_bridge", "airdrop_games"]
    snap = None
    dispatched = 0

    # 1) X (@wakuangdashen) — 每天 2 条（北京时间 10/15/20 窗口，间隔 >= 4 小时；隔天穿插 1 条旗舰短视频）
    if (not only_channel or only_channel == "x_zh") and x_pub.is_configured():
        aid = "x_zh"
        used = int(ledger["daily"].get(f"{day_str}:{aid}", 0))
        last_ts = int(ledger["last_post_at"].get(aid, 0))
        in_win = dry_run or force_window or (hour in (10, 15, 20) and (not last_ts or now_ts - last_ts >= 4 * 3600))
        if used < 2 and in_win:
            # 优先检查是否有未发的旗舰短视频（每天最多 1 条视频推，且只在下午/晚间窗口发视频）
            next_short = pick_next_short(ledger, "x")
            last_vid_day = ledger.get("last_x_video_day", "")
            should_video = bool(next_short) and (last_vid_day != day_str) and (used == 1 or force_window or hour >= 15)
            try:
                if should_video:
                    mp4, _ = ensure_short_media(next_short["slug"])
                    tweet_txt = trim_for_x(next_short["x_text"])
                    if dry_run:
                        log(f"[DRY-RUN] X 视频推 ({x_weighted_len(tweet_txt)}w) ← {next_short['slug']} | {tweet_txt.splitlines()[0]}")
                        dispatched += 1
                    else:
                        res = x_pub.post_video_tweet(mp4, tweet_txt)
                        ledger["shorts"].setdefault(next_short["slug"], {})["x"] = {"at": now_ts, **res}
                        ledger["last_x_video_day"] = day_str
                        ledger["daily"][f"{day_str}:{aid}"] = used + 1
                        ledger["last_post_at"][aid] = int(time.time())
                        save_json(LEDGER_PATH, ledger)
                        dispatched += 1
                        log(f"✅ X 旗舰视频推发布成功 -> {res.get('url')}")
                        notify_boss(f"𝕏 AiLGNS X 旗舰短视频发布成功\n素材：{next_short['slug']}\n链接：{res.get('url')}")
                else:
                    if snap is None:
                        snap = fetch_live_snapshot()
                    idx = int(ledger["pillar_idx"].get(aid, 0)) % len(pillars)
                    pillar = pillars[idx]
                    text, _ = build_daily_post(pillar, snap, "x_zh")
                    h = hashlib.sha256(text.encode("utf-8")).hexdigest()[:16]
                    if dry_run:
                        log(f"[DRY-RUN] X 实时图文 ({pillar}, {x_weighted_len(text)}w):\n{text}")
                        dispatched += 1
                    elif h not in ledger["hashes"][-60:]:
                        res = x_pub.post_text_tweet(text)
                        ledger["hashes"].append(h)
                        ledger["hashes"] = ledger["hashes"][-120:]
                        ledger["pillar_idx"][aid] = idx + 1
                        ledger["daily"][f"{day_str}:{aid}"] = used + 1
                        ledger["last_post_at"][aid] = int(time.time())
                        save_json(LEDGER_PATH, ledger)
                        dispatched += 1
                        log(f"✅ X 实时快讯发布成功 ({pillar}) -> {res.get('url')}")
                        notify_boss(f"𝕏 AiLGNS X 自动发推成功\n主题：{pillar}\n首行：{text.splitlines()[0]}\n链接：{res.get('url')}")
            except Exception as e:
                log(f"❌ X 发布异常: {e}")
                if not dry_run:
                    notify_boss(f"⚠️ AiLGNS X 自动发布失败\n原因：{str(e)[:280]}")

    # 2) Telegram 中文官方频道 (@AiLGNS_CN) — 每天 2 条（北京时间 10/15/20 窗口，间隔 >= 4 小时；带按钮）
    if (not only_channel or only_channel == "tg_zh") and telegram_pub.is_configured():
        aid = "tg_zh"
        used = int(ledger["daily"].get(f"{day_str}:{aid}", 0))
        last_ts = int(ledger["last_post_at"].get(aid, 0))
        in_win = dry_run or force_window or (hour in (10, 15, 20) and (not last_ts or now_ts - last_ts >= 4 * 3600))
        if used < 2 and in_win:
            next_short = pick_next_short(ledger, "telegram")
            last_vid_day = ledger.get("last_tg_video_day", "")
            should_video = bool(next_short) and (last_vid_day != day_str) and (used == 1 or force_window or hour >= 15)
            try:
                if should_video:
                    mp4, jpg = ensure_short_media(next_short["slug"])
                    cap = sanitize_copy(next_short.get("tg_text") or next_short["x_text"].replace("?from=x_zh", "?from=tg_zh"))
                    if dry_run:
                        log(f"[DRY-RUN] TG 中文短视频 ← {next_short['slug']} | {cap.splitlines()[0]}")
                        dispatched += 1
                    else:
                        res = telegram_pub.post_video(mp4, cap, thumb_path=jpg or None)
                        ledger["shorts"].setdefault(next_short["slug"], {})["telegram"] = {"at": now_ts, **res}
                        ledger["last_tg_video_day"] = day_str
                        ledger["daily"][f"{day_str}:{aid}"] = used + 1
                        ledger["last_post_at"][aid] = int(time.time())
                        save_json(LEDGER_PATH, ledger)
                        dispatched += 1
                        log(f"✅ TG 中文短视频发布成功 -> {res.get('url')}")
                        notify_boss(f"✈️ AiLGNS 中文 TG 视频发布成功\n素材：{next_short['slug']}\n链接：{res.get('url')}")
                else:
                    if snap is None:
                        snap = fetch_live_snapshot()
                    idx = int(ledger["pillar_idx"].get(aid, 0)) % len(pillars)
                    pillar = pillars[idx]
                    text, buttons = build_daily_post(pillar, snap, "tg_zh")
                    if dry_run:
                        log(f"[DRY-RUN] TG 中文快讯 ({pillar}):\n{text[:180]}...")
                        dispatched += 1
                    else:
                        res = telegram_pub.post_text(text, buttons=buttons)
                        ledger["pillar_idx"][aid] = idx + 1
                        ledger["daily"][f"{day_str}:{aid}"] = used + 1
                        ledger["last_post_at"][aid] = int(time.time())
                        save_json(LEDGER_PATH, ledger)
                        dispatched += 1
                        log(f"✅ TG 中文快讯发布成功 ({pillar}) -> {res.get('url')}")
                        notify_boss(f"✈️ AiLGNS 中文 TG 快讯发布成功\n主题：{pillar}\n链接：{res.get('url')}")
            except Exception as e:
                log(f"❌ TG 中文发布异常: {e}")
                if not dry_run:
                    notify_boss(f"⚠️ AiLGNS 中文 TG 发布失败\n原因：{str(e)[:280]}")

    # 3) YouTube 中文主号 (@juzhang666 / 局长) — 每天 1 条旗舰短视频（北京时间 19-22 点黄金档）
    if (not only_channel or only_channel == "yt_zh") and youtube_pub.is_configured():
        aid = "yt_zh"
        used = int(ledger["daily"].get(f"{day_str}:{aid}", 0))
        in_win = dry_run or force_window or (hour in (19, 20, 21, 22))
        next_short = pick_next_short(ledger, "youtube")
        tok_mtime = int(os.path.getmtime(youtube_pub.TOKEN_PATH)) if os.path.exists(youtube_pub.TOKEN_PATH) else 0
        auth_err = (ledger.get("auth_error") or {}).get(aid) or {}
        if used < 1 and in_win and next_short and (dry_run or auth_err.get("mtime") != tok_mtime):
            try:
                mp4, jpg = ensure_short_media(next_short["slug"])
                if dry_run:
                    log(f"[DRY-RUN] YouTube @juzhang666 ← {next_short['slug']} | {next_short['yt_title']}")
                    dispatched += 1
                else:
                    res = youtube_pub.upload_video(
                        video_path=mp4,
                        title=next_short["yt_title"],
                        description=next_short["yt_desc"],
                        tags=next_short.get("yt_tags"),
                        thumb_path=jpg or None,
                        comment_text=next_short.get("yt_comment"),
                        privacy="public",
                        is_short=True,
                    )
                    ledger.setdefault("auth_error", {}).pop(aid, None)
                    ledger["shorts"].setdefault(next_short["slug"], {})["youtube"] = {"at": now_ts, **res}
                    ledger["daily"][f"{day_str}:{aid}"] = used + 1
                    ledger["last_post_at"][aid] = int(time.time())
                    save_json(LEDGER_PATH, ledger)
                    dispatched += 1
                    log(f"✅ YouTube 中文短视频发布成功 -> {res.get('url')}")
                    notify_boss(f"📺 AiLGNS YouTube 中文主号发布成功\n素材：{next_short['slug']}\n链接：{res.get('url')}")
            except Exception as e:
                err_s = str(e)
                log(f"❌ YouTube 中文发布异常: {err_s}")
                if not dry_run:
                    if "invalid_grant" in err_s or "expired or revoked" in err_s:
                        ledger.setdefault("auth_error", {})[aid] = {"mtime": tok_mtime, "day": day_str, "at": now_ts}
                        save_json(LEDGER_PATH, ledger)
                        notify_boss("⚠️ AiLGNS YouTube 中文发布授权已过期（invalid_grant），已自动暂停 YouTube 渠道发布与报警；同步新 token 后将自动恢复。")
                    else:
                        last_al = int((ledger.get("err_alert_at") or {}).get(aid, 0))
                        now_ep = int(time.time())
                        if now_ep - last_al >= 7200:
                            ledger.setdefault("err_alert_at", {})[aid] = now_ep
                            save_json(LEDGER_PATH, ledger)
                            notify_boss(f"⚠️ AiLGNS YouTube 中文发布失败\n原因：{err_s[:280]}")
        elif used < 1 and in_win and next_short and auth_err.get("mtime") == tok_mtime:
            log("⏸️ YouTube 中文 token 仍处于 invalid_grant 熔断状态，等待同步新 token 后自动恢复。")

    return dispatched


def show_status() -> None:
    ledger = load_json(LEDGER_PATH, {"daily": {}, "shorts": {}, "pillar_idx": {}})
    day_str = datetime.datetime.now(TZ_CN).strftime("%Y-%m-%d")
    print("=== 🤖 AiLGNS 中文 24×7 云端增长引擎状态 ===")
    for name, mod in (("YouTube @juzhang666", youtube_pub), ("X @wakuangdashen", x_pub), ("TG @AiLGNS_CN", telegram_pub)):
        st, msg = mod.status_summary()
        print(f"  {name:22}: [{st}] {msg}")
    print(f"  今日({day_str})已发: X={ledger.get('daily', {}).get(f'{day_str}:x_zh', 0)}/2, "
          f"TG={ledger.get('daily', {}).get(f'{day_str}:tg_zh', 0)}/2, "
          f"YT={ledger.get('daily', {}).get(f'{day_str}:yt_zh', 0)}/1")
    print("  中文旗舰短视频队列:")
    for s in SHORTS:
        rec = (ledger.get("shorts") or {}).get(s["slug"], {})
        print(f"    - {s['slug']:26} | YT={bool(rec.get('youtube'))} | X={bool(rec.get('x'))} | TG={bool(rec.get('telegram'))}")


def main():
    ap = argparse.ArgumentParser(description="AiLGNS 中文区 24×7 云端增长引擎")
    ap.add_argument("--status", action="store_true", help="查看凭证、今日配额与中文短视频台账")
    ap.add_argument("--dry-run", action="store_true", help="模拟本轮生成文案与排期，不实际发布")
    ap.add_argument("--once", action="store_true", help="执行单轮调度")
    ap.add_argument("--force-window", action="store_true", help="忽略时段与间隔限制（单次测试用）")
    ap.add_argument("--channel", default="", help="仅执行指定渠道：x_zh / tg_zh / yt_zh")
    ap.add_argument("--daemon", action="store_true", help="24×7 守护进程（每 10 分钟巡检）")
    args = ap.parse_args()

    if args.status:
        show_status()
        return

    if args.daemon:
        log("🚀 中文 24×7 云端增长引擎已启动（每 10 分钟巡检北京时间黄金窗口）")
        while True:
            try:
                run_cycle(dry_run=args.dry_run, only_channel=args.channel, force_window=args.force_window)
            except Exception as e:
                log(f"❌ 守护轮次异常：{e}")
            time.sleep(600 + random.randint(0, 45))
    else:
        n = run_cycle(dry_run=args.dry_run, only_channel=args.channel, force_window=args.force_window)
        log(f"本轮调度完成，共处理 {n} 条")


if __name__ == "__main__":
    main()
