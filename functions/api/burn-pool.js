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
import { readOnlyCockpitKeyOk } from "../../lib/cockpit-auth.js";

const CHAIN_ID = 6714n;
const ZERO_ADDR = "0x0000000000000000000000000000000000000000";
const DAI = "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14";
const LGNS = "0x4d1d808a081fdac440703b3765fc61f8028c06b8";
const LEDGER = "0x9e68f61e2615cc1d2c4a2d0026bfc1ebfdf68c1b";
const GATE = "0xb975fd9b03ff440d6a43a52a7f072154cb520a4b";
const CLOCK = "0x6c5352e15a8327c3f44898fe220100edc2989c58";
const LGNS_DAI_POOL = "0x32a4586797e3f561f41c0f47ca57ed08d64f3dc0";
const FIXED_LGNS = 500000000000n;
const MAX_WINDOW_SEC = 15n;
const MAX_BILLED_GAS = 142000n;
const EST_ACTUAL_WIN_GAS = 135000n;                     // V2 三阶段主网实测保守估气（50 户满车 12.97 万/户，1000 LGNS 复烧户 13.45 万/户）
const MIN_GAS_PRICE_WEI = 200000n * 1000000000n;        // 20 万 gwei 方案 A 捡漏底线
const MAX_SUBMIT_GAS_PRICE_WEI = 1280000n * 1000000000n; // V2 200 DAI 封顶（10% 费率）可稳压 128 万 gwei（142k * 1.28M * 1.1 = 199.94 DAI）
const HARD_MAX_GAS_PRICE = 3000000n * 1000000000n;      // 300 万 gwei 合约硬顶
const MIN_TOTAL_COST_WEI = 50n * 1000000000000000000n;  // 50 DAI 最低合理封顶
const MAX_DEPOSIT_DAI = 200;                            // 方案 A：单钱包最高押金与单票封顶 200 DAI（严防高价内卷亏损）
const MAX_TOTAL_COST_WEI = BigInt(MAX_DEPOSIT_DAI) * 1000000000000000000n;
const DEFAULT_MIN_PROFIT_CENTS = 5000;                  // 站长拍板默认利润熔断线：50.00 DAI（40–60 DAI 红线中值）
const MIN_PROFIT_FLOOR_CENTS = 4000;                    // 硬下限 40.00 DAI（严禁配置穿透 40–60 DAI 红线）
const MAX_PROFIT_CEIL_CENTS = 35000;                    // 最高 350.00 DAI
const DEFAULT_MIN_PROFIT_DAI = 50;
// 站长 2026-12-29：销毁拼车下线。true = 不收新票、不许认领发车；客户取押金是钱包直接发给合约，不经过这里
const RETIRED = true;
const RETIRED_MSG = "LGNS 销毁拼车已下线，不再收押金，也不再发车；存过的押金可以全额取回";
const PROFIT_WARN_DAI = 60;                             // 利润 50–60 DAI 进入橙色预警区
const DEFAULT_FEE_BPS = 1000n;                          // 默认成功加收实耗 Gas 的 10%（满额早退/失败 0%）
const HARD_MAX_FEE_BPS = 2000n;                         // 合约硬顶 20%
const MIN_DAI_RATE_BPS = 10000n;                        // PowerLedger DAI 通道算力倍率下限 1.0x
const MAX_DAI_RATE_BPS = 100000n;                       // PowerLedger DAI 通道算力倍率上限 10.0x（实盘 25000 = 2.5x）
const MIN_LGNS_POWER_RATE_WEI = 100000000000000000n;    // LGNS 销毁单币算力下限 0.1 DAI/LGNS
const MAX_LGNS_POWER_RATE_WEI = 100000000000000000000n; // LGNS 销毁单币算力上限 100 DAI/LGNS（实盘 2e18）
const MIN_DEX_DAI_WEI = 50000n * 1000000000000000000n;  // DEX 深池最低 DAI 深度门槛（5 万 DAI）
const MIN_DEX_LGNS_9 = 50000n * 1000000000n;            // DEX 深池最低 LGNS 深度门槛（5 万 LGNS）
const CUTOFF_BEFORE_OPEN_SEC = 90;                      // 开闸前 90 秒（11:57:30）停止入队与撤单
const CLAIM_EARLIEST_BEFORE_OPEN_SEC = 35;              // 最早开闸前 35 秒（11:58:25）允许认领，为 KV 最终一致留足 55 秒缓冲
const COMPETITIVE_FLOOR_BPS = 9500n;                    // 与守护进程对齐的 95% 市场中位底线
const MAX_BATCH_SIZE = 55;
const SECP256K1N_HALF = 0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0n;
const UINT256_MAX = (1n << 256n) - 1n;
const SIGNER_SHA256_DEFAULT = "ec5bb68c3a262cd4b7fe886dd867e24a1026fd5099fb925cbe6e8173b55172a8";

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
const CLAIM_PREFIX = "bp:claim:";
const CFG_KEY = "bp:cfg";
const STATS_KEY = "bp:stats";
const RUNS_KEY = "bp:runs";
const HB_KEY = "bp:hb";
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
  // 精确检测原始 JSON 中超出 JS Number.MAX_SAFE_INTEGER (9007199254740991) 的未加引号整数字面量（防 JSON.parse 丢精度，同时不误杀 <= MAX_SAFE_INTEGER 的合法气价整数）
  const stripped = rawText.replace(/"(?:\\.|[^"\\])*"/g, "\"\"");
  const matches = stripped.match(/(?:^|[:,\[\s])-?[0-9]{16,}(?=[,\]\}\s]|$)/g);
  if (!matches) return false;
  for (let i = 0; i < matches.length; i++) {
    const numStr = matches[i].replace(/^[^0-9-]+/, "");
    try {
      const v = BigInt(numStr);
      if (v > 9007199254740991n || v < -9007199254740991n) return true;
    } catch (e) {
      return true;
    }
  }
  return false;
}

function weiToDaiNumber(weiStr) {
  const v = parseUint256(weiStr, "chargedWei");
  const scaled = (v * 10000n) / 1000000000000000000n;
  return Number(scaled) / 10000;
}

function ticketFingerprint(authBind, authRevoke, intent) {
  return JSON.stringify([
    authBind.chainId, authBind.address, authBind.nonce, authBind.yParity, authBind.r, authBind.s,
    authRevoke.chainId, authRevoke.address, authRevoke.nonce, authRevoke.yParity, authRevoke.r, authRevoke.s,
    intent.user, intent.targetDay, intent.deadline, intent.maxGasPriceWei, intent.maxTotalCostWei, intent.maxFeeBps, intent.intentNonce, intent.v, intent.r, intent.s,
  ]);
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
const DOMAIN_NAME_HASH = keccak256(enc.encode("AiLGNS BurnOnly7702 V2"));
const DOMAIN_VERSION_HASH = keccak256(enc.encode("2"));
const BURN_INTENT_TYPEHASH = keccak256(enc.encode(
  "Burn500Intent(address user,address pool,address delegate,uint256 targetDay,uint256 deadline,uint256 maxGasPriceWei,uint256 maxTotalCostWei,uint256 maxFeeBps,uint256 intentNonce)"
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
  let targetDay, deadline, maxGas, maxCost, maxFeeBps, iNonce;
  try {
    targetDay = parseUint256(intent.targetDay, "targetDay");
    deadline = parseUint256(intent.deadline, "deadline");
    maxGas = parseUint256(intent.maxGasPriceWei, "maxGasPriceWei");
    maxCost = parseUint256(intent.maxTotalCostWei, "maxTotalCostWei");
    const rawFeeBps = intent.maxFeeBps !== undefined ? intent.maxFeeBps : "1000";
    maxFeeBps = parseUint256(rawFeeBps, "maxFeeBps");
    iNonce = parseUint256(intent.intentNonce, "intentNonce");
  } catch (e) {
    return { ok: false, err: e.message };
  }
  if (targetDay <= 0n || targetDay > 1000000n) return { ok: false, err: "targetDay 非法" };
  if (deadline <= 0n || deadline > 4102444800n) return { ok: false, err: "deadline 非法" };
  if (maxGas < MIN_GAS_PRICE_WEI || maxGas > MAX_SUBMIT_GAS_PRICE_WEI || maxGas > HARD_MAX_GAS_PRICE) {
    return { ok: false, err: "maxGasPriceWei 须在 20 万 ~ 128 万 gwei 之间（V2 200 DAI 封顶稳压区间）" };
  }
  if (maxCost < MIN_TOTAL_COST_WEI || maxCost > MAX_TOTAL_COST_WEI) {
    return { ok: false, err: "单号封顶额须在 50 ~ " + String(MAX_DEPOSIT_DAI) + " DAI 之间（方案 A 单钱包硬封顶 200 DAI）" };
  }
  if (maxFeeBps > HARD_MAX_FEE_BPS) {
    return { ok: false, err: "maxFeeBps 超过合约硬顶 20% (2000 bps)" };
  }
  const domSep = keccak256(concat(
    EIP712_DOMAIN_TYPEHASH, DOMAIN_NAME_HASH, DOMAIN_VERSION_HASH, u256Bytes(CHAIN_ID), addrWord(poolAddr)
  ));
  const structHash = keccak256(concat(
    BURN_INTENT_TYPEHASH,
    addrWord(intent.user), addrWord(poolAddr), addrWord(delegateAddr),
    u256Bytes(targetDay), u256Bytes(deadline), u256Bytes(maxGas), u256Bytes(maxCost), u256Bytes(maxFeeBps), u256Bytes(iNonce)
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
    maxFeeBps,
    iNonce,
    clean: {
      user: signer,
      targetDay: Number(targetDay),
      deadline: Number(deadline),
      maxGasPriceWei: maxGas.toString(),
      maxTotalCostWei: maxCost.toString(),
      maxFeeBps: maxFeeBps.toString(),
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
const u256WordStrict = (hex, label) => {
  if (typeof hex !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(hex)) {
    throw new Error("RPC 返回非完整 32 字节 ABI uint256: " + label);
  }
  return BigInt(hex);
};
const padAddr = (a) => a.slice(2).toLowerCase().padStart(64, "0");
const padU256 = (n) => BigInt(n).toString(16).padStart(64, "0");
const fnSel = (sig) => "0x" + toHex(keccak256(enc.encode(sig)).slice(0, 4));

const MAX_BURN_INTERVAL_EPOCHS = 520n;                  // 官方 LgnsBurnGate 冷却周期安全上界（520 Epoch ≈ 10 年）

const SEL = {
  currentDay:       fnSel("currentDay()"),       // 0x5c9302c9
  currentEpoch:     fnSel("currentEpoch()"),     // 0x76671808
  epochOfDay:       fnSel("epochOfDay(uint256)"),
  dayStart:         fnSel("dayStart(uint256)"),  // 0x65b09d2d
  dailyOpensAfter:  fnSel("DAILY_OPENS_AFTER()"),// 0xa4b5c200
  burnIntervalEpochs: fnSel("BURN_INTERVAL_EPOCHS()"), // 0x29e55d58
  dailyMaxLgns:     fnSel("dailyMaximumLgns()"), // 0x020bb577
  burnedLgnsToday:  fnSel("burnedLgnsToday()"),  // 0xcb9ebaf2
  minimumStake:     fnSel("minimumStake()"),     // 0xec5ffac2
  feeBps:           fnSel("feeBps()"),
  stakeOf:          fnSel("stakeOf(address)"),   // 0x42623360
  balanceOf:        fnSel("balanceOf(address)"), // 0x70a08231
  burnEpochOf:      fnSel("burnEpochOf(address)"),// 0x99e02c2d
  poolBalances:     fnSel("balances(address)"),           // 0x27e235e3
  owner:            fnSel("owner()"),                     // 0x8da5cb5b
  pendingOwner:     fnSel("pendingOwner()"),              // 0xe30c3978
  relayer:          fnSel("relayer()"),                   // 0x8406c079
  totalUserBalances:fnSel("totalUserBalances()"),         // 0x74a6d16e
  relayerCredit:    fnSel("relayerCredit()"),             // 0x0fd6c5fa
  protocolFeeCredit:fnSel("protocolFeeCredit()"),         // 0xefb52a35
  isLockWindow:     fnSel("isLockWindow()"),              // 0x06ea408f
  lastExecutedDay:  fnSel("lastExecutedDay()"),           // 0xbf29ba1f
  usedIntentNonce:  fnSel("usedIntentNonce(address,uint256)"),
  dayStatus:        fnSel("dayStatus(uint256,address)"),
  daiRateBps:       "0xbe7f8c68",
  lgnsPowerRate:    fnSel("lgnsPowerRate()"),             // 0x3498100a
};

// 与守护进程完全一致的严格十进制整数美分解析器（拒绝科学计数、超 2 位小数、负值或越界值，零浮点误差）
function parseStrictDaiCents(rawVal, minCents, maxCents, defaultCents) {
  const raw = rawVal !== undefined && rawVal !== null ? String(rawVal).trim() : "";
  const m = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(raw);
  if (m) {
    const cents = parseInt(m[1], 10) * 100 + parseInt((m[2] || "").padEnd(2, "0"), 10);
    if (Number.isSafeInteger(cents) && cents >= minCents && cents <= maxCents) return cents;
  }
  return defaultCents;
}

function getMinProfitCents(env) {
  return parseStrictDaiCents(
    env && env.BURN7702_MIN_PROFIT_DAI,
    MIN_PROFIT_FLOOR_CENTS,
    MAX_PROFIT_CEIL_CENTS,
    DEFAULT_MIN_PROFIT_CENTS
  );
}

let _marketCache = { key: "", ts: 0, val: null };

// 同一确定性区块快照原子读取 PowerLedger 倍率、LGNS/DAI 深池双储备与合约实时费率（彻底杜绝跨区块混读，任何异常 fail-closed）
async function readMarketEconomics(pinnedBlockNum, poolAddr, useCache) {
  const poolKey = isAddr(poolAddr) ? poolAddr.toLowerCase() : "";
  if (useCache && _marketCache.val && _marketCache.key === poolKey && (Date.now() - _marketCache.ts) < 4000) {
    return _marketCache.val;
  }
  const pPool = padAddr(LGNS_DAI_POOL);
  const readAtBlockTag = async (tag, blkNum) => {
    const calls = [
      ["eth_call", [{ to: LEDGER, data: SEL.daiRateBps }, tag]],
      ["eth_call", [{ to: LEDGER, data: SEL.lgnsPowerRate }, tag]],
      ["eth_call", [{ to: DAI, data: SEL.balanceOf + pPool }, tag]],
      ["eth_call", [{ to: LGNS, data: SEL.balanceOf + pPool }, tag]],
    ];
    if (poolKey) calls.push(["eth_call", [{ to: poolKey, data: SEL.feeBps }, tag]]);
    const rs = await rpcBatch(calls);
    const daiRateBps = u256WordStrict(rs[0], "daiRateBps");
    const lgnsPowerRateWei = u256WordStrict(rs[1], "lgnsPowerRate");
    const poolDaiWei = u256WordStrict(rs[2], "lgnsPoolDai");
    const poolLgns9 = u256WordStrict(rs[3], "lgnsPoolLgns");
    const feeBps = poolKey ? u256WordStrict(rs[4], "feeBps") : null;
    if (
      daiRateBps < MIN_DAI_RATE_BPS || daiRateBps > MAX_DAI_RATE_BPS ||
      lgnsPowerRateWei < MIN_LGNS_POWER_RATE_WEI || lgnsPowerRateWei > MAX_LGNS_POWER_RATE_WEI ||
      poolDaiWei < MIN_DEX_DAI_WEI || poolLgns9 < MIN_DEX_LGNS_9 ||
      (feeBps !== null && feeBps > HARD_MAX_FEE_BPS)
    ) {
      return null;
    }
    return { blockNum: blkNum, daiRateBps, lgnsPowerRateWei, poolDaiWei, poolLgns9, feeBps };
  };
  try {
    let res = null;
    if (Number.isSafeInteger(pinnedBlockNum) && pinnedBlockNum > 0) {
      try {
        res = await readAtBlockTag("0x" + pinnedBlockNum.toString(16), pinnedBlockNum);
      } catch (e) {
        console.error("readMarketEconomics pinned block failed, retrying fresh block:", String((e && e.message) || e));
      }
    }
    if (!res) {
      const blkRes = await rpcBatch([["eth_blockNumber", []]]);
      const freshNum = Number(biStrict(blkRes[0], "eth_blockNumber"));
      if (!Number.isSafeInteger(freshNum) || freshNum <= 0) return null;
      res = await readAtBlockTag("0x" + freshNum.toString(16), freshNum);
    }
    if (res && useCache) {
      _marketCache = { key: poolKey, ts: Date.now(), val: res };
    }
    return res;
  } catch (e) {
    console.error("readMarketEconomics failed:", String((e && e.message) || e));
    return null;
  }
}

// 方案 A 双重自动熔断判定（纯 BigInt 精确计算，零浮点漂移，按保守未预授耗气 246,000 gas 兜底）：
//   1. 200 DAI 封顶赢面校验：对手 95% 中位气价超过 min(200 DAI 合约极限, 65 万 gwei 提交硬顶) -> 自动休眠 0 扣费；
//   2. 低利润熔断校验：客户预估净省（对比 DAI 00:00/12:00 通道）跌破 minProfitCents（默认 50 DAI，硬下限 40 DAI）-> 自动停枪 0 扣费；
//   3. 排期或币价源 fail-closed：任一不可读时强制暂停入队与发车，严禁盲发。
function evaluateProfitGuard(sched, battle, market, minProfitCentsInput) {
  const minProfitCents = (Number.isSafeInteger(minProfitCentsInput) && minProfitCentsInput >= MIN_PROFIT_FLOOR_CENTS && minProfitCentsInput <= MAX_PROFIT_CEIL_CENTS)
    ? minProfitCentsInput
    : DEFAULT_MIN_PROFIT_CENTS;
  const minProfitWei = BigInt(minProfitCents) * 10000000000000000n;
  const minProfitNum = minProfitCents / 100;

  let feeBps = DEFAULT_FEE_BPS;
  if (market && typeof market.feeBps === "bigint" && market.feeBps >= 0n && market.feeBps <= HARD_MAX_FEE_BPS) {
    feeBps = market.feeBps;
  } else if (sched && sched.feeBps !== undefined && sched.feeBps !== null) {
    const fbNum = Number(sched.feeBps);
    if (Number.isInteger(fbNum) && fbNum >= 0 && fbNum <= Number(HARD_MAX_FEE_BPS)) feeBps = BigInt(fbNum);
  }

  const latMedGwei = BigInt(Math.max(1, Math.floor(Number((battle && battle.latest && battle.latest.medWinGwei) || 1202099))));
  const maxPoolGasWei = (MAX_TOTAL_COST_WEI * 10000n) / (MAX_BILLED_GAS * (10000n + feeBps));
  const capBidLimitWei = maxPoolGasWei < MAX_SUBMIT_GAS_PRICE_WEI ? maxPoolGasWei : MAX_SUBMIT_GAS_PRICE_WEI;
  const maxPoolGasGwei = Number(capBidLimitWei / 1000000000n);
  const dynFloorWei = (latMedGwei * 1000000000n * COMPETITIVE_FLOOR_BPS) / 10000n;
  const competitiveFloorWei = dynFloorWei > MIN_GAS_PRICE_WEI ? dynFloorWei : MIN_GAS_PRICE_WEI;
  const competitiveFloorGwei = Number(competitiveFloorWei / 1000000000n);

  if (!sched) {
    return {
      mode: "paused",
      canLaunch: false,
      reason: "schedule_unavailable",
      reasonText: "链上排期与费率暂不可读，已触发安全暂停（0 扣费）",
      minProfitDai: minProfitNum,
      warnProfitDai: Math.max(minProfitNum + 10, PROFIT_WARN_DAI),
      maxDepositDai: MAX_DEPOSIT_DAI,
      feeBps: Number(feeBps),
      latMedGwei: Number(latMedGwei),
      competitiveFloorGwei,
      maxPoolGasGwei,
      profitMaxGasGwei: 0,
      effectiveMaxBidGwei: 0,
      plannedBidGwei: 0,
      daiChannelCostDai: null,
      lgnsPriceDai: null,
      lgns500CostDai: null,
      estGasFeeDai: null,
      estNetProfitDai: null,
      estNetProfitAtCapDai: null,
    };
  }

  if (!market) {
    return {
      mode: "paused",
      canLaunch: false,
      reason: "price_unavailable",
      reasonText: "链上实时 LGNS 币价或算力倍率暂不可读，已触发安全暂停（0 扣费）",
      minProfitDai: minProfitNum,
      warnProfitDai: Math.max(minProfitNum + 10, PROFIT_WARN_DAI),
      maxDepositDai: MAX_DEPOSIT_DAI,
      feeBps: Number(feeBps),
      latMedGwei: Number(latMedGwei),
      competitiveFloorGwei,
      maxPoolGasGwei,
      profitMaxGasGwei: 0,
      effectiveMaxBidGwei: 0,
      plannedBidGwei: 0,
      daiChannelCostDai: null,
      lgnsPriceDai: null,
      lgns500CostDai: null,
      estGasFeeDai: null,
      estNetProfitDai: null,
      estNetProfitAtCapDai: null,
    };
  }

  const expectedPowerWei = (FIXED_LGNS * market.lgnsPowerRateWei) / 1000000000n;
  const daiChannelCostWei = (expectedPowerWei * 10000n) / market.daiRateBps;
  const lgns500CostWei = (FIXED_LGNS * market.poolDaiWei) / market.poolLgns9;
  const lgnsPriceScaled = (market.poolDaiWei * 1000000n) / (market.poolLgns9 * 1000000000n); // 1e6 scale
  const lgnsPriceDai = Number(lgnsPriceScaled) / 1e6;

  const profitBudgetWei = daiChannelCostWei > (lgns500CostWei + minProfitWei)
    ? (daiChannelCostWei - lgns500CostWei - minProfitWei)
    : 0n;
  const profitMaxGasWei = (profitBudgetWei * 10000n) / (EST_ACTUAL_WIN_GAS * (10000n + feeBps));
  const profitMaxGasGwei = Number(profitMaxGasWei / 1000000000n);
  const effectiveMaxBidWei = capBidLimitWei < profitMaxGasWei ? capBidLimitWei : profitMaxGasWei;
  const effectiveMaxBidGwei = Number(effectiveMaxBidWei / 1000000000n);

  const calcGasFeeWei = (gpWei) => (EST_ACTUAL_WIN_GAS * gpWei * (10000n + feeBps)) / 10000n;
  const signedDai = (w) => {
    const neg = w < 0n;
    const abs = neg ? -w : w;
    const v = Number((abs * 100n) / 1000000000000000000n) / 100;
    return neg ? -v : v;
  };

  const estGasFeeAtCapWei = calcGasFeeWei(capBidLimitWei);
  const estNetProfitAtCapWei = daiChannelCostWei - lgns500CostWei - estGasFeeAtCapWei;
  const estGasFeeAtMarketWei = calcGasFeeWei(competitiveFloorWei);
  const estNetProfitAtMarketWei = daiChannelCostWei - lgns500CostWei - estGasFeeAtMarketWei;

  let canLaunch = false;
  let reason = "ok";
  let reasonText = "";
  let plannedBidWei = 0n;
  let estGasFeeWei = estGasFeeAtMarketWei;
  let estNetProfitWei = estNetProfitAtMarketWei;

  const estGasFeeAtMinWei = calcGasFeeWei(MIN_GAS_PRICE_WEI);
  const estNetProfitAtMinWei = daiChannelCostWei - lgns500CostWei - estGasFeeAtMinWei;
  if (profitMaxGasWei < MIN_GAS_PRICE_WEI) {
    reason = "low_profit";
    estGasFeeWei = estGasFeeAtMinWei;
    estNetProfitWei = estNetProfitAtMinWei;
    reasonText = "触发低利润熔断（即便按 20 万 gwei 最低气价预估净省仅 " + signedDai(estNetProfitAtMinWei).toFixed(1) + " DAI，低于 " + minProfitNum + " DAI 红线 · 自动停枪 0 扣费）";
  } else if (competitiveFloorWei > capBidLimitWei) {
    reason = "gas_over_cap";
    reasonText = "对手中标中位 " + (Number(latMedGwei) / 10000).toFixed(1) + " 万 gwei，超出方案 A 200 DAI 封顶极限（" + (maxPoolGasGwei / 10000).toFixed(1) + " 万 gwei），硬抢必败已自动休眠停枪（0 扣费）";
  } else if (competitiveFloorWei > profitMaxGasWei) {
    reason = "low_profit";
    reasonText = "按昨日竞价底线预估净省仅 " + signedDai(estNetProfitAtMarketWei).toFixed(1) + " DAI，低于 " + minProfitNum + " DAI 利润熔断红线，已自动停枪（0 扣费）";
  } else {
    const rawTargetWei = (latMedGwei * 1000000000n * 10500n) / 10000n;
    const boundedTarget = rawTargetWei > effectiveMaxBidWei ? effectiveMaxBidWei : rawTargetWei;
    plannedBidWei = boundedTarget > competitiveFloorWei ? boundedTarget : competitiveFloorWei;
    estGasFeeWei = calcGasFeeWei(plannedBidWei);
    estNetProfitWei = daiChannelCostWei - lgns500CostWei - estGasFeeWei;
    canLaunch = estNetProfitWei >= minProfitWei;
    reason = canLaunch ? "ok" : "low_profit";
    reasonText = canLaunch
      ? ("当前处于可抢窗口：预估出价 " + (Number(plannedBidWei / 1000000000n) / 10000).toFixed(1) + " 万 gwei，预估单号净省约 " + signedDai(estNetProfitWei).toFixed(1) + " DAI（≥ " + minProfitNum + " DAI 利润红线）")
      : ("预估净省 " + signedDai(estNetProfitWei).toFixed(1) + " DAI 低于 " + minProfitNum + " DAI 利润熔断红线，已自动停枪（0 扣费）");
  }

  return {
    mode: canLaunch ? "active" : "paused",
    canLaunch,
    reason,
    reasonText,
    minProfitDai: minProfitNum,
    warnProfitDai: Math.max(minProfitNum + 10, PROFIT_WARN_DAI),
    maxDepositDai: MAX_DEPOSIT_DAI,
    feeBps: Number(feeBps),
    latMedGwei: Number(latMedGwei),
    competitiveFloorGwei,
    maxPoolGasGwei,
    profitMaxGasGwei,
    effectiveMaxBidGwei,
    plannedBidGwei: Number(plannedBidWei / 1000000000n),
    daiChannelCostDai: signedDai(daiChannelCostWei),
    lgnsPriceDai: Number(lgnsPriceDai.toFixed(6)),
    lgns500CostDai: signedDai(lgns500CostWei),
    estGasFeeDai: signedDai(estGasFeeWei),
    estNetProfitDai: signedDai(estNetProfitWei),
    estNetProfitAtCapDai: signedDai(estNetProfitAtCapWei),
  };
}

function wordToAddr(hex, allowZero) {
  if (typeof hex !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(hex)) {
    throw new Error("ABI address word 格式异常");
  }
  const addr = "0x" + hex.slice(26).toLowerCase();
  if (!allowZero && addr === ZERO_ADDR) {
    throw new Error("链上关键地址异常为零地址");
  }
  return addr;
}

function publicRunView(r) {
  if (!r || typeof r !== "object") return null;
  const n0 = (v) => { const x = Number(v); return Number.isFinite(x) && x >= 0 ? x : 0; };
  const tsRaw = (r.ts !== undefined && r.ts !== null && Number(r.ts) > 0) ? r.ts : r.reportedAt;
  return {
    day: Math.floor(n0(r.day)),
    submitted: Math.floor(n0(r.submitted)),
    won: Math.floor(n0(r.won)),
    gasPriceGwei: Math.floor(n0(r.gasPriceGwei)),
    totalChargedDai: Number(n0(r.totalChargedDai).toFixed(4)),
    execTx: (typeof r.execTx === "string" && isHex32(r.execTx)) ? r.execTx.toLowerCase() : "",
    note: String(r.note || "").slice(0, 180),
    ts: Math.floor(n0(tsRaw)),
  };
}

function calcLaunchNeedWei(n, gpGwei) {
  const cnt = Math.max(1, Math.min(MAX_BATCH_SIZE, Math.floor(Number(n) || 1)));
  const gp = BigInt(Math.max(1, Math.floor(Number(gpGwei) || 1202099)));
  // V2 fireStaged 气限：340k 固定（覆盖入场与末户 400k 保护线）+ 165k/户（实测 130–135k/户）
  const gasLim = BigInt(Math.min(17500000, 340000 + 165000 * cnt));
  // 与守护进程硬签名上限 100% 对齐：stage 气价硬顶 10,000 gwei、settle/finalize 气价硬顶 25,000 gwei、bind/revoke 硬顶 50,000 gwei + 20 DAI 缓冲
  const stageGasLim = BigInt(Math.min(8000000, 250000 + 120000 * cnt));
  const settleGasLim = BigInt(Math.min(6000000, 250000 + 80000 * cnt));
  const stageSettleRes = stageGasLim * 10000n * 1000000000n + settleGasLim * 25000n * 1000000000n;
  const maintRes = BigInt(200000 + 70000 * cnt) * 50000n * 1000000000n + stageSettleRes + 20n * 1000000000000000000n;
  return gasLim * gp * 1000000000n + maintRes;
}

function calcRelayerCapacity(relayerDaiWei, refGwei) {
  const gp = Math.max(200000, Math.floor(Number(refGwei) || 1280000));
  let maxUsers = 0;
  for (let n = 1; n <= MAX_BATCH_SIZE; n++) {
    if (relayerDaiWei >= calcLaunchNeedWei(n, gp)) maxUsers = n;
    else break;
  }
  const tiers = [1, 3, 10, 25, 55].map((n) => {
    const need = calcLaunchNeedWei(n, gp);
    const short = need > relayerDaiWei ? (need - relayerDaiWei) : 0n;
    return {
      users: n,
      needDai: weiToDaiNumber(need.toString()),
      shortfallDai: weiToDaiNumber(short.toString()),
    };
  });
  return { refGwei: gp, maxUsers, tiers };
}

async function readChainSchedule(poolAddr) {
  const MAX_SAFE_BI = BigInt(Number.MAX_SAFE_INTEGER);
  const bHead = await rpcBatch([["eth_getBlockByNumber", ["latest", false]]]);
  const head = bHead[0];
  if (!head || typeof head.timestamp !== "string" || typeof head.number !== "string") {
    throw new Error("RPC latest block 字段不完整");
  }
  const blockTsBi = biStrict(head.timestamp, "block.timestamp");
  const blockNumBi = biStrict(head.number, "block.number");
  if (blockNumBi <= 0n || blockNumBi > MAX_SAFE_BI || blockTsBi <= 0n || blockTsBi > MAX_SAFE_BI) {
    throw new Error("RPC latest block 数值异常");
  }
  const blockTs = Number(blockTsBi);
  const blockNum = Number(blockNumBi);
  const blkTag = "0x" + blockNumBi.toString(16);

  const b1Calls = [
    ["eth_call", [{ to: CLOCK, data: SEL.currentDay }, blkTag]],
    ["eth_call", [{ to: CLOCK, data: SEL.currentEpoch }, blkTag]],
    ["eth_call", [{ to: GATE,  data: SEL.dailyOpensAfter }, blkTag]],
    ["eth_call", [{ to: GATE,  data: SEL.dailyMaxLgns }, blkTag]],
    ["eth_call", [{ to: GATE,  data: SEL.burnedLgnsToday }, blkTag]],
    ["eth_call", [{ to: GATE,  data: SEL.minimumStake }, blkTag]],
    ["eth_call", [{ to: GATE,  data: SEL.burnIntervalEpochs }, blkTag]],
  ];
  let feeIdx = -1;
  if (isAddr(poolAddr)) {
    feeIdx = b1Calls.length;
    b1Calls.push(["eth_call", [{ to: poolAddr, data: SEL.feeBps }, blkTag]]);
  }
  const b1 = await rpcBatch(b1Calls);
  const curDay = biStrict(b1[0], "currentDay");
  const curEpoch = biStrict(b1[1], "currentEpoch");
  const opensAfter = biStrict(b1[2], "DAILY_OPENS_AFTER");
  const dailyMax = biStrict(b1[3], "dailyMaximumLgns");
  const burnedToday = biStrict(b1[4], "burnedLgnsToday");
  const minStake = biStrict(b1[5], "minimumStake");
  const burnIntervalEpochs = biStrict(b1[6], "BURN_INTERVAL_EPOCHS");
  const feeBps = feeIdx >= 0 ? biStrict(b1[feeIdx], "feeBps") : DEFAULT_FEE_BPS;

  if (
    curDay <= 0n ||
    curDay >= MAX_SAFE_BI ||
    curEpoch <= 0n ||
    curEpoch >= MAX_SAFE_BI ||
    opensAfter <= 0n ||
    opensAfter > MAX_SAFE_BI ||
    dailyMax <= 0n ||
    burnIntervalEpochs < 1n ||
    burnIntervalEpochs > MAX_BURN_INTERVAL_EPOCHS
  ) {
    throw new Error("链上 Clock/Gate 参数读取异常");
  }

  const b2 = await rpcBatch([
    ["eth_call", [{ to: CLOCK, data: SEL.dayStart + padU256(curDay) }, blkTag]],
    ["eth_call", [{ to: CLOCK, data: SEL.dayStart + padU256(curDay + 1n) }, blkTag]],
    ["eth_call", [{ to: CLOCK, data: SEL.epochOfDay + padU256(curDay) }, blkTag]],
    ["eth_call", [{ to: CLOCK, data: SEL.epochOfDay + padU256(curDay + 1n) }, blkTag]],
  ]);
  const todayStart = Number(biStrict(b2[0], "dayStart(curDay)"));
  const nextStart = Number(biStrict(b2[1], "dayStart(curDay+1)"));
  const todayEpoch = biStrict(b2[2], "epochOfDay(curDay)");
  const nextDayEpoch = biStrict(b2[3], "epochOfDay(curDay+1)");
  if (
    todayEpoch !== curEpoch ||
    nextDayEpoch < todayEpoch ||
    nextDayEpoch > todayEpoch + 1n ||
    nextDayEpoch > MAX_SAFE_BI
  ) {
    throw new Error("链上 epochOfDay 参数读取异常");
  }
  const todayOpenTs = todayStart + Number(opensAfter);
  const todayClosed = blockTs > todayOpenTs + Number(MAX_WINDOW_SEC) || burnedToday + FIXED_LGNS > dailyMax;
  const targetDay = todayClosed ? Number(curDay + 1n) : Number(curDay);
  const targetEpoch = todayClosed ? Number(nextDayEpoch) : Number(todayEpoch);
  const targetOpenTs = todayClosed ? (nextStart + Number(opensAfter)) : todayOpenTs;
  const remSlotsToday = dailyMax > burnedToday ? Number((dailyMax - burnedToday) / FIXED_LGNS) : 0;

  return {
    blockNum,
    blockTs,
    currentDay: Number(curDay),
    currentEpoch: Number(curEpoch),
    targetEpoch,
    burnIntervalEpochs: Number(burnIntervalEpochs),
    burnIntervalDays: Number(burnIntervalEpochs) * 7,
    dailyMaxLgns: dailyMax.toString(),
    burnedTodayLgns: burnedToday.toString(),
    remainingSlotsToday: remSlotsToday,
    minimumStakeLgns: minStake.toString(),
    feeBps: Number(feeBps),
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

// 仅接受专属 BURN7702_KEY 且只从请求头读取，彻底阻断旁路密钥与 URL 日志泄露（所有写操作与原始票据读取独占）
function keyOk(req, env) {
  const want = env && env.BURN7702_KEY ? String(env.BURN7702_KEY) : "";
  if (!want) return false;
  const got = req.headers.get("x-burn-key") || "";
  return safeEq(got, want);
}

// 站长只读后台面板鉴权（仅用于 GET ?admin=panel 脱敏视图，严禁放行任何写操作或原始签名票据）
async function panelKeyOk(req, env) {
  if (keyOk(req, env)) return true;
  const fbWant = env && env.FEEDBACK_KEY ? String(env.FEEDBACK_KEY) : "";
  const got = req.headers.get("x-key") || "";
  if (fbWant && safeEq(got, fbWant)) return true;
  return readOnlyCockpitKeyOk(req, env);
}

function getKV(env) {
  return (env && (env.KV || env.TEAM_KV)) || null;
}

function getDB(env) {
  return (env && (env.CNH_DB || env.DB)) || null;
}

const bpSchemaReady = new WeakSet();
const bpMigratedDaysByDb = new WeakMap();
async function ensureBurnPoolSchema(db) {
  if (!db) return false;
  if (bpSchemaReady.has(db)) return true;
  await db.batch([
    db.prepare(
      "CREATE TABLE IF NOT EXISTS burn_pool_tickets (" +
      "day INTEGER NOT NULL, " +
      "user_addr TEXT NOT NULL, " +
      "state TEXT NOT NULL, " +
      "queued_at INTEGER NOT NULL DEFAULT 0, " +
      "data_json TEXT NOT NULL, " +
      "updated_at INTEGER NOT NULL, " +
      "PRIMARY KEY (day, user_addr))"
    ),
    db.prepare("CREATE INDEX IF NOT EXISTS idx_bp_tickets_day_order ON burn_pool_tickets(day, queued_at ASC, user_addr ASC)"),
    db.prepare(
      "CREATE TABLE IF NOT EXISTS burn_pool_claims (" +
      "day INTEGER PRIMARY KEY, " +
      "status TEXT NOT NULL, " +
      "claim_id TEXT NOT NULL, " +
      "data_json TEXT NOT NULL, " +
      "updated_at INTEGER NOT NULL)"
    ),
    db.prepare(
      "CREATE TABLE IF NOT EXISTS burn_pool_kv_migrated (" +
      "day INTEGER PRIMARY KEY, " +
      "migrated_at INTEGER NOT NULL)"
    ),
  ]);
  bpSchemaReady.add(db);
  return true;
}

function getMigratedSet(db) {
  let s = bpMigratedDaysByDb.get(db);
  if (!s) {
    s = new Set();
    bpMigratedDaysByDb.set(db, s);
  }
  return s;
}

// KV -> D1 单日幂等一次性迁移：确保启用 D1 切换窗口内，当日在途 KV 票据、旧 KV 认领快照与历史票据 100% 同源迁入 D1，彻底消除队列/认领分裂
async function ensureDayMigratedFromKV(env, day) {
  const db = getDB(env);
  const kv = getKV(env);
  const d = Number(day || 0);
  if (!db || !kv || !Number.isSafeInteger(d) || d <= 0) return;
  await ensureBurnPoolSchema(db);
  const memSet = getMigratedSet(db);
  if (memSet.has(d)) return;

  const doneRow = await db.prepare("SELECT day FROM burn_pool_kv_migrated WHERE day = ?").bind(d).first();
  if (doneRow && Number(doneRow.day) === d) {
    memSet.add(d);
    return;
  }

  const nowMs = Date.now();
  const legacyClaim = await kv.get(CLAIM_PREFIX + String(d), "json");
  const prefix = TPREFIX + String(d) + ":";
  let cursor = undefined;
  const keys = [];
  let listComplete = false;
  for (let page = 0; page < 50; page++) {
    const res = await kv.list({ prefix, limit: 1000, cursor });
    if (res && Array.isArray(res.keys)) {
      for (let i = 0; i < res.keys.length; i++) keys.push(res.keys[i].name);
    }
    if (!res || res.list_complete || !res.cursor) {
      listComplete = !!(res ? (res.list_complete !== false) : true);
      break;
    }
    cursor = res.cursor;
  }
  if (!listComplete) {
    throw new Error("KV 历史票据迁移分页截断，请重试");
  }

  const kvTickets = keys.length ? (await Promise.all(keys.map((k) => kv.get(k, "json")))).filter(Boolean) : [];
  const stmts = [];
  for (let i = 0; i < kvTickets.length; i++) {
    const t = kvTickets[i];
    if (!t || typeof t !== "object" || !isAddr(t.user)) continue;
    const u = String(t.user).toLowerCase();
    const st = String(t.state || "queued");
    const qAt = Number.isFinite(Number(t.queuedAt)) ? Math.floor(Number(t.queuedAt)) : 0;
    stmts.push(
      db.prepare(
        "INSERT OR IGNORE INTO burn_pool_tickets(day, user_addr, state, queued_at, data_json, updated_at) VALUES (?, ?, ?, ?, ?, ?)"
      ).bind(d, u, st, qAt, JSON.stringify(t), nowMs)
    );
  }
  if (legacyClaim && typeof legacyClaim === "object") {
    const cStatus = String(legacyClaim.status || "complete");
    const cId = String(legacyClaim.claimId || ("c-" + String(d)));
    stmts.push(
      db.prepare(
        "INSERT OR IGNORE INTO burn_pool_claims(day, status, claim_id, data_json, updated_at) VALUES (?, ?, ?, ?, ?)"
      ).bind(d, cStatus, cId, JSON.stringify(legacyClaim), nowMs)
    );
  }
  stmts.push(
    db.prepare("INSERT OR IGNORE INTO burn_pool_kv_migrated(day, migrated_at) VALUES (?, ?)").bind(d, nowMs)
  );
  // 分批提交防超单次 batch 语句数上限，最后落标已迁移
  const CHUNK = 40;
  for (let i = 0; i < stmts.length; i += CHUNK) {
    await db.batch(stmts.slice(i, i + CHUNK));
  }
  memSet.add(d);
}

async function getTicketRow(env, day, user) {
  const db = getDB(env);
  const kv = getKV(env);
  const u = String(user || "").toLowerCase();
  const d = Number(day || 0);
  if (db) {
    await ensureDayMigratedFromKV(env, d);
    await ensureBurnPoolSchema(db);
    let row = await db.prepare(
      "SELECT data_json, updated_at FROM burn_pool_tickets WHERE day = ? AND user_addr = ?"
    ).bind(d, u).first();
    if (!row && kv && isAddr(u)) {
      // 兜底处理切换瞬间 KV list 延迟漏扫的单键历史票据：INSERT OR IGNORE 回填后再直读 D1（绝不返回 updatedAt=0）
      const legacyRec = await kv.get(TPREFIX + String(d) + ":" + u, "json");
      if (legacyRec && typeof legacyRec === "object" && isAddr(legacyRec.user)) {
        const nowMs = Date.now();
        const qAt = Number.isFinite(Number(legacyRec.queuedAt)) ? Math.floor(Number(legacyRec.queuedAt)) : 0;
        await db.prepare(
          "INSERT OR IGNORE INTO burn_pool_tickets(day, user_addr, state, queued_at, data_json, updated_at) VALUES (?, ?, ?, ?, ?, ?)"
        ).bind(d, u, String(legacyRec.state || "queued"), qAt, JSON.stringify(legacyRec), nowMs).run();
        row = await db.prepare(
          "SELECT data_json, updated_at FROM burn_pool_tickets WHERE day = ? AND user_addr = ?"
        ).bind(d, u).first();
      }
    }
    if (!row || typeof row.data_json !== "string") return { record: null, updatedAt: 0 };
    return { record: JSON.parse(row.data_json), updatedAt: Number(row.updated_at || 0) };
  }
  if (!kv) return { record: null, updatedAt: 0 };
  const rec = await kv.get(TPREFIX + String(d) + ":" + u, "json");
  return { record: rec || null, updatedAt: 0 };
}

async function getClaimRow(env, day) {
  const db = getDB(env);
  const kv = getKV(env);
  const d = Number(day || 0);
  if (db) {
    await ensureDayMigratedFromKV(env, d);
    await ensureBurnPoolSchema(db);
    const row = await db.prepare("SELECT status, claim_id, data_json, updated_at FROM burn_pool_claims WHERE day = ?").bind(d).first();
    if (!row || typeof row.data_json !== "string") return null;
    return {
      status: String(row.status || ""),
      claimId: String(row.claim_id || ""),
      snap: JSON.parse(row.data_json),
      updatedAt: Number(row.updated_at || 0),
    };
  }
  if (!kv) return null;
  const legacy = await kv.get(CLAIM_PREFIX + String(d), "json");
  if (!legacy) return null;
  return { status: String(legacy.status || "complete"), claimId: String(legacy.claimId || ""), snap: legacy, updatedAt: 0 };
}

async function getClaimSnap(env, day) {
  const row = await getClaimRow(env, day);
  return row ? row.snap : null;
}

async function getConfig(env) {
  const kv = getKV(env);
  const envPool = isAddr(env && env.BURN7702_POOL_ADDR) ? env.BURN7702_POOL_ADDR.toLowerCase() : "";
  const envDel = isAddr(env && env.BURN7702_DELEGATE_ADDR) ? env.BURN7702_DELEGATE_ADDR.toLowerCase() : "";
  let stored = null;
  if (kv) {
    try { stored = await kv.get(CFG_KEY, "json"); } catch (e) {}
  }
  const poolAddr = envPool || (stored && isAddr(stored.poolAddr) ? stored.poolAddr.toLowerCase() : "");
  const delegateAddr = envDel || (stored && isAddr(stored.delegateAddr) ? stored.delegateAddr.toLowerCase() : "");
  const envSignerSha = (env && typeof env.BURN7702_SIGNER_SHA256 === "string" && /^[0-9a-fA-F]{64}$/.test(env.BURN7702_SIGNER_SHA256.trim()))
    ? env.BURN7702_SIGNER_SHA256.trim().toLowerCase() : "";
  const signerSha256 = envSignerSha || SIGNER_SHA256_DEFAULT;
  return {
    poolAddr,
    delegateAddr,
    envPoolPinned: !!envPool,
    envDelPinned: !!envDel,
    envPinned: !!(envPool && envDel),
    poolReady: !!(poolAddr && delegateAddr),
    signerSha256,
  };
}

// 强一致拉取单日票据（生产优先 D1 burn_pool_tickets 零延迟强一致；首次访问自动将当日历史 KV 票据同源迁入 D1；仅无 D1 时回退 KV 分页）
async function listDayTickets(env, day) {
  const db = getDB(env);
  const d = Number(day || 0);
  if (db) {
    await ensureDayMigratedFromKV(env, d);
    await ensureBurnPoolSchema(db);
    const res = await db.prepare(
      "SELECT data_json FROM burn_pool_tickets WHERE day = ? ORDER BY queued_at ASC, user_addr ASC"
    ).bind(d).all();
    if (!res || !Array.isArray(res.results)) {
      throw new Error("D1 票据查询返回结构异常");
    }
    const out = [];
    const rows = res.results;
    for (let i = 0; i < rows.length; i++) {
      if (rows[i] && typeof rows[i].data_json === "string") {
        out.push(JSON.parse(rows[i].data_json));
      }
    }
    return out;
  }
  const kv = getKV(env);
  if (!kv) return [];
  const prefix = TPREFIX + String(d) + ":";
  let cursor = undefined;
  const keys = [];
  let listComplete = false;
  for (let page = 0; page < 50; page++) {
    const res = await kv.list({ prefix, limit: 1000, cursor });
    if (res && Array.isArray(res.keys)) {
      for (let i = 0; i < res.keys.length; i++) keys.push(res.keys[i].name);
    }
    if (!res || res.list_complete || !res.cursor) {
      listComplete = !!(res ? (res.list_complete !== false) : true);
      break;
    }
    cursor = res.cursor;
  }
  if (!listComplete) {
    throw new Error("KV 票据列表分页截断，已中止读取");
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
    totalSlots += (d.totalSlots !== undefined && d.totalSlots !== null) ? Number(d.totalSlots) : 400;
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
    batchSharePct: totalSlots > 0 ? Number(((batchWon / totalSlots) * 100).toFixed(2)) : null,
    soloWon,
    soloFail,
    soloWinPct: soloAttempts > 0 ? Number(((soloWon / soloAttempts) * 100).toFixed(1)) : null,
    soloFailPct: soloAttempts > 0 ? Number(((soloFail / soloAttempts) * 100).toFixed(1)) : null,
    latest,
    days: recent,
  };
}

function publicTicketView(t) {
  if (!t) return null;
  let pubResult = null;
  if (t.result && typeof t.result === "object") {
    let derivedDai = null;
    if (typeof t.result.chargedWei === "string" && /^[0-9]{1,78}$/.test(t.result.chargedWei)) {
      try { derivedDai = weiToDaiNumber(t.result.chargedWei); } catch (e) {}
    }
    pubResult = {
      won: t.result.won === true,
      chargedWei: typeof t.result.chargedWei === "string" ? t.result.chargedWei : null,
      chargedDai: derivedDai,
      reasonCode: t.result.reasonCode !== undefined ? Number(t.result.reasonCode) : 0,
      execTx: t.result.execTx ? String(t.result.execTx) : "",
      settleTx: t.result.settleTx ? String(t.result.settleTx) : "",
      revokedClean: t.result.revokedClean === true,
      note: String(t.result.note || ""),
    };
  }
  return {
    user: t.user,
    targetDay: t.targetDay,
    state: t.state,
    queuedAt: t.queuedAt,
    nonce: t.authBind ? t.authBind.nonce : null,
    intentNonce: t.intent && t.intent.intentNonce !== undefined ? String(t.intent.intentNonce) : null,
    maxGasPriceGwei: (t.intent && /^[0-9]{1,78}$/.test(String(t.intent.maxGasPriceWei || ""))) ? Math.round(Number(BigInt(t.intent.maxGasPriceWei) / 1000000000n)) : 0,
    maxTotalCostDai: (t.intent && /^[0-9]{1,78}$/.test(String(t.intent.maxTotalCostWei || ""))) ? Number((Number(BigInt(t.intent.maxTotalCostWei) / 10000000000000000n) / 100).toFixed(2)) : 0,
    maxFeeBps: t.intent && t.intent.maxFeeBps !== undefined ? Number(t.intent.maxFeeBps) : Number(DEFAULT_FEE_BPS),
    result: pubResult,
  };
}

function retiredGuard(g) {
  return RETIRED && g ? { ...g, mode: "retired", canLaunch: false, reason: "retired", reasonText: RETIRED_MSG } : g;
}

export async function onRequestGet({ request, env }) {
  try {
    const kv = getKV(env);
    const url = new URL(request.url);
    const addrQ = String(url.searchParams.get("a") || "").toLowerCase();
    const adminMode = String(url.searchParams.get("admin") || "").toLowerCase();
    const isAdmin = keyOk(request, env);

    // 站长后台只读总控面板（严守零原始签名：全部票据经 publicTicketView 脱敏，并实时读链上池内余额/收益/守恒/热中继承载力）
    if (adminMode === "panel") {
      if (!(await panelKeyOk(request, env))) return jres({ ok: false, error: "后台口令无效，请重新验证" }, 401);
      const cfgP = await getConfig(env);
      let schedP = null;
      let marketP = null;
      try { schedP = await readChainSchedule(cfgP.poolAddr); } catch (e) {}
      marketP = await readMarketEconomics(schedP ? schedP.blockNum : null, cfgP.poolAddr, false);
      let statsP = DEFAULT_BATTLE_STATS, runsP = [], hbP = null;
      if (kv) {
        try { const s = await kv.get(STATS_KEY, "json"); if (s && Array.isArray(s.days) && s.days.length) statsP = s; } catch (e) {}
        try { const rr = await kv.get(RUNS_KEY, "json"); if (Array.isArray(rr)) runsP = rr.slice(0, 20); } catch (e) {}
        try { hbP = await kv.get(HB_KEY, "json"); } catch (e) {}
      }
      const battleP = summarizeBattle(statsP);
      const minProfitCentsP = getMinProfitCents(env);
      const minProfitDaiP = minProfitCentsP / 100;
      const profitGuardP = evaluateProfitGuard(schedP, battleP, marketP, minProfitCentsP);
      const defDay = schedP ? schedP.targetDay : Number((battleP.latest && battleP.latest.day) || 1);
      const rawDayQ = Number(url.searchParams.get("day") || 0);
      const reqDay = (Number.isSafeInteger(rawDayQ) && rawDayQ >= Math.max(1, defDay - 14) && rawDayQ <= defDay + 1) ? rawDayQ : defDay;
      let rawTicketsP = [];
      let ticketsReadError = false;
      if ((getDB(env) || kv) && reqDay > 0) {
        try { rawTicketsP = await listDayTickets(env, reqDay); } catch (e) { ticketsReadError = true; }
      }
      const sortStable = (a, b) => (Number(a.queuedAt || 0) - Number(b.queuedAt || 0)) || String(a.user).localeCompare(String(b.user));
      const sortedRawP = rawTicketsP.slice().sort(sortStable);
      const pubTickets = [];
      const rowNeedWeiList = [];
      for (let i = 0; i < sortedRawP.length; i++) {
        const rt = sortedRawP[i];
        const pv = publicTicketView(rt);
        if (!pv) continue;
        let needWei = null;
        if (rt && rt.intent && typeof rt.intent.maxTotalCostWei === "string" && /^[0-9]{1,78}$/.test(rt.intent.maxTotalCostWei)) {
          try {
            const parsed = BigInt(rt.intent.maxTotalCostWei);
            if (parsed > 0n) needWei = parsed;
          } catch (e) {}
        }
        pubTickets.push(pv);
        rowNeedWeiList.push(needWei);
      }

      let poolInfo = null;
      let capacity = null;
      if (cfgP.poolReady && isAddr(cfgP.poolAddr)) {
        try {
          const pHex = padAddr(cfgP.poolAddr);
          const pinnedNum = (schedP && Number.isSafeInteger(schedP.blockNum) && schedP.blockNum > 0) ? schedP.blockNum : null;
          const tryReadPoolAt = async (tag) => {
            const r1 = await rpcBatch([
              ["eth_call", [{ to: cfgP.poolAddr, data: SEL.owner }, tag]],
              ["eth_call", [{ to: cfgP.poolAddr, data: SEL.pendingOwner }, tag]],
              ["eth_call", [{ to: cfgP.poolAddr, data: SEL.relayer }, tag]],
              ["eth_call", [{ to: cfgP.poolAddr, data: SEL.feeBps }, tag]],
              ["eth_call", [{ to: cfgP.poolAddr, data: SEL.totalUserBalances }, tag]],
              ["eth_call", [{ to: cfgP.poolAddr, data: SEL.relayerCredit }, tag]],
              ["eth_call", [{ to: cfgP.poolAddr, data: SEL.protocolFeeCredit }, tag]],
              ["eth_call", [{ to: cfgP.poolAddr, data: SEL.isLockWindow }, tag]],
              ["eth_call", [{ to: cfgP.poolAddr, data: SEL.lastExecutedDay }, tag]],
              ["eth_call", [{ to: DAI, data: SEL.balanceOf + pHex }, tag]],
            ]);
            const ownerAddr = wordToAddr(r1[0], false);
            const pendingOwnerAddr = wordToAddr(r1[1], true);
            const relayerAddr = wordToAddr(r1[2], false);
            const feeBpsVal = Number(biStrict(r1[3], "feeBps"));
            const totalUserBal = biStrict(r1[4], "totalUserBalances");
            const relCredit = biStrict(r1[5], "relayerCredit");
            const protoCredit = biStrict(r1[6], "protocolFeeCredit");
            const lockWin = biStrict(r1[7], "isLockWindow") !== 0n;
            const lastExecDay = Number(biStrict(r1[8], "lastExecutedDay"));
            const poolDaiBal = biStrict(r1[9], "poolDaiBal");
            const b2Calls = [
              ["eth_call", [{ to: DAI, data: SEL.balanceOf + padAddr(relayerAddr) }, tag]],
              ["eth_call", [{ to: DAI, data: SEL.balanceOf + padAddr(ownerAddr) }, tag]],
            ];
            const uniqUsers = [];
            const seenU = new Set();
            const orderedForBal = pubTickets.filter((t) => t.state === "queued" || t.state === "claimed").concat(pubTickets.filter((t) => t.state !== "queued" && t.state !== "claimed"));
            for (let i = 0; i < orderedForBal.length && uniqUsers.length < MAX_BATCH_SIZE; i++) {
              const u = orderedForBal[i].user;
              if (isAddr(u) && !seenU.has(u)) { seenU.add(u); uniqUsers.push(u); }
            }
            const r2Head = await rpcBatch(b2Calls);
            const r2Users = [];
            for (let off = 0; off < uniqUsers.length; off += 30) {
              const chunk = uniqUsers.slice(off, off + 30);
              const rs = await rpcBatch(chunk.map((u) => ["eth_call", [{ to: cfgP.poolAddr, data: SEL.poolBalances + padAddr(u) }, tag]]));
              for (let k = 0; k < rs.length; k++) r2Users.push(rs[k]);
            }
            const r2 = r2Head.concat(r2Users);
            return { ownerAddr, pendingOwnerAddr, relayerAddr, feeBpsVal, totalUserBal, relCredit, protoCredit, lockWin, lastExecDay, poolDaiBal, uniqUsers, r2 };
          };

          let snap = null;
          let snapBlock = pinnedNum;
          if (pinnedNum !== null) {
            try {
              snap = await tryReadPoolAt("0x" + pinnedNum.toString(16));
            } catch (e) {
              snapBlock = null;
              snap = await tryReadPoolAt("latest");
            }
          } else {
            snap = await tryReadPoolAt("latest");
          }

          const { ownerAddr, pendingOwnerAddr, relayerAddr, feeBpsVal, totalUserBal, relCredit, protoCredit, lockWin, lastExecDay, poolDaiBal, uniqUsers, r2 } = snap;
          const sumLiab = totalUserBal + relCredit + protoCredit;
          const invOk = poolDaiBal >= sumLiab;
          const surplusWei = invOk ? (poolDaiBal - sumLiab) : 0n;
          const relayerDaiBal = biStrict(r2[0], "relayerDaiBal");
          const ownerDaiBal = biStrict(r2[1], "ownerDaiBal");
          const balWeiByUser = new Map();
          for (let i = 0; i < uniqUsers.length; i++) {
            balWeiByUser.set(uniqUsers[i], biStrict(r2[2 + i], "uPoolBal"));
          }
          for (let i = 0; i < pubTickets.length; i++) {
            const pbWei = balWeiByUser.get(pubTickets[i].user);
            if (pbWei !== undefined) {
              pubTickets[i].poolBalDai = weiToDaiNumber(pbWei.toString());
              const needWei = rowNeedWeiList[i];
              pubTickets[i].depositOk = needWei !== null ? (pbWei >= needWei) : null;
            }
          }

          const latMed = Number((battleP.latest && battleP.latest.medWinGwei) || 1202099);
          const capRefGwei = Math.min(latMed, Math.max(200000, Number(profitGuardP.maxPoolGasGwei || 1280000)));
          capacity = calcRelayerCapacity(relayerDaiBal, capRefGwei);
          poolInfo = {
            blockNumber: snapBlock,
            owner: ownerAddr,
            pendingOwner: pendingOwnerAddr !== ZERO_ADDR ? pendingOwnerAddr : "",
            relayer: relayerAddr,
            feeBps: feeBpsVal,
            feePct: Number((feeBpsVal / 100).toFixed(2)),
            isLockWindow: lockWin,
            lastExecutedDay: lastExecDay,
            totalUserBalancesWei: totalUserBal.toString(),
            totalUserBalancesDai: weiToDaiNumber(totalUserBal.toString()),
            relayerCreditWei: relCredit.toString(),
            relayerCreditDai: weiToDaiNumber(relCredit.toString()),
            protocolFeeCreditWei: protoCredit.toString(),
            protocolFeeCreditDai: weiToDaiNumber(protoCredit.toString()),
            poolDaiWei: poolDaiBal.toString(),
            poolDai: weiToDaiNumber(poolDaiBal.toString()),
            surplusDai: weiToDaiNumber(surplusWei.toString()),
            invariantOk: invOk,
            relayerDaiWei: relayerDaiBal.toString(),
            relayerDai: weiToDaiNumber(relayerDaiBal.toString()),
            ownerDai: weiToDaiNumber(ownerDaiBal.toString()),
          };
        } catch (e) {
          poolInfo = { rpcError: String((e && e.message) || e).slice(0, 120) };
        }
      }

      return jres({
        ok: true,
        panel: true,
        serverNowMs: Date.now(),
        day: reqDay,
        poolReady: cfgP.poolReady,
        poolAddr: cfgP.poolAddr,
        delegateAddr: cfgP.delegateAddr,
        maxDepositDai: MAX_DEPOSIT_DAI,
        minDepositDai: 50,
        maxSubmitGwei: Number(MAX_SUBMIT_GAS_PRICE_WEI / 1000000000n),
        minProfitDai: minProfitDaiP,
        retired: RETIRED,
        paused: RETIRED,
        profitGuard: retiredGuard(profitGuardP),
        schedule: schedP,
        pool: poolInfo,
        capacity,
        hb: hbP,
        tickets: pubTickets,
        ticketsReadError,
        recentRuns: runsP.map(publicRunView).filter(Boolean),
        battle: battleP,
      });
    }

    const cfg = await getConfig(env);
    let sched = null;
    try {
      sched = await readChainSchedule(cfg.poolAddr);
    } catch (e) {
      console.error("readChainSchedule failed:", e && e.message ? e.message : String(e));
    }
    const market = await readMarketEconomics(sched ? sched.blockNum : null, cfg.poolAddr, true);

    let statsObj = DEFAULT_BATTLE_STATS;
    let runs = [];
    if (kv) {
      try {
        const s = await kv.get(STATS_KEY, "json");
        if (s && Array.isArray(s.days) && s.days.length) statsObj = s;
      } catch (e) {}
      try {
        const rr = await kv.get(RUNS_KEY, "json");
        if (Array.isArray(rr)) runs = rr.slice(0, 14);
      } catch (e) {}
    }

    const battle = summarizeBattle(statsObj);
    const minProfitCents = getMinProfitCents(env);
    const minProfitDai = minProfitCents / 100;
    const profitGuard = evaluateProfitGuard(sched, battle, market, minProfitCents);

    // 守护进程只读探测（仅返回调度与队列摘要；实际发车必须调用 POST action=claim_day 锁定认领）
    if (isAdmin) {
      if (!sched) return jres({ ok: false, error: "链上排期读取失败，请重试" }, 503);
      const rawDayP = url.searchParams.get("day");
      let reqDay = sched.targetDay;
      if (rawDayP !== null && rawDayP !== "") {
        const dp = Number(rawDayP);
        if (!Number.isSafeInteger(dp) || dp <= 0) return jres({ ok: false, error: "day 参数非法" }, 400);
        reqDay = dp;
      }
      // 已下线：不再把带签名的排队票交出去
      const tickets = RETIRED ? [] : await listDayTickets(env, reqDay);
      const active = tickets.filter((t) => t.state === "queued" || t.state === "claimed");
      return jres({
        ok: true,
        admin: true,
        retired: RETIRED,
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
    let queueUnavailable = false;
    let medianCapGwei = 0;
    let myTicket = null;
    if ((getDB(env) || kv) && sched) {
      try {
        const tickets = await listDayTickets(env, sched.targetDay);
        const queued = tickets.filter((t) => t.state === "queued" || t.state === "claimed");
        queueCount = queued.length;
        if (queued.length) {
          const feeBpsBig = BigInt(sched.feeBps !== undefined ? sched.feeBps : Number(DEFAULT_FEE_BPS));
          const caps = queued
            .map((t) => {
              const rawGp = BigInt(t.intent.maxGasPriceWei);
              const costCap = BigInt(t.intent.maxTotalCostWei);
              const effByCost = (costCap * 10000n) / (MAX_BILLED_GAS * (10000n + feeBpsBig));
              const effGp = rawGp < effByCost ? rawGp : effByCost;
              return Number(effGp / 1000000000n);
            })
            .sort((a, b) => a - b);
          medianCapGwei = caps[Math.floor(caps.length / 2)];
        }
        if (isAddr(addrQ)) {
          let mine = tickets.find((t) => t.user === addrQ) || null;
          if (!mine && sched.currentDay !== sched.targetDay) {
            mine = (await getTicketRow(env, sched.currentDay, addrQ)).record;
          }
          if (!mine && sched.targetDay > 1) {
            mine = (await getTicketRow(env, sched.targetDay - 1, addrQ)).record;
          }
          myTicket = publicTicketView(mine);
        }
      } catch (e) {
        queueUnavailable = true;
      }
    }

    return jres({
      ok: true,
      poolReady: cfg.poolReady,
      poolAddr: cfg.poolAddr,
      delegateAddr: cfg.delegateAddr,
      signerSha256: cfg.signerSha256,
      maxDepositDai: MAX_DEPOSIT_DAI,
      minDepositDai: 50,
      maxSubmitGwei: Number(MAX_SUBMIT_GAS_PRICE_WEI / 1000000000n),
      minProfitDai,
      retired: RETIRED,
      paused: RETIRED,
      profitGuard: retiredGuard(profitGuard),
      schedule: sched,
      battle,
      queue: {
        targetDay: sched ? sched.targetDay : null,
        count: queueCount,
        unavailable: queueUnavailable,
        maxBatch: MAX_BATCH_SIZE,
        medianCapGwei,
        cutoffBeforeOpenSec: CUTOFF_BEFORE_OPEN_SEC,
      },
      myTicket,
      recentRuns: runs.map(publicRunView).filter(Boolean),
    });
  } catch (e) {
    return jres({ ok: false, error: "服务读取异常，请稍后重试" }, 500);
  }
}

export async function onRequestPost({ request, env }) {
  try {
    const kv = getKV(env);
    const db = getDB(env);
    if (!kv && !db) return jres({ ok: false, error: "存储未配置" }, 500);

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

    // 1) 管理配置（仅允许专属 BURN7702_KEY，且 env 固化的任一合约地址不可被覆盖）
    if (action === "admin_config") {
      if (!keyOk(request, env)) return jres({ ok: false, error: "无权操作" }, 401);
      if (!kv) return jres({ ok: false, error: "KV 未配置" }, 500);
      const curCfg = await getConfig(env);
      if (curCfg.envPoolPinned && isAddr(body.poolAddr) && body.poolAddr.toLowerCase() !== curCfg.poolAddr) {
        return jres({ ok: false, error: "Pool 地址已由环境变量锁定，禁止通过 KV 覆盖" }, 403);
      }
      if (curCfg.envDelPinned && isAddr(body.delegateAddr) && body.delegateAddr.toLowerCase() !== curCfg.delegateAddr) {
        return jres({ ok: false, error: "Delegate 地址已由环境变量锁定，禁止通过 KV 覆盖" }, 403);
      }
      const next = {
        poolAddr: curCfg.envPoolPinned ? curCfg.poolAddr : (isAddr(body.poolAddr) ? body.poolAddr.toLowerCase() : curCfg.poolAddr),
        delegateAddr: curCfg.envDelPinned ? curCfg.delegateAddr : (isAddr(body.delegateAddr) ? body.delegateAddr.toLowerCase() : curCfg.delegateAddr),
        signerSha256: curCfg.signerSha256,
        updatedAt: Date.now(),
      };
      await kv.put(CFG_KEY, JSON.stringify(next));
      return jres({ ok: true, config: next });
    }

    // 2) 守护进程每日自动回传链上战报（写路径读失败严格 503 中止，绝不用默认历史覆盖覆盖已有记录）
    if (action === "report_stats") {
      if (!keyOk(request, env)) return jres({ ok: false, error: "无权操作" }, 401);
      if (!kv) return jres({ ok: false, error: "KV 未配置" }, 500);
      if (!body.dayStat || typeof body.dayStat !== "object" || !Number.isSafeInteger(Number(body.dayStat.day))) {
        return jres({ ok: false, error: "缺少合法 dayStat" }, 400);
      }
      let ex;
      try {
        ex = await kv.get(STATS_KEY, "json");
      } catch (e) {
        return jres({ ok: false, error: "KV 读取战报历史失败，已中止写入请重试" }, 503);
      }
      const cur = (ex && Array.isArray(ex.days) && ex.days.length)
        ? ex
        : { updatedAt: Date.now(), source: "onchain-verified", days: DEFAULT_BATTLE_STATS.days.slice() };
      const d = body.dayStat;
      if (d.medWinGwei !== undefined && (!Number.isFinite(Number(d.medWinGwei)) || Number(d.medWinGwei) < 0)) {
        return jres({ ok: false, error: "dayStat.medWinGwei 非法" }, 400);
      }
      if (d.medWinGwei !== undefined) d.medWinGwei = Math.floor(Number(d.medWinGwei));
      const byDay = new Map();
      for (let i = 0; i < DEFAULT_BATTLE_STATS.days.length; i++) byDay.set(Number(DEFAULT_BATTLE_STATS.days[i].day), DEFAULT_BATTLE_STATS.days[i]);
      for (let i = 0; i < cur.days.length; i++) if (cur.days[i] && Number(cur.days[i].day) > 0) byDay.set(Number(cur.days[i].day), cur.days[i]);
      byDay.set(Number(d.day), d);
      const merged = Array.from(byDay.values()).sort((a, b) => Number(a.day) - Number(b.day)).slice(-14);
      const next = { updatedAt: Date.now(), source: "onchain-verified", days: merged };
      await kv.put(STATS_KEY, JSON.stringify(next));
      return jres({ ok: true, days: merged.length });
    }

    // 2.5) 新加坡发车守护进程健康心跳（仅允许专属 BURN7702_KEY，严格校验核心字段并脱敏持久化至 bp:hb）
    if (action === "heartbeat") {
      if (!keyOk(request, env)) return jres({ ok: false, error: "无权操作" }, 401);
      if (!kv) return jres({ ok: false, error: "KV 未配置" }, 500);
      if (typeof body.dryRun !== "boolean") return jres({ ok: false, error: "dryRun 字段缺失或非布尔值" }, 400);
      const relStr = body.relayer ? String(body.relayer).toLowerCase() : "";
      if (!body.dryRun && !isAddr(relStr)) return jres({ ok: false, error: "实盘心跳必须提供合法 relayer 地址" }, 400);
      if (relStr && !isAddr(relStr)) return jres({ ok: false, error: "relayer 地址非法" }, 400);
      const claimTx = body.lastClaimTx ? String(body.lastClaimTx).toLowerCase() : "";
      if (claimTx && !isHex32(claimTx)) return jres({ ok: false, error: "lastClaimTx 格式非法" }, 400);
      const reqInt = (k, maxV) => {
        const v = body[k];
        if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > maxV) return null;
        return v;
      };
      const activeRuns = reqInt("activeRuns", 1000);
      const pendingRevokes = reqInt("pendingRevokes", 10000);
      const manualRevokes = reqInt("manualRevokes", 10000);
      const pendingOutbox = reqInt("pendingOutbox", 10000);
      const needsReconcile = body.needsReconcile === undefined ? 0 : reqInt("needsReconcile", 1000);
      if (activeRuns === null || pendingRevokes === null || manualRevokes === null || pendingOutbox === null || needsReconcile === null) {
        return jres({ ok: false, error: "心跳状态计数字段格式非法" }, 400);
      }
      const numOrNull = (v, maxV, digits) => {
        if (v === null || v === undefined) return null;
        const n = Number(v);
        if (!Number.isFinite(n) || n < 0) return null;
        const clamped = maxV !== undefined ? Math.min(maxV, n) : n;
        return digits !== undefined ? Number(clamped.toFixed(digits)) : clamped;
      };
      const numOrZero = (v, maxV, digits) => {
        const x = numOrNull(v, maxV, digits);
        return x === null ? 0 : x;
      };
      const hbRec = {
        ts: Date.now(),
        relayer: relStr,
        relayerDai: numOrNull(body.relayerDai, 1e9, 4),
        relayerCreditDai: numOrNull(body.relayerCreditDai, 1e9, 4),
        dryRun: body.dryRun,
        activeRuns,
        pendingRevokes,
        manualRevokes,
        pendingOutbox,
        needsReconcile,
        settleGwei: Math.floor(numOrZero(body.settleGwei, 1000000)),
        autoClaimMinDai: numOrZero(body.autoClaimMinDai, 100000, 2),
        autoClaimEnabled: body.autoClaimEnabled !== false,
        claimFailStreak: Math.floor(numOrZero(body.claimFailStreak, 1000)),
        lastClaimTx: claimTx,
        lastClaimDai: numOrZero(body.lastClaimDai, 1e9, 4),
        lastClaimAt: Math.floor(numOrZero(body.lastClaimAt, 9e15)),
        maxDepositDai: numOrNull(body.maxDepositDai, 10000, 0),
        minProfitDai: numOrNull(body.minProfitDai, 1000, 2),
      };
      await kv.put(HB_KEY, JSON.stringify(hbRec), { expirationTtl: 1800 });
      return jres({ ok: true, ts: hbRec.ts });
    }

    // 3) 守护进程发车认领（生产优先 D1 先锁后读强一致两阶段认领：locking -> pending -> db.batch 逐户校验提交 -> complete，彻底消除撤单/换票竞态与重试 RPC 依赖）
    if (action === "claim_day") {
      if (!keyOk(request, env)) return jres({ ok: false, error: "无权操作" }, 401);
      if (RETIRED) return jres({ ok: false, retired: true, code: "RETIRED", error: RETIRED_MSG }, 409);
      const reqDay = Number(body.day || 0);
      if (!Number.isSafeInteger(reqDay) || reqDay <= 0) {
        return jres({ ok: false, error: "day 参数非法" }, 400);
      }
      const cfg = await getConfig(env);
      const claimKey = CLAIM_PREFIX + String(reqDay);
      let existingRow;
      try {
        existingRow = await getClaimRow(env, reqDay);
      } catch (e) {
        return jres({ ok: false, error: "读取认领快照失败，请重试" }, 503);
      }

      const fpOf = (t) => (t && t.fingerprint) || (t && t.authBind && t.authRevoke && t.intent ? ticketFingerprint(t.authBind, t.authRevoke, t.intent) : "");

      // 幂等断点续写：D1 下一次拉全表 + 严格校验每张入选/超额票据版本与 fingerprint + db.batch 校验每条 meta.changes===1，全部核验成功后才标 complete
      const commitClaimTransitions = async (snap) => {
        const cId = String(snap.claimId || "");
        const cAt = Number(snap.claimedAt || Date.now());
        const selUsers = Array.isArray(snap.tickets) ? snap.tickets : [];
        const ovUsers = Array.isArray(snap.overflowUsers) ? snap.overflowUsers : [];

        if (db) {
          await ensureBurnPoolSchema(db);
          const allRes = await db.prepare(
            "SELECT user_addr, state, data_json, updated_at FROM burn_pool_tickets WHERE day = ?"
          ).bind(reqDay).all();
          if (!allRes || !Array.isArray(allRes.results)) {
            throw new Error("D1 认领核对查询返回异常");
          }
          const byUser = new Map();
          for (let i = 0; i < allRes.results.length; i++) {
            const r = allRes.results[i];
            if (r && typeof r.user_addr === "string" && typeof r.data_json === "string") {
              byUser.set(r.user_addr.toLowerCase(), {
                record: JSON.parse(r.data_json),
                updatedAt: Number(r.updated_at || 0),
              });
            }
          }

          const batchStmts = [];
          for (let i = 0; i < selUsers.length; i++) {
            const t = selUsers[i];
            const u = t && t.user ? String(t.user).toLowerCase() : "";
            if (!u) throw new Error("认领快照含空地址项");
            const curRow = byUser.get(u);
            if (!curRow || !curRow.record) throw new Error("认领校验失败：票据缺失 " + u);
            const cur = curRow.record;
            const wantFp = fpOf(t);
            const curFp = fpOf(cur);
            if (wantFp && curFp && wantFp !== curFp) {
              throw new Error("认领校验失败：票据指纹不一致 " + u);
            }
            if (cur.state === "claimed") {
              if (cur.claimId && String(cur.claimId) !== cId) {
                throw new Error("认领校验失败：票据已归属其他认领批次 " + u);
              }
              continue;
            }
            if (cur.state !== "queued") {
              throw new Error("认领校验失败：票据状态异常(" + String(cur.state) + ") " + u);
            }
            const nextRec = { ...cur, state: "claimed", claimId: cId, claimedAt: cAt };
            const nextTs = Math.max(Date.now(), curRow.updatedAt + 1);
            batchStmts.push(
              db.prepare(
                "UPDATE burn_pool_tickets SET state = 'claimed', data_json = ?, updated_at = ? " +
                "WHERE day = ? AND user_addr = ? AND state = 'queued' AND updated_at = ?"
              ).bind(JSON.stringify(nextRec), nextTs, reqDay, u, curRow.updatedAt)
            );
          }

          for (let i = 0; i < ovUsers.length; i++) {
            const u = String(ovUsers[i] || "").toLowerCase();
            if (!u) continue;
            const curRow = byUser.get(u);
            if (!curRow || !curRow.record) throw new Error("认领超额校验失败：票据缺失 " + u);
            const cur = curRow.record;
            if (cur.state === "skipped") continue;
            if (cur.state !== "queued") {
              throw new Error("认领超额校验失败：票据状态异常(" + String(cur.state) + ") " + u);
            }
            const nextRec = {
              ...cur,
              state: "skipped",
              result: { won: false, chargedWei: "0", chargedDai: 0, reasonCode: 99, execTx: "", settleTx: "", note: "超过单批 55 户上限，0 扣费自动跳过", revokedClean: false },
            };
            const nextTs = Math.max(Date.now(), curRow.updatedAt + 1);
            batchStmts.push(
              db.prepare(
                "UPDATE burn_pool_tickets SET state = 'skipped', data_json = ?, updated_at = ? " +
                "WHERE day = ? AND user_addr = ? AND state = 'queued' AND updated_at = ?"
              ).bind(JSON.stringify(nextRec), nextTs, reqDay, u, curRow.updatedAt)
            );
          }

          const CHUNK = 40;
          for (let i = 0; i < batchStmts.length; i += CHUNK) {
            const resArr = await db.batch(batchStmts.slice(i, i + CHUNK));
            for (let k = 0; k < resArr.length; k++) {
              if (!resArr[k] || !resArr[k].meta || Number(resArr[k].meta.changes || 0) !== 1) {
                throw new Error("认领票据 CAS 更新未命中，拒绝标为 complete");
              }
            }
          }

          const doneSnap = { ...snap, status: "complete" };
          const fin = await db.prepare(
            "UPDATE burn_pool_claims SET status = 'complete', data_json = ?, updated_at = ? " +
            "WHERE day = ? AND claim_id = ? AND status IN ('pending', 'complete')"
          ).bind(JSON.stringify(doneSnap), Date.now(), reqDay, cId).run();
          if (!fin || !fin.meta || Number(fin.meta.changes || 0) !== 1) {
            throw new Error("认领快照推进 complete 失败");
          }
          // 尽力清理 21 天前历史签名数据（保留 14 天后台回看 + 7 天冗余，失败绝不影响发车）
          if (reqDay > 21) {
            try {
              await db.batch([
                db.prepare("DELETE FROM burn_pool_tickets WHERE day < ?").bind(reqDay - 21),
                db.prepare("DELETE FROM burn_pool_claims WHERE day < ?").bind(reqDay - 21),
                db.prepare("DELETE FROM burn_pool_kv_migrated WHERE day < ?").bind(reqDay - 21),
              ]);
            } catch (pruneErr) {}
          }
          return doneSnap;
        }

        // 无 D1 时的 KV 兼容兜底分支
        const runBatched = async (items, fn) => {
          for (let i = 0; i < items.length; i += 10) {
            await Promise.all(items.slice(i, i + 10).map(fn));
          }
        };
        await runBatched(selUsers, async (t) => {
          const u = t && t.user ? String(t.user).toLowerCase() : "";
          if (!u) return;
          const curRow = await getTicketRow(env, reqDay, u);
          const cur = curRow.record;
          if (cur && cur.state === "queued") {
            cur.state = "claimed";
            cur.claimId = cId;
            cur.claimedAt = cAt;
            await kv.put(TPREFIX + String(reqDay) + ":" + u, JSON.stringify(cur), { expirationTtl: TICKET_TTL });
          }
        });
        await runBatched(ovUsers, async (uRaw) => {
          const u = String(uRaw || "").toLowerCase();
          if (!u) return;
          const curRow = await getTicketRow(env, reqDay, u);
          const cur = curRow.record;
          if (cur && cur.state === "queued") {
            cur.state = "skipped";
            cur.result = { won: false, chargedWei: "0", chargedDai: 0, reasonCode: 99, execTx: "", settleTx: "", note: "超过单批 55 户上限，0 扣费自动跳过", revokedClean: false };
            await kv.put(TPREFIX + String(reqDay) + ":" + u, JSON.stringify(cur), { expirationTtl: TICKET_TTL });
          }
        });
        const doneSnap = { ...snap, status: "complete" };
        await kv.put(claimKey, JSON.stringify(doneSnap), { expirationTtl: TICKET_TTL });
        return doneSnap;
      };

      const replyExistingSnap = async (snap, fallbackSched) => {
        let finalSnap = snap;
        if (snap.status === "pending") {
          try {
            finalSnap = await commitClaimTransitions(snap);
          } catch (e) {
            return jres({ ok: false, error: "认领断点续写冲突：" + String((e && e.message) || e).slice(0, 120) }, 409);
          }
        }
        let useSched = finalSnap.schedule || fallbackSched || null;
        if (!useSched) {
          try { useSched = await readChainSchedule(cfg.poolAddr); } catch (e) {}
        }
        return jres({
          ok: true,
          idempotent: true,
          day: reqDay,
          claimId: finalSnap.claimId,
          poolAddr: finalSnap.poolAddr || cfg.poolAddr,
          delegateAddr: finalSnap.delegateAddr || cfg.delegateAddr,
          poolReady: cfg.poolReady,
          schedule: useSched,
          tickets: finalSnap.tickets,
          overflowSkipped: Number(finalSnap.overflowSkipped || 0),
        });
      };

      // 优先处理已有持久化认领快照（pending/complete）：直接用持久化 schedule 幂等恢复或返回，严禁在重试路径强依赖实时链上 RPC！
      if (existingRow && existingRow.snap && Array.isArray(existingRow.snap.tickets) && (existingRow.status === "complete" || existingRow.status === "pending")) {
        return await replyExistingSnap(existingRow.snap, null);
      }

      if (!cfg.poolReady) {
        return jres({ ok: false, error: "拼车池合约尚未配置就绪，禁止认领发车" }, 503);
      }
      const sched = await readChainSchedule(cfg.poolAddr);
      if (reqDay !== sched.targetDay) {
        return jres({ ok: false, error: "排期已切换，请按最新 targetDay 重新拉取", targetDay: sched.targetDay, schedule: sched }, 409);
      }
      const claimEarliestTs = sched.targetOpenTs - CLAIM_EARLIEST_BEFORE_OPEN_SEC;
      if (sched.blockTs < claimEarliestTs) {
        return jres({ ok: false, error: "尚未到 T-35s 认领窗口（T-90s 至 T-35s 为队列锁定缓冲期）", claimEarliestTs, blockTs: sched.blockTs }, 409);
      }

      const claimId = String(body.claimId || ("c-" + String(reqDay)));
      const nowMs = Date.now();
      const sortStable = (a, b) => (Number(a.queuedAt || 0) - Number(b.queuedAt || 0)) || String(a.user).localeCompare(String(b.user));

      if (db) {
        await ensureBurnPoolSchema(db);
        // 第一步（先锁后读）：立刻写入 'locking' 占位锁，从 SQL 层瞬间阻断全部 submit/cancel 对当日 burn_pool_tickets 的并发修改！
        const lockJson = JSON.stringify({ status: "locking", day: reqDay, claimId, lockedAt: nowMs });
        const insLock = await db.prepare(
          "INSERT OR IGNORE INTO burn_pool_claims(day, status, claim_id, data_json, updated_at) VALUES (?, 'locking', ?, ?, ?)"
        ).bind(reqDay, claimId, lockJson, nowMs).run();

        let activeClaimId = claimId;
        if (!insLock || !insLock.meta || Number(insLock.meta.changes || 0) !== 1) {
          const winnerRow = await getClaimRow(env, reqDay);
          if (winnerRow && winnerRow.snap && Array.isArray(winnerRow.snap.tickets) && (winnerRow.status === "complete" || winnerRow.status === "pending")) {
            return await replyExistingSnap(winnerRow.snap, sched);
          }
          if (winnerRow && winnerRow.status === "locking") {
            const ageMs = Date.now() - Number(winnerRow.updatedAt || 0);
            if (ageMs < 4000 && winnerRow.claimId !== claimId) {
              return jres({ ok: false, error: "认领锁正在建立中，请 1 秒后重试" }, 409);
            }
            // 超时孤儿锁或同 claimId 断点接管（CAS 保护）
            activeClaimId = winnerRow.claimId || claimId;
            const takeTs = Math.max(Date.now(), Number(winnerRow.updatedAt || 0) + 1);
            const takeRes = await db.prepare(
              "UPDATE burn_pool_claims SET claim_id = ?, data_json = ?, updated_at = ? " +
              "WHERE day = ? AND status = 'locking' AND updated_at = ?"
            ).bind(
              activeClaimId,
              JSON.stringify({ status: "locking", day: reqDay, claimId: activeClaimId, lockedAt: takeTs }),
              takeTs,
              reqDay,
              winnerRow.updatedAt
            ).run();
            if (!takeRes || !takeRes.meta || Number(takeRes.meta.changes || 0) !== 1) {
              return jres({ ok: false, error: "认领锁竞争冲突，请重试" }, 409);
            }
          } else {
            return jres({ ok: false, error: "认领快照竞争冲突，请重试" }, 409);
          }
        }

        // 第二步：队列已由 burn_pool_claims 原子冻结，读取确定性当日全部票据构建不可变 pending 快照
        const all = await listDayTickets(env, reqDay);
        const alreadyClaimed = all.filter((t) => t.state === "claimed").sort(sortStable);
        const queued = all.filter((t) => t.state === "queued").sort(sortStable);
        const slotsLeft = Math.max(0, MAX_BATCH_SIZE - alreadyClaimed.length);
        const toClaim = queued.slice(0, slotsLeft);
        const overflow = queued.slice(slotsLeft);
        const claimedBatch = alreadyClaimed.concat(
          toClaim.map((rec) => ({ ...rec, state: "claimed", claimId: activeClaimId, claimedAt: nowMs }))
        ).sort(sortStable).slice(0, MAX_BATCH_SIZE);

        const pendingSnapshot = {
          status: "pending",
          day: reqDay,
          claimId: activeClaimId,
          claimedAt: nowMs,
          poolAddr: cfg.poolAddr,
          delegateAddr: cfg.delegateAddr,
          schedule: sched,
          tickets: claimedBatch,
          overflowUsers: overflow.map((rec) => rec.user),
          overflowSkipped: overflow.length,
        };
        const prom = await db.prepare(
          "UPDATE burn_pool_claims SET status = 'pending', data_json = ?, updated_at = ? " +
          "WHERE day = ? AND status = 'locking' AND claim_id = ?"
        ).bind(JSON.stringify(pendingSnapshot), Date.now(), reqDay, activeClaimId).run();
        if (!prom || !prom.meta || Number(prom.meta.changes || 0) !== 1) {
          return jres({ ok: false, error: "认领快照写入竞争冲突，请重试" }, 409);
        }

        try {
          await commitClaimTransitions(pendingSnapshot);
        } catch (e) {
          return jres({ ok: false, error: "认领票据状态提交冲突：" + String((e && e.message) || e).slice(0, 120) }, 409);
        }

        return jres({
          ok: true,
          day: reqDay,
          claimId: activeClaimId,
          poolAddr: cfg.poolAddr,
          delegateAddr: cfg.delegateAddr,
          poolReady: cfg.poolReady,
          schedule: sched,
          tickets: claimedBatch,
          overflowSkipped: overflow.length,
        });
      }

      // 无 D1 时的 KV 兼容兜底分支
      const all = await listDayTickets(env, reqDay);
      const alreadyClaimed = all.filter((t) => t.state === "claimed").sort(sortStable);
      const queued = all.filter((t) => t.state === "queued").sort(sortStable);
      const slotsLeft = Math.max(0, MAX_BATCH_SIZE - alreadyClaimed.length);
      const toClaim = queued.slice(0, slotsLeft);
      const overflow = queued.slice(slotsLeft);
      const claimedBatch = alreadyClaimed.concat(
        toClaim.map((rec) => ({ ...rec, state: "claimed", claimId, claimedAt: nowMs }))
      ).sort(sortStable).slice(0, MAX_BATCH_SIZE);
      const pendingSnapshot = {
        status: "pending",
        day: reqDay,
        claimId,
        claimedAt: nowMs,
        poolAddr: cfg.poolAddr,
        delegateAddr: cfg.delegateAddr,
        schedule: sched,
        tickets: claimedBatch,
        overflowUsers: overflow.map((rec) => rec.user),
        overflowSkipped: overflow.length,
      };
      await kv.put(claimKey, JSON.stringify(pendingSnapshot), { expirationTtl: TICKET_TTL });
      await commitClaimTransitions(pendingSnapshot);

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

    // 4) 守护进程分批幂等回传发车结果：严格布尔/金额/封顶校验 + 批内重键预检 + 冻结终态非破坏合并 + 支持早退 settleTx 二阶段补齐 + 先落逐户再更新 RUNS_KEY（读失败 503 绝不空覆盖）
    if (action === "report_run") {
      if (!keyOk(request, env)) return jres({ ok: false, error: "无权操作" }, 401);
      if (body.results !== undefined && !Array.isArray(body.results)) {
        return jres({ ok: false, error: "results 必须为数组" }, 400);
      }
      const rawItems = Array.isArray(body.results) ? body.results : [];
      const items = [];
      const seenBatchKey = new Map();
      const updated = [];
      const missing = [];

      // 先校验全部项类型、结构与批内重复键冲突，防止局部写入脏数据
      for (let i = 0; i < rawItems.length; i++) {
        const item = rawItems[i];
        if (!item || typeof item !== "object" || !isAddr(item.user) || !Number.isSafeInteger(Number(item.day)) || Number(item.day) <= 0) {
          return jres({ ok: false, error: "results[" + String(i) + "] 缺少合法 user 或 day" }, 400);
        }
        for (const bk of ["won", "aborted", "skipped", "revokedClean"]) {
          if (item[bk] !== undefined && typeof item[bk] !== "boolean") {
            return jres({ ok: false, error: "results[" + String(i) + "]." + bk + " 必须为布尔类型" }, 400);
          }
        }
        const flagCnt = (item.won === true ? 1 : 0) + (item.aborted === true ? 1 : 0) + (item.skipped === true ? 1 : 0);
        if (flagCnt > 1) {
          return jres({ ok: false, error: "results[" + String(i) + "] 状态标志互斥冲突 (won/aborted/skipped)" }, 400);
        }
        if (item.execTx !== undefined && item.execTx !== "" && !isHex32(item.execTx)) {
          return jres({ ok: false, error: "results[" + String(i) + "].execTx 格式非法" }, 400);
        }
        if (item.settleTx !== undefined && item.settleTx !== "" && !isHex32(item.settleTx)) {
          return jres({ ok: false, error: "results[" + String(i) + "].settleTx 格式非法" }, 400);
        }
        if (item.chargedWei !== undefined) {
          try { parseUint256(item.chargedWei, "chargedWei"); } catch (e) {
            return jres({ ok: false, error: "results[" + String(i) + "]." + e.message }, 400);
          }
          if (item.skipped === true && String(item.chargedWei) !== "0") {
            return jres({ ok: false, error: "results[" + String(i) + "] skipped 终态的 chargedWei 必须为 \"0\"" }, 400);
          }
        }
        const bkKey = String(Number(item.day)) + ":" + item.user.toLowerCase();
        const sigStr = JSON.stringify([
          item.won, item.aborted, item.skipped, item.revokedClean,
          item.chargedWei !== undefined ? String(item.chargedWei) : null,
          item.execTx ? String(item.execTx).toLowerCase() : "",
          item.settleTx ? String(item.settleTx).toLowerCase() : "",
          item.reasonCode !== undefined ? Number(item.reasonCode) : null,
        ]);
        if (seenBatchKey.has(bkKey)) {
          if (seenBatchKey.get(bkKey) !== sigStr) {
            return jres({ ok: false, error: "批内重复项冲突：" + bkKey }, 409);
          }
          continue;
        }
        seenBatchKey.set(bkKey, sigStr);
        items.push(item);
      }

      const checkChargedWithinCap = (cur, chargedWeiStr) => {
        if (!cur || !cur.intent || typeof cur.intent.maxTotalCostWei !== "string" || !/^[0-9]{1,78}$/.test(cur.intent.maxTotalCostWei)) {
          return true;
        }
        return BigInt(chargedWeiStr) <= BigInt(cur.intent.maxTotalCostWei);
      };

      // 第一步：严格校验状态迁移并落库逐户票据（任何冲突返回 409，读库异常返回 503）
      const saveReportTicket = async (dayNum, addrStr, nextObj, prevUpdAt) => {
        if (db) {
          const nextTs = Math.max(Date.now(), prevUpdAt + 1);
          const r = await db.prepare(
            "UPDATE burn_pool_tickets SET state = ?, data_json = ?, updated_at = ? " +
            "WHERE day = ? AND user_addr = ? AND updated_at = ?"
          ).bind(String(nextObj.state || ""), JSON.stringify(nextObj), nextTs, Number(dayNum), addrStr, prevUpdAt).run();
          return !!(r && r.meta && Number(r.meta.changes || 0) === 1);
        }
        await kv.put(TPREFIX + String(dayNum) + ":" + addrStr, JSON.stringify(nextObj), { expirationTtl: TICKET_TTL });
        return true;
      };
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const uAddr = item.user.toLowerCase();
        const itemDay = Number(item.day);
        let curRow;
        try {
          curRow = await getTicketRow(env, itemDay, uAddr);
        } catch (e) {
          return jres({ ok: false, error: "读取票据失败，已中止上报请重试" }, 503);
        }
        const cur = curRow.record;
        if (!cur) { missing.push(uAddr); continue; }

        const curState = String(cur.state || "");
        const inExec = item.execTx ? String(item.execTx).toLowerCase() : "";
        const inSettle = item.settleTx ? String(item.settleTx).toLowerCase() : "";
        const isTerminal = (curState === "won" || curState === "failed" || curState === "skipped" || curState === "aborted");

        if (curState === "canceled") {
          // 已撤单票据严禁被改写为 won / failed / aborted；仅允许 0 扣费 skipped 确认
          if (item.skipped === true && (item.chargedWei === undefined || item.chargedWei === "0") && !inExec) {
            updated.push(uAddr);
            continue;
          }
          return jres({ ok: false, error: "状态冲突：用户 " + uAddr + " 已撤单，不可覆写为非跳过终态" }, 409);
        }

        if (curState === "queued") {
          // 未经认领的 queued 票据仅允许 0 扣费 pre-claim skip，禁止直接写执行终态
          if (item.skipped !== true || (item.chargedWei !== undefined && item.chargedWei !== "0") || inExec) {
            return jres({ ok: false, error: "状态冲突：用户 " + uAddr + " 尚未被认领(queued)，不可写入执行终态" }, 409);
          }
        }

        if (isTerminal) {
          const prevRes = (cur.result && typeof cur.result === "object") ? cur.result : {};
          const prevExec = String(prevRes.execTx || "").toLowerCase();
          const prevSettle = String(prevRes.settleTx || "").toLowerCase();

          // 显式传入的冲突状态标志一律返回 409（省略状态布尔值的增量更新如单传 revokedClean:true 继续放行）
          if (item.won === true && curState !== "won") {
            return jres({ ok: false, error: "不可变状态冲突：用户 " + uAddr + " 已冻结为 " + curState + "，拒绝改为 won" }, 409);
          }
          if (item.aborted === true && curState !== "aborted") {
            return jres({ ok: false, error: "不可变状态冲突：用户 " + uAddr + " 已冻结为 " + curState + "，拒绝改为 aborted" }, 409);
          }
          if (item.skipped === true && curState !== "skipped") {
            return jres({ ok: false, error: "不可变状态冲突：用户 " + uAddr + " 已冻结为 " + curState + "，拒绝改为 skipped" }, 409);
          }

          // 不同 execTx / settleTx 冲突一律返回 409，绝不静默伪造成功
          if (prevExec && inExec && prevExec !== inExec) {
            return jres({ ok: false, error: "回执冲突：用户 " + uAddr + " 已确认 execTx=" + prevExec + "，拒绝覆盖为 " + inExec }, 409);
          }
          if (prevSettle && inSettle && prevSettle !== inSettle) {
            return jres({ ok: false, error: "回执冲突：用户 " + uAddr + " 已确认 settleTx=" + prevSettle + "，拒绝覆盖为 " + inSettle }, 409);
          }

          // 二阶段满额早退实扣补报：aborted 状态首次补齐 settleTx + chargedWei（仅当原 chargedWei 为空/"0" 或与本次一致，且不超过用户签名封顶）
          if (curState === "aborted" && inSettle && !prevSettle) {
            if (typeof item.chargedWei !== "string") {
              return jres({ ok: false, error: "早退结算补报必须显式提供规范十进制 chargedWei" }, 400);
            }
            if (prevRes.chargedWei !== undefined && String(prevRes.chargedWei) !== "" && String(prevRes.chargedWei) !== "0" && String(prevRes.chargedWei) !== String(item.chargedWei)) {
              return jres({ ok: false, error: "不可变字段冲突：用户 " + uAddr + " 已冻结非零 chargedWei=" + String(prevRes.chargedWei) }, 409);
            }
            if (!checkChargedWithinCap(cur, item.chargedWei)) {
              return jres({ ok: false, error: "对账冲突：用户 " + uAddr + " 上报实扣超出签名封顶 maxTotalCostWei" }, 409);
            }
            const derivedDai = weiToDaiNumber(item.chargedWei);
            cur.result = {
              ...prevRes,
              won: false,
              chargedWei: item.chargedWei,
              chargedDai: derivedDai,
              execTx: prevExec || inExec,
              settleTx: inSettle,
              revokedClean: prevRes.revokedClean === true || item.revokedClean === true,
              note: item.note ? String(item.note).slice(0, 140) : String(prevRes.note || ""),
            };
            if (!(await saveReportTicket(itemDay, uAddr, cur, curRow.updatedAt))) {
              return jres({ ok: false, error: "票据并发更新冲突，请重试" }, 409);
            }
            updated.push(uAddr);
            continue;
          }

          // 同交易幂等/补报 revokedClean 或空缺 execTx：严禁破坏已冻结的 state / won / chargedWei / chargedDai！
          if (item.won !== undefined && item.won !== (prevRes.won === true)) {
            return jres({ ok: false, error: "不可变字段冲突：用户 " + uAddr + " 已冻结 won=" + String(prevRes.won === true) }, 409);
          }
          if (item.chargedWei !== undefined && prevRes.chargedWei !== undefined && String(item.chargedWei) !== String(prevRes.chargedWei)) {
            return jres({ ok: false, error: "不可变字段冲突：用户 " + uAddr + " 已冻结 chargedWei=" + String(prevRes.chargedWei) }, 409);
          }
          const nextRevokedClean = prevRes.revokedClean === true || item.revokedClean === true;
          const nextExec = prevExec || inExec;
          const nextNote = (!prevRes.note && item.note) ? String(item.note).slice(0, 140) : String(prevRes.note || "");
          if (nextRevokedClean !== (prevRes.revokedClean === true) || nextNote !== String(prevRes.note || "") || nextExec !== prevExec) {
            cur.result = {
              ...prevRes,
              chargedDai: typeof prevRes.chargedWei === "string" ? weiToDaiNumber(prevRes.chargedWei) : prevRes.chargedDai,
              execTx: nextExec,
              revokedClean: nextRevokedClean,
              note: nextNote,
            };
            if (!(await saveReportTicket(itemDay, uAddr, cur, curRow.updatedAt))) {
              return jres({ ok: false, error: "票据并发更新冲突，请重试" }, 409);
            }
          }
          updated.push(uAddr);
          continue;
        }

        // 首次从 claimed (或 pre-claim skip) 进入终态：要求显式规范 chargedWei、不超过用户签名封顶并精确换算 chargedDai
        if (typeof item.chargedWei !== "string") {
          return jres({ ok: false, error: "首次写入终态必须显式提供规范十进制字符串 chargedWei（零扣费须传 \"0\"）" }, 400);
        }
        if (item.skipped === true && item.chargedWei !== "0") {
          return jres({ ok: false, error: "skipped 终态的 chargedWei 必须为 \"0\"" }, 400);
        }
        if (!checkChargedWithinCap(cur, item.chargedWei)) {
          return jres({ ok: false, error: "对账冲突：用户 " + uAddr + " 上报实扣超出签名封顶 maxTotalCostWei" }, 409);
        }
        const nextState = item.won === true ? "won" : (item.aborted === true ? "aborted" : (item.skipped === true ? "skipped" : "failed"));
        const derivedDai = weiToDaiNumber(item.chargedWei);
        cur.state = nextState;
        cur.result = {
          won: item.won === true,
          chargedWei: item.chargedWei,
          chargedDai: derivedDai,
          reasonCode: item.reasonCode !== undefined ? Number(item.reasonCode) : 0,
          execTx: inExec,
          settleTx: inSettle,
          revokedClean: item.revokedClean === true,
          note: String(item.note || "").slice(0, 140),
        };
        if (!(await saveReportTicket(itemDay, uAddr, cur, curRow.updatedAt))) {
          return jres({ ok: false, error: "票据并发更新冲突，请重试" }, 409);
        }
        updated.push(uAddr);
      }

      // 第二步：逐户结果全部成功落库后，再更新 RUNS_KEY（读取异常直接 503 中止，绝不空覆盖历史！）
      const run = body.run;
      if (kv && run && typeof run === "object" && Number.isSafeInteger(Number(run.day))) {
        let exRuns;
        try {
          exRuns = await kv.get(RUNS_KEY, "json");
        } catch (e) {
          return jres({ ok: false, error: "KV 读取运行历史失败，已中止更新 RUNS_KEY 请重试" }, 503);
        }
        const runs = Array.isArray(exRuns) ? exRuns : [];
        const cleanRun = { ...run, reportedAt: Date.now() };
        if (typeof cleanRun.totalChargedWei === "string" && /^[0-9]{1,78}$/.test(cleanRun.totalChargedWei)) {
          cleanRun.totalChargedDai = weiToDaiNumber(cleanRun.totalChargedWei);
        }
        const dedup = runs.filter((x) => !(Number(x.day) === Number(cleanRun.day) && String(x.execTx || "") === String(cleanRun.execTx || "")));
        dedup.unshift(cleanRun);
        await kv.put(RUNS_KEY, JSON.stringify(dedup.slice(0, 30)));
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
      if (Math.max(sched.blockTs, Math.floor(Date.now() / 1000)) >= sched.cutoffTs) {
        return jres({ ok: false, error: "已进入开闸前 90 秒封窗，队列已锁定无法线上撤单；您仍可在 11:58:15 锁窗前于第一步提走 DAI 押金，合约会自动 0 扣费跳过本轮。" }, 409);
      }
      const claimedSnapCancel = await getClaimSnap(env, targetDay);
      if (claimedSnapCancel) {
        return jres({ ok: false, error: "本场车队已认领锁定发车，无法线上撤单" }, 409);
      }
      const curRow = await getTicketRow(env, targetDay, user);
      const cur = curRow.record;
      if (!cur) return jres({ ok: false, error: "未找到该日的入队记录" }, 404);
      if (cur.state !== "queued") {
        return jres({ ok: false, error: "当前票据状态为 " + cur.state + "，不可撤单" }, 409);
      }
      const nonceTag = cur.intent && cur.intent.intentNonce ? String(cur.intent.intentNonce) : "0";
      const msg = "AiLGNS 退出 11:59 销毁拼车队列\n地址：" + user + "\n交易日：" + String(targetDay) + "\n票据号：" + nonceTag;
      let rec = null;
      try { rec = recoverAddress(msg, sig); } catch (e) {}
      if (!rec || rec.toLowerCase() !== user) return jres({ ok: false, error: "退出签名校验失败" }, 401);
      // 写前再次墙钟复核截单封窗，防慢请求跨越 T-90s
      if (Math.max(sched.blockTs, Math.floor(Date.now() / 1000)) >= sched.cutoffTs) {
        return jres({ ok: false, error: "已进入开闸前 90 秒封窗，队列已锁定无法线上撤单；您仍可在 11:58:15 锁窗前于第一步提走 DAI 押金，合约会自动 0 扣费跳过本轮。" }, 409);
      }
      cur.state = "canceled";
      cur.canceledAt = Date.now();
      const prevCanceled = Array.isArray(cur.canceledNonces) ? cur.canceledNonces.slice(-20) : [];
      if (!prevCanceled.includes(nonceTag)) prevCanceled.push(nonceTag);
      cur.canceledNonces = prevCanceled;
      if (db) {
        const nextTs = Math.max(Date.now(), curRow.updatedAt + 1);
        const updCancel = await db.prepare(
          "UPDATE burn_pool_tickets SET state = 'canceled', data_json = ?, updated_at = ? " +
          "WHERE day = ? AND user_addr = ? AND state = 'queued' AND updated_at = ? " +
          "AND NOT EXISTS (SELECT 1 FROM burn_pool_claims WHERE day = ?)"
        ).bind(JSON.stringify(cur), nextTs, targetDay, user, curRow.updatedAt, targetDay).run();
        if (!updCancel || !updCancel.meta || Number(updCancel.meta.changes || 0) !== 1) {
          const lockedNow = await getClaimSnap(env, targetDay);
          return jres({
            ok: false,
            error: lockedNow ? "本场车队已认领锁定发车，无法线上撤单" : "票据状态刚刚变更，请刷新页面核对",
          }, 409);
        }
      } else {
        await kv.put(TPREFIX + String(targetDay) + ":" + user, JSON.stringify(cur), { expirationTtl: TICKET_TTL });
      }
      return jres({ ok: true, canceled: true });
    }

    // 6) 客户提交离线签名生成的零私钥授权票据（先做本地密码学验签，再查链上资格防 RPC 放大）
    if (action !== "submit") return jres({ ok: false, error: "未知 action" }, 400);
    if (RETIRED) return jres({ ok: false, retired: true, paused: true, code: "RETIRED", error: RETIRED_MSG }, 503);
    const cfg = await getConfig(env);
    if (!cfg.poolReady) {
      return jres({ ok: false, error: "拼车池合约正在完成主网部署与终审，部署上线后立即开放入队" }, 503);
    }
    const ticket = body.ticket;
    if (!ticket || typeof ticket !== "object" || Array.isArray(ticket)) {
      return jres({ ok: false, error: "缺少授权票据对象" }, 400);
    }
    if (ticket.v !== 2) {
      return jres({ ok: false, error: "授权票据版本不匹配（V2 超低气耗合约请重新下载最新离线签名器生成 v=2 票据）" }, 400);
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

    const submitStartMs = Date.now();
    const user = vBind.signer;
    const sched = await readChainSchedule(cfg.poolAddr);
    if (Number(vInt.targetDay) !== sched.targetDay) {
      return jres({ ok: false, error: "票据目标交易日(" + String(vInt.targetDay) + ")与当前开放场次(" + String(sched.targetDay) + ")不匹配，请刷新页面重新复制参数" }, 400);
    }
    if (Number(vInt.deadline) !== sched.targetOpenTs + Number(MAX_WINDOW_SEC)) {
      return jres({ ok: false, error: "V2 合约要求 deadline 精确等于当日开闸 + 15 秒（" + String(sched.targetOpenTs + Number(MAX_WINDOW_SEC)) + "），请刷新页面重新复制参数" }, 400);
    }
    if (sched.blockTs >= sched.cutoffTs) {
      return jres({ ok: false, error: "距离开闸不足 90 秒（已过 11:57:30 截单时间），请改报下一场次" }, 409);
    }

    // 方案 A 双重自动熔断校验：同一区块快照原子读取深池双储备、算力倍率与合约费率，对手超 200 DAI 封顶极限或预估净省跌破红线时拒绝受理无效单日票据
    let statsForFloor = DEFAULT_BATTLE_STATS;
    if (kv) {
      try {
        const s2 = await kv.get(STATS_KEY, "json");
        if (s2 && Array.isArray(s2.days) && s2.days.length) statsForFloor = s2;
      } catch (e) {}
    }
    const battleNow = summarizeBattle(statsForFloor);
    const marketNow = await readMarketEconomics(sched.blockNum, cfg.poolAddr, false);
    const minProfitSubmitCents = getMinProfitCents(env);
    const guardNow = evaluateProfitGuard(sched, battleNow, marketNow, minProfitSubmitCents);
    if (!guardNow.canLaunch) {
      return jres({ ok: false, error: guardNow.reasonText, guard: guardNow }, (guardNow.reason === "price_unavailable" || guardNow.reason === "schedule_unavailable") ? 503 : 409);
    }
    const liveFeeBps = (marketNow && typeof marketNow.feeBps === "bigint")
      ? marketNow.feeBps
      : BigInt(sched.feeBps !== undefined && sched.feeBps !== null ? sched.feeBps : Number(DEFAULT_FEE_BPS));
    if (vInt.maxFeeBps < liveFeeBps) {
      return jres({ ok: false, error: "您签名的成功服务费比例上限(" + (Number(vInt.maxFeeBps) / 100).toFixed(1) + "%)低于当前合约费率(" + (Number(liveFeeBps) / 100).toFixed(1) + "%)，请重新签名" }, 400);
    }
    const latMedGwei = BigInt(Math.max(1, Math.floor(Number((battleNow.latest && battleNow.latest.medWinGwei) || 1202099))));
    const dynFloorGas = (latMedGwei * 1000000000n * COMPETITIVE_FLOOR_BPS) / 10000n;
    const effFloorGas = dynFloorGas > MIN_GAS_PRICE_WEI ? dynFloorGas : MIN_GAS_PRICE_WEI;
    if (vInt.maxGas < effFloorGas) {
      return jres({ ok: false, error: "您的最高 Gas 上限低于今日市场竞价底线（需 ≥ " + String(Number(effFloorGas / 1000000000n)) + " gwei），过低出价无法中标且会拖累整车" }, 400);
    }
    const worstFloorGas = MAX_BILLED_GAS * effFloorGas;
    const minSolventCap = worstFloorGas + (worstFloorGas * liveFeeBps) / 10000n;
    if (vInt.maxCost < minSolventCap) {
      const minDaiStr = (Number(minSolventCap / 10000000000000000n) / 100).toFixed(1);
      return jres({ ok: false, error: "单号封顶须至少覆盖当前市场底线最坏实耗（含成功 " + (Number(liveFeeBps) / 100).toFixed(0) + "% 服务费，需 ≥ " + minDaiStr + " DAI；实际仅按真实耗气结账，余款原地保留随时可提）" }, 400);
    }

    // 幂等与撤单防重放预检：相同 intentNonce 撤单后严禁复活；相同 queued 票据幂等返回原顺位；相同 nonce 参数冲突返回 409
    const myKey = TPREFIX + String(sched.targetDay) + ":" + user;
    const inNonceStr = String(vInt.iNonce);
    const inFp = ticketFingerprint(vBind.clean, vRev.clean, vInt.clean);
    const claimedSnapPre = await getClaimSnap(env, sched.targetDay);
    if (claimedSnapPre) {
      return jres({ ok: false, error: "本场车队已认领锁定发车，请改报下一场次" }, 409);
    }
    const prevRow = await getTicketRow(env, sched.targetDay, user);
    const prevTicket = prevRow.record;
    const checkPrevConflict = (pt) => {
      if (!pt) return { ok: true, idempotent: false, canceledNonces: [] };
      const cList = Array.isArray(pt.canceledNonces) ? pt.canceledNonces.slice(-20) : [];
      const ptNonce = pt.intent && pt.intent.intentNonce ? String(pt.intent.intentNonce) : "";
      if (pt.state === "canceled" && ptNonce && !cList.includes(ptNonce)) cList.push(ptNonce);
      if (pt.state === "claimed" || pt.state === "won" || pt.state === "failed" || pt.state === "skipped" || pt.state === "aborted") {
        return { ok: false, status: 409, error: "本交易日已有状态为 " + pt.state + " 的记录，不可重复提交" };
      }
      if (cList.includes(inNonceStr)) {
        return { ok: false, status: 409, error: "该票据号 (intentNonce) 已撤单作废，禁止重放；如需重新报名请用离线签名器生成新票据" };
      }
      if (pt.state === "queued" && ptNonce === inNonceStr) {
        const ptFp = pt.fingerprint || (pt.authBind && pt.authRevoke && pt.intent ? ticketFingerprint(pt.authBind, pt.authRevoke, pt.intent) : "");
        if (ptFp === inFp) {
          return { ok: true, idempotent: true, existing: pt, canceledNonces: cList };
        }
        return { ok: false, status: 409, error: "相同票据号 (intentNonce) 参数不一致，请用离线签名器重新生成新票据" };
      }
      if (pt.state === "queued" && ptNonce && ptNonce !== inNonceStr && !cList.includes(ptNonce)) {
        cList.push(ptNonce);
      }
      return { ok: true, idempotent: false, canceledNonces: cList.slice(-20), preserveQueuedAt: pt.state === "queued" ? Number(pt.queuedAt || 0) : 0 };
    };

    const preCheck = checkPrevConflict(prevTicket);
    if (!preCheck.ok) return jres({ ok: false, error: preCheck.error }, preCheck.status);
    if (preCheck.idempotent) {
      const exList = await listDayTickets(env, sched.targetDay);
      const qCount = exList.filter((t) => t.state === "queued" || t.state === "claimed").length;
      return jres({ ok: true, queued: true, idempotent: true, targetDay: sched.targetDay, queueCount: qCount, ticket: publicTicketView(preCheck.existing) });
    }

    // 链上同区块快照实时核验：老质押 ≥ 2万、余额 ≥ 500 LGNS、链上实时冷却周期 (BURN_INTERVAL_EPOCHS) 已满、池内押金 >= maxTotalCostWei、EOA Nonce 与委托状态匹配、usedIntentNonce 与 dayStatus 均为未使用，并同步读取热中继地址核算硬承载上限
    if (!Number.isSafeInteger(sched.targetEpoch) || sched.targetEpoch < 1) {
      return jres({ ok: false, error: "链上销毁冷却周期参数读取异常，为防误入队已暂停提交，请稍后重试" }, 503);
    }
    const pUser = padAddr(user);
    const snapRes = await rpcBatch([["eth_blockNumber", []]]);
    const snapBlkBi = biStrict(snapRes[0], "eth_blockNumber");
    if (snapBlkBi <= 0n) {
      return jres({ ok: false, error: "链上区块号读取异常，请稍后重试" }, 503);
    }
    const snapTag = "0x" + snapBlkBi.toString(16);
    const onchain = await rpcBatch([
      ["eth_call", [{ to: GATE, data: SEL.stakeOf + pUser }, snapTag]],
      ["eth_call", [{ to: LGNS, data: SEL.balanceOf + pUser }, snapTag]],
      ["eth_call", [{ to: GATE, data: SEL.burnEpochOf + pUser }, snapTag]],
      ["eth_getTransactionCount", [user, snapTag]],
      ["eth_call", [{ to: cfg.poolAddr, data: SEL.poolBalances + pUser }, snapTag]],
      ["eth_getCode", [user, snapTag]],
      ["eth_call", [{ to: cfg.poolAddr, data: SEL.usedIntentNonce + pUser + padU256(vInt.iNonce) }, snapTag]],
      ["eth_call", [{ to: cfg.poolAddr, data: SEL.dayStatus + padU256(sched.targetDay) + pUser }, snapTag]],
      ["eth_call", [{ to: cfg.poolAddr, data: SEL.relayer }, snapTag]],
      ["eth_call", [{ to: GATE, data: SEL.burnIntervalEpochs }, snapTag]],
      ["eth_call", [{ to: CLOCK, data: SEL.epochOfDay + padU256(sched.targetDay) }, snapTag]],
    ]);
    const stakeLgns = biStrict(onchain[0], "stakeOf");
    const lgnsBal = biStrict(onchain[1], "lgnsBal");
    const burnEpBi = biStrict(onchain[2], "burnEpochOf");
    const chainNonce = Number(biStrict(onchain[3], "nonce"));
    const poolBal = biStrict(onchain[4], "poolBal");
    const codeHex = String(onchain[5] || "").toLowerCase();
    const nonceUsedOnchain = biStrict(onchain[6], "usedIntentNonce") !== 0n;
    const dayStatusOnchain = biStrict(onchain[7], "dayStatus");
    const relayerAddrRaw = String(onchain[8] || "").toLowerCase();
    const liveIntEpBi = biStrict(onchain[9], "BURN_INTERVAL_EPOCHS");
    const liveTargetEpBi = biStrict(onchain[10], "epochOfDay(targetDay)");
    if (
      liveIntEpBi < 1n ||
      liveIntEpBi > MAX_BURN_INTERVAL_EPOCHS ||
      liveTargetEpBi < 1n ||
      liveTargetEpBi !== BigInt(sched.targetEpoch)
    ) {
      return jres({ ok: false, error: "链上销毁冷却周期参数读取异常，为防误入队已暂停提交，请稍后重试" }, 503);
    }
    const relayerAddr = /^0x[0-9a-f]{64}$/.test(relayerAddrRaw) ? ("0x" + relayerAddrRaw.slice(-40)) : "";
    if (!isAddr(relayerAddr) || relayerAddr === ZERO_ADDR) {
      return jres({ ok: false, error: "链上热中继地址读取异常，为防超额承诺已暂停新增入队" }, 503);
    }
    let relayerDaiWei = 0n;
    try {
      const rb = await rpcBatch([["eth_getBalance", [relayerAddr, "latest"]]]);
      relayerDaiWei = biStrict(rb[0], "relayerBal");
    } catch (e) {
      return jres({ ok: false, error: "链上热中继余额校验失败，为防超额承诺已暂停新增入队，请稍后重试" }, 503);
    }
    const maxSeatCap = Math.min(MAX_BATCH_SIZE, calcRelayerCapacity(relayerDaiWei, 1280000).maxUsers);
    const minStake = BigInt(sched.minimumStakeLgns);

    if (nonceUsedOnchain) {
      return jres({ ok: false, error: "该票据号 (intentNonce) 已在链上消费过，请重新用离线签名器生成新票据" }, 400);
    }
    if (dayStatusOnchain !== 0n) {
      return jres({ ok: false, error: "该钱包在本交易日已在链上处理过，无需重复入队" }, 409);
    }
    if (stakeLgns < minStake) {
      return jres({ ok: false, error: "老质押不足 20,000 LGNS（当前 " + (Number(stakeLgns) / 1e9).toFixed(0) + " LGNS），官方合约会拒绝销毁" }, 400);
    }
    if (lgnsBal < FIXED_LGNS) {
      return jres({ ok: false, error: "钱包可用 LGNS 不足 500 枚（当前 " + (Number(lgnsBal) / 1e9).toFixed(2) + " LGNS）" }, 400);
    }
    if (burnEpBi > 0n && liveTargetEpBi < burnEpBi + liveIntEpBi) {
      const nextOpenEp = burnEpBi + liveIntEpBi;
      const days = Number(liveIntEpBi) * 7;
      const approxLbl = liveIntEpBi === 4n ? "（约 1 个月）" : "";
      return jres({
        ok: false,
        code: "COOLDOWN_ACTIVE",
        burnEpoch: burnEpBi.toString(),
        burnIntervalEpochs: Number(liveIntEpBi),
        nextOpenEpoch: nextOpenEp.toString(),
        error: "该钱包冷却期未满（上次销毁于 Epoch " + burnEpBi.toString() + "，官方当前每 " + liveIntEpBi.toString() + " 个 Epoch / " + days + " 天" + approxLbl + "限 1 次，下次于 Epoch " + nextOpenEp.toString() + " 开放）",
      }, 400);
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
      return jres({ ok: false, error: "池内押金不足您亲笔签名的封顶额（需存足 " + needDai + " DAI，当前 " + curDai + " DAI；未抢中 0 扣费且除锁窗外随时全额秒提）" }, 400);
    }

    // RPC 完成后二次复核截单时间、最新票据状态与队列容量（防止慢速 RPC 期间越过 T-90s 或覆盖并发撤单/认领）
    const elapsedSec = Math.ceil((Date.now() - submitStartMs) / 1000);
    const estNowTs = Math.max(sched.blockTs + elapsedSec, Math.floor(Date.now() / 1000));
    if (estNowTs >= sched.cutoffTs) {
      return jres({ ok: false, error: "链上校验期间已进入开闸前 90 秒封窗，请改报下一场次" }, 409);
    }
    const claimedSnapPost = await getClaimSnap(env, sched.targetDay);
    if (claimedSnapPost) {
      return jres({ ok: false, error: "本场车队已认领锁定发车，请改报下一场次" }, 409);
    }
    const latestRow = await getTicketRow(env, sched.targetDay, user);
    const latestPrev = latestRow.record;
    const postCheck = checkPrevConflict(latestPrev);
    if (!postCheck.ok) return jres({ ok: false, error: postCheck.error }, postCheck.status);
    if (postCheck.idempotent) {
      const exList = await listDayTickets(env, sched.targetDay);
      const qCount = exList.filter((t) => t.state === "queued" || t.state === "claimed").length;
      return jres({ ok: true, queued: true, idempotent: true, targetDay: sched.targetDay, queueCount: qCount, ticket: publicTicketView(postCheck.existing) });
    }

    const existing = await listDayTickets(env, sched.targetDay);
    const activeOthers = existing.filter((t) => (t.state === "queued" || t.state === "claimed") && t.user !== user);
    // 热中继实时容量硬上限（仅新占席位与撤单重入受限；已占位原位换票不新增名额占用）
    const isInPlaceReplace = !!(latestPrev && latestPrev.state === "queued");
    if (!isInPlaceReplace && activeOthers.length >= maxSeatCap) {
      return jres({ ok: false, error: maxSeatCap < MAX_BATCH_SIZE ? ("本场热中继当前可承载名额（" + String(maxSeatCap) + " 户）已满，请等站长补足中继余量或明日再来") : "本场 55 户车队已满员，请明日再来或等后续扩容" }, 409);
    }

    // 仅持久化经过严格规范化后的干净结构（全 uint256 均为十进制字符串 · V2 票据版本 v=2）
    const record = {
      v: 2,
      user,
      targetDay: sched.targetDay,
      state: "queued",
      queuedAt: postCheck.preserveQueuedAt > 0 ? postCheck.preserveQueuedAt : Date.now(),
      fingerprint: inFp,
      canceledNonces: postCheck.canceledNonces,
      authBind: vBind.clean,
      authRevoke: vRev.clean,
      intent: vInt.clean,
      result: null,
    };

    if (db) {
      await ensureDayMigratedFromKV(env, sched.targetDay);
      await ensureBurnPoolSchema(db);
      const writeTs = Math.max(Date.now(), (latestRow.updatedAt || 0) + 1);
      const recJson = JSON.stringify(record);
      let wrote = false;

      // 单条 SQL 原子校验认领锁（NOT EXISTS burn_pool_claims）+ 热中继硬上限 maxSeatCap，彻底消除并发超卖与补款后复红！
      if (!latestPrev) {
        const ins = await db.prepare(
          "INSERT OR IGNORE INTO burn_pool_tickets(day, user_addr, state, queued_at, data_json, updated_at) " +
          "SELECT ?, ?, ?, ?, ?, ? " +
          "WHERE NOT EXISTS (SELECT 1 FROM burn_pool_claims WHERE day = ?) " +
          "AND (SELECT COUNT(*) FROM burn_pool_tickets WHERE day = ? AND state IN ('queued', 'claimed')) < ?"
        ).bind(
          sched.targetDay, user, record.state, record.queuedAt, recJson, writeTs,
          sched.targetDay, sched.targetDay, maxSeatCap
        ).run();
        wrote = !!(ins && ins.meta && Number(ins.meta.changes || 0) === 1);
      } else if (latestPrev.state === "queued") {
        // 已占席位原位换票：保留原席位与 queuedAt，仅需原子校验尚未被认领锁定且版本未变
        const upd = await db.prepare(
          "UPDATE burn_pool_tickets SET state = ?, queued_at = ?, data_json = ?, updated_at = ? " +
          "WHERE day = ? AND user_addr = ? AND state = 'queued' AND updated_at = ? " +
          "AND NOT EXISTS (SELECT 1 FROM burn_pool_claims WHERE day = ?)"
        ).bind(
          record.state, record.queuedAt, recJson, writeTs,
          sched.targetDay, user, latestRow.updatedAt, sched.targetDay
        ).run();
        wrote = !!(upd && upd.meta && Number(upd.meta.changes || 0) === 1);
      } else {
        // 撤单后重新入队：原子校验无认领锁 + 其余有效席位 < maxSeatCap + 版本未变
        const updRejoin = await db.prepare(
          "UPDATE burn_pool_tickets SET state = ?, queued_at = ?, data_json = ?, updated_at = ? " +
          "WHERE day = ? AND user_addr = ? AND state = ? AND updated_at = ? " +
          "AND NOT EXISTS (SELECT 1 FROM burn_pool_claims WHERE day = ?) " +
          "AND (SELECT COUNT(*) FROM burn_pool_tickets WHERE day = ? AND state IN ('queued', 'claimed') AND user_addr != ?) < ?"
        ).bind(
          record.state, record.queuedAt, recJson, writeTs,
          sched.targetDay, user, String(latestPrev.state || ""), latestRow.updatedAt,
          sched.targetDay, sched.targetDay, user, maxSeatCap
        ).run();
        wrote = !!(updRejoin && updRejoin.meta && Number(updRejoin.meta.changes || 0) === 1);
      }

      if (!wrote) {
        const claimedAfter = await getClaimSnap(env, sched.targetDay);
        if (claimedAfter) {
          return jres({ ok: false, error: "本场车队已认领锁定发车，请改报下一场次" }, 409);
        }
        const raceRow = await getTicketRow(env, sched.targetDay, user);
        const raceCheck = checkPrevConflict(raceRow.record);
        if (!raceCheck.ok) return jres({ ok: false, error: raceCheck.error }, raceCheck.status);
        if (raceCheck.idempotent) {
          const cntRow = await db.prepare(
            "SELECT COUNT(*) AS cnt FROM burn_pool_tickets WHERE day = ? AND state IN ('queued', 'claimed')"
          ).bind(sched.targetDay).first();
          return jres({
            ok: true,
            queued: true,
            idempotent: true,
            targetDay: sched.targetDay,
            queueCount: Number((cntRow && cntRow.cnt) || 0),
            ticket: publicTicketView(raceCheck.existing),
          });
        }
        const cntRow = await db.prepare(
          "SELECT COUNT(*) AS cnt FROM burn_pool_tickets WHERE day = ? AND state IN ('queued', 'claimed')"
        ).bind(sched.targetDay).first();
        if (Number((cntRow && cntRow.cnt) || 0) >= maxSeatCap) {
          return jres({ ok: false, error: maxSeatCap < MAX_BATCH_SIZE ? ("本场热中继当前可承载名额（" + String(maxSeatCap) + " 户）刚刚满员，请等补足中继余量或明日再来") : "本场 55 户车队刚刚满员，请明日再来或等后续扩容" }, 409);
        }
        return jres({ ok: false, error: "队列状态刚刚变更，请刷新后重试" }, 409);
      }

      const cntRow = await db.prepare(
        "SELECT COUNT(*) AS cnt FROM burn_pool_tickets WHERE day = ? AND state IN ('queued', 'claimed')"
      ).bind(sched.targetDay).first();
      return jres({
        ok: true,
        queued: true,
        targetDay: sched.targetDay,
        queueCount: Number((cntRow && cntRow.cnt) || 1),
        ticket: publicTicketView(record),
      });
    }

    // 无 D1 时的 KV 兼容兜底：直读自身键核验写回（绕开 kv.list 60s 最终一致缓存）
    await kv.put(myKey, JSON.stringify(record), { expirationTtl: TICKET_TTL });
    const selfBack = await kv.get(myKey, "json");
    if (!selfBack || selfBack.fingerprint !== inFp) {
      return jres({ ok: false, error: "队列写入同步延迟，请稍后重试" }, 503);
    }
    const rawAfter = await listDayTickets(env, sched.targetDay);
    const mergedMap = new Map();
    for (let i = 0; i < rawAfter.length; i++) {
      if (rawAfter[i] && rawAfter[i].user) mergedMap.set(rawAfter[i].user, rawAfter[i]);
    }
    mergedMap.set(user, record);
    const afterActive = Array.from(mergedMap.values())
      .filter((t) => t.state === "queued" || t.state === "claimed")
      .sort((a, b) => (Number(a.queuedAt || 0) - Number(b.queuedAt || 0)) || String(a.user).localeCompare(String(b.user)));
    const myRank = afterActive.findIndex((t) => t.user === user);
    if (myRank < 0 || myRank >= MAX_BATCH_SIZE) {
      try {
        if (latestPrev) {
          await kv.put(myKey, JSON.stringify(latestPrev), { expirationTtl: TICKET_TTL });
        } else {
          await kv.delete(myKey);
        }
      } catch (rbErr) {}
      return jres({ ok: false, error: "本场 55 户车队刚刚满员，请明日再来或等后续扩容" }, 409);
    }

    return jres({
      ok: true,
      queued: true,
      targetDay: sched.targetDay,
      queueCount: Math.min(MAX_BATCH_SIZE, afterActive.length),
      ticket: publicTicketView(record),
    });
  } catch (e) {
    return jres({ ok: false, error: "请求处理异常：" + String((e && e.message) || "unknown").slice(0, 120) }, 500);
  }
}
