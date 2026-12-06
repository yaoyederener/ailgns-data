#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
🛡️ Agent 3 · 严苛质检官（静态安全审计 + 真实无头 Chrome 双端沙箱试玩 + 道具回调校验 + 自动截封面）
用法：
  python3 tools/arcade-factory/auditor.py block-blast [--capture-cover]
"""
import argparse
import functools
import http.server
import io
import json
import os
import re
import socketserver
import subprocess
import sys
import threading
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PLAY = ROOT / "play"

FORBIDDEN_PATTERNS = [
    (r"window\.ethereum|okxwallet|bitkeep|tokenpocket|tronWeb", "禁止触碰钱包对象"),
    (r"\b0x[0-9a-fA-F]{40}\b", "禁止硬编码任何钱包或合约地址"),
    (r"\b(eval|Function)\s*\(", "禁止 eval / new Function"),
    (r"\bfetch\s*\(|XMLHttpRequest|WebSocket\s*\(|navigator\.sendBeacon", "禁止游戏内直接发起网络请求"),
    (r"document\.cookie|window\.parent\.document|top\.location", "禁止越权访问宿主或 Cookie"),
    (r"\b(alert|confirm|prompt)\s*\(", "禁止系统弹窗"),
    (r"https?://", "禁止加载外部 CDN 或硬编码外链 URL"),
]

REQUIRED_SDK_HINTS = [
    ("AIL_GAME", "未接入 window.AIL_GAME SDK"),
    ("buyItem", "未接入 AIL_GAME.buyItem 道具消费钩子"),
    ("score", "未接入 AIL_GAME.score 分数上报"),
    ("ready", "未接入 AIL_GAME.ready 就绪回调"),
    ("onLang", "未接入 AIL_GAME.onLang 多语回调"),
]


def static_audit(slug: str):
    errs = []
    gdir = PLAY / "g" / slug
    idx = gdir / "index.html"
    gjs = gdir / "game.js"
    if not idx.exists():
        return ["缺少 index.html"]
    if not gjs.exists():
        return ["缺少 game.js"]

    total_bytes = sum(p.stat().st_size for p in gdir.rglob("*") if p.is_file() and p.name != "cover.png")
    if total_bytes > 2_500_000:
        errs.append(f"游戏代码体积过大：{total_bytes} bytes（上限 2.5MB）")

    html_txt = idx.read_text(encoding="utf-8")
    js_txt = gjs.read_text(encoding="utf-8")

    # 检查 index.html 严禁内联脚本、必须引入 /play/arcade-sdk.js 与 game.js
    if "/play/arcade-sdk.js" not in html_txt:
        errs.append("index.html 未引入 /play/arcade-sdk.js")
    if 'src="game.js"' not in html_txt and "src='game.js'" not in html_txt:
        errs.append("index.html 未引入 game.js")
    for m in re.finditer(r"<script([^>]*)>([\s\S]*?)</script>", html_txt, re.I):
        if m.group(2).strip():
            errs.append("index.html 存在内联 <script>（会被严格 CSP 拦截）")
    if re.search(r"\bon[a-z]+\s*=", html_txt, re.I):
        errs.append("index.html 存在内联事件处理器 on*=（会被 CSP 拦截）")
    if re.search(r"https?://", html_txt, re.I):
        errs.append("index.html 存在外部 URL 引用")

    # 检查 game.js 语法
    try:
        chk = subprocess.run(["node", "--check", str(gjs)], capture_output=True, text=True, timeout=10)
        if chk.returncode != 0:
            errs.append("game.js 语法错误: " + (chk.stderr or chk.stdout)[:240])
    except FileNotFoundError:
        pass

    # 安全黑名单
    for pat, msg in FORBIDDEN_PATTERNS:
        m = re.search(pat, js_txt)
        if m:
            errs.append(f"安全审计不通过：{msg}（命中: {m.group(0)[:40]}）")

    # SDK 必填钩子
    for key, msg in REQUIRED_SDK_HINTS:
        if key not in js_txt:
            errs.append(msg)

    # 五语/四语检查
    for lk in ('"zh"', '"en"', '"ko"', '"hi"'):
        if lk not in js_txt and lk.replace('"', "") + ":" not in js_txt:
            errs.append(f"game.js 缺少多语键值 {lk}")

    return errs


def load_csp_rules():
    hp = ROOT / "_headers"
    rules = []
    cur = None
    for line in hp.read_text(encoding="utf-8").splitlines():
        if not line.strip() or line.strip().startswith("#"):
            continue
        if not line.startswith(" "):
            cur = [line.strip(), []]
            rules.append(cur)
        elif cur is not None:
            cur[1].append(line.strip())
    return rules


def csp_for(path: str, rules):
    csp = ""
    for pat, hdrs in rules:
        rx = "^" + re.escape(pat).replace(r"\*", ".*") + "$"
        if re.match(rx, path):
            for h in hdrs:
                if h.startswith("! Content-Security-Policy"):
                    csp = ""
                elif h.startswith("Content-Security-Policy:"):
                    csp = h.split(":", 1)[1].strip()
    return csp


class SandboxServer(http.server.SimpleHTTPRequestHandler):
    rules = []

    def log_message(self, fmt, *args):
        pass

    def end_headers(self):
        p = self.path.split("?", 1)[0]
        c = csp_for(p, self.rules)
        if c:
            self.send_header("Content-Security-Policy", c)
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_GET(self):
        if self.path.startswith("/api/arcade"):
            body = json.dumps({
                "packs": [{"id": "p1", "dai": 1, "coins": 100}, {"id": "p5", "dai": 5, "coins": 550}],
                "prices": {"dai": 1, "ailgns": 865.0, "lgns": 1.25},
                "user": None,
                "board": [{"a": "0x1111111111111111111111111111111111111111", "n": "player1.ailgns", "s": 9999}],
                "stats": {"players": 12, "recharges": 3, "paidDai": 15, "spentCoins": 400, "buys": 14},
            }).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if self.path.startswith("/api/"):
            self.send_response(204)
            self.end_headers()
            return
        super().do_GET()

    def do_POST(self):
        self.send_response(204)
        self.end_headers()


class ThreadSrv(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True
    request_queue_size = 128


def start_local():
    SandboxServer.rules = load_csp_rules()
    h = functools.partial(SandboxServer, directory=str(ROOT))
    srv = ThreadSrv(("127.0.0.1", 0), h)
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    return srv, srv.server_address[1]


def browser_audit(slug: str, capture_cover: bool = False):
    from playwright.sync_api import sync_playwright

    errs = []
    srv, port = start_local()
    base = f"http://127.0.0.1:{port}"
    try:
        with sync_playwright() as pw:
            launch_kw = {"headless": True}
            try:
                browser = pw.chromium.launch(channel="chrome", **launch_kw)
            except Exception:
                browser = pw.chromium.launch(**launch_kw)

            for tag, vp, mob, loc, tz in [
                ("mobile", {"width": 390, "height": 844}, True, "zh-CN", "Asia/Shanghai"),
                ("desktop", {"width": 1280, "height": 900}, False, "zh-CN", "Asia/Shanghai"),
            ]:
                ctx = browser.new_context(viewport=vp, is_mobile=mob, has_touch=mob, locale=loc, timezone_id=tz)
                page = ctx.new_page()
                perr, cerr, badr = [], [], []
                page.on("pageerror", lambda e: perr.append(str(e)[:200]))
                page.on("console", lambda m: cerr.append(m.text[:200]) if m.type == "error" and "Content Security Policy" in m.text else (perr.append(m.text[:200]) if m.type == "error" and re.search(r"TypeError|ReferenceError|SyntaxError", m.text) else None))
                page.on("response", lambda r: badr.append(f"{r.status} {r.url}") if r.url.startswith(base) and r.status >= 400 else None)

                page.goto(f"{base}/play/{slug}/?noredir=1", wait_until="domcontentloaded", timeout=20000)
                page.wait_for_timeout(1500)

                frame = None
                for f in page.frames:
                    if f"/play/g/{slug}/" in (f.url or ""):
                        frame = f
                        break
                if not frame:
                    errs.append(f"[{tag}] 找不到沙箱游戏 iframe")
                    ctx.close()
                    continue

                # 1. 验证安全沙箱（不透明源 origin="null" + 无 window.ethereum + 正常渲染画面）
                sec = frame.evaluate("""() => {
                    const c = document.getElementById('cv') || document.querySelector('canvas');
                    const domBoard = document.querySelector('.game-container, .grid-container, #wrap');
                    const br = domBoard ? domBoard.getBoundingClientRect() : {width: 0, height: 0};
                    return {
                        origin: window.origin,
                        hasEth: typeof window.ethereum !== 'undefined',
                        hasCanvas: !!c,
                        cw: c ? Math.max(c.width, Math.round(c.getBoundingClientRect().width)) : Math.round(br.width),
                        ch: c ? Math.max(c.height, Math.round(c.getBoundingClientRect().height)) : Math.round(br.height)
                    };
                }""")
                if sec["origin"] != "null":
                    errs.append(f"[{tag}] 沙箱隔离失效：origin={sec['origin']}（必须为 null）")
                if sec["hasEth"]:
                    errs.append(f"[{tag}] 沙箱内检测到 window.ethereum 未屏蔽")
                if sec["cw"] < 100 or sec["ch"] < 100:
                    errs.append(f"[{tag}] 游戏主画面未正常渲染：{sec}")

                # 2. 检查画面非纯空白 + 模拟真实操作前后画面变化（网格多点点击 + 主操作按钮 + 拖拽 + 方向键，避免解谜类小目标误杀）
                stage_el = page.locator("#stage").first
                shot1 = stage_el.screenshot()
                changed = False
                box = stage_el.bounding_box()
                if box:
                    # 优先轻点游戏内可见的主操作按钮（排除 .ibtn 付费道具按钮）
                    try:
                        act_btn = frame.locator("button:not(.ibtn)").first
                        if act_btn.count() > 0 and act_btn.is_visible():
                            act_btn.click(timeout=1500)
                            page.wait_for_timeout(250)
                            if stage_el.screenshot() != shot1:
                                changed = True
                    except Exception:
                        pass

                    # 网格多点采样点击（覆盖中心、棋盘/螺丝/炮台/底部操作区）
                    for rx, ry in [(0.50, 0.45), (0.34, 0.40), (0.66, 0.40), (0.50, 0.60), (0.35, 0.62), (0.65, 0.62), (0.50, 0.78)]:
                        page.mouse.click(box["x"] + box["width"] * rx, box["y"] + box["height"] * ry)
                        page.wait_for_timeout(160)
                        if not changed and stage_el.screenshot() != shot1:
                            changed = True
                            break

                    if not changed:
                        page.mouse.move(box["x"] + box["width"] * 0.28, box["y"] + box["height"] * 0.72)
                        page.mouse.down()
                        page.mouse.move(box["x"] + box["width"] * 0.68, box["y"] + box["height"] * 0.42, steps=8)
                        page.mouse.up()
                        page.wait_for_timeout(260)
                        page.keyboard.press("ArrowLeft")
                        page.keyboard.press("ArrowUp")
                        page.keyboard.press("ArrowRight")
                        page.keyboard.press("ArrowDown")
                        page.wait_for_timeout(300)
                shot2 = stage_el.screenshot()
                if shot1 != shot2:
                    changed = True
                if len(shot1) < 1500:
                    errs.append(f"[{tag}] 游戏画面疑为空白（PNG 仅 {len(shot1)} bytes）")
                if not changed:
                    errs.append(f"[{tag}] 交互后游戏画面未变化（可能卡死或未响应输入）")

                # 3. 若尚无 Fal.ai 商业封面图，则截高清 16:10 封面图兜底（绝不覆盖已有商业 3D 封面）
                cov_path = PLAY / "g" / slug / "cover.png"
                if capture_cover and tag == "desktop" and not cov_path.exists():
                    sbox = page.locator("#stage").first.bounding_box()
                    if sbox and sbox["width"] > 200 and sbox["height"] > 200:
                        th = min(sbox["height"], sbox["width"] * 10 / 16)
                        top = sbox["y"] + max(0, (sbox["height"] - th) * 0.42)
                        page.screenshot(path=str(cov_path), clip={"x": sbox["x"], "y": top, "width": sbox["width"], "height": th})
                    else:
                        page.locator("#stage").first.screenshot(path=str(cov_path))

                # 4. 测试道具内购钩子（点击游戏内任意 .ibtn，验证宿主弹出 #arc-buy-modal）
                ibtn = frame.locator(".ibtn").first
                if ibtn.count() > 0:
                    ibtn.click()
                    page.wait_for_timeout(400)
                    modal_open = page.evaluate("() => { const m = document.getElementById('arc-buy-modal'); return !!m && !m.hidden; }")
                    if not modal_open:
                        errs.append(f"[{tag}] 点击游戏道具按钮后宿主未弹出确认弹窗（buyItem 钩子未连通）")
                    else:
                        page.locator("#arc-buy-no").click()
                        page.wait_for_timeout(150)

                if perr:
                    errs.append(f"[{tag}] JS 报错: {perr[:3]}")
                if cerr:
                    errs.append(f"[{tag}] CSP 报错: {cerr[:3]}")
                if badr:
                    errs.append(f"[{tag}] 4xx/5xx 资源错误: {badr[:3]}")
                ctx.close()

            # 5. 检查四语落地页均 200 且无错
            for l in ("en", "ko", "hi"):
                ctx = browser.new_context(viewport={"width": 1280, "height": 900}, locale="en-US")
                page = ctx.new_page()
                lerr = []
                page.on("pageerror", lambda e: lerr.append(str(e)[:150]))
                r = page.goto(f"{base}/play/{l}/{slug}/", wait_until="load", timeout=15000)
                page.wait_for_timeout(800)
                if not r or r.status != 200:
                    errs.append(f"[lang={l}] HTTP 状态异常: {r.status if r else 'none'}")
                if lerr:
                    errs.append(f"[lang={l}] 页面 JS 报错: {lerr}")
                ctx.close()

            browser.close()
    finally:
        srv.shutdown()
    return errs


def audit_game(slug: str, capture_cover: bool = False):
    s_errs = static_audit(slug)
    if s_errs:
        return {"ok": False, "stage": "static", "errors": s_errs}
    b_errs = browser_audit(slug, capture_cover=capture_cover)
    if b_errs:
        return {"ok": False, "stage": "browser", "errors": b_errs}
    return {"ok": True, "stage": "all", "errors": []}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("slug")
    ap.add_argument("--capture-cover", action="store_true")
    args = ap.parse_args()
    res = audit_game(args.slug, capture_cover=args.capture_cover)
    print(json.dumps(res, ensure_ascii=False, indent=2))
    sys.exit(0 if res["ok"] else 1)


if __name__ == "__main__":
    main()
