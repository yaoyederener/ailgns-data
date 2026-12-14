#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Agent 4 · Blind Fact-Check & Anti-Slop Quality Gate
Mandatory gate before ANY commit or publish across all 3 sites:
  1. Strict type & schema checks + normalized slug exact match against task['slug']
  2. 4-language purity check (zero Chinese chars in en/ko/hi)
  3. Cross-site anti-PBN n-gram similarity check (< 0.25 max Jaccard vs all existing docs on all 3 sites; fails closed if corpus missing/unreadable)
  4. On-chain fact guardrails (Chain ID 6714, Gas DAI, zero browser.anubispace.org frontend links, no seed/key asks)
  5. Minimum depth & AEO structure (>=3 sections, >=3 FAQs, >=40 char direct-answer summary)
  6. Option A exact raw-path allowlist on ailgns-data (no lstrip normalization; rejects '..', '/', '\\', leading '.')
"""
import json
import re
import urllib.parse
from pathlib import Path, PurePosixPath
from typing import Any, Dict, List, Set, Tuple

from config import AILGNS_ALLOWED_PREFIXES, REPO_AILGNS, REPO_PULSE, REPO_WIKI

CJK_RE = re.compile(r"[\u4e00-\u9fff]")
FORBIDDEN_PATTERNS = [
    (re.compile(r"browser\.anubispace\.org", re.I), "Forbidden external explorer link browser.anubispace.org (must use https://ailgns.dev/#/scan)"),
    (re.compile(r"输入助记词|提供私钥|enter your seed phrase|share private key", re.I), "Dangerous seed/private-key prompt detected"),
    (re.compile(r"保本高收益|稳赚不赔|guaranteed\s+100%\s+profit", re.I), "Unsubstantiated profit guarantee detected"),
    (re.compile(r"chain\s*id\s*[:=]?\s*(?!6714\b)\d{2,6}\s*(?:for\s+anubis|anubis)", re.I), "Wrong Anubis Chain ID (must be 6714)"),
]


def _extract_strings(obj: Any, max_nodes: int = 20000) -> Tuple[str, bool]:
    """Iterative string collector over both keys and values with fail-closed node cap."""
    out: List[str] = []
    stack: List[Any] = [obj]
    visited = 0
    while stack:
        if visited >= max_nodes:
            return " ".join(out), True
        cur = stack.pop()
        visited += 1
        if isinstance(cur, str):
            out.append(cur)
        elif isinstance(cur, (list, tuple)):
            stack.extend(reversed(cur))
        elif isinstance(cur, dict):
            for k, v in reversed(list(cur.items())):
                stack.append(v)
                stack.append(k)
    return " ".join(out), False


def _ngrams(text: str, n: int = 3) -> Set[str]:
    clean = re.sub(r"\s+", " ", text.lower()).strip()
    if len(clean) < n:
        return {clean} if clean else set()
    return {clean[i : i + n] for i in range(len(clean) - n + 1)}


def _load_all_existing_texts(exclude_site: str = "", exclude_slug: str = "") -> Tuple[List[Tuple[str, str]], List[str]]:
    docs: List[Tuple[str, str]] = []
    errors: List[str] = []

    sources = [
        ("ailgns", REPO_AILGNS / "tools" / "geo_auto_topics.json", "topics"),
        ("anubispulse", REPO_PULSE / "data" / "articles.json", "articles"),
        ("lgnswiki", REPO_WIKI / "data" / "wiki_entries.json", "entries"),
    ]
    for sid, path, key in sources:
        if not path.exists():
            errors.append(f"Missing corpus file for fail-closed similarity check: {path}")
            continue
        try:
            raw = json.loads(path.read_text(encoding="utf-8"))
            items = raw.get(key) if isinstance(raw, dict) else None
            if not isinstance(items, list):
                errors.append(f"Malformed corpus {path.name}: key `{key}` is not a list")
                continue
            for it in items:
                if not isinstance(it, dict):
                    continue
                sl = str(it.get("slug") or "")
                if exclude_slug and sid == exclude_site and sl == exclude_slug:
                    continue
                if sid == "ailgns":
                    zh = it.get("zh") if isinstance(it.get("zh"), dict) else {}
                    en = it.get("en") if isinstance(it.get("en"), dict) else {}
                    txt = f"{zh.get('title','')} {zh.get('desc','')} {en.get('title','')} {en.get('desc','')}"
                else:
                    locs = it.get("locales") if isinstance(it.get("locales"), dict) else {}
                    zh = locs.get("zh") if isinstance(locs.get("zh"), dict) else {}
                    en = locs.get("en") if isinstance(locs.get("en"), dict) else {}
                    txt = f"{zh.get('title','')} {zh.get('summary','')} {en.get('title','')} {en.get('summary','')}"
                docs.append((f"{sid}:{sl}", txt))
        except Exception as e:
            errors.append(f"Failed to read corpus {path.name}: {e}")
    return docs, errors


def audit_content(site_id: str, content: Any, expected_slug: str = "", is_rewrite: bool = False) -> Dict[str, Any]:
    """Run deterministic multi-axis quality gate before allowing publish."""
    issues: List[str] = []
    score = 100
    if not isinstance(content, dict):
        return {"passed": False, "score": 0, "similarityMax": 1.0, "mostSimilar": "", "issues": ["Content payload is not a JSON object"]}

    raw_slug = content.get("slug")
    if not isinstance(raw_slug, str) or raw_slug != raw_slug.strip() or not re.match(r"^[a-z0-9][a-z0-9\-]{3,70}$", raw_slug):
        issues.append(f"Invalid or non-normalized ASCII slug: {raw_slug!r}")
        score -= 30
        slug = ""
    else:
        slug = raw_slug
    if expected_slug and slug != expected_slug:
        issues.append(f"Content slug {slug!r} does not match routed task slug {expected_slug!r}")
        score -= 30

    if site_id == "ailgns":
        locales = {l: content.get(l) for l in ("zh", "en", "ko", "hi")}
    else:
        raw_loc = content.get("locales")
        raw_loc = raw_loc if isinstance(raw_loc, dict) else {}
        locales = {l: raw_loc.get(l) for l in ("zh", "en", "ko", "hi")}

    for lang in ("zh", "en", "ko", "hi"):
        blk = locales.get(lang)
        if not isinstance(blk, dict):
            issues.append(f"Missing or non-object locale block `{lang}`")
            score -= 25
            continue
        title = str(blk.get("title", "")).strip()
        summary = str(blk.get("summary") or blk.get("desc") or "").strip()
        secs = blk.get("sections") or []
        faqs = blk.get("faq") or []
        if len(title) < 8:
            issues.append(f"[{lang}] Title too short")
            score -= 10
        if len(summary) < 40:
            issues.append(f"[{lang}] AEO direct-answer summary too short (<40 chars)")
            score -= 10
        if not isinstance(secs, list) or len(secs) < 3:
            issues.append(f"[{lang}] Fewer than 3 structured sections")
            score -= 12
        if not isinstance(faqs, list) or len(faqs) < 3:
            issues.append(f"[{lang}] Fewer than 3 FAQ items")
            score -= 10
        if lang in ("en", "ko", "hi"):
            txt, trunc_l = _extract_strings(blk)
            if trunc_l:
                issues.append(f"[{lang}] Locale payload exceeded max audit node limit (fail-closed)")
                score -= 30
            cjk = CJK_RE.findall(txt)
            if len(cjk) > 0:
                issues.append(f"[{lang}] CJK leak detected ({len(cjk)} Chinese chars: {''.join(cjk[:8])})")
                score -= 20

    if site_id == "lgnswiki":
        ib = content.get("infobox")
        if not isinstance(ib, list) or len(ib) < 4:
            issues.append("lgnswiki entry missing >=4 Quick-Facts infobox rows")
            score -= 12
    elif site_id == "anubispulse":
        u_raw = str(content.get("target_ailgns_url", "")).strip()
        try:
            u = urllib.parse.urlparse(u_raw)
            port_ok = u.port in (None, 443)
        except ValueError:
            u = None
            port_ok = False
        if not u or u.scheme != "https" or u.hostname != "ailgns.dev" or not port_ok or u.username is not None or u.password is not None:
            issues.append("anubispulse article target_ailgns_url must be strict https://ailgns.dev origin")
            score -= 12

    full_text, trunc_all = _extract_strings(content)
    if trunc_all:
        issues.append("Content payload exceeded max audit node limit (fail-closed)")
        score -= 30
    for pat, msg in FORBIDDEN_PATTERNS:
        if pat.search(full_text):
            issues.append(msg)
            score -= 30

    zh_b = locales.get("zh") if isinstance(locales.get("zh"), dict) else {}
    en_b = locales.get("en") if isinstance(locales.get("en"), dict) else {}
    cand_sig = f"{zh_b.get('title','')} {zh_b.get('summary') or zh_b.get('desc') or ''} {en_b.get('title','')} {en_b.get('summary') or en_b.get('desc') or ''}"
    cand_ng = _ngrams(cand_sig, 3)

    existing_docs, corpus_errs = _load_all_existing_texts(
        exclude_site=site_id if is_rewrite else "",
        exclude_slug=slug if is_rewrite else "",
    )
    if corpus_errs:
        issues.extend(corpus_errs)
        score -= 25

    max_sim = 0.0
    most_similar_doc = ""
    for doc_id, doc_txt in existing_docs:
        ng = _ngrams(doc_txt, 3)
        if not ng or not cand_ng:
            continue
        sim = len(cand_ng & ng) / max(1, len(cand_ng | ng))
        if sim > max_sim:
            max_sim = sim
            most_similar_doc = doc_id
    if max_sim >= 0.25:
        issues.append(f"Cross-site/duplicate similarity too high ({max_sim:.2f} vs {most_similar_doc}); must be < 0.25")
        score -= 25

    score = max(0, min(100, score))
    passed = (len(issues) == 0 and score >= 85)
    return {
        "passed": passed,
        "score": score,
        "similarityMax": round(max_sim, 3),
        "mostSimilar": most_similar_doc,
        "issues": issues,
    }


def _path_matches_allowlist(rel_path: str) -> bool:
    if not isinstance(rel_path, str):
        return False
    fp = rel_path
    if not fp or fp != fp.strip() or "\x00" in fp or "\\" in fp or fp.startswith("/") or fp.startswith("./"):
        return False
    raw_parts = fp.split("/")
    if any(pt in ("", ".", "..") for pt in raw_parts):
        return False
    parts = PurePosixPath(fp).parts
    if not parts or any(pt in ("", ".", "..") for pt in parts):
        return False
    # Exact allowlisted single files (includes .well-known/llms.txt)
    for p in AILGNS_ALLOWED_PREFIXES:
        if not p.endswith("/") and fp == p:
            return True
    # For directory prefixes, reject ANY hidden/dotfile segment (e.g. reference/.env, tools/.git/config)
    if any(pt.startswith(".") or pt != pt.strip() for pt in raw_parts):
        return False
    for p in AILGNS_ALLOWED_PREFIXES:
        if p.endswith("/") and fp.startswith(p):
            return True
    return False


def verify_ailgns_option_a_diff(changed_files: List[str]) -> Tuple[bool, List[str]]:
    """Hard Option A lock with exact raw-path & directory-boundary checks; rejects whitespace, '..', and any non-SEO/GEO path."""
    violations = []
    for f in changed_files:
        if not isinstance(f, str) or not f:
            violations.append(repr(f))
            continue
        if not _path_matches_allowlist(f):
            violations.append(f)
    return len(violations) == 0, violations
