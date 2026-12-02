# CEO-Only High-Privilege Runbooks (`.ai/RUNBOOKS.md`)

> **Strictly for CEO (`@yaoyederener`) manual execution.**
> AI agents MUST NEVER execute these steps autonomously.

---

## 1. One-Time GitHub Governance Activation (After Merging Phase 1 PR)

### A. Enable `main` Branch Ruleset (Zero Direct Push)
1. Open GitHub Repo → **Settings → Rules → Rulesets → New branch ruleset**.
2. Name: `protect-main-ceo-gate`, Enforcement: **Active**, Target: **Default branch (`main`)**.
3. Enable:
   - **Restrict deletions** & **Block force pushes**
   - **Require a pull request before merging**:
     - Required approvals: **1**
     - **Dismiss stale pull request approvals when new commits are pushed**
     - **Require review from Code Owners** (activates `.github/CODEOWNERS`)
   - **Require status checks to pass before merging**:
     - Add required checks: `Static, Build & Policy Guard` and `Headless Browser E2E (Desktop + Mobile)`
   - **Automatically delete head branches** (under Repo Settings → General → Pull Requests).

### B. Create 3 Minimal-Privilege GitHub Apps (Never Reuse Personal PAT!)
1. **`ailgns-dev-bot`**: Repository permissions `Contents: Read & Write` (blocked from `main` by Ruleset), `Pull requests: Read & Write`, `Issues: Read & Write`.
2. **`ailgns-review-bot`**: Repository permissions `Contents: Read`, `Pull requests: Read & Write` (reviews/comments only).
3. **`ailgns-ops-bot`**: Repository permissions `Issues: Read & Write`, `Metadata: Read`, `Projects: Read & Write`.

### C. Add Emergency Kill-Switch Variable & Standard Labels
1. Repo → **Settings → Secrets and variables → Actions → Variables** → Add `AI_TEAM_PAUSED` = `false`.
2. Run `.ai/orchestrator/setup_labels.sh` from a machine authenticated with `gh auth login` to populate all standard `ceo:*`, `risk:*`, `status:*`, `agent:*`, `priority:*` labels.

---

## 2. Emergency Kill-Switch (Halt All AI Activity in < 5 Seconds)
- **Method A (GitHub)**: Set repository variable `AI_TEAM_PAUSED` = `true`.
- **Method B (Telegram/DeBox)**: Send `/pause-ai` to your private CEO Ops Bot (sets pause flag in n8n Postgres + kills running sandbox containers).
- **Method C (Hard Revoke)**: Disable the `ailgns-dev-bot` installation in GitHub App settings.

---

## 3. Production & Financial Operations (100% CEO-Only)
- **Production Deployment**: Only occurs via CEO clicking **Merge Pull Request** into `main` (verified with YubiKey 2FA) → Cloudflare Pages auto-deploys → `after-deploy.yml` verifies live + watches `/api/err` for 10 minutes.
- **Smart Contract Deployment**: Follow `contracts/VERIFY.md`, deploy from CEO hardware wallet only, record verified bytecode hash & address in `lib/addresses.js`.
- **HK CN2 Production Server (`ailgnsotc.cc`)**: SSH ONLY from CEO's trusted Mac with hardware-backed credentials stored in 1Password (`AiLGNS · 香港中转服务器`). Never allow Dev VPS or AI containers to reach HK port 22.
- **Revenue / Prize Pool Sweeps**: Execute manually from hardware/cold wallet per `lib/todo.js` threshold rules (`>= 10,000 DAI` equivalent → cold wallet, keeping `2 DAI` for gas).

---

## 4. Legacy Branch Cleanup Protocol (31 Historical Branches)
Before deleting any of the 31 legacy branches on `origin`, run locally to inspect which branches are already merged into `main`:
```bash
git fetch --prune origin
git branch -r --merged origin/main
git branch -r --no-merged origin/main
```
Archive unmerged experimental branches as lightweight tags (`archive/<branch-name>`) before deleting remote branch refs, strictly upon CEO confirmation.
