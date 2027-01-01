#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
上线前本地全链路自检（站长 2026-12-02 铁律：上线之前先检测，没有任何问题之后再推送）

用法：
  ~/.ailgns-tutorial-studio/venv/bin/python tools/prepush_check.py
  # 或跳过重新打包、直接测当前本地 dist：
  ~/.ailgns-tutorial-studio/venv/bin/python tools/prepush_check.py --skip-build

检查内容：
  1. 运行 python3 tools/build.py（含 JS 语法、地址登记、CSP 禁止项、全部 dist 版本章 & AIL_CORE & AIL_LOADED 一致性）
  2. 起本地 HTTP 服务并带上与 _headers 一致的 CSP 响应头（/api/* 透传正式站只读 GET 数据，失败自动兜底空 JSON）
  3. 真实 Chrome 无头浏览器同时验证「电脑端 1280×900」与「手机端 390×844」：
     - AIL_CORE === AIL_BOOT_CORE，bootSkew === false
     - 打开「☰ 更多」检查桌面/手机抽屉布局（电脑端与手机端统一隐藏抽屉内 logo 和连接钱包；已删栏目不出现）
     - 展开所有抽屉分组，逐一进入每个菜单项 + 核心路由，确认 0 程序报错、0 CSP 拦截、0 dist 加载失败、0「页面没加载出来/提示刷新」
     - 验证 [data-reload] 刷新按钮点击可正常带 ?v= 重新加载且无 CSP 拦截
"""
import argparse
import functools
import http.server
import os
import re
import socketserver
import subprocess
import sys
import threading
import time
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(ROOT)


def load_global_csp():
    headers_path = os.path.join(ROOT, "_headers")
    if not os.path.exists(headers_path):
        return ""
    for line in open(headers_path, encoding="utf-8"):
        s = line.strip()
        if s.startswith("Content-Security-Policy:"):
            return s.split(":", 1)[1].strip()
    return ""


class LocalHandler(http.server.SimpleHTTPRequestHandler):
    csp = ""

    def log_message(self, fmt, *args):
        pass

    def end_headers(self):
        if self.csp:
            self.send_header("Content-Security-Policy", self.csp)
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_GET(self):
        if self.path.startswith("/api/"):
            try:
                req = urllib.request.Request(
                    "https://ailgns.dev" + self.path,
                    headers={"User-Agent": "ailgns-prepush-check/1.0"},
                )
                with urllib.request.urlopen(req, timeout=8) as resp:
                    body = resp.read()
                    ct = resp.headers.get("content-type", "application/json; charset=utf-8")
                    self.send_response(resp.status)
                    self.send_header("Content-Type", ct)
                    self.send_header("Content-Length", str(len(body)))
                    self.end_headers()
                    self.wfile.write(body)
                    return
            except (BrokenPipeError, ConnectionResetError):
                return
            except Exception:
                try:
                    body = b"{}"
                    self.send_response(200)
                    self.send_header("Content-Type", "application/json; charset=utf-8")
                    self.send_header("Content-Length", str(len(body)))
                    self.end_headers()
                    self.wfile.write(body)
                except (BrokenPipeError, ConnectionResetError):
                    pass
                return
        if self.path == "/app" or self.path.startswith("/app?"):
            self.path = "/app.html"
        try:
            super().do_GET()
        except (BrokenPipeError, ConnectionResetError):
            pass

    def do_POST(self):
        try:
            body = b'{"ok":true}'
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass


class ThreadedTCPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def start_server():
    csp = load_global_csp()
    handler = functools.partial(LocalHandler, directory=ROOT)
    LocalHandler.csp = csp
    srv = ThreadedTCPServer(("127.0.0.1", 0), handler)
    port = srv.server_address[1]
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    return srv, port


PROGRAM_RE = re.compile(
    r"TypeError|ReferenceError|SyntaxError|RangeError|is not defined|is not a function|"
    r"Cannot read|Cannot set|Unexpected token|Content Security Policy|Refused to execute",
    re.I,
)
NOISE_RE = re.compile(
    r"Failed to fetch|Load failed|NetworkError|ERR_|AbortError|timeout|timed out|"
    r"ResizeObserver|No EVM wallet|ServiceWorker|play\(\)|NotAllowedError|cloudflareinsights",
    re.I,
)


def run_browser_check(base_url):
    from playwright.sync_api import sync_playwright

    all_problems = []

    def check_one(pw, name, vp, mobile):
        browser = pw.chromium.launch(headless=True, channel="chrome")
        ctx = browser.new_context(viewport=vp, is_mobile=mobile, has_touch=mobile, locale="zh-CN")
        page = ctx.new_page()
        page_errs = []
        csp_errs = []
        bad_dist = []

        def on_pageerr(e):
            s = str(e)[:240]
            if not NOISE_RE.search(s):
                page_errs.append(s)

        def on_console(m):
            if m.type == "error":
                t = m.text[:240]
                if "Content Security Policy" in t or "Refused to execute" in t:
                    csp_errs.append(t)
                elif PROGRAM_RE.search(t) and not NOISE_RE.search(t):
                    page_errs.append(t)

        def on_response(r):
            if r.url.startswith(base_url + "/dist/") and r.status >= 400:
                bad_dist.append(f"{r.status} {r.url}")

        page.on("pageerror", on_pageerr)
        page.on("console", on_console)
        page.on("response", on_response)

        page.goto(f"{base_url}/?v={int(time.time()*1000)}#/", wait_until="domcontentloaded", timeout=25000)
        page.wait_for_timeout(2000)

        init = page.evaluate("""() => ({
            build: window.AIL_BUILD || '',
            bootCore: window.AIL_BOOT_CORE || '',
            core: window.AIL_CORE || '',
            bundlesCount: window.AIL_BUNDLES ? Object.keys(window.AIL_BUNDLES).length : 0
        })""")
        print(f"\n=== [{name}] INIT === {init}")
        if not init["build"] or not init["core"] or init["core"] != init["bootCore"]:
            all_problems.append(f"[{name}] 版本不一致: {init}")
        if init["bundlesCount"] < 10:
            all_problems.append(f"[{name}] AIL_BUNDLES 未正常加载: {init}")

        more_btn = page.locator("button:has-text('更多'), .tab-more, #btn-more, [data-dw-open]").first
        if more_btn.count() == 0:
            all_problems.append(f"[{name}] 找不到「更多」抽屉按钮")
            browser.close()
            return

        more_btn.click()
        page.wait_for_timeout(450)
        drawer = page.evaluate("""() => {
            const dw = document.querySelector('.dw, #drawer, .drawer');
            const logo = document.querySelector('.dw-top .hx-logo');
            const wal = document.querySelector('.dw-wallet');
            const txt = dw ? dw.innerText : '';
            return {
                open: !!dw && getComputedStyle(dw).display !== 'none',
                logoVis: !!logo && getComputedStyle(logo).display !== 'none',
                walVis: !!wal && getComputedStyle(wal).display !== 'none',
                hasRemoved: /创世销毁|大逃杀|商户合作|商务合作|每日熄灯|互助保障|宣传海报|交流群|AI 资讯|链上广场|一键发币|aiswap|美股闪兑|极速预言|斗地主|掼蛋|麻将/.test(txt)
            };
        }""")
        print(f"[{name}] DRAWER: {drawer}")
        if not drawer["open"]:
            all_problems.append(f"[{name}] 抽屉打开失败")
        if drawer["logoVis"] or drawer["walVis"]:
            all_problems.append(f"[{name}] 电脑/手机端抽屉均应隐藏 logo 和连接钱包，实际: {drawer}")
        if drawer["hasRemoved"]:
            all_problems.append(f"[{name}] 抽屉里仍包含已下线栏目")

        # 展开所有「更多 N」折叠项（如交易和销毁乐园里的折叠项）
        for _ in range(5):
            btns = page.locator(".dw [data-more]").all()
            clicked = False
            for btn in btns:
                try:
                    if "更多" in (btn.inner_text() or ""):
                        btn.click()
                        page.wait_for_timeout(150)
                        clicked = True
                        break
                except Exception:
                    pass
            if not clicked:
                break
        page.wait_for_timeout(200)
        all_links = page.evaluate(
            """() => Array.from(document.querySelectorAll('.dw a[href^="#/"]')).map(a => [a.getAttribute('href'), (a.innerText||'').trim().replace(/\\s+/g,' ')])"""
        )
        xbtn = page.locator(".dw-x").first
        if xbtn.count() > 0:
            try:
                xbtn.click()
            except Exception:
                pass
        page.wait_for_timeout(150)

        # 合并顶部导航核心主路由 + 所有抽屉菜单项（含折叠项）
        seen = set()
        routes = []
        core_nav = [("#/otc", "OTC"), ("#/lpmatch", "LP拼车"), ("#/lp2", "AiLGNS 共赢专车"), ("#/lp2/team", "共赢专车·专属社区"), ("#/usdt", "跨链桥"), ("#/cnh", "合规出金"), ("#/earn", "流动性"), ("#/turbine", "涡轮助手"), ("#/power", "抢算力"), ("#/names", "域名"), ("#/oracle", "预测"), ("#/calc", "收益计算器"), ("#/app", "App"), ("#/inbox", "收件箱"), ("#/feedback", "工单"), ("#/stocks", "美股闪兑"), ("#/fast", "极速预言")]
        for href, label in core_nav + all_links:
            if href not in seen:
                seen.add(href)
                routes.append((href, label))

        print(f"[{name}] 逐一检查 {len(routes)} 个页面...")
        route_fails = []
        for href, label in routes:
            page.evaluate("(h) => { location.hash = h; }", href)
            page.wait_for_timeout(700)
            st = page.evaluate("""() => {
                const txt = (document.querySelector('#app') || document.body).innerText || '';
                const badExp = Array.from(document.querySelectorAll('a[href*="browser.anubispace.org"]')).map(a => a.getAttribute('href'));
                return {
                    len: txt.replace(/\\s+/g, '').length,
                    failCard: /页面没加载出来|点这里刷新|正在自动重试/.test(txt),
                    loadingOnly: /^⏳\\s*加载中…$/.test(txt.trim()),
                    badExp,
                    head: txt.trim().slice(0, 50).replace(/\\n+/g, ' ')
                };
            }""")
            for wait_ms in (1800, 3000):
                if not (st["failCard"] or st["loadingOnly"] or st["len"] < 15):
                    break
                page.wait_for_timeout(wait_ms)
                st = page.evaluate("""() => {
                    const txt = (document.querySelector('#app') || document.body).innerText || '';
                    const badExp = Array.from(document.querySelectorAll('a[href*="browser.anubispace.org"]')).map(a => a.getAttribute('href'));
                    return {
                        len: txt.replace(/\\s+/g, '').length,
                        failCard: /页面没加载出来|点这里刷新|正在自动重试/.test(txt),
                        loadingOnly: /^⏳\\s*加载中…$/.test(txt.trim()),
                        badExp,
                        head: txt.trim().slice(0, 50).replace(/\\n+/g, ' ')
                    };
                }""")
            if st["badExp"]:
                route_fails.append(f"{href} ({label}) 仍含官方区块浏览器外链: {st['badExp']}")
            ok = not (st["failCard"] or st["loadingOnly"] or st["len"] < 15 or st["badExp"])
            mark = "✅" if ok else "❌"
            print(f"  {mark} {href:16s} ({label[:14]:14s}) len={st['len']:4d} head={st['head'][:38]!r}")
            if not ok:
                route_fails.append(f"{href} ({label}): {st}")

        # 验证已加载的所有懒加载包版本章严格一致
        loaded_check = page.evaluate("""() => {
            const bad = [];
            const L = window.AIL_LOADED || {}, B = window.AIL_BUNDLES || {};
            for (const k of Object.keys(L)) {
                const u = B[k] || '';
                const want = (u.split('v=')[1] || '').split('&')[0];
                if (want && L[k] !== want) bad.push([k, want, L[k]]);
            }
            return { loadedKeys: Object.keys(L).length, bad };
        }""")
        if loaded_check["bad"]:
            all_problems.append(f"[{name}] 懒加载包版本不一致: {loaded_check['bad']}")

        # 验证 [data-reload] 刷新链接在严格 CSP 下可触发真实刷新（携带 ?v= 且不被 CSP 拦截）
        reload_reqs = []
        page.on("request", lambda r: reload_reqs.append(r.url) if r.resource_type == "document" else None)
        page.evaluate("""() => {
            window.__beforeReloadMarker = 1;
            const a = document.createElement('a');
            a.href = '/';
            a.setAttribute('data-reload', '');
            a.id = '__test_reload_btn';
            a.textContent = 'test-reload';
            a.style.cssText = 'position:fixed;top:50%;left:50%;z-index:2147483647;padding:6px 10px;background:#fff;color:#000';
            document.body.appendChild(a);
        }""")
        with page.expect_navigation(timeout=10000):
            page.locator("#__test_reload_btn").click()
        page.wait_for_timeout(400)
        still_old = page.evaluate("() => !!window.__beforeReloadMarker")
        has_v_req = any("?v=" in u for u in reload_reqs)
        if still_old or not has_v_req:
            all_problems.append(f"[{name}] [data-reload] 点击未触发带 ?v= 的真实刷新: still_old={still_old} reqs={reload_reqs}")
        else:
            print(f"  ✅ [data-reload] 真实刷新生效（请求带 ?v=，未被 CSP 拦截）")

        if route_fails:
            all_problems.extend([f"[{name}] 页面异常: {x}" for x in route_fails])
        if page_errs:
            all_problems.extend([f"[{name}] JS 报错: {x}" for x in page_errs[:5]])
        if csp_errs:
            all_problems.extend([f"[{name}] CSP 拦截: {x}" for x in csp_errs[:5]])
        if bad_dist:
            all_problems.extend([f"[{name}] dist 资源失败: {x}" for x in bad_dist[:5]])

        print(
            f"[{name}] 小结: 路由={len(routes)} 失败={len(route_fails)} "
            f"已验证懒包={loaded_check['loadedKeys']} JS错={len(page_errs)} CSP错={len(csp_errs)} dist错={len(bad_dist)}"
        )
        browser.close()

    with sync_playwright() as pw:
        check_one(pw, "DESKTOP 1280x900", {"width": 1280, "height": 900}, False)
        check_one(pw, "MOBILE 390x844", {"width": 390, "height": 844}, True)

    return all_problems


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--skip-build", action="store_true")
    args = ap.parse_args()

    if not args.skip_build:
        print(">>> [1/2] 运行 python3 tools/build.py 打包并做静态+版本章+CSP自检...")
        rc = subprocess.run([sys.executable, "tools/build.py"], cwd=ROOT).returncode
        if rc != 0:
            sys.exit(rc)

    print("\n>>> [2/2] 启动本地带 CSP 响应头服务 + 真实 Chrome 桌面/手机全链路自检...")
    srv, port = start_server()
    try:
        problems = run_browser_check(f"http://127.0.0.1:{port}")
    finally:
        srv.shutdown()

    if problems:
        print("\n❌ 本地自检未通过（禁止推送上线）：")
        for p in problems:
            print("  -", p)
        sys.exit(1)

    print("\n✅ 本地全链路自检 100% 通过（桌面端 + 手机端 + CSP + 版本章 + 全部抽屉菜单均正常），可以安全推送！")


if __name__ == "__main__":
    main()
