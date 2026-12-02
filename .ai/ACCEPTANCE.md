# AiLGNS Acceptance Criteria & Operational Limits (`.ai/ACCEPTANCE.md`)

---

## 1. Risk Tiers & Definition of Done (DoD)

| Tier | Scope | Required Automated Checks | Independent AI Review | Preview & CEO Gate |
| :---: | :--- | :--- | :--- | :--- |
| **`risk:L0`** | Docs, `.ai/` notes (non-policy), `i18n/` translations, GEO `/reference/` drafts, `gx-*` entertainment-only mini-games | `build.py` + `policy_guard.py --risk L0` + `gitleaks` + EN/KO zero-CJK check | 1 round cross-family fast review (ChatGPT API) | Cloudflare Preview URL + CEO approval (first 30 days mandatory) |
| **`risk:L1`** | Frontend UI/CSS polish, guidance pages, non-financial frontend bug fixes, posters/assets | All `L0` checks + `policy_guard.py --risk L1` + Desktop `1280×900` & Mobile `390×844` E2E (`prepush_check.py`) + 4-lang check | Cross-family deep review (ChatGPT API or opposite family) | Preview URL + Desktop/Mobile screenshots attached + CEO approval |
| **`risk:L2`** | `functions/api/*` (non-payout), `lib/*`, core trading/bridge/turbine/airdrop UI interactions, KV schemas | All `L1` checks + `policy_guard.py --risk L2` + API boundary/rate-limit tests + security checklist | Two-stage review: DeepSeek pre-lint + ChatGPT security review | Approved RFC Issue + Preview verification + CEO approval |
| **`risk:L3`** | `contracts/**`, `hk/**`, `_headers`, `_routes.json`, `.github/workflows/**`, `.ai/RISK_MATRIX.json`, `tools/*guard*`, `lib/addresses.js`, `lib/evmsig.js`, payout/wallet/admin endpoints | All `L2` checks + `pytest contracts/test/test_escrow.py` + Slither (if `.sol` touched) | Draft PR + Runbook ONLY; AI never deploys or executes | Mandatory CEO RFC + YubiKey manual review & execution |

---

## 2. Hard Operational Limits (Enforced by n8n + Docker + LiteLLM)

### Timeouts & Concurrency
- **Single Coding Run Timeout**: `L0 = 8m`, `L1 = 15m`, `L2 = 25m`, `L3 Draft = 25m` (Docker hard `SIGKILL`).
- **Independent Review Timeout**: `3m`.
- **PR CI Workflow Timeout**: `12m`.
- **End-to-End Issue TTL**: `60m` (releases lock and marks `status:blocked` on expiry).
- **Max Concurrent Coding Workers**: `2` (`1` during Phase 2 ramp-up).

### Retries & Anti-Spin Protection
- **Max Auto-Fix Cycles (CI + Review combined)**: `3`.
- **Same-Error Fingerprinting**: If 2 consecutive attempts fail with the identical error signature or produce 0 net source diff, halt immediately (`status:blocked`) without burning attempt #3.
- **Max Agent Turns per Run**: `40 turns`.
- **Max Source Diff per PR (without `rfc:approved`)**: `15` source files / `800` net source lines.

### Token & USD Budget Circuit Breakers (Enforced at LiteLLM Gateway)
- **Per-Issue Hard Cap**: `L0 = $0.50`, `L1 = $3.00`, `L2 = $8.00`, `L3 Draft = $10.00`.
- **Daily Team Cap**: `$25.00 / day` (soft CEO alert at `80% = $20.00`, hard stop at `100%`).
- **Monthly Ceiling**: `$500.00 / month` (backed by secondary billing hard caps on every model vendor console).

---

## 3. Post-Merge Production Verification (Mandatory)
1. After CEO merges a PR to `main`, wait ~65s for Cloudflare Pages deployment (never hammer edge cache early).
2. `.github/workflows/after-deploy.yml` automatically runs `tools/healthcheck.mjs` + 10-minute `/api/err` error watch and auto-reverts `main` if `>= 3` client errors occur.
3. Any `自动退回：` commit on `main` automatically pauses new n8n dispatches (`AI_TEAM_PAUSED=true`) and opens a `priority:P0` post-mortem Issue for CEO review.
