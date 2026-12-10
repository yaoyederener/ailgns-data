#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
📡 AiLGNS 自动收录推送（tools/geo_push.py）

只做三件事，不碰页面、不碰钱包：
  1. IndexNow（Bing / Yandex / Seznam / Naver 等参与引擎）——默认开启；
  2. 百度搜索资源平台「普通收录」主动推送——配置 BAIDU_PUSH_TOKEN 后自动开启；
  3. 可选 webhook（GEO_PUSH_WEBHOOK）——把同一批 URL 交给 n8n / 自建分发器。

URL 来源：
  --sitemap        读本地 sitemap.xml（默认）
  --from-git       读 HEAD^..HEAD 改动过的页面，只推真正变了的 URL
  --urls ...       手动指定

用法：
  python3 tools/geo_push.py --sitemap --dry-run
  python3 tools/geo_push.py --from-git
  BAIDU_PUSH_TOKEN=xxx python3 tools/geo_push.py --sitemap
"""
import argparse
import json
import os
import re
import subprocess
import sys
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BASE = "https://ailgns.dev"
SM_NS = "{http://www.sitemaps.org/schemas/sitemap/0.9}"
INDEXNOW_ENDPOINT = "https://api.indexnow.org/indexnow"
BAIDU_ENDPOINT = "https://data.zz.baidu.com/urls"
CORE = [
    "/", "/llms.txt", "/llms-zh.txt", "/llms-en.txt", "/llms-ko.txt", "/llms-hi.txt",
    "/llms-full.txt", "/.well-known/llms.txt", "/ai-index.json",
    "/aeo-answers.json", "/keywords.json", "/schema-graph.jsonld", "/sitemap.xml", "/feed.xml",
    "/ai.txt", "/robots.txt",
]
FILE_TO_URL = {
    "index.html": "/",
    "llms.txt": "/llms.txt",
    "llms-zh.txt": "/llms-zh.txt",
    "llms-en.txt": "/llms-en.txt",
    "llms-ko.txt": "/llms-ko.txt",
    "llms-hi.txt": "/llms-hi.txt",
    "llms-full.txt": "/llms-full.txt",
    ".well-known/llms.txt": "/.well-known/llms.txt",
    "ai-index.json": "/ai-index.json",
    "aeo-answers.json": "/aeo-answers.json",
    "keywords.json": "/keywords.json",
    "schema-graph.jsonld": "/schema-graph.jsonld",
    "sitemap.xml": "/sitemap.xml",
    "feed.xml": "/feed.xml",
    "ai.txt": "/ai.txt",
    "robots.txt": "/robots.txt",
}


def sitemap_urls(path=ROOT / "sitemap.xml"):
    try:
        root = ET.parse(str(path)).getroot()
        return [node.text.strip() for node in root.iter(SM_NS + "loc") if node.text]
    except Exception as exc:
        print("[geo-push] cannot read sitemap: %s" % exc, file=sys.stderr)
        return []


def git_changed_urls():
    try:
        out = subprocess.run(
            ["git", "diff", "--name-only", "HEAD^", "HEAD"],
            cwd=str(ROOT), capture_output=True, text=True, timeout=30,
        )
        if out.returncode != 0:
            return []
        files = [line.strip() for line in out.stdout.splitlines() if line.strip()]
    except Exception:
        return []
    urls = []
    for name in files:
        if name in FILE_TO_URL:
            urls.append(BASE + FILE_TO_URL[name])
            continue
        match = re.match(r"^(reference|play)/(.+)/index\.html$", name)
        if match:
            urls.append(BASE + "/" + match.group(1) + "/" + match.group(2) + "/")
    return urls


def normalise(urls):
    base = BASE.rstrip("/")
    out = []
    seen = set()
    for url in urls:
        url = str(url).strip()
        if not url:
            continue
        if url.startswith("/"):
            url = base + url
        if not url.startswith(base + "/") and url != base:
            continue
        if url in seen:
            continue
        seen.add(url)
        out.append(url)
    return out


def indexnow_credentials():
    key = os.environ.get("INDEXNOW_KEY", "").strip()
    for path in sorted(ROOT.glob("ailgns-indexnow-*.txt")):
        value = path.read_text(encoding="utf-8").strip()
        if value and (not key or key == value):
            return value, BASE + "/" + path.name
    if key:
        return key, BASE + "/" + key + ".txt"
    return "", ""


def post_json(url, payload, timeout=20):
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(url, data=data, method="POST", headers={
        "Content-Type": "application/json; charset=utf-8",
        "User-Agent": "AiLGNS-GEO-Push/1.0 (+https://ailgns.dev/)",
    })
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.status, resp.read().decode("utf-8", errors="replace")[:500]


def push_indexnow(urls, dry_run=False):
    key, key_location = indexnow_credentials()
    if not key:
        print("[geo-push] IndexNow skipped: key file not found", file=sys.stderr)
        return False
    if dry_run:
        print("[geo-push] IndexNow dry-run: %d URLs, keyLocation=%s" % (len(urls), key_location))
        return True
    ok = True
    for start in range(0, len(urls), 10000):
        chunk = urls[start:start + 10000]
        payload = {
            "host": urllib.parse.urlsplit(BASE).hostname,
            "key": key,
            "keyLocation": key_location,
            "urlList": chunk,
        }
        try:
            status, body = post_json(INDEXNOW_ENDPOINT, payload)
            print("[geo-push] IndexNow %d URLs -> HTTP %s %s" % (len(chunk), status, body))
            ok = ok and status in (200, 202)
        except Exception as exc:
            print("[geo-push] IndexNow failed: %s" % exc, file=sys.stderr)
            ok = False
    return ok


def push_baidu(urls, dry_run=False):
    token = os.environ.get("BAIDU_PUSH_TOKEN", "").strip()
    if not token:
        print("[geo-push] Baidu skipped: BAIDU_PUSH_TOKEN not set")
        return None
    if dry_run:
        print("[geo-push] Baidu dry-run: %d URLs" % len(urls))
        return True
    ok = True
    endpoint = BAIDU_ENDPOINT + "?" + urllib.parse.urlencode({"site": BASE, "token": token})
    for start in range(0, len(urls), 10):
        chunk = urls[start:start + 10]
        data = "\n".join(chunk).encode("utf-8")
        req = urllib.request.Request(endpoint, data=data, method="POST", headers={
            "Content-Type": "text/plain",
            "User-Agent": "AiLGNS-GEO-Push/1.0 (+https://ailgns.dev/)",
        })
        try:
            with urllib.request.urlopen(req, timeout=20) as resp:
                body = resp.read().decode("utf-8", errors="replace")[:500]
                print("[geo-push] Baidu %d URLs -> HTTP %s %s" % (len(chunk), resp.status, body))
                ok = ok and resp.status == 200
        except Exception as exc:
            print("[geo-push] Baidu failed: %s" % exc, file=sys.stderr)
            ok = False
    return ok


def push_webhook(urls, dry_run=False):
    endpoint = os.environ.get("GEO_PUSH_WEBHOOK", "").strip()
    if not endpoint:
        return None
    if dry_run:
        print("[geo-push] Webhook dry-run: %d URLs" % len(urls))
        return True
    try:
        status, body = post_json(endpoint, {"site": BASE, "urls": urls}, timeout=30)
        print("[geo-push] Webhook -> HTTP %s %s" % (status, body))
        return 200 <= status < 300
    except Exception as exc:
        print("[geo-push] Webhook failed: %s" % exc, file=sys.stderr)
        return False


def main():
    parser = argparse.ArgumentParser(description="Push changed AiLGNS URLs to IndexNow / Baidu / webhook")
    source = parser.add_mutually_exclusive_group()
    source.add_argument("--sitemap", action="store_true", help="use local sitemap.xml (default)")
    source.add_argument("--from-git", action="store_true", help="only URLs changed between HEAD^ and HEAD")
    source.add_argument("--urls", nargs="*", default=None, help="explicit URL list")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    if args.urls is not None:
        urls = [u if u.startswith("http") else BASE + "/" + u.lstrip("/") for u in args.urls]
    elif args.from_git:
        urls = git_changed_urls()
    else:
        urls = sitemap_urls()

    urls = normalise(urls)
    # Hourly safeguard: only expand to the full CORE knowledge list when a corpus /
    # reference page actually changed. Telemetry-only commits (e.g. ai-index.json
    # live_telemetry) ping just the changed URLs — avoids needless IndexNow churn.
    if args.from_git:
        corpus_suffixes = (
            "/llms.txt", "/llms-zh.txt", "/llms-en.txt", "/llms-ko.txt", "/llms-hi.txt",
            "/llms-full.txt", "/.well-known/llms.txt", "/aeo-answers.json", "/keywords.json",
            "/schema-graph.jsonld", "/sitemap.xml", "/feed.xml", "/ai.txt",
        )
        corpus_changed = any(
            "/reference/" in u or any(u.rstrip("/").endswith(suf.rstrip("/")) for suf in corpus_suffixes)
            for u in urls
        )
        if corpus_changed:
            urls = normalise([BASE + path for path in CORE] + urls)
    if not urls:
        print("[geo-push] no URLs to push", file=sys.stderr)
        return 1
    print("[geo-push] %d URLs" % len(urls))
    if args.dry_run:
        for url in urls[:20]:
            print("  " + url)
        if len(urls) > 20:
            print("  ... %d more" % (len(urls) - 20))

    indexnow_ok = push_indexnow(urls, args.dry_run)
    baidu_ok = push_baidu([u for u in urls if not u.rstrip("/").endswith((".txt", ".json", ".jsonld", ".xml"))] or urls[:10], args.dry_run)
    webhook_ok = push_webhook(urls, args.dry_run)
    # Soft outcome: missing optional channels (Baidu/webhook) never fail the daily loop.
    # Only hard-fail when IndexNow itself is configured but every channel failed.
    if indexnow_ok is False and baidu_ok is False and webhook_ok is False:
        print("[geo-push] all configured push channels failed", file=sys.stderr)
        return 1
    if indexnow_ok is False:
        print("[geo-push] IndexNow failed; continuing (daily loop soft-fail)", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
