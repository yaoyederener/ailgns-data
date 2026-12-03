#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
💻 Agent 2 · 爆款主程（Lead Game Engineer + 3 轮自动修复闭环）
根据 GDD 生成高质量、60fps 高清 Canvas + WebAudio + 5 语 HUD + AIL_GAME SDK 道具闭环的 index.html 与 game.js，
并自动调用 auditor.py 跑静态安全检查 + 真实无头 Chrome 双端交互测试，不通过则自动带错因返修（最多 3 轮）。
"""
import json
import re
import urllib.request
from pathlib import Path

from auditor import audit_game
from gen_pages import build_all

ROOT = Path(__file__).resolve().parents[2]
PLAY = ROOT / "play"


def call_coder_llm(api_key: str, base_url: str, model: str, messages: list, max_tokens: int = 8192) -> dict:
    body = json.dumps({
        "model": model,
        "temperature": 0.25,
        "max_tokens": max_tokens,
        "response_format": {"type": "json_object"},
        "messages": messages,
    }).encode("utf-8")
    req = urllib.request.Request(
        base_url.rstrip("/") + "/chat/completions",
        data=body,
        headers={"Content-Type": "application/json", "Authorization": "Bearer " + api_key},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=180) as resp:
        d = json.loads(resp.read().decode("utf-8"))
        return json.loads(d["choices"][0]["message"]["content"])


SYSTEM_ENGINEER = """You are a principal HTML5 Canvas mobile game engineer building commercial-grade hyper-casual web games for AiLGNS AI Arcade.
Output STRICT JSON: {"index_html": "<full index.html>", "game_js": "<full game.js>"}.

MANDATORY TECHNICAL & SECURITY CONTRACT (ALL CHECKED BY AUTOMATED AUDITOR):
1. ZERO inline <script> code in index.html and ZERO inline on*= attributes (strict CSP!). index.html MUST load ONLY:
   <script src="/play/arcade-sdk.js"></script>
   <script src="game.js"></script>
2. ZERO external URLs (no https://, no Google Fonts, no external CDN/images/audio). Draw all visuals cleanly with high-DPI Canvas gradients, particles, glow, and animations; use window.AIL_GAME.sfx (click, drop, pop, combo, clear, powerup, gameover) for audio.
3. ZERO forbidden APIs in game.js: NO fetch, XMLHttpRequest, WebSocket, eval, new Function, window.ethereum, document.cookie, alert/confirm/prompt, or 0x 40-hex addresses.
4. Integrate ALL window.AIL_GAME SDK hooks:
   - SDK.onLang(applyLang) supporting ALL 5 languages: "zh", "hant", "en", "ko", "hi" (use keys "zh", "hant", "en", "ko", "hi" in your translation table!).
   - SDK.ready({ slug }) once initialized.
   - SDK.score(score, false) when score increases and SDK.score(score, true) on game over.
   - SDK.buyItem(itemId, cost, { zh, hant, en, ko, hi }).then(ok => { if (ok) ... }) wired to 3 visible bottom buttons with class="ibtn" (one per item from GDD, plus revive button on the Game Over overlay).
5. Responsive 390x844 mobile portrait & desktop layout:
   - Full viewport dark cosmic neon canvas (`radial-gradient(circle at 50% 0%, #261855 0%, #120b29 70%)`), top HUD bar (score, best, reset), central <canvas id="cv"> with `touch-action: none` and `devicePixelRatio` scaling, bottom 3-column `.items` bar with `.ibtn` power-up buttons, and `#ov` game-over overlay with revive + play-again buttons.
   - Game MUST start immediately playable (no blocking start modal covering the canvas!), respond visibly on pointerdown/pointermove/pointerup/click, and render lively glowing animated graphics from frame 1.
6. Write clean, bug-free ES5/ES6 vanilla JavaScript with zero syntax errors."""


def develop_and_verify(api_key: str, base_url: str, model: str, gdd: dict, max_rounds: int = 3):
    slug = gdd["slug"]
    gdir = PLAY / "g" / slug
    gdir.mkdir(parents=True, exist_ok=True)

    # 先把候选写入临时 catalog 视图供本地审计访问四语页面
    cat_path = PLAY / "catalog.json"
    orig_cat = cat_path.read_text(encoding="utf-8")

    messages = [
        {"role": "system", "content": SYSTEM_ENGINEER},
        {"role": "user", "content": "Build this complete commercial-grade game from the GDD:\n" + json.dumps(gdd, ensure_ascii=False, indent=2)},
    ]

    last_errs = []
    for rnd in range(1, max_rounds + 1):
        print(f"[coder] {slug} round {rnd}/{max_rounds}...", flush=True)
        try:
            out = call_coder_llm(api_key, base_url, model, messages)
            idx_html = str(out.get("index_html") or "")
            g_js = str(out.get("game_js") or "")
        except Exception as e:
            last_errs = [f"LLM 调用失败: {e}"]
            continue

        (gdir / "index.html").write_text(idx_html, encoding="utf-8")
        (gdir / "game.js").write_text(g_js, encoding="utf-8")

        # 暂时加入 catalog 生成页面以跑全套真实浏览器审计
        cat = json.loads(orig_cat)
        cat["games"] = [g for g in cat["games"] if g["slug"] != slug]
        entry = {k: v for k, v in gdd.items() if k != "mechanicSpec"}
        entry["status"] = "active"
        cat["games"].insert(0, entry)
        cat_path.write_text(json.dumps(cat, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        build_all()

        res = audit_game(slug, capture_cover=True)
        if res["ok"]:
            # 封面生成后再刷新一次页面让 og:image / cover.png ?v= 带上真实哈希
            build_all()
            print(f"[coder] ✅ {slug} PASSED QA on round {rnd}!", flush=True)
            return True, []

        last_errs = res["errors"]
        print(f"[coder] ❌ {slug} round {rnd} failed ({res['stage']}): {last_errs}", flush=True)
        messages.append({"role": "assistant", "content": json.dumps({"index_html": idx_html[:12000], "game_js": g_js[:20000]}, ensure_ascii=False)})
        messages.append({
            "role": "user",
            "content": (
                f"Automated QA & Security Audit FAILED at stage '{res['stage']}' with these EXACT errors:\n"
                + "\n".join("- " + e for e in last_errs)
                + "\nFix EVERY SINGLE error and return the complete fixed JSON {\"index_html\": ..., \"game_js\": ...}."
            ),
        })

    # 3 轮不过则恢复原 catalog 并清理半成品目录
    cat_path.write_text(orig_cat, encoding="utf-8")
    for p in gdir.rglob("*"):
        if p.is_file():
            p.unlink()
    try:
        gdir.rmdir()
    except OSError:
        pass
    build_all()
    return False, last_errs
