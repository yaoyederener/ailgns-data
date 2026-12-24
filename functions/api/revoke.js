// 🛡️ 多链高危授权实时检测接口（Butter Network Router V3.0 / V3.1 专项 + 任意代币补查）
// 纯只读链上核验，不碰私钥、不存隐私、不收任何费用；某链全部 RPC 失败或单项异常时严格返回 ok:false（绝不伪装安全）
import { RPCS } from "../../lib/teamlib.js";
import { clientIp } from "../../lib/clientip.js";

const NAMES_AILGNS = "0xbc408e9d7350967e7247c917a086cb4ece0ed988";
const SEL_ID_OF = "0x5fd846f2";
const SEL_OWNER_OF = "0x6352211e";
const SEL_EXPIRES = "0xcb52c823";
const SEL_BALANCE_OF = "0x70a08231";
const SEL_ALLOWANCE = "0xdd62ed3e";
const SEL_SYMBOL = "0x95d89b41";
const SEL_DECIMALS = "0x313ce567";

const RE_ADDR = /^0x[0-9a-f]{40}$/;
const RE_WORD = /^0x[0-9a-f]{64}$/i;
const UNLIMITED_RAW_FLOOR = 1n << 200n;
const UNLIMITED_WHOLE_TOKENS = 1000000000000n; // >= 1万亿枚整币视为无限授权

function isUnlimitedAllowance(alwBi, dec, decKnown) {
  if (alwBi >= UNLIMITED_RAW_FLOOR) return true;
  if (decKnown && Number.isInteger(dec) && dec >= 0 && dec <= 36) {
    return alwBi >= (10n ** BigInt(dec)) * UNLIMITED_WHOLE_TOKENS;
  }
  return false;
}

// 轻量单实例每分钟 IP 限流（保护公共 RPC，不缓存结果以免干扰撤销复查，且强制有界防内存膨胀）
const RL_WINDOW_MS = 60000;
const RL_MAX_PER_MIN = 30;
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

export const BUTTER_SPENDERS = [
  {
    id: "butter_v30",
    name: "Butter Network Router V3.0",
    addr: "0xee030ec6f4307411607e55acd08e628ae6655b86",
    severity: "critical",
    note: "2026-12-24 已遭黑客利用旧代币授权盗币 · 必须立即撤销",
  },
  {
    id: "butter_v31",
    name: "Butter Network Router V3.1",
    addr: "0xee0319cf0bca5d09333f9f6277743e8de31bd69a",
    severity: "high",
    note: "同协议 Router V3.1 历史授权 · 建议一并撤销清理",
  },
];

export const REVOKE_CHAINS = {
  polygon: {
    key: "polygon",
    id: 137,
    hex: "0x89",
    name: "Polygon",
    gas: "POL",
    scanTx: "https://polygonscan.com/tx/",
    rpcs: ["https://polygon-bor-rpc.publicnode.com", "https://polygon.drpc.org", "https://1rpc.io/matic"],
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
    rpcs: ["https://bsc-rpc.publicnode.com", "https://bsc.drpc.org", "https://bsc-dataseed.binance.org"],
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
    rpcs: ["https://ethereum-rpc.publicnode.com", "https://eth.drpc.org", "https://1rpc.io/eth"],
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
    rpcs: ["https://arbitrum-one-rpc.publicnode.com", "https://arbitrum.drpc.org", "https://arb1.arbitrum.io/rpc"],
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
    rpcs: ["https://base-rpc.publicnode.com", "https://base.drpc.org", "https://mainnet.base.org"],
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
    rpcs: ["https://optimism-rpc.publicnode.com", "https://optimism.drpc.org", "https://mainnet.optimism.io"],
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

const CHAIN_ORDER = ["polygon", "bsc", "ethereum", "arbitrum", "base", "optimism"];

const low = (s) => String(s || "").trim().toLowerCase();
const isAddr = (s) => RE_ADDR.test(low(s));
const pad32 = (a) => low(a).replace(/^0x/, "").padStart(64, "0");

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store, max-age=0",
    },
  });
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

function isRevertError(errObj) {
  const msg = String((errObj && errObj.message) || "");
  return /revert|invalid opcode|out of gas/i.test(msg);
}

async function rpcBatchTry(rpcs, calls, timeoutMs = 5500, opts = {}) {
  let lastErr = "RPC_TIMEOUT";
  const allowItemRevert = Boolean(opts && opts.allowItemRevert);
  const payload = JSON.stringify(calls.map((c, i) => ({
    jsonrpc: "2.0",
    id: i,
    method: c.method || "eth_call",
    params: c.params,
  })));
  for (const url of rpcs) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json", "user-agent": "Mozilla/5.0" },
        body: payload,
        signal: ctrl.signal,
      });
      if (!r.ok) {
        lastErr = "HTTP_" + r.status;
        continue;
      }
      const j = await r.json();
      if (!Array.isArray(j) || j.length !== calls.length) {
        lastErr = "BAD_BATCH_LEN";
        continue;
      }
      const ordered = new Array(calls.length).fill(null);
      let bad = false;
      let filled = 0;
      for (const item of j) {
        if (!item || !Number.isInteger(item.id) || item.id < 0 || item.id >= calls.length || ordered[item.id] !== null) {
          bad = true;
          break;
        }
        ordered[item.id] = item;
        filled++;
      }
      if (bad || filled !== calls.length) {
        lastErr = "BAD_BATCH_ID";
        continue;
      }
      // 节点级限流/批量报错（非合约 revert）时自动切换下一备用 RPC
      let nodeErrs = 0;
      for (let i = 0; i < ordered.length; i++) {
        if (ordered[i].error && !(allowItemRevert && isRevertError(ordered[i].error))) {
          nodeErrs++;
        }
      }
      if (nodeErrs > 0) {
        lastErr = "RPC_ITEM_ERR_" + nodeErrs;
        continue;
      }
      return { ok: true, rpc: url, items: ordered };
    } catch (e) {
      lastErr = (e && e.name === "AbortError") ? "TIMEOUT" : String((e && e.message) || e || "FETCH_ERR").slice(0, 48);
    } finally {
      clearTimeout(timer);
    }
  }
  return { ok: false, error: lastErr };
}

async function resolveAilgnsName(rawInput) {
  const s = String(rawInput || "").trim();
  const m = s.match(/^([^\s./@]+)\.ailgns$/i);
  if (!m) return { ok: false, error: "请输入有效的 0x 开头 42 位钱包地址，或已注册的 .ailgns 域名" };
  const label = m[1].toLowerCase();
  if (label.length > 64) return { ok: false, error: "域名格式过长" };
  const idRes = await rpcBatchTry(RPCS, [{
    method: "eth_call",
    params: [{ to: NAMES_AILGNS, data: SEL_ID_OF + encodeAbiStr(label) }, "latest"],
  }], 5000, { allowItemRevert: true });
  if (!idRes.ok) return { ok: false, error: "链上域名节点繁忙，请直接粘贴 0x 钱包地址重试" };
  const it0 = idRes.items[0];
  if (!it0 || it0.error || !RE_WORD.test(String(it0.result || ""))) {
    return { ok: false, error: "未查到该 .ailgns 域名，请核对拼写或直接粘贴 0x 钱包地址" };
  }
  const tid = BigInt(it0.result);
  if (tid === 0n) return { ok: false, error: "该 .ailgns 域名尚未注册" };
  const idHex = it0.result.slice(2).toLowerCase();
  const ownRes = await rpcBatchTry(RPCS, [
    { method: "eth_call", params: [{ to: NAMES_AILGNS, data: SEL_OWNER_OF + idHex }, "latest"] },
    { method: "eth_call", params: [{ to: NAMES_AILGNS, data: SEL_EXPIRES + idHex }, "latest"] },
  ], 5000, { allowItemRevert: true });
  if (!ownRes.ok) return { ok: false, error: "链上核验域名归属繁忙，请直接粘贴 0x 地址" };
  const owIt = ownRes.items[0];
  const exIt = ownRes.items[1];
  if (!owIt || owIt.error || !RE_WORD.test(String(owIt.result || ""))) {
    return { ok: false, error: "该 .ailgns 域名已失效或已销毁，请直接输入 0x 钱包地址" };
  }
  // 严格校验 expires（查询失败或格式异常时 fail-closed，不视为未过期）
  if (!exIt || exIt.error || !RE_WORD.test(String(exIt.result || ""))) {
    return { ok: false, error: "链上核验域名有效期失败，请直接输入 0x 钱包地址重试" };
  }
  const expSec = Number(BigInt(exIt.result));
  if (!(expSec > 0) || expSec * 1000 <= Date.now()) {
    return { ok: false, error: "该 .ailgns 域名已过期，请直接输入 0x 钱包地址" };
  }
  const owner = "0x" + owIt.result.slice(-40).toLowerCase();
  if (!isAddr(owner) || owner === "0x0000000000000000000000000000000000000000" || owner === "0x000000000000000000000000000000000000dead") {
    return { ok: false, error: "该 .ailgns 域名已销毁或未指向有效钱包" };
  }
  return { ok: true, addr: owner, domain: label + ".ailgns" };
}

async function scanOneChain(chain, owner) {
  const ownerPad = pad32(owner);
  const calls = [];
  calls.push({ method: "eth_getBalance", params: [owner, "latest"] });
  for (const tok of chain.tokens) {
    calls.push({ method: "eth_call", params: [{ to: tok.addr, data: SEL_BALANCE_OF + ownerPad }, "latest"] });
    for (const sp of BUTTER_SPENDERS) {
      calls.push({ method: "eth_call", params: [{ to: tok.addr, data: SEL_ALLOWANCE + ownerPad + pad32(sp.addr) }, "latest"] });
    }
  }
  const res = await rpcBatchTry(chain.rpcs, calls, 5500);
  if (!res.ok) {
    return {
      chain: chain.key,
      chainId: chain.id,
      chainHex: chain.hex,
      chainName: chain.name,
      gas: chain.gas,
      gasKnown: false,
      gasBal: "",
      hasGas: false,
      ok: false,
      error: res.error,
      checked: 0,
      riskCount: 0,
      risks: [],
    };
  }
  const items = res.items;
  const gasOk = Boolean(items[0] && !items[0].error && typeof items[0].result === "string" && /^0x[0-9a-f]+$/i.test(items[0].result));
  const gasWei = gasOk ? BigInt(items[0].result) : 0n;
  const risks = [];
  let checked = 0;
  let failedCalls = gasOk ? 0 : 1;
  let idx = 1;
  for (const tok of chain.tokens) {
    const balIt = items[idx++];
    const balOk = Boolean(balIt && !balIt.error && RE_WORD.test(String(balIt.result || "")));
    const balBi = balOk ? BigInt(balIt.result) : 0n;
    if (!balOk) failedCalls++;
    for (const sp of BUTTER_SPENDERS) {
      const alwIt = items[idx++];
      const alwOk = Boolean(alwIt && !alwIt.error && RE_WORD.test(String(alwIt.result || "")));
      if (!alwOk) {
        failedCalls++;
        continue;
      }
      checked++;
      const alwBi = BigInt(alwIt.result);
      if (alwBi > 0n) {
        const unlimited = isUnlimitedAllowance(alwBi, tok.dec, true);
        risks.push({
          chain: chain.key,
          chainId: chain.id,
          chainHex: chain.hex,
          chainName: chain.name,
          gas: chain.gas,
          gasKnown: gasOk,
          gasBal: gasOk ? formatUnits(gasWei, 18, 5) : "",
          hasGas: gasOk && gasWei > 0n,
          scanTx: chain.scanTx,
          tokenSym: tok.sym,
          tokenAddr: tok.addr,
          tokenDec: tok.dec,
          balKnown: balOk,
          balRaw: balOk ? balBi.toString() : "",
          balFmt: balOk ? formatUnits(balBi, tok.dec, 4) : "未知",
          hasBalance: balOk && balBi > 0n,
          spenderId: sp.id,
          spenderName: sp.name,
          spenderAddr: sp.addr,
          severity: sp.severity,
          note: sp.note,
          allowanceRaw: alwBi.toString(),
          allowanceFmt: unlimited ? "无限授权" : formatUnits(alwBi, tok.dec, 4),
          unlimited,
        });
      }
    }
  }
  const allOk = failedCalls === 0;
  return {
    chain: chain.key,
    chainId: chain.id,
    chainHex: chain.hex,
    chainName: chain.name,
    gas: chain.gas,
    gasKnown: gasOk,
    gasBal: gasOk ? formatUnits(gasWei, 18, 5) : "",
    hasGas: gasOk && gasWei > 0n,
    ok: allOk,
    error: allOk ? "" : `PARTIAL_${failedCalls}_CALLS_FAILED`,
    checked,
    riskCount: risks.length,
    risks,
  };
}

async function scanCustomToken(chain, owner, tokenAddr) {
  const ownerPad = pad32(owner);
  const calls = [
    { method: "eth_getCode", params: [tokenAddr, "latest"] },
    { method: "eth_getBalance", params: [owner, "latest"] },
    { method: "eth_call", params: [{ to: tokenAddr, data: SEL_SYMBOL }, "latest"] },
    { method: "eth_call", params: [{ to: tokenAddr, data: SEL_DECIMALS }, "latest"] },
    { method: "eth_call", params: [{ to: tokenAddr, data: SEL_BALANCE_OF + ownerPad }, "latest"] },
    { method: "eth_call", params: [{ to: tokenAddr, data: SEL_ALLOWANCE + ownerPad + pad32(BUTTER_SPENDERS[0].addr) }, "latest"] },
    { method: "eth_call", params: [{ to: tokenAddr, data: SEL_ALLOWANCE + ownerPad + pad32(BUTTER_SPENDERS[1].addr) }, "latest"] },
  ];
  const res = await rpcBatchTry(chain.rpcs, calls, 6000, { allowItemRevert: true });
  if (!res.ok) return { ok: false, error: "节点查询超时（" + res.error + "），请重试" };
  const [codeIt, gasIt, symIt, decIt, balIt, a0It, a1It] = res.items;
  const code = String((codeIt && codeIt.result) || "");
  if (!code || code === "0x" || code.length <= 2) {
    return { ok: false, error: "该地址在 " + chain.name + " 上不是合约地址，请核对公链与代币合约" };
  }
  const gasOk = Boolean(gasIt && !gasIt.error && /^0x[0-9a-f]+$/i.test(String(gasIt.result || "")));
  const gasWei = gasOk ? BigInt(gasIt.result) : 0n;
  const sym = (symIt && !symIt.error ? decodeAbiSymbol(symIt.result) : "") || ("TOKEN-" + tokenAddr.slice(2, 6).toUpperCase());
  let decKnown = false;
  let dec = 0;
  if (decIt && !decIt.error && RE_WORD.test(String(decIt.result || ""))) {
    const dv = Number(BigInt(decIt.result));
    if (Number.isInteger(dv) && dv >= 0 && dv <= 36) {
      dec = dv;
      decKnown = true;
    }
  }
  if (!balIt || balIt.error || !RE_WORD.test(String(balIt.result || "")) || !a0It || a0It.error || !RE_WORD.test(String(a0It.result || "")) || !a1It || a1It.error || !RE_WORD.test(String(a1It.result || ""))) {
    return { ok: false, error: "该合约不支持标准 ERC-20 allowance 查询或节点返回异常" };
  }
  const balBi = BigInt(balIt.result);
  const balFmt = decKnown ? formatUnits(balBi, dec, 4) : (balBi.toString() + " (raw)");
  const alws = [BigInt(a0It.result), BigInt(a1It.result)];
  const risks = [];
  for (let i = 0; i < BUTTER_SPENDERS.length; i++) {
    const sp = BUTTER_SPENDERS[i];
    const alwBi = alws[i];
    if (alwBi > 0n) {
      const unlimited = isUnlimitedAllowance(alwBi, dec, decKnown);
      risks.push({
        chain: chain.key,
        chainId: chain.id,
        chainHex: chain.hex,
        chainName: chain.name,
        gas: chain.gas,
        gasKnown: gasOk,
        gasBal: gasOk ? formatUnits(gasWei, 18, 5) : "",
        hasGas: gasOk && gasWei > 0n,
        scanTx: chain.scanTx,
        tokenSym: sym,
        tokenAddr,
        tokenDec: decKnown ? dec : null,
        balKnown: true,
        balRaw: balBi.toString(),
        balFmt,
        hasBalance: balBi > 0n,
        spenderId: sp.id,
        spenderName: sp.name,
        spenderAddr: sp.addr,
        severity: sp.severity,
        note: sp.note,
        allowanceRaw: alwBi.toString(),
        allowanceFmt: unlimited ? "无限授权" : (decKnown ? formatUnits(alwBi, dec, 4) : (alwBi.toString() + " (raw)")),
        unlimited,
        custom: true,
      });
    }
  }
  return {
    ok: true,
    chain: chain.key,
    chainName: chain.name,
    tokenAddr,
    tokenSym: sym,
    tokenDec: decKnown ? dec : null,
    balFmt,
    risks,
  };
}

export async function onRequestGet(context) {
  const ip = clientIp(context.request);
  if (!checkRateLimit(ip)) {
    return json({ ok: false, error: "检测过于频繁，请稍等 1 分钟再试" }, 429);
  }
  const u = new URL(context.request.url);
  const rawA = String(u.searchParams.get("a") || "").trim();
  const chainParam = low(u.searchParams.get("chain") || "");
  const tokenParam = low(u.searchParams.get("token") || "");

  if (!rawA) {
    return json({ ok: false, error: "请输入 0x 钱包地址或 .ailgns 域名" }, 400);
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

  if (tokenParam) {
    const ch = REVOKE_CHAINS[chainParam];
    if (!ch) return json({ ok: false, error: "不支持的公链（仅支持 Polygon / BSC / Ethereum / Arbitrum / Base / Optimism）" }, 400);
    if (!isAddr(tokenParam)) return json({ ok: false, error: "请输入有效的 0x 开头 42 位代币合约地址" }, 400);
    const customRes = await scanCustomToken(ch, owner, tokenParam);
    if (!customRes.ok) return json({ ok: false, error: customRes.error }, 502);
    return json({
      ok: true,
      mode: "custom",
      addr: owner,
      domain,
      ...customRes,
      at: Date.now(),
    });
  }

  const targetKeys = (chainParam && REVOKE_CHAINS[chainParam]) ? [chainParam] : CHAIN_ORDER;
  const results = await Promise.all(targetKeys.map((k) => scanOneChain(REVOKE_CHAINS[k], owner)));

  const allRisks = [];
  const chains = [];
  let failedChains = 0;
  let totalChecked = 0;
  for (const r of results) {
    if (!r.ok) failedChains++;
    totalChecked += r.checked || 0;
    chains.push({
      chain: r.chain,
      chainId: r.chainId,
      chainHex: r.chainHex,
      chainName: r.chainName,
      gas: r.gas,
      gasKnown: !!r.gasKnown,
      gasBal: r.gasBal || "",
      hasGas: !!r.hasGas,
      ok: r.ok,
      error: r.error || "",
      checked: r.checked || 0,
      riskCount: r.risks ? r.risks.length : 0,
    });
    if (Array.isArray(r.risks)) allRisks.push(...r.risks);
  }

  allRisks.sort((x, y) => {
    if (x.hasBalance !== y.hasBalance) return x.hasBalance ? -1 : 1;
    if (x.severity !== y.severity) return x.severity === "critical" ? -1 : 1;
    if (x.unlimited !== y.unlimited) return x.unlimited ? -1 : 1;
    return CHAIN_ORDER.indexOf(x.chain) - CHAIN_ORDER.indexOf(y.chain);
  });

  const urgentCount = allRisks.filter((x) => x.hasBalance).length;

  return json({
    ok: true,
    mode: targetKeys.length === 1 ? "single" : "full",
    addr: owner,
    domain,
    spenders: BUTTER_SPENDERS,
    anubisSafe: true,
    chains,
    risks: allRisks,
    summary: {
      totalChains: targetKeys.length,
      okChains: targetKeys.length - failedChains,
      failedChains,
      totalChecked,
      riskCount: allRisks.length,
      urgentCount,
      safe: failedChains === 0 && allRisks.length === 0,
    },
    at: Date.now(),
  });
}
