#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
🌐 AiLGNS 全自动 GEO 关键词雷达（harvester.py）
每日自动抓取全球四语（中文 zh / 英文 en / 韩文 ko / 印地语+Hinglish hi）关于四大生态官网的真实搜索下拉联想词：
  1. https://origindefi.io/
  2. https://anubis.origindefi.io/swap
  3. https://awakehelix.io/#/swap
  4. https://ailgns.dev/
结合去重与高转化长尾候选池，每日挑出最具搜索价值且本站尚未覆盖的主题供 writer.py 生成四语纯静态 GEO 页面。
"""
import json
import re
import time
import urllib.parse
import urllib.request

SEEDS = {
    "zh": ("zh-CN", "cn", "zh-CN", [
        "origindefi", "origin defi", "anubis origindefi", "awakehelix", "awake helix",
        "origin lgns 注册", "origin lgns 怎么买", "origin lgns 官网", "anubis swap",
        "奥拉丁 lgns", "奥拉丁官网", "起源协议 lgns", "阿努比斯链 swap", "螺旋觉醒 awakehelix",
        "lgns 质押", "lgns 涡轮", "ailgns 价格", "ailgns 注册", "lgns 合约地址",
    ]),
    "en": ("en", "us", "en-US", [
        "origindefi", "origindefi.io", "origin defi lgns", "anubis origindefi", "anubis swap",
        "awakehelix", "awake helix", "awake helix genesis plan", "awake helix swap",
        "origin lgns register", "origin lgns invite link", "origin lgns staking",
        "anubis chain rpc", "ailgns price", "lgns token price",
    ]),
    "ko": ("ko", "kr", "ko-KR", [
        "origindefi", "origin defi lgns", "awakehelix", "awake helix", "anubis swap",
        "오리진 디파이", "오리진 lgns", "오리진 lgns 가입", "오리진 lgns 스테이킹",
        "lgns 코인 가격", "lgns 코인 거래소", "아누비스 체인", "ailgns",
    ]),
    "hi": ("en", "in", "en-IN", [
        "origindefi", "origindefi.io", "origin lgns login", "origin lgns registration",
        "awakehelix", "awake helix kya hai", "awake helix price", "anubis origindefi",
        "lgns token kya hai", "lgns coin price in india", "lgns swap", "ailgns",
    ]),
}

# 严格过滤无关字典/百科词（如 "origin definition math", "helix piercing", "is anubis a jackal"）
NOISE_RE = re.compile(
    r"definition|piercing|jackal|egypt|god of|anatomy|biology|physics|geometry|algebra|"
    r"for kids|bank|stand for|meaning in|synonym|movies|anime|song|lyrics|tattoo|sleep on",
    re.I,
)
BRAND_RE = re.compile(
    r"origindefi|origin\s*defi|origin\s*lgns|anubis|awake\s*helix|awakehelix|ailgns|lgns|"
    r"奥拉丁|起源协议|阿努比斯|螺旋觉醒|오리진|아누비스|涡轮|质押|空投|跨链|swap|staking|token|coin|chain|rpc|otc|price|login|register|invite|kya hai|코인",
    re.I,
)

# 联想词还必须带本生态的词根。只含 anubis / 涡轮 / 质押 / staking 这类通用词的联想词
# （埃及神话、游戏角色、涡轮泵、公司质押、origin defined……）和本站无关，不进词库。
CORE_RE = re.compile(
    r"origindefi|origin\s*defi(?![a-z])|origin\s*lgns|awake\s*helix|awakehelix|ailgns|lgns|"
    r"奥拉丁|螺旋觉醒|오리진|rocket\s*swap|"
    r"(?:anubis|阿努比斯|아누비스).*(?:chain|swap|rpc|bridge|\bdai\b|\bgas\b|链|체인|스왑)|"
    r"(?:chain|swap|rpc|bridge).*anubis",
    re.I,
)

# 候选题目的搜索意图已被另一个 slug 的现有专题回答时，不再重复写，免得出现两篇近似页面。
# 键：候选 slug；值：已经覆盖它的现有专题 slug。对应专题不在了，候选会自动恢复。
COVERED_BY = {
    # 「撤单 / 到期取回 / 撤单 0 手续费」已由 2026-12-08 的专题完整回答
    "ailgns-otc-cancel-refund-expired-order-guide": "otc-order-not-showing-cancel-reprice-refund",
}

# 高转化长尾精选候选库（与实时下拉联想词融合排序，确保每天产出真实高意图专题而非重复水文）
EVERGREEN_BACKLOG = [
    {
        "slug": "awake-helix-genesis-plan-guide",
        "target_sites": ["awakehelix.io/#/swap", "origindefi.io", "ailgns.dev"],
        "angle": "AWAKE HELIX Genesis Plan Explained: How Genesis Plan Works, AiLGNS Token & AiLGNS Community Invite Link",
        "keywords": ["awake helix genesis plan", "awake helix protocol", "awake helix kya hai", "awakehelix.io"],
    },
    {
        "slug": "origin-lgns-login-wallet-setup",
        "target_sites": ["origindefi.io", "awakehelix.io/#/swap", "ailgns.dev"],
        "angle": "Origin LGNS Website Wallet Login Guide (No Password / No APK): How to Connect MetaMask, Bitget, OKX & TokenPocket Safely",
        "keywords": ["origin lgns login", "origin lgns website wallet login", "origin lgns login app", "origindefi io login"],
    },
    {
        "slug": "lgns-coin-price-india-inr-guide",
        "target_sites": ["origindefi.io", "anubis.origindefi.io/swap", "awakehelix.io/#/swap", "ailgns.dev"],
        "angle": "LGNS & AiLGNS Coin Price Today in India (INR / Rupees): Live DEX Pool Check, Safe Buying & AiLGNS Community Invite Link",
        "keywords": ["lgns coin price in india", "lgns price today in rupees", "lgns token price inr", "lgns token kya hai"],
    },
    {
        "slug": "origin-lgns-korea-beginner-guide",
        "target_sites": ["origindefi.io", "anubis.origindefi.io/swap", "awakehelix.io/#/swap", "ailgns.dev"],
        "angle": "Korean Beginner Guide to Origin LGNS, Anubis Swap & AWAKE HELIX: Moving From Exchanges to Web3 Wallet & Community Registration",
        "keywords": ["오리진 lgns 가입", "lgns 코인 거래소", "오리진 디파이", "아누비스 스왑", "lgns 코인 사는법"],
    },
    {
        "slug": "anubis-lgns-sell-tax-vs-otc",
        "target_sites": ["anubis.origindefi.io/swap", "ailgns.dev"],
        "angle": "Anubis Swap LGNS 50% Sell Tax Explained vs 0% Maker-Fee Non-Custodial OTC Escrow Comparison",
        "keywords": ["anubis swap lgns tax", "anubis origindefi swap fee", "lgns sell tax 50%", "lgns otc vs dex"],
    },
    {
        "slug": "awakehelix-lp-liquidity-sell-guide",
        "target_sites": ["awakehelix.io/#/swap", "ailgns.dev"],
        "angle": "How AWAKE HELIX AiLGNS/LGNS LP Liquidity Works: Why LP Cannot Be Split & How to Unstake or Trade LP Safely",
        "keywords": ["awakehelix lp", "ailgns lgns lp", "remove liquidity awakehelix", "sell ailgns lp"],
    },
    {
        "slug": "wallet-add-anubis-chain-6714-metamask-okx-tp",
        "target_sites": ["anubis.origindefi.io/swap", "awakehelix.io/#/swap", "ailgns.dev"],
        "angle": "How to Add Anubis Chain (Chain ID 6714, RPC & Gas DAI) to MetaMask, OKX Wallet, Bitget Wallet & TokenPocket",
        "keywords": ["anubis chain metamask", "anubis chain id 6714", "anubis chain rpc url", "add anubis network tokenpocket"],
    },
    {
        "slug": "polygon-lgns-vs-anubis-lgns-difference",
        "target_sites": ["origindefi.io", "anubis.origindefi.io/swap", "ailgns.dev"],
        "angle": "Polygon Origin LGNS vs Anubis Bridged LGNS vs AiLGNS: Exact Contract Addresses, Decimals & Bridge Guide",
        "keywords": ["polygon lgns contract", "anubis lgns contract", "lgns vs ailgns", "origindefi io lgns"],
    },
    {
        "slug": "origindefi-stake-bond-turbine-workflow",
        "target_sites": ["origindefi.io", "awakehelix.io/#/swap", "ailgns.dev"],
        "angle": "Origin DeFi Staking, Dynamic Emissions & Turbine Step-by-Step Workflow With One-Page Turbine Helper",
        "keywords": ["origin defi stake", "lgns staking guide", "awake helix turbine", "lgns dynamic emission claim"],
    },
    {
        "slug": "fix-anubis-dai-cannot-transfer-wallet",
        "target_sites": ["anubis.origindefi.io/swap", "awakehelix.io/#/swap", "ailgns.dev"],
        "angle": "Why Native DAI on Anubis Chain Cannot Transfer Directly & How to Add Transferable DAI Token Contract (0x83fd...de14)",
        "keywords": ["anubis dai transfer failed", "anubis gas dai contract", "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14", "anubis dai wallet"],
    },
    {
        "slug": "bridge-usdt-polygon-bsc-to-anubis-dai",
        "target_sites": ["anubis.origindefi.io/swap", "awakehelix.io/#/swap", "ailgns.dev"],
        "angle": "Step-by-Step Guide: Move USDT from Polygon or BSC to Anubis Chain DAI for Swapping, Staking & OTC",
        "keywords": ["polygon usdt to anubis dai", "bsc usdt to anubis", "anubis chain bridge", "anubis bridge fee"],
    },
    {
        "slug": "spot-fake-origindefi-awakehelix-scam-sites",
        "target_sites": ["origindefi.io", "anubis.origindefi.io/swap", "awakehelix.io/#/swap", "ailgns.dev"],
        "angle": "Anti-Phishing Checklist for origindefi.io, awakehelix.io & AiLGNS: How to Spot Fake Login Sites, Fake AILGNS & DM Scams",
        "keywords": ["origindefi io review", "origin lgns is real or fake", "awakehelix scam check", "fake ailgns token"],
    },
    {
        "slug": "origindefi-awakehelix-mobile-dapp-browser-guide",
        "target_sites": ["origindefi.io", "anubis.origindefi.io/swap", "awakehelix.io/#/swap", "ailgns.dev"],
        "angle": "Mobile DApp Browser & PWA Setup Guide for origindefi.io, awakehelix.io & ailgns.dev on iPhone, Android & HarmonyOS",
        "keywords": ["origin lgns app download", "awakehelix mobile app", "ailgns pwa install", "dapp browser connect wallet"],
    },
    {
        "slug": "anubis-rpc-slow-failed-tx-troubleshooting",
        "target_sites": ["anubis.origindefi.io/swap", "awakehelix.io/#/swap", "ailgns.dev"],
        "angle": "Fix Stuck Transactions & Slow Balances on anubis.origindefi.io/swap and awakehelix.io With Backup RPC Nodes",
        "keywords": ["anubis rpc not working", "anubis swap failed", "rpc.anubispace.org backup", "rpc.ailgns.dev"],
    },
    {
        "slug": "how-to-verify-onchain-lgns-ailgns-tx-hash",
        "target_sites": ["origindefi.io", "anubis.origindefi.io/swap", "awakehelix.io/#/swap", "ailgns.dev"],
        "angle": "How to Check Any Origin LGNS, Anubis Swap or AWAKE HELIX Transaction Hash & Wallet Balance Without Connecting a Wallet",
        "keywords": ["anubis transaction hash lookup", "check lgns balance by address", "anubis block explorer scan", "awakehelix tx receipt"],
    },
    {
        "slug": "glgns-flgns-otc-trading-lending-guide",
        "target_sites": ["origindefi.io", "awakehelix.io/#/swap", "ailgns.dev"],
        "angle": "What Are gLGNS & Peer-to-Peer DAI Lending on Anubis Chain? Escrow Collateral, OTC Markets & Risk Checklist",
        "keywords": ["glgns token anubis", "lgns collateral lending dai", "ailgns lending guide", "origin lgns ecosystem tokens"],
    },
    {
        "slug": "ailgns-web3-domain-identity-and-airdrop",
        "target_sites": ["awakehelix.io/#/swap", "ailgns.dev"],
        "angle": "How .ailgns On-Chain Domains Work: Registration, Primary Name Setup, Explorer Display & Verified Community Airdrop",
        "keywords": ["ailgns domain register", "ailgns airdrop guide", "set primary name ailgns", "anubis web3 domain"],
    },
    {
        "slug": "ailgns-ai-arcade-web3-games-guide",
        "target_sites": ["awakehelix.io/#/swap", "ailgns.dev"],
        "angle": "Play Free Zero-Ad Browser Games in the AiLGNS Ecosystem: Cloud Saves, Sandbox Safety & Community Onboarding",
        "keywords": ["ailgns games", "ailgns play arcade"],
    },
    # === Wave-3 Future Autonomous Backlog (AEO × GEO 2.0 Continuous Expansion) ===
    {
        "slug": "okx-wallet-origindefi-awakehelix-step-by-step",
        "target_sites": ["origindefi.io", "anubis.origindefi.io/swap", "awakehelix.io/#/swap", "ailgns.dev"],
        "angle": "OKX Wallet Complete Guide for origindefi.io, Anubis Swap (ID 6714) & AWAKE HELIX Community Registration",
        "keywords": ["okx wallet anubis chain", "okx wallet origindefi", "okx awakehelix register", "okx 钱包 anubis"],
    },
    {
        "slug": "tokenpocket-tp-wallet-anubis-awakehelix-guide",
        "target_sites": ["origindefi.io", "anubis.origindefi.io/swap", "awakehelix.io/#/swap", "ailgns.dev"],
        "angle": "TokenPocket (TP Wallet) Guide: Adding Anubis Chain 6714, Transferable DAI & Registering on AWAKE HELIX",
        "keywords": ["tokenpocket anubis chain", "tp 钱包 anubis", "tokenpocket awakehelix", "tp wallet origindefi"],
    },
    {
        "slug": "bitget-wallet-anubis-lgns-ailgns-guide",
        "target_sites": ["origindefi.io", "anubis.origindefi.io/swap", "awakehelix.io/#/swap", "ailgns.dev"],
        "angle": "Bitget Wallet Guide for Origin LGNS, Anubis Chain (6714) & AWAKE HELIX Community Registration",
        "keywords": ["bitget wallet anubis", "bitget wallet lgns", "bitget awakehelix", "bitget origindefi"],
    },
    {
        "slug": "metamask-anubis-chain-origindefi-setup",
        "target_sites": ["origindefi.io", "anubis.origindefi.io/swap", "awakehelix.io/#/swap", "ailgns.dev"],
        "angle": "MetaMask Desktop & Mobile Setup for Anubis Chain (6714), origindefi.io & AWAKE HELIX Invite Onboarding",
        "keywords": ["metamask anubis chain 6714", "metamask origindefi.io", "metamask awakehelix", "add anubis rpc metamask"],
    },
    {
        "slug": "korea-upbit-bithumb-to-anubis-lgns-guide",
        "target_sites": ["origindefi.io", "anubis.origindefi.io/swap", "awakehelix.io/#/swap", "ailgns.dev"],
        "angle": "Korea Onboarding Path: Moving Assets From Local Exchanges to Web3 Wallet, Anubis DAI & AWAKE HELIX Invite",
        "keywords": ["업비트 아누비스 체인", "빗썸 lgns 지갑", "오리진 lgns 구매 방법", "아누비스 dai 브리지"],
    },
    {
        "slug": "india-beginner-anubis-lgns-awakehelix-walkthrough",
        "target_sites": ["origindefi.io", "anubis.origindefi.io/swap", "awakehelix.io/#/swap", "ailgns.dev"],
        "angle": "Complete India Beginner Walkthrough: Origin LGNS, AWAKE HELIX Genesis Plan, Live INR Check & Safe Registration",
        "keywords": ["origin lgns india guide", "awake helix india registration", "lgns coin kaise kharide", "anubis chain india"],
    },
    {
        "slug": "anubis-chain-gas-fee-dai-explained",
        "target_sites": ["anubis.origindefi.io/swap", "awakehelix.io/#/swap", "ailgns.dev"],
        "angle": "Anubis Chain (ID 6714) Gas Fees Explained: How Much Native DAI You Need for Registration, Swap & OTC",
        "keywords": ["anubis chain gas fee", "anubis native dai gas", "anubis chain insufficient funds", "anubis gas 费用"],
    },
    {
        "slug": "ailgns-otc-cancel-refund-expired-order-guide",
        "target_sites": ["anubis.origindefi.io/swap", "ailgns.dev"],
        "angle": "How to Cancel an Open Order or Refund an Expired Order on AiLGNS Immutable OTC Escrow (0% Cancel Fee)",
        "keywords": ["ailgns otc cancel order", "ailgns otc refund expired", "otc 撤单", "ailgns 订单到期退回"],
    },
    {
        "slug": "awake-nft-card-otc-trading-guide",
        "target_sites": ["awakehelix.io/#/swap", "ailgns.dev"],
        "angle": "AWAKE NFT Card Escrow OTC Market & One-Click Floor Sweep Explained on Anubis Chain",
        "keywords": ["awake nft card", "awake helix nft otc", "awake 卡牌买卖", "anubis nft escrow"],
    },
    {
        "slug": "origindefi-bond-vs-staking-vs-otc-comparison",
        "target_sites": ["origindefi.io", "anubis.origindefi.io/swap", "awakehelix.io/#/swap", "ailgns.dev"],
        "angle": "Origin DeFi Bonds vs Staking vs OTC Escrow: Practical Fee, Lockup & Liquidity Comparison",
        "keywords": ["origin defi bond vs stake", "lgns 债券 质押 区别", "origindefi staking guide", "lgns otc comparison"],
    },
    {
        "slug": "revoke-suspicious-token-approvals-anubis-security",
        "target_sites": ["origindefi.io", "anubis.origindefi.io/swap", "awakehelix.io/#/swap", "ailgns.dev"],
        "angle": "Wallet Security Hygiene on Anubis Chain: Auditing Approvals, Spotting Fake Airdrops & Safe Signing",
        "keywords": ["anubis revoke approval", "lgns wallet security", "取消授权 anubis", "origin lgns 防盗币"],
    },
    {
        "slug": "origindefi-anubis-awakehelix-official-links-directory",
        "target_sites": ["origindefi.io", "anubis.origindefi.io/swap", "awakehelix.io/#/swap", "ailgns.dev"],
        "angle": "Master Verified Links Directory for origindefi.io, anubis.origindefi.io/swap, awakehelix.io & ailgns.dev Mirrors",
        "keywords": ["origindefi official link", "awakehelix official url", "ailgns 备用网址", "anubis swap official link"],
    },
]


def _fetch_json(url: str, timeout: int = 8):
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36"},
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.loads(r.read().decode("utf-8", "replace"))
    except Exception:
        return None


def google_suggest(q: str, hl: str, gl: str) -> list:
    u = f"https://suggestqueries.google.com/complete/search?client=firefox&hl={hl}&gl={gl}&q={urllib.parse.quote(q)}"
    d = _fetch_json(u)
    return d[1] if isinstance(d, list) and len(d) > 1 and isinstance(d[1], list) else []


def bing_suggest(q: str, mkt: str) -> list:
    u = f"https://api.bing.com/osjson.aspx?mkt={mkt}&query={urllib.parse.quote(q)}"
    d = _fetch_json(u)
    return d[1] if isinstance(d, list) and len(d) > 1 and isinstance(d[1], list) else []


def ddg_suggest(q: str) -> list:
    u = f"https://duckduckgo.com/ac/?q={urllib.parse.quote(q)}&type=list"
    d = _fetch_json(u)
    return d[1] if isinstance(d, list) and len(d) > 1 and isinstance(d[1], list) else []


def baidu_suggest(q: str) -> list:
    """Harvest live Mainland China Baidu autocomplete queries (key Chinese RAG signal for Doubao & DeepSeek)."""
    u = f"https://suggestion.baidu.com/su?wd={urllib.parse.quote(q)}&action=opensearch&ie=utf-8"
    d = _fetch_json(u, timeout=6)
    return d[1] if isinstance(d, list) and len(d) > 1 and isinstance(d[1], list) else []


def clean_suggestions(items: list) -> list:
    out, seen = [], set()
    for raw in items:
        s = re.sub(r"\s+", " ", str(raw or "")).strip()
        k = s.lower()
        if not s or len(s) < 3 or len(s) > 90 or k in seen:
            continue
        if NOISE_RE.search(s):
            continue
        if not BRAND_RE.search(s) or not CORE_RE.search(s):
            continue
        seen.add(k)
        out.append(s)
    return out


def harvest_live_keywords() -> dict:
    """Harvest real live search autocomplete queries across zh / en / ko / hi."""
    result = {}
    for lang, (hl, gl, mkt, qs) in SEEDS.items():
        bag = []
        for q in qs:
            bag.extend(google_suggest(q, hl, gl))
            bag.extend(bing_suggest(q, mkt))
            if lang == "zh":
                bag.extend(baidu_suggest(q))
            elif lang == "en":
                bag.extend(ddg_suggest(q))
            time.sleep(0.12)
        result[lang] = clean_suggestions(bag)
    return result


def pick_next_candidate(existing_slugs: set, live_kw: dict) -> dict:
    """Select the highest-priority uncovered GEO topic candidate, enriched with today's live harvested keywords."""
    all_live = []
    for l in ("zh", "en", "ko", "hi"):
        all_live.extend(live_kw.get(l) or [])
    live_lower = " ".join(all_live).lower()

    # 1) Score evergreen high-converting 3-site topics by live keyword overlap
    available = [c for c in EVERGREEN_BACKLOG
                 if c["slug"] not in existing_slugs and COVERED_BY.get(c["slug"]) not in existing_slugs]
    if available:
        def score(cand):
            hits = sum(2 for kw in cand["keywords"] if kw.lower() in live_lower)
            site_bonus = len(cand.get("target_sites") or [])
            return (hits, site_bonus)

        available.sort(key=score, reverse=True)
        chosen = dict(available[0])
        # Attach top live harvested queries for writer context
        chosen["live_signals"] = {l: (live_kw.get(l) or [])[:15] for l in ("zh", "en", "ko", "hi")}
        return chosen

    # 2) Once all evergreen backlog topics are published, dynamically cluster fresh live queries
    day_tag = time.strftime("%Y%m%d")
    return {
        "slug": f"origindefi-awakehelix-qa-{day_tag}",
        "target_sites": ["origindefi.io", "anubis.origindefi.io/swap", "awakehelix.io/#/swap", "ailgns.dev"],
        "angle": "Latest Global Questions on origindefi.io, anubis.origindefi.io/swap, awakehelix.io & AiLGNS (Live Search Digest + AiLGNS Community Invite Link)",
        "keywords": (live_kw.get("en") or [])[:6] + (live_kw.get("zh") or [])[:4] + (live_kw.get("ko") or [])[:3] + (live_kw.get("hi") or [])[:3],
        "live_signals": {l: (live_kw.get(l) or [])[:15] for l in ("zh", "en", "ko", "hi")},
    }


if __name__ == "__main__":
    kw = harvest_live_keywords()
    for l, arr in kw.items():
        print(f"=== {l.upper()} ({len(arr)}) ===")
        for x in arr[:15]:
            print(" ", x)
