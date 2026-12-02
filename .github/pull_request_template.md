## 关联任务与风险分级
- **关联 Issue**：Fixes #
- **执行 Agent**：`Antigravity` / `Claude Code` / `DeepSeek API`
- **风险分级**：`risk:L0` / `risk:L1` / `risk:L2` / `risk:L3`
- **Cloudflare 预览网址**：`https://<branch>.ailgns-data.pages.dev/`

## 改动摘要（给 CEO 30 秒看懂的大白话）
- 做了什么：
- 为什么改：
- 影响范围（是否影响资金 / 钱包 / 合约 / 香港节点）：

## 自动化自检与门禁清单
- [ ] 已运行 `python3 tools/hant.py && python3 tools/build.py`（21 个 dist 版本章一致，0 报错）
- [ ] 已通过 `python3 tools/policy_guard.py`（路径白名单、diff 上限、无密钥泄露）
- [ ] 已通过双端真浏览器自检（桌面 1280×900 + 手机 390×844，0 JS/CSP 报错）
- [ ] 若改动面向客户文案/功能：已同步 `lib/chatbot.js`、`chat.js`、`lib/updates.js` 及四语（`zh / hant / en / ko`）
- [ ] 若改动合约：已通过 `pytest contracts/test/test_escrow.py`（仅草案，未私自部署）

## 跨家族独立审核（Author != Reviewer）
- **独立 Reviewer 模型**：`ChatGPT API` / `Claude` / `Gemini`
- **审核结论**：`待审核` / `APPROVE` / `REQUEST_CHANGES`
- **本单消耗统计**：Token / USD 费用（由 LiteLLM 自动回填）

## 安全声明
- [ ] 确认本次提交不包含任何私钥、助记词、API Key、口令或生产环境凭据
- [ ] 确认已等待 CEO（`@yaoyederener`）审查批准后再合并至 `main`
