#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Agent 2 · Anti-Cannibalization Strategy Router
Assigns each target keyword to EXACTLY ONE best-fit site (ailgns.dev vs anubispulse.com vs lgnswiki.org),
prioritizing Pool B (Rank 4-20 Rewrites) > Pool C (AI Blindspots) > Pool D (High-Demand Uncovered Blue Ocean),
and enforcing strict daily quotas & deduplication against recent published slugs.
"""
import re
from typing import Any, Dict, List, Set


def slugify_kw(kw: str, prefix: str = "") -> str:
    """Create a clean ASCII URL slug from a keyword."""
    ascii_part = re.sub(r"[^a-z0-9]+", "-", kw.lower()).strip("-")
    if len(ascii_part) < 6:
        # Map common Chinese/Korean domain concepts to semantic ASCII slugs
        mapping = [
            ("卖税", "sell-tax"), ("卖出税", "sell-tax"), ("50%", "50pct"), ("避税", "save-tax"),
            ("拼车", "lp-carpool"), ("541", "541"), ("otc", "otc"), ("域名", "domain"),
            ("跨链", "bridge"), ("钱包", "wallet"), ("防骗", "anti-scam"), ("钓鱼", "phishing"),
            ("合约", "contracts"), ("涡轮", "turbine"), ("质押", "staking"), ("算力", "hashrate"),
            ("永续", "perpetual"), ("借贷", "lending"), ("空投", "airdrop"), ("硬分叉", "prelude-upgrade"),
            ("计算器", "calculator"), ("收益", "yield"), ("节点", "rpc"), ("浏览器", "explorer"),
            ("매도세", "kr-sell-tax"), ("아누비스", "kr-anubis"), ("업비트", "kr-upbit"),
            ("메타마스크", "kr-metamask"), ("오리진", "kr-origin"),
        ]
        parts = []
        low = kw.lower()
        for k, v in mapping:
            if k in low and v not in parts:
                parts.append(v)
        if ascii_part:
            parts.insert(0, ascii_part)
        ascii_part = "-".join(parts) or "anubis-lgns-guide"
    slug = re.sub(r"-+", "-", f"{prefix}-{ascii_part}" if prefix else ascii_part).strip("-")
    return slug[:64].rstrip("-")


def domain_to_site_id(domain: str) -> str:
    if "anubispulse" in domain:
        return "anubispulse"
    if "lgnswiki" in domain:
        return "lgnswiki"
    return "ailgns"


def route_tasks(
    keyword_radar: Dict[str, Any],
    existing_slugs_by_site: Dict[str, Set[str]],
    recent_target_kws: Set[str],
    max_tasks: int = 2,
    allowed_sites: Set[str] = None,
) -> List[Dict[str, Any]]:
    """
    Pick up to `max_tasks` high-ROI non-overlapping content tasks across the 3 sites,
    at most 1 task per site per cycle so all 3 sites grow in clean balance with zero cannibalization.
    """
    allowed = allowed_sites or {"ailgns", "anubispulse", "lgnswiki"}
    picked: List[Dict[str, Any]] = []
    used_sites: Set[str] = set()
    used_kws: Set[str] = set(k.lower() for k in recent_target_kws)

    # Priority 1: Pool B (Rank 4-20 Striking Distance Rewrites -> fastest SEO ROI!)
    for item in (keyword_radar.get("poolB") or []):
        if len(picked) >= max_tasks:
            break
        sid = domain_to_site_id(item.get("site", ""))
        kw = str(item.get("kw", "")).strip()
        if sid not in allowed or sid in used_sites or not kw or kw.lower() in used_kws:
            continue
        page = str(item.get("page", "")).strip("/")
        slug = page.split("/")[-1] if page else slugify_kw(kw)
        if slug and slug in (existing_slugs_by_site.get(sid) or set()):
            picked.append({
                "actionType": "rewrite",
                "siteId": sid,
                "domain": item.get("site"),
                "slug": slug,
                "targetKw": kw,
                "lang": item.get("lang", "zh"),
                "priority": "P0_STRIKING_4_20",
                "reason": f"GSC 排名 #{item.get('pos')} · 曝光 {item.get('impressions')} · 冲刺前 3",
            })
            used_sites.add(sid)
            used_kws.add(kw.lower())

    # Priority 2: Pool C (AI Citation Blindspots -> highest GEO ROI!)
    for item in (keyword_radar.get("poolC") or []):
        if len(picked) >= max_tasks:
            break
        sid = domain_to_site_id(item.get("site", ""))
        kw = str(item.get("kw", "")).strip()
        if sid not in allowed or sid in used_sites or not kw or kw.lower() in used_kws:
            continue
        slug = slugify_kw(kw)
        if slug in (existing_slugs_by_site.get(sid) or set()):
            action_type = "rewrite"
        else:
            action_type = "new"
        picked.append({
            "actionType": action_type,
            "siteId": sid,
            "domain": item.get("site"),
            "slug": slug,
            "targetKw": kw,
            "lang": item.get("lang", "zh"),
            "priority": "P0_AI_BLINDSPOT",
            "reason": f"AI 引用盲区（{item.get('citedBy', '未引用')} · {item.get('engines', '')}）",
        })
        used_sites.add(sid)
        used_kws.add(kw.lower())

    # Priority 3: Pool D (High-Demand Uncovered Blue Ocean!)
    for item in (keyword_radar.get("poolD") or []):
        if len(picked) >= max_tasks:
            break
        sid = domain_to_site_id(item.get("assignedSite", item.get("site", "")))
        kw = str(item.get("kw", "")).strip()
        if sid not in allowed or sid in used_sites or not kw or kw.lower() in used_kws:
            continue
        slug = slugify_kw(kw)
        # Ensure slug uniqueness across all 3 sites
        all_slugs = set().union(*existing_slugs_by_site.values()) if existing_slugs_by_site else set()
        if slug in all_slugs:
            slug = f"{slug}-{sid[:3]}"
        if slug in all_slugs:
            continue
        picked.append({
            "actionType": "new",
            "siteId": sid,
            "domain": item.get("assignedSite", item.get("site")),
            "slug": slug,
            "targetKw": kw,
            "lang": item.get("lang", "zh"),
            "priority": "P1_BLUE_OCEAN",
            "reason": f"未覆盖蓝海词（需求分 {item.get('demandScore')} · 预估月曝光 {item.get('estMonthly')}）",
        })
        used_sites.add(sid)
        used_kws.add(kw.lower())

    return picked
