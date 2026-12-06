// 🚀 Anubis + 全网六链超级 DEX 聚合闪兑 & 美股专区（#/stocks & #/stocks/coins，0.3% 平台费，排除 AiLGNS / LGNS）
// - 六链合一：
//     1) Anubis 链（6714）：多池/多 DEX 实时比价聚合（RocketSwap V2 × 3 稳定币基准 + RocketSwap V3 0.3%/0.05% + AiSwap V2），执行直连 UniversalRouter（0x8DF6...0257）原子收 0.3% 稳定币费
//     2) Base（8453）/ BSC 币安链（56）/ Ethereum 以太坊（1）/ Arbitrum（42161）/ Polygon（137）：经本站边缘接口 /api/agg 并行比价 币安 Web3 + OKX Web3 + OpenOcean + KyberSwap + ParaSwap v6.2（聚合全网 400+ DEX），原生原子收 0.3% 分润，5 层安全校验 + 链上预演
// - 严格排除 AiLGNS 与 LGNS（含 Anubis 与 Polygon 合约），自动引导至本站 OTC 闪兑（#/otc/swap）或 OTC 盘口（#/otc），0 滑点免 DEX 卖税
(function () {
  "use strict";
  var A = window.AIL, W = A.wallet;

  var FEE_BPS = 30n; // 平台服务费：千分之三 = 0.3%
  var PAYEE = "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6"; // 本站收入钱包（多链同地址）
  var UR = "0x8df61e2a082f8b0bce37c81577a86803495a0257"; // RocketSwap UniversalRouter
  var PERMIT2 = "0x6efe5f61af18fde03d0058f98d4f2bea060748a4"; // RocketSwap Permit2
  var V2_ROUTER = "0x3e412e02b6157fbe80b6c6697f3ce1142e629019"; // RocketSwap V2 Router02
  var V2_FACTORY = "0xaf6f4e641c86a25518509bc840051a8652af598a"; // RocketSwap V2 Factory
  var V3_FACTORY = "0xbf1b0e9878e782c799010454c1a65acd334f666f"; // RocketSwap V3 Factory
  var V3_QUOTER = "0xf6e8378bac869885c6dc9d233ddc4e46392e44de"; // RocketSwap V3 QuoterV2
  var AISWAP_FAC = "0x431c87b1ec15cb955c60262bd4d2ce798281e501"; // 本站 AiSwap V2 Factory
  var AISWAP_RTR = "0x477abc5b8f2de7bf50e0728a44707ca0c670a982"; // 本站 AiSwap V2 Router
  var NATIVE_ADDR = "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee";
  var ZERO_ADDR = "0x0000000000000000000000000000000000000000";
  var ADDR_SENDER = "0x0000000000000000000000000000000000000001";
  var ADDR_THIS = "0x0000000000000000000000000000000000000002";
  var CONTRACT_BAL = 1n << 255n;
  var MAX_U160 = (1n << 160n) - 1n; // 仅用于输入数量防溢出校验；授权一律按当次数量精确限额，绝不默认无限授权
  var EVM_ROUTERS = {
    kyber: ["0x6131b5fae19ea4f9d964eac0408e4408b66337b5"],
    para: ["0x6a000f20005980200259b80c5102003040001068"],
    openocean: ["0x6352a56caadc4f1e25cd6c75970fa768a3304e64", "0xde1111111166ba8608ead8f835284079722c05d7"]
  };
  var EVM_DYN_VIAS = { binance: 1, okx: 1 };
  var ETH_ZERO_RESET_TOKENS = { "0xdac17f958d2ee523a2206206994597c13d831ec7": 1 }; // 以太坊 USDT：旧额度非 0 改额前需先归 0
  var PERMIT2_TTL_SEC = 1800; // Permit2 路由当次授权有效期 30 分钟
  var QUOTE_TTL_MS = 45000; // 页面报价有效期 45 秒，超期自动刷新并要求重新确认

  // 严格排除 AiLGNS 与 LGNS（含 Anubis 与 Polygon 合约）
  var BLOCKED = {
    "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb": { sym: "AiLGNS", href: "#/otc/swap", lb: "去 OTC 闪兑 ›" },
    "0x4d1d808a081fdac440703b3765fc61f8028c06b8": { sym: "LGNS", href: "#/otc/swap", lb: "去 OTC 闪兑 ›" },
    "0xeb51d9a39ad5eef215dc0bf39a8821ff804a0f01": { sym: "LGNS (Polygon)", href: "#/otc", lb: "去 OTC 市场 ›" }
  };

  var SEL = {
    balanceOf: "0x70a08231",
    allowance: "0xdd62ed3e",
    approve: "0x095ea7b3",
    symbol: "0x95d89b41",
    decimals: "0x313ce567",
    getPair: "0xe6a43905",
    getPool: "0x1698ee82",
    p2Allow: "0x927da105",
    p2Approve: "0x87517c45",
    getAmountsOut: "0xd06ca61f",
    quoteV3Single: "0xc6a5026a",
    execute: "0x3593564c"
  };

  // ---------- 六大网络配置（按全球 DEX 交易量排序：Anubis 主场 + Base / BSC / 以太坊 / Arbitrum / Polygon）----------
  var NET_ORDER = ["anubis", "base", "bsc", "ethereum", "arbitrum", "polygon"];
  var NETS = {
    anubis:   { k: "anubis",   name: "Anubis",   cn: "Anubis 链",   sub: "多池聚合",   dot: "#7c3aed", gas: "DAI", gasKeep: 50000000000000000n, gasStr: "0.05 DAI",  exp: "#/scan",                  badge: "Anubis 多池聚合", hSub: "RocketSwap V2/V3 · AiSwap 智能比价（不含 AiLGNS / LGNS）· 0.3%" },
    base:     { k: "base",     name: "Base",     cn: "Base 链",     sub: "5路超级聚合", dot: "#0052ff", gas: "ETH", gasKeep: 400000000000000n,   gasStr: "0.0004 ETH",exp: "https://basescan.org",    badge: "5 路 DEX 聚合",   hSub: "币安 Web3 · OKX · OpenOcean · Kyber · ParaSwap 并行比价（Aerodrome · Uniswap 等）· 0.3%" },
    bsc:      { k: "bsc",      name: "BSC",      cn: "BSC 币安链",  sub: "5路超级聚合", dot: "#eab308", gas: "BNB", gasKeep: 5000000000000000n,  gasStr: "0.005 BNB", exp: "https://bscscan.com",     badge: "5 路 DEX 聚合",   hSub: "币安 Web3 · OKX · OpenOcean · Kyber · ParaSwap 并行比价（PancakeSwap · Uniswap 等）· 0.3%" },
    ethereum: { k: "ethereum", name: "以太坊",   cn: "以太坊主网",  sub: "5路超级聚合", dot: "#2563eb", gas: "ETH", gasKeep: 4000000000000000n,  gasStr: "0.004 ETH", exp: "https://etherscan.io",    badge: "5 路 DEX 聚合",   hSub: "币安 Web3 · OKX · OpenOcean · Kyber · ParaSwap 并行比价（Uniswap · Curve · Balancer 等）· 0.3%" },
    arbitrum: { k: "arbitrum", name: "Arbitrum", cn: "Arbitrum 链", sub: "5路超级聚合", dot: "#28a0f0", gas: "ETH", gasKeep: 400000000000000n,   gasStr: "0.0004 ETH",exp: "https://arbiscan.io",     badge: "5 路 DEX 聚合",   hSub: "币安 Web3 · OKX · OpenOcean · Kyber · ParaSwap 并行比价（Uniswap · Camelot · GMX 等）· 0.3%" },
    polygon:  { k: "polygon",  name: "Polygon",  cn: "Polygon 链",  sub: "5路超级聚合", dot: "#8b5cf6", gas: "POL", gasKeep: 50000000000000000n, gasStr: "0.05 POL",  exp: "https://polygonscan.com", badge: "5 路 DEX 聚合",   hSub: "币安 Web3 · OKX · OpenOcean · Kyber · ParaSwap 并行比价（QuickSwap · Uniswap 等）· 0.3%" }
  };

  // 各链结算币种配置
  var PAYS_BY_NET = {
    anubis: {
      keys: ["DAI", "USDT", "LZUSDT"],
      map: {
        DAI:    { k: "DAI",    sym: "DAI",     tag: "DAI",       addr: "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14", d: 18, native: true,  cls: "dai" },
        USDT:   { k: "USDT",   sym: "USDT",    tag: "USDT 桥接", addr: "0xdfb6a28bc6dc51fed17c27c880f2c66cdd040a3e", d: 6,  native: false, cls: "usdt" },
        LZUSDT: { k: "LZUSDT", sym: "USDT·LZ", tag: "LZ-USDT",   addr: "0xa0bd8b3d33718f623c5c1f1551b5b069f6a4f127", d: 6,  native: false, cls: "usdt" }
      }
    },
    base: {
      keys: ["USDC", "USDT", "ETH", "DAI"],
      map: {
        USDC: { k: "USDC", sym: "USDC", tag: "USDC", addr: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913", d: 6,  native: false, cls: "usdc" },
        USDT: { k: "USDT", sym: "USDT", tag: "USDT", addr: "0xfde4c96c8593536e31f229ea8f37b2ada2699bb2", d: 6,  native: false, cls: "usdt" },
        ETH:  { k: "ETH",  sym: "ETH",  tag: "ETH",  addr: NATIVE_ADDR,                                  d: 18, native: true,  cls: "eth" },
        DAI:  { k: "DAI",  sym: "DAI",  tag: "DAI",  addr: "0x50c5725949a6f0c72e6c4a641f24049a917db0cb", d: 18, native: false, cls: "dai" }
      }
    },
    bsc: {
      keys: ["USDT", "USDC", "BNB"],
      map: {
        USDT: { k: "USDT", sym: "USDT", tag: "USDT", addr: "0x55d398326f99059ff775485246999027b3197955", d: 18, native: false, cls: "usdt" },
        USDC: { k: "USDC", sym: "USDC", tag: "USDC", addr: "0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d", d: 18, native: false, cls: "usdc" },
        BNB:  { k: "BNB",  sym: "BNB",  tag: "BNB",  addr: NATIVE_ADDR,                                  d: 18, native: true,  cls: "bnb" }
      }
    },
    ethereum: {
      keys: ["USDT", "USDC", "DAI", "ETH"],
      map: {
        USDT: { k: "USDT", sym: "USDT", tag: "USDT", addr: "0xdac17f958d2ee523a2206206994597c13d831ec7", d: 6,  native: false, cls: "usdt" },
        USDC: { k: "USDC", sym: "USDC", tag: "USDC", addr: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48", d: 6,  native: false, cls: "usdc" },
        DAI:  { k: "DAI",  sym: "DAI",  tag: "DAI",  addr: "0x6b175474e89094c44da98b954eedeac495271d0f", d: 18, native: false, cls: "dai" },
        ETH:  { k: "ETH",  sym: "ETH",  tag: "ETH",  addr: NATIVE_ADDR,                                  d: 18, native: true,  cls: "eth" }
      }
    },
    arbitrum: {
      keys: ["USDT", "USDC", "ETH", "DAI"],
      map: {
        USDT: { k: "USDT", sym: "USDT", tag: "USDT", addr: "0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9", d: 6,  native: false, cls: "usdt" },
        USDC: { k: "USDC", sym: "USDC", tag: "USDC", addr: "0xaf88d065e77c8cc2239327c5edb3a432268e5831", d: 6,  native: false, cls: "usdc" },
        ETH:  { k: "ETH",  sym: "ETH",  tag: "ETH",  addr: NATIVE_ADDR,                                  d: 18, native: true,  cls: "eth" },
        DAI:  { k: "DAI",  sym: "DAI",  tag: "DAI",  addr: "0xda10009cbd5d07dd0cecc66161fc93d7c9000da1", d: 18, native: false, cls: "dai" }
      }
    },
    polygon: {
      keys: ["USDT", "USDC", "DAI", "POL"],
      map: {
        USDT: { k: "USDT", sym: "USDT", tag: "USDT", addr: "0xc2132d05d31c914a87c6611c10748aeb04b58e8f", d: 6,  native: false, cls: "usdt" },
        USDC: { k: "USDC", sym: "USDC", tag: "USDC", addr: "0x3c499c542cef5e3811e1192ce70d8cc03d5c3359", d: 6,  native: false, cls: "usdc" },
        DAI:  { k: "DAI",  sym: "DAI",  tag: "DAI",  addr: "0x8f3cf7ad23cd3cadbd9735aff958023239c6a063", d: 18, native: false, cls: "dai" },
        POL:  { k: "POL",  sym: "POL",  tag: "POL",  addr: NATIVE_ADDR,                                  d: 18, native: true,  cls: "pol" }
      }
    }
  };
  var DAI_ADDR = PAYS_BY_NET.anubis.map.DAI.addr;
  var OLD_USDT = PAYS_BY_NET.anubis.map.USDT.addr;
  var LZ_USDT = PAYS_BY_NET.anubis.map.LZUSDT.addr;
  var ANUBIS_STABLE = {};
  ANUBIS_STABLE[DAI_ADDR] = 1; ANUBIS_STABLE[OLD_USDT] = 1; ANUBIS_STABLE[LZ_USDT] = 1;

  // ---------- 全量各链严选标的（全部已链上验证）----------
  var ASSETS_BY_NET = {
    anubis: [
      // —— 15 只 Ondo 映射美股 ——
      { id: "nvda",   sym: "NVDAon",  short: "NVDA",  cn: "英伟达",     en: "NVIDIA",       group: "stock", hot: 1, bg: "#15803d", addr: "0xcc1b7bc3ddec73986c63e878c7c81e614d030a5d", d: 18, kind: "v2", pool: "0xbf8d0e1fae298696fa4f1b9be6e9dfb1c9edd4d7", fee: 0,    base: "lz",  tax: 0 },
      { id: "tsla",   sym: "TSLAon",  short: "TSLA",  cn: "特斯拉",     en: "Tesla",        group: "stock", hot: 1, bg: "#dc2626", addr: "0x2700fdffbbc8be673e80b7faf8a302f5b5196c90", d: 18, kind: "v3", pool: "0x6f9eee6e7e7d8ea579f5fcbef013cd35e3f326c3", fee: 3000, base: "lz",  tax: 0 },
      { id: "aapl",   sym: "AAPLon",  short: "AAPL",  cn: "苹果",       en: "Apple",        group: "stock", hot: 1, bg: "#334155", addr: "0xc6d0778718d40f31422e60f25299a04878e8d9c2", d: 18, kind: "v3", pool: "0x7cfc00299a3234b04a4ea869c8d082370b5c01b3", fee: 3000, base: "lz",  tax: 0 },
      { id: "spcx",   sym: "SPCXon",  short: "SPCX",  cn: "SpaceX",     en: "SpaceX",       group: "stock", hot: 1, bg: "#1e3a8a", addr: "0x4ab3dab17a8607f874cd9987ee57fc972bee8d04", d: 18, kind: "v2", pool: "0x903eb7db5bb81d3f7d48f0e766fdfff71f46b8a8", fee: 0,    base: "lz",  tax: 0 },
      { id: "googl",  sym: "GOOGLon", short: "GOOG",  cn: "谷歌",       en: "Alphabet",     group: "stock", hot: 1, bg: "#2563eb", addr: "0xa37e25c021851f49a14f3490be2c410b8a2226f8", d: 18, kind: "v3", pool: "0x1f53510ecc2b657d4901ab21d76577633611e09b", fee: 3000, base: "lz",  tax: 0 },
      { id: "msft",   sym: "MSFTon",  short: "MSFT",  cn: "微软",       en: "Microsoft",    group: "stock", hot: 1, bg: "#0284c7", addr: "0xc8fa84483eebf11f2a7f61acc0417e84e7043845", d: 18, kind: "v3", pool: "0x643b73ba42447eb94aabfb67d0b5a6e5176d8a6a", fee: 3000, base: "lz",  tax: 0 },
      { id: "amd",    sym: "AMDon",   short: "AMD",   cn: "超威 AMD",   en: "AMD",          group: "stock", hot: 1, bg: "#b91c1c", addr: "0x7c2ff3733683817b66834b29562a6af4a70ef7f9", d: 18, kind: "v3", pool: "0x9a31218eb4825da2f57f4cbf71b9521b421537bc", fee: 3000, base: "lz",  tax: 0 },
      { id: "intc",   sym: "INTCon",  short: "INTC",  cn: "英特尔",     en: "Intel",        group: "stock", hot: 1, bg: "#1d4ed8", addr: "0x7c29ce7aaa51c3cc671805449a79078d926babc3", d: 18, kind: "v3", pool: "0x764d957d1b090d7cdbc811aec2243fc1f39dec90", fee: 3000, base: "lz",  tax: 0 },
      { id: "crcl",   sym: "CRCLon",  short: "CRCL",  cn: "Circle",     en: "Circle",       group: "stock", hot: 0, bg: "#0d9488", addr: "0xd578d5f983da24f27f5506fa5285ee54778ac8ff", d: 18, kind: "v3", pool: "0x6b042ce125f6028526898a617d59082c43c3ff66", fee: 3000, base: "lz",  tax: 0 },
      { id: "mrna",   sym: "MRNAon",  short: "MRNA",  cn: "莫德纳",     en: "Moderna",      group: "stock", hot: 0, bg: "#0369a1", addr: "0x551f93186cc1a123481b7bbc11d056a899d7b9e1", d: 18, kind: "v3", pool: "0x3c34d81402221f7e24732b9659593a1695b2cd60", fee: 3000, base: "lz",  tax: 0 },
      { id: "mu",     sym: "MUon",    short: "MU",    cn: "美光",       en: "Micron",       group: "stock", hot: 0, bg: "#4f46e5", addr: "0x567c7f4587532ff4645d46c2546e80ade6782b12", d: 18, kind: "v3", pool: "0xb61dc1ecdc03d7e403a1ccda9815f9229a37bb9c", fee: 3000, base: "lz",  tax: 0 },
      { id: "gme",    sym: "GMEon",   short: "GME",   cn: "游戏驿站",   en: "GameStop",     group: "stock", hot: 0, bg: "#e11d48", addr: "0x033815b275eda321bccfa5487728cbc7f87beb20", d: 18, kind: "v3", pool: "0x734697b518208800d16c2ff98f3b39871ff33f70", fee: 3000, base: "lz",  tax: 0 },
      { id: "nflx",   sym: "NFLXon",  short: "NFLX",  cn: "奈飞",       en: "Netflix",      group: "stock", hot: 0, bg: "#991b1b", addr: "0xa77609896bb3d6d4db05d06c957cb0c611f58f31", d: 18, kind: "v3", pool: "0xf2c1ea59577176d3fccc19ea99da7dd07dd37159", fee: 3000, base: "lz",  tax: 0 },
      { id: "sndk",   sym: "SNDKon",  short: "SNDK",  cn: "闪迪",       en: "SanDisk",      group: "stock", hot: 0, bg: "#7c3aed", addr: "0x51dbea18a37b503c1207b6b6ceb678182f72a91e", d: 18, kind: "v3", pool: "0xb5b8d609cf6efbd69e351f0ab627b8174563e221", fee: 3000, base: "lz",  tax: 0 },
      { id: "mstr",   sym: "MSTRon",  short: "MSTR",  cn: "微策略",     en: "Strategy",     group: "stock", hot: 0, bg: "#c2410c", addr: "0x0dfd1c436ddcafe468eea8d67e47a5bb315f389c", d: 18, kind: "v3", pool: "0x60d0f4394c8e7d0f72016779885311bb36398a1d", fee: 3000, base: "lz",  tax: 0 },
      // —— 6 只主流币与黄金 ——
      { id: "wbtc",   sym: "WBTC",    short: "BTC",   cn: "比特币",     en: "Wrapped BTC",  group: "major", hot: 1, bg: "#d97706", addr: "0x287a0e98fec5c41fbaf53b63882a602a24d21640", d: 8,  kind: "v2", pool: "0x32f8fc097059dfb864abaedccf14685a342090e4", fee: 0,    base: "lz",  tax: 0 },
      { id: "eth",    sym: "ETH",     short: "ETH",   cn: "以太坊",     en: "Ethereum",     group: "major", hot: 1, bg: "#4f46e5", addr: "0xca326ae4fe47d07e7d20421170dadacd92ed694c", d: 18, kind: "v2", pool: "0xb300517edddc428ca9da0816310beb423c61371b", fee: 0,    base: "dai", tax: 0 },
      { id: "bnb",    sym: "BNB",     short: "BNB",   cn: "币安币",     en: "Bridged BNB",  group: "major", hot: 1, bg: "#ca8a04", addr: "0x699d13487ed6b78953da2750887b58ef738f9636", d: 18, kind: "v2", pool: "0x32a56994c3c26281a3e10f3a5bfd217acb5e901e", fee: 0,    base: "dai", tax: 0 },
      { id: "pol",    sym: "POL",     short: "POL",   cn: "Polygon",    en: "Bridged POL",  group: "major", hot: 0, bg: "#7e22ce", addr: "0x72cf15f74657bb00dd1d8dd475248dee644f689a", d: 18, kind: "v2", pool: "0xf8fb91118b49c05e43ad2b6d1ba91ce19ac0818f", fee: 0,    base: "dai", tax: 0 },
      { id: "usdc",   sym: "USDC",    short: "USDC",  cn: "美元稳定币", en: "Bridged USDC", group: "major", hot: 1, bg: "#2563eb", addr: "0x7dd9c7cbc32df500fa3c06fd60cd62c4e97b2eef", d: 6,  kind: "v2", pool: "0x02fece8875b5f00561d883289794b46dc94dfe92", fee: 0,    base: "dai", tax: 0 },
      { id: "paxg",   sym: "PAXG",    short: "GOLD",  cn: "黄金",       en: "PAX Gold",     group: "major", hot: 1, bg: "#b45309", addr: "0x7a0b1fa85d1e89116256d5250d4c368d752c3e79", d: 18, kind: "v2", pool: "0x306c616022a76c72772b2cb5fe9293d26d62a7e5", fee: 0,    base: "lz",  tax: 0 },
      // —— 14 只 RocketSwap 生态币 ——
      { id: "rm",     sym: "RM",      short: "RM",    cn: "Rome",       en: "Rome",         group: "eco",   hot: 1, bg: "#be123c", addr: "0x2e045e1380f5f5b6e7550328910a7377c9fce59d", d: 9,  kind: "v2", pool: "0x8cbabf4e076baaad295fd32b3249e7f9d812b9c5", fee: 0,    base: "old", tax: 30 },
      { id: "adao2",  sym: "ADAO2",   short: "ADAO",  cn: "Anubis DAO2",en: "Anubis DAO2",  group: "eco",   hot: 1, bg: "#6d28d9", addr: "0x7a242e5815c9b406dab597388f33c83bb0caa79e", d: 9,  kind: "v2", pool: "0xb49e0c3685d9c0a4e4fdf1f56cf567de77b73a0f", fee: 0,    base: "old", tax: 11 },
      { id: "glgns",  sym: "gLGNS",   short: "gLG",   cn: "治理 LGNS",  en: "Gov LGNS",     group: "eco",   hot: 1, bg: "#7c3aed", addr: "0xf140a92c156e76f5a1d3d6f96284b250330f8f4c", d: 18, kind: "v2", pool: "0x8c4ea5dac01e2e8fb67f50201aa2e10a6949c58d", fee: 0,    base: "dai", tax: 2 },
      { id: "got",    sym: "GOT",     short: "GOT",   cn: "Golden Pact",en: "GOLDEN PACT",  group: "eco",   hot: 0, bg: "#b45309", addr: "0x90bc71d80923f85c1d73f60bd462fbf512a3558f", d: 9,  kind: "v2", pool: "0x813a08e26c33e72268968e4550c28990faa2d823", fee: 0,    base: "old", tax: 30 },
      { id: "a",      sym: "A",       short: "A",     cn: "Bridged A",  en: "Bridged A",    group: "eco",   hot: 1, bg: "#0f766e", addr: "0xa921267c56b3a57696d6fd7949c9fad0a8e0c177", d: 18, kind: "v2", pool: "0xda24d74aa53c68911648b90a23517f8a92d3e730", fee: 0,    base: "dai", tax: 0 },
      { id: "gd",     sym: "GD",      short: "GD",    cn: "角斗士",     en: "Gladiator",    group: "eco",   hot: 0, bg: "#9a3412", addr: "0x21b6b0b3fab224921d3054d187e324a673411b4c", d: 18, kind: "v2", pool: "0x5c4e917a8877a752bdf54b81a6cbd2c6e61da2aa", fee: 0,    base: "old", tax: 3 },
      { id: "ves",    sym: "VES",     short: "VES",   cn: "VEST Coin",  en: "VEST Coin",    group: "eco",   hot: 0, bg: "#0369a1", addr: "0xde25bcbf9717e4551801312b04b1a9f3c508ef75", d: 9,  kind: "v2", pool: "0x7e634f7fa12658a80f609cf206634b05a257808f", fee: 0,    base: "old", tax: 33 },
      { id: "gwkey",  sym: "GWKEY",   short: "GWK",   cn: "治理 WKEY",  en: "Gov WKEY",     group: "eco",   hot: 0, bg: "#4338ca", addr: "0xcb1f55dc842f22e5f1ffcfde83c24b068c887eca", d: 18, kind: "v2", pool: "0x5ee094d77791956a975c9a64a73ce104d5efb5f1", fee: 0,    base: "old", tax: 4 },
      { id: "aug",    sym: "AUG",     short: "AUG",   cn: "Aurum Gov",  en: "AURUM GOV",    group: "eco",   hot: 0, bg: "#a16207", addr: "0x5df8fd82020d7e128f4006bf91465987b1dea57f", d: 18, kind: "v2", pool: "0x1c208b7b3b9cc435b490ca07c51a80e10dbb68a5", fee: 0,    base: "old", tax: 2 },
      { id: "oft",    sym: "OFT",     short: "OFT",   cn: "Off The Feed",en: "OFF THE FEED",group: "eco",   hot: 0, bg: "#059669", addr: "0x90ba17416946622b37a833580aaebb2512558858", d: 18, kind: "v2", pool: "0x5d064ebe2d7f46a11f4e238b75cb9588eb8120b1", fee: 0,    base: "dai", tax: 0 },
      { id: "flgns",  sym: "fLGNS",   short: "fLG",   cn: "Fun Longinus",en: "Fun Longinus",group: "eco",   hot: 0, bg: "#db2777", addr: "0xffffbe730e2cde54d8928d36f547e41deb66aaaa", d: 18, kind: "v2", pool: "0xb4d6674f47a93b17588908aa2e7c6cb3dceb046a", fee: 0,    base: "dai", tax: 3 },
      { id: "sweets", sym: "Sweets",  short: "SWT",   cn: "Sweets",     en: "Sweets",       group: "eco",   hot: 0, bg: "#e11d48", addr: "0x2654d71e897d769dab854d9dc00b3165716f3fa7", d: 18, kind: "v2", pool: "0x9f831816b32fe71971b00634bdd75e1071eac653", fee: 0,    base: "old", tax: 5 },
      { id: "muse",   sym: "MUSE",    short: "MUSE",  cn: "AUMMUSE",    en: "AUMMUSE",      group: "eco",   hot: 0, bg: "#6366f1", addr: "0x4a70b520451fb4fdb507cee569642c1b5a1a78a0", d: 18, kind: "v2", pool: "0x3a6e4181133b6100458b1ff0f8b574719380c789", fee: 0,    base: "dai", tax: 5 },
      { id: "vst",    sym: "VST",     short: "VST",   cn: "VEST Token", en: "VEST Token",   group: "eco",   hot: 0, bg: "#0284c7", addr: "0x2241691acf995f0fd64a014ca0abf6027c116992", d: 18, kind: "v2", pool: "0xf4ffaecbe3c436c9bf2f28b6cfbbbbacc9dbef42", fee: 0,    base: "old", tax: 2 }
    ],
    bsc: [
      { id: "sol",  sym: "SOL",  short: "SOL",  cn: "索拉纳",     en: "Solana (BSC)",  group: "hot",   bg: "#7c3aed", addr: "0x570a5d26f7765ecb712c0924e4de545b89fd43df", d: 18, tax: 0 },
      { id: "bnb",  sym: "BNB",  short: "BNB",  cn: "币安币",     en: "BNB Native",    group: "hot",   bg: "#ca8a04", addr: NATIVE_ADDR,                                  d: 18, tax: 0, native: true },
      { id: "btcb", sym: "BTCB", short: "BTC",  cn: "比特币",     en: "Bitcoin (BSC)", group: "hot",   bg: "#d97706", addr: "0x7130d2a12b9bcbfae4f2634d864a1ee1ce3ead9c", d: 18, tax: 0 },
      { id: "eth",  sym: "ETH",  short: "ETH",  cn: "以太坊",     en: "Ethereum (BSC)",group: "hot",   bg: "#4f46e5", addr: "0x2170ed0880ac9a755fd29b2688956bd959f933f8", d: 18, tax: 0 },
      { id: "cake", sym: "CAKE", short: "CAKE", cn: "薄饼币",     en: "PancakeSwap",   group: "hot",   bg: "#0891b2", addr: "0x0e09fabb73bd3ade0a17ecc321fd13a19e81ce82", d: 18, tax: 0 },
      { id: "xrp",  sym: "XRP",  short: "XRP",  cn: "瑞波币",     en: "XRP (BSC)",     group: "hot",   bg: "#334155", addr: "0x1d2f0da169ceb9fc7b3144628db156f3f6c60dbe", d: 18, tax: 0 },
      { id: "doge", sym: "DOGE", short: "DOGE", cn: "狗狗币",     en: "Dogecoin",      group: "alt",   bg: "#b45309", addr: "0xba2ae424d960c26247dd6c32edc70b295c744c43", d: 8,  tax: 0 },
      { id: "ada",  sym: "ADA",  short: "ADA",  cn: "艾达币",     en: "Cardano",       group: "alt",   bg: "#1d4ed8", addr: "0x3ee2200efb3400fabb9aacf31297cbdd1d435d47", d: 18, tax: 0 },
      { id: "link", sym: "LINK", short: "LINK", cn: "预言机",     en: "Chainlink",     group: "alt",   bg: "#2563eb", addr: "0xf8a0bf9cf54bb92f17374d9e9a321e6a111a51bd", d: 18, tax: 0 },
      { id: "uni",  sym: "UNI",  short: "UNI",  cn: "Uniswap",    en: "Uniswap",       group: "alt",   bg: "#db2777", addr: "0xbf5140a22578168fd562dccf235e5d43a02ce9b1", d: 18, tax: 0 },
      { id: "usdc", sym: "USDC", short: "USDC", cn: "美元稳定币", en: "USD Coin",      group: "stable",bg: "#2563eb", addr: "0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d", d: 18, tax: 0 },
      { id: "dai",  sym: "DAI",  short: "DAI",  cn: "DAI 稳定币", en: "DAI (BSC)",     group: "stable",bg: "#d97706", addr: "0x1af3f329e8be154074d8769d1ffa4ee058b1dbc3", d: 18, tax: 0 }
    ],
    polygon: [
      { id: "pol",   sym: "POL",   short: "POL",  cn: "Polygon",    en: "POL Native",   group: "hot",    bg: "#7c3aed", addr: NATIVE_ADDR,                                  d: 18, tax: 0, native: true },
      { id: "weth",  sym: "WETH",  short: "ETH",  cn: "以太坊",     en: "Wrapped ETH",  group: "hot",    bg: "#4f46e5", addr: "0x7ceb23fd6bc0add59e62ac25578270cff1b9f619", d: 18, tax: 0 },
      { id: "wbtc",  sym: "WBTC",  short: "BTC",  cn: "比特币",     en: "Wrapped BTC",  group: "hot",    bg: "#d97706", addr: "0x1bfd67037b42cf73acf2047067bd4f2c47d9bfd6", d: 8,  tax: 0 },
      { id: "usdc",  sym: "USDC",  short: "USDC", cn: "美元稳定币", en: "Native USDC",  group: "stable", bg: "#2563eb", addr: "0x3c499c542cef5e3811e1192ce70d8cc03d5c3359", d: 6,  tax: 0 },
      { id: "dai",   sym: "DAI",   short: "DAI",  cn: "DAI 稳定币", en: "DAI (Polygon)",group: "stable", bg: "#d97706", addr: "0x8f3cf7ad23cd3cadbd9735aff958023239c6a063", d: 18, tax: 0 },
      { id: "link",  sym: "LINK",  short: "LINK", cn: "预言机",     en: "Chainlink",    group: "alt",    bg: "#2563eb", addr: "0x53e0bca35ec356bd5dddfebbd1fc0fd03fabad39", d: 18, tax: 0 },
      { id: "aave",  sym: "AAVE",  short: "AAVE", cn: "AAVE 借贷",  en: "Aave",         group: "alt",    bg: "#0d9488", addr: "0xd6df932a45c0f255f85145f286ea0b292b21c90b", d: 18, tax: 0 },
      { id: "uni",   sym: "UNI",   short: "UNI",  cn: "Uniswap",    en: "Uniswap",      group: "alt",    bg: "#db2777", addr: "0xb33eaad8d922b1083446dc23f610c2567fb5180f", d: 18, tax: 0 },
      { id: "quick", sym: "QUICK", short: "QCK",  cn: "QuickSwap",  en: "QuickSwap",    group: "alt",    bg: "#0284c7", addr: "0xb5c064f955d8e7f38fe0460c556a72987494ee17", d: 18, tax: 0 }
    ],
    ethereum: [
      { id: "eth",  sym: "ETH",  short: "ETH",  cn: "以太坊",     en: "Ethereum",   group: "hot",    bg: "#4f46e5", addr: NATIVE_ADDR,                                  d: 18, tax: 0, native: true },
      { id: "wbtc", sym: "WBTC", short: "BTC",  cn: "比特币",     en: "Wrapped BTC",group: "hot",    bg: "#d97706", addr: "0x2260fac5e5542a773aa44fbcfedf7c193bc2c599", d: 8,  tax: 0 },
      { id: "paxg", sym: "PAXG", short: "GOLD", cn: "黄金",       en: "PAX Gold",   group: "hot",    bg: "#b45309", addr: "0x45804880de22913dafe09f4980848ece6ecbaf78", d: 18, tax: 0 },
      { id: "ondo", sym: "ONDO", short: "ONDO", cn: "Ondo RWA",   en: "Ondo",       group: "hot",    bg: "#0f766e", addr: "0xfaba6f8e4a5e8ab82f62fe7c39859fa577269be3", d: 18, tax: 0 },
      { id: "link", sym: "LINK", short: "LINK", cn: "预言机",     en: "Chainlink",  group: "alt",    bg: "#2563eb", addr: "0x514910771af9ca656af840dff83e8264ecf986ca", d: 18, tax: 0 },
      { id: "uni",  sym: "UNI",  short: "UNI",  cn: "Uniswap",    en: "Uniswap",    group: "alt",    bg: "#db2777", addr: "0x1f9840a85d5af5bf1d1762f925bdaddc4201f984", d: 18, tax: 0 },
      { id: "aave", sym: "AAVE", short: "AAVE", cn: "AAVE 借贷",  en: "Aave",       group: "alt",    bg: "#0d9488", addr: "0x7fc66500c84a76ad7e9c93437bfc5ac33e2ddae9", d: 18, tax: 0 },
      { id: "pepe", sym: "PEPE", short: "PEPE", cn: "佩佩蛙",     en: "Pepe",       group: "alt",    bg: "#15803d", addr: "0x6982508145454ce325ddbe47a25d4ec3d2311933", d: 18, tax: 0 },
      { id: "shib", sym: "SHIB", short: "SHIB", cn: "柴犬币",     en: "Shiba Inu",  group: "alt",    bg: "#ea580c", addr: "0x95ad61b0a150d79219dcf64e1e6cc01f0b64c4ce", d: 18, tax: 0 },
      { id: "usdc", sym: "USDC", short: "USDC", cn: "美元稳定币", en: "USD Coin",   group: "stable", bg: "#2563eb", addr: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48", d: 6,  tax: 0 },
      { id: "dai",  sym: "DAI",  short: "DAI",  cn: "DAI 稳定币", en: "DAI",        group: "stable", bg: "#d97706", addr: "0x6b175474e89094c44da98b954eedeac495271d0f", d: 18, tax: 0 }
    ],
    base: [
      { id: "eth",     sym: "ETH",     short: "ETH",  cn: "以太坊",      en: "ETH Native",       group: "hot",    bg: "#4f46e5", addr: NATIVE_ADDR,                                  d: 18, tax: 0, native: true },
      { id: "cbbtc",   sym: "cbBTC",   short: "BTC",  cn: "Coinbase BTC",en: "Coinbase BTC",     group: "hot",    bg: "#d97706", addr: "0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf", d: 8,  tax: 0 },
      { id: "aero",    sym: "AERO",    short: "AERO", cn: "Aerodrome",   en: "Aerodrome",        group: "hot",    bg: "#0052ff", addr: "0x940181a94a35a4569e4529a3cdfb74e38fd98631", d: 18, tax: 0 },
      { id: "virtual", sym: "VIRTUAL", short: "VIRT", cn: "Virtuals AI", en: "Virtuals Protocol",group: "hot",    bg: "#0d9488", addr: "0x0b3e328455c4059eeb9e3f84b5543f74e24e7e1b", d: 18, tax: 0 },
      { id: "brett",   sym: "BRETT",   short: "BRET", cn: "Brett Meme",  en: "Brett",            group: "hot",    bg: "#2563eb", addr: "0x532f27101965dd16442e59d40670faf5ebb142e4", d: 18, tax: 0 },
      { id: "degen",   sym: "DEGEN",   short: "DEGN", cn: "Degen",       en: "Degen",            group: "alt",    bg: "#7c3aed", addr: "0x4ed4e862860bed51a9570b96d89af5e1b0efefed", d: 18, tax: 0 },
      { id: "toshi",   sym: "TOSHI",   short: "TOSH", cn: "Toshi 猫",    en: "Toshi",            group: "alt",    bg: "#0284c7", addr: "0xac1bd2486aaf3b5c0fc3fd868558b082a531b2b4", d: 18, tax: 0 },
      { id: "cbeth",   sym: "cbETH",   short: "cETH", cn: "质押 ETH",    en: "Coinbase ETH",     group: "alt",    bg: "#1d4ed8", addr: "0x2ae3f1ec7f1f5012cfeab0185bfc7aa3cf0dec22", d: 18, tax: 0 },
      { id: "link",    sym: "LINK",    short: "LINK", cn: "预言机",      en: "Chainlink",        group: "alt",    bg: "#2563eb", addr: "0x88fb150bdc53a65fe94dea0c9ba0a6daf8c6e196", d: 18, tax: 0 },
      { id: "well",    sym: "WELL",    short: "WELL", cn: "Moonwell",    en: "Moonwell",         group: "alt",    bg: "#334155", addr: "0xa88594d404727625a9437c3f886c7643872296ae", d: 18, tax: 0 },
      { id: "usdt",    sym: "USDT",    short: "USDT", cn: "泰达稳定币",  en: "Tether USD",       group: "stable", bg: "#059669", addr: "0xfde4c96c8593536e31f229ea8f37b2ada2699bb2", d: 6,  tax: 0 },
      { id: "dai",     sym: "DAI",     short: "DAI",  cn: "DAI 稳定币",  en: "DAI (Base)",       group: "stable", bg: "#d97706", addr: "0x50c5725949a6f0c72e6c4a641f24049a917db0cb", d: 18, tax: 0 }
    ],
    arbitrum: [
      { id: "eth",  sym: "ETH",  short: "ETH",  cn: "以太坊",     en: "ETH Native",  group: "hot",    bg: "#4f46e5", addr: NATIVE_ADDR,                                  d: 18, tax: 0, native: true },
      { id: "wbtc", sym: "WBTC", short: "BTC",  cn: "比特币",     en: "Wrapped BTC", group: "hot",    bg: "#d97706", addr: "0x2f2a2543b76a4166549f7aab2e75bef0aefc5b0f", d: 8,  tax: 0 },
      { id: "arb",  sym: "ARB",  short: "ARB",  cn: "Arbitrum",   en: "Arbitrum",    group: "hot",    bg: "#28a0f0", addr: "0x912ce59144191c1204e64559fe8253a0e49e6548", d: 18, tax: 0 },
      { id: "gmx",  sym: "GMX",  short: "GMX",  cn: "GMX 永续",   en: "GMX",         group: "hot",    bg: "#1d4ed8", addr: "0xfc5a1a6eb076a2c7ad06ed22c90d7e710e35ad0a", d: 18, tax: 0 },
      { id: "link", sym: "LINK", short: "LINK", cn: "预言机",     en: "Chainlink",   group: "alt",    bg: "#2563eb", addr: "0xf97f4df75117a78c1a5a0dbb814af92458539fb4", d: 18, tax: 0 },
      { id: "uni",  sym: "UNI",  short: "UNI",  cn: "Uniswap",    en: "Uniswap",     group: "alt",    bg: "#db2777", addr: "0xfa7f8980b0f1e64a2062791cc3b0871572f1f7f0", d: 18, tax: 0 },
      { id: "aave", sym: "AAVE", short: "AAVE", cn: "AAVE 借贷",  en: "Aave",        group: "alt",    bg: "#0d9488", addr: "0xba5ddd1f9d7f570dc94a51479a000e3bce967196", d: 18, tax: 0 },
      { id: "rdnt", sym: "RDNT", short: "RDNT", cn: "Radiant",    en: "Radiant",     group: "alt",    bg: "#6d28d9", addr: "0x3082cc23568ea640225c2467653db90e9250aaa0", d: 18, tax: 0 },
      { id: "usdc", sym: "USDC", short: "USDC", cn: "美元稳定币", en: "Native USDC", group: "stable", bg: "#2563eb", addr: "0xaf88d065e77c8cc2239327c5edb3a432268e5831", d: 6,  tax: 0 },
      { id: "dai",  sym: "DAI",  short: "DAI",  cn: "DAI 稳定币", en: "DAI (Arb)",   group: "stable", bg: "#d97706", addr: "0xda10009cbd5d07dd0cecc66161fc93d7c9000da1", d: 18, tax: 0 }
    ]
  };

  var BY_ID = {}, BY_ADDR = {};
  function rebuildIndex(nk) {
    BY_ID[nk] = {}; BY_ADDR[nk] = {};
    ASSETS_BY_NET[nk].forEach(function (a) { BY_ID[nk][a.id] = a; BY_ADDR[nk][low(a.addr)] = a; });
  }
  NET_ORDER.forEach(rebuildIndex);

  // 页面状态
  var rid = 0, viewMode = "stocks", netKey = "anubis", dir = "buy", selId = "nvda", payKey = "DAI", amtStr = "", slipPct = 1, manualSlip = false;
  var account = null, balByNet = { anubis: {}, base: {}, bsc: {}, ethereum: {}, arbitrum: {}, polygon: {} };
  var mktByNet = { anubis: {}, base: {}, bsc: {}, ethereum: {}, arbitrum: {}, polygon: {} };
  var mktAtByNet = { anubis: 0, base: 0, bsc: 0, ethereum: 0, arbitrum: 0, polygon: 0 };
  var anubisPoolsCache = {};
  var quote = null, quoteSeq = 0, quoteTimer = null, quoting = false;
  var busy = false, pickOpen = false, pickSide = "asset", gearOpen = false, cmpOpen = null, dtOpen = false, listCat = "stock", listQ = "", lastDone = null;
  var quoteCd = 0, quoteCdTimer = null;
  var probeCache = {}, probeSeq = 0;

  // ---------- 基础工具 ----------
  function g(id) { return document.getElementById(id); }
  function low(s) { return String(s || "").toLowerCase(); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function pad(h) { return String(h).replace(/^0x/i, "").toLowerCase().padStart(64, "0"); }
  function u256(v) { return BigInt(v).toString(16).padStart(64, "0"); }
  function isAddr(s) { return /^0x[0-9a-fA-F]{40}$/.test(String(s || "").trim()); }
  function netCfg() { return NETS[netKey] || NETS.anubis; }
  function curAssets() { return ASSETS_BY_NET[netKey] || ASSETS_BY_NET.anubis; }
  function curPays() { return PAYS_BY_NET[netKey] || PAYS_BY_NET.anubis; }
  function curBal() { return balByNet[netKey]; }
  function curMkt() { return mktByNet[netKey]; }
  function asset() { return (BY_ID[netKey] && BY_ID[netKey][selId]) || curAssets()[0]; }
  function payTok() { var cp = curPays(); return cp.map[payKey] || cp.map[cp.keys[0]]; }
  function alive() { return A.isCurrent(rid) && !!g("stk-root"); }
  function isCoinsView() { return viewMode === "coins"; }
  function isAnubis() { return netKey === "anubis"; }

  function toWei(str, dec) {
    var m = /^(\d{0,14})(?:\.(\d{0,18}))?$/.exec(String(str || "").trim());
    if (!m || (!m[1] && !m[2])) return null;
    return BigInt(m[1] || "0") * 10n ** BigInt(dec) + BigInt(((m[2] || "") + "0".repeat(dec)).slice(0, dec) || "0");
  }
  function fmtWei(v, dec, dg) {
    if (v == null) return "—";
    if (v <= 0n) return "0";
    var s = v.toString().padStart(dec + 1, "0"), i = s.slice(0, s.length - dec), frac = s.slice(s.length - dec);
    var d = dg != null ? dg : (BigInt(i) >= 100n ? 2 : BigInt(i) >= 1n ? 4 : 6);
    var f = frac.slice(0, d).replace(/0+$/, "");
    if (!f && BigInt(i) === 0n && d < 8) f = frac.slice(0, Math.min(dec, 8)).replace(/0+$/, "");
    var iFmt = Number(i) >= 1000 ? Number(i).toLocaleString("en-US") : i;
    return iFmt + (f ? "." + f : "");
  }
  function fmtNumPx(p) {
    if (!p || !isFinite(p)) return "—";
    if (p >= 1000) return Math.round(p).toLocaleString("en-US");
    if (p >= 1) return Number(p).toFixed(2);
    if (p >= 0.01) return Number(p).toFixed(4);
    if (p >= 0.0001) return Number(p).toFixed(6).replace(/0+$/, "");
    return Number(p).toFixed(8).replace(/0+$/, "");
  }
  function fmtPx(p) { var s = fmtNumPx(p); return s === "—" ? "—" : "$" + s; }
  function fmtTvl(v) {
    if (!v || !isFinite(v)) return "—";
    if (v >= 1e6) return "$" + (v / 1e6).toFixed(2) + "M";
    if (v >= 1e4) return "$" + (v / 1e4).toFixed(1) + "万";
    return "$" + Math.round(v).toLocaleString("en-US");
  }
  function nice(e) {
    var m = (A.otcKit && A.otcKit.niceError) ? A.otcKit.niceError(e) : String((e && e.message) || e || "");
    if (/reject|denied|取消|拒绝|cancel/i.test(m)) return "你在钱包里取消了，这一步没有发出去，币没有动。";
    return m || "钱包没有响应，请刷新后重试。";
  }
  function say(t, bad) {
    var el = g("stk-say");
    if (el) { el.textContent = t || ""; el.className = "u2d-say" + (bad ? " bad" : t ? " on" : ""); }
  }
  function expTokenLink(addr) {
    if (isAnubis()) return '<a href="#/scan/token/' + addr + '" class="mono">' + addr.slice(0, 8) + "…" + addr.slice(-6) + "</a>";
    if (low(addr) === NATIVE_ADDR) return '<span class="mono">' + esc(netCfg().gas) + " 原生主币</span>";
    return '<a href="' + netCfg().exp + '/token/' + addr + '" target="_blank" rel="noopener" class="mono">' + addr.slice(0, 8) + "…" + addr.slice(-6) + "</a>";
  }
  function expTxHref(hash) {
    return isAnubis() ? "#/scan/tx/" + esc(hash) : netCfg().exp + "/tx/" + esc(hash);
  }
  function ensureDistinctPair(preferChangePay) {
    var a = asset(), p = payTok(), cp = curPays();
    if (low(a.addr) !== low(p.addr)) return;
    if (preferChangePay) {
      for (var i = 0; i < cp.keys.length; i++) {
        if (low(cp.map[cp.keys[i]].addr) !== low(a.addr)) { payKey = cp.keys[i]; return; }
      }
    } else {
      var list = curAssets();
      for (var j = 0; j < list.length; j++) {
        if (low(list[j].addr) !== low(p.addr)) { selId = list[j].id; return; }
      }
    }
  }
  function syncAutoSlip() {
    var a = asset();
    if (isAnubis() && dir === "sell" && a.tax > 0) {
      var need = Math.min(49, Math.max(5, a.tax + 5));
      if (!manualSlip || slipPct < need) { slipPct = need; manualSlip = false; }
    } else if (dir === "sell" && a.custom) {
      if (!manualSlip || slipPct < 3) { slipPct = 5; manualSlip = false; }
    } else if (!manualSlip || slipPct > 3) {
      slipPct = 1; manualSlip = false;
    }
  }

  // ---------- Anubis ABI 编码 + 多池/多 DEX 聚合路由 ----------
  function baseAddr(b) { return b === "dai" ? DAI_ADDR : b === "old" ? OLD_USDT : LZ_USDT; }
  function baseDec(b) { return b === "dai" ? 18 : 6; }
  function basePayKey(b) { return b === "dai" ? "DAI" : b === "old" ? "USDT" : "LZUSDT"; }
  function baseName(b) { return b === "dai" ? "DAI" : b === "old" ? "桥接 USDT" : "LZ-USDT"; }
  function stablePath(fromK, toBase) {
    if (fromK === basePayKey(toBase)) return null;
    if (toBase === "dai") return fromK === "USDT" ? [OLD_USDT, DAI_ADDR] : [LZ_USDT, OLD_USDT, DAI_ADDR];
    if (toBase === "old") return fromK === "DAI" ? [DAI_ADDR, OLD_USDT] : [LZ_USDT, OLD_USDT];
    return fromK === "DAI" ? [DAI_ADDR, OLD_USDT, LZ_USDT] : [OLD_USDT, LZ_USDT];
  }
  function tokLabel(addr) {
    if (addr === DAI_ADDR) return "DAI";
    if (addr === OLD_USDT) return "桥接 USDT";
    if (addr === LZ_USDT) return "LZ-USDT";
    return "";
  }
  function encBytes(hexNo0x) {
    var len = hexNo0x.length / 2, padBytes = Math.ceil(len / 32) * 32;
    return u256(len) + hexNo0x.padEnd(padBytes * 2, "0");
  }
  function encAddrArr(arr) { return u256(arr.length) + arr.map(pad).join(""); }
  function encBytesArr(hexItems) {
    var n = hexItems.length, offs = [], body = "", cur = n * 32;
    for (var i = 0; i < n; i++) {
      offs.push(u256(cur));
      var blk = encBytes(hexItems[i]);
      body += blk; cur += blk.length / 2;
    }
    return u256(n) + offs.join("") + body;
  }
  function encV3Path(tIn, fee, tOut) {
    return tIn.replace(/^0x/i, "").toLowerCase() + Number(fee).toString(16).padStart(6, "0") + tOut.replace(/^0x/i, "").toLowerCase();
  }
  function encV2Swap(recipient, amtIn, minOut, path, payerIsUser) {
    return pad(recipient) + u256(amtIn) + u256(minOut) + u256(160) + u256(payerIsUser ? 1 : 0) + encAddrArr(path);
  }
  function encV3Swap(recipient, amtIn, minOut, pathHex, payerIsUser) {
    return pad(recipient) + u256(amtIn) + u256(minOut) + u256(160) + u256(payerIsUser ? 1 : 0) + encBytes(pathHex);
  }
  function buildExecute(cmdsHex, inputsHex) {
    var deadline = Math.floor(Date.now() / 1000) + 1200;
    var cmdsBlk = encBytes(cmdsHex), inBlk = encBytesArr(inputsHex);
    return SEL.execute + u256(96) + u256(96 + cmdsBlk.length / 2) + u256(deadline) + cmdsBlk + inBlk;
  }
  function v2PathFor(isBuy, r, p) {
    var sp = stablePath(p.k, r.base);
    var arr = sp ? sp.concat([r.addr]) : [baseAddr(r.base), r.addr];
    return isBuy ? arr : arr.slice().reverse();
  }
  function routeLabels(isBuy, r, p) {
    var sp = stablePath(p.k, r.base);
    var arr = (sp ? sp.map(tokLabel) : [tokLabel(baseAddr(r.base))]).concat([r.sym]);
    return isBuy ? arr : arr.slice().reverse();
  }
  function hopCount(r, p) {
    var sp = stablePath(p.k, r.base);
    return sp ? sp.length : 1;
  }
  function dexFeeEstPct(r, p) { return (hopCount(r, p) * 0.3).toFixed(1); }

  function buildAnubisCalldata(isBuy, r, p, amtIn, minOut) {
    var cmds = "", ins = [], sp = stablePath(p.k, r.base), bAddr = baseAddr(r.base);
    if (isBuy) {
      cmds += "02"; ins.push(pad(p.addr) + pad(ADDR_THIS) + u256(amtIn));
      cmds += "06"; ins.push(pad(p.addr) + pad(PAYEE) + u256(FEE_BPS));
      if (r.kind === "v2") {
        cmds += "08"; ins.push(encV2Swap(ADDR_SENDER, CONTRACT_BAL, minOut, v2PathFor(true, r, p), false));
      } else {
        if (sp) { cmds += "08"; ins.push(encV2Swap(ADDR_THIS, CONTRACT_BAL, 0n, sp, false)); }
        cmds += "00"; ins.push(encV3Swap(ADDR_SENDER, CONTRACT_BAL, minOut, encV3Path(bAddr, r.fee, r.addr), false));
      }
    } else {
      if (r.kind === "v2") {
        cmds += "08"; ins.push(encV2Swap(ADDR_THIS, amtIn, 0n, v2PathFor(false, r, p), true));
      } else {
        cmds += "00"; ins.push(encV3Swap(ADDR_THIS, amtIn, 0n, encV3Path(r.addr, r.fee, bAddr), true));
        if (sp) { cmds += "08"; ins.push(encV2Swap(ADDR_THIS, CONTRACT_BAL, 0n, sp.slice().reverse(), false)); }
      }
      cmds += "06"; ins.push(pad(p.addr) + pad(PAYEE) + u256(FEE_BPS));
      cmds += "04"; ins.push(pad(p.addr) + pad(ADDR_SENDER) + u256(minOut));
    }
    return buildExecute(cmds, ins);
  }

  // ---------- 链上只读与多 DEX 聚合报价 ----------
  function rpcOn(nk, to, data) { return W.rpcOn(nk, "eth_call", [{ to: to, data: data }, "latest"]); }
  function rpcCall(to, data) { return rpcOn(netKey, to, data); }
  function v2QuoteOn(router, amtIn, path) {
    var data = SEL.getAmountsOut + u256(amtIn) + u256(64) + encAddrArr(path);
    return rpcOn("anubis", router, data).then(function (hex) {
      if (!hex || hex.length < 130) return 0n;
      var n = Number(BigInt("0x" + hex.slice(66, 130)));
      if (n < path.length || hex.length < 130 + n * 64) return 0n;
      return BigInt("0x" + hex.slice(130 + (n - 1) * 64, 130 + n * 64));
    });
  }
  function v2Quote(amtIn, path) { return v2QuoteOn(V2_ROUTER, amtIn, path); }
  function v3QuoteSingle(tIn, tOut, amtIn, fee) {
    var data = SEL.quoteV3Single + pad(tIn) + pad(tOut) + u256(amtIn) + u256(fee) + u256(0);
    return rpcOn("anubis", V3_QUOTER, data).then(function (hex) {
      if (!hex || hex.length < 66) return 0n;
      return BigInt("0x" + hex.slice(2, 66));
    });
  }
  function extractAddr(hex) { return (!hex || hex.length < 66) ? ZERO_ADDR : "0x" + hex.slice(hex.length - 40).toLowerCase(); }
  function decodeAbiString(hex) {
    if (!hex || hex.length < 66) return "";
    var raw = hex.slice(2);
    try {
      if (raw.length >= 128 && BigInt("0x" + raw.slice(0, 64)) === 32n) {
        var len = Number(BigInt("0x" + raw.slice(64, 128)));
        if (len > 0 && len <= 64) {
          var sub = raw.slice(128, 128 + len * 2), out = "";
          for (var i = 0; i < sub.length; i += 2) { var c = parseInt(sub.slice(i, i + 2), 16); if (c >= 32 && c <= 126) out += String.fromCharCode(c); }
          return out.trim().slice(0, 16);
        }
      }
      var b32 = raw.slice(0, 64), s2 = "";
      for (var j = 0; j < b32.length; j += 2) { var c2 = parseInt(b32.slice(j, j + 2), 16); if (c2 === 0) break; if (c2 >= 32 && c2 <= 126) s2 += String.fromCharCode(c2); }
      return s2.trim().slice(0, 16);
    } catch (e) { return ""; }
  }
  function pickColor(addr) {
    var pal = ["#6d28d9", "#0284c7", "#0f766e", "#be123c", "#b45309", "#4f46e5", "#15803d", "#9a3412"];
    return pal[parseInt(addr.slice(2, 4), 16) % pal.length];
  }

  // Anubis 链多池/多 DEX 自动发现（RocketSwap V2 × 3 基准 + V3 × 3 基准 + 本站 AiSwap V2），按代币缓存
  function discoverAnubisPools(a) {
    var k = low(a.addr);
    if (anubisPoolsCache[k]) return Promise.resolve(anubisPoolsCache[k]);
    var checks = [
      { dex: "rocket", kind: "v2", base: "dai", fee: 0,    p: rpcOn("anubis", V2_FACTORY, SEL.getPair + pad(k) + pad(DAI_ADDR)) },
      { dex: "rocket", kind: "v2", base: "old", fee: 0,    p: rpcOn("anubis", V2_FACTORY, SEL.getPair + pad(k) + pad(OLD_USDT)) },
      { dex: "rocket", kind: "v2", base: "lz",  fee: 0,    p: rpcOn("anubis", V2_FACTORY, SEL.getPair + pad(k) + pad(LZ_USDT)) },
      { dex: "rocket", kind: "v3", base: "dai", fee: 3000, p: rpcOn("anubis", V3_FACTORY, SEL.getPool + pad(k) + pad(DAI_ADDR) + u256(3000)) },
      { dex: "rocket", kind: "v3", base: "old", fee: 3000, p: rpcOn("anubis", V3_FACTORY, SEL.getPool + pad(k) + pad(OLD_USDT) + u256(3000)) },
      { dex: "rocket", kind: "v3", base: "lz",  fee: 3000, p: rpcOn("anubis", V3_FACTORY, SEL.getPool + pad(k) + pad(LZ_USDT) + u256(3000)) },
      { dex: "rocket", kind: "v3", base: "lz",  fee: 500,  p: rpcOn("anubis", V3_FACTORY, SEL.getPool + pad(k) + pad(LZ_USDT) + u256(500)) },
      { dex: "aiswap", kind: "v2", base: "dai", fee: 0,    p: rpcOn("anubis", AISWAP_FAC, SEL.getPair + pad(k) + pad(DAI_ADDR)) }
    ];
    return Promise.all(checks.map(function (c) { return c.p.catch(function () { return ""; }); })).then(function (res) {
      var list = [], seen = {};
      function push(dex, kind, base, fee, pool) {
        var key = dex + ":" + kind + ":" + base + ":" + fee;
        if (seen[key]) return;
        seen[key] = 1;
        list.push({ dex: dex, kind: kind, base: base, fee: fee, pool: pool, addr: a.addr, sym: a.sym, d: a.d });
      }
      if (a.pool) push("rocket", a.kind, a.base, a.fee || 0, a.pool);
      for (var i = 0; i < checks.length; i++) {
        var pa = extractAddr(res[i]);
        if (pa && pa !== ZERO_ADDR) push(checks[i].dex, checks[i].kind, checks[i].base, checks[i].fee, pa);
      }
      anubisPoolsCache[k] = list;
      return list;
    });
  }

  function quoteAnubisSingle(isBuy, r, p, amtIn) {
    if (r.dex === "aiswap") {
      if (p.k !== "DAI") return Promise.resolve(null);
      var ap = isBuy ? [DAI_ADDR, r.addr] : [r.addr, DAI_ADDR];
      return v2QuoteOn(AISWAP_RTR, amtIn, ap).then(function (outA) {
        if (!outA || outA <= 0n) return null;
        return { dex: "aiswap", name: "AiSwap V2（本站池）", sub: "DAI 直连 · 仅供参考", outAmt: outA, feeAmt: 0n, route: r, exec: false };
      }, function () { return null; });
    }
    var sp = stablePath(p.k, r.base), bAddr = baseAddr(r.base);
    var rName = "RocketSwap " + (r.kind === "v2" ? "V2" : "V3" + (r.fee === 500 ? " 0.05%" : ""));
    var rSub = routeLabels(isBuy, r, p).join(" → ");
    if (isBuy) {
      var feeAmt = amtIn * FEE_BPS / 10000n, netIn = amtIn - feeAmt;
      if (netIn <= 0n) return Promise.resolve(null);
      var prom = r.kind === "v2" ? v2Quote(netIn, v2PathFor(true, r, p))
        : (!sp ? v3QuoteSingle(bAddr, r.addr, netIn, r.fee)
          : v2Quote(netIn, sp).then(function (bo) { return bo > 0n ? v3QuoteSingle(bAddr, r.addr, bo, r.fee) : 0n; }));
      return prom.then(function (outAmt) {
        if (!outAmt || outAmt <= 0n) return null;
        return { dex: "rocket", name: rName, sub: rSub, outAmt: outAmt, feeAmt: feeAmt, route: r, exec: true };
      }, function () { return null; });
    } else {
      var promS = r.kind === "v2" ? v2Quote(amtIn, v2PathFor(false, r, p))
        : v3QuoteSingle(r.addr, bAddr, amtIn, r.fee).then(function (bo) {
            if (!bo || bo <= 0n) return 0n;
            return sp ? v2Quote(bo, sp.slice().reverse()) : bo;
          });
      return promS.then(function (grossOut) {
        if (!grossOut || grossOut <= 0n) return null;
        var feeAmtS = grossOut * FEE_BPS / 10000n, netOut = grossOut - feeAmtS;
        if (netOut <= 0n) return null;
        return { dex: "rocket", name: rName, sub: rSub, outAmt: netOut, feeAmt: feeAmtS, route: r, exec: true };
      }, function () { return null; });
    }
  }

  function quoteAnubisAgg(isBuy, a, p, amtIn) {
    return discoverAnubisPools(a).then(function (pools) {
      return Promise.all(pools.map(function (r) { return quoteAnubisSingle(isBuy, r, p, amtIn); })).then(function (arr) {
        var valid = arr.filter(function (x) { return x && x.outAmt > 0n; });
        var execs = valid.filter(function (x) { return x.exec; });
        if (!execs.length) return null;
        execs.sort(function (x, y) { return y.outAmt > x.outAmt ? 1 : y.outAmt < x.outAmt ? -1 : 0; });
        var best = execs[0];
        var cmp = execs.slice(0, 3);
        var ai = valid.filter(function (x) { return !x.exec; })[0];
        if (ai) cmp.push(ai);
        return {
          mode: "anubis", netKey: "anubis", at: Date.now(), isBuy: isBuy, a: a, p: p, amtIn: amtIn,
          feeAmt: best.feeAmt, outAmt: best.outAmt,
          execRoute: best.route, bestName: best.name, bestSub: best.sub,
          cmp: cmp
        };
      });
    });
  }

  // 全网 EVM 链（BSC / Polygon / Ethereum）通过边缘 /api/agg 并行比价 KyberSwap + ParaSwap
  function quoteEvmAgg(isBuy, a, p, amtIn) {
    var nkSnap = netKey;
    var src = isBuy ? p.addr : a.addr, dst = isBuy ? a.addr : p.addr;
    var sd = isBuy ? p.d : a.d, dd = isBuy ? a.d : p.d;
    var url = "/api/agg?chain=" + encodeURIComponent(nkSnap) +
      "&src=" + encodeURIComponent(src) + "&dst=" + encodeURIComponent(dst) +
      "&amt=" + encodeURIComponent(amtIn.toString()) + "&sd=" + sd + "&dd=" + dd;
    return fetch(url).then(function (r) { return r.json().catch(function () { return null; }); }).then(function (j) {
      if (!j || !j.ok || !j.best) throw new Error((j && j.error) || "聚合器暂未返回报价，请稍后再试。");
      var b = j.best;
      var cmp = (j.quotes || []).map(function (q) {
        return {
          dex: q.via,
          name: q.name,
          sub: (q.dexes && q.dexes.length) ? q.dexes.join(" · ") : "全网 DEX 自动路由",
          outAmt: BigInt(q.out),
          gasUsd: q.gasUsd || 0,
          exec: true
        };
      });
      return {
        mode: "evm", netKey: nkSnap, at: Date.now(), isBuy: isBuy, a: a, p: p, amtIn: amtIn,
        src: src, dst: dst, sd: sd, dd: dd,
        outAmt: BigInt(b.out), feeAmt: BigInt(b.fee || "0"),
        via: b.via, router: b.router, sum: b.sum,
        gasUsd: b.gasUsd || 0,
        bestName: b.name,
        bestSub: (b.dexes && b.dexes.length) ? b.dexes.join(" · ") : "全网 DEX 自动路由",
        cmp: cmp
      };
    });
  }

  function quoteExact(isBuy, a, p, amtIn) {
    if (!amtIn || amtIn <= 0n) return Promise.resolve(null);
    return isAnubis() ? quoteAnubisAgg(isBuy, a, p, amtIn) : quoteEvmAgg(isBuy, a, p, amtIn);
  }

  // ---------- 动态 0x 合约地址探测（支持四条链！）----------
  function probeCustomToken(addrRaw) {
    var addr = low(addrRaw.trim());
    if (!isAddr(addr)) return Promise.resolve(null);
    var cacheKey = netKey + ":" + addr;
    if (BLOCKED[addr]) {
      probeCache[cacheKey] = { status: "blocked", blk: BLOCKED[addr], addr: addr };
      return Promise.resolve(probeCache[cacheKey]);
    }
    if (isAnubis() && ANUBIS_STABLE[addr]) {
      probeCache[cacheKey] = { status: "stable", addr: addr };
      return Promise.resolve(probeCache[cacheKey]);
    }
    if (BY_ADDR[netKey] && BY_ADDR[netKey][addr]) {
      probeCache[cacheKey] = { status: "ready", asset: BY_ADDR[netKey][addr] };
      return Promise.resolve(probeCache[cacheKey]);
    }
    if (probeCache[cacheKey] && probeCache[cacheKey].status !== "loading") return Promise.resolve(probeCache[cacheKey]);
    probeCache[cacheKey] = { status: "loading", addr: addr };
    var seq = ++probeSeq, nk = netKey;

    if (!isAnubis()) {
      // BSC / Polygon / Ethereum：直接读链上 symbol() + decimals()，即刻接入全网 100+ DEX 聚合报价
      return Promise.all([
        rpcOn(nk, addr, SEL.symbol).catch(function () { return ""; }),
        rpcOn(nk, addr, SEL.decimals).catch(function () { return ""; })
      ]).then(function (res) {
        var sym = decodeAbiString(res[0]);
        var dec = res[1] && res[1].length >= 66 ? Number(BigInt(res[1])) : -1;
        if (!sym || dec < 0 || dec > 36) {
          probeCache[cacheKey] = { status: "none", addr: addr, reason: "该地址在 " + NETS[nk].cn + " 上不是有效的 ERC-20 代币合约" };
          return probeCache[cacheKey];
        }
        var aObj = {
          id: "c_" + addr.slice(2, 10), sym: sym,
          short: sym.replace(/[^A-Za-z0-9]/g, "").slice(0, 4).toUpperCase() || "TOK",
          cn: NETS[nk].name + " 自选合约", en: addr.slice(0, 8) + "…" + addr.slice(-4),
          group: "alt", custom: 1, bg: pickColor(addr), addr: addr, d: dec, tax: 0
        };
        if (!BY_ADDR[nk][addr]) { ASSETS_BY_NET[nk].push(aObj); rebuildIndex(nk); }
        probeCache[cacheKey] = { status: "ready", asset: BY_ADDR[nk][addr] };
        fetchCustomLogo(nk, BY_ADDR[nk][addr]);
        return probeCache[cacheKey];
      }, function () {
        probeCache[cacheKey] = { status: "none", addr: addr, reason: "链上读取合约超时，请稍后再试" };
        return probeCache[cacheKey];
      }).then(function (out) {
        if (seq === probeSeq && alive()) { paintProbe(); paintBoard(); if (pickOpen) paintPicker(); }
        return out;
      });
    }

    // Anubis 链：查 RocketSwap V2 / V3 全部池子
    var candidates = [
      { kind: "v2", base: "dai", fee: 0,    call: rpcOn("anubis", V2_FACTORY, SEL.getPair + pad(addr) + pad(DAI_ADDR)) },
      { kind: "v2", base: "old", fee: 0,    call: rpcOn("anubis", V2_FACTORY, SEL.getPair + pad(addr) + pad(OLD_USDT)) },
      { kind: "v2", base: "lz",  fee: 0,    call: rpcOn("anubis", V2_FACTORY, SEL.getPair + pad(addr) + pad(LZ_USDT)) },
      { kind: "v3", base: "dai", fee: 3000, call: rpcOn("anubis", V3_FACTORY, SEL.getPool + pad(addr) + pad(DAI_ADDR) + u256(3000)) },
      { kind: "v3", base: "old", fee: 3000, call: rpcOn("anubis", V3_FACTORY, SEL.getPool + pad(addr) + pad(OLD_USDT) + u256(3000)) },
      { kind: "v3", base: "lz",  fee: 3000, call: rpcOn("anubis", V3_FACTORY, SEL.getPool + pad(addr) + pad(LZ_USDT) + u256(3000)) },
      { kind: "v3", base: "lz",  fee: 500,  call: rpcOn("anubis", V3_FACTORY, SEL.getPool + pad(addr) + pad(LZ_USDT) + u256(500)) }
    ];
    return Promise.all([
      rpcOn("anubis", addr, SEL.symbol).catch(function () { return ""; }),
      rpcOn("anubis", addr, SEL.decimals).catch(function () { return ""; })
    ].concat(candidates.map(function (c) { return c.call.catch(function () { return ""; }); }))).then(function (res) {
      var sym = decodeAbiString(res[0]);
      var dec = res[1] && res[1].length >= 66 ? Number(BigInt(res[1])) : -1;
      if (!sym || dec < 0 || dec > 36) {
        probeCache[cacheKey] = { status: "none", addr: addr, reason: "该地址不是有效的 ERC-20 代币合约" };
        return probeCache[cacheKey];
      }
      var live = [];
      for (var i = 0; i < candidates.length; i++) {
        var pAddr = extractAddr(res[i + 2]);
        if (pAddr && pAddr !== ZERO_ADDR) live.push({ kind: candidates[i].kind, base: candidates[i].base, fee: candidates[i].fee, pool: pAddr });
      }
      if (!live.length) {
        probeCache[cacheKey] = { status: "none", addr: addr, sym: sym, reason: "未在 RocketSwap 查到 " + sym + " 的 DAI / USDT 交易池" };
        return probeCache[cacheKey];
      }
      return Promise.all(live.map(function (c) {
        return rpcOn("anubis", baseAddr(c.base), SEL.balanceOf + pad(c.pool)).then(function (h) {
          return h && h.length > 2 ? Number(BigInt(h)) / Math.pow(10, baseDec(c.base)) : 0;
        }, function () { return 0; });
      })).then(function (bals) {
        var bestIdx = -1, bestU = 0;
        for (var j = 0; j < live.length; j++) if (bals[j] > bestU) { bestU = bals[j]; bestIdx = j; }
        if (bestIdx < 0 || bestU < 10) {
          probeCache[cacheKey] = { status: "none", addr: addr, sym: sym, reason: sym + " 池子流动性过低（不足 $10），暂不支持闪兑" };
          return probeCache[cacheKey];
        }
        var best = live[bestIdx];
        var qAmt = 10n * (10n ** BigInt(baseDec(best.base)));
        var qP = best.kind === "v2" ? v2Quote(qAmt, [baseAddr(best.base), addr]) : v3QuoteSingle(baseAddr(best.base), addr, qAmt, best.fee);
        return qP.catch(function () { return 0n; }).then(function (qOut) {
          var qTok = Number(qOut) / Math.pow(10, dec);
          var rawPx = qTok > 0 ? (10 * 0.997) / qTok : 0;
          var px = rawPx >= 100 ? Math.round(rawPx * 100) / 100 : rawPx >= 1 ? Math.round(rawPx * 1000) / 1000 : rawPx > 0 ? Math.round(rawPx * 1e6) / 1e6 : 0;
          var aObj = {
            id: "c_" + addr.slice(2, 10), sym: sym,
            short: sym.replace(/[^A-Za-z0-9]/g, "").slice(0, 4).toUpperCase() || "TOK",
            cn: "火箭自选合约", en: addr.slice(0, 8) + "…" + addr.slice(-4),
            group: "eco", custom: 1, bg: pickColor(addr), addr: addr, d: dec,
            kind: best.kind, pool: best.pool, fee: best.fee, base: best.base, tax: 0
          };
          if (!BY_ADDR.anubis[addr]) { ASSETS_BY_NET.anubis.push(aObj); rebuildIndex("anubis"); }
          mktByNet.anubis[aObj.id] = { px: px, tvl: Math.round(bestU * 2), u: Math.round(bestU) };
          probeCache[cacheKey] = { status: "ready", asset: BY_ADDR.anubis[addr] };
          fetchCustomLogo("anubis", BY_ADDR.anubis[addr]);
          return probeCache[cacheKey];
        });
      });
    }, function () {
      probeCache[cacheKey] = { status: "none", addr: addr, reason: "链上查池超时，请稍后再试" };
      return probeCache[cacheKey];
    }).then(function (out) {
      if (seq === probeSeq && alive()) { paintProbe(); paintBoard(); if (pickOpen) paintPicker(); }
      return out;
    });
  }

  // ---------- 加载行情与余额（按网络）----------
  function loadMarkets(force) {
    var nk = netKey, mkt = mktByNet[nk];
    if (!force && mktAtByNet[nk] && Date.now() - mktAtByNet[nk] < 35000 && Object.keys(mkt).length >= 5) return Promise.resolve();
    if (nk !== "anubis") {
      return fetch("/api/agg?prices=1&chain=" + encodeURIComponent(nk)).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
        if (j && j.items) {
          Object.keys(j.items).forEach(function (k) { mktByNet[nk][k] = j.items[k]; });
          mktAtByNet[nk] = Date.now();
        }
      }, function () {});
    }
    return fetch("/api/stocks").then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (j && j.ok && j.items && Object.keys(j.items).length > 0) {
        Object.keys(j.items).forEach(function (k) { mktByNet.anubis[k] = j.items[k]; });
        mktAtByNet.anubis = Date.now();
        return;
      }
      return loadAnubisMarketsRpc();
    }, function () { return loadAnubisMarketsRpc(); });
  }
  function loadAnubisMarketsRpc() {
    var ordered = ASSETS_BY_NET.anubis.slice().sort(function (x, y) {
      if (x.id === selId) return -1;
      if (y.id === selId) return 1;
      var xm = isCoinsView() ? (x.group !== "stock" ? 0 : 1) : (x.group === "stock" ? 0 : 1);
      var ym = isCoinsView() ? (y.group !== "stock" ? 0 : 1) : (y.group === "stock" ? 0 : 1);
      return xm - ym;
    });
    var i = 0;
    function batch() {
      var slice = ordered.slice(i, i + 5);
      if (!slice.length) { mktAtByNet.anubis = Date.now(); return Promise.resolve(); }
      i += 5;
      return Promise.all(slice.map(function (a) {
        var bAddr = baseAddr(a.base), bDec = baseDec(a.base);
        var qAmt = 100n * (10n ** BigInt(bDec));
        var qP = a.kind === "v2" ? v2Quote(qAmt, [bAddr, a.addr]) : v3QuoteSingle(bAddr, a.addr, qAmt, a.fee);
        var uP = rpcOn("anubis", bAddr, SEL.balanceOf + pad(a.pool)).then(function (h) {
          return h && h.length > 2 ? Number(BigInt(h)) / Math.pow(10, bDec) : 0;
        }, function () { return 0; });
        return Promise.all([qP.catch(function () { return 0n; }), uP]).then(function (res) {
          var qTok = Number(res[0]) / Math.pow(10, a.d);
          var rawPx = qTok > 0 ? (100 * 0.997) / qTok : 0;
          var px = rawPx >= 100 ? Math.round(rawPx * 100) / 100 : rawPx >= 1 ? Math.round(rawPx * 1000) / 1000 : rawPx > 0 ? Math.round(rawPx * 1e6) / 1e6 : 0;
          mktByNet.anubis[a.id] = { px: px, tvl: Math.round(res[1] * 2), u: Math.round(res[1]) };
        });
      })).then(function () {
        if (alive() && isAnubis()) { paintBoard(); paintSelectedMeta(); }
        return batch();
      });
    }
    return batch();
  }

  function readBal(nk, addr, me, isNat) {
    if (isNat || low(addr) === NATIVE_ADDR) {
      return W.rpcOn(nk, "eth_getBalance", [me, "latest"]).then(function (x) { return BigInt(x || "0x0"); });
    }
    return rpcOn(nk, addr, SEL.balanceOf + pad(me)).then(function (x) { return BigInt(x && x !== "0x" ? x : "0x0"); });
  }
  function loadBalances() {
    if (!account) return Promise.resolve();
    var me = account, nk = netKey, bMap = balByNet[nk], cp = curPays(), curA = asset();
    var pPays = Promise.all(cp.keys.map(function (k) {
      var pt = cp.map[k];
      return readBal(nk, pt.addr, me, pt.native).then(function (v) { bMap["P_" + k] = v; }, function () {});
    }));
    var pCur = readBal(nk, curA.addr, me, curA.native).then(function (v) { bMap[curA.id] = v; }, function () {});
    return Promise.all([pPays, pCur]).then(function () {
      if (alive() && netKey === nk && !busy) { paintBal(); paintGo(); }
      var rest = ASSETS_BY_NET[nk].filter(function (a) { return a.id !== curA.id; }), idx = 0;
      (function next() {
        if (!alive() || account !== me || netKey !== nk) return;
        var grp = rest.slice(idx, idx + 5);
        if (!grp.length) { paintBoard(); return; }
        idx += 5;
        Promise.all(grp.map(function (a) {
          return readBal(nk, a.addr, me, a.native).then(function (v) { bMap[a.id] = v; }, function () {});
        })).then(function () { if (alive() && account === me && netKey === nk) { paintBoard(); next(); } });
      })();
    });
  }

  // ---------- 钱包连接与交易 ----------
  function connect() {
    var eth;
    return A.wallets.choose().then(function (p) {
      eth = p;
      return A.wallets.ask(eth, { method: "eth_requestAccounts" });
    }).then(function (a) {
      account = low(a[0]);
      return W.switchTo(eth, netKey);
    }).then(function () { return account; });
  }
  function ready() {
    return Promise.resolve().then(function () {
      return account ? W.switchTo(W.get(), netKey) : connect();
    });
  }
  function waitTx(nk, hash) {
    var tries = 0;
    return new Promise(function (ok, fail) {
      (function poll() {
        W.rpcOn(nk, "eth_getTransactionReceipt", [hash]).then(function (r) {
          if (r) return r.status === "0x1" ? ok(r) : fail(new Error("这笔交易在链上未通过（可能价格波动超过滑点或含税代币滑点偏低），币没有动，只花了一点 Gas。"));
          if (++tries > 75) return fail(new Error("等了 2 分钟链上还没确认，请勿重复提交，稍后在区块浏览器里查看。"));
          setTimeout(poll, 1600);
        }, function () { setTimeout(poll, 2500); });
      })();
    });
  }
  function sendTx(nk, tx, label) {
    say("请在钱包里确认「" + label + "」");
    return A.wallets.ask(W.get(), { method: "eth_sendTransaction", params: [tx] }).then(function (h) {
      say(label + "已提交，等链上确认…");
      return waitTx(nk, h).then(function () { return h; });
    });
  }
  function watchAsset(a) {
    if (a.native || low(a.addr) === NATIVE_ADDR) { say(a.sym + " 是当前链的主币，钱包会自动显示，无需手动添加。"); return; }
    var eth = W.get();
    if (!eth) { say("请先连接钱包再添加到钱包显示", true); return; }
    A.wallets.ask(eth, {
      method: "wallet_watchAsset",
      params: { type: "ERC20", options: { address: a.addr, symbol: a.sym, decimals: a.d } }
    }).then(function () {
      say("已请求钱包显示 " + a.sym + "（若钱包没弹窗，可手动复制合约地址添加）");
    }, function () {
      say("当前钱包不支持自动添加，可点下方地址复制后手动添加代币。");
    });
  }

  // ---------- UI 渲染 ----------
  var ICON_V = "2";
  var CHAIN_ICONS = {
    anubis: "/icons/tokens/chain-anubis.png?v=3",
    base: "/icons/tokens/chain-base.png?v=" + ICON_V,
    bsc: "/icons/tokens/chain-bsc.png?v=" + ICON_V,
    ethereum: "/icons/tokens/chain-ethereum.png?v=" + ICON_V,
    arbitrum: "/icons/tokens/chain-arbitrum.png?v=" + ICON_V,
    polygon: "/icons/tokens/chain-polygon.png?v=" + ICON_V
  };
  var LOCAL_ICONS = {
    nvda: 1, tsla: 1, aapl: 1, spcx: 1, googl: 1, msft: 1, amd: 1, intc: 1, crcl: 1, mrna: 1, mu: 1, gme: 1, nflx: 1, sndk: 1, mstr: 1,
    wbtc: 1, eth: 1, weth: 1, bnb: 1, pol: 1, usdc: 1, usdt: 1, dai: 1, paxg: 1, btcb: 1, cbbtc: 1, cbeth: 1, sol: 1,
    cake: 1, xrp: 1, doge: 1, ada: 1, link: 1, uni: 1, aave: 1, ondo: 1, pepe: 1, shib: 1, arb: 1, gmx: 1, rdnt: 1, quick: 1,
    aero: 1, virtual: 1, brett: 1, degen: 1, toshi: 1, well: 1,
    rm: 1, adao2: 1, glgns: 1, got: 1, a: 1, gd: 1, ves: 1, gwkey: 1, aug: 1, oft: 1, flgns: 1, sweets: 1, muse: 1, vst: 1
  };
  function chainIconSrc(nk) { return CHAIN_ICONS[nk] || CHAIN_ICONS.ethereum; }
  function tokIconSrc(a) {
    if (!a) return "";
    if (a.logo) return a.logo;
    if (LOCAL_ICONS[a.id]) return "/icons/tokens/" + a.id + ".png?v=" + ICON_V;
    return "";
  }
  function fetchCustomLogo(nk, aObj) {
    if (!aObj || aObj.logo || LOCAL_ICONS[aObj.id] || !isAddr(aObj.addr)) return;
    fetch("/api/agg?logo=1&chain=" + encodeURIComponent(nk) + "&addr=" + encodeURIComponent(aObj.addr))
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (!j || !j.logo) return;
        aObj.logo = j.logo;
        if (alive() && netKey === nk) { paintSelectedMeta(); paintBoard(); paintProbe(); if (pickOpen) paintPicker(); }
      }, function () {});
  }
  function chainSubHtml(nk) {
    var cn = (NETS[nk] && NETS[nk].cn) || nk;
    return '<em class="u2d-ch swp-chsub" title="' + esc(cn) + '"><img src="' + chainIconSrc(nk) + '" alt="" width="14" height="14"></em>';
  }
  function badgeHtml(a, sm, withChain) {
    var src = tokIconSrc(a);
    var core = '<span class="stk-ico-w' + (sm ? " sm" : "") + '" aria-hidden="true">' +
      '<i class="stk-ico-fb" style="background:' + a.bg + '">' + esc(a.short.slice(0, 4)) + "</i>" +
      (src ? '<img class="stk-ico-img" src="' + esc(src) + '" alt="" width="' + (sm ? 32 : 36) + '" height="' + (sm ? 32 : 36) + '">' : "") +
      "</span>";
    if (!withChain) return core;
    return '<span class="u2d-cw">' + core + chainSubHtml(netKey) + "</span>";
  }
  function payBadgeHtml(p) {
    var src = LOCAL_ICONS[p.cls] ? ("/icons/tokens/" + p.cls + ".png?v=" + ICON_V) : "";
    var inner = src
      ? '<img class="stk-ico-img" src="' + src + '" alt="" width="34" height="34">'
      : '<span class="stk-pay-g">' + esc(p.sym.slice(0, 4)) + "</span>";
    return '<span class="u2d-cw"><i class="u2d-coin swp-c stk-pc-img stk-pc-' + p.cls + '">' + inner + "</i>" + chainSubHtml(netKey) + "</span>";
  }
  function usableInBal() {
    var a = asset(), p = payTok(), bMap = curBal(), nc = netCfg();
    if (dir === "buy") {
      var b = bMap["P_" + p.k];
      if (b == null) return null;
      return p.native ? (b > nc.gasKeep ? b - nc.gasKeep : 0n) : b;
    }
    var ab = bMap[a.id];
    if (ab == null) return null;
    return a.native ? (ab > nc.gasKeep ? ab - nc.gasKeep : 0n) : ab;
  }

  function payUsdPx(p) {
    if (!p) return 1;
    if (!p.native) return 1;
    var mkt = curMkt();
    if (netKey === "bsc") return (mkt.bnb && mkt.bnb.px) || 0;
    if (netKey === "polygon") return (mkt.pol && mkt.pol.px) || 0;
    if (netKey === "anubis") return 1;
    return (mkt.eth && mkt.eth.px) || 0;
  }
  function fmtUsd(v) {
    if (!(v > 0) || !isFinite(v)) return "";
    if (v >= 1000) return "$" + v.toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 });
    if (v >= 1) return "$" + v.toFixed(2);
    if (v >= 0.01) return "$" + v.toFixed(2);
    return "$" + v.toFixed(4);
  }
  function stopCd() { clearInterval(quoteCdTimer); quoteCdTimer = null; quoteCd = 0; paintCd(); }
  function paintCd() {
    var bt = g("stk-cd"), rg = g("stk-cd-ring"); if (!bt) return;
    var lb = g("stk-cd-t") || bt.querySelector("span");
    if (lb) lb.textContent = quoting ? "…" : quoteCd > 0 ? quoteCd + "s" : "实时";
    if (rg) rg.classList.toggle("spin", quoting);
  }
  function startCd() {
    clearInterval(quoteCdTimer);
    quoteCd = 15;
    paintCd();
    quoteCdTimer = setInterval(function () {
      if (!alive() || busy || quoting) return;
      if (!amtStr || !(Number(amtStr) > 0)) { stopCd(); return; }
      quoteCd--;
      if (quoteCd <= 0) {
        clearInterval(quoteCdTimer); quoteCdTimer = null;
        scheduleQuote(true);
      } else {
        paintCd();
      }
    }, 1000);
  }
  function scheduleQuote(immediate) {
    clearTimeout(quoteTimer);
    clearInterval(quoteCdTimer); quoteCdTimer = null;
    quote = null;
    var a = asset(), p = payTok();
    var dec = dir === "buy" ? p.d : a.d;
    var amt = toWei(amtStr, dec);
    if (!amt || amt <= 0n) { quoting = false; quoteCd = 0; paintCd(); paintQuote(); paintGo(); return; }
    quoting = true;
    paintCd();
    paintQuote();
    paintGo();
    var seq = ++quoteSeq, snapNet = netKey;
    quoteTimer = setTimeout(function () {
      quoteExact(dir === "buy", a, p, amt).then(function (q) {
        if (seq !== quoteSeq || !alive() || netKey !== snapNet) return;
        quoting = false;
        quote = q;
        startCd();
        paintQuote();
        paintGo();
      }, function (err) {
        if (seq !== quoteSeq || !alive() || netKey !== snapNet) return;
        quoting = false;
        quote = null;
        quoteCd = 0; paintCd();
        paintQuote((err && err.message) || "链上报价读取超时，请稍后再试。");
        paintGo();
      });
    }, immediate ? 20 : 220);
  }

  function paintBal() {
    var a = asset(), p = payTok(), bMap = curBal();
    var pb = bMap["P_" + p.k], ab = bMap[a.id];
    var b1 = g("stk-b1"), b2 = g("stk-b2");
    if (b1) b1.textContent = dir === "buy" ? (pb != null ? fmtWei(pb, p.d) : "—") : (ab != null ? fmtWei(ab, a.d) : "—");
    if (b2) b2.textContent = dir === "buy" ? (ab != null ? fmtWei(ab, a.d) : "—") : (pb != null ? fmtWei(pb, p.d) : "—");
    paintQbar();
  }

  function paintNets() {
    var el = g("stk-nets");
    if (!el) return;
    if (!isCoinsView()) { el.hidden = true; el.innerHTML = ""; return; }
    el.hidden = false;
    var SHORT_N = { anubis: "Anubis", base: "Base", bsc: "BSC", ethereum: "ETH", arbitrum: "Arb", polygon: "POL" };
    el.innerHTML = '<div class="stk-nets-rail">' + NET_ORDER.map(function (nk) {
      var nc = NETS[nk];
      return '<button type="button" data-nk="' + nk + '"' + (nk === netKey ? ' class="on"' : "") + (busy ? " disabled" : "") + ">" +
        '<img class="swp-chimg" src="' + chainIconSrc(nk) + '" alt="" width="16" height="16"><span>' + esc(SHORT_N[nk] || nc.name) + "</span></button>";
    }).join("") + "</div>";
    [].forEach.call(el.querySelectorAll("button[data-nk]"), function (bt) {
      bt.onclick = function () {
        if (busy) return;
        var nk = bt.getAttribute("data-nk");
        if (nk === netKey) return;
        switchNetwork(nk);
      };
    });
  }

  function switchNetwork(nk, reqAssetId) {
    if (!NETS[nk]) return;
    netKey = nk;
    var cp = curPays();
    payKey = cp.keys[0];
    var list = curAssets();
    if (reqAssetId && BY_ID[nk][reqAssetId]) {
      selId = reqAssetId;
    } else if (nk === "anubis") {
      selId = isCoinsView() ? "eth" : "nvda";
    } else {
      selId = list[0].id;
    }
    ensureDistinctPair(true);
    listCat = nk === "anubis" ? (isCoinsView() ? "coins" : "stock") : "all";
    listQ = "";
    amtStr = "";
    quote = null;
    quoting = false;
    stopCd();
    pickOpen = false;
    gearOpen = false;
    manualSlip = false;
    syncAutoSlip();
    var inp = g("stk-amt"); if (inp) inp.value = "";
    var sq = g("stk-q"); if (sq) sq.value = "";
    say("");
    paintChrome();
    paintNets();
    paintGear();
    paintSelectedMeta();
    paintBal();
    paintQuote();
    paintGo();
    paintProbe();
    paintBoard();
    loadMarkets(false).then(function () {
      if (!alive() || netKey !== nk) return;
      paintBoard(); paintSelectedMeta();
      if (!amtStr) paintQuote();
    });
    if (account) loadBalances();
  }

  function paintChrome() {
    var nc = netCfg(), coinsOn = isCoinsView();
    var lvEl = g("stk-live-t"), mtEl = g("stk-mtitle"), sq = g("stk-q");
    if (lvEl) lvEl.textContent = coinsOn ? (isAnubis() ? "Anubis 多池" : "5 路比价中") : "Anubis 多池";
    if (mtEl) {
      if (!coinsOn) mtEl.textContent = "全部链上美股（15 只 · 可切看多链聚合）";
      else if (isAnubis()) mtEl.textContent = "Anubis 链全币种（20 只热门 + 任意 0x 合约）";
      else mtEl.textContent = nc.cn + "热门币种（" + curAssets().length + " 只 + 任意 0x 合约）";
    }
    if (sq) {
      sq.placeholder = !coinsOn ? "搜股票代码或中文名（如 NVDA、特斯拉），也可粘贴 0x 合约地址…"
        : isAnubis() ? "搜币名 / 代码（如 ETH、BNB、RM、ADAO2），或粘贴火箭 0x 合约地址…"
        : "搜 " + nc.name + " 币名 / 代码（如 " + curAssets().slice(0, 3).map(function (x) { return x.sym; }).join("、") + "），或粘贴任意 0x 合约地址…";
    }
  }

  function paintGear() {
    var lb = g("stk-slip-lb"); if (lb) lb.textContent = slipPct + "%";
    var pop = g("stk-gear-pop"); if (!pop) return;
    pop.hidden = !gearOpen;
    if (!gearOpen) { pop.innerHTML = ""; return; }
    var a = asset();
    pop.innerHTML =
      '<div class="swp-pop-hd"><b>交易与安全设置</b><button type="button" class="swp-pop-x" id="stk-gear-x">✕</button></div>' +
      '<div class="swp-pop-lb">滑点容差（含税币自动适配）</div>' +
      '<div class="swp-slip-grid">' + slipChoices(a).map(function (v) {
        return '<button type="button" data-sl="' + v + '"' + (slipPct === v ? ' class="on"' : "") + ">" + v + "%</button>";
      }).join("") + "</div>" +
      '<div class="swp-sec-rows">' +
      '<div class="swp-sec-r"><div><b>🛡 仅批当次精确额度</b><small>成交即用尽，绝不给路由默认无限授权</small></div><span class="swp-sec-on">已开启</span></div>' +
      '<div class="swp-sec-r"><div><b>🔒 链上预演 + 锁价防降级</b><small>发交易前模拟校验，到手低于原确认值自动拦下</small></div><span class="swp-sec-on">已开启</span></div>' +
      "</div>";
    var gx = g("stk-gear-x"); if (gx) gx.onclick = function () { gearOpen = false; paintGear(); };
    [].forEach.call(pop.querySelectorAll("button[data-sl]"), function (b) {
      b.onclick = function () { slipPct = Number(b.getAttribute("data-sl")); manualSlip = true; paintGear(); paintQuote(); };
    });
  }

  function paintSelectedMeta() {
    var a = asset(), p = payTok(), m = curMkt()[a.id], nc = netCfg();
    var t1 = g("stk-t1"), t2 = g("stk-t2");
    var carSvg = '<svg class="u2d-car" width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 7.5l5 5 5-5"/></svg>';
    var payBtn = '<button type="button" class="u2d-tok u2d-tb stk-pickbtn" id="stk-paybtn">' +
      payBadgeHtml(p) + '<span><b>' + esc(p.sym) + '</b><small>' + esc(nc.cn) + "</small></span>" + carSvg + "</button>";
    var stockBtn = '<button type="button" class="u2d-tok u2d-tb stk-pickbtn" id="stk-pickbtn">' +
      badgeHtml(a, false, true) + '<span><b>' + esc(a.sym) + '</b><small>' + esc(a.cn) + (m && m.px ? " · " + fmtPx(m.px) : "") + '</small></span>' + carSvg + "</button>";
    if (t1) t1.innerHTML = dir === "buy" ? payBtn : stockBtn;
    if (t2) t2.innerHTML = dir === "buy" ? stockBtn : payBtn;
    var pb = g("stk-pickbtn");
    if (pb) pb.onclick = function (e) { e.stopPropagation(); if (busy) return; pickSide = "asset"; pickOpen = !pickOpen; gearOpen = false; paintGear(); paintPicker(); };
    var payb = g("stk-paybtn");
    if (payb) payb.onclick = function (e) { e.stopPropagation(); if (busy) return; pickSide = "pay"; pickOpen = !pickOpen; gearOpen = false; paintGear(); paintPicker(); };
    paintPicker();
  }

  function probeBoxHtml(rawQ) {
    var trimmed = String(rawQ || "").trim(), kw = low(trimmed);
    if (!kw) return "";
    if (isAddr(trimmed)) {
      var st = probeCache[netKey + ":" + kw];
      if (!st || st.status === "loading") {
        return '<div class="stk-probe"><div><b>🔍 正在 ' + esc(netCfg().name) + ' 链上读取合约…</b><small class="mono">' + esc(kw.slice(0, 12) + "…" + kw.slice(-6)) + "</small></div></div>";
      }
      if (st.status === "blocked") {
        return '<div class="stk-probe warn"><div><b>⚠️ <span data-nolang>' + esc(st.blk.sym) + '</span> · <span>请使用「OTC 闪兑」</span></b><small>本站 OTC 闪兑 0 滑点、免 DEX 卖税，本专区仅聚合其余币种</small></div><a class="stk-probe-btn" href="' + st.blk.href + '">' + esc(st.blk.lb) + "</a></div>";
      }
      if (st.status === "stable") {
        return '<div class="stk-probe"><div><b>ℹ️ 该地址是结算稳定币</b><small>请直接点击上方币种胶囊切换 DAI / 桥接 USDT / LZ-USDT</small></div></div>';
      }
      if (st.status === "ready" && st.asset) {
        var ca = st.asset, cm = curMkt()[ca.id];
        return '<div class="stk-probe"><div><b>✅ <span>已识别合约</span> · <span data-nolang>' + esc(ca.sym) + "</span>" + (cm && cm.px ? " · " + fmtPx(cm.px) : "") + '</b><small>' + esc(netCfg().cn) + (cm && cm.tvl ? " · 池 " + fmtTvl(cm.tvl) : " · 全网 DEX 聚合比价") + ' · <span>平台费 0.3%</span></small></div><button type="button" class="stk-probe-btn" data-pick-custom="' + esc(ca.id) + '">立即闪兑</button></div>';
      }
      return '<div class="stk-probe warn"><div><b>未查到可用交易池</b><small>' + esc(st.reason || "该合约暂无足够流动性的交易池") + "</small></div></div>";
    }
    if (kw === "ailgns" || kw === "lgns") {
      return '<div class="stk-otc-hint"><span>⚡ 买卖 AiLGNS / LGNS 请走本站「OTC 闪兑」（0 滑点、免 DEX 卖税）</span><a href="#/otc/swap">去 OTC 闪兑 ›</a></div>';
    }
    return "";
  }
  function bindProbeActions(wrap) {
    if (!wrap) return;
    [].forEach.call(wrap.querySelectorAll("[data-pick-custom]"), function (bt) {
      bt.onclick = function () {
        var id = bt.getAttribute("data-pick-custom");
        listQ = "";
        var sq = g("stk-q"); if (sq) sq.value = "";
        selectAsset(id, true);
      };
    });
  }
  function paintProbe() {
    var el = g("stk-probe");
    if (!el) return;
    el.innerHTML = probeBoxHtml(listQ);
    bindProbeActions(el);
  }
  function paintPicker() {
    var el = g("stk-picker");
    if (!el) return;
    el.hidden = !pickOpen;
    if (!pickOpen) { el.innerHTML = ""; return; }
    var nc = netCfg(), bMap = curBal();
    if (pickSide === "pay") {
      var cp = curPays();
      el.innerHTML =
        '<div class="swp-modal-bg" id="stk-pk-bg"></div>' +
        '<div class="swp-modal-sheet" role="dialog" aria-modal="true">' +
        '<div class="swp-modal-hd"><b>选择结算币种 · ' + esc(nc.cn) + '</b><button type="button" class="swp-modal-x" id="stk-pk-x" aria-label="关闭">✕</button></div>' +
        '<div class="stk-pk-grid" id="stk-pk-grid">' +
        cp.keys.map(function (pk) {
          var p = cp.map[pk], hb = bMap["P_" + pk] != null && bMap["P_" + pk] > 0n ? fmtWei(bMap["P_" + pk], p.d, 4) : "";
          return '<button type="button" class="stk-pk-it' + (pk === payKey ? " on" : "") + '" data-pay="' + pk + '">' +
            payBadgeHtml(p) +
            '<span class="stk-pk-t"><b>' + esc(p.sym) + '</b><small>' + esc(p.lb) + ' · ' + esc(nc.name) + '</small></span>' +
            '<span class="stk-pk-p"><b>' + (hb || (pk === payKey ? "当前" : "可选")) + '</b><small>' + (hb ? "钱包余额" : esc(nc.cn)) + "</small></span>" +
            "</button>";
        }).join("") +
        "</div></div>";
      [].forEach.call(el.querySelectorAll("button[data-pay]"), function (bt) {
        bt.onclick = function () {
          var pk = bt.getAttribute("data-pay");
          pickOpen = false;
          if (pk !== payKey) {
            payKey = pk;
            ensureDistinctPair(false);
            quote = null;
            stopCd();
          }
          paintPicker(); paintSelectedMeta(); paintBal(); paintQuote(); paintGo(); scheduleQuote(true);
        };
      });
      var bg0 = g("stk-pk-bg"), cx0 = g("stk-pk-x");
      if (bg0) bg0.onclick = function () { pickOpen = false; paintPicker(); };
      if (cx0) cx0.onclick = function () { pickOpen = false; paintPicker(); };
      return;
    }

    var allA = curAssets();
    var hotChips = allA.filter(function (a) {
      return isAnubis() ? (isCoinsView() ? a.group !== "stock" : a.group === "stock") : true;
    }).slice(0, 5);
    el.innerHTML =
      '<div class="swp-modal-bg" id="stk-pk-bg"></div>' +
      '<div class="swp-modal-sheet" role="dialog" aria-modal="true">' +
      '<div class="swp-modal-hd"><b>选择兑换代币 · ' + esc(nc.cn) + '</b><button type="button" class="swp-modal-x" id="stk-pk-x" aria-label="关闭">✕</button></div>' +
      '<div class="stk-pk-head"><input id="stk-pk-q" type="search" placeholder="搜币名 / 代码，或粘贴 0x 合约地址" value="' + esc(listQ) + '" autocomplete="off"></div>' +
      '<div class="swp-pk-chips">' + hotChips.map(function (a) {
        return '<button type="button" class="swp-pk-chip' + (a.id === selId ? " on" : "") + '" data-aid="' + a.id + '">' + badgeHtml(a, true) + '<span>' + esc(a.sym) + "</span></button>";
      }).join("") + "</div>" +
      '<div id="stk-pk-probe"></div><div class="stk-pk-grid" id="stk-pk-grid"></div>' +
      "</div>";
    var qIn = g("stk-pk-q");
    function drawPkList() {
      var raw = (qIn ? qIn.value : listQ).trim(), kw = low(raw);
      var pb = g("stk-pk-probe");
      if (pb) { pb.innerHTML = probeBoxHtml(raw); bindProbeActions(pb); }
      var grid = g("stk-pk-grid"); if (!grid) return;
      var mkt = curMkt();
      var list = allA.filter(function (a) {
        if (!kw) return isAnubis() ? (isCoinsView() ? a.group !== "stock" : a.group === "stock") : true;
        return low(a.sym + " " + a.short + " " + a.cn + " " + a.en + " " + a.addr).indexOf(kw) >= 0;
      });
      grid.innerHTML = list.map(function (a) {
        var m = mkt[a.id], hb = bMap[a.id] && bMap[a.id] > 0n ? fmtWei(bMap[a.id], a.d, 4) : "";
        return '<button type="button" class="stk-pk-it' + (a.id === selId ? " on" : "") + '" data-aid="' + a.id + '">' +
          badgeHtml(a, true) +
          '<span class="stk-pk-t"><b>' + esc(a.sym) + (a.tax > 0 ? '<i class="stk-tax">含税</i>' : "") + '</b><small>' + esc(a.cn) + (hb ? " · 持 " + hb : "") + "</small></span>" +
          '<span class="stk-pk-p"><b>' + (m && m.px ? fmtPx(m.px) : "—") + '</b><small>' + (m && m.tvl ? "池 " + fmtTvl(m.tvl) : esc(nc.name)) + "</small></span>" +
          "</button>";
      }).join("") || (isAddr(raw) ? "" : '<p class="stk-empty">没找到匹配标的，可直接粘贴 0x 合约地址</p>');
      [].forEach.call(grid.querySelectorAll("button[data-aid]"), function (bt) {
        bt.onclick = function () { selectAsset(bt.getAttribute("data-aid"), false); };
      });
    }
    [].forEach.call(el.querySelectorAll(".swp-pk-chip[data-aid]"), function (bt) {
      bt.onclick = function () { selectAsset(bt.getAttribute("data-aid"), false); };
    });
    drawPkList();
    if (qIn) {
      qIn.oninput = function () {
        listQ = qIn.value;
        var sq = g("stk-q"); if (sq) sq.value = listQ;
        if (isAddr(listQ.trim())) probeCustomToken(listQ.trim());
        drawPkList(); paintProbe(); paintBoard();
      };
    }
    var bg = g("stk-pk-bg"), cx = g("stk-pk-x");
    if (bg) bg.onclick = function () { pickOpen = false; paintPicker(); };
    if (cx) cx.onclick = function () { pickOpen = false; paintPicker(); };
  }

  function paintQbar() {
    var el = g("stk-qbar"); if (!el) return;
    var a = asset(), p = payTok(), u = usableInBal(), items;
    if (u != null && u > 0n) {
      var dec = dir === "buy" ? p.d : a.d, dg = dir === "buy" ? (p.native && !isAnubis() ? 4 : 2) : 6;
      items = [25n, 50n, 75n, 100n].map(function (pct) {
        return { lb: pct + "%", v: fmtWei(u * pct / 100n, dec, dg).replace(/,/g, "") };
      });
    } else if (dir === "buy") {
      if (p.native && (netKey === "bsc" || netKey === "ethereum" || netKey === "base" || netKey === "arbitrum")) {
        items = netKey === "bsc" ? [{ lb: "0.1", v: "0.1" }, { lb: "0.5", v: "0.5" }, { lb: "1", v: "1" }, { lb: "5", v: "5" }]
          : [{ lb: "0.05", v: "0.05" }, { lb: "0.1", v: "0.1" }, { lb: "0.5", v: "0.5" }, { lb: "1", v: "1" }];
      } else {
        items = [{ lb: "10", v: "10" }, { lb: "50", v: "50" }, { lb: "100", v: "100" }, { lb: "500", v: "500" }];
      }
    } else {
      var m = curMkt()[a.id];
      if (m && m.px && m.px >= 5000) items = [{ lb: "0.001", v: "0.001" }, { lb: "0.005", v: "0.005" }, { lb: "0.01", v: "0.01" }, { lb: "0.05", v: "0.05" }];
      else if (m && m.px && m.px < 0.01) items = [{ lb: "100000", v: "100000" }, { lb: "500000", v: "500000" }, { lb: "1000000", v: "1000000" }, { lb: "5000000", v: "5000000" }];
      else if (m && m.px && m.px < 1) items = [{ lb: "100", v: "100" }, { lb: "500", v: "500" }, { lb: "2000", v: "2000" }, { lb: "10000", v: "10000" }];
      else items = [{ lb: "0.1", v: "0.1" }, { lb: "0.5", v: "0.5" }, { lb: "1", v: "1" }, { lb: "5", v: "5" }];
    }
    var cur = String(amtStr || "").trim();
    el.innerHTML = items.map(function (it) {
      return '<button type="button" data-qv="' + it.v + '"' + (cur === it.v ? ' class="on"' : "") + (busy ? " disabled" : "") + ">" + it.lb + "</button>";
    }).join("");
    [].forEach.call(el.querySelectorAll("button"), function (bt) {
      bt.onclick = function () {
        if (busy) return;
        var inp = g("stk-amt"); if (!inp) return;
        amtStr = bt.getAttribute("data-qv");
        inp.value = amtStr;
        paintQbar();
        scheduleQuote();
      };
    });
  }

  function slipChoices(a) {
    var baseList;
    if (dir === "sell" && (a.tax > 0 || a.custom)) {
      baseList = [3, 5, 15, 35, 45];
      if (baseList.indexOf(slipPct) < 0) { baseList.push(slipPct); baseList.sort(function (x, y) { return x - y; }); }
    } else {
      baseList = [0.5, 1, 2, 3];
      if (baseList.indexOf(slipPct) < 0) baseList.push(slipPct);
    }
    return baseList;
  }

  function cmpBoxHtml(q, outDec, outSym, outUsdPx) {
    if (!q || !q.cmp || !q.cmp.length) return "";
    var bestAmt = q.outAmt;
    var outNum0 = Number(bestAmt) / Math.pow(10, outDec);
    var dg = outNum0 >= 100 ? 2 : outNum0 >= 0.01 ? 4 : outNum0 >= 0.0001 ? 6 : 8;
    var isOpen = cmpOpen === null ? (typeof window !== "undefined" && window.innerWidth >= 960) : !!cmpOpen;
    var advTxt = "";
    if (q.cmp.length >= 2 && bestAmt > 0n && q.cmp[1].outAmt > 0n && bestAmt > q.cmp[1].outAmt) {
      var diffTok = Number(bestAmt - q.cmp[1].outAmt) / Math.pow(10, outDec);
      var diffUsd = outUsdPx > 0 ? diffTok * outUsdPx : 0;
      var diffPct0 = (Number(bestAmt - q.cmp[1].outAmt) * 100) / Number(q.cmp[1].outAmt);
      if (diffUsd >= 0.01) advTxt = "多拿 +" + fmtUsd(diffUsd);
      else if (diffPct0 >= 0.01) advTxt = "多拿 +" + diffPct0.toFixed(2) + "%";
    }
    var winName = q.cmp[0] ? q.cmp[0].name : q.bestName;
    var rows = q.cmp.map(function (c, idx) {
      var isWin = idx === 0 && c.exec;
      var tag = isWin ? '<em class="r-diff win">最优</em>' : "";
      if (!isWin && bestAmt > 0n) {
        var diffPct = (Number(c.outAmt - bestAmt) * 100) / Number(bestAmt);
        tag = '<em class="r-diff">' + (diffPct >= 0 ? "+" : "") + diffPct.toFixed(2) + "%</em>";
      }
      return '<div class="swp-rrow' + (isWin ? " best" : "") + '">' +
        '<div class="swp-rl"><b>' + (isWin ? "🏆 " : "") + esc(c.name) + '</b><span>' + esc(c.sub) + "</span></div>" +
        '<div class="swp-rr"><b>' + fmtWei(c.outAmt, outDec, dg) + " " + esc(outSym) + "</b>" + tag + "</div></div>";
    }).join("");
    return '<div class="swp-route-box">' +
      '<div class="swp-route-hd">' +
      '<div class="swp-route-win"><span class="swp-win-pill">最优</span><b>' + esc(winName) + "</b>" + (advTxt ? '<small class="swp-adv">' + esc(advTxt) + "</small>" : "") + "</div>" +
      '<button type="button" class="swp-route-tog" id="stk-cmp-tog">' + q.cmp.length + " 路比价 " + (isOpen ? "▴" : "▾") + "</button>" +
      "</div>" +
      (isOpen ? '<div class="swp-route-list">' + rows + "</div>" : "") +
      "</div>";
  }

  function paintQuote(errMsg) {
    var outEl = g("stk-get"), dtEl = g("stk-dt"), cmpSlot = g("stk-cmp-slot"), rateBar = g("stk-rate-bar");
    var usd1 = g("stk-usd1"), usd2 = g("stk-usd2");
    if (!outEl || !dtEl) return;
    var a = asset(), p = payTok(), m = curMkt()[a.id];
    var outDec = dir === "buy" ? a.d : p.d;
    var outSym = dir === "buy" ? a.sym : p.sym;
    var pUsd = payUsdPx(p), aUsd = (m && m.px > 0) ? m.px : 0;
    var inNumRaw = Number(amtStr || 0);
    var inUsdVal = inNumRaw > 0 ? inNumRaw * (dir === "buy" ? pUsd : aUsd) : 0;
    if (usd1) usd1.textContent = inUsdVal > 0 ? ("≈ " + fmtUsd(inUsdVal)) : "";

    var outUsdPx = dir === "buy" ? aUsd : pUsd;
    if (quoting) {
      outEl.textContent = "全网比价中…";
      outEl.className = "u2d-num zero stk-sm";
      if (usd2) usd2.innerHTML = "";
    } else if (quote && quote.outAmt > 0n) {
      var outNum0 = Number(quote.outAmt) / Math.pow(10, outDec);
      var outDg = dir === "buy" ? (outNum0 >= 100 ? 2 : outNum0 >= 0.01 ? 4 : outNum0 >= 0.0001 ? 6 : 8) : (outNum0 >= 10 ? 2 : 4);
      outEl.textContent = fmtWei(quote.outAmt, outDec, outDg);
      outEl.className = "u2d-num";
      var outUsdVal = outUsdPx > 0 ? outNum0 * outUsdPx : (inUsdVal > 0 ? inUsdVal * 0.997 : 0);
      if (usd2) usd2.innerHTML = (outUsdVal > 0 ? ("≈ " + fmtUsd(outUsdVal) + " · ") : "") + '<span class="pos">已扣 0.3% 路由费</span>';
    } else {
      outEl.textContent = "0";
      outEl.className = "u2d-num zero";
      if (usd2) usd2.innerHTML = "";
    }

    var warnHtml = "";
    if (errMsg) warnHtml += '<p class="u2d-warn">⚠️ ' + esc(errMsg) + "</p>";
    if (isAnubis() && dir === "sell" && a.tax > 0) {
      warnHtml += '<p class="u2d-warn">⚠️ <b data-nolang>' + esc(a.sym) + "</b> <span>合约自带约 " + a.tax + "% 卖出税（代币合约扣除，非本站收费）。上方为税前池价，滑点已自动调至 " + slipPct + "% 防失败，确认前会自动链上预演。</span></p>";
    } else if (dir === "sell" && a.custom) {
      warnHtml += '<p class="u2d-warn">⚠️ 自选合约代币若自带卖出税，请在右上角 ⚙ 设置里调高滑点（确认前会自动链上预演，过不了不发交易）。</p>';
    }

    if (cmpSlot) {
      cmpSlot.innerHTML = quote ? cmpBoxHtml(quote, outDec, outSym, outUsdPx) : "";
      var tog = g("stk-cmp-tog");
      if (tog) tog.onclick = function () {
        var cur = cmpOpen === null ? (typeof window !== "undefined" && window.innerWidth >= 960) : !!cmpOpen;
        cmpOpen = !cur;
        paintQuote(errMsg);
      };
    }

    var sumLeft = "", rateLeft = "", rateRight = "", rows = [];
    if (quote && quote.outAmt > 0n) {
      var inNum = Number(quote.amtIn) / Math.pow(10, dir === "buy" ? p.d : a.d);
      var outNum = Number(quote.outAmt) / Math.pow(10, outDec);
      var effPx = dir === "buy" ? (inNum / outNum) : (outNum / inNum);
      var minOut = quote.outAmt * BigInt(10000 - Math.round(slipPct * 100)) / 10000n;
      rateLeft = "1 " + a.sym + " ≈ " + fmtNumPx(effPx) + " " + p.sym;
      sumLeft = rateLeft + " · 平台费 0.3%";
      rateRight = (quote.gasUsd > 0 ? "Gas ~$" + quote.gasUsd.toFixed(2) + " · " : "") + '<span class="swp-guard">🛡 仅当次授权</span>';
      if (quote.mode === "anubis") {
        var r = quote.execRoute, hc = hopCount(r, p);
        var spot = m && m.px ? m.px : 0;
        var impact = spot > 0 ? Math.max(0, (dir === "buy" ? (effPx / spot - 1) : (1 - effPx / spot)) * 100 - (0.3 + hc * 0.3)) : 0;
        if (impact > 5) warnHtml += '<p class="u2d-warn">⚠️ 金额较大，预计价格冲击约 ' + impact.toFixed(1) + '%（池子深度 ' + fmtTvl(m ? m.tvl : 0) + '），建议分批小额兑换。</p>';
        else if (impact > 2) warnHtml += '<p class="u2d-warn">⚠️ 本笔金额相对池子偏大，滑点/价格影响约 ' + impact.toFixed(1) + "%，请核对下方均价。</p>";
        rows = [
          ["最优渠道", esc(quote.bestName)],
          ["成交均价", rateLeft],
          ["平台服务费", "0.3%（约 " + fmtWei(quote.feeAmt, p.d, 4) + " " + p.sym + "，已扣除）"],
          ["池子手续费", "约 " + dexFeeEstPct(r, p) + "%（" + hc + " 跳，已含在报价内）"]
        ];
        if (dir === "sell" && a.tax > 0) {
          var afterTax = quote.outAmt * BigInt(100 - a.tax) / 100n;
          rows.push(["预估税后到手（扣约 " + a.tax + "% 合约税）", "约 " + fmtWei(afterTax, p.d, 2) + " " + p.sym]);
        }
        rows.push(["最少到手（滑点 " + slipPct + "%）", fmtWei(minOut, outDec, dir === "buy" ? 6 : 2) + " " + outSym]);
        rows.push(["兑换路线", esc(quote.bestSub)]);
        rows.push(["标的合约", expTokenLink(a.addr)]);
      } else {
        rows = [
          ["最优聚合器", esc(quote.bestName) + "（" + esc(quote.bestSub) + "）"],
          ["成交均价", rateLeft],
          ["平台服务费", "0.3%（约 " + fmtWei(quote.feeAmt, outDec, 6) + " " + outSym + "，已扣除）"],
          ["预估矿工费", quote.gasUsd > 0 ? "约 $" + quote.gasUsd.toFixed(2) + "（以 " + netCfg().gas + " 支付）" : "按链上实时 Gas"],
          ["最少到手（滑点 " + slipPct + "%）", fmtWei(minOut, outDec, dir === "buy" ? 6 : 2) + " " + outSym],
          ["标的合约", expTokenLink(a.addr)]
        ];
      }
    } else {
      var refStr = m && m.px ? ("1 " + a.sym + " ≈ " + fmtPx(m.px)) : (a.sym + " · " + a.cn);
      rateLeft = refStr;
      sumLeft = refStr + " · 平台费 0.3%";
      rateRight = '<span>平台费 0.3%</span><span class="swp-guard">🛡 仅当次授权</span>';
      rows = [
        ["当前网络", esc(netCfg().cn) + "（" + esc(netCfg().badge) + "）"],
        ["参考市价", m && m.px ? fmtPx(m.px) + "（实时）" : "输入数量即时询价"],
        ["平台服务费", "0.3%（单笔原子结算，上方「预计到账」已扣）"],
        ["标的合约", expTokenLink(a.addr)]
      ];
      if (isAnubis() && m && m.tvl) rows.splice(2, 0, ["池子深度", fmtTvl(m.tvl) + "（自动比价 V2 / V3 全部池子）"]);
    }

    if (rateBar) {
      rateBar.innerHTML = '<span class="swp-rate-l">' + esc(rateLeft) + '</span><span class="swp-rate-r">' + rateRight + "</span>";
    }

    var slipBar = '<div class="stk-slip"><span>滑点容差</span><div>' +
      slipChoices(a).map(function (v) {
        return '<button type="button" data-sl="' + v + '"' + (slipPct === v ? ' class="on"' : "") + ">" + v + "%</button>";
      }).join("") + "</div></div>";
    var dl = '<dl class="u2d-rows">' + rows.map(function (r) { return "<div><dt>" + r[0] + "</dt><dd>" + r[1] + "</dd></div>"; }).join("") + "</dl>";
    var expBtn = isAnubis() ? '<a class="stk-mini-btn" href="#/scan/token/' + a.addr + '">📒 查看链上合约</a>'
      : (a.native ? "" : '<a class="stk-mini-btn" href="' + netCfg().exp + '/token/' + a.addr + '" target="_blank" rel="noopener">📒 查看链上合约</a>');
    var watchBtn = '<div class="stk-act-row">' + (a.native ? "" : '<button type="button" class="stk-mini-btn" id="stk-watch">➕ 添加 ' + esc(a.sym) + ' 到钱包显示</button>') + expBtn + "</div>";
    var footNote = isAnubis()
      ? "自动比价 RocketSwap V2 / V3 全部池子并直连官方路由单笔原子成交，纯非托管；代币与路由授权一律仅限当次数量，不默认无限授权。"
      : "经 币安 Web3 + OKX + OpenOcean + KyberSwap + ParaSwap 5 路并行比价全网 400+ DEX 并直连官方聚合路由单笔成交，纯非托管；ERC-20 授权一律仅限当次数量，不默认无限授权。";
    dtEl.innerHTML = warnHtml +
      '<details class="u2d-fold" id="stk-fold"' + (dtOpen ? " open" : "") + '>' +
      '<summary><span class="u2d-fsum">查看路由、滑点与合约明细</span><span class="u2d-fmore">详情</span></summary>' +
      '<div class="u2d-fbody">' + dl + slipBar + watchBtn + '<p class="u2d-fnote">' + footNote + "</p></div></details>";
    var fd = g("stk-fold"); if (fd) fd.ontoggle = function () { dtOpen = fd.open; };
    [].forEach.call(dtEl.querySelectorAll("button[data-sl]"), function (b) {
      b.onclick = function () { slipPct = Number(b.getAttribute("data-sl")); manualSlip = true; paintGear(); paintQuote(); };
    });
    var wb = g("stk-watch"); if (wb) wb.onclick = function () { watchAsset(a); };
  }

  function paintGo() {
    var go = g("stk-go"); if (!go) return;
    var a = asset(), p = payTok(), nc = netCfg();
    var dec = dir === "buy" ? p.d : a.d;
    var amt = toWei(amtStr, dec);
    var u = usableInBal();
    var isNatIn = dir === "buy" ? p.native : a.native;
    var txt, off = false;
    if (busy) { txt = "处理中…"; off = true; }
    else if (!account) { txt = "连接钱包"; off = false; }
    else if (!amt || amt <= 0n) { txt = "输入" + (dir === "buy" ? "买入金额" : "卖出数量"); off = true; }
    else if (u != null && amt > u) { txt = (dir === "buy" ? p.sym : a.sym) + " 余额不足" + (isNatIn ? "（需留 " + nc.gasStr + " Gas）" : ""); off = true; }
    else if (quoting) { txt = "正在全网聚合比价…"; off = true; }
    else if (!quote || quote.outAmt <= 0n) { txt = "当前数量暂无法报价"; off = true; }
    else { txt = dir === "buy" ? ("最优买入 " + a.sym + "（" + a.cn + "）") : ("最优卖出 " + a.sym + " 换 " + p.sym); off = false; }
    go.textContent = txt;
    go.className = "u2d-go" + (off ? " off" : "");
  }

  function paintDone() {
    var el = g("stk-done"); if (!el) return;
    if (!lastDone) { el.innerHTML = ""; return; }
    var d = lastDone;
    var extAttr = d.net === "anubis" ? "" : ' target="_blank" rel="noopener"';
    el.innerHTML = '<div class="stk-done">' +
      '<b>✅ 聚合闪兑成交：' + esc(d.summary) + '</b>' +
      '<p>代币已实时转入你的 ' + esc(NETS[d.net].cn) + ' 钱包，可在链上查验明细。</p>' +
      '<div class="stk-done-ops">' +
      '<a class="stk-mini-btn pri" href="' + d.href + '"' + extAttr + '>📒 查看链上记录</a>' +
      (d.isBuy && !d.a.native ? '<button type="button" class="stk-mini-btn" id="stk-done-w">➕ 添加 ' + esc(d.a.sym) + ' 到钱包显示</button>' : "") +
      '<button type="button" class="stk-mini-btn" id="stk-done-x">知道了</button>' +
      "</div></div>";
    var wbt = g("stk-done-w"); if (wbt) wbt.onclick = function () { watchAsset(d.a); };
    var xbt = g("stk-done-x"); if (xbt) xbt.onclick = function () { lastDone = null; paintDone(); };
  }

  function paintBoard() {
    var el = g("stk-board"); if (!el) return;
    var kw = low(listQ.trim()), all = curAssets(), mkt = curMkt(), bMap = curBal();
    var list = all.filter(function (a) {
      if (kw) return low(a.sym + " " + a.short + " " + a.cn + " " + a.en + " " + a.addr).indexOf(kw) >= 0;
      if (isAnubis()) {
        if (listCat === "coins" && a.group === "stock") return false;
        if (listCat === "major" && a.group !== "major") return false;
        if (listCat === "eco" && a.group !== "eco") return false;
        if (listCat === "stock" && a.group !== "stock") return false;
        if (listCat === "hot" && !(a.group === "stock" && a.hot)) return false;
        if (listCat === "mine" && !(bMap[a.id] && bMap[a.id] > 0n)) return false;
        return true;
      }
      if (listCat === "hot" && a.group !== "hot") return false;
      if (listCat === "alt" && a.group !== "alt") return false;
      if (listCat === "stable" && a.group !== "stable") return false;
      if (listCat === "mine" && !(bMap[a.id] && bMap[a.id] > 0n)) return false;
      return true;
    });

    var mineCnt = all.filter(function (a) { return bMap[a.id] && bMap[a.id] > 0n; }).length;
    var tabs;
    if (isAnubis()) {
      var coinCnt = all.filter(function (a) { return a.group !== "stock"; }).length;
      var ecoCnt = all.filter(function (a) { return a.group === "eco"; }).length;
      tabs = isCoinsView()
        ? [["coins", "全部币种 " + coinCnt], ["major", "主流 · 黄金 6"], ["eco", "火箭生态 " + ecoCnt], ["stock", "美股 15"]]
        : [["stock", "全部美股 15"], ["hot", "热门美股 8"], ["major", "主流 · 黄金 6"], ["eco", "火箭生态 " + ecoCnt]];
    } else {
      tabs = [["all", "全部 " + all.length], ["hot", "热门主流"], ["alt", "生态 · Meme"], ["stable", "稳定币"]];
    }
    if (mineCnt > 0) tabs.push(["mine", "我持有 " + mineCnt]);

    var tbar = g("stk-cats");
    if (tbar) {
      tbar.innerHTML = tabs.map(function (t) {
        return '<button type="button" data-cat="' + t[0] + '"' + (listCat === t[0] ? ' class="on"' : "") + ">" + t[1] + "</button>";
      }).join("");
      [].forEach.call(tbar.querySelectorAll("button"), function (b) {
        b.onclick = function () { listCat = b.getAttribute("data-cat"); paintBoard(); };
      });
    }

    el.innerHTML = list.map(function (a) {
      var m = mkt[a.id], h = bMap[a.id], hasH = h != null && h > 0n;
      var taxTag = a.tax > 0 ? '<i class="stk-tax">约 ' + a.tax + "% 卖税</i>" : "";
      var subMeta = isAnubis()
        ? esc(a.en) + " · 池 " + (m && m.tvl ? fmtTvl(m.tvl) : "—")
        : esc(a.en) + " · " + esc(netCfg().name) + " 全网聚合";
      var rightTag = isAnubis() ? (a.kind === "v2" ? "V2/V3" : "V3") : "400+ DEX";
      return '<div class="stk-row' + (a.id === selId ? " on" : "") + '" data-aid="' + a.id + '">' +
        '<div class="stk-rl">' + badgeHtml(a, true) +
        '<div class="stk-rn"><b>' + esc(a.sym) + ' <em>' + esc(a.cn) + "</em>" + taxTag + '</b>' +
        '<small>' + subMeta + (hasH ? ' · <i class="stk-hold">持 ' + fmtWei(h, a.d, 4) + "</i>" : "") + "</small></div></div>" +
        '<div class="stk-rr"><div class="stk-rpx"><b>' + (m && m.px ? fmtPx(m.px) : "—") + '</b><small>' + rightTag + "</small></div>" +
        '<div class="stk-rbs"><button type="button" class="stk-rb buy" data-go-buy="' + a.id + '">买</button>' +
        (hasH ? '<button type="button" class="stk-rb sell" data-go-sell="' + a.id + '">卖</button>' : "") +
        "</div></div></div>";
    }).join("") || (isAddr(listQ.trim()) ? "" : '<p class="stk-empty">没有找到对应标的，可直接粘贴该链的 0x 合约地址一键聚合闪兑</p>');
    [].forEach.call(el.querySelectorAll(".stk-row"), function (row) {
      row.onclick = function (e) {
        var bSell = e.target.closest("[data-go-sell]");
        var bBuy = e.target.closest("[data-go-buy]");
        var id = row.getAttribute("data-aid");
        if (bSell) { dir = "sell"; selectAsset(id, true); }
        else if (bBuy) { dir = "buy"; selectAsset(id, true); }
        else selectAsset(id, true);
      };
    });
    var peek = g("stk-mob-peek");
    if (peek) {
      var hotList = all.filter(function (a) {
        return isAnubis() ? (isCoinsView() ? a.group !== "stock" : a.group === "stock") : true;
      }).slice(0, 3);
      peek.innerHTML =
        '<div class="swp-peek-hd"><b>🔥 ' + (isCoinsView() ? esc(netCfg().name) + " 热门直达" : "热门美股直达") + '</b><button type="button" id="stk-peek-all">全部 ' + all.length + " 只 ›</button></div>" +
        '<div class="swp-peek-chips">' + hotList.map(function (a) {
          var m = mkt[a.id];
          return '<button type="button" class="swp-peek-chip' + (a.id === selId ? " on" : "") + '" data-aid="' + a.id + '">' +
            badgeHtml(a, true) + '<span><b>' + esc(a.sym) + '</b><small>' + (m && m.px ? fmtPx(m.px) : esc(a.cn)) + "</small></span></button>";
        }).join("") + "</div>";
      [].forEach.call(peek.querySelectorAll("button[data-aid]"), function (bt) {
        bt.onclick = function () { selectAsset(bt.getAttribute("data-aid"), true); };
      });
      var pAll = g("stk-peek-all");
      if (pAll) pAll.onclick = function () { pickSide = "asset"; pickOpen = true; gearOpen = false; paintGear(); paintPicker(); };
    }
  }

  function selectAsset(id, scrollTop) {
    if (!BY_ID[netKey] || !BY_ID[netKey][id]) return;
    selId = id;
    ensureDistinctPair(true);
    pickOpen = false;
    quote = null;
    manualSlip = false;
    syncAutoSlip();
    if (dir === "sell") { amtStr = ""; var inp = g("stk-amt"); if (inp) inp.value = ""; }
    paintMode();
    paintGear();
    paintSelectedMeta();
    paintBal();
    paintBoard();
    paintProbe();
    scheduleQuote();
    if (account && curBal()[id] == null) {
      var aObj = BY_ID[netKey][id], nk = netKey;
      readBal(nk, aObj.addr, account, aObj.native).then(function (v) {
        balByNet[nk][id] = v;
        if (alive() && netKey === nk) { paintBal(); paintBoard(); }
      }, function () {});
    }
    if (scrollTop) {
      var hero = g("stk-root");
      if (hero && hero.scrollIntoView) hero.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }
  function paintMode() {}
  function setBusy(on) {
    busy = on;
    var root = g("stk-root"); if (!root) return;
    var inp = g("stk-amt"); if (inp) inp.disabled = on;
    [].forEach.call(root.querySelectorAll("#stk-flip, #stk-max, #stk-qbar button, #stk-nets button, #stk-cd, #stk-gear, #stk-paybtn, #stk-pickbtn"), function (el) { el.disabled = on; });
    paintGo();
  }

  // ---------- 执行聚合闪兑（Anubis 与 全网 EVM 双引擎：严格锁价防降级 + 按当次额度精确授权）----------
  function calcMinOut(outAmt) {
    var m = outAmt * BigInt(10000 - Math.round(slipPct * 100)) / 10000n;
    return m > 0n ? m : 1n;
  }
  function anubisRouteKey(r) {
    return r ? (r.dex + ":" + r.kind + ":" + r.base + ":" + (r.fee || 0) + ":" + low(r.pool || "")) : "";
  }
  function quoteMatchesCur(q, nk, isBuy, aObj, pObj, amt) {
    return !!(q && q.outAmt > 0n && q.netKey === nk && q.isBuy === isBuy &&
      q.a && q.a.id === aObj.id && q.p && q.p.k === pObj.k && q.amtIn === amt);
  }
  function approveExact(nk, tok, spender, amt) {
    return rpcOn(nk, tok.addr, SEL.allowance + pad(account) + pad(spender)).then(function (alHex) {
      var al = BigInt(alHex && alHex !== "0x" ? alHex : "0x0");
      if (al >= amt) return;
      var amtLb = fmtWei(amt, tok.d, 4) + " " + tok.sym;
      var resetP = (al > 0n && nk === "ethereum" && ETH_ZERO_RESET_TOKENS[low(tok.addr)])
        ? sendTx(nk, { from: account, to: tok.addr, data: SEL.approve + pad(spender) + u256(0n) }, "重置 " + tok.sym + " 旧授权额度为 0")
        : Promise.resolve();
      return resetP.then(function () {
        return sendTx(nk, { from: account, to: tok.addr, data: SEL.approve + pad(spender) + u256(amt) }, "授权本次 " + amtLb + "（仅当次额度）");
      });
    });
  }

  function onGo() {
    if (busy) return;
    if (!account) {
      connect().then(function () { say(""); return loadBalances(); }).then(function () { paintGo(); }, function (e) { say(nice(e), true); });
      return;
    }
    var a = asset(), p = payTok(), isBuy = dir === "buy", nk = netKey;
    var inTok = isBuy ? p : a, outTok = isBuy ? a : p;
    var amt = toWei(amtStr, inTok.d);
    if (!amt || amt <= 0n) { var inp = g("stk-amt"); if (inp) inp.focus(); return; }
    var u = usableInBal();
    if (u != null && amt > u) { say(inTok.sym + " 余额不足", true); return; }
    if (amt >= MAX_U160) { say("输入数量过大", true); return; }

    // 执行前必须已有当前币对、当前数量且在 45 秒有效期内的页面报价；否则先刷新展示，要求用户核对后再确认，绝不盲签
    if (!quoteMatchesCur(quote, nk, isBuy, a, p, amt) || (Date.now() - (quote.at || 0)) > QUOTE_TTL_MS) {
      setBusy(true); lastDone = null; paintDone();
      say("正在刷新最新实时报价…");
      quoteExact(isBuy, a, p, amt).then(function (q) {
        if (alive() && netKey === nk) { quote = q; paintQuote(); }
        setBusy(false);
        if (q && q.outAmt > 0n) say("已刷新最新报价与最少到手金额，请核对后再点一次确认兑换。", true);
        else say("当前暂无法报价，请减小金额或稍后再试。", true);
      }, function (e) {
        setBusy(false);
        say(nice(e), true);
      });
      return;
    }

    var snapQ = quote;
    var slipBps = Math.round(slipPct * 100);
    var wantMin = calcMinOut(snapQ.outAmt);
    var wantVia = snapQ.via || "";
    var wantRouteKey = anubisRouteKey(snapQ.execRoute);

    setBusy(true); lastDone = null; paintDone();
    say("正在复核最新路线与最少到手金额…");
    var liveQ = snapQ;

    if (nk === "anubis") {
      var calldata = "";
      ready().then(function () {
        return quoteAnubisAgg(isBuy, a, p, amt);
      }).then(function (q) {
        if (!q || q.outAmt <= 0n) throw new Error("当前池子暂无法报价，请减小金额或稍后再试。");
        var liveMin = calcMinOut(q.outAmt);
        var liveRouteKey = anubisRouteKey(q.execRoute);
        // 路线变化或最新最少到手低于页面原确认值：自动拦截，刷新页面报价，强制用户重新核对确认
        if (liveRouteKey !== wantRouteKey || liveMin < wantMin) {
          quote = q;
          if (alive()) paintQuote();
          throw new Error("最新路线或最少到手金额已变动（原确认最少 " + fmtWei(wantMin, outTok.d, isBuy ? 6 : 2) + "，现为 " + fmtWei(liveMin, outTok.d, isBuy ? 6 : 2) + " " + outTok.sym + "），已自动拦下未发起签名。请核对最新报价后再点一次确认。");
        }
        liveQ = q; quote = q;
        if (alive()) paintQuote();
        calldata = buildAnubisCalldata(isBuy, q.execRoute, p, amt, liveMin);
        say("正在检查代币授权状态…");
        return approveExact("anubis", inTok, PERMIT2, amt);
      }).then(function () {
        return rpcOn("anubis", PERMIT2, SEL.p2Allow + pad(account) + pad(inTok.addr) + pad(UR));
      }).then(function (p2Hex) {
        var p2Amt = p2Hex && p2Hex.length >= 66 ? BigInt("0x" + p2Hex.slice(2, 66)) : 0n;
        var p2Exp = p2Hex && p2Hex.length >= 130 ? Number(BigInt("0x" + p2Hex.slice(66, 130))) : 0;
        if (p2Amt >= amt && p2Exp > Math.floor(Date.now() / 1000) + 180) return;
        var exp = BigInt(Math.floor(Date.now() / 1000) + PERMIT2_TTL_SEC);
        return sendTx("anubis", { from: account, to: PERMIT2, data: SEL.p2Approve + pad(inTok.addr) + pad(UR) + u256(amt) + u256(exp) }, "授权路由本次额度（30 分钟有效）");
      }).then(function () {
        say("正在链上安全预演…");
        return W.rpcOn("anubis", "eth_call", [{ from: account, to: UR, data: calldata }, "latest"]).catch(function () {
          throw new Error("链上预演未通过（可能价格刚波动超过滑点、含税币滑点偏低或余额不足），已拦下未发交易，币没有动。请适当调大滑点后再试。");
        });
      }).then(function () {
        var lbl = isBuy ? ("买入 " + a.sym + "（付 " + fmtWei(amt, p.d, 2) + " " + p.sym + "）") : ("卖出 " + fmtWei(amt, a.d, 4) + " " + a.sym);
        return sendTx("anubis", { from: account, to: UR, data: calldata }, lbl);
      }).then(function (hash) {
        onSwapDone(nk, hash, isBuy, a, inTok, outTok, amt, liveQ.outAmt, "anubis");
      }, onSwapFail);
    } else {
      // BSC / Polygon / Ethereum 全网多聚合器执行：严格锁定用户确认的 via 与 wantMin，禁止静默切路由降价放行
      var built = null;
      ready().then(function () {
        say("正在按已确认路线构建 " + snapQ.bestName + " 交易数据…");
        return fetch("/api/agg", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            chain: nk, src: snapQ.src, dst: snapQ.dst, sd: snapQ.sd, dd: snapQ.dd,
            amt: amt.toString(), sender: account, slip: slipBps,
            via: wantVia, sum: snapQ.sum, minOut: wantMin.toString()
          })
        }).then(function (r) { return r.json().catch(function () { return null; }); });
      }).then(function (b) {
        var staticList = EVM_ROUTERS[wantVia];
        var routerOk = b && isAddr(b.to) && (staticList ? staticList.indexOf(low(b.to)) >= 0 : (EVM_DYN_VIAS[wantVia] && low(b.to) !== low(inTok.addr) && low(b.to) !== low(outTok.addr)));
        var routeMismatch = !b || !b.ok || b.needConfirm || b.via !== wantVia || !routerOk || !b.data;
        var minDrop = !routeMismatch && (!b.min || BigInt(b.min) < wantMin);
        if (routeMismatch || minDrop) {
          var reason = (b && b.error) || "主路由构建失败或最新最少到手金额低于原确认值，已自动拦截未发起签名。";
          return quoteEvmAgg(isBuy, a, p, amt).then(function (fq) {
            if (alive() && netKey === nk && fq && fq.outAmt > 0n) { quote = fq; paintQuote(); }
            throw new Error(reason + " 页面已刷新最新路线与最少到手金额，请重新核对后再点一次确认。");
          }, function () {
            throw new Error(reason + " 请重新刷新报价后再试。");
          });
        }
        built = b;
        if (inTok.native || low(inTok.addr) === NATIVE_ADDR) return;
        var approveSpender = isAddr(built.approveTo) ? built.approveTo : built.to;
        say("正在检查 " + inTok.sym + " 授权状态…");
        return approveExact(nk, inTok, approveSpender, amt);
      }).then(function () {
        say("正在 " + NETS[nk].cn + " 链上安全预演…");
        var valHex = "0x" + BigInt(built.value || "0").toString(16);
        var callObj = { from: account, to: built.to, data: built.data };
        if (built.value && built.value !== "0") callObj.value = valHex;
        return W.rpcOn(nk, "eth_call", [callObj, "latest"]).catch(function () {
          throw new Error("链上预演未通过（可能价格波动超过滑点或余额/Gas 不足），已拦下未发交易，币没有动。请适当调大滑点或重新报价。");
        });
      }).then(function () {
        var valHex = "0x" + BigInt(built.value || "0").toString(16);
        var tx = { from: account, to: built.to, data: built.data };
        if (built.value && built.value !== "0") tx.value = valHex;
        var lbl = isBuy ? ("买入 " + a.sym + "（" + NETS[nk].name + "）") : ("卖出 " + a.sym + " 换 " + p.sym);
        return sendTx(nk, tx, lbl);
      }).then(function (hash) {
        onSwapDone(nk, hash, isBuy, a, inTok, outTok, amt, BigInt(built.out || liveQ.outAmt), built.via || wantVia);
      }, onSwapFail);
    }

    function onSwapDone(chainK, hash, buyFlag, aObj, inT, outT, inAmt, outAmt, viaTag) {
      // 成交后静默上报 tx 哈希与币种明细给后端独立查链核验并记入每日闪兑报表（失败不影响成交体验）
      try {
        var inNum = inAmt && inT ? Number(fmtWei(inAmt, inT.d, 6).replace(/,/g, "")) : 0;
        var outNum = outAmt && outT ? Number(fmtWei(outAmt, outT.d, 6).replace(/,/g, "")) : 0;
        var estUsd = (quote && quote.usd) ? Number(quote.usd) : (buyFlag && inT && /^(DAI|USDT|USDT·LZ|USDC)$/i.test(inT.sym) ? inNum : (!buyFlag && outT && /^(DAI|USDT|USDT·LZ|USDC)$/i.test(outT.sym) ? outNum : 0));
        fetch("/api/agg", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            action: "record", type: "agg", chain: chainK, tx: hash,
            kind: (chainK === "anubis" && aObj && aObj.group === "stock") ? "stocks" : "coins",
            via: viaTag || "",
            side: buyFlag ? "buy" : "sell",
            assetSym: aObj ? aObj.sym : "",
            assetCn: aObj ? (aObj.cn || "") : "",
            assetAddr: aObj ? aObj.addr : "",
            inSym: inT ? inT.sym : "", inAddr: inT ? inT.addr : "", inAmt: inNum,
            outSym: outT ? outT.sym : "", outAddr: outT ? outT.addr : "",
            outAmt: outAmt ? outAmt.toString() : "0", outAmtNum: outNum,
            volUsd: estUsd > 0 ? Math.round(estUsd * 100) / 100 : 0
          })
        }).catch(function () {});
      } catch (e) {}
      lastDone = {
        net: chainK, hash: hash, href: expTxHref(hash), isBuy: buyFlag, a: aObj,
        summary: fmtWei(inAmt, inT.d, buyFlag ? 4 : 4) + " " + inT.sym + " → 约 " + fmtWei(outAmt, outT.d, buyFlag ? 5 : 2) + " " + outT.sym
      };
      amtStr = ""; quote = null;
      var inp = g("stk-amt"); if (inp) inp.value = "";
      say(""); setBusy(false);
      paintDone(); paintQuote();
      loadBalances(); loadMarkets(true).then(function () { if (alive()) { paintBoard(); paintSelectedMeta(); } });
    }
    function onSwapFail(e) {
      setBusy(false);
      say(nice(e), true);
      loadBalances();
    }
  }

  // ---------- 页面入口 ----------
  function page(id, sub) {
    rid = id;
    var parts = location.hash.replace(/^#\/?/, "").split("/");
    var p1 = low(sub || parts[1] || ""), p2 = low(parts[2] || "");
    var norm1 = p1.replace(/on$/, "");
    var customAddrReq = "";
    listQ = "";

    if (p1 === "base" || p1 === "bsc" || p1 === "ethereum" || p1 === "arbitrum" || p1 === "polygon") {
      viewMode = "coins";
      netKey = p1;
      payKey = curPays().keys[0];
      listCat = "all";
      if (p2 && BY_ID[netKey][p2]) selId = p2;
      else if (isAddr(p2)) { customAddrReq = p2; listQ = p2; selId = curAssets()[0].id; }
      else selId = curAssets()[0].id;
    } else if (p1 === "coins" || p1 === "all") {
      viewMode = "coins";
      if (!NETS[netKey]) netKey = "anubis";
      payKey = curPays().keys[0];
      listCat = isAnubis() ? "coins" : "all";
      if (isAnubis() && (!BY_ID.anubis[selId] || BY_ID.anubis[selId].group === "stock")) selId = "eth";
      else if (!BY_ID[netKey][selId]) selId = curAssets()[0].id;
    } else if (isAddr(p1)) {
      viewMode = "coins";
      if (!NETS[netKey]) netKey = "anubis";
      payKey = curPays().keys[0];
      listCat = isAnubis() ? "coins" : "all";
      if (BY_ADDR[netKey][p1]) {
        selId = BY_ADDR[netKey][p1].id;
        if (isAnubis() && BY_ADDR.anubis[p1].group === "stock") { viewMode = "stocks"; listCat = "stock"; }
      } else {
        customAddrReq = p1; listQ = p1;
        selId = isAnubis() ? "eth" : curAssets()[0].id;
      }
    } else if (norm1 && BY_ID.anubis[norm1]) {
      netKey = "anubis";
      payKey = PAYS_BY_NET.anubis.keys[0];
      selId = norm1;
      viewMode = BY_ID.anubis[norm1].group === "stock" ? "stocks" : "coins";
      listCat = viewMode === "stocks" ? "stock" : "coins";
    } else {
      netKey = "anubis";
      payKey = PAYS_BY_NET.anubis.keys[0];
      viewMode = "stocks";
      listCat = "stock";
      if (!BY_ID.anubis[selId] || BY_ID.anubis[selId].group !== "stock") selId = "nvda";
    }
    ensureDistinctPair(true);
    pickOpen = false;
    quote = null;
    manualSlip = false;
    syncAutoSlip();
    try { if (A.otcKit && A.otcKit.M && A.otcKit.M().chain !== "anubis") A.otcKit.useMarket("ailgns"); } catch (e) {}

    var coinsOn = isCoinsView();
    var hTitle = coinsOn ? "全网聚合闪兑" : "美股闪兑";
    gearOpen = false;
    stopCd();

    A.app.innerHTML =
      '<div class="u2d swp stk swp-pro" id="stk-root">' +
      '<div class="swp-seg-wrap"><nav class="swp-jump swp-seg" aria-label="闪兑通道切换">' +
      '<a href="#/otc/swap"><span>⚡ OTC 闪兑</span><small>AiLGNS · LGNS</small></a>' +
      '<a href="#/stocks/coins"' + (coinsOn ? ' class="on"' : "") + '><span>🚀 聚合闪兑' + (coinsOn ? "" : '<em class="stk-new">新</em>') + '</span><small>6 链 5 路 · 0.3%</small></a>' +
      '<a href="#/stocks"' + (!coinsOn ? ' class="on"' : "") + '><span>📈 美股闪兑</span><small>15 只美股 · 0.3%</small></a>' +
      "</nav></div>" +
      '<div class="swp-stage">' +
      '<div class="swp-col-main">' +
      '<div id="stk-done"></div>' +
      '<section class="u2d-card u2d-main swp-card">' +
      '<div class="swp-top">' +
      '<div class="swp-top-l"><h2 class="swp-h1">' + hTitle + '</h2><span class="u2d-live swp-live"><i></i><em id="stk-live-t"></em></span></div>' +
      '<div class="swp-top-r">' +
      '<button type="button" class="swp-tool" id="stk-cd" title="点击立即刷新全网报价"><i class="swp-ring" id="stk-cd-ring"></i><span id="stk-cd-t">实时</span></button>' +
      '<button type="button" class="swp-tool" id="stk-gear" title="滑点与安全设置">⚙ <span id="stk-slip-lb">' + slipPct + '%</span></button>' +
      "</div></div>" +
      '<div class="swp-pop" id="stk-gear-pop" hidden></div>' +
      '<div class="stk-nets" id="stk-nets"></div>' +
      '<div class="swp-stack">' +
      '<div class="u2d-box" id="stk-box1"><div class="u2d-bh"><span class="u2d-tag from"><i></i>卖出</span><span class="u2d-balr">余额 <b id="stk-b1">—</b><button type="button" class="u2d-max" id="stk-max">最大</button></span></div>' +
      '<div class="u2d-bm"><div class="swp-amt-col"><input id="stk-amt" class="u2d-num" inputmode="decimal" placeholder="0" autocomplete="off"><div class="swp-usd" id="stk-usd1"></div></div><div id="stk-t1"></div></div>' +
      '<div class="u2d-qbar" id="stk-qbar"></div></div>' +
      '<div class="u2d-mid"><button type="button" class="u2d-flip" id="stk-flip" aria-label="买入和卖出对调" title="点一下，卖出与到账对调"><svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 4v12m0 0-3-3m3 3 3-3M13 16V4m0 0-3 3m3-3 3 3"/></svg></button></div>' +
      '<div class="u2d-box end"><div class="u2d-bh"><span class="u2d-tag to"><i></i>预计到账</span><span class="u2d-balr">余额 <b id="stk-b2">—</b></span></div>' +
      '<div class="u2d-bm"><div class="swp-amt-col"><output id="stk-get" class="u2d-num zero">0</output><div class="swp-usd" id="stk-usd2"></div></div><div id="stk-t2"></div></div></div>' +
      "</div>" +
      '<div id="stk-cmp-slot"></div>' +
      '<div class="swp-rate-bar" id="stk-rate-bar"></div>' +
      '<button type="button" id="stk-go" class="u2d-go"></button><p class="u2d-say" id="stk-say"></p>' +
      '<div class="swp-trust"><span>⚡ 单笔原子直连</span><span>🔒 链上预演防降级</span><span>🛡 仅批当次额度</span></div>' +
      '<div class="u2d-dt" id="stk-dt"></div>' +
      "</section>" +
      '<div class="swp-mob-peek" id="stk-mob-peek"></div>' +
      "</div>" +
      '<div class="swp-col-side">' +
      '<section class="u2d-card stk-mkt-card">' +
      '<div class="stk-mkt-hd"><div><h3 id="stk-mtitle"></h3><small>点任意标的即可切换买入 / 卖出 · 全网实时比价</small></div>' +
      '<button type="button" class="stk-ref" id="stk-ref">刷新行情</button></div>' +
      '<div class="stk-search"><input id="stk-q" type="search" value="' + esc(listQ) + '" autocomplete="off"></div>' +
      '<div id="stk-probe"></div>' +
      '<div class="stk-cats" id="stk-cats"></div>' +
      '<div class="stk-board" id="stk-board"></div>' +
      "</section>" +
      "</div>" +
      "</div>" +
      '<div class="stk-picker swp-modal" id="stk-picker" hidden></div>' +
      '<section class="u2d-card u2d-faq"><details><summary><span class="u2d-fqh"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l7 3v6c0 4.5-3 7.8-7 9-4-1.2-7-4.5-7-9V6l7-3z"/><path d="M9 12l2 2 4-4"/></svg>全网多链聚合与美股闪兑规则、费用与风险提示</span></summary>' +
      '<p class="note">① <b>六链全网 5 路聚合</b>：支持 <b>Anubis 链</b>（自动比价 RocketSwap V2 / V3 全部池子与 AiSwap，涵盖 15 只 Ondo 美股 + 20 只主流/火箭生态币 + 任意 0x 合约）以及全球高交易量公链 <b>Base / BSC 币安链 / 以太坊主网 / Arbitrum / Polygon</b>（5 路并行实时比价 <b>币安 Web3 + OKX Web3 + OpenOcean + KyberSwap + ParaSwap</b>，聚合全网 400+ DEX 深度，含 ETH、cbBTC、AERO、VIRTUAL、SOL、BNB、ARB、GMX、PEPE 等热门币及任意 0x 合约）。<b>AiLGNS 与 LGNS 除外</b>（请用顶部「⚡ OTC 闪兑」，0 滑点免 DEX 卖税）。</p>' +
      '<p class="note">② <b>手续费与合约卖税</b>：全链统一每笔收取 <b>0.3%</b> 平台路由服务费（原生原子结算，上方「预计到账」已扣除）。部分链上生态币合约本身自带卖出税（列表已标「约 X% 卖税」），该税由代币合约扣除、非本站收取，卖出时页面会自动调高滑点并在发交易前链上预演防失败。</p>' +
      '<p class="note">③ <b>非托管安全保障（五层防线 + 仅当次授权）</b>：全部交易直连各链官方白名单路由单笔原子成交，本站不托管资金；<b>代币授权一律仅批当次交易数量</b>（绝不默认给路由无限额度，Anubis Permit2 亦仅限当次额度与 30 分钟有效期）；发交易前严格核验<b>白名单路由、收币地址、原生币金额、链上预演与最低到手底线</b>——主路由失效、路线切换或最新最少到手低于页面原确认值时一律自动拦截并刷新报价要求重新确认，绝不静默降级成交。</p>' +
      '<p class="note">④ <b>风险与合规声明</b>：链上代币与美股映射代币并非传统券商账户，不代表股东投票权或分红承诺；第三方项目币存在高波动或合约税变动风险。本站仅提供非托管前端聚合路由工具，请遵守所在地法律法规，交易风险自担。</p>' +
      "</details></section>" +
      "</div>";

    var inp = g("stk-amt");
    inp.value = amtStr;
    inp.oninput = function () {
      amtStr = inp.value.replace(/[^\d.]/g, "");
      if (inp.value !== amtStr) inp.value = amtStr;
      paintQbar();
      scheduleQuote();
    };
    var box1 = g("stk-box1");
    if (box1) box1.onclick = function (e) {
      if (busy || e.target.closest("button, a, input")) return;
      inp.focus();
    };
    g("stk-max").onclick = function () {
      if (busy) return;
      if (!account) { say("请先连接钱包", true); return; }
      var u = usableInBal();
      if (u == null) { say("余额读取中，请稍候", true); return; }
      var a = asset(), p = payTok();
      amtStr = fmtWei(u, dir === "buy" ? p.d : a.d, dir === "buy" ? 4 : 6).replace(/,/g, "");
      inp.value = amtStr;
      paintQbar();
      scheduleQuote(true);
    };
    g("stk-flip").onclick = function () {
      if (busy) return;
      var fl = g("stk-flip");
      if (fl) { fl.classList.add("rot"); setTimeout(function () { if (fl) fl.classList.remove("rot"); }, 240); }
      dir = dir === "buy" ? "sell" : "buy";
      amtStr = ""; inp.value = ""; quote = null; manualSlip = false;
      stopCd();
      syncAutoSlip();
      paintGear(); paintSelectedMeta(); paintBal(); paintQuote(); paintGo();
    };
    g("stk-cd").onclick = function () {
      if (busy) return;
      if (amtStr && Number(amtStr) > 0) scheduleQuote(true);
      else loadMarkets(true).then(function () { if (alive()) { paintBoard(); paintSelectedMeta(); paintQuote(); } });
    };
    g("stk-gear").onclick = function (e) {
      e.stopPropagation();
      if (busy) return;
      gearOpen = !gearOpen;
      pickOpen = false;
      paintPicker();
      paintGear();
    };
    var rootEl = g("stk-root");
    if (rootEl) {
      rootEl.onclick = function (e) {
        if (gearOpen && !e.target.closest("#stk-gear-pop, #stk-gear")) { gearOpen = false; paintGear(); }
      };
      rootEl.addEventListener("error", function (e) {
        if (e.target && e.target.classList && e.target.classList.contains("stk-ico-img")) e.target.style.display = "none";
      }, true);
    }
    g("stk-go").onclick = onGo;
    g("stk-ref").onclick = function () {
      var bt = g("stk-ref"); if (bt) bt.textContent = "刷新中…";
      loadMarkets(true).then(function () {
        if (!alive()) return;
        if (bt) bt.textContent = "刷新行情";
        paintBoard(); paintSelectedMeta(); paintQuote();
      });
    };
    var sq = g("stk-q");
    if (sq) sq.oninput = function () {
      listQ = sq.value;
      if (isAddr(listQ.trim())) probeCustomToken(listQ.trim());
      paintProbe(); paintBoard();
    };

    paintChrome(); paintNets(); paintGear(); paintSelectedMeta(); paintBal(); paintQuote(); paintGo(); paintDone(); paintProbe(); paintBoard();
    if (customAddrReq) {
      probeCustomToken(customAddrReq).then(function (r) {
        if (alive() && r && r.status === "ready" && r.asset) selectAsset(r.asset.id, false);
      });
    }
    loadMarkets(false).then(function () {
      if (!alive()) return;
      paintBoard(); paintSelectedMeta();
      if (!amtStr) paintQuote();
    });
    if (A.otcKit && A.otcKit.silentAccount) {
      A.otcKit.silentAccount().then(function () {
        if (!alive()) return;
        var acc = A.otcKit.account && A.otcKit.account();
        if (acc) { account = low(acc); loadBalances(); paintGo(); }
      });
    }
  }

  A.pages.stocks = page;
})();
