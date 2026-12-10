// 📈 Anubis 全链 Ave 看盘后端接口（仅限 Anubis 链 Chain ID 6714 所有代币）
// 融合三源数据 + KV 抗限流缓存 + 链上直连兜底：
//   1) GeckoTerminal networks/anubis（全链活跃池、5m/1h/6h/24h 涨跌、24h 成交额、买卖笔数、TVL、FDV）
//   2) Anubis 链上直连批量 RPC（核心生态 + 15 只美股 + 主流币 + AiSwap 全池实时储备/价格、任意 V2/V3 池实时成交 & K 线兜底）
//   3) Blockscout Anubis 浏览器（全链 ERC-20 代币目录、持币地址数、总发行量、Top 20 持币排行、代币图标）
//
// 路由：
//   GET /api/anubis-market                       → 全链代币列表 + 全链统计 + 热门/新池标记
//   GET /api/anubis-market?act=token&q=<slug|0x> → 单币深度详情（价格、全池、Top20 持币、实时链上成交、安全体检）
//   GET /api/anubis-market?act=ohlcv&pool=0x...  → 任意 Anubis 池子通用 K 线（1m/5m/15m/1h/4h/1d）
//   GET /api/anubis-market?act=search&q=<kw|0x>  → 全链代币搜索（支持粘贴任意 0x 合约地址实时查链）

import { rpcFetch } from "../../lib/rpcfetch.js";
import { RPCS } from "../../lib/teamlib.js";
import { AISWAP } from "../../lib/aiswap.js";

const BLOCKSCOUT = "https://browser.anubispace.org/api/v2";
const GT_BASE = "https://api.geckoterminal.com/api/v2";

const DAI       = "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14";
const OLD_USDT  = "0xdfb6a28bc6dc51fed17c27c880f2c66cdd040a3e";
const LZ_USDT   = "0xa0bd8b3d33718f623c5c1f1551b5b069f6a4f127";
const USDC      = "0x7dd9c7cbc32df500fa3c06fd60cd62c4e97b2eef";
const AILGNS    = "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb";
const LGNS      = "0x4d1d808a081fdac440703b3765fc61f8028c06b8";
const GLGNS     = "0xf140a92c156e76f5a1d3d6f96284b250330f8f4c";
const FLGNS     = "0xffffbe730e2cde54d8928d36f547e41deb66aaaa";
const A_TOK     = "0xa921267c56b3a57696d6fd7949c9fad0a8e0c177";
const FAKE_AIL  = "0xdf14564c8a4a6a55a1dc5ed0e966c414c1e22092";
const ZERO_ADDR = "0x0000000000000000000000000000000000000000";
const DEAD_ADDR = "0x000000000000000000000000000000000000dead";

const V2_FACTORY = "0xaf6f4e641c86a25518509bc840051a8652af598a";
const V2_ROUTER  = "0x3e412e02b6157fbe80b6c6697f3ce1142e629019";
const V3_FACTORY = "0xbf1b0e9878e782c799010454c1a65acd334f666f";
const V3_QUOTER  = "0xf6e8378bac869885c6dc9d233ddc4e46392e44de";
const AISWAP_FAC = AISWAP.contracts.factory.toLowerCase();

const TOPIC_V2_SWAP = "0xd78ad95fa46c994b6551d0da85fc275fe613ce37657fb8d5e3d130840159d822";
const TOPIC_V2_SYNC = "0x1c411e9a96e071241c2f21f7726b17ae89e3cab4c78be50e062b03a9fffbbad1";
const TOPIC_V3_SWAP = "0xc42079f94a6350d7e6235f29174924f928cc2ac818eb64fed8004e115fbcca67";

const STABLES = new Set([DAI, OLD_USDT, LZ_USDT, USDC]);
const QUOTES_ORDER = [DAI, LZ_USDT, OLD_USDT, USDC, AILGNS, LGNS];

const K_GT_SNAP  = "ave:gt:v2";
const K_GT_LOCK  = "ave:gt:lock";
const K_BS_SNAP  = "ave:bs:v2";
const K_BS_LOCK  = "ave:bs:lock";
const K_MKT_SNAP = "ave:mkt:v2";

// 核心内置 Anubis 代币元数据（本地高清图标 + 分类 + 交易直达 + 安全标签）
const CORE_CATALOG = [
  // 核心生态
  { slug: "ailgns", addr: AILGNS, sym: "AiLGNS", name: "AiLGNS (AWAKE HELIX)", dec: 18, cat: "core", verify: "official", ico: "icons/tokens/ailgns.png?v=1", pool: "0x0a1cce65d995c6c5100e6f5ba3c388ef34cecaf0", kind: "v2", base: DAI, baseDec: 18, baseSym: "DAI", dex: "RocketSwap", trade: "#/otc/ailgns", tradeLb: "去 OTC 零滑点买卖", rank: 1000 },
  { slug: "lgns",   addr: LGNS,   sym: "LGNS",   name: "Origin LGNS (Anubis)", dec: 9,  cat: "core", verify: "official", ico: "icons/tokens/lgns.png?v=1",   pool: "0x32a4586797e3f561f41c0f47ca57ed08d64f3dc0", kind: "v2", base: DAI, baseDec: 18, baseSym: "DAI", dex: "RocketSwap", trade: "#/otc/lgns",   tradeLb: "去 OTC 避高卖税", tax: "DEX 卖出约有高额卖税，建议走本站 OTC 1% 手续费", rank: 990 },
  { slug: "glgns",  addr: GLGNS,  sym: "gLGNS",  name: "Governance LGNS",      dec: 18, cat: "core", verify: "official", ico: "icons/tokens/glgns.png?v=1",  pool: "0x8c4ea5dac01e2e8fb67f50201aa2e10a6949c58d", kind: "v2", base: DAI, baseDec: 18, baseSym: "DAI", dex: "RocketSwap", trade: "#/otc/glgns",  tradeLb: "去 OTC 秒成交",   tax: "DEX 卖出扣 2% 税，本站做市深度舱固定 1% 秒成", rank: 980 },
  { slug: "flgns",  addr: FLGNS,  sym: "fLGNS",  name: "fLGNS",                dec: 18, cat: "core", verify: "official", ico: "icons/tokens/flgns.png?v=1",  pool: "0xb4d6674f47a93b17588908aa2e7c6cb3dceb046a", kind: "v2", base: DAI, baseDec: 18, baseSym: "DAI", dex: "RocketSwap", trade: "#/stocks/coins", tradeLb: "去聚合闪兑", rank: 960 },
  { slug: "a",      addr: A_TOK,  sym: "A",      name: "Anubis A Token",       dec: 18, cat: "core", verify: "official", ico: "icons/tokens/a.png?v=1",      pool: "0xda24d74aa53c68911648b90a23517f8a92d3e730", kind: "v2", base: DAI, baseDec: 18, baseSym: "DAI", dex: "RocketSwap", trade: "#/stocks/coins", tradeLb: "去聚合闪兑", rank: 950 },
  { slug: "usdt",   addr: OLD_USDT, sym: "USDT", name: "Anubis Bridge USDT",   dec: 6,  cat: "core", verify: "official", ico: "icons/tokens/usdt.png?v=1",   pool: "0x882df4b0fb50a229c3b4124eb18c759911485bfb", kind: "v2", base: DAI, baseDec: 18, baseSym: "DAI", dex: "RocketSwap", trade: "#/usdt", tradeLb: "去 USDT 跨链桥", rank: 940 },
  { slug: "usdc",   addr: USDC,   sym: "USDC",   name: "Anubis USDC",          dec: 6,  cat: "core", verify: "official", ico: "icons/tokens/usdc.png?v=1",   pool: "0x02fece8875b5f00561d883289794b46dc94dfe92", kind: "v2", base: DAI, baseDec: 18, baseSym: "DAI", dex: "RocketSwap", trade: "#/stocks/coins", tradeLb: "去聚合闪兑", rank: 930 },
  // 生态高流动性代币
  { slug: "rm",     addr: "0x2e045e1380f5f5b6e7550328910a7377c9fce59d", sym: "RM",     name: "Rome (RM)",        dec: 9,  cat: "eco", verify: "official", ico: "icons/tokens/anubis.png?v=1", pool: "0x8cbabf4e076baaad295fd32b3249e7f9d812b9c5", kind: "v2", base: OLD_USDT, baseDec: 6, baseSym: "USDT", dex: "RocketSwap", trade: "#/stocks/coins", tradeLb: "去聚合闪兑", rank: 880 },
  { slug: "adao2",  addr: "0x7a242e5815c9b406dab597388f33c83bb0caa79e", sym: "ADAO2",  name: "ADAO2",            dec: 9,  cat: "eco", verify: "official", ico: "icons/tokens/adao2.png?v=1",  pool: "0xb49e0c3685d9c0a4e4fdf1f56cf567de77b73a0f", kind: "v2", base: OLD_USDT, baseDec: 6, baseSym: "USDT", dex: "RocketSwap", trade: "#/stocks/coins", tradeLb: "去聚合闪兑", rank: 870 },
  { slug: "got",    addr: "0x90bc71d80923f85c1d73f60bd462fbf512a3558f", sym: "GOT2",   name: "GOT2",             dec: 9,  cat: "eco", verify: "official", ico: "icons/tokens/got.png?v=1",    pool: "0x813a08e26c33e72268968e4550c28990faa2d823", kind: "v2", base: OLD_USDT, baseDec: 6, baseSym: "USDT", dex: "RocketSwap", trade: "#/stocks/coins", tradeLb: "去聚合闪兑", rank: 860 },
  { slug: "gd",     addr: "0x21b6b0b3fab224921d3054d187e324a673411b4c", sym: "GD",     name: "GD",               dec: 18, cat: "eco", verify: "official", ico: "icons/tokens/gd.png?v=1",     pool: "0x5c4e917a8877a752bdf54b81a6cbd2c6e61da2aa", kind: "v2", base: OLD_USDT, baseDec: 6, baseSym: "USDT", dex: "RocketSwap", trade: "#/stocks/coins", tradeLb: "去聚合闪兑", rank: 850 },
  { slug: "gwkey",  addr: "0xcb1f55dc842f22e5f1ffcfde83c24b068c887eca", sym: "GWKEY",  name: "GWKEY",            dec: 18, cat: "eco", verify: "official", ico: "icons/tokens/gwkey.png?v=1",  pool: "0x5ee094d77791956a975c9a64a73ce104d5efb5f1", kind: "v2", base: OLD_USDT, baseDec: 6, baseSym: "USDT", dex: "RocketSwap", trade: "#/stocks/coins", tradeLb: "去聚合闪兑", rank: 840 },
  { slug: "ves",    addr: "0xde25bcbf9717e4551801312b04b1a9f3c508ef75", sym: "VES",    name: "VES",              dec: 9,  cat: "eco", verify: "official", ico: "icons/tokens/ves.png?v=1",    pool: "0x7e634f7fa12658a80f609cf206634b05a257808f", kind: "v2", base: OLD_USDT, baseDec: 6, baseSym: "USDT", dex: "RocketSwap", trade: "#/stocks/coins", tradeLb: "去聚合闪兑", rank: 830 },
  { slug: "aug",    addr: "0x5df8fd82020d7e128f4006bf91465987b1dea57f", sym: "AUG",    name: "AUG",              dec: 18, cat: "eco", verify: "official", ico: "icons/tokens/aug.png?v=1",    pool: "0x1c208b7b3b9cc435b490ca07c51a80e10dbb68a5", kind: "v2", base: OLD_USDT, baseDec: 6, baseSym: "USDT", dex: "RocketSwap", trade: "#/stocks/coins", tradeLb: "去聚合闪兑", rank: 820 },
  { slug: "oft",    addr: "0x90ba17416946622b37a833580aaebb2512558858", sym: "OFT",    name: "OFT",              dec: 18, cat: "eco", verify: "official", ico: "icons/tokens/anubis.png?v=1", pool: "0x5d064ebe2d7f46a11f4e238b75cb9588eb8120b1", kind: "v2", base: DAI,      baseDec: 18, baseSym: "DAI", dex: "RocketSwap", trade: "#/stocks/coins", tradeLb: "去聚合闪兑", rank: 810 },
  { slug: "muse",   addr: "0x4a70b520451fb4fdb507cee569642c1b5a1a78a0", sym: "MUSE",   name: "MUSE",             dec: 18, cat: "eco", verify: "official", ico: "icons/tokens/muse.png?v=1",   pool: "0x3a6e4181133b6100458b1ff0f8b574719380c789", kind: "v2", base: DAI,      baseDec: 18, baseSym: "DAI", dex: "RocketSwap", trade: "#/stocks/coins", tradeLb: "去聚合闪兑", rank: 800 },
  { slug: "vst",    addr: "0x2241691acf995f0fd64a014ca0abf6027c116992", sym: "VST",    name: "VST",              dec: 18, cat: "eco", verify: "official", ico: "icons/tokens/vst.png?v=1",    pool: "0xf4ffaecbe3c436c9bf2f28b6cfbbbbacc9dbef42", kind: "v2", base: OLD_USDT, baseDec: 6, baseSym: "USDT", dex: "RocketSwap", trade: "#/stocks/coins", tradeLb: "去聚合闪兑", rank: 790 },
  { slug: "sweets", addr: "0x2654d71e897d769dab854d9dc00b3165716f3fa7", sym: "SWEETS", name: "SWEETS",           dec: 18, cat: "eco", verify: "official", ico: "icons/tokens/anubis.png?v=1", pool: "0x9f831816b32fe71971b00634bdd75e1071eac653", kind: "v2", base: OLD_USDT, baseDec: 6, baseSym: "USDT", dex: "RocketSwap", trade: "#/stocks/coins", tradeLb: "去聚合闪兑", rank: 780 },
  // 主流跨链与黄金
  { slug: "wbtc",   addr: "0x287a0e98fec5c41fbaf53b63882a602a24d21640", sym: "WBTC",   name: "Wrapped BTC (Anubis)",  dec: 8,  cat: "major", verify: "official", ico: "icons/tokens/wbtc.png?v=1", pool: "0x32f8fc097059dfb864abaedccf14685a342090e4", kind: "v2", base: LZ_USDT, baseDec: 6, baseSym: "USDT", dex: "RocketSwap", trade: "#/stocks/coins", tradeLb: "去聚合闪兑", rank: 770 },
  { slug: "eth",    addr: "0xca326ae4fe47d07e7d20421170dadacd92ed694c", sym: "ETH",    name: "Bridged ETH (Anubis)",  dec: 18, cat: "major", verify: "official", ico: "icons/tokens/eth.png?v=1",  pool: "0xb300517edddc428ca9da0816310beb423c61371b", kind: "v2", base: DAI,     baseDec: 18, baseSym: "DAI", dex: "RocketSwap", trade: "#/stocks/coins", tradeLb: "去聚合闪兑", rank: 760 },
  { slug: "bnb",    addr: "0x699d13487ed6b78953da2750887b58ef738f9636", sym: "BNB", name: "Bridged BNB (Anubis)", dec: 18, cat: "major", verify: "official", ico: "icons/tokens/bnb.png?v=1", pool: "0x32a56994c3c26281a3e10f3a5bfd217acb5e901e", kind: "v2", base: DAI, baseDec: 18, baseSym: "DAI", dex: "RocketSwap", trade: "#/stocks/coins", tradeLb: "去聚合闪兑", rank: 750 },
  { slug: "pol",    addr: "0x72cf15f74657bb00dd1d8dd475248dee644f689a", sym: "POL",    name: "Bridged POL (Anubis)",  dec: 18, cat: "major", verify: "official", ico: "icons/tokens/pol.png?v=1",  pool: "0xf8fb91118b49c05e43ad2b6d1ba91ce19ac0818f", kind: "v2", base: DAI,     baseDec: 18, baseSym: "DAI", dex: "RocketSwap", trade: "#/stocks/coins", tradeLb: "去聚合闪兑", rank: 740 },
  { slug: "paxg",   addr: "0x7a0b1fa85d1e89116256d5250d4c368d752c3e79", sym: "PAXG",   name: "PAX Gold (Anubis)",     dec: 18, cat: "major", verify: "official", ico: "icons/tokens/paxg.png?v=1", pool: "0x306c616022a76c72772b2cb5fe9293d26d62a7e5", kind: "v2", base: LZ_USDT, baseDec: 6, baseSym: "USDT", dex: "RocketSwap", trade: "#/stocks/coins", tradeLb: "去聚合闪兑", rank: 730 },
  // 15 只 Ondo 链上美股
  { slug: "nvda",   addr: "0xcc1b7bc3ddec73986c63e878c7c81e614d030a5d", sym: "NVDAon",  name: "英伟达 NVIDIA (Ondo)",     dec: 18, cat: "stock", verify: "official", ico: "icons/tokens/nvda.png?v=1",  pool: "0xbf8d0e1fae298696fa4f1b9be6e9dfb1c9edd4d7", kind: "v2", fee: 0,    base: LZ_USDT, baseDec: 6, baseSym: "USDT", dex: "RocketSwap",    trade: "#/stocks", tradeLb: "去美股闪兑", rank: 700 },
  { slug: "tsla",   addr: "0x2700fdffbbc8be673e80b7faf8a302f5b5196c90", sym: "TSLAon",  name: "特斯拉 Tesla (Ondo)",      dec: 18, cat: "stock", verify: "official", ico: "icons/tokens/tsla.png?v=1",  pool: "0x6f9eee6e7e7d8ea579f5fcbef013cd35e3f326c3", kind: "v3", fee: 3000, base: LZ_USDT, baseDec: 6, baseSym: "USDT", dex: "RocketSwap V3", trade: "#/stocks", tradeLb: "去美股闪兑", rank: 695 },
  { slug: "aapl",   addr: "0xc6d0778718d40f31422e60f25299a04878e8d9c2", sym: "AAPLon",  name: "苹果 Apple (Ondo)",        dec: 18, cat: "stock", verify: "official", ico: "icons/tokens/aapl.png?v=1",  pool: "0x7cfc00299a3234b04a4ea869c8d082370b5c01b3", kind: "v3", fee: 3000, base: LZ_USDT, baseDec: 6, baseSym: "USDT", dex: "RocketSwap V3", trade: "#/stocks", tradeLb: "去美股闪兑", rank: 690 },
  { slug: "spcx",   addr: "0x4ab3dab17a8607f874cd9987ee57fc972bee8d04", sym: "SPCXon",  name: "SpaceX 概念 (Ondo)",       dec: 18, cat: "stock", verify: "official", ico: "icons/tokens/anubis.png?v=1",pool: "0x903eb7db5bb81d3f7d48f0e766fdfff71f46b8a8", kind: "v2", fee: 0,    base: LZ_USDT, baseDec: 6, baseSym: "USDT", dex: "RocketSwap",    trade: "#/stocks", tradeLb: "去美股闪兑", rank: 685 },
  { slug: "googl",  addr: "0xa37e25c021851f49a14f3490be2c410b8a2226f8", sym: "GOOGLon", name: "谷歌 Alphabet (Ondo)",     dec: 18, cat: "stock", verify: "official", ico: "icons/tokens/googl.png?v=1", pool: "0x1f53510ecc2b657d4901ab21d76577633611e09b", kind: "v3", fee: 3000, base: LZ_USDT, baseDec: 6, baseSym: "USDT", dex: "RocketSwap V3", trade: "#/stocks", tradeLb: "去美股闪兑", rank: 680 },
  { slug: "msft",   addr: "0xc8fa84483eebf11f2a7f61acc0417e84e7043845", sym: "MSFTon",  name: "微软 Microsoft (Ondo)",    dec: 18, cat: "stock", verify: "official", ico: "icons/tokens/msft.png?v=1",  pool: "0x643b73ba42447eb94aabfb67d0b5a6e5176d8a6a", kind: "v3", fee: 3000, base: LZ_USDT, baseDec: 6, baseSym: "USDT", dex: "RocketSwap V3", trade: "#/stocks", tradeLb: "去美股闪兑", rank: 675 },
  { slug: "amd",    addr: "0x7c2ff3733683817b66834b29562a6af4a70ef7f9", sym: "AMDon",   name: "AMD (Ondo)",               dec: 18, cat: "stock", verify: "official", ico: "icons/tokens/amd.png?v=1",   pool: "0x9a31218eb4825da2f57f4cbf71b9521b421537bc", kind: "v3", fee: 3000, base: LZ_USDT, baseDec: 6, baseSym: "USDT", dex: "RocketSwap V3", trade: "#/stocks", tradeLb: "去美股闪兑", rank: 670 },
  { slug: "intc",   addr: "0x7c29ce7aaa51c3cc671805449a79078d926babc3", sym: "INTCon",  name: "英特尔 Intel (Ondo)",      dec: 18, cat: "stock", verify: "official", ico: "icons/tokens/intc.png?v=1",  pool: "0x764d957d1b090d7cdbc811aec2243fc1f39dec90", kind: "v3", fee: 3000, base: LZ_USDT, baseDec: 6, baseSym: "USDT", dex: "RocketSwap V3", trade: "#/stocks", tradeLb: "去美股闪兑", rank: 665 },
  { slug: "crcl",   addr: "0xd578d5f983da24f27f5506fa5285ee54778ac8ff", sym: "CRCLon",  name: "Circle (Ondo)",            dec: 18, cat: "stock", verify: "official", ico: "icons/tokens/crcl.png?v=1",  pool: "0x6b042ce125f6028526898a617d59082c43c3ff66", kind: "v3", fee: 3000, base: LZ_USDT, baseDec: 6, baseSym: "USDT", dex: "RocketSwap V3", trade: "#/stocks", tradeLb: "去美股闪兑", rank: 660 },
  { slug: "mrna",   addr: "0x551f93186cc1a123481b7bbc11d056a899d7b9e1", sym: "MRNAon",  name: "Moderna (Ondo)",           dec: 18, cat: "stock", verify: "official", ico: "icons/tokens/mrna.png?v=1",  pool: "0x3c34d81402221f7e24732b9659593a1695b2cd60", kind: "v3", fee: 3000, base: LZ_USDT, baseDec: 6, baseSym: "USDT", dex: "RocketSwap V3", trade: "#/stocks", tradeLb: "去美股闪兑", rank: 655 },
  { slug: "mu",     addr: "0x567c7f4587532ff4645d46c2546e80ade6782b12", sym: "MUon",    name: "美光 Micron (Ondo)",       dec: 18, cat: "stock", verify: "official", ico: "icons/tokens/mu.png?v=1",    pool: "0xb61dc1ecdc03d7e403a1ccda9815f9229a37bb9c", kind: "v3", fee: 3000, base: LZ_USDT, baseDec: 6, baseSym: "USDT", dex: "RocketSwap V3", trade: "#/stocks", tradeLb: "去美股闪兑", rank: 650 },
  { slug: "gme",    addr: "0x033815b275eda321bccfa5487728cbc7f87beb20", sym: "GMEon",   name: "GameStop (Ondo)",          dec: 18, cat: "stock", verify: "official", ico: "icons/tokens/gme.png?v=1",   pool: "0x734697b518208800d16c2ff98f3b39871ff33f70", kind: "v3", fee: 3000, base: LZ_USDT, baseDec: 6, baseSym: "USDT", dex: "RocketSwap V3", trade: "#/stocks", tradeLb: "去美股闪兑", rank: 645 },
  { slug: "nflx",   addr: "0xa77609896bb3d6d4db05d06c957cb0c611f58f31", sym: "NFLXon",  name: "奈飞 Netflix (Ondo)",      dec: 18, cat: "stock", verify: "official", ico: "icons/tokens/nflx.png?v=1",  pool: "0xf2c1ea59577176d3fccc19ea99da7dd07dd37159", kind: "v3", fee: 3000, base: LZ_USDT, baseDec: 6, baseSym: "USDT", dex: "RocketSwap V3", trade: "#/stocks", tradeLb: "去美股闪兑", rank: 640 },
  { slug: "sndk",   addr: "0x51dbea18a37b503c1207b6b6ceb678182f72a91e", sym: "SNDKon",  name: "SanDisk (Ondo)",           dec: 18, cat: "stock", verify: "official", ico: "icons/tokens/anubis.png?v=1",pool: "0xb5b8d609cf6efbd69e351f0ab627b8174563e221", kind: "v3", fee: 3000, base: LZ_USDT, baseDec: 6, baseSym: "USDT", dex: "RocketSwap V3", trade: "#/stocks", tradeLb: "去美股闪兑", rank: 635 },
  { slug: "mstr",   addr: "0x0dfd1c436ddcafe468eea8d67e47a5bb315f389c", sym: "MSTRon",  name: "MicroStrategy (Ondo)",     dec: 18, cat: "stock", verify: "official", ico: "icons/tokens/mstr.png?v=1",  pool: "0x60d0f4394c8e7d0f72016779885311bb36398a1d", kind: "v3", fee: 3000, base: LZ_USDT, baseDec: 6, baseSym: "USDT", dex: "RocketSwap V3", trade: "#/stocks", tradeLb: "去美股闪兑", rank: 630 }
];

const CORE_BY_ADDR = Object.fromEntries(CORE_CATALOG.map((c) => [c.addr.toLowerCase(), c]));
const CORE_BY_SLUG = Object.fromEntries(CORE_CATALOG.map((c) => [c.slug, c]));

const low = (s) => String(s || "").toLowerCase();
const isAddr = (s) => /^0x[0-9a-f]{40}$/.test(low(s));
const pad = (a) => low(a).replace(/^0x/, "").padStart(64, "0");
const u256 = (n) => BigInt(n).toString(16).padStart(64, "0");
const word = (h, i) => {
  const s = String(h || "").replace(/^0x/, "");
  const slice = s.slice(i * 64, i * 64 + 64);
  return slice.length === 64 ? BigInt("0x" + slice) : 0n;
};
const s256 = (h, i) => {
  const v = word(h, i);
  return v >= (1n << 255n) ? v - (1n << 256n) : v;
};
const hex = (n) => "0x" + Math.max(0, Math.floor(n)).toString(16);

function decAbiStr(h) {
  try {
    const s = String(h || "").replace(/^0x/, "");
    if (s.length < 64) return "";
    if (s.length === 64) {
      // bytes32 string fallback
      let out = "";
      for (let i = 0; i < 64; i += 2) {
        const b = parseInt(s.slice(i, i + 2), 16);
        if (b >= 32 && b < 127) out += String.fromCharCode(b);
      }
      return out.trim();
    }
    const len = Number(word(h, 1));
    if (!len || len > 128) return "";
    const raw = s.slice(128, 128 + len * 2);
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = parseInt(raw.slice(i * 2, i * 2 + 2), 16);
    return new TextDecoder().decode(bytes).replace(/\0/g, "").trim();
  } catch (e) { return ""; }
}

async function rpc(method, params) {
  let err;
  for (let k = 0; k < RPCS.length * 2; k++) {
    try {
      const r = await rpcFetch(RPCS[k % RPCS.length], {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params })
      });
      const j = await r.json();
      if (j.error) throw new Error(j.error.message || "rpc error");
      return j.result;
    } catch (e) { err = e; }
  }
  throw err;
}

async function rpcBatch(calls) {
  const out = {};
  for (let s = 0; s < calls.length; s += 80) {
    const chunk = calls.slice(s, s + 80);
    let ok = false;
    for (let k = 0; k < RPCS.length && !ok; k++) {
      try {
        const r = await rpcFetch(RPCS[k], {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(chunk)
        });
        const arr = await r.json();
        if (Array.isArray(arr)) {
          for (const x of arr) if (x && typeof x.id === "number") out[x.id] = x.result || "";
          ok = true;
        }
      } catch (e) {}
    }
  }
  return out;
}

async function fetchJson(url, timeoutMs = 8000) {
  const ac = new AbortController();
  const tm = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const r = await fetch(url, {
      signal: ac.signal,
      headers: { "user-agent": "Mozilla/5.0", accept: "application/json" }
    });
    if (!r.ok) return { _err: r.status };
    return await r.json();
  } catch (e) {
    return { _err: "timeout" };
  } finally {
    clearTimeout(tm);
  }
}

function normAddrFromGtId(id) {
  const s = String(id || "");
  const idx = s.indexOf("_0x");
  return idx >= 0 ? s.slice(idx + 1).toLowerCase() : "";
}

function parseGtPool(p, inc) {
  const a = (p && p.attributes) || {};
  const rel = (p && p.relationships) || {};
  const poolAddr = low(a.address || normAddrFromGtId(p && p.id));
  if (!isAddr(poolAddr)) return null;
  const btId = (rel.base_token && rel.base_token.data && rel.base_token.data.id) || "";
  const qtId = (rel.quote_token && rel.quote_token.data && rel.quote_token.data.id) || "";
  const dexId = (rel.dex && rel.dex.data && rel.dex.data.id) || "rocket-swap";
  const bt = inc[btId] || {};
  const qt = inc[qtId] || {};
  const bAddr = low(bt.address || normAddrFromGtId(btId));
  const qAddr = low(qt.address || normAddrFromGtId(qtId));
  if (!isAddr(bAddr) || !isAddr(qAddr)) return null;

  // 若 base 是稳定币、quote 是非稳定币（如 USDT/PAXG、USDT/LGNS），翻转方向让目标代币成为主币
  const flip = STABLES.has(bAddr) && !STABLES.has(qAddr);
  const tokAddr = flip ? qAddr : bAddr;
  const quoteAddr = flip ? bAddr : qAddr;
  const tokMeta = flip ? qt : bt;
  const quoteMeta = flip ? bt : qt;

  const pxRaw = Number(flip ? a.quote_token_price_usd : a.base_token_price_usd) || 0;
  const pc = a.price_change_percentage || {};
  // 若翻转了方向，涨跌幅方向取反（近似：1/(1+r)-1）
  const adjPct = (v) => {
    const n = Number(v);
    if (!isFinite(n)) return null;
    if (!flip) return Math.round(n * 100) / 100;
    const f = 1 + n / 100;
    return f > 0.05 ? Math.round(((1 / f) - 1) * 10000) / 100 : null;
  };
  const vol24 = Number((a.volume_usd && a.volume_usd.h24) || 0) || 0;
  const vol1h = Number((a.volume_usd && a.volume_usd.h1) || 0) || 0;
  const liqUsd = Number(a.reserve_in_usd || 0) || 0;
  const fdvUsd = flip ? 0 : (Number(a.fdv_usd || 0) || 0);
  const mcapUsd = flip ? 0 : (Number(a.market_cap_usd || 0) || 0);
  const h24Tx = (a.transactions && a.transactions.h24) || {};
  const buys24 = Number(flip ? h24Tx.sells : h24Tx.buys) || 0;
  const sells24 = Number(flip ? h24Tx.buys : h24Tx.sells) || 0;
  const isV3 = dexId.includes("v3") || /\s0\.\d+%/.test(a.name || "");

  return {
    pool: poolAddr,
    kind: isV3 ? "v3" : "v2",
    dex: isV3 ? "RocketSwap V3" : (dexId === "rocket-swap" ? "RocketSwap" : dexId),
    addr: tokAddr,
    sym: String(tokMeta.symbol || "").trim() || tokAddr.slice(0, 6),
    name: String(tokMeta.name || "").trim(),
    icoUrl: tokMeta.image_url && tokMeta.image_url !== "missing.png" ? tokMeta.image_url : "",
    quoteAddr,
    quoteSym: String(quoteMeta.symbol || (quoteAddr === DAI ? "DAI" : "USDT")).trim(),
    flip: flip ? 1 : 0,
    px: pxRaw,
    c5m: adjPct(pc.m5),
    c1h: adjPct(pc.h1),
    c6h: adjPct(pc.h6),
    c24: adjPct(pc.h24),
    vol24: Math.round(vol24),
    vol1h: Math.round(vol1h),
    liq: Math.round(liqUsd),
    fdv: Math.round(fdvUsd),
    mcap: Math.round(mcapUsd),
    buys24,
    sells24,
    createdAt: a.pool_created_at ? Date.parse(a.pool_created_at) || 0 : 0
  };
}

// 后台温和拉取 GeckoTerminal Anubis 池子（严格单飞锁 + KV 缓存，彻底杜绝 429）
async function refreshGt(kv) {
  if (!kv) return null;
  if (await kv.get(K_GT_LOCK)) return null;
  await kv.put(K_GT_LOCK, "1", { expirationTtl: 90 }).catch(() => {});
  try {
    const pages = [
      "networks/anubis/pools?include=base_token,quote_token,dex&page=1",
      "networks/anubis/pools?include=base_token,quote_token,dex&page=2",
      "networks/anubis/pools?include=base_token,quote_token,dex&page=3",
      "networks/anubis/new_pools?include=base_token,quote_token,dex&page=1"
    ];
    const allPools = [];
    const seen = new Set();
    let trendingPools = new Set();
    for (let i = 0; i < pages.length; i++) {
      const d = await fetchJson(GT_BASE + "/" + pages[i], 7000);
      if (d && d._err) {
        if (d._err === 429) break; // 遇到限流立刻停手，保留前面已拉到的数据
        continue;
      }
      const inc = {};
      for (const x of (d.included || [])) if (x && x.id) inc[x.id] = x.attributes || {};
      const isNew = i === 3;
      for (const p of (d.data || [])) {
        const parsed = parseGtPool(p, inc);
        if (!parsed) continue;
        if (isNew) parsed.isNew = 1;
        if (!seen.has(parsed.pool)) {
          seen.add(parsed.pool);
          allPools.push(parsed);
        } else if (isNew) {
          const ex = allPools.find((x) => x.pool === parsed.pool);
          if (ex) ex.isNew = 1;
        }
      }
    }
    if (!allPools.length) return null;
    const snap = { pools: allPools, at: Date.now() };
    await kv.put(K_GT_SNAP, JSON.stringify(snap), { expirationTtl: 86400 * 3 }).catch(() => {});
    return snap;
  } catch (e) {
    return null;
  }
}

// 后台拉取 Blockscout 全链 ERC-20 代币目录（最多 150 个按持币人数排序，10 分钟刷新一次）
async function refreshBlockscoutTokens(kv) {
  if (!kv) return null;
  if (await kv.get(K_BS_LOCK)) return null;
  await kv.put(K_BS_LOCK, "1", { expirationTtl: 120 }).catch(() => {});
  try {
    const out = {};
    let url = BLOCKSCOUT + "/tokens?type=ERC-20";
    for (let pg = 0; pg < 4; pg++) {
      const d = await fetchJson(url, 7000);
      if (!d || d._err || !Array.isArray(d.items) || !d.items.length) break;
      for (const t of d.items) {
        if (t.type !== "ERC-20") continue;
        const a = low(t.address_hash || t.address);
        if (!isAddr(a)) continue;
        const dec = Number(t.decimals);
        const safeDec = isFinite(dec) && dec >= 0 && dec <= 36 ? dec : 18;
        let supply = 0;
        try {
          if (t.total_supply) supply = Number(BigInt(t.total_supply) / (10n ** BigInt(Math.max(0, safeDec - 2)))) / 100;
        } catch (e) {}
        out[a] = {
          addr: a,
          sym: String(t.symbol || "").trim().slice(0, 24),
          name: String(t.name || "").trim().slice(0, 48),
          dec: safeDec,
          holders: Number(t.holders_count || t.holders || 0) || 0,
          supply: isFinite(supply) ? Math.round(supply) : 0,
          ico: t.icon_url || ""
        };
      }
      const np = d.next_page_params;
      if (!np) break;
      const parts = [];
      for (const [k, v] of Object.entries(np)) {
        parts.push(encodeURIComponent(k) + "=" + encodeURIComponent(v === null || v === undefined ? "null" : String(v)));
      }
      if (!parts.length) break;
      url = BLOCKSCOUT + "/tokens?type=ERC-20&" + parts.join("&");
    }
    if (!Object.keys(out).length) return null;
    const snap = { tokens: out, at: Date.now() };
    await kv.put(K_BS_SNAP, JSON.stringify(snap), { expirationTtl: 86400 * 3 }).catch(() => {});
    return snap;
  } catch (e) {
    return null;
  }
}

// 链上直连批量读取核心 37 币 + AiSwap 全池储备与实时价格（零外部限流！）
async function fetchOnChainCoreAndAiSwap() {
  const calls = [];
  const v2OutCall = (amt, path) => "0xd06ca61f" + u256(amt) + u256(64) + u256(path.length) + path.map(pad).join("");
  const v3SingleCall = (tIn, tOut, amt, fee) => "0xc6a5026a" + pad(tIn) + pad(tOut) + u256(amt) + u256(fee) + u256(0);

  // id 0: AiSwap allPairsLength
  calls.push({ jsonrpc: "2.0", id: 0, method: "eth_call", params: [{ to: AISWAP_FAC, data: "0x574f2ba3" }, "latest"] });

  // Core catalog pools: 3 calls each (baseBal, tokBal, quoteOut)
  CORE_CATALOG.forEach((c, i) => {
    const bId = 10 + i * 3;
    const baseAmt = 100n * (10n ** BigInt(c.baseDec));
    calls.push({ jsonrpc: "2.0", id: bId, method: "eth_call", params: [{ to: c.base, data: "0x70a08231" + pad(c.pool) }, "latest"] });
    calls.push({ jsonrpc: "2.0", id: bId + 1, method: "eth_call", params: [{ to: c.addr, data: "0x70a08231" + pad(c.pool) }, "latest"] });
    const qData = c.kind === "v3"
      ? v3SingleCall(c.base, c.addr, baseAmt, c.fee || 3000)
      : v2OutCall(baseAmt, [c.base, c.addr]);
    calls.push({ jsonrpc: "2.0", id: bId + 2, method: "eth_call", params: [{ to: c.kind === "v3" ? V3_QUOTER : V2_ROUTER, data: qData }, "latest"] });
  });

  const res = await rpcBatch(calls);
  const coreLive = {};
  let ailPx = 0;

  CORE_CATALOG.forEach((c, i) => {
    const bId = 10 + i * 3;
    const hU = res[bId] || "0x0", hT = res[bId + 1] || "0x0", hQ = res[bId + 2] || "";
    const u = hU.length > 2 ? Number(BigInt(hU)) / Math.pow(10, c.baseDec) : 0;
    const t = hT.length > 2 ? Number(BigInt(hT)) / Math.pow(10, c.dec) : 0;
    let qTok = 0;
    if (c.kind === "v2" && hQ.length >= 258) qTok = Number(BigInt("0x" + hQ.slice(194, 258))) / Math.pow(10, c.dec);
    else if (c.kind === "v3" && hQ.length >= 66) qTok = Number(BigInt("0x" + hQ.slice(2, 66))) / Math.pow(10, c.dec);
    let px = qTok > 0 ? (100 * 0.997) / qTok : (t > 0 && u > 0 ? u / t : 0);
    if (c.addr === OLD_USDT || c.addr === USDC) px = px > 0.8 && px < 1.2 ? px : 1;
    const liq = px > 0 ? Math.round(u + t * px) : Math.round(u * 2);
    if (c.addr === AILGNS && px > 0) ailPx = px;
    coreLive[c.addr] = { px, liq, resBase: u, resTok: t };
  });

  // AiSwap Factory pools (typically <= 30)
  const aiPools = [];
  const aiLen = Math.min(35, Number(word(res[0] || "0x0", 0)));
  if (aiLen > 0) {
    const pCalls = Array.from({ length: aiLen }, (_, i) => ({
      jsonrpc: "2.0", id: i, method: "eth_call", params: [{ to: AISWAP_FAC, data: "0x1e3dd18b" + u256(i) }, "latest"]
    }));
    const pRes = await rpcBatch(pCalls);
    const pAddrs = [];
    for (let i = 0; i < aiLen; i++) {
      const h = pRes[i] || "";
      if (h.length >= 66) {
        const p = "0x" + h.slice(-40).toLowerCase();
        if (isAddr(p) && p !== ZERO_ADDR) pAddrs.push(p);
      }
    }
    if (pAddrs.length) {
      const mCalls = [];
      pAddrs.forEach((p, i) => {
        mCalls.push({ jsonrpc: "2.0", id: i * 3,     method: "eth_call", params: [{ to: p, data: "0x0dfe1681" }, "latest"] });
        mCalls.push({ jsonrpc: "2.0", id: i * 3 + 1, method: "eth_call", params: [{ to: p, data: "0xd21220a7" }, "latest"] });
        mCalls.push({ jsonrpc: "2.0", id: i * 3 + 2, method: "eth_call", params: [{ to: p, data: "0x0902f1ac" }, "latest"] });
      });
      const mRes = await rpcBatch(mCalls);
      const unknownToks = new Set();
      const rawAi = [];
      pAddrs.forEach((p, i) => {
        const t0 = "0x" + String(mRes[i * 3] || "").slice(-40).toLowerCase();
        const t1 = "0x" + String(mRes[i * 3 + 1] || "").slice(-40).toLowerCase();
        const rs = mRes[i * 3 + 2] || "";
        const r0 = word(rs, 0), r1 = word(rs, 1);
        if (!isAddr(t0) || !isAddr(t1) || (r0 === 0n && r1 === 0n)) return;
        if (t0 === DAI || t1 === DAI) return; // 跳过 AiSwap 测试 DAI 池
        const qIs0 = t0 === AILGNS;
        if (!qIs0 && t1 !== AILGNS) return;
        const tok = qIs0 ? t1 : t0;
        const rAil = Number(qIs0 ? r0 : r1) / 1e18;
        if (rAil < 0.05) return; // 过滤空池
        unknownToks.add(tok);
        rawAi.push({ pool: p, tok, rAil, rTokRaw: qIs0 ? r1 : r0, flip: qIs0 ? 1 : 0 });
      });
      if (rawAi.length) {
        const uList = Array.from(unknownToks);
        const tCalls = [];
        uList.forEach((a, i) => {
          tCalls.push({ jsonrpc: "2.0", id: i * 3,     method: "eth_call", params: [{ to: a, data: "0x95d89b41" }, "latest"] });
          tCalls.push({ jsonrpc: "2.0", id: i * 3 + 1, method: "eth_call", params: [{ to: a, data: "0x06fdde03" }, "latest"] });
          tCalls.push({ jsonrpc: "2.0", id: i * 3 + 2, method: "eth_call", params: [{ to: a, data: "0x313ce567" }, "latest"] });
        });
        const tRes = await rpcBatch(tCalls);
        const tMeta = {};
        uList.forEach((a, i) => {
          const dec = Number(word(tRes[i * 3 + 2] || "0x12", 0));
          tMeta[a] = {
            sym: decAbiStr(tRes[i * 3]) || a.slice(0, 6),
            name: decAbiStr(tRes[i * 3 + 1]) || "",
            dec: isFinite(dec) && dec >= 0 && dec <= 36 ? dec : 18
          };
        });
        for (const x of rawAi) {
          const tm = tMeta[x.tok] || { sym: x.tok.slice(0, 6), name: "", dec: 18 };
          const rTok = Number(x.rTokRaw) / Math.pow(10, tm.dec);
          const pxAil = rTok > 0 ? x.rAil / rTok : 0;
          const pxUsd = ailPx > 0 ? pxAil * ailPx : 0;
          const liqUsd = ailPx > 0 ? Math.round(x.rAil * 2 * ailPx) : 0;
          aiPools.push({
            pool: x.pool,
            kind: "v2",
            dex: "AiSwap",
            addr: x.tok,
            sym: tm.sym,
            name: tm.name || tm.sym,
            dec: tm.dec,
            quoteAddr: AILGNS,
            quoteSym: "AiLGNS",
            flip: x.flip,
            px: pxUsd,
            liq: liqUsd,
            vol24: 0,
            isAiSwap: 1,
            isNew: 1
          });
        }
      }
    }
  }
  return { coreLive, aiPools, ailPx };
}

// 从现有 KV 1 分钟 K 线里抽取 24h 涨跌 / 高低 / 成交额 / 24 点迷你折线（AiLGNS / LGNS 专属秒出）
function kvDayStats(snap) {
  if (!snap || !snap.c) return null;
  const tsL = Number(snap.tsL) || Math.floor(Date.now() / 1000);
  const start = tsL - 86400;
  const ks = Object.keys(snap.c).map(Number).filter((k) => k >= start && k <= tsL).sort((a, b) => a - b);
  if (ks.length < 20) return null;
  let hi = -Infinity, lo = Infinity, vol = 0;
  for (const k of ks) {
    const x = snap.c[k];
    if (x[1] > hi) hi = x[1];
    if (x[2] < lo) lo = x[2];
    vol += Number(x[4]) || 0;
  }
  const open = snap.c[ks[0]][0];
  const last = Number(snap.cur) || snap.c[ks[ks.length - 1]][3];
  const chg = open > 0 ? Math.round(((last / open) - 1) * 10000) / 100 : null;
  // 24-point sparkline
  const step = Math.max(1, Math.floor(ks.length / 24));
  const spark = [];
  for (let i = 0; i < ks.length; i += step) spark.push(snap.c[ks[i]][3]);
  spark.push(last);
  return { hi, lo, vol: Math.round(vol), c24: chg, spark: spark.slice(-26) };
}

function classifyCat(addr, sym, isAiSwap, core) {
  if (core) return core.cat;
  if (isAiSwap) return "aiswap";
  if (/on$/i.test(sym) && sym.length >= 4) return "stock";
  return "meme";
}

function defaultTradeRoute(addr, sym, cat, isAiSwap, core) {
  if (core && core.trade) return { href: core.trade, lb: core.tradeLb || "去交易" };
  if (isAiSwap) return { href: "#/aiswap", lb: "去 AiSwap 交易" };
  if (cat === "stock") return { href: "#/stocks", lb: "去美股闪兑" };
  return { href: "#/stocks/coins", lb: "去聚合闪兑" };
}

async function getMarketSnapshot(ctx, kv) {
  const [gtSnap0, bsSnap0, kcAil, kcLgns, chainData] = await Promise.all([
    kv ? kv.get(K_GT_SNAP, "json").catch(() => null) : null,
    kv ? kv.get(K_BS_SNAP, "json").catch(() => null) : null,
    kv ? kv.get("kc:1m:v2", "json").catch(() => null) : null,
    kv ? kv.get("kc:lgns:1m", "json").catch(() => null) : null,
    fetchOnChainCoreAndAiSwap().catch(() => ({ coreLive: {}, aiPools: [], ailPx: 0 }))
  ]);

  const now = Date.now();
  let gtSnap = gtSnap0;
  let bsSnap = bsSnap0;

  // 若首次冷启动没有 GT 或 BS 缓存，同步拉一次；否则走后台 waitUntil 无感更新（零阻塞、零 429 卡死）
  if (kv) {
    if (!gtSnap) gtSnap = await refreshGt(kv);
    else if (now - (gtSnap.at || 0) > 90e3) ctx.waitUntil(refreshGt(kv));

    if (!bsSnap) bsSnap = await refreshBlockscoutTokens(kv);
    else if (now - (bsSnap.at || 0) > 600e3) ctx.waitUntil(refreshBlockscoutTokens(kv));
  }

  const bsMap = (bsSnap && bsSnap.tokens) || {};
  const gtPools = (gtSnap && gtSnap.pools) || [];
  const coreLive = chainData.coreLive || {};
  const aiPools = chainData.aiPools || [];
  const ailDay = kvDayStats(kcAil);
  const lgnsDay = kvDayStats(kcLgns);

  const byAddr = {};
  const ensureToken = (addr, seed) => {
    const a = low(addr);
    if (!isAddr(a)) return null;
    if (!byAddr[a]) {
      const core = CORE_BY_ADDR[a] || null;
      const bs = bsMap[a] || null;
      const sym = (core && core.sym) || (seed && seed.sym) || (bs && bs.sym) || a.slice(0, 6);
      const name = (core && core.name) || (bs && bs.name) || (seed && seed.name) || sym;
      const dec = (core && core.dec) || (bs && bs.dec) || (seed && seed.dec) || 18;
      const isFake = a === FAKE_AIL;
      const cat = classifyCat(a, sym, !!(seed && seed.isAiSwap), core);
      const tr = defaultTradeRoute(a, sym, cat, !!(seed && seed.isAiSwap), core);
      byAddr[a] = {
        addr: a,
        slug: (core && core.slug) || a,
        sym,
        name,
        dec,
        cat,
        ico: (core && core.ico) || (bs && bs.ico) || (seed && seed.icoUrl) || "",
        verify: isFake ? "fake" : (core ? core.verify : ((seed && seed.isAiSwap) ? "aiswap" : "unverified")),
        tax: (core && core.tax) || (isFake ? "🚨 高危仿冒假币！不是官方 AiLGNS（0x256e…），切勿购买或授权！" : ""),
        trade: isFake ? "" : tr.href,
        tradeLb: isFake ? "" : tr.lb,
        rank: (core && core.rank) || 0,
        px: 0,
        c5m: null, c1h: null, c6h: null, c24: null,
        vol24: 0, vol1h: 0, liq: 0, fdv: 0, mcap: 0,
        buys24: 0, sells24: 0,
        holders: (bs && bs.holders) || 0,
        supply: (bs && bs.supply) || 0,
        pool: (core && core.pool) || "",
        kind: (core && core.kind) || "v2",
        dex: (core && core.dex) || "RocketSwap",
        quoteAddr: (core && core.base) || DAI,
        quoteSym: (core && core.baseSym) || "DAI",
        flip: 0,
        pools: [],
        isNew: 0,
        isAiSwap: 0,
        spark: null
      };
    }
    return byAddr[a];
  };

  // 1) 注入内置核心代币 + 链上实时价格/TVL
  for (const c of CORE_CATALOG) {
    const tk = ensureToken(c.addr, c);
    const lv = coreLive[c.addr];
    if (lv) {
      if (lv.px > 0) tk.px = lv.px;
      if (lv.liq > 0) tk.liq = lv.liq;
    }
    tk.pools.push({
      pool: c.pool, kind: c.kind, dex: c.dex,
      quoteAddr: c.base, quoteSym: c.baseSym, flip: 0,
      px: tk.px, liq: tk.liq, vol24: 0
    });
  }

  // 2) 融合 GeckoTerminal 全链池子（丰富的涨跌幅、24h 成交额、买卖笔数、FDV、新池）
  for (const gp of gtPools) {
    if (gp.addr === DAI) continue; // DAI 是基准币，单独保留
    const tk = ensureToken(gp.addr, gp);
    if (!tk) continue;
    if (!tk.ico && gp.icoUrl) tk.ico = gp.icoUrl;
    if (gp.isNew) tk.isNew = 1;

    const exP = tk.pools.find((x) => x.pool === gp.pool);
    if (exP) {
      exP.liq = Math.max(exP.liq || 0, gp.liq || 0);
      exP.vol24 = Math.max(exP.vol24 || 0, gp.vol24 || 0);
      exP.px = gp.px || exP.px;
      exP.flip = gp.flip;
    } else {
      tk.pools.push({
        pool: gp.pool, kind: gp.kind, dex: gp.dex,
        quoteAddr: gp.quoteAddr, quoteSym: gp.quoteSym, flip: gp.flip,
        px: gp.px, liq: gp.liq, vol24: gp.vol24
      });
    }

    // 累加该代币全池总成交额 & 买卖笔数；主池按「核心预设池优先，否则最大流动性/成交池」确定
    tk.vol24 += gp.vol24;
    tk.vol1h += gp.vol1h;
    tk.buys24 += gp.buys24;
    tk.sells24 += gp.sells24;

    const core = CORE_BY_ADDR[tk.addr];
    const isCorePrimary = core && core.pool === gp.pool;
    const isBetterPrimary = !core && (gp.liq > tk.liq || (tk.liq === 0 && gp.vol24 > 0));
    if (isCorePrimary || isBetterPrimary || !tk.pool) {
      if (gp.px > 0 && (!core || !coreLive[tk.addr] || !coreLive[tk.addr].px)) tk.px = gp.px;
      if (gp.liq > tk.liq) tk.liq = gp.liq;
      if (gp.c5m !== null) tk.c5m = gp.c5m;
      if (gp.c1h !== null) tk.c1h = gp.c1h;
      if (gp.c6h !== null) tk.c6h = gp.c6h;
      if (gp.c24 !== null) tk.c24 = gp.c24;
      if (gp.fdv > 0) tk.fdv = gp.fdv;
      if (gp.mcap > 0) tk.mcap = gp.mcap;
      if (!core) {
        tk.pool = gp.pool;
        tk.kind = gp.kind;
        tk.dex = gp.dex;
        tk.quoteAddr = gp.quoteAddr;
        tk.quoteSym = gp.quoteSym;
        tk.flip = gp.flip;
      }
    } else if (tk.c24 === null && gp.c24 !== null && gp.liq >= 1000) {
      tk.c5m = gp.c5m; tk.c1h = gp.c1h; tk.c6h = gp.c6h; tk.c24 = gp.c24;
    }
  }

  // 3) 融合 AiSwap 发射台全池
  for (const ap of aiPools) {
    const tk = ensureToken(ap.addr, ap);
    if (!tk) continue;
    tk.isAiSwap = 1;
    tk.isNew = 1;
    if (!CORE_BY_ADDR[tk.addr]) {
      tk.cat = "aiswap";
      tk.verify = "aiswap";
      tk.trade = "#/aiswap";
      tk.tradeLb = "去 AiSwap 交易";
    }
    if (!tk.pools.some((x) => x.pool === ap.pool)) {
      tk.pools.push({
        pool: ap.pool, kind: "v2", dex: "AiSwap",
        quoteAddr: AILGNS, quoteSym: "AiLGNS", flip: ap.flip,
        px: ap.px, liq: ap.liq, vol24: 0
      });
    }
    if (!tk.pool || (!CORE_BY_ADDR[tk.addr] && ap.liq > tk.liq)) {
      tk.pool = ap.pool; tk.kind = "v2"; tk.dex = "AiSwap";
      tk.quoteAddr = AILGNS; tk.quoteSym = "AiLGNS"; tk.flip = ap.flip;
      if (ap.px > 0) tk.px = ap.px;
      if (ap.liq > tk.liq) tk.liq = ap.liq;
    }
  }

  // 4) 融合 Blockscout 其余全链 ERC-20 代币（让「全部代币」真正覆盖整条 Anubis 链！）
  for (const [a, bs] of Object.entries(bsMap)) {
    if (a === DAI || a === LZ_USDT) continue;
    if (!byAddr[a] && bs.sym && bs.holders >= 2) {
      ensureToken(a, bs);
    }
  }
  // 确保假 AILGNS 也在风险名单里可被搜到并预警
  if (bsMap[FAKE_AIL]) ensureToken(FAKE_AIL, bsMap[FAKE_AIL]);

  // 5) 补充 AiLGNS / LGNS 精准 KV 24h 走势线与 FDV
  if (byAddr[AILGNS] && ailDay) {
    byAddr[AILGNS].spark = ailDay.spark;
    byAddr[AILGNS].hi24 = ailDay.hi;
    byAddr[AILGNS].lo24 = ailDay.lo;
    if (byAddr[AILGNS].c24 === null) byAddr[AILGNS].c24 = ailDay.c24;
    if (!byAddr[AILGNS].vol24) byAddr[AILGNS].vol24 = ailDay.vol;
  }
  if (byAddr[LGNS] && lgnsDay) {
    byAddr[LGNS].spark = lgnsDay.spark;
    byAddr[LGNS].hi24 = lgnsDay.hi;
    byAddr[LGNS].lo24 = lgnsDay.lo;
    if (byAddr[LGNS].c24 === null) byAddr[LGNS].c24 = lgnsDay.c24;
    if (!byAddr[LGNS].vol24) byAddr[LGNS].vol24 = lgnsDay.vol;
  }

  // 计算 FDV（缺失时用 supply * px 兜底）并整理 pools 排序
  const list = Object.values(byAddr).map((tk) => {
    tk.pools.sort((x, y) => (y.liq || 0) - (x.liq || 0));
    tk.poolCount = tk.pools.length;
    if (!tk.fdv && tk.supply > 0 && tk.px > 0 && tk.supply < 1e15) {
      tk.fdv = Math.round(tk.supply * tk.px);
    }
    if (!tk.liq && tk.verify === "unverified") tk.verify = "nopool";
    // 列表瘦身：不重复传完整 pools 数组
    const { pools, ...lite } = tk;
    return { ...lite, pools: pools.slice(0, 4) };
  });

  // 默认热门排序：核心生态置顶 > 24h 成交额 > 流动性 > 持币人数
  list.sort((a, b) => {
    const sa = (a.cat === "core" ? 1e12 : 0) + (a.vol24 * 100) + a.liq + (a.holders * 2) + (a.rank * 1000);
    const sb = (b.cat === "core" ? 1e12 : 0) + (b.vol24 * 100) + b.liq + (b.holders * 2) + (b.rank * 1000);
    return sb - sa;
  });

  let totalVol24 = 0, totalLiq = 0, activePools = 0;
  for (const t of list) {
    totalVol24 += t.vol24 || 0;
    totalLiq += t.liq || 0;
    if (t.liq >= 50) activePools += Math.max(1, t.poolCount || 0);
  }

  return {
    ok: true,
    chain: { id: 6714, name: "Anubis" },
    stats: {
      totalTokens: list.length,
      liquidTokens: list.filter((x) => x.liq >= 20).length,
      activePools,
      totalVol24: Math.round(totalVol24),
      totalLiq: Math.round(totalLiq)
    },
    tokens: list,
    gtAt: (gtSnap && gtSnap.at) || 0,
    bsAt: (bsSnap && bsSnap.at) || 0,
    at: now
  };
}

// 实时探测任意 Anubis 合约地址的 V2 / V3 / AiSwap 池子（支持搜链上任意新币！）
async function probeAnyTokenOnChain(addr, ailPx) {
  const a = low(addr);
  const [bsTok, probeRes] = await Promise.all([
    fetchJson(BLOCKSCOUT + "/tokens/" + a, 6000),
    rpcBatch([
      { jsonrpc: "2.0", id: 0, method: "eth_call", params: [{ to: a, data: "0x95d89b41" }, "latest"] },
      { jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to: a, data: "0x06fdde03" }, "latest"] },
      { jsonrpc: "2.0", id: 2, method: "eth_call", params: [{ to: a, data: "0x313ce567" }, "latest"] },
      { jsonrpc: "2.0", id: 3, method: "eth_call", params: [{ to: a, data: "0x18160ddd" }, "latest"] },
      // V2 pairs against DAI, OLD_USDT, LZ_USDT, AILGNS
      { jsonrpc: "2.0", id: 10, method: "eth_call", params: [{ to: V2_FACTORY, data: "0xe6a43905" + pad(a) + pad(DAI) }, "latest"] },
      { jsonrpc: "2.0", id: 11, method: "eth_call", params: [{ to: V2_FACTORY, data: "0xe6a43905" + pad(a) + pad(OLD_USDT) }, "latest"] },
      { jsonrpc: "2.0", id: 12, method: "eth_call", params: [{ to: V2_FACTORY, data: "0xe6a43905" + pad(a) + pad(LZ_USDT) }, "latest"] },
      { jsonrpc: "2.0", id: 13, method: "eth_call", params: [{ to: V2_FACTORY, data: "0xe6a43905" + pad(a) + pad(AILGNS) }, "latest"] },
      // V3 3000 pools against LZ_USDT, DAI
      { jsonrpc: "2.0", id: 14, method: "eth_call", params: [{ to: V3_FACTORY, data: "0x1698ee82" + pad(a) + pad(LZ_USDT) + u256(3000) }, "latest"] },
      { jsonrpc: "2.0", id: 15, method: "eth_call", params: [{ to: V3_FACTORY, data: "0x1698ee82" + pad(a) + pad(DAI) + u256(3000) }, "latest"] },
      // AiSwap pair against AILGNS
      { jsonrpc: "2.0", id: 16, method: "eth_call", params: [{ to: AISWAP_FAC, data: "0xe6a43905" + pad(a) + pad(AILGNS) }, "latest"] }
    ])
  ]);

  const sym = (bsTok && !bsTok._err && bsTok.symbol) || decAbiStr(probeRes[0]) || "";
  const name = (bsTok && !bsTok._err && bsTok.name) || decAbiStr(probeRes[1]) || sym;
  const decRaw = (bsTok && !bsTok._err && bsTok.decimals !== null && bsTok.decimals !== undefined) ? Number(bsTok.decimals) : Number(word(probeRes[2] || "0x12", 0));
  const dec = isFinite(decRaw) && decRaw >= 0 && decRaw <= 36 ? decRaw : 18;
  if (!sym) return null;

  const candDefs = [
    { id: 10, kind: "v2", dex: "RocketSwap",    q: DAI,      qDec: 18, qSym: "DAI",    qUsd: 1 },
    { id: 11, kind: "v2", dex: "RocketSwap",    q: OLD_USDT, qDec: 6,  qSym: "USDT",   qUsd: 1 },
    { id: 12, kind: "v2", dex: "RocketSwap",    q: LZ_USDT,  qDec: 6,  qSym: "USDT",   qUsd: 1 },
    { id: 13, kind: "v2", dex: "RocketSwap",    q: AILGNS,   qDec: 18, qSym: "AiLGNS", qUsd: ailPx || 900 },
    { id: 14, kind: "v3", dex: "RocketSwap V3", q: LZ_USDT,  qDec: 6,  qSym: "USDT",   qUsd: 1 },
    { id: 15, kind: "v3", dex: "RocketSwap V3", q: DAI,      qDec: 18, qSym: "DAI",    qUsd: 1 },
    { id: 16, kind: "v2", dex: "AiSwap",        q: AILGNS,   qDec: 18, qSym: "AiLGNS", qUsd: ailPx || 900 }
  ];
  const found = [];
  for (const cd of candDefs) {
    const h = probeRes[cd.id] || "";
    if (h.length >= 66) {
      const p = "0x" + h.slice(-40).toLowerCase();
      if (isAddr(p) && p !== ZERO_ADDR) found.push({ ...cd, pool: p });
    }
  }

  const pools = [];
  if (found.length) {
    const bCalls = [];
    found.forEach((f, i) => {
      bCalls.push({ jsonrpc: "2.0", id: i * 2,     method: "eth_call", params: [{ to: f.q, data: "0x70a08231" + pad(f.pool) }, "latest"] });
      bCalls.push({ jsonrpc: "2.0", id: i * 2 + 1, method: "eth_call", params: [{ to: a,   data: "0x70a08231" + pad(f.pool) }, "latest"] });
    });
    const bRes = await rpcBatch(bCalls);
    found.forEach((f, i) => {
      const qAmt = Number(word(bRes[i * 2] || "0x0", 0)) / Math.pow(10, f.qDec);
      const tAmt = Number(word(bRes[i * 2 + 1] || "0x0", 0)) / Math.pow(10, dec);
      if (qAmt <= 0 || tAmt <= 0) return;
      const px = (qAmt * f.qUsd) / tAmt;
      const liq = Math.round(qAmt * f.qUsd * 2);
      pools.push({
        pool: f.pool, kind: f.kind, dex: f.dex,
        quoteAddr: f.q, quoteSym: f.qSym,
        flip: low(f.q) < a ? 1 : 0,
        px, liq, vol24: 0, resBase: qAmt, resTok: tAmt
      });
    });
    pools.sort((x, y) => y.liq - x.liq);
  }

  let supply = 0;
  try {
    const tsRaw = (bsTok && !bsTok._err && bsTok.total_supply) ? BigInt(bsTok.total_supply) : word(probeRes[3] || "0x0", 0);
    supply = Number(tsRaw / (10n ** BigInt(Math.max(0, dec - 2)))) / 100;
  } catch (e) {}

  const p0 = pools[0] || null;
  const isFake = a === FAKE_AIL;
  const isAiSwap = !!(p0 && p0.dex === "AiSwap");
  return {
    addr: a,
    slug: a,
    sym,
    name,
    dec,
    cat: isAiSwap ? "aiswap" : (/on$/i.test(sym) ? "stock" : "meme"),
    ico: (bsTok && !bsTok._err && bsTok.icon_url) || "",
    verify: isFake ? "fake" : (isAiSwap ? "aiswap" : (p0 ? "unverified" : "nopool")),
    tax: isFake ? "🚨 高危仿冒假币！不是官方 AiLGNS（0x256e…），切勿购买或授权！" : "",
    trade: isFake ? "" : (isAiSwap ? "#/aiswap" : "#/stocks/coins"),
    tradeLb: isFake ? "" : (isAiSwap ? "去 AiSwap 交易" : "去聚合闪兑"),
    px: p0 ? p0.px : 0,
    c5m: null, c1h: null, c6h: null, c24: null,
    vol24: 0, liq: p0 ? p0.liq : 0,
    fdv: p0 && supply > 0 && supply < 1e15 ? Math.round(supply * p0.px) : 0,
    buys24: 0, sells24: 0,
    holders: (bsTok && !bsTok._err && Number(bsTok.holders_count || 0)) || 0,
    supply: Math.round(supply),
    pool: p0 ? p0.pool : "",
    kind: p0 ? p0.kind : "v2",
    dex: p0 ? p0.dex : "RocketSwap",
    quoteAddr: p0 ? p0.quoteAddr : DAI,
    quoteSym: p0 ? p0.quoteSym : "DAI",
    flip: p0 ? p0.flip : 0,
    pools
  };
}

// 直接从 Anubis RPC 拉取任意 V2 或 V3 池子最近 40 笔真实成交（零外部限流！）
async function fetchPoolTradesOnChain(poolAddr, tokAddr, tokDec, quoteAddr, quoteDec, kind, quoteUsd) {
  if (!isAddr(poolAddr)) return { trades: [], resTok: 0, resQuote: 0, px: 0 };
  const [blk, t0Hex, bTokHex, bQHex] = await Promise.all([
    rpc("eth_getBlockByNumber", ["latest", false]),
    rpc("eth_call", [{ to: poolAddr, data: "0x0dfe1681" }, "latest"]).catch(() => ""),
    rpc("eth_call", [{ to: tokAddr, data: "0x70a08231" + pad(poolAddr) }, "latest"]).catch(() => "0x0"),
    rpc("eth_call", [{ to: quoteAddr, data: "0x70a08231" + pad(poolAddr) }, "latest"]).catch(() => "0x0")
  ]);
  const latest = parseInt(blk.number, 16);
  const tsL = parseInt(blk.timestamp, 16);
  const t0 = t0Hex.length >= 66 ? ("0x" + t0Hex.slice(-40).toLowerCase()) : low(tokAddr);
  const tokIs0 = t0 === low(tokAddr);
  const resTok = Number(word(bTokHex, 0)) / Math.pow(10, tokDec);
  const resQuote = Number(word(bQHex, 0)) / Math.pow(10, quoteDec);
  const qUsd = quoteUsd > 0 ? quoteUsd : 1;
  const pxNow = resTok > 0 && resQuote > 0 ? (resQuote * qUsd) / resTok : 0;

  const topic = kind === "v3" ? TOPIC_V3_SWAP : TOPIC_V2_SWAP;
  const span = low(tokAddr) === LGNS ? 1200 : 4500; // Anubis RPC eth_getLogs 上限 5000 块
  let logs = await rpc("eth_getLogs", [{ address: poolAddr, topics: [topic], fromBlock: hex(Math.max(1, latest - span)), toBlock: hex(latest) }]).catch(() => []);
  if ((!logs || logs.length < 10) && latest > span + 100) {
    const older = await rpc("eth_getLogs", [{ address: poolAddr, topics: [topic], fromBlock: hex(Math.max(1, latest - span * 2)), toBlock: hex(Math.max(1, latest - span - 1)) }]).catch(() => []);
    if (Array.isArray(older) && older.length) logs = older.concat(logs || []);
  }

  const trades = [];
  for (let i = (logs || []).length - 1; i >= 0 && trades.length < 40; i--) {
    const lg = logs[i];
    const d = String(lg.data || "");
    if (d.length < 258 || !lg.topics || lg.topics.length < 3) continue;
    let tokAmt = 0, qAmt = 0, isBuy = false;
    if (kind === "v3") {
      const a0 = s256(d, 0), a1 = s256(d, 1);
      const dt = tokIs0 ? a0 : a1;
      const dq = tokIs0 ? a1 : a0;
      isBuy = dt < 0n;
      tokAmt = Math.abs(Number(dt)) / Math.pow(10, tokDec);
      qAmt = Math.abs(Number(dq)) / Math.pow(10, quoteDec);
    } else {
      const a0i = word(d, 0), a1i = word(d, 1), a0o = word(d, 2), a1o = word(d, 3);
      const tIn = tokIs0 ? a0i : a1i, tOut = tokIs0 ? a0o : a1o;
      const qIn = tokIs0 ? a1i : a0i, qOut = tokIs0 ? a1o : a0o;
      isBuy = tOut > tIn;
      tokAmt = Number(isBuy ? tOut - tIn : tIn - tOut) / Math.pow(10, tokDec);
      qAmt = Number(isBuy ? qIn - qOut : qOut - qIn) / Math.pow(10, quoteDec);
    }
    const usd = qAmt * qUsd;
    if (!(tokAmt > 0) || !(usd >= 0.5)) continue;
    const tradePx = usd / tokAmt;
    trades.push({
      t: tsL - (latest - parseInt(lg.blockNumber, 16)),
      s: isBuy ? "b" : "s",
      q: tokAmt,
      d: Math.round(usd * 100) / 100,
      px: tradePx,
      a: "0x" + lg.topics[2].slice(26).toLowerCase(),
      tx: lg.transactionHash
    });
  }
  // 较冷门池子近 9000 块无成交时，自动用 GeckoTerminal 历史成交兜底
  if (!trades.length) {
    const gtTr = await fetchJson(GT_BASE + "/networks/anubis/pools/" + poolAddr + "/trades?trade_volume_in_usd_greater_than=0.5", 5000);
    for (const item of ((gtTr && !gtTr._err && gtTr.data) || []).slice(0, 35)) {
      const a = item && item.attributes;
      if (!a) continue;
      const isBuy = a.kind === "buy";
      const q = Number(isBuy ? a.to_token_amount : a.from_token_amount) || 0;
      const dUsd = Number(a.volume_in_usd) || 0;
      const ts = a.block_timestamp ? Math.floor(Date.parse(a.block_timestamp) / 1000) : tsL;
      if (!(dUsd >= 0.5)) continue;
      trades.push({
        t: ts,
        s: isBuy ? "b" : "s",
        q,
        d: Math.round(dUsd * 100) / 100,
        px: Number(isBuy ? a.price_to_in_usd : a.price_from_in_usd) || (q > 0 ? dUsd / q : 0),
        a: low(a.tx_from_address || ""),
        tx: low(a.tx_hash || "")
      });
    }
  }
  return { trades, resTok, resQuote, px: pxNow, tokIs0 };
}

// 通用 K 线接口（1m/5m/15m/1h/4h/1d）：优先 KV 极速 -> GeckoTerminal -> 链上直连兜底！
async function handleOhlcv(ctx, kv, u) {
  const pool = low(u.searchParams.get("pool") || "");
  const iv = u.searchParams.get("i") || "15m";
  const n = Math.min(300, Math.max(20, Number(u.searchParams.get("n")) || 200));
  const gtFlip = u.searchParams.get("gtflip") === "1" ? 1 : 0;
  const flip = u.searchParams.get("flip") === "1" ? 1 : 0;
  const kind = u.searchParams.get("kind") === "v3" ? "v3" : "v2";
  const d0 = Math.min(36, Math.max(0, Number(u.searchParams.get("d0")) || 18));
  const d1 = Math.min(36, Math.max(0, Number(u.searchParams.get("d1")) || 18));
  const qpx = Number(u.searchParams.get("qpx")) > 0 ? Number(u.searchParams.get("qpx")) : 1;

  if (!isAddr(pool)) return Response.json({ error: "invalid pool" }, { status: 400 });

  // 1) AiLGNS/DAI 与 LGNS/DAI 直接复读现有 7 天高速 KV 1 分钟 K 线
  const IV_SEC = { "1m": 60, "5m": 300, "15m": 900, "1h": 3600, "4h": 14400, "1d": 86400 };
  const sec = IV_SEC[iv] || 900;
  if (kv && (pool === "0x0a1cce65d995c6c5100e6f5ba3c388ef34cecaf0" || pool === "0x32a4586797e3f561f41c0f47ca57ed08d64f3dc0")) {
    const key = pool === "0x0a1cce65d995c6c5100e6f5ba3c388ef34cecaf0" ? "kc:1m:v2" : "kc:lgns:1m";
    const snap = await kv.get(key, "json").catch(() => null);
    if (snap && snap.c && Object.keys(snap.c).length > 10) {
      const tsL = Number(snap.tsL) || Math.floor(Date.now() / 1000);
      const ks = Object.keys(snap.c).map(Number).sort((a, b) => a - b);
      const end = Math.floor(tsL / sec) * sec;
      const start = Math.max(end - (n - 1) * sec, Math.floor((snap.tsFrom || ks[0]) / sec) * sec);
      let prev = null, idx = 0;
      while (idx < ks.length && ks[idx] < start) { prev = snap.c[ks[idx]][3]; idx++; }
      if (prev === null) prev = ks.length ? snap.c[ks[0]][0] : (snap.cur || 0);
      const out = [];
      for (let t = start; t <= end; t += sec) {
        let o = prev, h = prev, l = prev, c = prev, v = 0, any = false;
        while (idx < ks.length && ks[idx] < t + sec) {
          const x = snap.c[ks[idx]];
          if (!any) { o = x[0]; h = x[1]; l = x[2]; any = true; }
          h = Math.max(h, x[1]); l = Math.min(l, x[2]); c = x[3]; v += x[4]; idx++;
        }
        if (t === end && snap.cur) { c = snap.cur; h = Math.max(h, c); l = Math.min(l, c); }
        out.push([t, o, h, l, c, Math.round(v * 100) / 100]);
        prev = c;
      }
      return Response.json({ c: out, cur: snap.cur || 0, done: true, src: "kv", at: snap.at || Date.now() }, { headers: { "cache-control": "public, max-age=8" } });
    }
  }

  // 2) 检查 KV 缓存（60s 内零外部请求）
  const kvKey = "ave:k2:" + pool + ":" + iv + ":" + gtFlip + ":" + flip;
  const cached = kv ? await kv.get(kvKey, "json").catch(() => null) : null;
  if (cached && cached.c && cached.c.length && Date.now() - (cached.at || 0) < 60e3) {
    return Response.json(cached, { headers: { "cache-control": "public, max-age=15" } });
  }

  // 3) 优先尝试 GeckoTerminal OHLCV（支持完整历史多日 K 线）
  const gtMap = {
    "1m": ["minute", 1], "5m": ["minute", 5], "15m": ["minute", 15],
    "1h": ["hour", 1], "4h": ["hour", 4], "1d": ["day", 1]
  };
  const [tf, agg] = gtMap[iv] || ["minute", 15];
  const gtUrl = GT_BASE + "/networks/anubis/pools/" + pool + "/ohlcv/" + tf + "?aggregate=" + agg + "&limit=" + Math.min(200, n) + "&currency=usd" + (gtFlip ? "&token=quote" : "");
  const gtRes = await fetchJson(gtUrl, 6000);
  const rawList = gtRes && !gtRes._err && gtRes.data && gtRes.data.attributes && gtRes.data.attributes.ohlcv_list;
  if (Array.isArray(rawList) && rawList.length >= 2) {
    // GeckoTerminal 返回倒序 [ts, o, h, l, c, v]，需按时间正序排列
    const c = rawList
      .map((x) => [Number(x[0]), Number(x[1]), Number(x[2]), Number(x[3]), Number(x[4]), Math.round((Number(x[5]) || 0) * 100) / 100])
      .filter((x) => x[0] > 0 && x[4] > 0)
      .sort((a, b) => a[0] - b[0]);
    if (c.length) {
      const payload = { c, cur: c[c.length - 1][4], done: true, src: "gt", at: Date.now() };
      if (kv) ctx.waitUntil(kv.put(kvKey, JSON.stringify(payload), { expirationTtl: 3600 }).catch(() => {}));
      return Response.json(payload, { headers: { "cache-control": "public, max-age=20" } });
    }
  }

  // 4) 若之前有 KV 旧缓存，先返回（防 429 断图）；否则直接链上 RPC 扫描 Sync/Swap 生成实时 K 线！
  if (cached && cached.c && cached.c.length) {
    return Response.json({ ...cached, stale: true }, { headers: { "cache-control": "public, max-age=15" } });
  }

  try {
    const blk = await rpc("eth_getBlockByNumber", ["latest", false]);
    const latest = parseInt(blk.number, 16);
    const tsL = parseInt(blk.timestamp, 16);
    const chunk = 4500;
    const ranges = [
      [Math.max(1, latest - chunk * 3 + 1), Math.max(1, latest - chunk * 2)],
      [Math.max(1, latest - chunk * 2 + 1), Math.max(1, latest - chunk)],
      [Math.max(1, latest - chunk + 1), latest]
    ];
    const fromB = ranges[0][0];
    const topicArr = kind === "v3" ? [TOPIC_V3_SWAP] : [TOPIC_V2_SYNC, TOPIC_V2_SWAP];
    const [bFrom, l0, l1, l2] = await Promise.all([
      rpc("eth_getBlockByNumber", [hex(fromB), false]).catch(() => null),
      ...ranges.map(([f, e]) => rpc("eth_getLogs", [{ address: pool, topics: [topicArr], fromBlock: hex(f), toBlock: hex(e) }]).catch(() => []))
    ]);
    const logs = [].concat(l0 || [], l1 || [], l2 || []);
    const tsF = bFrom && bFrom.timestamp ? parseInt(bFrom.timestamp, 16) : (tsL - chunk * 3);
    const buckets = {};
    let lastPx = 0;
    const sorted = (logs || []).sort((a, b) => (parseInt(a.blockNumber, 16) - parseInt(b.blockNumber, 16)) || (parseInt(a.logIndex, 16) - parseInt(b.logIndex, 16)));
    for (const lg of sorted) {
      const bn = parseInt(lg.blockNumber, 16);
      const t = Math.floor(tsF + ((bn - fromB) * (tsL - tsF)) / Math.max(1, latest - fromB));
      const bkt = Math.floor(t / sec) * sec;
      const d = String(lg.data || "");
      let px = 0, volUsd = 0;
      if (kind === "v3") {
        // V3 Swap: amount0, amount1, sqrtPriceX96
        const a0 = s256(d, 0), a1 = s256(d, 1), sp = word(d, 2);
        if (sp > 0n) {
          const spNum = Number(sp) / Math.pow(2, 96);
          const rawP = spNum * spNum * Math.pow(10, d0 - d1); // token1 per token0
          px = flip ? (rawP > 0 ? (1 / rawP) * qpx : 0) : (rawP * qpx);
        }
        const qRaw = flip ? Math.abs(Number(a0)) / Math.pow(10, d0) : Math.abs(Number(a1)) / Math.pow(10, d1);
        volUsd = qRaw * qpx;
      } else if (lg.topics[0] === TOPIC_V2_SYNC) {
        const r0 = Number(word(d, 0)) / Math.pow(10, d0);
        const r1 = Number(word(d, 1)) / Math.pow(10, d1);
        if (r0 > 0 && r1 > 0) {
          lastPx = flip ? (r0 / r1) * qpx : (r1 / r0) * qpx;
        }
        continue;
      } else {
        px = lastPx;
        const a0i = Number(word(d, 0)) / Math.pow(10, d0), a1i = Number(word(d, 1)) / Math.pow(10, d1);
        const a0o = Number(word(d, 2)) / Math.pow(10, d0), a1o = Number(word(d, 3)) / Math.pow(10, d1);
        volUsd = (flip ? Math.max(a0i, a0o) : Math.max(a1i, a1o)) * qpx;
      }
      if (!(px > 0) || !isFinite(px)) continue;
      lastPx = px;
      const x = buckets[bkt];
      if (!x) buckets[bkt] = [px, px, px, px, volUsd];
      else { x[1] = Math.max(x[1], px); x[2] = Math.min(x[2], px); x[3] = px; x[4] += volUsd; }
    }
    const ks = Object.keys(buckets).map(Number).sort((a, b) => a - b);
    const out = [];
    if (ks.length) {
      let prev = buckets[ks[0]][0];
      const end = Math.floor(tsL / sec) * sec;
      for (let t = ks[0]; t <= end; t += sec) {
        const x = buckets[t];
        if (x) { out.push([t, x[0], x[1], x[2], x[3], Math.round(x[4] * 100) / 100]); prev = x[3]; }
        else out.push([t, prev, prev, prev, prev, 0]);
      }
    }
    const payload = { c: out.slice(-n), cur: lastPx, done: true, src: "rpc", at: Date.now() };
    if (kv && payload.c.length) ctx.waitUntil(kv.put(kvKey, JSON.stringify(payload), { expirationTtl: 600 }).catch(() => {}));
    return Response.json(payload, { headers: { "cache-control": "public, max-age=15" } });
  } catch (e) {
    return Response.json({ c: [], cur: 0, done: true, src: "none", error: String(e && e.message || e).slice(0, 120) }, { headers: { "cache-control": "public, max-age=5" } });
  }
}

async function handleTokenDetail(ctx, kv, u) {
  const qRaw = String(u.searchParams.get("q") || u.searchParams.get("addr") || "").trim().toLowerCase();
  const wantPool = low(u.searchParams.get("pool") || "");
  if (!qRaw) return Response.json({ ok: false, error: "缺少代币标识或合约地址" }, { status: 400 });

  const mkt = await getMarketSnapshot(ctx, kv);
  const ailTk = mkt.tokens.find((x) => x.addr === AILGNS);
  const ailPx = (ailTk && ailTk.px) || 900;

  let tk = null;
  if (CORE_BY_SLUG[qRaw]) tk = mkt.tokens.find((x) => x.addr === CORE_BY_SLUG[qRaw].addr) || null;
  if (!tk && isAddr(qRaw)) tk = mkt.tokens.find((x) => x.addr === qRaw) || null;
  if (!tk) tk = mkt.tokens.find((x) => x.sym.toLowerCase() === qRaw) || null;
  if (!tk && isAddr(qRaw)) {
    tk = await probeAnyTokenOnChain(qRaw, ailPx);
  }
  if (!tk) return Response.json({ ok: false, error: "在 Anubis 链上未找到该代币，请确认合约地址属于 Anubis 链（Chain ID 6714）" }, { status: 404 });

  // 选中当前池子（允许前端在多池之间切换）
  const activePoolObj = (wantPool && (tk.pools || []).find((p) => low(p.pool) === wantPool)) || (tk.pools && tk.pools[0]) || null;
  const activePool = (activePoolObj && activePoolObj.pool) || tk.pool || "";
  const activeKind = (activePoolObj && activePoolObj.kind) || tk.kind || "v2";
  const activeQuote = (activePoolObj && activePoolObj.quoteAddr) || tk.quoteAddr || DAI;
  const activeQuoteSym = (activePoolObj && activePoolObj.quoteSym) || tk.quoteSym || "DAI";
  const activeQuoteDec = (activeQuote === OLD_USDT || activeQuote === LZ_USDT || activeQuote === USDC) ? 6 : 18;
  const activeQuoteUsd = activeQuote === AILGNS ? ailPx : (activeQuote === LGNS ? ((mkt.tokens.find((x) => x.addr === LGNS) || {}).px || 0.12) : 1);

  // 并行拉取 Blockscout 详情 + Top 20 持币排行（KV 缓存 5 分钟防偶发超时）+ 链上实时成交
  const hKey = "ave:h2:" + tk.addr;
  const hCached = kv ? await kv.get(hKey, "json").catch(() => null) : null;
  const hFresh = hCached && Date.now() - (hCached.at || 0) < 300e3 && Array.isArray(hCached.holItems) && hCached.holItems.length > 0;
  const [bsTokRaw, bsHolRaw, tradeRes] = await Promise.all([
    hFresh ? Promise.resolve(hCached.bsTok) : fetchJson(BLOCKSCOUT + "/tokens/" + tk.addr, 8000),
    hFresh ? Promise.resolve({ items: hCached.holItems }) : fetchJson(BLOCKSCOUT + "/tokens/" + tk.addr + "/holders", 8000),
    activePool
      ? fetchPoolTradesOnChain(activePool, tk.addr, tk.dec, activeQuote, activeQuoteDec, activeKind, activeQuoteUsd).catch(() => ({ trades: [], resTok: 0, resQuote: 0, px: 0 }))
      : Promise.resolve({ trades: [], resTok: 0, resQuote: 0, px: 0 })
  ]);
  const bsTok = (bsTokRaw && !bsTokRaw._err) ? bsTokRaw : (hCached && hCached.bsTok) || null;
  const bsHolItems = (bsHolRaw && !bsHolRaw._err && Array.isArray(bsHolRaw.items) && bsHolRaw.items.length)
    ? bsHolRaw.items
    : ((hCached && hCached.holItems) || []);
  const bsHol = { items: bsHolItems };
  if (!hFresh && kv && bsHolItems.length) {
    ctx.waitUntil(kv.put(hKey, JSON.stringify({ bsTok, holItems: bsHolItems.slice(0, 20), at: Date.now() }), { expirationTtl: 1800 }).catch(() => {}));
  }

  const dec = (bsTok && !bsTok._err && bsTok.decimals !== null && bsTok.decimals !== undefined) ? Number(bsTok.decimals) : tk.dec;
  const holdersCount = (bsTok && !bsTok._err && Number(bsTok.holders_count)) || tk.holders || 0;
  let totalSupplyNum = tk.supply || 0;
  let totalSupplyBi = 0n;
  try {
    if (bsTok && !bsTok._err && bsTok.total_supply) {
      totalSupplyBi = BigInt(bsTok.total_supply);
      totalSupplyNum = Number(totalSupplyBi / (10n ** BigInt(Math.max(0, dec - 2)))) / 100;
    }
  } catch (e) {}

  const poolSet = new Set((tk.pools || []).map((p) => low(p.pool)));
  const holders = [];
  let top10NonPoolPct = 0;
  let nonPoolCount = 0;
  for (const h of ((bsHol && !bsHol._err && bsHol.items) || []).slice(0, 20)) {
    const ha = low(h.address && h.address.hash);
    if (!isAddr(ha)) continue;
    const isContract = !!(h.address && h.address.is_contract);
    const isPool = poolSet.has(ha);
    const isDead = ha === DEAD_ADDR || ha === ZERO_ADDR;
    let amt = 0, pct = 0;
    try {
      const vBi = BigInt(h.value || "0");
      amt = Number(vBi / (10n ** BigInt(Math.max(0, dec - 4)))) / 1e4;
      if (totalSupplyBi > 0n) pct = Number((vBi * 10000n) / totalSupplyBi) / 100;
    } catch (e) {}
    if (!isPool && !isDead && nonPoolCount < 10) {
      top10NonPoolPct += pct;
      nonPoolCount++;
    }
    holders.push({
      a: ha,
      amt,
      pct: Math.round(pct * 100) / 100,
      isContract,
      isPool,
      isDead,
      tag: isDead ? "黑洞销毁" : isPool ? "流动池" : isContract ? "合约" : "个人"
    });
  }

  const livePx = tradeRes.px > 0 ? tradeRes.px : tk.px;
  const liveLiq = (tradeRes.resQuote > 0 && activeQuoteUsd > 0) ? Math.round(tradeRes.resQuote * activeQuoteUsd * 2) : tk.liq;
  const fdv = totalSupplyNum > 0 && livePx > 0 && totalSupplyNum < 1e15 ? Math.round(totalSupplyNum * livePx) : tk.fdv;

  // 确定 K 线精确参数（复用 tradeRes.tokIs0，零多余 RPC）
  const kFlip = tradeRes.tokIs0 === false ? 1 : 0;
  const kD0 = kFlip ? activeQuoteDec : dec;
  const kD1 = kFlip ? dec : activeQuoteDec;
  const gtFlip = (activePoolObj && activePoolObj.flip) ? 1 : 0;

  const isFake = tk.addr === FAKE_AIL;
  const audit = {
    fake: isFake,
    official: tk.verify === "official",
    aiswap: tk.verify === "aiswap" || !!tk.isAiSwap,
    liqGrade: liveLiq >= 500000 ? "high" : liveLiq >= 10000 ? "mid" : liveLiq >= 500 ? "low" : "danger",
    top10Pct: Math.round(top10NonPoolPct * 100) / 100,
    sellTax: tk.addr === LGNS ? "high" : tk.addr === GLGNS ? "low" : "normal",
    taxNote: tk.tax || "",
    holdersCount,
    totalSupply: Math.round(totalSupplyNum),
    dec
  };

  return Response.json({
    ok: true,
    token: {
      ...tk,
      dec,
      px: livePx,
      liq: liveLiq,
      fdv,
      holders: holdersCount,
      supply: Math.round(totalSupplyNum),
      activePool,
      activeKind,
      activeQuote,
      activeQuoteSym,
      activeQuoteUsd,
      resTok: tradeRes.resTok,
      resQuote: tradeRes.resQuote,
      kParams: { pool: activePool, kind: activeKind, flip: kFlip, gtFlip, d0: kD0, d1: kD1, qpx: activeQuoteUsd }
    },
    trades: tradeRes.trades || [],
    holders,
    audit,
    at: Date.now()
  }, { headers: { "cache-control": "public, max-age=8" } });
}

async function handleSearch(ctx, kv, u) {
  const q = String(u.searchParams.get("q") || "").trim();
  const ql = q.toLowerCase();
  if (!ql) return Response.json({ ok: true, results: [] });

  const mkt = await getMarketSnapshot(ctx, kv);
  let hits = mkt.tokens.filter((t) =>
    t.addr === ql ||
    t.sym.toLowerCase().includes(ql) ||
    t.name.toLowerCase().includes(ql) ||
    t.slug.toLowerCase() === ql
  );

  // 若输入的是合法 0x 合约地址但未命中索引，实时直连 Anubis 链探测！
  if (!hits.length && isAddr(ql)) {
    const ailTk = mkt.tokens.find((x) => x.addr === AILGNS);
    const probed = await probeAnyTokenOnChain(ql, (ailTk && ailTk.px) || 900);
    if (probed) hits = [probed];
  }

  return Response.json({ ok: true, results: hits.slice(0, 30), at: Date.now() }, { headers: { "cache-control": "public, max-age=10" } });
}

export async function onRequestGet(ctx) {
  const kv = ctx.env && ctx.env.TEAM_KV;
  const u = new URL(ctx.request.url);
  const act = low(u.searchParams.get("act") || "list");

  if (act === "ohlcv") return handleOhlcv(ctx, kv, u);
  if (act === "token") return handleTokenDetail(ctx, kv, u);
  if (act === "search") return handleSearch(ctx, kv, u);

  // 默认：全链代币行情列表（边缘缓存 20 秒）
  const cache = caches.default;
  const ck = new Request("https://ailgns.dev/api/anubis-market?act=list&v=2");
  try {
    const hit = await cache.match(ck);
    if (hit) return hit;
  } catch (e) {}

  try {
    const data = await getMarketSnapshot(ctx, kv);
    const resp = Response.json(data, { headers: { "cache-control": "public, max-age=20" } });
    try { ctx.waitUntil(cache.put(ck, resp.clone())); } catch (e) {}
    return resp;
  } catch (e) {
    return Response.json({ ok: false, error: String(e && e.message || e).slice(0, 180) }, { status: 502 });
  }
}
