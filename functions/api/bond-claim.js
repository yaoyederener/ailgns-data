// 🎫 销毁债券 24h 自动抢领 API (/api/bond-claim): D1 强一致 + Relayer EIP-191 鉴权 + 官方 RPC 优先
// 🎫 销毁债券 24h 自动抢领拼车 API（/api/bond-claim）
import * as secp from "../../lib/vendor/secp256k1.js";
import { keccak256, recoverAddress } from "../../lib/evmsig.js";
import { RPCS } from "../../lib/teamlib.js";
import { readOnlyCockpitKeyOk } from "../../lib/cockpit-auth.js";
// 暂停收新单（站长 2026-12-29）：不再接收新的授权码；退出排队、机器人对账、查询照旧。恢复时这里改回 false，页面从 git 记录 20b15973 取回。
const INTAKE_PAUSED = true;
const INTAKE_PAUSED_MSG = "抢销毁债券已暂停收新单；存过的押金随时可以全额取回";
const CHAIN_ID = 6714n;
const ZERO_ADDR = "0x0000000000000000000000000000000000000000";
const DAI = "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14";
const LGNS = "0x4d1d808a081fdac440703b3765fc61f8028c06b8";
const BURN_BOND_FIXED = "0x3f403751975e1eb06d95901f7ff246513444e71f";
const BURN_BOND = "0x11b10c9827c5b7071e96fcaa143b4e6e86b17c69";
const LGNS_DAI_POOL = "0x32a4586797e3f561f41c0f47ca57ed08d64f3dc0";
const PINNED_POOL_ADDR = "0xca8dea976aee6122a80ef06b34a8ecc8f124f0e7";
const PINNED_DELEGATE_ADDR = "0x35312db74c40980e2fc1883a54264ec36c2836c9";
const PINNED_RELAYER_ADDR = "0xafec4d8fa0710e1e33f3dc7375013a5ef80f1b67";
const SIGNER_SHA256_DEFAULT = "1e77511b1dbea52bb980dd398843b711e11ad96791ad07ce9ebc4d67126866e9";
const POOL_META = {
  0: { id: 0, key: "fixed", name: "固定价销毁债券", addr: BURN_BOND_FIXED, minGwei: 20n, maxGwei: 50000n, defGwei: 1500n, minCostDai: 1n, maxCostDai: 200n },
  1: { id: 1, key: "bond",  name: "涡轮销毁债券",   addr: BURN_BOND,       minGwei: 1000n, maxGwei: 1500000n, defGwei: 350000n, minCostDai: 5n, maxCostDai: 500n },
};
const MIN_CLAIMABLE_LGNS = 50000000000n;       // 50 LGNS (9 dec)
const MAX_USERS_PER_POOL = 40;
const MAX_SCAN_DEPOSITS = 48;
const MAX_INDEX_OFFSET = 1000000n;             // 严格限定在安全整数内防止 BigInt->Number 截断
const HARD_MAX_GAS_PRICE_WEI = 1500000n * 1000000000n;
const DEFAULT_FEE_BPS = 150n;                  // 1.5%
const HARD_MAX_FEE_BPS = 500n;                 // 5%
const MAX_INTENT_LIFETIME_SEC = 7 * 86400;     // 最长 7 天自动续抢
const CUTOFF_BEFORE_OPEN_SEC = 55;             // 每小时 :59:05 截止新入队与撤单
const LOCK_AFTER_OPEN_SEC = 25;                // 整点后 :00:25 解锁新入队与撤单
const AUTH_TS_SKEW_MS = 60000;                 // 守护进程签名时间窗 ±60s
const SECP256K1N_HALF = 0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0n;
const UINT256_MAX = (1n << 256n) - 1n;
const UINT64_MAX = (1n << 64n) - 1n;
const UINT128_MAX = (1n << 128n) - 1n;
const DEFAULT_BOND_STATS = {
  updatedAt: 1798459200000,
  pools: {
    fixed: { avgDrainSec: 4, retailFailPct: 88.0, medWinGwei: 60, maxWinGwei: 220, recommendedGwei: 1500, estGasDai: 0.25 },
    bond:  { avgDrainSec: 1, retailFailPct: 91.5, medWinGwei: 150000, maxWinGwei: 600000, recommendedGwei: 350000, estGasDai: 55.0 },
  },
};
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

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", enc.encode(String(text || "")));
  return toHex(new Uint8Array(buf));
}
const EIP712_DOMAIN_TYPEHASH = keccak256(enc.encode("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"));
const DOMAIN_NAME_HASH = keccak256(enc.encode("AiLGNS BondClaim7702 V1"));
const DOMAIN_VERSION_HASH = keccak256(enc.encode("1"));
const BOND_INTENT_TYPEHASH = keccak256(enc.encode(
  "BondClaimIntent(address user,address pool,address delegate,uint8 poolId,uint256 indexOffset,uint256 depositMask,uint256 validUntil,uint256 maxGasPriceWei,uint256 maxCostPerWindowWei,uint256 maxTotalCostWei,uint256 maxAbortCostWei,uint256 maxPriceWei,uint256 maxFeeBps,uint256 intentNonce)"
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
  if (!auth || typeof auth !== "object" || Array.isArray(auth)) return { ok: false, err: "7702 授权对象缺失" };
  if (auth.chainId !== 6714 && auth.chainId !== "6714") return { ok: false, err: "chainId 必须为 6714（严禁跨链通用授权）" };
  if (!isAddr(auth.address) || auth.address.toLowerCase() !== expAddr.toLowerCase()) {
    return { ok: false, err: "7702 目标合约地址不匹配白名单" };
  }
  let nonceBig;
  try { nonceBig = parseUint256(auth.nonce, "auth.nonce"); } catch (e) { return { ok: false, err: e.message }; }
  if (nonceBig > 9007199254740990n) return { ok: false, err: "nonce 超出安全范围" };
  const nonce = Number(nonceBig);
  if (auth.yParity !== 0 && auth.yParity !== 1 && auth.yParity !== "0" && auth.yParity !== "1") {
    return { ok: false, err: "yParity 必须明确为 0 或 1" };
  }
  const yParity = Number(auth.yParity);
  const payload = rlpList([minIntBytes(CHAIN_ID), fromHex(auth.address.slice(2).toLowerCase()), minIntBytes(nonceBig)]);
  const digest = keccak256(concat(new Uint8Array([0x05]), payload));
  const signer = recoverDigestLowS(digest, yParity, auth.r, auth.s);
  if (!signer) return { ok: false, err: "7702 签名格式或 low-S 校验失败" };
  return { ok: true, signer, nonce, clean: { chainId: 6714, address: expAddr.toLowerCase(), nonce, yParity, r: String(auth.r).toLowerCase(), s: String(auth.s).toLowerCase() } };
}

function verifyBondIntent(intent, poolAddr, delegateAddr) {
  if (!intent || typeof intent !== "object" || Array.isArray(intent)) return { ok: false, err: "intent 缺失" };
  if (!isAddr(intent.user)) return { ok: false, err: "user 地址非法" };
  const poolId = Number(intent.poolId);
  if (poolId !== 0 && poolId !== 1) return { ok: false, err: "poolId 必须为 0（固定价）或 1（涡轮销毁债券）" };
  const pm = POOL_META[poolId];
  const v = Number(intent.v);
  if (v !== 27 && v !== 28) return { ok: false, err: "EIP-712 v 必须为 27 或 28" };
  let indexOffset, depositMask, validUntil, maxGas, maxCostPerWin, maxTotalCost, maxAbortCost, maxPrice, maxFeeBps, iNonce;
  try {
    indexOffset = parseUint256(intent.indexOffset !== undefined ? intent.indexOffset : "0", "indexOffset");
    depositMask = parseUint256(intent.depositMask, "depositMask");
    validUntil = parseUint256(intent.validUntil, "validUntil");
    maxGas = parseUint256(intent.maxGasPriceWei, "maxGasPriceWei");
    maxCostPerWin = parseUint256(intent.maxCostPerWindowWei, "maxCostPerWindowWei");
    maxTotalCost = parseUint256(intent.maxTotalCostWei, "maxTotalCostWei");
    maxAbortCost = parseUint256(intent.maxAbortCostWei !== undefined ? intent.maxAbortCostWei : "0", "maxAbortCostWei");
    maxPrice = parseUint256(intent.maxPriceWei, "maxPriceWei");
    maxFeeBps = parseUint256(intent.maxFeeBps !== undefined ? intent.maxFeeBps : "150", "maxFeeBps");
    iNonce = parseUint256(intent.intentNonce, "intentNonce");
  } catch (e) {
    return { ok: false, err: e.message };
  }
  if (indexOffset > MAX_INDEX_OFFSET) return { ok: false, err: "indexOffset 超出安全范围" };
  if (depositMask === 0n) return { ok: false, err: "必须至少勾选 1 笔可领销毁债券" };
  if (validUntil === 0n || validUntil > UINT64_MAX) return { ok: false, err: "validUntil 非法" };
  if (iNonce > UINT64_MAX) return { ok: false, err: "intentNonce 越界" };
  if (maxGas < pm.minGwei * 1000000000n || maxGas > pm.maxGwei * 1000000000n || maxGas > HARD_MAX_GAS_PRICE_WEI) {
    return { ok: false, err: `${pm.name} Gas 上限须在 ${pm.minGwei.toString()} ~ ${pm.maxGwei.toString()} gwei 之间` };
  }
  if (maxCostPerWin < pm.minCostDai * 1000000000000000000n || maxCostPerWin > pm.maxCostDai * 1000000000000000000n) {
    return { ok: false, err: `${pm.name} 单小时封顶须在 ${pm.minCostDai.toString()} ~ ${pm.maxCostDai.toString()} DAI 之间` };
  }
  if (maxTotalCost < maxCostPerWin || maxTotalCost > pm.maxCostDai * 4n * 1000000000000000000n || maxTotalCost > UINT128_MAX) {
    return { ok: false, err: "总预算封顶须 ≥ 单小时封顶且在合理上限内" };
  }
  if (maxAbortCost > 5n * 1000000000000000000n || maxAbortCost > maxCostPerWin) {
    return { ok: false, err: "单次早退上限不可超过 5 DAI 或单小时封顶" };
  }
  if (maxPrice <= 0n || maxPrice > 100n * 1000000000000000000n) {
    return { ok: false, err: "maxPriceWei 须大于 0 且不超过 100 DAI/LGNS" };
  }
  if (maxFeeBps > HARD_MAX_FEE_BPS) {
    return { ok: false, err: "maxFeeBps 超过合约硬顶 5% (500 bps)" };
  }
  const domSep = keccak256(concat(
    EIP712_DOMAIN_TYPEHASH, DOMAIN_NAME_HASH, DOMAIN_VERSION_HASH, u256Bytes(CHAIN_ID), addrWord(poolAddr)
  ));
  const structHash = keccak256(concat(
    BOND_INTENT_TYPEHASH,
    addrWord(intent.user), addrWord(poolAddr), addrWord(delegateAddr),
    u256Bytes(BigInt(poolId)), u256Bytes(indexOffset), u256Bytes(depositMask), u256Bytes(validUntil),
    u256Bytes(maxGas), u256Bytes(maxCostPerWin), u256Bytes(maxTotalCost), u256Bytes(maxAbortCost),
    u256Bytes(maxPrice), u256Bytes(maxFeeBps), u256Bytes(iNonce)
  ));
  const digest = keccak256(concat(new Uint8Array([0x19, 0x01]), domSep, structHash));
  const signer = recoverDigestLowS(digest, v - 27, intent.r, intent.s);
  if (!signer || signer !== intent.user.toLowerCase()) return { ok: false, err: "EIP-712 抢领意图验签失败" };
  return {
    ok: true, signer, intentKey: "0x" + toHex(digest), poolId, indexOffset, depositMask, validUntil,
    maxGas, maxCostPerWin, maxTotalCost, maxAbortCost, maxPrice, maxFeeBps, iNonce,
    clean: {
      user: signer, poolId, indexOffset: indexOffset.toString(), depositMask: depositMask.toString(),
      validUntil: Number(validUntil), maxGasPriceWei: maxGas.toString(), maxCostPerWindowWei: maxCostPerWin.toString(),
      maxTotalCostWei: maxTotalCost.toString(), maxAbortCostWei: maxAbortCost.toString(), maxPriceWei: maxPrice.toString(),
      maxFeeBps: maxFeeBps.toString(), intentNonce: iNonce.toString(), v, r: String(intent.r).toLowerCase(), s: String(intent.s).toLowerCase(),
    },
  };
}

async function rpcBatch(calls) {
  const body = JSON.stringify(calls.map((c, i) => ({ jsonrpc: "2.0", id: i + 1, method: c[0], params: c[1] })));
  let lastErr = "no rpc";
  for (const url of RPCS) {
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
        signal: AbortSignal.timeout(5000),
      });
      if (!r.ok) { lastErr = url + " HTTP " + r.status; continue; }
      const arr = await r.json();
      if (!Array.isArray(arr) || arr.length !== calls.length) { lastErr = url + " bad len"; continue; }
      const byId = new Map();
      let failed = false;
      for (let i = 0; i < arr.length; i++) {
        const it = arr[i];
        if (!it || it.error || it.result === undefined || it.result === null) {
          lastErr = url + " item err";
          failed = true;
          break;
        }
        byId.set(it.id, it.result);
      }
      if (failed || byId.size !== calls.length) continue;
      const out = [];
      for (let i = 0; i < calls.length; i++) out.push(byId.get(i + 1));
      return out;
    } catch (e) {
      lastErr = String((e && e.message) || e);
    }
  }
  throw new Error("Anubis RPC 全部不可用: " + lastErr);
}
const biStrict = (hex, label) => {
  if (typeof hex !== "string" || !/^0x[0-9a-fA-F]+$/.test(hex)) throw new Error("RPC 非十六进制: " + label);
  return BigInt(hex);
};
const u256WordStrict = (hex, label) => {
  if (typeof hex !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(hex)) throw new Error("RPC 非32字节uint256: " + label);
  return BigInt(hex);
};
const padAddr = (a) => a.slice(2).toLowerCase().padStart(64, "0");
const padU256 = (n) => BigInt(n).toString(16).padStart(64, "0");
const ec = (to, data) => ["eth_call", [{ to, data }, "latest"]];
const fnSel = (sig) => "0x" + toHex(keccak256(enc.encode(sig)).slice(0, 4));
const weiToDai = (w) => Number((BigInt(w || 0) * 10000n) / 1000000000000000000n) / 10000;
const lgns9ToNum = (v) => Number((BigInt(v || 0) * 10000n) / 1000000000n) / 10000;
const SEL = {
  claimCap: "0x440f3da3", claimCapWindow: "0xb5fb0640", lastClaimWindow: "0xf4f9e5b6", windowClaimed: "0xa07fa7a1",
  getLgnsPrice: "0x11c9f61d", getUserDepositCount: "0x1bae91a4", getClaimable: "0x6f5244b1", getTotalClaimable: "0x267e8ab6",
  balanceOf: "0x70a08231", allowance: "0xdd62ed3e",
  owner: fnSel("owner()"), pendingOwner: fnSel("pendingOwner()"), relayer: fnSel("relayer()"), feeBps: fnSel("feeBps()"),
  paused: fnSel("paused()"), balances: fnSel("balances(address)"), reserved: fnSel("reserved(address)"),
  availableBalance: fnSel("availableBalance(address)"), activeBatch: fnSel("activeBatch(address)"),
  totalUserBalances: fnSel("totalUserBalances()"), relayerCredit: fnSel("relayerCredit()"), protocolFeeCredit: fnSel("protocolFeeCredit()"),
  intentDoneMask: fnSel("intentDoneMask(bytes32)"), intentSpent: fnSel("intentSpent(bytes32)"),
  canceledIntent: fnSel("canceledIntent(address,bytes32)"), minValidNonce: fnSel("minValidNonce(address)"),
};

function jres(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

function safeEq(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || !a || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function getConfig(env) {
  const envPool = isAddr(env && env.BOND7702_POOL_ADDR) ? env.BOND7702_POOL_ADDR.toLowerCase() : "";
  const envDel = isAddr(env && env.BOND7702_DELEGATE_ADDR) ? env.BOND7702_DELEGATE_ADDR.toLowerCase() : "";
  const envRel = isAddr(env && env.BOND7702_RELAYER_ADDR) ? env.BOND7702_RELAYER_ADDR.toLowerCase() : "";
  const envSha = (env && typeof env.BOND7702_SIGNER_SHA256 === "string" && /^[0-9a-fA-F]{64}$/.test(env.BOND7702_SIGNER_SHA256.trim()))
    ? env.BOND7702_SIGNER_SHA256.trim().toLowerCase() : "";
  const poolAddr = envPool || PINNED_POOL_ADDR;
  const delegateAddr = envDel || PINNED_DELEGATE_ADDR;
  const relayerAddr = envRel || PINNED_RELAYER_ADDR;
  const signerSha256 = envSha || SIGNER_SHA256_DEFAULT;
  return { poolAddr, delegateAddr, relayerAddr, poolReady: !!(poolAddr && delegateAddr), signerSha256 };
}
async function daemonAuthOk(req, env, action, rawText) {
  const tsStr = String(req.headers.get("x-bond-ts") || "").trim();
  const sig = String(req.headers.get("x-bond-sig") || "").trim();
  if (!/^[0-9]{13}$/.test(tsStr) || !/^0x[0-9a-fA-F]{130}$/.test(sig)) return false;
  const ts = Number(tsStr);
  if (!Number.isSafeInteger(ts) || Math.abs(Date.now() - ts) > AUTH_TS_SKEW_MS) return false;
  const cfg = getConfig(env);
  if (!isAddr(cfg.relayerAddr)) return false;
  const bodyHash = await sha256Hex(rawText);
  const msg = `ailgns-bond7702-auth\n${action}\n${tsStr}\n${bodyHash}`;
  const signer = recoverAddress(msg, sig);
  return !!(signer && signer.toLowerCase() === cfg.relayerAddr.toLowerCase());
}

async function panelKeyOk(req, env) {
  const fbWant = env && env.FEEDBACK_KEY ? String(env.FEEDBACK_KEY) : "";
  if (fbWant && safeEq(req.headers.get("x-key") || "", fbWant)) return true;
  return readOnlyCockpitKeyOk(req, env);
}

function getDB(env) { return (env && (env.CNH_DB || env.DB)) || null; }
const bcSchemaReady = new WeakSet();
async function ensureSchema(db) {
  if (!db) return false;
  if (bcSchemaReady.has(db)) return true;
  await db.batch([
    db.prepare(
      "CREATE TABLE IF NOT EXISTS bond_claim_tickets (pool_id INTEGER NOT NULL, user_addr TEXT NOT NULL, state TEXT NOT NULL, intent_key TEXT NOT NULL DEFAULT '', revoked_clean INTEGER NOT NULL DEFAULT 0, valid_until INTEGER NOT NULL DEFAULT 0, queued_at INTEGER NOT NULL DEFAULT 0, data_json TEXT NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (pool_id, user_addr))"
    ),
    db.prepare("CREATE INDEX IF NOT EXISTS idx_bc_tickets_pool_state ON bond_claim_tickets(pool_id, state, queued_at ASC)"),
    db.prepare("CREATE INDEX IF NOT EXISTS idx_bc_tickets_user ON bond_claim_tickets(user_addr, state)"),
    db.prepare("CREATE UNIQUE INDEX IF NOT EXISTS idx_bc_one_active_pool_per_user ON bond_claim_tickets(user_addr) WHERE state IN ('queued', 'active')"),
    db.prepare(
      "CREATE TABLE IF NOT EXISTS bond_claim_windows (pool_id INTEGER NOT NULL, window_id INTEGER NOT NULL, status TEXT NOT NULL, claim_id TEXT NOT NULL, data_json TEXT NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (pool_id, window_id))"
    ),
    db.prepare(
      "CREATE TABLE IF NOT EXISTS bond_claim_window_items (pool_id INTEGER NOT NULL, window_id INTEGER NOT NULL, user_addr TEXT NOT NULL, intent_key TEXT NOT NULL, claimed_lgns REAL NOT NULL DEFAULT 0, charged_dai REAL NOT NULL DEFAULT 0, data_json TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (pool_id, window_id, user_addr, intent_key))"
    ),
    db.prepare(
      "CREATE TABLE IF NOT EXISTS bond_claim_meta (k TEXT PRIMARY KEY, v_json TEXT NOT NULL, updated_at INTEGER NOT NULL)"
    ),
  ]);
  try { await db.prepare("ALTER TABLE bond_claim_tickets ADD COLUMN intent_key TEXT NOT NULL DEFAULT ''").run(); } catch (e) {}
  try { await db.prepare("ALTER TABLE bond_claim_tickets ADD COLUMN revoked_clean INTEGER NOT NULL DEFAULT 0").run(); } catch (e) {}
  bcSchemaReady.add(db);
  return true;
}

async function getMeta(db, k) {
  if (!db) return null;
  try {
    const row = await db.prepare("SELECT v_json FROM bond_claim_meta WHERE k = ?").bind(k).first();
    return row && row.v_json ? JSON.parse(row.v_json) : null;
  } catch (e) {
    return null;
  }
}

async function setMeta(db, k, obj) {
  if (!db) return;
  await db.prepare(
    "INSERT INTO bond_claim_meta(k, v_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(k) DO UPDATE SET v_json = excluded.v_json, updated_at = excluded.updated_at"
  ).bind(k, JSON.stringify(obj), Date.now()).run();
}

async function getRecentRunsFromDB(db, limit = 16) {
  if (!db) return [];
  const rows = await db.prepare(
    "SELECT pool_id, window_id, data_json, updated_at FROM bond_claim_windows WHERE status = 'reported' ORDER BY window_id DESC, pool_id ASC LIMIT ?"
  ).bind(limit).all();
  return (rows && Array.isArray(rows.results) ? rows.results : [])
    .map((r) => {
      try {
        const d = JSON.parse(r.data_json || "{}");
        if (!d || typeof d !== "object" || Object.keys(d).length === 0) return null;
        return Object.assign({ poolId: Number(r.pool_id), windowId: Number(r.window_id), ts: Number(r.updated_at) }, d);
      } catch (e) {
        return null;
      }
    })
    .filter(Boolean);
}

async function listPendingRevokes(db, nowMs) {
  const cutoffMs = nowMs - 8 * 86400 * 1000;
  const rows = await db.prepare(
    "SELECT t.pool_id, t.user_addr, t.intent_key, t.data_json FROM bond_claim_tickets t WHERE t.state IN ('canceled', 'done', 'expired') AND t.revoked_clean = 0 AND t.updated_at >= ? AND NOT EXISTS (SELECT 1 FROM bond_claim_tickets a WHERE a.user_addr = t.user_addr AND a.state IN ('queued', 'active')) ORDER BY t.updated_at DESC LIMIT 60"
  ).bind(cutoffMs).all();
  const seen = new Set();
  const out = [];
  for (const r of (rows && Array.isArray(rows.results) ? rows.results : [])) {
    const u = String(r.user_addr || "").toLowerCase();
    if (!u || seen.has(u)) continue;
    try {
      const rec = JSON.parse(r.data_json);
      if (rec && rec.authRevoke) {
        seen.add(u);
        out.push({
          user: u,
          poolId: Number(r.pool_id),
          intentKey: String(rec.intentKey || r.intent_key || ""),
          authBind: rec.authBind || null,
          authRevoke: rec.authRevoke,
        });
      }
    } catch (e) {}
  }
  return out;
}

async function readChainState(poolAddr) {
  const calls = [
    ["eth_getBlockByNumber", ["latest", false]],
    ec(BURN_BOND_FIXED, SEL.claimCap),
    ec(BURN_BOND_FIXED, SEL.claimCapWindow),
    ec(BURN_BOND_FIXED, SEL.lastClaimWindow),
    ec(BURN_BOND_FIXED, SEL.windowClaimed),
    ec(BURN_BOND_FIXED, SEL.getLgnsPrice),
    ec(BURN_BOND, SEL.claimCap),
    ec(BURN_BOND, SEL.claimCapWindow),
    ec(BURN_BOND, SEL.lastClaimWindow),
    ec(BURN_BOND, SEL.windowClaimed),
    ec(BURN_BOND, SEL.getLgnsPrice),
    ec(DAI, SEL.balanceOf + padAddr(LGNS_DAI_POOL)),
    ec(LGNS, SEL.balanceOf + padAddr(LGNS_DAI_POOL)),
  ];
  if (isAddr(poolAddr)) {
    calls.push(ec(poolAddr, SEL.feeBps));
    calls.push(ec(poolAddr, SEL.paused));
  }
  const rs = await rpcBatch(calls);
  const blk = rs[0];
  const blockNum = Number(biStrict(blk.number, "blockNum"));
  const blockTs = Number(biStrict(blk.timestamp, "blockTs"));
  const parsePool = (off, pid) => {
    const cap = u256WordStrict(rs[off], "cap");
    const winSec = Number(u256WordStrict(rs[off + 1], "winSec"));
    const lastWin = Number(u256WordStrict(rs[off + 2], "lastWin"));
    const rawClaimed = u256WordStrict(rs[off + 3], "winClaimed");
    const priceWei = u256WordStrict(rs[off + 4], "price");
    const curWin = winSec > 0 ? Math.floor(blockTs / winSec) : 0;
    const used = curWin === lastWin ? rawClaimed : 0n;
    const rem = cap === 0n ? 0n : (used >= cap ? 0n : cap - used);
    const nextWin = curWin + 1;
    const nextOpenTs = winSec > 0 ? nextWin * winSec : 0;
    return {
      poolId: pid, addr: POOL_META[pid].addr, capLgns: lgns9ToNum(cap), capRaw: cap.toString(),
      windowSec: winSec, currentWindow: curWin, usedLgns: lgns9ToNum(used), remainingLgns: lgns9ToNum(rem),
      nextWindow: nextWin, nextOpenTs, priceDai: weiToDai(priceWei), priceWei: priceWei.toString(),
    };
  };
  const dexDai = u256WordStrict(rs[11], "dexDai");
  const dexLgns = u256WordStrict(rs[12], "dexLgns");
  const dexPriceWei = dexLgns > 0n ? (dexDai * 1000000000n) / dexLgns : 0n;
  const feeBps = isAddr(poolAddr) ? Number(u256WordStrict(rs[13], "feeBps")) : Number(DEFAULT_FEE_BPS);
  const paused = isAddr(poolAddr) ? (u256WordStrict(rs[14], "paused") !== 0n) : false;
  return { blockNum, blockTs, dexPriceDai: weiToDai(dexPriceWei), dexPriceWei: dexPriceWei.toString(), feeBps, paused, pools: { fixed: parsePool(1, 0), bond: parsePool(6, 1) } };
}

async function scanUserBonds(userAddr, poolAddr, chainState) {
  const uPad = padAddr(userAddr);
  const headCalls = [
    ec(BURN_BOND_FIXED, SEL.getUserDepositCount + uPad),
    ec(BURN_BOND_FIXED, SEL.getTotalClaimable + uPad),
    ec(BURN_BOND, SEL.getUserDepositCount + uPad),
    ec(BURN_BOND, SEL.getTotalClaimable + uPad),
    ["eth_getTransactionCount", [userAddr, "latest"]],
    ["eth_getCode", [userAddr, "latest"]],
    ec(DAI, SEL.balanceOf + uPad),
    ec(LGNS, SEL.balanceOf + uPad),
  ];
  if (isAddr(poolAddr)) {
    headCalls.push(ec(poolAddr, SEL.balances + uPad));
    headCalls.push(ec(poolAddr, SEL.reserved + uPad));
    headCalls.push(ec(poolAddr, SEL.activeBatch + uPad));
    headCalls.push(ec(DAI, SEL.allowance + uPad + padAddr(poolAddr)));
  }
  const h = await rpcBatch(headCalls);
  const cntFixed = Number(u256WordStrict(h[0], "cntFixed"));
  const totFixed = u256WordStrict(h[1], "totFixed");
  const cntBond = Number(u256WordStrict(h[2], "cntBond"));
  const totBond = u256WordStrict(h[3], "totBond");
  const nonce = Number(biStrict(h[4], "nonce"));
  const codeHex = String(h[5] || "0x").toLowerCase();
  const daiBal = u256WordStrict(h[6], "daiBal");
  const lgnsBal = u256WordStrict(h[7], "lgnsBal");
  const poolBal = isAddr(poolAddr) ? u256WordStrict(h[8], "poolBal") : 0n;
  const poolRes = isAddr(poolAddr) ? u256WordStrict(h[9], "poolRes") : 0n;
  const actBatch = isAddr(poolAddr) ? String(h[10] || "0x") : "0x";
  const daiAllow = isAddr(poolAddr) ? u256WordStrict(h[11], "daiAllow") : 0n;
  const scanPool = async (targetAddr, totalCnt, capRawStr) => {
    const cap = BigInt(capRawStr || "50000000000000");
    const limit = Math.min(totalCnt, MAX_SCAN_DEPOSITS);
    if (limit <= 0) return [];
    const calls = [];
    for (let i = 0; i < limit; i++) {
      calls.push(ec(targetAddr, SEL.getClaimable + uPad + padU256(i)));
    }
    const rs = await rpcBatch(calls);
    const items = [];
    for (let i = 0; i < limit; i++) {
      const amt = u256WordStrict(rs[i], "claimable");
      if (amt === 0n) continue;
      const eligible = amt >= MIN_CLAIMABLE_LGNS && (cap === 0n || amt <= cap);
      const reason = amt < MIN_CLAIMABLE_LGNS ? "below_min_50" : (cap > 0n && amt > cap ? "exceeds_hourly_cap" : "ok");
      items.push({ index: i, claimableRaw: amt.toString(), claimableLgns: lgns9ToNum(amt), eligible, reason });
    }
    return items;
  };
  const [fixedItems, bondItems] = await Promise.all([
    scanPool(BURN_BOND_FIXED, cntFixed, chainState.pools.fixed.capRaw),
    scanPool(BURN_BOND, cntBond, chainState.pools.bond.capRaw),
  ]);
  return {
    user: userAddr, nonce, codeHex, isCleanEoa: codeHex === "0x" || codeHex === "",
    daiBalDai: weiToDai(daiBal), lgnsBalLgns: lgns9ToNum(lgnsBal), poolBalDai: weiToDai(poolBal), poolBalWei: poolBal.toString(),
    poolReservedDai: weiToDai(poolRes), poolAvailableDai: weiToDai(poolBal > poolRes ? poolBal - poolRes : 0n),
    poolAvailableWei: (poolBal > poolRes ? poolBal - poolRes : 0n).toString(), daiAllowWei: daiAllow.toString(),
    hasActiveBatch: !/^0x0*$/.test(actBatch),
    fixed: { count: cntFixed, truncated: cntFixed > MAX_SCAN_DEPOSITS, totalClaimableLgns: lgns9ToNum(totFixed), deposits: fixedItems },
    bond: { count: cntBond, truncated: cntBond > MAX_SCAN_DEPOSITS, totalClaimableLgns: lgns9ToNum(totBond), deposits: bondItems },
  };
}

function publicTicketView(t) {
  if (!t) return null;
  const it = t.intent || {};
  return {
    user: t.user, poolId: Number(t.poolId), state: t.state, intentKey: t.intentKey || "",
    queuedAt: Number(t.queuedAt || 0), validUntil: Number(it.validUntil || 0),
    nonce: t.authBind ? Number(t.authBind.nonce) : null, intentNonce: it.intentNonce !== undefined ? String(it.intentNonce) : "0",
    depositIndices: Array.isArray(t.depositIndices) ? t.depositIndices : [], doneIndices: Array.isArray(t.doneIndices) ? t.doneIndices : [],
    maxGasPriceGwei: /^[0-9]+$/.test(String(it.maxGasPriceWei || "")) ? Math.round(Number(BigInt(it.maxGasPriceWei) / 1000000000n)) : 0,
    maxCostPerWindowDai: /^[0-9]+$/.test(String(it.maxCostPerWindowWei || "")) ? weiToDai(it.maxCostPerWindowWei) : 0,
    maxTotalCostDai: /^[0-9]+$/.test(String(it.maxTotalCostWei || "")) ? weiToDai(it.maxTotalCostWei) : 0,
    maxFeeBps: Number(it.maxFeeBps || DEFAULT_FEE_BPS), claimedLgnsTotal: Number(t.claimedLgnsTotal || 0),
    chargedDaiTotal: Number(t.chargedDaiTotal || 0), lastExecTx: String(t.lastExecTx || ""),
    lastNote: String(t.lastNote || ""), revokedClean: t.revokedClean === true,
  };
}

async function listPoolTickets(db, poolId) {
  if (!db) return [];
  const res = await db.prepare(
    "SELECT data_json FROM bond_claim_tickets WHERE pool_id = ? ORDER BY queued_at ASC, user_addr ASC"
  ).bind(Number(poolId)).all();
  return (res && Array.isArray(res.results) ? res.results : [])
    .map((r) => { try { return JSON.parse(r.data_json); } catch (e) { return null; } })
    .filter(Boolean);
}

function maskIndices(indexOffset, depositMask) {
  const out = [];
  let m = BigInt(depositMask);
  let bit = 0n;
  while (m > 0n && bit < 256n) {
    if ((m & 1n) !== 0n) out.push(Number(BigInt(indexOffset) + bit));
    m >>= 1n;
    bit += 1n;
  }
  return out;
}

function inDispatchLockWindow(tsSec) {
  const secInHr = ((tsSec % 3600) + 3600) % 3600;
  return secInHr >= (3600 - CUTOFF_BEFORE_OPEN_SEC) || secInHr < LOCK_AFTER_OPEN_SEC;
}

export async function onRequestGet({ request, env }) {
  try {
    const db = getDB(env);
    // 严格只读契约：GET 查询路径不执行 DDL（CREATE TABLE 仅在 POST 写路径运行），避免高频巡检触发写操作
    const url = new URL(request.url);
    const addrQ = String(url.searchParams.get("a") || "").toLowerCase();
    const adminMode = String(url.searchParams.get("admin") || "").toLowerCase();
    const cfg = getConfig(env);
    let chain = null;
    try { chain = await readChainState(cfg.poolAddr); } catch (e) {}
    const [statsMeta, hbMeta, runs, fixedAll, bondAll] = await Promise.all([
      getMeta(db, "stats"),
      getMeta(db, "hb"),
      getRecentRunsFromDB(db, 16),
      listPoolTickets(db, 0),
      listPoolTickets(db, 1),
    ]);
    const stats = (statsMeta && statsMeta.pools) ? statsMeta : DEFAULT_BOND_STATS;
    const hb = hbMeta || null;
    const nowSec = chain ? chain.blockTs : Math.floor(Date.now() / 1000);
    const isActiveTicket = (t) => (t.state === "queued" || t.state === "active") && Number((t.intent && t.intent.validUntil) || 0) > nowSec + 15;
    const fixedActive = fixedAll.filter(isActiveTicket);
    const bondActive = bondAll.filter(isActiveTicket);
    if (adminMode === "panel") {
      if (!(await panelKeyOk(request, env))) return jres({ ok: false, error: "后台口令无效" }, 401);
      let poolInfo = null;
      if (cfg.poolReady && isAddr(cfg.poolAddr)) {
        try {
          const r1 = await rpcBatch([
            ec(cfg.poolAddr, SEL.owner),
            ec(cfg.poolAddr, SEL.relayer),
            ec(cfg.poolAddr, SEL.feeBps),
            ec(cfg.poolAddr, SEL.paused),
            ec(cfg.poolAddr, SEL.totalUserBalances),
            ec(cfg.poolAddr, SEL.relayerCredit),
            ec(cfg.poolAddr, SEL.protocolFeeCredit),
            ec(DAI, SEL.balanceOf + padAddr(cfg.poolAddr)),
          ]);
          const ownerA = "0x" + r1[0].slice(-40).toLowerCase();
          const relayerA = "0x" + r1[1].slice(-40).toLowerCase();
          const r2 = await rpcBatch([
            ["eth_getBalance", [relayerA, "latest"]],
            ec(DAI, SEL.balanceOf + padAddr(relayerA)),
            ec(DAI, SEL.balanceOf + padAddr(ownerA)),
          ]);
          const totU = u256WordStrict(r1[4], "totU");
          const relC = u256WordStrict(r1[5], "relC");
          const feeC = u256WordStrict(r1[6], "feeC");
          const pDai = u256WordStrict(r1[7], "pDai");
          const relNative = biStrict(r2[0], "relNative");
          const relErc20 = u256WordStrict(r2[1], "relErc20");
          poolInfo = {
            owner: ownerA, relayer: relayerA, feeBps: Number(u256WordStrict(r1[2], "feeBps")),
            paused: u256WordStrict(r1[3], "paused") !== 0n, totalUserBalancesDai: weiToDai(totU),
            relayerCreditDai: weiToDai(relC), protocolFeeCreditDai: weiToDai(feeC), protocolFeeCreditWei: feeC.toString(),
            poolDai: weiToDai(pDai), invariantOk: pDai >= totU + relC + feeC,
            relayerDai: weiToDai(relNative), relayerNativeDai: weiToDai(relNative), relayerErc20Dai: weiToDai(relErc20),
            ownerDai: weiToDai(u256WordStrict(r2[2], "ownDai")),
          };
        } catch (e) {
          poolInfo = { rpcError: String((e && e.message) || e).slice(0, 120) };
        }
      }
      return jres({
        ok: true, panel: true, serverNowMs: Date.now(), poolReady: cfg.poolReady, poolAddr: cfg.poolAddr, delegateAddr: cfg.delegateAddr,
        chain, pool: poolInfo, hb, queues: { fixed: fixedActive.map(publicTicketView), bond: bondActive.map(publicTicketView) }, recentRuns: runs, stats,
      });
    }
    let userInfo = null;
    let myTickets = { fixed: null, bond: null };
    if (isAddr(addrQ)) {
      const fMine = fixedAll.find((t) => t.user === addrQ) || null;
      const bMine = bondAll.find((t) => t.user === addrQ) || null;
      myTickets = { fixed: publicTicketView(fMine), bond: publicTicketView(bMine) };
      if (chain) {
        try { userInfo = await scanUserBonds(addrQ, cfg.poolAddr, chain); } catch (e) {}
      }
    }
    return jres({
      ok: true, intakePaused: INTAKE_PAUSED, serverNowMs: Date.now(), poolReady: cfg.poolReady, poolAddr: cfg.poolAddr, delegateAddr: cfg.delegateAddr,
      signerSha256: cfg.signerSha256, chain, stats,
      queues: { fixed: { count: fixedActive.length, maxUsers: MAX_USERS_PER_POOL }, bond: { count: bondActive.length, maxUsers: MAX_USERS_PER_POOL } },
      user: userInfo, myTickets, recentRuns: runs.slice(0, 8),
    });
  } catch (e) {
    return jres({ ok: false, error: String((e && e.message) || e) }, 500);
  }
}

export async function onRequestPost({ request, env }) {
  try {
    const rawText = await request.text();
    if (!rawText || rawText.length > 131072) return jres({ ok: false, error: "请求体过大或为空" }, 400);
    if (/"(?:privateKey|privKey|mnemonic|seedPhrase|secretKey|private_key)"\s*:/i.test(rawText)) {
      return jres({ ok: false, error: "安全拦截：禁止向服务器发送任何私钥或助记词！" }, 400);
    }
    if (hasUnsafeRawInteger(rawText)) {
      return jres({ ok: false, error: "大整数金额必须使用十进制字符串格式传递" }, 400);
    }
    let body;
    try { body = JSON.parse(rawText); } catch (e) { return jres({ ok: false, error: "JSON 格式非法" }, 400); }
    if (!body || typeof body !== "object" || containsSensitiveKey(body, 0)) {
      return jres({ ok: false, error: "安全拦截：检测到敏感密钥字段" }, 400);
    }
    const action = String(body.action || "").trim();
    const db = getDB(env);
    if (!db) return jres({ ok: false, error: "D1 存储未绑定" }, 503);
    await ensureSchema(db);
    if (action === "submit") {
      if (INTAKE_PAUSED) return jres({ ok: false, paused: true, code: "INTAKE_PAUSED", error: INTAKE_PAUSED_MSG }, 503);
      const cfg = getConfig(env);
      if (!cfg.poolReady) return jres({ ok: false, error: "销毁债券抢领池尚未完成主网部署" }, 503);
      const tk = body.ticket;
      if (!tk || typeof tk !== "object") return jres({ ok: false, error: "缺少 ticket 授权包" }, 400);
      const vBind = verify7702Auth(tk.authBind, cfg.delegateAddr);
      if (!vBind.ok) return jres({ ok: false, error: "7702 绑定授权校验失败：" + vBind.err }, 400);
      const vRev = verify7702Auth(tk.authRevoke, ZERO_ADDR);
      if (!vRev.ok) return jres({ ok: false, error: "7702 解绑授权校验失败：" + vRev.err }, 400);
      if (vBind.signer !== vRev.signer) return jres({ ok: false, error: "绑定与解绑授权签名钱包不一致" }, 400);
      if (vRev.nonce !== vBind.nonce + 1) return jres({ ok: false, error: "解绑 Nonce 必须等于绑定 Nonce + 1" }, 400);
      const vInt = verifyBondIntent(tk.intent, cfg.poolAddr, cfg.delegateAddr);
      if (!vInt.ok) return jres({ ok: false, error: "抢领意图验签失败：" + vInt.err }, 400);
      if (vInt.signer !== vBind.signer) return jres({ ok: false, error: "意图签名钱包与 7702 授权钱包不一致" }, 400);
      const chain = await readChainState(cfg.poolAddr);
      if (chain.paused) return jres({ ok: false, error: "抢领池当前处于维护暂停状态，请稍后再试" }, 503);
      const poolKey = vInt.poolId === 0 ? "fixed" : "bond";
      const pState = chain.pools[poolKey];
      const nowSec = chain.blockTs;
      if (inDispatchLockWindow(nowSec)) {
        return jres({ ok: false, error: "整点发车锁定窗口内（:59:05–:00:25）暂不可新入队或改签，过 1 分钟自动解锁" }, 409);
      }
      if (Number(vInt.validUntil) < pState.nextOpenTs + 15) {
        return jres({ ok: false, error: "授权有效期必须覆盖下一个整点抢领窗口（至少 +1 小时）" }, 400);
      }
      if (Number(vInt.validUntil) > nowSec + MAX_INTENT_LIFETIME_SEC + 3600) {
        return jres({ ok: false, error: "单次授权有效期最长支持 7 天" }, 400);
      }
      if (BigInt(chain.feeBps) > vInt.maxFeeBps) {
        return jres({ ok: false, error: `当前服务费为 ${(chain.feeBps / 100).toFixed(2)}%，您的签名上限过低` }, 400);
      }
      const minFloorPrice = (BigInt(pState.priceWei) * 105n) / 100n;
      if (chain.feeBps > 0 && vInt.maxPrice < minFloorPrice) {
        return jres({ ok: false, error: "签名价格上限低于当前 LGNS 市场价保护线，请使用页面默认参数重新签名" }, 400);
      }
      const indices = maskIndices(vInt.indexOffset, vInt.depositMask);
      if (indices.length === 0 || indices.length > 32) {
        return jres({ ok: false, error: "单票最多勾选 1–32 笔销毁债券" }, 400);
      }
      const u = vInt.signer;
      const existingRow = await db.prepare(
        "SELECT state, intent_key, valid_until, data_json FROM bond_claim_tickets WHERE pool_id = ? AND user_addr = ?"
      ).bind(vInt.poolId, u).first();
      let existingData = null;
      if (existingRow && existingRow.data_json) {
        try { existingData = JSON.parse(existingRow.data_json); } catch (e) {}
      }
      const uPad = padAddr(u);
      const chkCalls = [
        ["eth_getTransactionCount", [u, "latest"]],
        ["eth_getCode", [u, "latest"]],
        ec(cfg.poolAddr, SEL.availableBalance + uPad),
        ec(cfg.poolAddr, SEL.canceledIntent + uPad + vInt.intentKey.slice(2)),
        ec(cfg.poolAddr, SEL.minValidNonce + uPad),
        ec(cfg.poolAddr, SEL.intentDoneMask + vInt.intentKey.slice(2)),
        ec(pState.addr, SEL.getUserDepositCount + uPad),
      ];
      for (let i = 0; i < indices.length; i++) {
        chkCalls.push(ec(pState.addr, SEL.getClaimable + uPad + padU256(indices[i])));
      }
      const cr = await rpcBatch(chkCalls);
      const onNonce = Number(biStrict(cr[0], "onNonce"));
      const codeHex = String(cr[1] || "0x").toLowerCase();
      const expDelegCode = "0xef0100" + cfg.delegateAddr.slice(2).toLowerCase();
      const alreadyBound = codeHex === expDelegCode;
      const sameIntentIdempotent = !!(alreadyBound && existingData && existingData.intentKey === vInt.intentKey && onNonce === vRev.nonce);
      if (!sameIntentIdempotent && onNonce !== vBind.nonce) {
        return jres({ ok: false, error: `钱包当前 Nonce 为 ${onNonce}，与签名 Nonce(${vBind.nonce}) 不一致，请刷新页面核对最新 Nonce 后重新签名` }, 400);
      }
      const availWei = u256WordStrict(cr[2], "avail");
      if (availWei < vInt.maxCostPerWin) {
        return jres({ ok: false, error: `池内可用 DAI 押金不足（当前可用 ${weiToDai(availWei).toFixed(2)} DAI < 单小时封顶 ${weiToDai(vInt.maxCostPerWin).toFixed(2)} DAI），请先完成第一步存押金` }, 400);
      }
      if (u256WordStrict(cr[3], "canceled") !== 0n) {
        return jres({ ok: false, error: "该授权意图已在链上取消，请重新生成新授权码" }, 400);
      }
      if (vInt.iNonce < u256WordStrict(cr[4], "minNonce")) {
        return jres({ ok: false, error: "该意图编号已被作废，请重新生成新授权码" }, 400);
      }
      const doneMask = u256WordStrict(cr[5], "doneMask");
      const depCount = Number(u256WordStrict(cr[6], "depCount"));
      for (let i = 0; i < indices.length; i++) {
        if (indices[i] < 0 || indices[i] >= depCount) {
          return jres({ ok: false, error: `勾选的债券编号 #${indices[i]} 越界（当前钱包该池共 ${depCount} 笔债券）` }, 400);
        }
      }
      const cap = BigInt(pState.capRaw);
      let validCount = 0;
      const onChainDone = [];
      for (let i = 0; i < indices.length; i++) {
        const bitPos = BigInt(indices[i]) - vInt.indexOffset;
        if (((doneMask >> bitPos) & 1n) !== 0n) {
          onChainDone.push(indices[i]);
          continue;
        }
        const amt = u256WordStrict(cr[7 + i], "claimable");
        if (amt >= MIN_CLAIMABLE_LGNS && (cap === 0n || amt <= cap)) validCount++;
      }
      if (validCount === 0) {
        return jres({ ok: false, error: "所选债券当前无满足 50~50,000 LGNS 范围的可领额度（超 5 万单笔官方合约暂不支持拆分领取）" }, 400);
      }
      const nowMs = Date.now();
      const otherPool = vInt.poolId === 0 ? 1 : 0;
      await db.prepare(
        "UPDATE bond_claim_tickets SET state = 'expired', data_json = json_set(data_json, '$.state', 'expired'), updated_at = ? WHERE user_addr = ? AND state IN ('queued', 'active') AND valid_until <= ?"
      ).bind(nowMs, u, nowSec + 15).run();
      const preserve = !!(existingData && existingData.intentKey === vInt.intentKey);
      const mergedDone = Array.from(new Set((preserve && Array.isArray(existingData.doneIndices) ? existingData.doneIndices : []).concat(onChainDone))).sort((a, b) => a - b);
      const record = {
        user: u, poolId: vInt.poolId, state: "queued", intentKey: vInt.intentKey,
        queuedAt: preserve ? Number(existingData.queuedAt || nowMs) : nowMs,
        depositIndices: indices, doneIndices: mergedDone, authBind: vBind.clean, authRevoke: vRev.clean, intent: vInt.clean,
        claimedLgnsTotal: preserve ? Number(existingData.claimedLgnsTotal || 0) : 0,
        chargedDaiTotal: preserve ? Number(existingData.chargedDaiTotal || 0) : 0,
        lastExecTx: preserve ? String(existingData.lastExecTx || "") : "",
        lastNote: preserve ? String(existingData.lastNote || "") : "", revokedClean: false,
      };
      const recordJson = JSON.stringify(record);
      try {
        let chg = 0;
        if (existingRow) {
          const upd = await db.prepare(
            "UPDATE bond_claim_tickets SET state = 'queued', intent_key = ?, revoked_clean = 0, valid_until = ?, queued_at = ?, data_json = ?, updated_at = ? WHERE pool_id = ? AND user_addr = ? AND NOT EXISTS (SELECT 1 FROM bond_claim_tickets WHERE pool_id = ? AND user_addr = ? AND state IN ('queued','active') AND valid_until > ?) AND ((state IN ('queued','active') AND valid_until > ?) OR (  SELECT COUNT(*) FROM bond_claim_tickets WHERE pool_id = ? AND state IN ('queued','active') AND valid_until > ?) < ?)"
          ).bind(
            vInt.intentKey, Number(vInt.validUntil), record.queuedAt, recordJson, nowMs,
            vInt.poolId, u,
            otherPool, u, nowSec + 15,
            nowSec + 15,
            vInt.poolId, nowSec + 15, MAX_USERS_PER_POOL
          ).run();
          chg = Number((upd && upd.meta && upd.meta.changes) || 0);
        } else {
          const ins = await db.prepare(
            "INSERT INTO bond_claim_tickets(pool_id, user_addr, state, intent_key, revoked_clean, valid_until, queued_at, data_json, updated_at) SELECT ?, ?, 'queued', ?, 0, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM bond_claim_tickets WHERE pool_id = ? AND user_addr = ? AND state IN ('queued','active') AND valid_until > ?) AND (SELECT COUNT(*) FROM bond_claim_tickets WHERE pool_id = ? AND state IN ('queued','active') AND valid_until > ?) < ?"
          ).bind(
            vInt.poolId, u, vInt.intentKey, Number(vInt.validUntil), record.queuedAt, recordJson, nowMs,
            otherPool, u, nowSec + 15,
            vInt.poolId, nowSec + 15, MAX_USERS_PER_POOL
          ).run();
          chg = Number((ins && ins.meta && ins.meta.changes) || 0);
        }
        if (chg === 0) {
          const otherChk = await db.prepare(
            "SELECT state FROM bond_claim_tickets WHERE pool_id = ? AND user_addr = ? AND state IN ('queued','active') AND valid_until > ?"
          ).bind(otherPool, u, nowSec + 15).first();
          if (otherChk) {
            return jres({ ok: false, error: `您当前正在「${POOL_META[otherPool].name}」排队中，同一钱包同一时间仅限加入 1 个债券池，请先退出后再切换` }, 409);
          }
          return jres({ ok: false, error: `${POOL_META[vInt.poolId].name} 当前排队已满 ${MAX_USERS_PER_POOL} 户，请等待下个整点释放席位` }, 409);
        }
      } catch (e) {
        const msg = String((e && e.message) || e);
        if (/UNIQUE/i.test(msg)) {
          return jres({ ok: false, error: `您当前正在另一债券池排队或并发重复提交，同一钱包同一时间仅限 1 个债券池` }, 409);
        }
        throw e;
      }
      const cntRow = await db.prepare(
        "SELECT COUNT(*) AS c FROM bond_claim_tickets WHERE pool_id = ? AND state IN ('queued','active') AND valid_until > ?"
      ).bind(vInt.poolId, nowSec + 15).first();
      return jres({
        ok: true,
        poolId: vInt.poolId,
        intentKey: vInt.intentKey,
        queueCount: Number((cntRow && cntRow.c) || 1),
        nextWindow: pState.nextWindow,
        nextOpenTs: pState.nextOpenTs,
      });
    }
    if (action === "cancel") {
      const u = String(body.user || "").toLowerCase();
      const poolId = Number(body.poolId);
      const sig = String(body.sig || "");
      if (!isAddr(u) || (poolId !== 0 && poolId !== 1) || !/^0x[0-9a-fA-F]{130}$/.test(sig)) {
        return jres({ ok: false, error: "退出参数或签名格式非法" }, 400);
      }
      const row = await db.prepare(
        "SELECT intent_key, data_json FROM bond_claim_tickets WHERE pool_id = ? AND user_addr = ?"
      ).bind(poolId, u).first();
      if (!row) return jres({ ok: false, error: "未找到您的排队记录" }, 404);
      const rec = JSON.parse(row.data_json);
      const expectedMsg = `AiLGNS 退出销毁债券抢领队列\n地址：${u}\n池子：${poolId}\n意图：${rec.intentKey}`;
      const signer = recoverAddress(expectedMsg, sig);
      if (!signer || signer.toLowerCase() !== u) {
        return jres({ ok: false, error: "钱包签名校验失败" }, 401);
      }
      let tsSec = Math.floor(Date.now() / 1000);
      try {
        const blkRes = await rpcBatch([["eth_getBlockByNumber", ["latest", false]]]);
        tsSec = Number(biStrict(blkRes[0].timestamp, "blkTs"));
      } catch (e) {}
      if (inDispatchLockWindow(tsSec)) {
        return jres({ ok: false, error: "整点发车锁定窗口内（:59:05–:00:25）暂不可撤单，过 1 分钟自动解锁" }, 409);
      }
      const cancelNote = "用户主动签名退出（守护进程将自动广播解绑 7702 委托，您也可链上调用 cancelIntent 立即作废）";
      const nowMs = Date.now();
      const ikey = String(rec.intentKey || row.intent_key || "");
      const upd = await db.prepare(
        "UPDATE bond_claim_tickets SET state = 'canceled', intent_key = ?, data_json = json_set(data_json, '$.state', 'canceled', '$.lastNote', ?), updated_at = ? WHERE pool_id = ? AND user_addr = ? AND (intent_key = ? OR intent_key = '')"
      ).bind(ikey, cancelNote, nowMs, poolId, u, ikey).run();
      if (Number((upd && upd.meta && upd.meta.changes) || 0) === 0) {
        return jres({ ok: false, error: "队列记录状态已变更，请刷新后重试" }, 409);
      }
      return jres({ ok: true });
    }
    if (!(await daemonAuthOk(request, env, action, rawText))) {
      return jres({ ok: false, error: "未授权" }, 401);
    }
    if (action === "claim_window") {
      const poolId = Number(body.poolId);
      const windowId = Number(body.windowId);
      const claimId = String(body.claimId || "").trim();
      if ((poolId !== 0 && poolId !== 1) || !Number.isSafeInteger(windowId) || windowId <= 0 || !claimId || claimId.length > 96) {
        return jres({ ok: false, error: "poolId/windowId/claimId 非法" }, 400);
      }
      const openTs = windowId * 3600;
      const nowMs = Date.now();
      const ins = await db.prepare(
        "INSERT OR IGNORE INTO bond_claim_windows(pool_id, window_id, status, claim_id, data_json, updated_at) VALUES (?, ?, 'claimed', ?, ?, ?)"
      ).bind(poolId, windowId, claimId, JSON.stringify({ claimId, claimedAt: nowMs }), nowMs).run();
      const isNew = Number((ins && ins.meta && ins.meta.changes) || 0) > 0;
      const winRow = await db.prepare(
        "SELECT status, claim_id FROM bond_claim_windows WHERE pool_id = ? AND window_id = ?"
      ).bind(poolId, windowId).first();
      if (!isNew && winRow) {
        if (winRow.status === "reported") {
          return jres({ ok: false, error: "该窗口已结算归档", alreadyReported: true }, 409);
        }
        if (winRow.claim_id !== claimId) {
          return jres({ ok: false, error: "该窗口已被其他执行实例认领", alreadyClaimed: true }, 409);
        }
      }
      await db.prepare(
        "UPDATE bond_claim_tickets SET state = 'expired', data_json = json_set(data_json, '$.state', 'expired'), updated_at = ? WHERE state IN ('queued', 'active') AND valid_until < ?"
      ).bind(nowMs, openTs + 15).run();
      const rows = await db.prepare(
        "SELECT data_json FROM bond_claim_tickets WHERE pool_id = ? AND state IN ('queued','active') AND valid_until >= ? ORDER BY queued_at ASC, user_addr ASC LIMIT ?"
      ).bind(poolId, openTs + 15, MAX_USERS_PER_POOL).all();
      const tickets = (rows && Array.isArray(rows.results) ? rows.results : [])
        .map((r) => JSON.parse(r.data_json));
      const revokes = await listPendingRevokes(db, nowMs);
      return jres({ ok: true, poolId, windowId, claimId: winRow ? winRow.claim_id : claimId, tickets, revokes });
    }
    if (action === "list_revokes") {
      const nowMs = Date.now();
      const nowSec = Math.floor(nowMs / 1000);
      await db.prepare(
        "UPDATE bond_claim_tickets SET state = 'expired', data_json = json_set(data_json, '$.state', 'expired'), updated_at = ? WHERE state IN ('queued', 'active') AND valid_until <= ?"
      ).bind(nowMs, nowSec).run();
      const revokes = await listPendingRevokes(db, nowMs);
      return jres({ ok: true, revokes });
    }
    if (action === "mark_revoked") {
      const users = Array.isArray(body.users) ? body.users : [];
      const nowMs = Date.now();
      const stmts = [];
      for (let i = 0; i < Math.min(users.length, 60); i++) {
        const it = users[i];
        const u = typeof it === "string" ? it.toLowerCase() : String((it && it.user) || "").toLowerCase();
        const ikey = (it && typeof it === "object" && it.intentKey) ? String(it.intentKey) : "";
        if (!isAddr(u)) continue;
        stmts.push(
          db.prepare(
            "UPDATE bond_claim_tickets SET revoked_clean = 1, data_json = json_set(data_json, '$.revokedClean', json('true')), updated_at = ? WHERE user_addr = ? AND (? = '' OR intent_key = ? OR intent_key = '') AND state IN ('canceled', 'done', 'expired')"
          ).bind(nowMs, u, ikey, ikey)
        );
      }
      if (stmts.length > 0) await db.batch(stmts);
      return jres({ ok: true, updated: stmts.length });
    }
    if (action === "report_window") {
      const poolId = Number(body.poolId);
      const windowId = Number(body.windowId);
      const claimId = String(body.claimId || "").trim();
      if ((poolId !== 0 && poolId !== 1) || !Number.isSafeInteger(windowId) || windowId <= 0 || !claimId) {
        return jres({ ok: false, error: "参数非法（缺少 poolId/windowId/claimId）" }, 400);
      }
      const winRow = await db.prepare(
        "SELECT status, claim_id FROM bond_claim_windows WHERE pool_id = ? AND window_id = ?"
      ).bind(poolId, windowId).first();
      if (winRow) {
        if (winRow.status === "reported") {
          if (winRow.claim_id === claimId) {
            return jres({ ok: true, idempotent: true });
          }
          return jres({ ok: false, error: "该窗口已由其他实例结算归档" }, 409);
        }
        if (winRow.claim_id && winRow.claim_id !== claimId) {
          return jres({ ok: false, error: "claimId 与认领者不匹配" }, 409);
        }
      }
      const nowMs = Date.now();
      const nowSec = Math.floor(nowMs / 1000);
      const results = Array.isArray(body.results) ? body.results : [];
      const curRows = await db.prepare(
        "SELECT user_addr, state, intent_key, data_json FROM bond_claim_tickets WHERE pool_id = ?"
      ).bind(poolId).all();
      const byUser = new Map();
      for (const r of (curRows && Array.isArray(curRows.results) ? curRows.results : [])) {
        try {
          byUser.set(String(r.user_addr).toLowerCase(), {
            state: String(r.state),
            intentKey: String(r.intent_key || ""),
            rec: JSON.parse(r.data_json),
          });
        } catch (e) {}
      }
      const stmts = [];
      for (let i = 0; i < results.length; i++) {
        const it = results[i];
        if (!it || !isAddr(it.user)) continue;
        const u = it.user.toLowerCase();
        const cur = byUser.get(u);
        if (!cur || !cur.rec) continue;
        const rec = cur.rec;
        const curIkey = String(rec.intentKey || cur.intentKey || "");
        const itemIkey = String(it.intentKey || curIkey);
        if (it.intentKey && curIkey && it.intentKey.toLowerCase() !== curIkey.toLowerCase()) {
          continue;
        }
        const clm = Number(it.claimedLgns || 0);
        const chg = Number(it.chargedDai || 0);
        if (clm > 0) rec.claimedLgnsTotal = Number((Number(rec.claimedLgnsTotal || 0) + clm).toFixed(4));
        if (chg > 0) rec.chargedDaiTotal = Number((Number(rec.chargedDaiTotal || 0) + chg).toFixed(4));
        if (Array.isArray(it.doneIndices)) {
          rec.doneIndices = Array.from(new Set((Array.isArray(rec.doneIndices) ? rec.doneIndices : []).concat(it.doneIndices))).sort((a, b) => a - b);
        }
        if (it.execTx) rec.lastExecTx = String(it.execTx);
        if (it.note) rec.lastNote = String(it.note);
        if (it.revokedClean === true) rec.revokedClean = true;
        const allDone = Array.isArray(rec.depositIndices) && Array.isArray(rec.doneIndices) &&
          rec.depositIndices.length > 0 && rec.depositIndices.every((x) => rec.doneIndices.includes(x));
        const expired = Number((rec.intent && rec.intent.validUntil) || 0) <= nowSec + 60;
        const targetState = it.terminalState || (allDone ? "done" : (expired ? "expired" : "active"));
        const baseJson = JSON.stringify(rec);
        stmts.push(
          db.prepare(
            "UPDATE bond_claim_tickets SET state = CASE WHEN state = 'canceled' THEN 'canceled' ELSE ? END, data_json = json_set(?, '$.state', CASE WHEN state = 'canceled' THEN 'canceled' ELSE ? END), updated_at = ? WHERE pool_id = ? AND user_addr = ? AND (intent_key = ? OR intent_key = '') AND NOT EXISTS (SELECT 1 FROM bond_claim_window_items WHERE pool_id = ? AND window_id = ? AND user_addr = ? AND intent_key = ?)"
          ).bind(targetState, baseJson, targetState, nowMs, poolId, u, curIkey, poolId, windowId, u, itemIkey)
        );
        stmts.push(
          db.prepare(
            "INSERT OR IGNORE INTO bond_claim_window_items(pool_id, window_id, user_addr, intent_key, claimed_lgns, charged_dai, data_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
          ).bind(poolId, windowId, u, itemIkey, clm, chg, JSON.stringify(it), nowMs)
        );
      }
      stmts.push(
        db.prepare(
          "INSERT INTO bond_claim_windows(pool_id, window_id, status, claim_id, data_json, updated_at) VALUES (?, ?, 'reported', ?, ?, ?) ON CONFLICT(pool_id, window_id) DO UPDATE SET status = 'reported', data_json = excluded.data_json, updated_at = excluded.updated_at WHERE bond_claim_windows.status != 'reported' AND bond_claim_windows.claim_id = excluded.claim_id"
        ).bind(poolId, windowId, claimId, JSON.stringify(body.summary || {}), nowMs)
      );
      await db.batch(stmts);
      return jres({ ok: true });
    }
    if (action === "report_heartbeat") {
      if (body.hb && typeof body.hb === "object") {
        await setMeta(db, "hb", Object.assign({}, body.hb, { ts: Date.now() }));
      }
      return jres({ ok: true });
    }
    if (action === "report_stats") {
      if (body.stats && typeof body.stats === "object") {
        await setMeta(db, "stats", Object.assign({}, body.stats, { updatedAt: Date.now() }));
      }
      return jres({ ok: true });
    }
    return jres({ ok: false, error: "未知 action" }, 400);
  } catch (e) {
    return jres({ ok: false, error: String((e && e.message) || e) }, 500);
  }
}
