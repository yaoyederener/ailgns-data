#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Hourly GEO commit filter: restore files whose *stable* content matches HEAD.

Telemetry timestamps / block height rewrite many generated files every hour.
Sitemap lastmod already uses build_guides._stable_digest; this script applies the
same digest to the autopilot commit set so IndexNow only fires when answers,
keywords, guides or meaningful telemetry numbers actually change.
"""
from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))

from build_guides import _stable_digest  # noqa: E402

DEFAULT_PATHS = [
    "llms.txt", "llms-zh.txt", "llms-en.txt", "llms-ko.txt", "llms-hi.txt", "llms-full.txt",
    ".well-known/llms.txt", "ai-index.json", "aeo-answers.json", "keywords.json",
    "schema-graph.jsonld", "sitemap.xml", "feed.xml", "ai.txt",
    "tools/geo_lastmod.json", "tools/geo_live_stats.json",
    "tools/geo_iterate_state.json", "tools/geo_auto_topics.json",
]


def git_show(path: str) -> bytes | None:
    try:
        out = subprocess.run(
            ["git", "show", "HEAD:" + path],
            cwd=str(ROOT), capture_output=True, timeout=30,
        )
        if out.returncode != 0:
            return None
        return out.stdout
    except Exception:
        return None


def list_reference_pages():
    ref = ROOT / "reference"
    if not ref.is_dir():
        return []
    return sorted(
        str(p.relative_to(ROOT)).replace("\\", "/")
        for p in ref.rglob("index.html")
    )


def restore_unchanged(paths):
    restored, kept = [], []
    for rel in paths:
        path = ROOT / rel
        if not path.is_file():
            continue
        head = git_show(rel)
        if head is None:
            kept.append(rel)
            continue
        if _stable_digest(path.read_bytes()) == _stable_digest(head):
            subprocess.run(
                ["git", "checkout", "HEAD", "--", rel],
                cwd=str(ROOT), check=False, capture_output=True,
            )
            restored.append(rel)
        else:
            kept.append(rel)
    return restored, kept


def main():
    parser = argparse.ArgumentParser(description="Restore GEO files unchanged by stable digest")
    parser.add_argument("--restore-unchanged", action="store_true", required=True)
    parser.add_argument("--include-reference", action="store_true",
                        help="also filter reference/**/index.html and play/sitemap.xml")
    args = parser.parse_args()

    paths = list(DEFAULT_PATHS)
    if args.include_reference:
        paths.extend(list_reference_pages())
        for extra in ("play/sitemap.xml", "play/catalog.json"):
            if (ROOT / extra).is_file():
                paths.append(extra)

    restored, kept = restore_unchanged(paths)
    print("[geo-churn] restored %d unchanged (stable digest); keep %d changed"
          % (len(restored), len(kept)))
    if kept:
        for rel in kept[:30]:
            print("  keep " + rel)
        if len(kept) > 30:
            print("  ... %d more" % (len(kept) - 30))
    return 0


if __name__ == "__main__":
    sys.exit(main())
