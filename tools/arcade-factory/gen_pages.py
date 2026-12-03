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
INVITE_URL = "https://awakehelix.io/#/community?ref=0x5505d382bf5D705c5D3Ec0cBFc17a3DDe394B322"
LANGS = ("zh", "en", "ko", "hi")
HTML_LANG = {"zh": "zh-CN", "en": "en", "ko": "ko", "hi": "hi"}
HREFLANG = {"zh": "zh-Hans", "en": "en", "ko": "ko", "hi": "hi"}

HUB_COPY = {
    "zh": {
        "brand": "🎮 AiLGNS 爆款游戏厅",
        "home": "返回 OTC 首页",
        "title": "AiLGNS 爆款小游戏厅 · X 实时热榜 & 全球高分 H5 爽游免费玩（AI 每日上新）",
        "desc": "双引擎 AI 游戏工作室：每日自动追踪 X 实时热榜与全球高分开源大作，每天上新 3～5 款真正好玩的肉鸽割草、扑克肉鸽、动作弹幕与经典神作。免下载零广告，支持 Anubis 链 DAI / AiLGNS / LGNS。",
        "h1": "🎮 AiLGNS 爆款小游戏厅",
        "sub": "S 级商业画质 + 钱包永久云存档 + 高爽感成瘾玩法，AI 工作室每日精造 1～2 款真爆款。零广告免下载秒开，连钱包送 50 乐园币，支持 DAI / AiLGNS / LGNS 全站通用。",
        "badges": ["👑 S 级商业画质", "💾 钱包永久云存档", "🎁 连钱包送 50 体验币", "💎 支持 DAI / AiLGNS / LGNS"],
        "cats": [("all", "全部游戏"), ("x-trend", "🔥 X 热榜"), ("arcade", "⚔️ 动作肉鸽"), ("strategy", "🃏 卡牌策略"), ("classic", "🏆 开源经典"), ("puzzle", "🧩 消除益智"), ("merge", "🪐 物理合成")],
        "playNow": "立即开玩 →",
        "empty": "游戏正在上线中，请稍候刷新。",
        "footer": "AiLGNS 销毁乐园 · AI 爆款小游戏厅。所有游戏运行在强制沙箱隔离环境，保护钱包绝对安全；乐园币仅限游戏内道具与复活消耗，不提现、不转赠。",
        "joinCta": "🚀 通过官方邀请链接注册 AWAKE HELIX / AiLGNS 社区 →",
        "allGames": "← 全部游戏",
        "howTo": "📖 玩法说明",
        "itemsTitle": "⚡ 游戏内道具（乐园币全站通用）",
        "faqTitle": "❓ 常见问题",
        "coinsUnit": "乐园币",
        "fs": "⛶ 全屏",
        "mute": "🔊 静音",
        "share": "🔗 分享",
        "newTag": "NEW",
        "sTag": "👑 S级精品",
        "xTag": "🔥 X 热榜",
        "ossTag": "🏆 MIT 开源"
    },
    "en": {
        "brand": "🎮 AiLGNS AI Arcade",
        "home": "Back to OTC",
        "title": "AiLGNS AI Arcade · Play Viral X-Trending & Top Open-Source HTML5 Games Free",
        "desc": "Dual-engine autonomous arcade launching 3–5 addictive browser games daily: Vampire-Survivors roguelikes, Balatro poker, X real-time trend hits & MIT classics. Zero downloads, zero ads, optional DAI / AiLGNS / LGNS power-ups.",
        "h1": "🎮 AiLGNS AI Arcade",
        "sub": "Live X-Trend viral games + curated MIT classics & deep roguelikes — 3–5 fresh titles daily. Play free with zero ads; connect an Anubis wallet for 50 free coins & DAI / AiLGNS / LGNS power-ups.",
        "badges": ["🔥 Live X-Trend Radar", "🏆 Roguelikes & MIT Classics", "🎁 50 Free Coins on Connect", "💎 DAI / AiLGNS / LGNS Supported"],
        "cats": [("all", "All Games"), ("x-trend", "🔥 X-Trending"), ("arcade", "⚔️ Action & Rogue"), ("strategy", "🃏 Cards & Strategy"), ("classic", "🏆 Open Classics"), ("puzzle", "🧩 Puzzle"), ("merge", "🪐 Merge")],
        "playNow": "Play Free →",
        "empty": "Games are loading — check back shortly.",
        "footer": "AiLGNS AI Arcade. Every game runs inside a strict opaque-origin sandbox so your wallet stays 100% isolated. Arcade Coins are non-withdrawable in-game points.",
        "joinCta": "🚀 Register for AWAKE HELIX / Origin LGNS / AiLGNS Community (Official Invite) →",
        "allGames": "← All Games",
        "howTo": "📖 How to Play",
        "itemsTitle": "⚡ Power-Ups (Universal Arcade Coins)",
        "faqTitle": "❓ FAQ",
        "coinsUnit": "Coins",
        "fs": "⛶ Fullscreen",
        "mute": "🔊 Mute",
        "share": "🔗 Share",
        "newTag": "NEW",
        "xTag": "🔥 X TREND",
        "ossTag": "🏆 MIT OSS"
    },
    "ko": {
        "brand": "🎮 AiLGNS AI 아케이드",
        "home": "OTC 홈",
        "title": "AiLGNS AI 아케이드 · X 실시간 트렌드 & 글로벌 명작 HTML5 게임 무료 플레이",
        "desc": "매일 3~5종씩 업데이트되는 듀얼 엔진 AI 아케이드! 뱀서라이크 로그라이크, 발라트로 포커, X 실시간 트렌드 게임과 MIT 오픈소스 명작을 설치·광고 없이 무료로 즐기세요.",
        "h1": "🎮 AiLGNS AI 아케이드",
        "sub": "X 실시간 인기 트렌드 게임 + 글로벌 명작 로그라이크·MIT 오픈소스 히트작을 매일 3~5종 자동 출시! 지갑 연결 시 50코인 무료 증정 및 DAI / AiLGNS / LGNS 지원.",
        "badges": ["🔥 X 실시간 트렌드", "🏆 로그라이크 & MIT 명작", "🎁 첫 연결 50 무료 코인", "💎 DAI / AiLGNS / LGNS 지원"],
        "cats": [("all", "전체"), ("x-trend", "🔥 X 트렌드"), ("arcade", "⚔️ 액션·로그라이크"), ("strategy", "🃏 카드·전략"), ("classic", "🏆 오픈소스 명작"), ("puzzle", "🧩 퍼즐"), ("merge", "🪐 합치기")],
        "playNow": "바로 플레이 →",
        "empty": "게임을 준비 중입니다.",
        "footer": "AiLGNS AI 아케이드. 모든 게임은 강력한 샌드박스 격리 환경에서 실행되어 지갑을 안전하게 보호합니다. 아케이드 코인은 게임 전용 포인트이며 출금 불가입니다.",
        "joinCta": "🚀 AWAKE HELIX · 오리진 LGNS · AiLGNS 공식 초대 링크로 커뮤니티 가입 →",
        "allGames": "← 전체 게임",
        "howTo": "📖 플레이 방법",
        "itemsTitle": "⚡ 게임 아이템 (전 게임 공용 코인)",
        "faqTitle": "❓ 자주 묻는 질문",
        "coinsUnit": "코인",
        "fs": "⛶ 전체화면",
        "mute": "🔊 음소거",
        "share": "🔗 공유",
        "newTag": "NEW",
        "xTag": "🔥 X 트렌드",
        "ossTag": "🏆 MIT 명작"
    },
    "hi": {
        "brand": "🎮 AiLGNS AI आर्केड",
        "home": "OTC होम",
        "title": "AiLGNS AI आर्केड · X रियल-टाइम ट्रेंडिंग और टॉप ओपन-सोर्स वेब गेम मुफ्त खेलें",
        "desc": "रोज़ 3–5 नए मज़ेदार ब्राउज़र गेम: रोगलाइक सर्वाइवर, पोकर मल्टीप्लायर, X रियल-टाइम ट्रेंड गेम और MIT क्लासिक्स। बिना विज्ञापन मुफ्त खेलें और DAI / AiLGNS / LGNS से बूस्टर अनलॉक करें।",
        "h1": "🎮 AiLGNS AI आर्केड",
        "sub": "लाइव X ट्रेंडिंग गेम + टॉप रोगलाइक और MIT ओपन-सोर्स क्लासिक्स — रोज़ 3–5 नए हिट गेम। मुफ्त खेलें, वॉलेट जोड़ने पर 50 कॉइन मुफ्त पाएं।",
        "badges": ["🔥 X रियल-टाइम ट्रेंड", "🏆 रोगलाइक व MIT क्लासिक्स", "🎁 वॉलेट पर 50 मुफ्त कॉइन", "💎 DAI / AiLGNS / LGNS सपोर्ट"],
        "cats": [("all", "सभी गेम"), ("x-trend", "🔥 X ट्रेंड"), ("arcade", "⚔️ एक्शन·रोगलाइक"), ("strategy", "🃏 कार्ड·रणनीति"), ("classic", "🏆 ओपन क्लासिक्स"), ("puzzle", "🧩 पज़ल"), ("merge", "🪐 मर्ज")],
        "playNow": "मुफ्त खेलें →",
        "empty": "गेम जल्द उपलब्ध होंगे।",
        "footer": "AiLGNS AI आर्केड। हर गेम सख्त सैंडबॉक्स आइसोलेशन में चलता है जिससे आपका वॉलेट 100% सुरक्षित रहता है। आर्केड कॉइन केवल इन-गेम उपयोग के लिए हैं।",
        "joinCta": "🚀 आधिकारिक इनवाइट लिंक से AWAKE HELIX / Origin LGNS / AiLGNS कम्युनिटी जुड़ें →",
        "allGames": "← सभी गेम",
        "howTo": "📖 कैसे खेलें",
        "itemsTitle": "⚡ पावर-अप (सभी गेम में चलने वाले कॉइन)",
        "faqTitle": "❓ सामान्य प्रश्न",
        "coinsUnit": "कॉइन",
        "fs": "⛶ फुलस्क्रीन",
        "mute": "🔊 म्यूट",
        "share": "🔗 शेयर",
        "newTag": "NEW",
        "xTag": "🔥 X ट्रेंड",
        "ossTag": "🏆 MIT OSS"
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
        src_eng = g.get("sourceEngine", "")
        if src_eng == "s-tier":
            top_badge = f'<span class="gcard-new is-s">{html.escape(c.get("sTag", "👑 S-TIER"))}</span>'
        elif src_eng == "x-trend" or cat == "x-trend":
            top_badge = f'<span class="gcard-new is-x">{html.escape(c["xTag"])}</span>'
        elif src_eng == "oss":
            top_badge = f'<span class="gcard-new is-oss">{html.escape(c["ossTag"])}</span>'
        elif idx <= 2:
            top_badge = f'<span class="gcard-new">{html.escape(c["newTag"])}</span>'
        else:
            top_badge = ""
        cards.append(
            f'<a class="gcard" href="{url}" data-cat="{html.escape(cat)}">'
            f'<div class="gcard-cover"><img src="{cov}" alt="{html.escape(title)}" loading="lazy" decoding="async">'
            f'<span class="gcard-badge">{html.escape(cat_label)}</span>'
            f'{top_badge}</div>'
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
        "speakable": {"@type": "SpeakableSpecification", "cssSelector": ["h1", ".sub"]},
        "publisher": {
            "@type": "Organization",
            "name": "AiLGNS",
            "url": ORIGIN + "/",
            "sameAs": ["https://github.com/yaoyederener/ailgns-data", "https://origindefi.io/", "https://anubis.origindefi.io/swap", "https://awakehelix.io/#/swap", INVITE_URL],
        },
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
<meta name="applicable-device" content="pc,mobile">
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
<meta property="bytedance:updated_time" content="2026-12-04T06:00:00+08:00">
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
  <footer><p><a href="{INVITE_URL}" target="_blank" rel="noopener">{html.escape(c["joinCta"])}</a></p><p>{html.escape(c["footer"])}</p></footer>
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
    game_v = file_ver(PLAY / "g" / slug / "game.js")[:6] + file_ver(PLAY / "g" / slug / "index.html")[:4]
    game_src = f"/play/g/{slug}/?v={game_v}"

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
        "speakable": {"@type": "SpeakableSpecification", "cssSelector": ["h1", ".faq-box"]},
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
<meta name="applicable-device" content="pc,mobile">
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
<meta property="bytedance:updated_time" content="2026-12-04T06:00:00+08:00">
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
  <footer><p><a href="{INVITE_URL}" target="_blank" rel="noopener">{html.escape(c["joinCta"])}</a></p><p>{html.escape(c["footer"])}</p></footer>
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
