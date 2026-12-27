// 🧪 后台「开发中…」产品总览（内部审核台 #/labs，仅后台口令可见，前台 0 露出）
// 站长 2026-12-08 定：正在开发或刚做完的新产品先放后台「开发中…」，由站长实测审核确认后，再统一放开前台菜单 + AI 客服 + 更新日志 + 四语翻译。
// stage: "ready"（可实测 · 待审核放前台） | "building"（开发中 / 筹备排期） | "internal"（仅站长自用内部工具，不放前台）
export const LABS = {
  updated: "2026-12-26",
  items: [
    // —— 一、内测就绪 · 待你验收放前台 ——
    {
      id: "zodiac-nft-airdrop",
      stage: "ready",
      icon: "🐲",
      name: "创世十二生肖 · 灵曜守护神视频 NFT 空投 & 8.8% 独立交易市场（#/zodiac-preview）",
      tag: "14 支有声视频就绪 · 隐藏内测",
      date: "2026-12-26",
      summary: "面向全站有效创世域名持有者免费空投的十二生肖星座改名卡视频 NFT 工程：按钱包持有创世域名数量 1:1 资格核验 → 随机抽取中国十二生肖星穹琉璃动态卡 → 客户自选星座点亮即刻解锁 1 次创世域名全站更名权（2～3 位短域名按稀有规则另计费）+ 召唤哈利波特风格银蓝守护神 → 配套 8.8% 手续费独立 NFT 交易市场创收。前台 100% 隐藏，仅站长口令可见。",
      done: [
        "视觉与视频资产 100% 完工：定版「星穹琉璃」美学，全套 14 支 10 秒零水印原生立体声生肖音效 MP4（12 生肖全套 + 辰龙/午马守护神）全部上线并通过生产端真机解码校验，单支成本压降 80%",
        "交互与声效体验 100% 完工：定版「A · 帝金玄曜」主风格（同时保留 B 天青瓷境 / C 星轨空间一键对照），默认自动开启生肖原声并兼容手机/电脑首触唤醒与单音轨互斥",
        "核心业务沙盒全链路跑通（#/zodiac-preview + /api/zodiac）：已实现创世域名持仓资格自查、盲盒随机空投抽卡、点亮 12 星座唤醒银蓝守护神、创世域名更名预览（含短域名稀有费校验）以及 8.8% 手续费独立市场挂单/扫货/费率结算闭环"
      ],
      check: "点下方「🐲 打开隐藏预览页」直接验收：① 14 支 10 秒星穹琉璃有声视频与默认原声效果；② 资格查询 → 抽生肖卡 → 点亮星座召唤守护神 → 创世更名；③ 8.8% 手续费独立交易市场挂单与买卖体验。如有微调在下方写备注保存。",
      releasePlan: "你验收拍板后进入二期上链落地：① 部署 Anubis 链 ERC-721 生肖守护神合约（含链上快照空投校验）与 8.8% 独立 NFT 交易市场合约（走 L2 7 核盲审 + 链上模拟测试）；② 打通创世域名全站显示新名称；③ 正式放开前台入口并同步 AI 客服与四语翻译。",
      links: [
        { label: "🐲 打开隐藏预览页（14 支有声视频）", href: "#/zodiac-preview", primary: true },
        { label: "🧭 回总控台", href: "#/admin" },
        { label: "📝 去待办看排期", href: "#/todo" }
      ]
    },
    {
      id: "baxs-usdt-cnh",
      stage: "ready",
      icon: "💴",
      name: "Anubis 币种直转人民币（DAI / AiLGNS / LGNS × BAXS · #/cnh）",
      tag: "实测就绪 · 仅后台可见",
      date: "2026-12-10",
      summary: "无缝整合 Anubis 链 DAI / AiLGNS / LGNS 一键直转大陆个人银行卡（钱包 1 步签名转入 → 后端直连 Anubis RPC 2 秒自动核验到账，免跨链免贴哈希），同时保留外部 TRC20 / ERC20 / Solana USDT 直充 BAXS 通道；DAI 默认损耗 2% 封顶（BAXS 0.3% + 平台 1.7%），AiLGNS / LGNS 含 1% 平台 OTC 费且平台侧合计严格 2% 封顶。",
      done: [
        "隐藏内测页 #/cnh：默认「Anubis 链一键直兑」模式，直接读取钱包内 DAI / AiLGNS / LGNS 余额与链上实时价，点一次即可完成转入并自动核验上链回执；另可切换外部 TRC20/ERC20/SOL USDT 充币模式",
        "后端 /api/cnh + lib/cnh.js：实时读取 Anubis 链上 AiLGNS/DAI 与 LGNS/DAI 主池报价、自动核验 ERC-20 Transfer 实收数量、自动拦截全站防盗/黑客黑名单钱包、内置 HKT 08:00–09:00 休市提醒与前台脱敏",
        "后台履约台 #/cnh/admin：支持随时调整 Anubis 直收钱包（默认已配好主收款钱包可即刻实测）、DAI/代币点差、BAXS 充币地址与汇率，完整展示未脱敏 5 项收款字段并支持一键复制与导出 BAXS 批量 CSV"
      ],
      check: "现在就可以直接点「💴 打开内测下单页」用钱包里的 Anubis DAI / AiLGNS / LGNS 一键测试直转大陆银行卡；也可先去「⚙️ BAXS 配置与履约台」填入 BAXS 的 TRC20 充币地址并调整点差。",
      releasePlan: "你首笔 Anubis 链资产 → BAXS → 大陆银行卡真实到账验收通过后，再决定费率加点、限额及是否放开前台入口并同步客服与四语。",
      links: [
        { label: "💴 打开内测下单页", href: "#/cnh", primary: true },
        { label: "⚙️ BAXS 配置与履约台", href: "#/cnh/admin" }
      ]
    },
    {
      id: "teahouse-jackpot",
      stage: "ready",
      icon: "🎉",
      name: "随机派对（#/party · 双托管全自动奖池）",
      tag: "隐藏内测 · 已配双托管",
      date: "2026-12-12",
      summary: "每日 5 DAI 轻门槛入池、每晚 22:00（北京时间）准时随机必中 1 名幸运玩家、独享奖池 90% 资金全自动兑换发放 AiLGNS 的社区派对。奖池分设「参与者奖池专户」与「社区注入专户」双托管钱包，服务器 24×7 自动扫链入池、自动开奖并自动兑换发奖。",
      done: [
        "隐藏预览页 #/party（兼容 #/teahouse；前台菜单、客服、更新日志均不露出）：展示 90% 折算 AiLGNS 大奖、22:00 实时倒计时、双托管奖池地址与实时链上余额、社区团队长一键直转注资、5 DAI 一键入池与顺序奖券、往期中奖链上公平复算弹窗",
        "后端 /api/teahouse + lib/teahouse.js：支持双托管地址管理、Anubis 链 5 DAI 参与核验防重放、社区注入链上核验防重入、每晚 22:00 自动封榜取未来第 5 个区块哈希 SHA-256 公平抽签、0 人参与 100% 滚存与 10% 滚存次日底池",
        "服务器全自动守护（ailgns-random-party.service）：私钥托管于服务器并同步备份 1Password（AiLGNS 保险库），每 25 秒自动扫链同步社区注入与漏单入池，每晚 22:00 准时触发开奖并自动将 90% 奖金兑换为 AiLGNS 直发中奖钱包"
      ],
      check: "直接把隐藏链接 https://ailgns.dev/#/party 发给社区团队长预览与注资；后台可进入 #/party/admin 随时查看双专户链上余额与公告。",
      releasePlan: "社区团队长验收点头后，再放开前台菜单入口并同步 AI 客服知识库、更新日志与全量四语。",
      links: [
        { label: "🎉 打开随机派对", href: "#/party", primary: true },
        { label: "⚙️ 后台配置与余额", href: "#/party/admin" }
      ]
    },
    {
      id: "fiat-offramp",
      stage: "ready",
      icon: "💳",
      name: "合规出金 & 全球消费卡（# / offramp）",
      tag: "内测待审核",
      date: "2026-12-09",
      summary: "帮全球与中国大陆客户把 AiLGNS / LGNS / DAI 合规变现成人民币日常消费或海外银行卡法币：一期采用「0 牌照双核持牌架构」——大陆/亚洲绑微信支付宝 0 冻卡消费卡（RedotPay / BiyaPay）+ 全球 150+ 国直出银行卡（Transak），外加企业大额结汇（BAXS / KUN / Interlace / Thunes）状态看板，全站非托管零碰法币资金池。",
      done: [
        "前台内测预览页 #/offramp 已完成桌面端 + 手机端适配：第 1 步一键跳 OTC/跨链桥备 USDT，第 2 步三大场景标签（大陆日常消费 / 全球 150 国出银行卡 / 大额结汇）",
        "内嵌 Transak 实时参数直达构造器（可选 Polygon / BSC / Arbitrum / ETH，支持 USDT / USDC 卖出到 USD / CAD / EUR / GBP / AUD / HKD）",
        "后台专属配置页 #/offramp/admin + /api/offramp：可随时填写 RedotPay/BiyaPay 返佣链接、Transak 公开 API Key 与各大额通道进度，实时生效"
      ],
      check: "先点「打开内测预览页」体验三大标签和手机版；再到「渠道链接 & API Key 配置」把合作返佣码/API Key 填上保存。确认后再统一放进前台菜单、AI 客服与四语翻译。",
      releasePlan: "你验收点头后，可放入首页顶部「跨链桥 / 更多」或替换二线入口，并同步四语翻译与 AI 客服知识库。",
      links: [
        { label: "💳 打开内测预览页", href: "#/offramp", primary: true },
        { label: "⚙️ 渠道链接 & API Key 配置", href: "#/offramp/admin" },
        { label: "📝 去待办看商务进展", href: "#/todo" }
      ]
    },

    // —— 二、开发中 / 筹备排期（做完内测版即升入上方待审区） ——
    {
      id: "video-matrix",
      stage: "building",
      icon: "📹",
      name: "多账号三语短视频矩阵（英 / 韩 / 印）",
      tag: "工厂就绪待部署",
      date: "2026-12-02",
      summary: "每场社区会议自动产出 1 条完整版 + 10 条精华切片 × 英/韩/印三语配音与无乱码硬字幕，100 条/天起步并自动衔接 ?from= 渠道归因。",
      check: "云端视频工厂已通过 #116 样片实跑验收，待开独立 8C16G 海外云机并绑定首批矩阵号开跑。",
      links: [
        { label: "📝 去待办看推进步骤", href: "#/todo" }
      ]
    },
    {
      id: "poker-zjh",
      stage: "building",
      icon: "🃏",
      name: "炸金花 & 德州扑克（联机 + 体验桌）",
      tag: "待拍板启动",
      date: "2026-12-02",
      summary: "复用斗地主已跑通的 Anubis 链托管合约 + 免费模拟体验桌架构，扩充两款高频棋牌玩法。",
      check: "等你拍板先做「炸金花」还是「德州扑克」、底注币种与抽成比例，开发完成后先进本页内测。",
      links: [
        { label: "📝 去待办看推进步骤", href: "#/todo" }
      ]
    },
    {
      id: "asset-sniping",
      stage: "building",
      icon: "⚡",
      name: "链上资产代抢（热门额度 / 稀缺资产）",
      tag: "方案设计中",
      date: "2026-12-02",
      summary: "面向每日紧俏销毁名额、低价筹码与稀缺域名的自动化代抢服务，采用隔离方案不碰主钱包私钥。",
      check: "明确首批代抢目标、收费方式与风控边界后出内测版本。",
      links: [
        { label: "📝 去待办看推进步骤", href: "#/todo" }
      ]
    },

    // —— 三、站长内部隐藏工具（仅自用，不放前台） ——
    {
      id: "internal-orders",
      stage: "internal",
      icon: "📋",
      name: "全站订单实时监控",
      tag: "内部工具",
      date: "2026-11-05",
      summary: "一屏查看全站全部 OTC 币种在挂订单、域名挂单与最近成交，钱包地址自动反查显示 .ailgns 域名。",
      links: [
        { label: "📋 打开全站订单", href: "#/orders" }
      ]
    },
    {
      id: "internal-arb",
      stage: "internal",
      icon: "🤖",
      name: "EVM 套利做市商监控",
      tag: "内部工具",
      date: "2026-11-05",
      summary: "查看本站 OTC 与官方 DEX 差价套利钱包链上余额、累计净利与每笔两腿成交记录。",
      links: [
        { label: "🤖 打开套利面板", href: "#/arb" }
      ]
    }
  ]
};
