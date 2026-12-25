// 🛡️ 全链钱包授权安全中心 API v2（7 链并发：Anubis 6714 + Polygon / BSC / Ethereum / Arbitrum / Base / Optimism）
// 特性：
//   1. 彻底告别超时：支持单链独立并发调用（?chain=...）+ 6 条外链全部采用 Multicall3 aggregate3 单次 eth_call（0 JSON-RPC Batch 429）+ Hedged 多节点竞速；
//   2. 全量授权发现 + 实时链上真值核验：Anubis 链直查 Blockscout 全量 ERC-20/NFT Approval 日志 + 官方 RPC 优先实时复核；外链融合 GoPlus 全量授权发现 + Multicall3 实链核验 + 8 大高危漏洞合约保底必查；
//   3. 四级精准标注：🚨高危（漏洞/黑名单/钓鱼/假币） / ⚠️其它外部授权 / ✅AiLGNS本站合约 / 🏛官方与主流协议；
//   4. 全 7 链实时 EIP-7702 账户委托检测（eth_getCode 0xef0100… + 黑/白名单 + Anubis 字节码 SHA-256 钉死校验）。
import { RPCS } from "../../lib/teamlib.js";
import { clientIp } from "../../lib/clientip.js";
import {
  WATCHLIST_CRITICAL_SPENDERS,
  ANUBIS_CRITICAL_SPENDERS,
  CRITICAL_MAP,
  EIP7702_MALICIOUS,
  EIP7702_SAFE_ANUBIS,
  EIP7702_KNOWN_OFFICIAL,
  ANUBIS_OFFICIAL,
  isGoPlusMalicious,
  classifySpender,
} from "../../lib/revoke-registry.js";

const NAMES_AILGNS = "0xbc408e9d7350967e7247c917a086cb4ece0ed988";
const MULTICALL3 = "0xcA11bde05977b3631167028862bE2a173976CA11";
const ANUBIS_BS = "https://browser.anubispace.org";

const SEL_ID_OF = "0x5fd846f2";
const SEL_OWNER_OF = "0x6352211e";
const SEL_EXPIRES = "0xcb52c823";
const SEL_BALANCE_OF = "0x70a08231";
const SEL_ALLOWANCE = "0xdd62ed3e";
const SEL_IS_APPROVED_ALL = "0xe985e9c5";
const SEL_GET_APPROVED = "0x081812fc";
const SEL_SYMBOL = "0x95d89b41";
const SEL_DECIMALS = "0x313ce567";
const SEL_AGGREGATE3 = "0x82ad56cb";

const TOPIC_APPROVAL = "0x8c5be1e5ebec7d5bd14f71427d1e84f3dd0314c0f7b2291e5b200ac8c7c3b925";
const TOPIC_APPROVAL_ALL = "0x17307eab39ab6107e8899845ad3d59bd9653f200f220920489ca2b5937696c31";

const RE_ADDR = /^0x[0-9a-f]{40}$/;
const RE_WORD = /^0x[0-9a-f]{64}$/i;
const RE_UINT = /^\d{1,78}$/;
const RE_7702 = /^0xef0100([0-9a-f]{40})$/i;
const ZERO_ADDR = "0x0000000000000000000000000000000000000000";
const MAX_UINT256 = (1n << 256n) - 1n;
const cleanSym = (s, maxLen = 20) => String(s || "").replace(/[\x00-\x1f<>"'`]/g, "").trim().slice(0, maxLen);
const pad32Uint = (bi) => BigInt(bi).toString(16).padStart(64, "0");
const shortTokenId = (bi) => {
  const s = String(bi);
  return s.length > 10 ? (s.slice(0, 6) + "…" + s.slice(-4)) : s;
};
const isEvmRevertErr = (err) => {
  if (!err || typeof err !== "object") return false;
  const ec = Number(err.code);
  const em = String(err.message || "");
  if (ec === 3) return true;
  if (/execution reverted|\brevert\b|invalid opcode|out of gas|invalid jump|stack underflow|stack overflow|bad instruction/i.test(em)) return true;
  return false;
};
const sortLogsAsc = (logs) => {
  if (!Array.isArray(logs) || logs.length <= 1) return logs || [];
  const toNum = (v) => {
    const s = String(v || "0").trim();
    if (/^0x[0-9a-f]+$/i.test(s)) return parseInt(s, 16) || 0;
    return parseInt(s, 10) || 0;
  };
  return logs.slice().sort((a, b) => {
    const db = toNum(a && a.blockNumber) - toNum(b && b.blockNumber);
    if (db !== 0) return db;
    return toNum(a && a.logIndex) - toNum(b && b.logIndex);
  });
};
const UNLIMITED_RAW_FLOOR = 1n << 200n;
const UNLIMITED_WHOLE_TOKENS = 1000000000000n;

// 轻量单实例 IP 限流（支持前端 7 链并发 + 多次复查，有界驱逐防内存膨胀）
const RL_WINDOW_MS = 60000;
const RL_MAX_PER_MIN = 180;
const RL_MAX_BUCKETS = 4000;
const rlBuckets = new Map();

function checkRateLimit(ip) {
  const now = Date.now();
  if (rlBuckets.size > 2000) {
    for (const [k, v] of rlBuckets.entries()) {
      if (now - v.ts > RL_WINDOW_MS) rlBuckets.delete(k);
    }
  }
  const key = String(ip || "anon").slice(0, 64);
  const cur = rlBuckets.get(key);
  if (!cur || now - cur.ts > RL_WINDOW_MS) {
    if (!cur && rlBuckets.size >= RL_MAX_BUCKETS) {
      const oldest = rlBuckets.keys().next().value;
      if (oldest !== undefined) rlBuckets.delete(oldest);
    }
    rlBuckets.set(key, { ts: now, cnt: 1 });
    return true;
  }
  if (cur.cnt >= RL_MAX_PER_MIN) return false;
  cur.cnt++;
  return true;
}

export const BUTTER_SPENDERS = WATCHLIST_CRITICAL_SPENDERS.slice(0, 2);

const ANUBIS_KNOWN_TOKENS = {
  "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14": { sym: "DAI", dec: 18 },
  "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb": { sym: "AiLGNS", dec: 18 },
  "0x4d1d808a081fdac440703b3765fc61f8028c06b8": { sym: "LGNS", dec: 9 },
  "0xf140a92c156e76f5a1d3d6f96284b250330f8f4c": { sym: "gLGNS", dec: 18 },
  "0xdfb6a28bc6dc51fed17c27c880f2c66cdd040a3e": { sym: "USDT", dec: 6 },
  "0xa921267c56b3a57696d6fd7949c9fad0a8e0c177": { sym: "A", dec: 18 },
  "0x2243ae29f73137d678197b61b0621ae942845b8c": { sym: "sLGNS", dec: 9 },
  "0xbc408e9d7350967e7247c917a086cb4ece0ed988": { sym: ".ailgns 域名 NFT", dec: 0, nft: true },
  "0x93af23fe74e5180f54f0996fa6bb6c157775f7f3": { sym: ".lgns 域名 NFT", dec: 0, nft: true },
  "0x34c0d64107c305944be39a980f954808793d357d": { sym: ".anubis 域名 NFT", dec: 0, nft: true },
  "0x58839f46bd0e3f4494e2beb8ca93da9352208615": { sym: "AWAKE NFT 卡牌", dec: 0, nft: true },
};

// Anubis 核心 NFT 集合（强制必查 ApprovalForAll 保底范围，永不被伪造日志挤掉）
const ANUBIS_KNOWN_NFTS = [
  { addr: "0xbc408e9d7350967e7247c917a086cb4ece0ed988", sym: ".ailgns 域名 NFT" },
  { addr: "0x93af23fe74e5180f54f0996fa6bb6c157775f7f3", sym: ".lgns 域名 NFT" },
  { addr: "0x34c0d64107c305944be39a980f954808793d357d", sym: ".anubis 域名 NFT" },
  { addr: "0x58839f46bd0e3f4494e2beb8ca93da9352208615", sym: "AWAKE NFT 卡牌" },
];

export const REVOKE_CHAINS = {
  anubis: {
    key: "anubis",
    id: 6714,
    hex: "0x1a3a",
    name: "Anubis 公链",
    gas: "gasDAI",
    scanTx: "#/scan/tx/",
    internalScan: true,
    hasMulticall3: false,
    goplusSupported: false,
    goplusNftSupported: false,
    // 严格遵守官方节点优先铁律：RPCS 前 4 个为官方节点，自建 rpc.ailgns.dev 排最后仅作兜底
    rpcs: RPCS,
    tokens: [
      { sym: "DAI",    addr: "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14", dec: 18 },
      { sym: "AiLGNS", addr: "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb", dec: 18 },
      { sym: "LGNS",   addr: "0x4d1d808a081fdac440703b3765fc61f8028c06b8", dec: 9 },
      { sym: "gLGNS",  addr: "0xf140a92c156e76f5a1d3d6f96284b250330f8f4c", dec: 18 },
      { sym: "sLGNS",  addr: "0x2243ae29f73137d678197b61b0621ae942845b8c", dec: 9 },
      { sym: "USDT",   addr: "0xdfb6a28bc6dc51fed17c27c880f2c66cdd040a3e", dec: 6 },
      { sym: "A",      addr: "0xa921267c56b3a57696d6fd7949c9fad0a8e0c177", dec: 18 },
    ],
  },
  polygon: {
    key: "polygon",
    id: 137,
    hex: "0x89",
    name: "Polygon",
    gas: "POL",
    scanTx: "https://polygonscan.com/tx/",
    hasMulticall3: true,
    goplusSupported: true,
    goplusNftSupported: true,
    rpcs: ["https://polygon-bor-rpc.publicnode.com", "https://1rpc.io/matic", "https://polygon.drpc.org", "https://rpc-mainnet.matic.quiknode.pro"],
    tokens: [
      { sym: "DAI",    addr: "0x8f3cf7ad23cd3cadbd9735aff958023239c6a063", dec: 18 },
      { sym: "USDT",   addr: "0xc2132d05d31c914a87c6611c10748aeb04b58e8f", dec: 6 },
      { sym: "USDC",   addr: "0x3c499c542cef5e3811e1192ce70d8cc03d5c3359", dec: 6 },
      { sym: "USDC.e", addr: "0x2791bca1f2de4661ed88a30c99a7a9449aa84174", dec: 6 },
      { sym: "LGNS",   addr: "0xeb51d9a39ad5eef215dc0bf39a8821ff804a0f01", dec: 9 },
      { sym: "WETH",   addr: "0x7ceb23fd6bc0add59e62ac25578270cff1b9f619", dec: 18 },
      { sym: "WBTC",   addr: "0x1bfd67037b42cf73acf2047067bd4f2c47d9bfd6", dec: 8 },
      { sym: "WPOL",   addr: "0x0d500b1d8e8ef31e21c99d1db9a6444d3adf1270", dec: 18 },
    ],
  },
  bsc: {
    key: "bsc",
    id: 56,
    hex: "0x38",
    name: "BSC 币安链",
    gas: "BNB",
    scanTx: "https://bscscan.com/tx/",
    hasMulticall3: true,
    goplusSupported: true,
    goplusNftSupported: true,
    rpcs: ["https://bsc-rpc.publicnode.com", "https://bsc-dataseed1.binance.org", "https://bsc-dataseed2.defibit.io", "https://bsc-dataseed3.ninicoin.io"],
    tokens: [
      { sym: "USDT",  addr: "0x55d398326f99059ff775485246999027b3197955", dec: 18 },
      { sym: "USDC",  addr: "0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d", dec: 18 },
      { sym: "DAI",   addr: "0x1af3f329e8be154074d8769d1ffa4ee058b1dbc3", dec: 18 },
      { sym: "FDUSD", addr: "0xc5f0f7b66764f6ec8c8dff7ba683102295e16409", dec: 18 },
      { sym: "BUSD",  addr: "0xe9e7cea3dedca5984780bafc599bd69add087d56", dec: 18 },
      { sym: "WBNB",  addr: "0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c", dec: 18 },
      { sym: "ETH",   addr: "0x2170ed0880ac9a755fd29b2688956bd959f933f8", dec: 18 },
      { sym: "BTCB",  addr: "0x7130d2a12b9bcbfae4f2634d864a1ee1ce3ead9c", dec: 18 },
    ],
  },
  ethereum: {
    key: "ethereum",
    id: 1,
    hex: "0x1",
    name: "Ethereum",
    gas: "ETH",
    scanTx: "https://etherscan.io/tx/",
    hasMulticall3: true,
    goplusSupported: true,
    goplusNftSupported: true,
    rpcs: ["https://ethereum-rpc.publicnode.com", "https://eth.drpc.org", "https://cloudflare-eth.com"],
    tokens: [
      { sym: "USDT",  addr: "0xdac17f958d2ee523a2206206994597c13d831ec7", dec: 6 },
      { sym: "USDC",  addr: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48", dec: 6 },
      { sym: "DAI",   addr: "0x6b175474e89094c44da98b954eedeac495271d0f", dec: 18 },
      { sym: "WETH",  addr: "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2", dec: 18 },
      { sym: "WBTC",  addr: "0x2260fac5e5542a773aa44fbcfedf7c193bc2c599", dec: 8 },
      { sym: "USDe",  addr: "0x4c9edd5852cd905f086c759e8383e09bff1e68b3", dec: 18 },
      { sym: "stETH", addr: "0xae7ab96520de3a18e5e111b5eaab095312d7fe84", dec: 18 },
    ],
  },
  arbitrum: {
    key: "arbitrum",
    id: 42161,
    hex: "0xa4b1",
    name: "Arbitrum",
    gas: "ETH",
    scanTx: "https://arbiscan.io/tx/",
    hasMulticall3: true,
    goplusSupported: true,
    goplusNftSupported: true,
    rpcs: ["https://arbitrum-one-rpc.publicnode.com", "https://arb1.arbitrum.io/rpc", "https://arbitrum.drpc.org"],
    tokens: [
      { sym: "USDT",   addr: "0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9", dec: 6 },
      { sym: "USDC",   addr: "0xaf88d065e77c8cc2239327c5edb3a432268e5831", dec: 6 },
      { sym: "USDC.e", addr: "0xff970a61a04b1ca14834a43f5de4533ebddb5cc8", dec: 6 },
      { sym: "DAI",    addr: "0xda10009cbd5d07dd0cecc66161fc93d7c9000da1", dec: 18 },
      { sym: "WETH",   addr: "0x82af49447d8a07e3bd95bd0d56f35241523fbab1", dec: 18 },
      { sym: "WBTC",   addr: "0x2f2a2543b76a4166549f7aab2e75bef0aefc5b0f", dec: 8 },
      { sym: "ARB",    addr: "0x912ce59144191c1204e64559fe8253a0e49e6548", dec: 18 },
    ],
  },
  base: {
    key: "base",
    id: 8453,
    hex: "0x2105",
    name: "Base",
    gas: "ETH",
    scanTx: "https://basescan.org/tx/",
    hasMulticall3: true,
    goplusSupported: true,
    goplusNftSupported: false,
    // 实测免 429 极速节点池（0.16s~0.5s），告别旧版 publicnode 单点 429
    rpcs: ["https://mainnet.base.org", "https://base.drpc.org", "https://base.publicnode.com", "https://1rpc.io/base", "https://base.meowrpc.com"],
    tokens: [
      { sym: "USDC",  addr: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913", dec: 6 },
      { sym: "USDbC", addr: "0xd9aaec86b65d86f6a7b5b1b0c42ffa531710b6ca", dec: 6 },
      { sym: "DAI",   addr: "0x50c5725949a6f0c72e6c4a641f24049a917db0cb", dec: 18 },
      { sym: "WETH",  addr: "0x4200000000000000000000000000000000000006", dec: 18 },
      { sym: "cbBTC", addr: "0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf", dec: 8 },
      { sym: "cbETH", addr: "0x2ae3f1ec7f1f5012cfeab0185bfc7aa3cf0dec22", dec: 18 },
    ],
  },
  optimism: {
    key: "optimism",
    id: 10,
    hex: "0xa",
    name: "Optimism",
    gas: "ETH",
    scanTx: "https://optimistic.etherscan.io/tx/",
    hasMulticall3: true,
    goplusSupported: false,
    goplusNftSupported: false,
    rpcs: ["https://optimism-rpc.publicnode.com", "https://mainnet.optimism.io", "https://optimism.drpc.org"],
    tokens: [
      { sym: "USDT",   addr: "0x94b008aa00579c1307b0ef2c499ad98a8ce58e58", dec: 6 },
      { sym: "USDC",   addr: "0x0b2c639c533813f4aa9d7837caf62653d097ff85", dec: 6 },
      { sym: "USDC.e", addr: "0x7f5c764cbc14f9669b88837ca1490cca17c31607", dec: 6 },
      { sym: "DAI",    addr: "0xda10009cbd5d07dd0cecc66161fc93d7c9000da1", dec: 18 },
      { sym: "WETH",   addr: "0x4200000000000000000000000000000000000006", dec: 18 },
      { sym: "WBTC",   addr: "0x68f180fcce6836688e9084f035309e29bf0a2095", dec: 8 },
      { sym: "OP",     addr: "0x4200000000000000000000000000000000000042", dec: 18 },
    ],
  },
};

export const CHAIN_ORDER = ["anubis", "polygon", "bsc", "ethereum", "arbitrum", "base", "optimism"];

const low = (s) => String(s || "").trim().toLowerCase();
const isAddr = (s) => RE_ADDR.test(low(s));
const pad32 = (a) => low(a).replace(/^0x/, "").padStart(64, "0");
const u256Hex = (n) => BigInt(n).toString(16).padStart(64, "0");

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store, max-age=0",
    },
  });
}

function isUnlimitedAllowance(alwBi, dec, decKnown) {
  if (alwBi >= UNLIMITED_RAW_FLOOR) return true;
  if (decKnown && Number.isInteger(dec) && dec >= 0 && dec <= 36) {
    return alwBi >= (10n ** BigInt(dec)) * UNLIMITED_WHOLE_TOKENS;
  }
  return false;
}

function formatUnits(rawBi, dec, maxFrac = 4) {
  const n = Number(dec);
  const d = (Number.isInteger(n) && n >= 0 && n <= 36) ? n : 18;
  const base = 10n ** BigInt(d);
  const whole = rawBi / base;
  if (d === 0) return whole.toString();
  const rem = rawBi % base;
  const frac = rem.toString().padStart(d, "0").slice(0, maxFrac).replace(/0+$/, "");
  if (frac) return `${whole.toString()}.${frac}`;
  if (whole === 0n && rem > 0n && maxFrac > 0) {
    return `<0.${"0".repeat(maxFrac - 1)}1`;
  }
  return whole.toString();
}

function encodeAbiStr(str) {
  const bytes = new TextEncoder().encode(str);
  let hex = "";
  for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, "0");
  const padded = hex.padEnd(Math.ceil(hex.length / 64) * 64, "0");
  return "0000000000000000000000000000000000000000000000000000000000000020" +
    bytes.length.toString(16).padStart(64, "0") +
    padded;
}

function decodeAbiSymbol(hexStr) {
  if (typeof hexStr !== "string" || !/^0x[0-9a-f]+$/i.test(hexStr)) return "";
  const body = hexStr.slice(2);
  if (body.length === 64) {
    const bytes = [];
    for (let i = 0; i < 64; i += 2) {
      const b = parseInt(body.slice(i, i + 2), 16);
      if (b === 0) break;
      if (b >= 32 && b <= 126) bytes.push(b);
    }
    return String.fromCharCode(...bytes).trim().slice(0, 24);
  }
  if (body.length >= 128) {
    try {
      const off = Number(BigInt("0x" + body.slice(0, 64))) * 2;
      if (off >= 0 && off + 64 <= body.length) {
        const len = Number(BigInt("0x" + body.slice(off, off + 64)));
        if (len > 0 && len <= 48 && off + 64 + len * 2 <= body.length) {
          const hexData = body.slice(off + 64, off + 64 + len * 2);
          const arr = new Uint8Array(len);
          for (let i = 0; i < len; i++) arr[i] = parseInt(hexData.slice(i * 2, i * 2 + 2), 16);
          return new TextDecoder("utf-8", { fatal: false }).decode(arr).replace(/[^\x20-\x7e]/g, "").trim().slice(0, 24);
        }
      }
    } catch (e) {}
  }
  return "";
}

async function sha256Hex(str) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(str));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

// =========================================================================
// ⚡ Multicall3 aggregate3((address,bool,bytes)[]) 零依赖编解码（彻底消灭 Batch 429！）
// =========================================================================
export function encodeAggregate3(calls) {
  const n = calls.length;
  const encodedTuples = calls.map((c) => {
    const targetHex = pad32(c.target);
    const allowHex = u256Hex(c.allowFailure === false ? 0 : 1);
    const dataBody = String(c.callData || "0x").replace(/^0x/i, "").toLowerCase();
    const byteLen = Math.floor(dataBody.length / 2);
    const paddedBytes = dataBody.padEnd(Math.ceil(dataBody.length / 64) * 64, "0");
    // tuple layout: [target(32), allowFailure(32), bytesOffset=0x60(32), bytesLen(32), paddedBytes]
    return targetHex + allowHex + u256Hex(96) + u256Hex(byteLen) + paddedBytes;
  });

  // offsets inside array body (in bytes): first n*32 bytes are the offset table
  let curByteOff = n * 32;
  const offsetsHex = [];
  for (let i = 0; i < n; i++) {
    offsetsHex.push(u256Hex(curByteOff));
    curByteOff += encodedTuples[i].length / 2;
  }
  return SEL_AGGREGATE3 + u256Hex(32) + u256Hex(n) + offsetsHex.join("") + encodedTuples.join("");
}

export function decodeAggregate3(hexStr, expectedLen) {
  if (typeof hexStr !== "string" || !/^0x[0-9a-f]+$/i.test(hexStr)) return null;
  const body = hexStr.slice(2);
  if (body.length < 128) return null;
  try {
    const arrByteOff = Number(BigInt("0x" + body.slice(0, 64)));
    const arrPos = arrByteOff * 2;
    if (arrPos < 0 || arrPos + 64 > body.length) return null;
    const count = Number(BigInt("0x" + body.slice(arrPos, arrPos + 64)));
    if (!Number.isInteger(count) || count !== expectedLen) return null;
    const basePos = arrPos + 64;
    if (basePos + count * 64 > body.length) return null;
    const out = new Array(count);
    for (let i = 0; i < count; i++) {
      const tupRelBytes = Number(BigInt("0x" + body.slice(basePos + i * 64, basePos + (i + 1) * 64)));
      const tupPos = basePos + tupRelBytes * 2;
      if (tupPos < basePos || tupPos + 128 > body.length) return null;
      const success = BigInt("0x" + body.slice(tupPos, tupPos + 64)) !== 0n;
      const bytesRelOff = Number(BigInt("0x" + body.slice(tupPos + 64, tupPos + 128)));
      const lenPos = tupPos + bytesRelOff * 2;
      if (lenPos < tupPos || lenPos + 64 > body.length) return null;
      const byteLen = Number(BigInt("0x" + body.slice(lenPos, lenPos + 64)));
      const dataStart = lenPos + 64;
      const dataEnd = dataStart + byteLen * 2;
      if (byteLen < 0 || dataEnd > body.length) return null;
      out[i] = { success, returnData: "0x" + body.slice(dataStart, dataEnd) };
    }
    return out;
  } catch (e) {
    return null;
  }
}

// =========================================================================
// ⚡ Hedged Multi-RPC 单条极速调用（首节点 1.4s 未回自动并发第二节点，0 傻等！）
// =========================================================================
async function rpcSingleOnce(url, method, params, timeoutMs, outerAc) {
  const ac = outerAc || new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const r = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": "Mozilla/5.0" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: ac.signal,
    });
    if (!r.ok) throw new Error("HTTP_" + r.status);
    const j = await r.json();
    if (!j || j.error) throw new Error((j && j.error && j.error.message) || "RPC_ERR");
    if (j.result === undefined) throw new Error("EMPTY_RES");
    return j.result;
  } finally {
    clearTimeout(timer);
  }
}

async function rpcCallFast(rpcs, method, params, timeoutMs = 4200, hedgeDelayMs = 1400, opts = {}) {
  const list = Array.isArray(rpcs) ? rpcs.filter(Boolean) : [];
  if (!list.length) return { ok: false, error: "NO_RPC" };
  // Anubis 官方节点优先保护：如设置了 reserveLastFallback，前 N-1 个官方节点竞速/遍历全失败后才触碰最后自建节点
  const primaryPool = (opts.reserveLastFallback && list.length > 1) ? list.slice(0, -1) : list;
  const lastFallback = (opts.reserveLastFallback && list.length > 1) ? list[list.length - 1] : null;

  async function runPool(pool) {
    let lastErr = "RPC_FAILED";
    // 对前 2 个高速节点执行 Hedged Race（首节点 1.4s 没回立刻并发打第二个；任一路胜出立即 abort 另一路释放连接）
    if (pool.length >= 2) {
      const ac0 = new AbortController();
      const ac1 = new AbortController();
      const p0 = rpcSingleOnce(pool[0], method, params, timeoutMs, ac0);
      let hedgeTimer;
      const res = await new Promise((resolve) => {
        let settled = false;
        let fails = 0;
        let launchedSecond = false;
        const doneOk = (val, winner) => {
          if (settled) return;
          settled = true;
          clearTimeout(hedgeTimer);
          try { if (winner === 0) ac1.abort(); else ac0.abort(); } catch (e) {}
          resolve({ ok: true, result: val });
        };
        const launchSecond = () => {
          if (settled || launchedSecond) return;
          launchedSecond = true;
          rpcSingleOnce(pool[1], method, params, timeoutMs, ac1).then((v) => doneOk(v, 1), (e) => {
            lastErr = String((e && e.message) || e || "ERR").slice(0, 60);
            fails++;
            if (fails >= 2 && !settled) { settled = true; resolve({ ok: false, error: lastErr }); }
          });
        };
        hedgeTimer = setTimeout(launchSecond, hedgeDelayMs);
        p0.then((v) => doneOk(v, 0), (e) => {
          lastErr = String((e && e.message) || e || "ERR").slice(0, 60);
          fails++;
          clearTimeout(hedgeTimer);
          if (!launchedSecond) {
            launchSecond();
          } else if (fails >= 2 && !settled) {
            settled = true;
            resolve({ ok: false, error: lastErr });
          }
        });
      });
      if (res.ok) return res;
      for (let i = 2; i < pool.length; i++) {
        try {
          const val = await rpcSingleOnce(pool[i], method, params, timeoutMs);
          return { ok: true, result: val };
        } catch (e) {
          lastErr = String((e && e.message) || e || "ERR").slice(0, 60);
        }
      }
      return { ok: false, error: lastErr };
    }
    try {
      const val = await rpcSingleOnce(pool[0], method, params, timeoutMs);
      return { ok: true, result: val };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e || "ERR").slice(0, 60) };
    }
  }

  const r1 = await runPool(primaryPool);
  if (r1.ok) return r1;
  if (lastFallback) {
    try {
      const val = await rpcSingleOnce(lastFallback, method, params, timeoutMs);
      return { ok: true, result: val };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e || r1.error).slice(0, 60) };
    }
  }
  return r1;
}

// Multicall3 批量封装（每片最多 85 个子调用，按片保留已成功结果，单片失败绝不丢弃其他分片！）
async function multicall3Chunked(chain, calls, timeoutMs = 4500) {
  if (!calls.length) return { ok: true, results: [], error: "" };
  const CHUNK = 85;
  const chunks = [];
  for (let i = 0; i < calls.length; i += CHUNK) chunks.push(calls.slice(i, i + CHUNK));
  const chunkResults = await Promise.all(chunks.map(async (part) => {
    const data = encodeAggregate3(part);
    const res = await rpcCallFast(chain.rpcs, "eth_call", [{ to: MULTICALL3, data }, "latest"], timeoutMs, 1400);
    if (!res.ok) return { ok: false, error: res.error, len: part.length };
    const decoded = decodeAggregate3(res.result, part.length);
    if (!decoded) return { ok: false, error: "BAD_MC3_RETURN", len: part.length };
    return { ok: true, results: decoded, len: part.length };
  }));
  const merged = [];
  let failedChunks = 0;
  let firstErr = "";
  for (const cr of chunkResults) {
    if (!cr.ok) {
      failedChunks++;
      if (!firstErr) firstErr = cr.error;
      for (let j = 0; j < cr.len; j++) merged.push({ success: false, returnData: "0x" });
    } else {
      merged.push(...cr.results);
    }
  }
  return { ok: failedChunks === 0, results: merged, error: firstErr };
}

// Anubis 链轻量小批量（每片 ≤ 18 条，官方优先自建最后；严格区分 EVM 合约回退与 RPC 节点故障，且按片保留成功结果！）
async function anubisBatchSmall(calls, timeoutMs = 4500) {
  if (!calls.length) return { ok: true, items: [], error: "" };
  const CHUNK = 18;
  const chunks = [];
  for (let i = 0; i < calls.length; i += CHUNK) chunks.push(calls.slice(i, i + CHUNK));
  const primary = RPCS.length > 1 ? RPCS.slice(0, -1) : RPCS;
  const fallback = RPCS.length > 1 ? RPCS[RPCS.length - 1] : null;
  const allRpcs = fallback ? [...primary, fallback] : primary;

  const partRes = await Promise.all(chunks.map(async (part, idx) => {
    const body = JSON.stringify(part.map((c, i) => ({ jsonrpc: "2.0", id: i, method: c.method, params: c.params })));
    let lastErr = "ANUBIS_RPC_FAIL";
    const ordered = primary.length > 1
      ? [primary[idx % primary.length], ...primary.filter((_, j) => j !== (idx % primary.length)), ...(fallback ? [fallback] : [])]
      : allRpcs;
    for (const url of ordered) {
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), timeoutMs);
      try {
        const r = await fetch(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body,
          signal: ac.signal,
        });
        if (!r.ok) { lastErr = "HTTP_" + r.status; continue; }
        const arr = await r.json();
        if (!Array.isArray(arr) || arr.length !== part.length) { lastErr = "BAD_BATCH"; continue; }
        const byId = new Array(part.length);
        let valid = true;
        let nonRevertErrCnt = 0;
        let nodeLevelErr = false;
        for (const it of arr) {
          const id = Number(it && it.id);
          if (!Number.isInteger(id) || id < 0 || id >= part.length || byId[id] !== undefined) { valid = false; break; }
          byId[id] = it;
          if (it && it.error) {
            // 确定性 EVM 合约执行回退（如缺 decimals()/symbol()/INVALID/revert）严禁判为节点故障！
            if (!isEvmRevertErr(it.error)) {
              nonRevertErrCnt++;
              const ec = Number(it.error.code);
              const em = String(it.error.message || "");
              if (ec === -32005 || ec === -32016 || ec === -32097 || ec === 429 ||
                  /rate|limit|timeout|busy|exceeded|header not found|try again|unavailable|connection|eof/i.test(em)) {
                nodeLevelErr = true;
              }
            }
          }
        }
        if (!valid) { lastErr = "BAD_BATCH_ID"; continue; }
        if (nodeLevelErr || (part.length > 0 && nonRevertErrCnt === part.length)) {
          lastErr = nodeLevelErr ? "NODE_RPC_ERR" : "BATCH_ALL_ERR";
          continue;
        }
        return { ok: true, items: byId, len: part.length };
      } catch (e) {
        lastErr = String((e && e.message) || e || "TIMEOUT").slice(0, 60);
      } finally {
        clearTimeout(timer);
      }
    }
    return { ok: false, error: lastErr, len: part.length };
  }));

  const out = [];
  let failedChunks = 0;
  let firstErr = "";
  for (const pr of partRes) {
    if (!pr.ok) {
      failedChunks++;
      if (!firstErr) firstErr = pr.error;
      for (let j = 0; j < pr.len; j++) out.push({ error: { code: -32099, message: pr.error }, _rpcFail: true });
    } else {
      out.push(...pr.items);
    }
  }
  return { ok: failedChunks === 0, items: out, error: firstErr };
}

// =========================================================================
// 🔍 .ailgns 域名解析（官方 Anubis RPC 默认优先，fail-closed）
// =========================================================================
async function resolveAilgnsName(rawName) {
  const clean = low(rawName).replace(/\.ailgns$/i, "").trim();
  if (!clean || clean.length > 64 || /[\s/\\?#&]/.test(clean)) {
    return { ok: false, error: "域名格式不正确" };
  }
  const idRes = await rpcCallFast(
    RPCS,
    "eth_call",
    [{ to: NAMES_AILGNS, data: SEL_ID_OF + encodeAbiStr(clean) }, "latest"],
    4000,
    1300,
    { reserveLastFallback: true }
  );
  if (!idRes.ok || !RE_WORD.test(String(idRes.result || ""))) {
    return { ok: false, error: "Anubis 节点查询域名超时，请稍后重试" };
  }
  const tid = BigInt(idRes.result);
  if (tid === 0n) return { ok: false, error: `未找到域名 ${clean}.ailgns` };
  const tidHex = tid.toString(16).padStart(64, "0");
  const [owRes, expRes] = await Promise.all([
    rpcCallFast(RPCS, "eth_call", [{ to: NAMES_AILGNS, data: SEL_OWNER_OF + tidHex }, "latest"], 4000, 1300, { reserveLastFallback: true }),
    rpcCallFast(RPCS, "eth_call", [{ to: NAMES_AILGNS, data: SEL_EXPIRES + tidHex }, "latest"], 4000, 1300, { reserveLastFallback: true }),
  ]);
  if (!owRes.ok || !RE_WORD.test(String(owRes.result || ""))) {
    return { ok: false, error: `域名 ${clean}.ailgns 尚未注册或已过期` };
  }
  if (!expRes.ok || !RE_WORD.test(String(expRes.result || ""))) {
    return { ok: false, error: `无法核验域名 ${clean}.ailgns 有效期，请稍后重试或直接输入 0x 地址` };
  }
  const expSec = Number(BigInt(expRes.result));
  if (expSec > 0 && expSec * 1000 < Date.now()) {
    return { ok: false, error: `域名 ${clean}.ailgns 已过期，请直接输入 0x 钱包地址检测` };
  }
  const owner = "0x" + String(owRes.result).slice(-40).toLowerCase();
  if (!isAddr(owner) || /^0x0+$/.test(owner)) {
    return { ok: false, error: `域名 ${clean}.ailgns 尚未注册` };
  }
  return { ok: true, addr: owner, domain: clean + ".ailgns" };
}

// =========================================================================
// ☠️ 全 7 链 EIP-7702 账户委托检测（含黑名单 / 动态 KV / Anubis 字节码 SHA-256 钉死）
// =========================================================================
async function checkEip7702(chain, owner, env) {
  const opts = chain.key === "anubis" ? { reserveLastFallback: true } : {};
  const codeRes = await rpcCallFast(chain.rpcs, "eth_getCode", [owner, "latest"], 4000, 1300, opts);
  if (!codeRes.ok) {
    return { ok: false, active: false, error: codeRes.error };
  }
  const code = low(codeRes.result || "");
  if (!/^0x[0-9a-f]*$/.test(code)) {
    return { ok: false, active: false, error: "BAD_CODE_RES" };
  }
  if (code === "0x") {
    return { ok: true, active: false, code: "0x" };
  }
  const m = code.match(RE_7702);
  if (!m) {
    return { ok: true, active: false, isContractWallet: true, codeLen: Math.floor((code.length - 2) / 2) };
  }
  const delegate = "0x" + m[1].toLowerCase();
  let tier = "critical";
  let badge = "高危未知 7702 委托";
  let label = "未知 EIP-7702 账户委托合约";
  let reason = "检测到钱包已被挂载 EIP-7702 委托合约（0xef0100…），若非你本人主动开启的官方智能账户，极可能是恶意自动扫币合约，请立刻取消委托！";
  let malicious = false;

  // 1) 静态恶意 7702 黑名单（最高优先级）
  if (EIP7702_MALICIOUS[delegate]) {
    malicious = true;
    badge = "☠️ 恶意 7702 自动扫币";
    label = "已核实恶意 EIP-7702 自动扫币合约";
    reason = EIP7702_MALICIOUS[delegate] + "。⚠️ 切勿直接向该钱包转入 Gas，防黑客秒扫！";
  } else {
    // 2) 动态 KV 黑名单（lpmatch:bad7702:<delegate>）
    let kvBad = null;
    if (env && env.TEAM_KV) {
      try {
        const raw = await env.TEAM_KV.get("lpmatch:bad7702:" + delegate);
        if (raw) kvBad = JSON.parse(raw);
      } catch (e) {}
    }
    if (kvBad) {
      malicious = true;
      badge = "☠️ 恶意 7702 黑名单";
      label = "平台动态黑名单恶意 7702 委托";
      reason = String(kvBad.reason || "已被平台列入恶意 7702 自动扫币黑名单，切勿直接充值 Gas");
    } else if (chain.key === "anubis" && EIP7702_SAFE_ANUBIS[delegate]) {
      const rule = EIP7702_SAFE_ANUBIS[delegate];
      const implRes = await rpcCallFast(chain.rpcs, "eth_getCode", [delegate, "latest"], 4000, 1300, opts);
      if (!implRes.ok || typeof implRes.result !== "string" || !/^0x[0-9a-f]*$/i.test(implRes.result)) {
        // 瞬时节点超时走 fail-closed 重试，绝不误把已审计官方安全委托标为高危或放行！
        return { ok: false, active: false, error: "SAFE7702_IMPL_" + (implRes.error || "BAD_CODE") };
      }
      if (implRes.result.length > 2) {
        const rawImpl = low(implRes.result);
        const h = await sha256Hex(rawImpl);
        const byteLen = Math.floor((rawImpl.length - 2) / 2);
        if (h === rule.codeHash && (!rule.codeLen || byteLen === rule.codeLen)) {
          tier = "official";
          badge = "已审计安全 7702";
          label = rule.label;
          reason = "链上实时字节码 SHA-256 核验通过（严格要求本人签名，无后门）";
        } else {
          malicious = true;
          badge = "☠️ 字节码异常 7702";
          label = "7702 委托合约字节码与审计基线不一致";
          reason = "链上字节码校验未通过，存在高危风险，请立即取消委托！";
        }
      } else {
        malicious = true;
        badge = "☠️ 字节码异常 7702";
        label = "7702 委托目标无合约代码";
        reason = "委托地址链上无预期字节码，请立即取消委托！";
      }
    } else if (EIP7702_KNOWN_OFFICIAL[delegate] && Array.isArray(EIP7702_KNOWN_OFFICIAL[delegate].chains) && EIP7702_KNOWN_OFFICIAL[delegate].chains.includes(chain.key)) {
      tier = "official";
      badge = "官方智能账户 7702";
      label = EIP7702_KNOWN_OFFICIAL[delegate].name;
      reason = "公认官方智能账户委托合约；如不再需要也可随时一键关闭恢复普通钱包";
    } else if (chain.key !== "anubis") {
      // 外链未知 7702：附查一次 GoPlus address_security（2.2s 超时，不阻塞主链路）
      const ac = new AbortController();
      const tm = setTimeout(() => ac.abort(), 2200);
      try {
        const r = await fetch(`https://api.gopluslabs.io/api/v1/address_security/${delegate}?chain_id=${chain.id}`, {
          headers: { "user-agent": "Mozilla/5.0" },
          signal: ac.signal,
        });
        if (r.ok) {
          const j = await r.json();
          const d = j && j.result;
          if (d && (String(d.stealing_attack) === "1" || String(d.phishing_activities) === "1" || String(d.cybercrime) === "1" || String(d.blacklist_doubt) === "1")) {
            malicious = true;
            badge = "☠️ 恶意 7702 扫币合约";
            label = "安全引擎确认恶意 EIP-7702 委托合约";
            reason = "安全引擎检测到该 7702 委托合约涉及钓鱼或资产盗窃行为，请立刻取消委托并转移资产！";
          }
        }
      } catch (e) {} finally {
        clearTimeout(tm);
      }
    }
  }

  return {
    ok: true,
    active: true,
    chain: chain.key,
    chainId: chain.id,
    chainHex: chain.hex,
    chainName: chain.name,
    gas: chain.gas,
    delegate,
    tier,
    badge,
    label,
    reason,
    malicious,
    code,
  };
}

// =========================================================================
// 🌐 外部全量发现源：GoPlus ERC-20 + ERC-721 + ERC-1155 Approval Security v2
// =========================================================================
async function fetchGoPlusApprovals(chainId, owner, timeoutMs = 4500) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const r = await fetch(`https://api.gopluslabs.io/api/v2/token_approval_security/${chainId}?addresses=${encodeURIComponent(owner)}`, {
      headers: { "user-agent": "Mozilla/5.0", accept: "application/json" },
      signal: ac.signal,
    });
    if (!r.ok) return { ok: false, error: "GP_HTTP_" + r.status };
    const j = await r.json();
    if (!j || (Number(j.code) !== 1 && Number(j.code) !== 2) || !Array.isArray(j.result)) {
      return { ok: false, error: "GP_CODE_" + (j ? j.code : "NULL") };
    }
    return { ok: true, tokens: j.result, partial: Number(j.code) === 2 };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || "GP_TIMEOUT").slice(0, 40) };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchGoPlusNftApprovals(chainId, owner, stdKind, timeoutMs = 4200) {
  const endpoint = stdKind === "1155" ? "nft1155_approval_security" : "nft721_approval_security";
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const r = await fetch(`https://api.gopluslabs.io/api/v2/${endpoint}/${chainId}?addresses=${encodeURIComponent(owner)}`, {
      headers: { "user-agent": "Mozilla/5.0", accept: "application/json" },
      signal: ac.signal,
    });
    if (!r.ok) return { ok: false, error: "GP_NFT_HTTP_" + r.status };
    const j = await r.json();
    if (!j || (Number(j.code) !== 1 && Number(j.code) !== 2) || !Array.isArray(j.result)) {
      return { ok: false, error: "GP_NFT_CODE_" + (j ? j.code : "NULL") };
    }
    return { ok: true, collections: j.result, partial: Number(j.code) === 2 };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || "GP_NFT_TIMEOUT").slice(0, 40) };
  } finally {
    clearTimeout(timer);
  }
}

// =========================================================================
// 🟢 Anubis 公链（6714）全量授权扫描（抗伪造日志洪泛 + 双路独立降级 + 核心必查独立分片）
// =========================================================================
async function fetchAnubisLogs(owner, topic0, timeoutMs = 5000) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const url = `${ANUBIS_BS}/api?module=logs&action=getLogs&fromBlock=0&toBlock=latest&topic0=${topic0}&topic1=0x${pad32(owner)}&topic0_1_opr=and`;
    const r = await fetch(url, { headers: { accept: "application/json", "user-agent": "Mozilla/5.0" }, signal: ac.signal });
    if (!r.ok) return { ok: false, error: "BS_HTTP_" + r.status, logs: [] };
    const j = await r.json();
    if (Array.isArray(j && j.result)) return { ok: true, logs: j.result, truncatedUpstream: j.result.length >= 1000 };
    if (j && /no (logs|records) found/i.test(String(j.message || ""))) return { ok: true, logs: [], truncatedUpstream: false };
    return { ok: false, error: "BS_BAD_RES", logs: [] };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || "BS_TIMEOUT").slice(0, 40), logs: [] };
  } finally {
    clearTimeout(timer);
  }
}

async function scanAnubisChain(owner, env) {
  const chain = REVOKE_CHAINS.anubis;
  const ownerPad = pad32(owner);
  const [eip7702, gasRes, logs20, logsNft] = await Promise.all([
    checkEip7702(chain, owner, env),
    rpcCallFast(chain.rpcs, "eth_getBalance", [owner, "latest"], 4000, 1300, { reserveLastFallback: true }),
    fetchAnubisLogs(owner, TOPIC_APPROVAL, 5200),
    fetchAnubisLogs(owner, TOPIC_APPROVAL_ALL, 5200),
  ]);

  const gasOk = gasRes.ok && /^0x[0-9a-f]+$/i.test(String(gasRes.result || ""));
  const gasWei = gasOk ? BigInt(gasRes.result) : 0n;
  const gasBal = gasOk ? formatUnits(gasWei, 18, 5) : "";
  const hasGas = gasOk && gasWei > 0n;

  // Stage 0（永不被伪造日志挤掉）：无条件强制检查 Anubis 核心币 & 4 大官方 NFT × 全部已知高危/假币/黑客/漏洞 spender！
  const forcedMap = new Map();
  const addForced = (tok, sp, kind) => {
    const t = low(tok), s = low(sp);
    if (!isAddr(t) || !isAddr(s) || s === ZERO_ADDR) return;
    const k = `${t}:${s}:${kind}`;
    if (!forcedMap.has(k)) forcedMap.set(k, { tok: t, sp: s, kind, tokenId: null, forced: true });
  };
  for (const tok of chain.tokens) {
    for (const sp of ANUBIS_CRITICAL_SPENDERS) addForced(tok.addr, sp, "erc20");
  }
  for (const nft of ANUBIS_KNOWN_NFTS) {
    for (const sp of ANUBIS_CRITICAL_SPENDERS) addForced(nft.addr, sp, "nft_all");
  }

  // Stage 1 + Stage 2（严格拆分「已知官方代币批次」与「未知外部合约批次」+ 完整支持 ERC-721 4-topic 单枚授权！）
  // 攻击者无法借 CRITICAL_MAP 地址让未知 Poison 合约混入已知代币批次！
  const knownLogMap = new Map();
  const unknownLogMap = new Map();
  let logTruncated = Boolean(logs20.truncatedUpstream || logsNft.truncatedUpstream);
  const MAX_LOG_20 = 120;
  const MAX_LOG_NFT_ALL = 25;
  const MAX_LOG_NFT_TOK = 40;
  const MAX_PER_UNKNOWN_TOK = 5;

  const isKnownAnubisContract = (t) => Boolean(
    ANUBIS_KNOWN_TOKENS[t] || ANUBIS_OFFICIAL[t] || ANUBIS_KNOWN_NFTS.some((n) => n.addr === t)
  );

  if (logs20.ok) {
    const sorted20 = sortLogsAsc(logs20.logs);
    const seen20 = new Set();
    const seen721Tok = new Set();
    const known20 = [], unk20 = [];
    const known721 = [], unk721 = [];
    for (let i = sorted20.length - 1; i >= 0; i--) {
      const l = sorted20[i];
      const tps = (l && Array.isArray(l.topics) ? l.topics : []).filter(Boolean);
      const t = low(l && l.address);
      if (!isAddr(t)) continue;
      if (tps.length === 3) {
        // 标准 ERC-20 Approval(owner, spender, value)
        const s = low("0x" + String(tps[2]).slice(-40));
        if (!isAddr(s) || s === ZERO_ADDR) continue;
        const k = `${t}:${s}:erc20`;
        if (forcedMap.has(k) || seen20.has(k)) continue;
        seen20.add(k);
        // 若最新一条日志显式置 0 则已撤销，跳过不占名额（Stage-0 必查已独立兜底）
        if (RE_WORD.test(String(l.data || "")) && BigInt(l.data) === 0n) continue;
        const entry = { k, tok: t, sp: s, kind: "erc20", tokenId: null, forced: false };
        if (isKnownAnubisContract(t)) known20.push(entry);
        else unk20.push(entry);
      } else if (tps.length === 4) {
        // 标准 ERC-721 单枚授权 Approval(owner, approved, tokenId)！
        if (!RE_WORD.test(String(tps[3] || ""))) { logTruncated = true; continue; }
        const approved = low("0x" + String(tps[2]).slice(-40));
        const tidBi = BigInt(tps[3]);
        const k = `${t}:tok:${tidBi.toString()}`;
        if (seen721Tok.has(k)) continue;
        seen721Tok.add(k);
        // 最新一条日志 approved 为 0x0 代表该 tokenId 已撤销单枚授权
        if (!isAddr(approved) || approved === ZERO_ADDR) continue;
        const entry = { k, tok: t, sp: approved, kind: "nft_token", tokenId: tidBi, forced: false };
        if (isKnownAnubisContract(t)) known721.push(entry);
        else unk721.push(entry);
      } else {
        logTruncated = true;
      }
    }
    let added20 = 0;
    for (const p of known20) {
      if (added20 >= MAX_LOG_20) { logTruncated = true; break; }
      knownLogMap.set(p.k, p);
      added20++;
    }
    const perUnk20 = new Map();
    for (const p of unk20) {
      if (added20 >= MAX_LOG_20) { logTruncated = true; break; }
      const c = perUnk20.get(p.tok) || 0;
      if (c >= MAX_PER_UNKNOWN_TOK) { logTruncated = true; continue; }
      perUnk20.set(p.tok, c + 1);
      unknownLogMap.set(p.k, p);
      added20++;
    }
    let added721 = 0;
    for (const p of known721) {
      if (added721 >= MAX_LOG_NFT_TOK) { logTruncated = true; break; }
      knownLogMap.set(p.k, p);
      added721++;
    }
    const perUnk721 = new Map();
    for (const p of unk721) {
      if (added721 >= MAX_LOG_NFT_TOK) { logTruncated = true; break; }
      const c = perUnk721.get(p.tok) || 0;
      if (c >= MAX_PER_UNKNOWN_TOK) { logTruncated = true; continue; }
      perUnk721.set(p.tok, c + 1);
      unknownLogMap.set(p.k, p);
      added721++;
    }
  }

  if (logsNft.ok) {
    const sortedNft = sortLogsAsc(logsNft.logs);
    const seenAll = new Set();
    const knownAll = [], unkAll = [];
    for (let i = sortedNft.length - 1; i >= 0; i--) {
      const l = sortedNft[i];
      const tps = (l && Array.isArray(l.topics) ? l.topics : []).filter(Boolean);
      const t = low(l && l.address);
      if (!isAddr(t)) continue;
      if (tps.length !== 3) { logTruncated = true; continue; }
      const s = low("0x" + String(tps[2]).slice(-40));
      if (!isAddr(s) || s === ZERO_ADDR) continue;
      const k = `${t}:${s}:nft_all`;
      if (forcedMap.has(k) || seenAll.has(k)) continue;
      seenAll.add(k);
      if (RE_WORD.test(String(l.data || "")) && BigInt(l.data) === 0n) continue;
      const entry = { k, tok: t, sp: s, kind: "nft_all", tokenId: null, forced: false };
      if (isKnownAnubisContract(t)) knownAll.push(entry);
      else unkAll.push(entry);
    }
    let addedAll = 0;
    for (const p of knownAll) {
      if (addedAll >= MAX_LOG_NFT_ALL) { logTruncated = true; break; }
      knownLogMap.set(p.k, p);
      addedAll++;
    }
    const perUnkAll = new Map();
    for (const p of unkAll) {
      if (addedAll >= MAX_LOG_NFT_ALL) { logTruncated = true; break; }
      const c = perUnkAll.get(p.tok) || 0;
      if (c >= MAX_PER_UNKNOWN_TOK) { logTruncated = true; continue; }
      perUnkAll.set(p.tok, c + 1);
      unknownLogMap.set(p.k, p);
      addedAll++;
    }
  }

  const bothLogsOk = Boolean(logs20.ok && logsNft.ok);
  const discovery = !bothLogsOk ? "partial_logs" : (logTruncated ? "truncated_logs" : "full_logs");
  const discoveryComplete = Boolean(bothLogsOk && !logTruncated);

  const forcedPairs = Array.from(forcedMap.values());
  const knownLogPairs = Array.from(knownLogMap.values());
  const unknownLogPairs = Array.from(unknownLogMap.values());

  const buildBatch = (pairList) => {
    const uniq20 = Array.from(new Set(pairList.filter((p) => p.kind === "erc20").map((p) => p.tok)));
    const unkMeta = uniq20.filter((t) => !ANUBIS_KNOWN_TOKENS[t]);
    const calls = [];
    const balIdx = {}, decIdx = {}, symIdx = {};
    for (const t of uniq20) {
      balIdx[t] = calls.length;
      calls.push({ method: "eth_call", params: [{ to: t, data: SEL_BALANCE_OF + ownerPad }, "latest"] });
    }
    for (const t of unkMeta) {
      decIdx[t] = calls.length;
      calls.push({ method: "eth_call", params: [{ to: t, data: SEL_DECIMALS }, "latest"] });
      symIdx[t] = calls.length;
      calls.push({ method: "eth_call", params: [{ to: t, data: SEL_SYMBOL }, "latest"] });
    }
    const checkIdx = [];
    for (const p of pairList) {
      if (p.kind === "nft_token") {
        const tidPad = pad32Uint(p.tokenId);
        const iOwn = calls.length;
        calls.push({ method: "eth_call", params: [{ to: p.tok, data: SEL_OWNER_OF + tidPad }, "latest"] });
        const iApp = calls.length;
        calls.push({ method: "eth_call", params: [{ to: p.tok, data: SEL_GET_APPROVED + tidPad }, "latest"] });
        checkIdx.push({ iOwn, iApp });
      } else {
        const sel = p.kind === "nft_all" ? SEL_IS_APPROVED_ALL : SEL_ALLOWANCE;
        const iAlw = calls.length;
        calls.push({ method: "eth_call", params: [{ to: p.tok, data: sel + ownerPad + pad32(p.sp) }, "latest"] });
        checkIdx.push({ iAlw });
      }
    }
    return { calls, balIdx, decIdx, symIdx, checkIdx };
  };

  const bForced = buildBatch(forcedPairs);
  const bKnown = buildBatch(knownLogPairs);
  const bUnk = buildBatch(unknownLogPairs);
  const [resForced, resKnown, resUnk] = await Promise.all([
    anubisBatchSmall(bForced.calls, 5000),
    knownLogPairs.length ? anubisBatchSmall(bKnown.calls, 5000) : Promise.resolve({ ok: true, items: [], error: "" }),
    unknownLogPairs.length ? anubisBatchSmall(bUnk.calls, 5000) : Promise.resolve({ ok: true, items: [], error: "" }),
  ]);

  const items = [];
  let checked = 0;
  let forcedFailed = 0;
  let logFailed = 0;

  const collectAnubis = (pairList, meta, resObj, isForcedBatch) => {
    for (let i = 0; i < pairList.length; i++) {
      const p = pairList[i];
      const ci = meta.checkIdx[i];
      let liveSpender = p.sp;
      let valBi = 0n;

      if (p.kind === "nft_token") {
        const rOwn = resObj.items[ci.iOwn];
        const rApp = resObj.items[ci.iApp];
        const appValid = Boolean(rApp && !rApp.error && !rApp._rpcFail && RE_WORD.test(String(rApp.result || "")));
        const ownValid = Boolean(rOwn && !rOwn.error && !rOwn._rpcFail && RE_WORD.test(String(rOwn.result || "")));
        if (!appValid) {
          // 无法确认 getApproved 时绝不静默跳过（fail-closed 计入 failedChecks）
          if (isForcedBatch) forcedFailed++; else logFailed++;
          continue;
        }
        const curApp = low("0x" + String(rApp.result).slice(-40));
        if (!isAddr(curApp) || curApp === ZERO_ADDR) {
          // getApproved 已实链确认为零地址：该 tokenId 当前无单枚授权
          checked++;
          continue;
        }
        if (ownValid) {
          checked++;
          const curOwner = low("0x" + String(rOwn.result).slice(-40));
          if (curOwner !== owner) continue;
        } else {
          // ownerOf 回退/异常但 getApproved 返回了非零授权对象：严禁静默丢弃，记失败且保留高危授权项！
          if (isForcedBatch) forcedFailed++; else logFailed++;
        }
        liveSpender = curApp;
        valBi = 1n;
      } else {
        const it = resObj.items[ci.iAlw];
        if (!it || it.error || !RE_WORD.test(String(it.result || ""))) {
          if (isForcedBatch) forcedFailed++; else logFailed++;
          continue;
        }
        checked++;
        valBi = BigInt(it.result);
        if (valBi === 0n) continue;
      }

      const known = ANUBIS_KNOWN_TOKENS[p.tok];
      const knownNft = ANUBIS_KNOWN_NFTS.find((n) => n.addr === p.tok);
      let sym = known ? known.sym : (knownNft ? knownNft.sym : "");
      let dec = known ? known.dec : 18;
      let decKnown = Boolean(known);
      if (!known && p.kind === "erc20") {
        const dIt = resObj.items[meta.decIdx[p.tok]];
        if (dIt && !dIt.error && RE_WORD.test(String(dIt.result || ""))) {
          const dv = Number(BigInt(dIt.result));
          if (Number.isInteger(dv) && dv >= 0 && dv <= 36) { dec = dv; decKnown = true; }
        }
        const sIt = resObj.items[meta.symIdx[p.tok]];
        if (sIt && !sIt.error) sym = cleanSym(decodeAbiSymbol(sIt.result), 20);
      }
      if (!sym) {
        sym = ANUBIS_OFFICIAL[p.tok]
          ? ANUBIS_OFFICIAL[p.tok].replace(/ 官方代币$| 代币$/, "").replace(/ 官方池$/, " LP")
          : ((p.kind === "erc20" ? "TOKEN-" : "NFT-") + p.tok.slice(2, 6).toUpperCase());
      }

      let balKnown = false, balBi = 0n, balFmt = "未知", hasBalance = false;
      if (p.kind === "nft_token") {
        balKnown = true;
        balBi = 1n;
        balFmt = "单枚 NFT #" + shortTokenId(p.tokenId);
        hasBalance = true;
      } else if (p.kind === "nft_all") {
        balKnown = false;
        balFmt = "全部集合权限";
        hasBalance = false;
      } else {
        const bIt = resObj.items[meta.balIdx[p.tok]];
        if (bIt && !bIt.error && RE_WORD.test(String(bIt.result || ""))) {
          balKnown = true;
          balBi = BigInt(bIt.result);
          balFmt = decKnown ? formatUnits(balBi, dec, 4) : (balBi.toString() + " (raw)");
          hasBalance = balBi > 0n;
        }
      }

      const cls = classifySpender(chain.key, liveSpender, null);
      const isNft = p.kind !== "erc20";
      const unlimited = p.kind === "nft_all" ? true : (p.kind === "nft_token" ? false : isUnlimitedAllowance(valBi, dec, decKnown));
      items.push({
        chain: chain.key,
        chainId: chain.id,
        chainHex: chain.hex,
        chainName: chain.name,
        gas: chain.gas,
        gasKnown: gasOk,
        gasBal,
        hasGas,
        scanTx: chain.scanTx,
        internalScan: true,
        kind: isNft ? "nft" : "erc20",
        nftScope: p.kind === "nft_token" ? "token" : (p.kind === "nft_all" ? "all" : ""),
        tokenId: p.kind === "nft_token" ? p.tokenId.toString() : "",
        tokenSym: sym,
        tokenAddr: p.tok,
        tokenDec: decKnown ? dec : null,
        balKnown,
        balRaw: balKnown ? balBi.toString() : "",
        balFmt,
        hasBalance,
        spenderAddr: liveSpender,
        spenderName: cls.name,
        tier: cls.tier,
        badge: cls.badge,
        severity: cls.tier === "critical" ? "critical" : (cls.tier === "unknown" ? "medium" : "safe"),
        note: cls.reason,
        allowanceRaw: valBi.toString(),
        allowanceFmt: p.kind === "nft_token"
          ? ("单枚 NFT #" + shortTokenId(p.tokenId))
          : (p.kind === "nft_all" ? "全部 NFT 权限" : (unlimited ? "无限授权" : (decKnown ? formatUnits(valBi, dec, 4) : (valBi.toString() + " (raw)")))),
        unlimited,
      });
    }
  };

  collectAnubis(forcedPairs, bForced, resForced, true);
  collectAnubis(knownLogPairs, bKnown, resKnown, false);
  collectAnubis(unknownLogPairs, bUnk, resUnk, false);

  const failedChecks = forcedFailed + logFailed;
  const verificationComplete = Boolean(resForced.ok && resKnown.ok && resUnk.ok && failedChecks === 0);
  const totalPairs = forcedPairs.length + knownLogPairs.length + unknownLogPairs.length;
  const chainOk = Boolean(eip7702.ok && resForced.ok && forcedFailed === 0 && (totalPairs === 0 || checked > 0));
  const chainErr = !eip7702.ok
    ? ("7702_" + eip7702.error)
    : (!resForced.ok ? resForced.error : (forcedFailed > 0 ? ("ANUBIS_CORE_VERIFY_FAILED_" + forcedFailed) : (!resKnown.ok ? resKnown.error : (!resUnk.ok ? resUnk.error : ""))));

  return {
    chain: chain.key,
    chainId: chain.id,
    chainHex: chain.hex,
    chainName: chain.name,
    gas: chain.gas,
    gasKnown: gasOk,
    gasBal,
    hasGas,
    ok: chainOk,
    error: chainOk ? "" : (chainErr || "ANUBIS_VERIFY_FAILED"),
    warning: chainOk && (!verificationComplete || !discoveryComplete) ? (chainErr || discovery) : "",
    discovery,
    discoveryComplete,
    verificationComplete,
    partialDiscovery: Boolean(!discoveryComplete || !verificationComplete),
    failedChecks,
    coverage: { erc20: Boolean(logs20.ok && !logTruncated), nft: Boolean(logs20.ok && logsNft.ok && !logTruncated), eip7702: Boolean(eip7702.ok) },
    checked,
    eip7702: eip7702.ok ? eip7702 : null,
    items,
  };
}

// =========================================================================
// 🚀 6 条外链极速双擎扫描（GoPlus ERC-20 + NFT721(含单枚)/1155 + 隔离 Multicall3 + EIP-7702）
// =========================================================================
async function scanExternalChain(chain, owner, env) {
  const ownerPad = pad32(owner);
  const [eip7702, gasRes, gpRes, gpNft721, gpNft1155] = await Promise.all([
    checkEip7702(chain, owner, env),
    rpcCallFast(chain.rpcs, "eth_getBalance", [owner, "latest"], 4000, 1400),
    chain.goplusSupported ? fetchGoPlusApprovals(chain.id, owner, 4500) : Promise.resolve({ ok: false, error: "NOT_SUPPORTED" }),
    chain.goplusNftSupported ? fetchGoPlusNftApprovals(chain.id, owner, "721", 4000) : Promise.resolve({ ok: false, error: "NOT_SUPPORTED" }),
    chain.goplusNftSupported ? fetchGoPlusNftApprovals(chain.id, owner, "1155", 4000) : Promise.resolve({ ok: false, error: "NOT_SUPPORTED" }),
  ]);

  const gasOk = gasRes.ok && /^0x[0-9a-f]+$/i.test(String(gasRes.result || ""));
  const gasWei = gasOk ? BigInt(gasRes.result) : 0n;
  const gasBal = gasOk ? formatUnits(gasWei, 18, 5) : "";
  const hasGas = gasOk && gasWei > 0n;

  const watchMap = new Map();
  const tokenMeta = new Map();
  const coreTokSet = new Set();
  for (const tok of chain.tokens) {
    const ta = low(tok.addr);
    coreTokSet.add(ta);
    tokenMeta.set(ta, { sym: tok.sym, dec: tok.dec, decKnown: true });
    for (const sp of WATCHLIST_CRITICAL_SPENDERS) {
      const sa = low(sp.addr);
      watchMap.set(`${ta}:${sa}:erc20`, { tok: ta, sp: sa, kind: "erc20", tokenId: null, gpInfo: null, watchlist: true });
    }
  }

  // 严格按「核心代币批次」vs「未知合约批次」隔离，防止恶意未知代币在 Multicall3 中耗尽 gas 牵连核心代币！
  const gpCoreMap = new Map();
  const gpUnkMap = new Map();
  let erc20Truncated = false;
  let nftTruncated = false;
  const MAX_GP_20 = 140;
  const MAX_GP_NFT = 60;
  const MAX_PER_UNK_TOK = 5;
  const core20List = [], unk20List = [];
  const priNftList = [], unkNftList = [];
  const seenGp = new Set();

  if (gpRes.ok && Array.isArray(gpRes.tokens)) {
    for (const t of gpRes.tokens) {
      const tAddr = low(t && t.token_address);
      if (!isAddr(tAddr)) continue;
      if (!tokenMeta.has(tAddr)) {
        const rawDec = t && t.decimals;
        const hasDec = rawDec !== null && rawDec !== undefined && String(rawDec).trim() !== "";
        const dNum = hasDec ? Number(rawDec) : NaN;
        const decOk = Number.isInteger(dNum) && dNum >= 0 && dNum <= 36;
        tokenMeta.set(tAddr, {
          sym: cleanSym(t && (t.token_symbol || t.token_name), 20),
          dec: decOk ? dNum : 18,
          decKnown: decOk,
        });
      }
      const list = Array.isArray(t.approved_list) ? t.approved_list : [];
      for (const ap of list) {
        const spAddr = low(ap && ap.approved_contract);
        if (!isAddr(spAddr) || spAddr === ZERO_ADDR) continue;
        const k = `${tAddr}:${spAddr}:erc20`;
        if (watchMap.has(k)) {
          const w = watchMap.get(k);
          if (ap && ap.address_info && !w.gpInfo) w.gpInfo = ap.address_info;
          continue;
        }
        if (seenGp.has(k)) continue;
        seenGp.add(k);
        const info = (ap && ap.address_info) || null;
        const entry = { k, tok: tAddr, sp: spAddr, kind: "erc20", tokenId: null, gpInfo: info, watchlist: false };
        if (coreTokSet.has(tAddr)) core20List.push(entry);
        else unk20List.push({ ...entry, pri: Boolean(CRITICAL_MAP[spAddr] || isGoPlusMalicious(info)) });
      }
    }
  }

  const collectNftCandidates = (nftRes, is721) => {
    if (!nftRes.ok || !Array.isArray(nftRes.collections)) return;
    for (const col of nftRes.collections) {
      const cAddr = low(col && col.nft_address);
      if (!isAddr(cAddr)) continue;
      if (!tokenMeta.has(cAddr)) {
        tokenMeta.set(cAddr, {
          sym: cleanSym(col && (col.nft_symbol || col.nft_name), 20),
          dec: 0,
          decKnown: true,
        });
      }
      const list = Array.isArray(col.approved_list) ? col.approved_list : [];
      for (const ap of list) {
        const spAddr = low(ap && ap.approved_contract);
        if (!isAddr(spAddr) || spAddr === ZERO_ADDR) continue;
        const info = (ap && ap.address_info) || null;
        const isPri = Boolean(CRITICAL_MAP[spAddr] || isGoPlusMalicious(info));
        const rawTid = ap && ap.approved_token_id;
        const isAll = !is721 || Number(ap && ap.approved_for_all) === 1 || rawTid === undefined || rawTid === null || String(rawTid).trim() === "";
        if (!isAll) {
          // 外链 ERC-721 单枚授权 approve(spender, tokenId)！（拒绝不安全 JSON 数字防精度丢失）
          if (typeof rawTid === "number" && !Number.isSafeInteger(rawTid)) { nftTruncated = true; continue; }
          const tidStr = String(rawTid).trim();
          let tidBi = null;
          try {
            if (RE_UINT.test(tidStr) || /^0x[0-9a-f]{1,64}$/i.test(tidStr)) {
              const v = BigInt(tidStr);
              if (v >= 0n && v <= MAX_UINT256) tidBi = v;
            }
          } catch (e) {}
          if (tidBi === null) { nftTruncated = true; continue; }
          const k = `${cAddr}:tok:${tidBi.toString()}`;
          if (seenGp.has(k)) continue;
          seenGp.add(k);
          const entry = { k, tok: cAddr, sp: spAddr, kind: "nft_token", tokenId: tidBi, gpInfo: info, watchlist: false };
          if (isPri) priNftList.push(entry);
          else unkNftList.push(entry);
        } else {
          const k = `${cAddr}:${spAddr}:nft_all`;
          if (seenGp.has(k)) continue;
          seenGp.add(k);
          const entry = { k, tok: cAddr, sp: spAddr, kind: "nft_all", tokenId: null, gpInfo: info, watchlist: false };
          if (isPri) priNftList.push(entry);
          else unkNftList.push(entry);
        }
      }
    }
  };
  collectNftCandidates(gpNft721, true);
  collectNftCandidates(gpNft1155, false);

  let added20 = 0;
  for (const e of core20List) {
    if (added20 >= MAX_GP_20) { erc20Truncated = true; break; }
    gpCoreMap.set(e.k, e);
    added20++;
  }
  const unk20Sorted = unk20List.filter((e) => e.pri).concat(unk20List.filter((e) => !e.pri));
  const perUnk20 = new Map();
  for (const e of unk20Sorted) {
    if (added20 >= MAX_GP_20) { erc20Truncated = true; break; }
    const c = perUnk20.get(e.tok) || 0;
    if (!e.pri && c >= MAX_PER_UNK_TOK) { erc20Truncated = true; continue; }
    perUnk20.set(e.tok, c + 1);
    gpUnkMap.set(e.k, e);
    added20++;
  }

  let addedNft = 0;
  for (const e of priNftList) {
    if (addedNft >= MAX_GP_NFT) { nftTruncated = true; break; }
    gpUnkMap.set(e.k, e);
    addedNft++;
  }
  const perUnkNft = new Map();
  for (const e of unkNftList) {
    if (addedNft >= MAX_GP_NFT) { nftTruncated = true; break; }
    const c = perUnkNft.get(e.tok) || 0;
    if (c >= MAX_PER_UNK_TOK) { nftTruncated = true; continue; }
    perUnkNft.set(e.tok, c + 1);
    gpUnkMap.set(e.k, e);
    addedNft++;
  }

  const erc20DiscComplete = Boolean(chain.goplusSupported && gpRes.ok && !gpRes.partial && !erc20Truncated);
  const nftDiscComplete = Boolean(chain.goplusNftSupported && gpNft721.ok && !gpNft721.partial && gpNft1155.ok && !gpNft1155.partial && !nftTruncated);
  const discoveryComplete = Boolean(erc20DiscComplete && nftDiscComplete);
  const discovery = !chain.goplusSupported
    ? "watchlist_only"
    : (!gpRes.ok ? "watchlist_fallback" : (discoveryComplete ? "full_goplus" : "partial_goplus"));

  const watchPairs = Array.from(watchMap.values());
  const gpCorePairs = Array.from(gpCoreMap.values());
  const gpUnkPairs = Array.from(gpUnkMap.values());

  const buildMc = (pairList) => {
    const uniq20 = Array.from(new Set(pairList.filter((p) => p.kind === "erc20").map((p) => p.tok)));
    const needSym = uniq20.filter((t) => !(tokenMeta.get(t) && tokenMeta.get(t).sym));
    const needDec = uniq20.filter((t) => !(tokenMeta.get(t) && tokenMeta.get(t).decKnown));
    const mcCalls = [];
    const balIdx = {}, symIdx = {}, decIdx = {};
    for (const t of uniq20) {
      balIdx[t] = mcCalls.length;
      mcCalls.push({ target: t, allowFailure: true, callData: SEL_BALANCE_OF + ownerPad });
    }
    for (const t of needSym) {
      symIdx[t] = mcCalls.length;
      mcCalls.push({ target: t, allowFailure: true, callData: SEL_SYMBOL });
    }
    for (const t of needDec) {
      decIdx[t] = mcCalls.length;
      mcCalls.push({ target: t, allowFailure: true, callData: SEL_DECIMALS });
    }
    const checkIdx = [];
    for (const p of pairList) {
      if (p.kind === "nft_token") {
        const tidPad = pad32Uint(p.tokenId);
        const iOwn = mcCalls.length;
        mcCalls.push({ target: p.tok, allowFailure: true, callData: SEL_OWNER_OF + tidPad });
        const iApp = mcCalls.length;
        mcCalls.push({ target: p.tok, allowFailure: true, callData: SEL_GET_APPROVED + tidPad });
        checkIdx.push({ iOwn, iApp });
      } else {
        const sel = p.kind === "nft_all" ? SEL_IS_APPROVED_ALL : SEL_ALLOWANCE;
        const iAlw = mcCalls.length;
        mcCalls.push({ target: p.tok, allowFailure: true, callData: sel + ownerPad + pad32(p.sp) });
        checkIdx.push({ iAlw });
      }
    }
    return { mcCalls, balIdx, symIdx, decIdx, checkIdx };
  };

  const wMc = buildMc(watchPairs);
  const cMc = buildMc(gpCorePairs);
  const uMc = buildMc(gpUnkPairs);
  const [mcWatchRes, mcCoreRes, mcUnkRes] = await Promise.all([
    multicall3Chunked(chain, wMc.mcCalls, 4500),
    gpCorePairs.length ? multicall3Chunked(chain, cMc.mcCalls, 4500) : Promise.resolve({ ok: true, results: [], error: "" }),
    gpUnkPairs.length ? multicall3Chunked(chain, uMc.mcCalls, 4500) : Promise.resolve({ ok: true, results: [], error: "" }),
  ]);

  const items = [];
  let checked = 0;
  let watchlistFailed = 0;
  let gpVerifyFailed = 0;

  const collectMc = (pairList, meta, mcRes, isWatchBatch) => {
    const results = mcRes.results || [];
    for (let i = 0; i < pairList.length; i++) {
      const p = pairList[i];
      const ci = meta.checkIdx[i];
      let liveSpender = p.sp;
      let alwBi = 0n;

      if (p.kind === "nft_token") {
        const rOwn = results[ci.iOwn];
        const rApp = results[ci.iApp];
        const appValid = Boolean(rApp && rApp.success && RE_WORD.test(String(rApp.returnData || "")));
        const ownValid = Boolean(rOwn && rOwn.success && RE_WORD.test(String(rOwn.returnData || "")));
        if (!appValid) {
          if (isWatchBatch) watchlistFailed++; else gpVerifyFailed++;
          continue;
        }
        const curApp = low("0x" + String(rApp.returnData).slice(-40));
        if (!isAddr(curApp) || curApp === ZERO_ADDR) {
          checked++;
          continue;
        }
        if (ownValid) {
          checked++;
          const curOwner = low("0x" + String(rOwn.returnData).slice(-40));
          if (curOwner !== owner) continue;
        } else {
          if (isWatchBatch) watchlistFailed++; else gpVerifyFailed++;
        }
        liveSpender = curApp;
        alwBi = 1n;
      } else {
        const rAlw = results[ci.iAlw];
        if (!rAlw || !rAlw.success || !RE_WORD.test(String(rAlw.returnData || ""))) {
          if (isWatchBatch) watchlistFailed++; else gpVerifyFailed++;
          continue;
        }
        checked++;
        alwBi = BigInt(rAlw.returnData);
        if (alwBi === 0n) continue;
      }

      const tMeta = tokenMeta.get(p.tok) || { sym: "", dec: 18, decKnown: false };
      let sym = tMeta.sym;
      let dec = tMeta.dec;
      let decKnown = tMeta.decKnown;
      if (p.kind === "erc20") {
        if (!sym && meta.symIdx[p.tok] !== undefined) {
          const rs = results[meta.symIdx[p.tok]];
          if (rs && rs.success) sym = cleanSym(decodeAbiSymbol(rs.returnData), 20);
        }
        if (!decKnown && meta.decIdx[p.tok] !== undefined) {
          const rd = results[meta.decIdx[p.tok]];
          if (rd && rd.success && RE_WORD.test(String(rd.returnData || ""))) {
            const dv = Number(BigInt(rd.returnData));
            if (Number.isInteger(dv) && dv >= 0 && dv <= 36) { dec = dv; decKnown = true; }
          }
        }
      }
      if (!sym) sym = (p.kind === "erc20" ? "TOKEN-" : "NFT-") + p.tok.slice(2, 6).toUpperCase();

      let balOk = false, balBi = 0n, balFmt = "未知", hasBalance = false;
      if (p.kind === "nft_token") {
        balOk = true;
        balBi = 1n;
        balFmt = "单枚 NFT #" + shortTokenId(p.tokenId);
        hasBalance = true;
      } else if (p.kind === "nft_all") {
        balOk = false;
        balFmt = "全部集合权限";
        hasBalance = false;
      } else {
        const rb = results[meta.balIdx[p.tok]];
        balOk = Boolean(rb && rb.success && RE_WORD.test(String(rb.returnData || "")));
        balBi = balOk ? BigInt(rb.returnData) : 0n;
        balFmt = balOk ? (decKnown ? formatUnits(balBi, dec, 4) : (balBi.toString() + " (raw)")) : "未知";
        hasBalance = balOk && balBi > 0n;
      }

      const cls = classifySpender(chain.key, liveSpender, liveSpender === p.sp ? p.gpInfo : null);
      const isNft = p.kind !== "erc20";
      const unlimited = p.kind === "nft_all" ? true : (p.kind === "nft_token" ? false : isUnlimitedAllowance(alwBi, dec, decKnown));
      items.push({
        chain: chain.key,
        chainId: chain.id,
        chainHex: chain.hex,
        chainName: chain.name,
        gas: chain.gas,
        gasKnown: gasOk,
        gasBal,
        hasGas,
        scanTx: chain.scanTx,
        internalScan: false,
        kind: isNft ? "nft" : "erc20",
        nftScope: p.kind === "nft_token" ? "token" : (p.kind === "nft_all" ? "all" : ""),
        tokenId: p.kind === "nft_token" ? p.tokenId.toString() : "",
        tokenSym: sym,
        tokenAddr: p.tok,
        tokenDec: decKnown ? dec : null,
        balKnown: balOk,
        balRaw: balOk ? balBi.toString() : "",
        balFmt,
        hasBalance,
        spenderAddr: liveSpender,
        spenderName: cls.name,
        tier: cls.tier,
        badge: cls.badge,
        severity: cls.tier === "critical" ? "critical" : (cls.tier === "unknown" ? "medium" : "safe"),
        note: cls.reason,
        allowanceRaw: alwBi.toString(),
        allowanceFmt: p.kind === "nft_token"
          ? ("单枚 NFT #" + shortTokenId(p.tokenId))
          : (p.kind === "nft_all" ? "全部 NFT 权限" : (unlimited ? "无限授权" : (decKnown ? formatUnits(alwBi, dec, 4) : (alwBi.toString() + " (raw)")))),
        unlimited,
      });
    }
  };

  collectMc(watchPairs, wMc, mcWatchRes, true);
  collectMc(gpCorePairs, cMc, mcCoreRes, false);
  collectMc(gpUnkPairs, uMc, mcUnkRes, false);

  const failedChecks = watchlistFailed + gpVerifyFailed;
  const verificationComplete = Boolean(mcWatchRes.ok && mcCoreRes.ok && mcUnkRes.ok && failedChecks === 0);
  const chainOk = Boolean(eip7702.ok && mcWatchRes.ok && watchlistFailed === 0);
  const chainErr = !eip7702.ok
    ? ("7702_" + eip7702.error)
    : (!mcWatchRes.ok ? mcWatchRes.error : (watchlistFailed > 0 ? ("WATCHLIST_VERIFY_FAILED_" + watchlistFailed) : (!mcCoreRes.ok ? mcCoreRes.error : (!mcUnkRes.ok ? mcUnkRes.error : ""))));

  return {
    chain: chain.key,
    chainId: chain.id,
    chainHex: chain.hex,
    chainName: chain.name,
    gas: chain.gas,
    gasKnown: gasOk,
    gasBal,
    hasGas,
    ok: chainOk,
    error: chainOk ? "" : (chainErr || "VERIFY_FAILED"),
    warning: chainOk && (!verificationComplete || !discoveryComplete) ? (chainErr || discovery) : "",
    discovery,
    discoveryComplete,
    verificationComplete,
    partialDiscovery: Boolean(!discoveryComplete || !verificationComplete),
    failedChecks,
    coverage: { erc20: erc20DiscComplete, nft: nftDiscComplete, eip7702: Boolean(eip7702.ok) },
    checked,
    eip7702: eip7702.ok ? eip7702 : null,
    items,
  };
}

// =========================================================================
// 🔎 单币补查 / 单对精确复核归零（支持 ERC-20 与 NFT，支持自定义代币查 8 大漏洞合约）
// =========================================================================
async function scanCustomOrVerify(chain, owner, tokenAddr, specificSpender, kind, tokenIdParam) {
  const ownerPad = pad32(owner);
  const opts = chain.key === "anubis" ? { reserveLastFallback: true } : {};

  // 1) 精确单对复核归零模式（?token=X&spender=Y[&kind=nft[&tokenId=Z]]）
  if (specificSpender && isAddr(specificSpender)) {
    const isNft = kind === "nft";
    if (isNft && tokenIdParam) {
      let tidBi = null;
      try {
        if (RE_UINT.test(tokenIdParam)) {
          const v = BigInt(tokenIdParam);
          if (v >= 0n && v <= MAX_UINT256) tidBi = v;
        }
      } catch (e) {}
      if (tidBi === null) return { ok: false, error: "无效的 NFT tokenId 参数" };
      const tidPad = pad32Uint(tidBi);
      // 单枚 NFT 复核必须同时核验 ownerOf + getApproved + isApprovedForAll(owner, spender)，防止仅撤单枚却仍留全集授权！
      const [ownRes, appRes, allRes] = await Promise.all([
        rpcCallFast(chain.rpcs, "eth_call", [{ to: tokenAddr, data: SEL_OWNER_OF + tidPad }, "latest"], 4000, 1300, opts),
        rpcCallFast(chain.rpcs, "eth_call", [{ to: tokenAddr, data: SEL_GET_APPROVED + tidPad }, "latest"], 4000, 1300, opts),
        rpcCallFast(chain.rpcs, "eth_call", [{ to: tokenAddr, data: SEL_IS_APPROVED_ALL + ownerPad + pad32(specificSpender) }, "latest"], 4000, 1300, opts),
      ]);
      if (!ownRes.ok || !appRes.ok || !allRes.ok ||
          !RE_WORD.test(String(ownRes.result || "")) || !RE_WORD.test(String(appRes.result || "")) || !RE_WORD.test(String(allRes.result || ""))) {
        return { ok: false, error: "链上单枚 NFT 授权复核超时，请重试" };
      }
      const curOwner = low("0x" + String(ownRes.result).slice(-40));
      const curApp = low("0x" + String(appRes.result).slice(-40));
      const approvedForAll = BigInt(allRes.result) !== 0n;
      const approvedToSpender = curApp === low(specificSpender);
      const isZero = curOwner !== owner || (!approvedToSpender && !approvedForAll);
      return {
        ok: true,
        mode: "verify",
        chain: chain.key,
        tokenAddr,
        spenderAddr: low(specificSpender),
        kind: "nft",
        nftScope: "token",
        tokenId: tidBi.toString(),
        approvedTo: curApp,
        approvedForAll,
        isZero,
        allowanceRaw: isZero ? "0" : "1",
      };
    }
    const sel = isNft ? SEL_IS_APPROVED_ALL : SEL_ALLOWANCE;
    const callRes = await rpcCallFast(
      chain.rpcs,
      "eth_call",
      [{ to: tokenAddr, data: sel + ownerPad + pad32(specificSpender) }, "latest"],
      4000,
      1300,
      opts
    );
    if (!callRes.ok || !RE_WORD.test(String(callRes.result || ""))) {
      return { ok: false, error: "链上复核超时（" + (callRes.error || "BAD_WORD") + "），请重试" };
    }
    const alwBi = BigInt(callRes.result);
    return {
      ok: true,
      mode: "verify",
      chain: chain.key,
      tokenAddr,
      spenderAddr: low(specificSpender),
      kind: isNft ? "nft" : "erc20",
      isZero: alwBi === 0n,
      allowanceRaw: alwBi.toString(),
    };
  }

  // 2) 自定义代币补查模式：查该代币对全部高危漏洞合约的授权（Anubis 含完整假币/黑客/漏洞集合）
  const spList = chain.key === "anubis"
    ? ANUBIS_CRITICAL_SPENDERS
    : WATCHLIST_CRITICAL_SPENDERS.map((s) => s.addr);
  const uniqSp = Array.from(new Set(spList.map(low)));

  const [codeRes, gasRes] = await Promise.all([
    rpcCallFast(chain.rpcs, "eth_getCode", [tokenAddr, "latest"], 4000, 1300, opts),
    rpcCallFast(chain.rpcs, "eth_getBalance", [owner, "latest"], 4000, 1300, opts),
  ]);
  if (!codeRes.ok) return { ok: false, error: "节点查询超时（" + codeRes.error + "），请重试" };
  const code = String(codeRes.result || "");
  if (!code || code === "0x" || code.length <= 2) {
    return { ok: false, error: "该地址在 " + chain.name + " 上不是合约地址，请核对公链与代币合约" };
  }
  const gasOk = gasRes.ok && /^0x[0-9a-f]+$/i.test(String(gasRes.result || ""));
  const gasWei = gasOk ? BigInt(gasRes.result) : 0n;
  const gasBal = gasOk ? formatUnits(gasWei, 18, 5) : "";
  const hasGas = gasOk && gasWei > 0n;

  let sym = "", dec = 0, decKnown = false, balBi = 0n;
  const alwMap = new Map();

  if (chain.hasMulticall3) {
    const calls = [
      { target: tokenAddr, allowFailure: true, callData: SEL_SYMBOL },
      { target: tokenAddr, allowFailure: true, callData: SEL_DECIMALS },
      { target: tokenAddr, allowFailure: true, callData: SEL_BALANCE_OF + ownerPad },
      ...uniqSp.map((sp) => ({ target: tokenAddr, allowFailure: true, callData: SEL_ALLOWANCE + ownerPad + pad32(sp) })),
    ];
    const mc = await multicall3Chunked(chain, calls, 4500);
    if (!mc.ok) return { ok: false, error: "节点查询超时（" + mc.error + "），请重试" };
    const [rSym, rDec, rBal, ...rAlws] = mc.results;
    if (!rBal || !rBal.success || !RE_WORD.test(String(rBal.returnData || ""))) {
      return { ok: false, error: "该合约不支持标准 ERC-20 balanceOf / allowance 查询" };
    }
    balBi = BigInt(rBal.returnData);
    if (rSym && rSym.success) sym = cleanSym(decodeAbiSymbol(rSym.returnData), 20);
    if (rDec && rDec.success && RE_WORD.test(String(rDec.returnData || ""))) {
      const dv = Number(BigInt(rDec.returnData));
      if (Number.isInteger(dv) && dv >= 0 && dv <= 36) { dec = dv; decKnown = true; }
    }
    for (let i = 0; i < uniqSp.length; i++) {
      const ra = rAlws[i];
      if (!ra || !ra.success || !RE_WORD.test(String(ra.returnData || ""))) {
        return { ok: false, error: "该合约不支持标准 ERC-20 allowance 查询或节点返回异常" };
      }
      alwMap.set(uniqSp[i], BigInt(ra.returnData));
    }
  } else {
    const calls = [
      { method: "eth_call", params: [{ to: tokenAddr, data: SEL_SYMBOL }, "latest"] },
      { method: "eth_call", params: [{ to: tokenAddr, data: SEL_DECIMALS }, "latest"] },
      { method: "eth_call", params: [{ to: tokenAddr, data: SEL_BALANCE_OF + ownerPad }, "latest"] },
      ...uniqSp.map((sp) => ({ method: "eth_call", params: [{ to: tokenAddr, data: SEL_ALLOWANCE + ownerPad + pad32(sp) }, "latest"] })),
    ];
    const br = await anubisBatchSmall(calls, 4800);
    if (!br.ok) return { ok: false, error: "节点查询超时（" + br.error + "），请重试" };
    const [rSym, rDec, rBal, ...rAlws] = br.items;
    if (!rBal || rBal.error || !RE_WORD.test(String(rBal.result || ""))) {
      return { ok: false, error: "该合约不支持标准 ERC-20 balanceOf / allowance 查询" };
    }
    balBi = BigInt(rBal.result);
    if (rSym && !rSym.error) sym = cleanSym(decodeAbiSymbol(rSym.result), 20);
    if (rDec && !rDec.error && RE_WORD.test(String(rDec.result || ""))) {
      const dv = Number(BigInt(rDec.result));
      if (Number.isInteger(dv) && dv >= 0 && dv <= 36) { dec = dv; decKnown = true; }
    }
    for (let i = 0; i < uniqSp.length; i++) {
      const ra = rAlws[i];
      if (!ra || ra.error || !RE_WORD.test(String(ra.result || ""))) {
        return { ok: false, error: "该合约不支持标准 ERC-20 allowance 查询或节点返回异常" };
      }
      alwMap.set(uniqSp[i], BigInt(ra.result));
    }
  }

  if (!sym) sym = "TOKEN-" + tokenAddr.slice(2, 6).toUpperCase();
  const balFmt = decKnown ? formatUnits(balBi, dec, 4) : (balBi.toString() + " (raw)");
  const items = [];
  for (const sp of uniqSp) {
    const alwBi = alwMap.get(sp) || 0n;
    if (alwBi > 0n) {
      const cls = classifySpender(chain.key, sp, null);
      const unlimited = isUnlimitedAllowance(alwBi, dec, decKnown);
      items.push({
        chain: chain.key,
        chainId: chain.id,
        chainHex: chain.hex,
        chainName: chain.name,
        gas: chain.gas,
        gasKnown: gasOk,
        gasBal,
        hasGas,
        scanTx: chain.scanTx,
        internalScan: Boolean(chain.internalScan),
        kind: "erc20",
        tokenSym: sym,
        tokenAddr,
        tokenDec: decKnown ? dec : null,
        balKnown: true,
        balRaw: balBi.toString(),
        balFmt,
        hasBalance: balBi > 0n,
        spenderAddr: sp,
        spenderName: cls.name,
        tier: cls.tier,
        badge: cls.badge,
        severity: cls.tier === "critical" ? "critical" : (cls.tier === "unknown" ? "medium" : "safe"),
        note: cls.reason,
        allowanceRaw: alwBi.toString(),
        allowanceFmt: unlimited ? "无限授权" : (decKnown ? formatUnits(alwBi, dec, 4) : (alwBi.toString() + " (raw)")),
        unlimited,
        custom: true,
      });
    }
  }

  return {
    ok: true,
    mode: "custom",
    chain: chain.key,
    chainName: chain.name,
    tokenAddr,
    tokenSym: sym,
    tokenDec: decKnown ? dec : null,
    balFmt,
    items,
    risks: items,
  };
}

function tierRank(t) {
  return t === "critical" ? 0 : (t === "unknown" ? 1 : (t === "official" ? 2 : 3));
}

function sortItems(list) {
  return list.sort((x, y) => {
    const tr = tierRank(x.tier) - tierRank(y.tier);
    if (tr !== 0) return tr;
    if (Boolean(x.hasBalance) !== Boolean(y.hasBalance)) return x.hasBalance ? -1 : 1;
    if (Boolean(x.unlimited) !== Boolean(y.unlimited)) return x.unlimited ? -1 : 1;
    return CHAIN_ORDER.indexOf(x.chain) - CHAIN_ORDER.indexOf(y.chain);
  });
}

export async function onRequestGet(context) {
  const ip = clientIp(context.request);
  if (!checkRateLimit(ip)) {
    return json({ ok: false, error: "检测过于频繁，请稍等片刻再试" }, 429);
  }
  const u = new URL(context.request.url);
  const rawA = String(u.searchParams.get("a") || "").trim();
  const chainParam = low(u.searchParams.get("chain") || "");
  const tokenParam = low(u.searchParams.get("token") || "");
  const spenderParam = low(u.searchParams.get("spender") || "");
  const modeParam = low(u.searchParams.get("mode") || "");
  const kindParam = low(u.searchParams.get("kind") || "");
  const tokenIdParam = String(u.searchParams.get("tokenId") || "").trim();

  if (!rawA) {
    return json({ ok: false, error: "请输入 0x 钱包地址或 .ailgns 域名" }, 400);
  }
  if (chainParam && !Object.prototype.hasOwnProperty.call(REVOKE_CHAINS, chainParam)) {
    return json({ ok: false, error: "不支持的公链参数" }, 400);
  }

  let owner = "";
  let domain = "";
  if (isAddr(rawA)) {
    owner = low(rawA);
  } else {
    const r = await resolveAilgnsName(rawA);
    if (!r.ok) return json({ ok: false, error: r.error }, 400);
    owner = r.addr;
    domain = r.domain;
  }

  // 仅解析域名给前端一次（避免 7 条单链请求重复解析域名）
  if (modeParam === "resolve") {
    return json({ ok: true, mode: "resolve", addr: owner, domain, at: Date.now() });
  }

  // 单独复核某链 EIP-7702 状态
  if (modeParam === "7702") {
    if (!chainParam) return json({ ok: false, error: "请指定公链" }, 400);
    const ch = REVOKE_CHAINS[chainParam];
    const e7702 = await checkEip7702(ch, owner, context.env);
    if (!e7702.ok) return json({ ok: false, error: "节点查询超时（" + e7702.error + "）" }, 502);
    return json({ ok: true, mode: "7702", addr: owner, domain, chain: ch.key, eip7702: e7702, at: Date.now() });
  }

  // 自定义代币补查 / 单对精确复核归零
  if (tokenParam) {
    if (!chainParam) return json({ ok: false, error: "请指定公链" }, 400);
    const ch = REVOKE_CHAINS[chainParam];
    if (!isAddr(tokenParam)) return json({ ok: false, error: "请输入有效的 0x 开头 42 位代币合约地址" }, 400);
    if (spenderParam && !isAddr(spenderParam)) return json({ ok: false, error: "无效的授权对象合约地址" }, 400);
    const res = await scanCustomOrVerify(ch, owner, tokenParam, spenderParam, kindParam, tokenIdParam);
    if (!res.ok) return json({ ok: false, error: res.error }, 502);
    return json({ ok: true, addr: owner, domain, ...res, at: Date.now() });
  }

  // 单链（推荐，前端 7 链独立并发流式拉取）或全 7 链扫描
  const targetKeys = chainParam ? [chainParam] : CHAIN_ORDER;
  const results = await Promise.all(targetKeys.map((k) => {
    const ch = REVOKE_CHAINS[k];
    return k === "anubis" ? scanAnubisChain(owner, context.env) : scanExternalChain(ch, owner, context.env);
  }));

  const allItems = [];
  const delegations = [];
  const chains = [];
  let failedChains = 0;
  let totalChecked = 0;

  for (const r of results) {
    if (!r.ok) failedChains++;
    totalChecked += r.checked || 0;
    const chItems = Array.isArray(r.items) ? r.items : [];
    const chTokCrit = chItems.filter((x) => x.tier === "critical").length;
    const chBad7702 = Boolean(r.eip7702 && r.eip7702.active && r.eip7702.tier === "critical");
    const chCrit = chTokCrit + (chBad7702 ? 1 : 0);
    const chUnk = chItems.filter((x) => x.tier === "unknown").length;
    const chOff = chItems.filter((x) => x.tier === "official" || x.tier === "ours").length;
    if (r.eip7702 && r.eip7702.active) delegations.push(r.eip7702);
    chains.push({
      chain: r.chain,
      chainId: r.chainId,
      chainHex: r.chainHex,
      chainName: r.chainName,
      gas: r.gas,
      gasKnown: !!r.gasKnown,
      gasBal: r.gasBal || "",
      hasGas: !!r.hasGas,
      ok: Boolean(r.ok),
      error: r.error || "",
      warning: r.warning || "",
      discovery: r.discovery || "",
      discoveryComplete: r.discoveryComplete === true,
      verificationComplete: r.verificationComplete === true,
      partialDiscovery: Boolean(r.partialDiscovery),
      failedChecks: r.failedChecks || 0,
      coverage: r.coverage || null,
      checked: r.checked || 0,
      totalCount: chItems.length,
      tokenCriticalCount: chTokCrit,
      criticalCount: chCrit,
      unknownCount: chUnk,
      officialCount: chOff,
      has7702: Boolean(r.eip7702 && r.eip7702.active),
      bad7702: chBad7702,
      riskCount: chCrit,
    });
    allItems.push(...chItems);
  }

  sortItems(allItems);
  delegations.sort((a, b) => (a.tier === "critical" ? 0 : 1) - (b.tier === "critical" ? 0 : 1));

  const criticalItems = allItems.filter((x) => x.tier === "critical");
  const unknownItems = allItems.filter((x) => x.tier === "unknown");
  const officialItems = allItems.filter((x) => x.tier === "official" || x.tier === "ours");
  const bad7702Count = delegations.filter((d) => d.tier === "critical").length;
  const criticalTotal = criticalItems.length + bad7702Count;
  const urgentCount = criticalItems.filter((x) => x.hasBalance).length + bad7702Count;
  const partialChains = results.filter((r) => r.ok && (r.partialDiscovery || r.discoveryComplete === false || r.verificationComplete === false)).length;
  const scanComplete = failedChains === 0 && partialChains === 0;
  const safe = scanComplete && criticalTotal === 0 && unknownItems.length === 0;

  return json({
    ok: true,
    mode: targetKeys.length === 1 ? "single" : "full",
    addr: owner,
    domain,
    chains,
    delegations,
    items: allItems,
    // 兼容字段：仅含高危项
    risks: criticalItems,
    summary: {
      totalChains: targetKeys.length,
      okChains: targetKeys.length - failedChains,
      failedChains,
      partialChains,
      scanComplete,
      totalChecked,
      totalApprovals: allItems.length,
      criticalCount: criticalTotal,
      criticalTokenCount: criticalItems.length,
      bad7702Count,
      delegationCount: delegations.length,
      unknownCount: unknownItems.length,
      officialCount: officialItems.length,
      riskCount: criticalTotal,
      urgentCount,
      safe,
    },
    at: Date.now(),
  });
}
