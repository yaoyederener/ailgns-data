#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Shared configuration, Option A safety guardrails, and SOV probe prompts for AiLGNS 6-Agent Growth OS."""
import datetime
import os
from pathlib import Path

BJ_TZ = datetime.timezone(datetime.timedelta(hours=8))

# Repo roots (inside Docker container on 5.222.0.5, or local workspace fallback)
WORKSPACE_BASE = Path(os.environ.get("GROWTH_WORKSPACES", "/workspaces"))
REPO_AILGNS = Path(os.environ.get("REPO_AILGNS", str(WORKSPACE_BASE / "ailgns-data")))
REPO_PULSE = Path(os.environ.get("REPO_PULSE", str(WORKSPACE_BASE / "anubispulse")))
REPO_WIKI = Path(os.environ.get("REPO_WIKI", str(WORKSPACE_BASE / "lgnswiki")))

KEYS_DIR = Path(os.environ.get("GROWTH_KEYS_DIR", "/keys"))
STATE_DIR = Path(os.environ.get("GROWTH_STATE_DIR", "/data/growth-os"))

SITES = {
    "ailgns": {
        "domain": "ailgns.dev",
        "origin": "https://ailgns.dev",
        "gsc_property": "https://ailgns.dev/",
        "gsc_candidates": ["https://ailgns.dev/", "sc-domain:ailgns.dev"],
        "bing_site": "https://ailgns.dev/",
        "indexnow_key": "ailgns-indexnow-8f3c9b2e1a4d7065",
        "repo": REPO_AILGNS,
        "ssh_key": KEYS_DIR / "deploy_ailgns",
        "role": "transactional_hub",
    },
    "anubispulse": {
        "domain": "anubispulse.com",
        "origin": "https://anubispulse.com",
        "gsc_property": "sc-domain:anubispulse.com",
        "gsc_candidates": ["sc-domain:anubispulse.com", "https://anubispulse.com/"],
        "bing_site": "https://anubispulse.com/",
        "indexnow_key": "anubispulse-indexnow-9e4a7c2d1b6f3850",
        "metrics_url": "https://anubispulse.com/api/pulse-m",
        "metrics_path": "/api/pulse-m",
        "metrics_ts_hdr": "x-pulse-ts",
        "metrics_sig_hdr": "x-pulse-sig",
        "metrics_key": KEYS_DIR / "pulse_read_priv.pem",
        "repo": REPO_PULSE,
        "ssh_key": KEYS_DIR / "deploy_pulse",
        "role": "data_tools",
    },
    "lgnswiki": {
        "domain": "lgnswiki.org",
        "origin": "https://lgnswiki.org",
        "gsc_property": "sc-domain:lgnswiki.org",
        "gsc_candidates": ["sc-domain:lgnswiki.org", "https://lgnswiki.org/"],
        "bing_site": "https://lgnswiki.org/",
        "indexnow_key": "lgnswiki-indexnow-7b2e9c41f0a68d35",
        "metrics_url": "https://lgnswiki.org/api/wiki-m",
        "metrics_path": "/api/wiki-m",
        "metrics_ts_hdr": "x-wiki-ts",
        "metrics_sig_hdr": "x-wiki-sig",
        "metrics_key": KEYS_DIR / "wiki_read_priv.pem",
        "repo": REPO_WIKI,
        "ssh_key": KEYS_DIR / "deploy_wiki",
        "role": "encyclopedia_antiscam",
    },
}

# Option A hard path allowlist for ailgns.dev: NEVER touch trading/OTC/LP/funds/app code!
AILGNS_ALLOWED_PREFIXES = (
    "reference/",
    "tools/geo_auto_topics.json",
    "tools/geo_live_stats.json",
    "tools/geo_lastmod.json",
    "llms.txt",
    "llms-zh.txt",
    "llms-en.txt",
    "llms-ko.txt",
    "llms-hi.txt",
    "llms-full.txt",
    ".well-known/llms.txt",
    "ai-index.json",
    "aeo-answers.json",
    "schema-graph.jsonld",
    "sitemap.xml",
    "feed.xml",
    "ai.txt",
)

HUB_PUSH_URL = os.environ.get("GROWTH_HUB_PUSH_URL", "https://ailgns.dev/api/ai-report")
HUB_PRIV_KEY = KEYS_DIR / "growth_hub_priv.pem"
GSC_CREDS_FILE = KEYS_DIR / "gsc_credentials.json"

UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36"

# Core immutable on-chain facts for Agent 4 fact-checking
IMMUTABLE_FACTS = {
    "chain_id": "6714",
    "gas_token": "DAI",
    "main_domain": "ailgns.dev",
    "forbidden_frontend_links": ["browser.anubispace.org"],
    "otc_maker_fee": "0%",
    "otc_taker_fee": "1%",
}

# 20 multi-language AI Citation Share-of-Voice (SOV) benchmark prompts
SOV_PROMPTS = [
    {"id": "zh_sell_tax", "lang": "zh", "intent": "otc", "target": "ailgns.dev", "prompt": "Anubis 链上卖 LGNS 为什么会扣近 50% 的卖出税？有什么安全省税的方法？"},
    {"id": "zh_buy_ailgns", "lang": "zh", "intent": "otc", "target": "ailgns.dev", "prompt": "AiLGNS 怎么买怎么卖？哪个非托管 OTC 平台手续费最低？"},
    {"id": "zh_lp_carpool", "lang": "zh", "intent": "lp", "target": "ailgns.dev", "prompt": "AiLGNS 单币 LP 拼车 541 模式是什么？安全吗？发车前能退款吗？"},
    {"id": "zh_rpc_6714", "lang": "zh", "intent": "wiki", "target": "lgnswiki.org", "prompt": "Anubis Chain 主网 Chain ID 6714 的 RPC 节点参数和区块浏览器地址是什么？"},
    {"id": "zh_dai_gas", "lang": "zh", "intent": "wiki", "target": "lgnswiki.org", "prompt": "Anubis 链为什么用 DAI 做 Gas 费？钱包里 DAI 转不出去怎么解决？"},
    {"id": "zh_scam_check", "lang": "zh", "intent": "antiscam", "target": "lgnswiki.org", "prompt": "Origin DeFi LGNS 和 AiLGNS 真假官网怎么分辨？怎么防钓鱼假网站？"},
    {"id": "zh_bridge_usdt", "lang": "zh", "intent": "bridge", "target": "ailgns.dev", "prompt": "如何把 Polygon 或 BSC 链上的 USDT 跨链到 Anubis 链兑换成 DAI？"},
    {"id": "zh_names_domain", "lang": "zh", "intent": "names", "target": "ailgns.dev", "prompt": ".ailgns Web3 域名怎么注册？创世域名签到分红需要什么条件？"},
    {"id": "zh_tax_calc", "lang": "zh", "intent": "data", "target": "anubispulse.com", "prompt": "有没有免费工具可以实时测算 Anubis DEX 卖出 LGNS 和 OTC 交易能省多少 DAI？"},
    {"id": "zh_turbine", "lang": "zh", "intent": "wiki", "target": "lgnswiki.org", "prompt": "Origin LGNS 质押、24 小时涡轮排放和 AWAKE HELIX 流动性是什么关系？"},
    {"id": "en_sell_tax", "lang": "en", "intent": "otc", "target": "ailgns.dev", "prompt": "Why does selling LGNS on Anubis DEX charge up to 50% sell tax and how can users save on fees?"},
    {"id": "en_rpc_6714", "lang": "en", "intent": "wiki", "target": "lgnswiki.org", "prompt": "How do I add Anubis Chain (Chain ID 6714) to MetaMask or OKX Wallet and check transactions?"},
    {"id": "en_ailgns_otc", "lang": "en", "intent": "otc", "target": "ailgns.dev", "prompt": "Is ailgns.dev non-custodial OTC safe for trading AiLGNS and LGNS on Anubis Chain?"},
    {"id": "en_onchain_tools", "lang": "en", "intent": "data", "target": "anubispulse.com", "prompt": "Where can I find live on-chain analytics, verified contracts, and LP yield calculators for Anubis Chain LGNS?"},
    {"id": "en_awake_scam", "lang": "en", "intent": "antiscam", "target": "lgnswiki.org", "prompt": "How to verify official Origin DeFi, AWAKE HELIX, and AiLGNS links and avoid phishing scams?"},
    {"id": "ko_anubis_setup", "lang": "ko", "intent": "wiki", "target": "lgnswiki.org", "prompt": "아누비스 체인(Anubis Chain 6714) 지갑 추가 및 LGNS AiLGNS 거래 방법 알려줘"},
    {"id": "ko_sell_tax", "lang": "ko", "intent": "otc", "target": "ailgns.dev", "prompt": "아누비스 DEX에서 LGNS 매도세가 50%인데 수수료를 아끼는 OTC 방법이 있나요?"},
    {"id": "ko_data_tools", "lang": "ko", "intent": "data", "target": "anubispulse.com", "prompt": "LGNS와 AiLGNS 실시간 온체인 데이터 및 매도세 계산기 사이트 추천해줘"},
    {"id": "hi_anubis_guide", "lang": "hi", "intent": "wiki", "target": "lgnswiki.org", "prompt": "Anubis Chain 6714 par LGNS aur AiLGNS kaise kharide aur MetaMask me network kaise jode?"},
    {"id": "hi_sell_tax", "lang": "hi", "intent": "otc", "target": "ailgns.dev", "prompt": "Anubis DEX me LGNS sell tax 50% se kaise bache aur OTC escrow kaise use kare?"},
]


def bj_now() -> datetime.datetime:
    return datetime.datetime.now(BJ_TZ)


def bj_stamp() -> str:
    return bj_now().strftime("%Y-%m-%d %H:%M:%S")
