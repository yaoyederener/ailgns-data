# -*- coding: utf-8 -*-
"""
🎬 AiLGNS Flagship Studio v2 · 官方事实核准选题库（严格对照 lib/chatbot.js）

铁律：
  1. 每一条数字、费率、周期与规则必须 100% 源自 ailgns-data/lib/chatbot.js，绝不夸大、绝不承诺保本收益。
  2. 全站统一使用主短域名 https://ailgns.dev（发公域平台按渠道附加 ?from= 归因，严禁带 #/... 冗长后缀）。
  3. 中文配音强制给「点」加拼音锁点/(dian3) 防止与英文连读滑音；所有语种生成后均强制经 Whisper 回听质检。
"""

SITE_URL = "https://ailgns.dev"

BANNED_HYPE = ("保本", "稳赚", "必涨", "躺赚", "暴富", "百倍", "guaranteed", "risk-free", "100% profit")

# 8 大核心创收与拉新王牌选题（全部事实核准自 lib/chatbot.js）
TOPICS = [
    {
        "id": "lp_carpool",
        "route": "#/lpmatch",
        "name_zh": "LP 拼车",
        "end_brand": {
            "zh": "AiLGNS · LP 拼车",
            "en": "AiLGNS · LP Carpool",
            "ko": "AiLGNS · LP 카풀",
            "hi": "AiLGNS · LP कारपूल",
        },
        "end_sub": {
            "zh": "单币参与 · 3 天一期 · 发车前随时可退",
            "en": "Single-Token Entry · 3-Day Rounds · Refundable Before Launch",
            "ko": "단일 코인 참여 · 3일 1회차 · 출발 전 언제든 환불",
            "hi": "सिंगल-टोकन एंट्री · 3-दिन राउंड · लॉन्च से पहले रिफंड",
        },
        "cover_copy_zh": {
            "title": "单币 LP 拼车",
            "badge": "3天一期 · 自动配池",
            "sub": "每3天免Gas领分红 · 发车前可退",
        },
        "kf2_ui_desc": (
            "the exact lavender-white 'LP 拼车 442 分账' interface with the 3D flip countdown clock, "
            "live APR figure, '我要拼车' button, and AiLGNS / LGNS / gLGNS single-token cards"
        ),
        "kf3_scene": (
            "Inside a deep obsidian-indigo crystalline vault, two luminous silk ribbons of liquid light — "
            "one electric violet-blue stream from the left and one molten champagne-gold stream from the right — "
            "gracefully spiral and merge into the central floating sculptural 3D crystal-glass and gold AiLGNS double-helix emblem, "
            "surrounded by dark quartz crystals and fine golden stardust"
        ),
        "tap_desc": "taps the AiLGNS card then cleanly taps '我要拼车', triggering a refined violet-gold light ripple",
        "scripts": {
            "zh": {
                "vo_prompt": (
                    "手里只有一种币，<#0.16#>不想自己卖一半去凑双币加池？<#0.36#>"
                    "来 A I L G N S、L P 拼车，<#0.16#>单币直接参与，<#0.16#>三天一期，<#0.16#>系统自动配对，零税加官方池。<#0.36#>"
                    "每三天免 Gas 领分红，<#0.16#>发车前随时可退。<#0.38#>"
                    "认准官方网址，<#0.15#>A I L G N S，点，D E V。"
                ),
                "cues": [
                    ("手里只有一种币", "一种币"),
                    ("不想自己卖一半去凑双币加池？", "双币加池"),
                    ("来 AiLGNS LP 拼车", "LP 拼车"),
                    ("单币直接参与", "单币直接参与"),
                    ("三天一期", "三天一期"),
                    ("系统自动配对", "自动配对"),
                    ("零税加官方池", "零税加官方池"),
                    ("每三天免 Gas 领分红", "免 Gas 领分红"),
                    ("发车前随时可退", "随时可退"),
                    ("认准官方网址", "官方网址"),
                ],
            },
            "en": {
                "vo_prompt": (
                    "Only holding one token and don't want to sell half to pair liquidity? "
                    "Join AiLGNS LP Carpool with a single token. Three-day rounds, automatic matching, zero-tax entry into official pools. "
                    "Claim dividends gas-free every three days, with full refund anytime before launch. "
                    "Visit ailgns dot dev."
                ),
                "cues": [
                    ("Only holding one token?", "one token"),
                    ("Join AiLGNS LP Carpool", "LP Carpool"),
                    ("Single-token entry · 3-day rounds", "3-day rounds"),
                    ("Auto-matched · 0% tax into official pools", "0% tax"),
                    ("Gas-free claims every 3 days", "Gas-free"),
                    ("Refundable anytime before launch", "Refundable"),
                    ("Visit ailgns.dev", "ailgns.dev"),
                ],
            },
            "ko": {
                "vo_prompt": (
                    "코인 하나만 들고 있어 페어 유동성 공급이 번거로우신가요? "
                    "AiLGNS LP 카풀에서는 단일 코인으로 바로 참여할 수 있습니다. 3일 1회차 자동 매칭, 공식 풀 무세금 진입. "
                    "3일마다 가스비 없이 배당을 수령하고, 출발 전 언제든 환불 가능합니다. "
                    "공식 사이트 ailgns dot dev 에서 확인하세요."
                ),
                "cues": [
                    ("단일 코인만 보유 중이신가요?", "단일 코인"),
                    ("AiLGNS LP 카풀에 참여하세요", "LP 카풀"),
                    ("3일 1회차 · 자동 매칭 · 무세금 풀 진입", "무세금"),
                    ("3일마다 가스비 없이 배당 수령", "가스비 0"),
                    ("출발 전 언제든 환불 가능", "언제든 환불"),
                    ("공식 사이트 ailgns.dev", "ailgns.dev"),
                ],
            },
            "hi": {
                "vo_prompt": (
                    "सिर्फ एक टोकन है और लिक्विडिटी के लिए आधा बेचना नहीं चाहते? "
                    "AiLGNS LP कारपूल में सिंगल टोकन से सीधे जुड़ें। तीन दिन का राउंड, ऑटो मैचिंग और आधिकारिक पूल में ज़ीरो टैक्स एंट्री। "
                    "हर तीन दिन में बिना गैस रिवॉर्ड क्लेम करें, लॉन्च से पहले कभी भी रिफंड। "
                    "आधिकारिक साइट ailgns dot dev पर जाएं।"
                ),
                "cues": [
                    ("सिर्फ एक टोकन है?", "एक टोकन"),
                    ("AiLGNS LP कारपूल से जुड़ें", "LP कारपूल"),
                    ("3 दिन का राउंड · ऑटो मैचिंग · 0% टैक्स", "0% टैक्स"),
                    ("हर 3 दिन गैस-फ्री डिविडेंड क्लेम", "गैस-फ्री"),
                    ("लॉन्च से पहले कभी भी रिफंड", "रिफंड"),
                    ("आधिकारिक साइट ailgns.dev", "ailgns.dev"),
                ],
            },
        },
        "social_caption": {
            "zh": "🤝 手里只有 AiLGNS / LGNS / gLGNS 任意一种单币，不想卖一半凑双币？\n\n来 AiLGNS「LP 拼车」：\n✅ 单币直接参与，系统自动跨池配对 0 税加官方池\n✅ 3 天一期（2 天倒计时 + 1 天处理期），发车前随时申请退回\n✅ 每 3 天免 Gas 领 AiLGNS 分红，支持 0 Gas 一键复投\n\n👉 认准官网：{url}\n#AiLGNS #AnubisChain #LP拼车 #Web3",
            "en": "🤝 Hold just AiLGNS, LGNS, or gLGNS? Enter official liquidity pools with a single token via AiLGNS LP Carpool.\n\n✅ 3-day rounds · automated cross-pool matching · 0% tax entry\n✅ Gas-free dividend claims every 3 days\n✅ Self-serve refund anytime before launch\n\n👉 Official Hub: {url}\n#AiLGNS #AnubisChain #DeFi #Web3",
            "ko": "🤝 AiLGNS / LGNS / gLGNS 중 단일 코인만 있어도 OK! AiLGNS LP 카풀로 간편하게 공식 풀에 참여하세요.\n\n✅ 3일 1회차 · 자동 매칭 · 무세금 풀 진입\n✅ 3일마다 가스비 없는 배당 수령\n✅ 출발 전 언제든 셀프 환불 가능\n\n👉 공식 허브: {url}\n#AiLGNS #AnubisChain #디파이 #웹3",
            "hi": "🤝 सिर्फ AiLGNS, LGNS या gLGNS है? AiLGNS LP कारपूल से सिंगल टोकन के साथ आधिकारिक पूल में जुड़ें।\n\n✅ 3-दिन राउंड · ऑटो मैचिंग · 0% टैक्स एंट्री\n✅ हर 3 दिन गैस-फ्री डिविडेंड क्लेम\n✅ लॉन्च से पहले कभी भी रिफंड\n\n👉 आधिकारिक वेबसाइट: {url}\n#AiLGNS #AnubisChain #Web3India #DeFi",
        },
    },
    {
        "id": "otc_escrow",
        "route": "#/otc",
        "name_zh": "OTC 担保交易",
        "end_brand": {
            "zh": "AiLGNS · OTC 担保",
            "en": "AiLGNS · OTC Escrow",
            "ko": "AiLGNS · OTC 에스크로",
            "hi": "AiLGNS · OTC एस्क्रो",
        },
        "end_sub": {
            "zh": "挂单 0 手续费 · 吃单仅 1% · 资产全程留在链上",
            "en": "0% Maker Fee · 1% Taker · Non-Custodial Escrow",
            "ko": "메이커 수수료 0% · 테이커 1% · 비수탁 스마트컨트랙트",
            "hi": "0% मेकर फीस · 1% टेकर · नॉन-कस्टोडियल एस्क्रो",
        },
        "cover_copy_zh": {
            "title": "挂单 0 费 OTC",
            "badge": "无管理员 · 链上担保",
            "sub": "避开外部卖税滑点 · 成交秒到钱包",
        },
        "kf2_ui_desc": (
            "the exact lavender-white 'AiLGNS OTC 平台' orderbook interface showing 'AiLGNS 担保交易', "
            "the 4 numbered guide steps, and the clean live DAI buy order with the red '卖出' button"
        ),
        "kf3_scene": (
            "Inside a deep midnight obsidian glass vault, a sculptural 3D crystal-glass and brushed gold AiLGNS double-helix emblem "
            "levitates smoothly as golden optical light streams converge through transparent cryptographic glass rings, "
            "symbolizing non-custodial on-chain escrow and instant settlement"
        ),
        "tap_desc": "taps the red '卖出' button cleanly, releasing an elegant violet-gold confirmation ripple",
        "scripts": {
            "zh": {
                "vo_prompt": (
                    "卖 A I L G N S 或 L G N S，<#0.16#>还在外部交易所承担卖税和滑点？<#0.38#>"
                    "来 A I L G N S、O T C 链上公开合约，<#0.18#>挂单零手续费，<#0.16#>吃单仅百分之一。<#0.36#>"
                    "资产全程留在链上，<#0.16#>成交秒到钱包。<#0.38#>"
                    "认准官方网址，<#0.14#>A I L G N S，点，D E V。"
                ),
                "cues": [
                    ("卖 AiLGNS 或 LGNS", "AiLGNS"),
                    ("还在外部交易所承担卖税和滑点？", "卖税和滑点"),
                    ("来 AiLGNS OTC", "AiLGNS OTC"),
                    ("链上公开合约", "链上公开合约"),
                    ("挂单 0 手续费", "0 手续费"),
                    ("吃单仅 1%", "仅 1%"),
                    ("资产全程留在链上", "全程留在链上"),
                    ("成交秒到钱包", "秒到钱包"),
                    ("认准官方网址", "官方网址"),
                ],
            },
            "en": {
                "vo_prompt": (
                    "Selling AiLGNS or LGNS and tired of external DEX sell taxes and slippage? "
                    "Trade on AiLGNS OTC open-source escrow: zero percent maker fee, one percent taker fee. "
                    "Non-custodial on-chain contracts settle straight to your wallet in seconds. "
                    "Visit ailgns dot dev."
                ),
                "cues": [
                    ("Selling AiLGNS or LGNS?", "AiLGNS"),
                    ("Skip external DEX tax & slippage", "DEX tax"),
                    ("AiLGNS OTC open-source escrow", "OTC"),
                    ("0% maker fee · 1% taker fee", "0% maker fee"),
                    ("Non-custodial · settles straight to wallet", "Non-custodial"),
                    ("Visit ailgns.dev", "ailgns.dev"),
                ],
            },
            "ko": {
                "vo_prompt": (
                    "AiLGNS나 LGNS 매도 시 외부 DEX 매도세와 슬리피지가 부담되시나요? "
                    "AiLGNS OTC 오픈소스 에스크로에서 메이커 수수료 0%, 테이커 단 1%로 거래하세요. "
                    "비수탁 온체인 컨트랙트로 체결 즉시 지갑에 입금됩니다. "
                    "공식 사이트 ailgns dot dev."
                ),
                "cues": [
                    ("외부 DEX 매도세와 슬리피지 부담?", "매도세"),
                    ("AiLGNS OTC 오픈소스 에스크로", "OTC"),
                    ("메이커 수수료 0% · 테이커 1%", "수수료 0%"),
                    ("비수탁 온체인 · 체결 즉시 지갑 입금", "즉시 입금"),
                    ("공식 사이트 ailgns.dev", "ailgns.dev"),
                ],
            },
            "hi": {
                "vo_prompt": (
                    "क्या AiLGNS या LGNS बेचते समय बाहरी DEX टैक्स और स्लिपेज से परेशान हैं? "
                    "AiLGNS OTC ओपन-सोर्स एस्क्रो पर ट्रेड करें: मेकर फीस ज़ीरो प्रतिशत, टेकर सिर्फ एक प्रतिशत। "
                    "नॉन-कस्टोडियल ऑन-चेन कॉन्ट्रैक्ट से तुरंत वॉलेट में सेटलमेंट। "
                    "आधिकारिक साइट ailgns dot dev।"
                ),
                "cues": [
                    ("बाहरी DEX टैक्स और स्लिपेज से बचें", "DEX टैक्स"),
                    ("AiLGNS OTC ओपन-सोर्स एस्क्रो", "OTC"),
                    ("0% मेकर फीस · सिर्फ 1% टेकर", "0% मेकर"),
                    ("नॉन-कस्टोडियल · तुरंत वॉलेट में सेटलमेंट", "तुरंत"),
                    ("आधिकारिक साइट ailgns.dev", "ailgns.dev"),
                ],
            },
        },
        "social_caption": {
            "zh": "🛡️ 卖 AiLGNS / LGNS 不想在外部 DEX 白交高卖税与滑点？\n\n来 AiLGNS OTC 无管理员公开托管合约：\n✅ 挂单 0 手续费，吃单仅 1%\n✅ 资产全程锁在开源智能合约，成交秒到钱包\n✅ 到期自动退回，随时可撤单\n\n👉 认准官网：{url}\n#AiLGNS #OTC #AnubisChain #Web3",
            "en": "🛡️ Trade AiLGNS & LGNS peer-to-peer on non-custodial open-source OTC escrow.\n\n✅ 0% maker fee · 1% taker fee\n✅ Zero admin keys · instant on-chain wallet settlement\n✅ Cancel anytime or auto-refund on expiry\n\n👉 Official Hub: {url}\n#AiLGNS #DeFi #OTC #Web3",
            "ko": "🛡️ 외부 DEX 매도세·슬리피지 없이 안전하게 거래하는 AiLGNS OTC 에스크로!\n\n✅ 메이커 수수료 0% · 테이커 1%\n✅ 무관리자 오픈소스 컨트랙트 · 즉시 지갑 정산\n\n👉 공식 허브: {url}\n#AiLGNS #OTC #디파이 #웹3",
            "hi": "🛡️ बाहरी DEX टैक्स के बिना AiLGNS और LGNS ट्रेड करें — AiLGNS OTC नॉन-कस्टोडियल एस्क्रो।\n\n✅ 0% मेकर फीस · 1% टेकर फीस\n✅ ओपन-सोर्स स्मार्ट कॉन्ट्रैक्ट · तुरंत वॉलेट सेटलमेंट\n\n👉 वेबसाइट: {url}\n#AiLGNS #DeFi #Web3India",
        },
    },
    {
        "id": "perp_anubis",
        "route": "#/perp",
        "name_zh": "0 Gas 永续合约",
        "end_brand": {
            "zh": "AiLGNS · 永续合约",
            "en": "AiLGNS · Perp DEX",
            "ko": "AiLGNS · 무기한 선물",
            "hi": "AiLGNS · परपेचुअल",
        },
        "end_sub": {
            "zh": "免 KYC · Anubis 链直充 · 230+ 币种 0 Gas 秒成交",
            "en": "0 KYC · Anubis Direct Deposit · 230+ Markets · 0 Gas Orders",
            "ko": "KYC 없음 · Anubis 직접 입금 · 230+ 종목 0 Gas 체결",
            "hi": "0 KYC · Anubis डायरेक्ट डिपॉजिट · 230+ मार्केट · 0 गैस",
        },
        "cover_copy_zh": {
            "title": "0 Gas 永续合约",
            "badge": "免KYC · Anubis直充",
            "sub": "直连 Hyperliquid · 230+ 币种毫秒成交",
        },
        "kf2_ui_desc": (
            "the clean AiLGNS Perpetuals interface displaying real-time candlestick chart, 230+ crypto markets, "
            "Anubis DAI direct deposit option, and Long / Short execution controls"
        ),
        "kf3_scene": (
            "Inside a sleek dark sapphire and violet glass trading horizon, crisp luminous emerald and gold precision vectors "
            "flow effortlessly around the sculptural 3D crystal AiLGNS double-helix emblem with ultra-fast light pulses, "
            "evoking sub-second non-custodial perpetual execution"
        ),
        "tap_desc": "taps the order button smoothly as a clean violet-emerald glow expands across the titanium phone bezel",
        "scripts": {
            "zh": {
                "vo_prompt": (
                    "玩永续合约，还在繁琐跨链、实名认证和反复付 Gas 费？<#0.36#>"
                    "打开 A I L G N S 永续合约，<#0.16#>免 K Y C、非托管直连头部链上深度，<#0.16#>支持两百三十多种主流币。<#0.34#>"
                    "Anubis 链直接充值，<#0.16#>开平仓全程零 Gas 毫秒成交。<#0.38#>"
                    "认准官方网址，<#0.14#>A I L G N S，点，D E V。"
                ),
                "cues": [
                    ("还在繁琐跨链、实名认证？", "繁琐跨链"),
                    ("打开 AiLGNS 永续合约", "永续合约"),
                    ("免 KYC · 非托管直连深度", "免 KYC"),
                    ("支持 230+ 主流币", "230+"),
                    ("Anubis 链免切链直充", "免切链直充"),
                    ("开平仓全程 0 Gas 秒成交", "0 Gas 秒成交"),
                    ("认准官方网址", "官方网址"),
                ],
            },
            "en": {
                "vo_prompt": (
                    "Tired of KYC walls and endless gas popups for perpetual trading? "
                    "AiLGNS Perps connects straight to top on-chain liquidity across over two hundred thirty markets. "
                    "Deposit directly from Anubis Chain and trade with zero gas in milliseconds. "
                    "Visit ailgns dot dev."
                ),
                "cues": [
                    ("Skip KYC walls & gas popups", "KYC"),
                    ("AiLGNS Non-Custodial Perps", "Perps"),
                    ("230+ markets · deep on-chain liquidity", "230+ markets"),
                    ("Direct deposit from Anubis Chain", "Anubis Chain"),
                    ("Zero-gas millisecond execution", "Zero-gas"),
                    ("Visit ailgns.dev", "ailgns.dev"),
                ],
            },
            "ko": {
                "vo_prompt": (
                    "복잡한 KYC와 매번 드는 가스비 없이 선물 거래하고 싶으신가요? "
                    "AiLGNS 무기한 선물은 230개 이상 종목의 온체인 유동성에 비수탁 직결됩니다. "
                    "Anubis 체인에서 바로 입금하고 0 Gas로 즉시 체결하세요. "
                    "공식 사이트 ailgns dot dev."
                ),
                "cues": [
                    ("KYC 없이 비수탁 온체인 선물", "KYC 없이"),
                    ("230+ 종목 · 최상위 유동성 직결", "230+ 종목"),
                    ("Anubis 체인 직접 입금", "직접 입금"),
                    ("주문·청산 0 Gas 초고속 체결", "0 Gas"),
                    ("공식 사이트 ailgns.dev", "ailgns.dev"),
                ],
            },
            "hi": {
                "vo_prompt": (
                    "क्या परपेचुअल ट्रेडिंग में KYC और बार-बार गैस फीस से परेशान हैं? "
                    "AiLGNS पर्प्स 230 से अधिक मार्केट्स की टॉप ऑन-चेन लिक्विडिटी से सीधे जुड़ता है। "
                    "Anubis चेन से सीधे डिपॉजिट करें और ज़ीरो गैस में मिलीसेकंड में ट्रेड करें। "
                    "आधिकारिक साइट ailgns dot dev।"
                ),
                "cues": [
                    ("बिना KYC नॉन-कस्टोडियल पर्प्स", "बिना KYC"),
                    ("230+ मार्केट्स · टॉप ऑन-चेन लिक्विडिटी", "230+"),
                    ("Anubis चेन से डायरेक्ट डिपॉजिट", "डायरेक्ट"),
                    ("0 गैस में तुरंत ऑर्डर एग्जीक्यूशन", "0 गैस"),
                    ("आधिकारिक साइट ailgns.dev", "ailgns.dev"),
                ],
            },
        },
        "social_caption": {
            "zh": "⚡ 免 KYC · 非托管 · 0 Gas 永续合约来了！\n\n打开 AiLGNS（☰ 更多 → 永续合约）：\n✅ 底层直连 Hyperliquid 全网第一链上深度，230+ 币种双向多空\n✅ 支持 Anubis 链 DAI / AiLGNS 免切链直充与免 Gas 提现\n✅ 一次免密签名，开平仓、止盈止损全程 0 Gas 毫秒成交\n*(杠杆合约波动较大，请理性控制风险)*\n\n👉 认准官网：{url}\n#AiLGNS #永续合约 #Hyperliquid #Web3",
            "en": "⚡ Non-custodial, 0-KYC Perpetuals powered by Hyperliquid liquidity — right inside AiLGNS.\n\n✅ 230+ crypto & gold markets, Long & Short\n✅ Direct deposit from Anubis Chain & multi-chain wallets\n✅ 0-Gas millisecond order execution *(Trade responsibly; leverage carries risk)*\n\n👉 Official Hub: {url}\n#AiLGNS #Perps #Hyperliquid #DeFi #Web3",
            "ko": "⚡ KYC 없는 비수탁 0-Gas 무기한 선물! Hyperliquid 유동성 직결.\n\n✅ 230+ 종목 양방향 거래\n✅ Anubis 체인 원클릭 입출금\n✅ 0-Gas 초고속 체결 *(레버리지 위험 유의)*\n\n👉 공식 허브: {url}\n#AiLGNS #선물거래 #Hyperliquid #디파이",
            "hi": "⚡ बिना KYC, 0-गैस परपेचुअल ट्रेडिंग — Hyperliquid लिक्विडिटी के साथ।\n\n✅ 230+ क्रिप्टो और गोल्ड मार्केट्स\n✅ Anubis चेन से सीधा डिपॉजिट\n✅ 0-गैस मिलीसेकंड एग्जीक्यूशन *(जोखिम समझकर ट्रेड करें)*\n\n👉 वेबसाइट: {url}\n#AiLGNS #DeFi #CryptoIndia #Web3",
        },
    },
    {
        "id": "agg_swap",
        "route": "#/stocks/coins",
        "name_zh": "六链聚合闪兑",
        "end_brand": {
            "zh": "AiLGNS · 六链闪兑",
            "en": "AiLGNS · 6-Chain Swap",
            "ko": "AiLGNS · 6체인 스왑",
            "hi": "AiLGNS · 6-चेन स्वैप",
        },
        "end_sub": {
            "zh": "6 条公链 · 5 路比价 400+ DEX · 0.3% 透明费率",
            "en": "6 Chains · 5-Route 400+ DEX Comparison · 0.3% Flat Fee",
            "ko": "6개 체인 · 400+ DEX 실시간 비교 · 0.3% 투명 수수료",
            "hi": "6 चेन · 400+ DEX रियल-टाइम तुलना · 0.3% फीस",
        },
        "cover_copy_zh": {
            "title": "六链聚合闪兑",
            "badge": "5路比价 · 400+ DEX",
            "sub": "自动挑最高到手 · 仅授当次额度",
        },
        "kf2_ui_desc": (
            "the clean AiLGNS Multi-Chain Aggregator Swap interface showing the 6-chain selector row, "
            "live best-route comparison badge across 5 aggregators, and token swap card"
        ),
        "kf3_scene": (
            "Six delicate crystalline prismatic streams in violet, sapphire, emerald, and champagne gold converging harmoniously "
            "into the central 3D crystal-glass AiLGNS double-helix emblem inside a dark reflective prism hall, "
            "symbolizing 6-chain optimal liquidity aggregation"
        ),
        "tap_desc": "taps the swap confirm button smoothly as a luminous blue-violet refraction ripple expands",
        "scripts": {
            "zh": {
                "vo_prompt": (
                    "链上换币，不知道哪条路到手最多？<#0.34#>"
                    "来 A I L G N S 六链聚合闪兑，<#0.16#>覆盖 Anubis、Base、B S C、以太坊等六大公链，<#0.18#>五路实时比价全网四百多家交易所。<#0.34#>"
                    "自动选净到手最高通道，<#0.16#>只批当次额度，告别无限授权风险。<#0.38#>"
                    "认准官方网址，<#0.14#>A I L G N S，点，D E V。"
                ),
                "cues": [
                    ("链上换币哪条路到手最多？", "到手最多"),
                    ("AiLGNS 六链聚合闪兑", "六链聚合闪兑"),
                    ("覆盖 6 大公链 · 5 路实时比价", "5 路实时比价"),
                    ("聚合全网 400+ 交易所", "400+ 交易所"),
                    ("自动选净到手最高通道", "最高到手"),
                    ("仅批当次额度 · 拒绝无限授权", "仅批当次额度"),
                    ("认准官方网址", "官方网址"),
                ],
            },
            "en": {
                "vo_prompt": (
                    "Never guess which swap route pays the most. "
                    "AiLGNS 6-Chain Swap compares five top aggregators across over four hundred DEXs in real time. "
                    "Exact-amount approvals only, zero unlimited approval risk, zero point three percent transparent fee. "
                    "Visit ailgns dot dev."
                ),
                "cues": [
                    ("Never guess the best swap route", "best swap route"),
                    ("AiLGNS 6-Chain Aggregator", "6-Chain"),
                    ("5-route live quote · 400+ DEXs", "400+ DEXs"),
                    ("Exact approvals · 0.3% flat fee", "0.3%"),
                    ("Visit ailgns.dev", "ailgns.dev"),
                ],
            },
            "ko": {
                "vo_prompt": (
                    "어느 스왑 경로가 가장 유리한지 매번 비교하기 힘드신가요? "
                    "AiLGNS 6체인 통합 스왑은 400개 이상 DEX를 5개 경로로 실시간 비교해 최고 수령액을 찾아줍니다. "
                    "건별 정확 승인만 사용해 보안까지 철저합니다. "
                    "공식 사이트 ailgns dot dev."
                ),
                "cues": [
                    ("최고 수령 스왑 경로 자동 탐색", "최고 수령"),
                    ("6개 체인 · 400+ DEX 실시간 비교", "400+ DEX"),
                    ("건별 정확 승인 · 투명 수수료 0.3%", "0.3%"),
                    ("공식 사이트 ailgns.dev", "ailgns.dev"),
                ],
            },
            "hi": {
                "vo_prompt": (
                    "किस स्वैप रूट से सबसे ज्यादा टोकन मिलेंगे, अब अंदाज़ा लगाने की ज़रूरत नहीं। "
                    "AiLGNS 6-चेन स्वैप 400 से अधिक DEX में 5 रास्तों की रियल-टाइम तुलना करके सबसे बेहतर रेट चुनता है। "
                    "सिर्फ तय रकम का अप्रूवल, 0.3% पारदर्शी फीस। "
                    "आधिकारिक साइट ailgns dot dev।"
                ),
                "cues": [
                    ("हर स्वैप पर सबसे बेहतर रेट", "बेहतर रेट"),
                    ("6 चेन · 400+ DEX रियल-टाइम तुलना", "400+ DEX"),
                    ("सीमित अप्रूवल · 0.3% पारदर्शी फीस", "0.3%"),
                    ("आधिकारिक साइट ailgns.dev", "ailgns.dev"),
                ],
            },
        },
        "social_caption": {
            "zh": "🚀 六链 5 路实时比价 400+ DEX！\n\n打开 AiLGNS 聚合闪兑：\n✅ 支持 Anubis / Base / BSC / ETH / Arbitrum / Polygon 六大主链\n✅ 实时对比最优净到手，统一 0.3% 透明路由费\n✅ 全程非托管、仅批当次额度、前后端双重防滑点拦截\n\n👉 认准官网：{url}\n#AiLGNS #聚合闪兑 #DeFi #Web3",
            "en": "🚀 Compare 400+ DEXs across 6 major chains in one tap — AiLGNS Multi-Chain Swap.\n\n✅ Anubis · Base · BSC · ETH · Arbitrum · Polygon\n✅ Best net output routing · flat 0.3% fee · exact-amount approvals only\n\n👉 Official Hub: {url}\n#AiLGNS #DeFi #DEXAggregator #Web3",
            "ko": "🚀 6개 메인넷 · 400+ DEX 실시간 최적가 스왑!\n\n✅ Anubis / Base / BSC / ETH / Arbitrum / Polygon\n✅ 건별 정확 승인 · 0.3% 투명 수수료\n\n👉 공식 허브: {url}\n#AiLGNS #스왑 #디파이 #웹3",
            "hi": "🚀 6 प्रमुख चेन और 400+ DEX पर एक क्लिक में बेस्ट स्वैप रेट!\n\n✅ Anubis · Base · BSC · ETH · Arbitrum · Polygon\n✅ 0.3% पारदर्शी फीस · नॉन-कस्टोडियल सुरक्षा\n\n👉 वेबसाइट: {url}\n#AiLGNS #DeFi #Web3India",
        },
    },
    {
        "id": "turbine_power",
        "route": "#/turbine",
        "name_zh": "涡轮助手与抢算力",
        "end_brand": {
            "zh": "AiLGNS · 涡轮与抢算力",
            "en": "AiLGNS · Turbine & Power",
            "ko": "AiLGNS · 터빈 & 해시 가속",
            "hi": "AiLGNS · टर्बाइन और पावर",
        },
        "end_sub": {
            "zh": "一键领全池排放 · 私人节点加速抢算力 · 0 手续费直连官方合约",
            "en": "1-Click LP Emissions · Private Fast RPC · 0% Fee Official Contracts",
            "ko": "원클릭 배출 수령 · 전용 고속 RPC · 0% 수수료 공식 컨트랙트",
            "hi": "1-क्लिक एमिशन · प्राइवेट फास्ट RPC · 0% फीस कॉन्ट्रैक्ट",
        },
        "cover_copy_zh": {
            "title": "涡轮 & 抢算力",
            "badge": "私人高速节点 · 0手续费",
            "sub": "一键领排放激活 · 提前授权秒抢额度",
        },
        "kf2_ui_desc": (
            "the clean lavender-white AiLGNS Turbine & Power Rush interface showing the 4-step workflow "
            "and the prominent '⚡ 抢算力 · 倒计时加速' card"
        ),
        "kf3_scene": (
            "Inside a sleek dark obsidian turbine chamber, high-precision crystalline rings accelerate around the glowing "
            "3D crystal-glass and champagne-gold AiLGNS double-helix emblem, emitting crisp violet-gold energy pulses"
        ),
        "tap_desc": "taps the prominent turbine acceleration card smoothly, sparking a crisp violet-gold halo ripple",
        "scripts": {
            "zh": {
                "vo_prompt": (
                    "领排放要翻七八个页面，<#0.16#>抢官方算力还总抢不到？<#0.36#>"
                    "用 A I L G N S 涡轮助手与抢算力加速，<#0.16#>一键扫描五大官方池待领排放，<#0.16#>直连私人高速节点。<#0.34#>"
                    "提前一键授权，<#0.14#>直连官方合约零手续费。<#0.38#>"
                    "认准官方网址，<#0.14#>A I L G N S，点，D E V。"
                ),
                "cues": [
                    ("领排放步骤多、抢算力总慢一步？", "抢算力"),
                    ("AiLGNS 涡轮助手与抢算力加速", "涡轮助手"),
                    ("一键扫描 5 大官方池排放", "一键扫描"),
                    ("直连私人高速节点 · 提前授权", "私人高速节点"),
                    ("直连官方合约 · 0 手续费", "0 手续费"),
                    ("认准官方网址", "官方网址"),
                ],
            },
            "en": {
                "vo_prompt": (
                    "Tired of clicking through eight menus to claim emissions or missing daily PowerLedger windows? "
                    "AiLGNS Turbine Helper claims across all five official pools in one tap and connects your wallet to a private fast RPC. "
                    "Zero platform fee, direct to official contracts. Visit ailgns dot dev."
                ),
                "cues": [
                    ("Claim all 5 pools in one tap", "one tap"),
                    ("AiLGNS Turbine & Power Rush", "Turbine"),
                    ("Private fast RPC · pre-approve ahead", "Private fast RPC"),
                    ("0% fee · direct to official contracts", "0% fee"),
                    ("Visit ailgns.dev", "ailgns.dev"),
                ],
            },
            "ko": {
                "vo_prompt": (
                    "배출 보상을 받으려 여러 페이지를 찾거나 해시 한도를 놓치셨나요? "
                    "AiLGNS 터빈 도우미로 5개 공식 풀 보상을 원클릭 수령하고 전용 고속 RPC로 빠르게 참여하세요. "
                    "공식 컨트랙트 직결, 수수료 0%. 공식 사이트 ailgns dot dev."
                ),
                "cues": [
                    ("5개 공식 풀 보상 원클릭 수령", "원클릭"),
                    ("AiLGNS 터빈 & 해시 가속", "터빈"),
                    ("전용 고속 RPC · 공식 컨트랙트 0%", "수수료 0%"),
                    ("공식 사이트 ailgns.dev", "ailgns.dev"),
                ],
            },
            "hi": {
                "vo_prompt": (
                    "क्या रिवॉर्ड क्लेम करने और पावर कोटा पकड़ने में समय बर्बाद होता है? "
                    "AiLGNS टर्बाइन हेल्पर से पांचों आधिकारिक पूल एक क्लिक में क्लेम करें और प्राइवेट फास्ट RPC का उपयोग करें। "
                    "सीधा आधिकारिक कॉन्ट्रैक्ट, ज़ीरो फीस। आधिकारिक साइट ailgns dot dev।"
                ),
                "cues": [
                    ("पांचों आधिकारिक पूल 1 क्लिक में क्लेम", "1 क्लिक"),
                    ("AiLGNS टर्बाइन और पावर रश", "टर्बाइन"),
                    ("प्राइवेट फास्ट RPC · 0% फीस", "0% फीस"),
                    ("आधिकारिक साइट ailgns.dev", "ailgns.dev"),
                ],
            },
        },
        "social_caption": {
            "zh": "🌀 领排放 + 激活涡轮 + 抢官方算力，一站搞定！\n\n打开 AiLGNS 涡轮助手：\n✅ 自动扫描 5 大官方 LP 池待领排放与 LFEO 仓位奖励，一键领进涡轮\n✅ 内置「⚡ 抢算力加速」：提前授权 + 私人高速节点 + 链上倒计时\n✅ 全程直连官方合约、0 平台手续费、非托管\n\n👉 认准官网：{url}\n#AiLGNS #涡轮助手 #AnubisChain",
            "en": "🌀 Claim official LP emissions, activate Turbine & accelerate PowerLedger drops in one hub.\n\n✅ 1-click scan across all 5 official pools + LFEO rewards\n✅ Built-in private fast RPC & countdown rush helper\n✅ 0% platform fee · direct non-custodial official contracts\n\n👉 Official Hub: {url}\n#AiLGNS #AnubisChain #DeFi",
            "ko": "🌀 공식 풀 배출 수령 + 터빈 활성화 + 해시 가속을 한 곳에서!\n\n✅ 5개 공식 풀 원클릭 스캔 & 수령\n✅ 전용 고속 RPC + 공식 컨트랙트 수수료 0%\n\n👉 공식 허브: {url}\n#AiLGNS #디파이",
            "hi": "🌀 आधिकारिक LP एमिशन क्लेम और टर्बाइन एक्टिवेशन अब एक ही जगह!\n\n✅ सभी 5 आधिकारिक पूल 1-क्लिक स्कैन\n✅ प्राइवेट फास्ट RPC · 0% फीस · नॉन-कस्टोडियल\n\n👉 वेबसाइट: {url}\n#AiLGNS #DeFi #Web3India",
        },
    },
    {
        "id": "ailgns_names",
        "route": "#/names",
        "name_zh": ".ailgns 链上域名",
        "end_brand": {
            "zh": "AiLGNS · 链上域名",
            "en": "AiLGNS · .ailgns Names",
            "ko": "AiLGNS · .ailgns 도메인",
            "hi": "AiLGNS · .ailgns डोमेन",
        },
        "end_sub": {
            "zh": "一年 5 DAI 起 · 专属链上身份 · 解锁每日预言家与广场",
            "en": "From 5 DAI/yr · On-Chain Identity NFT · Unlock Oracle & Perks",
            "ko": "연 5 DAI부터 · 나만의 온체인 NFT 이름 · 오라클 참여 혜택",
            "hi": "5 DAI/वर्ष से शुरू · ऑन-चेन NFT पहचान · ओरेकल सुविधाएं",
        },
        "cover_copy_zh": {
            "title": ".ailgns 链上域名",
            "badge": "5 DAI / 年起 · 专属NFT",
            "sub": "告别复杂0x地址 · 解锁每日预言家",
        },
        "kf2_ui_desc": (
            "the clean lavender-white '.ailgns 域名' interface showing the 3-step domain guide and search card"
        ),
        "kf3_scene": (
            "Inside a luminous dark violet glass gallery, an etched crystal identity badge carrying the glowing 3D "
            "AiLGNS double-helix emblem rotates gently surrounded by subtle prismatic light rings"
        ),
        "tap_desc": "taps the search and register button cleanly as a soft sapphire-violet glow shimmers across the glass",
        "scripts": {
            "zh": {
                "vo_prompt": (
                    "还在每次转账核对一长串冷冰冰的零 X 钱包地址？<#0.36#>"
                    "注册专属 A I L G N S 链上域名，<#0.16#>普通名字一年仅五 D A I，<#0.16#>设为主名字全站有名有姓。<#0.34#>"
                    "它是存在你钱包里的独立 N F T，<#0.16#>还能解锁每日预言家与社区福利。<#0.38#>"
                    "认准官方网址，<#0.14#>A I L G N S，点，D E V。"
                ),
                "cues": [
                    ("告别冰冷难记的 0x 长地址", "0x 长地址"),
                    ("注册专属 .ailgns 链上域名", ".ailgns"),
                    ("普通名字一年仅 5 DAI", "5 DAI"),
                    ("全站有名有姓 · 独立 NFT 资产", "独立 NFT"),
                    ("解锁每日预言家与社区玩法", "每日预言家"),
                    ("认准官方网址", "官方网址"),
                ],
            },
            "en": {
                "vo_prompt": (
                    "Still copying long hex wallet addresses? "
                    "Claim your own dot ailgns Web3 name starting at five DAI a year. "
                    "Owned as a transferable NFT in your wallet, unlocking identity tags across OTC, ledger, and daily Oracle games. "
                    "Visit ailgns dot dev."
                ),
                "cues": [
                    ("Replace long 0x wallet addresses", "0x"),
                    ("Claim your .ailgns Web3 name", ".ailgns"),
                    ("Starting at just 5 DAI / year", "5 DAI"),
                    ("Transferable NFT · unlock Oracle perks", "NFT"),
                    ("Visit ailgns.dev", "ailgns.dev"),
                ],
            },
            "ko": {
                "vo_prompt": (
                    "아직도 긴 0x 지갑 주소를 매번 확인하시나요? "
                    "연 5 DAI부터 나만의 .ailgns 웹3 도메인을 등록하세요. "
                    "지갑에 보관되는 NFT 자산으로 OTC·장부 표시와 데일리 오라클 참여까지 한 번에 열립니다. "
                    "공식 사이트 ailgns dot dev."
                ),
                "cues": [
                    ("긴 0x 주소 대신 나만의 이름", "나만의 이름"),
                    (".ailgns 도메인 연 5 DAI부터", "5 DAI"),
                    ("지갑 보관 NFT · 오라클 참여 해금", "NFT"),
                    ("공식 사이트 ailgns.dev", "ailgns.dev"),
                ],
            },
            "hi": {
                "vo_prompt": (
                    "क्या अभी भी लंबे 0x वॉलेट पते याद रखने में परेशानी होती है? "
                    "सिर्फ पांच DAI प्रति वर्ष से अपना .ailgns वेब3 डोमेन रजिस्टर करें। "
                    "आपके वॉलेट में सुरक्षित NFT पहचान, जो OTC और डेली ओरेकल सुविधाएं खोलती है। "
                    "आधिकारिक साइट ailgns dot dev।"
                ),
                "cues": [
                    ("लंबे 0x पतों को कहें अलविदा", "0x"),
                    ("अपना .ailgns डोमेन · 5 DAI/वर्ष से", "5 DAI"),
                    ("वॉलेट में सुरक्षित NFT पहचान", "NFT"),
                    ("आधिकारिक साइट ailgns.dev", "ailgns.dev"),
                ],
            },
        },
        "social_caption": {
            "zh": "🌐 给你的 Anubis 钱包起一个专属名字：.ailgns 链上域名！\n\n✅ 普通名一年 5 DAI 起，直接存在自己钱包的独立 NFT\n✅ 设为主名字后，OTC 挂单、账本、荣耀榜全站显示名字\n✅ 参与每日预言家、链上广场留言、领取活动奖励必备身份\n\n👉 认准官网：{url}\n#AiLGNS #Web3域名 #AnubisChain #NFT",
            "en": "🌐 Give your Anubis wallet a real name with .ailgns on-chain domains!\n\n✅ From 5 DAI/year · transferable NFT owned in your wallet\n✅ Display your name across OTC, Ledger & Leaderboards\n✅ Unlock Daily Oracle & community perks\n\n👉 Official Hub: {url}\n#AiLGNS #Web3Domains #NFT #AnubisChain",
            "ko": "🌐 내 지갑에 이름을! .ailgns 온체인 도메인 연 5 DAI부터.\n\n✅ 지갑에 보관되는 양도 가능 NFT\n✅ OTC·장부 표시 및 데일리 오라클 참여\n\n👉 공식 허브: {url}\n#AiLGNS #웹3도메인 #NFT",
            "hi": "🌐 अपने वॉलेट को दें खास पहचान — .ailgns ऑन-चेन डोमेन 5 DAI/वर्ष से!\n\n✅ आपके वॉलेट में सुरक्षित NFT\n✅ OTC, लेजर और डेली ओरेकल सुविधाएं\n\n👉 वेबसाइट: {url}\n#AiLGNS #Web3Domains #Web3India",
        },
    },
    {
        "id": "liquidity_helper",
        "route": "#/earn",
        "name_zh": "流动性助手",
        "end_brand": {
            "zh": "AiLGNS · 流动性助手",
            "en": "AiLGNS · Liquidity Helper",
            "ko": "AiLGNS · 유동성 도우미",
            "hi": "AiLGNS · लिक्विडिटी हेल्पर",
        },
        "end_sub": {
            "zh": "单币合成 LP · 自动质押官方池 · 撤池一键 0 税拆原币",
            "en": "1-Token LP Entry · Official Gauge Staking · 0%-Tax Unwrap",
            "ko": "단일 코인 LP 합성 · 공식 풀 스테이킹 · 0% 세금 원복",
            "hi": "1-टोकन LP एंट्री · आधिकारिक स्टेकिंग · 0% टैक्स अनरैप",
        },
        "cover_copy_zh": {
            "title": "一键流动性助手",
            "badge": "100% 非托管 · 直连官方池",
            "sub": "单币合LP生息 · 撤池0税拆原币",
        },
        "kf2_ui_desc": (
            "the clean lavender-white AiLGNS Liquidity Helper interface showing the 5 official Helix pools, "
            "live APRs, single-token entry card, and one-click 0%-tax LP unwrap button"
        ),
        "kf3_scene": (
            "Inside an illuminated architectural crystal prism vault, twin translucent blue-violet and champagne-gold fluid currents "
            "weave effortlessly through the floating 3D crystal AiLGNS double-helix emblem with crystal refraction"
        ),
        "tap_desc": "taps the single-token LP button smoothly, triggering a clean violet-gold luminous wave",
        "scripts": {
            "zh": {
                "vo_prompt": (
                    "自己去官方合 L P 质押步骤太绕，<#0.16#>撤池子还怕拆不回原币？<#0.36#>"
                    "用 A I L G N S 流动性助手，<#0.16#>单币自动比价合成官方 L P 并质押生息，<#0.16#>全程百分百非托管。<#0.34#>"
                    "撤出时直连官方路由，<#0.14#>一键零税无损拆回两种原币。<#0.38#>"
                    "认准官方网址，<#0.14#>A I L G N S，点，D E V。"
                ),
                "cues": [
                    ("手动合 LP 太绕、撤池怕拆不开？", "合 LP"),
                    ("用 AiLGNS 流动性助手", "流动性助手"),
                    ("单币自动合成官方 LP 质押生息", "官方 LP"),
                    ("全程 100% 非托管直连官方合约", "100% 非托管"),
                    ("撤池一键 0 税无损拆回双币", "0 税无损拆回"),
                    ("认准官方网址", "官方网址"),
                ],
            },
            "en": {
                "vo_prompt": (
                    "Find pairing LP tokens and unwrapping pools too complicated? "
                    "AiLGNS Liquidity Helper turns any single token into staked official Helix LP in guided steps — one hundred percent non-custodial. "
                    "When exiting, unwrap back to both base tokens at zero percent router tax. "
                    "Visit ailgns dot dev."
                ),
                "cues": [
                    ("Pairing & unwrapping LP made effortless", "effortless"),
                    ("AiLGNS Liquidity Helper", "Liquidity Helper"),
                    ("1-token entry · 100% non-custodial", "non-custodial"),
                    ("Exit & unwrap at 0% router tax", "0% router tax"),
                    ("Visit ailgns.dev", "ailgns.dev"),
                ],
            },
            "ko": {
                "vo_prompt": (
                    "직접 LP를 합성하고 해지하는 과정이 복잡하신가요? "
                    "AiLGNS 유동성 도우미는 단일 코인으로 공식 풀 LP 합성·스테이킹을 100% 비수탁으로 안내합니다. "
                    "출금 시에도 공식 라우터로 0% 세금 원복이 가능합니다. 공식 사이트 ailgns dot dev."
                ),
                "cues": [
                    ("복잡한 LP 합성·해지를 한 번에", "LP 합성"),
                    ("100% 비수탁 · 공식 풀 직결", "100% 비수탁"),
                    ("해지 시 0% 세금 원복 지원", "0% 세금"),
                    ("공식 사이트 ailgns.dev", "ailgns.dev"),
                ],
            },
            "hi": {
                "vo_prompt": (
                    "क्या LP जोड़ना और निकालना जटिल लगता है? "
                    "AiLGNS लिक्विडिटी हेल्पर सिंगल टोकन से 100% नॉन-कस्टोडियल आधिकारिक LP स्टेकिंग आसान बनाता है। "
                    "बाहर निकलते समय ज़ीरो टैक्स में दोनों मूल टोकन वापस पाएं। आधिकारिक साइट ailgns dot dev।"
                ),
                "cues": [
                    ("सिंगल टोकन से आसान LP स्टेकिंग", "LP स्टेकिंग"),
                    ("100% नॉन-कस्टोडियल आधिकारिक पूल", "नॉन-कस्टोडियल"),
                    ("निकासी पर 0% टैक्स अनरैप", "0% टैक्स"),
                    ("आधिकारिक साइट ailgns.dev", "ailgns.dev"),
                ],
            },
        },
        "social_caption": {
            "zh": "💧 单币一键合 LP + 质押官方池 + 0 税无损拆回原币！\n\n打开 AiLGNS 流动性助手（☰ 更多 → 官方助手）：\n✅ 实时直连官方 5 大流动性池年化与 TVL\n✅ 手里只有单币也能自动比价走最优路线合 LP 质押\n✅ 撤池子一键直连官方 HelixRouter 0 税拆回双币，100% 非托管\n\n👉 认准官网：{url}\n#AiLGNS #流动性挖矿 #Helix #AnubisChain",
            "en": "💧 Enter official Helix LP pools with a single token — and unwrap at 0% router tax!\n\n✅ 100% non-custodial guided flow\n✅ Live APR & TVL across all 5 official pools\n✅ One-click 0%-tax unwrap back to base tokens\n\n👉 Official Hub: {url}\n#AiLGNS #Helix #DeFi #AnubisChain",
            "ko": "💧 단일 코인으로 공식 LP 합성·스테이킹부터 0% 세금 원복까지!\n\n✅ 100% 비수탁 공식 컨트랙트 직결\n✅ 5개 공식 풀 실시간 연이율 조회\n\n👉 공식 허브: {url}\n#AiLGNS #유동성 #디파이",
            "hi": "💧 सिंगल टोकन से आधिकारिक LP स्टेकिंग और 0% टैक्स अनरैप!\n\n✅ 100% नॉन-कस्टोडियल फ्लो\n✅ सभी 5 आधिकारिक पूल का लाइव APR\n\n👉 वेबसाइट: {url}\n#AiLGNS #DeFi #Web3India",
        },
    },
    {
        "id": "bridge_ledger",
        "route": "#/usdt",
        "name_zh": "0 费跨链桥与防骗账本",
        "end_brand": {
            "zh": "AiLGNS · 跨链与账本",
            "en": "AiLGNS · Bridge & Ledger",
            "ko": "AiLGNS · 브릿지 & 장부",
            "hi": "AiLGNS · ब्रिज और लेजर",
        },
        "end_sub": {
            "zh": "官方桥直连 0 平台费 · 中文账本一键查单与免费撤销风险授权",
            "en": "0% Platform Fee Bridge · Built-In Explorer & Free Approval Revoke",
            "ko": "0% 수수료 브릿지 · 온체인 장부 조회 & 무료 승인 취소",
            "hi": "0% फीस ब्रिज · बिल्ट-इन लेजर और मुफ्त अप्रूवल रिवोक",
        },
        "cover_copy_zh": {
            "title": "0费跨链 · 防骗账本",
            "badge": "官方桥直连 · 授权体检",
            "sub": "多链互通免服务费 · 一键撤销风险授权",
        },
        "kf2_ui_desc": (
            "the clean lavender-white AiLGNS USDT Bridge interface showing Polygon / BSC to Anubis official bridge "
            "with the '0手续费' badge and clean transfer panel"
        ),
        "kf3_scene": (
            "A luminous crystalline light bridge arching effortlessly between sleek glass spheres into the floating 3D "
            "crystal-glass AiLGNS double-helix shield emblem, radiating calm sapphire and gold security light"
        ),
        "tap_desc": "taps the zero-fee bridge button smoothly, emitting a calm sapphire-violet crystalline ripple",
        "scripts": {
            "zh": {
                "vo_prompt": (
                    "跨链怕踩坑、钱包授权不敢乱点？<#0.34#>"
                    "用 A I L G N S 跨链桥与自带中文账本，<#0.16#>Polygon、B S C 双向直连官方桥零平台费。<#0.34#>"
                    "打开账本输入地址就能查清每一笔挂单，<#0.16#>还能免费一键取消风险授权。<#0.38#>"
                    "认准官方网址，<#0.14#>A I L G N S，点，D E V。"
                ),
                "cues": [
                    ("跨链怕踩坑、授权怕有风险？", "授权"),
                    ("AiLGNS 跨链桥与自带中文账本", "跨链桥"),
                    ("Polygon / BSC 双向 0 平台费", "0 平台费"),
                    ("输入地址一眼查清每笔资产", "中文账本"),
                    ("免费一键取消风险授权", "取消风险授权"),
                    ("认准官方网址", "官方网址"),
                ],
            },
            "en": {
                "vo_prompt": (
                    "Bridge across Polygon, BSC, and Anubis Chain with zero platform fee via official bridge contracts. "
                    "Then inspect every order and revoke risky token approvals for free inside the built-in AiLGNS Ledger. "
                    "Visit ailgns dot dev."
                ),
                "cues": [
                    ("Bridge Polygon · BSC · Anubis Chain", "Bridge"),
                    ("0% platform fee · official contracts", "0% platform fee"),
                    ("Built-in Ledger · track every order", "Ledger"),
                    ("Revoke risky approvals for free", "Revoke"),
                    ("Visit ailgns.dev", "ailgns.dev"),
                ],
            },
            "ko": {
                "vo_prompt": (
                    "Polygon, BSC와 Anubis 체인을 플랫폼 수수료 0%로 안전하게 브릿지하세요. "
                    "내장 AiLGNS 장부에서 모든 주문을 투명하게 확인하고 위험한 토큰 승인도 무료로 원클릭 취소할 수 있습니다. "
                    "공식 사이트 ailgns dot dev."
                ),
                "cues": [
                    ("Polygon · BSC · Anubis 0% 브릿지", "0% 브릿지"),
                    ("내장 장부로 모든 거래 투명 조회", "내장 장부"),
                    ("위험 토큰 승인 무료 원클릭 취소", "무료 취소"),
                    ("공식 사이트 ailgns.dev", "ailgns.dev"),
                ],
            },
            "hi": {
                "vo_prompt": (
                    "Polygon, BSC और Anubis चेन के बीच ज़ीरो प्लेटफॉर्म फीस पर आधिकारिक ब्रिज से ट्रांसफर करें। "
                    "बिल्ट-इन AiLGNS लेजर में हर ऑर्डर जांचें और जोखिम भरे टोकन अप्रूवल मुफ्त में रद्द करें। "
                    "आधिकारिक साइट ailgns dot dev।"
                ),
                "cues": [
                    ("Polygon · BSC · Anubis 0% फीस ब्रिज", "0% फीस"),
                    ("बिल्ट-इन लेजर में हर ऑर्डर जांचें", "लेजर"),
                    ("जोखिम भरे अप्रूवल मुफ्त में रद्द करें", "मुफ्त रद्द"),
                    ("आधिकारिक साइट ailgns.dev", "ailgns.dev"),
                ],
            },
        },
        "social_caption": {
            "zh": "🛡️ 0 平台费官方跨链桥 + 免费钱包授权防骗体检！\n\n✅ Polygon / BSC ⇄ Anubis 链直连官方桥，本站 0 手续费\n✅ 自带中文账本（☰ 更多 → 账本）：查挂单、查流水、查资金去向全说人话\n✅ 顶部「🔑 授权检查」免费一键撤销未知风险合约授权\n\n👉 认准官网：{url}\n#AiLGNS #跨链桥 #链上安全 #Web3",
            "en": "🛡️ 0% platform-fee official bridge + free on-chain approval checker inside AiLGNS!\n\n✅ Polygon / BSC ⇄ Anubis Chain direct via official bridge\n✅ Built-in human-readable Ledger & 1-click free approval revoke\n\n👉 Official Hub: {url}\n#AiLGNS #Bridge #Web3Security #AnubisChain",
            "ko": "🛡️ 플랫폼 수수료 0% 공식 브릿지 + 무료 지갑 승인 보안 점검!\n\n✅ Polygon / BSC ⇄ Anubis 체인 공식 브릿지 직결\n✅ 내장 장부에서 위험 승인 원클릭 무료 취소\n\n👉 공식 허브: {url}\n#AiLGNS #브릿지 #웹3보안",
            "hi": "🛡️ 0% प्लेटफॉर्म फीस आधिकारिक ब्रिज + मुफ्त वॉलेट अप्रूवल सुरक्षा जांच!\n\n✅ Polygon / BSC ⇄ Anubis चेन सीधा ब्रिज\n✅ बिल्ट-इन लेजर और 1-क्लिक फ्री अप्रूवल रिवोक\n\n👉 वेबसाइट: {url}\n#AiLGNS #Web3Security #CryptoIndia",
        },
    },
]


def get_topic(topic_id: str) -> dict:
    for t in TOPICS:
        if t["id"] == topic_id:
            return t
    raise KeyError(f"Unknown topic_id: {topic_id}. Available: {[t['id'] for t in TOPICS]}")
