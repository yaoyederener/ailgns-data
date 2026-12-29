// CNH 二级分销引擎（D1 账本 · 官方 RPC 优先 · 零明文 PII · 原子提现与打款锁）
import { rpcFetch } from "./rpcfetch.js";
import { RPCS } from "./teamlib.js";
import { banned } from "./ban.js";
import { isStolen } from "./stolen.js";
import { getRefundBlockInfo } from "./flagged.js";
import { recoverAddress } from "./evmsig.js";
import { pushInbox } from "./inbox.js";
import { calcOrderPlatformFee, CNH_LEGACY_TEST_IDS } from "./cnh-rev.js";

export const NAMES_AILGNS = "0xbc408e9d7350967e7247c917a086cb4ece0ed988";
export const ANUBIS_DAI = "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14";
export const GENESIS_MAX = 10000;
export const L1_RATE_BPS = 3000;
export const L2_RATE_BPS = 2000;
export const MIN_WITHDRAW_MICRO = 20000000; // 20.00 DAI
export const MAX_WITHDRAW_MICRO = 1000000000000; // 1,000,000 DAI 单笔安全硬顶
export const REF_LAUNCH_MS = Date.parse("2026-12-22T20:00:00Z");

const T_REG = "0xa15b66031269f1c32be8db1e4353108dc76c84574a7c6697527e431ad921462a";
const T_XFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const DEAD64 = "0x000000000000000000000000000000000000000000000000000000000000dead";
const SEL_ID_OF = "0x5fd846f2";
const SEL_OWNER_OF = "0x6352211e";
const SEL_EXPIRES = "0xcb52c823";
const SEL_LABEL_OF = "0x36bf1f0c";
const SEL_NAME_OF = "0xf5c57382";
const SEL_BALANCE_OF = "0x70a08231";
const RE_ADDR = /^0x[0-9a-f]{40}$/;
const RE_TX = /^0x[0-9a-f]{64}$/;
const RE_ABI_WORD = /^0x[0-9a-fA-F]{64}$/;
const RE_TOKEN_ID = /^0x[0-9a-f]{64}$/;
const RE_HEX64 = /^[0-9a-f]{64}$/;
const NON_AGENT_OWNERS = new Set([
  "0x0000000000000000000000000000000000000000",
  "0x000000000000000000000000000000000000dead",
  "0x1d33577bcb069682968b080b235841daf58d7556", // .ailgns 市场 V2 托管合约
  "0xcb3670db84ec9e9dd8c9f341e461c29e4e789a7e", // .ailgns 市场 V1 托管合约
  "0x3ec3bc5683e3a3092264f543c98184832e015501", // 域名批量扫单路由 V2
  "0xdcf7429615615d02bf77d30ea6fa2e19cdd03a8e"  // 域名批量扫单路由 V1
]);
const NMLOGS_REG_KEY = "nmlogs:" + NAMES_AILGNS + ":" + T_REG.slice(2, 10);
const NMLOGS_XFER_KEY = "nmlogs:" + NAMES_AILGNS + ":" + T_XFER.slice(2, 10);

const low = (s) => String(s || "").trim().toLowerCase();
const isAddr = (s) => RE_ADDR.test(low(s));
const padCall = (a) => low(a).replace(/^0x/, "").padStart(64, "0");
const padTopic = (a) => "0x" + padCall(a);
const u256Hex = (n) => BigInt(n).toString(16).padStart(64, "0");

export function microToDai(micro) {
  const n = Number(micro || 0);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n) / 1e6;
}

export function fmtMicroDai2(micro) {
  return microToDai(micro).toFixed(2);
}

export function normalizeRefLabel(raw) {
  let s = String(raw || "").trim().toLowerCase();
  try { s = decodeURIComponent(s); } catch (e) {}
  s = s.trim().toLowerCase().replace(/^\.+|\.+$/g, "").replace(/\.ailgns$/i, "");
  if (!s) return "";
  const chars = Array.from(s).length;
  const hasCn = /[\u4e00-\u9fff]/.test(s);
  if (!/^[a-z0-9\u4e00-\u9fff-]+$/.test(s)) return "";
  if (chars < (hasCn ? 2 : 3) || chars > 32) return "";
  if (s[0] === "-" || s[s.length - 1] === "-") return "";
  if (banned(s)) return "";
  return s;
}

function encodeAbiStr(s) {
  const bytes = new TextEncoder().encode(String(s || ""));
  let hex = "";
  for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, "0");
  const padLen = Math.ceil(hex.length / 64) * 64 || 64;
  return u256Hex(0x20) + u256Hex(bytes.length) + hex.padEnd(padLen, "0");
}

function decodeAbiStr(hex) {
  try {
    if (typeof hex !== "string" || !/^0x[0-9a-fA-F]+$/.test(hex) || hex.length < 130) return "";
    const w = hex.slice(2);
    const off = parseInt(w.slice(0, 64), 16) * 2;
    if (!Number.isFinite(off) || off < 0 || off + 64 > w.length) return "";
    const len = parseInt(w.slice(off, off + 64), 16);
    if (!Number.isFinite(len) || len <= 0 || len > 180 || off + 64 + len * 2 > w.length) return "";
    const body = w.slice(off + 64, off + 64 + len * 2);
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = parseInt(body.slice(i * 2, i * 2 + 2), 16);
    return new TextDecoder().decode(bytes).trim();
  } catch (e) {
    return "";
  }
}

// 统一走 lib/teamlib.js RPCS（官方 Anubis 节点默认优先，自建 rpc.ailgns.dev 严格排最后兜底）
async function rpcBatchEthCall(calls) {
  if (!calls || !calls.length) return { ok: true, results: [] };
  const CHUNK = 48;
  const allOut = [];
  for (let start = 0; start < calls.length; start += CHUNK) {
    const slice = calls.slice(start, start + CHUNK);
    const payload = JSON.stringify(slice.map((c, idx) => ({
      jsonrpc: "2.0",
      id: idx,
      method: "eth_call",
      params: [{ to: c.to, data: c.data }, "latest"]
    })));
    let lastErr = "rpc batch failed";
    let chunkRes = null;
    for (let k = 0; k < RPCS.length * 2; k++) {
      try {
        const r = await rpcFetch(RPCS[k % RPCS.length], {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: payload
        });
        const j = await r.json();
        if (!Array.isArray(j)) { lastErr = "non-array rpc batch"; continue; }
        const byId = Object.create(null);
        for (const it of j) if (it && typeof it.id === "number") byId[it.id] = it;
        const out = [];
        let bad = false;
        for (let i = 0; i < slice.length; i++) {
          const it = byId[i];
          if (!it) { bad = true; break; }
          if (it.error) {
            const msg = String(it.error.message || it.error.data || "rpc error");
            if (it.error.code === 3 || /execution\s+reverted|EXPIRED_OR_NONE|ERC721NonexistentToken|invalid\s+token\s+ID/i.test(msg)) {
              out.push({ status: "revert", message: msg });
            } else {
              out.push({ status: "error", message: msg });
            }
          } else if (typeof it.result === "string" && it.result.startsWith("0x")) {
            out.push({ status: "ok", result: it.result });
          } else {
            out.push({ status: "error", message: "empty rpc result" });
          }
        }
        if (!bad) { chunkRes = out; break; }
        lastErr = "incomplete rpc batch";
      } catch (e) {
        lastErr = String((e && e.message) || e);
      }
    }
    if (!chunkRes) return { ok: false, error: lastErr, results: [] };
    for (const item of chunkRes) allOut.push(item);
  }
  return { ok: true, results: allOut };
}

async function rpcMethodSafe(method, params) {
  let lastErr = "rpc error";
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method, params });
  for (let k = 0; k < RPCS.length * 2; k++) {
    try {
      const r = await rpcFetch(RPCS[k % RPCS.length], {
        method: "POST",
        headers: { "content-type": "application/json" },
        body
      });
      const j = await r.json();
      if (j && !j.error && j.result !== undefined) return { ok: true, result: j.result };
      lastErr = String((j && j.error && j.error.message) || "rpc empty");
    } catch (e) {
      lastErr = String((e && e.message) || e);
    }
  }
  return { ok: false, error: lastErr };
}

// EIP-191 签名原文（绑定站点 ailgns.dev + 5 分钟有效期）
export function buildCnhRefBindSignText(wallet, refDomain, tsSec) {
  return (
    "AiLGNS 合规出金 · 绑定推荐上级（免费无 Gas）\n" +
    "站点: ailgns.dev\n" +
    "我的钱包: " + low(wallet) + "\n" +
    "绑定上级: " + low(refDomain) + "\n" +
    "时间戳: " + Math.floor(Number(tsSec) || 0)
  );
}

export function buildCnhRefWithdrawSignText(wallet, amountMicro, tsSec) {
  return (
    "AiLGNS 合规出金 · 代理佣金提现申请（免费无 Gas）\n" +
    "站点: ailgns.dev\n" +
    "收款钱包: " + low(wallet) + "\n" +
    "提现金额: " + fmtMicroDai2(amountMicro) + " DAI (Anubis)\n" +
    "时间戳: " + Math.floor(Number(tsSec) || 0)
  );
}

// D1 惰性建表（仅在成功完成后缓存布尔标记，杜绝 Workers 中断导致 Promise 永久挂起）
const schemaReadyDbs = new WeakSet();
export async function ensureCnhRefSchema(db) {
  if (!db) return false;
  if (schemaReadyDbs.has(db)) return true;
  await db.batch([
    db.prepare(
      "CREATE TABLE IF NOT EXISTS cnh_ref_bindings (" +
      "wallet TEXT PRIMARY KEY, " +
      "l1_wallet TEXT NOT NULL, " +
      "l1_domain TEXT NOT NULL, " +
      "l2_wallet TEXT NOT NULL DEFAULT '', " +
      "l2_domain TEXT NOT NULL DEFAULT '', " +
      "source TEXT NOT NULL DEFAULT 'link', " +
      "created_at INTEGER NOT NULL)"
    ),
    db.prepare("CREATE INDEX IF NOT EXISTS idx_cnh_ref_bind_l1 ON cnh_ref_bindings(l1_wallet, created_at)"),
    db.prepare("CREATE INDEX IF NOT EXISTS idx_cnh_ref_bind_l2 ON cnh_ref_bindings(l2_wallet, created_at)"),
    db.prepare(
      "CREATE TABLE IF NOT EXISTS cnh_ref_identities (" +
      "wallet TEXT NOT NULL, " +
      "kind TEXT NOT NULL, " +
      "fp TEXT NOT NULL, " +
      "verified_done INTEGER NOT NULL DEFAULT 0, " +
      "created_at INTEGER NOT NULL, " +
      "PRIMARY KEY (wallet, kind, fp))"
    ),
    db.prepare("CREATE INDEX IF NOT EXISTS idx_cnh_ref_id_fp ON cnh_ref_identities(kind, fp)"),
    db.prepare(
      "CREATE TABLE IF NOT EXISTS cnh_ref_pending_binds (" +
      "order_id TEXT PRIMARY KEY, " +
      "wallet TEXT NOT NULL, " +
      "ref_label TEXT NOT NULL, " +
      "created_at INTEGER NOT NULL)"
    ),
    db.prepare(
      "CREATE TABLE IF NOT EXISTS cnh_ref_ledger (" +
      "order_id TEXT NOT NULL, " +
      "level INTEGER NOT NULL, " +
      "buyer_wallet TEXT NOT NULL, " +
      "agent_wallet TEXT NOT NULL, " +
      "agent_domain TEXT NOT NULL DEFAULT '', " +
      "order_vol_usd REAL NOT NULL DEFAULT 0, " +
      "plat_fee_micro INTEGER NOT NULL DEFAULT 0, " +
      "rate_bps INTEGER NOT NULL DEFAULT 0, " +
      "comm_micro INTEGER NOT NULL DEFAULT 0, " +
      "status TEXT NOT NULL, " +
      "note TEXT NOT NULL DEFAULT '', " +
      "done_day TEXT NOT NULL DEFAULT '', " +
      "created_at INTEGER NOT NULL, " +
      "updated_at INTEGER NOT NULL, " +
      "PRIMARY KEY (order_id, level))"
    ),
    db.prepare("CREATE INDEX IF NOT EXISTS idx_cnh_ref_led_agent ON cnh_ref_ledger(agent_wallet, status, created_at)"),
    db.prepare("CREATE INDEX IF NOT EXISTS idx_cnh_ref_led_status ON cnh_ref_ledger(status, created_at)"),
    db.prepare(
      "CREATE TABLE IF NOT EXISTS cnh_ref_payouts (" +
      "id TEXT PRIMARY KEY, " +
      "agent_wallet TEXT NOT NULL, " +
      "agent_domain TEXT NOT NULL DEFAULT '', " +
      "amount_micro INTEGER NOT NULL, " +
      "status TEXT NOT NULL, " +
      "tx_hash TEXT NOT NULL DEFAULT '', " +
      "admin_note TEXT NOT NULL DEFAULT '', " +
      "sig_ts INTEGER NOT NULL DEFAULT 0, " +
      "pay_block INTEGER NOT NULL DEFAULT 0, " +
      "created_at INTEGER NOT NULL, " +
      "updated_at INTEGER NOT NULL, " +
      "paid_at INTEGER NOT NULL DEFAULT 0)"
    ),
    db.prepare("CREATE UNIQUE INDEX IF NOT EXISTS idx_cnh_ref_payout_one_pending ON cnh_ref_payouts(agent_wallet) WHERE status = 'pending'"),
    db.prepare("CREATE UNIQUE INDEX IF NOT EXISTS idx_cnh_ref_payout_one_inflight ON cnh_ref_payouts(agent_wallet) WHERE status IN ('pending', 'paying')"),
    db.prepare("CREATE UNIQUE INDEX IF NOT EXISTS idx_cnh_ref_payout_tx_uniq ON cnh_ref_payouts(tx_hash) WHERE tx_hash != ''"),
    db.prepare("CREATE INDEX IF NOT EXISTS idx_cnh_ref_payout_st ON cnh_ref_payouts(status, created_at)"),
    db.prepare(
      "CREATE TABLE IF NOT EXISTS cnh_ref_agent_flags (" +
      "wallet TEXT PRIMARY KEY, " +
      "frozen INTEGER NOT NULL DEFAULT 0, " +
      "verified INTEGER NOT NULL DEFAULT 0, " +
      "reason TEXT NOT NULL DEFAULT '', " +
      "updated_at INTEGER NOT NULL DEFAULT 0)"
    )
  ]);
  try { await db.prepare("ALTER TABLE cnh_ref_agent_flags ADD COLUMN verified INTEGER NOT NULL DEFAULT 0").run(); } catch (e) {}
  try { await db.prepare("ALTER TABLE cnh_ref_identities ADD COLUMN verified_done INTEGER NOT NULL DEFAULT 0").run(); } catch (e) {}
  try { await db.prepare("ALTER TABLE cnh_ref_payouts ADD COLUMN pay_block INTEGER NOT NULL DEFAULT 0").run(); } catch (e) {}
  schemaReadyDbs.add(db);
  return true;
}

export async function enqueuePendingRefBind(db, orderId, wallet, refLabel, createdAt) {
  if (!db || !orderId || !refLabel) return false;
  const oid = String(orderId).trim().toUpperCase();
  const w = low(wallet);
  const lbl = normalizeRefLabel(refLabel);
  if (!oid || !isAddr(w) || !lbl) return false;
  await ensureCnhRefSchema(db);
  await db.prepare(
    "INSERT OR REPLACE INTO cnh_ref_pending_binds (order_id, wallet, ref_label, created_at) VALUES (?, ?, ?, ?)"
  ).bind(oid, w, lbl, Number(createdAt || Date.now())).run();
  return true;
}

async function clearPendingRefBind(db, orderId, wallet) {
  if (!db) return;
  try {
    if (wallet && isAddr(wallet)) {
      await db.prepare("DELETE FROM cnh_ref_pending_binds WHERE wallet = ?").bind(low(wallet)).run();
    } else if (orderId) {
      await db.prepare("DELETE FROM cnh_ref_pending_binds WHERE order_id = ?").bind(String(orderId).trim().toUpperCase()).run();
    }
  } catch (e) {}
}

export async function loadBlacklistStrict(kv, strict) {
  if (!kv) {
    if (strict) throw new Error("TEAM_KV 未配置");
    return {};
  }
  try {
    const m = await kv.get("lpmatch:blacklist", "json");
    if (m === null) return {};
    if (typeof m !== "object" || Array.isArray(m)) {
      if (strict) throw new Error("黑名单结构异常");
      return {};
    }
    return m;
  } catch (e) {
    if (strict) throw e;
    return {};
  }
}

// 创世 .ailgns 域名权威索引（前 10,000 枚付费注册，且永久剔除曾烧进 0x...dead 黑洞的域名；与 /api/name-genesis 严格同源，fail-closed）
let _genMem = null;
function getGenesisNo(genMap, idHex) {
  if (!genMap || typeof idHex !== "string") return 0;
  const k = idHex.toLowerCase();
  if (!RE_HEX64.test(k)) return 0;
  const v = Object.prototype.hasOwnProperty.call(genMap, k) ? Number(genMap[k]) : 0;
  return Number.isInteger(v) && v >= 1 && v <= GENESIS_MAX ? v : 0;
}

export async function loadGenesisMapStrict(kv, preloaded) {
  if (preloaded && typeof preloaded === "object") return preloaded;
  if (!kv) throw new Error("TEAM_KV 未配置");
  const now = Date.now();
  if (_genMem && _genMem.map && now - _genMem.at < 60000) return _genMem.map;

  // 快路径：校验 KV nm:gen 完整闭环（g ∪ x 必须为严格整数编号 1..10,000、无重号、无交集且完整覆盖；任何一条损坏即整包废弃并回源重建）
  try {
    const cur = await kv.get("nm:gen", "json");
    if (
      cur && cur.g && typeof cur.g === "object" && !Array.isArray(cur.g) &&
      cur.x && typeof cur.x === "object" && !Array.isArray(cur.x) &&
      typeof cur.n === "number" && Number.isInteger(cur.n) && cur.n === GENESIS_MAX
    ) {
      const clean = Object.create(null);
      const seenNos = new Set();
      let intact = true;
      for (const rawK of Object.keys(cur.g)) {
        const k = String(rawK || "").toLowerCase();
        const v = cur.g[rawK];
        if (!RE_HEX64.test(k) || typeof v !== "number" || !Number.isInteger(v) || v < 1 || v > GENESIS_MAX || seenNos.has(v) || Object.prototype.hasOwnProperty.call(clean, k)) {
          intact = false;
          break;
        }
        seenNos.add(v);
        clean[k] = v;
      }
      if (intact) {
        const seenDead = new Set();
        for (const rawK of Object.keys(cur.x)) {
          const k = String(rawK || "").toLowerCase();
          const v = cur.x[rawK];
          if (!RE_HEX64.test(k) || typeof v !== "number" || !Number.isInteger(v) || v < 1 || v > GENESIS_MAX || seenNos.has(v) || seenDead.has(k) || Object.prototype.hasOwnProperty.call(clean, k)) {
            intact = false;
            break;
          }
          seenNos.add(v);
          seenDead.add(k);
        }
      }
      if (intact && seenNos.size === GENESIS_MAX) {
        _genMem = { map: clean, at: now };
        return clean;
      }
    }
  } catch (e) {}

  // 回源全量注册日志 + 销毁转账日志确定性重建（二者缺一、转账高度落后于最后创世块、或任何记录格式异常即 fail-closed 抛错）
  const [reg, xf] = await Promise.all([
    kv.get(NMLOGS_REG_KEY, "json"),
    kv.get(NMLOGS_XFER_KEY, "json")
  ]);
  if (!reg || !Array.isArray(reg.l) || reg.l.length < GENESIS_MAX || !xf || !Array.isArray(xf.l) || xf.l.length < GENESIS_MAX) {
    throw new Error("创世域名索引不可用");
  }
  const clean = Object.create(null);
  let seq = 0;
  let lastBlk = -1;
  for (const row of reg.l) {
    const blk = Array.isArray(row) ? row[0] : null;
    const tp = Array.isArray(row) && Array.isArray(row[1]) ? row[1] : null;
    const rawId = tp && typeof tp[1] === "string" ? low(tp[1]) : "";
    const dat = Array.isArray(row) && typeof row[2] === "string" ? row[2] : "";
    if (typeof blk !== "number" || !Number.isInteger(blk) || blk < lastBlk || !tp || tp.length < 2 || typeof tp[0] !== "string" || low(tp[0]) !== T_REG || !RE_TOKEN_ID.test(rawId) || !/^0x[0-9a-fA-F]{128,}$/.test(dat)) {
      throw new Error("创世域名注册日志结构异常");
    }
    lastBlk = blk;
    const idHex = rawId.slice(2);
    if (Object.prototype.hasOwnProperty.call(clean, idHex)) continue;
    let paid = 0n;
    try { paid = BigInt("0x" + dat.slice(66, 130)); } catch (e) { throw new Error("创世域名注册日志金额解析异常"); }
    if (paid > 0n) {
      seq++;
      clean[idHex] = seq;
      if (seq >= GENESIS_MAX) break;
    }
  }
  if (seq !== GENESIS_MAX) throw new Error("创世域名注册日志未完整");
  if (typeof xf.to !== "number" || !Number.isSafeInteger(xf.to) || xf.to < lastBlk) {
    throw new Error("创世域名销毁日志同步高度落后或缺失");
  }
  for (const row of xf.l) {
    const tp = Array.isArray(row) && Array.isArray(row[1]) ? row[1] : null;
    if (!tp || tp.length < 4 || typeof tp[0] !== "string" || low(tp[0]) !== T_XFER || typeof tp[1] !== "string" || typeof tp[2] !== "string" || typeof tp[3] !== "string") {
      throw new Error("创世域名销毁日志结构异常");
    }
    const toTopic = low(tp[2]);
    const tidTopic = low(tp[3]);
    if (!RE_TOKEN_ID.test(low(tp[1])) || !RE_TOKEN_ID.test(toTopic) || !RE_TOKEN_ID.test(tidTopic)) {
      throw new Error("创世域名销毁日志字段格式异常");
    }
    if (toTopic === DEAD64) {
      delete clean[tidTopic.slice(2)];
    }
  }
  _genMem = { map: clean, at: now };
  return clean;
}

// 盐值 HMAC-SHA256 指纹（零明文 PII 落表）
function getIdentityPepper(env) {
  return String((env && (env.CNH_REF_PEPPER || env.BACKUP_KEY || env.FEEDBACK_KEY)) || "");
}

async function hmacFp(pepper, kind, rawVal) {
  const val = String(rawVal || "").trim();
  if (!pepper || !val) return "";
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode("ailgns-cnh-ref-fp-v1:" + pepper),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(kind + ":" + val));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function extractIdentityFingerprints(env, recipient) {
  const pepper = getIdentityPepper(env);
  if (!pepper || !recipient || typeof recipient !== "object") return [];
  const items = [];
  const idCard = String(recipient.idCard || "").trim().toUpperCase();
  const cardNo = String(recipient.cardNo || "").replace(/[\s-]/g, "");
  let mobile = String(recipient.mobile || "").replace(/\D/g, "");
  mobile = mobile.replace(/^(?:00)?86(1\d{10})$/, "$1");
  const name = String(recipient.name || "").trim();
  if (idCard.length >= 15) items.push(["idcard", idCard]);
  if (cardNo.length >= 12) items.push(["card", cardNo]);
  if (mobile.length >= 10) items.push(["mobile", mobile]);
  if (name.length >= 2) items.push(["name", name]);
  const out = [];
  for (const [kind, val] of items) {
    const fp = await hmacFp(pepper, kind, val);
    if (fp) out.push({ kind, fp });
  }
  return out;
}

export async function recordCnhIdentityFingerprints(db, env, wallet, recipient, nowMs, verifiedDone) {
  const w = low(wallet);
  if (!db || !isAddr(w) || !recipient) return false;
  await ensureCnhRefSchema(db);
  const fps = await extractIdentityFingerprints(env, recipient);
  if (!fps.length) return false;
  const ts = Number(nowMs || Date.now());
  const vd = verifiedDone ? 1 : 0;
  await db.batch(fps.map((x) =>
    db.prepare(
      "INSERT INTO cnh_ref_identities (wallet, kind, fp, verified_done, created_at) VALUES (?, ?, ?, ?, ?) " +
      "ON CONFLICT(wallet, kind, fp) DO UPDATE SET verified_done = MAX(cnh_ref_identities.verified_done, excluded.verified_done)"
    ).bind(w, x.kind, x.fp, vd, ts)
  ));
  if (vd === 1) {
    try { await clawbackRetroSelfRef(db, w); } catch (e) {}
  }
  return true;
}

// 1) 按域名解析推广人（实时链上核验：idOf → !isStolen → ownerOf & expires & labelOf → 创世域名 1..10000 → !blacklisted）
export async function resolveAilgnsRef(rawRef, kv, db, opts) {
  const label = normalizeRefLabel(rawRef);
  if (!label) return { ok: false, status: 400, code: "bad_label", error: "无效的 .ailgns 推广域名格式" };

  let genMap = null;
  try { genMap = await loadGenesisMapStrict(kv, opts && opts._genMap); } catch (e) {
    return { ok: false, status: 503, code: "genesis_err", error: "创世域名索引读取繁忙，请稍后重试" };
  }

  const idCall = await rpcBatchEthCall([{ to: NAMES_AILGNS, data: SEL_ID_OF + encodeAbiStr(label) }]);
  if (!idCall.ok || !idCall.results.length) {
    return { ok: false, status: 503, code: "rpc_err", error: "链上域名节点繁忙，请稍后重试" };
  }
  const idRes = idCall.results[0];
  if (idRes.status === "revert") return { ok: false, status: 404, code: "not_found", error: "该 .ailgns 域名尚未注册或已失效" };
  if (idRes.status !== "ok" || !RE_ABI_WORD.test(idRes.result)) {
    return { ok: false, status: 503, code: "rpc_err", error: "链上域名解析繁忙，请稍后重试" };
  }
  const tokenId = low(idRes.result);
  if (!RE_TOKEN_ID.test(tokenId) || BigInt(tokenId) === 0n) {
    return { ok: false, status: 404, code: "not_found", error: "该 .ailgns 域名尚未注册" };
  }
  const idHex = tokenId.slice(2);
  if (isStolen(idHex)) {
    return { ok: false, status: 403, code: "stolen", error: "该域名处于被盗拦截名单，不可用于推广分销" };
  }

  const det = await rpcBatchEthCall([
    { to: NAMES_AILGNS, data: SEL_OWNER_OF + idHex },
    { to: NAMES_AILGNS, data: SEL_EXPIRES + idHex },
    { to: NAMES_AILGNS, data: SEL_LABEL_OF + idHex }
  ]);
  if (!det.ok || det.results.length < 3) {
    return { ok: false, status: 503, code: "rpc_err", error: "链上域名核验繁忙，请稍后重试" };
  }
  const [owRes, expRes, lbRes] = det.results;
  if (owRes.status === "revert" || expRes.status === "revert") {
    return { ok: false, status: 404, code: "not_found", error: "该 .ailgns 域名未注册或已销毁" };
  }
  if (owRes.status !== "ok" || expRes.status !== "ok" || !RE_ABI_WORD.test(owRes.result) || !RE_ABI_WORD.test(expRes.result)) {
    return { ok: false, status: 503, code: "rpc_err", error: "链上域名持有人校验繁忙，请稍后重试" };
  }

  const owner = "0x" + low(owRes.result.slice(-40));
  if (!isAddr(owner) || NON_AGENT_OWNERS.has(owner)) {
    return { ok: false, status: 404, code: "inactive_owner", error: "该域名当前未在个人钱包持有（可能已挂单或销毁）" };
  }
  let expSec = 0n;
  try { expSec = BigInt(expRes.result); } catch (e) { return { ok: false, status: 503, code: "rpc_err", error: "域名到期时间读取异常" }; }
  if (expSec <= BigInt(Math.floor(Date.now() / 1000))) {
    return { ok: false, status: 404, code: "expired", error: "该 .ailgns 域名已过期，暂不可作为有效推广链接" };
  }
  if (lbRes.status === "error") {
    return { ok: false, status: 503, code: "rpc_err", error: "链上域名标签校验繁忙，请稍后重试" };
  }
  if (lbRes.status === "ok") {
    const onChainLabel = decodeAbiStr(lbRes.result).toLowerCase();
    if (onChainLabel && onChainLabel !== label) {
      return { ok: false, status: 400, code: "label_mismatch", error: "链上域名标签不匹配" };
    }
  }

  // 创世域名硬门槛：仅限前 10,000 号未销毁创世 .ailgns 域名
  const genesisNo = getGenesisNo(genMap, idHex);
  if (!genesisNo) {
    return { ok: false, status: 403, code: "not_genesis", error: "该域名不是创世 .ailgns 域名，合规出金代理分销仅限创世域名（前 10,000 号）" };
  }

  let bl = {};
  try { bl = await loadBlacklistStrict(kv, !!(opts && opts.strictRisk)); } catch (e) {
    return { ok: false, status: 503, code: "risk_err", error: "风控黑名单读取异常，请稍后重试" };
  }
  if (getRefundBlockInfo(owner, bl)) {
    return { ok: false, status: 403, code: "blacklisted", error: "该推广人地址已列入安全风控黑名单，禁止绑定" };
  }
  if (db) {
    try {
      await ensureCnhRefSchema(db);
      const flg = await db.prepare("SELECT frozen, reason FROM cnh_ref_agent_flags WHERE wallet = ?").bind(owner).first();
      if (flg && Number(flg.frozen) === 1) {
        return { ok: false, status: 403, code: "frozen", error: "该推广代理资格已被风控暂停" };
      }
    } catch (e) {
      if (opts && opts.strictRisk) return { ok: false, status: 503, code: "db_err", error: "代理状态核验繁忙，请稍后重试" };
    }
  }

  return {
    ok: true,
    label,
    domain: label + ".ailgns",
    tokenId,
    wallet: owner,
    expires: Number(expSec),
    genesisNo
  };
}

async function collectKvDomainTokenIds(kv, wallet, genMap, skipSet) {
  const me = low(wallet);
  const extraGen = [];
  const extraReg = [];
  if (!kv) return { extraGen, extraReg, ok: false };
  try {
    const xf = await kv.get(NMLOGS_XFER_KEY, "json");
    if (xf && Array.isArray(xf.l)) {
      const ownerById = Object.create(null);
      for (const row of xf.l) {
        const tp = Array.isArray(row) && Array.isArray(row[1]) ? row[1] : null;
        if (tp && tp[2] && tp[3]) ownerById[low(tp[3])] = "0x" + low(tp[2]).slice(-40);
      }
      for (const tid of Object.keys(ownerById)) {
        if (ownerById[tid] !== me || !RE_TOKEN_ID.test(tid) || (skipSet && skipSet.has(tid))) continue;
        if (skipSet) skipSet.add(tid);
        if (getGenesisNo(genMap, tid.slice(2)) > 0) extraGen.push(tid);
        else extraReg.push(tid);
      }
      return { extraGen: extraGen.reverse(), extraReg: extraReg.reverse(), ok: true };
    }
  } catch (e) {}
  return { extraGen, extraReg, ok: false };
}

// 辅助枚举某钱包名下 .ailgns tokenId（按创世优先分组，不设硬截断，再回官方 RPC ownerOf 交叉核对 balanceOf 覆盖率）
async function collectCandidateDomainTokenIds(kv, wallet, genMap) {
  const me = low(wallet);
  const allGen = [];
  const allReg = [];
  const seen = new Set();
  const addId = (tid) => {
    const t = low(tid);
    if (!RE_TOKEN_ID.test(t) || seen.has(t)) return;
    seen.add(t);
    if (getGenesisNo(genMap, t.slice(2)) > 0) allGen.push(t);
    else allReg.push(t);
  };

  let bsOk = false;
  let bsTruncated = false;
  try {
    const qs = new URLSearchParams({
      module: "account",
      action: "tokennfttx",
      contractaddress: NAMES_AILGNS,
      address: me,
      sort: "asc"
    });
    const r = await fetch("https://browser.anubispace.org/api?" + qs.toString(), {
      headers: { accept: "application/json", "user-agent": "AiLGNS-CNH-Ref/1.0" },
      signal: AbortSignal.timeout(4500)
    });
    if (r.ok) {
      const j = await r.json();
      if (Array.isArray(j && j.result)) {
        bsOk = true;
        if (j.result.length >= 9999) bsTruncated = true;
        const held = new Set();
        for (const row of j.result) {
          if (!row || low(row.contractAddress) !== NAMES_AILGNS) continue;
          const rawId = String(row.tokenID || "").trim();
          if (!/^\d+$/.test(rawId)) continue;
          let bn;
          try { bn = BigInt(rawId); } catch (e) { continue; }
          if (bn < 0n || bn >= (1n << 256n)) continue;
          const tid = "0x" + bn.toString(16).padStart(64, "0");
          if (low(row.to) === me) held.add(tid);
          else if (low(row.from) === me) held.delete(tid);
        }
        for (const tid of held) addId(tid);
      }
    }
  } catch (e) {}

  let kvMerged = false;
  // 若 Blockscout 不可用、返回超限或未发现创世候选，先叠加本地 KV 转账日志并集
  if ((!bsOk || bsTruncated || !allGen.length) && kv) {
    const kvRes = await collectKvDomainTokenIds(kv, me, genMap, seen);
    if (kvRes.ok) kvMerged = true;
    for (const t of kvRes.extraGen) allGen.push(t);
    for (const t of kvRes.extraReg) allReg.push(t);
  }

  // 最新获取优先（逆序），不提前硬截断，确保大持仓钱包也能分批完整核验、不死锁结算
  const genIds = allGen.slice().reverse();
  const regIds = allReg.slice().reverse();
  return { genIds, regIds, seen, bsOk, bsTruncated, kvMerged };
}

// 2) 核验某钱包是否具备创世域名代理资格（优先直连官方 RPC 核验 preferredDomain 与主域名，瞬态故障严格返回 503 fail-closed）
export async function verifyWalletAilgnsAgent(kv, wallet, opts) {
  const me = low(wallet);
  const o = opts || {};
  if (!isAddr(me)) return { ok: false, status: 400, error: "钱包地址无效", qualified: false };

  let bl = {};
  try { bl = await loadBlacklistStrict(kv, !!o.strictRisk); } catch (e) {
    return { ok: false, status: 503, error: "风控黑名单读取异常", qualified: false };
  }
  if (getRefundBlockInfo(me, bl)) {
    return { ok: true, qualified: false, reason: "blacklisted", error: "该钱包已列入安全风控黑名单，不可参与分销推广" };
  }
  const db = o.db || null;
  if (db) {
    try {
      await ensureCnhRefSchema(db);
      const flg = await db.prepare("SELECT frozen, reason FROM cnh_ref_agent_flags WHERE wallet = ?").bind(me).first();
      if (flg && Number(flg.frozen) === 1) {
        return { ok: true, qualified: false, reason: "frozen", error: "该代理分销资格已被风控暂停" };
      }
    } catch (e) {
      if (o.strictRisk) return { ok: false, status: 503, error: "代理状态核验繁忙，请稍后重试", qualified: false };
    }
  }

  let genMap = null;
  try { genMap = await loadGenesisMapStrict(kv, o._genMap); } catch (e) {
    return { ok: false, status: 503, error: "创世域名索引读取繁忙，请稍后重试", qualified: false };
  }

  // 快速确定性路径 0：若调用方已知绑定域名（l1_domain / l2_domain），直接官方 RPC + 创世索引校验
  let transientErr = false;
  const prefLabel = normalizeRefLabel(o.preferredDomain || "");
  if (prefLabel) {
    const pr = await resolveAilgnsRef(prefLabel, kv, db, { strictRisk: !!o.strictRisk, _genMap: genMap });
    if (pr.ok && pr.wallet === me) {
      return { ok: true, qualified: true, isPrimary: false, label: pr.label, domain: pr.domain, tokenId: pr.tokenId, expires: pr.expires, genesisNo: pr.genesisNo, domains: [pr.domain] };
    }
    if (!pr.ok && pr.status === 503) transientErr = true;
  }

  // 快速路径 1：单次批量官方 RPC 查 nameOf(me) + balanceOf(me)
  const fast = await rpcBatchEthCall([
    { to: NAMES_AILGNS, data: SEL_NAME_OF + padCall(me) },
    { to: NAMES_AILGNS, data: SEL_BALANCE_OF + padCall(me) }
  ]);
  if (!fast.ok || fast.results.length < 2) {
    return { ok: false, status: 503, error: "链上域名资格核验繁忙，请稍后重试", qualified: false };
  }
  const [nmRes, balRes] = fast.results;
  if (balRes.status !== "ok" || !RE_ABI_WORD.test(balRes.result)) {
    return { ok: false, status: 503, error: "链上域名余额读取异常，请稍后重试", qualified: false };
  }
  let bal = 0n;
  try { bal = BigInt(balRes.result); } catch (e) { bal = 0n; }
  if (bal === 0n) {
    return { ok: true, qualified: false, reason: "no_domain", hasRegularDomain: false, domain: "", label: "", domains: [] };
  }

  if (nmRes.status === "ok") {
    const priLabel = normalizeRefLabel(decodeAbiStr(nmRes.result));
    if (priLabel && priLabel !== prefLabel) {
      const r = await resolveAilgnsRef(priLabel, kv, db, { strictRisk: !!o.strictRisk, _genMap: genMap });
      if (r.ok && r.wallet === me) {
        return { ok: true, qualified: true, isPrimary: true, label: r.label, domain: r.domain, tokenId: r.tokenId, expires: r.expires, genesisNo: r.genesisNo, domains: [r.domain] };
      }
      if (!r.ok && r.status === 503) transientErr = true;
    }
  } else if (nmRes.status === "error") {
    transientErr = true;
  }

  // 兜底路径：持有域名（bal>0）但主域名未设或主域名为普通域名 → 两阶段无截断分批官方 RPC 核验：
  //   阶段 1：仅核验全部创世候选（每批 48 枚），命中任意有效创世域名即立刻放行，零普通域名 RPC 消耗；
  //   阶段 2：仅当无有效创世域名时，分批核验全部普通域名 ownerOf（每批 96 枚）直至严格覆盖 balanceOf(me)；覆盖不足时再按需并入 KV 日志补核一次
  const enumRes = await collectCandidateDomainTokenIds(kv, me, genMap);
  if (!enumRes.genIds.length && !enumRes.regIds.length) {
    return { ok: false, status: 503, error: "链上创世域名持仓枚举繁忙，请稍后重试", qualified: false };
  }

  const nowSec = BigInt(Math.floor(Date.now() / 1000));
  const validList = [];
  let hadItemError = false;
  let verifiedOwnedCount = 0n;
  let genesisOwnedCount = 0n;
  let stolenGenesisCount = 0n;

  const checkGenBatch = async (list) => {
    const GEN_STEP = 48;
    for (let start = 0; start < list.length; start += GEN_STEP) {
      const slice = list.slice(start, start + GEN_STEP);
      const gCalls = [];
      for (const tid of slice) {
        const idHex = tid.slice(2);
        gCalls.push({ to: NAMES_AILGNS, data: SEL_OWNER_OF + idHex });
        gCalls.push({ to: NAMES_AILGNS, data: SEL_EXPIRES + idHex });
        gCalls.push({ to: NAMES_AILGNS, data: SEL_LABEL_OF + idHex });
      }
      const det = await rpcBatchEthCall(gCalls);
      if (!det.ok || det.results.length < gCalls.length) return false;
      for (let i = 0; i < slice.length; i++) {
        const ow = det.results[i * 3];
        const ex = det.results[i * 3 + 1];
        const lb = det.results[i * 3 + 2];
        if (ow.status === "error") { hadItemError = true; continue; }
        if (ow.status !== "ok" || !RE_ABI_WORD.test(ow.result)) {
          if (ow.status !== "revert") hadItemError = true;
          continue;
        }
        if ("0x" + low(ow.result.slice(-40)) !== me) continue;
        verifiedOwnedCount += 1n;
        genesisOwnedCount += 1n;
        const idHex = slice[i].slice(2);
        if (isStolen(idHex)) { stolenGenesisCount += 1n; continue; }
        if (ex.status === "error" || lb.status === "error") { hadItemError = true; continue; }
        if (ex.status !== "ok" || !RE_ABI_WORD.test(ex.result)) { hadItemError = true; continue; }
        let expSec = 0n;
        try { expSec = BigInt(ex.result); } catch (e) { hadItemError = true; continue; }
        if (expSec <= nowSec) continue;
        if (lb.status !== "ok") { hadItemError = true; continue; }
        const rawLbl = decodeAbiStr(lb.result);
        if (!rawLbl) { hadItemError = true; continue; }
        const label = normalizeRefLabel(rawLbl);
        if (!label) continue;
        const genesisNo = getGenesisNo(genMap, idHex);
        if (!genesisNo) continue;
        validList.push({ label, domain: label + ".ailgns", tokenId: slice[i], expires: Number(expSec), genesisNo });
      }
      if (validList.length) break;
    }
    return true;
  };

  const checkRegBatch = async (list) => {
    const REG_STEP = 96;
    for (let start = 0; start < list.length && verifiedOwnedCount <= bal; start += REG_STEP) {
      const slice = list.slice(start, start + REG_STEP);
      const rCalls = slice.map((tid) => ({ to: NAMES_AILGNS, data: SEL_OWNER_OF + tid.slice(2) }));
      const det = await rpcBatchEthCall(rCalls);
      if (!det.ok || det.results.length < rCalls.length) return false;
      for (let i = 0; i < slice.length; i++) {
        const ow = det.results[i];
        if (ow.status === "error") { hadItemError = true; continue; }
        if (ow.status !== "ok" || !RE_ABI_WORD.test(ow.result)) {
          if (ow.status !== "revert") hadItemError = true;
          continue;
        }
        if ("0x" + low(ow.result.slice(-40)) === me) verifiedOwnedCount += 1n;
      }
    }
    return true;
  };

  const pickValid = () => {
    validList.sort((a, b) => a.genesisNo - b.genesisNo);
    const pick = validList[0];
    return {
      ok: true,
      qualified: true,
      isPrimary: false,
      label: pick.label,
      domain: pick.domain,
      tokenId: pick.tokenId,
      expires: pick.expires,
      genesisNo: pick.genesisNo,
      domains: validList.map((x) => x.domain)
    };
  };

  if (!(await checkGenBatch(enumRes.genIds))) {
    return { ok: false, status: 503, error: "链上创世域名持仓校验繁忙，请稍后重试", qualified: false };
  }
  if (validList.length) return pickValid();

  if (!(await checkRegBatch(enumRes.regIds))) {
    return { ok: false, status: 503, error: "链上创世域名持仓校验繁忙，请稍后重试", qualified: false };
  }

  // 若首轮覆盖不足且尚未并入本地 KV 转账日志，补并 KV 候选再核验一次（防 Blockscout 索引滞后漏新购创世域名）
  if (!hadItemError && verifiedOwnedCount < bal && !enumRes.kvMerged && kv) {
    const kvExtra = await collectKvDomainTokenIds(kv, me, genMap, enumRes.seen);
    if (kvExtra.extraGen.length) {
      if (!(await checkGenBatch(kvExtra.extraGen))) {
        return { ok: false, status: 503, error: "链上创世域名持仓校验繁忙，请稍后重试", qualified: false };
      }
      if (validList.length) return pickValid();
    }
    if (kvExtra.extraReg.length && verifiedOwnedCount <= bal) {
      if (!(await checkRegBatch(kvExtra.extraReg))) {
        return { ok: false, status: 503, error: "链上创世域名持仓校验繁忙，请稍后重试", qualified: false };
      }
    }
  }

  // 所有去重 tokenId 经官方 RPC ownerOf 实证归属总数严格等于 balanceOf(me) 即构成完整覆盖证明，否则统一 fail-closed 返回 503
  if (transientErr || hadItemError || verifiedOwnedCount !== bal) {
    return { ok: false, status: 503, error: "链上创世域名持仓核验尚未完整覆盖余额，请稍后重试", qualified: false };
  }
  if (genesisOwnedCount === 0n) {
    return { ok: true, qualified: false, reason: "no_genesis_domain", hasRegularDomain: true, domain: "", label: "", domains: [] };
  }
  const reason = (stolenGenesisCount > 0n && stolenGenesisCount === genesisOwnedCount) ? "stolen_only" : "expired_or_invalid";
  return { ok: true, qualified: false, reason, hasRegularDomain: verifiedOwnedCount > genesisOwnedCount, domain: "", label: "", domains: [] };
}

// 3) 绑定上级推荐人（首次永久不可篡改 + 快照二级上级 + 严格防自推/防成环）
export async function bindCnhReferrer(db, kv, wallet, rawRef, opts) {
  const me = low(wallet);
  const o = opts || {};
  if (!db) return { ok: false, status: 503, error: "CNH_DB 未绑定" };
  if (!isAddr(me)) return { ok: false, status: 400, error: "钱包地址格式无效" };
  await ensureCnhRefSchema(db);

  // 先查是否已有绑定（永久不可篡改）
  const existing = await db.prepare(
    "SELECT wallet, l1_wallet, l1_domain, l2_wallet, l2_domain, source, created_at FROM cnh_ref_bindings WHERE wallet = ?"
  ).bind(me).first();
  if (existing) {
    return { ok: true, alreadyBound: true, binding: existing };
  }

  let bl = {};
  try { bl = await loadBlacklistStrict(kv, true); } catch (e) {
    return { ok: false, status: 503, error: "风控黑名单读取异常，请稍后重试" };
  }
  if (getRefundBlockInfo(me, bl)) {
    return { ok: false, status: 403, error: "该钱包已列入风控黑名单，不可绑定推广关系" };
  }

  const ref = await resolveAilgnsRef(rawRef, kv, db, { strictRisk: true });
  if (!ref.ok) return ref;
  if (ref.wallet === me) {
    return { ok: false, status: 400, code: "self_ref", error: "不能绑定自己的钱包或名下域名作为上级" };
  }

  const now = Number(o.nowMs || Date.now());
  // 读取 L1 上级记录并快照 L2（优先官方 RPC 直验 L1 绑定域名；补绑时校验 L1 绑定时间不晚于本单时间；反成环在单条 SQL WITH RECURSIVE 中原子执行）
  const l1Parent = await db.prepare(
    "SELECT l1_wallet, l1_domain, l2_wallet, created_at FROM cnh_ref_bindings WHERE wallet = ?"
  ).bind(ref.wallet).first();
  if (l1Parent && (low(l1Parent.l1_wallet) === me || low(l1Parent.l2_wallet) === me)) {
    return { ok: false, status: 400, code: "cycle_ref", error: "不能绑定自己的直推或团队下级作为推荐人（防成环）" };
  }

  let l2Wallet = "";
  let l2Domain = "";
  if (l1Parent && isAddr(l1Parent.l1_wallet) && Number(l1Parent.created_at || 0) <= now) {
    const pWal = low(l1Parent.l1_wallet);
    const sameDomainPass = low(l1Parent.l1_domain) === ref.domain;
    if (pWal !== me && pWal !== ref.wallet && !sameDomainPass) {
      const ag2 = await verifyWalletAilgnsAgent(kv, pWal, { db, strictRisk: true, preferredDomain: l1Parent.l1_domain });
      if (!ag2.ok) {
        return { ok: false, status: 503, error: "链上二级代理资格校验繁忙，请稍后重试" };
      }
      if (ag2.qualified && ag2.domain && low(ag2.domain) !== ref.domain) {
        l2Wallet = pWal;
        l2Domain = ag2.domain;
      }
    }
  }

  const source = String(o.source || "link").slice(0, 24);
  // 单 SQL 原子反成环插入（WITH RECURSIVE 全祖先遍历，彻底消除并发 A↔B / A→B→C→A TOCTOU 竞态）
  const ins = await db.prepare(
    "INSERT OR IGNORE INTO cnh_ref_bindings (wallet, l1_wallet, l1_domain, l2_wallet, l2_domain, source, created_at) " +
    "SELECT ?, ?, ?, ?, ?, ?, ? " +
    "WHERE NOT EXISTS (SELECT 1 FROM cnh_ref_bindings WHERE wallet = ?) " +
    "  AND NOT EXISTS (" +
    "    WITH RECURSIVE anc(w, d) AS (" +
    "      SELECT ?, 0 " +
    "      UNION ALL " +
    "      SELECT b.l1_wallet, anc.d + 1 FROM cnh_ref_bindings b JOIN anc ON b.wallet = anc.w " +
    "      WHERE anc.d < 128 AND b.l1_wallet != ''" +
    "    ) " +
    "    SELECT 1 FROM anc WHERE w = ?" +
    "  )"
  ).bind(me, ref.wallet, ref.domain, l2Wallet, l2Domain, source, now, me, ref.wallet, me).run();

  const finalRow = await db.prepare(
    "SELECT wallet, l1_wallet, l1_domain, l2_wallet, l2_domain, source, created_at FROM cnh_ref_bindings WHERE wallet = ?"
  ).bind(me).first();
  if (!finalRow) {
    return { ok: false, status: 400, code: "cycle_ref", error: "不能绑定自己的直推或团队下级作为推荐人（防成环）" };
  }
  const changed = !!(ins && ins.meta && ins.meta.changes === 1);
  return { ok: true, alreadyBound: !changed, binding: finalRow };
}

// 4) 跨钱包自推反作弊校验（HMAC-SHA256 强身份指纹 + 历史域名实名兜底）
async function detectSelfReferral(db, env, buyerWallet, agentWallet, recipient, buyerFps) {
  const bWal = low(buyerWallet);
  const aWal = low(agentWallet);
  if (!bWal || !aWal || bWal === aWal) return { blocked: true, reason: "同一钱包自推" };

  // A) 强身份指纹比对（身份证号 / 银行卡号 / 手机号）
  const strongFps = (buyerFps || []).filter((x) => x.kind === "idcard" || x.kind === "card" || x.kind === "mobile");
  if (strongFps.length) {
    const agentRows = await db.prepare(
      "SELECT kind, fp FROM cnh_ref_identities WHERE wallet = ? AND kind IN ('idcard', 'card', 'mobile')"
    ).bind(aWal).all();
    const aSet = new Set(((agentRows && agentRows.results) || []).map((r) => r.kind + ":" + r.fp));
    for (const f of strongFps) {
      if (aSet.has(f.kind + ":" + f.fp)) {
        return { blocked: true, reason: "实名/银行卡/手机号指纹与推广人一致" };
      }
    }
  }

  // B) 历史钱包跨库重叠（buyer 历史所有强指纹 vs agent 历史强指纹）
  const overlap = await db.prepare(
    "SELECT 1 AS hit FROM cnh_ref_identities a " +
    "JOIN cnh_ref_identities b ON a.kind = b.kind AND a.fp = b.fp " +
    "WHERE a.wallet = ? AND b.wallet = ? AND a.kind IN ('idcard', 'card', 'mobile') LIMIT 1"
  ).bind(aWal, bWal).first();
  if (overlap && overlap.hit) {
    return { blocked: true, reason: "历史出金实名/卡号/手机号指纹与推广人一致" };
  }

  // C) 兜底检查历史 cnh_domain_name_bindings（针对分销上线前已出金、尚未入指纹表的老钱包）：
  //    仅当 agent 已有真实完结（verified_done=1）的 idcard 强指纹可区分重名路人时才跳过；杜绝未完结/退单伪造指纹短路历史实名拦截
  const buyerName = String((recipient && recipient.name) || "").trim();
  if (buyerName) {
    const agentHasId = await db.prepare(
      "SELECT 1 AS hit FROM cnh_ref_identities WHERE wallet = ? AND kind = 'idcard' AND verified_done = 1 LIMIT 1"
    ).bind(aWal).first();
    if (!agentHasId) {
      try {
        const sameName = await db.prepare(
          "SELECT 1 AS hit FROM cnh_domain_name_bindings WHERE wallet = ? AND bound_name = ? LIMIT 1"
        ).bind(aWal, buyerName).first();
        if (sameName && sameName.hit) {
          return { blocked: true, reason: "收款人实名与推广人历史绑定实名一致" };
        }
      } catch (e) {
        if (!/no\s+such\s+table/i.test(String((e && e.message) || e))) throw e;
      }
      try {
        const histName = await db.prepare(
          "SELECT 1 AS hit FROM cnh_domain_name_renames WHERE wallet = ? AND (old_name = ? OR new_name = ?) LIMIT 1"
        ).bind(aWal, buyerName, buyerName).first();
        if (histName && histName.hit) {
          return { blocked: true, reason: "收款人实名与推广人历史绑定实名一致" };
        }
      } catch (e) {
        if (!/no\s+such\s+table/i.test(String((e && e.message) || e))) throw e;
      }
    }
  }

  return { blocked: false, reason: "" };
}

// 统一可提现佣金 SQL 条件：L1 随时可提；L2 团队佣金须待对应 L1 代理完成真实实名出金（verified_done=1）或站长认证（verified=1）后方可提现（防零实名 L1 傀儡号套取 20% 团队奖）
const SQL_L_WITHDRAWABLE =
  "cnh_ref_ledger.status = 'credited' AND (" +
  "  cnh_ref_ledger.level = 1 OR EXISTS (" +
  "    SELECT 1 FROM cnh_ref_bindings b " +
  "    WHERE b.wallet = cnh_ref_ledger.buyer_wallet " +
  "      AND (" +
  "        EXISTS (SELECT 1 FROM cnh_ref_identities i WHERE i.wallet = b.l1_wallet AND i.kind IN ('idcard', 'card', 'mobile') AND i.verified_done = 1) " +
  "        OR EXISTS (SELECT 1 FROM cnh_ref_agent_flags f WHERE f.wallet = b.l1_wallet AND f.verified = 1)" +
  "      )" +
  "  )" +
  ")";

function publicLedgerNote(status) {
  if (status === "credited") return "";
  if (status === "blocked_self" || status === "blocked_risk") return "未通过防自推或安全风控核验";
  if (status === "blocked_frozen") return "代理分销资格暂已暂停";
  if (status === "blocked_no_domain") return "结算时未持有有效创世 .ailgns 域名";
  if (status === "reversed") return "原订单已撤销或冲正";
  return "";
}

// 5) 后置自推回溯拦截（同时拦截：代理=买家、L2=L1、以及 L1=买家 时的关联二级佣金；支持按代理/买家/L1 任意一方钱包触发）
export async function clawbackRetroSelfRef(db, wallet) {
  const aWal = low(wallet);
  if (!db || !isAddr(aWal)) return 0;
  await ensureCnhRefSchema(db);
  const now = Date.now();
  const res = await db.prepare(
    "UPDATE cnh_ref_ledger " +
    "SET status = 'blocked_self', comm_micro = 0, note = '实名/卡号/手机号指纹与推广人或关联代理一致（后置核验拦截）', updated_at = ? " +
    "WHERE status = 'credited' " +
    "AND (" +
    "  agent_wallet = ? OR buyer_wallet = ? " +
    "  OR (level = 2 AND EXISTS (SELECT 1 FROM cnh_ref_bindings b WHERE b.wallet = cnh_ref_ledger.buyer_wallet AND b.l1_wallet = ?))" +
    ") " +
    "AND (" +
    "  EXISTS (" +
    "    SELECT 1 FROM cnh_ref_identities i1 " +
    "    JOIN cnh_ref_identities i2 ON i1.kind = i2.kind AND i1.fp = i2.fp " +
    "    WHERE i1.wallet = cnh_ref_ledger.agent_wallet " +
    "      AND i2.wallet = cnh_ref_ledger.buyer_wallet " +
    "      AND i1.kind IN ('idcard', 'card', 'mobile')" +
    "  ) OR (" +
    "    cnh_ref_ledger.level = 2 AND (" +
    "      EXISTS (" +
    "        SELECT 1 FROM cnh_ref_bindings b " +
    "        JOIN cnh_ref_identities i1 ON i1.wallet = cnh_ref_ledger.agent_wallet AND i1.kind IN ('idcard', 'card', 'mobile') " +
    "        JOIN cnh_ref_identities i2 ON i2.wallet = b.l1_wallet AND i2.kind = i1.kind AND i2.fp = i1.fp " +
    "        WHERE b.wallet = cnh_ref_ledger.buyer_wallet" +
    "      ) OR EXISTS (" +
    "        SELECT 1 FROM cnh_ref_bindings b " +
    "        JOIN cnh_ref_identities i1 ON i1.wallet = cnh_ref_ledger.buyer_wallet AND i1.kind IN ('idcard', 'card', 'mobile') " +
    "        JOIN cnh_ref_identities i2 ON i2.wallet = b.l1_wallet AND i2.kind = i1.kind AND i2.fp = i1.fp " +
    "        WHERE b.wallet = cnh_ref_ledger.buyer_wallet" +
    "      ) OR EXISTS (" +
    "        SELECT 1 FROM cnh_ref_ledger l1 " +
    "        WHERE l1.order_id = cnh_ref_ledger.order_id AND l1.level = 1 AND l1.status = 'blocked_self'" +
    "      )" +
    "    )" +
    "  )" +
    ")"
  ).bind(now, aWal, aWal, aWal).run();
  return (res && res.meta && Number(res.meta.changes)) || 0;
}

// 5b) 自动对账冲正：将原订单 cnh_locks 已非 done 的所有 credited 佣金统一冲正（防瞬态故障漏冲正）
export async function reconcileNonDoneRefLedger(db) {
  if (!db) return 0;
  await ensureCnhRefSchema(db);
  try {
    const res = await db.prepare(
      "UPDATE cnh_ref_ledger " +
      "SET status = 'reversed', note = '原订单状态已非完结（自动对账冲正）', updated_at = ? " +
      "WHERE status = 'credited' " +
      "AND EXISTS (SELECT 1 FROM cnh_locks l WHERE l.order_id = cnh_ref_ledger.order_id AND l.state != 'done')"
    ).bind(Date.now()).run();
    return (res && res.meta && Number(res.meta.changes)) || 0;
  } catch (e) {
    return 0;
  }
}

// 5c) 代理提现反自推身份门禁：须具备本人真实完结出金单写入的强实名指纹（verified_done=1），或已获站长后台一键认证放行（verified=1）
async function evaluateAntiSelfGate(db, agentWallet) {
  const w = low(agentWallet);
  const [selfFp, flagRow, buyerAgg] = await Promise.all([
    db.prepare(
      "SELECT 1 AS hit FROM cnh_ref_identities i " +
      "WHERE i.wallet = ? AND i.kind IN ('idcard', 'card', 'mobile') AND i.verified_done = 1 " +
      "LIMIT 1"
    ).bind(w).first(),
    db.prepare("SELECT frozen, verified, reason FROM cnh_ref_agent_flags WHERE wallet = ?").bind(w).first(),
    db.prepare(
      "SELECT COUNT(DISTINCT buyer_wallet) AS bw_cnt FROM cnh_ref_ledger WHERE agent_wallet = ? AND status = 'credited'"
    ).bind(w).first()
  ]);
  const hasIdentityFp = !!(selfFp && selfFp.hit);
  const verified = !!(flagRow && Number(flagRow.verified) === 1);
  const frozen = !!(flagRow && Number(flagRow.frozen) === 1);
  const freezeReason = flagRow ? String(flagRow.reason || "") : "";
  const distinctBuyers = Number((buyerAgg && buyerAgg.bw_cnt) || 0);
  const needVerify = !hasIdentityFp && !verified;
  return { hasIdentityFp, verified, frozen, freezeReason, distinctBuyers, needMoreBuyers: needVerify };
}

function bjDayStr(ms) {
  const d = new Date(Number(ms || Date.now()) + 8 * 3600e3);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return y + "-" + m + "-" + day;
}

// 6) 订单完结自动结算二级分销佣金（原子 db.batch + EXISTS(cnh_locks.state='done') + 结算实时核验代理域名持仓 + 强反自推）
export async function settleCnhRefOrder(db, env, kv, order) {
  if (!db || !order || !order.id) return { ok: false, skipped: "no_order" };
  const oid = String(order.id).trim().toUpperCase();
  if (!oid || CNH_LEGACY_TEST_IDS.has(oid)) return { ok: false, skipped: "legacy_test" };
  if (!getIdentityPepper(env)) {
    return { ok: false, retryable: true, error: "CNH_REF_PEPPER / 签名盐未配置（fail-closed）" };
  }
  await ensureCnhRefSchema(db);

  // 强制回查 D1 权威锁状态：只有 cnh_locks.state = 'done' 才准记录完结指纹并入账佣金
  const lockRow = await db.prepare(
    "SELECT state, done_at FROM cnh_locks WHERE order_id = ?"
  ).bind(oid).first();
  if (!lockRow || lockRow.state !== "done") return { ok: false, skipped: "not_done_lock" };

  const createdAt = Number(order.createdAt || 0);
  const buyerWallet = low(order.wallet || order.fromAddr || "");
  if (!isAddr(buyerWallet)) return { ok: false, skipped: "no_buyer_wallet" };

  // 在 createdAt >= REF_LAUNCH_MS 判断之前，将已完结（done）订单的实名指纹标记 verified_done=1 并触发后置自推清查
  let buyerFps = [];
  if (order.recipient) {
    buyerFps = await extractIdentityFingerprints(env, order.recipient);
    if (buyerFps.length) {
      try { await recordCnhIdentityFingerprints(db, env, buyerWallet, order.recipient, createdAt || Date.now(), true); } catch (e) {}
    }
  }

  if (!(createdAt >= REF_LAUNCH_MS)) return { ok: false, skipped: "pre_launch" };

  let bind = await db.prepare(
    "SELECT wallet, l1_wallet, l1_domain, l2_wallet, l2_domain, created_at FROM cnh_ref_bindings WHERE wallet = ?"
  ).bind(buyerWallet).first();
  // 兜底补绑：若随单下单瞬间因 RPC 抖动未落表，但订单本身经 EIP-191 签名携带了 refLabel，则按原下单时间补绑；瞬态故障返回 retryable 并持久化待补绑队列
  if (!bind && order.refLabel) {
    let bRes = null;
    try {
      bRes = await bindCnhReferrer(db, kv, buyerWallet, order.refLabel, { source: "order", nowMs: createdAt });
    } catch (e) {
      bRes = { ok: false, status: 503, error: String((e && e.message) || e) };
    }
    if (bRes && bRes.ok && bRes.binding) {
      bind = bRes.binding;
      await clearPendingRefBind(db, oid, buyerWallet);
    } else if (bRes && bRes.status >= 400 && bRes.status < 500) {
      await clearPendingRefBind(db, oid, null);
    } else {
      try { await enqueuePendingRefBind(db, oid, buyerWallet, order.refLabel, createdAt); } catch (e) {}
      return { ok: false, retryable: true, status: 503, error: (bRes && bRes.error) || "补绑推荐关系瞬态失败，待重试" };
    }
  } else if (bind) {
    await clearPendingRefBind(db, oid, buyerWallet);
  }
  if (!bind || !isAddr(bind.l1_wallet)) return { ok: true, settled: 0, skipped: "unbound" };
  // 严禁事后补绑追领历史订单佣金
  if (createdAt < Number(bind.created_at || 0)) return { ok: true, settled: 0, skipped: "order_before_bind" };

  const feeInfo = calcOrderPlatformFee(order);
  const feeMicro = Math.floor(Number(feeInfo.feeUsd || 0) * 1000000 + 1e-9);
  if (!(feeMicro > 0)) return { ok: true, settled: 0, skipped: "zero_fee" };

  const bl = await loadBlacklistStrict(kv, true);
  const doneAt = Number(lockRow.done_at || order.doneAt || Date.now());
  const doneDay = bjDayStr(doneAt);
  const now = Date.now();

  const l1Wallet = low(bind.l1_wallet);
  const tiers = [{ level: 1, wallet: l1Wallet, domain: String(bind.l1_domain || ""), rateBps: L1_RATE_BPS }];
  if (isAddr(bind.l2_wallet) && low(bind.l2_wallet) !== buyerWallet && low(bind.l2_wallet) !== l1Wallet) {
    tiers.push({ level: 2, wallet: low(bind.l2_wallet), domain: String(bind.l2_domain || ""), rateBps: L2_RATE_BPS });
  }

  // 先完成各层级的链上持仓复核与风控判定，再统一用单次 db.batch 原子写入（杜绝 L1 入账而 L2 遗漏；L1 自推拦截时 L2 同步阻断）
  const prepared = [];
  let l1BlockedSelf = false;
  for (const t of tiers) {
    let status = "credited";
    let note = "";
    let commMicro = Math.floor((feeMicro * t.rateBps) / 10000);

    if (t.level === 2 && l1BlockedSelf) {
      status = "blocked_self";
      note = "一级直推触发同人自推拦截，关联二级分润同步拦截";
      commMicro = 0;
    } else if (getRefundBlockInfo(t.wallet, bl)) {
      status = "blocked_risk";
      note = "推广人处于安全风控黑名单";
      commMicro = 0;
    } else {
      const flg = await db.prepare("SELECT frozen, reason FROM cnh_ref_agent_flags WHERE wallet = ?").bind(t.wallet).first();
      if (flg && Number(flg.frozen) === 1) {
        status = "blocked_frozen";
        note = String(flg.reason || "代理分销资格已冻结").slice(0, 120);
        commMicro = 0;
      } else {
        // 结算时优先直连官方 RPC 复核已绑定域名 t.domain；瞬态故障返回 retryable，绝不误写 blocked_no_domain
        const agNow = await verifyWalletAilgnsAgent(kv, t.wallet, { db, strictRisk: true, preferredDomain: t.domain });
        if (!agNow.ok) {
          return { ok: false, retryable: true, error: agNow.error || "结算复核代理域名 RPC 繁忙" };
        }
        if (!agNow.qualified) {
          status = "blocked_no_domain";
          note = "结算时代理钱包未持有有效创世 .ailgns 域名";
          commMicro = 0;
        } else {
          const payerSelf = isAddr(order.fromAddr) && low(order.fromAddr) === t.wallet;
          const selfChk = payerSelf ? { blocked: true, reason: "付款地址与推广人一致" } : await detectSelfReferral(db, env, buyerWallet, t.wallet, order.recipient, buyerFps);
          if (selfChk.blocked) {
            status = "blocked_self";
            note = selfChk.reason;
            commMicro = 0;
          } else if (t.level === 2) {
            // 同步拦截：L1 与 L2 同人嵌套自刷，或买家与 L1 同人洗量（即使 L1 因无域名/冻结未走 blocked_self 分支）
            const l1PayerSelf = isAddr(order.fromAddr) && low(order.fromAddr) === l1Wallet;
            const l1BuyerSelf = l1PayerSelf ? { blocked: true } : await detectSelfReferral(db, env, buyerWallet, l1Wallet, order.recipient, buyerFps);
            if (l1BuyerSelf.blocked) {
              status = "blocked_self";
              note = "买家与一级代理实名指纹一致，关联二级分润同步拦截";
              commMicro = 0;
            } else {
              const l12Chk = await detectSelfReferral(db, env, l1Wallet, t.wallet, null, []);
              if (l12Chk.blocked) {
                status = "blocked_self";
                note = "二级上级与一级代理实名指纹一致";
                commMicro = 0;
              }
            }
          }
        }
      }
    }

    if (t.level === 1 && status === "blocked_self") l1BlockedSelf = true;
    if (commMicro <= 0 && status === "credited") continue;
    prepared.push({ t, status, note, commMicro });
  }

  if (!prepared.length) return { ok: true, settled: 0 };

  const stmts = prepared.map((item) =>
    db.prepare(
      "INSERT INTO cnh_ref_ledger " +
      "(order_id, level, buyer_wallet, agent_wallet, agent_domain, order_vol_usd, plat_fee_micro, rate_bps, comm_micro, status, note, done_day, created_at, updated_at) " +
      "SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? " +
      "WHERE EXISTS (SELECT 1 FROM cnh_locks WHERE order_id = ? AND state = 'done') " +
      "ON CONFLICT(order_id, level) DO UPDATE SET " +
      "order_vol_usd = excluded.order_vol_usd, plat_fee_micro = excluded.plat_fee_micro, rate_bps = excluded.rate_bps, " +
      "comm_micro = excluded.comm_micro, status = excluded.status, note = excluded.note, done_day = excluded.done_day, updated_at = excluded.updated_at " +
      "WHERE cnh_ref_ledger.status = 'reversed'"
    ).bind(
      oid, item.t.level, buyerWallet, item.t.wallet, item.t.domain,
      Number(feeInfo.volUsd || 0), feeMicro, item.t.rateBps, item.commMicro,
      item.status, item.note, doneDay, now, now, oid
    )
  );
  const results = await db.batch(stmts);

  let settledCnt = 0;
  const oidMask = oid.slice(0, 4) + "…-" + oid.slice(-4);
  for (let i = 0; i < prepared.length; i++) {
    const ins = results[i];
    const item = prepared[i];
    if (ins && ins.meta && ins.meta.changes === 1 && item.status === "credited" && item.commMicro > 0) {
      settledCnt++;
      const tierTxt = item.t.level === 1 ? "一级直推 (30%)" : "二级团队 (20%)";
      const msg = "💰 您获得一笔出金" + tierTxt + "分销佣金 +" + microToDai(item.commMicro).toFixed(4) + " DAI（单号 " + oidMask + " 已完成合规出金），满 20 DAI 可在 #/cnh 随时自助提现！";
      try { if (kv) await pushInbox(kv, item.t.wallet, "sys", msg, "#/cnh"); } catch (e) {}
    }
  }
  return { ok: true, settled: settledCnt };
}

// 7) 订单终态冲正（若后台 force 退单/取消，自动冲正未提现记账）
export async function reverseCnhRefOrder(db, orderId, reason) {
  if (!db || !orderId) return 0;
  const oid = String(orderId).trim().toUpperCase();
  await ensureCnhRefSchema(db);
  const res = await db.prepare(
    "UPDATE cnh_ref_ledger SET status = 'reversed', note = ?, updated_at = ? WHERE order_id = ? AND status = 'credited'"
  ).bind(String(reason || "原订单已撤销或退回").slice(0, 120), Date.now(), oid).run();
  return (res && res.meta && Number(res.meta.changes)) || 0;
}

// 8) 兜底补算（覆盖：已绑定缺失/已冲正恢复 done 的 L1/L2 记录 + 待补绑队列 cnh_ref_pending_binds）
export async function syncUnsettledDoneRefOrders(db, env, kv, limit) {
  if (!db || !kv) return 0;
  await ensureCnhRefSchema(db);
  await reconcileNonDoneRefLedger(db);
  try {
    await db.prepare(
      "DELETE FROM cnh_ref_pending_binds WHERE EXISTS (SELECT 1 FROM cnh_locks l WHERE l.order_id = cnh_ref_pending_binds.order_id AND l.state IN ('refunded', 'cancelled'))"
    ).run();
  } catch (e) {}
  const lim = Math.min(60, Math.max(1, Number(limit) || 20));
  const idSet = new Set();
  try {
    const [qBound, qPend] = await Promise.all([
      db.prepare(
        "SELECT l.order_id FROM cnh_locks l " +
        "JOIN cnh_rev_ledger r ON r.order_id = l.order_id " +
        "JOIN cnh_ref_bindings b ON b.wallet = r.wallet " +
        "WHERE l.state = 'done' AND l.done_at >= ? AND r.fee_usd > 0 " +
        "AND (r.claimed_at = 0 OR r.claimed_at >= b.created_at) " +
        "AND (" +
        "  NOT EXISTS (SELECT 1 FROM cnh_ref_ledger rl WHERE rl.order_id = l.order_id AND rl.level = 1 AND rl.status != 'reversed') " +
        "  OR (b.l2_wallet != '' AND b.l2_wallet != r.wallet AND b.l2_wallet != b.l1_wallet " +
        "      AND NOT EXISTS (SELECT 1 FROM cnh_ref_ledger rl WHERE rl.order_id = l.order_id AND rl.level = 2 AND rl.status != 'reversed'))" +
        ") " +
        "ORDER BY l.done_at DESC LIMIT ?"
      ).bind(REF_LAUNCH_MS, lim).all(),
      db.prepare(
        "SELECT pb.order_id FROM cnh_ref_pending_binds pb " +
        "JOIN cnh_locks l ON l.order_id = pb.order_id " +
        "WHERE l.state = 'done' AND pb.created_at >= ? " +
        "ORDER BY pb.created_at DESC LIMIT ?"
      ).bind(REF_LAUNCH_MS, lim).all()
    ]);
    for (const row of ((qBound && qBound.results) || [])) if (row && row.order_id) idSet.add(String(row.order_id));
    for (const row of ((qPend && qPend.results) || [])) if (row && row.order_id) idSet.add(String(row.order_id));
  } catch (e) {
    return 0;
  }
  let n = 0;
  for (const oid of idSet) {
    try {
      const ord = await kv.get("cnh:o:" + oid, "json");
      if (ord && ord.id) {
        const res = await settleCnhRefOrder(db, env, kv, ord);
        if (res && res.settled > 0) n += res.settled;
      }
    } catch (e) {}
  }
  return n;
}

// 9) 查询代理账户完整汇总（纯只读查询、脱敏输出、区分累计收益与立即可提现余额）
export async function getAgentRefSummary(db, wallet) {
  const me = low(wallet);
  await ensureCnhRefSchema(db);

  const [bindRow, gate, ledAgg, payAgg, l1CntRow, l2CntRow, ledgerRows, payoutRows] = await Promise.all([
    db.prepare("SELECT wallet, l1_wallet, l1_domain, l2_wallet, l2_domain, created_at FROM cnh_ref_bindings WHERE wallet = ?").bind(me).first(),
    evaluateAntiSelfGate(db, me),
    db.prepare(
      "SELECT " +
      "COALESCE(SUM(CASE WHEN status = 'credited' THEN comm_micro ELSE 0 END), 0) AS total_credited, " +
      "COALESCE(SUM(CASE WHEN " + SQL_L_WITHDRAWABLE + " THEN comm_micro ELSE 0 END), 0) AS withdrawable_credited, " +
      "COALESCE(SUM(CASE WHEN status = 'credited' AND level = 1 THEN comm_micro ELSE 0 END), 0) AS l1_credited, " +
      "COALESCE(SUM(CASE WHEN status = 'credited' AND level = 2 THEN comm_micro ELSE 0 END), 0) AS l2_credited, " +
      "COALESCE(SUM(CASE WHEN status = 'credited' AND level = 1 THEN 1 ELSE 0 END), 0) AS l1_orders, " +
      "COALESCE(SUM(CASE WHEN status = 'credited' AND level = 2 THEN 1 ELSE 0 END), 0) AS l2_orders, " +
      "COALESCE(SUM(CASE WHEN status = 'credited' THEN order_vol_usd ELSE 0 END), 0) AS team_vol_usd " +
      "FROM cnh_ref_ledger WHERE agent_wallet = ?"
    ).bind(me).first(),
    db.prepare(
      "SELECT " +
      "COALESCE(SUM(CASE WHEN status = 'paid' THEN amount_micro ELSE 0 END), 0) AS total_paid, " +
      "COALESCE(SUM(CASE WHEN status IN ('pending', 'paying') THEN amount_micro ELSE 0 END), 0) AS total_pending " +
      "FROM cnh_ref_payouts WHERE agent_wallet = ?"
    ).bind(me).first(),
    db.prepare("SELECT COUNT(*) AS c FROM cnh_ref_bindings WHERE l1_wallet = ?").bind(me).first(),
    db.prepare("SELECT COUNT(*) AS c FROM cnh_ref_bindings WHERE l2_wallet = ?").bind(me).first(),
    db.prepare(
      "SELECT order_id, level, buyer_wallet, order_vol_usd, plat_fee_micro, rate_bps, comm_micro, status, done_day, created_at " +
      "FROM cnh_ref_ledger WHERE agent_wallet = ? ORDER BY created_at DESC LIMIT 30"
    ).bind(me).all(),
    db.prepare(
      "SELECT id, agent_domain, amount_micro, status, tx_hash, created_at, paid_at " +
      "FROM cnh_ref_payouts WHERE agent_wallet = ? ORDER BY created_at DESC LIMIT 20"
    ).bind(me).all()
  ]);

  const totalCredited = Number((ledAgg && ledAgg.total_credited) || 0);
  const withdrawableCredited = Number((ledAgg && ledAgg.withdrawable_credited) || 0);
  const l2LockedMicro = Math.max(0, totalCredited - withdrawableCredited);
  const totalPaid = Number((payAgg && payAgg.total_paid) || 0);
  const totalPending = Number((payAgg && payAgg.total_pending) || 0);
  const availableMicro = Math.max(0, withdrawableCredited - totalPaid - totalPending);
  // 可整分提现金额（向下取整到 0.01 DAI = 10,000 micro-DAI，避免打款零头误差）
  const withdrawableMicro = Math.floor(availableMicro / 10000) * 10000;

  return {
    wallet: me,
    binding: bindRow ? {
      l1Domain: bindRow.l1_domain,
      l2Domain: bindRow.l2_domain || "",
      createdAt: Number(bindRow.created_at || 0)
    } : null,
    frozen: gate.frozen,
    freezeReason: "",
    antiSelfGate: {
      hasIdentityFp: gate.hasIdentityFp,
      verified: gate.verified,
      distinctBuyers: gate.distinctBuyers,
      needMoreBuyers: gate.needMoreBuyers
    },
    stats: {
      totalEarnedDai: microToDai(totalCredited),
      l1EarnedDai: microToDai((ledAgg && ledAgg.l1_credited) || 0),
      l2EarnedDai: microToDai((ledAgg && ledAgg.l2_credited) || 0),
      l2LockedDai: microToDai(l2LockedMicro),
      paidDai: microToDai(totalPaid),
      pendingDai: microToDai(totalPending),
      availableDai: microToDai(availableMicro),
      availableMicro,
      withdrawableDai: microToDai(withdrawableMicro),
      withdrawableMicro,
      minWithdrawDai: microToDai(MIN_WITHDRAW_MICRO),
      l1Members: Number((l1CntRow && l1CntRow.c) || 0),
      l2Members: Number((l2CntRow && l2CntRow.c) || 0),
      l1Orders: Number((ledAgg && ledAgg.l1_orders) || 0),
      l2Orders: Number((ledAgg && ledAgg.l2_orders) || 0),
      teamVolUsd: Math.round(Number((ledAgg && ledAgg.team_vol_usd) || 0) * 100) / 100
    },
    ledger: ((ledgerRows && ledgerRows.results) || []).map((r) => ({
      orderId: r.order_id ? (String(r.order_id).slice(0, 4) + "…-" + String(r.order_id).slice(-4)) : "",
      level: Number(r.level),
      buyerMask: r.buyer_wallet ? (r.buyer_wallet.slice(0, 6) + "…" + r.buyer_wallet.slice(-4)) : "",
      orderVolUsd: Number(r.order_vol_usd || 0),
      platFeeDai: microToDai(r.plat_fee_micro),
      rateBps: Number(r.rate_bps || 0),
      commDai: microToDai(r.comm_micro),
      status: r.status,
      note: publicLedgerNote(r.status),
      doneDay: r.done_day || "",
      createdAt: Number(r.created_at || 0)
    })),
    payouts: ((payoutRows && payoutRows.results) || []).map((p) => ({
      id: p.id,
      agentDomain: p.agent_domain || "",
      amountDai: microToDai(p.amount_micro),
      status: p.status,
      txHash: p.tx_hash || "",
      adminNote: p.status === "rejected" ? "提现申请已退回，金额已返还至可提现余额" : "",
      createdAt: Number(p.created_at || 0),
      paidAt: Number(p.paid_at || 0)
    }))
  };
}

function makePayoutId(nowMs) {
  const d = new Date(Number(nowMs || Date.now()) + 8 * 3600e3);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  const rnd = crypto.randomUUID().replace(/-/g, "").slice(0, 6).toUpperCase();
  return "REF-" + y + m + day + "-" + rnd;
}

// 10) 单 SQL 原子条件提现申请（零 TOCTOU、强制 EIP-191 签名 + 黑名单 + 后置自推清查 + 每钱包同时仅允许 1 笔待付）
export async function requestCnhRefWithdraw(db, kv, payload) {
  if (!db) return { ok: false, status: 503, error: "CNH_DB 未绑定" };
  const wallet = low(payload && payload.wallet);
  if (!isAddr(wallet)) return { ok: false, status: 400, error: "收款钱包地址无效" };

  const rawDai = Number(payload && payload.amountDai);
  if (!Number.isFinite(rawDai) || rawDai <= 0) return { ok: false, status: 400, error: "请输入有效的提现 DAI 金额" };
  const cents = Math.round(rawDai * 100);
  if (Math.abs(rawDai * 100 - cents) > 1e-6) {
    return { ok: false, status: 400, error: "提现金额最多精确到小数点后 2 位（如 20.50 DAI）" };
  }
  const amountMicro = cents * 10000;
  if (!Number.isSafeInteger(amountMicro) || amountMicro < MIN_WITHDRAW_MICRO) {
    return { ok: false, status: 400, error: "单次提现最低门槛为 " + fmtMicroDai2(MIN_WITHDRAW_MICRO) + " DAI" };
  }
  if (amountMicro > MAX_WITHDRAW_MICRO) {
    return { ok: false, status: 400, error: "单次提现超出安全上限" };
  }

  const now = Date.now();
  const sigTs = Math.floor(Number(payload && payload.sigTs));
  const sig = String((payload && payload.sig) || "").trim();
  const sigDelta = Math.floor(now / 1000) - sigTs;
  if (!Number.isFinite(sigTs) || sigDelta > 300 || sigDelta < -60) {
    return { ok: false, status: 400, error: "提现签名已过期或本机时钟偏差过大，请重新签名确认" };
  }
  const expectedText = buildCnhRefWithdrawSignText(wallet, amountMicro, sigTs);
  let rec = null;
  try { rec = recoverAddress(expectedText, sig); } catch (e) { rec = null; }
  if (!rec || low(rec) !== wallet) {
    return { ok: false, status: 403, error: "钱包归属签名校验失败，请使用本人钱包签名" };
  }

  let bl = {};
  try { bl = await loadBlacklistStrict(kv, true); } catch (e) {
    return { ok: false, status: 503, error: "风控黑名单读取异常，暂停提现，请稍后重试" };
  }
  if (getRefundBlockInfo(wallet, bl)) {
    return { ok: false, status: 403, error: "该钱包已列入安全风控黑名单，禁止申请佣金提现" };
  }

  await ensureCnhRefSchema(db);
  await reconcileNonDoneRefLedger(db);
  await clawbackRetroSelfRef(db, wallet);

  // 反自推硬门禁：首次提现须完成过本人出金实名指纹，或由站长在后台一键认证放行（verified=1）
  const gate = await evaluateAntiSelfGate(db, wallet);
  if (gate.frozen) {
    return { ok: false, status: 403, error: "您的代理分销资格已暂停" + (gate.freezeReason ? ("：" + gate.freezeReason) : "") };
  }
  if (gate.needMoreBuyers) {
    return {
      ok: false,
      status: 403,
      code: "anti_self_review",
      error: "防自推安全核验：尚未完成本人出金的代理账户，首次提现前请先提交工单由站长一键认证放行（或完成本人出金核验），认证一次后即可随时自助秒提"
    };
  }

  // 代理展示域名仅采信链上核验结果，绝不信任客户端未签名透传值
  let agentDom = "";
  try {
    const ag = await verifyWalletAilgnsAgent(kv, wallet, { db, strictRisk: false });
    if (ag && ag.ok && ag.qualified && ag.label) {
      const cleanLbl = normalizeRefLabel(ag.label);
      if (cleanLbl) agentDom = cleanLbl + ".ailgns";
    }
  } catch (e) {}
  const pid = makePayoutId(now);

  try {
    const res = await db.prepare(
      "INSERT INTO cnh_ref_payouts (id, agent_wallet, agent_domain, amount_micro, status, tx_hash, admin_note, sig_ts, created_at, updated_at, paid_at) " +
      "SELECT ?, ?, ?, ?, 'pending', '', '', ?, ?, ?, 0 " +
      "WHERE NOT EXISTS (SELECT 1 FROM cnh_ref_agent_flags WHERE wallet = ? AND frozen = 1) " +
      "  AND NOT EXISTS (SELECT 1 FROM cnh_ref_payouts WHERE agent_wallet = ? AND status IN ('pending', 'paying')) " +
      "  AND COALESCE((SELECT MAX(sig_ts) FROM cnh_ref_payouts WHERE agent_wallet = ?), 0) < ? " +
      "  AND (" +
      "    EXISTS (SELECT 1 FROM cnh_ref_identities i WHERE i.wallet = ? AND i.kind IN ('idcard', 'card', 'mobile') AND i.verified_done = 1) " +
      "    OR EXISTS (SELECT 1 FROM cnh_ref_agent_flags WHERE wallet = ? AND verified = 1)" +
      "  ) " +
      "  AND (" +
      "    COALESCE((SELECT SUM(comm_micro) FROM cnh_ref_ledger WHERE agent_wallet = ? AND " + SQL_L_WITHDRAWABLE + "), 0) " +
      "    - COALESCE((SELECT SUM(amount_micro) FROM cnh_ref_payouts WHERE agent_wallet = ? AND status IN ('pending', 'paying', 'paid')), 0)" +
      "  ) >= ?"
    ).bind(
      pid, wallet, agentDom, amountMicro, sigTs, now, now,
      wallet, wallet, wallet, sigTs, wallet, wallet, wallet, wallet, amountMicro
    ).run();

    if (!res || !res.meta || res.meta.changes !== 1) {
      return {
        ok: false,
        status: 409,
        error: "无法提交提现：您可能已有待打款申请、账户已被风控冻结，或当前可提现余额不足 " + fmtMicroDai2(amountMicro) + " DAI"
      };
    }
  } catch (e) {
    if (/UNIQUE/i.test(String(e))) {
      return { ok: false, status: 409, error: "您当前已有一笔待处理的提现申请，请待站长打款完成后再发起新申请" };
    }
    return { ok: false, status: 503, error: "提现写入繁忙，请稍后重试" };
  }

  return {
    ok: true,
    payout: {
      id: pid,
      agentWallet: wallet,
      agentDomain: agentDom,
      amountDai: microToDai(amountMicro),
      status: "pending",
      createdAt: now
    }
  };
}

// 11) 链上验真 Anubis DAI 佣金发放回执（官方 RPC 优先 + 区块时间防旧交易误核销）
export async function verifyAnubisDaiPayoutTx(txHash, expectedTo, minAmountMicro, minBlockTimeMs) {
  const th = low(txHash);
  const toWal = low(expectedTo);
  if (!RE_TX.test(th)) return { ok: false, status: 400, error: "交易哈希格式无效（须 0x 开头 66 位）" };
  if (!isAddr(toWal)) return { ok: false, status: 400, error: "收款代理钱包无效" };

  const rcRes = await rpcMethodSafe("eth_getTransactionReceipt", [th]);
  if (!rcRes.ok) return { ok: false, status: 503, error: "Anubis RPC 节点繁忙，暂无法核验发放回执，请稍后重试" };
  const rc = rcRes.result;
  if (!rc || typeof rc !== "object") return { ok: false, status: 404, error: "链上尚未查到该笔交易回执，请等待 2 秒确认后再点" };
  if (low(rc.status) !== "0x1") return { ok: false, status: 400, error: "该笔链上交易执行失败（reverted），不可用于结清提现" };

  const blockNum = parseInt(rc.blockNumber || "0", 16) || 0;
  if (Number(minBlockTimeMs) > 0 && rc.blockNumber) {
    const blkRes = await rpcMethodSafe("eth_getBlockByNumber", [rc.blockNumber, false]);
    if (!blkRes.ok || !blkRes.result || !blkRes.result.timestamp) {
      return { ok: false, status: 503, error: "Anubis RPC 读取区块时间失败，请稍后重试核验" };
    }
    const blkTsMs = (parseInt(blkRes.result.timestamp, 16) || 0) * 1000;
    if (!(blkTsMs > 0) || blkTsMs < Number(minBlockTimeMs)) {
      return { ok: false, status: 400, error: "链上核验未通过：区块时间无效或早于本次提现申请时间，严禁使用历史旧转账核销" };
    }
  }

  const wantToTopic = padTopic(toWal);
  const needWei = BigInt(Math.round(Number(minAmountMicro || 0))) * 1000000000000n;
  let totalWei = 0n;
  const logs = Array.isArray(rc.logs) ? rc.logs : [];
  for (const lg of logs) {
    if (!lg || low(lg.address) !== ANUBIS_DAI) continue;
    const tp = Array.isArray(lg.topics) ? lg.topics : [];
    if (tp.length < 3 || low(tp[0]) !== T_XFER || low(tp[2]) !== wantToTopic) continue;
    // 排除代理自己转给自己的自转回执
    if (low(tp[1]) === wantToTopic) continue;
    try { totalWei += BigInt(lg.data || "0x0"); } catch (e) {}
  }
  if (totalWei < needWei) {
    const gotDai = Number(totalWei / 1000000000000n) / 1e6;
    return {
      ok: false,
      status: 400,
      error: "链上核验未通过：该交易向代理 " + toWal.slice(0, 8) + "… 实转 " + gotDai.toFixed(2) + " DAI，不足应发金额 " + fmtMicroDai2(minAmountMicro) + " DAI"
    };
  }
  return { ok: true, txHash: th, paidWei: totalWei.toString(), blockNumber: blockNum };
}

// 辅助：转账前完整预检（回溯清查 + 自动对账冲正 + 黑名单/冻结/有效余额/身份指纹）
async function precheckPendingPayout(db, kv, row, opts) {
  const o = opts || {};
  if (!o.skipReconcile) await reconcileNonDoneRefLedger(db);
  await clawbackRetroSelfRef(db, row.agent_wallet);
  let bl = o.bl || null;
  if (!bl) {
    try { bl = await loadBlacklistStrict(kv, true); } catch (e) {
      return { payable: false, reason: "风控黑名单读取异常，请稍后重试", deficitDai: 0, hasIdentityFp: false, distinctBuyers: 0 };
    }
  }
  const [gate, ledRow, paidRow] = await Promise.all([
    evaluateAntiSelfGate(db, row.agent_wallet),
    db.prepare(
      "SELECT " +
      "COALESCE(SUM(CASE WHEN " + SQL_L_WITHDRAWABLE + " THEN comm_micro ELSE 0 END), 0) AS c, " +
      "COALESCE(SUM(CASE WHEN status = 'credited' THEN comm_micro ELSE 0 END), 0) AS total_c " +
      "FROM cnh_ref_ledger WHERE agent_wallet = ?"
    ).bind(row.agent_wallet).first(),
    db.prepare(
      "SELECT COALESCE(SUM(CASE WHEN status = 'paid' OR (status = 'paying' AND id != ?) THEN amount_micro ELSE 0 END), 0) AS p " +
      "FROM cnh_ref_payouts WHERE agent_wallet = ?"
    ).bind(row.id, row.agent_wallet).first()
  ]);
  const effAvail = Number((ledRow && ledRow.c) || 0) - Number((paidRow && paidRow.p) || 0);
  const lockedL2 = Math.max(0, Number((ledRow && ledRow.total_c) || 0) - Number((ledRow && ledRow.c) || 0));
  const need = Number(row.amount_micro || 0);
  const deficitMicro = Math.max(0, need - effAvail);
  let payable = true;
  let reason = "";
  if (getRefundBlockInfo(row.agent_wallet, bl)) {
    payable = false;
    reason = "该代理已列入安全风控黑名单，请点击「驳回」切勿打款";
  } else if (gate.frozen) {
    payable = false;
    reason = "该代理账户处于冻结状态，请核实后驳回或先解冻";
  } else if (effAvail < need) {
    payable = false;
    reason = (lockedL2 > 0 ? "含待一级代理实名核验解锁的二级佣金，当前" : "存在订单冲正或自推回溯，") +
      "可付有效余额仅剩 " + fmtMicroDai2(Math.max(0, effAvail)) + " DAI（差额 " + fmtMicroDai2(deficitMicro) + " DAI），请驳回切勿打款";
  } else if (gate.needMoreBuyers) {
    payable = false;
    reason = "该代理尚无本人已完成出金实名指纹，请站长核实非自推小号后先点「✅ 认证放行」再打款";
  }
  return {
    payable,
    reason,
    deficitDai: microToDai(deficitMicro),
    effectiveAvailDai: microToDai(Math.max(0, effAvail)),
    hasIdentityFp: gate.hasIdentityFp,
    verified: gate.verified,
    distinctBuyers: gate.distinctBuyers
  };
}

// 辅助：cancel_pay 链上未付款证明（扫描自 pay_block 起向收款代理转入的未核销 DAI Transfer；RPC 失败或扫描超限严格 fail-closed）
async function checkNoUnboundDaiPaidSince(db, toWallet, minAmountMicro, fromBlock) {
  const toWal = low(toWallet);
  const startBlk = Number(fromBlock || 0);
  if (!(startBlk > 0)) {
    return { ok: false, status: 409, error: "缺少发币锁定区块锚点（pay_block），禁止盲目解锁；请核对链上记录后用原哈希结清" };
  }
  const latestRes = await rpcMethodSafe("eth_blockNumber", []);
  if (!latestRes.ok || typeof latestRes.result !== "string") {
    return { ok: false, status: 503, error: "Anubis RPC 繁忙，无法确认链上是否已出币，已安全保持打款锁定" };
  }
  const latestBlk = parseInt(latestRes.result, 16);
  if (!Number.isFinite(latestBlk) || latestBlk < startBlk) {
    return { ok: false, status: 503, error: "链上区块高度读取异常，已安全保持打款锁定" };
  }
  const scanFrom = Math.max(0, startBlk - 2);
  if (latestBlk - scanFrom > 24000) {
    return { ok: false, status: 409, error: "锁定距今区块跨度过大（>24000 块），无法自动证明链上未出币；请先核查账本，如已出币请粘贴 TxHash 核销" };
  }
  const wantTo = padTopic(toWal);
  const needWei = BigInt(Math.round(Number(minAmountMicro || 0))) * 1000000000000n;
  const byTx = Object.create(null);
  const STEP = 2000;
  for (let s = scanFrom; s <= latestBlk; s += STEP) {
    const e = Math.min(latestBlk, s + STEP - 1);
    const logsRes = await rpcMethodSafe("eth_getLogs", [{
      fromBlock: "0x" + s.toString(16),
      toBlock: "0x" + e.toString(16),
      address: ANUBIS_DAI,
      topics: [T_XFER, null, wantTo]
    }]);
    if (!logsRes.ok || !Array.isArray(logsRes.result)) {
      return { ok: false, status: 503, error: "Anubis RPC 日志扫描失败，无法证明未出币，已安全保持打款锁定" };
    }
    for (const lg of logsRes.result) {
      if (!lg || !lg.transactionHash) continue;
      const tp = Array.isArray(lg.topics) ? lg.topics : [];
      if (tp.length < 3 || low(tp[1]) === wantTo) continue;
      let val = 0n;
      try { val = BigInt(lg.data || "0x0"); } catch (err) { continue; }
      const th = low(lg.transactionHash);
      byTx[th] = (byTx[th] || 0n) + val;
    }
  }
  const matchedTxs = Object.keys(byTx).filter((th) => byTx[th] >= needWei);
  for (const th of matchedTxs) {
    const used = await db.prepare("SELECT id FROM cnh_ref_payouts WHERE tx_hash = ? LIMIT 1").bind(th).first();
    if (!used) {
      return {
        ok: false,
        status: 409,
        txHash: th,
        error: "🚫 链上已检测到向该代理转入足额 DAI 的成功交易（" + th.slice(0, 14) + "…），严禁解锁！请直接粘贴该 TxHash 点「✅ 验真哈希并结清」"
      };
    }
  }
  return { ok: true };
}

// 12) 后台审核：precheck / begin_pay(CAS锁+区块锚点) / cancel_pay(链上未付款证明) / pay(验真结清) / reject
export async function adminProcessRefPayout(db, kv, opts) {
  if (!db) return { ok: false, status: 503, error: "CNH_DB 未绑定" };
  await ensureCnhRefSchema(db);
  const id = String((opts && opts.id) || "").trim().toUpperCase();
  const op = String((opts && opts.op) || "").trim().toLowerCase();
  const adminNote = String((opts && opts.adminNote) || "").trim().slice(0, 200);
  if (!/^REF-\d{8}-[A-Z0-9]{4,8}$/.test(id)) return { ok: false, status: 400, error: "提现单号格式无效" };
  if (op !== "precheck" && op !== "begin_pay" && op !== "cancel_pay" && op !== "pay" && op !== "reject") {
    return { ok: false, status: 400, error: "未知审核操作" };
  }

  const row = await db.prepare(
    "SELECT id, agent_wallet, agent_domain, amount_micro, status, tx_hash, pay_block, created_at FROM cnh_ref_payouts WHERE id = ?"
  ).bind(id).first();
  if (!row) return { ok: false, status: 404, error: "找不到该提现单" };

  const now = Date.now();
  if (op === "cancel_pay") {
    if (row.status !== "paying") return { ok: false, status: 409, error: "当前状态（" + row.status + "）无需解除打款锁定" };
    // fail-closed：解锁前必须通过官方 RPC 扫描确认自 pay_block 起链上不存在未核销的足额 DAI 转账
    const chkUnpaid = await checkNoUnboundDaiPaidSince(db, row.agent_wallet, row.amount_micro, row.pay_block);
    if (!chkUnpaid.ok) return chkUnpaid;
    const res = await db.prepare(
      "UPDATE cnh_ref_payouts SET status = 'pending', pay_block = 0, updated_at = ? WHERE id = ? AND status = 'paying' AND tx_hash = ''"
    ).bind(now, id).run();
    if (!res || !res.meta || res.meta.changes !== 1) return { ok: false, status: 409, error: "解除打款锁定冲突，请刷新核对" };
    return { ok: true, id, status: "pending" };
  }

  if (op === "precheck") {
    if (row.status !== "pending") {
      return { ok: true, id, payable: false, status: row.status, reason: row.status === "paying" ? "该单处于打款锁定中（paying），严禁重复发币；若已转账请用原 TxHash 验真结清" : ("该提现单已处理（状态：" + row.status + "）") };
    }
    const chk = await precheckPendingPayout(db, kv, row);
    return { ok: true, id, ...chk };
  }

  if (op === "begin_pay") {
    if (row.status !== "pending") {
      return {
        ok: false,
        status: 409,
        error: row.status === "paying"
          ? "该提现单处于打款锁定中（paying），严禁并发重复发币！"
          : ("该提现单已处理（状态：" + row.status + "），不可再次发起打款")
      };
    }
    const blkRes = await rpcMethodSafe("eth_blockNumber", []);
    if (!blkRes.ok || typeof blkRes.result !== "string") {
      return { ok: false, status: 503, error: "Anubis RPC 区块高度读取失败，暂停发起打款锁定" };
    }
    const payBlk = parseInt(blkRes.result, 16);
    if (!Number.isFinite(payBlk) || !(payBlk > 0)) {
      return { ok: false, status: 503, error: "Anubis RPC 区块高度异常，暂停发起打款锁定" };
    }
    const chk = await precheckPendingPayout(db, kv, row);
    if (!chk.payable) {
      return { ok: false, status: 409, payable: false, error: chk.reason || "打款前风控预检未通过，请驳回切勿打款" };
    }
    const lockRes = await db.prepare(
      "UPDATE cnh_ref_payouts " +
      "SET status = 'paying', pay_block = ?, updated_at = ? " +
      "WHERE id = ? AND status = 'pending' " +
      "  AND NOT EXISTS (SELECT 1 FROM cnh_ref_agent_flags WHERE wallet = ? AND frozen = 1) " +
      "  AND (" +
      "    EXISTS (SELECT 1 FROM cnh_ref_identities i WHERE i.wallet = ? AND i.kind IN ('idcard', 'card', 'mobile') AND i.verified_done = 1) " +
      "    OR EXISTS (SELECT 1 FROM cnh_ref_agent_flags WHERE wallet = ? AND verified = 1)" +
      "  ) " +
      "  AND (" +
      "    COALESCE((SELECT SUM(comm_micro) FROM cnh_ref_ledger WHERE agent_wallet = ? AND " + SQL_L_WITHDRAWABLE + "), 0) " +
      "    - COALESCE((SELECT SUM(amount_micro) FROM cnh_ref_payouts WHERE agent_wallet = ? AND status IN ('paid', 'paying')), 0)" +
      "  ) >= amount_micro"
    ).bind(payBlk, now, id, row.agent_wallet, row.agent_wallet, row.agent_wallet, row.agent_wallet, row.agent_wallet).run();
    if (!lockRes || !lockRes.meta || lockRes.meta.changes !== 1) {
      return { ok: false, status: 409, payable: false, error: "并发状态变化或有效余额已被回溯冲正，已自动拦截打款，请刷新核对" };
    }
    return { ok: true, id, status: "paying", payBlock: payBlk, payable: true };
  }

  if (op === "reject") {
    if (row.status !== "pending") {
      return { ok: false, status: 409, error: row.status === "paying" ? "该单处于打款锁定中（paying），若已转币严禁驳回；确认未转币请先解除打款锁定" : ("该提现单已处理（状态：" + row.status + "），不可驳回") };
    }
    const res = await db.prepare(
      "UPDATE cnh_ref_payouts SET status = 'rejected', admin_note = ?, updated_at = ? WHERE id = ? AND status = 'pending'"
    ).bind(adminNote || "站长驳回，金额已退回可提现余额", now, id).run();
    if (!res || !res.meta || res.meta.changes !== 1) return { ok: false, status: 409, error: "并发状态冲突，请刷新核对" };
    try {
      if (kv) await pushInbox(kv, row.agent_wallet, "sys", "↩️ 您的分销佣金提现单 " + id + "（" + fmtMicroDai2(row.amount_micro) + " DAI）已被退回" + (adminNote ? ("：" + adminNote) : "") + "，金额已返还至可提现余额。", "#/cnh");
    } catch (e) {}
    return { ok: true, id, status: "rejected" };
  }

  // op === "pay"：仅接受 pending/paying；链上 Anubis DAI Transfer 实付验真通过即无条件记为 paid + 唯一 tx_hash（绝不因后置冲正拒落账导致误驳回重付）
  if (row.status !== "pending" && row.status !== "paying") {
    return { ok: false, status: 409, error: "该提现单已处理（状态：" + row.status + "），不可重复操作" };
  }
  const minBlkMs = Math.max(0, Number(row.created_at || 0) - 120000);
  const txHash = low(opts && opts.txHash);
  const ver = await verifyAnubisDaiPayoutTx(txHash, row.agent_wallet, row.amount_micro, minBlkMs);
  if (!ver.ok) return ver;

  try {
    const res = await db.prepare(
      "UPDATE cnh_ref_payouts SET status = 'paid', tx_hash = ?, admin_note = ?, paid_at = ?, updated_at = ? " +
      "WHERE id = ? AND status IN ('pending', 'paying')"
    ).bind(txHash, adminNote, now, now, id).run();
    if (!res || !res.meta || res.meta.changes !== 1) {
      return { ok: false, status: 409, error: "并发状态冲突，该提现单已被其他操作处理，请刷新核对" };
    }
  } catch (e) {
    if (/UNIQUE/i.test(String(e))) {
      return { ok: false, status: 409, error: "该笔发放哈希已被其他提现单绑定，严禁重复核销！" };
    }
    return { ok: false, status: 503, error: "结清写入失败，请重试" };
  }

  // 落账后检查是否存在因冲正/回溯导致的超付透支（账面允许为负，后续提现 SQL 已扣减 paid 自动阻断再提）
  let warning = "";
  let overpaidDai = 0;
  try {
    await reconcileNonDoneRefLedger(db);
    await clawbackRetroSelfRef(db, row.agent_wallet);
    const [ledRow, paidRow] = await Promise.all([
      db.prepare("SELECT COALESCE(SUM(CASE WHEN " + SQL_L_WITHDRAWABLE + " THEN comm_micro ELSE 0 END), 0) AS c FROM cnh_ref_ledger WHERE agent_wallet = ?").bind(row.agent_wallet).first(),
      db.prepare("SELECT COALESCE(SUM(CASE WHEN status = 'paid' THEN amount_micro ELSE 0 END), 0) AS p FROM cnh_ref_payouts WHERE agent_wallet = ?").bind(row.agent_wallet).first()
    ]);
    const netMicro = Number((ledRow && ledRow.c) || 0) - Number((paidRow && paidRow.p) || 0);
    if (netMicro < 0) {
      overpaidDai = microToDai(-netMicro);
      warning = "已按链上凭证登记结清（防重复打款）；注意该代理因订单冲正或自推回溯，当前账面透支 " + overpaidDai.toFixed(2) + " DAI，后续提现已自动拦截。";
    }
  } catch (e) {}

  try {
    if (kv) {
      await pushInbox(
        kv,
        row.agent_wallet,
        "sys",
        "✅ 您的合规出金代理佣金 " + fmtMicroDai2(row.amount_micro) + " DAI（单号 " + id + "）已发放到账！点击查看链上凭证。",
        "#/scan/tx/" + txHash
      );
    }
  } catch (e) {}
  return { ok: true, id, status: "paid", txHash, overpaidDai, warning };
}

// 13) 站长后台冻结 / 解冻 / 人工认证放行代理
export async function adminSetAgentFlag(db, wallet, frozen, reason, verified) {
  if (!db) return { ok: false, status: 503, error: "CNH_DB 未绑定" };
  const w = low(wallet);
  if (!isAddr(w)) return { ok: false, status: 400, error: "代理钱包地址无效" };
  await ensureCnhRefSchema(db);
  const prev = await db.prepare("SELECT frozen, verified, reason FROM cnh_ref_agent_flags WHERE wallet = ?").bind(w).first();
  const now = Date.now();
  const f = (frozen === undefined || frozen === null) ? (prev ? Number(prev.frozen) : 0) : (frozen ? 1 : 0);
  const v = (verified === undefined || verified === null) ? (prev ? Number(prev.verified) : 0) : (verified ? 1 : 0);
  const r = reason !== undefined ? String(reason || "").trim().slice(0, 160) : (prev ? String(prev.reason || "") : "");
  await db.prepare(
    "INSERT INTO cnh_ref_agent_flags (wallet, frozen, verified, reason, updated_at) VALUES (?, ?, ?, ?, ?) " +
    "ON CONFLICT(wallet) DO UPDATE SET frozen = excluded.frozen, verified = excluded.verified, reason = excluded.reason, updated_at = excluded.updated_at"
  ).bind(w, f, v, r, now).run();
  return { ok: true, wallet: w, frozen: !!f, verified: !!v, reason: r };
}

// 14) 站长后台分销总览（先完成对账与待打款预检回溯，再统一聚合全站指标与负债，保证同次响应强一致）
export async function getAdminRefOverview(db, kv) {
  await ensureCnhRefSchema(db);
  await reconcileNonDoneRefLedger(db);

  // 先查待打款/打款中列表并执行逐笔预检（复用单次对账与黑名单，含后置自推回溯冲正），使后续聚合统计与预检结论完全同口径
  const payoutsRes = await db.prepare(
    "SELECT id, agent_wallet, agent_domain, amount_micro, status, tx_hash, admin_note, created_at, paid_at " +
    "FROM cnh_ref_payouts ORDER BY CASE status WHEN 'paying' THEN 0 WHEN 'pending' THEN 1 ELSE 2 END, created_at DESC LIMIT 60"
  ).all();
  const rawPayouts = (payoutsRes && payoutsRes.results) || [];
  let cachedBl = null;
  try { cachedBl = await loadBlacklistStrict(kv, true); } catch (e) { cachedBl = null; }
  const precheckById = Object.create(null);
  for (const p of rawPayouts) {
    if (p.status === "pending") {
      try { precheckById[p.id] = await precheckPendingPayout(db, kv, p, { skipReconcile: true, bl: cachedBl }); } catch (e) {
        precheckById[p.id] = { payable: false, reason: "预检读取异常，请刷新后核对再操作", hasIdentityFp: false, distinctBuyers: 0 };
      }
    }
  }

  const [kpiLed, kpiPay, liabRow, bindCnt, ledgerRes, agentsRes, flagsRes] = await Promise.all([
    db.prepare(
      "SELECT " +
      "COALESCE(SUM(CASE WHEN status = 'credited' THEN comm_micro ELSE 0 END), 0) AS total_credited, " +
      "COALESCE(SUM(CASE WHEN status = 'credited' AND level = 1 THEN comm_micro ELSE 0 END), 0) AS l1_credited, " +
      "COALESCE(SUM(CASE WHEN status = 'credited' AND level = 2 THEN comm_micro ELSE 0 END), 0) AS l2_credited, " +
      "COALESCE(SUM(CASE WHEN status = 'blocked_self' THEN 1 ELSE 0 END), 0) AS blocked_self_cnt, " +
      "COALESCE(SUM(CASE WHEN status = 'credited' THEN 1 ELSE 0 END), 0) AS credited_cnt " +
      "FROM cnh_ref_ledger"
    ).first(),
    db.prepare(
      "SELECT " +
      "COALESCE(SUM(CASE WHEN status IN ('pending', 'paying') THEN amount_micro ELSE 0 END), 0) AS pending_micro, " +
      "COALESCE(SUM(CASE WHEN status IN ('pending', 'paying') THEN 1 ELSE 0 END), 0) AS pending_cnt, " +
      "COALESCE(SUM(CASE WHEN status = 'paid' THEN amount_micro ELSE 0 END), 0) AS paid_micro, " +
      "COALESCE(SUM(CASE WHEN status = 'paid' THEN 1 ELSE 0 END), 0) AS paid_cnt " +
      "FROM cnh_ref_payouts"
    ).first(),
    db.prepare(
      "SELECT COALESCE(SUM(CASE WHEN net_micro > 0 THEN net_micro ELSE 0 END), 0) AS liab_micro FROM (" +
      "  SELECT l.agent_wallet, " +
      "    COALESCE(SUM(CASE WHEN l.status = 'credited' THEN l.comm_micro ELSE 0 END), 0) " +
      "    - COALESCE((SELECT SUM(p.amount_micro) FROM cnh_ref_payouts p WHERE p.agent_wallet = l.agent_wallet AND p.status = 'paid'), 0) AS net_micro " +
      "  FROM cnh_ref_ledger l GROUP BY l.agent_wallet" +
      ")"
    ).first(),
    db.prepare("SELECT COUNT(*) AS c, COUNT(DISTINCT l1_wallet) AS agents FROM cnh_ref_bindings").first(),
    db.prepare(
      "SELECT order_id, level, buyer_wallet, agent_wallet, agent_domain, order_vol_usd, plat_fee_micro, rate_bps, comm_micro, status, note, done_day, created_at " +
      "FROM cnh_ref_ledger ORDER BY created_at DESC LIMIT 60"
    ).all(),
    db.prepare(
      "SELECT l.agent_wallet, MAX(l.agent_domain) AS agent_domain, " +
      "COALESCE(SUM(CASE WHEN l.status = 'credited' THEN l.comm_micro ELSE 0 END), 0) AS earned_micro, " +
      "COALESCE(SUM(CASE WHEN l.status = 'credited' THEN 1 ELSE 0 END), 0) AS orders_cnt, " +
      "COALESCE(MAX(f.frozen), 0) AS frozen, COALESCE(MAX(f.verified), 0) AS verified, COALESCE(MAX(f.reason), '') AS freeze_reason " +
      "FROM cnh_ref_ledger l LEFT JOIN cnh_ref_agent_flags f ON f.wallet = l.agent_wallet " +
      "GROUP BY l.agent_wallet ORDER BY earned_micro DESC LIMIT 30"
    ).all(),
    db.prepare("SELECT wallet, frozen, verified, reason, updated_at FROM cnh_ref_agent_flags WHERE frozen = 1 ORDER BY updated_at DESC LIMIT 30").all()
  ]);

  const payouts = rawPayouts.map((p) => {
    const chk = precheckById[p.id] || null;
    return {
      id: p.id,
      agentWallet: p.agent_wallet,
      agentDomain: p.agent_domain || "",
      amountDai: microToDai(p.amount_micro),
      amountMicro: Number(p.amount_micro || 0),
      status: p.status,
      txHash: p.tx_hash || "",
      adminNote: p.admin_note || "",
      createdAt: Number(p.created_at || 0),
      paidAt: Number(p.paid_at || 0),
      payable: p.status === "pending" ? !!(chk && chk.payable) : false,
      riskWarn: chk ? chk.reason : "",
      hasIdentityFp: chk ? chk.hasIdentityFp : false,
      distinctBuyers: chk ? chk.distinctBuyers : 0
    };
  });

  const totalCredited = Number((kpiLed && kpiLed.total_credited) || 0);
  const totalPaid = Number((kpiPay && kpiPay.paid_micro) || 0);
  const totalPending = Number((kpiPay && kpiPay.pending_micro) || 0);

  return {
    stats: {
      totalBindings: Number((bindCnt && bindCnt.c) || 0),
      activeAgents: Number((bindCnt && bindCnt.agents) || 0),
      totalCreditedDai: microToDai(totalCredited),
      l1CreditedDai: microToDai((kpiLed && kpiLed.l1_credited) || 0),
      l2CreditedDai: microToDai((kpiLed && kpiLed.l2_credited) || 0),
      creditedCount: Number((kpiLed && kpiLed.credited_cnt) || 0),
      blockedSelfCount: Number((kpiLed && kpiLed.blocked_self_cnt) || 0),
      pendingCount: Number((kpiPay && kpiPay.pending_cnt) || 0),
      pendingDai: microToDai(totalPending),
      paidCount: Number((kpiPay && kpiPay.paid_cnt) || 0),
      paidDai: microToDai(totalPaid),
      unpaidLiabilityDai: microToDai((liabRow && liabRow.liab_micro) || 0)
    },
    payouts,
    ledger: ((ledgerRes && ledgerRes.results) || []).map((r) => ({
      orderId: r.order_id,
      level: Number(r.level),
      buyerWallet: r.buyer_wallet,
      agentWallet: r.agent_wallet,
      agentDomain: r.agent_domain || "",
      orderVolUsd: Number(r.order_vol_usd || 0),
      platFeeDai: microToDai(r.plat_fee_micro),
      rateBps: Number(r.rate_bps || 0),
      commDai: microToDai(r.comm_micro),
      status: r.status,
      note: r.note || "",
      doneDay: r.done_day || "",
      createdAt: Number(r.created_at || 0)
    })),
    agents: ((agentsRes && agentsRes.results) || []).map((a) => ({
      wallet: a.agent_wallet,
      domain: a.agent_domain || "",
      earnedDai: microToDai(a.earned_micro),
      orders: Number(a.orders_cnt || 0),
      frozen: Number(a.frozen) === 1,
      verified: Number(a.verified) === 1,
      freezeReason: a.freeze_reason || ""
    })),
    frozenList: ((flagsRes && flagsRes.results) || []).map((f) => ({
      wallet: f.wallet,
      reason: f.reason || "",
      updatedAt: Number(f.updated_at || 0)
    }))
  };
}
