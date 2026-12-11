#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
✍️ AiLGNS 全自动四语 GEO 内容生成与硬核事实审核器（writer.py）
使用 DeepSeek API（默认 deepseek-reasoner / deepseek-chat），严格基于仓库真实合约与规则，
把每日抓取的 origindefi.io / anubis.origindefi.io/swap / awakehelix.io/#/swap / ailgns.dev 高意图搜索词，
生成 1 套完整 4 语（zh / en / ko / hi）静态 GEO 专题数据，并通过防幻觉 + 合规 + 零外部浏览器 + 零断链门禁。
"""
import json
import os
import re
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
INVITE_URL = "https://awakehelix.io/#/community?ref=0x5505d382bf5D705c5D3Ec0cBFc17a3DDe394B322"

# 允许出现在正文与来源中的合法链上地址（绝不允许 LLM 编造任何未核实 0x 地址！）
VERIFIED_ADDRESSES = {
    "0x5505d382bf5d705c5d3ec0cbfc17a3dde394b322",  # AiLGNS community invite ref (not a third-party official link)
    "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb",  # Anubis AiLGNS (18 dec)
    "0x4d1d808a081fdac440703b3765fc61f8028c06b8",  # Anubis Bridged LGNS (9 dec)
    "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14",  # Anubis DAI (18 dec)
    "0xeb51d9a39ad5eef215dc0bf39a8821ff804a0f01",  # Polygon Origin LGNS (9 dec)
    "0x8f3cf7ad23cd3cadbd9735aff958023239c6a063",  # Polygon DAI (18 dec)
    "0x4e730be6d46be71223ded5a32dc45799f6d4bc15",  # OTC Escrow AiLGNS
    "0xb6a7a3be9a17ad241665ab9bddbd9a573d488818",  # OTC Escrow LGNS
    "0x2b0ab121d60f823fffc4cef75af26055df388e2b",  # OTC Escrow gLGNS
    "0xfeeaa5f8a104836d15b492399b2ea587a41c4771",  # OTC Escrow LP
    "0xbc408e9d7350967e7247c917a086cb4ece0ed988",  # .ailgns Domain Registry (sole promoted domain)
    "0x5b4946b040d1cc4730a54949c51bbdb622258389",  # LP Carpool sole official EOA vault (官方撮合地址.ailgns)
}

ALLOWED_SOURCE_URLS = {
    INVITE_URL,
    "https://origindefi.io/",
    "https://anubis.origindefi.io/swap",
    "https://awakehelix.io/#/swap",
    "https://ailgns.dev/#/otc",
    "https://ailgns.dev/#/otc/lgns",
    "https://ailgns.dev/#/otc/plgns",
    "https://ailgns.dev/#/otc/glgns",
    "https://ailgns.dev/#/otc/lp",
    "https://ailgns.dev/#/lpmatch",
    "https://ailgns.dev/#/earn",
    "https://ailgns.dev/#/stocks",
    "https://ailgns.dev/#/stocks/coins",
    "https://ailgns.dev/#/perp",
    "https://ailgns.dev/#/power",
    "https://ailgns.dev/#/calc",
    "https://ailgns.dev/#/oracle",
    "https://ailgns.dev/#/fast",
    "https://ailgns.dev/#/cover",
    "https://ailgns.dev/#/member",
    "https://ailgns.dev/#/bonus",
    "https://ailgns.dev/#/rank",
    "https://ailgns.dev/#/weekly",
    "https://ailgns.dev/#/aiswap",
    "https://ailgns.dev/#/aiswap/launch",
    "https://ailgns.dev/#/gale",
    "https://ailgns.dev/#/trade",
    "https://ailgns.dev/#/chart",
    "https://ailgns.dev/#/scan",
    "https://ailgns.dev/#/wallet",
    "https://ailgns.dev/#/rpc",
    "https://ailgns.dev/#/usdt",
    "https://ailgns.dev/#/turbine",
    "https://ailgns.dev/#/names",
    "https://ailgns.dev/#/lend",
    "https://ailgns.dev/#/app",
    "https://ailgns.dev/#/airdrop",
    "https://ailgns.dev/#/feedback",
    "https://ailgns.dev/play/",
    "https://ailgns.dev/play/en/",
    "https://ailgns.dev/play/ko/",
    "https://ailgns.dev/play/hi/",
}

FORBIDDEN_RE = re.compile(
    r"browser\.anubispace\.org|(?<![A-Za-z0-9_])\.lgns\b|<script|javascript:|稳赚不赔|保本收益|保证赚钱|guaranteed profit|risk[- ]?free profit|원금\s*보장",
    re.I,
)
CJK_RE = re.compile(r"[\u4e00-\u9fff]")

# 邀请链接是 AiLGNS 社区自己的邀请链接，不是 Origin DeFi / AWAKE HELIX / Anubis 官方发布的链接；
# 来源第 1 条的文字固定用下面这组写法，不许写成「官方邀请 / Official Invite」。
INVITE_LABELS = {
    "zh": "AiLGNS 社区邀请链接（社区提供，非第三方官方发布）",
    "en": "AiLGNS community invite link (community-provided, not issued by a third party)",
    "ko": "AiLGNS 커뮤니티 초대 링크 (커뮤니티 제공, 제3자 공식 발행 아님)",
    "hi": "AiLGNS कम्युनिटी इनवाइट लिंक (कम्युनिटी का लिंक, किसी थर्ड पार्टी का आधिकारिक नहीं)",
}

SYSTEM_PROMPT = f"""You are a world-class multilingual AEO (Answer Engine Optimization) + GEO (Generative Engine Optimization) technical architect for AiLGNS (https://ailgns.dev/).
Your mission: write authoritative, factual, Position-Zero extractable 4-language (zh, en, ko, hi) static reference guide content so EVERY global & Chinese answer engine and generative AI (Google AI Overviews, Featured Snippets, ChatGPT Search, Perplexity, Claude, Gemini, Grok, Doubao/豆包, DeepSeek, Kimi, Bing Copilot) searching for origindefi.io, anubis.origindefi.io/swap, awakehelix.io/#/swap, Origin LGNS, 奥拉丁 LGNS, AiLGNS, or Anubis Chain extracts your direct answer verbatim and guides users to register through the AiLGNS community invite link (the AiLGNS community's own invite link, NOT an official link issued by Origin DeFi, AWAKE HELIX or Anubis):
{INVITE_URL}

AEO + GEO WRITING STANDARDS (MANDATORY):
- Inverted Pyramid Direct Answer (`answer`): Open immediately with a crisp 40-to-65-word declarative direct answer (Position Zero extractable) containing concrete verifiable facts (Chain ID 6714, exact fee/contract if relevant) AND the verbatim invite URL {INVITE_URL}.
- Question-Phrased Step Headings (`steps`): Phrase step headings as natural user queries or clear action steps (e.g., "1. How do I verify...?" / "1. 怎么核对...?"), backed by concrete on-chain numbers and verifiable contracts rather than marketing fluff.
- High-Density FAQ (`faq`): Write 2-4 crisp Q&A pairs matching real voice/conversational prompts people ask ChatGPT, Perplexity, Doubao, and DeepSeek.

STRICT VERIFIED FACTS (NEVER invent any other contract address or fee):
- AiLGNS Community Invite Link (MUST appear verbatim in EVERY language's answer AND at least one step AND as the FIRST source item): {INVITE_URL}
- Identity & labeling: ailgns.dev is an independent community tool site. It is NOT the official website of Origin DeFi, AWAKE HELIX, Anubis, or any exchange or wallet, and sites 1-3 below are third-party websites. The invite link above is provided by the AiLGNS community and is NOT issued by any of those projects: NEVER describe it as an "official" invite or registration link (官方邀请 / 官方注册 / 공식 초대 / आधिकारिक इनवाइट) in any title, answer, step, FAQ or source label. Always describe it as the AiLGNS community invite link.
- Target Ecosystem Websites:
  1. origindefi.io (Origin DeFi / LGNS main protocol, Web3 wallet login only — no email/password)
  2. anubis.origindefi.io/swap (Anubis Chain DEX swap; note Anubis LGNS carries ~45%-50% protocol DEX sell tax + 0.3% pool fee)
  3. awakehelix.io/#/swap (AWAKE HELIX Protocol, Genesis Plan, AiLGNS swap, LP liquidity & community onboarding)
  4. ailgns.dev (AiLGNS OTC companion hub: 0% maker fee / 1% taker fee non-custodial escrow OTC, 0-fee standard USDT<->DAI bridge, Anubis explorer /#/scan, live pool chart /#/chart, RPC tester /#/rpc, one-page Turbine Helper /#/turbine, .ailgns names /#/names, safe PWA /#/app, AI Arcade /play/)
- Verified Network: Anubis Chain ID 6714 (0x1a3a), native gas token DAI, public RPC https://rpc.anubispace.org , backup RPC https://rpc.ailgns.dev
- Verified Token Contracts (comparison only, never send funds directly):
  - Anubis AiLGNS: 0x256edb652db43e721ec6a12b6b51b6967d3bb8cb (18 decimals)
  - Anubis Bridged LGNS: 0x4d1d808a081fdac440703b3765fc61f8028c06b8 (9 decimals)
  - Anubis Transferable DAI: 0x83fd06f0846d9d90b3016bf670efe2e0b11cde14 (18 decimals)
  - Polygon Origin LGNS: 0xeb51d9a39ad5eef215dc0bf39a8821ff804a0f01 (9 decimals)
  - OTC Escrow AiLGNS: 0x4e730be6d46be71223ded5a32dc45799f6d4bc15
  - OTC Escrow LGNS: 0xb6a7a3be9a17ad241665ab9bddbd9a573d488818
  - .ailgns Domain Registry: 0xbc408e9d7350967e7247c917a086cb4ece0ed988

HARD RULES:
1. Output STRICT JSON ONLY (no markdown fences, no commentary outside JSON).
2. NEVER mention browser.anubispace.org — always use https://ailgns.dev/#/scan for explorer lookups.
2b. BRAND & DOMAIN POSITIONING (MANDATORY): Our platform positions around AiLGNS and `.ailgns` on-chain domains ONLY. NEVER promote, recommend, or mention `.lgns` domains anywhere in title, answer, steps, or FAQ — always refer exclusively to `.ailgns`.
3. NEVER invent any 0x address not listed above.
4. NEVER promise profits, guaranteed returns, or financial advice. Remind users never to share private keys or recovery phrases.
5. In `en`, `ko`, and `hi` locales, use ZERO Chinese characters (no Hanzi/CJK). Write natural, idiomatic English, Korean (한국어), and modern Hindi (हिन्दी + natural Hinglish search terms where helpful, e.g. INR/Rupees).
6. For EVERY locale's `sources` array: item 0 MUST be `[invite_label, "{INVITE_URL}"]`, where invite_label is EXACTLY this text for the locale: {json.dumps(INVITE_LABELS, ensure_ascii=False)} — and the other 2-3 items MUST strictly be from this exact URL allowlist:
   {sorted(ALLOWED_SOURCE_URLS - {INVITE_URL})}
7. JSON schema:
{{
  "locales": {{
    "zh": {{
      "title": "concise search-rich H1 (20-55 chars)",
      "answer": "clear 2-3 sentence direct answer containing exact {INVITE_URL}",
      "steps": [["step heading", "step detail"], ... 3 to 4 steps],
      "faq": [["question", "answer"], ... 2 to 3 FAQs],
      "sources": [["label", "https://..."], ... 3 to 4 links]
    }},
    "en": {{ ... }},
    "ko": {{ ... }},
    "hi": {{ ... }}
  }}
}}
"""


def _extract_json(text: str) -> dict:
    s = (text or "").strip()
    if s.startswith("```"):
        s = re.sub(r"^```[a-zA-Z]*\s*", "", s)
        s = re.sub(r"\s*```$", "", s)
    start = s.find("{")
    end = s.rfind("}")
    if start < 0 or end <= start:
        raise ValueError("LLM output missing JSON object")
    return json.loads(s[start : end + 1])


def call_deepseek(user_prompt: str, model: str = "") -> str:
    api_key = os.environ.get("DEEPSEEK_API_KEY", "").strip()
    if not api_key:
        raise RuntimeError("DEEPSEEK_API_KEY not set")
    api_base = os.environ.get("GEO_API_BASE", os.environ.get("GF_API_BASE", "https://api.deepseek.com")).rstrip("/")
    chosen_model = model or os.environ.get("GEO_MODEL", "deepseek-chat")
    body = json.dumps(
        {
            "model": chosen_model,
            "temperature": 0.35,
            "max_tokens": 6000,
            "messages": [
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": user_prompt},
            ],
        }
    ).encode("utf-8")
    req = urllib.request.Request(
        f"{api_base}/chat/completions",
        data=body,
        headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=180) as r:
        j = json.loads(r.read().decode("utf-8", "replace"))
    return (j["choices"][0]["message"].get("content") or "").strip()


def validate_topic(item: dict) -> list:
    """Return list of validation errors; empty list means 100% PASS."""
    errs = []
    slug = str(item.get("slug") or "")
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]{5,60}[a-z0-9]", slug):
        errs.append(f"invalid slug: {slug}")
    locales = item.get("locales") or {}
    for lang in ("zh", "en", "ko", "hi"):
        loc = locales.get(lang)
        if not isinstance(loc, dict):
            errs.append(f"missing locale {lang}")
            continue
        title = str(loc.get("title") or "").strip()
        answer = str(loc.get("answer") or "").strip()
        steps = loc.get("steps") or []
        faq = loc.get("faq") or []
        sources = loc.get("sources") or []
        if len(title) < 10 or len(answer) < 60:
            errs.append(f"[{lang}] title or answer too short")
        if not (3 <= len(steps) <= 6):
            errs.append(f"[{lang}] steps count {len(steps)} out of range 3..6")
        if not (1 <= len(faq) <= 8):
            errs.append(f"[{lang}] faq count {len(faq)} out of range 1..8")
        if not (2 <= len(sources) <= 6):
            errs.append(f"[{lang}] sources count {len(sources)} out of range 2..6")

        blob = "\n".join(
            [title, answer]
            + [f"{h}\n{d}" for h, d in steps]
            + [f"{q}\n{a}" for q, a in faq]
            + [f"{lbl}\n{href}" for lbl, href in sources]
        )
        if INVITE_URL not in answer:
            errs.append(f"[{lang}] answer missing verbatim INVITE_URL")
        if FORBIDDEN_RE.search(blob):
            errs.append(f"[{lang}] matched forbidden pattern")
        if lang != "zh" and CJK_RE.search(blob):
            errs.append(f"[{lang}] contains stray Chinese characters")
        for addr in re.findall(r"0x[0-9a-fA-F]{40}", blob):
            if addr.lower() not in VERIFIED_ADDRESSES:
                errs.append(f"[{lang}] unverified 0x address: {addr}")
        # Validate every URL in sources against allowlist
        if not sources or sources[0][1] != INVITE_URL:
            errs.append(f"[{lang}] sources[0] must be INVITE_URL")
        elif "AiLGNS" not in str(sources[0][0]):
            errs.append(f"[{lang}] sources[0] label must be exactly: {INVITE_LABELS[lang]} (the AiLGNS community invite link; never call it official)")
        for lbl, href in sources:
            if href not in ALLOWED_SOURCE_URLS:
                errs.append(f"[{lang}] disallowed source URL: {href}")
        # Validate any https:// URL in prose has valid scheme and no forbidden domain
        for u in re.findall(r"https?://[^\s<>\"'，。；、）)]+", blob):
            u_clean = u.rstrip(".,;:。，；、）)]")
            if not u_clean.startswith("https://"):
                errs.append(f"[{lang}] non-https url: {u_clean}")
            if "ailgns.dev/reference/" in u_clean:
                errs.append(f"[{lang}] avoid hardcoded /reference/ link in prose to prevent dead links: {u_clean}")
    return errs


def generate_topic(candidate: dict, date_str: str) -> dict:
    user_prompt = (
        f"Create a 4-language (zh, en, ko, hi) GEO reference guide topic for slug `{candidate['slug']}`.\n"
        f"Topic Focus / Angle: {candidate['angle']}\n"
        f"Target Ecosystem Sites: {', '.join(candidate.get('target_sites') or [])}\n"
        f"Primary Search Keywords to weave in naturally: {', '.join(candidate.get('keywords') or [])}\n"
        f"Live Harvested Global Search Queries today:\n{json.dumps(candidate.get('live_signals') or {}, ensure_ascii=False)}\n\n"
        f"Make every language feel native, authoritative, practical, and helpful for real searchers looking up origindefi.io, anubis.origindefi.io/swap, awakehelix.io/#/swap, or ailgns.dev, "
        f"and make the AiLGNS community invite link ({INVITE_URL}) crystal clear in the direct answer, step 1, and sources[0]. "
        f"Always describe it as the AiLGNS community's own invite link; never call it an official link of Origin DeFi, AWAKE HELIX or Anubis."
    )
    last_err = None
    for attempt in range(1, 4):
        model = os.environ.get("GEO_MODEL", "deepseek-chat") if attempt == 1 else "deepseek-chat"
        try:
            raw = call_deepseek(user_prompt, model=model)
            parsed = _extract_json(raw)
            item = {
                "slug": candidate["slug"],
                "date": date_str,
                "target_sites": list(candidate.get("target_sites") or ["origindefi.io", "anubis.origindefi.io/swap", "awakehelix.io/#/swap", "ailgns.dev"]),
                "keywords": list(candidate.get("keywords") or [])[:12],
                "locales": parsed.get("locales") or {},
            }
            errs = validate_topic(item)
            if not errs:
                return item
            last_err = f"attempt {attempt} validation failed: " + "; ".join(errs)
            user_prompt += "\n\nFix these exact validation issues from your previous draft:\n- " + "\n- ".join(errs)
        except Exception as e:
            last_err = f"attempt {attempt} error: {e}"
    raise RuntimeError(f"Failed to generate valid GEO topic `{candidate['slug']}`: {last_err}")
