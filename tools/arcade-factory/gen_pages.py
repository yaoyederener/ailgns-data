#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
🌐 AiLGNS 全自动 AI 游戏厅 · 四语 GEO / SEO 静态页面生成器
从 play/catalog.json 生成：
  - 4 个语种大厅页：/play/、/play/en/、/play/ko/、/play/hi/
  - 每款活跃游戏 4 个独立 GEO/SEO 落地页：/play/<slug>/、/play/en/<slug>/、/play/ko/<slug>/、/play/hi/<slug>/
  - 每页完整注入 Schema.org (VideoGame + FAQPage + BreadcrumbList)、hreflang 互指、OpenGraph cover.png、沙箱 iframe
  - 生成带 xhtml:link 多语互指的 /play/sitemap.xml
"""
import hashlib
import html
import json
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PLAY = ROOT / "play"
ORIGIN = "https://ailgns.dev"
LANGS = ("zh", "en", "ko", "hi")
HTML_LANG = {"zh": "zh-CN", "en": "en", "ko": "ko", "hi": "hi"}
HREFLANG = {"zh": "zh-Hans", "en": "en", "ko": "ko", "hi": "hi"}

HUB_COPY = {
    "zh": {
        "brand": "🎮 AiLGNS 爆款游戏厅",
        "home": "返回 OTC 首页",
        "title": "AiLGNS 爆款小游戏厅 · 全球热门 H5 游戏免下载在线玩（AI 每日上新）",
        "desc": "AI 每天自主研发上线 1～2 款全球最火网页小游戏，手机电脑免下载、无广告直接玩。连钱包免费送 50 乐园币，支持 Anubis 链 DAI / AiLGNS / LGNS 充值道具与冲全球榜。",
        "h1": "🎮 AiLGNS 爆款小游戏厅",
        "sub": "AI 全自动追踪全球热榜、每日自主研发上新 1～2 款爆款玩法。手机电脑零广告免下载秒开，连钱包送 50 乐园币，支持 DAI / AiLGNS / LGNS 三币全站通用。",
        "badges": ["🤖 AI 每日上新 1～2 款", "⚡ 0 下载 · 0 广告秒开", "🎁 连钱包送 50 体验币", "💎 支持 DAI / AiLGNS / LGNS"],
        "cats": [("all", "全部游戏"), ("puzzle", "🧩 消除益智"), ("merge", "🪐 物理合成"), ("arcade", "🕹️ 街机动作"), ("strategy", "♟️ 策略塔防")],
        "playNow": "立即开玩 →",
        "empty": "游戏正在上线中，请稍候刷新。",
        "footer": "AiLGNS 销毁乐园 · AI 爆款小游戏厅。所有游戏运行在强制沙箱隔离环境，保护钱包绝对安全；乐园币仅限游戏内道具与复活消耗，不提现、不转赠。",
        "allGames": "← 全部游戏",
        "howTo": "📖 玩法说明",
        "itemsTitle": "⚡ 游戏内道具（乐园币全站通用）",
        "faqTitle": "❓ 常见问题",
        "coinsUnit": "乐园币",
        "fs": "⛶ 全屏",
        "mute": "🔊 静音",
        "share": "🔗 分享",
        "newTag": "NEW"
    },
    "en": {
        "brand": "🎮 AiLGNS AI Arcade",
        "home": "Back to OTC",
        "title": "AiLGNS AI Arcade · Play Viral HTML5 Mini-Games Free Online (New Daily)",
        "desc": "Play trending browser games built daily by AI — Block Blast, Cosmic Suika Merge & more. Zero downloads, zero ads, instant mobile & desktop play with optional DAI / AiLGNS / LGNS power-ups.",
        "h1": "🎮 AiLGNS AI Arcade",
        "sub": "Autonomous AI game studio launching 1–2 global viral mini-games daily. Play free right in your browser with zero ads — connect an Anubis wallet for 50 free coins & DAI / AiLGNS / LGNS power-ups.",
        "badges": ["🤖 1–2 New AI Games Daily", "⚡ Instant Play · Zero Ads", "🎁 50 Free Coins on Connect", "💎 DAI / AiLGNS / LGNS Supported"],
        "cats": [("all", "All Games"), ("puzzle", "🧩 Puzzle"), ("merge", "🪐 Merge"), ("arcade", "🕹️ Arcade"), ("strategy", "♟️ Strategy")],
        "playNow": "Play Free →",
        "empty": "Games are loading — check back shortly.",
        "footer": "AiLGNS AI Arcade. Every game runs inside a strict opaque-origin sandbox so your wallet stays 100% isolated. Arcade Coins are non-withdrawable in-game points.",
        "allGames": "← All Games",
        "howTo": "📖 How to Play",
        "itemsTitle": "⚡ Power-Ups (Universal Arcade Coins)",
        "faqTitle": "❓ FAQ",
        "coinsUnit": "Coins",
        "fs": "⛶ Fullscreen",
        "mute": "🔊 Mute",
        "share": "🔗 Share",
        "newTag": "NEW"
    },
    "ko": {
        "brand": "🎮 AiLGNS AI 아케이드",
        "home": "OTC 홈",
        "title": "AiLGNS AI 아케이드 · 글로벌 인기 웹 미니게임 무료 플레이 (매일 신작)",
        "desc": "AI가 매일 1~2종씩 선보이는 글로벌 인기 HTML5 미니게임! 블록 블래스트, 우주 수박 합치기 등을 설치·광고 없이 무료로 즐기고 DAI / AiLGNS / LGNS로 랭킹에 도전하세요.",
        "h1": "🎮 AiLGNS AI 아케이드",
        "sub": "AI가 글로벌 트렌드를 분석해 매일 1~2종의 인기 미니게임을 자동 출시합니다. 설치·광고 없이 무료 플레이, 지갑 연결 시 50코인 무료 증정 및 DAI / AiLGNS / LGNS 지원.",
        "badges": ["🤖 매일 AI 신작 1~2종", "⚡ 무설치 · 무광고 즉시 플레이", "🎁 첫 연결 50 무료 코인", "💎 DAI / AiLGNS / LGNS 지원"],
        "cats": [("all", "전체"), ("puzzle", "🧩 퍼즐"), ("merge", "🪐 합치기"), ("arcade", "🕹️ 아케이드"), ("strategy", "♟️ 전략")],
        "playNow": "바로 플레이 →",
        "empty": "게임을 준비 중입니다.",
        "footer": "AiLGNS AI 아케이드. 모든 게임은 강력한 샌드박스 격리 환경에서 실행되어 지갑을 안전하게 보호합니다. 아케이드 코인은 게임 전용 포인트이며 출금 불가입니다.",
        "allGames": "← 전체 게임",
        "howTo": "📖 플레이 방법",
        "itemsTitle": "⚡ 게임 아이템 (전 게임 공용 코인)",
        "faqTitle": "❓ 자주 묻는 질문",
        "coinsUnit": "코인",
        "fs": "⛶ 전체화면",
        "mute": "🔊 음소거",
        "share": "🔗 공유",
        "newTag": "NEW"
    },
    "hi": {
        "brand": "🎮 AiLGNS AI आर्केड",
        "home": "OTC होम",
        "title": "AiLGNS AI आर्केड · बिना डाउनलोड मुफ्त ऑनलाइन वायरल वेब गेम (रोज़ नए गेम)",
        "desc": "AI द्वारा रोज़ बनाए जाने वाले 1–2 सबसे लोकप्रिय HTML5 वेब गेम खेलें — ब्लॉक ब्लास्ट, कॉस्मिक सुइका मर्ज आदि। मुफ्त खेलें, वॉलेट जोड़ने पर 50 कॉइन मुफ्त और DAI / AiLGNS / LGNS सपोर्ट।",
        "h1": "🎮 AiLGNS AI आर्केड",
        "sub": "AI हर दिन दुनिया के सबसे ट्रेंडिंग 1–2 नए मिनी-गेम लॉन्च करता है। मोबाइल और कंप्यूटर पर बिना विज्ञापन मुफ्त खेलें — वॉलेट जोड़ें और 50 मुफ्त कॉइन पाएं।",
        "badges": ["🤖 रोज़ 1–2 नए AI गेम", "⚡ बिना डाउनलोड · बिना विज्ञापन", "🎁 वॉलेट पर 50 मुफ्त कॉइन", "💎 DAI / AiLGNS / LGNS सपोर्ट"],
        "cats": [("all", "सभी गेम"), ("puzzle", "🧩 पज़ल"), ("merge", "🪐 मर्ज"), ("arcade", "🕹️ आर्केड"), ("strategy", "♟️ रणनीति")],
        "playNow": "मुफ्त खेलें →",
        "empty": "गेम जल्द उपलब्ध होंगे।",
        "footer": "AiLGNS AI आर्केड। हर गेम सख्त सैंडबॉक्स आइसोलेशन में चलता है जिससे आपका वॉलेट 100% सुरक्षित रहता है। आर्केड कॉइन केवल इन-गेम उपयोग के लिए हैं।",
        "allGames": "← सभी गेम",
        "howTo": "📖 कैसे खेलें",
        "itemsTitle": "⚡ पावर-अप (सभी गेम में चलने वाले कॉइन)",
        "faqTitle": "❓ सामान्य प्रश्न",
        "coinsUnit": "कॉइन",
        "fs": "⛶ फुलस्क्रीन",
        "mute": "🔊 म्यूट",
        "share": "🔗 शेयर",
        "newTag": "NEW"
    }
}


def file_ver(p: Path) -> str:
    if not p.exists():
        return "v1"
    return hashlib.sha256(p.read_bytes()).hexdigest()[:10]


def slug_tok(slug: str) -> str:
    return hashlib.sha1(slug.encode("utf-8")).hexdigest()[:6]


def hub_path(lang: str) -> str:
    return "/play/" if lang == "zh" else f"/play/{lang}/"


def game_path(lang: str, slug: str) -> str:
    return f"/play/{slug}/" if lang == "zh" else f"/play/{lang}/{slug}/"


def pick_l(obj, lang: str, fallback=""):
    if isinstance(obj, dict):
        return obj.get(lang) or obj.get("en") or obj.get("zh") or fallback
    return obj if obj is not None else fallback


def hreflang_tags(path_fn) -> str:
    lines = [f'<link rel="alternate" hreflang="{HREFLANG[l]}" href="{ORIGIN}{path_fn(l)}">' for l in LANGS]
    lines.append(f'<link rel="alternate" hreflang="x-default" href="{ORIGIN}{path_fn("en")}">')
    return "\n".join(lines)


def json_ld(obj) -> str:
    s = json.dumps(obj, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
    return '<script type="application/ld+json">' + s + "</script>"


def render_hub(lang: str, games: list, css_v: str, js_v: str) -> str:
    c = HUB_COPY[lang]
    canon = ORIGIN + hub_path(lang)
    cat_btns = "".join(
        f'<button type="button" data-cat="{k}"' + (' class="on"' if k == "all" else "") + f'>{html.escape(v)}</button>'
        for k, v in c["cats"]
    )
    cards = []
    item_list = []
    for idx, g in enumerate(games, start=1):
        slug = g["slug"]
        title = pick_l(g["title"], lang, slug)
        tag = pick_l(g["tagline"], lang, "")
        url = game_path(lang, slug)
        cov_path = PLAY / "g" / slug / "cover.png"
        cov = f"/play/g/{slug}/cover.png?v={file_ver(cov_path)}" if cov_path.exists() else "/favicon.png"
        cat = g.get("category", "arcade")
        cat_label = dict(c["cats"]).get(cat, cat)
        is_new = idx <= 2
        new_badge = f'<span class="gcard-new">{html.escape(c["newTag"])}</span>' if is_new else ""
        cards.append(
            f'<a class="gcard" href="{url}" data-cat="{html.escape(cat)}">'
            f'<div class="gcard-cover"><img src="{cov}" alt="{html.escape(title)}" loading="lazy" decoding="async">'
            f'<span class="gcard-badge">{html.escape(cat_label)}</span>'
            f'{new_badge}</div>'
            f'<div class="gcard-body"><h2>{html.escape(title)}</h2><p>{html.escape(tag)}</p>'
            f'<div class="gcard-ft"><span class="gcard-date">{html.escape(g.get("date", ""))}</span>'
            f'<span class="gcard-go">{html.escape(c["playNow"])}</span></div></div></a>'
        )
        item_list.append({
            "@type": "ListItem",
            "position": idx,
            "url": ORIGIN + url,
            "name": title
        })
    grid_html = f'<div class="grid">{"".join(cards)}</div>' if cards else f'<div class="gone">{html.escape(c["empty"])}</div>'
    ld = json_ld({
        "@context": "https://schema.org",
        "@type": "CollectionPage",
        "name": c["title"],
        "description": c["desc"],
        "url": canon,
        "inLanguage": HTML_LANG[lang],
        "mainEntity": {
            "@type": "ItemList",
            "numberOfItems": len(item_list),
            "itemListElement": item_list
        }
    })
    return f'''<!doctype html>
<html lang="{HTML_LANG[lang]}" data-page="list" data-slug="" data-tok="" data-lang="{lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>{html.escape(c["title"])}</title>
<meta name="description" content="{html.escape(c["desc"])}">
<link rel="canonical" href="{canon}">
{hreflang_tags(hub_path)}
<meta name="robots" content="index,follow,max-image-preview:large">
<meta property="og:type" content="website">
<meta property="og:site_name" content="AiLGNS">
<meta property="og:title" content="{html.escape(c["title"])}">
<meta property="og:description" content="{html.escape(c["desc"])}">
<meta property="og:url" content="{canon}">
<meta name="theme-color" content="#7c3aed">
<link rel="icon" href="/favicon.png">
<link rel="stylesheet" href="/play/play.css?v={css_v}">
{ld}
</head>
<body>
<div class="wrap">
  <nav class="top">
    <a class="top-brand" href="{hub_path(lang)}">{html.escape(c["brand"])}</a>
    <a class="top-back" href="/">{html.escape(c["home"])}</a>
    <span class="sp"></span>
    <div class="arc-wal" id="arc-wal-bar"></div>
    <div class="arc-lang" id="arc-lang-sw" role="group" aria-label="Language"></div>
  </nav>
  <section class="hero">
    <h1>{html.escape(c["h1"])}</h1>
    <p class="sub">{html.escape(c["sub"])}</p>
    <div class="hero-badges">{"".join(f"<span>{html.escape(b)}</span>" for b in c["badges"])}</div>
  </section>
  <div class="cats" id="arc-cats">{cat_btns}</div>
  {grid_html}
  <footer>{html.escape(c["footer"])}</footer>
</div>
<script src="/play/arcade-shell.js?v={js_v}" defer></script>
</body>
</html>
'''


def render_game(lang: str, g: dict, css_v: str, js_v: str) -> str:
    c = HUB_COPY[lang]
    slug = g["slug"]
    tok = slug_tok(slug)
    title = pick_l(g["title"], lang, slug)
    tagline = pick_l(g["tagline"], lang, "")
    desc = pick_l(g["desc"], lang, tagline)
    page_title = f"{title} · {c['brand']}"
    canon = ORIGIN + game_path(lang, slug)
    cov_path = PLAY / "g" / slug / "cover.png"
    og_img = f"{ORIGIN}/play/g/{slug}/cover.png" if cov_path.exists() else f"{ORIGIN}/favicon.png"
    game_v = file_ver(PLAY / "g" / slug / "game.js")
    game_src = f"/play/g/{slug}/index.html?v={game_v}"

    howto = pick_l(g.get("howTo"), lang, []) or []
    howto_li = "".join(f"<li>{html.escape(str(x))}</li>" for x in howto)

    items = g.get("items") or []
    items_html = "".join(
        f'<div class="item-pill"><span>{html.escape(pick_l(it.get("name"), lang, it.get("id", "")))}</span>'
        f'<b>🪙 {int(it.get("cost", 10))} {html.escape(c["coinsUnit"])}</b></div>'
        for it in items
    )

    faqs = pick_l(g.get("faq"), lang, []) or []
    faq_html = "".join(
        f'<details open><summary>{html.escape(f["q"])}</summary><p>{html.escape(f["a"])}</p></details>'
        for f in faqs
    )

    ld_game = json_ld({
        "@context": "https://schema.org",
        "@type": "VideoGame",
        "name": title,
        "description": desc,
        "url": canon,
        "image": og_img,
        "inLanguage": ["zh-CN", "zh-TW", "en", "ko", "hi"],
        "genre": g.get("category", "Arcade"),
        "gamePlatform": ["Web Browser", "Mobile Web", "Desktop Web"],
        "applicationCategory": "Game",
        "operatingSystem": "Any",
        "datePublished": g.get("date", "2026-12-03"),
        "author": {"@type": "Organization", "name": "AiLGNS", "url": ORIGIN},
        "offers": {"@type": "Offer", "price": "0", "priceCurrency": "USD", "availability": "https://schema.org/InStock"}
    })
    ld_crumb = json_ld({
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
            {"@type": "ListItem", "position": 1, "name": "AiLGNS", "item": ORIGIN + "/"},
            {"@type": "ListItem", "position": 2, "name": c["brand"], "item": ORIGIN + hub_path(lang)},
            {"@type": "ListItem", "position": 3, "name": title, "item": canon}
        ]
    })
    ld_faq = json_ld({
        "@context": "https://schema.org",
        "@type": "FAQPage",
        "mainEntity": [
            {"@type": "Question", "name": f["q"], "acceptedAnswer": {"@type": "Answer", "text": f["a"]}}
            for f in faqs
        ]
    }) if faqs else ""

    stage_cls = "stage wide" if g.get("wide") else "stage"

    return f'''<!doctype html>
<html lang="{HTML_LANG[lang]}" data-page="game" data-slug="{html.escape(slug)}" data-tok="{tok}" data-lang="{lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>{html.escape(page_title)}</title>
<meta name="description" content="{html.escape(desc[:180])}">
<link rel="canonical" href="{canon}">
{hreflang_tags(lambda l: game_path(l, slug))}
<meta name="robots" content="index,follow,max-image-preview:large">
<meta property="og:type" content="website">
<meta property="og:site_name" content="AiLGNS">
<meta property="og:title" content="{html.escape(page_title)}">
<meta property="og:description" content="{html.escape(tagline)}">
<meta property="og:url" content="{canon}">
<meta property="og:image" content="{og_img}">
<meta name="theme-color" content="#7c3aed">
<link rel="icon" href="/favicon.png">
<link rel="stylesheet" href="/play/play.css?v={css_v}">
{ld_game}
{ld_crumb}
{ld_faq}
</head>
<body>
<div class="wrap">
  <nav class="top">
    <a class="top-back" href="{hub_path(lang)}">{html.escape(c["allGames"])}</a>
    <a class="top-back" href="/">{html.escape(c["home"])}</a>
    <span class="sp"></span>
    <div class="arc-wal" id="arc-wal-bar"></div>
    <div class="arc-lang" id="arc-lang-sw" role="group" aria-label="Language"></div>
  </nav>
  <div class="ghead">
    <h1>{html.escape(title)}</h1>
    <div class="ghead-acts">
      <button type="button" class="arc-btn" id="arc-mute-btn">{html.escape(c["mute"])}</button>
      <button type="button" class="arc-btn" id="arc-share-btn">{html.escape(c["share"])}</button>
      <button type="button" class="arc-btn" id="arc-fs-btn">{html.escape(c["fs"])}</button>
    </div>
  </div>
  <div class="{stage_cls}" id="stage">
    <iframe id="game" title="{html.escape(title)}" sandbox="allow-scripts allow-pointer-lock" allow="" referrerpolicy="no-referrer" data-src="{game_src}"></iframe>
  </div>
  <div class="cols">
    <section class="card">
      <h3>{html.escape(c["howTo"])}</h3>
      <p>{html.escape(desc)}</p>
      <ul>{howto_li}</ul>
      {f'<h3>{html.escape(c["itemsTitle"])}</h3><div class="items-list">{items_html}</div>' if items_html else ''}
    </section>
    <aside class="card" id="arc-lb"></aside>
  </div>
  {f'<section class="card faq-box"><h3>{html.escape(c["faqTitle"])}</h3>{faq_html}</section>' if faq_html else ''}
  <footer>{html.escape(c["footer"])}</footer>
</div>
<script src="/play/arcade-shell.js?v={js_v}" defer></script>
</body>
</html>
'''


def render_sitemap(games: list) -> str:
    entries = []
    # 4 hub URLs
    for l in LANGS:
        alts = "".join(
            f'    <xhtml:link rel="alternate" hreflang="{HREFLANG[al]}" href="{ORIGIN}{hub_path(al)}"/>\n'
            for al in LANGS
        )
        entries.append(f'  <url>\n    <loc>{ORIGIN}{hub_path(l)}</loc>\n{alts}  </url>')
    # 4 URLs per game
    for g in games:
        slug = g["slug"]
        lastmod = g.get("date", "2026-12-03")
        for l in LANGS:
            alts = "".join(
                f'    <xhtml:link rel="alternate" hreflang="{HREFLANG[al]}" href="{ORIGIN}{game_path(al, slug)}"/>\n'
                for al in LANGS
            )
            entries.append(
                f'  <url>\n    <loc>{ORIGIN}{game_path(l, slug)}</loc>\n'
                f'    <lastmod>{html.escape(lastmod)}</lastmod>\n{alts}  </url>'
            )
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" '
        'xmlns:xhtml="http://www.w3.org/1999/xhtml">\n'
        + "\n".join(entries)
        + '\n</urlset>\n'
    )


def build_all():
    cat = json.loads((PLAY / "catalog.json").read_text(encoding="utf-8"))
    active = [g for g in (cat.get("games") or []) if g.get("status", "active") == "active"]
    # 最新在前
    active.sort(key=lambda g: (g.get("date", ""), g.get("slug", "")), reverse=True)
    css_v = file_ver(PLAY / "play.css")
    js_v = file_ver(PLAY / "arcade-shell.js")

    written = 0
    for l in LANGS:
        hp = PLAY / ("" if l == "zh" else l) / "index.html"
        hp.parent.mkdir(parents=True, exist_ok=True)
        hp.write_text(render_hub(l, active, css_v, js_v), encoding="utf-8")
        written += 1
        for g in active:
            gp = PLAY / ("" if l == "zh" else l) / g["slug"] / "index.html"
            gp.parent.mkdir(parents=True, exist_ok=True)
            gp.write_text(render_game(l, g, css_v, js_v), encoding="utf-8")
            written += 1

    (PLAY / "sitemap.xml").write_text(render_sitemap(active), encoding="utf-8")
    print(f"arcade-pages ok: {len(active)} 款活跃游戏 -> {written} 个四语 GEO 静态页 + play/sitemap.xml")


if __name__ == "__main__":
    build_all()
