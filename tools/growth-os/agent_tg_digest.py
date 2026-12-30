#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
📣 AiLGNS 每日全后台汇总电报推送引擎（agent_tg_digest.py）

功能：
  1. 使用 RSA-2048 私钥（growth_hub_priv.pem）签名请求 https://ailgns.dev/api/ops-digest（0 明文口令、防重放 300s 窗）。
  2. 将全站所有后台报告（真实链上营收 & 13 项目排行榜、LP 拼车、流量/OTC/闪兑、产品与渠道归因、
     客服工单与风控告警、Mac Mini 视频工厂、6 大模型 AI 自主实验室与金库、三站 SEO/AEO/GEO/SOV、
     AI 客服高频痛点）格式化为 2 条清晰易读的 Telegram HTML 日报。
  3. 每日北京时间 09:05 自动推送一次至内部运营群（默认永久数字群 ID -1005606950423，
     即便群组从公开群切换为私密群也 100% 稳定送达，不中断）。
  4. 本地文件锁 + 原子持久化状态文件 tg_ops_digest_state.json，严格防重发（每日最多成功发送 1 次）。
"""
import argparse
import fcntl
import html
import json
import os
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from config import HUB_PRIV_KEY, STATE_DIR, UA, bj_now, bj_stamp
from crypto_client import rsa_sign_sha256

DIGEST_API_URL = os.environ.get("OPS_DIGEST_URL", "https://ailgns.dev/api/ops-digest").strip()
DEFAULT_OPS_CHAT_ID = "-1005606950423"  # Ailgns运营状况推送群（永久数字 ID，改私密群后依然有效）
MAX_TG_LEN = 3850


def _strip_surrogates(s: str) -> str:
    """Drop lone UTF-16 surrogates (U+D800..U+DFFF) so UTF-8 encoding can never raise UnicodeEncodeError."""
    return "".join(ch for ch in s if not (0xD800 <= ord(ch) <= 0xDFFF))


def _esc(v: Any) -> str:
    return html.escape(_strip_surrogates(str(v if v is not None else "")), quote=False)


def _num(v: Any, digits: int = 2) -> str:
    try:
        f = float(v or 0)
        if digits == 0:
            return f"{int(round(f)):,}"
        return f"{f:,.{digits}f}"
    except (ValueError, TypeError):
        return "0"


def _atomic_write_json(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=path.name + ".", suffix=".tmp", dir=str(path.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(json.dumps(data, ensure_ascii=False, indent=2) + "\n")
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp_name, path)
        dir_fd = os.open(str(path.parent), os.O_RDONLY | getattr(os, "O_DIRECTORY", 0))
        try:
            os.fsync(dir_fd)
        finally:
            os.close(dir_fd)
    except Exception:
        try:
            os.unlink(tmp_name)
        except OSError:
            pass
        raise


def fetch_ops_digest(host: str = "5.223.53.54") -> Dict[str, Any]:
    """Fetch unified backend report JSON from https://ailgns.dev/api/ops-digest via RSA-SHA256 signature."""
    if not HUB_PRIV_KEY.exists():
        raise FileNotFoundError(f"Missing RSA signing key: {HUB_PRIV_KEY}")
    body_obj = {
        "version": 1,
        "ts": int(time.time() * 1000),
        "host": host,
    }
    raw = json.dumps(body_obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    sig = rsa_sign_sha256(HUB_PRIV_KEY, raw)
    req = urllib.request.Request(
        DIGEST_API_URL,
        data=raw,
        headers={
            "Content-Type": "application/json",
            "User-Agent": UA,
            "x-growth-signature": sig,
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            data = json.loads(r.read().decode("utf-8"))
            if not isinstance(data, dict):
                raise ValueError("ops-digest returned non-object JSON")
            return data
    except urllib.error.HTTPError as e:
        err_body = ""
        try:
            err_body = e.read().decode("utf-8", "replace")[:240]
        except Exception:
            pass
        raise RuntimeError(f"ops-digest HTTP {e.code}: {err_body}") from None


def _rank_lines(items: List[Dict[str, Any]], limit: int = 6) -> List[str]:
    medals = ["🥇", "🥈", "🥉", "4️⃣", "5️⃣", "6️⃣", "7️⃣", "8️⃣"]
    lines = []
    for i, it in enumerate((items or [])[:limit]):
        if not isinstance(it, dict):
            continue
        m = medals[i] if i < len(medals) else f"{i + 1}."
        name = _esc(it.get("name") or it.get("key") or "-")
        usd = _num(it.get("usd", 0), 2)
        cnt = int(it.get("cnt") or 0)
        pct = it.get("sharePct", 0)
        lines.append(f"  {m} <b>{name}</b>：${usd}（{cnt} 笔 · {pct}%）")
    return lines


def format_digest_messages(d: Dict[str, Any]) -> List[str]:
    """Build 2 executive Telegram HTML messages covering every backend dashboard report."""
    yday = _esc(d.get("yesterday") or "")
    today = _esc(d.get("today") or "")
    gen_at = _esc(d.get("generatedAt") or bj_stamp())

    rev = d.get("revenue") or {}
    rev_y = rev.get("yesterday") or {}
    rev_t = rev.get("today") or {}
    dod = rev.get("yestDodPct")
    dod_txt = ""
    if isinstance(dod, (int, float)):
        arrow = "📈 +" if dod > 0 else ("📉 " if dod < 0 else "➖ ")
        dod_txt = f"（环比前日 {arrow}{dod}%）"

    tr = d.get("treasury") or {}
    traf = d.get("traffic") or {}
    ty = traf.get("yesterday") or {}
    tt = traf.get("today") or {}
    swaps = d.get("swaps") or {}
    sy = swaps.get("yesterday") or {}
    st = swaps.get("today") or {}
    ops = d.get("ops") or {}
    tk = ops.get("tickets") or {}
    ddz = ops.get("ddzLive") or {}
    risks = ops.get("risks") or []
    chat24 = ops.get("chat24h") or {}

    # ---------------- Message 1: 经营 · 营收排行榜 · 流量交易 · 工单风控 ----------------
    rev_y_txt = (
        f"<b>${_num(rev_y.get('totalUsd', 0), 2)} DAI</b>（付费 {_num(rev_y.get('payersN', 0), 0)} 人）{dod_txt}"
        if isinstance(rev_y, dict) and rev_y.get("day")
        else "<i>数据暂不可用（等待链上缓存同步）</i>"
    )
    rev_t_txt = (
        f"<b>${_num(rev_t.get('totalUsd', 0), 2)} DAI</b>（付费 {_num(rev_t.get('payersN', 0), 0)} 人）"
        if isinstance(rev_t, dict) and rev_t.get("day")
        else "<i>今日尚未入账或缓存同步中</i>"
    )
    d7_days = int(rev.get("d7DaysCount") or 0)
    if d7_days <= 0:
        d7_line = "• 近 7 日累计：<i>数据暂不可用</i>"
    else:
        d7_note = f"（已覆盖 {d7_days}/7 天）" if d7_days < 7 else ""
        d7_line = f"• 近 7 日累计{d7_note}：<b>${_num(rev.get('d7TotalUsd', 0), 2)} DAI</b>"
    m1: List[str] = [
        f"📊 <b>AiLGNS 全后台经营日报（1/2）</b>",
        f"🗓 终报日期：<code>{yday}</code> ｜ 生成：<code>{gen_at} BJ</code>",
        "",
        "💰 <b>一、真实净留存营收总览（含 LP 拼车 541）</b>",
        f"• 昨日全天：{rev_y_txt}",
        f"• 今日实时（{today}）：{rev_t_txt}",
        d7_line,
        f"• 主金库 <code>0xedb9...1e6</code>：DAI <b>{_num(tr.get('dai', 0), 2)}</b> ｜ AiLGNS <b>{_num(tr.get('ailgns', 0), 4)}</b>（现价 ${_num(tr.get('ailPrice', 0), 2)}）｜ LGNS <b>{_num(tr.get('lgns', 0), 2)}</b>",
    ]

    # 项目动态排行榜：优先昨日全天（已封账完整 24h），同时附上近 7 日榜首对比
    y_rank = rev_y.get("ranking") or []
    d7_rank = rev.get("d7Ranking") or []
    m1.append("")
    if y_rank:
        m1.append(f"🏆 <b>二、昨日项目营收排行榜（{yday} · 按实收降序）</b>")
        m1.extend(_rank_lines(y_rank, limit=6))
    elif d7_rank:
        m1.append("🏆 <b>二、近 7 日项目营收排行榜（昨日暂 0 · 按实收降序）</b>")
        m1.extend(_rank_lines(d7_rank, limit=6))
    else:
        m1.append("🏆 <b>二、项目营收排行榜</b>：暂未入账新流水")

    t_rank = rev_t.get("ranking") or []
    if t_rank:
        top_t = " · ".join(f"{_esc(x.get('name'))} ${_num(x.get('usd', 0), 2)}" for x in t_rank[:3])
        m1.append(f"  ⚡ 今日实时 Top 3：{top_t}")

    # 流量、OTC、闪兑、斗地主（区分缺失与真实 0）
    partial_warns = [str(w) for w in (d.get("partialReadWarnings") or []) if w]
    ty_ok = isinstance(ty, dict) and bool(ty.get("day"))
    tt_ok = isinstance(tt, dict) and bool(tt.get("day"))
    swap_warn = any(w.startswith("swap:") for w in partial_warns)
    m1.extend([
        "",
        "📈 <b>三、全站流量、OTC 成交与闪兑</b>",
        (
            f"• 昨日流量：UV <b>{_num(ty.get('uv', 0), 0)}</b> ｜ PV <b>{_num(ty.get('pv', 0), 0)}</b> ｜ 5m 峰值 {_num(ty.get('peak5m', 0), 0)}（{_esc(ty.get('peakAt') or '-')}）｜ App 新增 {_num(ty.get('installs', 0), 0)}"
            if ty_ok
            else "• 昨日流量：<i>数据暂不可用</i>"
        ),
        (
            f"• 今日实时：UV <b>{_num(tt.get('uv', 0), 0)}</b> ｜ PV <b>{_num(tt.get('pv', 0), 0)}</b> ｜ App 新增 {_num(tt.get('installs', 0), 0)}"
            if tt_ok
            else "• 今日实时：<i>数据暂不可用</i>"
        ),
        (
            f"• 昨日 OTC：挂单 {_num(ty.get('orders', 0), 0)} 笔 ｜ 成交 <b>{_num(ty.get('fills', 0), 0)} 笔 / ${_num(ty.get('fillDai', 0), 2)} DAI</b> ｜ 域名 {_num(ty.get('nmN', 0), 0)} 个"
            if ty_ok
            else "• 昨日 OTC：<i>数据暂不可用</i>"
        ),
        (
            "• 昨日闪兑：<i>闪兑缓存读取异常，暂不可用</i>"
            if swap_warn
            else f"• 昨日闪兑：聚合/美股 {_num(sy.get('aggN', 0), 0)} 笔（量 ${_num(sy.get('aggVolUsd', 0), 0)} · 费 ${_num(sy.get('aggFeeUsd', 0), 2)}）｜ OTC 扫单 {_num(sy.get('otcN', 0), 0)} 笔（费 ${_num(sy.get('otcFeeUsd', 0), 2)}）"
        ),
    ])
    if partial_warns:
        m1.append(f"• ⚠️ 部分辅助缓存读取提醒：{_esc(' ; '.join(partial_warns[:3]))}")
    if isinstance(ddz, dict) and ddz.get("online") is not None:
        m1.append(f"• 斗地主实时大厅：在线 <b>{_num(ddz.get('online', 0), 0)}</b> 人 ｜ 活跃桌 {_num(ddz.get('active', 0), 0)} ｜ 等待桌 {_num(ddz.get('waiting', 0), 0)}")

    # 产品热度 Top 5 & 推广渠道 ?from= Top 6
    top_prods = ty.get("topProds") or tt.get("topProds") or []
    top_refs = ty.get("topRefs") or tt.get("topRefs") or []
    if top_prods:
        p_txt = " / ".join(f"{_esc(x.get('name'))}({_num(x.get('users', 0), 0)})" for x in top_prods[:5])
        m1.append(f"• 🔥 热门产品 Top 5：{p_txt}")
    if top_refs:
        r_txt = " / ".join(f"<code>{_esc(x.get('from'))}</code>({_num(x.get('users', 0), 0)})" for x in top_refs[:6])
        m1.append(f"• 📣 推广归因 Top 6：{r_txt}")

    # 工单与风控
    m1.extend([
        "",
        "📮 <b>四、客服工单与系统风控告警</b>",
        f"• 工单：昨日 {_num(tk.get('yest', 0), 0)} 单 ｜ 今日 {_num(tk.get('today', 0), 0)} 单 ｜ 当前待闭单 <b>{_num(tk.get('open', 0), 0)}</b>（最久 {_num(tk.get('oldestH', 0), 1)}h · 均时 {_num(tk.get('avgH', 0), 1)}h）",
    ])
    if risks:
        m1.append(f"• ⚠️ <b>风控预警（{len(risks)} 条）</b>：")
        for rk in risks[:5]:
            lv = _esc(rk.get("lv") or "warn").upper()
            m1.append(f"  - [{lv}] {_esc(rk.get('title'))}")
    else:
        m1.append("• ✅ 系统风控巡检：<b>0 异常告警</b>")

    # ---------------- Message 2: 视频工厂 · 6大模型AI实验室 · 三站SEO/GEO · 客服痛点 ----------------
    vf = d.get("videoFactory") or {}
    lab = d.get("aiLab") or {}
    seo = d.get("growthSeo") or {}
    sites = seo.get("sites") or {}
    s_ail = sites.get("ailgns") or {}
    s_pul = sites.get("anubispulse") or {}
    s_wik = sites.get("lgnswiki") or {}

    m2: List[str] = [
        f"🤖 <b>AiLGNS AI 增长、视频工厂与自主实验日报（2/2）</b>",
        f"🗓 统计周期：<code>{yday} ~ {today}</code>",
        "",
        "🎬 <b>五、Mac Mini Pro 视频工厂（5 Agent 全自动）</b>",
    ]
    if vf.get("connected"):
        m2.extend([
            f"• 最新批次：<code>{_esc(vf.get('latestBatchId') or '-')}</code>（更新：{_esc(vf.get('updatedAt') or '-')}）",
            f"• 产出与分发：产片 <b>{_num(vf.get('videosProduced', 0), 0)}</b> 条 ｜ 全矩阵发布 <b>{_num(vf.get('postsPublished', 0), 0)}</b> 贴 ｜ 自动清缓存 {_num(vf.get('cleanedMb', 0), 0)} MB",
            f"• <code>?from=vf_*</code> 归因进站：昨日 <b>{_num(vf.get('refUsersYest', 0), 0)}</b> ｜ 今日 <b>{_num(vf.get('refUsersToday', 0), 0)}</b>",
        ])
    else:
        m2.append("• 暂未收到新批次上报，等待下次自动批次。")

    m2.extend([
        "",
        "🧪 <b>六、AI×加密自主微产品实验室（6 大模型联席参谋）</b>",
        f"• 状态：<b>{_num(lab.get('modelsOk', 0), 0)}/{_num(lab.get('modelsTotal', 0), 0)}</b> 旗舰模型参谋在线 ｜ 已上线四语微产品 <b>{_num(lab.get('shippedCount', 0), 0)} 款</b>",
        f"• <code>?from=ap_*/wk_*</code> 实验室引流：昨日 <b>{_num(lab.get('refUsersYest', 0), 0)}</b> ｜ 今日 <b>{_num(lab.get('refUsersToday', 0), 0)}</b>",
        f"• 收入直入金库：<code>0xedb9...1e6</code>（零私钥只读验哈希）",
    ])
    shipped_names = lab.get("shippedNames") or []
    if shipped_names:
        m2.append("• 已上线工具：" + "；".join(_esc(x) for x in shipped_names[:4]))
    top_v = lab.get("topVerdicts") or []
    if top_v:
        v_txt = " ｜ ".join(f"{_esc(x.get('label'))}({_num(x.get('score', 0), 0)}分)" for x in top_v[:6])
        m2.append(f"• 6 模型参谋评分：{v_txt}")

    m2.extend([
        "",
        "🌐 <b>七、三站 SEO / AEO / GEO 指挥中心</b>",
        f"• 全网 AI 引用率 SOV：<b>{_num(seo.get('aiSovPct', 0), 1)}%</b> ｜ 追踪词 {_num(seo.get('trackedKeywords', 0), 0)}（蓝海 {_num(seo.get('blueOceanKeywords', 0), 0)}）｜ 昨日 AI 爬虫 {_num(seo.get('yestBotHits', 0), 0)} 次",
        f"• <code>ailgns.dev</code>：GSC 点击 {_num(s_ail.get('gscClicks', 0), 0)} / 曝光 {_num(s_ail.get('gscImpr', 0), 0)} / 收录 {_num(s_ail.get('indexed', 0), 0)}",
        f"• <code>anubispulse.com</code>：GSC 点击 {_num(s_pul.get('gscClicks', 0), 0)} / 曝光 {_num(s_pul.get('gscImpr', 0), 0)} / 收录 {_num(s_pul.get('indexed', 0), 0)}",
        f"• <code>lgnswiki.org</code>：GSC 点击 {_num(s_wik.get('gscClicks', 0), 0)} / 曝光 {_num(s_wik.get('gscImpr', 0), 0)} / 收录 {_num(s_wik.get('indexed', 0), 0)}",
    ])

    m2.extend([
        "",
        f"💬 <b>八、AI 客服近 24h 提问与客户痛点</b>（总计 {_num(chat24.get('total24h', 0), 0)} 次 · 转人工 {_num(chat24.get('human24h', 0), 0)} 次）",
    ])
    top_qs = chat24.get("topQuestions") or []
    if top_qs:
        for tq in top_qs[:4]:
            m2.append(f"  · 「{_esc(tq.get('q'))}」（{_num(tq.get('cnt', 0), 0)} 次）")
    else:
        m2.append("  · 近 24h 无高频重复投诉词")

    m2.extend([
        "",
        "🔗 <b>运营后台直达</b>",
        "• 营收与项目排行：https://ailgns.dev/#/partner",
        "• AI 增长/视频/实验室总览：https://ailgns.dev/admin/ai-report/",
        "• 实验室工具矩阵：https://anubispulse.com/zh/lab/ ｜ https://lgnswiki.org/zh/lab/",
    ])

    return [_truncate_safe("\n".join(m1)), _truncate_safe("\n".join(m2))]


def _truncate_safe(text: str, limit: int = MAX_TG_LEN) -> str:
    if len(text) <= limit:
        return text
    lines = text.splitlines()
    out: List[str] = []
    total = 0
    for ln in lines:
        if total + len(ln) + 1 > limit - 40:
            out.append("…（完整明细请点击上方后台链接查看）")
            break
        out.append(ln)
        total += len(ln) + 1
    return "\n".join(out)


def _tg_api(token: str, method: str, payload: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    url = f"https://api.telegram.org/bot{token}/{method}"
    try:
        if payload is not None:
            raw_json = _strip_surrogates(json.dumps(payload, ensure_ascii=False))
            data = raw_json.encode("utf-8", errors="replace")
            req = urllib.request.Request(
                url,
                data=data,
                headers={"Content-Type": "application/json; charset=utf-8", "User-Agent": UA},
                method="POST",
            )
        else:
            req = urllib.request.Request(url, headers={"User-Agent": UA}, method="GET")
        with urllib.request.urlopen(req, timeout=20) as r:
            return json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        body = ""
        try:
            body = e.read().decode("utf-8", "replace")[:240]
        except Exception:
            pass
        # Only deterministic 4xx client/auth/rate rejections guarantee the message was NOT delivered;
        # 5xx gateway/server errors (500/502/503/504) have uncertain delivery outcome.
        outcome = "rejected" if (400 <= int(e.code) < 500) else "uncertain"
        return {"ok": False, "error_code": e.code, "description": body, "outcome": outcome}
    except Exception as e:
        return {"ok": False, "description": str(e)[:240], "outcome": "uncertain"}


def check_bot_in_chat(token: str, chat_id: str) -> Tuple[bool, str]:
    me = _tg_api(token, "getMe")
    if not me.get("ok"):
        return False, f"getMe failed: {me.get('description', 'unknown')}"
    bot_id = (me.get("result") or {}).get("id")
    bot_user = (me.get("result") or {}).get("username", "")
    cm = _tg_api(token, "getChatMember", {"chat_id": chat_id, "user_id": bot_id})
    if not cm.get("ok"):
        return False, f"getChatMember failed: {cm.get('description', 'unknown')}"
    status = (cm.get("result") or {}).get("status", "unknown")
    if status in ("administrator", "creator", "member"):
        return True, f"@{bot_user} status={status} in chat {chat_id}"
    return False, f"@{bot_user} status={status} (请先将 @{bot_user} 拉入群 {chat_id} 并开启发言权限)"


def _state_path() -> Path:
    return STATE_DIR / "tg_ops_digest_state.json"


def _load_state() -> Dict[str, Any]:
    """Fail-closed state loader: only FileNotFoundError initializes empty state.
    Validates top-level and nested dedup fields so corrupted state can never cause duplicate sends."""
    p = _state_path()
    try:
        raw = p.read_text(encoding="utf-8")
    except FileNotFoundError:
        return {}
    d = json.loads(raw)
    if not isinstance(d, dict):
        raise ValueError(f"corrupt state file {p}: root is not a JSON object")
    for str_k in ("lastSentDay", "lastSentAt", "partialDay", "chatId"):
        if str_k in d and not isinstance(d[str_k], str):
            raise ValueError(f"corrupt state file {p}: '{str_k}' must be a string")
    for list_k in ("messageIds", "pendingParts", "uncertainParts"):
        if list_k in d:
            if not isinstance(d[list_k], list):
                raise ValueError(f"corrupt state file {p}: '{list_k}' must be a list")
            if list_k != "messageIds" and not all(isinstance(x, int) and not isinstance(x, bool) and x >= 1 for x in d[list_k]):
                raise ValueError(f"corrupt state file {p}: '{list_k}' contains invalid part index")
    if "sentParts" in d:
        if not isinstance(d["sentParts"], dict):
            raise ValueError(f"corrupt state file {p}: 'sentParts' must be an object")
        for dk, dv in d["sentParts"].items():
            if not isinstance(dk, str) or not isinstance(dv, list) or not all(isinstance(x, int) and not isinstance(x, bool) and x >= 1 for x in dv):
                raise ValueError(f"corrupt state file {p}: invalid sentParts[{dk!r}] entry")
    return d


def run_daily_ops_digest(dry_run: bool = False, force: bool = False) -> Tuple[bool, str]:
    """Fetch all backend reports and send the daily consolidated digest once per Beijing day."""
    today_bj = bj_now().strftime("%Y-%m-%d")
    chat_id = os.environ.get("TG_OPS_CHAT_ID", DEFAULT_OPS_CHAT_ID).strip() or DEFAULT_OPS_CHAT_ID
    token = os.environ.get("TG_BOT_TOKEN", "").strip()

    STATE_DIR.mkdir(parents=True, exist_ok=True)
    lock_fp = open(STATE_DIR / "tg_ops_digest.lock", "w")
    try:
        fcntl.flock(lock_fp.fileno(), fcntl.LOCK_EX)
        if dry_run:
            st = {}
        else:
            try:
                st = _load_state()
            except Exception as se:
                return False, f"aborted digest send: unreadable or corrupt state file (preserved intact): {se}"
        saved_chat = st.get("chatId", "")
        if not dry_run and not force and saved_chat and saved_chat != chat_id and st.get("partialDay") == today_bj:
            return False, f"aborted: target chatId changed mid-day ({saved_chat} -> {chat_id}); use --force to confirm"
        if not dry_run and not force and st.get("lastSentDay") == today_bj and (not saved_chat or saved_chat == chat_id):
            return True, f"already sent today ({today_bj}) at {st.get('lastSentAt', '')}"

        digest = fetch_ops_digest()
        messages = format_digest_messages(digest)

        if dry_run:
            return True, "\n\n" + ("\n" + "=" * 54 + "\n").join(messages)

        if not token:
            return False, "TG_BOT_TOKEN not configured in environment"

        in_chat, mem_msg = check_bot_in_chat(token, chat_id)
        if not in_chat:
            return False, f"bot not ready in target chat: {mem_msg}"

        sent_parts_map = st.get("sentParts") if isinstance(st.get("sentParts"), dict) else {}
        already_sent_idxs = set(sent_parts_map.get(today_bj) or []) if not force else set()
        sent_ids = list(st.get("messageIds") or []) if (not force and st.get("partialDay") == today_bj) else []
        pending_parts = set(st.get("pendingParts") or st.get("uncertainParts") or []) if (not force and st.get("partialDay") == today_bj) else set()

        def _persist_progress(done_day: str = "", done_at: str = "", extra: Optional[Dict[str, Any]] = None) -> None:
            rec: Dict[str, Any] = {
                "lastSentDay": done_day if done_day else st.get("lastSentDay", ""),
                "lastSentAt": done_at if done_at else st.get("lastSentAt", ""),
                "partialDay": today_bj,
                "sentParts": {today_bj: sorted(already_sent_idxs)},
                "pendingParts": sorted(pending_parts),
                "messageIds": sent_ids,
                "chatId": chat_id,
            }
            if extra:
                rec.update(extra)
            _atomic_write_json(_state_path(), rec)

        for idx, text in enumerate(messages, 1):
            if idx in already_sent_idxs:
                continue
            if idx in pending_parts:
                return False, f"part {idx}/{len(messages)} has pending/uncertain prior attempt; manual/force check required to avoid duplicate send"

            # Write-ahead durable checkpoint BEFORE network send:
            # if disk write fails -> nothing is sent; if post-send write fails or HTTP 5xx/timeout occurs ->
            # idx remains durably marked pending so automatic retry will NEVER duplicate an already-delivered message.
            pending_parts.add(idx)
            try:
                _persist_progress()
            except Exception as we:
                return False, f"aborted before sending part {idx}/{len(messages)}: failed persisting write-ahead state ({we})"

            res = _tg_api(
                token,
                "sendMessage",
                {
                    "chat_id": chat_id,
                    "text": text,
                    "parse_mode": "HTML",
                    "disable_web_page_preview": True,
                },
            )
            if not res.get("ok"):
                if res.get("outcome") == "rejected":
                    # Deterministic 4xx rejection guarantees Telegram did NOT deliver the message; clear pending for safe retry
                    pending_parts.discard(idx)
                    try:
                        _persist_progress()
                    except Exception:
                        pass
                return False, f"sendMessage part {idx}/{len(messages)} failed ({res.get('outcome', 'uncertain')}): {res.get('description', res)}"

            # Confirmed delivery: transition idx from pending -> sent immediately
            pending_parts.discard(idx)
            already_sent_idxs.add(idx)
            sent_ids.append((res.get("result") or {}).get("message_id"))
            try:
                _persist_progress()
            except Exception as ce:
                # Disk error after confirmed send: write-ahead pending_parts STILL contains idx on disk, preventing duplicate retry
                return False, f"part {idx}/{len(messages)} delivered (msg_id={sent_ids[-1]}) but failed updating checkpoint: {ce}"
            if idx < len(messages):
                time.sleep(1.0)

        _persist_progress(
            done_day=today_bj,
            done_at=bj_stamp(),
            extra={"reportYesterday": digest.get("yesterday", "")},
        )
        return True, f"sent {len(messages)} digest messages to {chat_id} (msg_ids={sent_ids})"
    finally:
        lock_fp.close()


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="AiLGNS Daily All-Backend Telegram Ops Digest")
    ap.add_argument("--dry-run", action="store_true", help="Fetch live report and print formatted Telegram messages without sending")
    ap.add_argument("--send-now", action="store_true", help="Send digest now (respects daily dedup unless --force)")
    ap.add_argument("--force", action="store_true", help="Force send even if already sent today")
    args = ap.parse_args()
    if args.dry_run:
        ok, out = run_daily_ops_digest(dry_run=True)
        print(out)
        sys.exit(0 if ok else 1)
    ok, msg = run_daily_ops_digest(dry_run=False, force=args.force)
    print(f"[agent_tg_digest] ok={ok} {msg}")
    sys.exit(0 if ok else 1)
