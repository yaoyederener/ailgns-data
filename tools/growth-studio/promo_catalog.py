#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
🎬 局长 OTC · 全自动引流短视频节目单 (Growth Studio Catalog)
面向 YouTube Shorts / X (Twitter) / TikTok 的 30-50 秒高转化竖屏短片矩阵。
内置多语种扩展结构（先中文打底，支持一键扩展韩语 ko / 英语 en / 繁体 hant）。
"""

BASE_URL = "https://ailgns.dev"
COMMUNITY_INVITE_URL = "https://awakehelix.io/#/community?ref=0x5505d382bf5D705c5D3Ec0cBFc17a3DDe394B322"

LANG_PROFILES = {
    "zh": {
        "tts_language": "Chinese",
        "speaker": "Eric",
        "instruct": "用热情爽朗、节奏明快有网感的成都四川普通话做短视频解说，吐字清脆利落，前3秒抓人眼球，不要拖腔，不要停顿太久",
        "atempo": 1.18,
        "badge_top": "加拿大局长技术团队 · 实名开发维护",
        "outro_cta": "扫码或简介直达官网",
    },
    "ko": {
        "tts_language": "Korean",
        "speaker": "Sohee",
        "instruct": "Speak in bright, energetic, clear Korean suitable for fast-paced YouTube Shorts fintech explainers",
        "atempo": 1.12,
        "badge_top": "AiLGNS OTC · 0% Fee Web3 Hub",
        "outro_cta": "Scan or tap link in bio",
    },
    "en": {
        "tts_language": "English",
        "speaker": "Ryan",
        "instruct": "Speak in crisp, energetic, friendly English with fast YouTube Shorts pacing and clear pronunciation",
        "atempo": 1.12,
        "badge_top": "AiLGNS OTC · Zero-Fee Web3 Hub",
        "outro_cta": "Scan or tap link below",
    },
}

SHORTS = [
    {
        "slug": "short_01_zero_fee",
        "lang": "zh",
        "pillar": "省钱工具流",
        "cover_bg": "light_bg_2_defi_1796165751626.jpg",
        "hook_tag": "省钱实测 · 0 手续费黑科技",
        "hook_h1": "还在交冤枉手续费？",
        "hook_h2": "0 费跨链 + 一键涡轮 + 0 费 OTC",
        "outro_sub": "挂单 0 费 · 跨链 0 费 · 30 秒一键涡轮",
        "yt_title": "还在交冤枉跨链费和滑点？加拿大局长 0 手续费 OTC + 跨链桥 + 30秒一键涡轮实测！ #Shorts",
        "yt_desc": (
            "还在用高滑点池子买卖，或者被跨链手续费层层扒皮？\n"
            "加拿大局长技术团队实名开发维护的 AiLGNS OTC 服务站：\n"
            "✅ OTC 挂单 0 手续费、0 滑点，智能合约自动托管不碰私钥\n"
            "✅ Polygon / BSC ↔ Anubis 双向跨链桥 0 平台手续费，发多少到多少\n"
            "✅ 一键涡轮助手：把官方 3 个页面合成 1 页，小白 30 秒直接搞定\n\n"
            "👉 官网直达（认准浅紫白官网短网址）：https://ailgns.dev/?from=yt_zh\n"
            "✈️ 实时行情与空投电报频道：https://t.me/AiLGNS_CN\n"
            "🚀 新人社区官方注册邀请链接：https://awakehelix.io/#/community?ref=0x5505d382bf5D705c5D3Ec0cBFc17a3DDe394B322\n"
            "🎁 官网左上角「更多 → 交易 → 免费空投」还能领 LGNS！\n\n"
            "#AiLGNS #LGNS #Web3 #DeFi #OTC #跨链桥 #区块链教程 #Shorts"
        ),
        "yt_tags": ["AiLGNS", "LGNS", "OTC", "跨链桥", "一键涡轮", "Web3工具", "DeFi", "Anubis", "Shorts"],
        "yt_comment": "👇 官网直达入口（零手续费 OTC / 零费跨链桥 / 一键涡轮）：\nhttps://ailgns.dev/?from=yt_zh\n✈️ 实时行情与空投播报电报频道：https://t.me/AiLGNS_CN\n🚀 AWAKE HELIX / Origin LGNS 社区官方邀请注册：\nhttps://awakehelix.io/#/community?ref=0x5505d382bf5D705c5D3Ec0cBFc17a3DDe394B322\n\n不碰私钥、直调官方合约，手机钱包浏览器直接打开就能用！",
        "x_text": (
            "还在交冤枉跨链费和高滑点？试试加拿大局长团队实名打造的 AiLGNS OTC 服务站👇\n\n"
            "✅ OTC 挂单 0 手续费、0 滑点合约托管\n"
            "✅ 双向跨链桥 0 服务费，发多少到多少\n"
            "✅ 30 秒一键涡轮，小白也能轻松上手\n\n"
            "官网短网址直达👉 https://ailgns.dev/?from=x_zh\n"
            "#AiLGNS #LGNS #Web3 #DeFi"
        ),
        "scenes": [
            {
                "key": "hook",
                "kind": "intro",
                "badge": "01 / 痛点直击",
                "headline": "别再交冤枉跨链费和卖税了！",
                "caption": "还在白交冤枉跨链费和高滑点？今天给你看个 0 手续费宝藏站！",
                "speech": "兄弟伙，你还在白交冤枉跨链费和高滑点嗦？今天一分钟给你看个加拿大局长团队实名开发的宝藏平台！",
            },
            {
                "key": "otc_screen",
                "kind": "screen",
                "url": f"{BASE_URL}/#/otc",
                "wait_ms": 3800,
                "badge": "02 / 挂单 0 手续费",
                "headline": "OTC 挂单 0 费 · 合约自动托管",
                "caption": "挂单买卖 0 手续费、0 滑点，全程智能合约担保绝不碰私钥。",
                "speech": "第一，OTC 买卖挂单零手续费、零滑点，资金直接进智能合约托管，过期自动退回，完全不碰私钥！",
                "focus": (0.50, 0.42),
            },
            {
                "key": "bridge_screen",
                "kind": "screen",
                "url": f"{BASE_URL}/#/usdt",
                "wait_ms": 3600,
                "badge": "03 / 0 费跨链桥",
                "headline": "Polygon / BSC 双向 0 费跨链",
                "caption": "跨链平台 0 服务费，发多少到多少，省下每一分冤枉钱。",
                "speech": "第二，USDT 和 DAI 双向跨链桥零平台手续费，发多少到多少，省钱又省心！",
                "focus": (0.50, 0.46),
            },
            {
                "key": "turbine_screen",
                "kind": "screen",
                "url": f"{BASE_URL}/#/turbine",
                "wait_ms": 3600,
                "badge": "04 / 一键涡轮",
                "headline": "官方 3 页合 1 页 · 30 秒搞定",
                "caption": "领排放、激活、领取、复投全合一页，直调官方合约绝不加费。",
                "speech": "第三，一键涡轮助手把官方三步合成一页，三十秒搞定，直调官方合约一分不加收！",
                "focus": (0.50, 0.50),
            },
            {
                "key": "outro",
                "kind": "outro",
                "badge": "认准官网短网址",
                "headline": "https://ailgns.dev/",
                "caption": "点简介置顶链接直接用，浅紫白官网认准短网址 ailgns.dev！",
                "speech": "点评论区置顶短网址 ailgns 点 dev 就能直接用，记得收藏转发给身边的币圈朋友！",
            },
        ],
    },
    {
        "slug": "short_02_ddz_bombs",
        "lang": "zh",
        "pillar": "川普娱乐流",
        "cover_bg": "light_bg_3_games_final_1796165771748.jpg",
        "hook_tag": "魔性上头 · 免费模拟体验桌",
        "hook_h1": "每桌 9-11 个炸弹！",
        "hook_h2": "川普语音不洗牌斗地主 + 免费农场",
        "outro_sub": "免钱包模拟体验桌 · 0 Gas 开心农场 · 每日抽奖",
        "yt_title": "每桌 9 到 11 个炸弹！免钱包直接爽玩川普语音不洗牌斗地主，还有免费开心农场！ #Shorts",
        "yt_desc": (
            "交易之余想放松一把？来 AiLGNS OTC 官网体验满手炸弹的欢乐不洗牌斗地主！\n"
            "🃏 每桌 9~11 个炸弹 + 正宗川普语音报牌，超级加倍翻天覆地\n"
            "🎮 全新「免费模拟体验桌」：不用连钱包、0 Gas，点开立刻发模拟豆免费畅玩！\n"
            "🌱 还有 0 Gas 免费开心农场（送 200 金币 + 6 块地种菜偷菜）与每晚域名免费猜价赢大奖池！\n\n"
            "👉 官网直达：https://ailgns.dev/?from=yt_zh\n"
            "✈️ 实时行情与空投电报频道：https://t.me/AiLGNS_CN\n"
            "🚀 社区官方邀请注册：https://awakehelix.io/#/community?ref=0x5505d382bf5D705c5D3Ec0cBFc17a3DDe394B322\n"
            "#斗地主 #不洗牌斗地主 #川普语音 #开心农场 #Web3游戏 #AiLGNS #Shorts"
        ),
        "yt_tags": ["不洗牌斗地主", "斗地主", "四川话", "开心农场", "Web3小游戏", "AiLGNS", "免费体验", "Shorts"],
        "yt_comment": "🃏 免钱包免费体验川普不洗牌斗地主 & 开心农场：\nhttps://ailgns.dev/?from=yt_zh\n✈️ 实时行情与福利电报频道：https://t.me/AiLGNS_CN\n🚀 新人社区官方邀请注册：\nhttps://awakehelix.io/#/community?ref=0x5505d382bf5D705c5D3Ec0cBFc17a3DDe394B322\n\n点左上角「更多 → 娱乐」直接开打，完全免费先爽一把！",
        "x_text": (
            "每桌 9~11 个炸弹的川普语音「不洗牌斗地主」太上头了🔥\n\n"
            "🎮 新增免费模拟体验桌：不连钱包、不花一分 Gas，点开直接领豆开炸！\n"
            "🌱 顺手还能玩 0 Gas 免费开心农场偷菜 + 每晚免费猜价赢 600+ DAI 奖池\n\n"
            "免费开玩👉 https://ailgns.dev/?from=x_zh\n"
            "#AiLGNS #Web3Gaming #斗地主"
        ),
        "scenes": [
            {
                "key": "hook",
                "kind": "intro",
                "badge": "01 / 炸弹狂欢",
                "headline": "每桌 9-11 炸！川普斗地主上线模拟桌",
                "caption": "满手炸弹的川普语音斗地主玩过没？现在免钱包也能免费爽玩！",
                "speech": "满手炸弹的川普语音不洗牌斗地主你玩过没？现在不用连钱包，直接免费体验！",
            },
            {
                "key": "ddz_lobby",
                "kind": "screen",
                "url": f"{BASE_URL}/#/ddz",
                "wait_ms": 4200,
                "badge": "02 / 免钱包体验",
                "headline": "点「免费模拟体验桌」直接开打",
                "caption": "自带 1000 模拟豆，输光自动补满，零门槛感受满手炸弹！",
                "speech": "打开官网斗地主，点这个免费模拟体验桌，不用钱包不花一分钱，直接送模拟豆开炸！",
                "focus": (0.50, 0.36),
            },
            {
                "key": "ddz_demo_play",
                "kind": "screen",
                "url": f"{BASE_URL}/#/ddz",
                "wait_ms": 3800,
                "actions": [
                    {"type": "click_text", "text": "免费模拟体验桌", "wait_ms": 2200},
                ],
                "badge": "03 / 实战画面",
                "headline": "抢地主 · 超级加倍 · 川普语音报牌",
                "caption": "记牌器、明牌、春天全都有，真想上桌还有链上秒结正式场！",
                "speech": "你看这手牌，抢地主、超级加倍、川普语音报牌全拉满，玩顺手了随时能切正式链上场！",
                "focus": (0.50, 0.56),
            },
            {
                "key": "farm_screen",
                "kind": "screen",
                "url": f"{BASE_URL}/#/farm",
                "wait_ms": 3600,
                "badge": "04 / 免费开心农场",
                "headline": "0 Gas 免费种菜偷菜冲榜",
                "caption": "同站还有免费开心农场和每晚 600+ DAI 域名猜价免费抽奖！",
                "speech": "打完牌还能来免费开心农场种菜偷菜，晚上顺手参加免费域名猜价赢大奖池，安逸得很！",
                "focus": (0.50, 0.45),
            },
            {
                "key": "outro",
                "kind": "outro",
                "badge": "0 门槛先玩为快",
                "headline": "https://ailgns.dev/",
                "caption": "评论区置顶直达官网，免钱包先来炸两把！",
                "speech": "链接放评论区置顶咯，点开 ailgns 点 dev 免费先来炸两把，看看你能凑几个炸弹！",
            },
        ],
    },
    {
        "slug": "short_03_airdrop_15lgns",
        "lang": "zh",
        "pillar": "福利钩子流",
        "cover_bg": "light_bg_4_airdrop_1796165752672.jpg",
        "hook_tag": "热钱包公开 · 3 秒链上直发",
        "hook_h1": "发帖免费领 15 LGNS！",
        "hook_h2": "独立热钱包公开余额 · 每日 200 份",
        "outro_sub": "DeBox 满 10 天零持仓 · 0 授权不碰私钥",
        "yt_title": "热钱包余额全网公开！DeBox 发 1 条宣传动态，审核通过 3 秒链上直发 15 LGNS 免费空投！ #Shorts",
        "yt_desc": (
            "局长 OTC 官方免费空投活动正式开启！不画饼、不锁仓、独立奖池热钱包全网公开实时余额：\n"
            "🎁 单人奖励：15 LGNS（每日限量 200 份，审核通过 3 秒链上直发）\n"
            "✅ 超低门槛：DeBox 注册满 10 天即可，零持仓要求\n"
            "✅ 玩法简单：官网一键选高清海报 + 一键复制文案发 DeBox，满 30 观看 & 3 点赞截图提交\n"
            "✅ 绝对安全：仅 0 Gas 免费签名确认收币钱包归属，绝不转账、绝不授权、绝不碰私钥！\n\n"
            "👉 直达领取（左上角「更多 → 交易 → 免费空投」）：https://ailgns.dev/?from=yt_zh\n"
            "✈️ 实时空投名额与行情电报频道：https://t.me/AiLGNS_CN\n"
            "🚀 社区官方邀请注册：https://awakehelix.io/#/community?ref=0x5505d382bf5D705c5D3Ec0cBFc17a3DDe394B322\n"
            "#空投 #Airdrop #LGNS #AiLGNS #DeBox #Web3福利 #Shorts"
        ),
        "yt_tags": ["免费空投", "Airdrop", "LGNS", "AiLGNS", "DeBox", "Web3福利", "0撸", "Shorts"],
        "yt_comment": "🎁 免费领 LGNS 活动直达入口：\nhttps://ailgns.dev/?from=yt_zh\n✈️ 实时空投名额与行情电报频道：https://t.me/AiLGNS_CN\n🚀 社区官方邀请注册：\nhttps://awakehelix.io/#/community?ref=0x5505d382bf5D705c5D3Ec0cBFc17a3DDe394B322\n\n打开官网点左上角「更多 → 交易 → 免费空投」，热钱包余额全网透明链上可查！",
        "x_text": (
            "🎁 局长 OTC 免费空投开启！热钱包余额全网透明可查，审核通过 3 秒链上直发 15 LGNS！\n\n"
            "✅ DeBox 满 10 天即可参与，零持仓要求\n"
            "✅ 官网一键保存海报 + 复制文案发动态，30看3赞截图提交\n"
            "✅ 0 授权不碰私钥，任意 OKX/TP/小狐狸钱包收币\n\n"
            "直达领取👉 https://ailgns.dev/?from=x_zh\n"
            "#Airdrop #LGNS #AiLGNS #DeBox #Web3"
        ),
        "scenes": [
            {
                "key": "hook",
                "kind": "intro",
                "badge": "01 / 透明空投福利",
                "headline": "发 1 条动态 · 3 秒秒发 15 LGNS",
                "caption": "热钱包余额全网公开！DeBox 发条宣传贴，审核通过 3 秒直发钱包！",
                "speech": "空投热钱包余额全网公开！现在发一条 DeBox 宣传动态，审核通过三秒链上直发十五个 LGNS！",
            },
            {
                "key": "airdrop_top",
                "kind": "screen",
                "url": f"{BASE_URL}/#/airdrop",
                "wait_ms": 4000,
                "badge": "02 / 奖池公开透明",
                "headline": "热钱包实时余额 + 链上哈希可查",
                "caption": "独立空投热钱包直接公布余额和链上查账入口，不画饼不套路。",
                "speech": "你看官网免费空投页，独立热钱包实时余额直接亮出来，发出去的每一笔链上哈希人人可查！",
                "focus": (0.50, 0.42),
            },
            {
                "key": "airdrop_posters",
                "kind": "screen",
                "url": f"{BASE_URL}/#/airdrop",
                "wait_ms": 3800,
                "actions": [
                    {"type": "scroll", "y": 460, "wait_ms": 800},
                ],
                "badge": "03 / 一键选图发文",
                "headline": "4 款精制海报 + 文案一键复制",
                "caption": "DeBox 满 10 天就能领，挑张海报复制文案发出，30 看 3 赞即达标。",
                "speech": "操作贼简单，挑一张精制海报、一键复制文案发到 DeBox，达到三十观看三个赞截图提交就行！",
                "focus": (0.50, 0.48),
            },
            {
                "key": "airdrop_wallet",
                "kind": "screen",
                "url": f"{BASE_URL}/#/airdrop",
                "wait_ms": 3600,
                "actions": [
                    {"type": "scroll", "y": 1180, "wait_ms": 800},
                ],
                "badge": "04 / 0 授权安全领",
                "headline": "任意 OKX/TP 钱包 · 0 授权秒到账",
                "caption": "仅免费签名确认收币地址，绝不授权不碰私钥，每日限量 200 份！",
                "speech": "只做零 Gas 免费签名确认收币钱包，绝不授权绝不碰私钥，每天限量两百份先到先得！",
                "focus": (0.50, 0.46),
            },
            {
                "key": "outro",
                "kind": "outro",
                "badge": "马上免费领 15 LGNS",
                "headline": "https://ailgns.dev/",
                "caption": "点简介置顶链接 → 左上角「更多 → 交易 → 免费空投」领取！",
                "speech": "点评论区置顶进官网，左上角更多、交易、免费空投就能直接领，手快有手慢无哦！",
            },
        ],
    },
    {
        "slug": "short_04_perp_anubis_dai",
        "lang": "zh",
        "pillar": "永续创收流",
        "cover_bg": "light_bg_1_flagship_1796165733657.jpg",
        "hook_tag": "0 Gas 充提 · 25 秒直达 40x 永续",
        "hook_h1": "Anubis 链也能玩 40x 永续！",
        "hook_h2": "DAI / AiLGNS 全自动 0 Gas 充提",
        "outro_sub": "25 秒直达开仓 · 盈利秒提 Anubis / BSC / Pol",
        "yt_title": "Anubis 链直接玩 40 倍永续合约！DAI/AiLGNS 0 Gas 25秒全自动充提实测！ #Shorts",
        "yt_desc": (
            "手里拿着 Anubis 链上的 DAI、AiLGNS 或 LGNS，想开 BTC/ETH/SOL 永续合约还要到处找桥换 Gas？\n"
            "AiLGNS 永续合约专区全自动打通链上闭环：\n"
            "⚡ 0 Gas 全自动充值：Anubis DAI / AiLGNS / LGNS 一键直充，约 25 秒到账开仓\n"
            "🔥 顶级流动性：直连 Hyperliquid 深度，支持 BTC / ETH / SOL / HYPE 等百余热门币最高 40x 双向做多做空\n"
            "💎 三通道极速出金：盈利随时 0 Gas 提回 Anubis DAI，或一键秒提 BSC / Polygon USDT！\n\n"
            "👉 永续合约直达：https://ailgns.dev/?from=yt_zh_perp#/perp\n"
            "✈️ 实时 BTC/ETH 行情与空投电报频道：https://t.me/AiLGNS_CN\n"
            "🚀 社区官方邀请注册：https://awakehelix.io/#/community?ref=0x5505d382bf5D705c5D3Ec0cBFc17a3DDe394B322\n"
            "#永续合约 #BTC #ETH #SOL #Hyperliquid #AiLGNS #Web3 #Shorts"
        ),
        "yt_tags": ["永续合约", "BTC", "ETH", "SOL", "Hyperliquid", "AiLGNS", "Anubis", "去中心化合约", "Shorts"],
        "yt_comment": "⚡ Anubis DAI / AiLGNS 全自动 0 Gas 充提永续合约入口：\nhttps://ailgns.dev/?from=yt_zh_perp#/perp\n✈️ 实时行情与空投播报电报频道：https://t.me/AiLGNS_CN\n\n不碰私钥、直连钱包签名，止盈随时一键提回 Anubis DAI 或 BSC/Polygon USDT！",
        "x_text": (
            "Anubis 链资产终于能 0 Gas 直玩 40x 永续合约了⚡\n"
            "✅ DAI / AiLGNS / LGNS 全自动 25 秒充提\n"
            "✅ BTC/ETH/SOL 顶级深度双向做多做空\n"
            "✅ 盈亏一键提回 Anubis DAI 或 BSC/Polygon USDT\n"
            "体验👉 https://ailgns.dev/?from=x_zh_perp#/perp\n#AiLGNS #永续合约 #Web3"
        ),
        "scenes": [
            {
                "key": "hook",
                "kind": "intro",
                "badge": "01 / 0 Gas 链上闭环",
                "headline": "Anubis 链直接开 40x 永续合约！",
                "caption": "手里拿着 Anubis DAI 或 AiLGNS，现在 0 Gas 25 秒就能直接开永续合约！",
                "speech": "手里拿着 Anubis 链上的 DAI 或者 AiLGNS，现在零 Gas 二十五秒就能直接开四十倍永续合约！",
            },
            {
                "key": "perp_trade",
                "kind": "screen",
                "url": f"{BASE_URL}/#/perp",
                "wait_ms": 4200,
                "badge": "02 / 顶级深度开仓",
                "headline": "BTC / ETH / SOL 最高 40x 双向交易",
                "caption": "直连顶级链上永续深度，不用翻墙注册中心化交易所，钱包直连就能做多做空。",
                "speech": "打开官网永续合约，直连顶级链上深度，大饼以太索拉纳百来个热门币，最高四十倍多空随便开！",
                "focus": (0.50, 0.36),
            },
            {
                "key": "perp_deposit",
                "kind": "screen",
                "url": f"{BASE_URL}/#/perp",
                "wait_ms": 3800,
                "actions": [
                    {"type": "scroll", "y": 520, "wait_ms": 900},
                ],
                "badge": "03 / 0 Gas 极速充提",
                "headline": "3 通道出金 · 提回 Anubis / BSC / Pol",
                "caption": "充币支持 Anubis DAI/AiLGNS/LGNS，盈利随时 0 Gas 提回 Anubis DAI 或 BSC/Polygon USDT。",
                "speech": "最巴适的是出入金全自动，盈利随时一键零 Gas 提回 Anubis DAI，或者直接秒提 BSC 和马蹄链 USDT！",
                "focus": (0.50, 0.48),
            },
            {
                "key": "outro",
                "kind": "outro",
                "badge": "0 Gas 链上永续直达",
                "headline": "https://ailgns.dev/",
                "caption": "点评论区置顶链接直接进永续专区，钱包签名不碰私钥！",
                "speech": "链接放评论区置顶咯，点开 ailgns 点 dev 马上体验零 Gas 链上永续，记得收藏点赞！",
            },
        ],
    },
    {
        "slug": "short_05_stocks_agg",
        "lang": "zh",
        "pillar": "闪兑美股流",
        "cover_bg": "light_bg_2_defi_1796165751626.jpg",
        "hook_tag": "六链 5 路比价 · 24×7 链上美股",
        "hook_h1": "一个钱包买全网币 + 美股！",
        "hook_h2": "六链 5 路比价闪兑 + 英伟达/特斯拉",
        "outro_sub": "自动挑最优汇率省滑点 · 24 小时链上买美股",
        "yt_title": "一个 Web3 钱包搞定六链 5 路比价闪兑 + 24小时链上买英伟达特斯拉美股！ #Shorts",
        "yt_desc": (
            "换币还在挨个 DEX 比价被滑点吃利润？想买英伟达、特斯拉又没有美股券商账户？\n"
            "AiLGNS 聚合闪兑 + 链上美股一站式搞定：\n"
            "🔀 六链 5 路聚合闪兑：支持 Polygon / BSC / Arbitrum / Base / Solana / Anubis 实时比价，自动走最优路由省滑点\n"
            "📈 24×7 链上美股：USDT/USDC 随时直买英伟达 NVDA、特斯拉 TSLA、苹果 AAPL、标普 SPY\n"
            "🔐 全程去中心化：直连 OKX/TP/小狐狸钱包，绝不托管私钥！\n\n"
            "👉 六链聚合闪兑直达：https://ailgns.dev/?from=yt_zh_swap#/swap\n"
            "📈 链上美股直达：https://ailgns.dev/?from=yt_zh_stk#/stocks\n"
            "✈️ 实时行情与空投电报频道：https://t.me/AiLGNS_CN\n"
            "#聚合闪兑 #链上美股 #英伟达 #特斯拉 #Web3 #DeFi #AiLGNS #Shorts"
        ),
        "yt_tags": ["聚合闪兑", "链上美股", "英伟达", "特斯拉", "Solana", "Polygon", "DeFi", "AiLGNS", "Shorts"],
        "yt_comment": "🔀 六链 5 路聚合闪兑直达：\nhttps://ailgns.dev/?from=yt_zh_swap#/swap\n📈 24×7 链上美股入口：\nhttps://ailgns.dev/?from=yt_zh_stk#/stocks\n✈️ 实时行情与空投电报频道：https://t.me/AiLGNS_CN\n\n全网实时比价挑最优汇率，钱包直连不碰私钥！",
        "x_text": (
            "一个 Web3 钱包直接买全网热门币 + 24×7 美股🚀\n"
            "🔀 六链 5 路聚合闪兑：Pol/BSC/Arb/Base/Sol/Anubis 实时比价省滑点\n"
            "📈 链上美股：随时交易 NVDA / TSLA / AAPL / SPY，不碰私钥\n"
            "直达👉 https://ailgns.dev/?from=x_zh_swap#/swap\n#AiLGNS #DeFi #链上美股"
        ),
        "scenes": [
            {
                "key": "hook",
                "kind": "intro",
                "badge": "01 / 一站式省滑点",
                "headline": "六链 5 路比价 + 24×7 链上美股！",
                "caption": "一个钱包就能六链比价闪兑，还能 24 小时买英伟达和特斯拉美股！",
                "speech": "换币还在到处切网交冤枉滑点？现在一个 Web3 钱包，六条公链自动比价还能二十四小时买美股！",
            },
            {
                "key": "swap_screen",
                "kind": "screen",
                "url": f"{BASE_URL}/#/swap",
                "wait_ms": 4000,
                "badge": "02 / 六链 5 路聚合",
                "headline": "Pol / BSC / Arb / Base / Sol / Anubis",
                "caption": "5 路聚合器同屏实时比价，谁给的币多自动走谁，绝不花冤枉滑点。",
                "speech": "点开官网聚合闪兑，马蹄、币安链、Arb、Base、Solana 和 Anubis 六条链五路实时比价，哪家划算走哪家！",
                "focus": (0.50, 0.42),
            },
            {
                "key": "stocks_screen",
                "kind": "screen",
                "url": f"{BASE_URL}/#/stocks",
                "wait_ms": 4000,
                "badge": "03 / 24×7 链上美股",
                "headline": "英伟达 · 特斯拉 · 苹果 · 标普 SPY",
                "caption": "不用开境外美股券商，周末半夜也能用稳定币链上直买热门美股代币。",
                "speech": "切到链上美股专区，英伟达、特斯拉、苹果、标普全都有，不用开境外券商，二十四小时随时交易！",
                "focus": (0.50, 0.44),
            },
            {
                "key": "outro",
                "kind": "outro",
                "badge": "认准浅紫白官网短网址",
                "headline": "https://ailgns.dev/",
                "caption": "点评论区置顶进官网，六链比价闪兑 + 美股一站搞定！",
                "speech": "官网短网址 ailgns 点 dev 放评论区置顶了，转发给经常换币买美股的兄弟伙！",
            },
        ],
    },
]
