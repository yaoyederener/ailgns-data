#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
📱 捕获无客服浮窗、零遮挡的纯净官网手机实机截图（供 Nano Banana 3 Edit 像素级融合进真机屏幕）

用法：
  ~/.ailgns-tutorial-studio/venv/bin/python ui_capture.py --topic lp_carpool --lang zh --out /tmp/ui_lp.png
"""
import argparse
import os
from playwright.sync_api import sync_playwright
from catalog import SITE_URL, get_topic


def capture_clean_ui(route: str, lang: str, out_path: str) -> str:
    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    locale = {"zh": "zh-CN", "en": "en-US", "ko": "ko-KR", "hi": "hi-IN"}.get(lang, "zh-CN")
    with sync_playwright() as p:
        b = p.chromium.launch(channel="chrome", headless=True)
        ctx = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, locale=locale)
        page = ctx.new_page()
        page.goto(f"{SITE_URL}/{route}", wait_until="domcontentloaded")
        page.evaluate(f"localStorage.setItem('ail_lang', '{lang}')")
        page.reload(wait_until="domcontentloaded")
        page.wait_for_timeout(3200)
        page.evaluate("""() => {
          document.querySelectorAll('body > *').forEach(el => {
            const st = getComputedStyle(el);
            if (st.position === 'fixed' && el.id !== 'top' && !el.classList.contains('topbar')) {
              const r = el.getBoundingClientRect();
              if (r.top > 380) el.style.display = 'none';
            }
          });
          document.querySelectorAll('[class*="chat"],[id*="chat"],[class*="kf"]').forEach(el => {
            if (getComputedStyle(el).position === 'fixed') el.style.display = 'none';
          });
        }""")
        page.screenshot(path=out_path)
        ctx.close()
        b.close()
    return out_path


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--topic", required=True)
    ap.add_argument("--lang", default="zh")
    ap.add_argument("--out", required=True)
    args = ap.parse_args()
    t = get_topic(args.topic)
    p = capture_clean_ui(t["route"], args.lang, args.out)
    print("Captured clean UI:", p)


if __name__ == "__main__":
    main()
