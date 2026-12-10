#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Hourly GEO commit filter: restore files whose *stable* content matches HEAD.

Telemetry timestamps / block height rewrite many generated files every hour.
Sitemap lastmod already uses build_guides._stable_digest; this script applies the
same digest to the autopilot commit set so IndexNow only fires when answers,
keywords or guides actually change.

When comparing working tree vs HEAD, both the current and HEAD geo_live_stats
snapshots are stripped — otherwise only the new counters disappear and the old
block height in HEAD still makes digests differ every hour.
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))

from build_guides import _stable_digest, _telemetry_volatile_tokens  # noqa: E402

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


def load_stats(raw: bytes | None):
    if not raw:
        return {}
    try:
        doc = json.loads(raw.decode("utf-8"))
        return doc if isinstance(doc, dict) else {}
    except Exception:
        return {}


def list_reference_pages():
    ref = ROOT / "reference"
    if not ref.is_dir():
        return []
    return sorted(
        str(p.relative_to(ROOT)).replace("\\", "/")
        for p in ref.rglob("index.html")
    )


def stats_numbers_equal(a: dict, b: dict) -> bool:
    """True when live counters match (ignore refreshed timestamps)."""
    keys = ("anubis_block", "otc_saved_dai", "otc_volume_dai", "otc_trades", "active_arcade_games")
    for key in keys:
        if a.get(key) != b.get(key):
            return False
    return True


def restore_unchanged(paths):
    current_stats = load_stats((ROOT / "tools" / "geo_live_stats.json").read_bytes()
                               if (ROOT / "tools" / "geo_live_stats.json").is_file() else None)
    head_stats = load_stats(git_show("tools/geo_live_stats.json"))
    both = [current_stats, head_stats]
    restored, kept = [], []

    for rel in paths:
        path = ROOT / rel
        if not path.is_file():
            continue
        head = git_show(rel)
        if head is None:
            kept.append(rel)
            continue

        # geo_live_stats.json: keep when counters moved; restore timestamp-only refreshes.
        if rel == "tools/geo_live_stats.json":
            cur = load_stats(path.read_bytes())
            old = load_stats(head)
            if stats_numbers_equal(cur, old):
                subprocess.run(
                    ["git", "checkout", "HEAD", "--", rel],
                    cwd=str(ROOT), check=False, capture_output=True,
                )
                restored.append(rel)
            else:
                kept.append(rel)
            continue

        if _stable_digest(path.read_bytes(), extra_stats=both) == _stable_digest(head, extra_stats=both):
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
    # Sanity: both snapshots contribute volatile tokens when present.
    tokens = _telemetry_volatile_tokens(
        load_stats((ROOT / "tools" / "geo_live_stats.json").read_bytes()
                   if (ROOT / "tools" / "geo_live_stats.json").is_file() else None),
        load_stats(git_show("tools/geo_live_stats.json")),
    )
    print("[geo-churn] stripping %d telemetry tokens from digests" % len(set(tokens)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
