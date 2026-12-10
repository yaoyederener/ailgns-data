#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
🛰 AiLGNS GEO / AEO 自动审计（tools/geo_audit.py）

本地检查（每次构建后跑）：
  robots.txt 是否放行主流 AI 爬虫；llms*.txt / ai-index.json / aeo-answers.json /
  schema-graph.jsonld 是否存在且可解析；sitemap 是否有 hreflang 与 lastmod；
  feed.xml / ai.txt 是否可用；176 张静态参考页是否都有合法 JSON-LD。

线上检查（--live）：
  从真实网络用 GPTBot / PerplexityBot / ClaudeBot / DeepSeekBot / Bytespider /
  GrokBot / MistralAI / Qwen / Baiduspider 等 UA 抓首页、llms.txt、中文参考页，
  并核对 Link 响应头、robots、JSON、XML 与页面 JSON-LD。

用法：
  python3 tools/geo_audit.py --local
  python3 tools/geo_audit.py --live
  python3 tools/geo_audit.py --wait 600 --live --report /tmp/geo-audit.json

退出码：0 = 全部通过；1 = 有硬失败（线上 404 / 文件缺失 / JSON-LD 缺失等）。
网络抖动只记 warning，不因为一次超时就把整条自动流水线判死。
"""
import argparse
import datetime
import json
import re
import sys
import time
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_BASE = "https://ailgns.dev"
ATOM = "{http://www.w3.org/2005/Atom}"
SM_NS = "{http://www.sitemaps.org/schemas/sitemap/0.9}"
XHTML_NS = "{http://www.w3.org/1999/xhtml}"
AI_AGENTS = [
    "GPTBot", "OAI-SearchBot", "ChatGPT-User", "PerplexityBot", "ClaudeBot",
    "Claude-SearchBot", "Claude-User", "Googlebot", "Google-Extended", "Bytespider", "DeepSeekBot",
    "Baiduspider", "GrokBot", "MistralAI-User", "Qwen", "ERNIE-Bot",
    "HunyuanBot", "GLM", "Kimi-Bot", "YandexBot", "Bingbot", "Amazonbot",
]
# 检查搜索、按需访问与训练爬虫标识在站点上的 HTTP 可达性。
# 模拟的 User-Agent 只是站端探针，不能证明平台已经抓取或收录。
AI_UAS = [
    ("OAI-SearchBot", "OAI-SearchBot/1.0"),
    ("ChatGPT-User", "ChatGPT-User/1.0"),
    ("Claude-SearchBot", "Claude-SearchBot/1.0"),
    ("Claude-User", "Claude-User/1.0"),
    ("Googlebot", "Googlebot/2.1"),
    ("Bingbot", "bingbot/2.0"),
    ("GPTBot", "GPTBot/1.2"),
    ("PerplexityBot", "PerplexityBot/1.0"),
    ("ClaudeBot", "ClaudeBot/1.0"),
    ("Google-Extended", "Google-Extended/1.0"),
    ("Bytespider", "Bytespider/1.0"),
    ("DeepSeekBot", "DeepSeekBot/1.0"),
    ("GrokBot", "GrokBot/1.0"),
    ("MistralAI", "MistralAI-User/1.0"),
    ("Qwen", "Qwen/1.0"),
    ("Baiduspider", "Baiduspider/1.0"),
]


class Audit:
    def __init__(self):
        self.rows = []
        self.warnings = []

    def add(self, name, ok, detail=""):
        self.rows.append({"name": name, "ok": bool(ok), "detail": detail})
        return ok

    def warn(self, name, detail):
        self.warnings.append({"name": name, "detail": detail})

    @property
    def ok(self):
        return all(row["ok"] for row in self.rows)


def _load_json(path):
    try:
        return json.loads(Path(path).read_text(encoding="utf-8"))
    except Exception as exc:
        return {"__error__": str(exc)}


def _read(path):
    try:
        return Path(path).read_text(encoding="utf-8")
    except Exception:
        return ""


def _age_hours(value):
    """Return age in hours for an ISO-8601 UTC timestamp, or None if invalid."""
    try:
        text = str(value or "").strip()
        if text.endswith("Z"):
            text = text[:-1] + "+00:00"
        stamp = datetime.datetime.fromisoformat(text)
        if stamp.tzinfo is None:
            stamp = stamp.replace(tzinfo=datetime.timezone.utc)
        return (datetime.datetime.now(datetime.timezone.utc) - stamp).total_seconds() / 3600.0
    except Exception:
        return None


def _has_allow_all(robots, agent):
    pattern = re.compile(r"(?ims)^User-agent:\s*" + re.escape(agent) + r"\s*$(.*?)(?=^User-agent:|\Z)")
    match = pattern.search(robots)
    if not match:
        return False
    block = match.group(1)
    return bool(re.search(r"(?im)^Allow:\s*/\s*$", block)) and not re.search(r"(?im)^Disallow:\s*/\s*$", block)


def local_audit(audit):
    required = [
        "robots.txt", "llms.txt", "llms-zh.txt", "llms-en.txt", "llms-ko.txt",
        "llms-hi.txt", "llms-full.txt", ".well-known/llms.txt",
        "ai-index.json", "aeo-answers.json", "keywords.json", "schema-graph.jsonld",
        "sitemap.xml", "feed.xml", "ai.txt", "_headers",
    ]
    for name in required:
        path = ROOT / name
        audit.add("file:" + name, path.is_file() and path.stat().st_size > 0,
                  "%d bytes" % path.stat().st_size if path.is_file() else "missing")

    robots = _read(ROOT / "robots.txt")
    missing = [agent for agent in AI_AGENTS if not _has_allow_all(robots, agent)]
    audit.add("robots:AI agents", not missing, "missing=" + ",".join(missing) if missing else "%d agents allowed" % len(AI_AGENTS))
    audit.add("robots:sitemaps", "Sitemap: https://ailgns.dev/sitemap.xml" in robots and "Sitemap: https://ailgns.dev/play/sitemap.xml" in robots,
              "main + play sitemap declared")
    audit.add("robots:content-signal", "Content-Signal:" in robots and "ai-input=yes" in robots,
              "search/ai-input/ai-training allowed")

    llms = _read(ROOT / "llms.txt")
    audit.add("llms:index", llms.startswith("# ") and "llms-full.txt" in llms and "ai.txt" in llms,
              "%d bytes" % len(llms.encode("utf-8")))
    audit.add("llms:zh", len(_read(ROOT / "llms-zh.txt").encode("utf-8")) > 1000, "Chinese corpus present")
    audit.add("llms:en", len(_read(ROOT / "llms-en.txt").encode("utf-8")) > 1000, "English corpus present")
    audit.add("llms:ko", len(_read(ROOT / "llms-ko.txt").encode("utf-8")) > 1000, "Korean corpus present")
    audit.add("llms:hi", len(_read(ROOT / "llms-hi.txt").encode("utf-8")) > 1000, "Hindi corpus present")
    audit.add("llms:well-known", "Canonical: https://ailgns.dev/llms.txt" in _read(ROOT / ".well-known" / "llms.txt"),
              "well-known pointer present")
    audit.add("llms:full", len(_read(ROOT / "llms-full.txt").encode("utf-8")) > 100000, "full corpus present")

    ai = _load_json(ROOT / "ai-index.json")
    audit.add("ai-index:json", "__error__" not in ai, ai.get("__error__", "valid JSON"))
    if "__error__" not in ai:
        guides = ai.get("guides") or []
        discovery = ai.get("ai_discovery") or {}
        audit.add("ai-index:guides", len(guides) >= 150, "%d guides" % len(guides))
        audit.add("ai-index:discovery", bool(discovery.get("llms_txt")) and bool(discovery.get("feed_xml")) and bool(discovery.get("ai_txt")),
                  "%d discovery endpoints" % len(discovery))
        audit.add("ai-index:citation", bool((ai.get("citation_guidance") or {}).get("preferred_name")), "citation guidance present")

    bank = _load_json(ROOT / "aeo-answers.json")
    audit.add("aeo:json", "__error__" not in bank, bank.get("__error__", "valid JSON"))
    if "__error__" not in bank:
        audit.add("aeo:answers", int(bank.get("total_answers") or 0) >= 400, "%s answers" % bank.get("total_answers"))
        groups = bank.get("query_index") or []
        queries = [query for group in groups for query in group["queries"]]
        valid = all(
            {"zh", "en"} <= group["answers"].keys() == group["sources"].keys()
            and all(group["answers"].values())
            for group in groups
        )
        audit.add("aeo:query-coverage", bool(queries) and len(queries) == len(set(queries))
                  and valid and groups == ai.get("query_index"), "%d query aliases" % len(queries))

    keywords = _load_json(ROOT / "keywords.json")
    audit.add("keywords:json", "__error__" not in keywords, keywords.get("__error__", "valid JSON"))
    if "__error__" not in keywords:
        rows = keywords.get("keywords") or []
        total = int((keywords.get("counts") or {}).get("total_keywords") or len(rows))
        answered = sum(1 for row in rows if isinstance(row, dict) and row.get("answers") and row.get("source_urls"))
        audit.add("keywords:coverage", total >= 200 and answered == len(rows),
                  "%d keywords with source-backed answers" % answered)
        audit.add("keywords:discovery",
                  (ai.get("ai_discovery") or {}).get("keywords_json") == "https://ailgns.dev/keywords.json",
                  "ai-index advertises keywords.json")

    schema = _load_json(ROOT / "schema-graph.jsonld")
    graph = schema.get("@graph") if isinstance(schema, dict) else None
    audit.add("schema:graph", isinstance(graph, list) and len(graph) >= 5, "%d nodes" % (len(graph) if isinstance(graph, list) else 0))

    stats = _load_json(ROOT / "tools" / "geo_live_stats.json")
    stamp = stats.get("updated_utc") if isinstance(stats, dict) else None
    age = _age_hours(stamp)
    audit.add("local:telemetry-fresh", age is not None and age <= 36,
              "updated_utc=%s (%.1fh old)" % (stamp, age) if age is not None else "missing/invalid updated_utc")

    # 内容生成链路（服务器上的 geo-factory）是否还在每天新增专题。GitHub Actions 只重建、
    # 不生成新专题，所以必须单独看这张表；超过 10 天没有新专题就说明生成端可能停了。
    auto = _load_json(ROOT / "tools" / "geo_auto_topics.json")
    topics = auto.get("topics") if isinstance(auto, dict) else []
    dates = []
    for topic in topics if isinstance(topics, list) else []:
        if isinstance(topic, dict):
            value = str(topic.get("date") or "").split("T")[0]
            if re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
                dates.append(value)
    latest_topic = max(dates) if dates else ""
    try:
        topic_age = (datetime.date.today() - datetime.date.fromisoformat(latest_topic)).days
    except Exception:
        topic_age = None
    audit.add("local:topic-fresh", topic_age is not None and topic_age <= 10,
              "latest auto topic %s (%s days ago)" % (latest_topic, topic_age) if topic_age is not None else "no dated auto topics")

    try:
        root = ET.parse(str(ROOT / "sitemap.xml")).getroot()
        urls = root.findall(SM_NS + "url")
        locs = [u.findtext(SM_NS + "loc", "") for u in urls]
        lastmods = [u.findtext(SM_NS + "lastmod", "") for u in urls]
        alt_count = sum(len(u.findall(XHTML_NS + "link")) for u in urls)
        has_default = any(link.get("hreflang") == "x-default" for u in urls for link in u.findall(XHTML_NS + "link"))
        audit.add("sitemap:urls", len(urls) >= 150 and len(set(locs)) == len(locs), "%d unique URLs" % len(set(locs)))
        audit.add("sitemap:hreflang", alt_count >= 100 and has_default, "%d alternate links" % alt_count)
        audit.add("sitemap:lastmod", all(re.fullmatch(r"\d{4}-\d{2}-\d{2}", d or "") for d in lastmods),
                  "%d/%d dated" % (sum(bool(d) for d in lastmods), len(lastmods)))
    except Exception as exc:
        audit.add("sitemap:parse", False, str(exc))

    try:
        feed = ET.parse(str(ROOT / "feed.xml")).getroot()
        entries = feed.findall(ATOM + "entry")
        ids = [e.findtext(ATOM + "id", "") for e in entries]
        audit.add("feed:entries", len(entries) >= 10 and len(set(ids)) == len(ids), "%d entries" % len(entries))
    except Exception as exc:
        audit.add("feed:parse", False, str(exc))

    ai_txt = _read(ROOT / "ai.txt")
    audit.add("ai-txt:policy", "AI-Search: allowed" in ai_txt and "LLMs-TXT:" in ai_txt and "Sitemap:" in ai_txt,
              "%d bytes" % len(ai_txt.encode("utf-8")))

    headers = _read(ROOT / "_headers")
    audit.add("headers:link",
              "Link:" in headers and "llms.txt" in headers and "/ai.txt" in headers
              and "llms-en.txt" in headers and "aeo-answers.json" in headers
              and "keywords.json" in headers and "schema-graph.jsonld" in headers,
              "Link header advertises llms(+zh/en/ko/hi)/sitemap/feed/ai-index/aeo/keywords/schema/ai.txt")
    audit.add("headers:cors",
              "/llms.txt" in headers and "/llms-en.txt" in headers and "/.well-known/llms.txt" in headers
              and "/keywords.json" in headers
              and "Access-Control-Allow-Origin: *" in headers,
              "AI files readable by browser agents")

    pages = sorted((ROOT / "reference").rglob("index.html"))
    bad = []
    for page in pages:
        html = _read(page)
        match = re.search(r'<script type="application/ld\+json">(.*?)</script>', html, re.S)
        if not match:
            bad.append(str(page.relative_to(ROOT)) + " (no JSON-LD)")
            continue
        try:
            doc = json.loads(match.group(1).replace("<\\/", "</"))
        except Exception as exc:
            bad.append(str(page.relative_to(ROOT)) + " (bad JSON: %s)" % exc)
            continue
        nodes = doc.get("@graph") or []
        types = {node.get("@type") for node in nodes if isinstance(node, dict)}
        if "WebPage" not in types or "Article" not in types:
            bad.append(str(page.relative_to(ROOT)) + " (missing WebPage/Article)")
    audit.add("pages:jsonld", len(pages) >= 170 and not bad,
              "%d/%d pages valid" % (len(pages) - len(bad), len(pages)) + (("; first bad: " + bad[0]) if bad else ""))


def _fetch(url, ua, timeout=15):
    req = urllib.request.Request(url, headers={
        "User-Agent": ua,
        "Accept": "*/*",
        "Cache-Control": "no-cache",
        "Pragma": "no-cache",
    })
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.status, resp.headers, resp.read()


def _fetch_retry(url, ua, timeout=15, attempts=3):
    last = None
    for i in range(attempts):
        try:
            return _fetch(url, ua, timeout)
        except Exception as exc:
            last = exc
            if i + 1 < attempts:
                time.sleep(1.5 * (i + 1))
    raise last


def _expect(audit, name, base, path, ua, ctype_prefix, min_bytes=1):
    url = base + path
    try:
        status, headers, body = _fetch_retry(url, ua)
    except Exception as exc:
        # 网络抖动（尤其香港中转 + 本地宽带）只记 warning；真正的 404 / 错误 MIME 仍会在下面判失败。
        audit.warn(name, "%s -> %s (network, not a hard failure)" % (path, exc))
        return None
    ctype = (headers.get("content-type") or "").split(";")[0].strip().lower()
    prefixes = ctype_prefix if isinstance(ctype_prefix, tuple) else (ctype_prefix,)
    ok = status == 200 and any(ctype.startswith(prefix) for prefix in prefixes) and len(body) >= min_bytes
    audit.add(name, ok, "%s %s %d bytes" % (path, ctype or "no-content-type", len(body)))
    return body if ok else None


def wait_for_deploy(base, seconds, timeout):
    paths = ("/ai-index.json", "/aeo-answers.json", "/sitemap.xml")
    expected = {}
    try:
        expected = {path: (ROOT / path.lstrip("/")).read_bytes() for path in paths}
    except OSError as exc:
        return False, str(exc)

    deadline = time.monotonic() + seconds
    remaining = set(paths)
    print("[geo-audit] waiting for the published AI index, answer bank and sitemap (max %ss)" % seconds, flush=True)
    while time.monotonic() < deadline:
        remaining = set(paths)
        for path in paths:
            budget = deadline - time.monotonic()
            if budget <= 0:
                break
            try:
                url = base + path + "?geo-audit=" + str(time.time_ns())
                status, _, body = _fetch(url, "AiLGNS-GEO-Audit/1.0", min(timeout, budget))
                if status == 200 and body == expected[path]:
                    remaining.remove(path)
            except (OSError, ValueError):
                continue
        if not remaining:
            return True, "published AI index, answer bank and sitemap match the local build"
        time.sleep(min(10, max(0, deadline - time.monotonic())))
    return False, "deployment could not be confirmed for " + ", ".join(sorted(remaining))


def live_audit(audit, base, timeout=15):
    ua = "AiLGNS-GEO-Audit/1.0 (+https://ailgns.dev/)"
    endpoints = [
        ("/", "text/html", 500),
        ("/robots.txt", "text/plain", 500),
        ("/llms.txt", "text/plain", 1000),
        ("/llms-zh.txt", "text/plain", 1000),
        ("/llms-en.txt", "text/plain", 1000),
        ("/llms-ko.txt", "text/plain", 1000),
        ("/llms-hi.txt", "text/plain", 1000),
        ("/llms-full.txt", "text/plain", 100000),
        ("/.well-known/llms.txt", "text/plain", 100),
        ("/ai-index.json", "application/json", 10000),
        ("/aeo-answers.json", "application/json", 10000),
        ("/schema-graph.jsonld", ("application/ld+json", "application/json"), 1000),
        ("/sitemap.xml", ("application/xml", "text/xml"), 1000),
        ("/feed.xml", ("application/atom+xml", "application/xml", "text/xml"), 1000),
        ("/ai.txt", "text/plain", 300),
        ("/reference/zh/", "text/html", 500),
        ("/reference/en/", "text/html", 500),
        ("/reference/ko/", "text/html", 500),
        ("/reference/hi/", "text/html", 500),
    ]
    bodies = {}
    for path, ctype, min_bytes in endpoints:
        body = _expect(audit, "live:" + path, base, path, ua, ctype, min_bytes)
        if body is not None:
            bodies[path] = body
    audit.add("live:endpoint-coverage", len(bodies) >= len(endpoints) - 2,
              "%d/%d endpoints reachable" % (len(bodies), len(endpoints)))

    if "/ai-index.json" in bodies:
        try:
            doc = json.loads(bodies["/ai-index.json"])
            audit.add("live:ai-index", int(doc.get("page_count") or 0) >= 150 and bool(doc.get("ai_discovery")),
                      "pages=%s" % doc.get("page_count"))
            stamp = (doc.get("live_telemetry") or {}).get("updated_utc")
            age = _age_hours(stamp)
            audit.add("live:freshness", age is not None and age <= 36,
                      "telemetry updated_utc=%s (%.1fh old)" % (stamp, age) if age is not None else "missing/invalid live_telemetry.updated_utc")
        except Exception as exc:
            audit.add("live:ai-index", False, "invalid JSON: %s" % exc)
    if "/sitemap.xml" in bodies:
        try:
            root = ET.fromstring(bodies["/sitemap.xml"])
            alt = sum(len(u.findall(XHTML_NS + "link")) for u in root.findall(SM_NS + "url"))
            audit.add("live:sitemap-hreflang", alt >= 100, "%d alternate links" % alt)
        except Exception as exc:
            audit.add("live:sitemap-hreflang", False, str(exc))
    if "/robots.txt" in bodies:
        robots = bodies["/robots.txt"].decode("utf-8", "replace")
        missing = [agent for agent in AI_AGENTS if not _has_allow_all(robots, agent)]
        audit.add("live:robots", not missing, "missing=" + ",".join(missing) if missing else "all agents allowed")
    if "/" in bodies:
        try:
            status, headers, _ = _fetch_retry(base + "/", ua, timeout=timeout)
            link = headers.get("Link") or ""
            audit.add(
                "live:link-header",
                "llms.txt" in link and "ai.txt" in link and "llms-en.txt" in link,
                link[:220],
            )
        except Exception as exc:
            audit.add("live:link-header", False, str(exc))

    # 香港中转机 GEO 文件应 BYPASS；未刷新白名单时只记 warning，不拖垮日更主循环。
    for path in ("/llms-en.txt", "/llms-ko.txt", "/llms-hi.txt", "/.well-known/llms.txt", "/llms-zh.txt"):
        try:
            status, headers, body = _fetch_retry(base + path, ua, timeout=timeout, attempts=1)
            ctype = (headers.get("content-type") or "").split(";")[0].strip().lower()
            xhk = (headers.get("x-hk-cache") or "").strip().upper()
            if status != 200 or not ctype.startswith("text/plain") or body.lstrip().startswith(b"<!doctype"):
                audit.warn("live:hk-geo:" + path, "not plain text (status=%s ctype=%s)" % (status, ctype or "?"))
            elif xhk and xhk != "BYPASS":
                audit.warn("live:hk-geo:" + path, "x-hk-cache=%s (expected BYPASS; run `bash hk/ailgns-dev.sh snippets` on HK)" % xhk)
            elif xhk == "BYPASS":
                audit.add("live:hk-geo:" + path, True, "BYPASS")
            else:
                audit.add("live:hk-geo:" + path, True, "plain text (no x-hk-cache header)")
        except Exception as exc:
            audit.warn("live:hk-geo:" + path, str(exc))

    # 真实 AI 爬虫 UA 探针：每个 UA 抓首页、llms.txt、中文参考页。
    for label, agent_ua in AI_UAS:
        failures = []
        for path in ("/", "/llms.txt", "/reference/zh/aeo-direct-answers/"):
            try:
                status, _, body = _fetch_retry(base + path, agent_ua, timeout=timeout, attempts=1)
                if status != 200:
                    failures.append("%s HTTP %s" % (path, status))
                elif path.startswith("/reference/") and b"application/ld+json" not in body:
                    failures.append("%s missing JSON-LD" % path)
                elif len(body) < 200:
                    failures.append("%s too small" % path)
            except Exception as exc:
                failures.append("%s %s" % (path, exc))
        if failures:
            audit.warn("ai-ua:" + label, "; ".join(failures))
        else:
            audit.add("ai-ua:" + label, True, "homepage + llms.txt + zh direct answers accessible")


def main():
    parser = argparse.ArgumentParser(description="AiLGNS GEO/AEO audit")
    parser.add_argument("--local", action="store_true", help="only audit the local build (default)")
    parser.add_argument("--live", action="store_true", help="also audit the deployed site")
    parser.add_argument("--wait", type=int, default=0, metavar="SECONDS", help="wait for deployment freshness before live audit")
    parser.add_argument("--base", default=DEFAULT_BASE, help="site origin")
    parser.add_argument("--timeout", type=int, default=15, help="per-request timeout seconds")
    parser.add_argument("--report", help="write a JSON report to this path")
    args = parser.parse_args()
    base = args.base.rstrip("/")

    audit = Audit()
    local_audit(audit)
    if args.wait:
        ok, detail = wait_for_deploy(base, args.wait, args.timeout)
        audit.add("live:deployment", ok, detail)
    if args.live or args.wait:
        live_audit(audit, base, args.timeout)

    for row in audit.rows:
        print(("PASS " if row["ok"] else "FAIL ") + row["name"] + ": " + row["detail"])
    for warning in audit.warnings:
        print("WARN " + warning["name"] + ": " + warning["detail"])
    print("RESULT: %s (%d checks, %d warnings)" % ("PASS" if audit.ok else "FAIL", len(audit.rows), len(audit.warnings)))

    passed = sum(1 for row in audit.rows if row["ok"])
    report = {
        "ok": audit.ok,
        "base": base,
        "checked_at": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "score": {"passed": passed, "total": len(audit.rows), "warnings": len(audit.warnings)},
        "checks": audit.rows,
        "warnings": audit.warnings,
    }
    if args.report:
        Path(args.report).write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return 0 if audit.ok else 1


if __name__ == "__main__":
    sys.exit(main())
