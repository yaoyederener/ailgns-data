"""Four-language topic navigation and static reference pages."""
from html import escape
import re

from build_guides import (
    LANGS, ORIGIN, ROOT, asset,
    render_aeo_answer_box, render_ecosystem_table, render_entity_glossary,
    render_entity_microdata, render_geo_meta, render_reg_box, render_reg_footer,
)
from geo_topics import GEO_COPY, GEO_SLUGS, INVITE
from topic_copy import COPY as BASE_COPY
from trade_locales import TRADE

LANGUAGES = {**LANGS, 'ko': 'ko', 'hi': 'hi'}
NAMES = {'zh': '中文', 'en': 'English', 'ko': '한국어', 'hi': 'हिन्दी'}
TRADE_SLUG = 'how-to-buy-sell-ailgns'
TOPICS = (TRADE_SLUG, 'bridge', 'anubis-network', 'post-airdrop') + GEO_SLUGS
COPY = {lang: {**BASE_COPY[lang], **GEO_COPY[lang]} for lang in LANGUAGES}
UI = {
    'zh': dict(home='Anubis 指南', topics='操作指南与全网热点问答', language='语言', steps='核对步骤',
               faq='常见问题', sources='依据与工具', related='延伸阅读（同生态专题）', contents='本页目录', back='返回 AiLGNS OTC',
               reg_cta='通过官方邀请链接注册社区', otc_cta='打开 AiLGNS OTC'),
    'en': dict(home='Anubis guides', topics='Practical guides & GEO hub', language='Language', steps='What to check',
               faq='Common questions', sources='Sources and tools', related='Related ecosystem guides', contents='On this page', back='Back to AiLGNS OTC',
               reg_cta='Register via Official Invite Link', otc_cta='Open AiLGNS OTC'),
    'ko': dict(home='Anubis 이용 안내', topics='이용 가이드 · 핵심 질문', language='언어', steps='확인할 사항',
               faq='자주 묻는 질문', sources='자료 및 도구', related='관련 생태계 가이드', contents='목차', back='AiLGNS OTC로 돌아가기',
               reg_cta='공식 초대 링크로 커뮤니티 가입', otc_cta='AiLGNS OTC 열기'),
    'hi': dict(home='Anubis गाइड', topics='उपयोगी गाइड और मुख्य प्रश्न', language='भाषा', steps='क्या जाँचें',
               faq='सामान्य प्रश्न', sources='स्रोत और उपकरण', related='संबंधित इकोसिस्टम गाइड', contents='इस पेज पर', back='AiLGNS OTC पर वापस जाएँ',
               reg_cta='आधिकारिक इनवाइट लिंक से रजिस्टर करें', otc_cta='AiLGNS OTC खोलें'),
}


def rich(text):
    """Escape plain text and turn https:// URLs into clickable links."""
    def link(m):
        url, tail = m[0], ''
        while url and url[-1] in '.,;:。，；、）)]':
            url, tail = url[:-1], url[-1] + tail
        return f'<a href="{url}" rel="noreferrer">{url}</a>{tail}'

    s = escape(text, quote=False)
    # 网址只认 ASCII：遇到中文括号、韩语助词、印地语句号「।」等就结束，避免把后面的文字并进链接
    return re.sub(r'https?://[^\s<>"\'()\u0080-\uffff]+', link, s)


_META_LIMIT = {'zh': 110, 'ko': 120, 'en': 170, 'hi': 170}


def meta_description(lang, text):
    """meta description 只取「直接答案」开头的完整句子（搜索结果只显示约 80 个汉字 / 160 个英文字符，
    整段塞进去只会被截断）。页面上可见的直接答案仍是全文，这里是它的原样开头，不改写。"""
    limit = _META_LIMIT.get(lang, 170)
    text = ' '.join(text.split())
    if len(text) <= limit:
        return text
    parts = re.findall(r'.+?(?:[。！？।]+|[.!?]+(?=\s)|$)\s*', text)
    out = ''
    for part in parts:
        if len((out + part).rstrip()) > limit:
            break
        out += part
    if len(out.strip()) >= limit // 2:
        return out.strip()
    # 开头的完整句子太短或第一句本身就超长：在上限内最后一个停顿处截断，加省略号。
    head = text[:limit]
    cut = max(head.rfind(ch) for ch in '，、；,; ')
    return (head[:cut] if cut > limit // 2 else head).rstrip('，、；,;:： ') + '…'


def topic_path(lang, slug=''):
    return f'/reference/{lang}/' + (slug + '/' if slug else '')


def languages(lang, locales, page_for):
    alternate, switch = [], []
    for code, tag in locales.items():
        route = page_for(code)
        alternate.append(f'<link rel="alternate" hreflang="{tag}" href="{ORIGIN}{route}">')
        switch.append(f'<a lang="{tag}" hreflang="{tag}" href="{route}" '
                      f'aria-current="{str(code == lang).lower()}">{NAMES[code]}</a>')
    return '\n'.join(alternate), ''.join(switch)


def topic_links(lang):
    if lang in LANGS:
        from build_pages import copy as page_copy, context
        trade_title = page_copy(lang, 'trade', context())['title']
    else:
        trade_title = TRADE[lang]['title']
    rows = [(topic_path(lang, TRADE_SLUG), trade_title)]
    rows.extend((topic_path(lang, slug), COPY[lang][slug]['title']) for slug in TOPICS[1:])
    return rows


_SLUG_STOP = {'how', 'to', 'vs', 'and', 'the', 'a', 'an', 'guide', 'for', 'in', 'on', 'of', 'by', 'with', 'step', 'is', 'what', 'io', 'or', 'from', 'not'}


def _slug_words(slug):
    return {w for w in slug.strip('/').split('/')[-1].split('-') if w and w not in _SLUG_STOP}


def _nearest_topics(slug, candidates):
    """从 candidates [(路由, 标题)] 里挑出网址用词和 slug 重合最多的专题；越少见的词权重越高，没有重合的不选。"""
    import math
    words = [_slug_words(href) for href, _ in candidates]
    df = {}
    for ws in words:
        for w in ws:
            df[w] = df.get(w, 0) + 1
    mine = _slug_words(slug)
    scored = []
    for i, (pair, ws) in enumerate(zip(candidates, words)):
        score = sum(math.log(1 + len(candidates) / df[w]) for w in ws & mine)
        if score > 0:
            scored.append((-score, i, pair))
    return [pair for _, _, pair in sorted(scored)]


def topic_list(lang):
    items = ''.join(f'<li><a href="{href}">{escape(title)}</a></li>' for href, title in topic_links(lang))
    return f'<section><h2>{UI[lang]["topics"]}</h2><ul class="morelist">{items}</ul></section>'


def new_routes():
    for lang in LANGUAGES:
        if lang not in LANGS:
            yield lang, ''
            yield lang, TRADE_SLUG
        for slug in TOPICS[1:]:
            yield lang, slug


def render_topic(lang, slug):
    labels = UI[lang]
    route = topic_path(lang, slug)
    alternates, switch = languages(lang, LANGUAGES, lambda code: topic_path(code, slug))
    if slug:
        page = TRADE[lang] if slug == TRADE_SLUG else COPY[lang][slug]
        title, description = page['title'], page['answer']
        meta_desc = meta_description(lang, description)
        steps = ''.join(
            f'<li itemprop="step" itemscope itemtype="https://schema.org/HowToStep">'
            f'<h3 itemprop="name">{escape(heading)}</h3>'
            f'<p itemprop="text">{rich(detail)}</p></li>'
            for heading, detail in page['steps']
        )
        faq_rows = page.get('faq') or []
        faq_html = ''
        faq_toc = ''
        if faq_rows:
            qa = ''.join(
                f'<div class="qa" itemprop="mainEntity" itemscope itemtype="https://schema.org/Question">'
                f'<h3 itemprop="name">{escape(q)}</h3>'
                f'<div itemprop="acceptedAnswer" itemscope itemtype="https://schema.org/Answer">'
                f'<p itemprop="text">{rich(a)}</p></div></div>'
                for q, a in faq_rows
            )
            faq_html = f'<section id="faq" itemscope itemtype="https://schema.org/FAQPage"><h2>{labels["faq"]}</h2>{qa}</section>'
            faq_toc = f'<a href="#faq">{labels["faq"]}</a>'
        # Topical authority cross-linking mesh (same language sibling guides)
        siblings = [(href, lbl) for href, lbl in topic_links(lang) if href != route]
        # Prioritize core 3-site + registration pages first in related mesh
        priority = ('aeo-direct-answers', 'register-awake-helix-lgns', 'origindefi-io-guide', 'anubis-origindefi-swap', 'awakehelix-io-swap-community', 'origin-anubis-awakehelix-ecosystem-map', 'origin-lgns-aladdin-official-guide')
        siblings.sort(key=lambda pair: (0 if any(p in pair[0] for p in priority) else 1))
        # 前 3 条保留核心入口页，后 3 条换成和本页话题最接近的专题（按网址用词的重合度），
        # 让专题之间真正互相链接，而不是每页都只链到同样的 6 个入口页。
        picked = siblings[:3]
        picked += [pair for pair in _nearest_topics(slug, [s for s in siblings if s not in picked])][:3]
        picked += [pair for pair in siblings if pair not in picked][:6 - len(picked)]
        rel_items = ''.join(f'<li><a href="{href}">{escape(lbl)}</a></li>' for href, lbl in picked)
        rel_html = f'<section id="related"><h2>{labels["related"]}</h2><ul class="morelist">{rel_items}</ul></section>' if rel_items else ''
        eco_html = render_ecosystem_table(lang)
        actions_html = f'<div class="actions"><a class="button" href="/#/otc">{escape(labels["otc_cta"])} ↗</a></div>'
        sources = ''.join(f'<li><a href="{escape(href)}" rel="noreferrer">{escape(label)} ↗</a></li>'
                          for label, href in page['sources'])
        content = f'''<nav class="crumb" itemscope itemtype="https://schema.org/BreadcrumbList"><span itemprop="itemListElement" itemscope itemtype="https://schema.org/ListItem"><a itemprop="item" href="{topic_path(lang)}"><span itemprop="name">{labels['home']}</span></a><meta itemprop="position" content="1"></span></nav>
<article class="layout" itemscope itemtype="https://schema.org/HowTo"><meta itemprop="name" content="{escape(title)}"><div class="copy prose">
<h1>{escape(title)}</h1>
{render_aeo_answer_box(lang, rich(description))}
{render_reg_box(lang)}
{actions_html}
<section id="steps"><h2>{labels['steps']}</h2><ol>{steps}</ol></section>
{eco_html}
{faq_html}
<section id="sources"><h2>{labels['sources']}</h2><ul>{sources}</ul></section>
{rel_html}
{render_reg_footer(lang)}
</div><aside><nav><b>{labels['contents']}</b><a href="#steps">{labels['steps']}</a>{faq_toc}<a href="#sources">{labels['sources']}</a><a href="#related">{labels['related']}</a></nav></aside></article>'''
    else:
        title = labels['home']
        # 索引页的 description 用一句话概括；专题清单已由下方 topic_list 完整列出，不再把所有标题串进 meta。
        description = {
            'ko': 'LGNS 매매, 브리지, Anubis 네트워크 설정, 에어드롭 수령 확인 방법을 정리한 한국어 가이드 모음입니다. 아래 목록에서 궁금한 질문을 골라 보세요.',
            'hi': 'LGNS खरीद-बिक्री, ब्रिज, Anubis नेटवर्क सेटिंग और एयरड्रॉप प्राप्ति की जाँच पर हिंदी गाइड एक जगह। नीचे दी गई सूची से अपना सवाल चुनें।',
        }.get(lang) or ' · '.join(name for _, name in topic_links(lang))
        meta_desc = description
        content = f'<div class="intro"><h1>{title}</h1></div>{render_aeo_answer_box(lang, escape(description))}{render_reg_box(lang)}{topic_list(lang)}{render_ecosystem_table(lang)}{render_entity_glossary(lang)}{render_reg_footer(lang)}'
    return f'''<!doctype html>
<html lang="{LANGUAGES[lang]}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{escape(title)} | AiLGNS OTC</title>
<meta name="description" content="{escape(meta_desc)}">
{render_geo_meta(lang, title, meta_desc, ORIGIN + route)}
<link rel="canonical" href="{ORIGIN}{route}">
{alternates}
<link rel="icon" href="{asset('favicon.png')}">
<link rel="stylesheet" href="{asset('reference/assets/style.css')}">
</head>
<body itemscope itemtype="https://schema.org/WebPage">
{render_entity_microdata(lang, ORIGIN + route)}
<header><div class="wrap line"><a class="brand" href="/"><img src="{asset('icons/helix-mark.svg')}" width="43" height="26" alt="">AiLGNS OTC</a>
<nav class="switch" aria-label="{labels['language']}">{switch}</nav></div></header>
<main class="wrap">{content}</main>
<footer class="wrap line"><a href="/">{labels['back']} ↗</a></footer>
</body>
</html>
'''


def build():
    routes = []
    for lang, slug in new_routes():
        route = topic_path(lang, slug)
        target = ROOT / route.lstrip('/') / 'index.html'
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(render_topic(lang, slug), encoding='utf-8')
        routes.append(route)
    return routes
