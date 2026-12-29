// 🔬 AWAKE HELIX（https://awakehelix.io/）源码级协议知识库（2026-12-23 从线上生产包 index-DdhFwAN3.js + Anubis 官方 RPC 实测提取）
// 严格只放从公开前端源码与链上公开合约实测核验的事实，不编造任何未验证信息，不含任何本站后台隐私。

export const HELIX_CODE_CONTRACTS = `【AWAKE HELIX（https://awakehelix.io/）官方链上合约与参数总表（Chain ID 6714 · 源码与官方 RPC 实测核验）】
核心代币与交易对：
- AiLGNS 代币：0x256EdB652db43E721EC6A12B6b51b6967D3bb8cB（18 位小数，初始总量约 2.1 亿枚，含可销毁与动态卖税机制）
- DAI：0x83fd06F0846d9D90B3016bF670Efe2E0B11cDe14 | USDT：0xDfb6a28BC6DC51fed17c27C880F2c66cDd040A3e
- LGNS：0x4D1D808a081FdAc440703b3765FC61f8028C06B8（9 位小数）| gLGNS：0xf140a92C156e76F5A1d3D6f96284b250330F8F4c | A：0xA921267c56B3a57696d6Fd7949c9FaD0A8E0c177
- 官方 5 个 Gauge LP 池：AiLGNS/DAI（0x0a1Cce65d995C6C5100e6F5bA3c388Ef34CEcaf0）、AiLGNS/LGNS（0xc5029d6e80D2FDCE321B2b51010E9Ce3b1eDf1a2）、AiLGNS/gLGNS（0xbfAaE809C1803eC4ae73A506309b3036c48D65A8）、AiLGNS/USDT（0x8A36A456E95Cd55eA8cbd79CcC798fd1f716db68）、AiLGNS/A（0x39BA6313F3C59CaC5611b8CF308D084551E9D60F）
核心协议合约：
- EpochClock（协议时钟）：0x6C5352E15A8327C3F44898FE220100Edc2989C58
- EmissionSchedule（排放计划）：0x6AaB661E1a99B20D1Dae581Ab0e1250E6f753a19
- PowerLedger（算力账本）：0x9E68F61E2615cc1D2C4a2D0026bFc1EBFdf68C1b | PowerLedgerLens：0xa69a60b8d97D43031C00F16742Eb6989553796fc
- LgnsBurnGate（LGNS 销毁准入门槛）：0xb975Fd9B03fF440d6a43a52A7F072154CB520a4B
- Community（社区绑定）：0xc9f9a8a2dBf8188AD6610e0239105CAbE67c4993 | CommunityVault：0x3DEea5f638cA0dFb03A0873CF4c0b90BA50E1aA2
- Turbine（涡轮激活）：0xE884A336550a4482Ca6A17A3F93aa30Ed4eD9BaD | DailySettlement：0x2e0D9D461A1B567112A9b824d939FB583853dAA7
- veAiLGNS（锁仓治理）：0x52D7f7745D4Ba3dE6C3A0B503815878aeE7eDf14 | FeeCollector：0x7088e192b9b7f41A07bB3f79378e13454D8a80D5
- GaugeRegistry：0x8B52B9e85f7CE788c2C141Cc2eB98965C705ABB0 | GaugeVoting：0x81a42A20f754dBeCF7aEe69685D844a880deA618
- GaugeLPManager：0x5DDC8a13eaBda89593BEB885aB8b2afda26a3587 | GaugeVault：0xDb752f219a79C8d9D6F6674e5ea295c2C5431d1F | GaugeHealth：0xb8bc3C6b90aaDd9Aff393Ecb4297b7Fd6876f510
- POLVault：0x825d1B92d9cB744c9583999B6F57893E96d9B9c7 | LFEO：0xA4e362201f74A9ea4f227B941026Ce6C9397C196
- HelixRouter（0 税加减池与路由）：0x0527935979d10685B8571Fa02A8DEDbd6f3024E3 | Oracle（TWAP 预言机）：0x732e959fED889626686f9Fbe57233FE32b771963
- ProductionNFT（生产权 NFT）：0x77E6ab1C5557FD456b0656304E0e5c02a6d7DcCA | BurnNFTFactory：0xB39d8759d59592363395E4c66a3d4E4ACc9bc09D
- RiskController：0xB16325F0565A2d83031735a7aC6495B5Bc72E422 | GovernanceIncentiveVault：0x1a5007A65610b1b55c0d78626B0B7FE1c590FEEC | LPAirdropVault：0xf0e9eC153F68bfa2Fc8C76165db2b80579DCB217
- PriceProtectionVault：0x915527dB1AC1444c454346F6076381A0b75c5A2C | SellFeeConverter：0xEFCba560a18210a2c7103a09dDCD24A5FdE5aFDA
- Anubis 长期质押参照合约：360天长期质押 0x88ea98af226Cd4402A3873400308a4D78784eCE6、360天债券质押 0xF190Ab12B73BFE1B626379aF96e8f1859ec91F20、600天长期质押 0x04eD22c6d1D020A9B5e032E93D79ab28293EF72f`;

export const HELIX_CODE_CHUNKS = [
  {
    title: "【AWAKE HELIX 源码核验 · 时钟、Epoch 与双引擎五阶段排放】",
    text: "【AWAKE HELIX 源码核验 · 时钟、Epoch 与双引擎五阶段排放】\n1. 协议时钟（EpochClock）：创世起点 genesisTimestamp = 2026-09-28 00:00:00（北京时间 / UTC+8）；每天 86,400 秒，每 7 天为 1 个 Epoch（周期）；投票截止偏移 voteCloseOffsetSeconds = 590,400 秒（即每个 7 天 Epoch 结束前 4 小时关闭当期 Gauge 投票）。\n2. 社区与 DAO 双引擎排放（EmissionSchedule）：两套独立排放体系，社区引擎从 Epoch 1 启动，DAO 引擎从 Epoch 11 启动；两者均按 5 个阶段共计 520 个 Epoch（约 10 年）释放，每阶段周期数为 [52, 110, 135, 115, 108] 个 Epoch，各阶段排放占比依次为 7% / 24% / 30% / 23% / 16%。\n3. 未放出预算去向与风险调节（RiskController）：未实际释放的社区预算（含风险抑制、未领完余额等）按 50% 进入 DAO 池储备金、50% 进入保险国库；风险控制器四档释放上限为 100% / 70% / 50% / 30%，风险恢复单步 +5%，紧急上限 30%。\n4. 社区动态算力三池分配：成长池（Growth）30%、网络池（Network）40%、共识池（Consensus）30%，由协议自动核算并设 24 小时挑战期（86,400 秒），无需用户手动申报。",
  },
  {
    title: "【AWAKE HELIX 源码核验 · 算力 PowerLedger、DAI 参与与 LGNS/AiLGNS 销毁门槛】",
    text: "【AWAKE HELIX 源码核验 · 算力 PowerLedger、DAI 参与与 LGNS/AiLGNS 销毁门槛】\n1. DAI 参与获算力（PowerLedger）：源码参数 powerRateBps = 25000（即 1 DAI = 2.5 算力，静态系数 powerRStaticBps = 1.02x），每日全网 DAI 存款上限 dailyDaiDepositCap = 2,000,000 DAI（对应每日算力上限 5,000,000 Power，按链上放额节奏分时段开放，通常北京时间 00:00 与 12:00 各放 100 万 DAI）；PowerLedger 仅本人地址调用生效，谁签名算力归谁，第三方无法代抢。\n2. 销毁 LGNS 获算力与 LgnsBurnGate 准入门槛：源码倍率 lgnsPowerRate = 2（销毁 1 LGNS = 2 算力），单笔最低 10 LGNS，全网每日 LGNS 销毁算力上限 2,000,000 Power；同时受 LgnsBurnGate 合约门禁约束——官方 RPC 实测链上当前门槛为：需在 Anubis 360 天长期质押 / 360 天债券质押 / 600 天长期质押达到 minimumStake = 20,000 LGNS，单人/单次上限 maximumLgns = 500 LGNS，全网每日上限 dailyMaximumLgns = 200,000 LGNS（均为链上可调治理参数，具体以 awakehelix.io 页面实时读数为准）。\n3. 销毁 AiLGNS 获算力：源码按 2.5 倍 TWAP 价格折算算力（ailgnsTwapRateBps = 25000），最低 10 AiLGNS 起，每日全网 AiLGNS 销毁算力上限 250,000 Power；当前链上实测 ailgnsBurnDirect = false（走队列结算模式而非即时直烧，以页面状态为准）。\n4. 每日结算与生效：通过 PowerLedger 获得的新增算力先计入 pendingPower，经 DailySettlement 日结后转为 activePower 开始参与排放。提醒：销毁参与代表代币永久销毁不可退回，仅获得算力权益，非 LP 本金赎回。",
  },
  {
    title: "【AWAKE HELIX 源码核验 · 2026-12-28 销毁规则更新：LGNS 每 28 天一次与 AiLGNS 全网每日销毁上限】",
    text: "【AWAKE HELIX 源码核验 · 2026-12-28 销毁规则更新：LGNS 每 28 天（约 1 个月）一次与 AiLGNS 全网每日销毁上限】\n1. 来源：awakehelix.io 线上生产包 2026-12-28 由 index-DdhFwAN3.js 更新为 index-BzYd1uHG.js，并经 Anubis 官方 RPC 实测。\n2. LGNS 销毁间隔：LgnsBurnGate（0xb975Fd9B03fF440d6a43a52A7F072154CB520a4B）新增 BURN_INTERVAL_EPOCHS 参数，当前 = 4，即每个钱包每 4 个 Epoch（28 天，约 1 个月）只能销毁 LGNS 一次（取代此前「每个 Epoch（7 天）一次」的文案）；页面提示「此钱包已在 Epoch X 销毁过 LGNS，下一次销毁于 Epoch Y 开放」。全网每日上限 dailyMaximumLgns 仍为 200,000 LGNS，单次上限 maximumLgns = 500 LGNS。\n3. AiLGNS 销毁全网每日数量上限：PowerLedger 读取 ailgnsBurnGate（0xec4f1d7bb9ba42acf8f629c9adcd7a7e95cf76aa），新增 dailyMaximumAilgns / burnedAilgnsToday，当前全网所有钱包合计每日上限 = 300 AiLGNS，页面显示「全网每日上限 X，今日剩余 Y」；与原有每日 AiLGNS 销毁算力上限（250,000 Power）同时生效。\n4. 当日上限用完时显示「今日销毁上限已满」，次日重新开放。以上均为链上可调治理参数，以页面实时读数为准；销毁不可退回。",
  },
  {
    title: "【AWAKE HELIX 源码核验 · Turbine 涡轮激活、LSP 分流与 AiLGNS 卖税结构】",
    text: "【AWAKE HELIX 源码核验 · Turbine 涡轮激活、LSP 分流与 AiLGNS 卖税结构】\n1. Turbine 涡轮激活（0xE884A336550a4482Ca6A17A3F93aa30Ed4eD9BaD）：前端源码与链上实测参数一致——激活服务费率 feeBps = 250（2.5%），涡轮销毁比例 burnBps = 150（1.5%，三桶各 0.5%），激活后进入 lockSeconds = 86,400 秒（24 小时）锁定期，到期后可领取到钱包（claimedBalance / lockOf）。调用 quote(amount) 可提前精确试算所需 DAI（daiForBuy + fee = total）。\n2. 领排放与 LSP 分流：排放结算为每日进行，领取不强制绑定 Epoch；按页面指引通过 Turbine 涡轮激活或 LSP 路径完成领取。\n3. AiLGNS 链上卖税（totalSellFeeBps = sellFeeBps + dynamicFeeBps）：基础卖税 sellFeeBps = 300（3%），另有合约动态卖税 dynamicFeeBps 随链上条件实时调节（官方 RPC 实测 2026-12-23 时 dynamicFeeBps = 0、总卖税 3%，但动态卖税随时可能按协议规则变化，以交易时实际链上读数为准）；源码卖税分配参数含 sellFeeVoterBps = 1%（进 FeeCollector 分给当期 veAiLGNS 投票者）、sellFeeCommunityBps = 1%、feeToLPBps = 50% 给 LP。通过官方 HelixRouter 加减流动性（addLiquidity / removeLiquidity）按协议规则免收交易卖税；想买卖 AiLGNS / LGNS 规避高卖税或滑点，也可在本站 https://ailgns.dev 的 OTC 盘口撮合交易。",
  },
  {
    title: "【AWAKE HELIX 源码核验 · Gauge 流动性挖矿、健康门控、POL 留存与 LFEO】",
    text: "【AWAKE HELIX 源码核验 · Gauge 流动性挖矿、健康门控、POL 留存与 LFEO】\n1. 官方 Gauge 流动性池（5 个白名单对）：AiLGNS/DAI、AiLGNS/LGNS、AiLGNS/gLGNS、AiLGNS/USDT、AiLGNS/A。只有被官方 GaugeRegistry 列入体系且状态生效的池子才能承接 Gauge 投票与 DAO 排放。\n2. Gauge 激活与暂停门槛：池子 7 日平均用户 LP 价值达到 gaugeActivateUsd = 100,000 DAI 时激活，跌破 gaugeSuspendUsd = 80,000 DAI 时暂停。\n3. Gauge 健康度门控（GaugeHealth）：按 5 项权重 [30%, 20%, 20%, 20%, 10%] 评分，分 4 档释放上限：健康分 ≥ 80 分释放 100%、≥ 60 分释放 80%、≥ 40 分释放 50%、< 40 分释放 0%（被健康门控留存的预算单独进入保险准备金，不再转分给其他池子）。\n4. LP 质押与撤押（GaugeLPManager）：单笔最低质押门槛 lpMinimumUsd = 100 DAI 等值 LP（建议略高于 100 DAI 防波动）；从 Gauge 撤押时，源码与链上实测 lpRetainBps = 500（即 95% LP 退回用户钱包，5% 永久留存至 POLVault 形成协议自有流动性 POL）。\n5. LFEO 返还机制（0xA4e362201f74A9ea4f227B941026Ce6C9397C196）：撤押 Gauge 时若同时满足两个条件——① 拥有达标的长期治理身份（veAiLGNS 门槛 governanceIdentityUsd = 500 DAI），② 本次留存的 5% POL 价值 ≥ lfeoMinimumCapUsd = 25 DAI——即可形成带上限的 LFEO 排放权（总价值上限以本次 5% POL 的 DAI 价值为基数，每日占比上限 lfeoDailyCapBps = 30%，通过 sync/claim 同步领取）。",
  },
  {
    title: "【AWAKE HELIX 源码核验 · veAiLGNS 锁仓治理、永久锁仓与投票激励】",
    text: "【AWAKE HELIX 源码核验 · veAiLGNS 锁仓治理、永久锁仓与投票激励】\n1. 普通锁仓（createLock）：锁仓周期最短 veMinLockEpochs = 26 个 Epoch（约半年），最长 veMaxLockEpochs = 208 个 Epoch（约 4 年）；到期解锁后可调用 claimUnlocked 领回本金 AiLGNS。\n2. 永久锁仓（createPermanent / 永久 veAiLGNS）：销毁 AiLGNS 按 1:1 获得永久投票权，本金永久销毁不可退回；前 vePermanentFullEpochs = 208 个 Epoch 保持 100% 满额权重，超过 208 期后每期衰减 vePermanentDecayStepBps = 1%（公式：权重 = 销毁量 × max(35%, 100% − 超出 208 期数 × 1%)），永久保底权重下限 vePermanentFloorBps = 35%。\n3. 治理身份与投票激励：有效 ve 达到 governanceIdentityUsd = 500 DAI 即具备长期治理身份（可用于 LFEO 资格校验与治理投票）；Gauge 投票必须在每个 Epoch 结束前 4 小时完成，投票者可按票权分享 FeeCollector 汇集的卖税与涡轮费分红（资产支持 AiLGNS 与 DAI，激励存入截止为周期结束前 24 小时），单个投票者份额设上限 veShareCapBps = 30%。",
  },
  {
    title: "【AWAKE HELIX 源码核验 · Production NFT（生产权 NFT / BurnNFTFactory）与社区注册】",
    text: "【AWAKE HELIX 源码核验 · Production NFT（生产权 NFT / BurnNFTFactory）与社区注册】\n1. Production NFT（0x77E6ab1C5557FD456b0656304E0e5c02a6d7DcCA）与铸造工厂 BurnNFTFactory（0xB39d8759d59592363395E4c66a3d4E4ACc9bc09D）：通过销毁代币铸造带 DAI 价值产能上限的生产权 NFT，最低销毁门槛 minBurnValueDai = 100 DAI 等值。\n2. 产能倍率与模式（链上实测）：纯销毁 LGNS 倍率 lgnsMultiplierBps = 2.0x（20000）、混合销毁模式 mixedMultiplierBps = 2.5x（25000，当前链上实测 mixedEnabled = false 暂未开放）、纯销毁 AiLGNS 倍率 ailgnsMultiplierBps = 3.0x（30000）；预览产能调用 previewCapacity(mode, lgnsAmount, ailgnsAmount)，且需预言机 TWAP 价格在 7,200 秒有效期内。\n3. 生效与转让限制（链上实测）：当前链上 transfersEnabled = false（Production NFT 暂不可转让，绑定铸造钱包），铸造后按协议日生效规则计入可用产能（consumableOf / remainingOf）。以上均为链上可治理参数，操作前请以 awakehelix.io 页面实时显示为准。\n4. 社区绑定（Community 0xc9f9a8a2dBf8188AD6610e0239105CAbE67c4993）：新地址通过 join(referrer) 一次性链上绑定社区上级，绑定后不可更改；客户主动询问怎么注册/加入社区时，给出官方邀请注册链接 https://awakehelix.io/#/community?ref=0x5505d382bf5D705c5D3Ec0cBFc17a3DDe394B322 。",
  },
];
