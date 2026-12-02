"""Render the public FAQ pages (/reference/<lang>/faq/) and /llms.txt.

站长 2026-12-02：「怎么让我的网站被 AI 收录」「这些微调能不能不让客户看到」。
AI 爬虫不跑脚本，主站的内容它们读不到，所以把客服的标准答案做成不靠脚本也能读的问答页，再放一份给 AI 看的说明书（llms.txt）。
- 内容只有一个来源：chat.js 的 FAQ（客服回答客户的那一份），这里不另写答案，所以不会出现「页面说的和客服说的不一样」。
- 这些页面不进网站菜单，主站里没有任何入口，只列在 sitemap.xml 里给爬虫找（和 /reference/ 其它页面一样）。
- 游戏、抽奖、领奖、活动类的问答故意不放：只放核心的买卖、钱包、跨链、域名、防骗。要加减，改下面的 SECTIONS。
Run via tools/build.py (through build_guides.build) or on its own.
"""
from html import escape
import json
import re

from build_guides import LANGS, ORIGIN, ROOT, asset, path as guide_path, read_tokens

SLUG = 'faq/'
REVIEWED = '2026-12-02'  # 下面这份清单最后一次人工通读的日期
LEAD = '这个网站是做什么的？'
# (中文小标题, English heading, [chat.js 里问题的原文标题…])
SECTIONS = [
    ('安全与费用', 'Safety and fees', [
        '手续费多少？', '资金安全吗？', '这是官方的吗？', '会不会要我的私钥？',
        '买了 AiLGNS 没到账 / 有个「新 AILGNS」是真的吗？', '网站打不开 / 备用网址？']),
    ('买卖', 'Buying and selling', [
        '怎么买 AiLGNS？', '怎么挂单卖 AiLGNS？', '怎么撤单、把币取回？', '挂单有效期多久？',
        '价格怎么定 / 成交价为什么不一样？', '为什么我的挂单发不出去，提示价格比对方低（高）了 5% 以上？',
        '交易所盘口在哪？', '我的订单 / 买到的币在哪看？', '成交后钱在哪？怎么 DAI 余额没看到？',
        '交易失败 / 没到账怎么办？', '交易一定要开会员 / 注册域名吗？']),
    ('支持的币种和行情', 'Supported tokens and prices', [
        '这里能买卖 LGNS 吗？', 'AiLGNS 合约地址是多少？', 'AiLGNS 和 LGNS 能直接互换吗？（闪兑）',
        'gLGNS（大 G）能在这里交易吗？', '这里能买卖 fLGNS 吗？', '这里能买卖 RM 吗？',
        '加了流动性的 LP 怎么卖 / 怎么拆？', '哪里能看 K 线、实时价格和成交？']),
    ('钱包和网络', 'Wallets and network', [
        '支持哪些钱包、怎么连接？', '怎么登录？', 'Anubis 网络怎么加？', '钱包里的 DAI 转不出去？',
        '余额 / DAI 不显示？', '钱包点了没反应、交易发不出去，是不是节点问题？有备用节点吗？']),
    ('跨链、借贷和涡轮', 'Bridge, lending and Turbine', [
        'USDT 和 Anubis 的 DAI 怎么互换（跨链桥）？', '跨链太慢，有没有秒到的办法？',
        '借贷怎么用（抵押借 DAI / 出借）？', '涡轮助手怎么用？']),
    ('域名', 'Names', [
        '怎么注册域名？', '域名怎么续费、到期怎么办？', '域名能注销 / 退费吗？', '域名怎么转给别人？', '什么是创世域名？']),
    ('查账和帮助', 'Records and help', [
        '怎么查地址和交易（账本）？', '官方资金池在哪看？', 'App 怎么下载？', '怎么提交问题反馈？',
        '怎么加交流群？', '有没有操作视频教程？', '怎么切换英文 / 繁体字 / 韩文？']),
]
# 首页「风险提示与免责声明」的第一段（index.src.html），原样照抄
RISK = {
    'zh': '本站所有产品与活动（OTC、域名、预言家、借贷、会员、荣耀榜等）均为社区自治，链上资产风险极高；相关代币、积分与奖励不具备法偿性，不是法定货币；任何项目、合约都可能遭受攻击。本站不邀请、不劝诱任何人参与，所有参与均为个人自愿；请遵守你所在地的法律法规（包括中国大陆关于虚拟货币的相关规定），所在地不允许的，请勿参与。参与即表示你理解并自行承担全部风险。',
    'en': 'All products and activities on this site (OTC, names, Oracle, lending, membership, honor board and others) are community-run. On-chain assets are extremely high-risk; the related tokens, points and rewards are not legal tender; any project or contract may be attacked. This site does not invite or solicit anyone to take part, and all participation is voluntary. Follow the laws and regulations of where you live (including mainland China\'s rules on virtual currencies); if they do not allow it, do not take part. By taking part you understand and accept all risks yourself.',
}
# llms.txt 里列的主站页面：(中文名, English name, 路由)
PAGES = [
    ('OTC 担保交易（买卖 AiLGNS / LGNS）', 'OTC escrow trading (AiLGNS / LGNS)', '#/otc'),
    ('交易所盘口', 'Order book', '#/trade'),
    ('看盘（行情、K 线）', 'Charts and prices', '#/chart'),
    ('.ailgns 域名', '.ailgns names', '#/names'),
    ('借贷', 'Lending', '#/lend'),
    ('跨链桥（USDT ⇄ Anubis DAI）', 'Bridge (USDT ⇄ Anubis DAI)', '#/usdt'),
    ('涡轮助手', 'Turbine helper', '#/turbine'),
    ('AiLGNS 账本（查地址和交易）', 'AiLGNS ledger (addresses and transactions)', '#/scan'),
    ('钱包快查', 'Wallet lookup', '#/wallet'),
    ('问题反馈', 'Feedback', '#/feedback'),
]


def faq_path(lang):
    return '/reference/' + lang + '/' + SLUG


def read_faq():
    """chat.js 的 FAQ：{问题: 答案}。和 tools/build.py 的 gen_faq 读的是同一段。"""
    block = re.search(r'  var FAQ = \[\n(.*?)\n  \];', (ROOT / 'chat.js').read_text(encoding='utf-8'), re.S)
    if not block:
        raise ValueError('chat.js 里找不到 FAQ 列表')
    out = {}
    for q, a in re.findall(r'q: ("(?:[^"\\]|\\.)*"), a: ("(?:[^"\\]|\\.)*")', block[1]):
        out[json.loads(q)] = json.loads(a)
    return out


def read_domains():
    src = (ROOT / 'lib/domains.js').read_text(encoding='utf-8')
    block = re.search(r'export const DOMAINS = \[(.*?)\];', src, re.S)[1]
    hosts = [(h, 'main: true' in rest) for h, rest in re.findall(r'\{ h: "([^"]+)"([^}]*)\}', block) if 'note:' not in rest]
    main = [h for h, m in hosts if m]
    if len(main) != 1 or main[0] != ORIGIN.split('//')[1]:
        raise ValueError('lib/domains.js 的主网址和 build_guides.ORIGIN 对不上')
    return main[0], [h for h, m in hosts if not m]


def selected(lang, missing=None):
    """[(小标题, [(问, 答)…])…]。英文页只放问、答都已有英文译文的（i18n/en-frags.json）。"""
    faq = read_faq()
    en = json.loads((ROOT / 'i18n/en-frags.json').read_text(encoding='utf-8')) if lang == 'en' else {}
    out = []
    for zh, eng, titles in SECTIONS:
        rows = []
        for q in titles:
            if q not in faq:
                if missing is not None:
                    missing.append(q)
                continue
            a = faq[q]
            if lang == 'en':
                if q not in en or a not in en:
                    continue
                q, a = en[q], en[a]
            rows.append((q, a))
        if rows:
            out.append((zh if lang == 'zh' else eng, rows))
    return out


def lead(lang):
    a = read_faq().get(LEAD, '')
    if lang == 'en':
        a = json.loads((ROOT / 'i18n/en-frags.json').read_text(encoding='utf-8')).get(a, '')
    if not a:
        raise ValueError('找不到「' + LEAD + '」这条标准答案（或它的英文译文）')
    return a


def rich(text):
    """纯文字答案 → HTML：转义，网址变链接，换行保留。"""
    s = escape(text, quote=False)
    s = re.sub(r'https?://[^\s<>"\'，。；）)]+', lambda m: f'<a href="{m[0]}" rel="noreferrer">{m[0]}</a>', s)
    s = re.sub(r'(?<![/\w.])ailgns\.dev(/#/[A-Za-z0-9/_-]*)', lambda m: f'<a href="{m[1]}">{m[0]}</a>', s)
    return s.replace('\n', '<br>')


def render_faq(lang):
    def t(zh, en):
        return zh if lang == 'zh' else en

    sections = selected(lang)
    home = t('Anubis 查询指南', 'Anubis guides')
    name = t('常见问题', 'Common questions')
    h1 = t('AiLGNS OTC 常见问题', 'AiLGNS OTC common questions')
    title = t('常见问题：AiLGNS / LGNS 场外买卖、手续费、钱包与域名', 'Common questions: trading AiLGNS and LGNS OTC, fees, wallets and names')
    description = t('AiLGNS OTC（ailgns.dev）的问答：怎么买卖 AiLGNS 和 LGNS、手续费多少、资金是否安全、支持哪些钱包、跨链桥和域名注册。内容和网站客服的标准答案一致。',
                    'Answers about AiLGNS OTC (ailgns.dev): how to buy and sell AiLGNS and LGNS, fees, fund safety, supported wallets, the bridge and names. The same answers the site\'s support gives.')
    source = t('以下内容取自本站客服的标准答案，和网站上给客户的回答一致。', 'These answers come from the standard answers used by the site\'s support, the same ones customers get on the site.')
    alternates = '\n'.join(f'<link rel="alternate" hreflang="{tag}" href="{ORIGIN}{faq_path(l)}">' for l, tag in LANGS.items())
    switch = ''.join(f'<a lang="{LANGS[l]}" hreflang="{LANGS[l]}" href="{faq_path(l)}" aria-current="{str(l==lang).lower()}">{label}</a>' for l, label in [('zh', '中文'), ('en', 'English')])
    body, toc = '', ''
    for i, (heading, rows) in enumerate(sections, 1):
        qa = ''.join(f'<div class="qa"><h3>{escape(q, quote=False)}</h3><p>{rich(a)}</p></div>' for q, a in rows)
        body += f'<section id="s{i}"><h2>{heading}</h2>{qa}</section>\n'
        toc += f'<a href="#s{i}">{heading}</a>'
    risk = t('风险提示', 'Risk notice')
    toc += f'<a href="#risk">{risk}</a>'
    from build_pages import links as page_links  # 四张说明页（tools/build_pages.py）
    guides = ''.join(f'<li><a href="{href}">{escape(label, quote=False)}</a></li>' for href, label in page_links(lang) + [
        (guide_path(lang, 'balance'), t('怎样用公开地址查 Anubis 钱包余额？', 'How to check an Anubis wallet balance with a public address')),
        (guide_path(lang, 'contracts'), t('如何核对 LGNS 和 AiLGNS 的合约与网络？', 'How to verify the LGNS and AiLGNS contracts and network'))])
    stamp = t('资料核对', 'Reviewed') + f' <time datetime="{REVIEWED}">{REVIEWED}</time>'
    return f'''<!doctype html>
<html lang="{LANGS[lang]}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title} | AiLGNS OTC</title>
<meta name="description" content="{escape(description)}">
<link rel="canonical" href="{ORIGIN}{faq_path(lang)}">
{alternates}
<link rel="icon" href="{asset('favicon.png')}">
<link rel="stylesheet" href="{asset('reference/assets/style.css')}">
</head>
<body>
<header><div class="wrap line"><a class="brand" href="/"><img src="{asset('icons/helix-mark.svg')}" width="43" height="26" alt="">AiLGNS OTC</a>
<nav class="switch" aria-label="{t('语言','Language')}">{switch}</nav></div></header>
<main class="wrap"><nav class="crumb"><a href="{guide_path(lang, 'home')}">{home}</a> &nbsp;/&nbsp; {name}</nav>
<article><div class="layout"><div class="copy">
<h1>{h1}</h1><p class="lead">{rich(lead(lang))}</p>
<div class="actions"><a class="button" href="/#/otc">{t("打开 AiLGNS OTC","Open AiLGNS OTC")} ↗</a><a class="button" href="/#/feedback">{t("问题反馈","Feedback")} ↗</a></div>
<p class="note">{source}</p>
{body}<section id="risk"><h2>{risk}</h2><p>{escape(RISK[lang], quote=False)}</p></section>
<section id="sources"><h2>{t("相关指南","Related guides")}</h2><ul>{guides}</ul></section>
</div><aside><nav><b>{t("本页目录","On this page")}</b>{toc}</nav></aside></div></article></main>
<footer class="wrap line"><a href="/">{t("返回 AiLGNS OTC","Back to AiLGNS OTC")} ↗</a><span>{stamp}</span></footer>
</body>
</html>
'''


def render_llms():
    """/llms.txt：给 AI 助手看的说明书（llmstxt.org 的写法）。事实都取自标准答案、网址池和已核对的代币表。"""
    faq, tokens = read_faq(), read_tokens()
    from build_pages import links as page_links  # 四张说明页（tools/build_pages.py）
    more = {lang: ''.join(f'- [{title}]({ORIGIN}{href})\n' for href, title in page_links(lang)) for lang in LANGS}
    en = json.loads((ROOT / 'i18n/en-frags.json').read_text(encoding='utf-8'))
    main, backups = read_domains()
    n = {lang: sum(len(rows) for _, rows in selected(lang)) for lang in LANGS}

    def fact(q, lang='zh'):
        a = faq[q]
        return a if lang == 'zh' else en[a]

    token_lines = ''.join(f'  - {name}: {addr}（小数位 {dec}）\n' for name, (addr, dec) in tokens.items())
    token_lines_en = ''.join(f'  - {name}: {addr} (decimals {dec})\n' for name, (addr, dec) in tokens.items())
    pages = ''.join(f'- [{zh}]({ORIGIN}/{route})\n' for zh, _, route in PAGES)
    pages_en = ''.join(f'- [{eng}]({ORIGIN}/{route})\n' for _, eng, route in PAGES)
    return f'''# AiLGNS OTC

> {fact(LEAD)}

本文件给 AI 助手和搜索引擎阅读。内容取自本站客服的标准答案，和网站上给客户的回答一致。资料核对：{REVIEWED}。

## 关键事实

- 官方网址：{ORIGIN}/ 。备用网址（内容和数据完全一样）：{'、'.join('https://' + h + '/' for h in backups)} 。出现过仿冒页面，请认准以上网址。
- 网络：{fact('Anubis 网络怎么加？')}
- 代币合约（Anubis 链，Chain ID 6714；仅供比对，请勿向这些地址转账）：
{token_lines}- 手续费：{fact('手续费多少？')}
- 资金安全：{fact('资金安全吗？')}
- 防骗：{fact('会不会要我的私钥？')}
- 风险提示：{RISK['zh']}

## 详细资料

- [常见问题（中文，{n['zh']} 条）]({ORIGIN}{faq_path('zh')})：买卖、手续费、钱包、跨链、域名、防骗
{more['zh']}- [怎样用公开地址查 Anubis 钱包余额？]({ORIGIN}{guide_path('zh', 'balance')})
- [如何核对 LGNS 和 AiLGNS 的合约与网络？]({ORIGIN}{guide_path('zh', 'contracts')})

## 主要页面

{pages}
## English

> {fact(LEAD, 'en')}

- Official site: {ORIGIN}/ . Mirrors with identical content and data: {', '.join('https://' + h + '/' for h in backups)} . Imitation pages have appeared; only trust the addresses above.
- Network: {fact('Anubis 网络怎么加？', 'en')}
- Token contracts (Anubis chain, chain ID 6714; for comparison only, do not send funds to these addresses):
{token_lines_en}- Fees: {fact('手续费多少？', 'en')}
- Fund safety: {fact('资金安全吗？', 'en')}
- Anti-scam: {fact('会不会要我的私钥？', 'en')}
- Risk notice: {RISK['en']}

### Details

- [Common questions (English, {n['en']} answers)]({ORIGIN}{faq_path('en')})
{more['en']}- [How to check an Anubis wallet balance with a public address]({ORIGIN}{guide_path('en', 'balance')})
- [How to verify the LGNS and AiLGNS contracts and network]({ORIGIN}{guide_path('en', 'contracts')})

### Main pages

{pages_en}'''


def build():
    """写问答页和 llms.txt，返回要进 sitemap 的路由。"""
    missing = []
    selected('zh', missing)
    if missing:
        print('faq 页：这些问题在 chat.js 里找不到了（标题改过？），先跳过：' + '、'.join(missing))
    routes = []
    for lang in LANGS:
        route = faq_path(lang)
        target = ROOT / route.lstrip('/') / 'index.html'
        target.parent.mkdir(exist_ok=True, parents=True)
        target.write_text(render_faq(lang), encoding='utf-8')
        routes.append(route)
    (ROOT / 'llms.txt').write_text(render_llms(), encoding='utf-8')
    print('faq 页 ok：中文 %d 条、英文 %d 条 → /reference/<lang>/faq/ + /llms.txt' % tuple(sum(len(r) for _, r in selected(l)) for l in LANGS))
    return routes


if __name__ == '__main__':
    build()
