import { decodeLegsFromReceipt, decodeOtcSwapFromReceipt, FL_ROUTER } from "../../lib/swap-tokens.js";

// 🚀 多链超级 DEX 聚合引擎（Base / BSC / Ethereum / Arbitrum / Polygon 五大高交易量 EVM 公链 + Anubis 回执验真）
// - 5 路顶级聚合器并行实时比价（自动选净到手最高通道）：
//     1) 币安 Web3 聚合（Binance Web3 Trading API v1，原生 0.3% 原子直达 FEE_TO，0% 平台抽成）
//     2) OKX Web3 聚合（OKX OnchainOS DEX API v6，聚合 400+ DEX，原生 0.3% 原子直达 FEE_TO）
//     3) OpenOcean v4（免 Key，原生 0.3% 原子直达 FEE_TO）
//     4) KyberSwap MetaAggregationRouterV2（免 Key，原生 0.3% 原子直达 FEE_TO）
//     5) ParaSwap Augustus v6.2（免 Key，原生 0.3% 原子直达 FEE_TO）
// - 严格排除 AiLGNS / LGNS（必须走本站 OTC 市场 #/otc & #/otc/swap）
// - GET  ?prices=1&chain=base|bsc|ethereum|arbitrum|polygon → 边缘缓存 45 秒返回常用热门币 USD 实时参考价
// - GET  ?chain=...&src=0x..&dst=0x..&amt=..&sd=..&dd=..    → 5 路并行询价，返回最优渠道与全渠道比价清单
// - POST { chain, src, dst, sd, dd, amt, sender, slip, via, sum, minOut } → 严格按用户确认的路线与最低到手构建交易（绝不静默降价）
const KYBER = "0x6131b5fae19ea4f9d964eac0408e4408b66337b5"; // KyberSwap MetaAggregationRouterV2
const PARA = "0x6a000f20005980200259b80c5102003040001068"; // ParaSwap Augustus v6.2
const OO_ROUTERS = new Set([
  "0x6352a56caadc4f1e25cd6c75970fa768a3304e64",
  "0xde1111111166ba8608ead8f835284079722c05d7",
]); // OpenOcean ExchangeV2
// 🚨 已知被盗/存在授权漏洞的第三方跨链路由硬黑名单（2026-12-24 Butter Network Router V3.0 / V3.1 漏洞硬拦截）
const BLOCKED_ROUTERS = new Set([
  "0xee030ec6f4307411607e55acd08e628ae6655b86",
  "0xee0319cf0bca5d09333f9f6277743e8de31bd69a",
]);
const ANUBIS_UR = "0x8df61e2a082f8b0bce37c81577a86803495a0257"; // RocketSwap UniversalRouter (Anubis)
const NATIVE = "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee";
const TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const FEE_BPS = 30; // 0.3% 平台路由服务费
const FEE_PCT = "0.3";
const FEE_TO = "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6"; // 本站收入钱包（多链同地址）
const KBASE = "https://aggregator-api.kyberswap.com/";
const PAPI = "https://api.paraswap.io";
const OOAPI = "https://rpc.ailgns.dev/_agg/oo/"; // 经 EU 中继转发至 OpenOcean v4（规避 CF Workers IP 被 OpenOcean WAF 403）
const OKX_HOST = "https://web3.okx.com";
const BN_RELAY = "https://rpc.ailgns.dev/_agg/bn/"; // 经 EU 中继转发至 Binance Web3 Trading API v1（规避 CF Workers 美区 IP 合规限制）
const H = {
  "x-client-id": "ailgns",
  "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  accept: "application/json",
};

const REV_RPCS = {
  anubis: ["https://rpc.anubispace.org"],
  base: ["https://base-rpc.publicnode.com", "https://base.drpc.org"],
  bsc: ["https://bsc-rpc.publicnode.com", "https://bsc.drpc.org"],
  ethereum: ["https://ethereum-rpc.publicnode.com", "https://eth.drpc.org"],
  arbitrum: ["https://arbitrum-one-rpc.publicnode.com", "https://arbitrum.drpc.org"],
  polygon: ["https://polygon-bor-rpc.publicnode.com", "https://polygon.drpc.org"],
};
const REV_STABLES = {
  anubis: {
    "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14": ["DAI", 18],
    "0xdfb6a28bc6dc51fed17c27c880f2c66cdd040a3e": ["USDT", 6],
    "0xa0bd8b3d33718f623c5c1f1551b5b069f6a4f127": ["LZ-USDT", 6],
  },
  base: {
    "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913": ["USDC", 6],
    "0xfde4c96c8593536e31f229ea8f37b2ada2699bb2": ["USDT", 6],
    "0x50c5725949a6f0c72e6c4a641f24049a917db0cb": ["DAI", 18],
  },
  bsc: {
    "0x55d398326f99059ff775485246999027b3197955": ["USDT", 18],
    "0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d": ["USDC", 18],
    "0x1af3f329e8be154074d8769d1ffa4ee058b1dbc3": ["DAI", 18],
  },
  ethereum: {
    "0xdac17f958d2ee523a2206206994597c13d831ec7": ["USDT", 6],
    "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48": ["USDC", 6],
    "0x6b175474e89094c44da98b954eedeac495271d0f": ["DAI", 18],
  },
  arbitrum: {
    "0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9": ["USDT", 6],
    "0xaf88d065e77c8cc2239327c5edb3a432268e5831": ["USDC", 6],
    "0xda10009cbd5d07dd0cecc66161fc93d7c9000da1": ["DAI", 18],
  },
  polygon: {
    "0xc2132d05d31c914a87c6611c10748aeb04b58e8f": ["USDT", 6],
    "0x3c499c542cef5e3811e1192ce70d8cc03d5c3359": ["USDC", 6],
    "0x8f3cf7ad23cd3cadbd9735aff958023239c6a063": ["DAI", 18],
  },
};
const REV_ANUBIS_TOKS = {
  "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14": ["DAI", 18],
  "0xdfb6a28bc6dc51fed17c27c880f2c66cdd040a3e": ["USDT", 6],
  "0xa0bd8b3d33718f623c5c1f1551b5b069f6a4f127": ["LZ-USDT", 6],
  "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb": ["AiLGNS", 18],
  "0x4d1d808a081fdac440703b3765fc61f8028c06b8": ["LGNS", 9],
};
const NATIVE_WRAP = {
  base: ["ETH", "base:0x4200000000000000000000000000000000000006"],
  bsc: ["BNB", "bsc:0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c"],
  ethereum: ["ETH", "ethereum:0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2"],
  arbitrum: ["ETH", "arbitrum:0x82af49447d8a07e3bd95bd0d56f35241523fbab1"],
  polygon: ["POL", "polygon:0x0d500b1d8e8ef31e21c99d1db9a6444d3adf1270"],
};

// 严格排除 AiLGNS / LGNS（含 Anubis 与 Polygon 合约）
const BLOCKED = {
  "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb": "AiLGNS",
  "0x4d1d808a081fdac440703b3765fc61f8028c06b8": "LGNS",
  "0xeb51d9a39ad5eef215dc0bf39a8821ff804a0f01": "LGNS",
};

const CHAINS = {
  base: {
    id: 8453, k: "base", oo: "base", ooGp: "10000000",
    priceKeys: {
      eth: "base:0x4200000000000000000000000000000000000006",
      cbbtc: "base:0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf",
      aero: "base:0x940181a94a35a4569e4529a3cdfb74e38fd98631",
      virtual: "base:0x0b3e328455c4059eeb9e3f84b5543f74e24e7e1b",
      brett: "base:0x532f27101965dd16442e59d40670faf5ebb142e4",
      degen: "base:0x4ed4e862860bed51a9570b96d89af5e1b0efefed",
      toshi: "base:0xac1bd2486aaf3b5c0fc3fd868558b082a531b2b4",
      cbeth: "base:0x2ae3f1ec7f1f5012cfeab0185bfc7aa3cf0dec22",
      link: "base:0x88fb150bdc53a65fe94dea0c9ba0a6daf8c6e196",
      well: "base:0xa88594d404727625a9437c3f886c7643872296ae",
      usdt: "base:0xfde4c96c8593536e31f229ea8f37b2ada2699bb2",
      dai: "base:0x50c5725949a6f0c72e6c4a641f24049a917db0cb",
    },
  },
  bsc: {
    id: 56, k: "bsc", oo: "bsc", ooGp: "3000000000",
    priceKeys: {
      bnb: "bsc:0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c",
      sol: "bsc:0x570a5d26f7765ecb712c0924e4de545b89fd43df",
      btcb: "bsc:0x7130d2a12b9bcbfae4f2634d864a1ee1ce3ead9c",
      eth: "bsc:0x2170ed0880ac9a755fd29b2688956bd959f933f8",
      cake: "bsc:0x0e09fabb73bd3ade0a17ecc321fd13a19e81ce82",
      xrp: "bsc:0x1d2f0da169ceb9fc7b3144628db156f3f6c60dbe",
      doge: "bsc:0xba2ae424d960c26247dd6c32edc70b295c744c43",
      ada: "bsc:0x3ee2200efb3400fabb9aacf31297cbdd1d435d47",
      link: "bsc:0xf8a0bf9cf54bb92f17374d9e9a321e6a111a51bd",
      uni: "bsc:0xbf5140a22578168fd562dccf235e5d43a02ce9b1",
      usdc: "bsc:0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d",
      dai: "bsc:0x1af3f329e8be154074d8769d1ffa4ee058b1dbc3",
    },
  },
  ethereum: {
    id: 1, k: "ethereum", oo: "eth", ooGp: "10000000000",
    priceKeys: {
      eth: "ethereum:0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2",
      wbtc: "ethereum:0x2260fac5e5542a773aa44fbcfedf7c193bc2c599",
      paxg: "ethereum:0x45804880de22913dafe09f4980848ece6ecbaf78",
      usdc: "ethereum:0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48",
      dai: "ethereum:0x6b175474e89094c44da98b954eedeac495271d0f",
      link: "ethereum:0x514910771af9ca656af840dff83e8264ecf986ca",
      uni: "ethereum:0x1f9840a85d5af5bf1d1762f925bdaddc4201f984",
      aave: "ethereum:0x7fc66500c84a76ad7e9c93437bfc5ac33e2ddae9",
      pepe: "ethereum:0x6982508145454ce325ddbe47a25d4ec3d2311933",
      shib: "ethereum:0x95ad61b0a150d79219dcf64e1e6cc01f0b64c4ce",
      ondo: "ethereum:0xfaba6f8e4a5e8ab82f62fe7c39859fa577269be3",
    },
  },
  arbitrum: {
    id: 42161, k: "arbitrum", oo: "arbitrum", ooGp: "100000000",
    priceKeys: {
      eth: "arbitrum:0x82af49447d8a07e3bd95bd0d56f35241523fbab1",
      wbtc: "arbitrum:0x2f2a2543b76a4166549f7aab2e75bef0aefc5b0f",
      arb: "arbitrum:0x912ce59144191c1204e64559fe8253a0e49e6548",
      gmx: "arbitrum:0xfc5a1a6eb076a2c7ad06ed22c90d7e710e35ad0a",
      link: "arbitrum:0xf97f4df75117a78c1a5a0dbb814af92458539fb4",
      uni: "arbitrum:0xfa7f8980b0f1e64a2062791cc3b0871572f1f7f0",
      aave: "arbitrum:0xba5ddd1f9d7f570dc94a51479a000e3bce967196",
      rdnt: "arbitrum:0x3082cc23568ea640225c2467653db90e9250aaa0",
      usdc: "arbitrum:0xaf88d065e77c8cc2239327c5edb3a432268e5831",
      dai: "arbitrum:0xda10009cbd5d07dd0cecc66161fc93d7c9000da1",
    },
  },
  polygon: {
    id: 137, k: "polygon", oo: "polygon", ooGp: "30000000000",
    priceKeys: {
      pol: "polygon:0x0d500b1d8e8ef31e21c99d1db9a6444d3adf1270",
      weth: "polygon:0x7ceb23fd6bc0add59e62ac25578270cff1b9f619",
      wbtc: "polygon:0x1bfd67037b42cf73acf2047067bd4f2c47d9bfd6",
      usdc: "polygon:0x3c499c542cef5e3811e1192ce70d8cc03d5c3359",
      dai: "polygon:0x8f3cf7ad23cd3cadbd9735aff958023239c6a063",
      link: "polygon:0x53e0bca35ec356bd5dddfebbd1fc0fd03fabad39",
      aave: "polygon:0xd6df932a45c0f255f85145f286ea0b292b21c90b",
      uni: "polygon:0xb33eaad8d922b1083446dc23f610c2567fb5180f",
      quick: "polygon:0xb5c064f955d8e7f38fe0460c556a72987494ee17",
    },
  },
};

const low = (s) => String(s || "").toLowerCase();
const isAddr = (s) => /^0x[0-9a-f]{40}$/.test(low(s));
const numOk = (a) => /^\d{1,36}$/.test(String(a || "")) && BigInt(a) > 0n;
const json = (o, s) => Response.json(o, { status: s || 200, headers: { "cache-control": "no-store" } });
const short = (e) => String((e && e.message) || e || "").slice(0, 72);
const feeOf = (net) => String(BigInt(net) * BigInt(FEE_BPS) / BigInt(10000 - FEE_BPS));
function toDecStr(v) {
  if (v == null || v === "") return "0";
  const s = String(v).trim();
  try { return BigInt(s).toString(); } catch (e) { return "0"; }
}

async function hmacB64(secret, msg) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(msg));
  let bin = "";
  const bytes = new Uint8Array(sig);
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

async function reqJson(url, init, ms) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms || 9000);
  try {
    const r = await fetch(url, Object.assign({ signal: ctl.signal }, init));
    const j = await r.json().catch(() => null);
    if (!r.ok || !j) throw new Error((j && (j.msg || j.message || j.error)) || "HTTP " + r.status);
    return j;
  } finally { clearTimeout(t); }
}

function niceDex(name) {
  const s = String(name || "").trim();
  if (!s) return "";
  return s.replace(/^pmm-\d+\//i, "")
    .replace(/pancakeswap|pancake/gi, "PancakeSwap")
    .replace(/uniswap/gi, "Uniswap").replace(/aerodrome/gi, "Aerodrome")
    .replace(/quickswap/gi, "QuickSwap").replace(/sushiswap/gi, "SushiSwap")
    .replace(/camelot/gi, "Camelot").replace(/curve/gi, "Curve")
    .replace(/balancer/gi, "Balancer").replace(/dodo/gi, "DODO")
    .replace(/[-_\s]*v(\d)/gi, " V$1").replace(/\s+/g, " ").trim().slice(0, 24);
}

// ---- 1. 币安 Web3 聚合（Binance Web3 Trading API v1）----
function bnHasKey(env) {
  return !!(env && env.BINANCE_WEB3_API_KEY && env.BINANCE_WEB3_SECRET_KEY);
}
async function bnReq(env, pathWithQuery, ms) {
  const ts = new Date().toISOString();
  const fullPath = "/build" + pathWithQuery;
  const sign = await hmacB64(env.BINANCE_WEB3_SECRET_KEY, ts + "GET" + fullPath);
  const headers = {
    "X-OC-APIKEY": env.BINANCE_WEB3_API_KEY,
    "X-OC-TIMESTAMP": ts,
    "X-OC-SIGN": sign,
    accept: "application/json",
    "user-agent": H["user-agent"],
  };
  const rel = pathWithQuery.replace(/^\/api\/v1\/dex\/aggregator\//, "");
  return reqJson(BN_RELAY + rel, { headers }, ms || 8000);
}
function bnExtractDexes(d) {
  const set = new Set();
  const list = (d && (d.dexRouterList || (d.quote && d.quote.dexRouterList))) || [];
  if (Array.isArray(list)) {
    list.forEach((it) => {
      if (!it) return;
      if (it.dexProtocol && it.dexProtocol.dexName) set.add(niceDex(it.dexProtocol.dexName));
      else if (typeof it.dexProtocol === "string") set.add(niceDex(it.dexProtocol));
      if (Array.isArray(it.subRouterList)) {
        it.subRouterList.forEach((sr) => {
          if (sr && Array.isArray(sr.dexProtocol)) sr.dexProtocol.forEach((p) => p && p.dexName && set.add(niceDex(p.dexName)));
        });
      }
    });
  }
  return Array.from(set).filter(Boolean).slice(0, 4);
}
const bnSumOk = (s, P) => s && s.kind === "binance" && Number(s.chainId) === P.N.id &&
  low(s.src) === P.src && low(s.dst) === P.dst && String(s.amt) === P.amt && numOk(s.out);

async function bnQuote(P, env) {
  if (!bnHasKey(env)) throw new Error("NO_KEY");
  const q = "/api/v1/dex/aggregator/quote?binanceChainId=" + P.N.id +
    "&fromTokenAddress=" + P.src + "&toTokenAddress=" + P.dst + "&amount=" + P.amt +
    "&feePercent=" + FEE_PCT + "&feeSource=TO_TOKEN";
  const j = await bnReq(env, q, 7500);
  if (j.code !== 0 && String(j.code) !== "0" && j.success !== true) throw new Error(j.msg || j.message || "Binance code " + j.code);
  const d = Array.isArray(j.data) ? j.data[0] : j.data;
  if (!d) throw new Error("Binance empty data");
  const mode = String(d.executionMode || "SWAP").toUpperCase();
  if (mode !== "SWAP") throw new Error("Binance non-SWAP mode " + mode);
  const out = String(d.toTokenAmount || d.toAmount || d.amountOut || "");
  if (!numOk(out)) throw new Error("Binance bad outAmount");
  const spender = low(d.spender || d.dexContractAddress || d.approveAddress || "");
  if (BLOCKED_ROUTERS.has(spender)) throw new Error("BLOCKED_ROUTER");
  const quoteId = String(d.quoteId || "");
  const dexes = bnExtractDexes(d);
  return {
    via: "binance", name: "币安 Web3 聚合", router: spender, approveTo: spender,
    out, fee: feeOf(out),
    outUsd: Number(d.toTokenUsd || 0),
    gasUsd: Number(d.estimateGasFeeUsd || 0),
    dexes: dexes.length ? dexes : ["币安 Web3 路由"],
    sum: { kind: "binance", quoteId, chainId: P.N.id, src: P.src, dst: P.dst, amt: P.amt, out, spender },
  };
}
async function bnBuild(s, sender, slip, P, env) {
  if (!bnHasKey(env)) throw new Error("币安 Web3 API 未配置");
  const slipPct = (slip / 100).toFixed(2).replace(/\.?0+$/, "");
  let j = null;
  if (s.quoteId) {
    const q1 = "/api/v1/dex/aggregator/swap?binanceChainId=" + P.N.id +
      "&quoteId=" + encodeURIComponent(s.quoteId) +
      "&fromTokenAddress=" + P.src + "&toTokenAddress=" + P.dst + "&amount=" + P.amt +
      "&userWalletAddress=" + sender + "&slippagePercent=" + slipPct +
      "&feePercent=" + FEE_PCT + "&toTokenReferrerWalletAddress=" + FEE_TO;
    j = await bnReq(env, q1, 9500).catch(() => null);
    if (j && j.code !== 0 && String(j.code) !== "0" && j.success !== true) j = null;
  }
  if (!j) {
    const q2 = "/api/v1/dex/aggregator/quote-and-swap?binanceChainId=" + P.N.id +
      "&fromTokenAddress=" + P.src + "&toTokenAddress=" + P.dst + "&amount=" + P.amt +
      "&userWalletAddress=" + sender + "&slippagePercent=" + slipPct +
      "&feePercent=" + FEE_PCT + "&toTokenReferrerWalletAddress=" + FEE_TO;
    j = await bnReq(env, q2, 9500);
  }
  if (!j || (j.code !== 0 && String(j.code) !== "0" && j.success !== true)) throw new Error((j && (j.msg || j.message)) || "币安构建失败");
  const d = Array.isArray(j.data) ? j.data[0] : j.data;
  const tx = (d && (d.tx || d.swapTransaction)) || d || {};
  const to = low(tx.to);
  const data = low(tx.data);
  const value = toDecStr(tx.value || "0");
  const approveTo = low((d && (d.spender || d.dexContractAddress)) || s.spender || to);
  const out = String((d && (d.toTokenAmount || (d.quote && d.quote.toTokenAmount) || (d.routerResult && d.routerResult.toTokenAmount))) || s.out || "");
  return { to, approveTo, data, value, out, dynamicRouter: true };
}

// ---- 2. OKX Web3 聚合（OnchainOS DEX API v6）----
function okxHasKey(env) {
  return !!(env && env.OKX_API_KEY && env.OKX_SECRET_KEY && env.OKX_PASSPHRASE);
}
async function okxReq(env, pathWithQuery, ms) {
  const ts = new Date().toISOString();
  const sign = await hmacB64(env.OKX_SECRET_KEY, ts + "GET" + pathWithQuery);
  const headers = {
    "OK-ACCESS-KEY": env.OKX_API_KEY,
    "OK-ACCESS-SIGN": sign,
    "OK-ACCESS-TIMESTAMP": ts,
    "OK-ACCESS-PASSPHRASE": env.OKX_PASSPHRASE,
    accept: "application/json",
    "user-agent": H["user-agent"],
  };
  if (env.OKX_PROJECT_ID) headers["OK-ACCESS-PROJECT"] = env.OKX_PROJECT_ID;
  return reqJson(OKX_HOST + pathWithQuery, { headers }, ms || 8000);
}
function okxExtractDexes(d) {
  const set = new Set();
  const list = (d && d.dexRouterList) || [];
  if (Array.isArray(list)) {
    list.forEach((it) => {
      if (!it) return;
      if (typeof it.dexProtocol === "string") set.add(niceDex(it.dexProtocol));
      else if (it.dexProtocol && it.dexProtocol.dexName) set.add(niceDex(it.dexProtocol.dexName));
      if (Array.isArray(it.subRouterList)) {
        it.subRouterList.forEach((sr) => {
          if (sr && Array.isArray(sr.dexProtocol)) {
            sr.dexProtocol.forEach((p) => p && p.dexName && set.add(niceDex(p.dexName)));
          }
        });
      }
    });
  }
  return Array.from(set).filter(Boolean).slice(0, 4);
}
const okxSumOk = (s, P) => s && s.kind === "okx" && Number(s.chainId) === P.N.id &&
  low(s.src) === P.src && low(s.dst) === P.dst && String(s.amt) === P.amt && numOk(s.out);

async function okxQuote(P, env) {
  if (!okxHasKey(env)) throw new Error("NO_KEY");
  const q = "/api/v6/dex/aggregator/quote?chainIndex=" + P.N.id +
    "&fromTokenAddress=" + P.src + "&toTokenAddress=" + P.dst + "&amount=" + P.amt +
    "&feePercent=" + FEE_PCT + "&toTokenReferrerWalletAddress=" + FEE_TO;
  const j = await okxReq(env, q, 7500);
  if (String(j.code) !== "0") throw new Error(j.msg || "OKX code " + j.code);
  const d = Array.isArray(j.data) ? j.data[0] : j.data;
  const rr = (d && d.routerResult) || d;
  if (!rr || !numOk(rr.toTokenAmount)) throw new Error("OKX bad toTokenAmount");
  const out = String(rr.toTokenAmount);
  const router = low((d && d.dexContractAddress) || rr.routerAddress || "");
  if (BLOCKED_ROUTERS.has(router)) throw new Error("BLOCKED_ROUTER");
  const dexes = okxExtractDexes(rr);
  const px = Number(rr.toToken && rr.toToken.tokenUnitPrice) || 0;
  const outUsd = px > 0 ? (Number(out) / Math.pow(10, P.dd)) * px : 0;
  return {
    via: "okx", name: "OKX Web3 聚合", router, approveTo: router,
    out, fee: feeOf(out),
    outUsd,
    gasUsd: Number(rr.estimateGasFeeUsd || 0),
    dexes: dexes.length ? dexes : ["OKX 400+ DEX"],
    sum: { kind: "okx", chainId: P.N.id, src: P.src, dst: P.dst, amt: P.amt, out },
  };
}
async function okxBuild(s, sender, slip, P, env) {
  if (!okxHasKey(env)) throw new Error("OKX Web3 API 未配置");
  const slipPct = (slip / 100).toFixed(2).replace(/\.?0+$/, "");
  const swapQ = "/api/v6/dex/aggregator/swap?chainIndex=" + P.N.id +
    "&fromTokenAddress=" + P.src + "&toTokenAddress=" + P.dst + "&amount=" + P.amt +
    "&userWalletAddress=" + sender + "&slippagePercent=" + slipPct +
    "&feePercent=" + FEE_PCT + "&toTokenReferrerWalletAddress=" + FEE_TO;
  const reqs = [okxReq(env, swapQ, 9500)];
  if (P.src !== NATIVE) {
    const apQ = "/api/v6/dex/aggregator/approve-transaction?chainIndex=" + P.N.id +
      "&tokenContractAddress=" + P.src + "&approveAmount=" + P.amt;
    reqs.push(okxReq(env, apQ, 6500).catch(() => null));
  }
  const [js, ja] = await Promise.all(reqs);
  if (!js || String(js.code) !== "0") throw new Error((js && js.msg) || "OKX 构建失败");
  const d = Array.isArray(js.data) ? js.data[0] : js.data;
  const tx = (d && d.tx) || {};
  const rr = (d && d.routerResult) || {};
  const to = low(tx.to);
  const data = low(tx.data);
  const value = toDecStr(tx.value || "0");
  const apData = ja && String(ja.code) === "0" ? (Array.isArray(ja.data) ? ja.data[0] : ja.data) : null;
  const approveTo = low((apData && apData.dexContractAddress) || (d && d.dexContractAddress) || to);
  const out = String(rr.toTokenAmount || s.out || "");
  return { to, approveTo, data, value, out, dynamicRouter: true };
}

// ---- 3. OpenOcean v4（免 Key）----
const ooSumOk = (s, P) => s && s.kind === "openocean" && Number(s.chainId) === P.N.id &&
  low(s.src) === P.src && low(s.dst) === P.dst && String(s.amt) === P.amt && numOk(s.out);

async function ooQuote(P) {
  const q = "inTokenAddress=" + P.src + "&outTokenAddress=" + P.dst + "&amountDecimals=" + P.amt +
    "&gasPriceDecimals=" + P.N.ooGp + "&slippage=1&referrer=" + FEE_TO + "&referrerFee=" + FEE_PCT;
  const j = await reqJson(OOAPI + P.N.oo + "/quote?" + q, { headers: H }, 7500);
  const d = j && j.data;
  if (Number(j.code) !== 200 || !d || !numOk(d.outAmount)) throw new Error("OpenOcean 报价无效");
  const dexSet = new Set();
  if (Array.isArray(d.dexes)) {
    d.dexes.slice(0, 4).forEach((x) => { if (x && x.dexCode) dexSet.add(niceDex(x.dexCode)); });
  }
  const out = String(d.outAmount);
  return {
    via: "openocean", name: "OpenOcean 聚合", router: "0x6352a56caadc4f1e25cd6c75970fa768a3304e64",
    approveTo: "0x6352a56caadc4f1e25cd6c75970fa768a3304e64",
    out, fee: feeOf(out),
    outUsd: Number(d.outToken && d.outToken.usd ? (Number(out) / Math.pow(10, P.dd)) * Number(d.outToken.usd) : 0),
    gasUsd: 0,
    dexes: dexSet.size ? Array.from(dexSet).slice(0, 4) : ["OpenOcean 路由"],
    sum: { kind: "openocean", chainId: P.N.id, src: P.src, dst: P.dst, amt: P.amt, out },
  };
}
async function ooBuild(s, sender, slip, P) {
  const slipPct = Math.max(0.1, Math.min(49, slip / 100)).toFixed(2).replace(/\.?0+$/, "");
  const q = "inTokenAddress=" + P.src + "&outTokenAddress=" + P.dst + "&amountDecimals=" + P.amt +
    "&gasPriceDecimals=" + P.N.ooGp + "&slippage=" + slipPct +
    "&account=" + sender + "&referrer=" + FEE_TO + "&referrerFee=" + FEE_PCT;
  const j = await reqJson(OOAPI + P.N.oo + "/swap?" + q, { headers: H }, 10000);
  const d = j && j.data;
  if (Number(j.code) !== 200 || !d) throw new Error((j && j.error) || "OpenOcean 构建失败");
  const to = low(d.to);
  return { to, approveTo: to, data: low(d.data), value: toDecStr(d.value || "0"), out: String(d.outAmount || s.out || ""), wantSet: OO_ROUTERS };
}

// ---- 4. KyberSwap ----
const kFeeOk = (s) => {
  const f = (s && s.extraFee) || {};
  return String(f.feeAmount) === String(FEE_BPS) && f.chargeFeeBy === "currency_out" && f.isInBps === true && low(f.feeReceiver) === FEE_TO;
};
const kSumOk = (s, P) => s && low(s.tokenIn) === P.src && low(s.tokenOut) === P.dst && String(s.amountIn) === P.amt && numOk(s.amountOut) && kFeeOk(s);

async function kQuote(P) {
  const q = "tokenIn=" + P.src + "&tokenOut=" + P.dst + "&amountIn=" + P.amt +
    "&feeAmount=" + FEE_BPS + "&chargeFeeBy=currency_out&isInBps=true&feeReceiver=" + FEE_TO;
  const j = await reqJson(KBASE + P.N.k + "/api/v1/routes?" + q, { headers: H }, 8000);
  const d = j.data || {}, s = d.routeSummary;
  if (j.code !== 0 || low(d.routerAddress) !== KYBER || !kSumOk(s, P)) throw new Error("Kyber 报价校验未通过");
  const dexSet = new Set();
  if (Array.isArray(s.route)) {
    s.route.forEach((branch) => {
      if (Array.isArray(branch)) branch.forEach((step) => { if (step && step.exchange) dexSet.add(niceDex(step.exchange)); });
    });
  }
  const rawOut = BigInt(s.amountOut);
  const out = String(rawOut > 2n ? rawOut - 2n : rawOut);
  return {
    via: "kyber", name: "KyberSwap 聚合", router: KYBER, approveTo: KYBER,
    out, fee: feeOf(out),
    outUsd: Number(s.amountOutUsd) || 0,
    gasUsd: Number(s.gasUsd) || 0,
    dexes: Array.from(dexSet).filter(Boolean).slice(0, 4),
    sum: s,
  };
}
async function kBuild(s, sender, slip, P) {
  const j = await reqJson(KBASE + P.N.k + "/api/v1/route/build", {
    method: "POST",
    headers: Object.assign({ "content-type": "application/json" }, H),
    body: JSON.stringify({ routeSummary: s, sender, recipient: sender, slippageTolerance: slip, source: "ailgns" }),
  }, 11000);
  const d = j.data || {};
  if (j.code !== 0) throw new Error(j.message || "Kyber 构建失败");
  const to = low(d.routerAddress);
  return { to, approveTo: to, data: low(d.data), value: toDecStr(d.transactionValue || "0"), out: String(d.amountOut || s.amountOut || ""), want: KYBER };
}

// ---- 5. ParaSwap v6.2 ----
const pNet = (p) => String(p.destAmountAfterFee || "");
const pSumOk = (p, P) => p && low(p.srcToken) === P.src && low(p.destToken) === P.dst &&
  Number(p.network) === P.N.id && String(p.srcAmount) === P.amt &&
  numOk(p.destAmount) && numOk(p.destAmountAfterFee) &&
  Math.abs(Number(p.partnerFee || 0) - FEE_BPS / 100) < 0.001 &&
  low(p.contractAddress) === PARA;

async function pQuote(P) {
  const q = "srcToken=" + P.src + "&destToken=" + P.dst + "&amount=" + P.amt +
    "&srcDecimals=" + P.sd + "&destDecimals=" + P.dd + "&side=SELL&network=" + P.N.id +
    "&version=6.2&partner=ailgns&partnerAddress=" + FEE_TO + "&partnerFeeBps=" + FEE_BPS;
  const j = await reqJson(PAPI + "/prices?" + q, { headers: H }, 8000);
  const p = j.priceRoute;
  if (!pSumOk(p, P)) throw new Error("ParaSwap 报价校验未通过");
  const dexSet = new Set();
  if (Array.isArray(p.bestRoute)) {
    p.bestRoute.forEach((br) => {
      if (br && Array.isArray(br.swaps)) br.swaps.forEach((sw) => {
        if (sw && Array.isArray(sw.swapExchanges)) sw.swapExchanges.forEach((ex) => {
          if (ex && ex.exchange) dexSet.add(niceDex(ex.exchange));
        });
      });
    });
  }
  const out = pNet(p);
  return {
    via: "para", name: "ParaSwap 聚合", router: PARA, approveTo: PARA,
    out, fee: String(BigInt(p.destAmount) - BigInt(out)),
    outUsd: Number(p.destUSD) || 0,
    gasUsd: Number(p.gasCostUSD) || 0,
    dexes: Array.from(dexSet).filter(Boolean).slice(0, 4),
    sum: p,
  };
}
async function pBuild(p, sender, slip, P) {
  const j = await reqJson(PAPI + "/transactions/" + P.N.id + "?ignoreChecks=true", {
    method: "POST",
    headers: Object.assign({ "content-type": "application/json" }, H),
    body: JSON.stringify({
      srcToken: P.src, destToken: P.dst, srcAmount: String(p.srcAmount),
      slippage: slip, priceRoute: p, userAddress: sender, receiver: sender,
      srcDecimals: P.sd, destDecimals: P.dd,
      partner: "ailgns", partnerAddress: FEE_TO, partnerFeeBps: FEE_BPS, isDirectFeeTransfer: true,
    }),
  }, 11000);
  const to = low(j.to);
  return { to, approveTo: to, data: low(j.data), value: toDecStr(j.value || "0"), out: pNet(p), want: PARA };
}

// ---- 主流币实时参考价（DeFiLlama Coins，边缘缓存 45 秒）----
async function getPrices(ctx, chainKey) {
  const N = CHAINS[chainKey];
  if (!N) return json({ error: "不支持该网络" }, 400);
  const cache = caches.default;
  const ck = new Request("https://ailgns.dev/api/agg?prices=1&v=2&chain=" + chainKey);
  try { const hit = await cache.match(ck); if (hit) return hit; } catch (e) { /* ignore */ }
  const keys = Object.keys(N.priceKeys);
  const ids = keys.map((k) => N.priceKeys[k]).join(",");
  let items = {}, ok = false;
  try {
    const j = await reqJson("https://coins.llama.fi/prices/current/" + ids, { headers: { "user-agent": "Mozilla/5.0" } }, 7000);
    const coins = (j && j.coins) || {};
    keys.forEach((k) => {
      const c = coins[N.priceKeys[k]];
      if (c && c.price > 0) items[k] = { px: c.price };
    });
    ok = Object.keys(items).length > 0;
  } catch (e) { /* ignore */ }
  const res = Response.json({ ok, chain: chainKey, items, at: Date.now() }, { headers: { "cache-control": "public, max-age=" + (ok ? 45 : 10) } });
  try { ctx.waitUntil(cache.put(ck, res.clone())); } catch (e) { /* ignore */ }
  return res;
}

const GT_NETS = { base: "base", bsc: "bsc", ethereum: "eth", arbitrum: "arbitrum", polygon: "polygon_pos" };
const DS_CHAINS = { base: "base", bsc: "bsc", ethereum: "ethereum", arbitrum: "arbitrum", polygon: "polygon" };
function safeImgUrl(u) {
  const s = String(u || "").trim();
  return /^https:\/\/[^\s"'<>]{8,400}$/i.test(s) && !/missing\.png$/i.test(s) ? s : "";
}
async function getTokenLogo(ctx, chainKey, addrRaw) {
  const chain = low(chainKey), addr = low(addrRaw);
  if (!isAddr(addr) || !(chain === "anubis" || GT_NETS[chain])) return json({ ok: false, logo: "" }, 400);
  const cache = caches.default;
  const ck = new Request("https://ailgns.dev/__agg_logo_v1/" + chain + "/" + addr);
  const hit = await cache.match(ck);
  if (hit) return hit;
  let logo = "";
  if (chain === "anubis") {
    try {
      const j = await reqJson("https://browser.anubispace.org/api/v2/tokens/" + addr, { headers: { "user-agent": H["user-agent"] } }, 6000);
      logo = safeImgUrl(j && j.icon_url);
    } catch (e) {}
  } else {
    const gt = GT_NETS[chain], ds = DS_CHAINS[chain];
    const [rDs, rGt] = await Promise.allSettled([
      reqJson("https://api.dexscreener.com/latest/dex/tokens/" + addr, { headers: { "user-agent": H["user-agent"] } }, 5500),
      reqJson("https://api.geckoterminal.com/api/v2/networks/" + gt + "/tokens/" + addr, { headers: { "user-agent": H["user-agent"], accept: "application/json" } }, 5500),
    ]);
    if (rDs.status === "fulfilled" && rDs.value && Array.isArray(rDs.value.pairs)) {
      const pair = rDs.value.pairs.find((p) => p && low(p.chainId) === ds && p.info && p.info.imageUrl) || rDs.value.pairs.find((p) => p && p.info && p.info.imageUrl);
      if (pair) logo = safeImgUrl(pair.info.imageUrl);
    }
    if (!logo && rGt.status === "fulfilled" && rGt.value && rGt.value.data && rGt.value.data.attributes) {
      logo = safeImgUrl(rGt.value.data.attributes.image_url);
    }
  }
  const res = Response.json({ ok: !!logo, chain, addr, logo }, { headers: { "cache-control": "public, max-age=" + (logo ? 86400 : 600) } });
  try { ctx.waitUntil(cache.put(ck, res.clone())); } catch (e) {}
  return res;
}

function parseParams(o) {
  const chain = low(o.chain);
  const N = CHAINS[chain];
  if (!N) return { err: "暂不支持该网络（支持 Base / BSC / 以太坊 / Arbitrum / Polygon）" };
  const src = low(o.src), dst = low(o.dst), amt = String(o.amt || "");
  const sd = Number(o.sd), dd = Number(o.dd);
  if (!isAddr(src) || !isAddr(dst) || src === dst) return { err: "币种合约地址不对" };
  if (BLOCKED[src] || BLOCKED[dst]) return { err: (BLOCKED[src] || BLOCKED[dst]) + " 请使用本站「OTC 闪兑」或 OTC 盘口交易（0 滑点免 DEX 卖税）" };
  if (!numOk(amt)) return { err: "兑换数量格式不对" };
  if (!Number.isInteger(sd) || sd < 0 || sd > 36 || !Number.isInteger(dd) || dd < 0 || dd > 36) return { err: "代币精度不对" };
  return { N, chain, src, dst, amt, sd, dd };
}

export async function onRequestGet(ctx) {
  const sp = new URL(ctx.request.url).searchParams;
  if (sp.get("prices") !== null) return getPrices(ctx, low(sp.get("chain") || "base"));
  if (sp.get("logo") !== null) return getTokenLogo(ctx, sp.get("chain"), sp.get("addr"));
  const P = parseParams({
    chain: sp.get("chain"), src: sp.get("src"), dst: sp.get("dst"),
    amt: sp.get("amt"), sd: sp.get("sd"), dd: sp.get("dd"),
  });
  if (P.err) return json({ error: P.err }, 400);

  const env = ctx.env || {};
  // 5 路并行询价：币安 Web3 + OKX Web3 + OpenOcean + KyberSwap + ParaSwap，自动选到手最高！
  const jobs = [
    ["binance", bnQuote(P, env)],
    ["okx", okxQuote(P, env)],
    ["openocean", ooQuote(P)],
    ["kyber", kQuote(P)],
    ["para", pQuote(P)],
  ];
  const results = await Promise.allSettled(jobs.map((x) => x[1]));
  const okList = [], channels = {}, errs = [];
  results.forEach((r, i) => {
    const k = jobs[i][0];
    if (r.status === "fulfilled") {
      okList.push(r.value);
      channels[k] = "ok";
    } else {
      const m = short(r.reason);
      channels[k] = m === "NO_KEY" ? "off" : "err:" + m;
      if (m !== "NO_KEY") errs.push(k + ":" + m);
    }
  });
  if (!okList.length) {
    return json({ error: "当前币种或数量暂未匹配到可用聚合路线（" + errs.slice(0, 3).join(" / ") + "）", channels }, 502);
  }
  okList.sort((a, b) => (BigInt(b.out) > BigInt(a.out) ? 1 : BigInt(b.out) < BigInt(a.out) ? -1 : 0));
  const best = okList[0];
  const quotes = okList.map((q) => ({
    via: q.via, name: q.name, router: q.router, approveTo: q.approveTo || q.router,
    out: q.out, fee: q.fee, outUsd: q.outUsd, gasUsd: q.gasUsd, dexes: q.dexes,
  }));
  return json({ ok: true, chain: P.chain, feeBps: FEE_BPS, best, quotes, channels });
}

// ---- 链上回执验真入账（供 #/partner 每日全功能营收与付费人数看板使用，只认链上成功交易与真实转给 FEE_TO 的金额）----
const isTxHash = (s) => /^0x[0-9a-f]{64}$/.test(low(s));
const bjDay = (ms) => new Date((ms || Date.now()) + 8 * 3600e3).toISOString().slice(0, 10);
const r4 = (x) => Math.round((Number(x) || 0) * 1e4) / 1e4;
const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100;

async function chainRpc(chain, method, params) {
  const list = REV_RPCS[chain] || [];
  let err;
  for (const url of list) {
    try {
      const j = await reqJson(url, {
        method: "POST",
        headers: { "content-type": "application/json", "user-agent": H["user-agent"] },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      }, 7000);
      if (j.error) throw new Error(j.error.message || "rpc error");
      return j.result;
    } catch (e) { err = e; }
  }
  throw err || new Error("rpc unavailable");
}

function addPayer(list, addr) {
  if (!Array.isArray(list)) return [addr];
  if (addr && list.indexOf(addr) < 0 && list.length < 2000) list.push(addr);
  return list;
}

async function llamaPx(key) {
  try {
    const j = await reqJson("https://coins.llama.fi/prices/current/" + encodeURIComponent(key), { headers: { "user-agent": H["user-agent"] } }, 6000);
    const c = j && j.coins && j.coins[key];
    return c && c.price > 0 ? Number(c.price) : 0;
  } catch (e) { return 0; }
}

async function tokenMeta(chain, addr) {
  const st = (REV_STABLES[chain] && REV_STABLES[chain][addr]) || (chain === "anubis" && REV_ANUBIS_TOKS[addr]);
  if (st) return { sym: st[0], dec: st[1], stable: !!(REV_STABLES[chain] && REV_STABLES[chain][addr]) };
  let dec = 18, sym = addr.slice(0, 8);
  try {
    const dHex = await chainRpc(chain, "eth_call", [{ to: addr, data: "0x313ce567" }, "latest"]);
    const d = parseInt(dHex || "0x12", 16);
    if (d >= 0 && d <= 36) dec = d;
  } catch (e) {}
  try {
    const sHex = await chainRpc(chain, "eth_call", [{ to: addr, data: "0x95d89b41" }, "latest"]);
    if (sHex && sHex.length >= 130) {
      const len = parseInt(sHex.slice(66, 130), 16);
      const raw = sHex.slice(130, 130 + Math.min(len, 24) * 2);
      const txt = raw.replace(/(..)/g, (m) => String.fromCharCode(parseInt(m, 16))).replace(/[^\x20-\x7e]/g, "").trim();
      if (txt) sym = txt.slice(0, 16);
    }
  } catch (e) {}
  return { sym, dec, stable: false };
}

async function recordRev(ctx, b) {
  const kv = ctx.env && ctx.env.TEAM_KV;
  if (!kv) return json({ ok: false, error: "no kv" }, 503);
  const type = String((b && b.type) || "agg");
  const tx = low(b && b.tx);
  if (!isTxHash(tx)) return json({ ok: false, error: "bad tx" }, 400);

  if (type === "agg") {
    const chain = low(b.chain);
    if (!REV_RPCS[chain]) return json({ ok: false, error: "bad chain" }, 400);
    const dedupKey = "rev:agg:tx:" + chain + ":" + tx;
    if (await kv.get(dedupKey)) return json({ ok: true, already: true });
    const rc = await chainRpc(chain, "eth_getTransactionReceipt", [tx]).catch(() => null);
    if (!rc || rc.status !== "0x1") return json({ ok: false, error: "tx not confirmed" }, 400);
    const to = low(rc.to), payer = low(rc.from);
    const staticAllowed = chain === "anubis" ? [ANUBIS_UR] : [KYBER, PARA, ...OO_ROUTERS];
    const reqVia = low(b.via || "");
    const dynAllowed = chain !== "anubis" && (reqVia === "binance" || reqVia === "okx");
    if ((staticAllowed.indexOf(to) < 0 && !dynAllowed) || !isAddr(payer)) return json({ ok: false, error: "not agg router" }, 400);
    if (payer === FEE_TO) { await kv.put(dedupKey, "own", { expirationTtl: 90 * 86400 }); return json({ ok: true, skipped: "self" }); }

    const blk = await chainRpc(chain, "eth_getBlockByNumber", [rc.blockNumber, false]).catch(() => null);
    const tsMs = blk && blk.timestamp ? parseInt(blk.timestamp, 16) * 1000 : Date.now();
    const day = bjDay(tsMs);

    const feePad = "0x" + FEE_TO.slice(2).padStart(64, "0");
    let feeTok = "", feeRaw = 0n;
    for (const lg of rc.logs || []) {
      if (lg && Array.isArray(lg.topics) && lg.topics.length === 3 && low(lg.topics[0]) === TRANSFER_TOPIC && low(lg.topics[2]) === feePad) {
        const v = BigInt(lg.data || "0x0");
        if (v > feeRaw) { feeRaw = v; feeTok = low(lg.address); }
      }
    }
    let sym = "", amt = 0, usd = 0, native = false;
    if (feeTok && feeRaw > 0n) {
      const m = await tokenMeta(chain, feeTok);
      sym = m.sym;
      amt = Number(feeRaw) / Math.pow(10, m.dec);
      if (m.stable) usd = amt;
      else if (chain !== "anubis") usd = amt * (await llamaPx(chain + ":" + feeTok));
    } else if (chain !== "anubis" && staticAllowed.indexOf(to) >= 0 && NATIVE_WRAP[chain] && numOk(b.outAmt)) {
      const nw = NATIVE_WRAP[chain];
      sym = nw[0];
      native = true;
      const estFee = Number(BigInt(b.outAmt) * BigInt(FEE_BPS) / BigInt(10000 - FEE_BPS)) / 1e18;
      if (estFee > 0 && estFee < 500) {
        amt = estFee;
        usd = amt * (await llamaPx(nw[1]));
      }
    }
    if (!(amt > 0)) return json({ ok: false, error: "no fee found" }, 400);

    const txObj = await chainRpc(chain, "eth_getTransactionByHash", [tx]).catch(() => null);
    const legs = await decodeLegsFromReceipt(chain, rc, txObj, kv, {}, {
      kind: b.kind, feeUsd: usd, feeBps: FEE_BPS, volUsd: b.volUsd,
      inSym: b.inSym, inAddr: b.inAddr, inAmt: b.inAmt,
      outSym: b.outSym, outAddr: b.outAddr, outAmt: b.outAmtNum,
      assetCn: b.assetCn,
    }).catch(() => null);

    const kind = (legs && legs.kind) || (chain === "anubis" && b.kind === "stocks" ? "stocks" : "coins");
    const subKey = kind + "_" + chain;
    const dKey = "rev:agg:d:" + day;
    const d = (await kv.get(dKey, "json")) || { all: { n: 0, usd: 0, payers: [], tok: {} }, by: {}, byCoin: {}, txs: [] };
    const bump = (box) => {
      box.n = (box.n || 0) + 1;
      box.usd = r4((box.usd || 0) + usd);
      box.payers = addPayer(box.payers || [], payer);
      box.tok = box.tok || {};
      box.tok[sym] = r4((box.tok[sym] || 0) + amt);
    };
    bump(d.all);
    d.by[subKey] = d.by[subKey] || { n: 0, usd: 0, payers: [], tok: {} };
    bump(d.by[subKey]);
    const viaOut = to === PARA ? "para" : to === KYBER ? "kyber" : OO_ROUTERS.has(to) ? "openocean" : (reqVia === "binance" || reqVia === "okx") ? reqVia : "anubis";
    const assetSym = (legs && legs.assetSym) || String(b.assetSym || "").slice(0, 18) || sym;
    const assetCn = (legs && legs.assetCn) || String(b.assetCn || "").slice(0, 24);
    const assetAddr = (legs && legs.assetAddr) || low(b.assetAddr || "");
    const assetCat = (legs && legs.assetCat) || (kind === "stocks" ? "stock" : "custom");
    const side = (legs && legs.side) || (b.side === "buy" || b.side === "sell" ? b.side : "swap");
    const volUsd = (legs && legs.volUsd > 0) ? legs.volUsd : (Number(b.volUsd) > 0 ? r2(b.volUsd) : (usd > 0 ? r2(usd / 0.003) : 0));
    const inSym = (legs && legs.inSym) || String(b.inSym || "").slice(0, 18);
    const inAmt = (legs && legs.inAmt) || Number(b.inAmt) || 0;
    const outSym = (legs && legs.outSym) || String(b.outSym || "").slice(0, 18);
    const outAmtNum = (legs && legs.outAmt) || Number(b.outAmtNum) || 0;

    d.byCoin = d.byCoin || {};
    const coinKey = chain + ":" + assetSym;
    const cb = d.byCoin[coinKey] || (d.byCoin[coinKey] = { chain, kind, sym: assetSym, cn: assetCn, cat: assetCat, addr: assetAddr, n: 0, buyN: 0, sellN: 0, volUsd: 0, feeUsd: 0, payers: [] });
    cb.n++;
    if (side === "buy") cb.buyN = (cb.buyN || 0) + 1;
    else if (side === "sell") cb.sellN = (cb.sellN || 0) + 1;
    cb.volUsd = r2((cb.volUsd || 0) + volUsd);
    cb.feeUsd = r4((cb.feeUsd || 0) + usd);
    cb.payers = addPayer(cb.payers || [], payer);

    const txRec = {
      t: tsMs, day, chain, kind, via: viaOut, payer,
      side, inSym, inAmt, outSym, outAmt: outAmtNum,
      assetSym, assetCn, assetAddr, assetCat, volUsd,
      sym, amt: r4(amt), usd: r4(usd), native: native ? 1 : 0, tx,
    };
    d.txs = (d.txs || []).concat([txRec]).slice(-200);
    await Promise.all([
      kv.put(dKey, JSON.stringify(d), { expirationTtl: 100 * 86400 }),
      kv.put(dedupKey, JSON.stringify({ day, kind, chain, payer, assetSym, side, volUsd, sym, amt: r4(amt), usd: r4(usd) }), { expirationTtl: 100 * 86400 }),
      kv.put("swap:tx:" + chain + ":" + tx, JSON.stringify(txRec), { expirationTtl: 100 * 86400 }),
    ]);
    return json({ ok: true, day, kind, chain, assetSym, side, volUsd, sym, amt: r4(amt), usd: r4(usd) });
  }

  if (type === "otcswap") {
    const dedupKey = "rev:otcswap:tx:" + tx;
    if (await kv.get(dedupKey)) return json({ ok: true, already: true });
    const rc = await chainRpc("anubis", "eth_getTransactionReceipt", [tx]).catch(() => null);
    if (!rc || rc.status !== "0x1" || low(rc.to) !== FL_ROUTER) return json({ ok: false, error: "not otc swap" }, 400);
    const blk = await chainRpc("anubis", "eth_getBlockByNumber", [rc.blockNumber, false]).catch(() => null);
    const tsMs = blk && blk.timestamp ? parseInt(blk.timestamp, 16) * 1000 : Date.now();
    const pxAll = (await kv.get("ptn:px", "json").catch(() => null)) || {};
    const day = bjDay(tsMs);
    const dayKeys = Object.keys(pxAll).sort();
    const px = pxAll[day] || pxAll[dayKeys[dayKeys.length - 1]] || {};
    const txObj = await chainRpc("anubis", "eth_getTransactionByHash", [tx]).catch(() => null);
    const rec = await decodeOtcSwapFromReceipt(tx, rc, txObj, tsMs, px, kv, {});
    if (!rec) return json({ ok: false, error: "skip" }, 400);
    if (b.dir) rec.otcDir = String(b.dir).slice(0, 16);
    const dKey = "rev:otcswap:d:" + day;
    const d = (await kv.get(dKey, "json")) || { n: 0, volUsd: 0, feeUsd: 0, payers: [], txs: [] };
    d.n = (d.n || 0) + 1;
    d.volUsd = r2((d.volUsd || 0) + (rec.volUsd || 0));
    d.feeUsd = r4((d.feeUsd || 0) + (rec.usd || 0));
    d.payers = addPayer(d.payers || [], rec.payer);
    d.txs = (d.txs || []).concat([rec]).slice(-200);
    await Promise.all([
      kv.put(dKey, JSON.stringify(d), { expirationTtl: 100 * 86400 }),
      kv.put(dedupKey, "1", { expirationTtl: 100 * 86400 }),
      kv.put("swap:tx:anubis:" + tx, JSON.stringify(rec), { expirationTtl: 100 * 86400 }),
    ]);
    return json({ ok: true, day, assetSym: rec.assetSym, side: rec.side, volUsd: rec.volUsd, feeUsd: rec.usd });
  }

  if (type === "gale" || type === "card") {
    const dedupKey = "rev:" + type + ":tx:" + tx;
    if (await kv.get(dedupKey)) return json({ ok: true, already: true });
    const rc = await chainRpc("anubis", "eth_getTransactionReceipt", [tx]).catch(() => null);
    if (!rc || rc.status !== "0x1") return json({ ok: false, error: "tx not confirmed" }, 400);
    const payer = low(rc.from);
    if (!isAddr(payer) || payer === FEE_TO) return json({ ok: false, error: "bad payer" }, 400);
    const feePad = "0x" + FEE_TO.slice(2).padStart(64, "0");
    const payerPad = "0x" + payer.slice(2).padStart(64, "0");
    let tokAddr = "", rawAmt = 0n;
    for (const lg of rc.logs || []) {
      const la = low(lg && lg.address);
      if (REV_ANUBIS_TOKS[la] && Array.isArray(lg.topics) && lg.topics.length === 3 && low(lg.topics[0]) === TRANSFER_TOPIC && low(lg.topics[1]) === payerPad && low(lg.topics[2]) === feePad) {
        const v = BigInt(lg.data || "0x0");
        if (v > rawAmt) { rawAmt = v; tokAddr = la; }
      }
    }
    if (!tokAddr || !(rawAmt > 0n)) return json({ ok: false, error: "no transfer to payee" }, 400);
    const [sym, dec] = REV_ANUBIS_TOKS[tokAddr];
    if (type === "gale" && sym !== "DAI" && sym !== "USDT") return json({ ok: false, error: "bad gale token" }, 400);
    if (type === "card") {
      const txObj = await chainRpc("anubis", "eth_getTransactionByHash", [tx]).catch(() => null);
      if (!txObj || String(txObj.input || "").length < 168) return json({ ok: false, error: "not card payment" }, 400);
    }
    const blk = await chainRpc("anubis", "eth_getBlockByNumber", [rc.blockNumber, false]).catch(() => null);
    const tsMs = blk && blk.timestamp ? parseInt(blk.timestamp, 16) * 1000 : Date.now();
    const day = bjDay(tsMs);
    const amt = Number(rawAmt) / Math.pow(10, dec);
    const game = b.game === "gd" ? "gd" : "mj";
    const cards = Math.max(1, Math.min(100, Math.round(Number(b.cards) || 1)));
    const dKey = "rev:" + type + ":d:" + day;
    const d = (await kv.get(dKey, "json")) || { n: 0, dai: 0, usdt: 0, ail: 0, lgns: 0, cards: 0, payers: [], by: {} };
    d.n = (d.n || 0) + 1;
    d.payers = addPayer(d.payers || [], payer);
    if (sym === "DAI") d.dai = r4((d.dai || 0) + amt);
    else if (sym === "USDT" || sym === "LZ-USDT") d.usdt = r4((d.usdt || 0) + amt);
    else if (sym === "AiLGNS") d.ail = r4((d.ail || 0) + amt);
    else if (sym === "LGNS") d.lgns = r2((d.lgns || 0) + amt);
    if (type === "card") {
      d.cards = (d.cards || 0) + cards;
      const g = d.by[game] || (d.by[game] = { n: 0, cards: 0, payers: [] });
      g.n++; g.cards += cards; g.payers = addPayer(g.payers, payer);
    }
    await Promise.all([
      kv.put(dKey, JSON.stringify(d), { expirationTtl: 100 * 86400 }),
      kv.put(dedupKey, JSON.stringify({ day, payer, sym, amt: r4(amt), game: type === "card" ? game : undefined, cards: type === "card" ? cards : undefined }), { expirationTtl: 100 * 86400 }),
    ]);
    return json({ ok: true, type, day, sym, amt: r4(amt) });
  }
  return json({ ok: false, error: "bad type" }, 400);
}

const VALID_VIAS = { binance: 1, okx: 1, openocean: 1, kyber: 1, para: 1 };

export async function onRequestPost(ctx) {
  let b;
  try { b = await ctx.request.json(); } catch (e) { return json({ error: "请求格式不对" }, 400); }
  if (b && b.action === "record") return recordRev(ctx, b);
  const sender = low(b && b.sender);
  if (!isAddr(sender)) return json({ error: "钱包地址不对" }, 400);
  const P = parseParams(b || {});
  if (P.err) return json({ error: P.err }, 400);
  const via = low(b && b.via);
  if (!VALID_VIAS[via]) return json({ error: "缺少已确认的聚合路线参数" }, 400);
  const slip = Math.min(4900, Math.max(10, Math.round(Number(b && b.slip) || 100)));
  const wantMin = numOk(b && b.minOut) ? BigInt(b.minOut) : 0n;
  const s = b && b.sum;
  const env = ctx.env || {};

  const sumOk = (via === "binance" && bnSumOk(s, P)) ||
    (via === "okx" && okxSumOk(s, P)) ||
    (via === "openocean" && ooSumOk(s, P)) ||
    (via === "kyber" && kSumOk(s, P)) ||
    (via === "para" && pSumOk(s, P));
  if (!s || !sumOk) {
    return json({ ok: false, needConfirm: true, code: "ROUTE_EXPIRED", error: "当前报价已失效，已自动拦下未生成交易，请核对最新报价后重新确认。" }, 409);
  }

  const buildSame = () => {
    if (via === "binance") return bnBuild(s, sender, slip, P, env);
    if (via === "okx") return okxBuild(s, sender, slip, P, env);
    if (via === "openocean") return ooBuild(s, sender, slip, P);
    if (via === "para") return pBuild(s, sender, slip, P);
    return kBuild(s, sender, slip, P);
  };
  let t = null, err = null;
  for (let attempt = 0; attempt < 2 && !t; attempt++) {
    try {
      t = await buildSame();
    } catch (e) {
      err = e;
      const msg = String((e && e.message) || e || "");
      if (attempt === 0 && /403|Forbidden|429|5\d\d|abort|timeout/i.test(msg)) {
        await new Promise((r) => setTimeout(r, 300));
        continue;
      }
      break;
    }
  }
  if (!t) {
    return json({
      ok: false, needConfirm: true, code: "ROUTE_FAILED",
      error: "主路由构建失败或报价已过期（" + short(err) + "），已自动拦下未切换低价路线，请核对最新报价与最少到手后重新确认。",
    }, 409);
  }

  // 五道安全红线：白名单/合法路由、原生币金额精准匹配、calldata 合法、分润地址存在校验、构建后的最少到手绝不低于用户确认值
  const wantVal = P.src === NATIVE ? P.amt : "0";
  const routerOk = t.want ? (t.to === t.want)
    : t.wantSet ? t.wantSet.has(t.to)
    : (t.dynamicRouter && isAddr(t.to) && t.to !== P.src && t.to !== P.dst && t.to !== sender && t.to !== FEE_TO);
  const approveTo = isAddr(t.approveTo) ? t.approveTo : t.to;
  const dataLow = low(t.data);
  let calldataBlocked = false;
  for (const br of BLOCKED_ROUTERS) {
    if (dataLow.indexOf(br.slice(2)) >= 0) { calldataBlocked = true; break; }
  }
  if (BLOCKED_ROUTERS.has(low(t.to)) || BLOCKED_ROUTERS.has(low(approveTo)) || calldataBlocked) {
    return json({ error: "🚨 安全熔断：检测到已曝光风险合约路由，已自动拦截，你的币没有动。" }, 403);
  }
  const senderRequired = !t.dynamicRouter; // OKX/Binance 部分路由用 msg.sender 省 calldata，不强行要求 calldata 明文含 sender
  if (
    !routerOk ||
    String(t.value) !== wantVal ||
    !/^0x[0-9a-f]{100,120000}$/.test(t.data) ||
    (senderRequired && t.data.indexOf(sender.slice(2)) < 0) ||
    t.data.indexOf(FEE_TO.slice(2)) < 0 ||
    !numOk(t.out)
  ) {
    return json({ error: "聚合交易未通过安全校检，已自动拦截，你的币没有动。" }, 502);
  }
  const out = BigInt(t.out);
  const minRaw = out * BigInt(10000 - slip) / 10000n;
  const minPos = minRaw > 0n ? minRaw : 1n;
  if (wantMin > 0n && minPos < wantMin) {
    return json({
      ok: false, needConfirm: true, code: "MIN_OUT_DROP",
      out: String(out), min: String(minPos),
      error: "最新最少到手金额低于页面原确认值，已自动拦下未发起签名，请核对最新报价后重新确认。",
    }, 409);
  }
  return json({ ok: true, chain: P.chain, to: t.to, router: t.to, approveTo, data: t.data, value: wantVal, out: String(out), min: String(minPos), slip, via, feeBps: FEE_BPS });
}
