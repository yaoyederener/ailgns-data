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

from build_guides import (
    INVITE, LANGS, ORIGIN, ROOT, asset, path as guide_path, read_tokens,
    render_aeo_answer_box, render_entity_microdata, render_geo_meta, render_reg_box, render_reg_footer,
)
from build_faq import RISK, faq_path, read_domains, read_faq
from trade_locales import BID_QA, BID_SOURCES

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
    ('域名怎么转给别人？', ['买家付 2% + 卖家扣 4%']),
    ('域名能注销 / 退费吗？', ['没有「注销退款」的功能']),
    ('什么是创世域名？', ['前 1 万个']),
    ('网站打不开 / 备用网址？', ['主站 ailgns.dev']),
    ('买了 AiLGNS 没到账 / 有个「新 AILGNS」是真的吗？', ['深色', '假币', '🚫假AILGNS']),
    ('App 怎么下载？', ['不在苹果商店和安卓商店']),
    ('ailgns.fun 是本站吗？是不是骗子网站？', ['不是本站，是仿冒网站', '「🔑 授权检查」', '已经被划走的币追不回来']),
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
        bid_check = [('qa', [BID_QA[lang]])] + [('link', source) for source in BID_SOURCES[lang]]
        if zh:
            return {
                'label': '买卖教程',
                'title': 'AiLGNS 场外交易平台：AiLGNS OTC 入口与交易规则',
                'description': 'AiLGNS OTC（ailgns.dev）提供 Anubis 链上的 AiLGNS 和 LGNS 场外交易市场，以 DAI 结算。查看 AiLGNS 挂单入口、手续费和托管合约核验方法。',
                'lead': 'AiLGNS OTC（ailgns.dev）是社区维护的场外交易平台。AiLGNS 交易入口是 ailgns.dev/#/otc 。在 Anubis 链（链 ID 6714）上，挂单用 DAI 报价和结算，挂单方免成交手续费，吃单方支付 1%，链上网络费另计。LGNS 有独立市场，入口是 ailgns.dev/#/otc/lgns 。',
                'buttons': [('AiLGNS OTC 交易入口', '/#/otc'), ('Anubis LGNS 交易入口', '/#/otc/lgns')],
                'sections': [
                    ('prepare', '先核对网络和钱包', [
                        ('ul', [
                            '用钱包内置浏览器或浏览器钱包插件连接。核对 Anubis 链 ID 6714，并留出原生 DAI 支付网络费（Gas）。',
                            'Anubis LGNS 和 AiLGNS 的代币合约、托管合约各不相同。核对钱包里的代币地址，再选择对应的市场。',
                            'Polygon LGNS 有单独的市场 ailgns.dev/#/otc/plgns ，网络费用 POL 支付。切换网络不会把余额转到另一条链。',
                        ]),
                        ('link', ('核对代币合约和网络', guide_path(lang, 'contracts'))),
                    ]),
                    ('buy', '怎样用 DAI 买 LGNS？', [('ol', [
                        ('选择卖单', '在 LGNS 市场查看可成交数量、每枚 LGNS 的 DAI 价格和剩余时间。点「买入」，填写数量，核对付款额和扣费后预计收到的 LGNS。'),
                        ('检查授权', '已有额度不足时，页面先请求 DAI 授权，默认申请最大额度。核对代币、获授权的合约和额度。不接受这项授权就拒绝签名。'),
                        ('确认成交', '除了授权，还要检查成交交易。钱包可能要求单独确认。签名前再看订单编号、单价和预计到手数量。如果原单已撤、过期或已被吃完，弹窗可能改用另一张单。成交后以链上回执为准。'),
                    ])]),
                    ('sell', '怎样把 LGNS 卖成 DAI？', [('ul', [
                        '吃买单。选择买单，点「卖出」，核对卖出的 LGNS 和扣费后预计收到的 DAI。若需授权 LGNS，先检查授权，再核对成交交易。',
                        '发布卖单。填写数量、单价和有效期（10 分钟至 30 天）。挂单交易成功后，LGNS 存入该市场的托管合约。买家可以只买一部分，也可能一直无人买入。挂买单时存入的是 DAI。',
                    ])]),
                    ('fees', '手续费从哪种资产扣？', [('ul', [
                        '吃单方支付 1%，从收到的资产扣除。买入 100 枚 LGNS，扣费后收到 99 枚。卖出所得若为 100 DAI，扣费后收到 99 DAI。示例未计网络费。',
                        '挂单方不付成交手续费。挂单、撤单和过期取回没有额外的 OTC 手续费，发起链上交易仍需支付网络费。',
                        '价格由挂单人决定。网页显示参考价格，也会限制部分报价，例如卖价比最高买价低超过 5% 或买价比最低卖价高超过 5%。Anubis 上的 LGNS 在 DEX 卖出时税率会变动，页面估算值可能采用备用数据。',
                    ])]),
                    ('faq', '挂单、撤单与查账', bid_check + [('qa', [
                        ('为什么钱包确认前，LGNS 的订单号或报价变了？', '点一张单成交时，如果原单已失效，页面会重新读取同一市场的挂单。若另一张单接得下你输入的数量，且价格更好、相同或比最初报价差不超过 0.5%，页面可直接继续，最多顺延三次。比如买入时原价是每枚 100 DAI，100.5 DAI 就到了自动换单的上限。若候选单价格差幅超限或数量不够，弹窗会显示新报价，等你确认。若找不到候选单，列表会刷新。'),
                        ('在哪里查看 LGNS 盘口？', 'Anubis LGNS 盘口在 ailgns.dev/#/trade/lgns 。AiLGNS 盘口在 ailgns.dev/#/trade 。'),
                        ('为什么挂单过期了还没退款？', '到期后停止成交，退款需要链上交易触发。用挂单钱包打开对应市场的「我的挂单」。仍开放的单可以撤单，已过期的单可点「取回」。交易成功后只退回未成交部分。'),
                        ('授权成功了，为什么余额没变？', '授权只授予支出权限。用成交交易的哈希在钱包里检查回执，再在 ailgns.dev/#/scan 核对订单和成交记录。交易待确认时先核查状态，避免重复提交。'),
                    ])]),
                ],
            }
        return {
            'label': 'How to trade',
            'title': 'Where can I trade LGNS OTC on Anubis Chain?',
            'description': 'Find the Anubis LGNS and AiLGNS order books. Learn how to buy or sell for DAI, check wallet approvals, calculate the 1% taker fee and recover an expired order.',
            'lead': 'AiLGNS OTC lists Anubis LGNS orders at ailgns.dev/#/otc/lgns. Prices and payments are in DAI. To buy LGNS, take a sell order. To sell LGNS, take a buy order. You can also post your own order and wait. AiLGNS trades in a separate market.',
            'buttons': [('Anubis LGNS orders', '/#/otc/lgns'), ('Anubis AiLGNS orders', '/#/otc')],
            'sections': [
                ('prepare', 'Check the network and wallet', [
                    ('ul', [
                        'Connect through a wallet browser or browser extension. Check that the Anubis chain ID is 6714 and leave some native DAI for network fees (gas).',
                        'Anubis LGNS and AiLGNS each have their own token and escrow contracts. Match the token address in your wallet to the market you select.',
                        'Polygon LGNS has its own market at ailgns.dev/#/otc/plgns and uses POL for gas. Switching networks does not move a balance between chains.',
                    ]),
                    ('link', ('Check token contracts and networks', guide_path(lang, 'contracts'))),
                ]),
                ('buy', 'How do I buy LGNS with DAI?', [('ol', [
                    ('Choose a sell order', 'In the LGNS market, check the quantity available, price in DAI per LGNS and time left. Select Buy, enter an amount and review the payment and the LGNS you would receive after fees.'),
                    ('Check the approval', 'If your allowance is too low, the page requests approval to spend DAI. It requests the maximum allowance by default. Check the token, spender address and spending limit. Reject the request if you do not accept that permission.'),
                    ('Confirm the trade', 'Review the fill as well as the approval. Your wallet may ask for a separate confirmation. Check the order ID, unit price and net amount in the dialog before signing. If the original order has expired, was cancelled or was taken, the dialog may switch to another order. Check the receipt to confirm the fill.'),
                ])]),
                ('sell', 'How do I sell LGNS for DAI?', [('ul', [
                    'Take a buy order. Select Sell and check how much LGNS you would spend and how much DAI you would receive after fees. Review any LGNS approval before confirming the fill.',
                    'Post a sell order. Set the amount, price and duration (10 minutes to 30 days). Once posted, the LGNS is held in the market’s escrow contract. Buyers can fill part of the order, and it may never fill. Posting a buy order deposits DAI.',
                ])]),
                ('fees', 'Which asset pays the trading fee?', [('ul', [
                    'The taker pays 1% of the asset received. A buyer taking 100 LGNS receives 99 LGNS. A seller taking a bid worth 100 DAI receives 99 DAI. These examples exclude gas.',
                    'The maker pays no trading fee. Posting, cancelling and reclaiming an expired order carry no additional OTC fee. Whoever submits a transaction still pays gas.',
                    'Makers set prices. The site shows reference prices and can reject some orders, including asks more than 5% below the best bid or bids more than 5% above the best ask. The DEX sell tax on Anubis LGNS varies, and estimates on the site may use fallback data.',
                ])]),
                ('faq', 'Orders, refunds and receipts', bid_check + [('qa', [
                    ('Why did my LGNS order ID or price change before I signed?', 'When you select a single order and it becomes unavailable, the page checks the same market for a replacement. It can proceed up to three times with an order that covers your amount at the same price, a better price, or a price at most 0.5% worse than the first quote. For example, if you chose to buy at 100 DAI per LGNS, 100.5 DAI is the automatic replacement limit. If the available price is worse than this limit or the order is too small, review the revised quote and confirm again. If there is no candidate, the list refreshes.'),
                    ('Where can I see LGNS order book depth?', 'Open ailgns.dev/#/trade/lgns for Anubis LGNS or ailgns.dev/#/trade for AiLGNS.'),
                    ('Why hasn’t my expired LGNS OTC order been refunded?', 'Expiry stops further fills. A transaction must trigger the refund. With the wallet that placed the order, open My orders in the same market. You can cancel an open order or select Take back for an expired one. Only the unfilled balance returns once the transaction succeeds.'),
                    ('My approval succeeded. Why is my balance unchanged?', 'Approval only grants spending permission. Check the fill transaction hash and receipt in your wallet, then review orders and trades at ailgns.dev/#/scan. Check pending transactions before resubmitting.'),
                ])]),
            ],
        }
    if topic == 'safety':
        def t(a, b):
            return a if zh else b

        sections = [
            ('flow', t('单笔交易怎样结算？', 'How does a single order settle?'), [('ol', [
                (t('挂单', 'Post'), t('卖方挂单时将代币存入托管合约。买方挂单时存入 DAI。', 'A maker deposits tokens for a sell order or DAI for a buy order. The escrow contract holds that deposit.')),
                (t('成交', 'Fill'), t('吃单方支付的资产转给挂单人，合约从对应的存款中扣除 1% 后交付给吃单方。两笔转账在同一笔成交交易中执行。', 'The taker pays the maker. The contract releases the corresponding share of the deposit to the taker after deducting 1%. Both transfers execute in the same fill transaction.')),
                (t('退回余额', 'Return the remainder'), t('挂单人可撤销仍开放的订单。到期后任何人都能触发退款交易，未成交余额只退给原挂单钱包。', 'The maker can cancel an open order. After expiry anyone can trigger a refund transaction. The unfilled balance goes only to the original maker wallet.')),
            ])]),
            ('rules', t('能从源码核对什么？', 'What can I check in the source?'), [
                ('p', t('公开的托管合约源码没有管理员改费率或升级合约的入口。源码中的成交费率为 1%，有效期为 10 分钟至 30 天。读源码本身不能确认钱包当前调用的地址或该地址部署的代码。', 'The published escrow source has no administrator function to change the fee or upgrade the contract. It sets a 1% taker fee and a duration of 10 minutes to 30 days. Reading the source alone does not verify which address your wallet calls or what code runs there.')),
                ('link', (t('查看托管合约源码', 'Read the escrow contract source'), SOURCE)),
            ]),
        ]
        if c['escrow']:
            sections.append(('contracts', t('Anubis 托管合约地址', 'Anubis escrow contract addresses'), [
                ('p', t('以下地址来自本站的 Anubis 市场配置（链 ID 6714），用于核对普通单笔交易。不要直接向这些地址转账。', 'These addresses come from the site’s Anubis market configuration (chain ID 6714) for standard single-order trades. Do not send funds directly to them.')),
                ('table', [(name, c['escrow'][name]) for name in ('LGNS', 'AiLGNS')]),
                ('link', (t('对照代币合约地址', 'Compare the token contract addresses'), guide_path(lang, 'contracts'))),
            ]))
        sections += [
            ('limits', t('签名前检查什么？', 'What should I check before signing?'), [('ul', [
                t('核对网址、网络、代币、获授权的合约和额度。当前页面在授权不足时默认申请最大额度。批量扫单可能使用不同的合约。无法核对时拒绝签名。', 'Check the site address, chain, token, spender and allowance. If the current allowance is insufficient, the site requests the maximum by default. Batch trades may use a different spender. Reject a request you cannot verify.'),
                t('核对成交单价、数量、网络费和扣费后的到手数量。撤单不能撤回已完成的成交。', 'Review the price, quantity, gas and amount received after fees. Cancelling an order cannot reverse completed fills.'),
                t('本站说明该托管合约未经第三方审计。合约缺陷、假代币、仿冒页面和价格波动都可能造成损失。不要向任何人提供私钥或助记词。', 'The site states that this escrow contract has not had a third-party audit. Contract bugs, counterfeit tokens, phishing and price changes can cause losses. Never share your private key or recovery phrase.'),
            ])]),
            ('faq', t('交易失败或过期怎么办？', 'What if a trade fails or expires?'), [('qa', [
                (t('成交失败，授权也会撤销吗？', 'Does a failed fill cancel my approval?'), t('单笔成交回滚时，该笔交易内的交换不会生效，但仍可能消耗网络费。此前单独成功的授权可能仍然有效，请在钱包中核对。', 'If a fill reverts, the exchange in that transaction does not take effect. Gas may still be spent. A separate successful approval can remain active. Check your wallet permissions.')),
                (t('到期后多久能取回？', 'When does an expired order return my funds?'), t('没有固定到账时间。查看「我的挂单」，若过期后仍显示待退回，可点「取回」，并核对链上回执。', 'There is no fixed refund time. If My orders still shows an expired order awaiting a refund, select Take back and check the transaction receipt.')),
            ])]),
        ]
        return {
            'label': t('托管与风险', 'Escrow and risks'),
            'title': t('AiLGNS OTC 安全吗？核对 Anubis 托管合约与授权', 'Is AiLGNS OTC safe? Check Anubis escrow contracts and approvals'),
            'description': t('核对 LGNS 和 AiLGNS 的托管地址，了解单笔成交、部分成交、过期取回和最大额度授权的风险。', 'Check the LGNS and AiLGNS escrow addresses, how partial fills and refunds work, and the risks of unlimited token approvals.'),
            'lead': t('Anubis 上的 LGNS 和 AiLGNS 普通 OTC 订单通过托管合约结算。单笔成交把付款和交付放在同一笔链上交易中。托管无法保证报价合理、一定成交或资金安全。', 'Standard LGNS and AiLGNS OTC orders on Anubis use escrow. Payment and delivery happen in the same fill transaction. Escrow cannot guarantee a fair price, a fill or the safety of your funds.'),
            'buttons': [(t('买卖与取回步骤', 'Trade and refund steps'), page_path(lang, 'trade')), (t('核对成交记录', 'Check trade records'), '/#/scan')],
            'sections': sections,
        }
    if topic == 'names':
        if zh:
            return {
                'label': '域名',
                'title': '.ailgns 域名是什么？怎么注册、续费和转让？',
                'description': '.ailgns 是 Anubis 链上的链上身份域名（NFT）。本页说明价格（每年 5 DAI 起）、注册步骤、续费和 90 天宽限期、转赠与域名市场，以及什么是创世域名。',
                'lead': '.ailgns 是 Anubis 链上的链上名字，一个名字就是一个 NFT，归你自己的钱包。设为主名字后，你的地址在 ailgns.dev 全站显示成这个名字。在网站顶部的「域名」栏目注册：英文 5 位以上或中文 3 字以上每年 5 DAI，可以买 1 到 100 年，用 DAI 或 AiLGNS 付。买卖币不需要域名。',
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
                        '出售：挂到 .ailgns 域名市场（V2），自己定价，成交合计 6% 手续费（买家另付 2%，卖家成交扣 4%、实收 96%；.lgns 市场及历史 V1 旧单仍按买家 3%、卖家 0 费结算）。',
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
            'description': '.ailgns are on-chain identity names (NFTs) on the Anubis chain: prices from 5 DAI a year, registration, renewal and the 90-day grace period, transfers and Genesis names.',
            'lead': '.ailgns are on-chain names on the Anubis chain. Each name is an NFT that belongs to your own wallet. Once you set one as your primary name, your address is shown as that name across ailgns.dev. Register under “Names” at the top of the site: an English name of 5 or more characters, or a Chinese name of 3 or more characters, costs 5 DAI a year; you can buy 1 to 100 years and pay in DAI or AiLGNS. You do not need a name to trade coins.',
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
                    'To sell it: list it on the .ailgns name market (V2) at your own price; total fee is 6% (buyer pays 2% on top, seller deducts 4% on fill and receives 96% net; .lgns and legacy V1 listings remain 3% buyer / 0% seller).',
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
                'AiLGNS 社区邀请链接（由 AiLGNS 社区提供，不是 Origin DeFi 或 AWAKE HELIX 官方发布）：' + INVITE + ' （想参与 AWAKE HELIX 社区的新用户可用；在 Web3 钱包内置的 DApp 浏览器里打开，网络切到 Anubis，Chain ID 6714）',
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
                'lead': 'AiLGNS OTC 的官方网址是 https://%s/ ，另有 %d 个备用网址（%s），内容和数据完全一样，主站打不开时换任意一个即可。出现过仿冒本站的页面，卖的「新 AILGNS」是假币。本站绝不会向你索取私钥或助记词，任何私聊要私钥、要转账的都是诈骗。' % (c['main'], len(c['backups']), backups),
                'buttons': [('打开 AiLGNS OTC', '/#/otc'), ('问题反馈', '/#/feedback')],
                'sections': [
                    ('urls', '官方网址和备用网址', [
                        ('ul', [urls[0] + ' （主站）'] + [u + ' （备用）' for u in urls[1:]]),
                        ('p', '本站自述获 AWAKE HELIX 认证。若需确认认证状态，请向 AWAKE HELIX 独立核实。以下备用网址取自本站域名配置。'),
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
                    ] + ([('%s 是真的 AiLGNS 网址吗？' % c['backups'][0], '是。%s 这 %d 个都是本站的备用网址，内容和数据和主站 %s 完全一样。不在本页列出的网址，先别连接钱包。' % (backups, len(c['backups']), c['main']))] if c['backups'] else []) + [
                        ('ailgns.fun 是 AiLGNS 的网址吗？', '不是。ailgns.fun 不是本站，是仿冒网站。不要打开它，不要在上面连接钱包或点授权。如果在那里点过授权：在钱包 App 的浏览器里打开 ailgns.dev ，点「订单查询」，往下翻到「🔑 授权检查」，把标着「🚨 风险合约」的和不认识的授权都取消（不收费，只花一点 Gas）。已经被划走的币追不回来。'),
                    ])]),
                ],
            }
        channels = [
            'AiLGNS community invite link (provided by the AiLGNS community; not published by Origin DeFi or AWAKE HELIX): ' + INVITE + ' (for new users who want to join the AWAKE HELIX community; open it in your Web3 wallet’s built-in DApp browser with the network set to Anubis, chain ID 6714)',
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
            'description': 'AiLGNS OTC’s official address is ailgns.dev, plus %d backup addresses with identical content. How to spot imitation pages, fake AILGNS tokens and support impostors.' % len(c['backups']),
            'lead': 'The official AiLGNS OTC address is https://%s/ , with %d backup addresses (%s) that carry identical content and data; if the main site will not open, use any of them. Imitation pages have appeared, and the “new AILGNS” they sell is a fake token. This site will never ask for your private key or seed phrase; anyone who messages you privately asking for a private key or a transfer is a scammer.' % (c['main'], len(c['backups']), backups),
            'buttons': [('Open AiLGNS OTC', '/#/otc'), ('Feedback', '/#/feedback')],
            'sections': [
                ('urls', 'Official and backup addresses', [
                    ('ul', [urls[0] + ' (main site)'] + [u + ' (backup)' for u in urls[1:]]),
                    ('p', 'The site states that AWAKE HELIX has certified it. Verify that claim independently with AWAKE HELIX. The backup addresses come from the site’s domain configuration.'),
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
                ] + ([('Is %s a real AiLGNS address?' % c['backups'][0], 'Yes. %s are this site’s %d backup addresses, with the same content and data as the main site %s. If an address is not listed on this page, do not connect your wallet to it.' % (backups, len(c['backups']), c['main']))] if c['backups'] else []) + [
                    ('Is ailgns.fun an AiLGNS address?', 'No. ailgns.fun is not this site; it is an imitation site. Do not open it, and do not connect your wallet or approve anything on it. If you ever gave an approval there: open ailgns.dev in your wallet app’s browser, tap “Find orders”, scroll down to “🔑 Approval check” and revoke every approval marked “🚨 Risky contract” and every one you do not recognise (free, only a little gas). Coins that have already been taken cannot be recovered.'),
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
    rows = [(faq_path(lang), 'AiLGNS OTC 常见问题' if zh else 'AiLGNS OTC common questions')] + [r for r in links(lang) if r[0] != page_path(lang, 'trade')]
    items = ''.join(f'<li><a href="{href}">{escape(title, quote=False)}</a></li>' for href, title in rows)
    return f'<section id="more"><h2>{"更多说明" if zh else "More guides"}</h2><ul class="morelist">{items}</ul></section>'


def render_page(lang, topic, c=None):
    def t(zh, en):
        return zh if lang == 'zh' else en

    c = c or context()
    page = copy(lang, topic, c)
    route = page_path(lang, topic)
    home = t('Anubis 查询指南', 'Anubis guides')
    from build_topics import LANGUAGES, languages
    locales = LANGUAGES if topic == 'trade' else LANGS
    alternates, switch = languages(lang, locales, lambda code: page_path(code, topic))
    body, toc = '', ''
    for sid, heading, blocks in page['sections']:
        if topic == 'trade' and sid == 'faq':
            blocks = blocks + [('link', (t('查看单笔订单的换单规则', 'Read the single-order replacement logic'),
                                          'https://github.com/yaoyederener/ailgns-data/blob/c00fc2e0786120f3fa3d8a4fe7bf87b37c1b9a10/otc.js#L2349-L2389'))]
        if topic == 'trade' and sid == 'fees':
            blocks = blocks + [('link', (t('核对手续费与退回规则的合约源码',
                                           'Check fee and refund rules in the contract source'), SOURCE))]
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
    reviewed = '2026-12-03' if topic == 'trade' else REVIEWED
    stamp = t('资料核对', 'Reviewed') + f' <time datetime="{reviewed}">{reviewed}</time>'
    return f'''<!doctype html>
<html lang="{LANGS[lang]}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{escape(page['title'], quote=False)} | AiLGNS OTC</title>
<meta name="description" content="{escape(page['description'])}">
{render_geo_meta(lang, page['title'], page['description'], ORIGIN + route)}
<link rel="canonical" href="{ORIGIN}{route}">
{alternates}
<link rel="icon" href="{asset('favicon.png')}">
<link rel="stylesheet" href="{asset('reference/assets/style.css')}">
</head>
<body itemscope itemtype="https://schema.org/WebPage">
{render_entity_microdata(lang, ORIGIN + route)}
<header><div class="wrap line"><a class="brand" href="/"><img src="{asset('icons/helix-mark.svg')}" width="43" height="26" alt="">AiLGNS OTC</a>
<nav class="switch" aria-label="{t('语言','Language')}">{switch}</nav></div></header>
<main class="wrap"><nav class="crumb"><a href="{guide_path(lang, 'home')}">{home}</a> &nbsp;/&nbsp; {page['label']}</nav>
<article itemscope itemtype="https://schema.org/TechArticle"><meta itemprop="headline" content="{escape(page['title'], quote=False)}"><div class="layout"><div class="copy prose">
<h1>{escape(page['title'], quote=False)}</h1>
{render_aeo_answer_box(lang, rich(page['lead']))}
{render_reg_box(lang)}
<div class="actions">{buttons}</div>
{body}<section id="risk"><h2>{risk}</h2><p>{escape(RISK[lang], quote=False)}</p></section>
<section id="sources"><h2>{t("相关资料","Related pages")}</h2><ul>{guides}</ul></section>
{render_reg_footer(lang)}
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
