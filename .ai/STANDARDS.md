# AiLGNS Engineering & UI Standards (`.ai/STANDARDS.md`)

---

## 1. Visual & UX Baseline (`ailgns.dev`)
- **Brand Identity**: Light translucent lavender-white canvas + crisp white glass cards + rounded colorful icons + purple-gold soft accents + plain, friendly Chinese copy ("大白话"). Never discard the site's signature purple-white palette.
- **Native Zero-Framework Speed**: Keep `ailgns-data` in lightweight vanilla JS/CSS. Do NOT migrate existing pages to React/Tailwind/Webpack.
- **Interaction Polish**:
  - Subtle `:active` press feedback (`transform: scale(0.98)`), composite-only animations (`transform`, `opacity`).
  - Mobile-first (`390×844` baseline): touch targets `>= 44×44px`, safe-area padding (`env(safe-area-inset-*)`), input font-size `>= 16px` on iOS to prevent auto-zoom, no sticky `:hover` on touch devices.
  - Never use browser blocking popups (`alert()`, `confirm()`, `prompt()`).
- **New Standalone Projects** (separate marketing sites or independent dashboards outside `ailgns-data`): Default to `Next.js + Tailwind CSS + shadcn/ui + Radix UI + Lucide + Motion`.

---

## 2. JavaScript & Backend Coding Rules
- **Error Isolation**: Wrap independent UI/module entry points in `try/catch` so one failing panel never white-screens the whole SPA.
- **Security Hygiene**:
  - Escape all user-supplied/on-chain text (`esc()`) before injecting into `innerHTML`.
  - No `eval()`, no `new Function()`, no `href="javascript:..."`, no inline event attributes (`onclick="..."`) blocked by CSP.
  - Every write endpoint in `functions/api/` MUST enforce input validation, payload size bounds, rate limiting, and wallet signature verification (`lib/evmsig.js`) where applicable.
  - Any new on-chain contract or wallet address MUST be registered in `lib/addresses.js` (and never introduced in `L0`/`L1` PRs).
- **Backward Compatibility**: Never break existing hash routes (`#/...`) or KV key formats without a documented migration plan in an approved RFC.

---

## 3. Mandatory Sync Checklist (Every Customer-Facing PR)
When adding or changing any customer-visible feature, rule, UI copy, or menu entry:
1. Update `lib/chatbot.js` with accurate plain-Chinese facts.
2. Update `chat.js` `FAQ` if standard Q&A changed (`tools/build.py` syncs `lib/faq.js`, `/reference/*/faq/`, `/llms.txt`).
3. Prepend a concise entry to `lib/updates.js` (public facts only — zero internal keys/wallets/splits).
4. Add complete English (`i18n/en/*.json` or `i18n/en-frags.json`) and Korean (`i18n/ko/*.json` or `i18n/ko-frags.json`) translations:
   - Zero leftover Chinese characters in EN/KO values.
   - Preserve exact `{0}`, `{1}` placeholders and inline HTML tags.
   - Skip single-character keys in `*-frags.json` to avoid global mistranslation.
5. Run `python3 tools/hant.py` and `python3 tools/build.py`.
6. If routes, menus, or guide cards changed, regenerate `lib/sitemap.js` via `node tools/gen-sitemap.js`.

---

## 4. Git, Branching & PR Conventions
- **Branch Name**: `ai/issue-<number>-<agent>-<short-slug>` (e.g. `ai/issue-42-claude-ledger-reasons`, `ai/issue-45-ag-app-guide`).
- **Commit Message**: `<type>: <concise summary>` (`feat`, `fix`, `style`, `docs`, `refactor`, `chore`, `test`), with clear body for non-trivial logic.
- **Diff Size Guard**: Target `<= 15` modified source files and `<= 800` net changed source lines per PR (excluding auto-generated `dist/`, `index.html`, `lang-hant.js`, `reference/`, `llms.txt`). Larger work MUST be split into sequential PRs or approved via an RFC Issue.
- **Cross-Family Review Protocol**:
  - Author model family != Reviewer model family.
  - Reviewer runs in a fresh, zero-shared-context session reading ONLY: Issue spec + `git diff` + `.ai/STANDARDS.md` + CI logs.
  - Reviewer outputs structured verdict (`APPROVE` / `REQUEST_CHANGES` / `ESCALATE_CEO`) with `P0` / `P1` / `P2` severity tags. Any `P0`/`P1` blocks merge.
