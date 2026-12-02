#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
AiLGNS 全仓多 AI Agent 策略与安全护栏（tools/policy_guard.py）

读取 .ai/RISK_MATRIX.json，对当前分支相对基准分支（默认 origin/main）的改动做强制门禁校验：
  1. 风险分级路径白名单（L0 / L1 / L2 / L3，高危 Tier-3 路径绝对优先拦截）
  2. 单 PR 改动规模熔断（源文件数与净变更行数上限，防 AI 失控魔改；仅 rfc:approved 可放宽）
  3. 密钥 / 私钥 / API Key / Token 泄漏扫描（扫描全部新增 diff 行）
  4. 面向客户改动的「AI 客服 + 更新日志 + 四语翻译」同步校验（含 EN/KO 汉字残留与 {0} 占位符核对）

用法：
  python3 tools/policy_guard.py --base origin/main --risk L1 [--skip-i18n] [--rfc-approved] [--json]
"""
import argparse
import fnmatch
import json
import os
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MATRIX_PATH = ROOT / ".ai" / "RISK_MATRIX.json"

CJK_RE = re.compile(r"[\u4e00-\u9fff]")
PLACEHOLDER_RE = re.compile(r"\{[0-9]+\}")


def sh(*args):
    return subprocess.run(
        args, cwd=ROOT, capture_output=True, text=True, check=True
    ).stdout


def match_any(path: str, patterns: list) -> bool:
    for pat in patterns:
        if fnmatch.fnmatch(path, pat):
            return True
        if pat.endswith("/*") and path.startswith(pat[:-1]):
            return True
    return False


def classify_path(path: str, m: dict) -> str:
    """Return required minimum risk tier for path: GEN / L3 / L2 / L1 / L0 / UNKNOWN."""
    if match_any(path, m["tier3_protected_paths"]):
        return "L3"
    if match_any(path, m["generated_paths"]):
        return "GEN"
    if match_any(path, m["tier0_paths"]):
        return "L0"
    if match_any(path, m["tier2_paths"]):
        return "L2"
    if match_any(path, m["tier1_paths"]):
        return "L1"
    return "L2"  # Unclassified paths default to conservative L2


TIER_RANK = {"GEN": 0, "L0": 0, "L1": 1, "L2": 2, "L3": 3}


def check_i18n_file(path: str, errs: list):
    """Validate EN/KO JSON files: no leftover CJK in values, exact {N} placeholder parity."""
    full = ROOT / path
    if not full.exists():
        return
    try:
        data = json.loads(full.read_text("utf-8"))
    except Exception as e:
        errs.append(f"{path}: JSON 解析失败（{e}）")
        return
    if not isinstance(data, dict):
        return
    bad_cjk = []
    bad_ph = []
    for k, v in data.items():
        if not isinstance(v, str):
            continue
        if CJK_RE.search(v):
            bad_cjk.append(k[:30])
        k_ph = sorted(PLACEHOLDER_RE.findall(k))
        v_ph = sorted(PLACEHOLDER_RE.findall(v))
        if k_ph != v_ph:
            bad_ph.append(f"{k[:24]} ({k_ph} != {v_ph})")
    if bad_cjk:
        errs.append(f"{path}: 译文残留中文汉字（共 {len(bad_cjk)} 处，例：{bad_cjk[:3]}）")
    if bad_ph:
        errs.append(f"{path}: 译文占位符不匹配（共 {len(bad_ph)} 处，例：{bad_ph[:3]}）")


def scan_diff_secrets(base: str, m: dict, errs: list):
    """Scan all added lines in git diff for hardcoded keys/secrets."""
    diff_txt = sh("git", "-c", "core.quotepath=off", "diff", "--unified=0", f"{base}...HEAD")
    cur_file = ""
    compiled = [(sp["name"], re.compile(sp["regex"])) for sp in m.get("secret_patterns", [])]
    for line in diff_txt.splitlines():
        if line.startswith("+++ b/"):
            cur_file = line[6:]
            continue
        if not line.startswith("+") or line.startswith("+++"):
            continue
        if cur_file in (".ai/RISK_MATRIX.json", "tools/policy_guard.py"):
            continue
        added = line[1:]
        for name, rx in compiled:
            if rx.search(added):
                errs.append(f"{cur_file}: 疑似硬编码敏感凭据（命中规则：{name}），严禁提交密钥/私钥")


def main():
    ap = argparse.ArgumentParser(description="AiLGNS multi-agent policy & security guardrail")
    ap.add_argument("--base", default="origin/main", help="Git base ref (default: origin/main)")
    ap.add_argument("--risk", choices=["L0", "L1", "L2", "L3"], default="L2", help="Issue/PR risk tier")
    ap.add_argument("--skip-i18n", action="store_true", help="Waive customer-facing i18n/KB sync check")
    ap.add_argument("--rfc-approved", action="store_true", help="Allow larger diffs for CEO-approved RFCs")
    ap.add_argument("--json", action="store_true", dest="as_json", help="Emit JSON report")
    args = ap.parse_args()

    matrix = json.loads(MATRIX_PATH.read_text("utf-8"))
    errs = []
    warns = []

    raw_names = sh("git", "-c", "core.quotepath=off", "diff", "--name-status", f"{args.base}...HEAD").splitlines()
    if not raw_names:
        out = {"ok": True, "risk": args.risk, "files": 0, "errors": [], "warnings": []}
        print(json.dumps(out, ensure_ascii=False) if args.as_json else "✅ policy_guard: 无代码改动")
        sys.exit(0)

    changed = []
    for row in raw_names:
        parts = row.split("\t")
        st = parts[0]
        path = parts[-1]
        changed.append((st, path))

    # 1. Path risk tier enforcement
    allowed_rank = TIER_RANK[args.risk]
    source_files = []
    tier3_hits = []
    for st, path in changed:
        req = classify_path(path, matrix)
        if req == "L3":
            tier3_hits.append(path)
        if req != "GEN":
            source_files.append(path)
        if TIER_RANK[req] > allowed_rank:
            errs.append(
                f"{path}: 需要 {req} 权限，但当前 PR 仅授权 {args.risk}（高危路径须由 CEO RFC 审批并标注 risk:{req}）"
            )

    if tier3_hits and args.risk == "L3":
        warns.append(
            f"本次 PR 涉及 {len(tier3_hits)} 个 L3 高危受保护路径（{', '.join(tier3_hits[:5])}），合并与上线必须由 CEO 本人审核执行"
        )

    # 2. Diff blast-radius budget (source files only, excluding generated artifacts)
    lim = matrix["limits"][args.risk]
    numstat = sh("git", "-c", "core.quotepath=off", "diff", "--numstat", f"{args.base}...HEAD").splitlines()
    net_lines = 0
    for row in numstat:
        parts = row.split("\t")
        if len(parts) < 3:
            continue
        add_s, del_s, path = parts[0], parts[1], parts[-1]
        if classify_path(path, matrix) == "GEN":
            continue
        if add_s.isdigit():
            net_lines += int(add_s)
        if del_s.isdigit():
            net_lines += int(del_s)

    if not args.rfc_approved:
        if len(source_files) > lim["max_source_files"]:
            errs.append(
                f"源文件修改数量超限：{len(source_files)} 个（{args.risk} 上限 {lim['max_source_files']} 个；重大重构请先走 RFC 并加 rfc:approved 标签）"
            )
        if net_lines > lim["max_net_lines"]:
            errs.append(
                f"源码改动行数超限：{net_lines} 行（{args.risk} 上限 {lim['max_net_lines']} 行；请拆分小 PR 或走 RFC 审批）"
            )

    # 3. Secret leakage scan
    scan_diff_secrets(args.base, matrix, errs)

    # 4. EN/KO translation file hygiene
    changed_paths = {p for _, p in changed}
    for st, path in changed:
        if st.startswith("D"):
            continue
        if path.startswith(("i18n/en/", "i18n/ko/")) or path in ("i18n/en-frags.json", "i18n/ko-frags.json"):
            check_i18n_file(path, errs)

    # 5. Customer-facing AI KB + Changelog + 4-lang sync check
    if not args.skip_i18n:
        customer_touched = [
            p for _, p in changed
            if match_any(p, matrix["customer_facing_sync_triggers"])
            and not match_any(p, matrix["customer_facing_sync_exempt"])
            and "/" not in p  # root frontend pages
        ]
        if customer_touched:
            has_updates = "lib/updates.js" in changed_paths
            has_kb = "lib/chatbot.js" in changed_paths or "chat.js" in changed_paths
            has_en = any(p.startswith("i18n/en") for p in changed_paths)
            has_ko = any(p.startswith("i18n/ko") for p in changed_paths)
            missing = []
            if not has_updates:
                missing.append("lib/updates.js（更新日志）")
            if not has_kb:
                missing.append("lib/chatbot.js 或 chat.js（AI 客服知识库）")
            if not has_en:
                missing.append("i18n/en*（英文翻译）")
            if not has_ko:
                missing.append("i18n/ko*（韩文翻译）")
            if missing:
                errs.append(
                    f"改动了面向客户页面（{', '.join(customer_touched[:4])}），但缺少强制同步项：{', '.join(missing)}（纯内部/样式微调可加 skip:i18n-sync 标签并经独立 Reviewer 核准）"
                )

    result = {
        "ok": len(errs) == 0,
        "risk": args.risk,
        "source_files": len(source_files),
        "net_lines": net_lines,
        "tier3_hits": tier3_hits,
        "errors": errs,
        "warnings": warns,
    }

    if args.as_json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        for w in warns:
            print(f"⚠️  {w}")
        if errs:
            print("❌ policy_guard 未通过（禁止合并）：")
            for e in errs:
                print(f"  - {e}")
        else:
            print(
                f"✅ policy_guard 通过：risk={args.risk}，源文件 {len(source_files)} 个，源码改动 {net_lines} 行，0 违规 / 0 密钥泄漏"
            )

    sys.exit(0 if not errs else 1)


if __name__ == "__main__":
    main()
