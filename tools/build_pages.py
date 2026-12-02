"""Render the public explainer pages under /reference/<lang>/ (AI 收录第二步).

站长 2026-12-02：「做第二步」——写几张真正讲清楚的说明页（怎么买卖、交易安全、域名、官方网址），中英文。
和问答页（tools/build_faq.py）一样：不靠脚本就能读，不进网站菜单，主站里没有入口，只列在 sitemap.xml / llms.txt 里。
- 这里的文字是照客服标准答案（chat.js 的 FAQ）和合约源码写的。标准答案或合约以后改了，build 会打印「说明页该复查」
  （见 GUARD / CODE_GUARD），提醒回来改这里的文字；只提醒，不让打包失败。
- 网址、代币地址、托管合约地址、交流群链接都是打包时从代码里读的（lib/domains.js、lib/addresses.js、lib/group.js），不手抄。
- 只放公开信息；游戏、抽奖、领奖玩法、内部钱包安排不写。
Run via tools/build.py (through build_guides.build) or on its own.
"""
from html import escape
import json
import re

from build_guides import LANGS, ORIGIN, ROOT, asset, path as guide_path, read_tokens
from build_faq import RISK, faq_path, read_domains, read_faq

REVIEWED = '2026-12-02'  # 下面的文字最后一次对着标准答案和合约通读的日期
SLUGS = {
    'trade': 'how-to-buy-sell-ailgns/',
    'safety': 'is-ailgns-otc-safe/',
    'names': 'ailgns-names/',
    'official': 'official-links/',
}
SOURCE = 'https://github.com/yaoyederener/ailgns-data/blob/main/contracts/AilgnsOtcEscrow.sol'  # 和 otc.js 的「开源源码」是同一个链接
# 这些页面依赖的标准答案原文：(chat.js 里的问题, [答案里必须还在的原话…])
GUARD = [
    ('手续费多少？', ['成交手续费 1%', '由吃单方承担', '挂单、撤单、到期退回都不收费']),
    ('资金安全吗？', ['没有管理员、不能升级', '未经第三方审计']),
    ('这是官方的吗？', ['AWAKE HELIX 官方认证']),
    ('怎么买 AiLGNS？', ['「买入 AiLGNS」', '第一次会先授权 DAI']),
    ('怎么挂单卖 AiLGNS？', ['「发布挂单」', '「我要卖 AiLGNS」']),
    ('怎么撤单、把币取回？', ['「我的挂单」', '10 分钟到 30 天']),
    ('为什么我的挂单发不出去，提示价格比对方低（高）了 5% 以上？', ['5%']),
    ('这里能买卖 LGNS 吗？', ['约 50% 的税']),
    ('交易所盘口在哪？', ['ailgns.dev/#/trade']),
    ('支持哪些钱包、怎么连接？', ['OKX、Bitget Wallet、TokenPocket、MetaMask']),
    ('Anubis 网络怎么加？', ['Chain ID 6714', 'https://rpc.anubispace.org']),
    ('怎么注册域名？', ['英文 5 位以上 5 DAI、4 位 160、3 位 640', '中文 3 字以上 5 DAI、2 字 50', '1–100 年', '用 DAI 或 AiLGNS 付']),
    ('域名怎么续费、到期怎么办？', ['90 天宽限期', '1/2/3/5/10 年']),
    ('域名怎么转给别人？', ['买家另付 3% 手续费']),
    ('域名能注销 / 退费吗？', ['没有「注销退款」的功能']),
    ('什么是创世域名？', ['前 1 万个']),
    ('网站打不开 / 备用网址？', ['主站 ailgns.dev']),
    ('买了 AiLGNS 没到账 / 有个「新 AILGNS」是真的吗？', ['深色', '假币', '🚫假AILGNS']),
    ('App 怎么下载？', ['不在苹果商店和安卓商店']),
]
# 合约源码里必须还在的原话：(文件, [原话…])
CODE_GUARD = [
    ('contracts/AilgnsOtcEscrow.sol', ['FEE_BPS = 100;', 'MIN_DURATION = 10 minutes;', 'MAX_DURATION = 30 days;']),
    ('contracts/AilgnsNames.sol', ['GRACE = 90 days;']),
]


def page_path(lang, topic):
    return '/reference/' + lang + '/' + SLUGS[topic]


def stale():
    """标准答案 / 合约变了、这里的文字该复查的地方。空列表 = 都对得上。"""
    faq, out = read_faq(), []
    for q, needles in GUARD:
        a = faq.get(q)
        out += ['标准答案「%s」%s' % (q, '找不到了' if a is None else '里没有了「' + n + '」') for n in needles if a is None or n not in a]
    for name, needles in CODE_GUARD:
        src = (ROOT / name).read_text(encoding='utf-8')
        out += ['%s 里没有了「%s」' % (name, n) for n in needles if n not in src]
    return sorted(set(out))


def context():
    """打包时从代码里读的事实。读不到的那一项给 None，对应的那一段就不出，不让打包失败。"""
    main, backups = read_domains()
    registry = (ROOT / 'lib/addresses.js').read_text(encoding='utf-8')
    escrow = {}
    for name, label in [('AiLGNS', 'OTC 托管 · AiLGNS'), ('LGNS', 'OTC 托管 · LGNS')]:
        m = re.search(r'\{ n: "' + re.escape(label) + r'", a: "(0x[0-9a-f]{40})", k: "contract", c: "anubis", e: "escrow"', registry)
        if m:
            escrow[name] = m[1]
    if len(escrow) != 2:
        print('说明页：lib/addresses.js 里找不到 AiLGNS / LGNS 的 OTC 托管合约（名字改过？），「托管合约地址」那一段先不出')
        escrow = None
    g = re.search(r'export const GROUP = \{ name: "([^"]+)", gid: "[^"]+", link: "(https://[^"]+)" \}', (ROOT / 'lib/group.js').read_text(encoding='utf-8'))
    if not g:
        print('说明页：lib/group.js 里读不到交流群，官方渠道里先不写群')
    return {'main': main, 'backups': backups, 'ailgns': read_tokens()['AiLGNS'][0], 'escrow': escrow, 'group': (g[1], g[2]) if g else None}


def rich(text):
    """纯文字 → HTML：转义，网址变链接（句尾的标点不算进网址）。"""
    def link(m):
        url, tail = m[0], ''
        while url[-1] in '.,;:':
            url, tail = url[:-1], url[-1] + tail
        return f'<a href="{url}" rel="noreferrer">{url}</a>{tail}'

    s = escape(text, quote=False)
    s = re.sub(r'https?://[^\s<>"\'，。；、）)]+', link, s)
    return re.sub(r'(?<![/\w.])ailgns\.dev(/#/[A-Za-z0-9/_-]*)', lambda m: f'<a href="{m[1]}">{m[0]}</a>', s)


def copy(lang, topic, c):
    """一张页面的文字。段落类型：p 段落、ul 列表、ol 步骤 [(小标题, 说明)]、qa 问答 [(问, 答)]、
    table 托管合约表、link (文字, 站内路径)。"""
    zh = lang == 'zh'
    urls = ['https://' + c['main'] + '/'] + ['https://' + h + '/' for h in c['backups']]
    backups = ('、' if zh else ', ').join(c['backups'])
    if topic == 'trade':
        if zh:
            return {
                'label': '买卖教程',
                'title': '怎么在 AiLGNS OTC 买卖 AiLGNS 和 LGNS？',
                'description': '在 AiLGNS OTC（ailgns.dev）买入、卖出、挂单和撤单的完整步骤：要准备什么钱包和 DAI，手续费 1% 由谁付，成交后钱到哪里，挂单发不出去怎么办。',
                'lead': '用钱包打开 ailgns.dev，在首页的挂单列表里挑一张，点「买入」或「卖出」，输入数量，在钱包里确认，一笔交易就完成：币和 DAI 同时交换，各自直接到钱包。也可以点「发布挂单」自己定价，等别人来成交。成交手续费 1%，由吃单的一方付；挂单、撤单不收费。',
                'buttons': [('打开 AiLGNS OTC', '/#/otc'), ('交易所盘口', '/#/trade')],
                'sections': [
                    ('prepare', '开始前要准备什么', [
                        ('ul', [
                            '钱包：支持 OKX、Bitget Wallet、TokenPocket、MetaMask 等。手机上在钱包 App 的「DApp 浏览器 / 发现」里打开 ailgns.dev，网站会自动识别钱包；电脑上要装浏览器插件钱包。不用注册账号，没有密码。',
                            '网络：AiLGNS OTC 在 Anubis 链上（Chain ID 6714，RPC https://rpc.anubispace.org ）。网站会自动帮你添加和切换网络，在钱包里确认即可。',
                            'DAI：买币用 Anubis 链上的 DAI 付款，另外留一点 DAI 付 Gas。DAI 是 Anubis 链的主币，钱包切到 Anubis 链后，主余额就是它。',
                            '不用开会员，也不用注册域名，连上钱包就能买卖。',
                        ]),
                        ('p', '手里只有 USDT 的，可以先用跨链桥换成 Anubis 链的 DAI：ailgns.dev/#/usdt （试运行中，第一次请先用小额试）。'),
                    ]),
                    ('buy', '买入步骤', [('ol', [
                        ('打开 OTC 页', '打开 ailgns.dev/#/otc 。默认是 AiLGNS 市场；要买 LGNS，把上面的币种切到「LGNS」。'),
                        ('挑一张卖单', '在「买入 AiLGNS」列表里挑一张。每张单的单价都是挂单人自己定的，你吃哪张，就按那张单上写的单价成交。'),
                        ('输入数量', '点「买入」，输入要买的数量。'),
                        ('在钱包里确认', '第一次会先请你授权 DAI，再确认成交。成交后，币直接到你的钱包。'),
                    ])]),
                    ('sell', '卖出的两种办法', [('ol', [
                        ('直接卖给现成的买单', '在「卖出 AiLGNS」列表里挑一张买单，点「卖出」，输入数量，在钱包里确认，马上成交，DAI 直接到你的钱包。这时你是吃单的一方，付 1% 手续费。'),
                        ('自己挂单，等人来买', '点「发布挂单」→ 选「我要卖 AiLGNS」→ 填数量、单价、有效期 → 在钱包里确认。币会存进托管合约，有人买就自动成交，DAI 直接到你的钱包。挂单的一方不付手续费。'),
                        ('不想卖了就撤单', '成交前随时可以在「我的挂单」里撤单，币马上退回。有效期到了还没成交，剩下的币自动原路退回，不收任何费用。'),
                    ])]),
                    ('fees', '手续费和价格', [('ul', [
                        '成交手续费 1%，由吃单方承担，直接从收到的币里扣。挂单、撤单、到期退回都不收费。手续费写死在合约里，谁都改不了。',
                        '价格都是挂单人自己定的，网站不给指导价。把手续费算进去，实际到手的均价会和挂单价差 1% 左右。',
                        '挂单有效期从 10 分钟到 30 天自选。',
                        '卖单的价比盘口里现成的最高买单低 5% 以上，或者买单的价比现成的最低卖单高 5% 以上，都发不出去：这种情况直接吃那张单更划算，或者按页面提示调整单价。',
                        '买卖 LGNS 要留意：LGNS 在 Anubis 链 DEX 卖出要扣约 50% 的税，所以场外 LGNS 的合理价本来就比 DEX 显示价低不少，下单前自己核对一遍价格。',
                    ])]),
                    ('faq', '成交之后', [('qa', [
                        ('成交后钱在哪？', '成交那一刻，币和 DAI 就直接到了各自的钱包，不用再领，本站不经手。把钱包切到 Anubis 链，主余额就是 DAI，在别的链上看不到。'),
                        ('在哪查我的订单和成交？', '打开账本 ailgns.dev/#/scan ，输入你的钱包地址，能看到正在挂的单和每一笔成交。'),
                        ('交易失败或没到账怎么办？', '先看钱包里这笔交易的状态：显示「失败」的，币不会被扣，只花了少量 Gas；一直「等待中」的，通常是 Gas 不够或网络拥堵。还解决不了，请到 ailgns.dev/#/feedback 提交工单，附上钱包地址和交易哈希。'),
                        ('有交易所那样的盘口吗？', '有：ailgns.dev/#/trade ，有买卖盘深度、K 线和一键买卖。限价是自己定价挂单，市价是从最优价逐张自动吃单。撮合用的还是同一个 OTC 托管合约，和普通版是同一批挂单。'),
                        ('还有别的市场吗？', '除了 AiLGNS 和 LGNS，OTC 页「更多币种」里还有 gLGNS、LP、fLGNS、RM 等市场，都用 DAI 结算，吃单手续费 1%。fLGNS 和 RM 是第三方项目的代币，本站只提供担保交易这个工具，不为币本身做担保。'),
                    ])]),
                ],
            }
        return {
            'label': 'How to trade',
            'title': 'How to buy and sell AiLGNS and LGNS on AiLGNS OTC',
            'description': 'Step-by-step guide to buying, selling, posting and cancelling orders on AiLGNS OTC (ailgns.dev): the wallet and DAI you need, who pays the 1% fee, where the money goes after a trade, and what to do when an order will not post.',
            'lead': 'Open ailgns.dev in your wallet, pick an order from the list on the home page, tap “Buy” or “Sell”, enter the amount and confirm in your wallet. One transaction completes the trade: the coins and the DAI swap at the same moment and go straight to each wallet. You can also tap “Post an order” to set your own price and wait for someone to take it. The trade fee is 1%, paid by the side that takes the order; posting and cancelling are free.',
            'buttons': [('Open AiLGNS OTC', '/#/otc'), ('Order book', '/#/trade')],
            'sections': [
                ('prepare', 'What you need before you start', [
                    ('ul', [
                        'A wallet: OKX, Bitget Wallet, TokenPocket, MetaMask and others are supported. On a phone, open ailgns.dev inside the wallet app\'s “DApp browser / Discover” and the site detects the wallet; on a computer you need a browser-extension wallet. There is no account to register and no password.',
                        'The network: AiLGNS OTC runs on the Anubis chain (chain ID 6714, RPC https://rpc.anubispace.org ). The site adds and switches the network for you; just confirm in your wallet.',
                        'DAI: you pay for coins with DAI on the Anubis chain, and you need a little extra DAI for gas. DAI is the main coin of the Anubis chain, so once your wallet is on Anubis the main balance is DAI.',
                        'No membership and no name registration is needed. Connect a wallet and you can trade.',
                    ]),
                    ('p', 'If you only hold USDT, you can first use the bridge to get DAI on Anubis: ailgns.dev/#/usdt (trial run; try a small amount the first time).'),
                ]),
                ('buy', 'How to buy', [('ol', [
                    ('Open the OTC page', 'Open ailgns.dev/#/otc . It starts on the AiLGNS market; to buy LGNS, switch the coin at the top to “LGNS”.'),
                    ('Pick a sell order', 'Choose one from the “Buy AiLGNS” list. Every order\'s price is set by the person who posted it, and you trade at the price written on the order you take.'),
                    ('Enter the amount', 'Tap “Buy” and enter how much you want to buy.'),
                    ('Confirm in your wallet', 'The first time, you approve DAI first and then confirm the trade. After it fills, the coins go straight to your wallet.'),
                ])]),
                ('sell', 'Two ways to sell', [('ol', [
                    ('Sell straight into an existing buy order', 'Choose a buy order from the “Sell AiLGNS” list, tap “Sell”, enter the amount and confirm in your wallet. It fills at once and the DAI goes straight to your wallet. Here you are the side taking the order, so you pay the 1% fee.'),
                    ('Post your own order and wait for a buyer', 'Tap “Post an order” → choose “I want to sell AiLGNS” → enter the amount, price and valid time → confirm in your wallet. Your coins go into the escrow contract. When someone buys, it fills automatically and the DAI goes straight to your wallet. The side that posts the order pays no fee.'),
                    ('Cancel if you change your mind', 'Any time before it fills, you can cancel under “My orders” and the coins come back right away. If the valid time runs out before it fills, the remaining coins are returned automatically, with no fee.'),
                ])]),
                ('fees', 'Fees and prices', [('ul', [
                    'The trade fee is 1%, paid by the side that takes the order and deducted from the coins received. Posting, cancelling and expiry refunds are free. The fee is fixed in the contract and nobody can change it.',
                    'Prices are set by the people who post orders; the site gives no guide price. With the fee included, your actual average price differs from the posted price by about 1%.',
                    'An order\'s valid time is your choice, from 10 minutes to 30 days.',
                    'A sell order will not post if its price is more than 5% below the highest existing buy order, and a buy order will not post if its price is more than 5% above the lowest existing sell order. In that case taking that order directly is the better deal, or adjust the price as the page suggests.',
                    'A note on LGNS: selling LGNS on the Anubis DEX carries a tax of about 50%, so a fair OTC price for LGNS is naturally well below the price the DEX displays. Check the price yourself before you trade.',
                ])]),
                ('faq', 'After the trade', [('qa', [
                    ('Where is my money after a trade?', 'The moment a trade fills, the coins and the DAI are already in each wallet. There is nothing to claim and the site never holds the funds. Switch your wallet to the Anubis chain and the main balance is DAI; you cannot see it on other chains.'),
                    ('Where can I see my orders and trades?', 'Open the ledger at ailgns.dev/#/scan and enter your wallet address to see your open orders and every trade.'),
                    ('What if a trade fails or nothing arrives?', 'Check the transaction\'s status in your wallet. If it says “failed”, no coins were taken and you only spent a little gas. If it stays “pending”, there is usually not enough gas or the network is busy. If that does not solve it, submit a ticket at ailgns.dev/#/feedback with your wallet address and the transaction hash.'),
                    ('Is there an exchange-style order book?', 'Yes: ailgns.dev/#/trade has order-book depth, candlestick charts and one-tap buying and selling. A limit order posts at your own price; a market order takes orders one by one from the best price. Matching uses the same OTC escrow contract and the same set of orders as the standard page.'),
                    ('Are there other markets?', 'Besides AiLGNS and LGNS, “More coins” on the OTC page lists markets for gLGNS, LP, fLGNS, RM and others, all settled in DAI with a 1% fee for the side that takes the order. fLGNS and RM are third-party tokens: the site only provides the escrow trading tool and does not vouch for the tokens themselves.'),
                ])]),
            ],
        }
    if topic == 'safety':
        if zh:
            sections = [
                ('flow', '一笔交易里，币和钱怎么走', [('ol', [
                    ('挂单：币进托管合约', '发布卖单时，要卖的币从挂单人自己的钱包存进托管合约（挂买单时存进去的是 DAI）。成交或退回之前，一直锁在合约里。'),
                    ('成交：一笔交易里同时交换', '吃单的一方付款，付的钱直接到挂单人的钱包，合约里锁着的币直接到吃单方的钱包。付款和收币在同一笔交易里，要么都成功，要么都不成功。'),
                    ('没成交：原路退回', '挂单人随时可以撤单，币马上退回；有效期到了还没成交，剩下的币自动原路退回，不收费。'),
                ])]),
                ('rules', '写死在合约里的规则', [('ul', [
                    '没有管理员，不能升级：合约部署以后，谁都改不了规则。',
                    '手续费固定 1%，由吃单方承担，从收到的币里扣；挂单、撤单、到期退回不收费。',
                    '挂单有效期最短 10 分钟，最长 30 天。',
                    '源码公开：' + SOURCE + ' （OTC 页面上的「开源源码」链接就是它）。',
                ])]),
            ]
            if c['escrow']:
                sections.append(('contracts', '托管合约地址', [
                    ('p', '下面是 Anubis 链（Chain ID 6714）上 AiLGNS 和 LGNS 两个市场的托管合约，仅供核对。买卖请在网站页面上操作，不要直接向合约地址转账。'),
                    ('table', [('AiLGNS', c['escrow']['AiLGNS']), ('LGNS', c['escrow']['LGNS'])]),
                    ('link', ('代币本身的合约地址，见「如何核对 LGNS 和 AiLGNS 的合约与网络？」', guide_path(lang, 'contracts'))),
                ]))
            sections += [
                ('limits', '合约保证不了的事', [('ul', [
                    '合约未经第三方审计。任何项目、合约都可能遭受攻击。',
                    '价格由挂单人自己定：挂错价、吃错单，合约都会照单成交，链上成交不能撤销。下单前自己核对单价和数量。',
                    '只有在官方网址上操作，用的才是这套合约。仿冒页面用的不是本站的合约，在那里付的钱没有经过本站，本站追不回。',
                    'fLGNS、RM 等是第三方项目的代币，本站只提供担保交易这个工具，不为币本身做担保。',
                    '本站绝不会向你索取私钥或助记词。任何以本站名义私聊要私钥、要转账的都是诈骗。',
                ])]),
                ('faq', '常见问题', [('qa', [
                    ('团队能动我挂单里的币吗？', '不能。合约没有管理员，也不能升级。锁在合约里的币只有两个去向：成交时给吃单的一方（其中 1% 是手续费），或者撤单、到期时退回挂单人。'),
                    ('这是官方的吗？', '本站是 AWAKE HELIX 官方认证的 AiLGNS OTC 服务站。'),
                    ('怎么自己核对一笔交易？', '打开账本 ailgns.dev/#/scan ，输入你的钱包地址或交易哈希，能看到每一笔挂单、成交和退回。'),
                    ('出了问题找谁？', '到 ailgns.dev/#/feedback 提交工单，附上钱包地址、交易哈希和截图。'),
                ])]),
            ]
            return {
                'label': '交易安全',
                'title': 'AiLGNS OTC 的担保交易安全吗？币和钱是怎么走的？',
                'description': 'AiLGNS OTC 用智能合约做担保：挂单的币锁在合约里，付款和收币在同一笔交易里完成，到期自动退回。本页说明资金流向、合约定死的规则、托管合约地址，以及合约保证不了的风险。',
                'lead': '挂单的币锁在智能合约里，不经过任何人的手。成交时付款和收币在同一笔交易里完成，要么都成功，要么都不成功；到期没成交，币自动原路退回。合约没有管理员、不能升级，1% 的手续费写死在合约里，源码公开。但合约未经第三方审计，链上资产风险很高，建议先小额试用。',
                'buttons': [('打开 AiLGNS OTC', '/#/otc'), ('打开 AiLGNS 账本', '/#/scan')],
                'sections': sections,
            }
        sections = [
            ('flow', 'How coins and money move in one trade', [('ol', [
                ('Posting: the coins go into escrow', 'When a sell order is posted, the coins for sale move from the poster\'s own wallet into the escrow contract (for a buy order, DAI goes in instead). They stay locked in the contract until the order fills or is refunded.'),
                ('Filling: both sides swap in one transaction', 'The side that takes the order pays; the payment goes straight to the poster\'s wallet and the coins locked in the contract go straight to the taker\'s wallet. Payment and delivery happen in the same transaction: either both succeed or neither does.'),
                ('Not filled: returned the way it came', 'The poster can cancel at any time and the coins come back right away. If the valid time runs out before the order fills, the remaining coins are returned automatically, with no fee.'),
            ])]),
            ('rules', 'Rules fixed in the contract', [('ul', [
                'No admin and no upgrades: once the contract is deployed, nobody can change the rules.',
                'The fee is fixed at 1%, paid by the side that takes the order and deducted from the coins received. Posting, cancelling and expiry refunds are free.',
                'An order\'s valid time is at least 10 minutes and at most 30 days.',
                'The source code is public: ' + SOURCE + ' (this is the “Open source” link on the OTC page).',
            ])]),
        ]
        if c['escrow']:
            sections.append(('contracts', 'Escrow contract addresses', [
                ('p', 'These are the escrow contracts of the AiLGNS and LGNS markets on the Anubis chain (chain ID 6714), listed for comparison only. Trade on the site\'s pages; do not send funds directly to a contract address.'),
                ('table', [('AiLGNS', c['escrow']['AiLGNS']), ('LGNS', c['escrow']['LGNS'])]),
                ('link', ('For the token contracts themselves, see “How to verify the LGNS and AiLGNS contracts and network”', guide_path(lang, 'contracts'))),
            ]))
        sections += [
            ('limits', 'What the contract cannot guarantee', [('ul', [
                'The contract has not been audited by a third party. Any project or contract may be attacked.',
                'Prices are set by the people who post orders. If you post at the wrong price or take the wrong order, the contract fills it exactly as written, and an on-chain trade cannot be undone. Check the price and the amount yourself before you confirm.',
                'You are only using this contract when you trade on the official addresses. Imitation pages do not use this site\'s contracts; money paid there never passes through this site and cannot be recovered by it.',
                'fLGNS, RM and similar coins are third-party tokens. The site only provides the escrow trading tool and does not vouch for the tokens themselves.',
                'This site will never ask for your private key or seed phrase. Anyone who messages you privately in this site\'s name asking for a private key or a transfer is a scammer.',
            ])]),
            ('faq', 'Common questions', [('qa', [
                ('Can the team move the coins in my order?', 'No. The contract has no admin and cannot be upgraded. Coins locked in the contract can only go two ways: to the side that takes the order when it fills (1% of that is the fee), or back to the poster on cancellation or expiry.'),
                ('Is this official?', 'This site is the AiLGNS OTC service site officially certified by AWAKE HELIX.'),
                ('How can I check a trade myself?', 'Open the ledger at ailgns.dev/#/scan and enter your wallet address or a transaction hash to see every order posted, filled or refunded.'),
                ('Who do I contact if something goes wrong?', 'Submit a ticket at ailgns.dev/#/feedback with your wallet address, the transaction hash and a screenshot.'),
            ])]),
        ]
        return {
            'label': 'Trade safety',
            'title': 'Is escrow trading on AiLGNS OTC safe? How the coins and money move',
            'description': 'AiLGNS OTC uses a smart contract as escrow: posted coins are locked in the contract, payment and delivery happen in one transaction, and unfilled orders are refunded at expiry. This page covers the flow of funds, the rules fixed in the contract, the escrow addresses and the risks the contract cannot remove.',
            'lead': 'Coins in a posted order are locked in a smart contract and never pass through anyone\'s hands. When a trade fills, payment and delivery happen in the same transaction: either both succeed or neither does. If an order is not filled by its expiry, the coins are returned automatically. The contract has no admin and cannot be upgraded, the 1% fee is fixed in the contract, and the source code is public. The contract has not been audited by a third party and on-chain assets are high-risk, so try a small amount first.',
            'buttons': [('Open AiLGNS OTC', '/#/otc'), ('Open AiLGNS ledger', '/#/scan')],
            'sections': sections,
        }
    if topic == 'names':
        if zh:
            return {
                'label': '域名',
                'title': '.ailgns 域名是什么？怎么注册、续费和转让？',
                'description': '.ailgns 和 .lgns 是 Anubis 链上的名字（NFT）。本页说明价格（每年 5 DAI 起）、注册步骤、续费和 90 天宽限期、转赠与域名市场，以及什么是创世域名。',
                'lead': '.ailgns 和 .lgns 是 Anubis 链上的名字，一个名字就是一个 NFT，归你自己的钱包。设为主名字后，你的地址在 ailgns.dev 全站显示成这个名字。在网站顶部的「域名」栏目注册：英文 5 位以上或中文 3 字以上每年 5 DAI，可以买 1 到 100 年，用 DAI 或 AiLGNS 付。买卖币不需要域名。',
                'buttons': [('打开域名页', '/#/names'), ('打开 AiLGNS 账本', '/#/scan')],
                'sections': [
                    ('price', '价格和取名规则', [('ul', [
                        '英文 5 位以上：每年 5 DAI',
                        '英文 4 位：每年 160 DAI',
                        '英文 3 位：每年 640 DAI',
                        '中文 3 字以上：每年 5 DAI',
                        '中文 2 字：每年 50 DAI',
                        '取名规则：最多 32 个字符；英文最少 3 位，带汉字的最少 2 个字；只能用小写字母 a–z、数字 0–9、连字符 - 和常用汉字。',
                        '可以一次买 1 到 100 年，用 DAI 或 AiLGNS 付款。',
                    ])]),
                    ('register', '注册步骤', [('ol', [
                        ('打开域名页', '用钱包打开 ailgns.dev/#/names 。'),
                        ('查名字', '输入想要的名字，看它能不能注册、每年多少钱。'),
                        ('选年数和付款的币', '选 1 到 100 年，用 DAI 或 AiLGNS 付，在钱包里确认。注册成功后，名字（NFT）就在你的钱包里。'),
                        ('设为主名字', '注册完，页面会提示「设为我的主名字（免费）」，点它并在钱包里确认。之后你的地址在全站显示成这个名字。'),
                    ])]),
                    ('renew', '续费和到期', [('ul', [
                        '续费：在域名页「🔍 查询域名」输入你的域名，下面有续费框，可选 1/2/3/5/10 年或永久。',
                        '到期后有 90 天宽限期，这期间只有原主人能续费。',
                        '过了宽限期，任何人都能重新注册这个名字，所以记得提前续费。',
                    ])]),
                    ('transfer', '转赠、出售和退费', [('ul', [
                        '转赠：在域名页「🔍 查询域名」查到自己的名字，点「🎁 转赠」填对方地址。免费，只付一点 Gas。',
                        '出售：挂到域名市场，自己定价，买家另付 3% 手续费。',
                        '没有注销退款：注册是链上交易，成功后页面和合约里都没有「注销退款」的功能。不想要了可以转赠、卖掉，或者到期不续费。',
                    ])]),
                    ('genesis', '什么是创世域名', [
                        ('p', '全站前 1 万个付费注册的名字是创世域名，按链上注册顺序永久编号，编号跟着名字走，转让、卖出后还是这个编号。在域名页「🔍 查询域名」输入名字就能看到编号。'),
                        ('p', '1 万个创世名额已经注册完，现在新注册的是普通域名；想要创世域名，只能到域名市场向持有人买。'),
                    ]),
                    ('faq', '常见问题', [('qa', [
                        ('买卖币一定要先注册域名吗？', '不用。在 OTC 挂单、买卖只要连上钱包就行。域名是链上名字，不影响正常交易。'),
                        ('域名有什么用？', '设为主名字后，你的地址在全站显示成这个名字；在账本里也可以直接输入域名查到对应的地址。名字是你自己钱包里的 NFT，可以转赠，也可以挂到域名市场出售。'),
                        ('点错了、买错了能退吗？', '链上没有退款功能。情况特殊（比如没看清价格点错了），可以到 ailgns.dev/#/feedback 提交工单说明，技术人员核实后答复。'),
                    ])]),
                ],
            }
        return {
            'label': 'Names',
            'title': 'What are .ailgns names? How to register, renew and transfer one',
            'description': '.ailgns and .lgns are names (NFTs) on the Anubis chain. This page covers prices (from 5 DAI a year), how to register, renewal and the 90-day grace period, transfers and the name market, and what a Genesis name is.',
            'lead': '.ailgns and .lgns are names on the Anubis chain. Each name is an NFT that belongs to your own wallet. Once you set one as your primary name, your address is shown as that name across ailgns.dev. Register under “Names” at the top of the site: an English name of 5 or more characters, or a Chinese name of 3 or more characters, costs 5 DAI a year; you can buy 1 to 100 years and pay in DAI or AiLGNS. You do not need a name to trade coins.',
            'buttons': [('Open the Names page', '/#/names'), ('Open AiLGNS ledger', '/#/scan')],
            'sections': [
                ('price', 'Prices and naming rules', [('ul', [
                    'English, 5 or more characters: 5 DAI a year',
                    'English, 4 characters: 160 DAI a year',
                    'English, 3 characters: 640 DAI a year',
                    'Chinese, 3 or more characters: 5 DAI a year',
                    'Chinese, 2 characters: 50 DAI a year',
                    'Naming rules: at most 32 characters; at least 3 for an English name and at least 2 for a name containing Chinese characters; only lowercase letters a–z, digits 0–9, the hyphen - and common Chinese characters.',
                    'You can buy 1 to 100 years at once and pay in DAI or AiLGNS.',
                ])]),
                ('register', 'How to register', [('ol', [
                    ('Open the Names page', 'Open ailgns.dev/#/names in your wallet.'),
                    ('Look up a name', 'Enter the name you want to see whether it is available and what it costs per year.'),
                    ('Choose the years and the coin to pay with', 'Pick 1 to 100 years, pay in DAI or AiLGNS and confirm in your wallet. Once registered, the name (an NFT) is in your wallet.'),
                    ('Set it as your primary name', 'After registering, the page offers to set it as your primary name (free). Tap it and confirm in your wallet. From then on your address is shown as this name across the site.'),
                ])]),
                ('renew', 'Renewal and expiry', [('ul', [
                    'To renew: on the Names page, enter your name in “🔍 Search names”; a renewal box appears below, with 1/2/3/5/10 years or forever.',
                    'After expiry there is a 90-day grace period in which only the original owner can renew.',
                    'After the grace period anyone can register the name again, so remember to renew early.',
                ])]),
                ('transfer', 'Transfers, sales and refunds', [('ul', [
                    'To give it away: on the Names page, find your own name in “🔍 Search names”, tap “🎁 Transfer” and enter the other person\'s address. It is free apart from a little gas.',
                    'To sell it: list it on the name market at your own price; the buyer pays a separate 3% fee.',
                    'There is no cancel-and-refund: registration is an on-chain transaction, and once it succeeds neither the page nor the contract has a “cancel and refund” function. If you no longer want the name you can give it away, sell it, or simply not renew it.',
                ])]),
                ('genesis', 'What is a Genesis name?', [
                    ('p', 'The first 10,000 paid registrations on the site are Genesis names. They are numbered permanently in on-chain registration order, and the number stays with the name after a transfer or sale. Enter a name in “🔍 Search names” on the Names page to see its number.'),
                    ('p', 'All 10,000 Genesis slots have been registered. Names registered now are ordinary names; a Genesis name can only be bought from its holder on the name market.'),
                ]),
                ('faq', 'Common questions', [('qa', [
                    ('Do I need a name before I can trade coins?', 'No. To post orders or trade on OTC you only need to connect a wallet. A name is an on-chain name and does not affect normal trading.'),
                    ('What is a name for?', 'Once set as your primary name, your address is shown as that name across the site, and in the ledger you can enter a name to find the address behind it. The name is an NFT in your own wallet: you can give it away or list it on the name market.'),
                    ('Can I get a refund if I tapped or bought by mistake?', 'There is no refund function on-chain. In special cases (for example, you misread the price and tapped by mistake), submit a ticket at ailgns.dev/#/feedback explaining what happened, and the team will verify and reply.'),
                ])]),
            ],
        }
    if topic == 'official':
        if zh:
            channels = [
                '问题反馈（工单）：ailgns.dev/#/feedback',
                'App：不在苹果商店和安卓商店，是「把网站加到手机桌面」，做法见 ailgns.dev/#/app 。不下载安装包，不要权限。',
                '备用节点：只认 ailgns.dev/#/rpc 页面上显示的地址。',
                '视频教程：ailgns.dev/#/videos',
            ]
            if c['group']:
                channels.insert(0, '交流群：只认网站右上角「💬 加 OTC 交流群」弹出的二维码和链接。现在的群是 DeBox 上的「%s」： %s 。进群前先把 DeBox 名字改成「志愿者+名字」（例如：志愿者+小张）再申请，否则申请不会通过。' % c['group'])
            return {
                'label': '官方网址',
                'title': 'AiLGNS OTC 的官方网址是什么？怎么分辨仿冒页面和假币？',
                'description': 'AiLGNS OTC 的官方网址是 ailgns.dev，另有 %d 个内容完全相同的备用网址。本页列出全部官方网址和官方渠道，并说明怎么分辨仿冒页面、假 AILGNS 代币和冒充客服的私聊。' % len(c['backups']),
                'lead': '官方网址是 https://%s/ 。备用网址有 %d 个（%s），内容和数据完全一样，主站打不开时换任意一个即可。出现过仿冒本站的页面，卖的「新 AILGNS」是假币。本站绝不会向你索取私钥或助记词，任何私聊要私钥、要转账的都是诈骗。' % (c['main'], len(c['backups']), backups),
                'buttons': [('打开 AiLGNS OTC', '/#/otc'), ('问题反馈', '/#/feedback')],
                'sections': [
                    ('urls', '官方网址和备用网址', [
                        ('ul', [urls[0] + ' （主站）'] + [u + ' （备用）' for u in urls[1:]]),
                        ('p', '本站是 AWAKE HELIX 官方认证的 AiLGNS OTC 服务站。备用网址的内容和数据与主站完全一样。'),
                    ]),
                    ('channels', '官方渠道', [('ul', channels)]),
                    ('spot', '怎么分辨仿冒', [('ol', [
                        ('先看网址', '只认上面列出的网址。别人私聊发来的链接，先和上面的网址逐个字母对一遍。'),
                        ('核对代币合约', '真的 AiLGNS 合约是 %s（Anubis 链，Chain ID 6714）。在本站的 AiLGNS 账本（ailgns.dev/#/scan ）里输入你的钱包地址，带「🚫假AILGNS」字样的就是假币。' % c['ailgns']),
                        ('颜色只能当参考', '出现过的仿冒页面是深色的，标题写着「AiLGNS OTC 担保交易」，卖「新 AILGNS」。本站默认是浅紫色，只有自己打开夜间模式才是深色。颜色可以仿，最终以网址为准。'),
                        ('不理私聊', '客服和技术人员不会私聊向你要私钥、助记词，不会让你转账，也不会让你改节点、「同步」钱包。私聊说能帮你拆 LP 的也是骗子。遇到直接拉黑。'),
                    ])]),
                    ('faq', '常见问题', [('qa', [
                        ('在仿冒页面付了钱怎么办？', '在那个页面付的钱没有经过本站，本站追不回。请到 ailgns.dev/#/feedback 提交工单，把那个页面的网址告诉我们。'),
                        ('主站打不开怎么办？', '换任意一个备用网址，内容和数据完全一样。'),
                        ('网站会要我的私钥或助记词吗？', '绝不会。需要你动手的，只有在你自己的钱包里确认交易。'),
                    ])]),
                ],
            }
        channels = [
            'Feedback (tickets): ailgns.dev/#/feedback',
            'App: it is not in the Apple or Android stores. It works by adding the website to your phone\'s home screen; see ailgns.dev/#/app . There is no installer to download and no permissions to grant.',
            'Backup node: only trust the address shown on the page ailgns.dev/#/rpc',
            'Video tutorials: ailgns.dev/#/videos',
        ]
        if c['group']:
            channels.insert(0, 'Chat group: only trust the QR code and link that pop up from the “💬 Join OTC chat group” button at the top right of the site. The current group is “%s” on DeBox: %s . Before applying, change your DeBox name to “志愿者+name” (for example 志愿者+小张), otherwise the application will not be approved.' % c['group'])
        return {
            'label': 'Official links',
            'title': 'What is the official AiLGNS OTC address? How to spot imitation pages and fake tokens',
            'description': 'The official address of AiLGNS OTC is ailgns.dev, with %d backup addresses that carry identical content. This page lists every official address and channel and explains how to spot imitation pages, fake AILGNS tokens and private messages posing as support.' % len(c['backups']),
            'lead': 'The official address is https://%s/ . There are %d backup addresses (%s) with identical content and data; if the main site will not open, use any of them. Imitation pages have appeared, and the “new AILGNS” they sell is a fake token. This site will never ask for your private key or seed phrase; anyone who messages you privately asking for a private key or a transfer is a scammer.' % (c['main'], len(c['backups']), backups),
            'buttons': [('Open AiLGNS OTC', '/#/otc'), ('Feedback', '/#/feedback')],
            'sections': [
                ('urls', 'Official and backup addresses', [
                    ('ul', [urls[0] + ' (main site)'] + [u + ' (backup)' for u in urls[1:]]),
                    ('p', 'This site is the AiLGNS OTC service site officially certified by AWAKE HELIX. The backup addresses carry exactly the same content and data as the main site.'),
                ]),
                ('channels', 'Official channels', [('ul', channels)]),
                ('spot', 'How to spot an imitation', [('ol', [
                    ('Check the address first', 'Only trust the addresses listed above. If someone sends you a link in a private message, compare it with those addresses letter by letter.'),
                    ('Check the token contract', 'The real AiLGNS contract is %s (Anubis chain, chain ID 6714). Enter your wallet address in the site\'s AiLGNS ledger ( ailgns.dev/#/scan ): anything marked “🚫假AILGNS” (fake AILGNS) is a fake token.' % c['ailgns']),
                    ('Colour is only a hint', 'The imitation pages seen so far are dark, titled “AiLGNS OTC 担保交易” and sell a “new AILGNS”. This site is light purple by default and only turns dark if you switch on night mode yourself. Colours can be copied; the address is what counts.'),
                    ('Ignore private messages', 'Support and technical staff never message you privately to ask for a private key or seed phrase, never ask you to transfer funds, and never ask you to change your node or “sync” your wallet. Anyone offering in a private message to split your LP for you is also a scammer. Block them.'),
                ])]),
                ('faq', 'Common questions', [('qa', [
                    ('What if I paid on an imitation page?', 'Money paid on that page never passed through this site, and this site cannot recover it. Please submit a ticket at ailgns.dev/#/feedback and tell us the address of that page.'),
                    ('What if the main site will not open?', 'Use any of the backup addresses. The content and data are identical.'),
                    ('Will the site ask for my private key or seed phrase?', 'Never. The only thing you are asked to do is confirm transactions in your own wallet.'),
                ])]),
            ],
        }
    raise KeyError(topic)


def links(lang, c=None):
    """[(路由, 标题)]：给问答页、指南首页、llms.txt 列这几张页面用。"""
    c = c or context()
    return [(page_path(lang, k), copy(lang, k, c)['title']) for k in SLUGS]


def home_links(lang):
    """指南首页（build_guides.render 的 home）底下的「更多说明」。"""
    zh = lang == 'zh'
    rows = [(faq_path(lang), 'AiLGNS OTC 常见问题' if zh else 'AiLGNS OTC common questions')] + links(lang)
    items = ''.join(f'<li><a href="{href}">{escape(title, quote=False)}</a></li>' for href, title in rows)
    return f'<section id="more"><h2>{"更多说明" if zh else "More guides"}</h2><ul class="morelist">{items}</ul></section>'


def render_page(lang, topic, c=None):
    def t(zh, en):
        return zh if lang == 'zh' else en

    c = c or context()
    page = copy(lang, topic, c)
    route = page_path(lang, topic)
    home = t('Anubis 查询指南', 'Anubis guides')
    alternates = '\n'.join(f'<link rel="alternate" hreflang="{tag}" href="{ORIGIN}{page_path(l, topic)}">' for l, tag in LANGS.items())
    switch = ''.join(f'<a lang="{LANGS[l]}" hreflang="{LANGS[l]}" href="{page_path(l, topic)}" aria-current="{str(l==lang).lower()}">{label}</a>' for l, label in [('zh', '中文'), ('en', 'English')])
    body, toc = '', ''
    for sid, heading, blocks in page['sections']:
        inner = ''
        for kind, data in blocks:
            if kind == 'p':
                inner += f'<p>{rich(data)}</p>'
            elif kind == 'ul':
                inner += '<ul>' + ''.join(f'<li>{rich(x)}</li>' for x in data) + '</ul>'
            elif kind == 'ol':
                inner += '<ol>' + ''.join(f'<li><h3>{escape(h, quote=False)}</h3><p>{rich(p)}</p></li>' for h, p in data) + '</ol>'
            elif kind == 'qa':
                inner += ''.join(f'<div class="qa"><h3>{escape(q, quote=False)}</h3><p>{rich(a)}</p></div>' for q, a in data)
            elif kind == 'table':
                rows = ''.join(f'''<tr><th scope="row"><img src="{asset('icons/tokens/'+name.lower()+'.png')}" width="24" height="24" alt="">{name}</th>
<td><code>{address}</code></td><td>Anubis</td></tr>''' for name, address in data)
                inner += f'<table aria-label="{escape(heading)}"><thead><tr><th>{t("市场","Market")}</th><th>{t("托管合约地址","Escrow contract address")}</th><th>{t("链","Chain")}</th></tr></thead><tbody>{rows}</tbody></table>'
            elif kind == 'link':
                inner += f'<p class="note"><a href="{data[1]}">{escape(data[0], quote=False)} →</a></p>'
            else:
                raise ValueError(kind)
        body += f'<section id="{sid}"><h2>{escape(heading, quote=False)}</h2>{inner}</section>\n'
        toc += f'<a href="#{sid}">{escape(heading, quote=False)}</a>'
    risk = t('风险提示', 'Risk notice')
    toc += f'<a href="#risk">{risk}</a>'
    related = [(faq_path(lang), t('AiLGNS OTC 常见问题', 'AiLGNS OTC common questions'))] + [r for r in links(lang, c) if r[0] != route] + [
        (guide_path(lang, 'balance'), t('怎样用公开地址查 Anubis 钱包余额？', 'How to check an Anubis wallet balance with a public address')),
        (guide_path(lang, 'contracts'), t('如何核对 LGNS 和 AiLGNS 的合约与网络？', 'How to verify the LGNS and AiLGNS contracts and network'))]
    guides = ''.join(f'<li><a href="{href}">{escape(label, quote=False)}</a></li>' for href, label in related)
    buttons = ''.join(f'<a class="button" href="{href}">{label} ↗</a>' for label, href in page['buttons'])
    stamp = t('资料核对', 'Reviewed') + f' <time datetime="{REVIEWED}">{REVIEWED}</time>'
    return f'''<!doctype html>
<html lang="{LANGS[lang]}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{escape(page['title'], quote=False)} | AiLGNS OTC</title>
<meta name="description" content="{escape(page['description'])}">
<link rel="canonical" href="{ORIGIN}{route}">
{alternates}
<link rel="icon" href="{asset('favicon.png')}">
<link rel="stylesheet" href="{asset('reference/assets/style.css')}">
</head>
<body>
<header><div class="wrap line"><a class="brand" href="/"><img src="{asset('icons/helix-mark.svg')}" width="43" height="26" alt="">AiLGNS OTC</a>
<nav class="switch" aria-label="{t('语言','Language')}">{switch}</nav></div></header>
<main class="wrap"><nav class="crumb"><a href="{guide_path(lang, 'home')}">{home}</a> &nbsp;/&nbsp; {page['label']}</nav>
<article><div class="layout"><div class="copy prose">
<h1>{escape(page['title'], quote=False)}</h1><p class="lead">{rich(page['lead'])}</p>
<div class="actions">{buttons}</div>
{body}<section id="risk"><h2>{risk}</h2><p>{escape(RISK[lang], quote=False)}</p></section>
<section id="sources"><h2>{t("相关资料","Related pages")}</h2><ul>{guides}</ul></section>
</div><aside><nav><b>{t("本页目录","On this page")}</b>{toc}</nav></aside></div></article></main>
<footer class="wrap line"><a href="/">{t("返回 AiLGNS OTC","Back to AiLGNS OTC")} ↗</a><span>{stamp}</span></footer>
</body>
</html>
'''


def build():
    """写四张说明页（中英文），返回要进 sitemap 的路由。"""
    for line in stale():
        print('说明页该复查了（tools/build_pages.py 的文字是照它写的）：' + line)
    c, routes = context(), []
    for lang in LANGS:
        for topic in SLUGS:
            route = page_path(lang, topic)
            target = ROOT / route.lstrip('/') / 'index.html'
            target.parent.mkdir(exist_ok=True, parents=True)
            target.write_text(render_page(lang, topic, c), encoding='utf-8')
            routes.append(route)
    print('说明页 ok：%d 张 × 中英文 → /reference/<lang>/{%s}' % (len(SLUGS), ', '.join(s.rstrip('/') for s in SLUGS.values())))
    return routes


if __name__ == '__main__':
    build()
