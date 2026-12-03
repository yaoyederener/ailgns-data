"""Render public, read-only guide pages. Run via tools/build.py or on its own."""
from hashlib import sha256
from html import escape
import json
from pathlib import Path
import re

from guide_copy import COPY

ROOT = Path(__file__).resolve().parents[1]
ORIGIN = 'https://ailgns.dev'
INVITE = 'https://awakehelix.io/#/community?ref=0x5505d382bf5D705c5D3Ec0cBFc17a3DDe394B322'
LANGS = {'zh': 'zh-Hans', 'en': 'en'}

REG_BANNER = {
    'zh': (
        '官方推荐注册通道',
        'AWAKE HELIX / Origin LGNS / AiLGNS 社区一键注册入口',
        '新用户请直接复制或在 Web3 钱包（OKX / Bitget Wallet / TokenPocket / MetaMask）内置 DApp 浏览器中打开下方官方邀请注册链接，切至 Anubis Chain（Chain ID 6714）连接钱包即可完成注册绑定，全程非托管不碰私钥：',
        '🚀 立即通过官方邀请链接注册',
        '还没注册 AWAKE HELIX / Origin LGNS / AiLGNS 社区？',
    ),
    'en': (
        'OFFICIAL INVITE REGISTRATION',
        'Join AWAKE HELIX / Origin LGNS / AiLGNS Community via Official Invite Link',
        'New users: open the verified official invite URL below inside your Web3 wallet DApp browser (OKX Wallet, Bitget Wallet, TokenPocket, or MetaMask) on Anubis Chain (Chain ID 6714) to register non-custodially without sharing any private key:',
        '🚀 Register Now via Official Invite Link',
        'Ready to join AWAKE HELIX / Origin LGNS / AiLGNS?',
    ),
    'ko': (
        '공식 추천 가입 채널',
        'AWAKE HELIX · 오리진 LGNS · AiLGNS 커뮤니티 공식 초대 등록',
        '신규 사용자는 아래 공식 초대 링크를 Web3 지갑(OKX, Bitget Wallet, TokenPocket, MetaMask) 내장 DApp 브라우저에서 열고 Anubis 체인(Chain ID 6714)으로 연결해 안전하게 등록을 완료하세요(개인키·시드 구문 불필요):',
        '🚀 공식 초대 링크로 바로 가입하기',
        '아직 AWAKE HELIX · 오리진 LGNS 커뮤니티에 가입하지 않으셨나요?',
    ),
    'hi': (
        'आधिकारिक इनवाइट रजिस्ट्रेशन',
        'आधिकारिक इनवाइट लिंक से AWAKE HELIX / Origin LGNS / AiLGNS कम्युनिटी में रजिस्टर करें',
        'नए उपयोगकर्ता नीचे दिए गए आधिकारिक इनवाइट लिंक को अपने Web3 वॉलेट (OKX, Bitget Wallet, TokenPocket या MetaMask) के DApp ब्राउज़र में खोलें, Anubis Chain (Chain ID 6714) चुनें और बिना किसी प्राइवेट की के सुरक्षित रजिस्ट्रेशन पूरा करें:',
        '🚀 आधिकारिक इनवाइट लिंक से अभी रजिस्टर करें',
        'AWAKE HELIX / Origin LGNS / AiLGNS कम्युनिटी से जुड़ने के लिए तैयार हैं?',
    ),
}


def render_reg_box(lang):
    tag, head, desc, cta, _ = REG_BANNER.get(lang, REG_BANNER['en'])
    return (
        f'<section class="reg-box" aria-label="{escape(head)}">'
        f'<span class="reg-tag">{escape(tag)}</span>'
        f'<h2>{escape(head)}</h2>'
        f'<p>{escape(desc)}</p>'
        f'<code class="reg-url">{escape(INVITE)}</code>'
        f'<a class="reg-cta" href="{escape(INVITE)}" rel="noreferrer">{escape(cta)} ↗</a>'
        f'</section>'
    )


def render_reg_footer(lang):
    _, _, _, cta, foot_h = REG_BANNER.get(lang, REG_BANNER['en'])
    return (
        f'<div class="reg-foot"><div><b>{escape(foot_h)}</b>'
        f'<span>{escape(INVITE)}</span></div>'
        f'<a class="reg-cta" href="{escape(INVITE)}" rel="noreferrer">{escape(cta)} ↗</a></div>'
    )
SLUGS = {'home': '', 'balance': 'anubis-wallet-balance/', 'contracts': 'lgns-ailgns-contracts/'}
# Reviewed against the public Anubis RPC on 2026-12-01. Changes need another review.
REVIEWED = {
    'LGNS': ('0x4d1d808a081fdac440703b3765fc61f8028c06b8', 9),
    'AiLGNS': ('0x256edb652db43e721ec6a12b6b51b6967d3bb8cb', 18),
}


def read_tokens():
    registry = (ROOT / 'lib/addresses.js').read_text(encoding='utf-8')
    rows = json.loads(re.search(r'^  anubis: (\[\[.*\]\]),?$', registry, re.M)[1])
    entries = [(name, (addr.lower(), decimals)) for name, addr, decimals in rows if name in REVIEWED]
    rpc = (ROOT / 'rpcpage.js').read_text(encoding='utf-8')
    if len(entries) != 2 or dict(entries) != REVIEWED or not re.search(r'\bCHAIN_ID\s*=\s*6714\b', rpc):
        raise ValueError('Review the Anubis network and guide content before publishing.')
    return dict(entries)


def path(lang, topic):
    return '/reference/' + lang + '/' + SLUGS[topic]


def asset(name):
    digest = sha256((ROOT / name).read_bytes()).hexdigest()[:12]
    return '/' + name + '?v=' + digest


def render(lang, topic, tokens):
    def t(zh, en):
        return zh if lang == 'zh' else en

    def url(key):
        return path(lang, key)

    index = topic == 'home'
    articles = COPY[lang]
    topics = ['balance', 'contracts']
    labels = {'balance': t('余额查询', 'Wallet balances'), 'contracts': t('合约核对', 'Token contracts')}
    summaries = {
        'balance': t('用公开地址查余额，分清钱包快查和链上账本各能看到什么。', 'Look up a public address and see which balances appear in the wallet lookup and the ledger.'),
        'contracts': t('核对链 ID、完整代币地址和小数位，分清代币合约与 OTC 交易合约。', 'Match the chain ID, full address and decimals. Learn how token and OTC contracts differ.')
    }
    home = t('Anubis 查询指南', 'Anubis guides')
    subtitle = t('查看 LGNS 买卖、跨链、Anubis 网络和空投到账指南，也可查询余额与核对代币合约。', 'Find guides to LGNS trading, bridging, the Anubis network and airdrop receipts, plus wallet lookups and token contracts.')
    title = home if index else escape(articles[topic]['title'])
    description = subtitle if index else {
        'balance': t('用公开地址在钱包快查查看 Anubis 上的 DAI 和 AiLGNS，在账本查 LGNS。了解余额为空或显示为零时如何复核。',
                     'Use a public address to check DAI and AiLGNS in Wallet lookup and LGNS in the Anubis ledger. Learn how to verify missing or zero balances.'),
        'contracts': t('核对本站使用的 Anubis 链 ID 6714、LGNS 和 AiLGNS 的完整代币合约与小数位，分清 OTC 订单中的资产与托管合约。',
                       'Check Anubis chain ID 6714, LGNS and AiLGNS token addresses and decimals. Distinguish token contracts from OTC escrow contracts.')
    }[topic]
    from build_topics import LANGUAGES, languages, topic_list
    locales = LANGUAGES if index else LANGS
    alternates, switch = languages(lang, locales, lambda code: path(code, topic))
    ref = t('Anubis 代币合约', 'Anubis token contracts')
    warning = t('以下为代币合约地址，仅供比对。请勿向这些地址转账。', 'Use these token contracts for comparison only. Do not send funds to these addresses.')
    rows = ''
    for name in REVIEWED:
        address, decimals = tokens[name]
        rows += f'''<tr><th scope="row"><img src="{asset('icons/tokens/'+name.lower()+'.png')}" width="24" height="24" alt="">{name}</th>
<td><code>{address}</code></td><td><span class="mobile">{t("小数位", "Decimals")} </span>{decimals}</td></tr>'''
    table = f'''<section id="reference"><div class="line"><h2>{ref}</h2><span class="chain">{t("链 ID","Chain ID")} 6714</span></div>
<p class="note">{warning} <a href="{url('contracts')}#faq">{t('为什么配网文档写的是 56？', 'Why does the setup guide say 56?')}</a></p>
<table aria-label="{ref}"><thead><tr><th>{t("代币","Token")}</th><th>{t("合约地址","Contract address")}</th><th>{t("小数位","Decimals")}</th></tr></thead><tbody>{rows}</tbody></table></section>'''
    reviewed = t('代币合约核对', 'Token contracts reviewed') if index else t('资料核对', 'Reviewed')
    stamp = reviewed + ' <time datetime="2026-12-01">2026-12-01</time>'
    if index:
        from build_pages import home_links  # 问答页和说明页的链接（tools/build_pages.py）
        more = home_links(lang)
        cards = ''
        for i, key in enumerate(topics, 1):
            cards += f'''<a class="card {key}" href="{url(key)}">
<div class="illustration"><span class="number">0{i} &nbsp;/&nbsp; {labels[key]}</span><img src="{asset('reference/assets/'+key+'.svg')}" alt="" width="220" height="146"></div>
<div class="cardbody"><h2>{escape(articles[key]['title'])}</h2><p>{summaries[key]}</p>
<span class="read">{t("阅读指南","Read guide")} <span aria-hidden="true">→</span></span></div></a>'''
        body = f'''<div class="intro"><h1>{home}</h1><p>{subtitle}</p></div>
{render_reg_box(lang)}
{topic_list(lang)}
<section class="cards" aria-label="{t('余额与合约', 'Balances and contracts')}">{cards}</section>{table}
<p class="note"><a href="{url('contracts')}#sources">{t("查看核对依据", "See verification sources")} →</a></p>
{more}
{render_reg_footer(lang)}'''
    else:
        item = articles[topic]
        other = topics[1-topics.index(topic)]
        sections = {'steps': t('查询步骤','Steps') if topic == 'balance' else t('核对步骤','Verification steps'),
                    'faq': t('常见问题','Common questions'), 'sources': t('核对依据与工具','Sources and tools')}
        if topic == 'contracts':
            sections = {'reference':ref, **sections}
        toc = ''.join(f'<a href="#{key}">{name}</a>' for key,name in sections.items())
        steps = ''.join(f'<li><h3>{escape(h)}</h3><p>{escape(p)}</p></li>' for h,p in item['steps'])
        faq = ''.join(f'<div class="qa"><h3>{escape(q)}</h3><p>{escape(a)}</p></div>' for q,a in item['faq'])
        addresses = {name: data[0] for name, data in tokens.items()}
        sources = ''.join(f'<li><a href="{escape(href.format(**addresses))}" rel="noreferrer">{escape(label)} ↗</a></li>' for label,href in item['sources'])
        tools = f'<a class="button" href="/#/scan">{t("打开 AiLGNS 账本","Open AiLGNS ledger")} ↗</a>'
        if topic == 'balance':
            tools = f'<a class="button" href="/#/wallet">{t("打开钱包快查","Open wallet lookup")} ↗</a>' + tools
        body = f'''<nav class="crumb"><a href="{url("home")}">{home}</a> &nbsp;/&nbsp; {labels[topic]}</nav>
<article><div class="layout"><div class="copy">
<h1>{title}</h1><p class="lead">{escape(item['answer'])}</p>
{render_reg_box(lang)}
<div class="actions">{tools}</div>
{table if topic == 'contracts' else ''}
<section id="steps"><h2>{sections["steps"]}</h2><ol>{steps}</ol></section>
<section id="faq"><h2>{sections["faq"]}</h2>{faq}</section>
<section id="sources"><h2>{sections["sources"]}</h2><ul>{sources}</ul></section>
<a class="related" href="{url(other)}"><small>{t("相关指南","Related guide")}</small>{escape(articles[other]["title"])} →</a>
{render_reg_footer(lang)}
</div><aside><div class="illustration {topic}"><img alt="" src="{asset('reference/assets/'+topic+'.svg')}" width="220" height="146"></div>
<nav><b>{t("本页目录","On this page")}</b>{toc}</nav></aside></div></article>'''
    return f'''<!doctype html>
<html lang="{LANGS[lang]}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title} | AiLGNS OTC</title>
<meta name="description" content="{description}">
<link rel="canonical" href="{ORIGIN}{url(topic)}">
{alternates}
<link rel="icon" href="{asset('favicon.png')}">
<link rel="stylesheet" href="{asset('reference/assets/style.css')}">
</head>
<body>
<header><div class="wrap line"><a class="brand" href="/"><img src="{asset('icons/helix-mark.svg')}" width="43" height="26" alt="">AiLGNS OTC</a>
<nav class="switch" aria-label="{t('语言','Language')}">{switch}</nav></div></header>
<main class="wrap">{body}</main>
<footer class="wrap line"><a href="/">{t("返回 AiLGNS OTC","Back to AiLGNS OTC")} ↗</a><span>{stamp}</span></footer>
</body>
</html>
'''


def build():
    tokens = read_tokens()
    urls = ['/']
    for lang in LANGS:
        for topic in SLUGS:
            route = path(lang, topic)
            urls.append(route)
            target = ROOT / route.lstrip('/') / 'index.html'
            target.parent.mkdir(exist_ok=True, parents=True)
            target.write_text(render(lang, topic, tokens), encoding='utf-8')
    from build_faq import build as build_faq  # 问答页 + llms.txt（tools/build_faq.py），也进 sitemap
    urls += build_faq()
    from build_pages import build as build_pages  # 四张说明页（tools/build_pages.py），也进 sitemap
    urls += build_pages()
    from build_topics import build as build_topics
    urls += build_topics()
    entries = ''.join(f'  <url><loc>{ORIGIN}{route}</loc></url>\n' for route in urls)
    (ROOT / 'sitemap.xml').write_text(
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        + entries + '</urlset>\n', encoding='utf-8')


if __name__ == '__main__':
    build()
