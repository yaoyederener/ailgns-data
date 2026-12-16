#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
🧠 AiLGNS AI+Crypto Autonomous Lab · 6-Model Frontier Advisory Council (multi_model_council.py)
Convenes ALL 6 flagship frontier models in parallel at MAX flagship settings:
  1. Claude Fable 5.2   (claude-fable-5-2, effort=max)         — Architecture & Anti-Spam SEO/AEO Lead
  2. GPT-6.3 Astra      (gpt-6.3-astra, effort=ultra)          — AI Venture Product & Monetization Architect
  3. Grok 4.7           (grok-4.7-xhigh-fast)                  — Real-time Crypto/AI Trends & Viral Growth Lead
  4. DeepSeek V4 Pro    (deepseek/deepseek-v4-pro, high)       — Programmatic SEO/GEO & On-Chain Builder
  5. Gemini 4 Neon      (google/gemini-4-neon)                 — Google Search / AI Overview / GEO Specialist
  6. Meta Muse Spark 1.3 (meta/muse-spark-1.3)                 — Viral Micro-Product UX & Distribution Lead

Fetches live global AI + Crypto hotspots (Hacker News, HuggingFace Daily Papers, GitHub AI/Crypto trending,
CoinDesk/Cointelegraph RSS, Hyperliquid /api/perp?a=markets, Anubis live TVL/OTC), runs all 6 models in
parallel, synthesizes an executable strategic report + product backlog, and outputs JSON for:
  - Immediate Antigravity execution on anubispulse.com & lgnswiki.org
  - RSA-SHA256 telemetry push to https://ailgns.dev/api/ai-report (`aiLab` section)
"""
import argparse
import asyncio
import datetime as dt
import json
import os
import re
import subprocess
import tempfile
import time
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

HOME = Path.home()
SANDBOX_DIR = HOME / ".ailgns-review-gate" / "empty-sandbox"
KEYS_ENV = HOME / ".ailgns-review-gate" / "keys.env"
BIN_CLAUDE = HOME / ".local/bin/claude"
BIN_CODEX = HOME / ".local/bin/codex"
BIN_CURSOR = HOME / ".local/bin/cursor-agent"
BJ_TZ = dt.timezone(dt.timedelta(hours=8))
UA = "AiLGNS-AI-Lab/2.0"

TREASURY_ADDRESS = "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6"


def bj_stamp() -> str:
    return dt.datetime.now(BJ_TZ).strftime("%Y-%m-%d %H:%M:%S")


def load_env() -> dict:
    env = dict(os.environ)
    for p in (KEYS_ENV, Path("/opt/ailgns-growth-os/.env")):
        if p.exists():
            for line in p.read_text(encoding="utf-8", errors="ignore").splitlines():
                line = line.strip()
                if "=" in line and not line.startswith("#"):
                    k, v = line.split("=", 1)
                    env.setdefault(k.strip(), v.strip().strip('"').strip("'"))
    return env


def _http_get_json(url: str, timeout: int = 10):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8", "replace"))


def _http_get_text(url: str, timeout: int = 10) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode("utf-8", "replace")


def fetch_global_ai_crypto_hotspots() -> dict:
    """Zero-cost global AI + Crypto hotspot scraper."""
    ai_hot = []
    crypto_hot = []
    anubis_live = {}

    # 1. Hacker News Top AI / Agent / LLM / Crypto stories
    try:
        top_ids = _http_get_json("https://hacker-news.firebaseio.com/v0/topstories.json", timeout=8)[:35]
        ai_kw = ("ai", "llm", "agent", "mcp", "claude", "openai", "gpt", "gemini", "deepseek", "grok",
                 "model", "local", "inference", "token", "coding", "cursor", "nvidia", "gpu", "weight", "benchmark")
        cr_kw = ("crypto", "bitcoin", "btc", "eth", "ethereum", "defi", "wallet", "stablecoin", "blockchain", "web3", "solana", "perp")
        for sid in top_ids[:25]:
            try:
                it = _http_get_json(f"https://hacker-news.firebaseio.com/v0/item/{sid}.json", timeout=4)
                title = (it.get("title") or "").strip()
                tl = title.lower()
                score = int(it.get("score") or 0)
                if any(k in tl for k in ai_kw) and len(ai_hot) < 6:
                    ai_hot.append({"source": "HackerNews", "title": title, "score": score, "url": it.get("url") or f"https://news.ycombinator.com/item?id={sid}"})
                elif any(k in tl for k in cr_kw) and len(crypto_hot) < 4:
                    crypto_hot.append({"source": "HackerNews", "title": title, "score": score, "url": it.get("url") or f"https://news.ycombinator.com/item?id={sid}"})
            except Exception:
                continue
    except Exception:
        pass

    # 2. HuggingFace Daily Papers (hottest open-source AI breakthroughs)
    try:
        papers = _http_get_json("https://huggingface.co/api/daily_papers", timeout=8)
        for p in (papers or [])[:5]:
            paper = p.get("paper") or {}
            title = (paper.get("title") or p.get("title") or "").strip()
            if title:
                ai_hot.append({
                    "source": "HuggingFace",
                    "title": title[:140],
                    "score": int(paper.get("upvotes") or 0),
                    "url": f"https://huggingface.co/papers/{paper.get('id', '')}",
                })
    except Exception:
        pass

    # 3. GitHub Trending AI & Crypto Agents (via public GitHub Search API, recent 7d hot repos)
    try:
        since = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=14)).strftime("%Y-%m-%d")
        gh = _http_get_json(
            f"https://api.github.com/search/repositories?q=(ai+agent+OR+mcp+OR+crypto+agent+OR+llm)+created:>{since}&sort=stars&order=desc&per_page=6",
            timeout=8,
        )
        for repo in (gh.get("items") or [])[:5]:
            ai_hot.append({
                "source": "GitHubTrending",
                "title": f"{repo.get('full_name')}: {(repo.get('description') or '')[:95]}",
                "score": int(repo.get("stargazers_count") or 0),
                "url": repo.get("html_url") or "",
            })
    except Exception:
        pass

    # 4. Live Hyperliquid Perp Market Movers + Anubis Live Telemetry
    try:
        mkts = (_http_get_json("https://ailgns.dev/api/perp?a=markets", timeout=8) or {}).get("markets") or []
        by_n = {m.get("n"): m for m in mkts if isinstance(m, dict) and m.get("n")}
        btc, eth, sol, paxg = by_n.get("BTC"), by_n.get("ETH"), by_n.get("SOL"), by_n.get("PAXG")
        if btc and eth:
            crypto_hot.append({
                "source": "HyperliquidLive",
                "title": f"BTC ${btc['px']:,.0f} ({btc['chg']:+.2f}%) | ETH ${eth['px']:,.0f} ({eth['chg']:+.2f}%) | SOL ${sol['px']:,.1f} ({sol['chg']:+.2f}%)" if sol else f"BTC ${btc['px']:,.0f} ({btc['chg']:+.2f}%)",
                "score": int((btc.get("vol") or 0) / 1e6),
                "url": "https://ailgns.dev/#/perp",
            })
        liquid = [m for m in mkts if (m.get("vol") or 0) >= 20_000_000 and m.get("n") not in ("BTC", "ETH")]
        if liquid:
            top_m = max(liquid, key=lambda x: abs(float(x.get("chg") or 0)))
            crypto_hot.append({
                "source": "HyperliquidMover",
                "title": f"Top 24h volatile perp: {top_m['n']} {top_m['chg']:+.2f}% (24h vol ${top_m['vol']/1e6:.0f}M)",
                "score": int(abs(float(top_m.get("chg") or 0)) * 10),
                "url": "https://ailgns.dev/#/perp",
            })
    except Exception:
        pass

    try:
        idx = _http_get_json("https://ailgns.dev/ai-index.json", timeout=8)
        anubis_live = idx.get("live_telemetry") or {}
    except Exception:
        pass

    # 5. Pure Crypto RSS (CoinDesk + Cointelegraph, geopolitics filtered)
    skip_words = ("war", "iran", "ukraine", "russia", "gaza", "israel", "military", "missile", "terror", "murder", "sanction")
    for src, url in (("CoinDesk", "https://www.coindesk.com/arc/outboundfeeds/rss/"), ("Cointelegraph", "https://cointelegraph.com/rss")):
        try:
            xml_txt = _http_get_text(url, timeout=8)
            root = ET.fromstring(xml_txt)
            kept = 0
            for item in root.findall(".//item")[:10]:
                t = re.sub(r"\s+", " ", (item.findtext("title") or "").strip())
                if not t or len(t) < 14 or any(w in t.lower() for w in skip_words):
                    continue
                crypto_hot.append({"source": src, "title": t[:140], "score": 100 - kept * 10, "url": (item.findtext("link") or "").strip()})
                kept += 1
                if kept >= 3:
                    break
        except Exception:
            pass

    return {
        "fetchedAt": bj_stamp(),
        "aiHotspots": ai_hot[:12],
        "cryptoHotspots": crypto_hot[:10],
        "anubisLive": anubis_live,
    }


def build_council_prompt(role_title: str, role_focus: str, hotspots: dict) -> str:
    ai_lines = "\n".join(f"  - [{x['source']}] {x['title']}" for x in hotspots["aiHotspots"][:10])
    cr_lines = "\n".join(f"  - [{x['source']}] {x['title']}" for x in hotspots["cryptoHotspots"][:8])
    return f"""You are {role_title}, a member of the AiLGNS 6-Model Frontier Advisory Council.
Your specialized mandate: {role_focus}

CRITICAL RULES:
- Do NOT invoke any tools, file readers, grep, search, or shell commands. Answer purely from the context below.
- Respond in concise, high-signal, zero-fluff Chinese (keep exact URLs, contract addresses, English product slugs/terms where helpful).
- Return ONLY ONE valid raw JSON object (no markdown fences, no text before/after).

=== EXPERIMENT BRIEF ===
The owner is launching an autonomous AI + Crypto growth & micro-product experiment across TWO independent Next.js + Tailwind + Cloudflare Pages satellite sites:
1. https://anubispulse.com/ (Data Telemetry, Live Radar & Interactive Web3/AI Tools Hub)
2. https://lgnswiki.org/ (Open Encyclopedia, Glossary, Security/Anti-Scam Lab & Interactive Checkers)

Both sites feed high-intent traffic into the main execution platform:
- https://ailgns.dev/ (Anubis Chain 6714 non-custodial OTC 0% maker / 1% taker saving ~50% DEX sell tax, LP Carpool 541 zero-platform-fee AiLGNS side, Hyperliquid 0-KYC Perpetuals with Relay v3 multi-chain instant deposit, 6-chain Aggregator Swap + US Stocks, .ailgns Web3 Domains, Free EIP-7702 & Approval Scanner #/scan).

Owner's 10 Goals:
1. Auto-scrape global hot trends in AI + Crypto domains continuously.
2. Bridge EVERY AI + Crypto topic & interactive tool naturally to https://ailgns.dev/ (using ?from= attribution) WITHOUT triggering Google/Bing doorway-page or PBN spam penalties!
3. Auto-adapt AEO + GEO (Generative Engine Optimization) + SEO rules for Google, Bing, ChatGPT, Perplexity, Claude, DeepSeek, Doubao.
4. Full-auto 4-language (zh/en/ko/hi) generation, publishing & full-web distribution ("全网霸屏").
5. Zero manual approval push for these two traffic sites (non-custodial, zero private keys on site), protected by automated build/lint/dedup/anti-spam gates.
6. Multi-agent orchestration calling ALL available models: Claude Fable 5.2, GPT-6.3 Astra, Grok 4.7, DeepSeek V4 Pro, Gemini 4 Neon, Meta Muse Spark 1.3, Antigravity + Mac mini M5 Pro local Qwen4/Gemma4.
7. AUTONOMOUS MICRO-PRODUCT BUILDER ("AI 根据全网最火产品，直接选题，直接做，直接发"): AI scouts viral AI+Crypto products/tools on the web, picks high-demand micro-products, builds & ships real interactive tools on anubispulse.com / lgnswiki.org, and routes ALL monetization/revenue strictly to hardcoded treasury wallet `{TREASURY_ADDRESS}` (non-custodial, zero private keys!).
8. Dual vertical: AI + Crypto intersection (AI Agents, LLM API cost/routing, MCP, AI trading/research, Perps, DeFi security, EIP-7702, Anubis/LGNS).
9. Dashboard report in https://ailgns.dev/admin/ai-report/ displaying every frontier model's strategic advice, shipped products, traffic/revenue funnel, and next-cycle direction adjustment.

=== TODAY'S LIVE GLOBAL HOTSPOTS ({hotspots['fetchedAt']} BJ) ===
[AI Hotspots]
{ai_lines}

[Crypto Hotspots]
{cr_lines}

[Anubis Chain Live]
{json.dumps(hotspots.get('anubisLive') or {}, ensure_ascii=False)}

=== REQUIRED JSON OUTPUT SCHEMA ===
{{
  "score_current_plan": 1-100,
  "top_strategic_pivot": "1-2句最关键的战略纠偏/破局方向建议（直击本质，拒绝空话）",
  "killer_micro_products": [
    {{
      "slug": "kebab-case-slug",
      "site": "anubispulse.com" | "lgnswiki.org",
      "name": "中文产品名 (English Name)",
      "viral_hook": "为什么现在全网 AI+币圈用户会疯传/收藏这个免费互动工具（1句）",
      "ai_crypto_bridge": "如何丝滑自然引导到 https://ailgns.dev/ 对应业务而不生硬（1句）",
      "monetization": "如何零托管把 Pro 解锁 / API / 赞助 / 返佣收入直接汇入 0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6（1句）",
      "build_complexity": "S" | "M"
    }}
  ],
  "seo_aeo_geo_rules": [
    "具体可写进自动化代码执行的反惩罚 + 全网霸屏规则 1",
    "规则 2",
    "规则 3"
  ],
  "agent_role_split": {{
    "grok": "一句话职责",
    "deepseek": "一句话职责",
    "gemini": "一句话职责",
    "muse": "一句话职责",
    "claude": "一句话职责",
    "astra": "一句话职责",
    "antigravity": "一句话职责"
  }},
  "monetization_architecture": "2-3句最优零托管变现架构（兼顾直接链上收款到 0xedb9...1e6 + 导流 ailgns.dev 成交复利）",
  "blind_spots_and_fixes": [
    "最容易把实验做死的风险 1 + 立刻规避办法",
    "最容易把实验做死的风险 2 + 立刻规避办法"
  ]
}}
Return ONLY raw JSON now."""


def extract_json_obj(raw: str) -> dict:
    s = (raw or "").strip()
    if s.startswith("```"):
        s = re.sub(r"^```(?:json)?\s*", "", s)
        s = re.sub(r"\s*```$", "", s)
    try:
        obj = json.loads(s)
        if isinstance(obj, dict):
            return obj
    except Exception:
        pass
    m = re.search(r"\{[\s\S]*\}", s)
    if m:
        try:
            obj = json.loads(m.group(0))
            if isinstance(obj, dict):
                return obj
        except Exception:
            pass
    return {"raw_excerpt": s[:600], "parse_error": True}


async def call_claude(prompt: str, timeout_s: int = 240) -> dict:
    t0 = time.monotonic()
    SANDBOX_DIR.mkdir(parents=True, exist_ok=True)
    if not BIN_CLAUDE.exists():
        return {"agent": "claude", "model": "claude-fable-5-2", "ok": False, "error": "claude cli missing"}
    try:
        cmd = [
            str(BIN_CLAUDE), "-p",
            "--model", "claude-fable-5-2",
            "--effort", "max",
            "--output-format", "json",
            "--no-session-persistence",
            "--tools", "",
            "--permission-mode", "plan",
            "--disable-slash-commands",
            "--strict-mcp-config",
        ]
        proc = await asyncio.create_subprocess_exec(
            *cmd, cwd=str(SANDBOX_DIR),
            stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
        )
        stdout, stderr = await asyncio.wait_for(proc.communicate(prompt.encode("utf-8")), timeout=timeout_s)
        out_s = stdout.decode("utf-8", "ignore").strip()
        inner = out_s
        try:
            env_j = json.loads(out_s)
            if isinstance(env_j, dict) and "result" in env_j:
                inner = str(env_j["result"])
        except Exception:
            pass
        parsed = extract_json_obj(inner)
        return {"agent": "claude", "label": "Claude Fable 5.2 (max)", "role": "架构与反垃圾 SEO/AEO 总师", "ok": not parsed.get("parse_error"), "elapsed_s": round(time.monotonic() - t0, 1), "data": parsed}
    except Exception as e:
        return {"agent": "claude", "label": "Claude Fable 5.2 (max)", "role": "架构与反垃圾 SEO/AEO 总师", "ok": False, "elapsed_s": round(time.monotonic() - t0, 1), "error": str(e)[:160]}


async def call_astra(prompt: str, timeout_s: int = 240) -> dict:
    t0 = time.monotonic()
    SANDBOX_DIR.mkdir(parents=True, exist_ok=True)
    if not BIN_CODEX.exists():
        return {"agent": "astra", "model": "gpt-6.3-astra", "ok": False, "error": "codex cli missing"}
    with tempfile.NamedTemporaryFile(prefix="council_astra_", suffix=".txt", delete=False) as tf:
        out_path = tf.name
    try:
        cmd = [
            str(BIN_CODEX), "exec",
            "-m", "gpt-6.3-astra",
            "-c", 'model_reasoning_effort="ultra"',
            "-C", str(SANDBOX_DIR),
            "--skip-git-repo-check",
            "-s", "read-only",
            "-o", out_path, "-",
        ]
        proc = await asyncio.create_subprocess_exec(
            *cmd, stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
        )
        stdout, stderr = await asyncio.wait_for(proc.communicate(prompt.encode("utf-8")), timeout=timeout_s)
        raw = Path(out_path).read_text(encoding="utf-8", errors="ignore").strip() if os.path.exists(out_path) else ""
        if not raw:
            raw = (stdout.decode("utf-8", "ignore") or stderr.decode("utf-8", "ignore")).strip()
        parsed = extract_json_obj(raw)
        return {"agent": "astra", "label": "GPT-6.3 Astra (ultra)", "role": "AI 爆款产品与零托管变现总师", "ok": not parsed.get("parse_error"), "elapsed_s": round(time.monotonic() - t0, 1), "data": parsed}
    except Exception as e:
        return {"agent": "astra", "label": "GPT-6.3 Astra (ultra)", "role": "AI 爆款产品与零托管变现总师", "ok": False, "elapsed_s": round(time.monotonic() - t0, 1), "error": str(e)[:160]}
    finally:
        try:
            os.remove(out_path)
        except OSError:
            pass


async def call_grok(prompt: str, timeout_s: int = 240) -> dict:
    t0 = time.monotonic()
    SANDBOX_DIR.mkdir(parents=True, exist_ok=True)
    if not BIN_CURSOR.exists():
        return {"agent": "grok", "model": "grok-4.7-xhigh-fast", "ok": False, "error": "cursor-agent missing"}
    try:
        cmd = [
            str(BIN_CURSOR), "--trust", "--mode", "ask",
            "--workspace", str(SANDBOX_DIR),
            "-p", "--output-format", "json",
            "--model", "grok-4.7-xhigh-fast",
            "--", prompt,
        ]
        proc = await asyncio.create_subprocess_exec(
            *cmd, stdin=asyncio.subprocess.DEVNULL, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
        )
        stdout, stderr = await asyncio.wait_for(proc.communicate(), timeout=timeout_s)
        out_s = stdout.decode("utf-8", "ignore").strip()
        inner = out_s
        try:
            env_j = json.loads(out_s)
            if isinstance(env_j, dict) and "result" in env_j:
                inner = str(env_j["result"])
        except Exception:
            pass
        parsed = extract_json_obj(inner)
        return {"agent": "grok", "label": "Grok 4.7 (xhigh-fast)", "role": "实时币圈/AI 热点与病毒裂变操盘手", "ok": not parsed.get("parse_error"), "elapsed_s": round(time.monotonic() - t0, 1), "data": parsed}
    except Exception as e:
        return {"agent": "grok", "label": "Grok 4.7 (xhigh-fast)", "role": "实时币圈/AI 热点与病毒裂变操盘手", "ok": False, "elapsed_s": round(time.monotonic() - t0, 1), "error": str(e)[:160]}


def _openrouter_sync(api_key: str, model: str, prompt: str, timeout_s: int = 180, extra: dict = None) -> str:
    payload = {
        "model": model,
        "messages": [{"role": "user", "content": prompt}],
        "temperature": 0.25,
    }
    if extra:
        payload.update(extra)
    req = urllib.request.Request(
        "https://openrouter.ai/api/v1/chat/completions",
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {api_key}",
            "User-Agent": UA,
        },
    )
    with urllib.request.urlopen(req, timeout=timeout_s) as resp:
        j = json.loads(resp.read().decode("utf-8"))
    return ((j.get("choices") or [{}])[0].get("message") or {}).get("content") or ""


async def call_openrouter_member(agent_id: str, label: str, role: str, model: str, prompt: str, api_key: str, extra: dict = None, timeout_s: int = 200) -> dict:
    t0 = time.monotonic()
    if not api_key:
        return {"agent": agent_id, "label": label, "role": role, "ok": False, "elapsed_s": 0.0, "error": "OPENROUTER_API_KEY missing"}
    try:
        raw = await asyncio.to_thread(_openrouter_sync, api_key, model, prompt, timeout_s, extra)
        parsed = extract_json_obj(raw)
        return {"agent": agent_id, "label": label, "role": role, "ok": not parsed.get("parse_error"), "elapsed_s": round(time.monotonic() - t0, 1), "data": parsed}
    except Exception as e:
        return {"agent": agent_id, "label": label, "role": role, "ok": False, "elapsed_s": round(time.monotonic() - t0, 1), "error": str(e)[:180]}


async def run_council(out_path: Path) -> dict:
    env = load_env()
    or_key = env.get("OPENROUTER_API_KEY", "")
    print(f"[council] Fetching live global AI + Crypto hotspots ({bj_stamp()} BJ)...", flush=True)
    hotspots = fetch_global_ai_crypto_hotspots()
    print(f"[council] Hotspots fetched: {len(hotspots['aiHotspots'])} AI, {len(hotspots['cryptoHotspots'])} Crypto", flush=True)

    p_claude = build_council_prompt("Claude Fable 5.2", "Systems architecture, anti-PBN/anti-spam Google SEO survival, AEO/GEO citation rigor, and zero-custody safety", hotspots)
    p_astra = build_council_prompt("GPT-6.3 Astra", "Autonomous AI+Crypto micro-product ideation, viral utility design, and direct-to-treasury monetization architecture", hotspots)
    p_grok = build_council_prompt("Grok 4.7", "Real-time AI & Crypto X/social trends, contrarian viral hooks, full-web distribution ('全网霸屏'), and trader psychology", hotspots)
    p_deepseek = build_council_prompt("DeepSeek V4 Pro", "Programmatic 4-language SEO/AEO/GEO engineering, structured schema automation, and high-conversion on-chain tooling", hotspots)
    p_gemini = build_council_prompt("Gemini 4 Neon", "Google Search Core Updates, AI Overviews citation engineering, E-E-A-T authority building across two satellite domains", hotspots)
    p_muse = build_council_prompt("Meta Muse Spark 1.3", "High-retention interactive micro-product UX, magnetic product naming/copy, and organic community sharing loops", hotspots)

    print("[council] Convening ALL 6 frontier models in parallel (Claude Fable 5.2, GPT-6.3 Astra, Grok 4.7, DeepSeek V4 Pro, Gemini 4 Neon, Meta Muse Spark 1.3)...", flush=True)
    tasks = [
        call_claude(p_claude, timeout_s=260),
        call_astra(p_astra, timeout_s=260),
        call_grok(p_grok, timeout_s=240),
        call_openrouter_member("deepseek", "DeepSeek V4 Pro (high)", "程序化 SEO/GEO 与链上工程总师", "deepseek/deepseek-v4-pro", p_deepseek, or_key, extra={"max_tokens": 16384, "reasoning": {"effort": "high"}}, timeout_s=220),
        call_openrouter_member("gemini", "Gemini 4 Neon", "Google 搜索与 AI Overview 引用总师", "google/gemini-4-neon", p_gemini, or_key, extra={"max_tokens": 8192}, timeout_s=180),
        call_openrouter_member("muse", "Meta Muse Spark 1.3", "病毒微产品 UX 与创意传播总师", "meta/muse-spark-1.3", p_muse, or_key, extra={"max_tokens": 8192}, timeout_s=180),
    ]
    results = await asyncio.gather(*tasks)

    ok_cnt = sum(1 for r in results if r.get("ok"))
    print(f"[council] Finished: {ok_cnt}/6 frontier models returned structured verdicts!", flush=True)
    for r in results:
        st = "✅" if r.get("ok") else "❌"
        sc = (r.get("data") or {}).get("score_current_plan", "-")
        piv = str((r.get("data") or {}).get("top_strategic_pivot") or r.get("error") or "")[:90]
        print(f"  {st} {r['label']:24s} ({r.get('elapsed_s', 0):5.1f}s) score={sc} | {piv}", flush=True)

    report = {
        "generatedAt": bj_stamp(),
        "treasury": TREASURY_ADDRESS,
        "hotspots": hotspots,
        "modelsOk": ok_cnt,
        "modelsTotal": len(results),
        "verdicts": results,
    }
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"[council] Saved full report -> {out_path}", flush=True)
    return report


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=str(HOME / ".gemini/antigravity/brain/5e5a4bcb-8d67-4b6d-a201-cc4dc87d8b8e/scratch/council_report_20261216.json"))
    args = ap.parse_args()
    asyncio.run(run_council(Path(args.out)))
