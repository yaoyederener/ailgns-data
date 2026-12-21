// 🪙 六链闪兑代币目录 + 链上回执精准解码器（供 /api/agg 与 /api/swap-report 共用）
// 从真实链上 Transfer / Withdrawal 日志还原：客户卖出什么币、数量多少、买进什么币、方向(买/卖/互换)、成交额 USD 与平台实收手续费

export const FEE_TO = "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6";
export const ANUBIS_UR = "0x8df61e2a082f8b0bce37c81577a86803495a0257";
export const FL_ROUTER = "0x6ec474047a6c12d0cab53855a990c1c8b3996c20";
export const FL_SWEPT = "0x2dd220c0a634108812dcd2bfb91b386e16d5da52969e771d2a9bb90eb2995257";
export const TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
export const WITHDRAWAL_TOPIC = "0x7fcf532c15f0a6db0bd6d0e038bea71d30d808c7d98cb3bf7268a95bf5081b65";
export const NATIVE_ADDR = "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee";

export const SWAP_RPCS = {
  anubis: ["https://rpc.anubispace.org", "https://rpc4.anubispace.org", "https://rpc2.anubispace.org", "https://rpc.ailgns.dev"],
  base: ["https://base-rpc.publicnode.com", "https://base.drpc.org"],
  bsc: ["https://bsc-rpc.publicnode.com", "https://bsc.drpc.org"],
  ethereum: ["https://ethereum-rpc.publicnode.com", "https://eth.drpc.org"],
  arbitrum: ["https://arbitrum-one-rpc.publicnode.com", "https://arbitrum.drpc.org"],
  polygon: ["https://polygon-bor-rpc.publicnode.com", "https://polygon.drpc.org"],
};

export const CHAIN_NATIVE = {
  anubis:   { sym: "DAI", cn: "Anubis DAI", dec: 18, stable: true,  cat: "stable", llama: "" },
  base:     { sym: "ETH", cn: "以太坊",     dec: 18, stable: false, cat: "major",  llama: "base:0x4200000000000000000000000000000000000006", wrap: "0x4200000000000000000000000000000000000006" },
  bsc:      { sym: "BNB", cn: "币安币",     dec: 18, stable: false, cat: "major",  llama: "bsc:0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c",  wrap: "0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c" },
  ethereum: { sym: "ETH", cn: "以太坊",     dec: 18, stable: false, cat: "major",  llama: "ethereum:0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2", wrap: "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2" },
  arbitrum: { sym: "ETH", cn: "以太坊",     dec: 18, stable: false, cat: "major",  llama: "arbitrum:0x82af49447d8a07e3bd95bd0d56f35241523fbab1", wrap: "0x82af49447d8a07e3bd95bd0d56f35241523fbab1" },
  polygon:  { sym: "POL", cn: "Polygon",    dec: 18, stable: false, cat: "major",  llama: "polygon:0x0d500b1d8e8ef31e21c99d1db9a6444d3adf1270",  wrap: "0x0d500b1d8e8ef31e21c99d1db9a6444d3adf1270" },
};

// [sym, cn, dec, cat, stable]  cat: "stable" | "stock" | "major" | "eco" | "otc" | "alt"
export const TOKEN_BOOK = {
  anubis: {
    "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14": ["DAI",     "DAI 稳定币",  18, "stable", 1],
    "0xdfb6a28bc6dc51fed17c27c880f2c66cdd040a3e": ["USDT",    "USDT 桥接",    6, "stable", 1],
    "0xa0bd8b3d33718f623c5c1f1551b5b069f6a4f127": ["LZ-USDT", "LZ-USDT",      6, "stable", 1],
    "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb": ["AiLGNS",  "AiLGNS",      18, "otc",    0],
    "0x4d1d808a081fdac440703b3765fc61f8028c06b8": ["LGNS",    "LGNS",         9, "otc",    0],
    // 15 只 Ondo 映射美股
    "0xcc1b7bc3ddec73986c63e878c7c81e614d030a5d": ["NVDAon",  "英伟达",      18, "stock",  0],
    "0x2700fdffbbc8be673e80b7faf8a302f5b5196c90": ["TSLAon",  "特斯拉",      18, "stock",  0],
    "0xc6d0778718d40f31422e60f25299a04878e8d9c2": ["AAPLon",  "苹果",        18, "stock",  0],
    "0x4ab3dab17a8607f874cd9987ee57fc972bee8d04": ["SPCXon",  "SpaceX",      18, "stock",  0],
    "0xa37e25c021851f49a14f3490be2c410b8a2226f8": ["GOOGLon", "谷歌",        18, "stock",  0],
    "0xc8fa84483eebf11f2a7f61acc0417e84e7043845": ["MSFTon",  "微软",        18, "stock",  0],
    "0x7c2ff3733683817b66834b29562a6af4a70ef7f9": ["AMDon",   "超威 AMD",    18, "stock",  0],
    "0x7c29ce7aaa51c3cc671805449a79078d926babc3": ["INTCon",  "英特尔",      18, "stock",  0],
    "0xd578d5f983da24f27f5506fa5285ee54778ac8ff": ["CRCLon",  "Circle",      18, "stock",  0],
    "0x551f93186cc1a123481b7bbc11d056a899d7b9e1": ["MRNAon",  "莫德纳",      18, "stock",  0],
    "0x567c7f4587532ff4645d46c2546e80ade6782b12": ["MUon",    "美光",        18, "stock",  0],
    "0x033815b275eda321bccfa5487728cbc7f87beb20": ["GMEon",   "游戏驿站",    18, "stock",  0],
    "0xa77609896bb3d6d4db05d06c957cb0c611f58f31": ["NFLXon",  "奈飞",        18, "stock",  0],
    "0x51dbea18a37b503c1207b6b6ceb678182f72a91e": ["SNDKon",  "闪迪",        18, "stock",  0],
    "0x0dfd1c436ddcafe468eea8d67e47a5bb315f389c": ["MSTRon",  "微策略",      18, "stock",  0],
    // 6 只主流币与黄金
    "0x287a0e98fec5c41fbaf53b63882a602a24d21640": ["WBTC",    "比特币",       8, "major",  0],
    "0xca326ae4fe47d07e7d20421170dadacd92ed694c": ["ETH",     "以太坊",      18, "major",  0],
    "0x699d13487ed6b78953da2750887b58ef738f9636": ["BNB",     "币安币",      18, "major",  0],
    "0x72cf15f74657bb00dd1d8dd475248dee644f689a": ["POL",     "Polygon",     18, "major",  0],
    "0x7dd9c7cbc32df500fa3c06fd60cd62c4e97b2eef": ["USDC",    "美元稳定币",   6, "stable", 1],
    "0x7a0b1fa85d1e89116256d5250d4c368d752c3e79": ["PAXG",    "黄金",        18, "major",  0],
    // 14 只 RocketSwap 生态币
    "0x2e045e1380f5f5b6e7550328910a7377c9fce59d": ["RM",      "Rome",         9, "eco",    0],
    "0x7a242e5815c9b406dab597388f33c83bb0caa79e": ["ADAO2",   "Anubis DAO2",  9, "eco",    0],
    "0xf140a92c156e76f5a1d3d6f96284b250330f8f4c": ["gLGNS",   "治理 LGNS",   18, "eco",    0],
    "0x90bc71d80923f85c1d73f60bd462fbf512a3558f": ["GOT",     "Golden Pact",  9, "eco",    0],
    "0xa921267c56b3a57696d6fd7949c9fad0a8e0c177": ["A",       "Bridged A",   18, "eco",    0],
    "0x21b6b0b3fab224921d3054d187e324a673411b4c": ["GD",      "角斗士",      18, "eco",    0],
    "0xde25bcbf9717e4551801312b04b1a9f3c508ef75": ["VES",     "VEST Coin",    9, "eco",    0],
    "0xcb1f55dc842f22e5f1ffcfde83c24b068c887eca": ["GWKEY",   "治理 WKEY",   18, "eco",    0],
    "0x5df8fd82020d7e128f4006bf91465987b1dea57f": ["AUG",     "Aurum Gov",   18, "eco",    0],
    "0x90ba17416946622b37a833580aaebb2512558858": ["OFT",     "Off The Feed",18, "eco",    0],
    "0xffffbe730e2cde54d8928d36f547e41deb66aaaa": ["fLGNS",   "Fun Longinus",18, "eco",    0],
    "0x2654d71e897d769dab854d9dc00b3165716f3fa7": ["Sweets",  "Sweets",      18, "eco",    0],
    "0x4a70b520451fb4fdb507cee569642c1b5a1a78a0": ["MUSE",    "AUMMUSE",     18, "eco",    0],
    "0x2241691acf995f0fd64a014ca0abf6027c116992": ["VST",     "VEST Token",  18, "eco",    0],
  },
  base: {
    "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913": ["USDC",    "USDC",         6, "stable", 1],
    "0xfde4c96c8593536e31f229ea8f37b2ada2699bb2": ["USDT",    "USDT",         6, "stable", 1],
    "0x50c5725949a6f0c72e6c4a641f24049a917db0cb": ["DAI",     "DAI",         18, "stable", 1],
    "0x4200000000000000000000000000000000000006": ["WETH",    "以太坊",      18, "major",  0],
    "0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf": ["cbBTC",   "Coinbase BTC", 8, "major",  0],
    "0x940181a94a35a4569e4529a3cdfb74e38fd98631": ["AERO",    "Aerodrome",   18, "alt",    0],
    "0x0b3e328455c4059eeb9e3f84b5543f74e24e7e1b": ["VIRTUAL", "Virtuals AI", 18, "alt",    0],
    "0x532f27101965dd16442e59d40670faf5ebb142e4": ["BRETT",   "Brett",       18, "alt",    0],
    "0x4ed4e862860bed51a9570b96d89af5e1b0efefed": ["DEGEN",   "Degen",       18, "alt",    0],
    "0xac1bd2486aaf3b5c0fc3fd868558b082a531b2b4": ["TOSHI",   "Toshi",       18, "alt",    0],
    "0x2ae3f1ec7f1f5012cfeab0185bfc7aa3cf0dec22": ["cbETH",   "质押 ETH",    18, "major",  0],
    "0x88fb150bdc53a65fe94dea0c9ba0a6daf8c6e196": ["LINK",    "Chainlink",   18, "alt",    0],
    "0xa88594d404727625a9437c3f886c7643872296ae": ["WELL",    "Moonwell",    18, "alt",    0],
  },
  bsc: {
    "0x55d398326f99059ff775485246999027b3197955": ["USDT",    "USDT",        18, "stable", 1],
    "0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d": ["USDC",    "USDC",        18, "stable", 1],
    "0x1af3f329e8be154074d8769d1ffa4ee058b1dbc3": ["DAI",     "DAI",         18, "stable", 1],
    "0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c": ["WBNB",    "币安币",      18, "major",  0],
    "0x570a5d26f7765ecb712c0924e4de545b89fd43df": ["SOL",     "索拉纳",      18, "major",  0],
    "0x7130d2a12b9bcbfae4f2634d864a1ee1ce3ead9c": ["BTCB",    "比特币",      18, "major",  0],
    "0x2170ed0880ac9a755fd29b2688956bd959f933f8": ["ETH",     "以太坊",      18, "major",  0],
    "0x0e09fabb73bd3ade0a17ecc321fd13a19e81ce82": ["CAKE",    "薄饼币",      18, "alt",    0],
    "0x1d2f0da169ceb9fc7b3144628db156f3f6c60dbe": ["XRP",     "瑞波币",      18, "major",  0],
    "0xba2ae424d960c26247dd6c32edc70b295c744c43": ["DOGE",    "狗狗币",       8, "alt",    0],
    "0x3ee2200efb3400fabb9aacf31297cbdd1d435d47": ["ADA",     "艾达币",      18, "alt",    0],
    "0xf8a0bf9cf54bb92f17374d9e9a321e6a111a51bd": ["LINK",    "Chainlink",   18, "alt",    0],
    "0xbf5140a22578168fd562dccf235e5d43a02ce9b1": ["UNI",     "Uniswap",     18, "alt",    0],
  },
  ethereum: {
    "0xdac17f958d2ee523a2206206994597c13d831ec7": ["USDT",    "USDT",         6, "stable", 1],
    "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48": ["USDC",    "USDC",         6, "stable", 1],
    "0x6b175474e89094c44da98b954eedeac495271d0f": ["DAI",     "DAI",         18, "stable", 1],
    "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2": ["WETH",    "以太坊",      18, "major",  0],
    "0x2260fac5e5542a773aa44fbcfedf7c193bc2c599": ["WBTC",    "比特币",       8, "major",  0],
    "0x45804880de22913dafe09f4980848ece6ecbaf78": ["PAXG",    "黄金",        18, "major",  0],
    "0xfaba6f8e4a5e8ab82f62fe7c39859fa577269be3": ["ONDO",    "Ondo RWA",    18, "alt",    0],
    "0x514910771af9ca656af840dff83e8264ecf986ca": ["LINK",    "Chainlink",   18, "alt",    0],
    "0x1f9840a85d5af5bf1d1762f925bdaddc4201f984": ["UNI",     "Uniswap",     18, "alt",    0],
    "0x7fc66500c84a76ad7e9c93437bfc5ac33e2ddae9": ["AAVE",    "Aave",        18, "alt",    0],
    "0x6982508145454ce325ddbe47a25d4ec3d2311933": ["PEPE",    "佩佩蛙",      18, "alt",    0],
    "0x95ad61b0a150d79219dcf64e1e6cc01f0b64c4ce": ["SHIB",    "柴犬币",      18, "alt",    0],
  },
  arbitrum: {
    "0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9": ["USDT",    "USDT",         6, "stable", 1],
    "0xaf88d065e77c8cc2239327c5edb3a432268e5831": ["USDC",    "USDC",         6, "stable", 1],
    "0xda10009cbd5d07dd0cecc66161fc93d7c9000da1": ["DAI",     "DAI",         18, "stable", 1],
    "0x82af49447d8a07e3bd95bd0d56f35241523fbab1": ["WETH",    "以太坊",      18, "major",  0],
    "0x2f2a2543b76a4166549f7aab2e75bef0aefc5b0f": ["WBTC",    "比特币",       8, "major",  0],
    "0x912ce59144191c1204e64559fe8253a0e49e6548": ["ARB",     "Arbitrum",    18, "alt",    0],
    "0xfc5a1a6eb076a2c7ad06ed22c90d7e710e35ad0a": ["GMX",     "GMX 永续",    18, "alt",    0],
    "0xf97f4df75117a78c1a5a0dbb814af92458539fb4": ["LINK",    "Chainlink",   18, "alt",    0],
    "0xfa7f8980b0f1e64a2062791cc3b0871572f1f7f0": ["UNI",     "Uniswap",     18, "alt",    0],
    "0xba5ddd1f9d7f570dc94a51479a000e3bce967196": ["AAVE",    "Aave",        18, "alt",    0],
    "0x3082cc23568ea640225c2467653db90e9250aaa0": ["RDNT",    "Radiant",     18, "alt",    0],
  },
  polygon: {
    "0xc2132d05d31c914a87c6611c10748aeb04b58e8f": ["USDT",    "USDT",         6, "stable", 1],
    "0x3c499c542cef5e3811e1192ce70d8cc03d5c3359": ["USDC",    "USDC",         6, "stable", 1],
    "0x8f3cf7ad23cd3cadbd9735aff958023239c6a063": ["DAI",     "DAI",         18, "stable", 1],
    "0x0d500b1d8e8ef31e21c99d1db9a6444d3adf1270": ["WPOL",    "Polygon",     18, "major",  0],
    "0x7ceb23fd6bc0add59e62ac25578270cff1b9f619": ["WETH",    "以太坊",      18, "major",  0],
    "0x1bfd67037b42cf73acf2047067bd4f2c47d9bfd6": ["WBTC",    "比特币",       8, "major",  0],
    "0x53e0bca35ec356bd5dddfebbd1fc0fd03fabad39": ["LINK",    "Chainlink",   18, "alt",    0],
    "0xd6df932a45c0f255f85145f286ea0b292b21c90b": ["AAVE",    "Aave",        18, "alt",    0],
    "0xb33eaad8d922b1083446dc23f610c2567fb5180f": ["UNI",     "Uniswap",     18, "alt",    0],
    "0xb5c064f955d8e7f38fe0460c556a72987494ee17": ["QUICK",   "QuickSwap",   18, "alt",    0],
  },
};

const low = (s) => String(s || "").toLowerCase();
const r4 = (x) => Math.round((Number(x) || 0) * 1e4) / 1e4;
const r6 = (x) => Math.round((Number(x) || 0) * 1e6) / 1e6;
const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100;
const bjDay = (ms) => new Date((ms || Date.now()) + 8 * 3600e3).toISOString().slice(0, 10);

export async function swapRpc(chain, method, params) {
  const list = SWAP_RPCS[chain] || [];
  let err;
  for (const url of list) {
    try {
      const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 7000);
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", "user-agent": "Mozilla/5.0 (ailgns-swap-report)" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        signal: ac.signal,
      });
      clearTimeout(tm);
      const j = await res.json();
      if (j.error) throw new Error(j.error.message || "rpc error");
      return j.result;
    } catch (e) { err = e; }
  }
  throw err || new Error("rpc unavailable");
}

function decodeAbiString(hex) {
  if (!hex || hex.length < 66) return "";
  try {
    if (hex.length >= 130) {
      const len = parseInt(hex.slice(66, 130), 16);
      if (len > 0 && len <= 64) {
        const raw = hex.slice(130, 130 + len * 2);
        const txt = raw.replace(/(..)/g, (m) => String.fromCharCode(parseInt(m, 16))).replace(/[^\x20-\x7e]/g, "").trim();
        if (txt) return txt.slice(0, 18);
      }
    }
    // bytes32 symbol fallback (e.g. MKR / old ERC20)
    const txt2 = hex.slice(2, 66).replace(/(..)/g, (m) => { const c = parseInt(m, 16); return c >= 32 && c < 127 ? String.fromCharCode(c) : ""; }).trim();
    if (txt2) return txt2.slice(0, 18);
  } catch (e) {}
  return "";
}

export async function lookupToken(chain, addrRaw, kv, memCache) {
  const c = low(chain), addr = low(addrRaw);
  if (addr === NATIVE_ADDR) {
    const n = CHAIN_NATIVE[c] || { sym: "NATIVE", cn: "", dec: 18, stable: false, cat: "major" };
    return { addr: NATIVE_ADDR, sym: n.sym, cn: n.cn, dec: n.dec, cat: n.cat, stable: !!n.stable };
  }
  const hit = TOKEN_BOOK[c] && TOKEN_BOOK[c][addr];
  if (hit) return { addr, sym: hit[0], cn: hit[1], dec: hit[2], cat: hit[3], stable: !!hit[4] };
  const ck = c + ":" + addr;
  if (memCache && memCache[ck]) return memCache[ck];
  if (kv) {
    try {
      const saved = await kv.get("swap:tok:" + ck, "json");
      if (saved && saved.sym) {
        if (memCache) memCache[ck] = saved;
        return saved;
      }
    } catch (e) {}
  }
  let dec = 18, sym = addr.slice(0, 8);
  try {
    const dHex = await swapRpc(c, "eth_call", [{ to: addr, data: "0x313ce567" }, "latest"]);
    const d = parseInt(dHex || "0x12", 16);
    if (d >= 0 && d <= 36) dec = d;
  } catch (e) {}
  try {
    const sHex = await swapRpc(c, "eth_call", [{ to: addr, data: "0x95d89b41" }, "latest"]);
    const s = decodeAbiString(sHex);
    if (s) sym = s;
  } catch (e) {}
  const meta = { addr, sym, cn: "自选合约", dec, cat: "custom", stable: false };
  if (memCache) memCache[ck] = meta;
  if (kv && sym !== addr.slice(0, 8)) {
    try { await kv.put("swap:tok:" + ck, JSON.stringify(meta), { expirationTtl: 30 * 86400 }); } catch (e) {}
  }
  return meta;
}

const isNativeOrWrap = (chain, addr) => {
  const n = CHAIN_NATIVE[low(chain)];
  if (!n) return false;
  const a = low(addr);
  return a === NATIVE_ADDR || (n.wrap && a === low(n.wrap));
};

// 从链上回执完整解码：买入/卖出什么币、数量、对手币、成交额 USD
export async function decodeLegsFromReceipt(chain, rc, txObj, kv, memCache, hint) {
  const c = low(chain);
  const payer = low(rc && rc.from);
  if (!payer || payer.length !== 42) return null;
  const payerPad = "0x" + payer.slice(2).padStart(64, "0");
  const feePad = "0x" + FEE_TO.slice(2).padStart(64, "0");

  const fromMap = {}, toMap = {}, feeMap = {};
  let unwrapRaw = 0n;
  const wrapAddr = CHAIN_NATIVE[c] && CHAIN_NATIVE[c].wrap ? low(CHAIN_NATIVE[c].wrap) : "";

  for (const lg of (rc && rc.logs) || []) {
    if (!lg || !Array.isArray(lg.topics) || !lg.topics.length) continue;
    const t0 = low(lg.topics[0]), tok = low(lg.address);
    if (t0 === TRANSFER_TOPIC && lg.topics.length === 3) {
      let v = 0n;
      try { v = BigInt(lg.data || "0x0"); } catch (e) { v = 0n; }
      if (!(v > 0n)) continue;
      const fr = low(lg.topics[1]), to = low(lg.topics[2]);
      if (fr === payerPad && to !== payerPad) fromMap[tok] = (fromMap[tok] || 0n) + v;
      if (to === payerPad && fr !== payerPad) toMap[tok] = (toMap[tok] || 0n) + v;
      if (to === feePad) feeMap[tok] = (feeMap[tok] || 0n) + v;
    } else if (t0 === WITHDRAWAL_TOPIC && wrapAddr && tok === wrapAddr) {
      try {
        const w = BigInt(lg.data || "0x0");
        if (w > unwrapRaw) unwrapRaw = w;
      } catch (e) {}
    }
  }

  // 原生币付入（tx.value > 0）
  let nativeIn = 0n;
  try {
    if (txObj && txObj.value && BigInt(txObj.value) > 0n) nativeIn = BigInt(txObj.value);
  } catch (e) {}
  if (nativeIn > 0n && Object.keys(fromMap).length === 0) {
    fromMap[NATIVE_ADDR] = nativeIn;
  }
  // 原生币收到（如卖币换 ETH / BNB / POL，经过 WETH Withdrawal）
  if (unwrapRaw > 0n && Object.keys(toMap).length === 0) {
    toMap[NATIVE_ADDR] = unwrapRaw;
  }

  // 选主要输入腿与输出腿（按非零最大，若同币同时出现优先选非手续费/净流向）
  const pickLeg = async (map) => {
    const ks = Object.keys(map);
    if (!ks.length) return null;
    const metas = await Promise.all(ks.map(async (a) => {
      const m = await lookupToken(c, a, kv, memCache);
      const amt = Number(map[a]) / Math.pow(10, m.dec);
      return { ...m, raw: map[a], amt };
    }));
    // 优先选非稳定币作为标的时不会丢腿；单交易通常只有 1 个输入币和 1 个输出币
    metas.sort((a, b) => (b.stable ? 0 : 1) - (a.stable ? 0 : 1) || b.amt - a.amt);
    return metas[0];
  };

  let inLeg = await pickLeg(fromMap);
  let outLeg = await pickLeg(toMap);

  // 如果某侧没抓到（例如多跳或原生币未拉 txObj），用前端传来的 hint 补全展示
  if (!inLeg && hint && hint.inSym) {
    inLeg = { addr: low(hint.inAddr || ""), sym: String(hint.inSym).slice(0, 18), cn: "", dec: 18, cat: "custom", stable: /^(DAI|USDT|LZ-USDT|USDT·LZ|USDC)$/i.test(hint.inSym), amt: Number(hint.inAmt) || 0 };
  }
  if (!outLeg && hint && hint.outSym) {
    outLeg = { addr: low(hint.outAddr || ""), sym: String(hint.outSym).slice(0, 18), cn: "", dec: 18, cat: "custom", stable: /^(DAI|USDT|LZ-USDT|USDT·LZ|USDC)$/i.test(hint.outSym), amt: Number(hint.outAmt) || 0 };
  }
  if (!inLeg && !outLeg) return null;

  // 识别手续费腿
  let feeLeg = null;
  const feeKeys = Object.keys(feeMap);
  if (feeKeys.length) {
    let bestK = feeKeys[0];
    for (const k of feeKeys) if (feeMap[k] > feeMap[bestK]) bestK = k;
    const fm = await lookupToken(c, bestK, kv, memCache);
    feeLeg = { ...fm, raw: feeMap[bestK], amt: Number(feeMap[bestK]) / Math.pow(10, fm.dec) };
  }

  // 判定方向与核心标的币种（客户最想知道「买了什么币 / 卖了什么币」）
  let side = "swap", asset = outLeg || inLeg;
  if (inLeg && outLeg) {
    if (inLeg.stable && !outLeg.stable) { side = "buy"; asset = outLeg; }
    else if (!inLeg.stable && outLeg.stable) { side = "sell"; asset = inLeg; }
    else if (isNativeOrWrap(c, inLeg.addr) && !isNativeOrWrap(c, outLeg.addr)) { side = "buy"; asset = outLeg; }
    else if (!isNativeOrWrap(c, inLeg.addr) && isNativeOrWrap(c, outLeg.addr)) { side = "sell"; asset = inLeg; }
    else { side = "swap"; asset = outLeg; }
  } else if (inLeg && !outLeg) {
    side = inLeg.stable ? "buy" : "sell";
    asset = inLeg;
  } else if (outLeg && !inLeg) {
    side = outLeg.stable ? "sell" : "buy";
    asset = outLeg;
  }

  const feeUsd = Number(hint && hint.feeUsd) || (feeLeg && feeLeg.stable ? feeLeg.amt : 0);
  let volUsd = 0;
  if (inLeg && inLeg.stable && inLeg.amt > 0) volUsd = inLeg.amt;
  else if (outLeg && outLeg.stable && outLeg.amt > 0) volUsd = outLeg.amt + (feeLeg && feeLeg.stable ? feeLeg.amt : 0);
  else if (feeUsd > 0 && hint && hint.feeBps) volUsd = feeUsd / (Number(hint.feeBps) / 10000);
  else if (feeUsd > 0) volUsd = feeUsd / 0.003;
  else if (hint && Number(hint.volUsd) > 0) volUsd = Number(hint.volUsd);

  const kind = (c === "anubis" && (asset.cat === "stock" || (hint && hint.kind === "stocks"))) ? "stocks" : "coins";
  const roundAmt = (v) => v >= 100 ? r2(v) : v >= 1 ? r4(v) : r6(v);

  return {
    payer,
    side,
    kind,
    inSym: inLeg ? inLeg.sym : "",
    inAddr: inLeg ? inLeg.addr : "",
    inAmt: inLeg ? roundAmt(inLeg.amt) : 0,
    outSym: outLeg ? outLeg.sym : "",
    outAddr: outLeg ? outLeg.addr : "",
    outAmt: outLeg ? roundAmt(outLeg.amt) : 0,
    assetSym: asset ? asset.sym : "",
    assetCn: (asset && asset.cn) || (hint && hint.assetCn) || "",
    assetAddr: asset ? asset.addr : "",
    assetCat: (asset && asset.cat) || "custom",
    volUsd: r2(volUsd),
    feeLeg,
  };
}

// 解码 Anubis FL_ROUTER（OTC 闪兑 / 一键扫单）交易回执
export async function decodeOtcSwapFromReceipt(txHash, rc, txObj, tsMs, pxMap, kv, memCache) {
  const legs = await decodeLegsFromReceipt("anubis", rc, txObj, kv, memCache, { feeBps: 100 });
  if (!legs || legs.payer === FEE_TO) return null;
  let feeUsd = 0, feeSym = "", feeAmt = 0;
  if (legs.feeLeg) {
    feeSym = legs.feeLeg.sym;
    feeAmt = legs.feeLeg.amt;
    if (legs.feeLeg.stable) feeUsd = feeAmt;
    else if (feeSym === "AiLGNS" && pxMap && pxMap.ail > 0) feeUsd = feeAmt * pxMap.ail;
    else if (feeSym === "LGNS" && pxMap && pxMap.lgns > 0) feeUsd = feeAmt * pxMap.lgns;
    else if (feeSym === "gLGNS" && pxMap && pxMap.glgns > 0) feeUsd = feeAmt * pxMap.glgns;
  }
  const volUsd = legs.volUsd > 0 ? legs.volUsd : (feeUsd > 0 ? r2(feeUsd / 0.01) : 0);
  const t = tsMs || Date.now();
  return {
    t,
    day: bjDay(t),
    chain: "anubis",
    kind: "otc",
    via: "otc",
    payer: legs.payer,
    side: legs.side,
    inSym: legs.inSym,
    inAddr: legs.inAddr,
    inAmt: legs.inAmt,
    outSym: legs.outSym,
    outAddr: legs.outAddr,
    outAmt: legs.outAmt,
    assetSym: legs.assetSym,
    assetCn: legs.assetCn,
    assetAddr: legs.assetAddr,
    assetCat: "otc",
    volUsd: r2(volUsd),
    sym: feeSym || "DAI",
    amt: r4(feeAmt),
    usd: r4(feeUsd),
    tx: low(txHash),
  };
}
