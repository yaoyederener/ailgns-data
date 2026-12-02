#!/usr/bin/env bash
# Create/update all standard AiLGNS multi-AI governance labels on GitHub.
# Run once by CEO after `gh auth login`:
#   bash .ai/orchestrator/setup_labels.sh yaoyederener/ailgns-data
set -euo pipefail

REPO="${1:-yaoyederener/ailgns-data}"

create_label() {
  local name="$1" color="$2" desc="$3"
  gh label create "$name" --repo "$REPO" --color "$color" --description "$desc" --force
}

# CEO Approval Gates
create_label "ceo:approved"      "0E8A16" "CEO 已批准：允许 AI 团队接单执行"
create_label "rfc:approved"      "1D76DB" "CEO 已批准重大架构/大改动 RFC"
create_label "needs:ceo-decision" "D93F0B" "暂停执行：需 CEO 拍板确认"

# Risk Tiers
create_label "risk:L0" "C2E0C6" "极低风险：文档 / 四语 / SEO / 娱乐小游戏"
create_label "risk:L1" "FEF2C0" "常规前端：UI / 样式 / 引导页 / 前端 Bug"
create_label "risk:L2" "FBCA04" "核心业务：API / KV / 核心前端交互"
create_label "risk:L3" "B60205" "极高危：合约 / 资金 / 香港机 / 安全头（仅草案，CEO 执行）"

# Task State Machine
create_label "status:proposed"      "EDEDED" "待 CEO 审阅立项"
create_label "status:queued"        "BFDADC" "已批准，等待调度槽位"
create_label "status:in-progress"   "5319E7" "AI 沙箱开发中（已加租约锁）"
create_label "status:in-review"     "0052CC" "CI 与跨家族独立审核中"
create_label "status:preview-ready" "0E8A16" "门禁全绿，附预览站待 CEO 合并"
create_label "status:blocked"       "E99695" "重试满 3 次或超时阻塞，需人工介入"
create_label "status:budget-halted" "D93F0B" "触发单任务或当日预算熔断"
create_label "status:done"          "0E8A16" "已合并并完成线上验证"

# Agent Routing
create_label "agent:auto"        "C5DEF5" "由 n8n 按任务特征自动路由"
create_label "agent:claude"      "7057FF" "主开发：Claude Code（核心逻辑/后端/单测）"
create_label "agent:antigravity" "1D76DB" "主开发：Antigravity（UI/视觉/真机 E2E/架构）"
create_label "agent:deepseek"    "008672" "主开发：DeepSeek API（四语/SEO/初筛）"

# Priority & Waivers
create_label "priority:P0"   "B60205" "最高优：线上故障 / 紧急止损"
create_label "priority:P1"   "D93F0B" "高优先级：主线重点任务"
create_label "priority:P2"   "FBCA04" "常规优先级"
create_label "skip:i18n-sync" "D4C5F9" "纯样式/内部重构豁免四语与客服同步（须 Reviewer 核准）"

echo "✅ 全部标准标签已同步至 $REPO"
