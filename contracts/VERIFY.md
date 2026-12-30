# AiLGNS OTC 托管合约：开源与核对

- 合约地址（Anubis 链，链 ID 6714）：`0x4e730be6d46be71223ded5a32dc45799f6d4bc15`
- 源码：[`AilgnsOtcEscrow.sol`](AilgnsOtcEscrow.sol)（MIT 许可）
- 测试：[`test/test_escrow.py`](test/test_escrow.py)，36 项全部通过

## 编译参数（和部署时完全一致）

| 项目 | 值 |
|---|---|
| 编译器 | solc `v0.8.24+commit.e11b9ed9` |
| 优化 | 开启，200 runs |
| EVM 版本 | paris |
| 标准输入 | [`AilgnsOtcEscrow.standard-input.json`](AilgnsOtcEscrow.standard-input.json) |
| 构造参数 | AiLGNS `0x256EdB652db43E721EC6A12B6b51b6967D3bb8cB`，DAI `0x83fd06F0846d9D90B3016bF670Efe2E0B11cDe14`，手续费收款 `0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6` |

## 自己核对链上代码就是这份源码

1. 用上面的编译器和标准输入编译，得到 `AilgnsOtcEscrow` 的创建字节码
2. 在区块浏览器读取合约的创建字节码（creation bytecode）
3. 链上的创建字节码 = 编译结果 + 三个构造参数（各补齐到 32 字节）

2026-10-30 核对结果：链上创建字节码与编译结果逐字节一致，包括末尾的元数据哈希
`1220 70fb2643b39a57640b09ef445d4ee3966030c41d3a57c6fb592d1efe55a31848`。

Anubis 区块浏览器（Blockscout）的源码验证服务目前无法使用（验证接口超时），已用同样的参数提交过；服务恢复后会再次提交，届时在浏览器上也能直接看到源码。

## LGNS OTC（同一份源码，构造参数不同）

| 市场 | 合约地址 | 构造参数 |
|---|---|---|
| LGNS · Anubis 链（部署区块 17936478） | `0xb6a7a3be9a17ad241665ab9bddbd9a573d488818` | LGNS `0x4D1D808a081FdAc440703b3765FC61f8028C06B8`，DAI `0x83fd06F0846d9D90B3016bF670Efe2E0B11cDe14`，手续费收款 `0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6` |
| LGNS · Polygon 链（部署区块 96510526） | `0x4060f38d3e837843b69014d9f85ecfb3e29fa2db` | LGNS `0xeB51D9A39AD5EEF215dC0Bf39a8821ff804A0F01`，DAI `0x8f3Cf7ad23Cd3CaDbD9735AFf958023239c6A063`，手续费收款同上 |
| gLGNS · Anubis 链（部署区块 18004618） | `0x2b0ab121d60f823fffc4cef75af26055df388e2b` | gLGNS `0xf140a92c156e76f5a1d3d6f96284b250330f8f4c`，DAI `0x83fd06F0846d9D90B3016bF670Efe2E0B11cDe14`，手续费收款同上 |

2026-11-01 核对：Anubis 链 gLGNS OTC 合约的链上运行代码和 AiLGNS OTC 合约逐字节相同，唯一差别是写死的挂单币地址（AiLGNS → gLGNS）；`AILGNS()`、`DAI()`、`feeRecipient()`、`FEE_BPS()`（100 = 1%）读出来都和上表一致。（这个地址和 Polygon 链上的像素墙收款合约相同，是因为同一个部署钱包在两条链上用了相同的 nonce，两条链上是两份不同的合约。）

2026-10-31 核对：Anubis 链 LGNS OTC 合约的链上运行代码，和 AiLGNS OTC 合约逐字节相同，唯一差别是 5 处写死的挂单币地址（AiLGNS → LGNS）；`DAI()`、`feeRecipient()`、`FEE_BPS()`（100 = 1%）读出来都和上表一致。Polygon 链 LGNS OTC 合约同样核对过：和 AiLGNS OTC 合约逐字节相同，差别只有写死的挂单币地址（→ Polygon LGNS）和 DAI 地址（→ Polygon DAI）。

## 像素墙收款合约 LgnsPixelSink

- 合约地址（Anubis 链，部署区块 17937871）：`0xf1fb8f098979dc29a3020070ac93ef24f1b2ca4c`
- 源码：[`LgnsPixelSink.sol`](LgnsPixelSink.sol)，标准输入 [`LgnsPixelSink.standard-input.json`](LgnsPixelSink.standard-input.json)（solc v0.8.24，优化 200 runs，EVM paris），无构造参数
- 收到的 LGNS 任何人都可以调用 `flush()` 分出去：80% → 销毁地址 `0x000000000000000000000000000000000000dEaD`，20% → 原收款钱包 `0xEdb9C6900A11d2dd37Da6B59f3604C35A39DB1e6`（再由分账合约按 30/40/30 分）

2026-10-31 核对：链上运行代码和用上面的标准输入编译出来的结果逐字节一致；`TOKEN()`、`BURN()`、`REVENUE()`、`BURN_BPS()`（8000 = 80%）读出来都和源码一致。部署前在 Anubis 链的本地分叉上用真实 LGNS 测试过：转入 100 LGNS 后 flush，销毁地址 +80、原收款钱包 +20、合约清零。

### Polygon 链版 LgnsPixelSinkPolygon

- 源码：[`LgnsPixelSinkPolygon.sol`](LgnsPixelSinkPolygon.sol)，标准输入 [`LgnsPixelSinkPolygon.standard-input.json`](LgnsPixelSinkPolygon.standard-input.json)（同样的编译设置），无构造参数
- 和 Anubis 版只差写死的 `TOKEN`（→ Polygon LGNS `0xeB51D9A39AD5EEF215dC0Bf39a8821ff804A0F01`）；销毁地址、原收款钱包、80% 比例都一样
- 2026-10-31 在 Polygon 链的本地分叉上用真实 LGNS 测试过：转入 100 LGNS 后 flush，销毁地址 +80、原收款钱包 +20、合约清零
- 合约地址（Polygon 链，部署区块 96512223）：`0x2b0ab121d60f823fffc4cef75af26055df388e2b`
- 2026-10-31 核对：链上运行代码和用上面的标准输入编译出来的结果逐字节一致；`TOKEN()`、`BURN()`、`REVENUE()`、`BURN_BPS()`（8000 = 80%）读出来都和源码一致
- 部署前（区块 96512223 之前），Polygon 链的像素墙付款直接转进销毁地址（100% 销毁）

## AWAKE NFT 卡牌托管合约 AwakeNftEscrow

- 源码：[`AwakeNftEscrow.sol`](AwakeNftEscrow.sol)（MIT 许可）；测试：[`test/AwakeNftEscrow.t.sol`](test/AwakeNftEscrow.t.sol)（forge，19 项全部通过）
- 编译参数和 AiLGNS OTC 一样：solc `v0.8.24+commit.e11b9ed9`，优化开启 200 runs，EVM 版本 paris；标准输入 [`AwakeNftEscrow.standard-input.json`](AwakeNftEscrow.standard-input.json)，部署用的字节码在 [`AwakeNftEscrow.json`](AwakeNftEscrow.json)
- 构造参数：卡牌合约 `0x58839f46bd0E3F4494E2BEB8ca93Da9352208615`（Awake Governance NFT），DAI `0x83fd06F0846d9D90B3016bF670Efe2E0B11cDe14`，手续费收款 `0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6`
- 规则（都写死在合约里）：整张成交；手续费 `FEE_BPS = 300`（成交价的 3%），由买家在成交价之外另付，卖家拿完整标价；求购单预存「价格 + 手续费」的 DAI；没有管理员、不能升级
- 合约地址（Anubis 链，部署区块 18008025）：`0x8c67912b3ed44f4512c2f22b7b2263f6659396ed`

2026-11-01 核对：链上运行代码和上述参数编译出的运行代码逐字节相同，唯一差别是三个 immutable 参数（卡牌合约、DAI、手续费收款地址）被填成上表的值；`NFT()`、`DAI()`、`feeRecipient()`、`FEE_BPS()`（300 = 3%）读出来都和上表一致。

运行测试：把 `AwakeNftEscrow.sol` 放进 forge 项目的 `src/`、把 `test/AwakeNftEscrow.t.sol` 放进 `test/`（import 路径改成 `../src/AwakeNftEscrow.sol`），`foundry.toml` 里 `solc_version = "0.8.24"`、`optimizer_runs = 200`、`evm_version = "paris"`，然后 `forge test`。

## 点对点借款合约 AilgnsLoanEscrow（双向版）

- 源码：[`AilgnsLoanEscrow.sol`](AilgnsLoanEscrow.sol)（MIT 许可）；测试：[`test/AilgnsLoanEscrow.t.sol`](test/AilgnsLoanEscrow.t.sol)（forge，25 项全部通过）
- 编译参数和 AiLGNS OTC 一样：solc `v0.8.24+commit.e11b9ed9`，优化开启 200 runs，EVM 版本 paris；标准输入 [`AilgnsLoanEscrow.standard-input.json`](AilgnsLoanEscrow.standard-input.json)，部署用的字节码在 [`AilgnsLoanEscrow.json`](AilgnsLoanEscrow.json)
- 构造参数（AiLGNS 抵押市场）：抵押币 AiLGNS `0x256EdB652db43E721EC6A12B6b51b6967D3bb8cB`，DAI `0x83fd06F0846d9D90B3016bF670Efe2E0B11cDe14`，手续费收款 `0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6`
- 规则（都写死在合约里）：借款人挂单（押币，写明借多少、还多少、借几天）由出借人接单；出借人挂单（存本金 + 1% 手续费的 DAI，写明要押多少币、还多少、借几天）由借款人押币接单；本金都直接到借款人钱包，手续费（本金 1%）都由出借人承担；金额不限，期限 1–90 天；到期前任何人都可替借款人还款；到期没还任何人都可触发把抵押币划给出借人；不看价格、不清算；没有管理员、不能升级
- 合约地址（Anubis 链，部署区块 18016308）：`0x242ab392571d325d814a48892ac16115a6d285dc`
- 此前部署的单向版 `0x8d84d678d195e770caad263d1c37967ec796165c`（区块 18012030）已下架，只保留 `#/lend/old` 页面让里面的旧单撤回 / 退回

2026-11-01 核对：链上运行代码和上述参数编译出的运行代码逐字节相同，唯一差别是写死的三个构造参数（抵押币、DAI、手续费收款地址）；`COLLATERAL()`、`DAI()`、`feeRecipient()`、`FEE_BPS()`（100 = 1%）读出来都和上表一致，`MAX_PRINCIPAL()` 已不存在（金额不限）。

### LGNS、gLGNS 抵押（同一份源码，只有抵押币不同）

| 市场 | 合约地址（Anubis 链） | 部署区块 | 抵押币 |
|---|---|---|---|
| LGNS 抵押 | `0x439cb33e9c5d7a26dd1fa503efe6fd3033ac173b` | 18110656 | LGNS `0x4D1D808a081FdAc440703b3765FC61f8028C06B8` |
| gLGNS 抵押 | `0x00e674bb1559557966a6c2244c36d12a63218a5f` | 18110662 | gLGNS `0xf140a92c156e76f5a1d3d6f96284b250330f8f4c` |

DAI 和手续费收款地址同上表。2026-11-02 核对：两份合约的链上运行代码和 AiLGNS 借款合约逐字节相同，唯一差别是写死的抵押币地址；`COLLATERAL()`、`DAI()`、`feeRecipient()`、`FEE_BPS()`（100 = 1%）读出来都和上表一致。

## .ailgns / .lgns 域名（第 3 版，当前使用）

| 合约 | 地址（Anubis 链） | 部署区块 |
|---|---|---|
| .ailgns 域名 [`AilgnsNames.sol`](AilgnsNames.sol) | `0xbc408e9d7350967e7247c917a086cb4ece0ed988` | 18161697 |
| .ailgns 域名市场（[`AwakeNftEscrow.sol`](AwakeNftEscrow.sol) 同一份代码） | `0xcb3670db84ec9e9dd8c9f341e461c29e4e789a7e` | 18161704 |
| .lgns 域名 [`LgnsNames.sol`](LgnsNames.sol) | `0x93af23fe74e5180f54f0996fa6bb6c157775f7f3` | 18161710 |
| .lgns 域名市场（同上） | `0x2894d4fe8788140ee7e48e6dcbaa2e8d987ef64d` | 18161717 |

- 价格（每年）：英文 3 位 640 DAI、4 位 160、5 位及以上 5；带汉字 2 个字 50、3 个字及以上 5。一次 1–100 年
- 付款：DAI、LGNS、AiLGNS（后两种按 LGNS/DAI `0x32A4586797E3f561F41C0F47CA57eD08D64f3dC0`、AiLGNS/DAI `0x0a1Cce65d995C6C5100e6F5bA3c388Ef34CEcaf0` 交易对现价换算），全部进回购分账合约 `0x99f47ca8e7ed873e01a337aefc5b75f5328d2da3`
- 构造参数：tokens = [DAI `0x83fd06F0846d9D90B3016bF670Efe2E0B11cDe14`, LGNS `0x4D1D808a081FdAc440703b3765FC61f8028C06B8`, LGNS/DAI 交易对, AiLGNS `0x256EdB652db43E721EC6A12B6b51b6967D3bb8cB`, AiLGNS/DAI 交易对]，收费 → 回购分账合约，保留名主人 → 收款钱包 `0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6`，保留名 21 个（见下方第 2 版）
- 域名市场构造参数：NFT = 对应域名合约，DAI，手续费 3% → 回购分账合约

## .ailgns / .lgns 域名（第 2 版，已弃用，没有用户注册过）

| 合约 | 地址（Anubis 链） | 部署区块 |
|---|---|---|
| .ailgns 域名 [`AilgnsNames.sol`](AilgnsNames.sol) | `0x98eb18ee6a30a7c89d6f0bb9a11aaceb508129b0` | 18160940 |
| .ailgns 域名市场（[`AwakeNftEscrow.sol`](AwakeNftEscrow.sol) 同一份代码） | `0x00a39ebdb85669586b9ab4391cfa5be0d5b3902c` | 18160949 |
| .lgns 域名 [`LgnsNames.sol`](LgnsNames.sol) | `0x722d1782121c3ef6379f222822a90c4869a56f17` | 18160955 |
| .lgns 域名市场（同上） | `0x881f15bb629139bed84e0240abf9142c3632931d` | 18160961 |

- 域名合约构造参数：DAI `0x83fd06F0846d9D90B3016bF670Efe2E0B11cDe14`，收费 → 回购分账合约 `0x99f47ca8e7ed873e01a337aefc5b75f5328d2da3`，保留名主人 → 收款钱包 `0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6`，保留名 21 个（admin、official、kefu、ailgns、helix、awake、lgns、glgns、otc、support、service、system、root、anubis、polygon、team、awakehelix、guanfang、官方客服、官方账号、客服中心）
- 域名市场构造参数：NFT = 对应域名合约，DAI 同上，手续费 3% → 回购分账合约
- 测试：[`test/test_names.py`](test/test_names.py)、[`test/test_lgns_names.py`](test/test_lgns_names.py)、[`test/test_names_otc.py`](test/test_names_otc.py)
- 第 1 版（只支持英文，已弃用，没有用户注册过）：.ailgns `0x4992917c0e9790342454d2acbbf7559d94c317cb`，.lgns `0x9d8caceb1bda65ff21f62248d973e8c2a49bf333`

## OTC 自动撮合合约 AilgnsOtcMatcher（Anubis，2026-11-03）
- 地址 `0xdcc5354175d60ffc8364e71e792fcd66366f00fe`，区块 18174407，部署交易 `0xa1cc77e14f009b4e8682fa89d2c5f0bc0c295e8127b83c28f055b2b7b669b918`
- 编译：solc 0.8.24，optimizer 200，evm paris；源码 `AilgnsOtcMatcher.sol`，标准输入 `AilgnsOtcMatcher.standard-input.json`
- 构造参数：keeper = 触发钱包 `0x89Dd06754bb239b6C4C92Bc47C8Fa72889084E27`
- 本金从收款钱包 `0xEdb9C6900A11d2dd37Da6B59f3604C35A39DB1e6` 取、当笔原样退回；利润进回购分账合约 `0x99f47ca8e7ed873e01a337aefc5b75f5328d2da3`；每次最多 0.5 DAI 补 Gas；赚不到 minProfit 整笔回滚
- 本地测试：`test/test_matcher.py`（17 项）

## OTC 批量扫单合约 AilgnsSweepRouter（Anubis，2026-11-03）
- 地址 `0x6ec474047a6c12d0cab53855a990c1c8b3996c20`，区块 18193446，部署交易 `0x7c7743056b1f4592478cc931e199c75f060ddf04285d65430c5e8b2d4ca44505`
- 编译：solc 0.8.24，optimizer 200，evm paris；源码 `AilgnsSweepRouter.sol`，标准输入 `AilgnsSweepRouter.standard-input.json`；无构造参数、无管理员、不能升级
- 只认 AiLGNS / LGNS / gLGNS 三个 OTC 托管合约；只从调用者钱包取钱，同一笔交易里结清，合约不留钱
- 本地测试：`test/test_router.py`（15 项）；部署后链上模拟三个市场各吃一张单，结果正确

## 斗地主托管结算合约 DdzEscrow（Anubis，2026-11-30）
- 合约地址（Anubis 链，链 ID 6714）：`0x531cB6E05654082757A7A32A7822Ff2C6F9f57B2`，部署区块 `20441858`，部署交易 `0x1d27311b78f1324173ee3b4710588820984245c6d6d622ae885848c9333ea5af`
- 编译：solc `0.8.30+commit.73712a01`，优化开启 200 runs，EVM 版本 `paris`；源码 [`DdzEscrow.sol`](DdzEscrow.sol)，标准输入 [`DdzEscrow.standard-input.json`](DdzEscrow.standard-input.json)，编译产物 [`DdzEscrow.json`](DdzEscrow.json)
- 构造参数：
  - `operator_`（2% 净赢抽水收款地址）：`0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6`
  - `tokens`（允许代币白名单）：DAI `0x83fd06F0846d9D90B3016bF670Efe2E0B11cDe14`（18 位）、LGNS `0x4d1d808a081fdac440703b3765fc61f8028c06b8`（9 位）、AiLGNS `0x256edb652db43e721ec6a12b6b51b6967d3bb8cb`（18 位）
- 裁判钱包 `referee`：`0x6B517c681dCd041607E7A4B693E98Ab6ef1cAc35`（部署者写入 immutable；仅能调用 `open` / `settle`，无法将玩家托管本金转给自己；到期后任何人皆可调用 `refund` 原路全额退回已锁定本金）

## 官方做市机器人分批卖出队列合约 AilgnsSplitSellQueue（Anubis，2026-12-06）
- 合约地址（Anubis 链，链 ID 6714）：`0xf0bbdc646977dbfef6d693227b7893283eba820d`，部署区块 `20950446`，部署交易 `0x592f5c355deff2c49083981db9c0855d1f4a8aa595a22b0fe9e21cc3eb0bbf26`
- 编译：solc `0.8.26+commit.8a97fa7a`，优化开启 200 runs，EVM 版本 `paris`；源码 [`AilgnsSplitSellQueue.sol`](AilgnsSplitSellQueue.sol)，标准输入 [`AilgnsSplitSellQueue.standard-input.json`](AilgnsSplitSellQueue.standard-input.json)，编译产物 [`AilgnsSplitSellQueue.json`](AilgnsSplitSellQueue.json)
- 构造参数（全部 `immutable` 不可篡改）：
  - `AILGNS`：`0x256EdB652db43E721EC6A12B6b51b6967D3bb8cB`
  - `DAI`：`0x83fd06F0846d9D90B3016bF670Efe2E0B11cDe14`
  - `ROUTER`：`0x3E412E02B6157fBE80b6C6697f3Ce1142E629019`
  - `FEE_TO`（固定 1% 手续费收款地址）：`0xEdb9C6900A11d2dd37Da6B59f3604C35A39DB1e6`
  - `keeper`（仅付 Gas 触发执行，无提款权限）：`0x728f7ECB50760D4655b71753B58DD478C09646C2`
- 安全约束与测试：
  - `FEE_BPS = 100`（1% 写死不可改）；每笔分批成交后 99% DAI 秒到卖家钱包、1% DAI 秒到 `FEE_TO`；卖家随时可调用 `cancelOrder` 一键撤回剩余 AiLGNS（暂停状态亦不拦截）；
  - 本地单元测试：[`test/test_split_sell_queue.py`](test/test_split_sell_queue.py)（14 项全通过）；部署后已在 Anubis 主网完成实盘 2 笔分批成交 + 撤单全额退回验收。

## 机器人自动补 Gas 合约 AilgnsGasRefill（Anubis，2026-12-06）
- 合约地址（Anubis 链，链 ID 6714）：`0xdee883146124ab29cd36939c6daf46576e6f681b`，部署区块 `20952554`，部署交易 `0xb47265ce03fe42e331f2f25665a19bd6829d6dae44989f80d05a947749e1dab1`
- 编译：solc `0.8.26+commit.8a97fa7a`，优化开启 200 runs，EVM 版本 `paris`；源码 [`AilgnsGasRefill.sol`](AilgnsGasRefill.sol)，标准输入 [`AilgnsGasRefill.standard-input.json`](AilgnsGasRefill.standard-input.json)，编译产物 [`AilgnsGasRefill.json`](AilgnsGasRefill.json)
- 构造参数（全部 `immutable` 不可改，无管理员、不可升级、无任意提款）：
  - `DAI`：`0x83fd06F0846d9D90B3016bF670Efe2E0B11cDe14`
  - `SOURCE`（谷歌收款钱包）：`0xEdb9C6900A11d2dd37Da6B59f3604C35A39DB1e6`
  - `SPLIT_KEEPER`（做市拆单执行钱包，低于 10 DAI 自动补到 30 DAI）：`0x728f7ECB50760D4655b71753B58DD478C09646C2`
  - `MATCHER_KEEPER`（撮合触发钱包，低于 10 DAI 自动补到 30 DAI）：`0x89Dd06754bb239b6C4C92Bc47C8Fa72889084E27`
  - `REGBOT_KEEPER`（代注册机器人钱包，低于 5 DAI 自动补到 20 DAI）：`0x21425f852A1e0FB798fB9ebEB288def27bc0F2d1`
- 安全约束与测试：
  - 三重硬顶：仅写死的 3 个官方 Gas 钱包可收款、每日全站累计硬顶 `150 DAI`、`SOURCE` 永远保底留 `10 DAI` 付 Gas；仅靠谷歌收款钱包主动 `DAI.approve` 有限额度，随时可设为 `0` 一键撤销；
  - 本地单元测试：[`test/test_gas_refill.py`](test/test_gas_refill.py)（10 项全通过）。

## gLGNS 即时双向做市合约 GlgnsInstantMM（Anubis，2026-12-07）
- 合约地址（Anubis 链，链 ID 6714）：`0x7f2bcee23a684600da73b668cfaa7c0efe01a25b`，部署区块 `21086915`，部署交易 `0x7837121f63b9fc1c9918b772777102cfc9c8a3f1815d3c18c9c97079806a27ca`
- 编译：solc `0.8.26+commit.8a97fa7a`，优化开启 200 runs，EVM 版本 `paris`；源码 [`GlgnsInstantMM.sol`](GlgnsInstantMM.sol)，标准输入 [`GlgnsInstantMM.standard-input.json`](GlgnsInstantMM.standard-input.json)，编译产物 [`GlgnsInstantMM.json`](GlgnsInstantMM.json)
- 构造参数（全部 `immutable` 不可篡改，无管理员、不可升级、无提款权限、合约余额每笔归零）：
  - `GLGNS`：`0xf140a92c156e76f5a1d3d6f96284b250330f8f4c`
  - `DAI`：`0x83fd06F0846d9D90B3016bF670Efe2E0B11cDe14`
  - `ROUTER`：`0x3E412E02B6157fBE80b6C6697f3Ce1142E629019`
  - `FEE_TO`（固定 1% 手续费收款地址）：`0xEdb9C6900A11d2dd37Da6B59f3604C35A39DB1e6`
- 安全约束与测试：
  - `FEE_BPS = 100`（1.00% 写死不可改）；`sellGlgns`（卖 gLGNS 得 DAI）与 `buyGlgns`（DAI 买 gLGNS）均单笔原子成交，1% DAI 秒到 `FEE_TO`、99% 资产秒到交易者钱包，带 `minOut` 滑点保护与 `deadline` 过期保护；
  - 本地单元测试：[`test/test_glgns_instant_mm.py`](test/test_glgns_instant_mm.py)（7 组全通过）；部署后已在 Anubis 主网完成实盘 1 DAI 买入（`0x0f8e2fd5...`）+ 卖出（`0xf40e5865...`）往返验收，双向精准收取 1% 手续费且合约余额归零。

## 链上防失联官方入口公告牌 AilgnsDomainBeacon（Anubis，2026-12-07）
- 合约地址（Anubis 链，链 ID 6714）：`0x88258ef74f372a65b64b0552046d2331623b105c`，部署区块 `21100078`，部署交易 `0xdd5fbec6e33cad8f638ab8ba9ed866940a8039426f348262c4bb75297af49e66`
- 编译：solc `0.8.26+commit.8a97fa7a`，优化开启 200 runs，EVM 版本 `paris`；源码 [`AilgnsDomainBeacon.sol`](AilgnsDomainBeacon.sol)，标准输入 [`AilgnsDomainBeacon.standard-input.json`](AilgnsDomainBeacon.standard-input.json)，编译产物 [`AilgnsDomainBeacon.json`](AilgnsDomainBeacon.json)
- 构造参数：
  - `initialOwner`（仅站长谷歌收款钱包可调用 `setDomains` / `transferOwnership`）：`0xEdb9C6900A11d2dd37Da6B59f3604C35A39DB1e6`
  - `initialDomains`：`"ailgns.dev,ailgnsotc.com,ailgnsotc.net,ailgnsotc.org,ailgnsotc.cc,ailgnsotc.xyz,ailgns-data.pages.dev"`
  - `initialNotice`：`""`
- 安全约束：零资金、零托管、无 `payable` 接口，仅用于公开只读发布最新可用官网域名，供 App 离线壳页在全域名被墙时自动恢复。

## 域名市场一键批量扫单合约 AilgnsNameSweepRouter（Anubis，2026-12-13）
- 合约地址（Anubis 链，链 ID 6714）：`0xdCF7429615615d02bF77D30EA6FA2e19cDD03A8E`，部署区块 `21513929`，部署交易 `0xa45d97a42c41ba896c8f50b0063e7f0cf73a83853eed79c92a643d6212d574fb`
- 编译：solc `0.8.26+commit.8a97fa7a`，优化开启 200 runs，EVM 版本 `paris`；源码 [`AilgnsNameSweepRouter.sol`](AilgnsNameSweepRouter.sol)，标准输入 [`AilgnsNameSweepRouter.standard-input.json`](AilgnsNameSweepRouter.standard-input.json)，编译产物 [`AilgnsNameSweepRouter.json`](AilgnsNameSweepRouter.json)
- 无构造参数、无管理员、不可升级、拒收原生币与 `safeTransferFrom` NFT；白名单写死仅允许官方 `.ailgns` 域名市场（`0xCb3670DB84ec9e9Dd8c9f341e461c29E4e789A7E`）与 `.lgns` 域名市场（`0x2894d4fe8788140Ee7E48e6DCBAA2E8D987Ef64d`），单笔最多扫 20 个域名（`MAX_ORDERS = 20`）
- 安全约束与测试：
  - 两阶段精确扣款：先链上只读过滤已售/撤单/过期/域名过期/超价/重复及本人挂单，仅从 `msg.sender` 精确划转实际可成交总额（含 3% 手续费），逐笔 `buy()` 后立即转给 `msg.sender` 并断言 `ownerOf == msg.sender`，结束清零市场授权并断言合约 DAI 余额回归 `balBefore`；
  - 已通过三家独立模型（ChatGPT / Grok / Claude）L2 高危全票盲审（3/3 APPROVE，0 BLOCKER），并在 Anubis 主网实盘状态通过 15 项 `eth_simulateV1` 攻防与满载压测（20 单满载 1,825,216 gas，仅占 Osaka 16.77M 上限 10.9%）。

## 热点话题轻预测盘口合约 AilgnsTopicMarkets（Anubis，2026-12-13）
- 合约地址（Anubis 链，链 ID 6714）：`0xa5cadd70dca00c5a91631d4550b1ca6234019314`，部署区块 `21519307`，部署交易 `0xb4b67c539ef401dc18c651153bd4881e9e0a399b79a759ab25946a8dfcd68a8c`
- 编译：solc `0.8.26+commit.8a97fa7a`，优化开启 200 runs，EVM 版本 `paris`；源码 [`AilgnsTopicMarkets.sol`](AilgnsTopicMarkets.sol)，标准输入 [`AilgnsTopicMarkets.standard-input.json`](AilgnsTopicMarkets.standard-input.json)，编译产物 [`AilgnsTopicMarkets.json`](AilgnsTopicMarkets.json)
- 构造参数：
  - `initialOwner`（站长谷歌收款钱包）：`0xEdb9C6900A11d2dd37Da6B59f3604C35A39DB1e6`
  - `initialOperator`（低权限运营开盘/结算钱包，无提款后门）：`0xA546B66fCb4DA55274ab909c46A4256474693F43`
- 安全约束与测试：
  - 写死白名单仅支持 `DAI`（18 位）、`AiLGNS`（18 位）、`LGNS`（9 位）三币单币专场（同币下注、同币结算，杜绝跨币套利）；
  - 5%（`500 bps`）平台抽水直达 `FEE_RECIPIENT`，且硬封顶不超过输家池（`fee <= losingPool`），数学保证任何极端一边倒盘口赢家永不因抽水倒亏本金；单边、零外部玩家、流局取消或超过 `resolveTime + 24h` 未揭晓时严格 0% 抽水、100% 退还本金；
  - 正常结算窗口 `[resolveTime, resolveTime + 24h)` 与免许可 `refundExpired` 严格互斥；无任何 `withdraw/rescue` 挪用资金函数，防重入、拒收原生币、出入账严格校验余额差额；
  - 已通过三家独立模型（ChatGPT / Grok / Claude）L2 高危全票盲审（3/3 APPROVE，0 REJECT，0 BLOCKER，签章 `3acc2da67901`），并在 Anubis 主网实盘状态通过全币种 `eth_simulateV1` 正反攻防与极端一边倒/超时竞态验证。


## .anubis 官方防冒充域名与市场合约 AnubisNames / AnubisNameMarket（Anubis，2026-12-17）

| 合约 | 地址（Anubis 链，链 ID 6714） | 部署区块 | 部署交易 |
|---|---|---|---|
| .anubis 域名注册 [`AnubisNames.sol`](AnubisNames.sol) | `0x34c0d64107c305944be39a980f954808793d357d` | `21925378` | `0xd4753c8edd12b53b7a6fecce2f21ce05dee703376a8ff40de90d2395a10e3b5c` |
| .anubis 域名市场 [`AnubisNameMarket.sol`](AnubisNameMarket.sol) | `0xc72b68704225a62e5349ed0a97cbc1289e33a191` | `21925379` | `0x5df7b72b477c7bc956ce0616f83012534661b9e462c1b7576c32455135ddd3b3` |

- 编译：solc `0.8.26+commit.8a97fa7a`，优化开启 200 runs，EVM 版本 `paris`；标准输入与产物同目录（`AnubisNames.standard-input.json` / `AnubisNames.json`、`AnubisNameMarket.standard-input.json` / `AnubisNameMarket.json`）
- 构造参数：
  - `AnubisNames`：`tokens = [DAI 0x83fd06F0846d9D90B3016bF670Efe2E0B11cDe14, AiLGNS 0x256EdB652db43E721EC6A12B6b51b6967D3bb8cB, AiLGNS/DAI Pair 0x0a1Cce65d995C6C5100e6F5bA3c388Ef34CEcaf0]`，`payee = 0x99f47ca8e7ed873e01a337aefc5b75f5328d2da3`（回购分账合约），`reserve = 0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6`，预铸 30 个官方防冒充保留名（100 年）
  - `AnubisNameMarket`：`nft_ = 0x34c0d64107c305944be39a980f954808793d357d`，`dai_ = 0x83fd06F0846d9D90B3016bF670Efe2E0B11cDe14`，`feeRecipient_ = 0x99f47ca8e7ed873e01a337aefc5b75f5328d2da3`（买家 3% 手续费，卖家 0 费，无管理员，不可升级）
- 安全加固与实盘验证：
  - `AnubisNames`：沿用与 `.ailgns` 完全一致的按长度定价标准（英文 3 位 640 / 4 位 160 / 5 位+ 5 DAI，中文 2 字 50 / 3 字+ 5 DAI，1–100 年，90 天宽限期），移除高税 LGNS 付款，升级为 30 分钟–24 小时双槽 Uniswap V2 TWAP 叠加现货价取高与 50,000 DAI 底池下限，严格校验收款合约到账差额，过户自动清理原主域名指向；
  - `AnubisNameMarket`：禁用无特定资产限定的通用买单（`BIDS_DISABLED`），挂单到期时间强制不超过域名到期日（杜绝宽限期续费套利），挂单托管期间自动清零指向地址，采用 `activeSellOrder` 槽位防止过期重注没收；通过 Claude Fable 5.2 与 Meta Muse Wonder 核心审计并完成 Anubis 主网 5 区块 `eth_simulateV1` 全链路攻防仿真与部署后只读核验。

## 合规出金自动跨链白名单合约 AilgnsCnhGaleSweeper（Anubis，2026-12-17）
- 合约地址：`0x0188cb88025571652853c847f6dB7bDDf4aBba54`（部署区块 `21944894`，部署交易 `0xb5a58989f05d18dd82b894cae7cd064b0cc9a85d7904626dad91e54f8ce26d1b`）
- Runtime Bytecode 哈希：`0x6d97b044894aa49d3293a0f77f6739aeb0a1d11490d56dd1639e46c983873ee4`（7,126 bytes）
- 编译：solc `0.8.26+commit.8a97fa7a`，优化开启 200 runs，EVM 版本 `paris`；源码 [`AilgnsCnhGaleSweeper.sol`](AilgnsCnhGaleSweeper.sol)，标准输入 [`AilgnsCnhGaleSweeper.standard-input.json`](AilgnsCnhGaleSweeper.standard-input.json)，编译产物 [`AilgnsCnhGaleSweeper.json`](AilgnsCnhGaleSweeper.json)
- 构造参数（全部 `immutable` 永久不可篡改）：
  - `dai_`：`0x83fd06f0846d9d90b3016bf670efe2e0b11cde14`（Anubis 链 DAI）
  - `treasury_`：`0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6`（站长收款钱包，私钥绝不落盘服务器）
  - `galeBridge_`：`0xd1a5c8492ed1773ca0f1a97abad71afb122a750a`（GaleBridge Anubis 官方合约，存款选择器 `0x5f377433`）
  - `keeper_`：`0x33B5FaCad6e75232aA80fC14Df8a500963Da2aef`（仅放 2 DAI Gas 专用触发钱包）
- 安全属性与验收：无管理员任意提款、不可升级、零留存（执行后合约 DAI 余额与对桥授权严格归零）、单向原路退回 `returnToTreasury()` 仅退回 `TREASURY`、链上 `sweptOrder(bytes32)` 永久防重、单笔 `10～10,000 DAI` / 日限 `50,000 DAI` / 留存 `10 DAI` Gas；已通过红蓝 6 核（Fable 5.2 / Astra / Muse / Grok / DeepSeek / Gemini）6/6 全票 L2 审计，并完成 Anubis 主网部署后 7 项只读常量核验及 10 项 `eth_simulateV1` 主网正反攻防实测。

## 合规出金自动跨链白名单合约 V2 AilgnsCnhGaleSweeperV2（Anubis，2026-12-21）
- 合约地址：`0xBF962402Ffeb49E695d22b53bFea421b94594931`（部署区块 `22208833`，部署交易 `0x2cea22639aa61dca248c30f7bc7b08e382733101ff29d41a5c2da942b6dfa2e9`，Gas 消耗 `1,928,418`）
- Runtime Bytecode 哈希：`0x0a9c9c0b2cbbda53fcba91653651cb9fcbb47f624d3576bd1037d8b79c903a37`（8,234 bytes）
- 编译：solc `0.8.26+commit.8a97fa7a`，优化开启 200 runs，EVM 版本 `paris`；源码 [`AilgnsCnhGaleSweeperV2.sol`](AilgnsCnhGaleSweeperV2.sol)，标准输入 [`AilgnsCnhGaleSweeperV2.standard-input.json`](AilgnsCnhGaleSweeperV2.standard-input.json)，编译产物 [`AilgnsCnhGaleSweeperV2.json`](AilgnsCnhGaleSweeperV2.json)，测试 [`test/test_cnh_gale_sweeper_v2.py`](test/test_cnh_gale_sweeper_v2.py)
- 构造参数（5 大核心地址全部 `immutable` 永久不可篡改；支持仅 `TREASURY` 调限额）：
  - `dai_`：`0x83fd06f0846d9d90b3016bf670efe2e0b11cde14`（Anubis 链 DAI）
  - `treasury_`：`0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6`（站长收款钱包，私钥绝不落盘服务器）
  - `galeBridge_`：`0xd1a5c8492ed1773ca0f1a97abad71afb122a750a`（GaleBridge Anubis 官方合约，存款选择器 `0x5f377433`）
  - `keeper_`：`0x33B5FaCad6e75232aA80fC14Df8a500963Da2aef`（仅放低额 Gas 的专用触发钱包）
  - `legacySweeper_`：`0x0188cb88025571652853c847f6db7bddf4abba54`（V1 历史合约，链上跨版本只读查重 `LEGACY_SWEEPER.sweptOrder(orderId)`，永久杜绝 V1 已扫订单被 V2 重放）
  - 初始限额：`maxSingle = 50,000 DAI`（硬封顶 `HARD_MAX_SINGLE = 100,000 DAI`）、`dailyCap = 3,000,000 DAI`（硬封顶 `HARD_MAX_DAILY_CAP = 10,000,000 DAI`），仅 `TREASURY` 可调用 `setLimits(newMaxSingle, newDailyCap)` 调整，调低立即生效且不重置当日累计 `dailyUsed`
- 安全属性与验收：
  - 保留 V1 全部零信任安全铁律：无管理员任意提款、不可升级、零留存（执行前后 `DAI` 余额守恒且对桥授权严格归零）、`returnToTreasury()` 仅退回 `TREASURY`、双通道（BSC `route=0` / Polygon `route=1`）目标 Bitget 充币地址永久写死不可改、留底 `10 DAI` Gas；
  - 切流顺序铁律：由于旧版 V1 合约早于 V2 部署，V1 无法反向读取 V2 状态，切换至 V2 前必须先在 `#/cnh/admin` 撤销 V1 的 DAI 授权（归 `0`）并暂停 V1，再向 V2 授予有限 DAI 额度；
  - 已通过红蓝 6 核 L2 盲审全票通过（签章 `d1a05de6ca9b`，Claude Fable 5.2 中立首席审计师 `APPROVE`，0 BLOCKER / 0 REJECT），并完成本地 `py-evm` 全量正反攻防测试及 Anubis 主网部署后 13 项只读常量核验 + 真实 `eth_simulateV1`（实测 V1 历史真单 `CNH-20261221-664G#p0` 被 V2 链上硬拒 `ALREADY_SWEPT_LEGACY`，BSC `188,258 gas` / Polygon `145,918 gas` 真实调用 GaleBridge 产出正确 `Deposit` memo 事件）。

## 域名一键批量转移合约 AilgnsNameBatchTransfer（Anubis，2026-12-23）
- 合约地址（Anubis 链，链 ID 6714）：`0x1352fdb8b810fb6945da0cd1daddb1ebbab159e5`，部署区块 `22406993`，部署交易 `0x3e368bc77ed280a2ccb5b3b44ca65c5f8de5ae4a24db7f9adc2bad9d8e64eb8e`，Gas 消耗 `1,208,905`（约 `0.0145 DAI`）
- 编译：solc `0.8.26+commit.8a97fa7a`，优化开启 200 runs，EVM 版本 `paris`；无构造参数；Runtime 字节码 `5,247 bytes`（链上部署后逐字节一致）；源码 [`AilgnsNameBatchTransfer.sol`](AilgnsNameBatchTransfer.sol)，标准输入 [`AilgnsNameBatchTransfer.standard-input.json`](AilgnsNameBatchTransfer.standard-input.json)，编译产物 [`AilgnsNameBatchTransfer.json`](AilgnsNameBatchTransfer.json)
- 安全属性与验收：
  - 零托管、无管理员、不可升级、拒收原生币，合约本身永不持有任何代币或域名 NFT；
  - NFT 白名单永久写死官方 `.ailgns`（`0xBc40…d988`）、`.lgns`（`0x93Af…f7F3`）与 `.anubis`（`0x34c0…357D`）；`from` 写死为 `msg.sender`，即便保持 `setApprovalForAll` 也绝无任何第三方可代转；
  - 拦截零地址、预编译地址（`<= 0xff`）、黑洞 `0x000…dEaD`（`USE_BATCH_BURNER`）、调用者自身、本合约及官方 NFT 合约；全部转移通过 `safeTransferFrom` 执行（非 ERC-721 合约陷阱直接回滚），附带 `nonReentrant`、`DUPLICATE_ID` 去重、`deadline` 过期保护、默认主名字硬保护（`PRIMARY_PROTECTED`，可显式 `allowPrimary=true` 解锁搬家）与事后 `ownerOf(id) == to` 断言；
  - 支持 1 对 1 批量转移（`batchTransfer`，单笔最多 50 枚）与 1 对多团队分发（`batchTransferMany`，单笔最多 50 枚）；已通过红蓝 6 核 + Claude Opus 5.6 最高档 L2 全票盲审（4/4 APPROVE，0 REJECT，0 BLOCKER，签章 `a85bd602942a`），并在 Anubis 主网实链无覆写通过 5 项只读常量与 23 项 `eth_simulateV1` 正反攻防实测。

## .ailgns 域名市场 V2 与混合批量扫单路由 V2（Anubis，2026-12-29）

| 合约 | 地址（Anubis 链，链 ID 6714） | 部署区块 | 部署交易 |
|---|---|---|---|
| .ailgns 域名市场 V2 [`AilgnsNameMarketV2.sol`](AilgnsNameMarketV2.sol) | `0x1d33577bcb069682968b080b235841daf58d7556` | `22942397` | `0xd32b05eaa17e48c1e66da828d5c5d0786a7af6719c3d098a56e4493cfc1a732c` |
| 域名混合批量扫单路由 V2 [`AilgnsNameSweepRouterV2.sol`](AilgnsNameSweepRouterV2.sol) | `0x3ec3bc5683e3a3092264f543c98184832e015501` | `22942418` | `0xa65db1a8daccbf2af869fbd91d8cd71102d3df9a4310ebd3db77cfd06334a638` |

- 编译：solc `0.8.26+commit.8a97fa7a`，优化开启 `200 runs`，EVM 版本 `paris`；标准输入与编译产物同目录（`AilgnsNameMarketV2.standard-input.json` / `AilgnsNameMarketV2.json`、`AilgnsNameSweepRouterV2.standard-input.json` / `AilgnsNameSweepRouterV2.json`）
- 构造参数（全部 `immutable` 永久不可篡改，无管理员、不可升级、拒收原生币）：
  - `AilgnsNameMarketV2`：`nft_ = 0xBc408e9D7350967e7247C917a086Cb4ECE0Ed988`（`.ailgns` 域名 NFT）、`dai_ = 0x83fd06F0846d9D90B3016bF670Efe2E0B11cDe14`（Anubis DAI）、`feeRecipient_ = 0xEdb9C6900A11d2dd37Da6B59f3604C35A39DB1e6`（平台开发运营收款钱包）
  - `AilgnsNameSweepRouterV2`：`ailgnsMarketV2 = 0x1d33577bcb069682968b080b235841daf58d7556`（链上白名单锁定 `.ailgns` V1 `0xCb36…9A7E` + `.ailgns` V2 `0x1d33…7556` + `.lgns` V1 `0x2894…f64d`，单笔最多 20 单）
- 费率规则与安全加固：
  - 买方手续费 `BUYER_FEE_BPS = 200`（标价外另付 **2%**，较 V1 直降 1%）、卖方手续费 `SELLER_FEE_BPS = 400`（成交后从标价扣 **4%**，卖家实收 **96%**）、总费率 `TOTAL_FEE_BPS = 600`（**6%** 直达 `feeRecipient`），最低挂单价 `MIN_PRICE = 0.001 DAI`；
  - 禁用开放买单（`BIDS_DISABLED`）、禁止收款钱包自买（`FEE_RECIPIENT_BUY`）、挂单期限严格不超过域名到期日（`NAME_EXPIRING`）、托管时自动清零指向地址且撤单/成交自动恢复指向、通过 `activeSellOrder` 槽位防过期重注误没收；
  - 已通过六模型盲审门禁全票通过（GPT-6.3 Astra / Claude Fable 5.2 / Gemini 4 Carbon / Claude Sonnet 5.6 / Claude Opus 5.6 终审盖章 `f2aeb119be47`），并在 Anubis 主网完成 39 步 `eth_simulateV1` 正反攻防与 V1+V2 混合扫单验证及部署后链上常量只读核验。
