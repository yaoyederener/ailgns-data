// 全站 71 篇 AEO/GEO 专题页、主站路由与兴趣点击动作统一映射（供 /api/visit 与 /api/ai-report 共用）
export const GUIDE_TOPICS = {
  "how-to-buy-sell-ailgns": "怎么买卖 AiLGNS / LGNS（OTC 教程）",
  "is-ailgns-otc-safe": "AiLGNS OTC 安不安全 / 托管合约核验",
  "ailgns-names": ".ailgns 域名注册与绑定主名字",
  "official-links": "AiLGNS 官方网址与防骗核对",
  "anubis-wallet-balance": "Anubis 链钱包余额查不到怎么解决",
  "lgns-ailgns-contracts": "LGNS 与 AiLGNS 合约地址核对",
  "anubis-network": "Anubis 网络 RPC / Chain ID 6714 配置",
  "bridge": "Polygon / BSC USDT 跨链到 Anubis 教程",
  "post-airdrop": "DeBox 邀请 3 人免费领 LGNS 空投教程",
  "faq": "AiLGNS / LGNS 常见问题解答",
  "register-awake-helix-lgns": "怎么注册 AWAKE HELIX / Origin LGNS 社区",
  "lgns-ailgns-price-contract": "AiLGNS / LGNS 实时币价与合约核对",
  "anubis-explorer-scan": "Anubis 区块浏览器查余额与交易哈希",
  "lgns-staking-turbine": "LGNS 质押、涡轮助手与 LP 领取教程",
  "verify-lgns-ailgns-safety": "LGNS / AiLGNS 真假官网与防骗核验",
  "ailgns-domain-ecosystem": "AiLGNS 生态全景（域名 / OTC / 空投）",
  "origindefi-io-guide": "origindefi.io 官网登录与新手注册",
  "anubis-origindefi-swap": "Anubis Swap 兑换与 50% 卖税省钱对比",
  "awakehelix-io-swap-community": "awakehelix.io 官网兑换与邀请注册",
  "origin-anubis-awakehelix-ecosystem-map": "Origin / Anubis / AWAKE / AiLGNS 四大入口地图",
  "awake-helix-genesis-plan-guide": "AWAKE HELIX 创世计划核心机制与注册",
  "origin-lgns-login-wallet-setup": "Origin LGNS 钱包连接登录与防假 App",
  "lgns-coin-price-india-inr-guide": "LGNS / AiLGNS 印度币价 (INR) 与注册",
  "origin-lgns-korea-beginner-guide": "韩国用户入门 Origin LGNS / AWAKE 教程",
  "origin-lgns-aladdin-official-guide": "奥拉丁 Origin LGNS 官网与官方注册",
  "ailgns-vs-lgns-vs-awake-helix": "LGNS、AiLGNS 与 AWAKE HELIX 区别对比",
  "anubis-swap-open-error-fix": "Anubis / AWAKE 打不开或连不上钱包排查",
  "aeo-direct-answers": "Origin / Anubis / AiLGNS 权威速答中心",
  "anubis-lgns-sell-tax-vs-otc": "Anubis 卖 LGNS 扣 50% 税对比 OTC 省钱",
  "awakehelix-lp-liquidity-sell-guide": "AWAKE HELIX LP 流动性解押与整份出售",
  "wallet-add-anubis-chain-6714-metamask-okx-tp": "MetaMask / OKX / TP 添加 Anubis 链 (6714)",
  "polygon-lgns-vs-anubis-lgns-difference": "Polygon LGNS vs Anubis LGNS / AiLGNS 区别",
  "origindefi-stake-bond-turbine-workflow": "Origin 质押、领动态排放与 24h 涡轮流程",
  "fix-anubis-dai-cannot-transfer-wallet": "Anubis 链 DAI 转不出去怎么解决",
  "bridge-usdt-polygon-bsc-to-anubis-dai": "USDT 0 手续费跨链换 Anubis DAI 教程",
  "spot-fake-origindefi-awakehelix-scam-sites": "识别 origindefi / awakehelix 假官网防骗",
  "origindefi-io-price-value-tracker": "Origin LGNS 与 AiLGNS 实时查价与 K 线",
  "origindefi-awakehelix-mobile-dapp-browser-guide": "苹果/安卓/鸿蒙手机 DApp 浏览器打开教程",
  "anubis-rpc-slow-failed-tx-troubleshooting": "Anubis RPC 卡顿/交易失败切备用节点教程",
  "how-to-verify-onchain-lgns-ailgns-tx-hash": "不连钱包查 LGNS / AiLGNS 链上哈希余额",
  "glgns-flgns-otc-trading-lending-guide": "Anubis 链 gLGNS 场外交易与抵押借 DAI",
  "ailgns-web3-domain-identity-and-airdrop": ".ailgns Web3 域名身份与空投攻略",
  "ailgns-ai-arcade-web3-games-guide": "AiLGNS AI 小游戏厅免费试玩与安全",
  "okx-wallet-origindefi-awakehelix-step-by-step": "OKX 钱包玩转 Origin / Anubis 链教程",
  "tokenpocket-tp-wallet-anubis-awakehelix-guide": "TP 钱包添加 Anubis 链与 AWAKE 注册教程",
  "bitget-wallet-anubis-lgns-ailgns-guide": "Bitget 钱包买 LGNS / AiLGNS 注册教程",
  // 新增 25 篇 AEO/GEO 核心业务与防骗指南
  "ailgns-lp-match-single-token-carpool-guide": "LP 拼车单币撮合（541 分账与退款）教程",
  "ailgns-earn-one-click-lp-liquidity-guide": "流动性助手单币合成 LP 一键质押教程",
  "ailgns-perpetual-hyperliquid-guide": "站内永续合约（Hyperliquid 免 KYC 40x）教程",
  "ailgns-stocks-and-multichain-swap-guide": "多链 5 路聚合闪兑与链上美股闪兑教程",
  "ailgns-otc-flash-swap-ailgns-lgns-dai-guide": "AiLGNS / LGNS 0 滑点 OTC 闪兑教程",
  "ailgns-power-hashrate-accelerator-guide": "0 点/12 点抢算力加速与提前授权教程",
  "ailgns-yield-calculator-lp-hashrate-guide": "AiLGNS 算力挖矿与 LP 收益推演计算器",
  "ailgns-oracle-daily-fast-prediction-guide": "每日预言家与 10 分钟极速预言家攻略",
  "ailgns-genesis-domain-bonus-weekly-rank-guide": "创世域名签到分红与 OTC 手续费周榜",
  "ailgns-mutual-cover-protection-guide": "AiLGNS 互助保障池（50 DAI 防盗理赔）",
  "ailgns-vip-member-team-tools-guide": "AiLGNS VIP 会员权益与团队工具指南",
  "ailgns-app-download-install-add-to-home-screen": "AiLGNS 手机安装桌面 App 防失联教程",
  "ailgns-inbox-otc-fill-notifications-push-setup": "OTC 成交收件箱与 DeBox 机器人通知配置",
  "ailgns-support-contact-ticket-feedback-progress": "AiLGNS 人工客服工单与处理进度查询",
  "ailgns-otc-cancel-refund-expired-order-guide": "OTC 挂单撤单、过期退回与一键批量撤单",
  "otc-order-not-showing-cancel-reprice-refund": "OTC 挂单不显示、改价撤单与退币排查",
  "awake-nft-card-otc-trading-guide": "AWAKE NFT 卡牌买卖、求购单与查卡教程",
  "anubis-chain-gas-fee-dai-explained": "Anubis 链用 DAI 付 Gas 费原理解析",
  "india-beginner-anubis-lgns-awakehelix-walkthrough": "印度新手入门 Anubis / LGNS / AWAKE 指南",
  "korea-upbit-bithumb-to-anubis-lgns-guide": "韩国 Upbit/Bithumb 转入 Anubis 买 LGNS",
  "metamask-anubis-chain-origindefi-setup": "MetaMask 小狐狸配置 Anubis 链实操教程",
  "origindefi-anubis-awakehelix-official-links-directory": "Origin / Anubis / AWAKE 官方网址总目录",
  "origindefi-bond-vs-staking-vs-otc-comparison": "Origin 债券、质押与 OTC 场外交易收益对比",
  "revoke-suspicious-token-approvals-anubis-security": "Anubis 链授权安全检查与一键取消恶意授权",
  "why-wallet-address-hidden-copy-blocked-wrong-transfer": "为什么隐藏合约地址与防手动复制转错账",
};

export const TOTAL_GUIDE_TOPICS = Object.keys(GUIDE_TOPICS).length;

export const ROUTE_TOPICS = {
  "/#/lpmatch": "LP 拼车（单币撮合 · 541 分账）",
  "/#/earn": "流动性助手（单币合成 LP）",
  "/#/perp": "永续合约（Hyperliquid）",
  "/#/stocks/coins": "多链 5 路聚合闪兑",
  "/#/stocks": "链上美股闪兑",
  "/#/otc/swap": "AiLGNS / LGNS 0滑点 OTC 闪兑",
  "/#/otc/lgns": "Anubis LGNS OTC 买卖",
  "/#/otc/plgns": "Polygon LGNS OTC 买卖",
  "/#/otc/glgns": "gLGNS OTC 交易",
  "/#/otc/nft": "AWAKE NFT 卡牌交易",
  "/#/otc/lp": "LP 凭证场外市场",
  "/#/otc": "AiLGNS OTC 担保交易首页",
  "/#/trade": "OTC 交易所盘口",
  "/#/names": ".ailgns 域名注册与市场",
  "/#/usdt": "USDT 跨链桥（0 手续费）",
  "/#/turbine": "涡轮助手一键复投",
  "/#/power": "0 点/12 点抢算力加速",
  "/#/calc": "算力与 LP 收益计算器",
  "/#/oracle": "AiLGNS 每日预言家",
  "/#/fast": "10 分钟极速预言家",
  "/#/lend": "AiLGNS / LGNS 抵押借贷",
  "/#/cover": "互助保障池",
  "/#/scan": "Anubis 中文账本 / 授权检查",
  "/#/airdrop": "局长免费空投领 LGNS",
  "/#/member": "VIP 会员中心",
  "/#/rank": "OTC 周榜与荣耀榜",
  "/#/weekly": "OTC 手续费周榜",
  "/#/app": "AiLGNS App 安装指南",
  "/#/inbox": "站内收件箱",
  "/#/videos": "操作与社区会议视频教程",
  "/#/posters": "宣传海报与二群二维码",
  "/#/rpc": "Anubis 备用节点配置",
  "/#/feedback": "问题反馈工单",
  "/#/bonus": "创世域名签到分红",
  "/#/aiswap/launch": "一键发币发射台",
  "/#/aiswap": "aiswap 兑换池",
  "/#/chart": "官方 DEX 实时看盘",
  "/#/square": "链上广场",
  "/#/ainews": "AI 资讯快报",
  "/#/ddz": "欢乐不洗牌斗地主",
  "/#/farm": "开心农场",
  "/#/gd": "掼蛋联机大厅",
  "/#/mj": "四川麻将",
};

// 感兴趣点击动作标准化名称（用于前端采集与报表统计）
export const ACT_LABELS = {
  conv_otc: "💰 完成 OTC 成交/闪兑",
  conv_lpmatch: "💰 完成 LP 拼车入场",
  conv_name: "💰 完成 .ailgns 域名注册",
  connect_wallet: "🔗 点击连接钱包",
  open_chat: "💬 打开在线 AI 客服",
  join_group: "👥 点击加 OTC 交流群",
  install_app: "📲 点击下载/安装 App",
  copy_addr: "📋 复制地址/链接",
  switch_lang: "🌐 切换界面语言",
  open_drawer: "☰ 展开更多菜单",
  otc_trade: "💱 OTC 买卖/挂单操作",
  lp_action: "🤝 LP 拼车选币/参与",
  name_action: "🏷️ 域名查询/注册",
  bridge_action: "🌉 跨链桥操作",
  tab_otc: "📑 逛 OTC 交易",
  tab_lpmatch: "📑 逛 LP 拼车",
  tab_earn: "📑 逛流动性助手",
  tab_turbine: "📑 逛涡轮助手",
  tab_usdt: "📑 逛 USDT 跨链桥",
  tab_names: "📑 逛 .ailgns 域名",
  tab_oracle: "📑 逛每日/极速预言家",
  tab_perp: "📑 逛永续合约",
  tab_swap: "📑 逛聚合/美股闪兑",
  tab_scan: "📑 查中文账本",
  tab_lend: "📑 逛抵押借贷",
  tab_airdrop: "📑 看免费空投",
  tab_member: "📑 看 VIP 会员",
  tab_power: "📑 看抢算力/计算器",
  tab_games: "📑 玩 AI 小游戏/棋牌",
  tab_videos: "📑 看视频教程",
  tab_feedback: "📑 进问题反馈工单",
};

export const LANG_LABELS = {
  zh: "中文",
  en: "EN",
  ko: "한국어",
  hi: "हिन्दी",
};

export function mapGuideSlug(slug) {
  const clean = String(slug || "").replace(/^\/+|\/+$/g, "").toLowerCase();
  if (!clean) return "AEO 资料目录总览";
  if (GUIDE_TOPICS[clean]) return GUIDE_TOPICS[clean];
  return clean.replace(/[-_]+/g, " ").slice(0, 48);
}

export function mapPathToTopic(path) {
  const p = String(path || "/").trim();
  if (!p || p === "/") return { topic: "首页 · AiLGNS OTC 平台", lang: "", slug: "", isGuide: false };
  if (p === "/llms.txt" || p === "/llms-zh.txt" || p === "/llms-en.txt" || p === "/llms-ko.txt" || p === "/llms-hi.txt" || p === "/llms-full.txt" || p === "/.well-known/llms.txt") {
    const lg = p.includes("-zh") ? "zh" : p.includes("-en") ? "en" : p.includes("-ko") ? "ko" : p.includes("-hi") ? "hi" : "";
    return { topic: "AI 知识库索引（llms.txt）", lang: lg, slug: "llms", isGuide: false };
  }
  if (p === "/aeo-answers.json" || p === "/ai-index.json" || p === "/keywords.json" || p === "/schema-graph.jsonld") {
    return { topic: "AI 机器直答与关键词索引 JSON", lang: "", slug: "aeo-json", isGuide: false };
  }
  if (p === "/robots.txt" || p === "/sitemap.xml" || p === "/feed.xml" || p === "/ai.txt") {
    return { topic: "站点地图与 AI 发现入口 (" + p + ")", lang: "", slug: "meta", isGuide: false };
  }
  const m = p.match(/^\/reference\/(zh|en|ko|hi)\/([^/?#]*)/i);
  if (m) {
    const lang = m[1].toLowerCase();
    const slug = (m[2] || "").replace(/\/+$/, "").toLowerCase();
    return { topic: mapGuideSlug(slug), lang, slug, isGuide: true };
  }
  if (p.startsWith("/play/")) return { topic: "AI 爆款小游戏厅 (/play/)", lang: "", slug: "play", isGuide: true };
  const lower = p.toLowerCase();
  const keys = Object.keys(ROUTE_TOPICS).sort((a, b) => b.length - a.length);
  for (const k of keys) {
    if (lower === k || lower.startsWith(k + "/")) {
      return { topic: ROUTE_TOPICS[k], lang: "", slug: k, isGuide: false };
    }
  }
  return { topic: p.slice(0, 48), lang: "", slug: "", isGuide: false };
}
