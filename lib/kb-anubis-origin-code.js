// ⛓️ LGNS（Origin 生态）与 Anubis 公链（Chain ID 6714）官方文档与链上实测知识库（2026-12-23 同步）
// 来源：Origin 官网 https://origindefi.io/ 、Anubis 公链官网 https://anubischain.ai/ 、Anubis 开发者文档 https://docs.anubispace.org/ 、
// Anubis 技术文档 GitBook https://anubis-network.gitbook.io/anubis-network 、Anubis 官方 RPC（https://rpc.anubispace.org）与 Polygon RPC 实测核验。
// 严格只收录已核验公开事实，已剔除文档历史模板误植（如 2020 年上线 / PancakeSwap / TVL 200 亿美元 / 误写链 ID 56 等），绝不含任何本站后台隐私。

export const ANUBIS_ORIGIN_CONTRACTS = `【LGNS（Origin 生态）与 Anubis 公链（Chain ID 6714）官方地址与防假币核对总表（官方站点 + 链上 RPC 实测核验）】
一、核心官方入口（谨防仿冒钓鱼站）：
- Origin / LGNS 官网（Polygon 主协议）：https://origindefi.io/
- Anubis 公链官网（Chain ID 6714）：https://anubischain.ai/
- Anubis 区块浏览器：AnubisScan / Blockscout 浏览器（https://anubisscan.io/）；中文用户查余额、交易流水与授权检查，优先推荐使用本站自带中文账本（打开 https://ailgns.dev → 左上角 ☰ 更多 → 官方助手 → 📒 账本）
- Anubis 开发者文档：https://docs.anubispace.org/ （技术白皮书 GitBook：https://anubis-network.gitbook.io/anubis-network ）
- Awake 生态 Anubis 站：https://anubis.origindefi.io/ ｜ AWAKE HELIX 协议站：https://awakehelix.io/
- Anubis 链主要 DEX：RocketSwap（https://rocketswap.org/ ）｜官方跨链桥：Anubis Bridge（https://app.anubisbridge.com ）｜秒到跨链桥：Gale Bridge（https://galebridge.net ）
- Anubis 官方社媒（来自 anubischain.ai）：X https://x.com/ANUBISCHAIN_ ｜Telegram https://t.me/AnubisGlobal ｜YouTube https://www.youtube.com/@AnubisGlobal ｜Medium https://medium.com/@AnubisGlobal

二、Anubis 公链网络与 Gas 参数（官方 RPC 实测）：
- 主网 Chain ID：6714（十六进制 0x1a3a；注意旧模板资料误写 56 是 BSC 链 ID，添加 Anubis 主网务必确认 6714）
- 公共 RPC（默认优先官方节点）：https://rpc.anubispace.org （另有官方节点 rpc4 / rpc2 / rpc3 / rpc1.anubispace.org）；本站自建节点 https://rpc.ailgns.dev 仅作备用兜底
- 原生 Gas 代币：gasDAI（18 位小数，钱包自定义网络符号通常填 DAI 或显示为 gasDAI；链上发交易须钱包留有少量原生 gasDAI，与下方 ERC-20 DAI 合约不同）
- 开发者测试网（普通用户无需添加）：Anubis Testnet，Chain ID 202601（0x31769），RPC https://cheras-rpc.anubispace.org/rpc

三、LGNS 及核心生态代币防假币核对表（2026-12-23 官方 RPC 实测）：
- Anubis 链（6714）官方 LGNS 合约：0x4D1D808a081FdAc440703b3765FC61f8028C06B8（链上名称 Longinus，符号 LGNS，精度 9 位小数，主要 DEX 为 RocketSwap）
- Polygon 原链（137）官方 LGNS 合约：0xeB51D9A39AD5EEF215dC0Bf39a8821ff804A0F01（链上名称 Longinus，符号 LGNS，精度 9 位小数）
- 防混淆特别提醒（Anubis 官方桥映射版 Bridged LGNS）：0x5EC79c27323943B420F91D501ac9F627B84A36D9（链上名称 Bridged LGNS，精度 9 位）仅用于官方跨链桥映射，并非日常交易和 Awake / Origin 生态通用的原生 LGNS（0x4D1D…06B8），请勿混用
- 其余核心官方代币参考（Anubis 链 6714）：
  • AiLGNS：0x256EdB652db43E721EC6A12B6b51b6967D3bb8cB（18 位小数）
  • ERC-20 DAI：0x83fd06F0846d9D90B3016bF670Efe2E0B11cDe14（18 位小数）
  • gLGNS：0xf140a92C156e76F5A1d3D6f96284b250330F8F4c（18 位小数）
  • sLGNS：0x2243aE29F73137d678197b61B0621AE942845B8C（9 位小数）
  • Bridged USDT：0xDfb6a28BC6DC51fed17c27C880F2c66cDd040A3e（6 位小数）
  • 隐私稳定币 A：0xA921267c56B3a57696d6Fd7949c9FaD0A8E0c177（18 位小数）
- 防假币与资金安全铁律：添加代币前务必逐字核对 42 位合约地址与 9 位 / 18 位精度，不要单看同名 LGNS 图标；切勿直接向任何代币合约地址转币；想低成本买卖 LGNS / AiLGNS / gLGNS 避开外部 DEX 高卖税，推荐走本站 https://ailgns.dev 的 OTC 担保交易（0 挂单费、1% 吃单费）。`;

export const ANUBIS_ORIGIN_CHUNKS = [
  {
    title: "【Anubis 公链官网 anubischain.ai 定位、选择性隐私愿景与官方生态全景】",
    text: "【Anubis 公链官网 anubischain.ai 定位、选择性隐私愿景与官方生态全景】\n1. 核心定位：AnubisChain（官网 https://anubischain.ai/ ，Chain ID 6714）是面向下一代 Web3 的隐私方向 EVM 兼容 Layer 1 公链，结合低 Gas 体验、完整以太坊虚拟机兼容性与 Anubis Labs 生态孵化体系。\n2. 选择性隐私（Selective Privacy）技术愿景（来自技术文档 https://anubis-network.gitbook.io/anubis-network ）：文档提出将隐私作为可编程属性、划分 L0（完全公开标准 EVM 交易）至 L3（完全隐私）的架构设计目标，并规划通过零知识证明与分层 View Key 查看密钥兼顾 DeFi 可组合性与合规审计。实操提醒：当前 Anubis 主网上的日常普通转账与合约交互属于公开 EVM 交易，地址、余额与交易流水在 AnubisScan（https://anubisscan.io/ ）及本站中文账本（https://ailgns.dev ）中均公开透明可查，请勿误以为普通主网转账默认匿名。\n3. 官网登记生态版图：基础设施与浏览器包含 Blockscout（AnubisScan）、LayerZero、The Graph、Codex；跨链桥包含 Anubis Bridge、Gale Bridge、Stargate、LayerZero、Bridgers；数据分析包含 DefiLlama、CoinGecko、CoinMarketCap、DEXTools、Dune、Allium；主流兼容钱包包含 AC Wallet（AstraCore Wallet）、OKX Wallet、Bitget Wallet、TokenPocket、MetaMask、Trust Wallet、Rabby、Zerion；主要交易场所包含 RocketSwap（Anubis 原生主 DEX）、QuickSwap、Morpho 等。",
  },
  {
    title: "【Anubis 开发者文档核心：钱包配网、JSON-RPC 与 EVM 工具链】",
    text: "【Anubis 开发者文档核心：钱包配网、JSON-RPC 与 EVM 工具链】\n1. 钱包手动添加 Anubis 主网（来自 https://docs.anubispace.org/anubis-chain/developers/wallet-configuration/ 与官方 RPC 实测）：网络名称填 Anubis Mainnet，RPC URL 填 https://rpc.anubispace.org （优先官方节点；另有 rpc4 / rpc2 / rpc3 / rpc1.anubispace.org，本站 https://rpc.ailgns.dev 仅作备用兜底），Chain ID 填 6714，货币符号填 DAI（原生 Gas 为 gasDAI），区块浏览器填 https://anubisscan.io/ （中文查账推荐用本站 https://ailgns.dev 的中文账本）。打开 https://ailgns.dev 连接钱包通常也会自动弹出添加并切换 Anubis 网络。\n2. EVM 与开发工具兼容（来自 docs.anubispace.org 与链上实测）：支持标准 Solidity 合约无缝部署，兼容 MetaMask、OKX、TokenPocket、Bitget、Trust Wallet、AC Wallet 等以太坊钱包以及 Hardhat、Foundry、Remix、ethers.js、web3.js、viem 与标准以太坊 JSON-RPC；开发者测试网为 Anubis Testnet（Chain ID 202601，RPC https://cheras-rpc.anubispace.org/rpc ），普通用户使用主网 6714 即可。\n3. 文档避坑校验：docs.anubispace.org 部分历史介绍、质押、验证者与概览页套用了其他公链（BSC）文档模板（例如写 2020 年上线、PancakeSwap/Venus、TVL 超 200 亿美元、BEP 提案、45 验证者/委托 DAI 质押或 FAQ 个别处漏改写着 Chain ID 56），均与 Anubis 主网实际不符，回答客户时绝不引用这些模板残留内容，一律以主网 Chain ID 6714、RPC https://rpc.anubispace.org 、原生 Gas gasDAI 与链上实测为准。",
  },
  {
    title: "【Anubis 主网运行特征与生态安全防钓鱼提醒】",
    text: "【Anubis 主网运行特征与生态安全防钓鱼提醒】\n1. 主网实测特征：Anubis 主网（Chain ID 6714 / 0x1a3a）采用 EVM 兼容架构，区块浏览器实测平均出块约 1 秒级，Gas 费用低廉，链上发交易统一使用原生 gasDAI（钱包符号 DAI）支付手续费。\n2. 官方入口与防钓鱼红线：切勿在陌生搜索链接或私聊发来的页面连接钱包、签名授权或参与所谓「验证者质押 / 同步钱包 / 领空投」，谨防钓鱼盗币；参与 Origin / Awake / AWAKE HELIX 生态请只认官方地址（https://origindefi.io/ 、https://anubis.origindefi.io/ 、https://awakehelix.io/ 、https://anubischain.ai/ ）与本站 https://ailgns.dev 。\n3. 授权体检：如怀疑钱包误点陌生网站或授权了不明合约，可立刻打开本站中文账本（https://ailgns.dev → 左上角 ☰ 更多 → 官方助手 → 📒 账本 → 点顶部「🔑 授权检查」）免费扫描并一键取消风险授权。",
  },
  {
    title: "【LGNS 双链防假币核验方法与钱包未显示代币 / 转错链排查】",
    text: "【LGNS 双链防假币核验方法与钱包未显示代币 / 转错链排查】\n1. LGNS 防假币三步核对：因为链上任何人都能发同名「LGNS」假币，买币或添加代币前必须核对三要素——① 网络 Chain ID：Anubis 主网是 6714，Polygon 主网是 137；② 完整 42 位合约地址：Anubis 链官方 LGNS 为 0x4D1D808a081FdAc440703b3765FC61f8028C06B8（链上名称 Longinus，主要 DEX 为 RocketSwap https://rocketswap.org/ ），Polygon 原链官方 LGNS 为 0xeB51D9A39AD5EEF215dC0Bf39a8821ff804A0F01（链上名称 Longinus）；③ 小数精度：两条链 LGNS 精度均为 9 位（不是常见的 18 位）。另外注意 Anubis 链官方桥映射币 Bridged LGNS（0x5EC79c27323943B420F91D501ac9F627B84A36D9）仅用于跨链桥映射，勿与原生 LGNS 混淆；绝不要直接往任何代币合约地址转账。\n2. 转账或空投后钱包看不到代币排查（结合 docs.anubispace.org FAQ 与中文账本）：第一步打开本站中文账本（https://ailgns.dev → ☰ 更多 → 📒 账本）或 AnubisScan（https://anubisscan.io/ ）输入钱包地址/交易哈希，确认交易已成功上链；第二步确认钱包顶部网络已切换到 Anubis Mainnet（6714）；第三步在钱包里点「导入/添加自定义代币」，粘贴上方官方 42 位合约地址并确认 9 位/18 位精度；第四步若为跨链资产，核查跨链桥状态是否已确认或需前往官方桥「领取」栏手动领取。\n3. 转错链排查：若转到本人掌控私钥/助记词的 EVM 钱包地址但选错链，资产仍在原链对应地址上，切回对应公链并手动导入合约即可看到；若误转入中心化交易所或托管地址，需携带交易哈希、收发地址、网络和币种联系对方平台核查。",
  },
  {
    title: "【Origin / LGNS（origindefi.io）与 Anubis 双链架构演进及交易避税指南】",
    text: "【Origin / LGNS（origindefi.io）与 Anubis 双链架构演进及交易避税指南】\n1. Origin / LGNS 官网与双链架构：Origin / LGNS 官网为 https://origindefi.io/ （部署在 Polygon Chain ID 137，原链 LGNS 合约 0xeB51D9A39AD5EEF215dC0Bf39a8821ff804A0F01，质押代币 sLGNS 合约 0x99a57E6C8558BC6689f894e068733ADf83C19725）。2026 年 3–5 月 Origin 生态正式扩展至 Polygon × Anubis 双链架构，Anubis 链（6714）上线 Awake 生态应用（https://anubis.origindefi.io/ ，原生 LGNS 合约 0x4D1D808a081FdAc440703b3765FC61f8028C06B8）与 AWAKE HELIX 协议（https://awakehelix.io/ ，核心代币 AiLGNS 合约 0x256EdB652db43E721EC6A12B6b51b6967D3bb8cB）。\n2. 交易避高卖税指引：LGNS 在外部 DEX（如 RocketSwap 等）卖出带有较高合约卖税；需要买卖 Anubis LGNS、Polygon LGNS、AiLGNS 或 gLGNS 时，推荐优先在本站 https://ailgns.dev 的 OTC 担保交易市场挂单或扫单（纯合约托管、0 挂单费、仅 1% 吃单费、避开外部 DEX 高卖税）。\n3. 查账与跨链一站式入口：中文查账、授权体检与跨链可直接在 https://ailgns.dev 完成（顶部「跨链桥」支持官方桥 0 平台费通道与 GaleBridge 秒到通道，左上角「☰ 更多 → 官方助手 → 📒 账本」提供全中文账本与一键取消风险授权）。",
  },
  {
    title: "【Anubis 基金会官方防骗声明：驳斥 ODIN DOG（奥丁狗 / ODG）不实孵化与合作传言（2026-12-24）】",
    text: "【Anubis 基金会官方防骗声明：驳斥 ODIN DOG（奥丁狗 / ODG）不实孵化与合作传言（2026-12-24）】\n1. 官方声明出处：2026 年 12 月 24 日，Anubis 基金会（Anubis Foundation）通过官方 X 账号 @Anubis_Labs（https://x.com/Anubis_Labs/status/2136083765193781656 ）发布正式防骗声明，驳斥部分社群流传的「Anubis 基金会孵化 ODIN DOG（奥丁狗 / ODG）并与该专案建立战略合作伙伴关系」等不实说法。\n2. 核心辟谣内容：Anubis 基金会、其核心团队以及其生态系内的任何专案，均未孵化、投资或协助营运 ODIN DOG（奥丁狗 / ODG），任何一方均未以任何形式与该专案合作，也未背书支持该专案。\n3. 资产安全提醒：请所有社群成员保持警觉，留意冒用 Anubis 名义的推广活动并保护自身资产，一切信息请仅以 Anubis 官方公告为准；若不慎在陌生或冒名项目页面做过钱包授权，可立即前往本站中文账本（https://ailgns.dev → ☰ 更多 → 官方助手 → 📒 账本 → 🔑 授权检查）免费核查并撤销风险授权。",
  },
  {
    title: "【Anubis 链官方安全公告：第三方 Butter Network Router V3 合约漏洞风险提示（2026-12-25）】",
    text: "【Anubis 链官方安全公告：第三方 Butter Network Router V3 合约漏洞风险提示（2026-12-25）】\n1. 官方公告出处：2026 年 12 月 25 日，Anubis Chain 官方 X 账号 @AnubisLayer1（https://x.com/AnubisLayer1/status/2136319433107034390 ）发布安全公告，针对第三方跨链协议 Butter Network 旧版路由合约（Router V3）被攻击者利用的漏洞发出风险预警。\n2. 影响范围与定性：攻击者利用用户此前授予该旧版路由合约的代币授权转移资产（用户无需签署新交易即可受损），已知受影响网络包括 Ethereum、BSC、Arbitrum、Base、Optimism、Polygon 等 EVM 链；官方明确说明本次事件源自第三方协议合约，与 Anubis Chain 主网本身无关。\n3. 官方安全建议：\n• 曾使用过 Butter Network 或通过钱包/聚合器做过跨链兑换的用户，请立即核查并撤销相关合约授权；\n• 仅通过钱包内置授权管理、官方区块浏览器或本站免费 7 链授权安全中心（https://ailgns.dev/#/revoke ）撤销授权，切勿点击评论区、私信或不明来源链接，警惕仿冒「撤销授权」服务的钓鱼网站；平时避免授予无限授权并定期清理闲置授权；\n• Anubis Chain 团队绝不会以任何形式索要私钥或助记词，也不会要求用户签署交易或点击撤销链接，一切信息请以官方渠道为准。",
  },
  {
    title: "【Anubis 链 2026-12-25 官方生态里程碑与 2027 年后量子升级路线图（Crypto Agility）】",
    text: "【Anubis 链 2026-12-25 官方生态里程碑与 2027 年后量子升级路线图（Crypto Agility）】\n1. 主网阶段性数据（@AnubisLayer1，2026-12-25，https://x.com/AnubisLayer1/status/2136356269011435597 ）：自 2026 年 4 月主网上线以来，Anubis Chain 累计交易笔数已突破 2.8 亿笔（280M+）、账户数突破 200 万（2M+）、智能合约数突破 20 万（200,000+），并通过 LayerZero 与 Stargate 持续拓展跨链互通，同时将代币化美股（tokenized stocks）引入生态。\n2. 2027 年后量子密码升级路线图（@AnubisLayer1，2026-12-25，https://x.com/AnubisLayer1/status/2136250578111983840 ）：作为 2027 年后量子升级路线图的一部分，Anubis Chain 计划通过多算法回退机制实现「密码敏捷性（Crypto Agility）」，支持钱包兼容多种抗量子签名算法，允许用户预先注册多个抗量子恢复密钥，并在某一种算法不再安全时平滑迁移至更安全的替代算法，降低对单一密码机制的依赖。",
  },
];
