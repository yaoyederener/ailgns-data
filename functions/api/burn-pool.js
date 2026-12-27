// 🔥 11:59 LGNS 销毁反垄断散户拼车池 API（/api/burn-pool）
// 核心安全原则（已按 L2 六核红蓝盲审全量加固）：
//   1. 严格零私钥：原始报文与递归解析键双层拦截任何私钥/助记词字段；仅接收本地离线签名器生成的 3 条加密授权串；
//   2. 服务端三重密码学验签 + 规范十进制 uint256 归一化：全部大整数以十进制字符串持久化，拒绝不安全 JSON Number 与畸形字段；
//   3. 严格单向状态机（queued -> canceled 或 queued -> claimed -> won/failed/skipped）+ 开闸前 90 秒统一封窗（submit/cancel 同步拦截）；
//   4. 严格单密钥请求头鉴权（仅认 env.BURN7702_KEY + x-burn-key，禁止 URL query 与旁路密钥），env 固化合约地址禁止被 KV 覆盖；
//   5. 链上读取默认优先 Anubis 官方 RPC 且批量子项任一失败立即容灾切换，绝不将失败空值静默转 0。
import * as secp from "../../lib/vendor/secp256k1.js";
import { keccak256, recoverAddress } from "../../lib/evmsig.js";
import { RPCS } from "../../lib/teamlib.js";

const CHAIN_ID = 6714n;
const ZERO_ADDR = "0x0000000000000000000000000000000000000000";
const LGNS = "0x4d1d808a081fdac440703b3765fc61f8028c06b8";
const LEDGER = "0x9e68f61e2615cc1d2c4a2d0026bfc1ebfdf68c1b";
const GATE = "0xb975fd9b03ff440d6a43a52a7f072154cb520a4b";
const CLOCK = "0x6c5352e15a8327c3f44898fe220100edc2989c58";
const FIXED_LGNS = 500000000000n;
const MAX_WINDOW_SEC = 15n;
const MAX_BILLED_GAS = 280000n;
const MIN_GAS_PRICE_WEI = 500000n * 1000000000n;       // 50 万 gwei 防低价毒化底线
const HARD_MAX_GAS_PRICE = 3000000n * 1000000000n;     // 300 万 gwei 合约硬顶
const MIN_TOTAL_COST_WEI = 50n * 1000000000000000000n; // 50 DAI 最低合理封顶
const HARD_MAX_SUCCESS_FEE = 10n * 1000000000000000000n;
const CUTOFF_BEFORE_OPEN_SEC = 90;                     // 开闸前 90 秒（11:57:30）停止入队与撤单
const CLAIM_EARLIEST_BEFORE_OPEN_SEC = 35;             // 最早开闸前 35 秒（11:58:25）允许认领，为 KV 最终一致留足 55 秒缓冲
const COMPETITIVE_FLOOR_BPS = 9500n;                   // 与守护进程对齐的 95% 市场中位底线
const MAX_BATCH_SIZE = 55;
const SECP256K1N_HALF = 0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0n;
const UINT256_MAX = (1n << 256n) - 1n;
const SIGNER_SHA256_DEFAULT = "0c391589e10fb5234c5ee68a07daddfef4995ac1e2b1b2f16ec6e03e759f851b";

const DEFAULT_BATTLE_STATS = {
  updatedAt: 1798387200000,
  source: "onchain-verified",
  days: [
    { day: 86, date: "2026-12-23", openBlock: 22371466, spanSec: 2, totalSlots: 400, batchWon: 398, soloWon: 2, soloFail: 82, maxSoloFailGwei: 728889, minWinGwei: 684434, medWinGwei: 778226, maxWinGwei: 852789 },
    { day: 87, date: "2026-12-24", openBlock: 22457835, spanSec: 1, totalSlots: 400, batchWon: 393, soloWon: 7, soloFail: 135, maxSoloFailGwei: 766666, minWinGwei: 3030, medWinGwei: 804688, maxWinGwei: 900000 },
    { day: 88, date: "2026-12-25", openBlock: 22544207, spanSec: 2, totalSlots: 400, batchWon: 397, soloWon: 3, soloFail: 137, maxSoloFailGwei: 776555, minWinGwei: 790000, medWinGwei: 882789, maxWinGwei: 968000 },
    { day: 89, date: "2026-12-26", openBlock: 22630575, spanSec: 2, totalSlots: 400, batchWon: 397, soloWon: 3, soloFail: 146, maxSoloFailGwei: 799822, minWinGwei: 300000, medWinGwei: 966666, maxWinGwei: 1050093 },
    { day: 90, date: "2026-12-27", openBlock: 22716940, spanSec: 1, totalSlots: 400, batchWon: 400, soloWon: 0, soloFail: 138, maxSoloFailGwei: 911111, minWinGwei: 1001121, medWinGwei: 1202099, maxWinGwei: 1202099 },
  ],
};

const TPREFIX = "bp:t:";
const CFG_KEY = "bp:cfg";
const STATS_KEY = "bp:stats";
const RUNS_KEY = "bp:runs";
const TICKET_TTL = 7 * 86400;

const enc = new TextEncoder();
const isAddr = (a) => typeof a === "string" && /^0x[0-9a-fA-F]{40}$/.test(a);
const isHex32 = (h) => typeof h === "string" && /^0x[0-9a-fA-F]{64}$/.test(h);
const toHex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const fromHex = (h) => {
  const s = String(h || "").replace(/^0x/i, "");
  if (s.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(s)) throw new Error("bad hex");
  const out = new Uint8Array(s.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(s.slice(i * 2, i * 2 + 2), 16);
  return out;
};
const concat = (...arrs) => {
  const len = arrs.reduce((s, a) => s + a.length, 0);
  const out = new Uint8Array(len);
  let off = 0;
  for (const a of arrs) { out.set(a, off); off += a.length; }
  return out;
};
const u256Bytes = (n) => {
  const v = BigInt(n);
  if (v < 0n || v > UINT256_MAX) throw new Error("uint256 overflow");
  return fromHex(v.toString(16).padStart(64, "0"));
};
const addrWord = (a) => fromHex(a.slice(2).toLowerCase().padStart(64, "0"));
const minIntBytes = (n) => {
  const v = BigInt(n);
  if (v < 0n) throw new Error("neg");
  if (v === 0n) return new Uint8Array(0);
  let h = v.toString(16);
  if (h.length % 2) h = "0" + h;
  return fromHex(h);
};
function rlpItem(bytes) {
  if (bytes.length === 1 && bytes[0] < 0x80) return bytes;
  if (bytes.length <= 55) return concat(new Uint8Array([0x80 + bytes.length]), bytes);
  const lb = minIntBytes(bytes.length);
  return concat(new Uint8Array([0xb7 + lb.length]), lb, bytes);
}
function rlpList(items) {
  const payload = concat(...items.map(rlpItem));
  if (payload.length <= 55) return concat(new Uint8Array([0xc0 + payload.length]), payload);
  const lb = minIntBytes(payload.length);
  return concat(new Uint8Array([0xf7 + lb.length]), lb, payload);
}

// 严格规范 uint256 解析：仅允许非负纯十进制字符串或安全整数，拒绝 boolean/null/hex/科学计数/超安全精度 JSON Number
function parseUint256(val, label) {
  if (typeof val === "string") {
    if (!/^[0-9]{1,78}$/.test(val)) throw new Error(label + " 须为规范十进制整数字符串");
    const v = BigInt(val);
    if (v > UINT256_MAX) throw new Error(label + " 超出 uint256 上限");
    return v;
  }
  if (typeof val === "number") {
    if (!Number.isSafeInteger(val) || val < 0) throw new Error(label + " 须为非负安全整数或十进制字符串");
    return BigInt(val);
  }
  throw new Error(label + " 缺失或类型非法");
}

function hasUnsafeRawInteger(rawText) {
  // 检测原始 JSON 中未加引号且长度 >= 16 位的大整数（防 JSON.parse 丢精度）
  const stripped = rawText.replace(/"(?:\\.|[^"\\])*"/g, "\"\"");
  return /(?:[:,\[\s])-?[0-9]{16,}(?=[,\]\}\s]|$)/.test(stripped);
}

function containsSensitiveKey(obj, depth) {
  if (depth > 8 || obj === null || obj === undefined) return false;
  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) if (containsSensitiveKey(obj[i], depth + 1)) return true;
    return false;
  }
  if (typeof obj === "object") {
    const keys = Object.keys(obj);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (/^(privatekey|privkey|mnemonic|seedphrase|secretkey|priv|seed)$/i.test(k.replace(/[_-]/g, ""))) return true;
      if (containsSensitiveKey(obj[k], depth + 1)) return true;
    }
  }
  return false;
}

const EIP712_DOMAIN_TYPEHASH = keccak256(enc.encode("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"));
const DOMAIN_NAME_HASH = keccak256(enc.encode("AiLGNS BurnOnly7702"));
const DOMAIN_VERSION_HASH = keccak256(enc.encode("1"));
const BURN_INTENT_TYPEHASH = keccak256(enc.encode(
  "Burn500Intent(address user,address pool,address delegate,uint256 targetDay,uint256 deadline,uint256 maxGasPriceWei,uint256 maxTotalCostWei,uint256 maxSuccessFeeWei,uint256 intentNonce)"
));

function recoverDigestLowS(digest, yParity, rHex, sHex) {
  if (yParity !== 0 && yParity !== 1) return null;
  if (!isHex32(rHex) || !isHex32(sHex)) return null;
  const r = BigInt(rHex), s = BigInt(sHex);
  if (r <= 0n || s <= 0n || s > SECP256K1N_HALF) return null;
  try {
    const sig = new secp.Signature(r, s).addRecoveryBit(yParity);
    const pub = sig.recoverPublicKey(digest).toRawBytes(false);
    return "0x" + toHex(keccak256(pub.slice(1)).slice(12));
  } catch (e) {
    return null;
  }
}

function verify7702Auth(auth, expAddr) {
  if (!auth || typeof auth !== "object" || Array.isArray(auth)) return { ok: false, err: "授权对象缺失" };
  if (Number(auth.chainId) !== 6714) return { ok: false, err: "chainId 必须为 6714（严禁跨链通用授权）" };
  if (!isAddr(auth.address) || auth.address.toLowerCase() !== expAddr.toLowerCase()) {
    return { ok: false, err: "7702 目标合约地址不匹配白名单" };
  }
  let nonceBig;
  try { nonceBig = parseUint256(auth.nonce, "auth.nonce"); } catch (e) { return { ok: false, err: e.message }; }
  if (nonceBig > 9007199254740990n) return { ok: false, err: "nonce 超出安全范围" };
  const nonce = Number(nonceBig);
  const yParity = Number(auth.yParity);
  const payload = rlpList([minIntBytes(CHAIN_ID), fromHex(auth.address.slice(2).toLowerCase()), minIntBytes(nonceBig)]);
  const digest = keccak256(concat(new Uint8Array([0x05]), payload));
  const signer = recoverDigestLowS(digest, yParity, auth.r, auth.s);
  if (!signer) return { ok: false, err: "7702 签名格式或 low-S 校验失败" };
  return {
    ok: true,
    signer,
    nonce,
    clean: {
      chainId: 6714,
      address: expAddr.toLowerCase(),
      nonce: nonce,
      yParity: yParity,
      r: String(auth.r).toLowerCase(),
      s: String(auth.s).toLowerCase(),
    },
  };
}

function verifyBurnIntent(intent, poolAddr, delegateAddr) {
  if (!intent || typeof intent !== "object" || Array.isArray(intent)) return { ok: false, err: "intent 缺失" };
  if (!isAddr(intent.user)) return { ok: false, err: "user 地址非法" };
  const v = Number(intent.v);
  if (v !== 27 && v !== 28) return { ok: false, err: "EIP-712 v 必须为 27 或 28" };
  let targetDay, deadline, maxGas, maxCost, maxFee, iNonce;
  try {
    targetDay = parseUint256(intent.targetDay, "targetDay");
    deadline = parseUint256(intent.deadline, "deadline");
    maxGas = parseUint256(intent.maxGasPriceWei, "maxGasPriceWei");
    maxCost = parseUint256(intent.maxTotalCostWei, "maxTotalCostWei");
    const rawFee = intent.maxSuccessFeeWei !== undefined ? intent.maxSuccessFeeWei : "0";
    maxFee = parseUint256(rawFee, "maxSuccessFeeWei");
    iNonce = parseUint256(intent.intentNonce, "intentNonce");
  } catch (e) {
    return { ok: false, err: e.message };
  }
  if (targetDay <= 0n || targetDay > 1000000n) return { ok: false, err: "targetDay 非法" };
  if (deadline <= 0n || deadline > 4102444800n) return { ok: false, err: "deadline 非法" };
  if (maxGas < MIN_GAS_PRICE_WEI || maxGas > HARD_MAX_GAS_PRICE) {
    return { ok: false, err: "maxGasPriceWei 须在 50 万 ~ 300 万 gwei 之间" };
  }
  if (maxCost < MIN_TOTAL_COST_WEI) {
    return { ok: false, err: "maxTotalCostWei 最低需设 50 DAI（防低价毒化或押金不足）" };
  }
  if (maxFee > HARD_MAX_SUCCESS_FEE || maxFee > maxCost) {
    return { ok: false, err: "maxSuccessFeeWei 非法或超过 maxTotalCostWei" };
  }
  const domSep = keccak256(concat(
    EIP712_DOMAIN_TYPEHASH, DOMAIN_NAME_HASH, DOMAIN_VERSION_HASH, u256Bytes(CHAIN_ID), addrWord(delegateAddr)
  ));
  const structHash = keccak256(concat(
    BURN_INTENT_TYPEHASH,
    addrWord(intent.user), addrWord(poolAddr), addrWord(delegateAddr),
    u256Bytes(targetDay), u256Bytes(deadline), u256Bytes(maxGas), u256Bytes(maxCost), u256Bytes(maxFee), u256Bytes(iNonce)
  ));
  const digest = keccak256(concat(new Uint8Array([0x19, 0x01]), domSep, structHash));
  const signer = recoverDigestLowS(digest, v - 27, intent.r, intent.s);
  if (!signer || signer !== intent.user.toLowerCase()) return { ok: false, err: "EIP-712 销毁意图验签失败" };
  return {
    ok: true,
    signer,
    targetDay,
    deadline,
    maxGas,
    maxCost,
    maxFee,
    iNonce,
    clean: {
      user: signer,
      targetDay: Number(targetDay),
      deadline: Number(deadline),
      maxGasPriceWei: maxGas.toString(),
      maxTotalCostWei: maxCost.toString(),
      maxSuccessFeeWei: maxFee.toString(),
      intentNonce: iNonce.toString(),
      v: v,
      r: String(intent.r).toLowerCase(),
      s: String(intent.s).toLowerCase(),
    },
  };
}

// 严格批量 RPC（官方 Anubis RPC 默认优先，任一子项报错或缺失立刻抛错切下一个节点，绝不静默填 null/0）
async function rpcBatch(calls) {
  const body = JSON.stringify(calls.map((c, i) => ({ jsonrpc: "2.0", id: i + 1, method: c[0], params: c[1] })));
  let lastErr = "no rpc";
  for (const url of RPCS) {
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
        signal: AbortSignal.timeout(4500),
      });
      if (!r.ok) { lastErr = url + " HTTP " + r.status; continue; }
      const arr = await r.json();
      if (!Array.isArray(arr) || arr.length !== calls.length) {
        lastErr = url + " bad batch len";
        continue;
      }
      const byId = new Map();
      let failed = false;
      for (let i = 0; i < arr.length; i++) {
        const it = arr[i];
        if (!it || it.error || it.result === undefined || it.result === null) {
          lastErr = url + " item err: " + JSON.stringify(it && it.error ? it.error : "missing");
          failed = true;
          break;
        }
        byId.set(it.id, it.result);
      }
      if (failed || byId.size !== calls.length) continue;
      const out = [];
      for (let i = 0; i < calls.length; i++) {
        if (!byId.has(i + 1)) { failed = true; break; }
        out.push(byId.get(i + 1));
      }
      if (!failed) return out;
    } catch (e) {
      lastErr = String((e && e.message) || e);
    }
  }
  throw new Error("Anubis RPC 全部不可用: " + lastErr);
}

const biStrict = (hex, label) => {
  if (typeof hex !== "string" || !/^0x[0-9a-fA-F]+$/.test(hex)) throw new Error("RPC 返回非十六进制: " + label);
  return BigInt(hex);
};
const padAddr = (a) => a.slice(2).toLowerCase().padStart(64, "0");
const padU256 = (n) => BigInt(n).toString(16).padStart(64, "0");
const fnSel = (sig) => "0x" + toHex(keccak256(enc.encode(sig)).slice(0, 4));

const SEL = {
  currentDay:       fnSel("currentDay()"),       // 0x5c9302c9
  currentEpoch:     fnSel("currentEpoch()"),     // 0x76671808
  dayStart:         fnSel("dayStart(uint256)"),  // 0x65b09d2d
  dailyOpensAfter:  fnSel("DAILY_OPENS_AFTER()"),// 0xa4b5c200
  dailyMaxLgns:     fnSel("dailyMaximumLgns()"), // 0x020bb577
  burnedLgnsToday:  fnSel("burnedLgnsToday()"),  // 0xcb9ebaf2
  minimumStake:     fnSel("minimumStake()"),     // 0xec5ffac2
  successFeeWei:    fnSel("successFeeWei()"),    // 0x68caa9cd
  stakeOf:          fnSel("stakeOf(address)"),   // 0x42623360
  balanceOf:        fnSel("balanceOf(address)"), // 0x70a08231
  burnEpochOf:      fnSel("burnEpochOf(address)"),// 0x99e02c2d
  poolBalances:     fnSel("balances(address)"),  // 0x27e235e3
};

async function readChainSchedule(poolAddr) {
  const b1Calls = [
    ["eth_call", [{ to: CLOCK, data: SEL.currentDay }, "latest"]],
    ["eth_call", [{ to: CLOCK, data: SEL.currentEpoch }, "latest"]],
    ["eth_call", [{ to: GATE,  data: SEL.dailyOpensAfter }, "latest"]],
    ["eth_call", [{ to: GATE,  data: SEL.dailyMaxLgns }, "latest"]],
    ["eth_call", [{ to: GATE,  data: SEL.burnedLgnsToday }, "latest"]],
    ["eth_call", [{ to: GATE,  data: SEL.minimumStake }, "latest"]],
    ["eth_getBlockByNumber", ["latest", false]],
  ];
  if (isAddr(poolAddr)) {
    b1Calls.push(["eth_call", [{ to: poolAddr, data: SEL.successFeeWei }, "latest"]]);
  }
  const b1 = await rpcBatch(b1Calls);
  const curDay = biStrict(b1[0], "currentDay");
  const curEpoch = biStrict(b1[1], "currentEpoch");
  const opensAfter = biStrict(b1[2], "DAILY_OPENS_AFTER");
  const dailyMax = biStrict(b1[3], "dailyMaximumLgns");
  const burnedToday = biStrict(b1[4], "burnedLgnsToday");
  const minStake = biStrict(b1[5], "minimumStake");
  if (!b1[6] || typeof b1[6].timestamp !== "string" || typeof b1[6].number !== "string") {
    throw new Error("RPC latest block 字段不完整");
  }
  const blockTs = Number(biStrict(b1[6].timestamp, "block.timestamp"));
  const blockNum = Number(biStrict(b1[6].number, "block.number"));
  const successFeeWei = isAddr(poolAddr) ? biStrict(b1[7], "successFeeWei") : 0n;

  if (curDay <= 0n || opensAfter <= 0n || dailyMax <= 0n) {
    throw new Error("链上 Clock/Gate 参数读取异常");
  }

  const b2 = await rpcBatch([
    ["eth_call", [{ to: CLOCK, data: SEL.dayStart + padU256(curDay) }, "latest"]],
    ["eth_call", [{ to: CLOCK, data: SEL.dayStart + padU256(curDay + 1n) }, "latest"]],
  ]);
  const todayStart = Number(biStrict(b2[0], "dayStart(curDay)"));
  const nextStart = Number(biStrict(b2[1], "dayStart(curDay+1)"));
  const todayOpenTs = todayStart + Number(opensAfter);
  const todayClosed = blockTs > todayOpenTs + Number(MAX_WINDOW_SEC) || burnedToday + FIXED_LGNS > dailyMax;
  const targetDay = todayClosed ? Number(curDay + 1n) : Number(curDay);
  const targetOpenTs = todayClosed ? (nextStart + Number(opensAfter)) : todayOpenTs;
  const remSlotsToday = dailyMax > burnedToday ? Number((dailyMax - burnedToday) / FIXED_LGNS) : 0;

  return {
    blockNum,
    blockTs,
    currentDay: Number(curDay),
    currentEpoch: Number(curEpoch),
    dailyMaxLgns: dailyMax.toString(),
    burnedTodayLgns: burnedToday.toString(),
    remainingSlotsToday: remSlotsToday,
    minimumStakeLgns: minStake.toString(),
    successFeeWei: successFeeWei.toString(),
    todayOpenTs,
    todayClosed,
    targetDay,
    targetOpenTs,
    targetDeadline: targetOpenTs + Number(MAX_WINDOW_SEC),
    cutoffTs: targetOpenTs - CUTOFF_BEFORE_OPEN_SEC,
  };
}

function jres(data, status) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

function safeEq(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length === 0 || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// 仅接受专属 BURN7702_KEY 且只从请求头读取，彻底阻断旁路密钥与 URL 日志泄露
function keyOk(req, env) {
  const want = env && env.BURN7702_KEY ? String(env.BURN7702_KEY) : "";
  if (!want) return false;
  const got = req.headers.get("x-burn-key") || "";
  return safeEq(got, want);
}

async function getConfig(env) {
  const envPool = isAddr(env && env.BURN7702_POOL_ADDR) ? env.BURN7702_POOL_ADDR.toLowerCase() : "";
  const envDel = isAddr(env && env.BURN7702_DELEGATE_ADDR) ? env.BURN7702_DELEGATE_ADDR.toLowerCase() : "";
  let stored = null;
  if (env && env.KV) {
    try { stored = await env.KV.get(CFG_KEY, "json"); } catch (e) {}
  }
  const poolAddr = envPool || (stored && isAddr(stored.poolAddr) ? stored.poolAddr.toLowerCase() : "");
  const delegateAddr = envDel || (stored && isAddr(stored.delegateAddr) ? stored.delegateAddr.toLowerCase() : "");
  const signerSha256 = (stored && stored.signerSha256) || SIGNER_SHA256_DEFAULT;
  return {
    poolAddr,
    delegateAddr,
    envPinned: !!(envPool && envDel),
    poolReady: !!(poolAddr && delegateAddr),
    signerSha256,
  };
}

// 完整分页拉取单日票据（不设 200 键截断、不吞 KV 读错，防假空队列误标 done）
async function listDayTickets(kv, day) {
  if (!kv) return [];
  const prefix = TPREFIX + String(day) + ":";
  let cursor = undefined;
  const keys = [];
  for (let page = 0; page < 50; page++) {
    const res = await kv.list({ prefix, limit: 1000, cursor });
    if (res && Array.isArray(res.keys)) {
      for (let i = 0; i < res.keys.length; i++) keys.push(res.keys[i].name);
    }
    if (!res || res.list_complete || !res.cursor) break;
    cursor = res.cursor;
  }
  if (!keys.length) return [];
  const rows = await Promise.all(keys.map((k) => kv.get(k, "json")));
  return rows.filter(Boolean);
}

// 将动态上报战报按 day 与内置 5 日链上基准合并，避免首次上报 1 天覆盖掉历史 5 日看板
function summarizeBattle(statsObj) {
  const byDay = new Map();
  for (let i = 0; i < DEFAULT_BATTLE_STATS.days.length; i++) {
    const d = DEFAULT_BATTLE_STATS.days[i];
    byDay.set(Number(d.day), d);
  }
  const incoming = statsObj && Array.isArray(statsObj.days) ? statsObj.days : [];
  for (let i = 0; i < incoming.length; i++) {
    const d = incoming[i];
    if (d && Number(d.day) > 0) byDay.set(Number(d.day), d);
  }
  const sorted = Array.from(byDay.values()).sort((a, b) => Number(a.day) - Number(b.day));
  const recent = sorted.slice(-5);
  let totalSlots = 0, batchWon = 0, soloWon = 0, soloFail = 0;
  for (let i = 0; i < recent.length; i++) {
    const d = recent[i];
    totalSlots += Number(d.totalSlots || 400);
    batchWon += Number(d.batchWon || 0);
    soloWon += Number(d.soloWon || 0);
    soloFail += Number(d.soloFail || 0);
  }
  const soloAttempts = soloWon + soloFail;
  const latest = recent[recent.length - 1] || DEFAULT_BATTLE_STATS.days[DEFAULT_BATTLE_STATS.days.length - 1];
  return {
    updatedAt: (statsObj && statsObj.updatedAt) || DEFAULT_BATTLE_STATS.updatedAt,
    daysCount: recent.length,
    totalSlots,
    batchWon,
    batchSharePct: totalSlots > 0 ? Number(((batchWon / totalSlots) * 100).toFixed(2)) : 99.25,
    soloWon,
    soloFail,
    soloWinPct: soloAttempts > 0 ? Number(((soloWon / soloAttempts) * 100).toFixed(1)) : 2.3,
    soloFailPct: soloAttempts > 0 ? Number(((soloFail / soloAttempts) * 100).toFixed(1)) : 97.7,
    latest,
    days: recent,
  };
}

function publicTicketView(t) {
  if (!t) return null;
  return {
    user: t.user,
    targetDay: t.targetDay,
    state: t.state,
    queuedAt: t.queuedAt,
    nonce: t.authBind ? t.authBind.nonce : null,
    intentNonce: t.intent ? String(t.intent.intentNonce) : null,
    maxGasPriceGwei: t.intent ? Math.round(Number(BigInt(t.intent.maxGasPriceWei) / 1000000000n)) : 0,
    maxTotalCostDai: t.intent ? Number((Number(BigInt(t.intent.maxTotalCostWei) / 10000000000000000n) / 100).toFixed(2)) : 0,
    result: t.result || null,
  };
}

export async function onRequestGet({ request, env }) {
  try {
    const url = new URL(request.url);
    const addrQ = String(url.searchParams.get("a") || "").toLowerCase();
    const isAdmin = keyOk(request, env);

    const cfg = await getConfig(env);
    let sched = null;
    try { sched = await readChainSchedule(cfg.poolAddr); } catch (e) {}

    let statsObj = DEFAULT_BATTLE_STATS;
    let runs = [];
    if (env && env.KV) {
      try {
        const s = await env.KV.get(STATS_KEY, "json");
        if (s && Array.isArray(s.days) && s.days.length) statsObj = s;
      } catch (e) {}
      try {
        const rr = await env.KV.get(RUNS_KEY, "json");
        if (Array.isArray(rr)) runs = rr.slice(0, 14);
      } catch (e) {}
    }

    const battle = summarizeBattle(statsObj);

    // 守护进程只读探测（仅返回调度与队列摘要；实际发车必须调用 POST action=claim_day 锁定认领）
    if (isAdmin) {
      if (!sched) return jres({ ok: false, error: "链上排期读取失败，请重试" }, 503);
      const dayParam = Number(url.searchParams.get("day") || 0);
      const reqDay = dayParam > 0 ? dayParam : sched.targetDay;
      const tickets = await listDayTickets(env && env.KV, reqDay);
      const active = tickets.filter((t) => t.state === "queued" || t.state === "claimed");
      return jres({
        ok: true,
        admin: true,
        day: reqDay,
        poolAddr: cfg.poolAddr,
        delegateAddr: cfg.delegateAddr,
        poolReady: cfg.poolReady,
        schedule: sched,
        queueCount: active.length,
        tickets: active,
      });
    }

    let queueCount = 0;
    let medianCapGwei = 0;
    let myTicket = null;
    if (env && env.KV && sched) {
      try {
        const tickets = await listDayTickets(env.KV, sched.targetDay);
        const queued = tickets.filter((t) => t.state === "queued" || t.state === "claimed");
        queueCount = queued.length;
        if (queued.length) {
          const caps = queued
            .map((t) => Number(BigInt(t.intent.maxGasPriceWei) / 1000000000n))
            .sort((a, b) => a - b);
          medianCapGwei = caps[Math.floor(caps.length / 2)];
        }
        if (isAddr(addrQ)) {
          const mine = tickets.find((t) => t.user === addrQ) || await env.KV.get(TPREFIX + String(sched.currentDay) + ":" + addrQ, "json");
          myTicket = publicTicketView(mine);
        }
      } catch (e) {}
    }

    return jres({
      ok: true,
      poolReady: cfg.poolReady,
      poolAddr: cfg.poolAddr,
      delegateAddr: cfg.delegateAddr,
      signerSha256: cfg.signerSha256,
      schedule: sched,
      battle,
      queue: {
        targetDay: sched ? sched.targetDay : null,
        count: queueCount,
        maxBatch: MAX_BATCH_SIZE,
        medianCapGwei,
        cutoffBeforeOpenSec: CUTOFF_BEFORE_OPEN_SEC,
      },
      myTicket,
      recentRuns: runs,
    });
  } catch (e) {
    return jres({ ok: false, error: "服务读取异常，请稍后重试" }, 500);
  }
}

export async function onRequestPost({ request, env }) {
  try {
    if (!env || !env.KV) return jres({ ok: false, error: "KV 未配置" }, 500);

    const rawText = await request.text();
    if (!rawText || rawText.length > 32768) return jres({ ok: false, error: "请求体过大或为空" }, 413);
    if (/"(?:privateKey|privKey|mnemonic|seedPhrase|secretKey)"\s*:/i.test(rawText)) {
      return jres({ ok: false, error: "安全拦截：禁止上传私钥或助记词！请仅粘贴离线签名器生成的零私钥授权票据 JSON。" }, 400);
    }
    if (hasUnsafeRawInteger(rawText)) {
      return jres({ ok: false, error: "大整数（uint256）必须以十进制字符串传递，禁止使用超出安全精度的 JSON 数字。" }, 400);
    }

    let body;
    try { body = JSON.parse(rawText); } catch (e) { return jres({ ok: false, error: "JSON 格式错误" }, 400); }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return jres({ ok: false, error: "请求体必须为 JSON 对象" }, 400);
    }
    if (containsSensitiveKey(body, 0)) {
      return jres({ ok: false, error: "安全拦截：检测到敏感私钥字段，已拒绝处理。" }, 400);
    }

    const action = String(body.action || "submit");

    // 1) 管理配置（仅允许专属 BURN7702_KEY，且 env 固化的合约地址不可被覆盖）
    if (action === "admin_config") {
      if (!keyOk(request, env)) return jres({ ok: false, error: "无权操作" }, 401);
      const curCfg = await getConfig(env);
      const next = {
        poolAddr: curCfg.envPinned ? curCfg.poolAddr : (isAddr(body.poolAddr) ? body.poolAddr.toLowerCase() : curCfg.poolAddr),
        delegateAddr: curCfg.envPinned ? curCfg.delegateAddr : (isAddr(body.delegateAddr) ? body.delegateAddr.toLowerCase() : curCfg.delegateAddr),
        signerSha256: typeof body.signerSha256 === "string" && /^[0-9a-f]{64}$/i.test(body.signerSha256)
          ? body.signerSha256.toLowerCase()
          : curCfg.signerSha256,
        updatedAt: Date.now(),
      };
      if (curCfg.envPinned && (isAddr(body.poolAddr) || isAddr(body.delegateAddr))) {
        if ((isAddr(body.poolAddr) && body.poolAddr.toLowerCase() !== curCfg.poolAddr) ||
            (isAddr(body.delegateAddr) && body.delegateAddr.toLowerCase() !== curCfg.delegateAddr)) {
          return jres({ ok: false, error: "合约地址已由环境变量锁定，禁止通过 KV 覆盖" }, 403);
        }
      }
      await env.KV.put(CFG_KEY, JSON.stringify(next));
      return jres({ ok: true, config: next });
    }

    // 2) 守护进程每日自动回传链上战报（与内置 5 日基准按 day 合并，永不清空历史）
    if (action === "report_stats") {
      if (!keyOk(request, env)) return jres({ ok: false, error: "无权操作" }, 401);
      if (!body.dayStat || typeof body.dayStat !== "object" || !Number.isSafeInteger(Number(body.dayStat.day))) {
        return jres({ ok: false, error: "缺少合法 dayStat" }, 400);
      }
      let cur = { updatedAt: Date.now(), source: "onchain-verified", days: DEFAULT_BATTLE_STATS.days.slice() };
      try {
        const ex = await env.KV.get(STATS_KEY, "json");
        if (ex && Array.isArray(ex.days) && ex.days.length) cur = ex;
      } catch (e) {}
      const d = body.dayStat;
      const byDay = new Map();
      for (let i = 0; i < DEFAULT_BATTLE_STATS.days.length; i++) byDay.set(Number(DEFAULT_BATTLE_STATS.days[i].day), DEFAULT_BATTLE_STATS.days[i]);
      for (let i = 0; i < cur.days.length; i++) if (cur.days[i] && Number(cur.days[i].day) > 0) byDay.set(Number(cur.days[i].day), cur.days[i]);
      byDay.set(Number(d.day), d);
      const merged = Array.from(byDay.values()).sort((a, b) => Number(a.day) - Number(b.day)).slice(-14);
      const next = { updatedAt: Date.now(), source: "onchain-verified", days: merged };
      await env.KV.put(STATS_KEY, JSON.stringify(next));
      return jres({ ok: true, days: merged.length });
    }

    // 3) 守护进程发车认领（T-45s ~ T+15s 之间将 queued -> claimed 锁定，彻底杜绝 cancel 竞态与超 55 人）
    if (action === "claim_day") {
      if (!keyOk(request, env)) return jres({ ok: false, error: "无权操作" }, 401);
      const cfg = await getConfig(env);
      const sched = await readChainSchedule(cfg.poolAddr);
      const reqDay = Number(body.day || 0);
      if (!Number.isSafeInteger(reqDay) || reqDay !== sched.targetDay) {
        return jres({ ok: false, error: "排期已切换，请按最新 targetDay 重新拉取", targetDay: sched.targetDay, schedule: sched }, 409);
      }
      const claimEarliestTs = sched.targetOpenTs - CLAIM_EARLIEST_BEFORE_OPEN_SEC;
      if (sched.blockTs < claimEarliestTs) {
        return jres({ ok: false, error: "尚未到 T-35s 认领窗口（T-90s 至 T-35s 为 KV 传播安全缓冲期）", claimEarliestTs, blockTs: sched.blockTs }, 409);
      }
      const claimId = String(body.claimId || ("c-" + String(reqDay) + "-" + String(Date.now())));
      const all = await listDayTickets(env.KV, reqDay);
      // 已认领但未结算的（如守护进程重启恢复）一并返回；新 queued 按入队时间排序截取至总数 <= 55
      const alreadyClaimed = all.filter((t) => t.state === "claimed");
      const queued = all.filter((t) => t.state === "queued").sort((a, b) => Number(a.queuedAt || 0) - Number(b.queuedAt || 0));
      const slotsLeft = Math.max(0, MAX_BATCH_SIZE - alreadyClaimed.length);
      const toClaim = queued.slice(0, slotsLeft);
      const overflow = queued.slice(slotsLeft);
      const nowMs = Date.now();

      for (let i = 0; i < toClaim.length; i++) {
        const rec = toClaim[i];
        rec.state = "claimed";
        rec.claimId = claimId;
        rec.claimedAt = nowMs;
        await env.KV.put(TPREFIX + String(reqDay) + ":" + rec.user, JSON.stringify(rec), { expirationTtl: TICKET_TTL });
      }
      for (let i = 0; i < overflow.length; i++) {
        const rec = overflow[i];
        rec.state = "skipped";
        rec.result = { won: false, chargedWei: "0", chargedDai: 0, reasonCode: 99, note: "超过单批 55 户上限，0 扣费自动跳过", revokedClean: true };
        await env.KV.put(TPREFIX + String(reqDay) + ":" + rec.user, JSON.stringify(rec), { expirationTtl: TICKET_TTL });
      }
      const claimedBatch = alreadyClaimed.concat(toClaim).slice(0, MAX_BATCH_SIZE);
      return jres({
        ok: true,
        day: reqDay,
        claimId,
        poolAddr: cfg.poolAddr,
        delegateAddr: cfg.delegateAddr,
        poolReady: cfg.poolReady,
        schedule: sched,
        tickets: claimedBatch,
        overflowSkipped: overflow.length,
      });
    }

    // 4) 守护进程分批幂等回传发车结果与逐户确认（禁止覆盖终态或未执行撤单）
    if (action === "report_run") {
      if (!keyOk(request, env)) return jres({ ok: false, error: "无权操作" }, 401);
      const run = body.run;
      if (run && typeof run === "object" && Number.isSafeInteger(Number(run.day))) {
        let runs = [];
        try {
          const ex = await env.KV.get(RUNS_KEY, "json");
          if (Array.isArray(ex)) runs = ex;
        } catch (e) {}
        const dedup = runs.filter((x) => !(Number(x.day) === Number(run.day) && String(x.execTx || "") === String(run.execTx || "")));
        dedup.unshift({ ...run, reportedAt: Date.now() });
        await env.KV.put(RUNS_KEY, JSON.stringify(dedup.slice(0, 30)));
      }
      const updated = [];
      const missing = [];
      const items = Array.isArray(body.results) ? body.results : [];
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (!item || !isAddr(item.user) || !Number.isSafeInteger(Number(item.day))) continue;
        const uAddr = item.user.toLowerCase();
        const k = TPREFIX + String(item.day) + ":" + uAddr;
        const cur = await env.KV.get(k, "json");
        if (!cur) { missing.push(uAddr); continue; }
        const curState = String(cur.state || "");
        const sameExec = !!(cur.result && item.execTx && cur.result.execTx === item.execTx);
        // 仅允许 queued / claimed 迁移至终态，或同一 execTx 幂等更新（更新 revokedClean）
        if (curState !== "queued" && curState !== "claimed" && !sameExec) {
          if (curState === "canceled" && !item.won) {
            updated.push(uAddr);
            continue;
          }
          if (curState === "won" || curState === "failed" || curState === "skipped") {
            updated.push(uAddr);
            continue;
          }
        }
        cur.state = item.won ? "won" : (item.skipped ? "skipped" : "failed");
        cur.result = {
          won: !!item.won,
          chargedWei: typeof item.chargedWei === "string" && /^[0-9]+$/.test(item.chargedWei) ? item.chargedWei : "0",
          chargedDai: Number(item.chargedDai || 0),
          reasonCode: item.reasonCode !== undefined ? Number(item.reasonCode) : 0,
          execTx: item.execTx ? String(item.execTx) : "",
          revokedClean: item.revokedClean === true,
          note: String(item.note || "").slice(0, 140),
        };
        await env.KV.put(k, JSON.stringify(cur), { expirationTtl: TICKET_TTL });
        updated.push(uAddr);
      }
      return jres({ ok: true, updated, missing });
    }

    // 5) 客户签名退出本轮队列（严守 T-90s 封窗 + 仅允许 queued 状态 + 绑定 intentNonce 防重放）
    if (action === "cancel") {
      const user = String(body.user || "").toLowerCase();
      const targetDay = Number(body.targetDay || 0);
      const sig = String(body.sig || "");
      if (!isAddr(user) || !Number.isSafeInteger(targetDay) || targetDay <= 0 || !sig) {
        return jres({ ok: false, error: "参数不完整" }, 400);
      }
      const cfg = await getConfig(env);
      const sched = await readChainSchedule(cfg.poolAddr);
      if (targetDay !== sched.targetDay) {
        return jres({ ok: false, error: "该交易日已过撤单期或非当前排期" }, 409);
      }
      if (sched.blockTs >= sched.cutoffTs) {
        return jres({ ok: false, error: "已进入开闸前 90 秒封窗，队列已锁定无法线上撤单；您仍可在 11:58:15 锁窗前于第一步提走 DAI 押金，合约会自动 0 扣费跳过本轮。" }, 409);
      }
      const k = TPREFIX + String(targetDay) + ":" + user;
      const cur = await env.KV.get(k, "json");
      if (!cur) return jres({ ok: false, error: "未找到该日的入队记录" }, 404);
      if (cur.state !== "queued") {
        return jres({ ok: false, error: "当前票据状态为 " + cur.state + "，不可撤单" }, 409);
      }
      const nonceTag = cur.intent && cur.intent.intentNonce ? String(cur.intent.intentNonce) : "0";
      const msg = "AiLGNS 退出 11:59 销毁拼车队列\n地址：" + user + "\n交易日：" + String(targetDay) + "\n票据号：" + nonceTag;
      let rec = null;
      try { rec = recoverAddress(msg, sig); } catch (e) {}
      if (!rec || rec.toLowerCase() !== user) return jres({ ok: false, error: "退出签名校验失败" }, 401);
      cur.state = "canceled";
      cur.canceledAt = Date.now();
      await env.KV.put(k, JSON.stringify(cur), { expirationTtl: TICKET_TTL });
      return jres({ ok: true, canceled: true });
    }

    // 6) 客户提交离线签名生成的零私钥授权票据（先做本地密码学验签，再查链上资格防 RPC 放大）
    if (action !== "submit") return jres({ ok: false, error: "未知 action" }, 400);
    const cfg = await getConfig(env);
    if (!cfg.poolReady) {
      return jres({ ok: false, error: "拼车池合约正在完成主网部署与终审，部署上线后立即开放入队" }, 503);
    }
    const ticket = body.ticket;
    if (!ticket || typeof ticket !== "object" || Array.isArray(ticket)) {
      return jres({ ok: false, error: "缺少授权票据对象" }, 400);
    }

    // 三重密码学验签（不消耗任何 RPC，非法请求立刻挡掉）
    const vBind = verify7702Auth(ticket.authBind, cfg.delegateAddr);
    if (!vBind.ok) return jres({ ok: false, error: "① 绑定授权校验失败：" + vBind.err }, 400);
    const vRev = verify7702Auth(ticket.authRevoke, ZERO_ADDR);
    if (!vRev.ok) return jres({ ok: false, error: "② 解绑授权校验失败：" + vRev.err }, 400);
    if (vRev.signer !== vBind.signer) return jres({ ok: false, error: "绑定与解绑授权的签名地址不一致" }, 400);
    if (vRev.nonce !== vBind.nonce + 1) {
      return jres({ ok: false, error: "解绑授权 Nonce 必须严格等于绑定 Nonce + 1（防解绑失配）" }, 400);
    }
    const vInt = verifyBurnIntent(ticket.intent, cfg.poolAddr, cfg.delegateAddr);
    if (!vInt.ok) return jres({ ok: false, error: "③ 销毁意图 EIP-712 校验失败：" + vInt.err }, 400);
    if (vInt.signer !== vBind.signer) return jres({ ok: false, error: "EIP-712 签名地址与 7702 授权地址不一致" }, 400);

    const user = vBind.signer;
    const sched = await readChainSchedule(cfg.poolAddr);
    if (Number(vInt.targetDay) !== sched.targetDay) {
      return jres({ ok: false, error: "票据目标交易日(" + String(vInt.targetDay) + ")与当前开放场次(" + String(sched.targetDay) + ")不匹配，请刷新页面重新复制参数" }, 400);
    }
    if (Number(vInt.deadline) < sched.targetOpenTs || Number(vInt.deadline) > sched.targetOpenTs + Number(MAX_WINDOW_SEC)) {
      return jres({ ok: false, error: "deadline 必须落在当日 11:59:00 ~ 11:59:15（15 秒限时窗口）内" }, 400);
    }
    if (sched.blockTs >= sched.cutoffTs) {
      return jres({ ok: false, error: "距离开闸不足 90 秒（已过 11:57:30 截单时间），请改报下一场次" }, 409);
    }

    const liveSuccessFee = BigInt(sched.successFeeWei);
    if (vInt.maxFee < liveSuccessFee) {
      return jres({ ok: false, error: "您签名的服务费上限低于当前合约成功服务费，请重新签名" }, 400);
    }
    // 动态市场底线校验（95% 近期中位 Gas × 280,000 gas，与守护进程严格一致，避免受理必然被跳过的低价票）
    let statsForFloor = DEFAULT_BATTLE_STATS;
    try {
      const s2 = await env.KV.get(STATS_KEY, "json");
      if (s2 && Array.isArray(s2.days) && s2.days.length) statsForFloor = s2;
    } catch (e) {}
    const battleNow = summarizeBattle(statsForFloor);
    const latMedGwei = BigInt(Number((battleNow.latest && battleNow.latest.medWinGwei) || 1202099));
    const dynFloorGas = (latMedGwei * 1000000000n * COMPETITIVE_FLOOR_BPS) / 10000n;
    const effFloorGas = dynFloorGas > MIN_GAS_PRICE_WEI ? dynFloorGas : MIN_GAS_PRICE_WEI;
    if (vInt.maxGas < effFloorGas) {
      return jres({ ok: false, error: "您的最高 Gas 上限低于近期市场竞价底线（需 ≥ " + String(Number(effFloorGas / 1000000000n)) + " gwei），过低出价无法中标且会拖累整车" }, 400);
    }
    const minSolventCap = MAX_BILLED_GAS * effFloorGas + liveSuccessFee;
    if (vInt.maxCost < minSolventCap) {
      const minDaiStr = (Number(minSolventCap / 10000000000000000n) / 100).toFixed(1);
      return jres({ ok: false, error: "单号封顶须至少覆盖当前市场底线最坏实耗（≥ " + minDaiStr + " DAI；实际仅按真实耗气扣费，余款原地保留随时可提）" }, 400);
    }

    // 禁止覆盖已认领或已结算票据
    const myKey = TPREFIX + String(sched.targetDay) + ":" + user;
    const prevTicket = await env.KV.get(myKey, "json");
    if (prevTicket && (prevTicket.state === "claimed" || prevTicket.state === "won" || prevTicket.state === "failed" || prevTicket.state === "skipped")) {
      return jres({ ok: false, error: "本交易日已有状态为 " + prevTicket.state + " 的记录，不可重复提交" }, 409);
    }

    // 链上实时核验：老质押 ≥ 2万、余额 ≥ 500 LGNS、本周期未烧、池内押金 >= maxTotalCostWei、EOA Nonce 与委托状态匹配
    const pUser = padAddr(user);
    const onchain = await rpcBatch([
      ["eth_call", [{ to: GATE, data: SEL.stakeOf + pUser }, "latest"]],
      ["eth_call", [{ to: LGNS, data: SEL.balanceOf + pUser }, "latest"]],
      ["eth_call", [{ to: GATE, data: SEL.burnEpochOf + pUser }, "latest"]],
      ["eth_getTransactionCount", [user, "latest"]],
      ["eth_call", [{ to: cfg.poolAddr, data: SEL.poolBalances + pUser }, "latest"]],
      ["eth_getCode", [user, "latest"]],
    ]);
    const stakeLgns = biStrict(onchain[0], "stakeOf");
    const lgnsBal = biStrict(onchain[1], "lgnsBal");
    const burnEp = Number(biStrict(onchain[2], "burnEpochOf"));
    const chainNonce = Number(biStrict(onchain[3], "nonce"));
    const poolBal = biStrict(onchain[4], "poolBal");
    const codeHex = String(onchain[5] || "").toLowerCase();
    const minStake = BigInt(sched.minimumStakeLgns);

    if (stakeLgns < minStake) {
      return jres({ ok: false, error: "老质押不足 20,000 LGNS（当前 " + (Number(stakeLgns) / 1e9).toFixed(0) + " LGNS），官方合约会拒绝销毁" }, 400);
    }
    if (lgnsBal < FIXED_LGNS) {
      return jres({ ok: false, error: "钱包可用 LGNS 不足 500 枚（当前 " + (Number(lgnsBal) / 1e9).toFixed(2) + " LGNS）" }, 400);
    }
    if (burnEp >= sched.currentEpoch) {
      return jres({ ok: false, error: "该钱包本 7 天周期已销毁过，请等下个周期再参与" }, 400);
    }
    const expectedDelegCode = "0xef0100" + cfg.delegateAddr.slice(2).toLowerCase();
    if (codeHex === "0x" || codeHex === "") {
      if (chainNonce !== vBind.nonce) {
        return jres({ ok: false, error: "授权 Nonce(" + String(vBind.nonce) + ")与当前链上 Nonce(" + String(chainNonce) + ")不一致，请勿动钱包并按最新 Nonce 重新离线签名" }, 400);
      }
    } else if (codeHex === expectedDelegCode) {
      if (chainNonce !== vBind.nonce && chainNonce !== vRev.nonce) {
        return jres({ ok: false, error: "已委托地址的当前链上 Nonce(" + String(chainNonce) + ")与绑定/解绑授权不匹配，请先确认解绑或用最新 Nonce 重签" }, 400);
      }
    } else {
      return jres({ ok: false, error: "该地址当前已委托给第三方未知 7702 合约，为保安全请先撤销第三方委托后再加入拼车" }, 400);
    }
    if (poolBal < vInt.maxCost) {
      const needDai = (Number(vInt.maxCost / 10000000000000000n) / 100).toFixed(2);
      const curDai = (Number(poolBal / 10000000000000000n) / 100).toFixed(2);
      return jres({ ok: false, error: "池内押金不足您亲笔签名的封顶额（需存足 " + needDai + " DAI，当前 " + curDai + " DAI；未抢中 0 扣费且除 75 秒锁窗外随时全额秒提）" }, 400);
    }

    const existing = await listDayTickets(env.KV, sched.targetDay);
    const activeOthers = existing.filter((t) => (t.state === "queued" || t.state === "claimed") && t.user !== user);
    if (activeOthers.length >= MAX_BATCH_SIZE) {
      return jres({ ok: false, error: "本场 55 户车队已满员，请明日再来或等后续扩容" }, 409);
    }

    // 仅持久化经过严格规范化后的干净结构（全 uint256 均为十进制字符串）
    const record = {
      v: 1,
      user,
      targetDay: sched.targetDay,
      state: "queued",
      queuedAt: Date.now(),
      authBind: vBind.clean,
      authRevoke: vRev.clean,
      intent: vInt.clean,
      result: null,
    };
    await env.KV.put(myKey, JSON.stringify(record), { expirationTtl: TICKET_TTL });

    return jres({
      ok: true,
      queued: true,
      targetDay: sched.targetDay,
      queueCount: activeOthers.length + 1,
      ticket: publicTicketView(record),
    });
  } catch (e) {
    return jres({ ok: false, error: "请求处理异常：" + String((e && e.message) || "unknown").slice(0, 120) }, 500);
  }
}
