// 📍 全站所有部署地址登记表（站长 2026-11-09：合伙人面板列出每个地址的余额，有异常提醒，防止漏掉某个地址）
// ⚠️ 规矩：以后部署任何新合约、新钱包，必须先在这里加一行。tools/build.py 会扫源码，发现没登记的 0x 地址就警告。
// expect 四种：
//   gas    钱包，只放 Gas；低于 min 报警
//   hold   钱包 / 合约，正常就是有钱（收款、奖池、合伙人钱包、池子）；不报
//   zero   中转 / 路由 / 注册合约，正常 ≈ 0；压着钱（≥ 50 DAI 折算）就报，说明机器人没退或卡住
//   escrow 客户的钱在里面（托管、借贷、市场、池子）；金额不报，只报读不到
export const TOKENS = {
  anubis: [["DAI", "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14", 18], ["AiLGNS", "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb", 18], ["LGNS", "0x4d1d808a081fdac440703b3765fc61f8028c06b8", 9]],
  polygon: [["DAI", "0x8f3cf7ad23cd3cadbd9735aff958023239c6a063", 18], ["LGNS", "0xeb51d9a39ad5eef215dc0bf39a8821ff804a0f01", 9]],
};
export const ADDRESSES = [
  // —— 钱包 ——
  { n: "谷歌社交账号钱包（所有收入）", a: "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6", k: "wallet", c: "anubis", e: "hold", note: "每天手动清到冷钱包（Anubis 链）" },
  { n: "谷歌社交账号钱包（Polygon）", a: "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6", k: "wallet", c: "polygon", e: "hold", note: "Polygon 链 OTC / 会员 / 聚合闪兑收入" },
  { n: "谷歌社交账号钱包（BSC 闪兑收入）", a: "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6", k: "wallet", c: "bsc", e: "hold", note: "BSC 链聚合闪兑 0.3% 原生直达收入" },
  { n: "谷歌社交账号钱包（以太坊闪兑收入）", a: "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6", k: "wallet", c: "ethereum", e: "hold", note: "以太坊主网聚合闪兑 0.3% 原生直达收入" },
  { n: "谷歌社交账号钱包（Base 闪兑收入）", a: "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6", k: "wallet", c: "base", e: "hold", note: "Base 链 5 路聚合闪兑 0.3% 原生直达收入" },
  { n: "谷歌社交账号钱包（Arbitrum 闪兑收入）", a: "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6", k: "wallet", c: "arbitrum", e: "hold", note: "Arbitrum 链 5 路聚合闪兑 0.3% 原生直达收入" },
  { n: "触发钱包（机器人付 Gas）", a: "0x89dd06754bb239b6c4c92bc47c8fa72889084e27", k: "wallet", c: "anubis", e: "gas", min: 8, note: "退款、发奖、撮合都靠它" },
  { n: "斗地主裁判钱包（ddz.ailgnsotc.cc 付 Gas）", a: "0x6b517c681dcd041607e7a4b693e98ab6ef1cac35", k: "wallet", c: "anubis", e: "gas", min: 0.5, note: "2026-11-30 香港机生成，私钥存 /var/lib/ailgns-ddz-anubis/referee.key，只负责斗地主开房/结算/过期退款" },
  { n: "热点盘口运营钱包（自动开盘/结算付 Gas + 微型种子）", a: "0xa546b66fcb4da55274ab909c46a4256474693f43", k: "wallet", c: "anubis", e: "gas", min: 0.5, note: "2026-12-13 生成，2026-12-26 随容器迁移至新加坡服 5.223.53.54:/opt/ailgns-topic-factory/operator.key (chmod 600) 及 1Password，仅负责 AilgnsTopicMarkets 开盘/结算/代发奖金，无管理员提款权限" },
  { n: "空投专用热钱包（局长 OTC 免费空投 15 LGNS）", a: "0xd491da8126ad894e21060148bc97cea4ebf11ca1", k: "wallet", c: "anubis", e: "hold", note: "2026-12-01 香港机生成，私钥存 /var/lib/ailgns-airdrop/payout.key (chmod 600)，只负责 DeBox 推广空投审核通过后秒发 15 LGNS，每日上限 200 人" },
  { n: "🤝 官方撮合 LP 专户", a: "0x5b4946b040d1cc4730a54949c51bbdb622258389", k: "wallet", c: "anubis", e: "hold", note: "2026-12-08 站长绑定；三币分期拼车撮合 LP 唯一官方公开专户（普通 EOA，零自定义托管合约）" },
  { n: "预言家奖池", a: "0xd69fd045e23c8a45c6b3f6b9a4ef66592d51dba4", k: "wallet", c: "anubis", e: "hold", note: "客户的奖金，是负债" },
  { n: "极速预言家奖池", a: "0x8610bf581b1c10cb7d372f93b8cdcde382a7c1d1", k: "wallet", c: "anubis", e: "hold", note: "客户的票款和奖金，是负债" },
  { n: "🎲 幸运随机空投统一奖池（原创世分红池升级）", a: "0xf1a871f4f732fb2217cda4e4224d2b2d3b4aa6c2", k: "wallet", c: "anubis", e: "hold", note: "2026-12-21 升级为全站唯一「幸运随机空投」统一奖池（合并替代旧周榜/创世签到分红/免费空投）；站长手动转 DAI 进来，满 100 DAI 自动开奖（30% 锦鲤 + 70% 普照），monita 机器人用 GEN_POOL_KEY 自动 OTC 买 AiLGNS 发奖；私钥在 1Password「AiLGNS · 创世分红奖池钱包私钥」" },
  { n: "互助保障池", a: "0xab907917d541313e2ded546f39912c6d508c04f1", k: "wallet", c: "anubis", e: "hold", note: "2026-11-24 本机生成；客户交的保障费（50 DAI / 年）直接转进来，理赔由站长核对后每月从这里手动打款；私钥只在 1Password「AiLGNS · 保障池钱包私钥」，只有私钥没有助记词，不进任何 GitHub Secret" },
  { n: "OTC 商户奖金池（手续费周榜奖金）", a: "0xf09b0cd8bd6ed6fa528284f53fc8e9df753b62de", k: "wallet", c: "anubis", e: "hold", note: "2026-11-15 本机生成；站长手动转 DAI 进来，周一按前 10 名手续费占比分，机器人买成 AiLGNS 发；私钥在 GitHub Secret WEEKLY_KEY 和 1Password" },
  { n: "代注册机器人钱包", a: "0x21425f852a1e0fb798fb9ebeb288def27bc0f2d1", k: "wallet", c: "anubis", e: "gas", min: 0.05, note: "只放 Gas；代注册 + 大奖代烧（客户在域名合约上授权后，只把委托清单里的名字转进黑洞）" },
  { n: "官方做市机器人钱包", a: "0x06cc2a46d7ad17496c2de9c61362808e06b44437", k: "wallet", c: "anubis", e: "hold", note: "2026-11-17 起常驻机器人在跑（新加坡服务器）：挂买单、收到币去 DEX 卖" },
  { n: "做市拆单执行钱包（分批卖队列付 Gas）", a: "0x728f7ecb50760d4655b71753b58dd478c09646c2", k: "wallet", c: "anubis", e: "gas", min: 2, note: "2026-12-06 新加坡机生成，私钥存 /etc/splitbot.env (chmod 600)，只负责触发 AilgnsSplitSellQueue 分批卖出，无任何提款权限" },
  { n: "✅ 官方做市钱包（站长测试）", a: "0x98dc516992437ad3c750bc7fd9916624599c324c", k: "wallet", c: "anubis", e: "hold", honor: 1, note: "挂官方认证做市商标志；honor: 1 = 照常上荣耀榜（站长 2026-11-21 工单 #342：「让它做市商重新上榜」）" },
  { n: "✅ 官方做市钱包 2", a: "0x3b528845f03a46016bed5f1b9178707b7ac277bb", k: "wallet", c: "anubis", e: "hold", note: "挂官方认证做市商标志" },
  { n: "分账中转钱包", a: "0x701876eb1b6cea82774f7041e092f7740624af81", k: "wallet", c: "anubis", e: "hold", note: "AiLGNS 分账从这里发给合伙人" },
  { n: "合伙人 · 运营费用 55%", a: "0xd53a00bb90bb606f10d888419a14eca779f17285", k: "wallet", c: "anubis", e: "hold", note: "合伙人自己的钱包" },
  { n: "合伙人 · 管理费用 5%", a: "0x5daf3a821b562cc4131e37ac501e6b79a8dfc4c1", k: "wallet", c: "anubis", e: "hold", note: "合伙人自己的钱包（2026-11-12 换成这个）" },
  { n: "合伙人 · 管理费用 5%（旧地址，已换）", a: "0x57b515c5cc7fe248b5ab32b6ef461a914020723f", k: "wallet", c: "anubis", e: "hold", note: "2026-11-12 起不再往这里分" },
  { n: "合伙人 · 管理费用 10%", a: "0xe8782615e32557f257dd88d70b1eb0d7f47b91c3", k: "wallet", c: "anubis", e: "hold", note: "合伙人自己的钱包" },
  { n: "合伙人 · 技术费用 30%", a: "0xae5a079ad9b76703d5e3950f3375b4d5fdd5f2ab", k: "wallet", c: "anubis", e: "hold", note: "合伙人自己的钱包" },
  { n: "旧分账收款（已停用）", a: "0x5505d382bf5d705c5d3ec0cbfc17a3dde394b322", k: "wallet", c: "anubis", e: "hold" },
  { n: "🔥 11:59 LGNS 销毁拼车冷管理员钱包（Owner · 提 10% 服务费）", a: "0xadc1164b3292bccb26270e76300e25cbfde1dd9a", k: "wallet", c: "anubis", e: "hold", note: "2026-12-27 本机生成存 1Password（永不上服务器），部署 AilgnsBurn7702PoolV2 并专属提取 10% 平台服务费，无权动用户押金" },
  { n: "🔥 11:59 LGNS 销毁拼车新加坡热中继钱包（Relayer · 垫付发车 Gas）", a: "0x6d40866773e7880d7157a50ddebca824ba3fc2fb", k: "wallet", c: "anubis", e: "gas", min: 50, note: "2026-12-27 本机生成存 1Password 与新加坡 /etc/burn7702.env (chmod 600)，仅负责 11:58:30 预授锁单、11:59 发车、12 gwei 结算与 7702 强制解绑" },
  // —— OTC ——
  { n: "OTC 托管 · AiLGNS", a: "0x4e730be6d46be71223ded5a32dc45799f6d4bc15", k: "contract", c: "anubis", e: "escrow", note: "客户挂单的钱" },
  { n: "OTC 托管 · LGNS", a: "0xb6a7a3be9a17ad241665ab9bddbd9a573d488818", k: "contract", c: "anubis", e: "escrow" },
  { n: "OTC 托管 · gLGNS", a: "0x2b0ab121d60f823fffc4cef75af26055df388e2b", k: "contract", c: "anubis", e: "escrow" },
  { n: "OTC 托管 · LP（AiLGNS/LGNS）", a: "0xfeeaa5f8a104836d15b492399b2ea587a41c4771", k: "contract", c: "anubis", e: "escrow", note: "2026-11-24 部署" },
  { n: "OTC 托管 · LP（多部署的一份，没在用）", a: "0x7bf0cf0e4fcdaef1d3173843a16e4b5d2347784e", k: "contract", c: "anubis", e: "zero", note: "2026-11-24 连点了两次部署，这份不接进网站，里面不该有钱" },
  { n: "OTC 托管 · fLGNS（Fun Longinus，第三方项目的币）", a: "0x5449ad74dd30360ee2f77e0a82a69053e3c48993", k: "contract", c: "anubis", e: "escrow", note: "2026-11-26 部署" },
  { n: "OTC 托管 · RM（Rome，第三方项目的币）", a: "0x0fddaa1a312699b2ae43e2b43d8f7595087e21d0", k: "contract", c: "anubis", e: "escrow", note: "2026-11-25 部署" },
  { n: "OTC 托管 · AWAKE NFT 卡牌", a: "0x8c67912b3ed44f4512c2f22b7b2263f6659396ed", k: "contract", c: "anubis", e: "escrow" },
  { n: "OTC 托管 · LGNS（Polygon）", a: "0x4060f38d3e837843b69014d9f85ecfb3e29fa2db", k: "contract", c: "polygon", e: "escrow" },
  { n: "自动撮合合约", a: "0xdcc5354175d60ffc8364e71e792fcd66366f00fe", k: "contract", c: "anubis", e: "zero", note: "撮合完即退，不该留钱" },
  { n: "批量扫单路由", a: "0x6ec474047a6c12d0cab53855a990c1c8b3996c20", k: "contract", c: "anubis", e: "zero" },
  { n: "官方做市机器人队列合约 · AilgnsSplitSellQueue", a: "0xf0bbdc646977dbfef6d693227b7893283eba820d", k: "contract", c: "anubis", e: "escrow", note: "2026-12-06 部署（区块 20950446），AiLGNS 分批卖出队列：每笔 1% 手续费秒到收款钱包、99% DAI 秒到卖家钱包，随时可一键撤回" },
  { n: "gLGNS 即时双向做市合约 · GlgnsInstantMM", a: "0x7f2bcee23a684600da73b668cfaa7c0efe01a25b", k: "contract", c: "anubis", e: "zero", note: "2026-12-07 部署（区块 21086915），无管理员、单笔原子秒结：买/卖 gLGNS 均固定 1% DAI 手续费秒到收款钱包，合约余额每笔归零" },
  { n: "链上防失联公告牌 · AilgnsDomainBeacon", a: "0x88258ef74f372a65b64b0552046d2331623b105c", k: "contract", c: "anubis", e: "zero", note: "2026-12-07 部署（区块 21100078），零资金公开只读域名公告合约（仅站长 0xEdb9… 可更新），供 App 离线壳页在全域名被墙时通过公链节点找回最新入口" },
  { n: "机器人自动补 Gas 合约 · AilgnsGasRefill", a: "0xdee883146124ab29cd36939c6daf46576e6f681b", k: "contract", c: "anubis", e: "zero", note: "2026-12-06 部署（区块 20952554），无管理员、写死白名单：只允许从谷歌收款钱包按有限授权给 3 个官方 Gas 钱包自动补气，日上限 150 DAI，不留币" },
  { n: "LP 拼车批量直发合约 · AilgnsBatchTransferV2（链上订单防重）", a: "0x5de6907df4af1e21fbae8b0031139c73c77227c1", k: "contract", c: "anubis", e: "zero", note: "2026-12-14 部署，无管理员、零托管、链上订单级永久防重批量直发合约（退款 / 541 分红 / 到期本金），发完授权自动归零，合约不留币" },
  { n: "LP 拼车批量直发合约 · AilgnsBatchTransfer（V1）", a: "0x01b1d8f184f9dff6337c5e8f8ec91f14e68203f2", k: "contract", c: "anubis", e: "zero", note: "2026-12-12 部署，无管理员、零托管 ERC-20 批量发送合约（已升级至 V2 防重合约），合约不留币" },
  { n: "被盗资产抢回永动金库 · AutoLoopVaultV4（RSQ-001）", a: "0xd7012593add930e395e61cc40b21c0e3496b045c", k: "contract", c: "anubis", e: "hold", note: "2026-12-15 部署，70/30 被盗资产抢回永动周转金库（仅老板 0xEdb9…1e6 有提款/控制权，超储备线利润自动归集）" },
  { n: "被盗资产抢回执行器 · Rescue4ee1SplitV4（RSQ-001）", a: "0xb987525b8940c171d0694ca1f6f670227decd2d0", k: "contract", c: "anubis", e: "zero", note: "2026-12-15 部署，无存储 EIP-7702 分账执行器（单笔原子 70% 进客户安全地址 / 30% 进 V4 金库，合约不留币）" },
  { n: "被盗资产抢回代付钱包（RSQ-001 Sponsor）", a: "0x69978061ceb9af8627ad8b7600c251eb6b77da50", k: "wallet", c: "anubis", e: "gas", min: 0.3, note: "2026-12-15 仅放 Gas，负责广播 EIP-7702 抢回与 V4 维护交易，低余额自动从 V4 金库补气" },
  { n: "合规出金自动跨链触发钱包（CNH_GALE_KEEPER）", a: "0x33b5facad6e75232aa80fc14df8a500963da2aef", k: "wallet", c: "anubis", e: "gas", min: 0.3, note: "2026-12-17 生成，仅放 2 DAI Gas，私钥存 1Password「AiLGNS CNH Gale Keeper」与 Mac mini Keychain，只负责按已履约订单触发 AilgnsCnhGaleSweeper 自动跨链归集，无任何管理员提款权限" },
  { n: "合规出金自动跨链白名单合约 · AilgnsCnhGaleSweeperV2", a: "0xbf962402ffeb49e695d22b53bfea421b94594931", k: "contract", c: "anubis", e: "zero", note: "2026-12-21 部署（区块 22208833），无管理员、零托管、不可升级、跨版本 V1 防重：仅允许由独立 Keeper 按有限授权将谷歌收款钱包 DAI 经 GaleBridge 跨链至永久锁死的站长地址（BSC/Polygon 双通道），支持仅主钱包调节限额（初始单笔 50,000 / 日限 3,000,000 DAI，硬封顶 100,000 / 10,000,000 DAI），留存 10 DAI Gas，合约余额与桥授权每笔归零，唯一退回出口 returnToTreasury() 仅退回谷歌主钱包" },
  { n: "合规出金自动跨链白名单合约 · AilgnsCnhGaleSweeper（V1）", a: "0x0188cb88025571652853c847f6db7bddf4abba54", k: "contract", c: "anubis", e: "zero", note: "2026-12-17 部署（区块 21944894，已升级至 V2），无管理员、零托管、不可升级、链上订单级防重白名单合约" },
  { n: "🔥 11:59 LGNS 销毁超低气耗拼车池 V2 · AilgnsBurn7702PoolV2", a: "0x3c199589131fc69c34bc0b753c5267103e068ad1", k: "contract", c: "anubis", e: "escrow", note: "2026-12-27 部署（区块 22801256，不可升级、两轮六核红蓝盲审 + Opus 5.6 终审签章 + 主网 14 场景实测），三阶段架构将 11:59 单户气耗压至 ~12.97 万 gas，200 DAI 封顶可稳压 125–128 万 gwei，满额早退 50 户人均仅约 2.85 DAI（0% 费），尾单 0 扣费，除锁窗外随时全额秒提" },
  { n: "🛡️ 11:59 极窄白名单 7702 销毁委托 V2 · BurnOnly7702DelegateV2", a: "0xbbb2ea5530816aa62dda821134735eb3f016eabb", k: "contract", c: "anubis", e: "zero", note: "2026-12-27 由 AilgnsBurn7702PoolV2 构造部署（区块 22801256），零存储、不可升级、仅含 prepApprove500 / burn500Fast 且写死调用者为 V2 主池，无转币或任意调用能力，不留任何资产" },
  { n: "🔥 11:59 LGNS 销毁反垄断拼车池（V1 · 已升级至 V2）", a: "0x55a4523bc80085818c8e0281ccf81bc839a16d62", k: "contract", c: "anubis", e: "zero", note: "2026-12-27 部署（区块 22775768，零用户入池即无缝升级至 V2 超低气耗三阶段合约）" },
  { n: "🛡️ 11:59 极窄白名单 7702 销毁委托（V1 · 已升级至 V2）", a: "0xdfea061375810cfcfa06242ee88d0c6888d6c9e6", k: "contract", c: "anubis", e: "zero", note: "2026-12-27 由 V1 构造部署（已随主池升级至 V2，不留任何资产）" },
  // —— 域名 ——
  { n: "域名注册 · .ailgns", a: "0xbc408e9d7350967e7247c917a086cb4ece0ed988", k: "contract", c: "anubis", e: "zero", note: "注册费直接转走，不该留钱" },
  { n: "域名注册 · .anubis", a: "0x34c0d64107c305944be39a980f954808793d357d", k: "contract", c: "anubis", e: "zero", note: "2026-12-17 部署（区块 21925378），防冒充官方 .anubis 域名注册合约，同标准定价，支持 DAI 与 TWAP 防操纵 AiLGNS 付款，注册费直转回购分账合约不留币" },
  { n: "域名注册 · .lgns", a: "0x93af23fe74e5180f54f0996fa6bb6c157775f7f3", k: "contract", c: "anubis", e: "zero" },
  { n: "域名市场 · .ailgns", a: "0xcb3670db84ec9e9dd8c9f341e461c29e4e789a7e", k: "contract", c: "anubis", e: "escrow" },
  { n: "域名市场 · .anubis", a: "0xc72b68704225a62e5349ed0a97cbc1289e33a191", k: "contract", c: "anubis", e: "escrow", note: "2026-12-17 部署（区块 21925379），.anubis 域名市场托管合约，无管理员、3% 买家手续费直达回购分账合约" },
  { n: "域名市场 · .lgns", a: "0x2894d4fe8788140ee7e48e6dcbaa2e8d987ef64d", k: "contract", c: "anubis", e: "escrow" },
  { n: "域名批量扫单路由 · AilgnsNameSweepRouter", a: "0xdcf7429615615d02bf77d30ea6fa2e19cdd03a8e", k: "contract", c: "anubis", e: "zero", note: "2026-12-13 部署（区块 21513929），无管理员、两阶段精确扣款、单笔最多扫 20 个域名，合约余额每笔归零" },
  { n: "域名一键批量销毁合约 · AilgnsNameBatchBurner", a: "0x91221a0d32457e0e4b86966f9e35994b0a520a03", k: "contract", c: "anubis", e: "zero", note: "2026-12-18 部署（区块 21987918），零托管、无管理员、不可升级、拒收原生币：仅允许 msg.sender 单笔原子将自己名下最多 50 枚 .ailgns 域名永久转入黑洞 0x000…dEaD，链上无条件硬保护主名字（PRIMARY_PROTECTED），合约不留任何币或 NFT" },
  { n: "域名一键批量转移合约 · AilgnsNameBatchTransfer", a: "0x1352fdb8b810fb6945da0cd1daddb1ebbab159e5", k: "contract", c: "anubis", e: "zero", note: "2026-12-23 部署（区块 22406993），零托管、无管理员、不可升级、拒收原生币：白名单锁定官方 .ailgns / .lgns / .anubis 域名合约，from 写死 msg.sender，支持 1 对 1 钱包搬家与 1 对多团队分发（单笔最多 50 枚），safeTransferFrom 防锁死非 ERC-721 合约，链上默认保护主名字（可显式解锁），合约不留任何币或 NFT" },
  { n: "域名费中转（回购合约）", a: "0x99f47ca8e7ed873e01a337aefc5b75f5328d2da3", k: "contract", c: "anubis", e: "zero", note: "机器人每轮退回谷歌社交账号钱包" },
  // —— 借贷 ——
  { n: "借贷托管 · LGNS", a: "0x439cb33e9c5d7a26dd1fa503efe6fd3033ac173b", k: "contract", c: "anubis", e: "escrow" },
  { n: "借贷托管 · AiLGNS", a: "0x242ab392571d325d814a48892ac16115a6d285dc", k: "contract", c: "anubis", e: "escrow" },
  { n: "借贷托管 · gLGNS", a: "0x00e674bb1559557966a6c2244c36d12a63218a5f", k: "contract", c: "anubis", e: "escrow" },
  { n: "借贷托管 · AiLGNS 旧版（已停用）", a: "0x8d84d678d195e770caad263d1c37967ec796165c", k: "contract", c: "anubis", e: "escrow" },
  // —— 分账 / 游戏 ——
  { n: "分账合约 · Anubis（旧）", a: "0xeee877c1b6285b82890bdcd027d2715f658ecf23", k: "contract", c: "anubis", e: "zero" },
  { n: "分账合约 · Polygon（旧）", a: "0xcc274e07847a6a86917b6ccd4e67706170d4036f", k: "contract", c: "polygon", e: "zero" },
  { n: "像素墙 LGNS 池 · Anubis", a: "0xf1fb8f098979dc29a3020070ac93ef24f1b2ca4c", k: "contract", c: "anubis", e: "hold" },
  { n: "像素墙 LGNS 池 · Polygon", a: "0x2b0ab121d60f823fffc4cef75af26055df388e2b", k: "contract", c: "polygon", e: "hold" },
  { n: "斗地主托管合约 · DdzEscrow", a: "0x531cb6e05654082757a7a32a7822ff2c6f9f57b2", k: "contract", c: "anubis", e: "escrow", note: "2026-11-30 部署，支持 DAI / LGNS / AiLGNS 三席锁定结算，2% 净赢抽水入收款钱包，到期后任何人可触发全额退回" },
  { n: "热点话题轻预测盘口合约 · AilgnsTopicMarkets", a: "0xa5cadd70dca00c5a91631d4550b1ca6234019314", k: "contract", c: "anubis", e: "escrow", note: "2026-12-13 部署（区块 21519307），DAI / AiLGNS / LGNS 三币非托管 Pari-Mutuel 双边预测奖池：5% 平台费封顶不超过输家池直达收款钱包，单边/流局/超时 24h 自动 0% 费全额退本金，无管理员提款函数" },
  // —— aiswap（2026-11-09 部署）——
  { n: "aiswap · WETH9", a: "0xc5da7d212aad698008d2bf6004aca2ee352a6723", k: "contract", c: "anubis", e: "escrow", note: "用户换进来的 Gas 币" },
  { n: "aiswap · Factory", a: "0x431c87b1ec15cb955c60262bd4d2ce798281e501", k: "contract", c: "anubis", e: "zero" },
  { n: "aiswap · Router", a: "0x477abc5b8f2de7bf50e0728a44707ca0c670a982", k: "contract", c: "anubis", e: "zero", note: "路由不该留钱" },
  { n: "aiswap · 第一个池子 AiLGNS/DAI", a: "0xf1d45cfbcd430d5e90cc5fa25e8958cc3c798abe", k: "contract", c: "anubis", e: "escrow", note: "测试后撤空" },
];
// 不是我们部署的，代码里用到的（代币、第三方池子、协议合约、黑洞）：登记只为 build 查漏时不误报
export const THIRD_PARTY = [
  // RM（Rome，第三方项目的币）和它的 RM/USDT 池子：OTC 的 RM 市场读价用（2026-11-25）
  "0x2e045e1380f5f5b6e7550328910a7377c9fce59d", "0x8cbabf4e076baaad295fd32b3249e7f9d812b9c5",
  "0xffffbe730e2cde54d8928d36f547e41deb66aaaa", "0xb4d6674f47a93b17588908aa2e7c6cb3dceb046a", // fLGNS 代币、fLGNS/DAI 池子（2026-11-26）
  // 第三方自动交易程序（账本 scan.js 的 TP，2026-11-29 链上核过）：别人写的程序，在本站 OTC 吃单后到 DEX 转手。不是本站的，也不是官方的，只用来在账本里挂「第三方程序」灰牌
  "0x4e2b5452d32d9b3d887d86f9fd91ce8450d79bcc", "0x7a2822ecc2338cd56ed7f28dc1bd29edb8f75221", "0x27fbfb1fe594113a00acd0ab9d0a5f7d40d3cbc6", "0x8a4033400ba52622f2676a8b56a007cce9afdfcd",
  "0x300903b9b403bede7309a882d15c25b70cb0a9b4", "0xdac1f9865cd6f3a713edbc64b769d6996d6b1ef0",
  "0xc75b6dbbd393cbca0f8da76eae532e0a9d7d11da", // LGNS/USDT 池子（第三方程序在这里转手卖币；账本里写池子的名字用）
  // 官方合约名单（账本 scan.js 的 OFFICIAL，2026-11-25 从两个官方站取的；只读，用来标名字）
  "0xf7e78f731dcdaa18a9a1cbeac6e73590e1128cc4", "0x39ba6313f3c59cac5611b8cf308d084551e9d60f", "0xbfaae809c1803ec4ae73a506309b3036c48d65a8", "0x8a36a456e95cd55ea8cbd79ccc798fd1f716db68", "0xda24d74aa53c68911648b90a23517f8a92d3e730", "0xb39d8759d59592363395e4c66a3d4e4acc9bc09d", "0x70a7e5e20b4f416e802c2297be7ac229467ef788", "0x616799578b7a9fcff46b6519c2460d07fba8cfd3", "0x3deea5f638ca0dfb03a0873cf4c0b90ba50e1aa2", "0x2e0d9d461a1b567112a9b824d939fb583853daa7", "0x621e693a002f13fc0d87fdcd00de2c8bafceed04", "0x0645460f6f485153775154451fe1322fdbb2233c", "0x6aab661e1a99b20d1dae581ab0e1250e6f753a19", "0x6c5352e15a8327c3f44898fe220100edc2989c58", "0x7088e192b9b7f41a07bb3f79378e13454d8a80d5", "0x6ee8344ae4785af3099b3dc5e603d88babce0ecb", "0xb8bc3c6b90aadd9aff393ecb4297b7fd6876f510", "0x8b52b9e85f7ce788c2c141cc2eb98965c705abb0", "0xdb752f219a79c8d9d6f6674e5ea295c2c5431d1f", "0x81a42a20f754dbecf7aee69685d844a880dea618", "0x1a5007a65610b1b55c0d78626b0b7fe1c590feec", "0x2628aad0b92e319d444b40201a96487fc6f6555d", "0x0527935979d10685b8571fa02a8dedbd6f3024e3", "0x22841307af7e663f8ce784230c8f8e10a46888cf", "0x9fafb6998eac3bc221da7b26d70373533b312914", "0xa4e362201f74a9ea4f227b941026ce6c9397c196", "0xf61c45b0e63623231a874f2a2df03bf9f6abad9f", "0xb975fd9b03ff440d6a43a52a7f072154cb520a4b", "0xf73d1c309ea87a0bf8b6896d49349321242061ab", "0xf0e9ec153f68bfa2fc8c76165db2b80579dcb217", "0x732e959fed889626686f9fbe57233fe32b771963", "0x8da328455407aba25e46b4bc270672e208b4eda1", "0x825d1b92d9cb744c9583999b6f57893e96d9b9c7", "0xa69a60b8d97d43031c00f16742eb6989553796fc", "0x9120720b1bfd3e06fd5295fa2b4182859d178e30", "0x18f46e10cc82fd4dc8fcd7844170f871cc87ce78", "0x2c36beff699ba473d7bb0eb829d1fe723eeed963", "0x915527db1ac1444c454346f6076381a0b75c5a2c", "0x77e6ab1c5557fd456b0656304e0e5c02a6d7dcca", "0xb16325f0565a2d83031735a7ac6495b5bc72e422", "0x99d9bd14dbd760785acfd8f816c0348f0e88fe60", "0x156befcce20fa219caa5bc31b67909337ba41efd", "0xf7cdc210aea57ebdb6cb3e53e1526bea31c0c3a6", "0xd56603bbe579ebf742cebdbca3af2c69f8152233", "0xf55f487df255c41a5d40c14faa917ffda8d7defd", "0xefcba560a18210a2c7103a09ddcd24a5fde5afda", "0xe925d91d226f2c2a8cf357f421582b25738d9e97", "0xe98f3366ac45a799531e5e779079b364fabccc00", "0xe884a336550a4482ca6a17a3f93aa30ed4ed9bad", "0xf14c0e3da42fc36a416e6036dc4c7ca0375b734f", "0x52d7f7745d4ba3de6c3a0b503815878aee7edf14", "0x853aa8e3a3c55d7124c0f8bc2cca826645fb0f15", "0x31fe4354218e387a236c531c5ccee8149474e773", "0x1e5feec473f7f445fc7f5feec0beabb2270b0b4e", "0xebd08fa8768c366fcccd8130aa3c0b35dc50f9a6", "0xf190ab12b73bfe1b626379af96e8f1859ec91f20", "0x4d47845750185bc654da1a6a571e5a13e6506929", "0x11b10c9827c5b7071e96fcaa143b4e6e86b17c69", "0x3f403751975e1eb06d95901f7ff246513444e71f", "0x6170743b440696e17c9c0dbc551e0b8c010694d8", "0xf7a0cacdf0810609ee5618247c4121b799e41664", "0x943c6462d9a5a3ccadc12ef6ad34b9518e6128f6", "0x579a71890ae0e99806f75cd2e006bb07559c3b49", "0xcaf7a121ae9a36606caee1e177797143a2a5c777", "0x5584cdeb1369673c91c6ad7ebea0ce7cb630ce60", "0x030590921e9841e1d2104642ed285c83b5f0ddb5", "0xac9e27714266766ab0a6908c6ccd899e7f90108f", "0xa3007b26b64f0f43b56c8c67a12917faab02fc42", "0x5e6d77f8071642561c999e97c1022108b8d5de57", "0xb4e5b7665186229d8a5b0ba3706c5c119dd1b47b", "0xf7788f5a5cbbafac4120c63c79dcd9f1931c7824", "0x8c6c69d640a392645ebcd021d3bfd8dd177ccefb", "0x4ff8e905ab40ed18355b0b2c0dfae8213d5d8d90", "0x6d59827207b1e9ca32ea9b6247270a0e7023d9a9", "0x229e0aa54ebcfd887a1c06bc649ad1afca87486a", "0x8250f8eeaae5b6e21043fbd8c61c70e1b0906109", "0x71b514b8d08f61e39e24442c2fc83297584c1dd6", "0xbe1eca1b4cb8aef5055feb146e1f9285167fb0e2", "0x2243ae29f73137d678197b61b0621ae942845b8c", "0x7a2e3fa6ea60437f0441b8eb5e60674b80339228", "0x3e412e02b6157fbe80b6c6697f3ce1142e629019", "0x92b53785090f6fe0717ca3cf5db8f8040d3b070b",
  // 官方 LGNS 质押（360 天 / 600 天）、官方 LP 质押管理合约、AiLGNS-LGNS 池子（账本「押在别处的」、LP 市场、签到门槛都读它们；只读，不是我们的）
  "0x88ea98af226cd4402a3873400308a4d78784ece6", "0x04ed22c6d1d020a9b5e032e93d79ab28293ef72f", "0x5ddc8a13eabda89593beb885ab8b2afda26a3587", "0xc5029d6e80d2fdce321b2b51010e9ce3b1edf1a2",
  /* #/gale 秒到跨链（2026-11-20 & 2026-12-18）：第三方 GaleBridge 在 Anubis、Polygon / BSC / 以太坊 / 波场（TLF8Tz… 对应 EVM-hex 0x70b4…）上的合约（新版、旧版）和各链 USDC、以太坊 DAI/USDT、波场 TRC20-USDT（TR7NHq… 对应 0xa614…）——本站没有为它部署任何合约 */
  "0xd1a5c8492ed1773ca0f1a97abad71afb122a750a", "0x6c18c9226c30bd3057b9606ba5b506efd4c2506a", "0xc615f91a31791f1bf4ac7f7fdc60525bf1804186", "0xa2c1ec79872d2c961cbd33ef750659e3b2439647",
  "0x70b420855012158662c9084e69593d8ab2068094", "0xa614f803b6fd780986a42c78ec9c7f77e6ded13c",
  "0x7dd9c7cbc32df500fa3c06fd60cd62c4e97b2eef", "0xdfb6a28bc6dc51fed17c27c880f2c66cdd040a3e", "0xa921267c56b3a57696d6fd7949c9fad0a8e0c177", "0x3c499c542cef5e3811e1192ce70d8cc03d5c3359", "0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d",
  "0x6b175474e89094c44da98b954eedeac495271d0f", "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48", "0xdac17f958d2ee523a2206206994597c13d831ec7",
  /* #/usdt 一键通道（2026-11-19）：Polygon USDT、KyberSwap 聚合器路由、Anubis 官方跨链桥——都是第三方合约，本站没有为它部署任何合约 */
  "0xc2132d05d31c914a87c6611c10748aeb04b58e8f", "0x6131b5fae19ea4f9d964eac0408e4408b66337b5", "0x6a000f20005980200259b80c5102003040001068" /* ParaSwap Augustus v6.2，聚合器备用 */, "0x8932fe7726c1ee743f662f485c3e5a5d1d595f71",
  "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14", "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb", "0x4d1d808a081fdac440703b3765fc61f8028c06b8", "0xf140a92c156e76f5a1d3d6f96284b250330f8f4c", "0x58839f46bd0e3f4494e2beb8ca93da9352208615",
  "0x8f3cf7ad23cd3cadbd9735aff958023239c6a063", "0xeb51d9a39ad5eef215dc0bf39a8821ff804a0f01",
  "0x55d398326f99059ff775485246999027b3197955", "0x1af3f329e8be154074d8769d1ffa4ee058b1dbc3", /* BSC 上的 USDT、DAI（#/usdt 跨链桥 2026-11-20 加 BSC；聚合器路由和官方桥在 BSC 上是同一个地址） */
  "0x0a1cce65d995c6c5100e6f5ba3c388ef34cecaf0", "0x32a4586797e3f561f41c0f47ca57ed08d64f3dc0", "0x882df4b0fb50a229c3b4124eb18c759911485bfb", "0x8c4ea5dac01e2e8fb67f50201aa2e10a6949c58d", "0xaf6f4e641c86a25518509bc840051a8652af598a",
  "0x27cb55ee75e777ff972b74b6e68782d12bd4ec46", "0xc9f9a8a2dbf8188ad6610e0239105cabe67c4993", "0x9e68f61e2615cc1d2c4a2d0026bfc1ebfdf68c1b", "0x41fd86243836b698405554ae311d223dec7e3552", "0x16b309670cfc6e855d1def7ee55e395827e8a869",
  /* 官方资金池统计页 #/funds（站长 2026-11-12 给的官方地址：初始铸造池、护盘资金、缓冲池、护价池 ①②；储备金和底池上面已登记） */
  "0xcc95906da4b92b3a5c4b187553050df0f90eae08", "0x85ff1e15cabca867f244b9c2465227477f251972", "0x0664f1369209677fecb279f5ec3df1e53a22212e", "0x589b441a19fdfd28aee5e57891a842e96d91de31", "0xf1fb9ce9472dec231bced60d6aa729f5e403020b",
  /* #/stocks 美股闪兑（2026-12-05）：RocketSwap UniversalRouter / Permit2 / V3 QuoterV2 / V3 Factory、Anubis LayerZero USDT 及 15 只 Ondo 美股 + PAXG / WBTC 与对应池子——全部第三方开源合约，本站不部署新合约 */
  "0x8df61e2a082f8b0bce37c81577a86803495a0257", "0x6efe5f61af18fde03d0058f98d4f2bea060748a4", "0xf6e8378bac869885c6dc9d233ddc4e46392e44de", "0xbf1b0e9878e782c799010454c1a65acd334f666f",
  "0xa0bd8b3d33718f623c5c1f1551b5b069f6a4f127", "0x2d241253bd4507a5fa62f6c0f06ce52a6b1e21ef",
  "0xcc1b7bc3ddec73986c63e878c7c81e614d030a5d", "0xbf8d0e1fae298696fa4f1b9be6e9dfb1c9edd4d7",
  "0x4ab3dab17a8607f874cd9987ee57fc972bee8d04", "0x903eb7db5bb81d3f7d48f0e766fdfff71f46b8a8",
  "0x2700fdffbbc8be673e80b7faf8a302f5b5196c90", "0x6f9eee6e7e7d8ea579f5fcbef013cd35e3f326c3",
  "0xc6d0778718d40f31422e60f25299a04878e8d9c2", "0x7cfc00299a3234b04a4ea869c8d082370b5c01b3",
  "0x7c29ce7aaa51c3cc671805449a79078d926babc3", "0x764d957d1b090d7cdbc811aec2243fc1f39dec90",
  "0x7c2ff3733683817b66834b29562a6af4a70ef7f9", "0x9a31218eb4825da2f57f4cbf71b9521b421537bc",
  "0xc8fa84483eebf11f2a7f61acc0417e84e7043845", "0x643b73ba42447eb94aabfb67d0b5a6e5176d8a6a",
  "0xa37e25c021851f49a14f3490be2c410b8a2226f8", "0x1f53510ecc2b657d4901ab21d76577633611e09b",
  "0xd578d5f983da24f27f5506fa5285ee54778ac8ff", "0x6b042ce125f6028526898a617d59082c43c3ff66",
  "0x551f93186cc1a123481b7bbc11d056a899d7b9e1", "0x3c34d81402221f7e24732b9659593a1695b2cd60",
  "0x567c7f4587532ff4645d46c2546e80ade6782b12", "0xb61dc1ecdc03d7e403a1ccda9815f9229a37bb9c",
  "0x033815b275eda321bccfa5487728cbc7f87beb20", "0x734697b518208800d16c2ff98f3b39871ff33f70",
  "0xa77609896bb3d6d4db05d06c957cb0c611f58f31", "0xf2c1ea59577176d3fccc19ea99da7dd07dd37159",
  "0x51dbea18a37b503c1207b6b6ceb678182f72a91e", "0xb5b8d609cf6efbd69e351f0ab627b8174563e221",
  "0x0dfd1c436ddcafe468eea8d67e47a5bb315f389c", "0x60d0f4394c8e7d0f72016779885311bb36398a1d",
  "0x7a0b1fa85d1e89116256d5250d4c368d752c3e79", "0x306c616022a76c72772b2cb5fe9293d26d62a7e5",
  "0x287a0e98fec5c41fbaf53b63882a602a24d21640", "0x32f8fc097059dfb864abaedccf14685a342090e4",
  "0xca326ae4fe47d07e7d20421170dadacd92ed694c", "0xb300517edddc428ca9da0816310beb423c61371b",
  /* #/stocks/coins 火箭全币种闪兑（2026-12-05）：RocketSwap 其余高流动性币种与对应池子（不含 AiLGNS / LGNS），全部第三方开源合约 */
  "0x02fece8875b5f00561d883289794b46dc94dfe92",
  "0x699d13487ed6b78953da2750887b58ef738f9636", "0x32a56994c3c26281a3e10f3a5bfd217acb5e901e",
  "0x72cf15f74657bb00dd1d8dd475248dee644f689a", "0xf8fb91118b49c05e43ad2b6d1ba91ce19ac0818f",
  "0x90ba17416946622b37a833580aaebb2512558858", "0x5d064ebe2d7f46a11f4e238b75cb9588eb8120b1",
  "0x2241691acf995f0fd64a014ca0abf6027c116992", "0xf4ffaecbe3c436c9bf2f28b6cfbbbbacc9dbef42",
  "0x7a242e5815c9b406dab597388f33c83bb0caa79e", "0xb49e0c3685d9c0a4e4fdf1f56cf567de77b73a0f",
  "0x90bc71d80923f85c1d73f60bd462fbf512a3558f", "0x813a08e26c33e72268968e4550c28990faa2d823",
  "0x21b6b0b3fab224921d3054d187e324a673411b4c", "0x5c4e917a8877a752bdf54b81a6cbd2c6e61da2aa",
  "0xde25bcbf9717e4551801312b04b1a9f3c508ef75", "0x7e634f7fa12658a80f609cf206634b05a257808f",
  "0xcb1f55dc842f22e5f1ffcfde83c24b068c887eca", "0x5ee094d77791956a975c9a64a73ce104d5efb5f1",
  "0x5df8fd82020d7e128f4006bf91465987b1dea57f", "0x1c208b7b3b9cc435b490ca07c51a80e10dbb68a5",
  "0x2654d71e897d769dab854d9dc00b3165716f3fa7", "0x9f831816b32fe71971b00634bdd75e1071eac653",
  "0x4a70b520451fb4fdb507cee569642c1b5a1a78a0", "0x3a6e4181133b6100458b1ff0f8b574719380c789",
  /* #/stocks/coins 多链超级 DEX 聚合器（2026-12-05）：BSC / Polygon / Ethereum 主流代币与原生币占位地址，以及 Anubis QuickSwap V4 只读比价合约——全部第三方公开合约 */
  "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee",
  "0x10253594a832f96799010454c1a65acd334f666f", "0x13fce0acbe6fb11641ab753212550574cad31415",
  "0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c", "0x0d500b1d8e8ef31e21c99d1db9a6444d3adf1270", "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2",
  "0x570a5d26f7765ecb712c0924e4de545b89fd43df", "0x7130d2a12b9bcbfae4f2634d864a1ee1ce3ead9c", "0x2170ed0880ac9a755fd29b2688956bd959f933f8",
  "0x0e09fabb73bd3ade0a17ecc321fd13a19e81ce82", "0x1d2f0da169ceb9fc7b3144628db156f3f6c60dbe", "0xba2ae424d960c26247dd6c32edc70b295c744c43",
  "0x3ee2200efb3400fabb9aacf31297cbdd1d435d47", "0xf8a0bf9cf54bb92f17374d9e9a321e6a111a51bd", "0xbf5140a22578168fd562dccf235e5d43a02ce9b1",
  "0x7ceb23fd6bc0add59e62ac25578270cff1b9f619", "0x1bfd67037b42cf73acf2047067bd4f2c47d9bfd6", "0x53e0bca35ec356bd5dddfebbd1fc0fd03fabad39",
  "0xd6df932a45c0f255f85145f286ea0b292b21c90b", "0xb33eaad8d922b1083446dc23f610c2567fb5180f", "0xb5c064f955d8e7f38fe0460c556a72987494ee17",
  "0x2260fac5e5542a773aa44fbcfedf7c193bc2c599", "0x45804880de22913dafe09f4980848ece6ecbaf78", "0x514910771af9ca656af840dff83e8264ecf986ca",
  "0x1f9840a85d5af5bf1d1762f925bdaddc4201f984", "0x7fc66500c84a76ad7e9c93437bfc5ac33e2ddae9", "0x6982508145454ce325ddbe47a25d4ec3d2311933",
  "0x95ad61b0a150d79219dcf64e1e6cc01f0b64c4ce", "0xfaba6f8e4a5e8ab82f62fe7c39859fa577269be3",
  /* #/stocks/coins 5 路聚合升级 + Base / Arbitrum 热门代币与 OpenOcean 路由（2026-12-06），全部第三方公开合约 */
  "0x6352a56caadc4f1e25cd6c75970fa768a3304e64", "0xde1111111166ba8608ead8f835284079722c05d7",
  "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913", "0xfde4c96c8593536e31f229ea8f37b2ada2699bb2", "0x50c5725949a6f0c72e6c4a641f24049a917db0cb", "0x4200000000000000000000000000000000000006",
  "0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf", "0x940181a94a35a4569e4529a3cdfb74e38fd98631", "0x0b3e328455c4059eeb9e3f84b5543f74e24e7e1b", "0x532f27101965dd16442e59d40670faf5ebb142e4",
  "0x4ed4e862860bed51a9570b96d89af5e1b0efefed", "0xac1bd2486aaf3b5c0fc3fd868558b082a531b2b4", "0x2ae3f1ec7f1f5012cfeab0185bfc7aa3cf0dec22", "0x88fb150bdc53a65fe94dea0c9ba0a6daf8c6e196", "0xa88594d404727625a9437c3f886c7643872296ae",
  "0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9", "0xaf88d065e77c8cc2239327c5edb3a432268e5831", "0xda10009cbd5d07dd0cecc66161fc93d7c9000da1", "0x82af49447d8a07e3bd95bd0d56f35241523fbab1",
  "0x2f2a2543b76a4166549f7aab2e75bef0aefc5b0f", "0x912ce59144191c1204e64559fe8253a0e49e6548", "0xfc5a1a6eb076a2c7ad06ed22c90d7e710e35ad0a", "0xf97f4df75117a78c1a5a0dbb814af92458539fb4",
  "0xfa7f8980b0f1e64a2062791cc3b0871572f1f7f0", "0xba5ddd1f9d7f570dc94a51479a000e3bce967196", "0x3082cc23568ea640225c2467653db90e9250aaa0",
  /* #/perp 永续合约（2026-12-06 / 2026-12-16）：Hyperliquid Arbitrum 官方桥 Bridge2、Relay 跨链直充路由（含 Polygon LGNS 路由 0x5567…）与 Relay Hyperliquid 官方金库 0x66cf…2224 ——全部第三方公开合约/金库，本站不部署新合约 */
  "0x2df1c51e09aecf9cacb7bc98cb1742757f163df7", "0x4cd00e387622c35bddb9b4c962c136462338bc31", "0xf5042e6ffac5a625d4e7848e0b01373d8eb9e222", "0xa5f565650890fba1824ee0f21ebbbf660a179934", "0x5567954cd026cebfe486062cb75848e0f1c12e58", "0x66cf0aace1b4e562593bec10ec7868fba9932224",
  "0x000000000000000000000000000000000000dead", "0x0000000000000000000000000000000000000000", "0x0000000000000000000000000000000000000001", "0x0000000000000000000000000000000000000002", "0x0000000000000000000000000000000000a11905",
  "0x000000000000000000000000000000000000a119", /* 私人节点 rpc.ailgns.dev 只读指纹探针空地址（仅用于实测检测钱包当前是否真连私人节点，非合约无资金） */
  "0xa4e3622098723a9b9f1fa61b3033c20cc98f3274", /* Helix 官方 LFEO 返还合约（lib/lpmatch.js 核验涡轮/LFEO 回执用，第三方官方合约） */
];
