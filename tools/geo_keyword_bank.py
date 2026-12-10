#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
📚 AiLGNS 全量关键词库整理与覆盖率追踪器（tools/geo_keyword_bank.py）

把关于 AiLGNS / LGNS / gLGNS / Anubis / AWAKE HELIX / Origin DeFi 的全部关键词统一归档到
tools/geo_keywords_bank.json：
  1. 实时抓取 Google / Bing / Baidu / DuckDuckGo 四语（zh/en/ko/hi）搜索联想词（复用 harvester.py）
  2. 提取全站 113+ 条 FAQ（lib/faq.js）、44+ 篇四语专题（tools/geo_auto_topics.json）与固定说明页关键词
  3. 对照站内全部产品路由（OTC / LP拼车 / 流动性助手 / 涡轮助手 / 抢算力 / 收益计算器 / 跨链桥 /
     秒到跨链 / 多链聚合闪兑 / 美股闪兑 / 永续合约 / 域名 / 每日与极速预言家 / 借贷 / 互助保障 /
     VIP 会员 / 创世分红与周榜 / 一键发币 aiswap / 游戏厅 / 账本 / App / 备用节点），标记每个关键词簇
     是已覆盖（covered）还是待生成（pending），并输出最高优先级的待写主题队列。

用法：
  python3 tools/geo_keyword_bank.py            # 抓实时联想词 + 整理全部关键词并写入 tools/geo_keywords_bank.json
  python3 tools/geo_keyword_bank.py --no-live  # 仅用本地词库与站内模块快速整理（跳过外部联想词请求）
"""
from __future__ import annotations

import argparse
import datetime
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "tools" / "geo_keywords_bank.json"
ORIGIN = "https://ailgns.dev"

sys.path.insert(0, str(ROOT / "tools" / "geo-factory"))
import harvester  # noqa: E402

# 站内核心产品与高搜索意图主题簇（严格对应 ailgns.dev 真实功能，持续扩充）
PRODUCT_CLUSTERS = [
    {
        "slug": "ailgns-lp-match-single-token-carpool-guide",
        "category": "lp_carpool_and_liquidity",
        "priority": 100,
        "route": "#/lpmatch",
        "target_sites": ["ailgns.dev", "awakehelix.io/#/swap"],
        "angle": "AiLGNS LP 拼车（442 分账）完整教程：单币参与 AiLGNS/LGNS/gLGNS 拼车、2 天倒计时 + 1 天处理期、发车前 0 Gas 退款、每 3 天结息与锁 30 天自动续期规则",
        "keywords": [
            "ailgns lp 拼车", "lp 拼车 怎么玩", "单币拼车 442 分账", "撮合 lp 专户地址",
            "官方撮合地址.ailgns", "lp 拼车 发车前退款", "lp 拼车 3天结息 锁30天",
            "ailgns lp carpool guide", "ailgns single token lp match", "ailgns 442 profit split",
            "ailgns lp 매칭 카풀", "ailgns lp carpool kya hai",
        ],
    },
    {
        "slug": "ailgns-stocks-and-multichain-swap-guide",
        "category": "swap_stocks_and_perp",
        "priority": 95,
        "route": "#/stocks/coins",
        "target_sites": ["ailgns.dev", "anubis.origindefi.io/swap"],
        "angle": "AiLGNS 多链聚合闪兑（6 链 5 路聚合）与 Anubis 链 15 只美股代币闪兑指南：0.3% 路由费与防滑点核对",
        "keywords": [
            "ailgns 聚合闪兑", "ailgns 美股闪兑", "anubis 链买美股", "ailgns 多链闪兑",
            "ailgns multichain swap aggregator", "anubis tokenized stocks swap",
            "ailgns 멀티체인 스왑",
        ],
    },
    {
        "slug": "ailgns-otc-flash-swap-ailgns-lgns-dai-guide",
        "category": "swap_stocks_and_perp",
        "priority": 86,
        "route": "#/otc/swap",
        "target_sites": ["ailgns.dev", "anubis.origindefi.io/swap"],
        "angle": "AiLGNS OTC 闪兑（#/otc/swap）怎么用：AiLGNS ⇄ DAI 一步直兑（手续费 1%，钱包确认 1 次）、AiLGNS ⇄ LGNS 两步互换（每步 1%，确认 2 次），第 2 步没成时 DAI 留在自己钱包、回来可以继续换；规则以 lib/faq.js「闪兑」条目和 otc.js 为准",
        "keywords": [
            "ailgns otc 闪兑", "ailgns 换 lgns", "lgns 换 ailgns", "ailgns 闪兑 手续费",
            "ailgns otc swap", "swap ailgns to lgns", "ailgns lgns 스왑",
        ],
    },
    {
        "slug": "ailgns-earn-one-click-lp-liquidity-guide",
        "category": "lp_carpool_and_liquidity",
        "priority": 92,
        "route": "#/earn",
        "target_sites": ["ailgns.dev", "awakehelix.io/#/swap"],
        "angle": "AiLGNS 流动性助手（#/earn）非托管单币加池、领排放/LFEO 与 0 税撤押拆双币完整步骤",
        "keywords": [
            "ailgns 流动性助手", "单币一键合成 lp", "lp 怎么0税拆回原币", "helix gauge 撤押 5% pol",
            "ailgns earn liquidity helper", "unsplit lp zero tax anubis",
            "ailgns 유동성 도우미", "ailgns lp remove liquidity helper",
        ],
    },
    {
        "slug": "ailgns-perpetual-hyperliquid-guide",
        "category": "swap_stocks_and_perp",
        "priority": 90,
        "route": "#/perp",
        "target_sites": ["ailgns.dev"],
        "angle": "AiLGNS 非托管永续合约（#/perp）指南：0 KYC 钱包直连 Hyperliquid 开多开空与保证金安全提示",
        "keywords": [
            "ailgns 永续合约", "ailgns hyperliquid 合约", "0 kyc 去中心化永续合约",
            "ailgns perpetual trading hyperliquid", "no kyc perp ailgns.dev",
            "ailgns 무기한 선물", "ailgns perp trading guide",
        ],
    },
    {
        "slug": "ailgns-power-hashrate-accelerator-guide",
        "category": "turbine_and_power",
        "priority": 88,
        "route": "#/power",
        "target_sites": ["ailgns.dev", "awakehelix.io/#/swap"],
        "angle": "AiLGNS 抢算力加速（#/power）与 00:00 / 12:00 额度抢购准备：提前授权与高 Gas 提速教程",
        "keywords": [
            "ailgns 抢算力", "awake helix 抢算力 00:00 12:00", "算力额度怎么抢",
            "ailgns hashrate accelerator", "awake helix power quota guide",
            "ailgns 해시레이트 선점", "ailgns power mining quota",
        ],
    },
    {
        "slug": "ailgns-yield-calculator-lp-hashrate-guide",
        "category": "turbine_and_power",
        "priority": 85,
        "route": "#/calc",
        "target_sites": ["ailgns.dev", "awakehelix.io/#/swap"],
        "angle": "AiLGNS 收益计算器（#/calc）：算力挖矿与 LP 质押收益实时推演参数说明",
        "keywords": [
            "ailgns 收益计算器", "lgns 算力挖矿收益计算", "ailgns lp 收益推演",
            "ailgns yield calculator", "awake helix lp apr calculator",
            "ailgns 수익 계산기", "ailgns staking profit calculator",
        ],
    },
    {
        "slug": "ailgns-oracle-daily-fast-prediction-guide",
        "category": "domains_and_oracle",
        "priority": 84,
        "route": "#/oracle",
        "target_sites": ["ailgns.dev"],
        "angle": "AiLGNS 每日预言家（#/oracle）与 10 分钟极速预言家（#/fast）玩法、奖池来源与链上开奖核验",
        "keywords": [
            "ailgns 每日预言家", "ailgns 极速预言家", "ailgns 预测 怎么玩", ".ailgns 域名 预言家奖池",
            "ailgns daily oracle prediction", "ailgns fast oracle 10 min",
            "ailgns 오라클 예측", "ailgns prediction game guide",
        ],
    },
    {
        "slug": "ailgns-mutual-cover-protection-guide",
        "category": "lending_and_cover",
        "priority": 82,
        "route": "#/cover",
        "target_sites": ["ailgns.dev"],
        "angle": "AiLGNS 互助保障（#/cover）规则说明：每年 50 DAI 公开保障池、理赔范围与链上可查地址",
        "keywords": [
            "ailgns 互助保障", "ailgns 50 dai 保障池", "钱包被盗 互助保障",
            "ailgns mutual cover pool", "anubis wallet protection 50 dai",
            "ailgns 상호 보호 풀", "ailgns mutual cover kya hai",
        ],
    },
    {
        "slug": "ailgns-vip-member-team-tools-guide",
        "category": "games_and_community",
        "priority": 80,
        "route": "#/member",
        "target_sites": ["ailgns.dev", "origindefi.io"],
        "angle": "AiLGNS VIP 会员中心与团队业绩查询工具（#/member / #/team / #/flows / #/tgrowth）使用教程",
        "keywords": [
            "ailgns vip 会员", "ailgns 团队业绩查询", "ailgns 涡轮业绩查询", "ailgns 资金流向查询",
            "ailgns vip membership tools", "origin lgns team performance tracker",
            "ailgns vip 멤버십 팀 조회", "ailgns team analytics tool",
        ],
    },
    {
        "slug": "ailgns-genesis-domain-bonus-weekly-rank-guide",
        "category": "domains_and_oracle",
        "priority": 78,
        "route": "#/bonus",
        "target_sites": ["ailgns.dev"],
        "angle": "AiLGNS 创世域名每日签到分红（#/bonus）与 OTC 手续费周榜奖金（#/rank / #/weekly）领取规则",
        "keywords": [
            "ailgns 创世域名分红", "ailgns 签到分红 500 dai", "ailgns otc 周榜奖金", "ailgns 荣耀榜",
            "ailgns genesis domain dividend checkin", "ailgns weekly otc fee leaderboard",
            "ailgns 제네시스 도메인 배당", "ailgns weekly reward rank",
        ],
    },
    {
        "slug": "ailgns-aiswap-token-launch-pool-guide",
        "category": "swap_stocks_and_perp",
        "priority": 76,
        "route": "#/aiswap",
        "target_sites": ["ailgns.dev"],
        "angle": "AiLGNS 一键发币发射台（#/aiswap/launch）与 aiswap 兑换池（#/aiswap）标准代币创建及交易说明",
        "keywords": [
            "ailgns 一键发币", "anubis 链发币", "aiswap 兑换池",
            "ailgns token launchpad anubis", "aiswap pool guide",
            "ailgns 토큰 발행 aiswap", "anubis launch token guide",
        ],
    },
    {
        "slug": "ailgns-gale-instant-bridge-guide",
        "category": "bridge_and_wallet",
        "priority": 75,
        "route": "#/gale",
        "target_sites": ["ailgns.dev", "anubis.origindefi.io/swap"],
        "angle": "AiLGNS 秒到通道（#/gale，第三方 GaleBridge，只做从 Anubis 往外跨，约 20 秒；手续费合计约 0.35%～0.45% + 0.1，其中本站服务费 0.05%）与本站通道（官方桥，#/usdt）对比及使用指南",
        "keywords": [
            "ailgns 秒到跨链", "anubis 秒到跨链 手续费", "ailgns gale bridge",
            "anubis to polygon bridge time", "anubis instant bridge fee",
            "ailgns 즉시 브릿지", "anubis fast bridge guide",
        ],
    },
]


def _utc_now() -> str:
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _norm(s: str) -> str:
    return re.sub(r"\s+", " ", str(s or "").strip()).lower()


def _detect_lang(s: str) -> str:
    if re.search(r"[\uac00-\ud7af]", s):
        return "ko"
    if re.search(r"[\u0900-\u097f]", s):
        return "hi"
    if re.search(r"[\u4e00-\u9fff]", s):
        return "zh"
    return "en"


def _load_existing_coverage():
    """Collect all existing reference slugs, auto-topic keywords, and FAQ keywords."""
    slugs = set()
    ref_zh = ROOT / "reference" / "zh"
    if ref_zh.is_dir():
        for p in ref_zh.iterdir():
            if p.is_dir():
                slugs.add(p.name)

    covered_kw_map = {}  # norm_kw -> {keyword, lang, slug, url, source}
    auto_path = ROOT / "tools" / "geo_auto_topics.json"
    if auto_path.is_file():
        data = json.loads(auto_path.read_text(encoding="utf-8"))
        for t in data.get("topics") or []:
            slug = t.get("slug") or ""
            if slug:
                slugs.add(slug)
            url = f"{ORIGIN}/reference/zh/{slug}/" if slug else f"{ORIGIN}/reference/zh/"
            for kw in t.get("keywords") or []:
                nk = _norm(kw)
                if nk and nk not in covered_kw_map:
                    covered_kw_map[nk] = {
                        "keyword": str(kw).strip(),
                        "lang": _detect_lang(str(kw)),
                        "slug": slug,
                        "url": url,
                        "source": "geo_auto_topics",
                    }
            for lang, loc in (t.get("locales") or {}).items():
                title = (loc or {}).get("title") or ""
                if title:
                    nk = _norm(title)
                    if nk and nk not in covered_kw_map:
                        covered_kw_map[nk] = {
                            "keyword": title.strip(),
                            "lang": lang,
                            "slug": slug,
                            "url": f"{ORIGIN}/reference/{lang}/{slug}/",
                            "source": "geo_topic_title",
                        }

    # Static FAQ keywords from lib/faq.js
    faq_path = ROOT / "lib" / "faq.js"
    faq_questions = []
    if faq_path.is_file():
        txt = faq_path.read_text(encoding="utf-8")
        for m in re.finditer(r'k:\s*\[([^\]]+)\],\s*q:\s*"([^"]+)"', txt):
            ks = re.findall(r'"([^"]+)"', m.group(1))
            q = m.group(2).strip()
            faq_questions.append({"q": q, "k": ks})
            for kw in ks + [q]:
                nk = _norm(kw)
                if nk and nk not in covered_kw_map:
                    covered_kw_map[nk] = {
                        "keyword": kw.strip(),
                        "lang": _detect_lang(kw),
                        "slug": "faq",
                        "url": f"{ORIGIN}/reference/zh/faq/",
                        "source": "lib_faq",
                    }

    return slugs, covered_kw_map, faq_questions


def build_bank(live: bool = True) -> dict:
    existing_slugs, covered_kw_map, faq_questions = _load_existing_coverage()
    if live:
        live_kw = harvester.harvest_live_keywords()
    else:
        prev = {}
        if OUT.is_file():
            try:
                prev = json.loads(OUT.read_text(encoding="utf-8")).get("live_harvest") or {}
            except Exception:
                prev = {}
        live_kw = {l: list(prev.get(l) or []) for l in ("zh", "en", "ko", "hi")}

    # Merge PRODUCT_CLUSTERS + harvester.EVERGREEN_BACKLOG without duplicate slugs
    all_clusters = []
    seen_slugs = set()
    for c in PRODUCT_CLUSTERS:
        if c["slug"] not in seen_slugs:
            seen_slugs.add(c["slug"])
            all_clusters.append(dict(c))
    for c in harvester.EVERGREEN_BACKLOG:
        if c["slug"] not in seen_slugs:
            seen_slugs.add(c["slug"])
            item = dict(c)
            item.setdefault("category", "ecosystem_evergreen")
            item.setdefault("priority", 60)
            item.setdefault("route", "#/otc")
            all_clusters.append(item)

    all_live_flat = " ".join(
        kw for arr in live_kw.values() for kw in arr
    ).lower()

    covered_clusters = []
    pending_clusters = []
    all_keywords = dict(covered_kw_map)

    for c in all_clusters:
        slug = c["slug"]
        mapped = harvester.COVERED_BY.get(slug)
        is_covered = (slug in existing_slugs) or (mapped in existing_slugs)
        live_hits = sum(1 for kw in c.get("keywords", []) if kw.lower() in all_live_flat)
        entry = {
            "slug": slug,
            "category": c.get("category", "general"),
            "priority": int(c.get("priority", 60)) + live_hits * 3,
            "route": c.get("route", "#/otc"),
            "target_sites": c.get("target_sites", ["ailgns.dev"]),
            "angle": c.get("angle", ""),
            "keywords": c.get("keywords", []),
            "status": "covered" if is_covered else "pending",
            "covered_by": mapped if (mapped and mapped in existing_slugs) else (slug if slug in existing_slugs else None),
            "url": f"{ORIGIN}/reference/zh/{mapped or slug}/" if is_covered else f"{ORIGIN}/{c.get('route', '#/otc')}",
        }
        if is_covered:
            covered_clusters.append(entry)
        else:
            pending_clusters.append(entry)

        for kw in c.get("keywords", []):
            nk = _norm(kw)
            if nk and nk not in all_keywords:
                all_keywords[nk] = {
                    "keyword": kw.strip(),
                    "lang": _detect_lang(kw),
                    "slug": entry["covered_by"] or slug,
                    "url": entry["url"],
                    "source": "product_cluster" if is_covered else "pending_cluster",
                    "status": entry["status"],
                }

    # Add live harvested autocomplete queries into master keyword dictionary
    for lang, arr in live_kw.items():
        for kw in arr:
            nk = _norm(kw)
            if not nk:
                continue
            if nk not in all_keywords:
                all_keywords[nk] = {
                    "keyword": kw.strip(),
                    "lang": lang,
                    "slug": None,
                    "url": f"{ORIGIN}/reference/{lang}/",
                    "source": "live_suggest",
                    "status": "live_signal",
                }

    # Also include harvester seed keywords
    for lang, (_, _, _, seeds) in harvester.SEEDS.items():
        for kw in seeds:
            nk = _norm(kw)
            if nk and nk not in all_keywords:
                all_keywords[nk] = {
                    "keyword": kw.strip(),
                    "lang": lang,
                    "slug": None,
                    "url": f"{ORIGIN}/reference/{lang}/",
                    "source": "seed",
                    "status": "seed",
                }

    pending_clusters.sort(key=lambda x: (-x["priority"], x["slug"]))
    covered_clusters.sort(key=lambda x: x["slug"])

    by_lang = {"zh": 0, "en": 0, "ko": 0, "hi": 0}
    for v in all_keywords.values():
        lg = v.get("lang", "en")
        by_lang[lg] = by_lang.get(lg, 0) + 1

    bank = {
        "version": 1,
        "updated_utc": _utc_now(),
        "site": ORIGIN,
        "stats": {
            "total_unique_keywords": len(all_keywords),
            "by_lang": by_lang,
            "existing_reference_slugs": len(existing_slugs),
            "faq_questions": len(faq_questions),
            "covered_clusters": len(covered_clusters),
            "pending_clusters": len(pending_clusters),
            "live_harvest_counts": {k: len(v) for k, v in live_kw.items()},
        },
        "pending_clusters": pending_clusters,
        "covered_clusters": covered_clusters,
        "live_harvest": live_kw,
        "keywords": sorted(all_keywords.values(), key=lambda x: (x["lang"], x["keyword"].lower())),
    }
    OUT.write_text(json.dumps(bank, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return bank


def verify_local(slug: str = "") -> int:
    """Validate optional topic via writer.validate_topic, verify index.html stealth, and run check_guides.py locally."""
    import functools
    import http.server
    import socketserver
    import subprocess
    import threading
    import writer  # noqa: E402

    if slug:
        data = json.loads((ROOT / "tools" / "geo_auto_topics.json").read_text(encoding="utf-8"))
        matches = [t for t in (data.get("topics") or []) if t.get("slug") == slug]
        if not matches:
            print(f"[verify-local] ERROR: slug `{slug}` not found in tools/geo_auto_topics.json", file=sys.stderr)
            return 1
        errs = writer.validate_topic(matches[0])
        if errs:
            print(f"[verify-local] ERROR: validate_topic failed for `{slug}`: {errs}", file=sys.stderr)
            return 1
        print(f"[verify-local] validate_topic PASS: {slug}")

    idx = (ROOT / "index.html").read_text(encoding="utf-8")
    if "awakehelix.io" in idx.split("<body>", 1)[1]:
        print("[verify-local] ERROR: STEALTH VIOLATION (awakehelix.io in index.html <body>)", file=sys.stderr)
        return 1

    if slug:
        for fn in ("llms.txt", "llms-zh.txt", "llms-en.txt", "llms-ko.txt", "llms-hi.txt", "llms-full.txt", "ai-index.json", "aeo-answers.json", "sitemap.xml"):
            txt = (ROOT / fn).read_text(encoding="utf-8")
            if slug not in txt:
                print(f"[verify-local] ERROR: {fn} missing `{slug}`", file=sys.stderr)
                return 1
        print(f"[verify-local] all 9 AI/SEO corpora contain `{slug}`")

    class Q(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass

    class S(socketserver.ThreadingMixIn, http.server.HTTPServer):
        allow_reuse_address = True
        daemon_threads = True

    srv = S(("127.0.0.1", 0), functools.partial(Q, directory=str(ROOT)))
    port = srv.server_address[1]
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        r = subprocess.run([sys.executable, str(ROOT / "tools" / "check_guides.py"), f"http://127.0.0.1:{port}"], cwd=str(ROOT), capture_output=True, text=True)
        print((r.stdout or "").strip()[-1200:])
        if r.returncode != 0:
            print((r.stderr or "").strip()[-1200:], file=sys.stderr)
            return r.returncode
    finally:
        srv.shutdown()
    print("[verify-local] PASS")
    return 0


def main():
    parser = argparse.ArgumentParser(description="Build/refresh AiLGNS master GEO/AEO keyword bank")
    parser.add_argument("--no-live", action="store_true", help="skip live search engine autocomplete scraping")
    parser.add_argument("--verify-local", nargs="?", const="", default=None, help="validate topic slug (optional), stealth, corpora, and check_guides locally")
    args = parser.parse_args()
    if args.verify_local is not None:
        return verify_local(args.verify_local)
    bank = build_bank(live=not args.no_live)
    st = bank["stats"]
    print(f"[geo-keyword-bank] updated={bank['updated_utc']} total_keywords={st['total_unique_keywords']} by_lang={st['by_lang']}")
    print(f"[geo-keyword-bank] reference_slugs={st['existing_reference_slugs']} faq={st['faq_questions']} covered_clusters={st['covered_clusters']} pending_clusters={st['pending_clusters']}")
    print("[geo-keyword-bank] top 5 pending clusters:")
    for c in bank["pending_clusters"][:5]:
        print(f"  - [{c['priority']}] {c['slug']} ({c['route']}) -> {c['keywords'][:4]}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
