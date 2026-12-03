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
            "🚀 新人社区官方注册邀请链接：https://awakehelix.io/#/community?ref=0x5505d382bf5D705c5D3Ec0cBFc17a3DDe394B322\n"
            "🎁 官网左上角「更多 → 交易 → 免费空投」还能领 LGNS！\n\n"
            "#AiLGNS #LGNS #Web3 #DeFi #OTC #跨链桥 #区块链教程 #Shorts"
        ),
        "yt_tags": ["AiLGNS", "LGNS", "OTC", "跨链桥", "一键涡轮", "Web3工具", "DeFi", "Anubis", "Shorts"],
        "yt_comment": "👇 官网直达入口（零手续费 OTC / 零费跨链桥 / 一键涡轮）：\nhttps://ailgns.dev/?from=yt_zh\n🚀 AWAKE HELIX / Origin LGNS 社区官方邀请注册：\nhttps://awakehelix.io/#/community?ref=0x5505d382bf5D705c5D3Ec0cBFc17a3DDe394B322\n\n不碰私钥、直调官方合约，手机钱包浏览器直接打开就能用！",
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
            "🚀 社区官方邀请注册：https://awakehelix.io/#/community?ref=0x5505d382bf5D705c5D3Ec0cBFc17a3DDe394B322\n"
            "#斗地主 #不洗牌斗地主 #川普语音 #开心农场 #Web3游戏 #AiLGNS #Shorts"
        ),
        "yt_tags": ["不洗牌斗地主", "斗地主", "四川话", "开心农场", "Web3小游戏", "AiLGNS", "免费体验", "Shorts"],
        "yt_comment": "🃏 免钱包免费体验川普不洗牌斗地主 & 开心农场：\nhttps://ailgns.dev/?from=yt_zh\n🚀 新人社区官方邀请注册：\nhttps://awakehelix.io/#/community?ref=0x5505d382bf5D705c5D3Ec0cBFc17a3DDe394B322\n\n点左上角「更多 → 娱乐」直接开打，完全免费先爽一把！",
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
            "🚀 社区官方邀请注册：https://awakehelix.io/#/community?ref=0x5505d382bf5D705c5D3Ec0cBFc17a3DDe394B322\n"
            "#空投 #Airdrop #LGNS #AiLGNS #DeBox #Web3福利 #Shorts"
        ),
        "yt_tags": ["免费空投", "Airdrop", "LGNS", "AiLGNS", "DeBox", "Web3福利", "0撸", "Shorts"],
        "yt_comment": "🎁 免费领 LGNS 活动直达入口：\nhttps://ailgns.dev/?from=yt_zh\n🚀 社区官方邀请注册：\nhttps://awakehelix.io/#/community?ref=0x5505d382bf5D705c5D3Ec0cBFc17a3DDe394B322\n\n打开官网点左上角「更多 → 交易 → 免费空投」，热钱包余额全网透明链上可查！",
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
]
