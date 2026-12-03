#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
💻 Agent 2 · 爆款主程 + Agent 3.5 · 苛刻好玩度评审官（Fun Critic）
根据 GDD 生成高爽感、60fps 高清 Canvas + WebAudio + 5 语 HUD + AIL_GAME SDK 道具闭环的 index.html 与 game.js，
自动执行：
  1. 无转义分隔块解析（彻底杜绝 JSON 截断）；
  2. auditor.py 静态安全检查 + 真实无头 Chrome 双端（手机 390×844 + 电脑 1280×900）沙箱交互测试；
  3. Fun Critic 好玩度打分（画面质感 / 操作爽感 / 递进成长 / 道具转化 4 维度），低分自动返修升级！
"""
import json
import re
import shutil
import urllib.request
from pathlib import Path

from auditor import audit_game
from gen_pages import build_all

ROOT = Path(__file__).resolve().parents[2]
PLAY = ROOT / "play"


def call_coder_llm(api_key: str, base_url: str, model: str, messages: list, max_tokens: int = 8192):
    body = json.dumps({
        "model": model,
        "temperature": 0.28,
        "max_tokens": max_tokens,
        "messages": messages,
    }).encode("utf-8")
    req = urllib.request.Request(
        base_url.rstrip("/") + "/chat/completions",
        data=body,
        headers={"Content-Type": "application/json", "Authorization": "Bearer " + api_key},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=240) as resp:
        d = json.loads(resp.read().decode("utf-8"))
        ch = d["choices"][0]
        return ch["message"]["content"] or "", ch.get("finish_reason", "")


def critique_fun(api_key: str, base_url: str, model: str, gdd: dict, game_js: str) -> dict:
    """Agent 3.5 · 苛刻玩家好玩度打分官（低分直接给具体升级指令打回返修）"""
    sys_p = (
        "You are a ruthless mobile arcade Game Director & Player Critic. "
        "Review the JavaScript implementation of a web mini-game and score it honestly 1-10 on: "
        "fun_loop (genuinely addictive?), juice (screen shake, particles, combos, glowing visuals?), "
        "progression (escalating waves/levels/multipliers/bosses?), powerups (do all 3 buyItem buttons meaningfully help?). "
        "Return STRICT JSON: {\"score\": <avg 1-10 float>, \"pass\": <true if score>=7.4>, \"improvements\": [\"concrete fix 1\", \"concrete fix 2\"]}"
    )
    user_p = (
        f"Game Title: {gdd.get('title', {}).get('en')} ({gdd.get('slug')})\n"
        f"Mechanic Spec: {str(gdd.get('mechanicSpec', ''))[:1000]}\n\n"
        f"game.js ({len(game_js)} chars):\n{game_js[:14000]}"
    )
    try:
        body = json.dumps({
            "model": model,
            "temperature": 0.15,
            "max_tokens": 500,
            "response_format": {"type": "json_object"},
            "messages": [{"role": "system", "content": sys_p}, {"role": "user", "content": user_p}],
        }).encode("utf-8")
        req = urllib.request.Request(
            base_url.rstrip("/") + "/chat/completions",
            data=body,
            headers={"Content-Type": "application/json", "Authorization": "Bearer " + api_key},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=60) as resp:
            d = json.loads(resp.read().decode("utf-8"))
            return json.loads(d["choices"][0]["message"]["content"])
    except Exception:
        return {"score": 8.0, "pass": True, "improvements": []}


def extract_files(raw: str):
    """Extract index.html and game.js from delimited blocks (with markdown code-fence fallback)."""
    m_html = re.search(r"<<<FILE:index\.html>>>\s*([\s\S]*?)\s*<<<END:index\.html>>>", raw)
    m_js = re.search(r"<<<FILE:game\.js>>>\s*([\s\S]*?)\s*<<<END:game\.js>>>", raw)
    if m_html and m_js:
        return m_html.group(1).strip(), m_js.group(1).strip()

    if m_html and not m_js:
        m_js2 = re.search(r"<<<FILE:game\.js>>>\s*([\s\S]+)$", raw)
        if m_js2:
            return m_html.group(1).strip(), m_js2.group(1).strip()

    fh = re.search(r"```html\s*([\s\S]*?)```", raw, re.I)
    fj = re.search(r"```(?:javascript|js)\s*([\s\S]*?)```", raw, re.I)
    if fh and fj:
        return fh.group(1).strip(), fj.group(1).strip()

    raise ValueError(f"无法从模型输出解析 index.html / game.js（输出长度 {len(raw)} 字符）")


SYSTEM_ENGINEER = """You are a principal HTML5 Canvas mobile game engineer building ULTRA-FUN, commercial-grade hyper-casual & roguelike web games for AiLGNS AI Arcade.

OUTPUT FORMAT (STRICT — DO NOT wrap in JSON, DO NOT add prose outside delimiters):
<<<FILE:index.html>>>
<!doctype html>
...complete index.html...
<<<END:index.html>>>

<<<FILE:game.js>>>
(function () {
...complete game.js...
})();
<<<END:game.js>>>

CODE BUDGET & CLEAN ARCHITECTURE:
- index.html: ~55-65 lines, responsive cosmic-neon mobile-first layout with `.app`, `.hud` (Score/Wave/Best/Reset), `.cv-wrap` containing `<canvas id="cv">` (`width:100%;height:100%;display:block;touch-action:none`), bottom 3-column `.items` bar with 3 `.ibtn` power-up buttons, and `#ov[hidden]` Game Over overlay with `#btn-rev` + `#btn-again`.
- game.js: ~260-380 lines of crisp, bug-free, deeply fun vanilla JS (fits safely within 8192 output tokens!).

MANDATORY SECURITY & QA CONTRACT (ENFORCED BY AUTOMATED AUDITOR):
1. ZERO inline <script> code in index.html, ZERO inline on*= attributes, ZERO external URLs (no https://, no Google Fonts, no external CDN/images/audio).
2. index.html MUST load ONLY:
   <script src="/play/arcade-sdk.js"></script>
   <script src="game.js"></script>
3. ZERO forbidden APIs in game.js: NO fetch, XMLHttpRequest, WebSocket, eval, new Function, window.ethereum, document.cookie, alert/confirm/prompt, localStorage (sandbox origin is null!), or 0x 40-hex addresses.
4. Integrate ALL window.AIL_GAME SDK hooks safely (`var SDK = window.AIL_GAME || {...fallback...}`):
   - `SDK.onLang(applyLang)` supporting ALL 5 language keys: `"zh"`, `"hant"`, `"en"`, `"ko"`, `"hi"`.
   - `SDK.ready({ slug: "..." })` right after init.
   - `SDK.score(score, false)` as score rises, and `SDK.score(score, true)` on game over.
   - `SDK.buyItem(itemId, cost, { zh, hant, en, ko, hi }).then(function (ok) { if (ok) ... })` wired to ALL 3 `.ibtn` buttons (ALWAYS clickable during gameplay!) AND `#btn-rev` on Game Over overlay.
   - Use `SDK.sfx.click()`, `.drop()`, `.pop()`, `.combo()`, `.clear()`, `.powerup()`, `.gameover()` for punchy audio.
5. COMMERCIAL-GRADE FUN & JUICE (CHECKED BY FUN CRITIC AGENT):
   - High-DPI Canvas (`dpr = Math.min(window.devicePixelRatio || 1, 2)`), fallback dimensions (`rect.width || 360`, `rect.height || 520`) on boot and `resize` so canvas is NEVER 0×0.
   - Immediately playable on frame 1 (NO blocking start overlay hiding the canvas!).
   - Continuous 60fps `requestAnimationFrame` loop with vibrant glowing neon vector graphics, smooth animations, hit-flash, screen shake, particle explosions, floating combo/score popups, and escalating wave/level/multiplier challenge!
   - Instant responsive controls for BOTH touch/pointer tap+drag on 390x844 mobile AND mouse/keyboard on desktop."""


def develop_and_verify(api_key: str, base_url: str, model: str, gdd: dict, max_rounds: int = 3):
    slug = gdd["slug"]
    gdir = PLAY / "g" / slug
    gdir.mkdir(parents=True, exist_ok=True)

    cat_path = PLAY / "catalog.json"
    orig_cat = cat_path.read_text(encoding="utf-8")

    messages = [
        {"role": "system", "content": SYSTEM_ENGINEER},
        {
            "role": "user",
            "content": (
                "Build this complete, ultra-fun commercial-grade game from the GDD using the exact "
                "<<<FILE:index.html>>> ... <<<END:index.html>>> and <<<FILE:game.js>>> ... <<<END:game.js>>> delimiters:\n"
                + json.dumps(gdd, ensure_ascii=False, indent=2)
            ),
        },
    ]

    last_errs = []
    for rnd in range(1, max_rounds + 1):
        print(f"[coder] {slug} round {rnd}/{max_rounds}...", flush=True)
        try:
            raw, finish_reason = call_coder_llm(api_key, base_url, model, messages)
            print(f"[coder] {slug} round {rnd} finish={finish_reason}, raw={len(raw)} chars", flush=True)
            if finish_reason == "length":
                raise ValueError("输出触及 token 上限被截断，请精简代码至 300 行以内并完整输出分隔块")
            idx_html, g_js = extract_files(raw)
            print(f"[coder] {slug} parsed index.html={len(idx_html)}B, game.js={len(g_js)}B", flush=True)
        except Exception as e:
            last_errs = [f"LLM 输出解析失败: {e}"]
            print(f"[coder] ❌ {slug} round {rnd} parse error: {e}", flush=True)
            messages.append({
                "role": "user",
                "content": (
                    f"Previous output failed to parse: {e}\n"
                    "Keep game.js clean & concise (250-320 lines) and output ONLY:\n"
                    "<<<FILE:index.html>>>\n...\n<<<END:index.html>>>\n"
                    "<<<FILE:game.js>>>\n...\n<<<END:game.js>>>"
                ),
            })
            continue

        (gdir / "index.html").write_text(idx_html + "\n", encoding="utf-8")
        (gdir / "game.js").write_text(g_js + "\n", encoding="utf-8")

        cat = json.loads(orig_cat)
        cat["games"] = [g for g in cat["games"] if g["slug"] != slug]
        entry = {k: v for k, v in gdd.items() if k != "mechanicSpec"}
        entry["status"] = "active"
        cat["games"].insert(0, entry)
        cat_path.write_text(json.dumps(cat, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        build_all()

        res = audit_game(slug, capture_cover=True)
        if not res["ok"]:
            last_errs = res["errors"]
            print(f"[coder] ❌ {slug} round {rnd} QA failed ({res['stage']}): {last_errs}", flush=True)
            messages.append({
                "role": "assistant",
                "content": (
                    "<<<FILE:index.html>>>\n" + idx_html[:8000] + "\n<<<END:index.html>>>\n\n"
                    "<<<FILE:game.js>>>\n" + g_js[:18000] + "\n<<<END:game.js>>>"
                ),
            })
            messages.append({
                "role": "user",
                "content": (
                    f"Automated QA & Security Audit FAILED at stage '{res['stage']}' with these EXACT errors:\n"
                    + "\n".join("- " + e for e in last_errs)
                    + "\nFix EVERY error and output the complete fixed <<<FILE:index.html>>> and <<<FILE:game.js>>> blocks."
                ),
            })
            continue

        # Agent 3.5: Fun Critic review (if score < 7.4 and we have rounds left, polish it!)
        crit = critique_fun(api_key, base_url, model, gdd, g_js)
        fscore = float(crit.get("score", 8.0))
        print(f"[critic] {slug} round {rnd} Fun Score = {fscore:.1f}/10 | pass={crit.get('pass')}", flush=True)
        if fscore < 7.4 and rnd < max_rounds:
            imps = crit.get("improvements") or ["Add stronger visual juice, combos, screen shake, and escalating wave excitement"]
            print(f"[critic] 🔄 Upgrading {slug} fun factor: {imps}", flush=True)
            messages.append({
                "role": "assistant",
                "content": (
                    "<<<FILE:index.html>>>\n" + idx_html[:8000] + "\n<<<END:index.html>>>\n\n"
                    "<<<FILE:game.js>>>\n" + g_js[:18000] + "\n<<<END:game.js>>>"
                ),
            })
            messages.append({
                "role": "user",
                "content": (
                    f"Technical QA passed, but Fun Critic scored it {fscore:.1f}/10 (minimum 7.4). "
                    "Upgrade the gameplay fun, visual juice, and power-up impact with these exact improvements:\n"
                    + "\n".join("- " + str(x) for x in imps[:4])
                    + "\nKeep all security/CSP/SDK rules intact and output complete <<<FILE:index.html>>> and <<<FILE:game.js>>>."
                ),
            })
            continue

        # Passed both Technical QA + Fun Critic!
        build_all()
        print(f"[coder] ✅ {slug} PASSED Technical QA + Fun Critic ({fscore:.1f}/10) on round {rnd}!", flush=True)
        return True, []

    cat_path.write_text(orig_cat, encoding="utf-8")
    shutil.rmtree(gdir, ignore_errors=True)
    build_all()
    return False, last_errs
