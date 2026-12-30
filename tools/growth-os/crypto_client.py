#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""RSA-2048 signed HTTP helpers and multi-model LLM caller (DeepSeek + Paid Gemini)."""
import base64
import json
import os
import subprocess
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Dict, Optional, Tuple

from config import HUB_PRIV_KEY, HUB_PUSH_URL, SITES, UA, bj_stamp


def rsa_sign_sha256(key_path: Path, payload_bytes: bytes) -> str:
    if not key_path.exists():
        raise FileNotFoundError(f"Signing key missing: {key_path}")
    p = subprocess.run(
        ["openssl", "dgst", "-sha256", "-sign", str(key_path)],
        input=payload_bytes,
        capture_output=True,
        check=True,
    )
    return base64.b64encode(p.stdout).decode("ascii")


def fetch_satellite_metrics(site_id: str, days: int = 7) -> Optional[Dict[str, Any]]:
    cfg = SITES.get(site_id)
    if not cfg or "metrics_url" not in cfg:
        return None
    key_path = Path(cfg["metrics_key"])
    if not key_path.exists():
        return None
    try:
        ts = str(int(time.time()))
        msg = f"GET|{cfg['metrics_path']}|{days}|{ts}".encode("utf-8")
        sig = rsa_sign_sha256(key_path, msg)
        url = f"{cfg['metrics_url']}?days={days}"
        req = urllib.request.Request(
            url,
            headers={
                "User-Agent": UA,
                cfg["metrics_ts_hdr"]: ts,
                cfg["metrics_sig_hdr"]: sig,
            },
            method="GET",
        )
        with urllib.request.urlopen(req, timeout=25) as r:
            return json.loads(r.read().decode("utf-8"))
    except Exception as e:
        print(f"[crypto_client] fetch_satellite_metrics({site_id}) failed: {e}", flush=True)
        return None


def push_growth_hub(sections: Dict[str, Any], host: str = "5.223.53.54") -> Tuple[bool, str]:
    """Sign and push one or more atomic sections to https://ailgns.dev/api/ai-report."""
    if not HUB_PRIV_KEY.exists():
        return False, f"missing key {HUB_PRIV_KEY}"
    try:
        body_obj = {"version": 2, "updated": bj_stamp(), "host": host}
        body_obj.update(sections)
        raw = json.dumps(body_obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        sig = rsa_sign_sha256(HUB_PRIV_KEY, raw)
        req = urllib.request.Request(
            HUB_PUSH_URL,
            data=raw,
            headers={
                "Content-Type": "application/json",
                "User-Agent": UA,
                "x-growth-signature": sig,
            },
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=30) as r:
            return True, f"HTTP {r.status} {r.read().decode('utf-8', 'replace')[:160]}"
    except urllib.error.HTTPError as e:
        err_txt = ""
        try:
            err_txt = e.read().decode("utf-8", "replace")[:200]
        except Exception:
            pass
        return False, f"HTTP {e.code} {err_txt}"
    except Exception as e:
        return False, str(e)


def call_deepseek(prompt: str, system: str = "", temperature: float = 0.3, max_tokens: int = 4096, json_mode: bool = False) -> str:
    ds_tok = os.environ.get("DEEPSEEK_API_KEY", "").strip()
    if not ds_tok:
        raise RuntimeError("DEEPSEEK_API_KEY not set")
    base = os.environ.get("GEO_API_BASE", "https://api.deepseek.com").rstrip("/")
    model = os.environ.get("GEO_MODEL", "deepseek-chat")
    msgs = []
    if system:
        msgs.append({"role": "system", "content": system})
    msgs.append({"role": "user", "content": prompt})
    body: Dict[str, Any] = {
        "model": model,
        "messages": msgs,
        "temperature": temperature,
        "max_tokens": max_tokens,
    }
    if json_mode:
        body["response_format"] = {"type": "json_object"}
    req = urllib.request.Request(
        f"{base}/v1/chat/completions",
        data=json.dumps(body).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {ds_tok}",
            "User-Agent": UA,
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=120) as r:
        data = json.loads(r.read().decode("utf-8"))
        return data["choices"][0]["message"]["content"]


def call_gemini(prompt: str, system: str = "", search_grounding: bool = False, model: str = "") -> str:
    gm_tok = os.environ.get("GEMINI_API_KEY", "").strip()
    if not gm_tok:
        raise RuntimeError("GEMINI_API_KEY not set")
    mdl = model or os.environ.get("GEMINI_MODEL", "gemini-2.5-flash")
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{mdl}:generateContent"
    payload: Dict[str, Any] = {
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "generationConfig": {"temperature": 0.3, "maxOutputTokens": 4096},
    }
    if system:
        payload["systemInstruction"] = {"parts": [{"text": system}]}
    if search_grounding:
        payload["tools"] = [{"google_search": {}}]
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "x-goog-api-key": gm_tok,
            "User-Agent": UA,
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=120) as r:
        data = json.loads(r.read().decode("utf-8"))
        cands = data.get("candidates") or []
        if not cands:
            return ""
        parts = (cands[0].get("content") or {}).get("parts") or []
        txt = "\n".join(p.get("text", "") for p in parts if isinstance(p, dict))
        # Also include grounding URLs if present so SOV citation checker detects real Google Search citations
        gm = cands[0].get("groundingMetadata") or {}
        chunks = gm.get("groundingChunks") or []
        urls = [((c.get("web") or {}).get("uri") or "") + " " + ((c.get("web") or {}).get("title") or "") for c in chunks]
        if urls:
            txt += "\n[GROUNDING_CITATIONS] " + " | ".join(urls)
        return txt


def call_openrouter(
    model: str,
    prompt: str,
    system: str = "",
    temperature: float = 0.3,
    max_tokens: int = 8192,
    json_mode: bool = False,
    reasoning_effort: str = "",
) -> str:
    or_tok = os.environ.get("OPENROUTER_API_KEY", "").strip()
    if not or_tok:
        raise RuntimeError("OPENROUTER_API_KEY not set")
    msgs = []
    if system:
        msgs.append({"role": "system", "content": system})
    msgs.append({"role": "user", "content": prompt})
    body: Dict[str, Any] = {
        "model": model,
        "messages": msgs,
        "temperature": temperature,
        "max_tokens": max_tokens,
    }
    if json_mode:
        body["response_format"] = {"type": "json_object"}
    if reasoning_effort:
        body["reasoning"] = {"effort": reasoning_effort}
    req = urllib.request.Request(
        "https://openrouter.ai/api/v1/chat/completions",
        data=json.dumps(body).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {or_tok}",
            "User-Agent": UA,
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=180) as r:
        data = json.loads(r.read().decode("utf-8"))
        return ((data.get("choices") or [{}])[0].get("message") or {}).get("content") or ""


ROLE_MODEL_MAP = {
    "deepseek": ("deepseek/deepseek-v4-pro", "high"),
    "gemini": ("google/gemini-4-neon", ""),
    "muse": ("meta/muse-spark-1.3", ""),
    "grok": ("x-ai/grok-4", ""),
    "astra": ("openai/gpt-6.2-astra-pro", ""),
    "claude": ("anthropic/claude-sonnet-4", ""),
}


def llm_role_json(role: str, prompt: str, system: str = "") -> Dict[str, Any]:
    """Call specialized frontier model by council role with automatic multi-provider fallback."""
    mdl, eff = ROLE_MODEL_MAP.get(role, ("deepseek/deepseek-v4-pro", "high"))
    attempts = []
    if os.environ.get("OPENROUTER_API_KEY", "").strip():
        attempts.append(lambda: call_openrouter(mdl, prompt, system=system, temperature=0.3, max_tokens=8192, json_mode=True, reasoning_effort=eff))
    attempts.append(lambda: call_deepseek(prompt, system=system, temperature=0.35, max_tokens=6000, json_mode=True))
    attempts.append(lambda: call_gemini(prompt + "\n\nReturn ONLY a valid raw JSON object.", system=system))
    last_err = None
    for fn in attempts:
        try:
            raw = fn().strip()
            if raw.startswith("```"):
                raw = raw.split("\n", 1)[-1]
                if raw.endswith("```"):
                    raw = raw[:-3]
            start = raw.find("{")
            end = raw.rfind("}")
            if start >= 0 and end > start:
                return json.loads(raw[start : end + 1])
        except Exception as e:
            last_err = e
    raise RuntimeError(f"All LLM providers failed for role={role}: {last_err}")


def llm_generate_json(prompt: str, system: str = "") -> Dict[str, Any]:
    """Generate strict JSON using DeepSeek V4 Pro (OpenRouter) -> Direct DeepSeek -> Paid Gemini fallback."""
    return llm_role_json("deepseek", prompt, system=system)
