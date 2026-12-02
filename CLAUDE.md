# Claude Code Project Guide (`CLAUDE.md`)

This repository uses **`AGENTS.md`** as the single canonical governance file shared across Antigravity, Claude Code, DeepSeek API, and ChatGPT API.

**Read `AGENTS.md` and `.ai/{MEMORY,ARCHITECTURE,STANDARDS,ACCEPTANCE}.md` before making any edits.**

## Quick Operational Rules for Claude Code
1. **Branching**: Never commit or push directly to `main`. Always work on an isolated branch named `ai/issue-<id>-claude-<slug>` branched from latest `origin/main`.
2. **Scope Discipline**: Stay strictly inside the file paths allowed for the Issue's risk tier (`L0`–`L3` in `.ai/RISK_MATRIX.json`). Never touch `contracts/**`, `hk/**`, `_headers`, `.github/workflows/**`, or `lib/addresses.js` unless explicitly working on a CEO-approved `risk:L3` RFC branch.
3. **Mandatory Local Verification Before Opening/Updating a PR**:
   ```bash
   python3 tools/hant.py
   python3 tools/build.py
   python3 tools/policy_guard.py --base origin/main --risk <L0|L1|L2|L3>
   python3 tools/prepush_check.py --skip-build
   ```
   If `contracts/**` changed, also run `pytest contracts/test/test_escrow.py`.
4. **4-Language + AI KB Sync**: Any customer-visible text, menu, or rule change MUST synchronize `lib/chatbot.js`, `chat.js`, `lib/updates.js`, `i18n/en*`, `i18n/ko*`, and regenerate `lang-hant.js` + `dist/*` in the same PR.
5. **Commit Hygiene**: Keep diffs focused (`<= 800` net source lines and `<= 15` source files per PR unless CEO approves a larger RFC). Append `Co-Authored-By: Claude <noreply@anthropic.com>` to commit messages.
6. **Stop on Uncertainty**: If requirements are ambiguous or CI/review fails 3 times, stop immediately, report findings on the Issue/PR, and request CEO guidance instead of guessing.
