#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把 tools/geo_audit.py 的 JSON 报告转成 GitHub Actions 摘要（Markdown）。"""
import json
import sys


def main():
    path = sys.argv[1] if len(sys.argv) > 1 else ""
    try:
        data = json.load(open(path, encoding="utf-8"))
    except Exception as exc:
        print("审计报告读取失败：`%s`" % exc)
        return 0
    checks = data.get("checks") or []
    warnings = data.get("warnings") or []
    score = data.get("score") or {}
    passed = score.get("passed")
    total = score.get("total") or len(checks)
    if passed is None:
        passed = sum(1 for c in checks if c.get("ok"))
    print("线上审计：**%s**，分数 `%d/%d`，%d 条提醒。" % (
        "通过" if data.get("ok") else "失败", passed, total, len(warnings),
    ))
    bad = [c for c in checks if not c.get("ok")]
    for row in bad[:8]:
        print("- ❌ `%s` %s" % (row.get("name"), row.get("detail", "")))
    for row in warnings[:8]:
        print("- ⚠️ `%s` %s" % (row.get("name"), row.get("detail", "")))
    if len(bad) > 8:
        print("- … 另有 %d 项失败，见 Actions artifact。" % (len(bad) - 8))
    return 0


if __name__ == "__main__":
    sys.exit(main())
