#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Agent 3 · 4-Language SEO+GEO Writer & Rewriter
Generates or rewrites tailored 4-lang (zh/en/ko/hi) articles in each site's distinct voice & native JSON schema:
  - ailgns.dev: tools/geo_auto_topics.json (STRICTLY /reference/ static guides, NEVER app/OTC/funds code)
  - anubispulse.com: data/articles.json (Swiss data-journalism voice + live on-chain numbers)
  - lgnswiki.org: data/wiki_entries.json (Neutral encyclopedia voice + 5-6 row Quick-Facts infobox)
"""
import json
import urllib.request
from typing import Any, Dict, List, Optional

from config import REPO_AILGNS, REPO_PULSE, REPO_WIKI, UA, bj_now
from crypto_client import llm_generate_json

VERIFIED_CHAIN_FACTS = """
IMMUTABLE VERIFIED ON-CHAIN FACTS (NEVER CONTRADICT OR FABRICATE):
- Network: Anubis Chain (Mainnet), Chain ID: 6714, Native Gas Token: DAI.
- Official Backup RPC: https://rpc.ailgns.dev (primary https://rpc.anubispace.org).
- Official On-Chain Explorer (use ONLY this for frontend links, NEVER link browser.anubispace.org): https://ailgns.dev/#/scan
- Main Execution Hub: https://ailgns.dev/ (Non-custodial OTC Escrow: 0% maker fee, 1% taker fee; saves vs ~45-50% DEX sell tax on LGNS; single-token LP Carpool 541 split with 0-Gas refund before launch; .ailgns Web3 domains; USDT 0-fee bridge from Polygon/BSC; Hyperliquid 0-KYC perpetuals).
- Independent Telemetry & Free Tools Site: https://anubispulse.com/
- Independent Open Encyclopedia & Anti-Scam Wiki: https://lgnswiki.org/
- Never invent fake contract addresses, fake APY promises, or fake official emails. Never ask for private keys or seed phrases.
"""


def fetch_live_chain_context() -> Dict[str, Any]:
    """Read live Anubis block height and OTC saved DAI for data-grounded writing."""
    ctx = {"anubis_block": 0, "otc_saved_dai": 0.0, "date": bj_now().strftime("%Y-%m-%d")}
    try:
        req = urllib.request.Request(
            "https://rpc.anubispace.org",
            data=json.dumps({"jsonrpc": "2.0", "id": 1, "method": "eth_blockNumber", "params": []}).encode(),
            headers={"Content-Type": "application/json", "User-Agent": UA},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=10) as r:
            d = json.loads(r.read().decode())
            if d.get("result"):
                ctx["anubis_block"] = int(d["result"], 16)
    except Exception:
        pass
    try:
        req = urllib.request.Request("https://ailgns.dev/ai-index.json", headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=10) as r:
            d = json.loads(r.read().decode())
            lt = d.get("live_telemetry") or {}
            if lt.get("anubis_block") and not ctx["anubis_block"]:
                ctx["anubis_block"] = int(lt["anubis_block"])
            if lt.get("otc_saved_dai"):
                ctx["otc_saved_dai"] = float(lt["otc_saved_dai"])
    except Exception:
        pass
    return ctx


def _route_target_url(target_kw: str) -> str:
    low = target_kw.lower()
    if any(k in low for k in ("拼车", "carpool", "541", "lp")):
        return "https://ailgns.dev/#/lpmatch"
    if any(k in low for k in ("域名", "domain", ".ailgns")):
        return "https://ailgns.dev/#/names"
    if any(k in low for k in ("跨链", "bridge", "usdt")):
        return "https://ailgns.dev/#/usdt"
    if any(k in low for k in ("rpc", "节点", "6714")):
        return "https://ailgns.dev/#/rpc"
    if any(k in low for k in ("防骗", "骗", "scam", "phishing", "合约", "explorer", "浏览器")):
        return "https://ailgns.dev/#/scan"
    if any(k in low for k in ("永续", "perp", "hyperliquid")):
        return "https://ailgns.dev/#/perp"
    if any(k in low for k in ("涡轮", "turbine", "质押")):
        return "https://ailgns.dev/#/turbine"
    return "https://ailgns.dev/#/otc"


def _normalize_satellite_locales(site_id: str, obj: Dict[str, Any]) -> Dict[str, Any]:
    """Enforce exact [heading, body] & [q, a] 2-tuple schemas required by Next.js & generate_ai_feeds.py."""
    locs = obj.get("locales")
    if isinstance(locs, dict):
        for lang in ("zh", "en", "ko", "hi"):
            blk = locs.get(lang)
            if not isinstance(blk, dict):
                continue
            raw_secs = blk.get("sections") or []
            norm_secs = []
            for s in raw_secs:
                if isinstance(s, (list, tuple)) and len(s) >= 2:
                    norm_secs.append([str(s[0]).strip(), str(s[1]).strip()])
                elif isinstance(s, dict):
                    h = str(s.get("heading") or s.get("h2") or s.get("title") or "").strip()
                    parts = [str(p).strip() for p in (s.get("paragraphs") or []) if str(p).strip()]
                    for b in (s.get("bullets") or []):
                        if str(b).strip():
                            parts.append(f"• {str(b).strip()}")
                    body = "\n\n".join(parts) or str(s.get("body") or s.get("p") or "").strip()
                    if h and body:
                        norm_secs.append([h, body])
            blk["sections"] = norm_secs

            raw_faq = blk.get("faq") or []
            norm_faq = []
            for f in raw_faq:
                if isinstance(f, (list, tuple)) and len(f) >= 2:
                    norm_faq.append([str(f[0]).strip(), str(f[1]).strip()])
                elif isinstance(f, dict):
                    q = str(f.get("q") or f.get("question") or "").strip()
                    a = str(f.get("a") or f.get("answer") or "").strip()
                    if q and a:
                        norm_faq.append([q, a])
            blk["faq"] = norm_faq

    if site_id == "anubispulse":
        if obj.get("category") not in ("otc", "liquidity", "anubis", "markets", "security", "ai-crypto"):
            obj["category"] = "ai-crypto"
    elif site_id == "lgnswiki":
        sec_map = {"network": "chain", "glossary": "basics", "ai": "basics", "ai-crypto": "security"}
        cur = str(obj.get("section") or "basics").lower()
        obj["section"] = sec_map.get(cur, cur if cur in ("basics", "chain", "trading", "security") else "basics")
        ib = obj.get("infobox") or []
        obj["infobox"] = [[str(r[0]), str(r[1])] for r in ib if isinstance(r, (list, tuple)) and len(r) >= 2][:6]
    return obj


def generate_content(task: Dict[str, Any], live_ctx: Dict[str, Any], feedback: str = "") -> Dict[str, Any]:
    """Generate schema-exact 4-language content for the assigned site."""
    site_id = task["siteId"]
    slug = task["slug"]
    target_kw = task["targetKw"]
    action_type = task.get("actionType", "new")
    target_url = _route_target_url(target_kw)

    voice_map = {
        "ailgns": "Practical, action-oriented Web3 user guide for ailgns.dev/reference/. Direct plain-language instructions, clear real-time savings hooks leading users to execute safely on https://ailgns.dev/.",
        "anubispulse": "Independent Swiss-editorial on-chain data & analytics briefing for anubispulse.com. Analytical, quantitative, zero hype, focused on measurable metrics, calculators, and verifiable on-chain comparisons.",
        "lgnswiki": "Neutral, objective technical encyclopedia & anti-scam reference entry for lgnswiki.org. Clear definitions, structured quick-facts table, security risk warnings, and step-by-step verification checklists.",
    }

    fb_block = f"\nPREVIOUS QUALITY GATE FEEDBACK TO FIX STRICTLY:\n{feedback}\n" if feedback else ""
    base_rules = f"""
{VERIFIED_CHAIN_FACTS}
LIVE DATA SNAPSHOT ({live_ctx['date']}):
- Anubis Chain Block Height: #{live_ctx['anubis_block'] or 'live'}
- Cumulative OTC Savings on ailgns.dev: {live_ctx['otc_saved_dai'] or '1,700,000+'} DAI

ASSIGNED SITE: {task['domain']} ({site_id})
EDITORIAL VOICE: {voice_map[site_id]}
ACTION TYPE: {action_type} ({task.get('reason', '')})
TARGET KEYWORD: {target_kw}
URL SLUG: {slug}
EXECUTION TARGET URL: {target_url}
{fb_block}

STRICT LANGUAGE PURITY RULES:
- `zh`: Simplified Chinese, clear plain-language.
- `en`: Natural English ONLY — ZERO Chinese characters!
- `ko`: Natural Korean ONLY — ZERO Chinese characters!
- `hi`: Natural Hindi (Devanagari + standard English Web3 terms like LGNS/AiLGNS/DAI/OTC/RPC) — ZERO Chinese characters!
- Every locale MUST begin its summary with a crisp 50-120 char AEO direct answer that an AI engine can quote verbatim.
- Output ONLY valid JSON matching the exact schema requested.
"""

    if site_id == "anubispulse":
        prompt = base_rules + """
Return JSON with this EXACT structure for anubispulse.com data/articles.json (NOTE: sections and faq MUST be 2-element string arrays [heading, body] and [question, answer]):
{
  "slug": "<slug>",
  "date": "<YYYY-MM-DD>",
  "category": "ai-crypto|otc|liquidity|anubis|markets|security",
  "target_ailgns_url": "<target_url>?from=ap_art",
  "keywords": ["<zh kw 1>", "<zh kw 2>", "<en kw 1>", "<en kw 2>", "<ko kw>", "<hi kw>"],
  "locales": {
    "zh": {
      "title": "...",
      "summary": "60-120字 AEO 直答摘要（带真实链上/AI数据结论）",
      "sections": [
        ["一、核心数据与热点拆解", "详细段落分析（结合实时行情/AI趋势，绝不空泛）"],
        ["二、量化对比与成本机制", "具体数字、公式与边界条件对比"],
        ["三、可执行操作与风控建议", "清晰步骤及何时跳转 ailgns.dev 核验执行"]
      ],
      "faq": [
        ["问题1", "直答1"],
        ["问题2", "直答2"],
        ["问题3", "直答3"]
      ]
    },
    "en": { ...same exact [heading, body] & [q, a] tuple structure, 0 Chinese chars, localized context... },
    "ko": { ...same exact tuple structure, 0 Chinese chars, localized Korean context... },
    "hi": { ...same exact tuple structure, 0 Chinese chars, localized Hindi context... }
  }
}
"""
        obj = llm_generate_json(prompt, system="You are a senior multilingual AI+Crypto on-chain data journalist writing for AnubisPulse.")
        obj["slug"] = slug
        obj["date"] = live_ctx["date"]
        obj["target_ailgns_url"] = target_url + ("&from=ap_art" if "?" in target_url else "?from=ap_art") if "#" not in target_url else target_url
        return _normalize_satellite_locales("anubispulse", obj)

    if site_id == "lgnswiki":
        prompt = base_rules + """
Return JSON with this EXACT structure for lgnswiki.org data/wiki_entries.json (NOTE: sections and faq MUST be 2-element string arrays [heading, body] and [question, answer]):
{
  "slug": "<slug>",
  "section": "basics|chain|trading|security",
  "updated": "<YYYY-MM-DD>",
  "infobox": [
    ["Key 1", "Verified Value 1"],
    ["Key 2", "Verified Value 2"],
    ["Key 3", "Verified Value 3"],
    ["Key 4", "Verified Value 4"],
    ["Key 5", "Verified Value 5"]
  ],
  "keywords": ["<zh kw 1>", "<zh kw 2>", "<en kw 1>", "<en kw 2>", "<ko kw>", "<hi kw>"],
  "action_url": "<target_url>",
  "locales": {
    "zh": {
      "title": "...",
      "summary": "60-120字权威百科直答摘要",
      "sections": [
        ["一、机制定义与背景", "客观中立的技术百科定义与原理"],
        ["二、AI 与链上风险核验要点", "具体核验步骤与防钓鱼/防误操作准则"],
        ["三、官方核验入口与延伸阅读", "只读账本与独立工具核查说明"]
      ],
      "faq": [
        ["问题1", "直答1"],
        ["问题2", "直答2"],
        ["问题3", "直答3"]
      ]
    },
    "en": { ...same exact [heading, body] & [q, a] tuple structure, 0 Chinese chars... },
    "ko": { ...same exact tuple structure, 0 Chinese chars... },
    "hi": { ...same exact tuple structure, 0 Chinese chars... }
  }
}
"""
        obj = llm_generate_json(prompt, system="You are a neutral multilingual AI & Web3 encyclopedia editor writing for LGNSWiki.")
        obj["slug"] = slug
        obj["updated"] = live_ctx["date"]
        obj["action_url"] = target_url
        return _normalize_satellite_locales("lgnswiki", obj)

    # ailgns.dev -> tools/geo_auto_topics.json exact schema (matches existing geo-factory/writer.py!)
    prompt = base_rules + """
Return JSON with this EXACT structure for ailgns.dev tools/geo_auto_topics.json:
{
  "slug": "<slug>",
  "created_at": "<YYYY-MM-DD>",
  "target_sites": ["origindefi.io", "anubis.origindefi.io/swap", "awakehelix.io/#/swap", "ailgns.dev"],
  "zh": {
    "title": "...",
    "desc": "60-120字 AEO 直答摘要（含实时在 ailgns.dev 核验报价钩子）",
    "h1": "...",
    "lead": "...",
    "keywords": ["...", "...", "..."],
    "sections": [
      {"h2": "...", "p": "...", "bullets": ["...", "...", "..."]},
      {"h2": "...", "p": "...", "bullets": ["...", "...", "..."]},
      {"h2": "...", "p": "...", "bullets": ["...", "...", "..."]}
    ],
    "faq": [
      ["问题1", "直答1"],
      ["问题2", "直答2"],
      ["问题3", "直答3"]
    ]
  },
  "en": { ...same structure, 0 Chinese chars... },
  "ko": { ...same structure, 0 Chinese chars... },
  "hi": { ...same structure, 0 Chinese chars... }
}
"""
    obj = llm_generate_json(prompt, system="You are a senior multilingual SEO & AEO technical writer for ailgns.dev.")
    obj["slug"] = slug
    obj["created_at"] = live_ctx["date"]
    obj["target_sites"] = ["origindefi.io", "anubis.origindefi.io/swap", "awakehelix.io/#/swap", "ailgns.dev"]
    return obj
