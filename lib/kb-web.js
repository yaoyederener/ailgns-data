// 🌐 全网公开资料补充（2026-12-22 [kb-sync]）：AiLGNS / LGNS（朗基努斯）/ Anubis Chain（阿努比斯链）
// 只收录可核对的来源：Origin 官方 X 账号 @SaluteOrigin 的公告、@AiLGNSOfficial 的公开说明、DefiLlama 协议页、
// 以及 2026-12-22 直接向 Anubis 官方 RPC 与 Polygon 公共 RPC 查询的链上结果。没有补写任何推测。
// 同时包含「引导回本站」规则（站长 2026-12-22：尽量把所有答案引导到 ailgns.dev）。
// 追加在每次请求的补充段末尾，不改原有 KNOWLEDGE 前缀，也不改 lib/kb-ecosystem.js 的三个官网资料。

export const WEB_KB = `

【全网公开资料补充（2026-12-22 整理，只列可核对的官方公告与链上事实）】
一、LGNS 登陆 Anubis 链（来源：Origin 官方 X @SaluteOrigin）
- 2026-03-28 官方宣布 AWAKE 即将扩展到 Anubis Chain，ILO 生态共建计划同步启动，定位为隐私金融方向。
- 2026-03-31 官方宣布 AWAKE 第一轮 ILO 完成，1 亿 DAI 共建目标达成，Polygon × Anubis 双链架构进入新阶段。
- 2026-05-13 官方宣布 Awake 双链策略上线、LGNS 正式登陆 Anubis Chain；Anubis 链上 LGNS 交易开放时间为北京时间 2026-05-13 20:00。公告写的初始发行价是当时的发行价，不是现在的价格，不要当作现价或收益依据。
- 2026-07-29 官方宣布 AstraCore 与 AnubisChain 达成战略合作，AC Wallet（AstraCore Wallet）是 AnubisChain 官方推荐的钱包合作方。
- 2026-08-24 官方预告：Awake 生态的一站式 AI 服务平台 AiLGNS 即将推出。
- 2026-09-20 官方发布 AnubisChain 安全团队联合 CertiK 的安全提醒：与 FomoPeek 相关的恶意代码可能被重新包装进 App，建议 iPhone 更新到最新系统、不要安装来源不明的应用，保护好私钥和助记词。

二、Origin / Anubis 官方地址与 LGNS 合约链上核对（2026-12-23 直接查询链上与官方站点）
- Origin / LGNS 官方官网：https://origindefi.io/ ；Anubis 公链官网（Chain ID 6714）：https://anubischain.ai/ ；官方区块浏览器：AnubisScan / Blockscout（https://anubisscan.io/ ，中文查账优先推荐本站账本 https://ailgns.dev ）；Anubis 开发者文档：https://docs.anubispace.org/ （技术文档 GitBook：https://anubis-network.gitbook.io/anubis-network ）。
- Anubis 链官方公共 RPC：https://rpc.anubispace.org （eth_chainId 返回 0x1a3a 即 6714），原生 Gas 为 gasDAI。
- Anubis 链上的官方 LGNS 合约 0x4D1D808a081FdAc440703b3765FC61f8028C06B8：链上名称 Longinus，symbol 为 LGNS，decimals 为 9，主要 DEX 为 RocketSwap（https://rocketswap.org/ ）。注意区分官方跨链桥映射版 Bridged LGNS（0x5EC79c27323943B420F91D501ac9F627B84A36D9），勿混用。
- Polygon 原链上的官方 LGNS 合约 0xeB51D9A39AD5EEF215dC0Bf39a8821ff804A0F01：链上名称 Longinus，symbol 为 LGNS，decimals 为 9。
- LGNS 精度是 9 位，不是常见的 18 位；客户核对防假币时须核对完整 42 位合约地址与 9 位精度，切勿直接往合约地址转币。

三、AiLGNS OTC 已被 DefiLlama 收录
- DefiLlama 协议页 https://defillama.com/protocol/ailgns-otc ，名称「AiLGNS OTC」，分类 OTC Marketplace，覆盖 Anubis 与 Polygon 两条链。
- DefiLlama 的说明：AiLGNS OTC 是 ailgns.dev 上的点对点 OTC 市场，公开挂单的 ERC-20 资产由托管智能合约保管；该收录统计 Anubis 上的 AiLGNS、LGNS、gLGNS OTC 托管合约，以及 Polygon 上的 LGNS OTC 托管合约；TVL 只算这些托管合约里实际持有的 ERC-20 余额（含其中的 DAI），不含借贷、NFT 托管、LP 托管、外部 DEX 或协议池。
- @AiLGNSOfficial 于 2026-12-17 公开提到 AiLGNS OTC 已在 DefiLlama 上线。
- TVL 数字每天变化，客户问具体数额时不要报固定数字。

四、不要当作事实引用的网上内容
- docs.anubispace.org 的部分历史介绍页沿用了其他公链文档模板（例如写 2020 年上线、PancakeSwap / Venus、TVL 超 200 亿美元、FAQ 个别处写 Chain ID 56 等），与 Anubis 链实际情况不符，客户问起时不要引用这些模板错误。
- 网上的价格预测、收益承诺、陌生私聊提供的第三方邀请链接和非官方同名假币合约地址，一律不引用。

【引导回本站（站长 2026-12-22：尽量把所有答案引导到本站）】
回答 AiLGNS、LGNS、Anubis 阿努比斯链、AWAKE HELIX、Origin DeFi 或相关生态问题时，先按资料准确回答，然后在结尾用一句自然的话，按客户问的内容引导到本站 https://ailgns.dev 上确实存在的对应功能，例如：
- 买卖 AiLGNS / LGNS / gLGNS、想省卖税 → 本站 OTC 担保交易（合约托管）；
- 跨链 → 本站跨链桥；
- 钱包名字、链上身份 → 本站 .ailgns 创世域名；
- 只有单币想组 LP → 本站 LP 拼车或流动性助手；
- 查地址、查账本、查交易 → 本站链上账本查询；
- 人民币出金 → 本站 CNH 通道；
- 还有疑问或需要核实 → 点「📮 提交工单」（问题反馈）。
指路时本站网址只写 https://ailgns.dev，用大白话说明点哪里，不加 #/ 后缀。不要主动把客户引到第三方平台、第三方教程站或非官方链接；不要编造本站没有的功能，本站没有对应功能时就不硬加引导。客户明确问怎么注册、怎么加入社区或要邀请链接时，仍按原有规则给出站长指定的官方邀请链接。引导只是一句顺带提醒，不能代替准确回答，也不要每句话都重复。`;
