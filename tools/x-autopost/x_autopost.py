#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
𝕏 AiLGNS (@AiLGNSOfficial) 每日 3 条图文全自动发布引擎（24×7 云端常驻）

站长铁律：
  1. 全部推文聚焦 AiLGNS / Anubis 生态真实信息与实时链上数据（绝不发无关内容）；
  2. 每条推文结尾必带清晰的 OTC 交易引导与唯一官方短域名归因链接 https://ailgns.dev/?from=x；
  3. 每条必配高颜值 1200×675（16:9）中文信息图海报（浅紫白玻璃卡片 + AiLGNS/Anubis 官方真图标 + 零 AI 乱码矢量排版）；
  4. 每天严格发布 3 条（北京时间 09:30 早报行情 / 14:30 午盘科普 / 20:30 晚间深度），单日单槽幂等防重；
  5. 通过 X API v2 OAuth 2.0 自动续期轮换（POST /2/media/upload + POST /2/tweets），单点独占凭证防止多机冲突；
  6. 每次发布成功自动推送战报至站长 Telegram；违禁词与 X 280 加权字符数硬门禁兜底。

用法：
  python3 x_autopost.py --status
  python3 x_autopost.py --dry-run --slot 09:30
  python3 x_autopost.py --post-now --slot 14:30
  python3 x_autopost.py --daemon
"""
from __future__ import annotations

import argparse
import base64
import datetime
import fcntl
import hashlib
import json
import os
import re
import secrets
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

from PIL import Image, ImageDraw, ImageFilter, ImageFont

TZ_BJ = ZoneInfo("Asia/Shanghai")
HTTP_UA = "AiLGNS-X-AutoPost/1.0"

APP_HOME = Path(os.environ.get("AILGNS_X_HOME", "/opt/ailgns-x-autopost"))
DATA_DIR = APP_HOME / "data"
ASSETS_DIR = APP_HOME / "assets"
OUT_DIR = APP_HOME / "out"
CRED_PATH = Path(os.environ.get("X_CRED_PATH", str(DATA_DIR / "x_credentials.json")))
LEDGER_PATH = DATA_DIR / "x_post_ledger.json"
LOCK_PATH = DATA_DIR / "x_autopost.lock"

OTC_URL = "https://ailgns.dev/?from=x"
TOKEN_URL = "https://api.x.com/2/oauth2/token"
V2_MEDIA_UPLOAD_URL = "https://api.x.com/2/media/upload"
TWEET_URL = "https://api.x.com/2/tweets"
ME_URL = "https://api.x.com/2/users/me"

# 每日 3 条北京时间黄金发布窗口（允许 40 分钟触发容差，单槽幂等只发 1 条）
DEFAULT_SLOTS = ("09:30", "14:30", "20:30")
SLOT_WINDOW_MIN = 40

BANNED_WORDS = (
    "保本", "稳赚", "必涨", "躺赚", "暴富", "百倍", "千倍", "包中",
    "guaranteed", "risk-free", "100x",
)
URL_RE = re.compile(r"https?://\S+")

# Anubis 官方 RPC 默认优先（本站节点仅作最后备用兜底）
ANUBIS_RPCS = (
    "https://rpc.anubispace.org",
    "https://rpc4.anubispace.org",
    "https://rpc2.anubispace.org",
    "https://rpc3.anubispace.org",
    "https://rpc.ailgns.dev",
)

# 6 大真实 AiLGNS 核心主题轮换池（严格匹配当前已上线且验证的真实产品能力，绝不虚构）
TOPIC_POOL: list[dict[str, Any]] = [
    {
        "id": "otc_zero_tax",
        "slot_hint": "09:30",
        "badge": "AiLGNS 每日链上快讯",
        "accent": (118, 58, 245),
        "title": "大额买卖 AiLGNS / LGNS：为什么老手都在用智能合约 OTC？",
        "subtitle": "零卖税 · 零滑点 · 链上合约托管自动结清",
        "bullets": [
            ("0 卖税防滑点", "绕开 DEX 高额交易税与大单砸盘滑点，按真实成交指导价点对点撮合"),
            ("合约托管结清", "资金走公开可查的智能合约托管，买家付款与资产释放原子完成，零中间人跑路风险"),
            ("盘口深度透明", "实时同步买卖双边真实挂单与最近 30 笔中位成交比例，报价清晰不吃闷亏"),
        ],
        "cta_text": "想省税、零滑点买卖 AiLGNS / LGNS？直接前往 AiLGNS OTC 挂单或秒接单",
        "hashtags": "#AiLGNS #LGNS #Anubis #OTC",
    },
    {
        "id": "lp_carpool",
        "slot_hint": "14:30",
        "badge": "AiLGNS 玩法科普",
        "accent": (46, 114, 246),
        "title": "单币也能组 LP？AiLGNS LP 单币拼车彻底告别繁琐配对",
        "subtitle": "只拿 DAI 或 LGNS 即可上车 · 智能撮合自动成对",
        "bullets": [
            ("单币一键参与", "不用自己两边换币算比例，手里只有单边 DAI 或 LGNS 也能轻松组 LP"),
            ("链上全透明撮合", "全流程链上可查，Anubis 自带中文账本实时核验每笔专户流水与状态"),
            ("配套 OTC 秒进出", "手头缺 DAI 或想变现 LGNS/LP，站内一键切回 OTC 零滑点直接成交"),
        ],
        "cta_text": "组 LP 缺单边筹码或想变现收益？立即来 AiLGNS OTC 零滑点交易",
        "hashtags": "#AiLGNS #Anubis #LP拼车 #DeFi",
    },
    {
        "id": "anubis_ecosystem",
        "slot_hint": "20:30",
        "badge": "AiLGNS 生态深度",
        "accent": (132, 62, 238),
        "title": "读懂 AiLGNS 生态闭环：从 Anubis 公链流动性到零摩擦 OTC",
        "subtitle": "一条龙打通交易、跨链、域名与中文区块账本",
        "bullets": [
            ("Anubis 公链主阵地", "实时追踪 Anubis 链上流动性、活跃交易池与核心资产真实深度，数据全网公开"),
            ("0 手续费跨链桥", "Anubis 链与主流 EVM 网络无缝互通，多链资金调度低门槛、高效率"),
            ("交易终点在 OTC", "无论跨链进场买筹码，还是获利回笼资金，最终都可在 AiLGNS OTC 安全闭环"),
        ],
        "cta_text": "布局 AiLGNS / LGNS 生态，大额小额都推荐走 AiLGNS 智能合约 OTC",
        "hashtags": "#AiLGNS #Anubis链 #Web3 #OTC",
    },
    {
        "id": "cnh_compliance",
        "slot_hint": "14:30",
        "badge": "AiLGNS 核心通道",
        "accent": (168, 52, 214),
        "title": "加密资产如何合规落袋？AiLGNS 持牌直出银行卡通道解析",
        "subtitle": "加拿大合规持牌渠道 · 全流程可查 · 守护资金安全",
        "bullets": [
            ("正规合规清结算", "告别来路不明的私下冻卡资金，依托正规持牌汇兑通道直达本人银行卡"),
            ("全自动透明追踪", "下单、链上收款、汇兑结算、银行打款全节点实时可视化，拒绝黑箱等待"),
            ("OTC + 出金无缝衔接", "先在 AiLGNS OTC 把 AiLGNS / LGNS 零卖税换成 DAI，再走站内出金一步到位"),
        ],
        "cta_text": "卖币变现先省税再合规落袋！立即打开 AiLGNS OTC 体验一站式交易",
        "hashtags": "#AiLGNS #OTC #合规出金 #Anubis",
    },
    {
        "id": "security_guide",
        "slot_hint": "20:30",
        "badge": "AiLGNS 安全与防骗",
        "accent": (36, 136, 198),
        "title": "玩转 AiLGNS 必看 3 条安全底线：认准官网、勤查授权、用合约 OTC",
        "subtitle": "拒绝私下转账担保 · 零私钥泄露风险 · 自带中文账本查链",
        "bullets": [
            ("认准唯一官方短域名", "全站对外统一入口 https://ailgns.dev/，警惕仿盘钓鱼链接与假冒客服私聊"),
            ("绝不私下陌生人转账", "任何场外买卖一律走 AiLGNS 智能合约 OTC，避免收款拉黑与假 U 骗局"),
            ("自带体检与中文账本", "站内内置授权体检撤销工具与 Anubis 中文区块浏览器，小白也能一眼看懂链上账本"),
        ],
        "cta_text": "买卖 AiLGNS / LGNS 牢记安全第一，认准官方智能合约 OTC 入口",
        "hashtags": "#AiLGNS #链上安全 #反诈防骗 #OTC",
    },
    {
        "id": "domain_nft_ecosystem",
        "slot_hint": "09:30",
        "badge": "AiLGNS 生态矩阵",
        "accent": (106, 66, 240),
        "title": "不止是交易：.ailgns 链上域名 × AWAKE NFT × 全景 OTC 市场",
        "subtitle": "多市场覆盖 AiLGNS、LGNS、gLGNS、pLGNS 与生态 NFT",
        "bullets": [
            ("多资产一站式 OTC", "支持 AiLGNS、Anubis 链 LGNS、gLGNS、LP 及 AWAKE NFT 多板块点对点交易"),
            (".ailgns 专属身份", "短域名绑定钱包地址，转账辨识度拉满，同时作为多项生态权益凭证"),
            ("真实成交驱动定价", "每个市场展示真实挂单与近 30 笔成交指导价，买得明白、卖得安心"),
        ],
        "cta_text": "想以更优价格买卖 AiLGNS 全系资产？立即前往 AiLGNS OTC 交易",
        "hashtags": "#AiLGNS #LGNS #AWAKE #OTC",
    },
]


def log(msg: str) -> None:
    ts = datetime.datetime.now(TZ_BJ).strftime("%Y-%m-%d %H:%M:%S")
    print(f"[{ts} CST] [x-autopost] {msg}", flush=True)


def load_json(path: Path, default: Any) -> Any:
    if path.exists():
        with path.open("r", encoding="utf-8") as f:
            return json.load(f)
    return default


def save_json_atomic(path: Path, obj: Any, mode: int = 0o644) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    with tmp.open("w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=2)
    os.chmod(tmp, mode)
    os.replace(tmp, path)


def x_weighted_len(text: str) -> int:
    """精确计算 X (Twitter) 280 加权字符数：每个 URL 计 23，中日韩/全角/Emoji 计 2，ASCII 计 1。"""
    urls = URL_RE.findall(text)
    stripped = URL_RE.sub("", text)
    total = len(urls) * 23
    for ch in stripped:
        total += 2 if ord(ch) > 0x10FF else 1
    return total


def sanitize_and_enforce_otc_cta(text: str, limit: int = 274) -> str:
    """强门禁：清除违禁词、强制保证包含 AiLGNS 与 OTC 结尾引导链接、严格控制在 X 280 加权字符内。"""
    out = text.strip()
    for w in BANNED_WORDS:
        out = re.sub(re.escape(w), "", out, flags=re.IGNORECASE)
    # 清除非官方 URL，统一结尾挂载唯一官方 OTC 归因短链
    out = URL_RE.sub("", out).strip()
    out = re.sub(r"\n{3,}", "\n\n", out)
    if "ailgns" not in out.lower():
        out = "【AiLGNS 生态】" + out
    cta_line = f"👉 前往 AiLGNS OTC 零滑点交易：{OTC_URL}"
    if "otc" not in out.lower():
        out = f"{out}\n\n{cta_line}"
    else:
        out = f"{out}\n{cta_line}"

    if x_weighted_len(out) <= limit:
        return out

    # 优先压缩正文行，按完整句号/感叹号/换行截断，绝不删减结尾 OTC 引导链接行
    lines = [ln.strip() for ln in out.splitlines() if ln.strip()]
    tail = lines[-1]
    body_lines = lines[:-1]
    while len(body_lines) > 1 and x_weighted_len("\n".join(body_lines) + "\n" + tail) > limit:
        body_lines.pop()
    body = "\n".join(body_lines)
    if x_weighted_len(body + "\n" + tail) > limit:
        sents = re.split(r"(?<=[。！？!?])", body)
        kept = ""
        for s in sents:
            if not s:
                continue
            cand = (kept + s).strip()
            if x_weighted_len(cand + "\n" + tail) <= limit:
                kept = cand
            else:
                break
        if kept and x_weighted_len(kept) >= 40:
            body = kept
        else:
            while body and x_weighted_len(body + "…\n" + tail) > limit:
                body = body[:-1]
            body = body.rstrip("，。；、 ") + "…"
    return f"{body}\n{tail}" if body else tail


def _http_get_json(url: str, timeout: int = 12) -> Any:
    req = urllib.request.Request(url, headers={"User-Agent": HTTP_UA})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8", errors="replace"))


def fetch_live_ailgns_data() -> dict[str, Any]:
    """实时采集 AiLGNS OTC 指导比例与 Anubis 公链生态大盘数据（严禁虚构数字）。"""
    snap: dict[str, Any] = {
        "fetched_at": datetime.datetime.now(TZ_BJ).strftime("%Y-%m-%d %H:%M"),
        "ailgns_px": None,
        "ailgns_c24": None,
        "ailgns_liq": None,
        "ailgns_vol24": None,
        "total_liq": None,
        "total_vol24": None,
        "active_pools": None,
        "otc_ailgns_buy_ratio": None,
        "otc_ailgns_sell_ratio": None,
        "otc_lgns_buy_ratio": None,
        "otc_lgns_sell_ratio": None,
    }
    try:
        m = _http_get_json("https://ailgns.dev/api/anubis-market", timeout=15)
        st = m.get("stats") or {}
        snap["total_liq"] = float(st.get("totalLiq") or 0) or None
        snap["total_vol24"] = float(st.get("totalVol24") or 0) or None
        snap["active_pools"] = int(st.get("activePools") or 0) or None
        for t in (m.get("tokens") or []):
            if str(t.get("slug") or "").lower() == "ailgns" or str(t.get("sym") or "").lower() == "ailgns":
                snap["ailgns_px"] = float(t.get("px") or 0) or None
                snap["ailgns_c24"] = float(t.get("c24")) if t.get("c24") is not None else None
                snap["ailgns_liq"] = float(t.get("liq") or 0) or None
                snap["ailgns_vol24"] = float(t.get("vol24") or 0) or None
                break
    except Exception as e:
        log(f"⚠️ 拉取 anubis-market 实时大盘失败（改用稳健口径）: {e}")

    try:
        g = _http_get_json("https://ailgns.dev/api/guide", timeout=12)
        if isinstance(g, dict):
            ag = g.get("ailgns") or {}
            lg = g.get("lgns") or {}
            if ag.get("buy"):
                snap["otc_ailgns_buy_ratio"] = float(ag["buy"])
            if ag.get("sell"):
                snap["otc_ailgns_sell_ratio"] = float(ag["sell"])
            if lg.get("buy"):
                snap["otc_lgns_buy_ratio"] = float(lg["buy"])
            if lg.get("sell"):
                snap["otc_lgns_sell_ratio"] = float(lg["sell"])
    except Exception as e:
        log(f"⚠️ 拉取 OTC 指导比例失败: {e}")
    return snap


def _fmt_usd(v: float | None) -> str:
    if v is None or v <= 0:
        return "实时更新中"
    if v >= 1e8:
        return f"${v / 1e8:.2f}亿"
    if v >= 1e6:
        return f"${v / 1e6:.2f}M"
    if v >= 1e3:
        return f"${v:,.0f}"
    return f"${v:,.2f}"


def _pick_topic(ledger: dict[str, Any], slot: str, topic_override: str = "") -> dict[str, Any]:
    if topic_override:
        for t in TOPIC_POOL:
            if t["id"] == topic_override:
                return t
    recent_ids = [p.get("topic_id") for p in (ledger.get("posts") or [])[-5:]]
    # 优先选当前时段匹配且最近未发过的主题
    candidates = [t for t in TOPIC_POOL if t["id"] not in recent_ids]
    if not candidates:
        candidates = TOPIC_POOL[:]
    slot_matched = [t for t in candidates if t.get("slot_hint") == slot]
    if slot_matched:
        return slot_matched[0]
    return candidates[0]


def _call_llm_copy(topic: dict[str, Any], snap: dict[str, Any], slot: str) -> dict[str, Any] | None:
    """调用 DeepSeek / OpenRouter 为当期主题生成新鲜不重复的中文推文正文与配图文案（严格零编造数据）。"""
    ds_key = (os.environ.get("DEEPSEEK_API_KEY") or "").strip()
    or_key = (os.environ.get("OPENROUTER_API_KEY") or "").strip()
    if ds_key:
        endpoint = "https://api.deepseek.com/chat/completions"
        api_key = ds_key
        model = os.environ.get("X_COPY_MODEL", "deepseek-chat")
    elif or_key:
        endpoint = "https://openrouter.ai/api/v1/chat/completions"
        api_key = or_key
        model = os.environ.get("X_COPY_MODEL", "deepseek/deepseek-chat")
    else:
        return None

    data_facts = []
    if snap.get("ailgns_px"):
        chg = f"（24h {snap['ailgns_c24']:+.2f}%）" if snap.get("ailgns_c24") is not None else ""
        data_facts.append(f"AiLGNS 链上参考价 ${snap['ailgns_px']:,.2f}{chg}")
    if snap.get("ailgns_liq"):
        data_facts.append(f"AiLGNS 流动性池 {_fmt_usd(snap['ailgns_liq'])}")
    if snap.get("total_liq") and snap.get("total_vol24"):
        data_facts.append(f"Anubis 全链流动性 {_fmt_usd(snap['total_liq'])}，24h 成交 {_fmt_usd(snap['total_vol24'])}")
    if snap.get("otc_ailgns_buy_ratio"):
        disc = (1.0 - snap["otc_ailgns_buy_ratio"]) * 100.0
        if 0.1 <= disc <= 15.0:
            data_facts.append(f"近期 AiLGNS OTC 真实买单指导价约 DEX 价的 {snap['otc_ailgns_buy_ratio']*100:.2f}%（约省 {disc:.1f}%）")
    facts_str = "；".join(data_facts) if data_facts else "支持 AiLGNS / LGNS 智能合约托管 OTC 零卖税成交"

    slot_label = {"09:30": "早盘快讯", "14:30": "午盘干货科普", "20:30": "晚间深度观察"}.get(slot, "生态速递")
    prompt = f"""你是 AiLGNS 官方中文 X (@AiLGNSOfficial) 资深内容主编。请围绕以下真实主题与链上数据，写一条高质量、接地气、有说服力的中文图文推文。

【时段】北京时间 {slot}（{slot_label}）
【主题】{topic['title']}
【副标题】{topic['subtitle']}
【核心卖点】
1. {topic['bullets'][0][0]}：{topic['bullets'][0][1]}
2. {topic['bullets'][1][0]}：{topic['bullets'][1][1]}
3. {topic['bullets'][2][0]}：{topic['bullets'][2][1]}
【实时真实数据（只能引用以下真实数字，严禁编造）】{facts_str}

【硬性要求】
1. 必须 100% 聚焦 AiLGNS / Anubis / LGNS 生态，自然说人话、有信息密度，不要空洞喊口号；
2. 严禁出现"保本、稳赚、必涨、躺赚、暴富、百倍、包中"等违规词；
3. tweet_body 总字数严格控制在 55~80 个汉字以内（不要加 URL，也不要重复写「前往 OTC 交易」，系统会自动在结尾拼接唯一 OTC 引导语和官网短链），内容完整自然、收尾落在引导 OTC 交易上，末尾带 2 个标签如 #AiLGNS #OTC；
4. poster_title（配图大标题）：14~20 个汉字，强冲击力、一眼看懂核心价值；
5. poster_subtitle（配图副标题）：16~26 个汉字；
6. poster_cards：恰好 3 张卡片，每张包含 heading（5~8 汉字）与 desc（18~26 汉字，精炼饱满，刚好排 2~3 行无单字孤行）。

只返回严格合法 JSON，不要多余文字：
{{
  "tweet_body": "...",
  "poster_title": "...",
  "poster_subtitle": "...",
  "poster_cards": [
    {{"heading": "...", "desc": "..."}},
    {{"heading": "...", "desc": "..."}},
    {{"heading": "...", "desc": "..."}}
  ]
}}"""

    payload = json.dumps({
        "model": model,
        "temperature": 0.75,
        "messages": [
            {"role": "system", "content": "你是克制、专业、讲实话的 Web3 生态内容编辑，严格输出合法 JSON。"},
            {"role": "user", "content": prompt},
        ],
    }, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(
        endpoint,
        data=payload,
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            "User-Agent": HTTP_UA,
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=35) as r:
            res = json.loads(r.read().decode("utf-8", errors="replace"))
        content = (((res.get("choices") or [{}])[0]).get("message") or {}).get("content") or ""
        m = re.search(r"\{[\s\S]*\}", content)
        if not m:
            return None
        obj = json.loads(m.group(0))
        if (
            isinstance(obj.get("tweet_body"), str)
            and isinstance(obj.get("poster_title"), str)
            and isinstance(obj.get("poster_cards"), list)
            and len(obj["poster_cards"]) == 3
        ):
            return obj
    except Exception as e:
        log(f"⚠️ LLM 文案生成失败，使用内置精编模板兜底: {e}")
    return None


def build_post_content(topic: dict[str, Any], snap: dict[str, Any], slot: str, use_llm: bool = True) -> dict[str, Any]:
    llm_obj = _call_llm_copy(topic, snap, slot) if use_llm else None
    if llm_obj:
        raw_tweet = llm_obj["tweet_body"].strip()
        p_title = llm_obj["poster_title"].strip()[:28]
        p_sub = str(llm_obj.get("poster_subtitle") or topic["subtitle"]).strip()[:36]
        p_cards = [
            (str(c.get("heading") or "").strip()[:10], str(c.get("desc") or "").strip()[:36])
            for c in llm_obj["poster_cards"][:3]
        ]
    else:
        data_snippet = ""
        if snap.get("ailgns_px"):
            data_snippet = f"当前 AiLGNS 链上参考价 ${snap['ailgns_px']:,.2f}"
            if snap.get("total_liq"):
                data_snippet += f"，Anubis 链流动性 {_fmt_usd(snap['total_liq'])}"
            data_snippet += "。"
        raw_tweet = (
            f"🔥 {topic['title']}\n"
            f"{data_snippet}{topic['bullets'][0][0]}，{topic['bullets'][1][0]}。{topic['cta_text']}\n"
            f"{topic['hashtags']}"
        )
        p_title = topic["title"]
        p_sub = topic["subtitle"]
        p_cards = list(topic["bullets"])

    final_tweet = sanitize_and_enforce_otc_cta(raw_tweet, limit=274)
    return {
        "topic_id": topic["id"],
        "badge": topic["badge"],
        "accent": topic["accent"],
        "tweet_text": final_tweet,
        "poster_title": p_title,
        "poster_subtitle": p_sub,
        "poster_cards": p_cards,
    }


def _find_font(bold: bool = False) -> str:
    candidates = (
        [
            "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
            "/usr/share/fonts/noto-cjk/NotoSansCJK-Bold.ttc",
            "/System/Library/Fonts/PingFang.ttc",
            "/System/Library/Fonts/STHeiti Medium.ttc",
            "/usr/share/fonts/truetype/droid/DroidSansFallbackFull.ttf",
        ]
        if bold
        else [
            "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
            "/usr/share/fonts/noto-cjk/NotoSansCJK-Regular.ttc",
            "/System/Library/Fonts/PingFang.ttc",
            "/System/Library/Fonts/STHeiti Light.ttc",
            "/usr/share/fonts/truetype/droid/DroidSansFallbackFull.ttf",
        ]
    )
    for p in candidates:
        if os.path.isfile(p):
            return p
    return ""


def _load_font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    fp = _find_font(bold=bold)
    if fp:
        try:
            return ImageFont.truetype(fp, size=size, index=0)
        except Exception:
            try:
                return ImageFont.truetype(fp, size=size)
            except Exception:
                pass
    return ImageFont.load_default()


def _wrap_text(draw: ImageDraw.ImageDraw, text: str, font: Any, max_width: int, max_lines: int = 2) -> list[str]:
    lines: list[str] = []
    cur = ""
    for ch in text:
        if ch == "\n":
            lines.append(cur)
            cur = ""
            continue
        test = cur + ch
        if draw.textlength(test, font=font) <= max_width:
            cur = test
        else:
            if cur:
                lines.append(cur)
            cur = ch
            if len(lines) >= max_lines:
                break
    if cur and len(lines) < max_lines:
        lines.append(cur)
    if len(lines) == max_lines and "".join(lines) != text.replace("\n", ""):
        last = lines[-1]
        while last and draw.textlength(last + "…", font=font) > max_width:
            last = last[:-1]
        lines[-1] = last + "…"
    return lines


def _paste_circle_icon(canvas: Image.Image, icon_path: Path, xy: tuple[int, int], size: int) -> bool:
    if not icon_path.is_file():
        return False
    try:
        ic = Image.open(icon_path).convert("RGBA").resize((size, size), Image.Resampling.LANCZOS)
        mask = Image.new("L", (size, size), 0)
        ImageDraw.Draw(mask).ellipse((0, 0, size - 1, size - 1), fill=255)
        canvas.paste(ic, xy, mask)
        return True
    except Exception:
        return False


def render_x_poster(content: dict[str, Any], snap: dict[str, Any], out_path: Path) -> Path:
    """渲染 1200×675 高清 16:9 AiLGNS 品牌图文信息海报（浅紫白玻璃风 + 官方图标 + 零乱码矢量中文）。"""
    W, H = 1200, 675
    accent = tuple(content.get("accent") or (118, 58, 245))

    # 1. 浅紫白通透品牌底图 + 柔光紫金光晕（延续 ailgns.dev 视觉基线）
    bg = Image.new("RGB", (W, H), (246, 244, 255))
    px = bg.load()
    for y in range(H):
        t = y / float(H - 1)
        r = int(244 + (252 - 244) * t)
        g = int(240 + (249 - 240) * t)
        b = int(255 - (6 * t))
        for x in range(W):
            px[x, y] = (r, g, b)

    glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gd.ellipse((-120, -140, 480, 420), fill=(accent[0], accent[1], accent[2], 36))
    gd.ellipse((780, -80, 1340, 460), fill=(168, 85, 247, 30))
    gd.ellipse((860, 400, 1320, 780), fill=(134, 219, 2, 22))
    glow = glow.filter(ImageFilter.GaussianBlur(radius=68))
    canvas = Image.alpha_composite(bg.convert("RGBA"), glow)
    draw = ImageDraw.Draw(canvas, "RGBA")

    # 细腻点阵网格装饰
    for gx in range(36, W - 20, 44):
        for gy in range(32, H - 20, 44):
            draw.ellipse((gx, gy, gx + 2, gy + 2), fill=(130, 112, 190, 32))

    # 2. 顶部品牌头栏（AiLGNS 标志 + Anubis 链标 + 日期栏目徽章）
    pad_x = 56
    f_brand = _load_font(26, bold=True)
    f_badge = _load_font(19, bold=True)
    f_meta = _load_font(18, bold=False)

    icon_x = pad_x
    if _paste_circle_icon(canvas, ASSETS_DIR / "ailgns.png", (icon_x, 38), 46):
        icon_x += 54
    if _paste_circle_icon(canvas, ASSETS_DIR / "chain-anubis.png", (icon_x - 14, 58), 24):
        icon_x += 16
    brand_x = icon_x + 8
    draw.text((brand_x, 45), "AiLGNS OTC", font=f_brand, fill=(28, 22, 54, 255))

    # 栏目胶囊徽章（柔和浅紫实色底 + 深紫高清字）
    badge_txt = str(content.get("badge") or "AiLGNS 生态速递")
    bw = int(draw.textlength(badge_txt, font=f_badge)) + 36
    bx1 = brand_x + int(draw.textlength("AiLGNS OTC", font=f_brand)) + 24
    draw.rounded_rectangle((bx1, 42, bx1 + bw, 80), radius=19, fill=(235, 227, 255, 255), outline=(196, 178, 250, 255), width=2)
    draw.text((bx1 + 18, 49), badge_txt, font=f_badge, fill=(accent[0], accent[1], accent[2], 255))

    # 右上角实时数据胶囊（Anubis 链实盘数据或日期，留足绿点与右侧内边距）
    date_txt = datetime.datetime.now(TZ_BJ).strftime("%Y.%m.%d")
    if snap.get("ailgns_px"):
        right_pill = f"AiLGNS ${snap['ailgns_px']:,.2f}  ·  Anubis 链  ·  {date_txt}"
    else:
        right_pill = f"Anubis 公链生态  ·  {date_txt}"
    rw = int(draw.textlength(right_pill, font=f_meta)) + 54
    rx1 = W - pad_x - rw
    draw.rounded_rectangle((rx1, 43, W - pad_x, 79), radius=18, fill=(255, 255, 255, 240), outline=(218, 210, 242, 255), width=2)
    draw.ellipse((rx1 + 16, 56, rx1 + 26, 66), fill=(134, 219, 2, 255))
    draw.text((rx1 + 34, 50), right_pill, font=f_meta, fill=(65, 58, 96, 255))

    # 3. 主标题 + 副标题
    f_title = _load_font(42, bold=True)
    f_sub = _load_font(23, bold=False)
    title_lines = _wrap_text(draw, str(content["poster_title"]), f_title, W - pad_x * 2, max_lines=2)
    ty = 112
    for ln in title_lines:
        draw.text((pad_x, ty), ln, font=f_title, fill=(22, 16, 48, 255))
        ty += 56
    sub_y = ty + 6
    sub_lines = _wrap_text(draw, str(content["poster_subtitle"]), f_sub, W - pad_x * 2, max_lines=1)
    if sub_lines:
        draw.text((pad_x, sub_y), sub_lines[0], font=f_sub, fill=(92, 82, 128, 255))

    # 4. 中部 3 张纯白玻璃卡片（柔光投影层 + 清晰彩色编号胶囊）
    card_top = max(sub_y + 44, 264)
    card_h = 252
    gap = 24
    card_w = (W - pad_x * 2 - gap * 2) // 3
    f_num = _load_font(18, bold=True)
    f_ch = _load_font(25, bold=True)
    f_cd = _load_font(20, bold=False)
    f_stat = _load_font(17, bold=True)

    # 高斯柔光卡片阴影层
    shadow_layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    sd = ImageDraw.Draw(shadow_layer, "RGBA")
    for i in range(3):
        cx1 = pad_x + i * (card_w + gap)
        sd.rounded_rectangle((cx1, card_top + 8, cx1 + card_w, card_top + card_h + 10), radius=24, fill=(84, 62, 160, 26))
    shadow_layer = shadow_layer.filter(ImageFilter.GaussianBlur(radius=14))
    canvas = Image.alpha_composite(canvas, shadow_layer)
    draw = ImageDraw.Draw(canvas, "RGBA")

    live_footers = [
        f"AiLGNS 流动性 {_fmt_usd(snap.get('ailgns_liq'))}" if snap.get("ailgns_liq") else "智能合约托管 · 链上可验",
        f"Anubis 24h 成交 {_fmt_usd(snap.get('total_vol24'))}" if snap.get("total_vol24") else "Anubis 官方节点直连",
        f"OTC 买盘参考 {snap['otc_ailgns_buy_ratio']*100:.2f}% DEX价" if snap.get("otc_ailgns_buy_ratio") else "0 卖税 · 零滑点成交",
    ]
    badge_styles = [
        ((118, 58, 245, 255), (239, 232, 255, 255)),
        ((37, 118, 242, 255), (229, 241, 255, 255)),
        ((16, 152, 108, 255), (224, 249, 239, 255)),
    ]

    cards = list(content.get("poster_cards") or [])[:3]
    for i, (heading, desc) in enumerate(cards):
        cx1 = pad_x + i * (card_w + gap)
        cy1 = card_top
        cx2 = cx1 + card_w
        cy2 = cy1 + card_h
        fg_col, bg_col = badge_styles[i % len(badge_styles)]

        draw.rounded_rectangle((cx1, cy1, cx2, cy2), radius=24, fill=(255, 255, 255, 250), outline=(226, 220, 246, 255), width=2)
        draw.rounded_rectangle((cx1 + 24, cy1 + 22, cx1 + 78, cy1 + 52), radius=15, fill=bg_col)
        draw.text((cx1 + 39, cy1 + 26), f"0{i + 1}", font=f_num, fill=fg_col)

        h_lines = _wrap_text(draw, heading, f_ch, card_w - 48, max_lines=1)
        draw.text((cx1 + 24, cy1 + 66), h_lines[0] if h_lines else heading, font=f_ch, fill=(26, 20, 54, 255))

        d_lines = _wrap_text(draw, desc, f_cd, card_w - 48, max_lines=3)
        dy = cy1 + 108
        for dl in d_lines:
            draw.text((cx1 + 24, dy), dl, font=f_cd, fill=(84, 78, 112, 255))
            dy += 31

        draw.line((cx1 + 24, cy2 - 46, cx2 - 24, cy2 - 46), fill=(235, 231, 248, 255), width=1)
        draw.text((cx1 + 24, cy2 - 34), live_footers[i], font=f_stat, fill=fg_col)

    # 5. 底部强转化 OTC 引导横幅（深紫蓝高质感胶囊条）
    bar_y1 = H - 114
    bar_y2 = H - 36
    draw.rounded_rectangle((pad_x, bar_y1, W - pad_x, bar_y2), radius=22, fill=(36, 22, 82, 255))
    # 左侧品牌点缀条
    draw.rounded_rectangle((pad_x + 14, bar_y1 + 16, pad_x + 22, bar_y2 - 16), radius=4, fill=(134, 219, 2, 255))

    f_cta_main = _load_font(25, bold=True)
    f_cta_sub = _load_font(17, bold=False)
    f_cta_btn = _load_font(22, bold=True)
    draw.text((pad_x + 40, bar_y1 + 13), "前往 AiLGNS 智能合约 OTC 交易", font=f_cta_main, fill=(255, 255, 255, 255))
    draw.text((pad_x + 40, bar_y1 + 46), "0 卖税 · 零滑点 · 合约托管自动结清 · 认准官方主短域名", font=f_cta_sub, fill=(202, 194, 236, 255))

    # 右侧高亮按钮 pill
    btn_txt = "ailgns.dev  →"
    btn_w = int(draw.textlength(btn_txt, font=f_cta_btn)) + 52
    bx2 = W - pad_x - 18
    bx1 = bx2 - btn_w
    draw.rounded_rectangle((bx1, bar_y1 + 14, bx2, bar_y2 - 14), radius=16, fill=(124, 58, 237, 255), outline=(176, 134, 255, 255), width=2)
    draw.text((bx1 + 26, bar_y1 + 25), btn_txt, font=f_cta_btn, fill=(255, 255, 255, 255))

    out_path.parent.mkdir(parents=True, exist_ok=True)
    canvas.convert("RGB").save(out_path, format="PNG", optimize=True)
    return out_path


# ---------------------------------------------------------------------------
# X API v2 OAuth 2.0 凭证自动刷新 + 图片上传 + 图文发推
# ---------------------------------------------------------------------------
def _load_x_creds() -> dict[str, Any]:
    if not CRED_PATH.is_file():
        raise FileNotFoundError(f"缺少 X 凭证文件: {CRED_PATH}")
    with CRED_PATH.open("r", encoding="utf-8") as f:
        c = json.load(f)
    if not (c.get("refresh_token") and c.get("client_id") and c.get("client_secret")):
        raise ValueError("x_credentials.json 缺少 OAuth 2.0 刷新凭据")
    return c


def _http_x(method: str, url: str, headers: dict[str, str], data: bytes | None = None, timeout: int = 60) -> tuple[int, dict[str, Any]]:
    hdrs = {"User-Agent": HTTP_UA}
    hdrs.update(headers)
    req = urllib.request.Request(url, data=data, headers=hdrs, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            body = r.read().decode("utf-8", errors="replace")
            return r.status, (json.loads(body) if body.strip() else {})
    except urllib.error.HTTPError as e:
        err = e.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"X API HTTP {e.code} ({method} {url}): {err[:400]}") from e


def _refresh_x_oauth2(creds: dict[str, Any]) -> str:
    basic = base64.b64encode(f"{creds['client_id']}:{creds['client_secret']}".encode("utf-8")).decode("ascii")
    form = urllib.parse.urlencode({
        "grant_type": "refresh_token",
        "refresh_token": creds["refresh_token"],
    }).encode("utf-8")
    _, tok = _http_x(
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
    save_json_atomic(CRED_PATH, creds, mode=0o600)
    return str(creds["access_token"])


def _build_multipart_image(fname: str, fbytes: bytes, mime: str = "image/png") -> tuple[bytes, str]:
    boundary = "----AiLGNSXMedia" + secrets.token_hex(8)
    parts = [
        f'--{boundary}\r\nContent-Disposition: form-data; name="media_category"\r\n\r\ntweet_image\r\n'.encode("utf-8"),
        f'--{boundary}\r\nContent-Disposition: form-data; name="media_type"\r\n\r\n{mime}\r\n'.encode("utf-8"),
        (
            f'--{boundary}\r\nContent-Disposition: form-data; name="media"; filename="{fname}"\r\n'
            f'Content-Type: {mime}\r\n\r\n'
        ).encode("utf-8") + fbytes + b"\r\n",
        f"--{boundary}--\r\n".encode("utf-8"),
    ]
    return b"".join(parts), f"multipart/form-data; boundary={boundary}"


def _req_x_oauth2(method: str, url: str, creds: dict[str, Any], json_body: dict[str, Any] | None = None, img_bytes: tuple[str, bytes] | None = None) -> dict[str, Any]:
    token = creds.get("access_token") if (creds.get("access_token") and time.time() < float(creds.get("expires_at") or 0)) else _refresh_x_oauth2(creds)
    for attempt in range(2):
        headers = {"Authorization": f"Bearer {token}"}
        data = None
        if json_body is not None:
            headers["Content-Type"] = "application/json"
            data = json.dumps(json_body, ensure_ascii=False).encode("utf-8")
        elif img_bytes is not None:
            data, ctype = _build_multipart_image(img_bytes[0], img_bytes[1], "image/png")
            headers["Content-Type"] = ctype
        try:
            _, res = _http_x(method, url, headers=headers, data=data, timeout=60)
            return res
        except RuntimeError as e:
            if attempt == 0 and "HTTP 401" in str(e):
                token = _refresh_x_oauth2(creds)
                continue
            raise
    raise RuntimeError("X API 请求失败")


def publish_image_tweet(image_path: Path, text: str) -> dict[str, str]:
    creds = _load_x_creds()
    img_raw = image_path.read_bytes()
    up_res = _req_x_oauth2("POST", V2_MEDIA_UPLOAD_URL, creds, img_bytes=(image_path.name, img_raw))
    media_id = str(((up_res.get("data") or up_res).get("id")) or "")
    if not media_id:
        raise RuntimeError(f"X 图片上传未返回 media_id: {up_res}")
    tw_res = _req_x_oauth2(
        "POST",
        TWEET_URL,
        creds,
        json_body={"text": text, "media": {"media_ids": [media_id]}},
    )
    tid = str(((tw_res.get("data") or {}).get("id")) or "")
    if not tid:
        raise RuntimeError(f"X 发推未返回 tweet_id: {tw_res}")
    return {
        "tweet_id": tid,
        "media_id": media_id,
        "url": f"https://x.com/AiLGNSOfficial/status/{tid}",
    }


def notify_telegram(msg: str) -> None:
    bot = (os.environ.get("TG_BOT_TOKEN") or "").strip()
    chat = (os.environ.get("TG_OPS_CHAT_ID") or "").strip()
    if not (bot and chat):
        return
    try:
        payload = json.dumps({"chat_id": chat, "text": msg, "disable_web_page_preview": False}).encode("utf-8")
        req = urllib.request.Request(
            f"https://api.telegram.org/bot{bot}/sendMessage",
            data=payload,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        urllib.request.urlopen(req, timeout=15).read()
    except Exception as e:
        log(f"⚠️ Telegram 战报推送失败: {e}")


def run_slot(slot: str, *, dry_run: bool = False, force: bool = False, topic_override: str = "", use_llm: bool = True) -> dict[str, Any]:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    with LOCK_PATH.open("w") as lk:
        fcntl.flock(lk, fcntl.LOCK_EX)
        today = datetime.datetime.now(TZ_BJ).strftime("%Y-%m-%d")
        slot_key = f"{today}::{slot}"
        ledger = load_json(LEDGER_PATH, {"posts": []})
        posted_keys = {p.get("slot_key") for p in (ledger.get("posts") or []) if p.get("status") == "published"}
        if not dry_run and not force and slot_key in posted_keys:
            log(f"⏭️ 今日槽位 {slot_key} 已发布，幂等跳过")
            return {"skipped": True, "slot_key": slot_key}

        snap = fetch_live_ailgns_data()
        topic = _pick_topic(ledger, slot, topic_override=topic_override)
        content = build_post_content(topic, snap, slot, use_llm=use_llm)

        ts_tag = datetime.datetime.now(TZ_BJ).strftime("%Y%m%d_%H%M%S")
        img_file = OUT_DIR / f"x_{ts_tag}_{topic['id']}.png"
        render_x_poster(content, snap, img_file)
        wlen = x_weighted_len(content["tweet_text"])
        log(f"🎨 已生成图文素材: {img_file.name} | 主题={topic['id']} | 加权字数={wlen}/280")

        if dry_run:
            return {
                "dry_run": True,
                "slot_key": slot_key,
                "topic_id": topic["id"],
                "weighted_len": wlen,
                "tweet_text": content["tweet_text"],
                "image_path": str(img_file),
            }

        pub = publish_image_tweet(img_file, content["tweet_text"])
        rec = {
            "slot_key": slot_key,
            "date": today,
            "slot": slot,
            "topic_id": topic["id"],
            "status": "published",
            "tweet_id": pub["tweet_id"],
            "media_id": pub["media_id"],
            "url": pub["url"],
            "text_hash": hashlib.sha256(content["tweet_text"].encode("utf-8")).hexdigest()[:16],
            "tweet_text": content["tweet_text"],
            "image_file": img_file.name,
            "published_at": datetime.datetime.now(TZ_BJ).isoformat(),
        }
        posts = ledger.get("posts") or []
        posts.append(rec)
        ledger["posts"] = posts[-180:]
        save_json_atomic(LEDGER_PATH, ledger)
        log(f"✅ X 图文推文发布成功: {pub['url']}")
        notify_telegram(
            f"𝕏 @AiLGNSOfficial 每日图文已自动发布（{today} {slot}）\n"
            f"📌 主题：{content['poster_title']}\n"
            f"🔗 推文直链：{pub['url']}\n\n"
            f"{content['tweet_text']}"
        )
        # 清理 7 天前本地旧图，控制磁盘占用
        cutoff = time.time() - 7 * 86400
        for old in OUT_DIR.glob("x_*.png"):
            try:
                if old.stat().st_mtime < cutoff:
                    old.unlink()
            except OSError:
                pass
        return rec


def run_daemon(slots: tuple[str, ...]) -> None:
    log(f"🚀 启动 AiLGNS X 每日 3 条图文守护进程 | 北京时间窗口={list(slots)}")
    while True:
        try:
            now = datetime.datetime.now(TZ_BJ)
            now_mins = now.hour * 60 + now.minute
            today = now.strftime("%Y-%m-%d")
            ledger = load_json(LEDGER_PATH, {"posts": []})
            done_keys = {p.get("slot_key") for p in (ledger.get("posts") or []) if p.get("status") == "published"}
            for sl in slots:
                hh, mm = map(int, sl.split(":"))
                sl_mins = hh * 60 + mm
                if sl_mins <= now_mins < (sl_mins + SLOT_WINDOW_MIN):
                    skey = f"{today}::{sl}"
                    if skey not in done_keys:
                        log(f"⏰ 命中北京时间发布槽位 {skey}，开始生成并发布图文推文...")
                        try:
                            run_slot(sl, dry_run=False, force=False, use_llm=True)
                        except Exception as e:
                            log(f"❌ 槽位 {skey} 发布异常: {e}")
                            notify_telegram(f"⚠️ 𝕏 @AiLGNSOfficial 自动发推异常（{skey}）：{str(e)[:260]}")
                            time.sleep(300)
        except Exception as loop_err:
            log(f"⚠️ 主循环异常: {loop_err}")
        time.sleep(60)


def main() -> None:
    ap = argparse.ArgumentParser(description="AiLGNS X (@AiLGNSOfficial) 每日 3 条图文自动发布器")
    ap.add_argument("--status", action="store_true", help="查看账号绑定与最近发布记录")
    ap.add_argument("--dry-run", action="store_true", help="仅生成文案与配图不发推")
    ap.add_argument("--post-now", action="store_true", help="立即执行单次真实图文发推")
    ap.add_argument("--daemon", action="store_true", help="24×7 常驻按北京时间 09:30/14:30/20:30 发推")
    ap.add_argument("--slot", default="09:30", help="指定槽位 (09:30 / 14:30 / 20:30)")
    ap.add_argument("--topic", default="", help="可选指定主题 ID")
    ap.add_argument("--force", action="store_true", help="忽略当日槽位幂等锁强制补发")
    ap.add_argument("--no-llm", action="store_true", help="跳过 LLM 使用内置精编文案")
    args = ap.parse_args()

    slots_env = (os.environ.get("X_POST_SLOTS_BJ") or "").strip()
    slots = tuple(s.strip() for s in slots_env.split(",") if re.fullmatch(r"\d{2}:\d{2}", s.strip())) or DEFAULT_SLOTS

    if args.status:
        creds = _load_x_creds()
        me = _req_x_oauth2("GET", ME_URL, creds).get("data") or {}
        ledger = load_json(LEDGER_PATH, {"posts": []})
        print(json.dumps({
            "account": f"@{me.get('username')} ({me.get('name')})",
            "id": me.get("id"),
            "scopes": creds.get("oauth2_scopes"),
            "slots_bj": list(slots),
            "total_published": len(ledger.get("posts") or []),
            "recent": (ledger.get("posts") or [])[-3:],
        }, ensure_ascii=False, indent=2))
        return
    if args.dry_run:
        res = run_slot(args.slot, dry_run=True, force=True, topic_override=args.topic, use_llm=not args.no_llm)
        print(json.dumps(res, ensure_ascii=False, indent=2))
        return
    if args.post_now:
        res = run_slot(args.slot, dry_run=False, force=args.force, topic_override=args.topic, use_llm=not args.no_llm)
        print(json.dumps(res, ensure_ascii=False, indent=2))
        return
    if args.daemon:
        run_daemon(slots)
        return
    ap.print_help()


if __name__ == "__main__":
    main()
