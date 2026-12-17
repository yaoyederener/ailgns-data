// 💴 币种直转人民币 API（Anubis 链 DAI / AiLGNS / LGNS 一键直兑 + BAXS 外部 USDT 充币）
//   GET  /api/cnh[?order=CNH-...&orders=id1,id2&a=0x...]
//        → 公开返回：实时 Anubis 链币价（DAI / AiLGNS / LGNS）、通道配置、HKT 换汇窗口 + 客户本人脱敏单据
//        → 携带管理口令（x-key / key，admin=1）：返回完整未脱敏订单列表、D1 机器人实时状态与急停开关
//        → 携带机器人密钥（仅限 x-key 请求头，bot=1）：按 D1 cnh_active_orders SQL 状态过滤分页拉取待打款/处理中订单（永不截断）
//   POST /api/cnh
//        action: "create"              → 创建直转人民币订单，拦截被盗/黑客黑名单，登记至 D1 活跃队列
//        action: "verify_anubis"       → 直连 Anubis RPC 核验 ERC-20 Transfer 真实到账金额并推进至 usdt_received（防重放）
//        action: "submit_tx"           → 外部链 USDT 提交/更新转账哈希（防重放；ANUBIS 自动链上核验）
//        action: "bot_claim"           → D1 PRIMARY KEY 原子租约认领（严禁同节点重入、读错即 fail-closed）
//        action: "bot_mark_submitting" → D1 单条原子 SQL 不可逆提交锁（同时校验急停/熔断位，杜绝 TOCTOU 与双付）
//        action: "bot_update"          → D1 严格单调更新（仅允许已锁定 submitting 订单写唯一 FO 号并按整数分校验推进至 done，终态不可篡改，幂等重试自动修复 KV 镜像）
//        action: "bot_sync_rate"       → 熔断优先独立落盘；遥测写独立表 cnh_bot_telemetry，绝不覆盖急停位或 K_CFG；双汇率同批校验并锚定站长基准 ±3%
//        action: "bot_alert"           → D1 原子计数限频的机器人告警转发
//        action: "admin_cfg"           → 站长配置 Anubis 直收钱包、BAXS 充币地址、基准汇率与上下限（严格基于 admin K_CFG，不污染基准）
//        action: "admin_status"        → 站长推进订单状态（人工 baxs_processing 与终态均通过 D1 原子互斥锁 fail-closed 协同防双付）
//        action: "admin_unlock_stuck"  → 站长人工核对 BAXS 流水确认未打款后，按原状态条件原子释放卡死的 submitting 锁
//        action: "admin_bot_pause"     → 站长独享原子写 D1 cnh_bot_ctrl 远程急停 / 恢复并记录显式 reset_at 解除熔断

import { rpcFetch } from "../../lib/rpcfetch.js";
import { RPCS } from "../../lib/teamlib.js";
import { pushInbox } from "../../lib/inbox.js";
import { alertOwner } from "../../lib/alert.js";
import { getRefundBlockInfo } from "../../lib/flagged.js";
import { recoverAddress } from "../../lib/evmsig.js";
import {
  ANUBIS_TOKENS,
  ANUBIS_TOKEN_LIST,
  CNH_NETS,
  CNH_BANKS,
  CNH_STATUS_META,
  normalizeCfg,
  normalizeAsset,
  isValidAnubisAsset,
  calcAssetQuote,
  getCnhFxWindow,
  isValidNet,
  isValidDepositAddr,
  isValidChainTx,
  normalizeChainTx,
  validateRecipient,
  maskOrderPublic,
  sanitizePublicCnhText,
  makeOrderId,
  buildCnhOrderSignText,
  round2,
  round6
} from "../../lib/cnh.js";

const T_XFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const K_CFG = "cnh:cfg:v1";
const K_IDX = "cnh:idx:v1";
const K_ORD = (id) => "cnh:o:" + id;
const K_TX = (net, tx) => "cnh:tx:" + net + ":" + tx;

const RE_ORDER_ID = /^CNH-\d{8}-[A-Z0-9]{4,8}$/;
const RE_FO_REF = /^FO[A-Z0-9]{8,24}$/;
const RE_PAID_STATUS = /^(Bank Paid Out|Completed|Paid Out)$/i;

const low = (s) => String(s || "").toLowerCase();
const isAddr = (s) => /^0x[0-9a-f]{40}$/.test(low(s));
const padTopic = (a) => "0x" + low(a).replace(/^0x/, "").padStart(64, "0");
const padCall = (a) => low(a).replace(/^0x/, "").padStart(64, "0");
const cleanId = (s, max) => String(s || "").trim().replace(/[^a-zA-Z0-9._:-]/g, "").slice(0, max || 48);
const isReservedWorkerId = (w) => low(w) === "admin";
const clampBal = (v) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return 0;
  return round2(Math.min(1e9, n));
};
const toFen = (v) => {
  if (v === null || v === undefined || typeof v === "boolean" || typeof v === "object") return -1;
  const s = String(v).trim();
  if (!s || !/^\d+(?:\.\d{1,6})?$/.test(s)) return -1;
  const n = Number(s);
  if (!Number.isFinite(n) || n < 0 || n > 1e9) return -1;
  const f = Math.round(n * 100);
  return Number.isSafeInteger(f) ? f : -1;
};
const fromFen = (f) => Math.round(Number(f) || 0) / 100;

const J = (o, s) => new Response(JSON.stringify(o), {
  status: s || 200,
  headers: { "content-type": "application/json", "cache-control": "no-store" }
});

// 固定长度 SHA-256 常数时间密钥比对（不泄露密钥长度与时序）
async function safeEq(a, b) {
  const s1 = String(a || ""), s2 = String(b || "");
  if (!s1 || !s2) return false;
  const enc = new TextEncoder();
  const [h1, h2] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(s1)),
    crypto.subtle.digest("SHA-256", enc.encode(s2))
  ]);
  const b1 = new Uint8Array(h1), b2 = new Uint8Array(h2);
  let diff = 0;
  for (let i = 0; i < b1.length; i++) diff |= b1[i] ^ b2[i];
  return diff === 0;
}

async function keyOk(env, k) {
  if (!k) return false;
  const [a, b] = await Promise.all([
    env.FEEDBACK_KEY ? safeEq(env.FEEDBACK_KEY, k) : Promise.resolve(false),
    env.BACKUP_KEY ? safeEq(env.BACKUP_KEY, k) : Promise.resolve(false)
  ]);
  return a || b;
}

async function sha256Hex(s) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(s || "")));
  return Array.from(new Uint8Array(buf), (x) => x.toString(16).padStart(2, "0")).join("");
}

async function botKeyOk(env, k) {
  if (!k) return false;
  if (env.CNH_BOT_KEY && await safeEq(env.CNH_BOT_KEY, k)) return true;
  const hCfg = String(env.CNH_BOT_KEY_SHA256 || "").trim().toLowerCase();
  if (/^[0-9a-f]{64}$/.test(hCfg)) {
    const hIn = await sha256Hex("ailgns-cnh-bot-v1:" + String(k));
    if (await safeEq(hCfg, hIn)) return true;
  }
  return keyOk(env, k);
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

async function getAnubisPrices(kv) {
  let ailPx = 0;
  let lgnsPx = 0;
  try {
    if (kv) {
      const [kc, mkt] = await Promise.all([
        kv.get("kc:1m:v2", "json").catch(() => null),
        kv.get("ave:mkt:v3", "json").catch(() => null)
      ]);
      if (kc && Number(kc.cur) > 10 && Number(kc.cur) < 1e6) ailPx = round6(Number(kc.cur));
      const toks = mkt && Array.isArray(mkt.tokens) ? mkt.tokens : [];
      for (const t of toks) {
        const sym = String((t && t.sym) || "").toUpperCase();
        const px = Number((t && t.px) || 0);
        if (!ailPx && sym === "AILGNS" && px > 10 && px < 1e6) ailPx = round6(px);
        if (!lgnsPx && sym === "LGNS" && px > 0.001 && px < 1000) lgnsPx = round6(px);
      }
    }
  } catch (e) {}

  if (!ailPx) {
    try {
      const [bDai, bAil] = await Promise.all([
        rpc("eth_call", [{ to: ANUBIS_TOKENS.DAI.addr, data: "0x70a08231" + padCall(ANUBIS_TOKENS.AiLGNS.pool) }, "latest"]),
        rpc("eth_call", [{ to: ANUBIS_TOKENS.AiLGNS.addr, data: "0x70a08231" + padCall(ANUBIS_TOKENS.AiLGNS.pool) }, "latest"])
      ]);
      const u = Number(BigInt(bDai || "0x0")) / 1e18;
      const a = Number(BigInt(bAil || "0x0")) / 1e18;
      if (u > 0 && a > 0) ailPx = round6(u / a);
    } catch (e) {}
  }
  if (!lgnsPx) {
    try {
      const [bDai, bLg] = await Promise.all([
        rpc("eth_call", [{ to: ANUBIS_TOKENS.DAI.addr, data: "0x70a08231" + padCall(ANUBIS_TOKENS.LGNS.pool) }, "latest"]),
        rpc("eth_call", [{ to: ANUBIS_TOKENS.LGNS.addr, data: "0x70a08231" + padCall(ANUBIS_TOKENS.LGNS.pool) }, "latest"])
      ]);
      const u = Number(BigInt(bDai || "0x0")) / 1e18;
      const l = Number(BigInt(bLg || "0x0")) / 1e9;
      if (u > 0 && l > 0) lgnsPx = round6(u / l);
    } catch (e) {}
  }

  return { DAI: 1, AiLGNS: ailPx, LGNS: lgnsPx, USDT: 1, updatedAt: Date.now() };
}

// strict=true 用于资金路径（下单与到账核验）：KV 读取异常或数据结构非法直接抛错（fail-closed 503），绝不静默放行！
async function loadBlacklist(kv, strict) {
  if (!kv) {
    if (strict) throw new Error("TEAM_KV 未配置");
    return {};
  }
  try {
    const m = await kv.get("lpmatch:blacklist", "json");
    if (m === null) return {};
    if (typeof m !== "object" || Array.isArray(m)) {
      if (strict) throw new Error("黑名单数据结构非法");
      return {};
    }
    return m;
  } catch (e) {
    if (strict) throw e;
    return {};
  }
}

// 严格读取站长基准配置（strict=true 时存储故障直接抛错，不退回默认值）
async function loadAdminCfg(kv, strict) {
  if (!kv) return normalizeCfg(null);
  try {
    const saved = await kv.get(K_CFG, "json");
    return normalizeCfg(saved);
  } catch (e) {
    if (strict) throw e;
    return normalizeCfg(null);
  }
}

// 校验两条汇率是否同批合格，且单腿与连乘综合汇率均严格落在站长基准 ±3% 锚定带内
function ratesWithinAnchor(u2u, u2c, base) {
  if (!Number.isFinite(u2u) || !Number.isFinite(u2c)) return false;
  if (u2u < 0.95 || u2u > 1.05 || u2c < 6.0 || u2c > 8.2) return false;
  if (Math.abs(u2u - base.usdtToUsd) / Math.max(0.01, base.usdtToUsd) > 0.03) return false;
  if (Math.abs(u2c - base.usdToCnh) / Math.max(0.01, base.usdToCnh) > 0.03) return false;
  const baseProd = base.usdtToUsd * base.usdToCnh;
  if (Math.abs(u2u * u2c - baseProd) / Math.max(0.01, baseProd) > 0.03) return false;
  return true;
}

async function loadEffectiveCfg(kv, db, strictAdmin) {
  const base = await loadAdminCfg(kv, strictAdmin);
  if (!db) return base;
  try {
    const tel = await db.prepare("SELECT rate_u2u, rate_u2c, rate_updated_at FROM cnh_bot_telemetry WHERE id = 1").first();
    if (!tel || !(Number(tel.rate_updated_at) > 0) || (Date.now() - Number(tel.rate_updated_at)) > 15 * 60e3) {
      return base;
    }
    const u2u = Number(tel.rate_u2u), u2c = Number(tel.rate_u2c);
    if (!ratesWithinAnchor(u2u, u2c, base)) return base;
    return normalizeCfg(Object.assign({}, base, { usdtToUsd: round6(u2u), usdToCnh: round6(u2c) }));
  } catch (e) {
    return base;
  }
}

async function loadIndex(kv) {
  if (!kv) return [];
  const idx = await kv.get(K_IDX, "json").catch(() => null);
  return Array.isArray(idx) ? idx : [];
}

// 读取 D1 强一致控制位 + 遥测（strict=true 时读取失败直接抛异常，绝不 fail-open）
async function readBotState(db, strict) {
  if (!db) {
    if (strict) throw new Error("CNH_DB 未绑定");
    return {
      updatedAt: 0, ctrlUpdatedAt: 0, workerId: "", mode: "dry_run", pausedByAdmin: false, pauseReason: "",
      circuitOpen: false, circuitReason: "", circuitResetAt: 0, workerAOk: false, workerBOk: false,
      baxsBal: { usdt: 0, usd: 0, cnh: 0, cnhFrozen: 0 }, dailyAutoCnh: 0, hourlyAutoCnh: 0, note: ""
    };
  }
  try {
    const [ctrl, tel] = await Promise.all([
      db.prepare("SELECT paused_by_admin, pause_reason, circuit_open, circuit_reason, reset_at, updated_at FROM cnh_bot_ctrl WHERE id = 1").first(),
      db.prepare("SELECT worker_id, mode, worker_a_ok, worker_b_ok, bal_usdt, bal_usd, bal_cnh, bal_cnh_frozen, daily_auto_cnh, hourly_auto_cnh, note, updated_at FROM cnh_bot_telemetry WHERE id = 1").first()
    ]);
    if (strict && !ctrl) throw new Error("cnh_bot_ctrl 控制行缺失");
    const c = ctrl || {}, t = tel || {};
    return {
      updatedAt: Number(t.updated_at || 0),
      ctrlUpdatedAt: Number(c.updated_at || 0),
      workerId: String(t.worker_id || ""),
      mode: t.mode === "live" ? "live" : "dry_run",
      pausedByAdmin: Boolean(Number(c.paused_by_admin || 0)),
      pauseReason: String(c.pause_reason || ""),
      circuitOpen: Boolean(Number(c.circuit_open || 0)),
      circuitReason: String(c.circuit_reason || ""),
      circuitResetAt: Number(c.reset_at || 0),
      workerAOk: Boolean(Number(t.worker_a_ok || 0)),
      workerBOk: Boolean(Number(t.worker_b_ok || 0)),
      baxsBal: {
        usdt: clampBal(t.bal_usdt),
        usd: clampBal(t.bal_usd),
        cnh: clampBal(t.bal_cnh),
        cnhFrozen: clampBal(t.bal_cnh_frozen)
      },
      dailyAutoCnh: clampBal(t.daily_auto_cnh),
      hourlyAutoCnh: clampBal(t.hourly_auto_cnh),
      note: String(t.note || "").slice(0, 240)
    };
  } catch (e) {
    if (strict) throw e;
    return {
      updatedAt: 0, ctrlUpdatedAt: 0, workerId: "", mode: "dry_run", pausedByAdmin: true, pauseReason: "D1 状态读取异常（安全闭锁）",
      circuitOpen: true, circuitReason: "D1 状态读取异常", circuitResetAt: 0, workerAOk: false, workerBOk: false,
      baxsBal: { usdt: 0, usd: 0, cnh: 0, cnhFrozen: 0 }, dailyAutoCnh: 0, hourlyAutoCnh: 0, note: ""
    };
  }
}

function resolveUnlockedStatus(order, lockRow) {
  const prev = lockRow && String(lockRow.prev_status || "");
  if (prev && CNH_STATUS_META[prev] && prev !== "baxs_processing" && prev !== "done" && prev !== "refunded" && prev !== "cancelled") {
    return prev;
  }
  if (order && order.net === "ANUBIS") return order.chainVerified ? "usdt_received" : "pending_usdt";
  return order && order.status === "usdt_received" ? "usdt_received" : "paid_usdt";
}

// 在 D1 原子登记 (net, txHash) -> orderId 唯一归属（ANUBIS 同单唯一索引保护），严格排除活跃租约/已确认外部单/提交与终态，0 冲突副作用
async function claimTxAndQueueD1(db, net, txHash, orderId, status, createdAt, now, repairOnly) {
  if (!db) return { ok: false, status: 503, error: "CNH_DB 未绑定，拒绝登记交易哈希（fail-closed）" };
  const terminal = status === "done" || status === "refunded" || status === "cancelled";
  try {
    // 幂等修复模式（verify_anubis 早返路径）：仅补齐 cnh_tx_claims 归属表，绝不回写业务状态队列或锁行！
    if (repairOnly) {
      const resRep = await db.prepare(
        "INSERT INTO cnh_tx_claims (net, tx_hash, order_id, claimed_at) VALUES (?, ?, ?, ?) " +
        "ON CONFLICT(net, tx_hash) DO UPDATE SET claimed_at = CASE WHEN cnh_tx_claims.claimed_at = excluded.claimed_at THEN excluded.claimed_at + 1 ELSE excluded.claimed_at END " +
        "WHERE cnh_tx_claims.order_id = excluded.order_id"
      ).bind(net, txHash, orderId, now).run();
      if (!resRep || !resRep.meta || resRep.meta.changes !== 1) {
        return { ok: false, status: 409, error: "该笔交易哈希归属与其他订单冲突" };
      }
      return { ok: true };
    }

    const isExternalPreReceive = net !== "ANUBIS" && status !== "usdt_received";
    const lockBlockSql = isExternalPreReceive
      ? "NOT EXISTS (SELECT 1 FROM cnh_locks WHERE order_id = ? AND (state IN ('done', 'refunded', 'cancelled', 'submitting') OR (state = 'claimed' AND expires_at > ?) OR (state = 'unlocked' AND prev_status = 'usdt_received')))"
      : "NOT EXISTS (SELECT 1 FROM cnh_locks WHERE order_id = ? AND (state IN ('done', 'refunded', 'cancelled', 'submitting') OR (state = 'claimed' AND expires_at > ?)))";

    const stmts = [
      terminal
        ? db.prepare(
            "INSERT INTO cnh_tx_claims (net, tx_hash, order_id, claimed_at) VALUES (?, ?, ?, ?) " +
            "ON CONFLICT(net, tx_hash) DO UPDATE SET claimed_at = CASE WHEN cnh_tx_claims.claimed_at = excluded.claimed_at THEN excluded.claimed_at + 1 ELSE excluded.claimed_at END " +
            "WHERE cnh_tx_claims.order_id = excluded.order_id"
          ).bind(net, txHash, orderId, now)
        : db.prepare(
            "INSERT INTO cnh_tx_claims (net, tx_hash, order_id, claimed_at) " +
            "SELECT ?, ?, ?, ? WHERE " + lockBlockSql + " " +
            "ON CONFLICT(net, tx_hash) DO UPDATE SET claimed_at = CASE WHEN cnh_tx_claims.claimed_at = excluded.claimed_at THEN excluded.claimed_at + 1 ELSE excluded.claimed_at END " +
            "WHERE cnh_tx_claims.order_id = excluded.order_id"
          ).bind(net, txHash, orderId, now, orderId, now)
    ];
    if (!terminal) {
      stmts.push(
        db.prepare(
          "INSERT INTO cnh_active_orders (order_id, status, created_at, updated_at) " +
          "SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM cnh_tx_claims WHERE net = ? AND tx_hash = ? AND order_id = ?) " +
          "AND " + lockBlockSql + " " +
          "ON CONFLICT(order_id) DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at"
        ).bind(orderId, status, Number(createdAt || now), now, net, txHash, orderId, orderId, now)
      );
      if (status === "usdt_received") {
        const lockVer = crypto.randomUUID();
        stmts.push(
          db.prepare(
            "UPDATE cnh_locks SET prev_status = 'usdt_received', op_ver = ?, updated_at = ? " +
            "WHERE order_id = ? AND state = 'unlocked' AND COALESCE(baxs_ref, '') = '' " +
            "AND EXISTS (SELECT 1 FROM cnh_tx_claims WHERE net = ? AND tx_hash = ? AND order_id = ?)"
          ).bind(lockVer, now, orderId, net, txHash, orderId)
        );
      } else if (status === "paid_usdt" && net !== "ANUBIS") {
        const lockVer = crypto.randomUUID();
        stmts.push(
          db.prepare(
            "UPDATE cnh_locks SET prev_status = 'paid_usdt', op_ver = ?, updated_at = ? " +
            "WHERE order_id = ? AND state = 'unlocked' AND prev_status = 'pending_usdt' AND COALESCE(baxs_ref, '') = '' " +
            "AND EXISTS (SELECT 1 FROM cnh_tx_claims WHERE net = ? AND tx_hash = ? AND order_id = ?)"
          ).bind(lockVer, now, orderId, net, txHash, orderId)
        );
      }
    }
    const results = await db.batch(stmts);
    const res1 = results[0];
    if (!res1 || !res1.meta || res1.meta.changes !== 1) {
      const owner = await db.prepare("SELECT order_id FROM cnh_tx_claims WHERE net = ? AND tx_hash = ?").bind(net, txHash).first().catch(() => null);
      if (owner && owner.order_id && owner.order_id !== orderId) {
        return { ok: false, status: 409, error: "该笔交易哈希已绑定过订单 " + owner.order_id + "，不能重复使用" };
      }
      return { ok: false, status: 409, error: "该订单已被认领、确认到账或进入打款/终态，无法登记该交易哈希" };
    }
    if (!terminal && results[1] && results[1].meta && results[1].meta.changes !== 1) {
      return { ok: false, status: 409, error: "该订单已被认领、确认到账或进入打款/终态，无法重新入队" };
    }
    return { ok: true };
  } catch (e) {
    if (/UNIQUE/i.test(String(e))) {
      return { ok: false, status: 409, error: "该 Anubis 订单已绑定过其他到账交易哈希，禁止并发覆盖核验" };
    }
    return { ok: false, status: 503, error: "D1 交易归属登记异常，请稍后重试" };
  }
}

async function syncActiveIndex(db, order, strict) {
  if (!db || !order || !order.id) return;
  const terminal = order.status === "done" || order.status === "refunded" || order.status === "cancelled";
  try {
    if (terminal) {
      await db.prepare("DELETE FROM cnh_active_orders WHERE order_id = ?").bind(order.id).run();
    } else {
      await db.prepare(
        "INSERT INTO cnh_active_orders (order_id, status, created_at, updated_at) VALUES (?, ?, ?, ?) " +
        "ON CONFLICT(order_id) DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at"
      ).bind(order.id, order.status, Number(order.createdAt || Date.now()), Number(order.updatedAt || Date.now())).run();
    }
  } catch (e) {
    if (strict) throw e;
  }
}

// 分批（每批 <=80 个参数，严守 D1 100 参数上限）用 D1 cnh_locks 权威状态覆盖订单视图
async function overlayD1Locks(db, orders, strict, publicOnly) {
  if (!db || !orders || !orders.length) return orders;
  const map = {};
  try {
    const allIds = orders.map((o) => o.id).filter(Boolean);
    for (let i = 0; i < allIds.length; i += 80) {
      const chunk = allIds.slice(i, i + 80);
      const ph = chunk.map(() => "?").join(",");
      const res = await db.prepare("SELECT * FROM cnh_locks WHERE order_id IN (" + ph + ")").bind(...chunk).all();
      for (const r of (res && res.results) || []) map[r.order_id] = r;
    }
  } catch (e) {
    if (strict) throw e;
    return orders;
  }
  for (const o of orders) {
    const lk = map[o.id];
    if (!lk) continue;
    if (lk.state === "done" || lk.state === "refunded" || lk.state === "cancelled") {
      o.status = lk.state;
      if (lk.state === "done" && lk.done_at > 0) o.doneAt = Number(lk.done_at);
    } else if (lk.state === "submitting" && o.status === "usdt_received") {
      o.status = "baxs_processing";
    } else if (lk.state === "claimed" && lk.prev_status === "usdt_received") {
      if (o.status !== "done" && o.status !== "refunded" && o.status !== "cancelled" && o.status !== "baxs_processing") {
        o.status = "usdt_received";
      }
    } else if (lk.state === "unlocked") {
      const authSt = resolveUnlockedStatus(o, lk);
      if (o.status !== "done" && o.status !== "refunded" && o.status !== "cancelled" && o.status !== authSt) {
        o.status = authSt;
      }
      if (!publicOnly && o.status !== "baxs_processing") {
        o.baxsSubmittingAt = 0;
        o.baxsSubmittingBy = "";
        o.baxsStatus = "";
      }
    }
    if (lk.baxs_ref) o.baxsRef = String(lk.baxs_ref);
    if (lk.actual_cnh_fen > 0) o.actualCnh = fromFen(lk.actual_cnh_fen);
    if (!publicOnly) {
      if (lk.op_ver) o.lockOpVer = String(lk.op_ver);
      if (lk.submitting_at > 0 && lk.state !== "unlocked") {
        o.baxsSubmittingAt = Number(lk.submitting_at);
        o.baxsSubmittingBy = String(lk.submitting_by || "");
      }
      if (lk.baxs_status && lk.state !== "unlocked") o.baxsStatus = String(lk.baxs_status);
      if (lk.vision_model && lk.state !== "unlocked") {
        o.visionCheck = { at: Number(lk.submitting_at || lk.updated_at || 0), model: String(lk.vision_model), summary: String(lk.vision_summary || "") };
      }
    }
  }
  return orders;
}

async function saveOrder(kv, db, order, prependIdx, strictActive) {
  await kv.put(K_ORD(order.id), JSON.stringify(order));
  if (prependIdx) {
    const idx = await loadIndex(kv);
    const next = [order.id].concat(idx.filter((x) => x !== order.id)).slice(0, 300);
    await kv.put(K_IDX, JSON.stringify(next));
  }
  await syncActiveIndex(db, order, strictActive);
}

async function loadOrdersByIds(kv, ids) {
  if (!kv || !ids.length) return [];
  const res = await Promise.all(ids.map((id) => kv.get(K_ORD(id), "json").catch(() => null)));
  return res.filter((x) => x && x.id);
}

function buildPublicCfg(cfg, prices, includeAdminAddrs) {
  // 一期仅开放 Anubis 链 DAI 直收，外部公链 USDT 与非 DAI 资产统一标注 ready: false；公开接口不暴露外链充币地址
  const nets = CNH_NETS.map((n) => ({
    id: n.id,
    label: n.label,
    short: n.short,
    badge: n.badge,
    token: n.token,
    eta: n.eta,
    minDeposit: n.minDeposit,
    explorerTx: n.explorerTx,
    depositAddr: includeAdminAddrs ? (cfg.addrs[n.id] || "") : "",
    ready: false
  }));
  const anubisReady = !!(cfg.anubisEnabled && isAddr(cfg.anubisAddr));
  const anubisTokens = ANUBIS_TOKEN_LIST.map((t) => ({
    id: t.id,
    sym: t.sym,
    name: t.name,
    tag: t.tag,
    addr: t.addr,
    dec: t.dec,
    ico: t.ico,
    quick: t.quick,
    priceUsd: Number((prices && prices[t.id]) || t.fixedUsd || 0),
    spreadBps: t.id === "DAI" ? cfg.daiSpreadBps : cfg.tokenSpreadBps,
    ready: anubisReady && t.id === "DAI"
  }));
  return {
    anubisEnabled: cfg.anubisEnabled,
    anubisAddr: cfg.anubisAddr,
    anubisReady,
    anubisTokens,
    daiSpreadBps: cfg.daiSpreadBps,
    tokenSpreadBps: cfg.tokenSpreadBps,
    usdtToUsd: cfg.usdtToUsd,
    cryptoFeeBps: cfg.cryptoFeeBps,
    usdToCnh: cfg.usdToCnh,
    rmbTransferFee: cfg.rmbTransferFee,
    platformFeeBps: cfg.platformFeeBps,
    daiCapBps: cfg.daiCapBps,
    platformCapBps: cfg.platformCapBps,
    minUsdt: cfg.minUsdt,
    minCnh: cfg.minCnh,
    maxUsdt: cfg.maxUsdt,
    addrs: includeAdminAddrs ? cfg.addrs : { TRC20: "", ERC20: "", SOL: "" },
    nets,
    anyUsdtReady: false,
    anyNetReady: anubisReady,
    paused: cfg.paused,
    notice: includeAdminAddrs ? cfg.notice : sanitizePublicCnhText(cfg.notice),
    updatedAt: cfg.updatedAt
  };
}

async function verifyAnubisOrderTx(kv, db, env, cfg, order, rawTx, prices) {
  if (!db) {
    return { ok: false, status: 503, error: "CNH_DB 未绑定，暂停链上到账核验（fail-closed）" };
  }
  if (order.walletVerified !== true || !isAddr(order.wallet)) {
    return { ok: false, status: 403, error: "该订单未绑定经过签名验证的付款钱包，禁止自动入队，请联系客服人工核账" };
  }
  const boundWallet = low(order.wallet);
  if (!isValidChainTx("ANUBIS", rawTx)) {
    return { ok: false, status: 400, error: "请输入有效的 Anubis 链交易哈希（0x 开头 66 位）" };
  }
  const txHash = normalizeChainTx("ANUBIS", rawTx);
  let d1Claim = null;
  try {
    d1Claim = await db.prepare("SELECT order_id FROM cnh_tx_claims WHERE net = 'ANUBIS' AND tx_hash = ?").bind(txHash).first();
  } catch (e) {
    return { ok: false, status: 503, error: "D1 防重放表读取异常，请稍后重试" };
  }
  if (d1Claim && d1Claim.order_id && d1Claim.order_id !== order.id) {
    return { ok: false, status: 409, error: "该笔 Anubis 交易已绑定过订单 " + d1Claim.order_id + "，不能重复使用" };
  }
  let dup = null;
  try {
    dup = await kv.get(K_TX("ANUBIS", txHash));
  } catch (e) {
    return { ok: false, status: 503, recoverableOrderId: order.id, error: "KV 防重放表读取异常，请稍后重试" };
  }
  if (dup && dup !== order.id) {
    return { ok: false, status: 409, error: "该笔 Anubis 交易已绑定过订单 " + dup + "，不能重复使用" };
  }

  const createdAtMs = Number(order.createdAt || 0);
  const rs = order.rateSnap;
  const SNAP_KEYS = ["daiSpreadBps", "tokenSpreadBps", "usdtToUsd", "cryptoFeeBps", "usdToCnh", "rmbTransferFee", "platformFeeBps", "daiCapBps", "platformCapBps", "minUsdt", "minCnh", "maxUsdt"];
  const snapValid = !!(rs && typeof rs === "object" && !Array.isArray(rs) && SNAP_KEYS.every((k) => typeof rs[k] === "number" && Number.isFinite(rs[k])));
  if (!(createdAtMs > 0) || !snapValid) {
    return { ok: false, status: 400, error: "订单缺少完整下单时间或不可变锁价快照（含金额门槛），禁止自动入队，请联系客服人工核账" };
  }

  const assetNorm = normalizeAsset(order.asset);
  if (assetNorm !== "DAI") {
    return { ok: false, status: 400, error: "一期自动核验仅支持 Anubis 链 DAI 订单" };
  }
  const tok = ANUBIS_TOKENS[assetNorm];
  if (!tok) return { ok: false, status: 400, error: "订单币种不支持链上核验" };

  let rc = null;
  for (let i = 0; i < 4; i++) {
    rc = await rpc("eth_getTransactionReceipt", [txHash]).catch(() => null);
    if (rc && rc.blockNumber) break;
    await new Promise((r) => setTimeout(r, 900));
  }
  if (!rc || !rc.blockNumber) {
    return { ok: false, status: 409, error: "交易尚未上链确认，请等待 2–3 秒后点「立即核验到账」重试" };
  }
  if (rc.status !== "0x1") {
    return { ok: false, status: 400, error: "该笔链上交易执行失败（status != 1），未扣款" };
  }

  // 1) 防历史交易重放：读取区块时间戳（严格 0x 十六进制），要求该交易在下单之后（允许 60 秒链上时钟偏差）出块！
  const blk = await rpc("eth_getBlockByNumber", [rc.blockNumber, false]).catch(() => null);
  const tsHex = String((blk && blk.timestamp) || "");
  const blockTsSec = /^0x[0-9a-fA-F]+$/.test(tsHex) ? parseInt(tsHex, 16) : 0;
  if (!(blockTsSec > 0)) {
    return { ok: false, status: 503, error: "暂无法读取交易所在区块时间戳，请稍后重试" };
  }
  const blockTsMs = blockTsSec * 1000;
  if (blockTsMs < createdAtMs - 60e3) {
    return { ok: false, status: 400, error: "该笔链上转账早于下单时间，不能绑定历史交易，请使用本单对应的新转账" };
  }

  // 2) 严格付款人归属绑定：交易发起方 rc.from 与每一条转入专户的 Transfer.from 都必须严格等于已签名的 order.wallet！
  const txSender = isAddr(rc.from) ? low(rc.from) : "";
  if (txSender !== boundWallet) {
    return { ok: false, status: 403, error: "该笔交易的发起钱包与下单签名钱包不一致，拒绝自动入账" };
  }

  const toTopic = padTopic(order.depositAddr);
  let rawSum = 0n;
  const seenFroms = new Set([boundWallet, txSender]);
  for (const lg of rc.logs || []) {
    if (low(lg.address) === tok.addr && lg.topics && lg.topics[0] === T_XFER && low(lg.topics[2]) === toTopic) {
      if (!lg.topics[1] || lg.topics[1].length !== 66) {
        return { ok: false, status: 400, error: "转账日志格式异常，拒绝自动核验" };
      }
      const logFrom = "0x" + low(lg.topics[1]).slice(26);
      if (!isAddr(logFrom) || logFrom !== boundWallet) {
        return { ok: false, status: 403, error: "检测到非下单钱包的转入日志（防他人/混币资金冒领），拒绝自动入账，请联系客服核实" };
      }
      seenFroms.add(logFrom);
      let logVal = 0n;
      try {
        const dHex = String(lg.data || "");
        if (!/^0x[0-9a-fA-F]+$/.test(dHex)) throw new Error("bad hex");
        logVal = BigInt(dHex);
      } catch (e) {
        return { ok: false, status: 400, error: "链上转账金额数据格式异常，拒绝核验" };
      }
      rawSum += logVal;
    }
  }
  if (rawSum <= 0n) {
    return { ok: false, status: 400, error: "未在该笔交易中查到由下单钱包转入官方专户的 " + tok.sym + " 转账记录，请核对地址与币种" };
  }

  // 3) 严格 fail-closed 黑名单读取：遍历下单钱包、交易发起方及所有日志转出方，任一命中即 403，存储故障返回 503！
  let bl;
  try {
    bl = await loadBlacklist(kv, true);
  } catch (e) {
    return { ok: false, status: 503, error: "风控黑名单读取异常，已安全暂停自动核验，请稍后重试" };
  }
  for (const addrChk of seenFroms) {
    if (getRefundBlockInfo(addrChk, bl)) {
      return { ok: false, status: 403, error: "该转出钱包已列入安全冻结/黑客黑名单，禁止通过法币通道兑付，请联系客服核实。" };
    }
  }

  // 4) 金额双向封顶校验（纯 BigInt 交叉相乘精确比对基点比例 [99.0%, 100.5%]，零浮点误差！）
  const orderedAmt = round6(Number(order.orderedAmt || order.tokenAmt || 0));
  if (!(orderedAmt > 0) || !Number.isFinite(orderedAmt)) {
    return { ok: false, status: 400, error: "订单金额无效" };
  }
  const orderedMicro = BigInt(Math.round(orderedAmt * 1e6));
  const orderedWei = orderedMicro * (10n ** 12n); // DAI 18 decimals
  const actualAmt = round6(Number(rawSum / (10n ** 12n)) / 1e6);
  if (!Number.isFinite(actualAmt) || actualAmt <= 0) {
    return { ok: false, status: 400, error: "链上实收金额无效" };
  }
  if (rawSum * 1000n < orderedWei * 990n) {
    return { ok: false, status: 400, error: "链上实收 " + actualAmt + " " + tok.sym + " 少于下单数量 " + orderedAmt + " " + tok.sym + "，请核对后联系客服处理" };
  }
  if (rawSum * 1000n > orderedWei * 1005n) {
    return { ok: false, status: 400, error: "链上实收 " + actualAmt + " " + tok.sym + " 超过下单数量 " + orderedAmt + " " + tok.sym + "，为防风控异常已拦截自动入队，请联系客服人工核账" };
  }

  // 独立留存 4 项对账金额（orderedAmt / actualAmt / creditedAmt / excessAmt），杜绝超付差额失账
  const creditedAmt = round6(Math.min(actualAmt, orderedAmt));
  const excessAmt = round6(Math.max(0, actualAmt - creditedAmt));

  // 5) 严格 30 分钟链上出块锁价有效期（基于不可变 blockTsMs 而非 Date.now()）：
  //    · 链上转账超过 createdAt+30min 直接拒自动入队（杜绝零成本汇率期权）；
  //    · 有效期内 100% 使用订单创建时持久化的不可变 rateSnap（含汇率与下单时金额门槛），
  //      无论后续管理员如何调价或调整 minCnh/maxUsdt，同单同哈希 KV 异常重试均完全确定性幂等可恢复！
  const QUOTE_LOCK_MS = 30 * 60e3;
  if (blockTsMs > createdAtMs + QUOTE_LOCK_MS) {
    return { ok: false, status: 400, error: "该笔链上转账已超出下单后 30 分钟锁价有效期，为防汇率波动争议已停止自动入队，请联系客服人工核账" };
  }
  const snapCfg = normalizeCfg(Object.assign({}, cfg, order.rateSnap));
  const finalQuote = calcAssetQuote("DAI", creditedAmt, { DAI: 1 }, snapCfg);

  // 6) 最终实收报价完整风控复检（按不可变下单门槛 snapCfg 校验，确保已登记到账订单的 KV 镜像修复永不被实时调参卡死！）
  const origCnhCap = Number(order.quote && order.quote.cnhNet || 0);
  if (!Number.isFinite(finalQuote.cnhNet) || !(finalQuote.cnhNet > 0)) {
    return { ok: false, status: 400, error: "最终人民币报价异常，禁止自动入队" };
  }
  if (finalQuote.equivUsdt < snapCfg.minUsdt) {
    return { ok: false, status: 400, error: "实收折合 $" + finalQuote.equivUsdt.toFixed(2) + " 低于下单时最低起兑金额 $" + snapCfg.minUsdt };
  }
  if (finalQuote.equivUsdt > snapCfg.maxUsdt || actualAmt > snapCfg.maxUsdt) {
    return { ok: false, status: 400, error: "实收折合 $" + Math.max(finalQuote.equivUsdt, actualAmt).toFixed(2) + " 超过下单时单笔风控上限 $" + snapCfg.maxUsdt + "，请转人工核账" };
  }
  if (snapCfg.minCnh > 0 && finalQuote.cnhNet < snapCfg.minCnh) {
    return { ok: false, status: 400, error: "实收折合人民币 ¥" + finalQuote.cnhNet.toFixed(2) + " 低于下单时最低起兑 ¥" + snapCfg.minCnh + "，请转人工核账" };
  }
  if (origCnhCap > 0 && finalQuote.cnhNet > origCnhCap + 0.01) {
    return { ok: false, status: 400, error: "最终报价超过下单锁定金额，已安全拦截自动入队" };
  }

  const now = Date.now();
  order.txHash = txHash;
  order.fromAddr = boundWallet;
  order.orderedAmt = orderedAmt;
  order.actualAmt = actualAmt;
  order.creditedAmt = creditedAmt;
  order.excessAmt = excessAmt;
  order.tokenAmt = creditedAmt;
  order.tokenPriceUsd = 1;
  order.usdt = finalQuote.equivUsdt;
  order.quote = finalQuote;
  order.chainVerified = true;
  order.chainBlock = parseInt(rc.blockNumber, 16);
  order.status = "usdt_received";
  order.txSubmittedAt = now;
  order.updatedAt = now;
  if (excessAmt > 0) {
    const exNote = "含超付差额 " + excessAmt + " DAI（实收 " + actualAmt + " / 计价 " + creditedAmt + "，需人工核账退回）";
    order.adminNote = order.adminNote ? (order.adminNote + "；" + exNote) : exNote;
  }

  // 严格顺序 + D1 原子 CAS 串行化写入（杜绝并发核验 A/B 交错覆盖已推进至 baxs_processing/done 的 KV 镜像）：
  // 1) D1 首次 INSERT OR IGNORE 仅允许唯一胜出请求占有写 KV 镜像权；并发重复请求看到 <5s 内已有同单登记即拒绝写 KV；
  //    超过 5s 的真实 KV 失败重试需通过 D1 claimed_at CAS + cnh_locks 未认领/非终态校验获得唯一修复权；
  // 2) 写 KV K_ORD 前再次复读 D1 cnh_locks 与最新 KV 订单，确认未推进至履约/终态后再落盘（失败返回 503 + recoverableOrderId）。
  let claimMode = "fresh";
  try {
    const lockBlockSql = "NOT EXISTS (SELECT 1 FROM cnh_locks WHERE order_id = ? AND (state IN ('done', 'refunded', 'cancelled', 'submitting') OR (state = 'claimed' AND expires_at > ?)))";
    const insRes = await db.prepare(
      "INSERT INTO cnh_tx_claims (net, tx_hash, order_id, claimed_at) " +
      "SELECT 'ANUBIS', ?, ?, ? WHERE " + lockBlockSql + " " +
      "ON CONFLICT(net, tx_hash) DO NOTHING"
    ).bind(txHash, order.id, now, order.id, now).run();
    if (!insRes || !insRes.meta || insRes.meta.changes !== 1) {
      const existing = await db.prepare("SELECT order_id, claimed_at FROM cnh_tx_claims WHERE net = 'ANUBIS' AND tx_hash = ?").bind(txHash).first();
      if (existing && existing.order_id && existing.order_id !== order.id) {
        return { ok: false, status: 409, error: "该笔交易哈希已绑定过订单 " + existing.order_id + "，不能重复使用" };
      }
      if (!existing || existing.order_id !== order.id) {
        return { ok: false, status: 409, error: "该订单已被认领、确认到账或进入打款/终态，无法登记该交易哈希" };
      }
      // 同单同哈希已存在：检查最新 KV 与 D1 锁，避免并发请求覆盖已推进状态
      const [freshOrd, curLock] = await Promise.all([
        kv.get(K_ORD(order.id), "json").catch(() => null),
        db.prepare("SELECT state, expires_at, prev_status FROM cnh_locks WHERE order_id = ?").bind(order.id).first()
      ]);
      if (curLock && (curLock.state === "submitting" || curLock.state === "done" || curLock.state === "refunded" || curLock.state === "cancelled" || (curLock.state === "claimed" && Number(curLock.expires_at) > now))) {
        return { ok: false, status: 409, error: "该订单已被认领、确认到账或进入打款/终态，禁止旧核验覆盖" };
      }
      if (freshOrd && freshOrd.chainVerified && freshOrd.status !== "pending_usdt") {
        return { ok: true, order: freshOrd };
      }
      const prevClaimedAt = Number(existing.claimed_at || 0);
      if (now - prevClaimedAt < 5000) {
        return { ok: false, status: 409, recoverableOrderId: order.id, error: "链上到账正在并发同步中，请 5 秒后刷新或重试" };
      }
      // 超过 5 秒的 KV 失败恢复：通过 claimed_at CAS 原子租约确保同一时刻仅 1 个恢复请求可写 K_ORD
      const casRes = await db.prepare(
        "UPDATE cnh_tx_claims SET claimed_at = ? WHERE net = 'ANUBIS' AND tx_hash = ? AND order_id = ? AND claimed_at = ? AND " + lockBlockSql
      ).bind(now, txHash, order.id, prevClaimedAt, order.id, now).run();
      if (!casRes || !casRes.meta || casRes.meta.changes !== 1) {
        return { ok: false, status: 409, recoverableOrderId: order.id, error: "订单核验状态正在并发同步，请稍后刷新核对" };
      }
      claimMode = "cas_repair";
    }
    const qRes = await db.prepare(
      "INSERT INTO cnh_active_orders (order_id, status, created_at, updated_at) " +
      "SELECT ?, 'usdt_received', ?, ? WHERE EXISTS (SELECT 1 FROM cnh_tx_claims WHERE net = 'ANUBIS' AND tx_hash = ? AND order_id = ? AND claimed_at = ?) " +
      "AND " + lockBlockSql + " " +
      "ON CONFLICT(order_id) DO UPDATE SET status = 'usdt_received', updated_at = excluded.updated_at " +
      "WHERE cnh_active_orders.status IN ('pending_usdt', 'paid_usdt', 'usdt_received')"
    ).bind(order.id, createdAtMs, now, txHash, order.id, now, order.id, now).run();
    if (!qRes || !qRes.meta || qRes.meta.changes !== 1) {
      return { ok: false, status: 409, error: "该订单在入队瞬间已被认领或进入打款/终态，已安全阻止覆盖" };
    }
  } catch (e) {
    if (/UNIQUE/i.test(String(e))) {
      return { ok: false, status: 409, error: "该 Anubis 订单已绑定过其他到账交易哈希，禁止并发覆盖核验" };
    }
    return { ok: false, status: 503, recoverableOrderId: order.id, error: "D1 交易归属原子登记异常，请稍后重试" };
  }

  // 写 KV 镜像前最终复读 D1 权威锁与最新 KV 状态（绝不覆写已进入 baxs_processing / done / refunded / cancelled 的订单！）
  try {
    const [postLock, freshKv] = await Promise.all([
      db.prepare("SELECT state, expires_at, prev_status FROM cnh_locks WHERE order_id = ?").bind(order.id).first(),
      kv.get(K_ORD(order.id), "json")
    ]);
    if (postLock && (postLock.state === "submitting" || postLock.state === "done" || postLock.state === "refunded" || postLock.state === "cancelled" || (postLock.state === "claimed" && Number(postLock.expires_at) > Date.now()))) {
      return { ok: false, status: 409, error: "订单已被打款引擎认领或推进至终态，已跳过旧镜像覆盖" };
    }
    if (freshKv && (freshKv.status === "baxs_processing" || freshKv.status === "done" || freshKv.status === "refunded" || freshKv.status === "cancelled")) {
      return { ok: false, status: 409, error: "订单状态已推进至 " + freshKv.status + "，已跳过旧镜像覆盖" };
    }
    await kv.put(K_TX("ANUBIS", txHash), order.id);
    await kv.put(K_ORD(order.id), JSON.stringify(order));
  } catch (e) {
    return {
      ok: false,
      status: 503,
      recoverableOrderId: order.id,
      error: "链上到账已安全登记至 D1（" + claimMode + "），KV 镜像写入临时异常，请点击「立即核验到账」重试同步（绝不重复扣款）"
    };
  }
  // 仅在 KV 镜像落盘成功后同步更新 unlocked 锁行 prev_status，绝不在 KV 失败前提前自锁重试路径
  try {
    const lockVer = crypto.randomUUID();
    await db.prepare(
      "UPDATE cnh_locks SET prev_status = 'usdt_received', op_ver = ?, updated_at = ? " +
      "WHERE order_id = ? AND state = 'unlocked' AND COALESCE(baxs_ref, '') = '' " +
      "AND EXISTS (SELECT 1 FROM cnh_tx_claims WHERE net = 'ANUBIS' AND tx_hash = ? AND order_id = ?)"
    ).bind(lockVer, Date.now(), order.id, txHash, order.id).run();
  } catch (e) {}

  try {
    const fx = getCnhFxWindow(now);
    const msg = "✅ Anubis 链上已自动核验到账 · " + order.id + "\n" +
      "实收：" + actualAmt + " " + tok.sym + (excessAmt > 0 ? ("（计价 " + creditedAmt + "，⚠️ 超付差额 " + excessAmt + " DAI 需核账）") : "") +
      "（折合 $" + finalQuote.equivUsdt.toFixed(2) + "）→ 预计打款 ¥" + finalQuote.cnhNet.toFixed(2) + " CNH\n" +
      "银行：" + (order.recipient ? order.recipient.bankName : "—") + " · 区块 #" + order.chainBlock + " · " + (fx.open ? "实时出金时段" : "排队中（下个工作日 09:30 出金）") + "\n" +
      "资产已进 Anubis 专户，等待后台合规出金。";
    await alertOwner(env, kv, "cnh:anubis:" + order.id, 300, msg, "#/cnh/admin", true);
  } catch (e) {}

  return { ok: true, order };
}

export async function onRequestGet({ request, env }) {
  const kv = env.TEAM_KV;
  const db = env.CNH_DB || null;
  if (!kv) return J({ ok: false, error: "KV 未配置" }, 500);

  const url = new URL(request.url);
  const hdrKey = request.headers.get("x-key") || "";
  const wantAdmin = url.searchParams.get("admin") === "1";
  const wantBot = url.searchParams.get("bot") === "1";

  if (wantAdmin && !(await keyOk(env, hdrKey))) return J({ ok: false, error: "管理口令不对（仅限 x-key 请求头）" }, 403);
  if (wantBot && !(await botKeyOk(env, hdrKey))) return J({ ok: false, error: "机器人密钥不对（仅限 x-key 请求头）" }, 403);

  const [effCfg, prices] = await Promise.all([loadEffectiveCfg(kv, db, false), getAnubisPrices(kv)]);
  const fxWindow = getCnhFxWindow(Date.now());
  const pubCfg = buildPublicCfg(effCfg, prices);

  // Mac mini 7×24 自动引擎：SQL 内严格过滤可操作状态 + 稳定游标分页（绝不被 pending_usdt 饿死）
  if (wantBot) {
    if (!db) return J({ ok: false, error: "CNH_DB 未绑定，拒绝运行机器人拉单" }, 503);
    // 隔离收码通道：仅允许已鉴权机器人读取本人最新未消费的 BAXS 验证码（10 分钟内有效）
    const otpRole = String(url.searchParams.get("otp") || "").trim().toLowerCase();
    if (otpRole) {
      if (!(await botKeyOk(env, hdrKey))) return J({ ok: false, error: "机器人密钥不对（仅限 x-key 请求头）" }, 403);
      if (otpRole !== "payer_a" && otpRole !== "auditor_b") {
        return J({ ok: false, error: "otp 角色无效" }, 400);
      }
      const rawSince = Number(url.searchParams.get("since"));
      const nowMs = Date.now();
      const minTs = Math.max(nowMs - 10 * 60e3, Number.isFinite(rawSince) && rawSince > 0 ? Math.floor(rawSince) : 0);
      try {
        const row = await db.prepare(
          "SELECT role, code, kind, subject, sender, received_at, confirm_url FROM cnh_email_otp " +
          "WHERE role = ? AND consumed_at = 0 AND received_at >= ? AND (code != '' OR confirm_url != '') " +
          "ORDER BY received_at DESC LIMIT 1"
        ).bind(otpRole, minTs).first();
        return J({
          ok: true,
          otp: row ? {
            role: String(row.role),
            code: String(row.code || ""),
            kind: String(row.kind || ""),
            subject: String(row.subject || ""),
            sender: String(row.sender || ""),
            receivedAt: Number(row.received_at || 0),
            confirmUrl: String(row.confirm_url || "")
          } : null,
          now: nowMs
        });
      } catch (e) {
        return J({ ok: false, error: "D1 验证码读取异常" }, 503);
      }
    }
    const rawCurAt = Number(url.searchParams.get("cursorAt"));
    const curAt = Number.isFinite(rawCurAt) && rawCurAt > 0 ? Math.floor(rawCurAt) : 0;
    const curId = String(url.searchParams.get("cursorId") || "").trim().toUpperCase();
    const rawLimit = Number(url.searchParams.get("limit"));
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(100, Math.max(10, Math.round(rawLimit))) : 80;

    let botState, activeRows;
    try {
      const q = (curAt > 0 && RE_ORDER_ID.test(curId))
        ? db.prepare(
            "SELECT order_id, created_at FROM cnh_active_orders " +
            "WHERE status IN ('usdt_received', 'baxs_processing', 'paid_usdt') " +
            "AND (created_at > ? OR (created_at = ? AND order_id > ?)) " +
            "ORDER BY created_at ASC, order_id ASC LIMIT ?"
          ).bind(curAt, curAt, curId, limit).all()
        : db.prepare(
            "SELECT order_id, created_at FROM cnh_active_orders " +
            "WHERE status IN ('usdt_received', 'baxs_processing', 'paid_usdt') " +
            "ORDER BY created_at ASC, order_id ASC LIMIT ?"
          ).bind(limit).all();
      [botState, activeRows] = await Promise.all([readBotState(db, true), q]);
    } catch (e) {
      return J({ ok: false, error: "D1 读取失败（安全闭锁）" }, 503);
    }

    const rows = (activeRows && activeRows.results) || [];
    const ids = rows.map((r) => r.order_id);
    // 首页（无游标）额外兼容历史迁移前的近 40 笔 KV 索引，避免迁移窗口漏单
    if (curAt === 0 && !curId) {
      const idx = await loadIndex(kv);
      const seen = new Set(ids);
      for (const oid of idx.slice(0, 40)) {
        if (!seen.has(oid)) { ids.push(oid); seen.add(oid); }
      }
    }
    const all = await loadOrdersByIds(kv, ids);
    try {
      await overlayD1Locks(db, all, true, false);
    } catch (e) {
      return J({ ok: false, error: "D1 锁覆盖读取失败（安全闭锁）" }, 503);
    }
    const actionable = all.filter((x) =>
      x.status === "usdt_received" || x.status === "baxs_processing" || x.status === "paid_usdt"
    );
    const last = rows.length === limit ? rows[rows.length - 1] : null;
    return J({
      ok: true,
      now: Date.now(),
      cfg: pubCfg,
      prices,
      fxWindow,
      botState,
      nextCursor: last ? { cursorAt: Number(last.created_at), cursorId: String(last.order_id) } : null,
      orders: actionable
    });
  }

  // 站长后台：管理配置表单严格回填站长基准 K_CFG（防止机器人遥测汇率反向污染基准价）
  if (wantAdmin) {
    const [adminBase, idx, botState] = await Promise.all([loadAdminCfg(kv, false), loadIndex(kv), readBotState(db, false)]);
    const orders = await loadOrdersByIds(kv, idx.slice(0, 120));
    await overlayD1Locks(db, orders, false, false);
    const stats = {
      total: orders.length,
      pending: orders.filter((x) => x.status === "pending_usdt" || x.status === "paid_usdt" || x.status === "usdt_received" || x.status === "baxs_processing").length,
      done: orders.filter((x) => x.status === "done").length,
      doneUsdt: round2(orders.filter((x) => x.status === "done").reduce((s, x) => s + Number(x.usdt || 0), 0)),
      doneCnh: round2(orders.filter((x) => x.status === "done").reduce((s, x) => s + Number(x.actualCnh || (x.quote && x.quote.cnhNet) || 0), 0))
    };
    return J({
      ok: true,
      now: Date.now(),
      cfg: buildPublicCfg(adminBase, prices, true),
      effectiveCfg: pubCfg,
      prices,
      fxWindow,
      botState,
      banks: CNH_BANKS,
      statusMeta: CNH_STATUS_META,
      stats,
      orders
    });
  }

  // 客户测试页：仅返回查询的本人脱敏单据（严格先合并公开安全字段，再走 maskOrderPublic 白名单）
  const qIds = [];
  const one = String(url.searchParams.get("order") || "").trim().toUpperCase();
  if (RE_ORDER_ID.test(one)) qIds.push(one);
  const many = String(url.searchParams.get("orders") || "").trim();
  if (many) {
    for (const raw of many.split(",").slice(0, 20)) {
      const id = raw.trim().toUpperCase();
      if (RE_ORDER_ID.test(id) && qIds.indexOf(id) < 0) qIds.push(id);
    }
  }

  let myOrders = [];
  if (qIds.length) myOrders = await loadOrdersByIds(kv, qIds);
  const wallet = low(url.searchParams.get("a") || "");
  if (isAddr(wallet)) {
    const idx = await loadIndex(kv);
    const recent = await loadOrdersByIds(kv, idx.slice(0, 60));
    for (const o of recent) {
      if ((low(o.wallet) === wallet || low(o.fromAddr) === wallet) && !myOrders.some((x) => x.id === o.id)) {
        myOrders.push(o);
      }
    }
  }
  await overlayD1Locks(db, myOrders, false, true);
  myOrders.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

  return J({
    ok: true,
    now: Date.now(),
    cfg: pubCfg,
    prices,
    fxWindow,
    banks: CNH_BANKS,
    statusMeta: CNH_STATUS_META,
    orders: myOrders.slice(0, 20).map(maskOrderPublic)
  });
}

export async function onRequestPost({ request, env }) {
  const kv = env.TEAM_KV;
  const db = env.CNH_DB || null;
  if (!kv) return J({ ok: false, error: "KV 未配置" }, 500);
  let b = null;
  try { b = await request.json(); } catch (e) { return J({ ok: false, error: "请求体不是有效 JSON" }, 400); }
  if (!b || typeof b !== "object" || Array.isArray(b)) {
    return J({ ok: false, error: "请求体必须是 JSON 对象" }, 400);
  }

  const action = String(b.action || "");
  const hdrKey = request.headers.get("x-key") || "";

  // 1) 创建直转人民币订单（一期强制 Anubis DAI + EIP-191 钱包归属签名 + D1 必选 + 严格黑名单 fail-closed）
  if (action === "create") {
    if (!db) return J({ ok: false, error: "CNH_DB 未绑定，暂停接单（fail-closed）" }, 503);
    let cfg;
    try { cfg = await loadEffectiveCfg(kv, db, true); } catch (e) { return J({ ok: false, error: "配置存储读取异常，请稍后重试" }, 503); }
    if (cfg.paused) return J({ ok: false, error: "通道当前已暂停接单，请稍后再试" }, 403);
    const net = String(b.net || "").toUpperCase();
    if (!isValidNet(net)) return J({ ok: false, error: "不支持的网络类型" }, 400);
    if (net !== "ANUBIS") {
      return J({ ok: false, error: "一期合规出金通道仅开放 Anubis 链 DAI 直收，暂不接收外部公链 USDT，杜绝外部黑 U 风险" }, 400);
    }
    if (!cfg.anubisEnabled || !isAddr(cfg.anubisAddr)) {
      return J({ ok: false, error: "Anubis 链直兑暂未开启，请先在后台 #/cnh/admin 配置 Anubis 收款钱包" }, 400);
    }

    const wallet = isAddr(b.wallet) ? low(b.wallet) : "";
    if (!wallet) {
      return J({ ok: false, error: "请先连接您的 Anubis 付款钱包并完成归属签名后再下单" }, 400);
    }

    let bl;
    try {
      bl = await loadBlacklist(kv, true);
    } catch (e) {
      return J({ ok: false, error: "风控黑名单读取异常，暂停接单，请稍后重试" }, 503);
    }
    if (getRefundBlockInfo(wallet, bl)) {
      return J({ ok: false, error: "该钱包已列入安全冻结/黑客黑名单，禁止使用法币兑付通道。" }, 403);
    }

    const vr = validateRecipient(b.recipient || b);
    if (!vr.ok) return J({ ok: false, error: vr.error }, 400);

    const asset = normalizeAsset(b.asset || "DAI");
    if (asset !== "DAI") {
      return J({ ok: false, error: "一期合规出金通道仅直收 Anubis 链 DAI；持有 AiLGNS / LGNS 请先在站内 OTC 一键秒换为 DAI 后再发起出金" }, 400);
    }
    const tokenAmt = round6(Number(b.tokenAmt != null ? b.tokenAmt : b.amount));
    if (!Number.isFinite(tokenAmt) || !(tokenAmt > 0)) {
      return J({ ok: false, error: "请输入大于 0 的 DAI 数量" }, 400);
    }

    // 强制校验 EIP-191 钱包归属签名（绑定站点 + 收款专户 + 付款钱包 + 转出数量 + 完整 5 项银行卡 + 5 分钟有效时间戳）
    const now = Date.now();
    const depositAddr = cfg.anubisAddr;
    const sigTs = Math.floor(Number(b.sigTs || 0));
    const sig = String(b.sig || "").trim();
    if (!Number.isFinite(sigTs) || Math.abs(Math.floor(now / 1000) - sigTs) > 300) {
      return J({ ok: false, error: "钱包签名时间戳已过期或无效，请重新确认签名" }, 400);
    }
    const expectedSignText = buildCnhOrderSignText(wallet, tokenAmt, vr.recipient, sigTs, depositAddr);
    let recovered = null;
    try { recovered = recoverAddress(expectedSignText, sig); } catch (e) { recovered = null; }
    if (!recovered || low(recovered) !== wallet) {
      return J({ ok: false, error: "付款钱包归属签名校验失败，请使用本人付款钱包重新签名确认" }, 403);
    }

    const quote = calcAssetQuote("DAI", tokenAmt, { DAI: 1 }, cfg);
    if (!Number.isFinite(quote.cnhNet) || !(quote.cnhNet > 0)) {
      return J({ ok: false, error: "实时报价异常，请稍后重试" }, 400);
    }
    if (quote.equivUsdt < cfg.minUsdt) {
      return J({ ok: false, error: "折合金额 $" + quote.equivUsdt.toFixed(2) + " 低于最低起兑金额 $" + cfg.minUsdt }, 400);
    }
    if (quote.equivUsdt > cfg.maxUsdt) {
      return J({ ok: false, error: "折合金额 $" + quote.equivUsdt.toFixed(2) + " 超过单笔风控上限 $" + cfg.maxUsdt }, 400);
    }
    if (cfg.minCnh > 0 && !(quote.cnhNet >= cfg.minCnh)) {
      return J({
        ok: false,
        error: "预计实到人民币 ¥" + quote.cnhNet.toFixed(2) + "，单笔最低起兑为 ¥" + cfg.minCnh + " 人民币"
      }, 400);
    }

    let id = makeOrderId(now);
    if (await kv.get(K_ORD(id))) id = makeOrderId(now + 1000);

    const order = {
      id,
      status: "pending_usdt",
      net: "ANUBIS",
      asset: "DAI",
      tokenAmt,
      tokenPriceUsd: 1,
      usdt: quote.equivUsdt,
      depositAddr,
      quote,
      rateSnap: {
        daiSpreadBps: cfg.daiSpreadBps,
        tokenSpreadBps: cfg.tokenSpreadBps,
        usdtToUsd: cfg.usdtToUsd,
        cryptoFeeBps: cfg.cryptoFeeBps,
        usdToCnh: cfg.usdToCnh,
        rmbTransferFee: cfg.rmbTransferFee,
        platformFeeBps: cfg.platformFeeBps,
        daiCapBps: cfg.daiCapBps,
        platformCapBps: cfg.platformCapBps,
        minUsdt: cfg.minUsdt,
        minCnh: cfg.minCnh,
        maxUsdt: cfg.maxUsdt
      },
      txHash: "",
      chainVerified: false,
      chainBlock: 0,
      fromAddr: "",
      wallet,
      walletVerified: true,
      recipient: vr.recipient,
      baxsRef: "",
      actualCnh: 0,
      adminNote: "",
      createdAt: now,
      txSubmittedAt: 0,
      updatedAt: now,
      doneAt: 0
    };

    try {
      await saveOrder(kv, db, order, true, true);
    } catch (e) {
      return J({ ok: false, error: "D1 订单队列写入失败，请稍后重试" }, 503);
    }

    if (b.manual) {
      try {
        const fx = getCnhFxWindow(now);
        const msg = "💴 新合规出金单 " + id + "\n" +
          "资产：" + tokenAmt + " DAI（Anubis，折合 $" + quote.equivUsdt.toFixed(2) + "）→ 预计 ¥" + quote.cnhNet.toFixed(2) + " CNH\n" +
          "银行：" + vr.recipient.bankName + " · 时段：" + (fx.open ? "工作日实时出金" : "排队中（下个工作日 09:30 出金）") + "\n" +
          "请到 #/cnh/admin 查看处理进度。";
        await alertOwner(env, kv, "cnh:new:" + id, 600, msg, "#/cnh/admin", true);
      } catch (e) {}
    }

    return J({ ok: true, order: maskOrderPublic(order) });
  }

  // 2) Anubis 链上自动核验 ERC-20 到账回执
  if (action === "verify_anubis") {
    const id = String(b.orderId || "").trim().toUpperCase();
    if (!RE_ORDER_ID.test(id)) return J({ ok: false, error: "订单号格式不对" }, 400);
    if (!db) return J({ ok: false, error: "CNH_DB 未绑定，暂停链上到账核验（fail-closed）" }, 503);
    const order = await kv.get(K_ORD(id), "json").catch(() => null);
    if (!order || !order.id) return J({ ok: false, error: "找不到该订单" }, 404);
    if (order.net !== "ANUBIS") return J({ ok: false, error: "非 Anubis 链订单，请使用普通哈希提交" }, 400);
    if (order.chainVerified && order.status !== "pending_usdt") {
      // 幂等修复：确保 D1 cnh_tx_claims 与 KV K_TX 均已落盘（若订单已进入打款或终态仍返回 ok）
      if (order.txHash) {
        const rep = await claimTxAndQueueD1(db, "ANUBIS", normalizeChainTx("ANUBIS", order.txHash), order.id, order.status, order.createdAt, Date.now(), true);
        if (!rep.ok) return J({ ok: false, error: rep.error, recoverableOrderId: order.id }, rep.status || 503);
        try {
          await kv.put(K_TX("ANUBIS", normalizeChainTx("ANUBIS", order.txHash)), order.id);
        } catch (e) {
          return J({ ok: false, error: "KV 交易镜像写入临时失败，请稍后重试核验", recoverableOrderId: order.id }, 503);
        }
      }
      return J({ ok: true, order: maskOrderPublic(order) });
    }
    let lk = null;
    try {
      lk = await db.prepare("SELECT state, expires_at, prev_status FROM cnh_locks WHERE order_id = ?").bind(id).first();
    } catch (e) {
      return J({ ok: false, error: "D1 锁状态读取异常，已安全暂停核验", recoverableOrderId: id }, 503);
    }
    if (lk && (lk.state === "submitting" || lk.state === "done" || lk.state === "refunded" || lk.state === "cancelled" || (lk.state === "claimed" && Number(lk.expires_at) > Date.now()) || (lk.state === "unlocked" && lk.prev_status === "usdt_received" && (order.status !== "pending_usdt" || order.chainVerified)))) {
      return J({ ok: false, error: "该订单已被认领、确认到账或进入打款/终态，禁止再次核验覆盖" }, 409);
    }
    if (order.status === "baxs_processing" || order.status === "done" || order.status === "refunded" || order.status === "cancelled") {
      return J({ ok: false, error: "该订单已处于处理中或终态（" + order.status + "），禁止再次核验覆盖" }, 409);
    }
    let cfg, prices;
    try {
      [cfg, prices] = await Promise.all([loadEffectiveCfg(kv, db, true), getAnubisPrices(kv)]);
    } catch (e) {
      return J({ ok: false, error: "配置存储读取异常，请稍后重试" }, 503);
    }
    const res = await verifyAnubisOrderTx(kv, db, env, cfg, order, b.txHash, prices);
    if (!res.ok) {
      const errBody = { ok: false, error: res.error };
      if (res.recoverableOrderId) errBody.recoverableOrderId = res.recoverableOrderId;
      return J(errBody, res.status || 400);
    }
    return J({ ok: true, order: maskOrderPublic(res.order) });
  }

  // 3) 提交 / 补填转账哈希
  if (action === "submit_tx") {
    const id = String(b.orderId || "").trim().toUpperCase();
    if (!RE_ORDER_ID.test(id)) return J({ ok: false, error: "订单号格式不对" }, 400);
    if (!db) return J({ ok: false, error: "CNH_DB 未绑定，暂禁止提交哈希（fail-closed）" }, 503);
    const order = await kv.get(K_ORD(id), "json").catch(() => null);
    if (!order || !order.id) return J({ ok: false, error: "找不到该测试订单" }, 404);
    let lk = null;
    try {
      lk = await db.prepare("SELECT state, expires_at, prev_status FROM cnh_locks WHERE order_id = ?").bind(id).first();
    } catch (e) {
      return J({ ok: false, error: "D1 锁状态读取异常，已安全拒绝修改交易哈希" }, 503);
    }
    if (lk && (lk.state === "submitting" || lk.state === "done" || lk.state === "refunded" || lk.state === "cancelled" || (lk.state === "claimed" && Number(lk.expires_at) > Date.now()) || (lk.state === "unlocked" && lk.prev_status === "usdt_received" && (order.net !== "ANUBIS" || order.status !== "pending_usdt" || order.chainVerified)))) {
      return J({ ok: false, error: "该订单已被认领、确认到账或进入打款/终态，无法再修改交易哈希" }, 409);
    }
    if (order.status === "baxs_processing" || order.status === "done" || order.status === "refunded" || order.status === "cancelled") {
      return J({ ok: false, error: "该订单已进入处理或已结束，无法再修改交易哈希" }, 409);
    }

    if (order.net === "ANUBIS") {
      if (order.chainVerified) {
        return J({ ok: false, error: "该 Anubis 订单已完成链上到账核验，禁止修改交易哈希" }, 409);
      }
      let cfg, prices;
      try {
        [cfg, prices] = await Promise.all([loadEffectiveCfg(kv, db, true), getAnubisPrices(kv)]);
      } catch (e) {
        return J({ ok: false, error: "配置存储读取异常，请稍后重试" }, 503);
      }
      const res = await verifyAnubisOrderTx(kv, db, env, cfg, order, b.txHash, prices);
      if (!res.ok) {
        const errBody = { ok: false, error: res.error };
        if (res.recoverableOrderId) errBody.recoverableOrderId = res.recoverableOrderId;
        return J(errBody, res.status || 400);
      }
      return J({ ok: true, order: maskOrderPublic(res.order) });
    }

    if (order.status === "usdt_received") {
      return J({ ok: false, error: "该订单已确认到账，禁止再修改交易哈希" }, 409);
    }
    const rawTx = String(b.txHash || "").trim();
    if (!isValidChainTx(order.net, rawTx)) {
      return J({ ok: false, error: "请输入有效的 " + order.net + " 转账交易哈希（TxHash）" }, 400);
    }
    const txHash = normalizeChainTx(order.net, rawTx);
    const dup = await kv.get(K_TX(order.net, txHash));
    if (dup && dup !== order.id) {
      return J({ ok: false, error: "该转账哈希已绑定过测试单 " + dup + "，请核对后再提交" }, 409);
    }

    const now = Date.now();
    const nextSt = order.status === "pending_usdt" ? "paid_usdt" : order.status;
    const claimRes = await claimTxAndQueueD1(db, order.net, txHash, order.id, nextSt, order.createdAt, now, false);
    if (!claimRes.ok) return J({ ok: false, error: claimRes.error }, claimRes.status || 409);

    // 写 KV 镜像前复读 D1 权威锁状态（读取失败 fail-closed 503，防止并发 admin_status 或提交被旧快照覆盖回退！）
    let postLock = null;
    try {
      postLock = await db.prepare("SELECT state, prev_status FROM cnh_locks WHERE order_id = ?").bind(id).first();
    } catch (e) {
      return J({ ok: false, error: "D1 锁复读异常，交易归属已安全记录，请稍后刷新重试" }, 503);
    }
    order.txHash = txHash;
    if (postLock && (postLock.state === "done" || postLock.state === "refunded" || postLock.state === "cancelled")) {
      order.status = postLock.state;
    } else if (postLock && postLock.state === "submitting") {
      order.status = "baxs_processing";
    } else if (postLock && postLock.state === "unlocked" && postLock.prev_status === "usdt_received") {
      order.status = "usdt_received";
    } else {
      order.status = nextSt;
    }
    order.txSubmittedAt = now;
    order.updatedAt = now;
    await kv.put(K_TX(order.net, txHash), order.id);
    await kv.put(K_ORD(order.id), JSON.stringify(order));

    try {
      const msg = "✅ 测试单 " + order.id + " 已提交 " + order.net + " 转账哈希\n" +
        "金额：" + order.usdt + " USDT → 预计 ¥" + (order.quote ? order.quote.cnhNet.toFixed(2) : "—") + "\n" +
        "哈希：" + txHash.slice(0, 18) + "…\n请核对 BAXS 到账后安排 RMB Settlement 打款。";
      await alertOwner(env, kv, "cnh:tx:" + order.id, 300, msg, "#/cnh/admin", true);
    } catch (e) {}

    return J({ ok: true, order: maskOrderPublic(order) });
  }

  // ── 以下为 Mac mini 7×24 自动打款机器人专用接口（仅限 x-key 请求头；全链路 D1 原子事务 + 严格 fail-closed） ──
  if (action === "bot_claim" || action === "bot_mark_submitting" || action === "bot_update" || action === "bot_sync_rate" || action === "bot_alert" || action === "bot_consume_otp") {
    if (!(await botKeyOk(env, hdrKey))) return J({ ok: false, error: "机器人密钥不对（仅限 x-key 请求头）" }, 403);
    if (!db) return J({ ok: false, error: "CNH_DB 未绑定，拒绝执行机器人操作（fail-closed）" }, 503);

    if (action === "bot_consume_otp") {
      const otpRole = String(b.role || "").trim().toLowerCase();
      const recAt = Number(b.receivedAt);
      if ((otpRole !== "payer_a" && otpRole !== "auditor_b") || !Number.isSafeInteger(recAt) || recAt <= 0) {
        return J({ ok: false, error: "参数无效" }, 400);
      }
      try {
        const res = await db.prepare(
          "UPDATE cnh_email_otp SET consumed_at = ?, code = '', confirm_url = '' " +
          "WHERE role = ? AND received_at = ? AND consumed_at = 0"
        ).bind(Date.now(), otpRole, recAt).run();
        if (!res || !res.meta || res.meta.changes !== 1) {
          return J({ ok: false, error: "该验证码已被消费或不存在" }, 409);
        }
        return J({ ok: true });
      } catch (e) {
        return J({ ok: false, error: "D1 核销验证码失败" }, 503);
      }
    }

    // A) D1 线性化原子租约认领（严禁任何未过期租约重入，哪怕同 workerId；自动识别 unlocked 权威状态）
    if (action === "bot_claim") {
      const id = String(b.orderId || "").trim().toUpperCase();
      const workerId = cleanId(b.workerId, 48);
      if (!RE_ORDER_ID.test(id) || !workerId || isReservedWorkerId(workerId)) {
        return J({ ok: false, error: "参数无效或 workerId 为保留标识" }, 400);
      }

      let botState, order, existingLock;
      try {
        [botState, order, existingLock] = await Promise.all([
          readBotState(db, true),
          kv.get(K_ORD(id), "json"),
          db.prepare("SELECT state, prev_status, baxs_ref FROM cnh_locks WHERE order_id = ?").bind(id).first()
        ]);
      } catch (e) {
        return J({ ok: false, error: "状态存储读取异常，已安全闭锁拒绝认领" }, 503);
      }
      if (botState.pausedByAdmin) return J({ ok: false, error: "站长已远程暂停自动打款", pausedByAdmin: true }, 423);
      if (botState.circuitOpen) return J({ ok: false, error: "自动打款已熔断：" + (botState.circuitReason || "人工核实中"), circuitOpen: true }, 423);
      if (!order || !order.id) return J({ ok: false, error: "找不到该订单" }, 404);

      let effStatus = order.status;
      if (existingLock && existingLock.state === "unlocked") {
        effStatus = resolveUnlockedStatus(order, existingLock);
      } else if (
        existingLock && existingLock.state === "claimed" && existingLock.prev_status === "usdt_received" &&
        order.status !== "done" && order.status !== "refunded" && order.status !== "cancelled"
      ) {
        effStatus = "usdt_received";
      }
      if (effStatus !== "usdt_received") return J({ ok: false, error: "订单当前状态不可认领：" + effStatus }, 409);
      if (order.net === "ANUBIS" && !order.chainVerified) return J({ ok: false, error: "Anubis 订单尚未链上验真，禁止自动打款" }, 409);
      const quoteFen = toFen(order.quote && order.quote.cnhNet);
      if (quoteFen <= 0) return J({ ok: false, error: "订单人民币报价无效，禁止自动打款" }, 400);

      const now = Date.now();
      const leaseSec = Math.min(600, Math.max(60, Math.round(Number(b.leaseSec) || 240)));
      const expiresAt = now + leaseSec * 1000;
      const nonce = crypto.randomUUID();
      const opVer = crypto.randomUUID();

      try {
        const res = await db.prepare(
          "INSERT INTO cnh_locks (order_id, state, worker_id, nonce, claimed_at, expires_at, submitting_at, baxs_ref, prev_status, op_ver, quote_cnh_fen, updated_at) " +
          "SELECT ?, 'claimed', ?, ?, ?, ?, 0, '', 'usdt_received', ?, ?, ? FROM cnh_bot_ctrl WHERE id = 1 AND paused_by_admin = 0 AND circuit_open = 0 " +
          "ON CONFLICT(order_id) DO UPDATE SET state = 'claimed', worker_id = excluded.worker_id, nonce = excluded.nonce, claimed_at = excluded.claimed_at, " +
          "expires_at = excluded.expires_at, prev_status = 'usdt_received', op_ver = excluded.op_ver, quote_cnh_fen = excluded.quote_cnh_fen, updated_at = excluded.updated_at " +
          "WHERE ((cnh_locks.state = 'claimed' AND cnh_locks.expires_at <= ?) OR (cnh_locks.state = 'unlocked' AND cnh_locks.prev_status = 'usdt_received')) " +
          "AND COALESCE(cnh_locks.submitting_at, 0) = 0 AND COALESCE(cnh_locks.baxs_ref, '') = ''"
        ).bind(id, workerId, nonce, now, expiresAt, opVer, quoteFen, now, now).run();

        if (!res || !res.meta || res.meta.changes !== 1) {
          const cur = await db.prepare("SELECT state, worker_id, expires_at, submitting_at, baxs_ref, prev_status FROM cnh_locks WHERE order_id = ?").bind(id).first();
          if (cur && (cur.submitting_at > 0 || cur.baxs_ref || (cur.state !== "claimed" && cur.state !== "unlocked"))) {
            return J({ ok: false, error: "该订单已进入或完成打款处理，严禁重复认领", alreadySubmitted: true }, 409);
          }
          return J({ ok: false, error: "订单正被租约锁定、未确认到账或已暂停，禁止并发认领" }, 409);
        }
      } catch (e) {
        return J({ ok: false, error: "D1 认领锁写入异常，已安全闭锁" }, 503);
      }

      if (order.status !== "usdt_received") {
        order.status = "usdt_received";
        order.baxsSubmittingAt = 0;
        order.baxsSubmittingBy = "";
        order.baxsStatus = "";
        order.updatedAt = now;
        try { await kv.put(K_ORD(id), JSON.stringify(order)); } catch (e) {}
      }

      return J({ ok: true, order, claimNonce: nonce, expiresAt });
    }

    // B) Point-of-No-Return：单批次 D1 原子事务锁定提交 + 条件更新活跃队列（0 副作用）
    if (action === "bot_mark_submitting") {
      const id = String(b.orderId || "").trim().toUpperCase();
      const workerId = cleanId(b.workerId, 48);
      const nonce = String(b.nonce || "").trim().slice(0, 80);
      if (!RE_ORDER_ID.test(id) || !workerId || isReservedWorkerId(workerId) || !nonce) {
        return J({ ok: false, error: "缺少必要防重参数或 workerId 无效" }, 400);
      }
      if (b.liveConfirmed !== true) return J({ ok: false, error: "需显式 liveConfirmed=true 才允许进入实盘提交锁" }, 400);

      let order, curLock;
      try {
        [order, curLock] = await Promise.all([
          kv.get(K_ORD(id), "json"),
          db.prepare("SELECT state, prev_status FROM cnh_locks WHERE order_id = ?").bind(id).first()
        ]);
      } catch (e) {
        return J({ ok: false, error: "订单或锁读取异常，拒绝解锁提交" }, 503);
      }
      if (!order || !order.id) return J({ ok: false, error: "找不到该订单" }, 404);
      const canSubmitStatus = order.status === "usdt_received" ||
        (curLock && curLock.state === "claimed" && curLock.prev_status === "usdt_received" &&
          order.status !== "done" && order.status !== "refunded" && order.status !== "cancelled");
      if (!canSubmitStatus) return J({ ok: false, error: "订单状态已变化：" + order.status }, 409);
      if (order.net === "ANUBIS" && !order.chainVerified) return J({ ok: false, error: "Anubis 订单尚未链上验真" }, 409);

      const now = Date.now();
      const opVer = crypto.randomUUID();
      const tag = String(b.idempotencyTag || id).trim().slice(0, 64);
      const vModel = String(b.visionModel || "").trim().slice(0, 64);
      const vSum = String(b.visionSummary || "").trim().slice(0, 240);

      try {
        const [res] = await db.batch([
          db.prepare(
            "UPDATE cnh_locks SET state = 'submitting', submitting_at = ?, submitting_by = ?, idempotency_tag = ?, " +
            "baxs_status = 'Submitting', vision_model = ?, vision_summary = ?, op_ver = ?, updated_at = ? " +
            "WHERE order_id = ? AND state = 'claimed' AND worker_id = ? AND nonce = ? AND expires_at > ? " +
            "AND prev_status = 'usdt_received' AND COALESCE(submitting_at, 0) = 0 AND COALESCE(baxs_ref, '') = '' " +
            "AND EXISTS (SELECT 1 FROM cnh_bot_ctrl WHERE id = 1 AND paused_by_admin = 0 AND circuit_open = 0)"
          ).bind(now, workerId, tag, vModel, vSum, opVer, now, id, workerId, nonce, now),
          db.prepare(
            "INSERT INTO cnh_active_orders (order_id, status, created_at, updated_at) " +
            "SELECT ?, 'baxs_processing', ?, ? WHERE EXISTS (SELECT 1 FROM cnh_locks WHERE order_id = ? AND op_ver = ?) " +
            "ON CONFLICT(order_id) DO UPDATE SET status = 'baxs_processing', updated_at = excluded.updated_at"
          ).bind(id, Number(order.createdAt || now), now, id, opVer)
        ]);

        if (!res || !res.meta || res.meta.changes !== 1) {
          const [ctrl, cur] = await Promise.all([
            db.prepare("SELECT paused_by_admin, circuit_open FROM cnh_bot_ctrl WHERE id = 1").first(),
            db.prepare("SELECT state, submitting_at, baxs_ref FROM cnh_locks WHERE order_id = ?").bind(id).first()
          ]);
          if (ctrl && (ctrl.paused_by_admin || ctrl.circuit_open)) {
            return J({ ok: false, error: "站长急停或安全熔断已生效，拒绝解锁提交！" }, 423);
          }
          if (cur && (cur.submitting_at > 0 || cur.baxs_ref || cur.state !== "claimed")) {
            return J({ ok: false, error: "防重熔断：该订单已有不可逆提交记录，严禁再次点击打款！", alreadySubmitted: true }, 409);
          }
          return J({ ok: false, error: "认领租约无效或已过期，拒绝解锁提交" }, 409);
        }
      } catch (e) {
        return J({ ok: false, error: "D1 提交锁异常（安全闭锁，禁止点击确认付款）" }, 503);
      }

      order.baxsSubmittingAt = now;
      order.baxsSubmittingBy = workerId;
      order.idempotencyTag = tag;
      order.status = "baxs_processing";
      order.baxsStatus = "Submitting";
      order.visionCheck = { at: now, model: vModel, summary: vSum };
      order.adminNote = ("自动打款提交中（" + workerId + "）").slice(0, 200);
      order.updatedAt = now;
      try { await kv.put(K_ORD(id), JSON.stringify(order)); } catch (e) {}
      return J({ ok: true, order, lockedAt: now });
    }

    // C) 机器人严格单调更新（绑定本轮 submission nonce + D1 op_ver 条件原子完结 + 幂等修复 KV + 唯一 FO + 整数分精确核对 ≤ ¥0.01）
    if (action === "bot_update") {
      const id = String(b.orderId || "").trim().toUpperCase();
      const workerId = cleanId(b.workerId, 48);
      const reqNonce = String(b.nonce || "").trim().slice(0, 80);
      if (!RE_ORDER_ID.test(id) || !workerId || isReservedWorkerId(workerId)) {
        return J({ ok: false, error: "参数无效或 workerId 无效" }, 400);
      }

      const wantStatus = String(b.status || "").trim();
      if (wantStatus && wantStatus !== "baxs_processing" && wantStatus !== "done") {
        return J({ ok: false, error: "机器人仅允许推进至 baxs_processing 或 done" }, 400);
      }
      const nextRef = b.baxsRef !== undefined ? String(b.baxsRef || "").trim().toUpperCase() : "";
      if (nextRef && !RE_FO_REF.test(nextRef)) {
        return J({ ok: false, error: "BAXS 参考号格式无效（需 FO 开头）" }, 400);
      }
      const nextBaxsStatus = b.baxsStatus !== undefined ? String(b.baxsStatus || "").trim().slice(0, 80) : "";

      let lockRow, order;
      try {
        [lockRow, order] = await Promise.all([
          db.prepare("SELECT * FROM cnh_locks WHERE order_id = ?").bind(id).first(),
          kv.get(K_ORD(id), "json")
        ]);
      } catch (e) {
        return J({ ok: false, error: "存储读取异常" }, 503);
      }
      if (!order || !order.id) return J({ ok: false, error: "找不到该订单" }, 404);
      if (order.status === "refunded" || order.status === "cancelled") {
        return J({ ok: false, error: "订单已取消或退回，禁止机器人修改" }, 409);
      }
      if (!lockRow || !(Number(lockRow.submitting_at) > 0)) {
        return J({ ok: false, error: "该订单尚未经过 bot_mark_submitting 提交锁，严禁跳过流程更新！" }, 409);
      }
      if (String(lockRow.submitting_by || "") !== workerId) {
        return J({ ok: false, error: "仅允许提交锁持有者 " + lockRow.submitting_by + " 更新该单" }, 403);
      }
      const lockNonce = String(lockRow.nonce || "");
      if (lockNonce && reqNonce !== lockNonce) {
        return J({ ok: false, error: "提交轮次凭证（nonce）不匹配，已拦截过期或跨轮次回执" }, 409);
      }

      // 已完结订单：严格不可篡改；若之前 KV 镜像写入失败，幂等重试自动补齐 KV、活跃队列与客户通知
      if (lockRow.state === "done") {
        const reqFen = (b.actualCnh !== undefined && b.actualCnh !== "") ? toFen(b.actualCnh) : Number(lockRow.actual_cnh_fen);
        const sameRef = !nextRef || nextRef === String(lockRow.baxs_ref || "");
        const sameAmt = reqFen === Number(lockRow.actual_cnh_fen);
        if ((!wantStatus || wantStatus === "done") && sameRef && sameAmt) {
          if (order.status !== "done" || order.baxsRef !== String(lockRow.baxs_ref || "")) {
            order.status = "done";
            order.baxsRef = String(lockRow.baxs_ref || "");
            order.baxsStatus = String(lockRow.baxs_status || "Bank Paid Out");
            order.actualCnh = fromFen(lockRow.actual_cnh_fen);
            order.doneAt = Number(lockRow.done_at || Date.now());
            order.updatedAt = Date.now();
            await saveOrder(kv, db, order, false, true);
            const notifyWal = isAddr(order.wallet) ? order.wallet : (isAddr(order.fromAddr) ? order.fromAddr : "");
            if (notifyWal) {
              const msg = "✅ 订单 " + order.id + " 人民币 ¥" + order.actualCnh.toFixed(2) + " 已通过持牌合规结汇通道汇出至您的 " + (order.recipient ? order.recipient.bankName : "银行卡") + "（结汇回执号：" + order.baxsRef + "），请查收！";
              try { await pushInbox(kv, notifyWal, "sys", msg, "#/cnh"); } catch (e) {}
            }
          }
          return J({ ok: true, idempotent: true, order });
        }
        return J({ ok: false, error: "已完成订单的金融字段已锁定不可篡改" }, 409);
      }
      if (lockRow.state !== "submitting") {
        return J({ ok: false, error: "订单锁状态不允许更新：" + lockRow.state }, 409);
      }

      const prevRef = String(lockRow.baxs_ref || "");
      const effRef = nextRef || prevRef;
      if (nextRef && prevRef && nextRef !== prevRef) {
        return J({ ok: false, error: "BAXS 参考号已锁定为 " + prevRef + "，禁止覆盖为 " + nextRef }, 409);
      }

      const now = Date.now();
      const opVer = crypto.randomUUID();
      const quoteFen = Number(lockRow.quote_cnh_fen || toFen(order.quote && order.quote.cnhNet));

      if (wantStatus === "done") {
        if (!effRef || !RE_FO_REF.test(effRef)) {
          return J({ ok: false, error: "标记完成必须提供有效的 BAXS 参考号（FO…）" }, 400);
        }
        if (!RE_PAID_STATUS.test(nextBaxsStatus)) {
          return J({ ok: false, error: "标记完成必须确认 BAXS 状态为 Bank Paid Out / Completed" }, 400);
        }
        if (quoteFen <= 0) return J({ ok: false, error: "订单原始人民币报价缺失，请转人工核账" }, 400);
        const actualFen = toFen(b.actualCnh);
        if (actualFen <= 0 || Math.abs(actualFen - quoteFen) > 1) {
          return J({ ok: false, error: "实付人民币金额（" + fromFen(actualFen) + "）与目标报价（" + fromFen(quoteFen) + "）偏差超过 ¥0.01，已拦截转人工核账" }, 400);
        }

        // D1 条件原子 batch：校验 nonce + 只有 op_ver 写入成功时才移除活跃队列（冲突时 0 副作用）
        try {
          const [res] = await db.batch([
            db.prepare(
              "UPDATE cnh_locks SET state = 'done', baxs_ref = ?, baxs_status = ?, actual_cnh_fen = ?, done_at = ?, op_ver = ?, updated_at = ? " +
              "WHERE order_id = ? AND state = 'submitting' AND submitting_by = ? AND nonce = ? AND (COALESCE(baxs_ref, '') = '' OR baxs_ref = ?)"
            ).bind(effRef, nextBaxsStatus, actualFen, now, opVer, now, id, workerId, lockNonce, effRef),
            db.prepare(
              "DELETE FROM cnh_active_orders WHERE order_id = ? AND EXISTS (SELECT 1 FROM cnh_locks WHERE order_id = ? AND op_ver = ?)"
            ).bind(id, id, opVer)
          ]);
          if (!res || !res.meta || res.meta.changes !== 1) {
            return J({ ok: false, error: "并发状态或提交轮次冲突，请刷新核对" }, 409);
          }
        } catch (e) {
          if (/UNIQUE/i.test(String(e))) {
            return J({ ok: false, error: "BAXS 参考号 " + effRef + " 已被其他订单占用，严禁重复绑定！" }, 409);
          }
          return J({ ok: false, error: "D1 完结写入异常，请重试" }, 503);
        }

        order.status = "done";
        order.baxsRef = effRef;
        order.baxsStatus = nextBaxsStatus;
        order.actualCnh = fromFen(actualFen);
        order.doneAt = now;
        if (b.adminNote !== undefined) order.adminNote = String(b.adminNote || "").trim().slice(0, 200);
        order.updatedAt = now;
        await kv.put(K_ORD(id), JSON.stringify(order));

        const notifyWal = isAddr(order.wallet) ? order.wallet : (isAddr(order.fromAddr) ? order.fromAddr : "");
        if (notifyWal) {
          const msg = "✅ 订单 " + order.id + " 人民币 ¥" + order.actualCnh.toFixed(2) + " 已通过持牌合规结汇通道汇出至您的 " + (order.recipient ? order.recipient.bankName : "银行卡") + "（结汇回执号：" + effRef + "），请查收！";
          try { await pushInbox(kv, notifyWal, "sys", msg, "#/cnh"); } catch (e) {}
        }
        return J({ ok: true, order });
      }

      // 仅更新 baxs_processing 进度（参考号 + 审核/出款中状态），绑定本轮 nonce，绝不覆盖已完结订单或跨轮次提交
      const effBaxsStatus = nextBaxsStatus || String(lockRow.baxs_status || "Under Review");
      try {
        const res = await db.prepare(
          "UPDATE cnh_locks SET baxs_ref = CASE WHEN COALESCE(baxs_ref, '') = '' THEN ? ELSE baxs_ref END, baxs_status = ?, op_ver = ?, updated_at = ? " +
          "WHERE order_id = ? AND state = 'submitting' AND submitting_by = ? AND nonce = ? AND (COALESCE(baxs_ref, '') = '' OR baxs_ref = ? OR ? = '')"
        ).bind(effRef, effBaxsStatus, opVer, now, id, workerId, lockNonce, effRef, effRef).run();
        if (!res || !res.meta || res.meta.changes !== 1) {
          return J({ ok: false, error: "并发状态或提交轮次冲突，订单可能已完结或已重开" }, 409);
        }
      } catch (e) {
        if (/UNIQUE/i.test(String(e))) {
          return J({ ok: false, error: "BAXS 参考号 " + effRef + " 已被其他订单占用，严禁重复绑定！" }, 409);
        }
        return J({ ok: false, error: "D1 进度更新异常" }, 503);
      }

      // 写 KV 前以本次 op_ver 二次确认，防止过期并发进度覆写较新或已完结的 KV 镜像
      const freshLock = await db.prepare("SELECT state, op_ver FROM cnh_locks WHERE order_id = ?").bind(id).first().catch(() => null);
      if (freshLock && freshLock.state === "submitting" && freshLock.op_ver === opVer) {
        order.status = "baxs_processing";
        if (effRef) order.baxsRef = effRef;
        order.baxsStatus = effBaxsStatus;
        if (b.adminNote !== undefined) order.adminNote = String(b.adminNote || "").trim().slice(0, 200);
        order.updatedAt = now;
        await kv.put(K_ORD(id), JSON.stringify(order));
      }

      const notifyWal = isAddr(order.wallet) ? order.wallet : (isAddr(order.fromAddr) ? order.fromAddr : "");
      if (notifyWal && effRef && !prevRef) {
        const msg = "🏦 订单 " + order.id + " 已提交持牌银行合规结汇打款（回执号 " + effRef + "），银行正在清算直付，到账后将第一时间通知您。";
        try { await pushInbox(kv, notifyWal, "sys", msg, "#/cnh"); } catch (e) {}
      }
      if (effBaxsStatus && /reject|return|fail|cancel|doc|hold/i.test(effBaxsStatus)) {
        try {
          await alertOwner(env, kv, "cnh:baxs_err:" + order.id, 600,
            "🚨 BAXS 订单状态异常：" + order.id + "\n参考号：" + (effRef || "—") + "\nBAXS 状态：" + effBaxsStatus + "\n备注：" + (order.adminNote || "—"),
            "#/cnh/admin", true);
        } catch (e) {}
      }
      return J({ ok: true, order });
    }

    // D) 熔断优先独立写 cnh_bot_ctrl，遥测独立 UPSERT cnh_bot_telemetry（SQL 内条件更新汇率时间戳，防并发旧心跳覆盖）
    if (action === "bot_sync_rate") {
      const rawWid = cleanId(b.workerId, 48);
      if (rawWid && isReservedWorkerId(rawWid)) return J({ ok: false, error: "workerId 为保留标识" }, 400);
      const now = Date.now();

      // 1) 最高优先级：安全熔断独立落盘（不受遥测或 KV 故障影响；失败必返回 503！）
      if (b.circuitOpen === true) {
        const reason = String(b.circuitReason || "机器人触发安全熔断").trim().slice(0, 200);
        try {
          const cRes = await db.prepare(
            "INSERT INTO cnh_bot_ctrl (id, paused_by_admin, pause_reason, circuit_open, circuit_reason, reset_at, updated_at) " +
            "VALUES (1, 0, '', 1, ?, 0, ?) " +
            "ON CONFLICT(id) DO UPDATE SET circuit_open = 1, circuit_reason = excluded.circuit_reason, updated_at = excluded.updated_at " +
            "WHERE cnh_bot_ctrl.circuit_open = 0 OR cnh_bot_ctrl.circuit_reason != excluded.circuit_reason"
          ).bind(reason, now).run();
          if (cRes && cRes.meta && cRes.meta.changes === 1) {
            try {
              await alertOwner(env, kv, "cnh:bot:circuit", 300,
                "🛑 BAXS 自动打款机器人已触发安全熔断并自动停机！\n原因：" + reason + "\n核实无误后可到 #/cnh/admin 一键恢复。",
                "#/cnh/admin", true);
            } catch (e) {}
          }
        } catch (e) {
          return J({ ok: false, error: "D1 熔断控制位写入失败（请保持本地停机）" }, 503);
        }
      }

      // 2) 非关键遥测与汇率更新（绝不触碰 paused_by_admin，绝不写入 K_CFG）
      let rateUpdated = false;
      try {
        const [adminBase, prevTel] = await Promise.all([
          loadAdminCfg(kv, true),
          db.prepare("SELECT * FROM cnh_bot_telemetry WHERE id = 1").first()
        ]);
        const bal = b.baxsBal && typeof b.baxsBal === "object" ? b.baxsBal : {};
        const workerId = rawWid || String((prevTel && prevTel.worker_id) || "macmini");
        const mode = b.mode === "live" ? "live" : "dry_run";
        const wA = b.workerAOk !== undefined ? (b.workerAOk ? 1 : 0) : Number((prevTel && prevTel.worker_a_ok) || 0);
        const wB = b.workerBOk !== undefined ? (b.workerBOk ? 1 : 0) : Number((prevTel && prevTel.worker_b_ok) || 0);
        const bUsdt = bal.usdt !== undefined ? clampBal(bal.usdt) : clampBal(prevTel && prevTel.bal_usdt);
        const bUsd = bal.usd !== undefined ? clampBal(bal.usd) : clampBal(prevTel && prevTel.bal_usd);
        const bCnh = bal.cnh !== undefined ? clampBal(bal.cnh) : clampBal(prevTel && prevTel.bal_cnh);
        const bFrz = bal.cnhFrozen !== undefined ? clampBal(bal.cnhFrozen) : clampBal(prevTel && prevTel.bal_cnh_frozen);
        const dAuto = b.dailyAutoCnh !== undefined ? clampBal(b.dailyAutoCnh) : clampBal(prevTel && prevTel.daily_auto_cnh);
        const hAuto = b.hourlyAutoCnh !== undefined ? clampBal(b.hourlyAutoCnh) : clampBal(prevTel && prevTel.hourly_auto_cnh);
        const note = b.note !== undefined ? String(b.note || "").trim().slice(0, 240) : String((prevTel && prevTel.note) || "");

        const rt = b.rates && typeof b.rates === "object" ? b.rates : null;
        const candU2u = rt ? Number(rt.usdtToUsd) : 0;
        const candU2c = rt ? Number(rt.usdToCnh) : 0;
        const rateValid = !!(rt && ratesWithinAnchor(candU2u, candU2c, adminBase));
        const newU2u = rateValid ? round6(candU2u) : 0;
        const newU2c = rateValid ? round6(candU2c) : 0;
        const newRateAt = rateValid ? now : 0;

        await db.prepare(
          "INSERT INTO cnh_bot_telemetry (id, worker_id, mode, worker_a_ok, worker_b_ok, bal_usdt, bal_usd, bal_cnh, bal_cnh_frozen, " +
          "daily_auto_cnh, hourly_auto_cnh, rate_u2u, rate_u2c, rate_updated_at, note, updated_at) " +
          "VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) " +
          "ON CONFLICT(id) DO UPDATE SET worker_id=excluded.worker_id, mode=excluded.mode, worker_a_ok=excluded.worker_a_ok, worker_b_ok=excluded.worker_b_ok, " +
          "bal_usdt=excluded.bal_usdt, bal_usd=excluded.bal_usd, bal_cnh=excluded.bal_cnh, bal_cnh_frozen=excluded.bal_cnh_frozen, " +
          "daily_auto_cnh=excluded.daily_auto_cnh, hourly_auto_cnh=excluded.hourly_auto_cnh, " +
          "rate_u2u=CASE WHEN excluded.rate_updated_at > 0 AND (excluded.rate_updated_at - cnh_bot_telemetry.rate_updated_at) >= 60000 THEN excluded.rate_u2u ELSE cnh_bot_telemetry.rate_u2u END, " +
          "rate_u2c=CASE WHEN excluded.rate_updated_at > 0 AND (excluded.rate_updated_at - cnh_bot_telemetry.rate_updated_at) >= 60000 THEN excluded.rate_u2c ELSE cnh_bot_telemetry.rate_u2c END, " +
          "rate_updated_at=CASE WHEN excluded.rate_updated_at > 0 AND (excluded.rate_updated_at - cnh_bot_telemetry.rate_updated_at) >= 60000 THEN excluded.rate_updated_at ELSE cnh_bot_telemetry.rate_updated_at END, " +
          "note=excluded.note, updated_at=MAX(cnh_bot_telemetry.updated_at, excluded.updated_at)"
        ).bind(workerId, mode, wA, wB, bUsdt, bUsd, bCnh, bFrz, dAuto, hAuto, newU2u, newU2c, newRateAt, note, now).run();
        rateUpdated = rateValid && (now - Number((prevTel && prevTel.rate_updated_at) || 0) >= 60e3);
      } catch (e) {
        if (b.circuitOpen !== true) return J({ ok: false, error: "遥测写入失败" }, 503);
      }

      const botState = await readBotState(db, true);
      return J({ ok: true, botState, rateUpdated });
    }

    // E) D1 原子计数限频的机器人告警转发（全局 5 分钟最多 15 条，并自动清理过期窗口行）
    if (action === "bot_alert") {
      const msg = String(b.message || "").trim().slice(0, 600);
      if (!msg) return J({ ok: false, error: "缺少告警内容" }, 400);
      const win = Math.floor(Date.now() / 300e3);
      try {
        const [r] = await db.batch([
          db.prepare(
            "INSERT INTO cnh_alert_rl (win, cnt) VALUES (?, 1) " +
            "ON CONFLICT(win) DO UPDATE SET cnt = cnt + 1 WHERE cnt < 15"
          ).bind(win),
          db.prepare("DELETE FROM cnh_alert_rl WHERE win < ?").bind(win - 20)
        ]);
        if (!r || !r.meta || r.meta.changes !== 1) return J({ ok: false, error: "告警频率超限，已节流" }, 429);
      } catch (e) {
        return J({ ok: false, error: "告警限频存储异常" }, 503);
      }
      const dk = "cnh:bot:" + (cleanId(b.dedupeKey, 48) || "misc");
      const cool = Math.min(3600, Math.max(60, Math.round(Number(b.cooldownSec) || 300)));
      try { await alertOwner(env, kv, dk, cool, msg, "#/cnh/admin", b.urgent !== false); } catch (e) {}
      return J({ ok: true });
    }
  }

  // ── 以下仅限站长管理口令（FEEDBACK_KEY / BACKUP_KEY，CNH_BOT_KEY 严禁进入） ──
  if (!(await keyOk(env, b.key || hdrKey))) return J({ ok: false, error: "管理口令不对" }, 403);

  // 3.5) 站长独享原子写 D1 cnh_bot_ctrl 远程急停 / 恢复与显式 reset_at（支持 CAS 解除熔断，防止误清最新熔断）
  if (action === "admin_bot_pause") {
    if (!db) return J({ ok: false, error: "CNH_DB 未绑定" }, 503);
    const now = Date.now();
    const paused = !!b.paused;
    const reason = paused ? String(b.reason || "站长手动暂停").trim().slice(0, 160) : "";
    try {
      if (!paused && b.clearCircuit) {
        if (b.expectedCtrlUpdatedAt !== undefined && b.expectedCtrlUpdatedAt !== null) {
          const expAt = Number(b.expectedCtrlUpdatedAt);
          if (!Number.isFinite(expAt) || expAt < 0) return J({ ok: false, error: "expectedCtrlUpdatedAt 无效" }, 400);
          const r = await db.prepare(
            "UPDATE cnh_bot_ctrl SET paused_by_admin = 0, pause_reason = '', circuit_open = 0, circuit_reason = '', reset_at = ?, updated_at = ? " +
            "WHERE id = 1 AND updated_at = ?"
          ).bind(now, now, expAt).run();
          if (!r || !r.meta || r.meta.changes !== 1) {
            return J({ ok: false, error: "期间机器人触发了新的控制/熔断变化，请刷新页面核实最新原因后再解除！" }, 409);
          }
        } else {
          await db.prepare(
            "INSERT INTO cnh_bot_ctrl (id, paused_by_admin, pause_reason, circuit_open, circuit_reason, reset_at, updated_at) " +
            "VALUES (1, 0, '', 0, '', ?, ?) " +
            "ON CONFLICT(id) DO UPDATE SET paused_by_admin = 0, pause_reason = '', circuit_open = 0, circuit_reason = '', reset_at = excluded.reset_at, updated_at = excluded.updated_at"
          ).bind(now, now).run();
        }
      } else {
        await db.prepare(
          "INSERT INTO cnh_bot_ctrl (id, paused_by_admin, pause_reason, circuit_open, circuit_reason, reset_at, updated_at) " +
          "VALUES (1, ?, ?, 0, '', 0, ?) " +
          "ON CONFLICT(id) DO UPDATE SET paused_by_admin = excluded.paused_by_admin, pause_reason = excluded.pause_reason, updated_at = excluded.updated_at"
        ).bind(paused ? 1 : 0, reason, now).run();
      }
      const botState = await readBotState(db, true);
      return J({ ok: true, botState });
    } catch (e) {
      return J({ ok: false, error: "D1 控制位写入失败" }, 503);
    }
  }

  // 3.6) 站长审计恢复：强制绑定核账时取得的 expectedOpVer（杜绝旧解锁重试误解新一轮提交），持久化 unlocked + 幂等修复 KV
  if (action === "admin_unlock_stuck") {
    if (!db) return J({ ok: false, error: "CNH_DB 未绑定" }, 503);
    const id = String(b.orderId || "").trim().toUpperCase();
    const reason = String(b.reason || "").trim().slice(0, 180);
    const expectedOpVer = String(b.expectedOpVer || "").trim().slice(0, 80);
    if (!RE_ORDER_ID.test(id) || b.confirmedNoBaxsPayment !== true || !reason || !expectedOpVer) {
      return J({ ok: false, error: "解锁卡单须提供订单号、核实原因、expectedOpVer 且 confirmedNoBaxsPayment=true" }, 400);
    }
    let order, curLock;
    try {
      [order, curLock] = await Promise.all([
        kv.get(K_ORD(id), "json"),
        db.prepare("SELECT state, prev_status, baxs_ref, unlock_reason, op_ver FROM cnh_locks WHERE order_id = ?").bind(id).first()
      ]);
    } catch (e) {
      return J({ ok: false, error: "D1/KV 读取失败" }, 503);
    }
    if (!order || !order.id) return J({ ok: false, error: "找不到该订单" }, 404);
    const now = Date.now();

    // 幂等修复路径：仅当 unlock_reason 携带同 expectedOpVer 标记（上次解锁已落盘但 KV 镜像写入失败）时按当前 op_ver 条件补齐队列与 KV
    if (curLock && curLock.state === "unlocked" && !curLock.baxs_ref && String(curLock.unlock_reason || "").indexOf("[v:" + expectedOpVer + "]") >= 0) {
      const restoreStatus = resolveUnlockedStatus(order, curLock);
      const curOpVer = String(curLock.op_ver || "");
      try {
        const repRes = await db.prepare(
          "INSERT INTO cnh_active_orders (order_id, status, created_at, updated_at) " +
          "SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM cnh_locks WHERE order_id = ? AND state = 'unlocked' AND op_ver = ?) " +
          "ON CONFLICT(order_id) DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at"
        ).bind(id, restoreStatus, Number(order.createdAt || now), now, id, curOpVer).run();
        if (!repRes || !repRes.meta || repRes.meta.changes !== 1) {
          return J({ ok: false, error: "并发状态已变化，无法执行解锁幂等修复" }, 409);
        }
      } catch (e) {
        return J({ ok: false, error: "D1 队列修复失败" }, 503);
      }
      order.status = restoreStatus;
      order.baxsSubmittingAt = 0;
      order.baxsSubmittingBy = "";
      order.baxsStatus = "";
      order.adminNote = ("站长人工核实无付款后解锁：" + reason).slice(0, 200);
      order.updatedAt = now;
      await kv.put(K_ORD(id), JSON.stringify(order));
      return J({ ok: true, idempotent: true, order });
    }

    if (!curLock || curLock.state !== "submitting" || curLock.baxs_ref) {
      return J({ ok: false, error: "该单不处于无 FO 号的 submitting 卡单态（可能已有 FO 参考号或已完结），拒绝解锁" }, 409);
    }
    if (String(curLock.op_ver || "") !== expectedOpVer) {
      return J({ ok: false, error: "该单提交轮次版本（op_ver）已变化，请重新核对 BAXS 流水后再解锁！" }, 409);
    }
    const restoreStatus = resolveUnlockedStatus(order, curLock);
    const opVer = crypto.randomUUID();
    const taggedReason = (reason + " [v:" + expectedOpVer + "]").slice(0, 240);
    try {
      const [res] = await db.batch([
        db.prepare(
          "UPDATE cnh_locks SET state = 'unlocked', worker_id = 'admin', nonce = '', expires_at = 0, submitting_at = 0, submitting_by = '', " +
          "baxs_status = 'Admin Unlocked', unlock_reason = ?, op_ver = ?, updated_at = ? " +
          "WHERE order_id = ? AND state = 'submitting' AND COALESCE(baxs_ref, '') = '' AND op_ver = ?"
        ).bind(taggedReason, opVer, now, id, expectedOpVer),
        db.prepare(
          "INSERT INTO cnh_active_orders (order_id, status, created_at, updated_at) " +
          "SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM cnh_locks WHERE order_id = ? AND op_ver = ?) " +
          "ON CONFLICT(order_id) DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at"
        ).bind(id, restoreStatus, Number(order.createdAt || now), now, id, opVer)
      ]);
      if (!res || !res.meta || res.meta.changes !== 1) {
        return J({ ok: false, error: "并发状态或提交轮次变化，该单已不在原可解锁 submitting 态" }, 409);
      }
    } catch (e) {
      return J({ ok: false, error: "D1 解锁写入失败" }, 503);
    }
    order.status = restoreStatus;
    order.baxsSubmittingAt = 0;
    order.baxsSubmittingBy = "";
    order.baxsStatus = "";
    order.adminNote = ("站长人工核实无付款后解锁：" + reason).slice(0, 200);
    order.updatedAt = now;
    await kv.put(K_ORD(id), JSON.stringify(order));
    return J({ ok: true, order });
  }

  // 4) 站长保存基准配置（严格基于 loadAdminCfg，缺省字段保留原值，防止隐式解除暂停或遥测污染）
  if (action === "admin_cfg") {
    let baseCfg;
    try { baseCfg = await loadAdminCfg(kv, true); } catch (e) { return J({ ok: false, error: "基准配置读取失败" }, 503); }
    const anubisAddr = String(b.anubisAddr !== undefined ? b.anubisAddr : baseCfg.anubisAddr).trim().toLowerCase();
    if (anubisAddr && !isAddr(anubisAddr)) {
      return J({ ok: false, error: "Anubis 收款钱包格式不对（需 0x 开头 42 位地址，或留空停用）" }, 400);
    }
    const addrs = {
      TRC20: String((b.addrs && b.addrs.TRC20) || b.trc20 || "").trim(),
      ERC20: String((b.addrs && b.addrs.ERC20) || b.erc20 || "").trim(),
      SOL: String((b.addrs && b.addrs.SOL) || b.sol || "").trim()
    };
    for (const net of ["TRC20", "ERC20", "SOL"]) {
      if (!isValidDepositAddr(net, addrs[net])) {
        return J({ ok: false, error: net + " 充币地址格式不对，请直接从 biz.baxs.ca 复制完整地址" }, 400);
      }
    }
    const nextCfg = normalizeCfg({
      anubisEnabled: b.anubisEnabled !== undefined ? !!b.anubisEnabled : baseCfg.anubisEnabled,
      anubisAddr,
      daiSpreadBps: b.daiSpreadBps !== undefined ? b.daiSpreadBps : baseCfg.daiSpreadBps,
      tokenSpreadBps: b.tokenSpreadBps !== undefined ? b.tokenSpreadBps : baseCfg.tokenSpreadBps,
      usdtToUsd: b.usdtToUsd !== undefined ? b.usdtToUsd : baseCfg.usdtToUsd,
      cryptoFeeBps: b.cryptoFeeBps !== undefined ? b.cryptoFeeBps : baseCfg.cryptoFeeBps,
      usdToCnh: b.usdToCnh !== undefined ? b.usdToCnh : baseCfg.usdToCnh,
      rmbTransferFee: b.rmbTransferFee !== undefined ? b.rmbTransferFee : baseCfg.rmbTransferFee,
      platformFeeBps: b.platformFeeBps !== undefined ? b.platformFeeBps : baseCfg.platformFeeBps,
      daiCapBps: b.daiCapBps !== undefined ? b.daiCapBps : baseCfg.daiCapBps,
      platformCapBps: b.platformCapBps !== undefined ? b.platformCapBps : baseCfg.platformCapBps,
      minUsdt: b.minUsdt !== undefined ? b.minUsdt : baseCfg.minUsdt,
      minCnh: b.minCnh !== undefined ? b.minCnh : baseCfg.minCnh,
      maxUsdt: b.maxUsdt !== undefined ? b.maxUsdt : baseCfg.maxUsdt,
      addrs,
      paused: b.paused !== undefined ? !!b.paused : baseCfg.paused,
      notice: b.notice !== undefined ? b.notice : baseCfg.notice,
      updatedAt: Date.now()
    });
    if (nextCfg.minUsdt > nextCfg.maxUsdt) {
      return J({ ok: false, error: "最低起兑金额不能大于单笔上限" }, 400);
    }
    await kv.put(K_CFG, JSON.stringify(nextCfg));
    const prices = await getAnubisPrices(kv);
    return J({ ok: true, cfg: buildPublicCfg(nextCfg, prices, true), prices });
  }

  // 5) 站长手动更新订单履约状态（与机器人通过同一 D1 cnh_locks + op_ver 原子互斥，冲突时 0 队列副作用）
  if (action === "admin_status") {
    const id = String(b.orderId || "").trim().toUpperCase();
    const nextStatus = String(b.status || "");
    if (!RE_ORDER_ID.test(id)) return J({ ok: false, error: "订单号格式不对" }, 400);
    if (!CNH_STATUS_META[nextStatus]) return J({ ok: false, error: "无效状态" }, 400);
    if (!db) return J({ ok: false, error: "CNH_DB 未绑定，拒绝状态变更" }, 503);

    let order, curLock;
    try {
      [order, curLock] = await Promise.all([
        kv.get(K_ORD(id), "json"),
        db.prepare("SELECT * FROM cnh_locks WHERE order_id = ?").bind(id).first()
      ]);
    } catch (e) {
      return J({ ok: false, error: "D1/KV 读取异常" }, 503);
    }
    if (!order || !order.id) return J({ ok: false, error: "找不到该测试订单" }, 404);

    const now = Date.now();
    const opVer = crypto.randomUUID();
    const force = b.force === true;
    const isKvTerminal = order.status === "done" || order.status === "refunded" || order.status === "cancelled";
    // 历史 KV 终态保护：即使 D1 尚无该历史单锁行，非 force 绝不允许将 KV 已终态订单回退或改写为其他状态！
    if (!force && isKvTerminal && nextStatus !== order.status) {
      return J({ ok: false, error: "该历史订单已处于终态（" + order.status + "），非 force 禁止变更为 " + nextStatus }, 409);
    }

    const refVal = b.baxsRef !== undefined ? String(b.baxsRef || "").trim().toUpperCase().slice(0, 80) : String(order.baxsRef || "");
    // 严格区分省略与显式非法输入：done 分支显式传 actualCnh 时必须 > 0；cancelled / refunded 绝不将报价误记作实付！
    const hasExplicitActual = b.actualCnh !== undefined && b.actualCnh !== null && String(b.actualCnh).trim() !== "";
    let actFen = 0;
    if (nextStatus === "done") {
      if (hasExplicitActual) {
        actFen = toFen(b.actualCnh);
        if (actFen <= 0) return J({ ok: false, error: "标记完成时显式传入的实付人民币金额必须大于 0" }, 400);
      } else {
        actFen = Math.max(0, toFen(order.actualCnh || (order.quote && order.quote.cnhNet) || 0));
        if (actFen <= 0) return J({ ok: false, error: "订单缺少有效人民币报价，标记完成请显式填写大于 0 的实付金额" }, 400);
      }
    } else {
      actFen = order.actualCnh > 0 ? Math.max(0, toFen(order.actualCnh)) : 0;
    }
    const quoteFen = Math.max(0, toFen(order.quote && order.quote.cnhNet));
    const curEffStatus = (curLock && curLock.state === "unlocked")
      ? resolveUnlockedStatus(order, curLock)
      : order.status;
    const prevStatus = curEffStatus === "baxs_processing"
      ? String((curLock && curLock.prev_status) || (order.net === "ANUBIS" ? (order.chainVerified ? "usdt_received" : "pending_usdt") : "paid_usdt"))
      : curEffStatus;

    try {
      if (nextStatus === "baxs_processing") {
        // 仅允许 D1 与订单均确认已到账(usdt_received)的订单进入人工提交锁（除非显式 force）；SQL 层同步校验 prev_status='usdt_received'！
        if (!force) {
          if (curEffStatus !== "usdt_received" && !(curLock && curLock.state === "submitting" && curLock.submitting_by === "admin")) {
            return J({ ok: false, error: "订单尚未确认到账（当前：" + curEffStatus + "），禁止直接进入打款中" }, 409);
          }
          if (order.net === "ANUBIS" && !order.chainVerified) {
            return J({ ok: false, error: "Anubis 订单尚未链上验真，禁止进入打款中" }, 409);
          }
          if (curLock && curLock.baxs_ref && refVal && refVal !== String(curLock.baxs_ref)) {
            return J({ ok: false, error: "该单已绑定 BAXS 参考号 " + curLock.baxs_ref + "，非 force 禁止覆盖为 " + refVal }, 409);
          }
        }
        const baxsProcWhere = force
          ? "((cnh_locks.state = 'claimed' AND cnh_locks.expires_at <= ?) OR cnh_locks.state = 'unlocked' OR (cnh_locks.state = 'submitting' AND cnh_locks.submitting_by = 'admin')) AND (COALESCE(cnh_locks.baxs_ref, '') = '' OR ? = '' OR cnh_locks.baxs_ref = ?)"
          : "((cnh_locks.state = 'claimed' AND cnh_locks.expires_at <= ? AND cnh_locks.prev_status = 'usdt_received') OR (cnh_locks.state = 'unlocked' AND cnh_locks.prev_status = 'usdt_received') OR (cnh_locks.state = 'submitting' AND cnh_locks.submitting_by = 'admin')) AND (COALESCE(cnh_locks.baxs_ref, '') = '' OR ? = '' OR cnh_locks.baxs_ref = ?)";
        const [res] = await db.batch([
          db.prepare(
            "INSERT INTO cnh_locks (order_id, state, worker_id, nonce, claimed_at, expires_at, submitting_at, submitting_by, baxs_ref, baxs_status, prev_status, op_ver, quote_cnh_fen, updated_at) " +
            "VALUES (?, 'submitting', 'admin', ?, ?, 0, ?, 'admin', ?, 'Admin Processing', ?, ?, ?, ?) " +
            "ON CONFLICT(order_id) DO UPDATE SET state = 'submitting', worker_id = 'admin', nonce = CASE WHEN cnh_locks.state = 'submitting' AND cnh_locks.nonce != '' THEN cnh_locks.nonce ELSE excluded.nonce END, " +
            "submitting_at = CASE WHEN cnh_locks.state = 'submitting' AND cnh_locks.submitting_at > 0 THEN cnh_locks.submitting_at ELSE excluded.submitting_at END, submitting_by = 'admin', " +
            "baxs_ref = CASE WHEN COALESCE(cnh_locks.baxs_ref, '') = '' AND excluded.baxs_ref != '' THEN excluded.baxs_ref ELSE cnh_locks.baxs_ref END, baxs_status = 'Admin Processing', " +
            "prev_status = CASE WHEN cnh_locks.state = 'submitting' THEN cnh_locks.prev_status ELSE excluded.prev_status END, op_ver = excluded.op_ver, updated_at = excluded.updated_at " +
            "WHERE " + baxsProcWhere
          ).bind(id, opVer, now, now, refVal, prevStatus, opVer, quoteFen, now, now, refVal, refVal),
          db.prepare(
            "INSERT INTO cnh_active_orders (order_id, status, created_at, updated_at) " +
            "SELECT ?, 'baxs_processing', ?, ? WHERE EXISTS (SELECT 1 FROM cnh_locks WHERE order_id = ? AND op_ver = ?) " +
            "ON CONFLICT(order_id) DO UPDATE SET status = 'baxs_processing', updated_at = excluded.updated_at"
          ).bind(id, Number(order.createdAt || now), now, id, opVer)
        ]);
        if (!res || !res.meta || res.meta.changes !== 1) {
          return J({ ok: false, error: "机器人正持有此单有效租约、已有不同 FO 参考号或已进入终态，禁止重复进入打款！" }, 409);
        }
      } else if (nextStatus === "done" || nextStatus === "refunded" || nextStatus === "cancelled") {
        // 同终态重试：金融字段一致时幂等修复 KV 镜像，禁止不同终态互盖（done / refunded / cancelled 均不可逆）
        if (!force && curLock && curLock.state === nextStatus) {
          if (nextStatus === "done") {
            const sameRef = !refVal || refVal === String(curLock.baxs_ref || "");
            const sameAmt = !actFen || actFen === Number(curLock.actual_cnh_fen || 0);
            if (!sameRef || !sameAmt) {
              return J({ ok: false, error: "已完成订单的参考号/实付金额已锁定不可篡改（如需审计纠偏请传 force=true）" }, 409);
            }
          }
          await db.prepare(
            "DELETE FROM cnh_active_orders WHERE order_id = ? AND EXISTS (SELECT 1 FROM cnh_locks WHERE order_id = ? AND state = ?)"
          ).bind(id, id, nextStatus).run();
          order.status = nextStatus;
          if (curLock.baxs_ref) order.baxsRef = String(curLock.baxs_ref);
          if (curLock.actual_cnh_fen > 0) order.actualCnh = fromFen(curLock.actual_cnh_fen);
          if (nextStatus === "done" && curLock.done_at > 0) order.doneAt = Number(curLock.done_at);
          order.updatedAt = now;
          await kv.put(K_ORD(id), JSON.stringify(order));
          return J({ ok: true, idempotent: true, order });
        }

        // 终态互斥：非 force 严禁覆盖 done / refunded / cancelled 任意终态、机器人 submitting / 有效 claimed，且禁止覆盖已有非空 baxs_ref！
        const whereGuard = force
          ? "1 = 1"
          : (nextStatus === "done"
              ? "(cnh_locks.state NOT IN ('done', 'refunded', 'cancelled') AND NOT (cnh_locks.state = 'claimed' AND cnh_locks.expires_at > ?) AND (cnh_locks.state != 'submitting' OR cnh_locks.submitting_by = 'admin') AND (COALESCE(cnh_locks.baxs_ref, '') = '' OR ? = '' OR cnh_locks.baxs_ref = ?))"
              : "(cnh_locks.state NOT IN ('submitting', 'done', 'refunded', 'cancelled') AND NOT (cnh_locks.state = 'claimed' AND cnh_locks.expires_at > ?) AND (COALESCE(cnh_locks.baxs_ref, '') = '' OR ? = '' OR cnh_locks.baxs_ref = ?))");
        const stmt = force
          ? db.prepare(
              "INSERT INTO cnh_locks (order_id, state, worker_id, nonce, claimed_at, expires_at, submitting_at, submitting_by, baxs_ref, baxs_status, prev_status, op_ver, quote_cnh_fen, actual_cnh_fen, done_at, updated_at) " +
              "VALUES (?, ?, 'admin', '', ?, 0, ?, 'admin', ?, ?, ?, ?, ?, ?, ?, ?) " +
              "ON CONFLICT(order_id) DO UPDATE SET state = excluded.state, baxs_ref = CASE WHEN excluded.baxs_ref != '' THEN excluded.baxs_ref ELSE cnh_locks.baxs_ref END, " +
              "baxs_status = excluded.baxs_status, op_ver = excluded.op_ver, actual_cnh_fen = CASE WHEN excluded.actual_cnh_fen > 0 THEN excluded.actual_cnh_fen ELSE cnh_locks.actual_cnh_fen END, " +
              "done_at = CASE WHEN excluded.state = 'done' THEN excluded.done_at ELSE cnh_locks.done_at END, updated_at = excluded.updated_at"
            ).bind(id, nextStatus, now, now, refVal, nextStatus === "done" ? "Admin Confirmed" : nextStatus, prevStatus, opVer, quoteFen, actFen, nextStatus === "done" ? now : 0, now)
          : db.prepare(
              "INSERT INTO cnh_locks (order_id, state, worker_id, nonce, claimed_at, expires_at, submitting_at, submitting_by, baxs_ref, baxs_status, prev_status, op_ver, quote_cnh_fen, actual_cnh_fen, done_at, updated_at) " +
              "VALUES (?, ?, 'admin', '', ?, 0, ?, 'admin', ?, ?, ?, ?, ?, ?, ?, ?) " +
              "ON CONFLICT(order_id) DO UPDATE SET state = excluded.state, baxs_ref = CASE WHEN COALESCE(cnh_locks.baxs_ref, '') = '' AND excluded.baxs_ref != '' THEN excluded.baxs_ref ELSE cnh_locks.baxs_ref END, " +
              "baxs_status = excluded.baxs_status, op_ver = excluded.op_ver, actual_cnh_fen = CASE WHEN excluded.actual_cnh_fen > 0 THEN excluded.actual_cnh_fen ELSE cnh_locks.actual_cnh_fen END, " +
              "done_at = CASE WHEN excluded.state = 'done' THEN excluded.done_at ELSE cnh_locks.done_at END, updated_at = excluded.updated_at " +
              "WHERE " + whereGuard
            ).bind(id, nextStatus, now, now, refVal, nextStatus === "done" ? "Admin Confirmed" : nextStatus, prevStatus, opVer, quoteFen, actFen, nextStatus === "done" ? now : 0, now, now, refVal, refVal);

        const [res] = await db.batch([
          stmt,
          db.prepare(
            "DELETE FROM cnh_active_orders WHERE order_id = ? AND EXISTS (SELECT 1 FROM cnh_locks WHERE order_id = ? AND op_ver = ?)"
          ).bind(id, id, opVer)
        ]);
        if (!res || !res.meta || res.meta.changes !== 1) {
          return J({ ok: false, error: "冲突拦截：该单已被机器人锁定提交、参考号冲突或已处于终态（done/refunded/cancelled），禁止直接覆盖" }, 409);
        }
      } else {
        // usdt_received / paid_usdt / pending_usdt：与 bot_claim 同表原子互斥（杜绝竞态与终态分叉；submitting 锁须走 admin_unlock_stuck，有 FO 号永不回退）
        const nonTermStmt = force
          ? db.prepare(
              "INSERT INTO cnh_locks (order_id, state, worker_id, nonce, claimed_at, expires_at, submitting_at, submitting_by, baxs_ref, baxs_status, prev_status, op_ver, quote_cnh_fen, updated_at) " +
              "VALUES (?, 'unlocked', 'admin', '', 0, 0, 0, '', '', 'Admin Status', ?, ?, ?, ?) " +
              "ON CONFLICT(order_id) DO UPDATE SET state = 'unlocked', worker_id = 'admin', nonce = '', expires_at = 0, submitting_at = 0, submitting_by = '', " +
              "baxs_status = 'Admin Status', prev_status = excluded.prev_status, op_ver = excluded.op_ver, quote_cnh_fen = excluded.quote_cnh_fen, updated_at = excluded.updated_at " +
              "WHERE cnh_locks.state NOT IN ('done', 'submitting') AND COALESCE(cnh_locks.baxs_ref, '') = ''"
            ).bind(id, nextStatus, opVer, quoteFen, now)
          : db.prepare(
              "INSERT INTO cnh_locks (order_id, state, worker_id, nonce, claimed_at, expires_at, submitting_at, submitting_by, baxs_ref, baxs_status, prev_status, op_ver, quote_cnh_fen, updated_at) " +
              "VALUES (?, 'unlocked', 'admin', '', 0, 0, 0, '', '', 'Admin Status', ?, ?, ?, ?) " +
              "ON CONFLICT(order_id) DO UPDATE SET state = 'unlocked', worker_id = 'admin', nonce = '', expires_at = 0, submitting_at = 0, submitting_by = '', " +
              "baxs_status = 'Admin Status', prev_status = excluded.prev_status, op_ver = excluded.op_ver, quote_cnh_fen = excluded.quote_cnh_fen, updated_at = excluded.updated_at " +
              "WHERE ((cnh_locks.state = 'claimed' AND cnh_locks.expires_at <= ?) OR cnh_locks.state = 'unlocked') AND COALESCE(cnh_locks.baxs_ref, '') = ''"
            ).bind(id, nextStatus, opVer, quoteFen, now, now);
        const [res] = await db.batch([
          nonTermStmt,
          db.prepare(
            "INSERT INTO cnh_active_orders (order_id, status, created_at, updated_at) " +
            "SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM cnh_locks WHERE order_id = ? AND op_ver = ?) " +
            "ON CONFLICT(order_id) DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at"
          ).bind(id, nextStatus, Number(order.createdAt || now), now, id, opVer)
        ]);
        if (!res || !res.meta || res.meta.changes !== 1) {
          return J({ ok: false, error: "该单存在活跃锁、submitting 提交锁、已生成 FO 参考号或已处于终态，禁止直接回退；无 FO 卡单请走 admin_unlock_stuck" }, 409);
        }
      }
    } catch (e) {
      if (/UNIQUE/i.test(String(e))) return J({ ok: false, error: "BAXS 参考号已被其他订单占用" }, 409);
      return J({ ok: false, error: "D1 锁事务异常，已安全拒绝对订单做状态变更" }, 503);
    }

    // D1 提交成功后严格回读最终权威记录（验证 op_ver 一致，回读失败返回 503 可重试，确保 D1/KV 100% 一致）
    let committedLock = null;
    try {
      committedLock = await db.prepare("SELECT baxs_ref, actual_cnh_fen, op_ver FROM cnh_locks WHERE order_id = ?").bind(id).first();
    } catch (e) {
      return J({ ok: false, error: "D1 权威状态回读失败，请重试以补齐镜像" }, 503);
    }
    if (!committedLock || String(committedLock.op_ver || "") !== opVer) {
      return J({ ok: false, error: "并发状态已覆盖本次提交，请刷新核对最新权威状态" }, 409);
    }
    order.status = nextStatus;
    if (committedLock.baxs_ref) {
      order.baxsRef = String(committedLock.baxs_ref);
    }
    if (nextStatus === "done") {
      order.actualCnh = fromFen(committedLock.actual_cnh_fen > 0 ? committedLock.actual_cnh_fen : actFen);
      order.doneAt = now;
    }
    if (b.adminNote !== undefined) order.adminNote = String(b.adminNote || "").trim().slice(0, 200);
    order.updatedAt = now;
    await kv.put(K_ORD(id), JSON.stringify(order));

    const notifyWal = isAddr(order.wallet) ? order.wallet : (isAddr(order.fromAddr) ? order.fromAddr : "");
    if (notifyWal && (nextStatus === "done" || nextStatus === "refunded" || nextStatus === "usdt_received")) {
      const assetLabel = (order.tokenAmt || order.usdt) + " " + (order.asset || "USDT");
      let msg = "";
      if (nextStatus === "usdt_received") {
        msg = "💴 订单 " + order.id + " 的 " + assetLabel + " 已确认到账，正在通过持牌合规结汇通道安排人民币直付至您的银行卡。";
      } else if (nextStatus === "done") {
        msg = "✅ 订单 " + order.id + " 人民币 ¥" + Number(order.actualCnh || 0).toFixed(2) + " 已通过持牌合规结汇通道汇出至您的 " + (order.recipient ? order.recipient.bankName : "银行卡") + (order.baxsRef ? ("（结汇回执号：" + order.baxsRef + "）") : "") + "，请查收！";
      } else if (nextStatus === "refunded") {
        const safeNote = sanitizePublicCnhText(order.adminNote || "");
        msg = "↩️ 订单 " + order.id + " 已处理退回 " + assetLabel + (safeNote ? ("：" + safeNote) : "") + "。";
      }
      if (msg) {
        try { await pushInbox(kv, notifyWal, "sys", msg, "#/cnh"); } catch (e) {}
      }
    }

    return J({ ok: true, order });
  }

  return J({ ok: false, error: "未知操作" }, 400);
}
