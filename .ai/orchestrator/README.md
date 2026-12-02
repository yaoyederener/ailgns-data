# AiLGNS Isolated Dev Orchestrator Deployment Guide (Phase 2)

> **STRICT ISOLATION WARNING**:
> Deploy ONLY on a dedicated **Dev Orchestration VPS** (e.g. Hetzner / DigitalOcean 4 vCPU / 8 GB RAM, Ubuntu 24.04).
> **NEVER** deploy on the Hong Kong production server (`ailgnsotc.cc`).

## 1. Host Firewall Hardening (Before Starting Containers)
```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow 22/tcp
sudo ufw allow 443/tcp
# Explicitly block outbound traffic from Dev VPS to Production HK Server
sudo ufw deny out to 140.235.99.27
sudo ufw enable
```

## 2. Bootstrap Stack
```bash
cp .env.example .env
# Fill ONLY dev-scoped API keys, GitHub App IDs, and private CEO Telegram Bot credentials
chmod 600 .env
docker compose up -d
docker compose ps
```

## 3. Zero-Trust Exposure
- `n8n` (`127.0.0.1:5678`) and `litellm` (`127.0.0.1:4000`) are bound to `localhost` only.
- Expose `n8n` webhooks solely via HTTPS reverse proxy (Caddy/Nginx) fronted by **Cloudflare Access** (requiring CEO email/YubiKey for UI access, while allowing signed GitHub Webhook paths only).

## 4. Configure LiteLLM Hard Budgets (Per-Role Virtual Keys)
After `litellm` starts, generate 4 scoped virtual keys via `POST http://127.0.0.1:4000/key/generate` using `LITELLM_MASTER_KEY`:
- `claude-coder`: `max_budget: 250`, `budget_duration: "30d"`, models `["claude-coder"]`
- `gemini-architect`: `max_budget: 125`, `budget_duration: "30d"`, models `["gemini-architect"]`
- `chatgpt-reviewer`: `max_budget: 75`, `budget_duration: "30d"`, models `["chatgpt-reviewer", "chatgpt-security-reviewer"]`
- `deepseek-worker`: `max_budget: 50`, `budget_duration: "30d"`, models `["deepseek-worker", "deepseek-reasoner"]`

Additionally, n8n `WF-01` creates a temporary single-issue virtual key (`max_budget`: `L0=$0.50`, `L1=$3.00`, `L2=$8.00`, `L3=$10.00`) for each coding run and revokes it immediately when the container exits.
