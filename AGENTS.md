# AiLGNS Engineering Governance (`AGENTS.md`)

> **Single Source of Truth for ALL AI Agents** (Antigravity / Gemini, Claude Code, DeepSeek API, ChatGPT API, GitHub Actions bots).
> **Conflict Resolution Rule**: When any task prompt conflicts with these rules, **the more conservative / restrictive rule ALWAYS wins**.

---

## 1. Mandatory Reading Before Writing Any Code
1. [.ai/MEMORY.md](.ai/MEMORY.md) — Hard-won production lessons & non-negotiable engineering iron rules.
2. [.ai/ARCHITECTURE.md](.ai/ARCHITECTURE.md) — Current monorepo topology, Cloudflare Pages/KV/HK boundaries, and caching contracts.
3. [.ai/STANDARDS.md](.ai/STANDARDS.md) — Brand visual baseline, four-language + AI KB sync checklist, and PR conventions.
4. [.ai/ACCEPTANCE.md](.ai/ACCEPTANCE.md) — Risk-tiered (`L0`–`L3`) Definition of Done, budgets, retries, and timeouts.
5. [.ai/RISK_MATRIX.json](.ai/RISK_MATRIX.json) — Machine-readable path permissions enforced by `tools/policy_guard.py`.

---

## 2. Absolute Security & Governance Red Lines (Zero Exceptions)
- **No direct pushes to `main`**: All changes MUST live on an isolated branch `ai/issue-<id>-<agent>-<slug>` and land via Pull Request after passing `pr-gate.yml` CI, cross-family independent AI review, and CEO (`@yaoyederener`) approval.
- **CEO approval gate**: Only work on GitHub Issues carrying the `ceo:approved` label (unless explicitly instructed interactively by the CEO).
- **Least privilege & zero secret handling**:
  - NEVER read, request, print, log, or commit private keys, mnemonics, `fbKey`, OAuth secrets, refresh tokens, Cloudflare deploy tokens, or HK SSH credentials.
  - NEVER touch production deployment, funds, wallets, prize payouts, airdrop caps, or the HK production server (`hk/**`).
- **Frozen Tier-3 Zones** (`contracts/**`, `hk/**`, `_headers`, `_routes.json`, `.github/workflows/**`, `.ai/**`, `tools/*guard*`, `lib/addresses.js`, `lib/evmsig.js`):
  - AI agents may ONLY draft audited proposals/PRs when explicitly authorized by a `risk:L3` RFC Issue approved by the CEO; deployment and on-chain execution are **100% CEO-only**.

---

## 3. Core Engineering Invariants (Checked Automatically by CI)
1. **Build & Stamp Consistency**: After modifying any frontend JS/CSS/i18n/HTML, ALWAYS run:
   ```bash
   python3 tools/hant.py
   python3 tools/build.py
   ```
   Confirm 21/21 `dist/*` version stamps, `AIL_CORE === AIL_BOOT_CORE`, `csp ok`, `explorer ok`, `upload ok`, `syntax ok`.
2. **Real Browser Pre-Push Verification**: Run desktop (`1280×900`) + mobile (`390×844`) headless Chrome E2E verification (`tools/prepush_check.py`) with 0 JS errors, 0 CSP errors, 0 broken bundles.
3. **Android Wallet Upload 7 Iron Rules**: Never use `hidden`/`display:none` + `.click()`, never use `multiple` or comma-joined `accept="image/*,video/*"`, always use native transparent overlay `.up-ov` inside `.up-lb` + no-`accept` backup channel + relaxed MIME + swallowed-file detection (`tools/build.py` `upload_check()` enforces this).
4. **Built-in Chinese Ledger Only**: All Anubis tx/address explorer links MUST point to `#/scan` (`https://ailgns.dev/#/scan`), NEVER `browser.anubispace.org` in frontend UI.
5. **External Sharing Domain**: Always use `https://ailgns.dev/`.
6. **Mandatory AI KB + 4-Language Sync**: Any customer-facing feature, UI copy, menu, FAQ, or rule update MUST in the SAME PR update:
   - `lib/chatbot.js` (AI customer service knowledge base)
   - `chat.js` (FAQ — auto-synced to `lib/faq.js`, `/reference/*/faq/`, `/llms.txt` by `build.py`)
   - `lib/updates.js` (top customer-visible changelog entry)
   - `i18n/en/*.json` + `i18n/en-frags.json` + `i18n/ko/*.json` + `i18n/ko-frags.json` + `python3 tools/hant.py` (no leftover CJK in EN/KO; `{0}` placeholders intact)
   - `lib/sitemap.js` (`node tools/gen-sitemap.js`) if routes/menus/guides changed.

---

## 4. Multi-Agent Role Boundaries
| Agent | Primary Role | Cross-Family Reviewer |
| :--- | :--- | :--- |
| **Antigravity (Gemini)** | AI CTO, Architecture RFCs, UI/UX & visual assets, real browser QA, multimodal bug triage | ChatGPT API or Claude |
| **Claude Code (Anthropic)** | Core JS/API/Contract logic implementation, surgical bug fixes, refactoring, unit tests | ChatGPT API |
| **DeepSeek API** | Issue triage, bulk EN/KO translation drafts, GEO/SEO `/reference/` drafts, log summarization | ChatGPT API or Claude |
| **ChatGPT API (OpenAI)** | Zero-context independent Code & Security Reviewer, spec compliance audit | Read-only (no code writes) |

**Strict Mutual-Review Rule**: An agent MUST NEVER approve its own PR or review code written by the same model family.
