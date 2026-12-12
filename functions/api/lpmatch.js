// 🤝 撮合 LP v2 接口（三币分期拼车 · 满额统一发车 · 满 30 天默认自动续期 · 每 3 天统一结算与部分撤出）
// 纯普通 EOA 专户模式（零自定义托管合约），全链路链上 Transfer 回执核验 + 防重放。

import { rpcFetch } from "../../lib/rpcfetch.js";
import { RPCS } from "../../lib/teamlib.js";
import { recoverAddress } from "../../lib/evmsig.js";
import { pushInbox } from "../../lib/inbox.js";
import { alertOwner } from "../../lib/alert.js";
import { FLAGGED, STOLEN_VICTIMS, MALICIOUS_7702, getRefundBlockInfo, listStaticBlacklist } from "../../lib/flagged.js";
import {
  LPMATCH,
  BATCH_TRANSFER,
  splitBatchSettlement,
  planBatchExit,
  distributeBatchExit,
  allocateLaunchFifo,
  rebalanceQueuedAil,
  reconcileEntriesWithRefundLedger,
  computeRefundCap,
  validateRefundSettlement,
  classifyUserVaultTransfers,
  claimText,
  reinvestText,
  exitText,
  cancelExitText,
  refundReqText,
  cancelRefundText,
  adminText
} from "../../lib/lpmatch.js";

const T_XFER    = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const K_CFG     = "lpmatch:cfg";
const K_BATCHES = "lpmatch:batches";
const K_ENTRIES = "lpmatch:entries";
const K_SETTLES = "lpmatch:settles";
const K_PEND_PREFIX = "lpmatch:pend:";
const K_PAYOUTS = "lpmatch:payouts";
const K_ACCTS   = "lpmatch:accts"; // { platform: { earned, paid, recouped } }
const K_RF_LEDGER  = "lpmatch:rf_ledger";
const K_RF_DONE_EN = "lpmatch:rf_done_en:";
const K_RF_DONE_TX = "lpmatch:rf_done_tx:";
const K_RF_LOCK_EN = "lpmatch:rf_lock_en:";
const K_RF_LOCK_TX = "lpmatch:rf_lock_tx:";
const K_RF_BATCH_LOCKS = "lpmatch:rf_batch_locks";
const K_BLACKLIST  = "lpmatch:blacklist";
const BLOCKSCOUT_API = "https://browser.anubispace.org/api/v2";
const PEND_CLEANUP_AGE_MS = 90000;

const SEL = {
  bal: "0x70a08231",
  reserves: "0x0902f1ac",
  lpOf: "0x963fdeb3",
  pending: "0xb3204c26",
  turbClaimed: "0x9886c2a5",
  nameOf: "0xf5c57382",
  resolve: "0x461a4478"
};
const NAME_REGS = {
  ailgns: "0xbc408e9d7350967e7247c917a086cb4ece0ed988",
  lgns:   "0x93af23fe74e5180f54f0996fa6bb6c157775f7f3"
};

function encAbiStr(s) {
  const bytes = new TextEncoder().encode(s);
  let hex = "";
  for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, "0");
  const lenHex = bytes.length.toString(16).padStart(64, "0");
  const padLen = Math.ceil(hex.length / 64) * 64 || 64;
  return "0000000000000000000000000000000000000000000000000000000000000020" + lenHex + hex.padEnd(padLen, "0");
}
function decAbiStr(hex) {
  if (!hex || hex.length < 130) return "";
  try {
    const off = parseInt(hex.slice(2, 66), 16) * 2;
    const len = parseInt(hex.slice(2 + off, 66 + off), 16);
    if (!len || len > 256) return "";
    const raw = hex.slice(66 + off, 66 + off + len * 2);
    const arr = new Uint8Array(len);
    for (let i = 0; i < len; i++) arr[i] = parseInt(raw.slice(i * 2, i * 2 + 2), 16);
    return new TextDecoder().decode(arr);
  } catch (e) { return ""; }
}
function parseDomainInput(raw) {
  let d = String(raw || "").trim().toLowerCase().replace(/^\.+|\.+$/g, "");
  if (!d) return null;
  if (!d.includes(".")) d = d + ".ailgns";
  const m = d.match(/^([a-z0-9\u4e00-\u9fff-]{2,32})\.(ailgns|lgns)$/);
  return m ? { label: m[1], tld: m[2], full: m[1] + "." + m[2], reg: NAME_REGS[m[2]] } : { bad: true, raw: d };
}

const low = (s) => String(s || "").toLowerCase();
const isAddr = (s) => /^0x[0-9a-f]{40}$/.test(low(s));
const isTx = (s) => /^0x[0-9a-f]{64}$/.test(low(s));
const pad = (a) => "0x" + low(a).replace(/^0x/, "").padStart(64, "0");
const padRaw = (a) => low(a).replace(/^0x/, "").padStart(64, "0");
const r6 = (v) => Math.floor((Number(v) || 0) * 1e6 + 1e-9) / 1e6;
const J = (o, s) => new Response(JSON.stringify(o), {
  status: s || 200,
  headers: {
    "content-type": "application/json",
    "cache-control": "no-store, no-cache, must-revalidate, private",
    "pragma": "no-cache",
    "vary": "x-key"
  }
});

function bi(h) { try { return h && h.length >= 3 ? BigInt(h) : 0n; } catch (e) { return 0n; } }
function toBi(v) { try { const b = BigInt(v || "0"); return b > 0n ? b : 0n; } catch (e) { return 0n; } }
function word(h, i) { return "0x" + String(h || "").slice(2 + i * 64, 66 + i * 64); }
function toDec(wei, dec) {
  const b = BigInt(wei || 0n);
  if (b <= 0n) return 0;
  const d = BigInt(dec);
  if (dec >= 6) return Number(b / (10n ** (d - 6n))) / 1e6;
  return Number(b) / Math.pow(10, dec);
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
      if (j.error) throw new Error(j.error.message || "RPC_ERR");
      return j.result;
    } catch (e) { err = e; }
  }
  throw err || new Error("RPC_FAIL");
}

async function rpcBatch(calls) {
  if (!Array.isArray(calls) || !calls.length) return [];
  const payload = calls.map((c, i) => ({ jsonrpc: "2.0", id: i, method: c.method, params: c.params || [] }));
  for (let k = 0; k < RPCS.length; k++) {
    try {
      const r = await rpcFetch(RPCS[k], {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload)
      });
      const arr = await r.json();
      if (Array.isArray(arr) && arr.length === calls.length) {
        const out = new Array(calls.length);
        let anyErr = false;
        for (const it of arr) {
          if (!it || typeof it.id !== "number" || it.error) { anyErr = true; break; }
          out[it.id] = it.result;
        }
        if (!anyErr) return out;
      }
    } catch (e) {}
  }
  return Promise.all(calls.map((c) => rpc(c.method, c.params || [])));
}

function trimEntries(list) {
  const arr = Array.isArray(list) ? list : [];
  const live = [];
  const done = [];
  for (const e of arr) {
    if (!e) continue;
    if (e.status === "exited" || e.status === "refunded") done.push(e);
    else live.push(e);
  }
  return live.concat(done.slice(0, 600));
}

function fmtWeiClean(wei, dec) {
  const v = toDec(toBi(wei), dec);
  return dec === 9 ? v.toFixed(2).replace(/\.?0+$/, "") : v.toFixed(6).replace(/\.?0+$/, "");
}

async function loadRfLedger(kv) {
  const raw = kv ? await kv.get(K_RF_LEDGER, "json").catch(() => null) : null;
  return {
    byEntry: (raw && raw.byEntry && typeof raw.byEntry === "object") ? raw.byEntry : {},
    byTx: (raw && raw.byTx && typeof raw.byTx === "object") ? raw.byTx : {},
    recent: (raw && Array.isArray(raw.recent)) ? raw.recent : []
  };
}

async function loadBatchLocks(kv, nowMs) {
  const raw = kv ? await kv.get(K_RF_BATCH_LOCKS, "json").catch(() => null) : null;
  const out = {};
  const ttlMs = LPMATCH.refundLockTtlSec * 1000;
  if (raw && typeof raw === "object") {
    for (const [k, v] of Object.entries(raw)) {
      if (v && (nowMs - (Number(v.lockedAt) || 0)) < ttlMs) out[k] = v;
    }
  }
  return out;
}

function sameTxUsageOf(en, entries, rfLedger) {
  const txL = low(en && en.depositTx);
  if (!isTx(txL)) return { activeOrExitedSameTxWei: 0n, kvRefundedSameTxWei: 0n };
  let activeOrExitedSameTxWei = 0n;
  let kvRefundedSameTxWei = 0n;
  for (const x of (entries || [])) {
    if (!x || low(x.depositTx) !== txL) continue;
    const w = toBi(x.amtWei);
    if (x.status === "active" || x.status === "exit_requested" || x.status === "exited") activeOrExitedSameTxWei += w;
    else if (x.status === "refunded") kvRefundedSameTxWei += w;
  }
  const ledTx = rfLedger && rfLedger.byTx && rfLedger.byTx[txL];
  if (ledTx && toBi(ledTx.totalRefundedWei) > kvRefundedSameTxWei) {
    kvRefundedSameTxWei = toBi(ledTx.totalRefundedWei);
  }
  return { activeOrExitedSameTxWei, kvRefundedSameTxWei };
}

async function scanVaultOutgoingOnce(vaultAddr, minDepositAtMs) {
  const vaultL = low(vaultAddr);
  const outItems = [];
  let cursor = null;
  const cutoff = minDepositAtMs > 0 ? (minDepositAtMs - 180000) : 0;
  try {
    for (let pg = 0; pg < 6; pg++) {
      let url = `${BLOCKSCOUT_API}/addresses/${vaultL}/token-transfers?filter=from`;
      if (cursor) {
        const qs = new URLSearchParams();
        for (const [k, v] of Object.entries(cursor)) if (v !== undefined && v !== null) qs.set(k, String(v));
        const s = qs.toString();
        if (s) url += "&" + s;
      }
      const data = await fetchJsonWithRetry(url, 8000);
      const list = Array.isArray(data && data.items) ? data.items : [];
      let hitOld = false;
      for (const it of list) {
        outItems.push(it);
        const ts = Date.parse((it && it.timestamp) || "") || 0;
        if (cutoff > 0 && ts > 0 && ts < cutoff) hitOld = true;
      }
      cursor = (data && data.next_page_params && typeof data.next_page_params === "object") ? data.next_page_params : null;
      if (hitOld || !cursor || list.length === 0) break;
    }
    return { ok: true, items: outItems };
  } catch (e) {
    return { ok: false, err: (e && e.message) || "VAULT_SCAN_FAIL", items: [] };
  }
}

async function fetchJsonWithRetry(url, timeoutMs) {
  const ms = timeoutMs || 7000;
  let lastErr = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => { try { ctrl.abort(); } catch (e) {} }, ms) : null;
    try {
      const r = await fetch(url, {
        headers: { "user-agent": "AiLGNS-Audit/1.0", "accept": "application/json" },
        signal: ctrl ? ctrl.signal : undefined
      });
      if (!r.ok) throw new Error("HTTP_" + r.status);
      const j = await r.json();
      if (timer) clearTimeout(timer);
      return j;
    } catch (e) {
      if (timer) clearTimeout(timer);
      lastErr = e;
    }
  }
  throw lastErr || new Error("FETCH_FAIL");
}

async function scanUserVaultOnChain(kv, cfg, en, entries, payouts, rfLedger, depositAtMs, bindRefundTx, extraTargetAddr) {
  const user = low(en.user);
  const extraAddr = (isAddr(extraTargetAddr) && low(extraTargetAddr) !== user) ? low(extraTargetAddr) : "";
  const vault = low(cfg.vault);
  const tokenAddr = low(en.tokenAddr);
  const tokenDec = Number(en.tokenDec) || 18;
  const bindTxL = isTx(bindRefundTx) ? low(bindRefundTx) : "";

  const recRefundSet = new Set();
  const recPayoutSet = new Set();
  for (const x of (entries || [])) {
    if (x && isTx(x.returnTx)) recRefundSet.add(low(x.returnTx));
  }
  for (const py of (payouts || [])) {
    if (py && isTx(py.payTx)) recPayoutSet.add(low(py.payTx));
  }
  if (rfLedger && rfLedger.byEntry) {
    for (const r of Object.values(rfLedger.byEntry)) {
      if (r && isTx(r.refundTx)) recRefundSet.add(low(r.refundTx));
    }
  }
  if (rfLedger && rfLedger.byTx) {
    for (const r of Object.values(rfLedger.byTx)) {
      for (const t of (r && Array.isArray(r.refundTxs) ? r.refundTxs : [])) {
        if (t && isTx(t.tx)) recRefundSet.add(low(t.tx));
      }
    }
  }

  const allItems = [];
  let curCursor = null;
  let scannedPages = 0;
  try {
    for (let p = 0; p < 3; p++) {
      let url = `${BLOCKSCOUT_API}/addresses/${user}/token-transfers`;
      if (curCursor) {
        const qs = new URLSearchParams();
        for (const [k, v] of Object.entries(curCursor)) {
          if (v !== undefined && v !== null) qs.set(k, String(v));
        }
        const qStr = qs.toString();
        if (qStr) url += "?" + qStr;
      }
      const data = await fetchJsonWithRetry(url, 7000);
      scannedPages++;
      const items = Array.isArray(data && data.items) ? data.items : [];
      for (const it of items) allItems.push(it);
      curCursor = (data && data.next_page_params && typeof data.next_page_params === "object") ? data.next_page_params : null;
      if (!curCursor || items.length === 0) break;
    }
  } catch (e) {
    return {
      scanOk: false,
      scanErr: (e && e.message) || "SCAN_FAIL",
      scannedPages,
      inTxs: [],
      outTxs: [],
      unrecordedOuts: [],
      totalInWei: 0n,
      totalOutWei: 0n,
      unrecordedOutAfterDepositWei: 0n
    };
  }

  const raw = classifyUserVaultTransfers(allItems, {
    vault,
    user,
    tokenAddr,
    tokenDec,
    depositAtMs,
    recordedRefundTxs: recRefundSet,
    recordedPayoutTxs: recPayoutSet
  });

  // 若已核实改派安全新退款地址，同样全量扫描「专户 → 新退款地址」的转出流水，彻底杜绝向新地址重复退币
  let extraOutTxs = [];
  if (extraAddr) {
    const extraItems = [];
    let eCursor = null;
    try {
      for (let p = 0; p < 2; p++) {
        let url = `${BLOCKSCOUT_API}/addresses/${extraAddr}/token-transfers`;
        if (eCursor) {
          const qs = new URLSearchParams();
          for (const [k, v] of Object.entries(eCursor)) {
            if (v !== undefined && v !== null) qs.set(k, String(v));
          }
          const qStr = qs.toString();
          if (qStr) url += "?" + qStr;
        }
        const data = await fetchJsonWithRetry(url, 7000);
        scannedPages++;
        const items = Array.isArray(data && data.items) ? data.items : [];
        for (const it of items) extraItems.push(it);
        eCursor = (data && data.next_page_params && typeof data.next_page_params === "object") ? data.next_page_params : null;
        if (!eCursor || items.length === 0) break;
      }
    } catch (e) {
      return {
        scanOk: false,
        scanErr: "SAFE_ADDR_" + ((e && e.message) || "SCAN_FAIL"),
        scannedPages,
        inTxs: [],
        outTxs: [],
        unrecordedOuts: [],
        totalInWei: 0n,
        totalOutWei: 0n,
        unrecordedOutAfterDepositWei: 0n
      };
    }
    const rawExtra = classifyUserVaultTransfers(extraItems, {
      vault,
      user: extraAddr,
      tokenAddr,
      tokenDec,
      depositAtMs,
      recordedRefundTxs: recRefundSet,
      recordedPayoutTxs: recPayoutSet
    });
    extraOutTxs = (rawExtra.outTxs || []).map((o) => ({ ...o, toAddr: extraAddr }));
    for (const o of (rawExtra.unrecordedOuts || [])) {
      raw.unrecordedOuts.push({ ...o, toAddr: extraAddr });
    }
  }

  // 对 Blockscout 标出的所有未登记转出，二次直连 RPC 核验回执 + 查独立 KV rftx/ptx 防止误判或漏判
  const verifiedUnrec = [];
  let unrecWei = 0n;
  for (const o of raw.unrecordedOuts.slice(0, 10)) {
    if (bindTxL && o.tx === bindTxL) continue;
    const [kvRf, kvPt, rc] = await Promise.all([
      kv ? kv.get("lpmatch:rftx:" + o.tx).catch(() => null) : null,
      kv ? kv.get("lpmatch:ptx:" + o.tx).catch(() => null) : null,
      rpc("eth_getTransactionReceipt", [o.tx]).catch(() => null)
    ]);
    if (kvRf) { o.matchedKind = "refund_recorded"; continue; }
    if (kvPt) { o.matchedKind = "payout_recorded"; continue; }
    if (!rc || rc.status !== "0x1") continue;
    const exactWei = sumTransfer(rc, tokenAddr, vault, o.toAddr || user);
    if (exactWei <= 0n) continue;
    o.wei = exactWei.toString();
    o.amtNum = tokenDec === 9 ? Math.floor(toDec(exactWei, 9) * 100) / 100 : r6(toDec(exactWei, tokenDec));
    o.rpcVerified = true;
    verifiedUnrec.push(o);
    unrecWei += exactWei;
  }

  return {
    scanOk: true,
    scanErr: "",
    scannedPages,
    inTxs: raw.inTxs,
    outTxs: raw.outTxs.concat(extraOutTxs),
    unrecordedOuts: verifiedUnrec,
    totalInWei: raw.totalInWei,
    totalOutWei: raw.totalOutWei,
    unrecordedOutAfterDepositWei: unrecWei
  };
}

/**
 * 发车前退款 / 撤销退款全链路链上多重核验（绝对防多退、防重复退、防并发覆盖、防取消已打款订单）。
 */
async function loadBlacklistMap(kv) {
  if (!kv) return {};
  const raw = await kv.get(K_BLACKLIST, "json").catch(() => null);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    const a = low(k);
    if (isAddr(a) && v && typeof v === "object") out[a] = v;
  }
  return out;
}

async function checkAddrEip7702(addr) {
  const a = low(addr);
  if (!isAddr(a)) return { is7702: false, delegate: "", malicious: false, maliciousReason: "" };
  const code = String((await rpc("eth_getCode", [a, "latest"]).catch(() => "0x")) || "0x").toLowerCase();
  const m = code.match(/^0xef0100([0-9a-f]{40})$/);
  if (!m) return { is7702: false, delegate: "", malicious: false, maliciousReason: "" };
  const delegate = "0x" + m[1];
  const malReason = MALICIOUS_7702[delegate] || "";
  return { is7702: true, delegate, malicious: !!malReason, maliciousReason: malReason };
}

function buildAdminBlacklist(blMap, entries, payouts) {
  const map = {};
  for (const it of listStaticBlacklist(blMap)) {
    map[it.addr] = { ...it };
  }
  for (const [addr, d] of Object.entries(blMap || {})) {
    const a = low(addr);
    if (!isAddr(a) || !d) continue;
    const base = map[a];
    const safeRaw = d.safeRefundTo !== undefined ? d.safeRefundTo : (base && base.safeRefundTo);
    const kindVal = d.kind === "hacker" ? "hacker" : "stolen";
    const safeTo = (kindVal === "stolen" && isAddr(safeRaw) && low(safeRaw) !== a && !FLAGGED[low(safeRaw)] && !STOLEN_VICTIMS[low(safeRaw)] && !(blMap && blMap[low(safeRaw)])) ? low(safeRaw) : "";
    map[a] = {
      addr: a,
      kind: kindVal,
      reason: String(d.reason || (base && base.reason) || "已列入被盗防盗黑名单"),
      ticketId: String(d.ticketId || (base && base.ticketId) || ""),
      source: base ? "both" : "dynamic",
      at: Number(d.at) || (base ? base.at : 0),
      by: String(d.by || ""),
      safeRefundTo: safeTo,
      safeRefundTicket: safeTo ? String(d.safeRefundTicket || (base && base.safeRefundTicket) || d.ticketId || "") : "",
      safeRefundNote: safeTo ? String(d.safeRefundNote || (base && base.safeRefundNote) || "") : "",
      safeRefundAt: safeTo ? (Number(d.safeRefundAt) || (base ? base.safeRefundAt : 0)) : 0
    };
  }
  const byUserEntries = {};
  for (const e of (entries || [])) {
    if (!e || !e.user) continue;
    const u = low(e.user);
    if (!map[u]) continue;
    if (!byUserEntries[u]) byUserEntries[u] = { total: 0, pendRf: 0, live: 0, pendSummary: [] };
    byUserEntries[u].total++;
    if (e.status === "refund_requested") {
      byUserEntries[u].pendRf++;
      byUserEntries[u].pendSummary.push((e.amtNum || 0) + " " + (e.tokenSym || ""));
    }
    if (e.status === "queued" || e.status === "refund_requested" || e.status === "active" || e.status === "exit_requested") {
      byUserEntries[u].live++;
    }
  }
  const byUserPay = {};
  for (const py of (payouts || [])) {
    if (!py || py.status !== "requested" || !py.to) continue;
    const u = low(py.to);
    if (!map[u]) continue;
    byUserPay[u] = (byUserPay[u] || 0) + 1;
  }
  const list = Object.values(map).map((it) => {
    const st = byUserEntries[it.addr] || { total: 0, pendRf: 0, live: 0, pendSummary: [] };
    return {
      ...it,
      entryCount: st.total,
      liveEntryCount: st.live,
      pendRefundCount: st.pendRf,
      pendRefundSummary: st.pendSummary.slice(0, 4).join(" + "),
      pendPayoutCount: byUserPay[it.addr] || 0
    };
  }).sort((x, y) => (y.pendRefundCount - x.pendRefundCount) || (y.liveEntryCount - x.liveEntryCount) || ((y.at || 0) - (x.at || 0)));
  return { list, map };
}

function blockedUserError(info) {
  return "🚨 防盗冻结保护：该钱包已列入被盗/黑客安全黑名单（" + (info && info.reason ? info.reason : "地址已冻结") + "），已暂停一切自助退款、提现与操作，防止资产落入黑客手中！若您是真实失主，请前往「反馈工单」页联系人工核实处理。";
}

async function auditEntryForRefund(kv, cfg, en, batches, entries, payouts, rfLedger, opts) {
  opts = opts || {};
  const txL = low(en.depositTx);
  const hasOnChainTx = isTx(txL);
  const isReinvest = txL === "reinvest-compound";
  const reqWei = toBi(en.amtWei);
  const tokenDec = Number(en.tokenDec) || 18;
  const ignoreLockToken = String(opts.ignoreLockToken || "");
  const bindRefundTx = isTx(opts.bindRefundTx) ? low(opts.bindRefundTx) : "";
  const checks = [];
  const addChk = (ok, label, detail, level) => checks.push({ ok: !!ok, level: level || (ok ? "ok" : "bad"), label, detail: detail || "" });

  // -1) 争议暂缓硬拦截：站长标为争议挂起的订单严禁退款，须核实完毕手动解除暂缓后方可放行
  if (opts.forPayout === true && en && en.disputeHold) {
    const dh = en.disputeHold;
    const msg = "⏸ 争议暂缓拦截（" + (dh.label || "争议待核实") + "）：" + (dh.reason || "该订单已挂起暂不退") + " — 请核实完毕并点「解除暂缓」后再退款！";
    addChk(false, "争议暂缓拦截", msg, "bad");
    return { ok: false, code: "DISPUTE_HOLD", error: msg, checks, disputeHold: dh };
  }

  // 0) 最高优先级：被盗/黑客防盗黑名单硬拦截（绝对禁止向被盗地址或黑客原路退款；仅当站长已核实失主并登记安全新退款地址时允许改派新地址）
  const blMap = opts.blacklistMap || (kv ? await loadBlacklistMap(kv) : {});
  const blockInfo = getRefundBlockInfo(en.user, blMap);
  let refundTo = low(en.user);
  let isRedirected = false;
  let redirectTicket = "";
  let redirectNote = "";
  if (blockInfo) {
    const canSafeRedirect = Boolean(
      opts.forPayout === true &&
      !opts.forCancel &&
      blockInfo.kind === "stolen" &&
      isAddr(blockInfo.safeRefundTo) &&
      low(blockInfo.safeRefundTo) !== low(en.user) &&
      !getRefundBlockInfo(blockInfo.safeRefundTo, blMap)
    );
    if (!canSafeRedirect) {
      addChk(false, "防盗黑名单拦截", blockInfo.reason, "bad");
      return {
        ok: false,
        code: "BLACKLISTED_ADDR",
        error: "🚨 安全拦截：该钱包已列入被盗/黑客安全黑名单（" + blockInfo.reason + "），严禁原路退款或打款给黑客！如需核实真实失主，请人工核对工单后再登记安全新退款地址。",
        checks,
        blockInfo
      };
    }
    refundTo = low(blockInfo.safeRefundTo);
    isRedirected = true;
    redirectTicket = String(blockInfo.safeRefundTicket || blockInfo.ticketId || "");
    redirectNote = String(blockInfo.safeRefundNote || "站长已核实失主身份，改派安全新地址退款");
    addChk(
      true,
      "被盗失主改派安全新退款地址",
      "⚠️ 原被盗地址 " + low(en.user).slice(0, 10) + "… 严禁打款！已按核实记录（工单 #" + (redirectTicket || "核实") + "）改派至安全新钱包 " + refundTo + "（尾号 " + refundTo.slice(-4) + "）",
      "warn"
    );
  } else {
    addChk(true, "防盗黑名单校验", "该地址未在被盗/黑客黑名单中");
  }

  // 0b) 链上实时检测目标收款钱包的恶意 EIP-7702 自动扫币合约（改派时检测核实的新安全地址）
  let eip7702 = { is7702: false, delegate: "", malicious: false, maliciousReason: "" };
  if (opts.forPayout || opts.requireScan !== false) {
    eip7702 = await checkAddrEip7702(refundTo).catch(() => ({ is7702: false, delegate: "", malicious: false, maliciousReason: "" }));
    if (eip7702.malicious) {
      addChk(false, "链上 EIP-7702 扫币合约拦截", "检测到收款钱包绑定恶意委托合约 " + eip7702.delegate.slice(0, 10) + "…：" + eip7702.maliciousReason, "bad");
      return {
        ok: false,
        code: "MALICIOUS_EIP7702",
        error: "🚨 链上实时拦截：检测到收款钱包 " + refundTo + " 已绑定已知恶意 EIP-7702 自动扫币合约（" + eip7702.delegate + "），退币会被黑客秒扫！已紧急禁止退款。",
        checks,
        eip7702
      };
    }
    if (eip7702.is7702) {
      addChk(true, "链上钱包代码预警（EIP-7702）", "⚠️ 收款钱包绑定了 EIP-7702 委托合约 " + eip7702.delegate.slice(0, 10) + "…，请先核实为本人正常智能钱包", "warn");
    } else {
      addChk(true, "链上收款钱包代码检测", (isRedirected ? "核实新收款地址 " + refundTo.slice(0, 10) + "… 为" : "") + "纯普通 EOA 钱包，未检测到 EIP-7702 恶意扫币代码");
    }
  }

  // 1) 独立永久防重键 + 互斥打款锁读取（不受 K_ENTRIES 并发写影响）
  const [doneEn, doneTx, lockEn, lockTx, batchLocksMap] = kv
    ? await Promise.all([
        kv.get(K_RF_DONE_EN + en.id, "json").catch(() => null),
        hasOnChainTx ? kv.get(K_RF_DONE_TX + txL, "json").catch(() => null) : Promise.resolve(null),
        kv.get(K_RF_LOCK_EN + en.id, "json").catch(() => null),
        hasOnChainTx ? kv.get(K_RF_LOCK_TX + txL, "json").catch(() => null) : Promise.resolve(null),
        loadBatchLocks(kv, Date.now())
      ])
    : [null, null, null, null, {}];
  const lockBatch = batchLocksMap && batchLocksMap[en.id] ? batchLocksMap[en.id] : null;

  const ledgerEn = rfLedger && rfLedger.byEntry ? rfLedger.byEntry[en.id] : null;
  const ledgerTx = (hasOnChainTx && rfLedger && rfLedger.byTx) ? rfLedger.byTx[txL] : null;

  if (en.status === "refunded" || doneEn || ledgerEn) {
    const prevTx = (doneEn && doneEn.refundTx) || (ledgerEn && ledgerEn.refundTx) || en.returnTx || "";
    addChk(false, "永久防重账本校验", "该份额已完成原路退款" + (prevTx ? ("（交易 " + prevTx.slice(0, 12) + "…）") : ""));
    return { ok: false, code: "ALREADY_REFUNDED", error: "该份额已完成原路退款" + (prevTx ? ("（交易 " + prevTx.slice(0, 12) + "…）") : "") + "，严禁重复退款！", checks, prevTx };
  }
  addChk(true, "永久防重账本校验", "该份额从未退过款");

  const activeLock = (lockEn && (!ignoreLockToken || lockEn.lockToken !== ignoreLockToken))
    ? lockEn
    : ((lockBatch && (!ignoreLockToken || lockBatch.lockToken !== ignoreLockToken))
      ? lockBatch
      : ((lockTx && (!ignoreLockToken || lockTx.lockToken !== ignoreLockToken)) ? lockTx : null));
  if (activeLock) {
    const ageSec = Math.max(0, Math.round((Date.now() - (Number(activeLock.lockedAt) || 0)) / 1000));
    addChk(false, "防并发打款互斥锁", "已被另一窗口锁定处理中（" + ageSec + " 秒前）");
    return {
      ok: false,
      code: "PAYOUT_LOCKED",
      error: opts.forCancel
        ? "专户正在核验打款退币中，暂不可撤销退款，请等待链上到账或 3 分钟后刷新重试"
        : "该笔份额正在被另一窗口/设备核验退款中（" + ageSec + " 秒前锁定），请勿重复点击！如需解除请 3 分钟后再试或关闭原窗口。",
      checks,
      lock: activeLock
    };
  }
  addChk(true, "防并发打款互斥锁", "当前无并发打款冲突");

  if (txL === "vault-balance") {
    addChk(false, "份额来源校验", "专户虚拟计入单不可发链上退款");
    return { ok: false, code: "VAULT_VIRTUAL", error: "专户内部计入单请使用「撤回余额」，严禁发链上退款", checks };
  }

  const bt = (batches || []).find((x) => x.id === en.batchId) || null;
  if (opts.forCancel) {
    if (en.status !== "refund_requested") {
      return { ok: false, code: "NOT_REFUND_REQ", error: "当前份额不在退款队列中，无需撤销", checks };
    }
    if (bt && bt.status !== "open") {
      return { ok: false, code: "BATCH_LAUNCHED", error: "该期已发车上池，不能再撤销退款恢复拼车（将在处理期原路退回）", checks };
    }
  } else {
    if (en.status !== "queued" && en.status !== "refund_requested") {
      return { ok: false, code: "BAD_STATUS", error: "当前份额状态（" + en.status + "）已发车或已完结，不可走发车前退款", checks };
    }
    if (en.status === "queued" && bt && bt.status !== "open") {
      return { ok: false, code: "BATCH_LAUNCHED", error: "该期已发车上池，不能再走发车前退款", checks };
    }
  }
  addChk(true, "份额与期次状态校验", "当前状态：" + en.status + (bt ? (" · 期次 " + bt.id + " (" + bt.status + ")") : ""));

  // 2) 严格核验原始入场链上回执（绝不信任 KV 里的 amtWei 单一来源）
  let onChainDepositWei = 0n;
  let depositAtMs = Number(en.depositAt) || 0;
  let activeOrExitedSameTxWei = 0n;
  let kvRefundedSameTxWei = 0n;

  if (hasOnChainTx) {
    let depRc = null, depBlk = null;
    try {
      depRc = await rpc("eth_getTransactionReceipt", [txL]);
      if (depRc && depRc.blockNumber) depBlk = await rpc("eth_getBlockByNumber", [depRc.blockNumber, false]).catch(() => null);
    } catch (e) {
      addChk(false, "原入场交易 RPC 核验", "链上节点超时，已中止防误退");
      return { ok: false, code: "RPC_FAIL", error: "读链核验原始入场转账失败，为防误退已拦截，请 3 秒后重试", checks };
    }
    if (!depRc || depRc.status !== "0x1") {
      addChk(false, "原入场交易 RPC 核验", "入场交易未成功或链上不存在");
      return { ok: false, code: "BAD_DEPOSIT_TX", error: "链上未确认该笔原始入场转账成功，严禁退款！", checks };
    }
    onChainDepositWei = sumTransfer(depRc, en.tokenAddr, en.user, cfg.vault);
    if (onChainDepositWei <= 0n) {
      addChk(false, "原入场交易 RPC 核验", "回执未查到用户向专户转入该币种的真实记录");
      return { ok: false, code: "NO_DEPOSIT_TRANSFER", error: "链上回执未查到该钱包向专户转入 " + en.tokenSym + " 的记录，严禁退款！", checks };
    }
    if (depBlk && depBlk.timestamp) depositAtMs = parseInt(depBlk.timestamp, 16) * 1000;

    let entryRefundedSum = 0n;
    for (const x of (entries || [])) {
      if (!x || low(x.depositTx) !== txL) continue;
      if (x.status === "active" || x.status === "exit_requested" || x.status === "exited") {
        activeOrExitedSameTxWei += toBi(x.amtWei);
      } else if (x.status === "refunded") {
        entryRefundedSum += toBi(x.amtWei);
      }
    }
    const doneTxSum = toBi(doneTx && doneTx.totalRefundedWei);
    const ledgerTxSum = toBi(ledgerTx && ledgerTx.totalRefundedWei);
    kvRefundedSameTxWei = entryRefundedSum;
    if (doneTxSum > kvRefundedSameTxWei) kvRefundedSameTxWei = doneTxSum;
    if (ledgerTxSum > kvRefundedSameTxWei) kvRefundedSameTxWei = ledgerTxSum;

    addChk(
      true,
      "原入场转账链上实收核验",
      "链上实收 " + fmtWeiClean(onChainDepositWei, tokenDec) + " " + en.tokenSym +
      (activeOrExitedSameTxWei > 0n ? (" · 同交易已上池 " + fmtWeiClean(activeOrExitedSameTxWei, tokenDec)) : "") +
      (kvRefundedSameTxWei > 0n ? (" · 同交易已退 " + fmtWeiClean(kvRefundedSameTxWei, tokenDec)) : "")
    );
  } else if (isReinvest) {
    let totalReinvWei = 0n;
    for (const py of (payouts || [])) {
      if (py && py.kind === "reinvest" && py.status === "paid" && low(py.to) === low(en.user)) {
        totalReinvWei += BigInt(Math.round(r6(Number(py.amt) || 0) * 1e6)) * 1000000000000n;
      }
    }
    let usedReinvWei = 0n;
    for (const x of (entries || [])) {
      if (!x || low(x.user) !== low(en.user) || low(x.depositTx) !== "reinvest-compound") continue;
      if (x.status === "active" || x.status === "exit_requested" || x.status === "exited") {
        activeOrExitedSameTxWei += toBi(x.amtWei);
      } else if (x.status === "refunded") {
        usedReinvWei += toBi(x.amtWei);
      }
    }
    onChainDepositWei = totalReinvWei;
    kvRefundedSameTxWei = usedReinvWei;
    if (onChainDepositWei <= 0n) {
      addChk(false, "0 Gas 复投来源核验", "未找到对应的已结算分红复投记录");
      return { ok: false, code: "NO_REINVEST_REC", error: "未查到有效的 0 Gas 分红复投来源记录，严禁退款！", checks };
    }
    addChk(true, "0 Gas 复投来源核验", "累计已核销复投 " + fmtWeiClean(onChainDepositWei, 18) + " AiLGNS（非链上转入）");
  } else {
    addChk(false, "入场交易校验", "缺少合法的链上入场交易哈希");
    return { ok: false, code: "MISSING_DEPOSIT_TX", error: "该笔份额缺少合法的链上入场交易哈希，严禁自动退款", checks };
  }

  // 3) 链上全量扫描「该用户 ↔ 专户」同币种进出流水，拦截离线/手动/断网残留的重复退款
  let scan = {
    scanOk: true, scanErr: "", scannedPages: 0,
    inTxs: [], outTxs: [], unrecordedOuts: [],
    totalInWei: 0n, totalOutWei: 0n, unrecordedOutAfterDepositWei: 0n
  };
  if (opts.requireScan !== false) {
    scan = await scanUserVaultOnChain(kv, cfg, en, entries, payouts, rfLedger, depositAtMs, bindRefundTx, isRedirected ? refundTo : "");
    if (!scan.scanOk) {
      addChk(false, "链上专户转出流水核验", "区块浏览器扫描超时（" + scan.scanErr + "），已拦截防重退");
      return {
        ok: false,
        code: "SCAN_UNAVAILABLE",
        error: "链上转出流水核验节点暂时繁忙（" + scan.scanErr + "），为防重复退款已暂停操作，请 3 秒后重试",
        checks,
        scan
      };
    }
    if (scan.unrecordedOuts.length > 0) {
      addChk(false, "链上专户转出流水核验", "检测到 " + scan.unrecordedOuts.length + " 笔未登记的专户转出（合计 " + fmtWeiClean(scan.unrecordedOutAfterDepositWei, tokenDec) + " " + en.tokenSym + "）！");
    } else {
      addChk(true, "链上专户转出流水核验", "共核对 " + scan.inTxs.length + " 笔转入 / " + scan.outTxs.length + " 笔转出，0 笔未登记重复转出");
    }
  }

  const cap = computeRefundCap({
    onChainDepositWei,
    activeOrExitedSameTxWei,
    kvRefundedSameTxWei,
    unrecordedOutWei: scan.unrecordedOutAfterDepositWei
  });

  // 4) 核查是否存在同 depositTx 拆分在多个 queued 片段里的情况
  const queuedSiblings = hasOnChainTx
    ? (entries || []).filter((x) => x && x.id !== en.id && (x.status === "queued" || x.status === "refund_requested") && low(x.depositTx) === txL)
    : [];
  const capOkForEntry = reqWei > 0n && reqWei <= cap.strictKvCapWei;
  const noUnrecordedOut = scan.unrecordedOuts.length === 0;
  const withinNetCap = reqWei > 0n && reqWei <= cap.maxRefundableWei;

  addChk(
    capOkForEntry,
    "防超额 / 多退上限校验",
    "本笔应退 " + fmtWeiClean(reqWei, tokenDec) + " " + en.tokenSym + " · 链上实收可退上限 " + fmtWeiClean(cap.strictKvCapWei, tokenDec) + " " + en.tokenSym
  );

  const canSendNewTx = capOkForEntry && noUnrecordedOut && withinNetCap;
  let blockReason = "";
  let blockCode = "";
  if (!capOkForEntry) {
    blockCode = "OVER_CAP";
    blockReason = "本笔份额金额（" + fmtWeiClean(reqWei, tokenDec) + " " + en.tokenSym + "）超出链上实收剩余可退上限（" + fmtWeiClean(cap.strictKvCapWei, tokenDec) + " " + en.tokenSym + "），已拦截防止多退！";
  } else if (!noUnrecordedOut) {
    blockCode = "UNRECORDED_ONCHAIN_OUT";
    blockReason = "链上检测到专户在入场后已向该用户转出过 " + scan.unrecordedOuts.length + " 笔未登记的 " + en.tokenSym + "（共 " + fmtWeiClean(scan.unrecordedOutAfterDepositWei, tokenDec) + "），严禁再次发币！若下方某笔就是本次退币，请直接点「绑定该笔交易核销（不重复发币）」。";
  } else if (!withinNetCap) {
    blockCode = "NET_CAP_EXCEEDED";
    blockReason = "扣除链上未登记转出后可退上限不足，严禁再次发币！";
  }

  return {
    ok: true,
    canSendNewTx,
    blockCode,
    blockReason,
    entry: {
      id: en.id,
      batchId: en.batchId,
      status: en.status,
      user: low(en.user),
      refundTo,
      isRedirected,
      redirectTicket,
      redirectNote,
      tokenSym: en.tokenSym,
      tokenAddr: low(en.tokenAddr),
      tokenDec,
      amtWei: reqWei.toString(),
      amtNum: fmtWeiClean(reqWei, tokenDec),
      depositTx: en.depositTx,
      depositAt: depositAtMs,
      isReinvest,
      refundReqAt: Number(en.refundReqAt) || 0,
      refundToggleCount: Number(en.refundToggleCount) || 0,
      siblingCount: queuedSiblings.length
    },
    cap: {
      onChainDepositWei: cap.onChainDepositWei.toString(),
      onChainDepositAmt: fmtWeiClean(cap.onChainDepositWei, tokenDec),
      activeOrExitedSameTxWei: cap.activeOrExitedSameTxWei.toString(),
      activeOrExitedAmt: fmtWeiClean(cap.activeOrExitedSameTxWei, tokenDec),
      kvRefundedSameTxWei: cap.kvRefundedSameTxWei.toString(),
      kvRefundedAmt: fmtWeiClean(cap.kvRefundedSameTxWei, tokenDec),
      unrecordedOutWei: cap.unrecordedOutWei.toString(),
      unrecordedOutAmt: fmtWeiClean(cap.unrecordedOutWei, tokenDec),
      strictKvCapWei: cap.strictKvCapWei.toString(),
      strictKvCapAmt: fmtWeiClean(cap.strictKvCapWei, tokenDec),
      maxRefundableWei: cap.maxRefundableWei.toString(),
      maxRefundableAmt: fmtWeiClean(cap.maxRefundableWei, tokenDec)
    },
    scan: {
      scanOk: scan.scanOk,
      scannedPages: scan.scannedPages,
      inTxs: scan.inTxs.slice(0, 12),
      outTxs: scan.outTxs.slice(0, 12),
      unrecordedOuts: scan.unrecordedOuts,
      totalInAmt: fmtWeiClean(scan.totalInWei, tokenDec),
      totalOutAmt: fmtWeiClean(scan.totalOutWei, tokenDec)
    },
    eip7702,
    checks
  };
}

function excludedSenders(cfg) {
  const set = new Set([
    "0x0000000000000000000000000000000000000000",
    low(LPMATCH.contracts.router),
    low(LPMATCH.contracts.gaugeMgr),
    low(LPMATCH.contracts.turbine),
    low(LPMATCH.contracts.lfeo),
    low(LPMATCH.contracts.pairDai),
    low(LPMATCH.pools.glgns.pair),
    low(LPMATCH.pools.lgns.pair)
  ]);
  if (cfg && isAddr(cfg.vault)) set.add(low(cfg.vault));
  return set;
}

async function mergePendingEntries(kv, batches, entries, chain, cfg) {
  if (!kv) return { entries, mergedCount: 0 };
  const listRes = await kv.list({ prefix: K_PEND_PREFIX, limit: 100 }).catch(() => null);
  const keys = (listRes && listRes.keys) ? listRes.keys.slice(0, 25) : [];
  if (!keys.length) return { entries, mergedCount: 0 };

  const vals = await Promise.all(keys.map((k) => kv.get(k.name, "json").catch(() => null)));
  const existingTx = new Set(entries.map((e) => low(e && e.depositTx)).filter(Boolean));
  const existingId = new Set(entries.map((e) => e && e.id).filter(Boolean));
  const now = Date.now();
  let mergedCount = 0;
  const toDelete = [];

  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const p = vals[i];
    if (!p || !p.depositTx) {
      toDelete.push(k.name);
      continue;
    }
    const txL = low(p.depositTx);
    if (!existingTx.has(txL) && !existingId.has(p.id)) {
      const { stagedAt, ...clean } = p;
      entries.unshift(clean);
      existingTx.add(txL);
      existingId.add(clean.id);
      mergedCount++;
    } else if (now - (Number(p.stagedAt) || 0) > PEND_CLEANUP_AGE_MS) {
      toDelete.push(k.name);
    }
  }

  if (mergedCount > 0) {
    const reb = rebalanceQueuedAil(batches, entries, chain, cfg);
    entries = trimEntries(reb.entries);
    await kv.put(K_ENTRIES, JSON.stringify(entries));
  }
  if (toDelete.length) {
    await Promise.all(toDelete.slice(0, 15).map((name) => kv.delete(name).catch(() => {})));
  }
  return { entries, mergedCount };
}

async function discoverAndImportTransfers(env, kv, cfg, batches, entries, chain, opts) {
  opts = opts || {};
  const openBatches = (batches || []).filter((b) => b && b.status === "open");
  if (!kv || !isAddr(cfg.vault) || !openBatches.length) {
    return { entries, imported: 0, importedEntries: [], scannedPages: 0, nextCursor: null, done: true };
  }

  const minTs = Math.min(...openBatches.map((b) => Number(b.createdAt) || Date.now())) - 300000;
  const btLgns = openBatches.find((b) => b.poolId === "lgns") || null;
  const btGlgns = openBatches.find((b) => b.poolId === "glgns") || null;
  const prioOrder = cfg.matchPriority === "apr_first" ? [btGlgns, btLgns] : [btLgns, btGlgns];
  const btAil = prioOrder.find(Boolean) || openBatches[0];

  const tokenMap = {
    [low(LPMATCH.tokens.lgns.addr)]:   { key: "lgns",   sym: "LGNS",   dec: 9,  side: "tokB", bt: btLgns,  minAmt: 1 },
    [low(LPMATCH.tokens.glgns.addr)]:  { key: "glgns",  sym: "gLGNS",  dec: 18, side: "tokB", bt: btGlgns, minAmt: 0.00001 },
    [low(LPMATCH.tokens.ailgns.addr)]: { key: "ailgns", sym: "AiLGNS", dec: 18, side: "ail",  bt: btAil,   minAmt: 0.0001 }
  };

  const fullVault = !!opts.fullVault;
  const userFilter = !fullVault ? low(opts.userAddr) : "";
  if (!fullVault && !isAddr(userFilter)) {
    return { entries, imported: 0, importedEntries: [], scannedPages: 0, nextCursor: null, done: true };
  }

  const maxImport = Math.max(1, Math.min(18, Number(opts.maxImport) || 10));
  const maxPages = Math.max(1, Math.min(10, Number(opts.maxPages) || (fullVault ? 6 : 2)));
  const baseUrl = fullVault
    ? `${BLOCKSCOUT_API}/addresses/${cfg.vault}/token-transfers`
    : `${BLOCKSCOUT_API}/addresses/${userFilter}/token-transfers`;

  const existingTx = new Set(entries.map((e) => low(e && e.depositTx)).filter(Boolean));
  const excl = excludedSenders(cfg);
  const seenCand = new Set();
  const candidates = [];

  let curCursor = (opts.cursor && typeof opts.cursor === "object") ? opts.cursor : null;
  let lastPageStartCursor = curCursor;
  let hitCutoff = false;
  let scannedPages = 0;

  for (let p = 0; p < maxPages; p++) {
    lastPageStartCursor = curCursor;
    let url = baseUrl;
    if (curCursor) {
      const qs = new URLSearchParams();
      for (const [k, v] of Object.entries(curCursor)) {
        if (v !== undefined && v !== null) qs.set(k, String(v));
      }
      const qStr = qs.toString();
      if (qStr) url += "?" + qStr;
    }

    const r = await fetch(url, { headers: { "user-agent": "AiLGNS-Sync/1.0", "accept": "application/json" } });
    if (!r.ok) throw new Error("BLOCKSCOUT_HTTP_" + r.status);
    const data = await r.json();
    scannedPages++;

    const items = Array.isArray(data && data.items) ? data.items : [];
    for (const it of items) {
      const tsMs = Date.parse((it && it.timestamp) || "") || 0;
      if (tsMs > 0 && tsMs < minTs) {
        hitCutoff = true;
        break;
      }
      const tx = low((it && (it.transaction_hash || it.tx_hash)) || "");
      const from = low((it && it.from && it.from.hash) || "");
      const to = low((it && it.to && it.to.hash) || "");
      const tokAddr = low((it && it.token && (it.token.address_hash || it.token.address)) || "");

      if (to !== low(cfg.vault) || !isAddr(from) || excl.has(from)) continue;
      if (!fullVault && from !== userFilter) continue;
      if (!isTx(tx) || existingTx.has(tx) || seenCand.has(tx)) continue;

      const tInfo = tokenMap[tokAddr];
      if (!tInfo || !tInfo.bt) continue;

      const closeAt = Number(tInfo.bt.closeAt) > 0
        ? Number(tInfo.bt.closeAt)
        : ((Number(tInfo.bt.createdAt) || 0) + Math.round((Number(tInfo.bt.countdownDays) || LPMATCH.defaultCountdownDays) * 86400e3));
      if (closeAt > 0 && tsMs > closeAt + 300000) continue;

      const rawVal = it && it.total && it.total.value ? String(it.total.value) : "0";
      const approxAmt = toDec(toBi(rawVal), tInfo.dec);
      if (approxAmt < tInfo.minAmt) continue;

      seenCand.add(tx);
      candidates.push({ tx, from, tokAddr, tInfo, tsMs });
    }

    curCursor = (data && data.next_page_params && typeof data.next_page_params === "object") ? data.next_page_params : null;
    if (hitCutoff || !curCursor || candidates.length >= maxImport) break;
  }

  let toVerify = candidates;
  let hasMore = false;
  let outCursor = null;
  if (candidates.length > maxImport) {
    toVerify = candidates.slice(0, maxImport);
    hasMore = true;
    outCursor = lastPageStartCursor;
  } else if (!hitCutoff && curCursor) {
    hasMore = true;
    outCursor = curCursor;
  }

  const importedEntries = [];
  for (let i = 0; i < toVerify.length; i += 4) {
    const chunk = toVerify.slice(i, i + 4);
    const [receipts, txChecks, rfChecks] = await Promise.all([
      Promise.all(chunk.map((c) => rpc("eth_getTransactionReceipt", [c.tx]).catch(() => null))),
      Promise.all(chunk.map((c) => kv.get("lpmatch:tx:" + c.tx).catch(() => null))),
      Promise.all(chunk.map((c) => kv.get(K_RF_DONE_TX + c.tx).catch(() => null)))
    ]);
    for (let j = 0; j < chunk.length; j++) {
      const c = chunk[j];
      if (txChecks[j] || rfChecks[j]) continue;
      const rc = receipts[j];
      if (!rc || rc.status !== "0x1") continue;
      const amtWei = sumTransfer(rc, c.tokAddr, c.from, cfg.vault);
      if (amtWei <= 0n) continue;
      const amtNum = c.tInfo.dec === 9 ? Math.floor(toDec(amtWei, 9) * 100) / 100 : r6(toDec(amtWei, c.tInfo.dec));
      if (amtNum < c.tInfo.minAmt) continue;

      const px = c.tInfo.side === "ail"
        ? ((chain && chain.ailPx) || 0)
        : (c.tInfo.bt.poolId === "lgns" ? ((chain && chain.lgnsPx) || 0) : ((chain && chain.glgnsPx) || 0));
      const sideDai = px > 0 ? amtNum * px : 0;
      const nowMs = Date.now();
      const id = "EN-" + nowMs.toString(36).toUpperCase() + "-" + Math.random().toString(36).slice(2, 5).toUpperCase();

      importedEntries.push({
        id,
        batchId: c.tInfo.bt.id,
        poolId: c.tInfo.bt.poolId,
        side: c.tInfo.side,
        tokenSym: c.tInfo.sym,
        tokenAddr: c.tokAddr,
        tokenDec: c.tInfo.dec,
        user: c.from,
        amtWei: amtWei.toString(),
        amtNum,
        sideDaiAtJoin: Math.round(sideDai * 100) / 100,
        lpShares: "0",
        depositTx: c.tx,
        depositAt: c.tsMs || nowMs,
        status: "queued",
        earnedAil: 0,
        paidAil: 0,
        exitReqAt: 0,
        exitTx: "",
        returnTx: "",
        returnAmt: "",
        exitedAt: 0,
        directTransfer: true
      });
    }
  }

  if (importedEntries.length) {
    const nowSt = Date.now();
    await Promise.all(importedEntries.map((en) => Promise.all([
      kv.put(K_PEND_PREFIX + en.depositTx, JSON.stringify({ ...en, stagedAt: nowSt }), { expirationTtl: 600 }),
      kv.put("lpmatch:tx:" + en.depositTx, en.id)
    ])));
    for (let i = importedEntries.length - 1; i >= 0; i--) entries.unshift(importedEntries[i]);
    const reb = rebalanceQueuedAil(batches, entries, chain, cfg);
    entries = trimEntries(reb.entries);
    await kv.put(K_ENTRIES, JSON.stringify(entries));
  }

  return {
    entries,
    imported: importedEntries.length,
    importedEntries,
    scannedPages,
    nextCursor: outCursor,
    done: !hasMore
  };
}

function adminKeyMatch(env, k) {
  return !!k && ((env.FEEDBACK_KEY && k === env.FEEDBACK_KEY) || (env.BACKUP_KEY && k === env.BACKUP_KEY));
}

function verifyAdmin(env, cfg, b, hdrKey) {
  if (adminKeyMatch(env, b.key || hdrKey)) return { ok: true, by: "key" };
  const a = low(b.adminAddr || b.a), ts = Number(b.ts) || 0, sig = String(b.sig || "");
  if (!isAddr(a) || !sig) return { ok: false, error: "需要站长/专户钱包签名或管理口令" };
  const allowed = [low(LPMATCH.owner), low(cfg.vault), low(cfg.operator)].filter(isAddr);
  if (allowed.indexOf(a) < 0) return { ok: false, error: "当前钱包不是撮合专户或管理员钱包" };
  if (!(Math.abs(Date.now() - ts) < 900e3)) return { ok: false, error: "管理签名已过期，请重新点击确认" };
  let who = "";
  try { who = low(recoverAddress(adminText(a, b.action, b.ref || b.batchId || b.entryId || b.tx || b.payoutId || "-", ts), sig)); } catch (e) { who = ""; }
  if (who !== a) return { ok: false, error: "钱包签名校验未通过" };
  return { ok: true, by: a };
}

async function loadCfg(kv) {
  const saved = kv ? await kv.get(K_CFG, "json") : null;
  const vault = low((saved && saved.vault) || LPMATCH.defaultVault || "");
  const vaultDomain = String((saved && saved.vaultDomain) || LPMATCH.defaultVaultDomain || "").trim().toLowerCase();
  const leader = low((saved && saved.leader) || vault || "");
  const operator = low((saved && saved.operator) || vault || LPMATCH.owner);
  const recoupBps = Math.max(LPMATCH.minRecoupBps, Math.min(LPMATCH.maxRecoupBps, Number(saved && saved.recoupBps) || LPMATCH.defaultRecoupBps));
  const lockDays = Math.max(LPMATCH.minLockDays, Math.min(LPMATCH.maxLockDays, Number(saved && saved.lockDays) || LPMATCH.defaultLockDays));
  const settleEveryDays = Math.max(LPMATCH.minSettleDays, Math.min(LPMATCH.maxSettleDays, Number(saved && saved.settleEveryDays) || LPMATCH.defaultSettleDays));
  const paused = !!(saved && saved.paused);
  const autoMatchVault = saved ? saved.autoMatchVault !== false : true;
  const matchPriority = (saved && saved.matchPriority === "apr_first") ? "apr_first" : LPMATCH.defaultMatchPriority;
  const note = String((saved && saved.note) || "");
  const batchSender = isAddr(saved && saved.batchSender) ? low(saved.batchSender) : "";
  return {
    vault, vaultDomain, leader, operator, owner: LPMATCH.owner,
    recoupBps, lockDays, settleEveryDays, paused, autoMatchVault, matchPriority, note, batchSender,
    updatedAt: (saved && saved.updatedAt) || 0,
    ailSideBps: LPMATCH.ailSideBps,
    tokBSideBps: LPMATCH.tokBSideBps,
    platBps: LPMATCH.platBps,
    minEntryDai: LPMATCH.minEntryDai,
    minLaunchSideDai: LPMATCH.minLaunchSideDai
  };
}

async function loadAccts(kv) {
  const a = (kv ? await kv.get(K_ACCTS, "json") : null) || {};
  return {
    platform: {
      earned: r6(a.platform && a.platform.earned),
      paid: r6(a.platform && a.platform.paid),
      recouped: r6(a.platform && a.platform.recouped)
    }
  };
}

async function readVaultChain(vault) {
  const baseCalls = [
    [LPMATCH.contracts.pairDai, SEL.reserves],
    [LPMATCH.pools.glgns.pair, SEL.reserves],
    [LPMATCH.pools.lgns.pair, SEL.reserves]
  ];
  const vCalls = isAddr(vault) ? [
    [LPMATCH.tokens.ailgns.addr, SEL.bal + padRaw(vault)],
    [LPMATCH.tokens.dai.addr,    SEL.bal + padRaw(vault)],
    [LPMATCH.tokens.glgns.addr,  SEL.bal + padRaw(vault)],
    [LPMATCH.tokens.lgns.addr,   SEL.bal + padRaw(vault)],
    [LPMATCH.contracts.gaugeMgr, SEL.lpOf + padRaw(LPMATCH.pools.glgns.pair) + padRaw(vault)],
    [LPMATCH.contracts.gaugeMgr, SEL.lpOf + padRaw(LPMATCH.pools.lgns.pair) + padRaw(vault)],
    [LPMATCH.contracts.gaugeMgr, SEL.pending + padRaw(LPMATCH.pools.glgns.pair) + padRaw(vault)],
    [LPMATCH.contracts.gaugeMgr, SEL.pending + padRaw(LPMATCH.pools.lgns.pair) + padRaw(vault)],
    [LPMATCH.contracts.turbine,  SEL.turbClaimed + padRaw(vault)],
    [NAME_REGS.ailgns,           SEL.nameOf + padRaw(vault)],
    [NAME_REGS.lgns,             SEL.nameOf + padRaw(vault)]
  ] : [];

  const all = baseCalls.concat(vCalls);
  const res = await rpcBatch(all.map(([to, data]) => ({ method: "eth_call", params: [{ to, data }, "latest"] })))
    .catch(() => Promise.all(all.map(([to, data]) => rpc("eth_call", [{ to, data }, "latest"]).catch(() => ""))));

  const rDaiA = bi(word(res[0], 0)), rDaiB = bi(word(res[0], 1));
  const ailPx = rDaiA > 0n && rDaiB > 0n ? toDec(rDaiB, 18) / toDec(rDaiA, 18) : 900;

  const r0G = bi(word(res[1], 0)), r1G = bi(word(res[1], 1));
  const glgnsPx = r0G > 0n && r1G > 0n ? (toDec(r0G, 18) * ailPx) / toDec(r1G, 18) : 0;

  const r0L = bi(word(res[2], 0)), r1L = bi(word(res[2], 1));
  const lgnsPx = r0L > 0n && r1L > 0n ? (toDec(r0L, 18) * ailPx) / toDec(r1L, 9) : 0;

  const out = {
    ailPx, glgnsPx, lgnsPx,
    reserves: {
      glgns: { r0: r0G.toString(), r1: r1G.toString() },
      lgns:  { r0: r0L.toString(), r1: r1L.toString() }
    },
    vault: null
  };

  if (isAddr(vault)) {
    const o = 3;
    const priAil = decAbiStr(res[o + 9]).trim().toLowerCase();
    const priLg = decAbiStr(res[o + 10]).trim().toLowerCase();
    const primaryDomain = priAil ? (priAil + ".ailgns") : (priLg ? (priLg + ".lgns") : "");
    out.vault = {
      ailBal:        toDec(bi(res[o]), 18),
      daiBal:        toDec(bi(res[o + 1]), 18),
      glgnsBal:      toDec(bi(res[o + 2]), 18),
      lgnsBal:       toDec(bi(res[o + 3]), 9),
      lpGlgns:       bi(res[o + 4]).toString(),
      lpLgns:        bi(res[o + 5]).toString(),
      pendGlgns:     toDec(bi(res[o + 6]), 18),
      pendLgns:      toDec(bi(res[o + 7]), 18),
      turbClaimed:   toDec(bi(res[o + 8]), 18),
      primaryDomain
    };
  }
  return out;
}

const CHAIN_CACHE_TTL_MS = 15000;
async function readVaultChainCached(kv, vault, forceFresh) {
  const key = "lpmatch:chain_cache:" + (low(vault) || "none");
  if (kv && !forceFresh) {
    try {
      const hit = await kv.get(key, "json");
      if (hit && hit.at && (Date.now() - Number(hit.at) < CHAIN_CACHE_TTL_MS) && hit.data) {
        return hit.data;
      }
    } catch (e) {}
  }
  const fresh = await readVaultChain(vault);
  if (kv && fresh) {
    kv.put(key, JSON.stringify({ at: Date.now(), data: fresh }), { expirationTtl: 60 }).catch(() => {});
  }
  return fresh;
}

function sumTransfer(rc, tokenAddr, fromAddr, toAddr) {
  let sum = 0n;
  const tk = low(tokenAddr), fp = fromAddr ? pad(fromAddr) : null, tp = toAddr ? pad(toAddr) : null;
  for (const l of (rc && rc.logs) || []) {
    if (low(l.address) !== tk || !l.topics || l.topics.length < 3) continue;
    if (low(l.topics[0]) !== T_XFER) continue;
    if (fp && low(l.topics[1]) !== fp) continue;
    if (tp && low(l.topics[2]) !== tp) continue;
    sum += bi(l.data);
  }
  return sum;
}

function tokenMetaFor(poolId, side) {
  if (side === "ail") return LPMATCH.tokens.ailgns;
  const p = LPMATCH.pools[poolId];
  return p ? LPMATCH.tokens[p.tokB] : null;
}

function enrichBatch(bt, entries, chain) {
  const pool = LPMATCH.pools[bt.poolId] || LPMATCH.pools.glgns;
  const tokB = LPMATCH.tokens[pool.tokB];
  const ailPx = (chain && chain.ailPx) || 900;
  const bPx = (chain && (bt.poolId === "lgns" ? chain.lgnsPx : chain.glgnsPx)) || 0;
  const bEntries = entries.filter((e) => e.batchId === bt.id);

  let ailQWei = 0n, bQWei = 0n, queuedCount = 0, activeCount = 0, exitReqCount = 0;
  let refundReqCount = 0, refundReqAilWei = 0n, refundReqBWei = 0n;
  let ailActiveCount = 0, bActiveCount = 0;
  for (const e of bEntries) {
    if (e.status === "queued") {
      queuedCount++;
      if (e.side === "ail") ailQWei += toBi(e.amtWei);
      else bQWei += toBi(e.amtWei);
    } else if (e.status === "refund_requested") {
      refundReqCount++;
      if (e.side === "ail") refundReqAilWei += toBi(e.amtWei);
      else refundReqBWei += toBi(e.amtWei);
    } else if (e.status === "active" || e.status === "exit_requested") {
      activeCount++;
      if (e.side === "ail") ailActiveCount++;
      else bActiveCount++;
      if (e.status === "exit_requested") exitReqCount++;
    }
  }

  const ailQNum = toDec(ailQWei, 18);
  const bQNum = toDec(bQWei, tokB.dec);
  const ailQDai = ailQNum * ailPx;
  const bQDai = bQNum * bPx;
  const unlimited = bt.unlimited !== false;
  const countdownDays = Number(bt.countdownDays) > 0 ? Number(bt.countdownDays) : LPMATCH.defaultCountdownDays;
  const processDays = (bt.processDays !== undefined && bt.processDays !== null && Number(bt.processDays) >= 0)
    ? Number(bt.processDays)
    : LPMATCH.defaultProcessDays;
  const closeAt = Number(bt.closeAt) > 0
    ? Number(bt.closeAt)
    : ((Number(bt.createdAt) || Date.now()) + Math.round(countdownDays * 86400e3));
  const launchAt = Number(bt.launchAt) > 0
    ? Number(bt.launchAt)
    : (closeAt + Math.round(processDays * 86400e3));
  const nowMs = Date.now();
  const timeRemainMs = bt.status === "open" ? Math.max(0, closeAt - nowMs) : 0;
  const timeExpired = bt.status === "open" && closeAt > 0 && nowMs >= closeAt;
  const inProcessing = bt.status === "open" && timeExpired && launchAt > closeAt && nowMs < launchAt;
  const processRemainMs = inProcessing ? Math.max(0, launchAt - nowMs) : 0;
  const processExpired = bt.status === "open" && launchAt > 0 && nowMs >= launchAt;

  // 直接按池子实时储备比把右端单币（gLGNS / LGNS）折算为 AiLGNS 等值额度
  const resPair = chain && chain.reserves && chain.reserves[bt.poolId];
  const r0Num = resPair ? toDec(toBi(resPair.r0), 18) : 0;
  const r1Num = resPair ? toDec(toBi(resPair.r1), tokB.dec) : 0;
  const bToAil = (r0Num > 0 && r1Num > 0) ? (r0Num / r1Num) : (ailPx > 0 && bPx > 0 ? (bPx / ailPx) : 0);
  const tokBQueuedAilEq = r6(bQNum * bToAil);

  let targetAil = 0, target = 0, ailTargetNum = 0, bTargetNum = 0;
  let ailRemainNum = 0, tokBRemainAilEq = 0, tokBRemainNum = 0;
  let ailFillPct = 0, tokBFillPct = 0, ailFull = false, tokBFull = false;
  if (unlimited) {
    const maxSideAil = Math.max(ailQNum, tokBQueuedAilEq);
    ailFillPct = maxSideAil > 0 ? Math.min(100, Math.round((ailQNum / maxSideAil) * 1000) / 10) : 0;
    tokBFillPct = maxSideAil > 0 ? Math.min(100, Math.round((tokBQueuedAilEq / maxSideAil) * 1000) / 10) : 0;
  } else {
    targetAil = Number(bt.targetAil) > 0 ? r6(Number(bt.targetAil)) : 0;
    target = targetAil > 0 && ailPx > 0
      ? Math.max(LPMATCH.minLaunchSideDai, Math.round(targetAil * ailPx))
      : Math.max(LPMATCH.minLaunchSideDai, Number(bt.targetSideDai) || 1000);
    ailTargetNum = targetAil > 0 ? targetAil : (ailPx > 0 ? r6(target / ailPx) : 0);
    bTargetNum = bToAil > 0 ? (ailTargetNum / bToAil) : (bPx > 0 ? target / bPx : 0);
    ailRemainNum = r6(Math.max(0, ailTargetNum - ailQNum));
    tokBRemainAilEq = r6(Math.max(0, ailTargetNum - tokBQueuedAilEq));
    tokBRemainNum = tokB.dec === 9 ? Math.max(0, Math.round((bTargetNum - bQNum) * 100) / 100) : r6(Math.max(0, bTargetNum - bQNum));
    ailFillPct = ailTargetNum > 0 ? Math.min(100, Math.round((ailQNum / ailTargetNum) * 1000) / 10) : 0;
    tokBFillPct = ailTargetNum > 0 ? Math.min(100, Math.round((tokBQueuedAilEq / ailTargetNum) * 1000) / 10) : 0;
    ailFull = ailTargetNum > 0 && (ailRemainNum <= 0.0001 || ailFillPct >= 100);
    tokBFull = ailTargetNum > 0 && (tokBRemainAilEq <= 0.0001 || tokBRemainNum <= 0 || tokBFillPct >= 100);
  }
  const matchableAilEq = r6(Math.min(ailQNum, tokBQueuedAilEq));
  const matchableTokBNum = bToAil > 0
    ? (tokB.dec === 9 ? Math.floor((matchableAilEq / bToAil) * 100) / 100 : r6(matchableAilEq / bToAil))
    : 0;
  const matchableTotalDai = Math.round(matchableAilEq * ailPx * 2 * 100) / 100;
  const balTol = Math.max(0.01, Math.max(ailQNum, tokBQueuedAilEq) * 0.02);
  const isBalanced = matchableAilEq > 0 && Math.abs(ailQNum - tokBQueuedAilEq) <= balTol;
  const excessSide = (ailQNum > tokBQueuedAilEq + Math.max(0.01, ailQNum * 0.02))
    ? "ail"
    : (tokBQueuedAilEq > ailQNum + Math.max(0.01, tokBQueuedAilEq * 0.02))
      ? "tokB"
      : "";
  const excessAmt = excessSide === "ail"
    ? r6(ailQNum - matchableAilEq)
    : excessSide === "tokB"
      ? (tokB.dec === 9 ? Math.floor(Math.max(0, bQNum - matchableTokBNum) * 100) / 100 : r6(Math.max(0, bQNum - matchableTokBNum)))
      : 0;

  let exitPlan = null;
  if (bt.status === "active" && exitReqCount > 0) {
    const actList = bEntries.filter((e) => e.status === "active" || e.status === "exit_requested");
    const reqList = actList.filter((e) => e.status === "exit_requested");
    const pl = planBatchExit(bt, actList, reqList);
    const activeLp = toBi(bt.activeLp);
    exitPlan = {
      exitLp: pl.exitLp.toString(),
      remainingLp: pl.remainingLp.toString(),
      exitPct: activeLp > 0n ? Math.round(Number(pl.exitLp * 1000n / activeLp)) / 10 : 0,
      fullExit: pl.fullExit,
      reqCount: reqList.length
    };
  }

  return {
    ...bt,
    ailOnly: !!bt.ailOnly,
    poolName: pool.name,
    tokBSym: tokB.sym,
    tokBDec: tokB.dec,
    unlimited,
    countdownDays,
    processDays,
    closeAt,
    launchAt,
    deadlineAt: closeAt,
    timeRemainMs,
    timeExpired,
    inProcessing,
    processRemainMs,
    processExpired,
    refundReqCount,
    refundReqAilNum: r6(toDec(refundReqAilWei, 18)),
    refundReqTokBNum: tokB.dec === 9 ? Math.floor(toDec(refundReqBWei, 9) * 100) / 100 : r6(toDec(refundReqBWei, tokB.dec)),
    targetSideDai: target,
    targetAil,
    ailQueuedWei: ailQWei.toString(),
    ailQueuedNum: r6(ailQNum),
    ailQueuedDai: Math.round(ailQDai * 100) / 100,
    ailTargetNum: r6(ailTargetNum),
    ailRemainNum,
    ailRemainDai: unlimited ? 0 : Math.max(0, Math.round((target - ailQDai) * 100) / 100),
    ailFillPct,
    ailFull,
    tokBQueuedWei: bQWei.toString(),
    tokBQueuedNum: tokB.dec === 9 ? Math.floor(bQNum * 100) / 100 : r6(bQNum),
    tokBQueuedAilEq,
    tokBQueuedDai: Math.round(bQDai * 100) / 100,
    tokBTargetNum: tokB.dec === 9 ? Math.round(bTargetNum * 100) / 100 : r6(bTargetNum),
    tokBRemainNum,
    tokBRemainAilEq,
    tokBRemainDai: unlimited ? 0 : Math.max(0, Math.round((target - bQDai) * 100) / 100),
    tokBFillPct,
    tokBFull,
    matchableAilEq,
    matchableTokBNum,
    matchableTotalDai,
    isBalanced,
    excessSide,
    excessAmt,
    readyToLaunch: bt.status === "open" && ailQDai >= LPMATCH.minLaunchSideDai * 0.95 && bQDai >= LPMATCH.minLaunchSideDai * 0.95,
    queuedCount,
    activeCount,
    ailActiveCount,
    bActiveCount,
    exitReqCount,
    exitPlan
  };
}

function userSummaryOf(entries, payouts, addr) {
  const a = low(addr);
  let earned = 0, paid = 0, activeCount = 0, queuedCount = 0, refundReqCount = 0;
  for (const e of entries) {
    if (low(e.user) !== a) continue;
    earned = r6(earned + (Number(e.earnedAil) || 0));
    paid = r6(paid + (Number(e.paidAil) || 0));
    if (e.status === "active" || e.status === "exit_requested") activeCount++;
    if (e.status === "queued") queuedCount++;
    if (e.status === "refund_requested") refundReqCount++;
  }
  let reqLocked = 0;
  for (const py of payouts) {
    if (py.kind === "reward" && low(py.to) === a && py.status === "requested") {
      reqLocked = r6(reqLocked + (Number(py.amt) || 0));
    }
  }
  const unpaid = r6(Math.max(0, earned - paid));
  const claimable = r6(Math.max(0, unpaid - reqLocked));
  return { earnedAil: earned, paidAil: paid, reqLockedAil: reqLocked, claimableAil: claimable, activeCount, queuedCount, refundReqCount };
}

export async function onRequestGet({ request, env, waitUntil }) {
  const u = new URL(request.url);
  const a = low(u.searchParams.get("a"));
  const forceFresh = u.searchParams.get("fresh") === "1" || u.searchParams.get("sync") === "1";
  const kv = env.TEAM_KV;
  const cfg = await loadCfg(kv);

  const [chain, batches0, entries0, settles0, payouts0, accts, rfLedger, blMap] = await Promise.all([
    readVaultChainCached(kv, cfg.vault, forceFresh).catch(() => null),
    kv ? kv.get(K_BATCHES, "json") : [],
    kv ? kv.get(K_ENTRIES, "json") : [],
    kv ? kv.get(K_SETTLES, "json") : [],
    kv ? kv.get(K_PAYOUTS, "json") : [],
    kv ? loadAccts(kv) : { platform: { earned: 0, paid: 0, recouped: 0 } },
    kv ? loadRfLedger(kv) : { byEntry: {}, byTx: {} },
    kv ? loadBlacklistMap(kv) : {}
  ]);

  const rawBatches = Array.isArray(batches0) ? batches0 : [];
  let entries = Array.isArray(entries0) ? entries0 : [];
  const settles = Array.isArray(settles0) ? settles0 : [];
  const payouts = Array.isArray(payouts0) ? payouts0 : [];

  try {
    const mg = await mergePendingEntries(kv, rawBatches, entries, chain, cfg);
    entries = mg.entries;
  } catch (e) {}

  // 永久防重账本对账：防止 KV 并发写或部分写入失败覆盖已退回状态；检测到缺失时后台自动回写自愈
  const recRes = reconcileEntriesWithRefundLedger(entries, rfLedger);
  entries = recRes.entries;
  if (recRes.fixed > 0 && kv && typeof waitUntil === "function") {
    waitUntil((async () => {
      try {
        const rebHeal = rebalanceQueuedAil(rawBatches, entries, chain, cfg);
        await kv.put(K_ENTRIES, JSON.stringify(trimEntries(rebHeal.entries)));
      } catch (e) {}
    })());
  }

  if (kv && isAddr(a) && chain && rawBatches.some((b) => b && b.status === "open")) {
    const forceSync = u.searchParams.get("sync") === "1";
    if (forceSync) {
      try {
        await kv.put("lpmatch:usync:" + a, String(Date.now()), { expirationTtl: 60 });
        const sy = await discoverAndImportTransfers(env, kv, cfg, rawBatches, entries, chain, { userAddr: a, maxImport: 8, maxPages: 2 });
        entries = reconcileEntriesWithRefundLedger(sy.entries, rfLedger).entries;
      } catch (e) {}
    } else if (typeof waitUntil === "function") {
      // 普通页面加载不阻塞等待 Blockscout 扫描，放入后台静默同步（用户打开页面立刻秒开）
      waitUntil((async () => {
        try {
          const lastSync = Number(await kv.get("lpmatch:usync:" + a)) || 0;
          if (Date.now() - lastSync > 45000) {
            await kv.put("lpmatch:usync:" + a, String(Date.now()), { expirationTtl: 60 });
            await discoverAndImportTransfers(env, kv, cfg, rawBatches, entries, chain, { userAddr: a, maxImport: 8, maxPages: 2 });
          }
        } catch (e) {}
      })());
    }
  }

  const reb = rebalanceQueuedAil(rawBatches, entries, chain, cfg);
  const viewEntries = reb.entries;
  const prioRank = (b) => (cfg.matchPriority === "apr_first"
    ? (b.poolId === "glgns" ? 0 : 1)
    : (b.poolId === "lgns" ? 0 : 1));
  const rawSorted = rawBatches.filter((b) => b && b.status === "open")
    .sort((a, b) => (prioRank(a) - prioRank(b)) || ((Number(a.createdAt) || 0) - (Number(b.createdAt) || 0)))
    .concat(rawBatches.filter((b) => !b || b.status !== "open"));
  const batches = rawSorted.map((bt) => enrichBatch(bt, viewEntries, chain));
  const openBatches = batches.filter((b) => b.status === "open").length;
  const activeBatches = batches.filter((b) => b.status === "active").length;

  let activeEntries = 0, queuedEntries = 0, refundReqCount = 0, exitReqCount = 0, unpaidRewardAil = 0;
  for (const e of entries) {
    if (e.status === "queued") queuedEntries++;
    if (e.status === "refund_requested") refundReqCount++;
    if (e.status === "active" || e.status === "exit_requested") activeEntries++;
    if (e.status === "exit_requested") exitReqCount++;
    unpaidRewardAil = r6(unpaidRewardAil + Math.max(0, (Number(e.earnedAil) || 0) - (Number(e.paidAil) || 0)));
  }
  const pendingPayoutCount = payouts.filter((p) => p.status === "requested").length;

  let totalSettledGrossAil = 0, totalDistributedNetAil = 0;
  for (const st of settles) {
    totalSettledGrossAil = r6(totalSettledGrossAil + (Number(st.grossAil) || 0));
    totalDistributedNetAil = r6(totalDistributedNetAil + (Number(st.netAil) || 0));
  }

  const hdrKey = request.headers.get("x-key") || "";
  const keyOk = adminKeyMatch(env, hdrKey);
  const isAdmin = keyOk || (isAddr(a) && (a === low(LPMATCH.owner) || (isAddr(cfg.vault) && a === cfg.vault) || (isAddr(cfg.operator) && a === cfg.operator)));

  const vaultAil = (chain && chain.vault) ? chain.vault.ailBal : 0;
  const availableMatchAil = r6(Math.max(0, vaultAil - unpaidRewardAil));

  let myEntries = isAddr(a) ? viewEntries.filter((e) => low(e.user) === a).map((e) => (e.status === "queued" && e.side === "ail" ? { ...e, autoPool: true } : e)) : [];
  if (kv && myEntries.length) {
    const myRfList = myEntries.filter((e) => e.status === "refund_requested").slice(0, 12);
    if (myRfList.length) {
      const locks = await Promise.all(myRfList.map((e) => kv.get(K_RF_LOCK_EN + e.id).catch(() => null)));
      const lockedSet = new Set();
      myRfList.forEach((e, idx) => { if (locks[idx]) lockedSet.add(e.id); });
      if (lockedSet.size) {
        myEntries = myEntries.map((e) => (lockedSet.has(e.id) ? { ...e, refundLocked: true } : e));
      }
    }
  }

  const resp = {
    ok: true,
    v: 2,
    open: Boolean(isAddr(cfg.vault) && !cfg.paused),
    noKv: !kv,
    cfg,
    chain,
    matchSummary: reb.summary,
    // 兼容 #/labs 实时状态读取
    quota: { vaultAilBal: vaultAil, unpaidRewardAil, availableMatchAil },
    batches: batches.slice(0, 40),
    stats: {
      openBatches,
      activeBatches,
      totalEntries: entries.length,
      activeEntries,
      activePositions: activeEntries, // 兼容旧字段
      queuedEntries,
      refundReqCount,
      exitReqCount,
      pendingPayoutCount,
      totalSettledGrossAil,
      totalDistributedNetAil,
      unpaidRewardAil,
      platformAcct: accts.platform
    },
    settles: settles.slice(0, 30),
    isAdmin,
    myBlocked: (() => {
      const rawBlk = isAddr(a) ? getRefundBlockInfo(a, blMap) : null;
      if (!rawBlk) return null;
      if (isAdmin) return rawBlk;
      return {
        addr: rawBlk.addr,
        kind: rawBlk.kind,
        reason: rawBlk.reason,
        ticketId: rawBlk.ticketId,
        source: rawBlk.source,
        at: rawBlk.at,
        hasSafeRefund: Boolean(rawBlk.safeRefundTo)
      };
    })(),
    myEntries,
    mySummary: isAddr(a) ? userSummaryOf(entries, payouts, a) : null,
    myPayouts: isAddr(a) ? payouts.filter((py) => low(py.to) === a).slice(0, 40) : []
  };

  if (isAdmin) {
    const liveAll = entries.filter((e) => e && e.status !== "exited" && e.status !== "refunded");
    const doneAll = entries.filter((e) => e && (e.status === "exited" || e.status === "refunded"));
    const blInfo = buildAdminBlacklist(blMap, entries, payouts);
    const slimQueued = (e) => (e && e.status === "queued"
      ? {
          id: e.id, batchId: e.batchId, poolId: e.poolId, side: e.side,
          tokenSym: e.tokenSym, tokenAddr: e.tokenAddr, tokenDec: e.tokenDec,
          user: e.user, amtWei: e.amtWei, amtNum: e.amtNum,
          sideDaiAtJoin: e.sideDaiAtJoin, depositTx: e.depositTx,
          depositAt: e.depositAt, status: e.status,
          ...(e.rolledFrom ? { rolledFrom: e.rolledFrom } : {})
        }
      : e);
    resp.allEntries = liveAll.map(slimQueued).concat(doneAll.slice(0, 60));
    resp.allPayouts = payouts.slice(0, 120);
    resp.blacklist = blInfo.list;
    resp.blacklistMap = blInfo.map;
    resp.batchTransferBytecode = BATCH_TRANSFER.bytecode;
    resp.batchTransferMaxChunk = BATCH_TRANSFER.maxChunk;
  }
  return J(resp);
}

function applyAutoVaultMatchToBatch(bt, batches, entries, cfg, chain) {
  const vaultAil = (chain && chain.vault) ? chain.vault.ailBal : 0;
  if (!(vaultAil > 0.0001) || !bt || bt.status !== "open") return 0;
  const openIds = new Set(batches.filter((x) => x.status === "open").map((x) => x.id));
  let alreadyQueued = 0;
  for (const e of entries) {
    if ((e.status === "queued" || e.status === "refund_requested") && e.side === "ail" && openIds.has(e.batchId)) {
      alreadyQueued += Number(e.amtNum) || 0;
    }
  }
  const freeAil = Math.max(0, vaultAil - alreadyQueued);
  if (!(freeAil >= 0.0001)) return 0;

  const cur = enrichBatch(bt, entries, chain);
  const deficit = r6(Math.max(0, cur.tokBQueuedAilEq - cur.ailQueuedNum));
  const addAil = cur.unlimited
    ? r6(Math.min(freeAil, deficit))
    : r6(Math.min(freeAil, deficit, cur.ailRemainNum));
  if (!(addAil >= 0.0001)) return 0;

  const addWei = BigInt(Math.round(addAil * 1e6)) * (10n ** 12n);
  const ailPx = (chain && chain.ailPx) || 900;
  const existing = entries.find((e) => e.batchId === bt.id && e.status === "queued" && e.side === "ail" && e.depositTx === "vault-balance");
  if (existing) {
    const nextW = toBi(existing.amtWei) + addWei;
    const nextNum = r6(toDec(nextW, 18));
    existing.amtWei = nextW.toString();
    existing.amtNum = nextNum;
    existing.sideDaiAtJoin = Math.round(nextNum * ailPx * 100) / 100;
  } else {
    entries.unshift({
      id: "EN-" + Date.now().toString(36).toUpperCase() + "-" + Math.random().toString(36).slice(2, 5).toUpperCase(),
      batchId: bt.id,
      poolId: bt.poolId,
      side: "ail",
      tokenSym: "AiLGNS",
      tokenAddr: LPMATCH.tokens.ailgns.addr,
      tokenDec: 18,
      user: low(cfg.leader || cfg.vault),
      amtWei: addWei.toString(),
      amtNum: addAil,
      sideDaiAtJoin: Math.round(addAil * ailPx * 100) / 100,
      lpShares: "0",
      depositTx: "vault-balance",
      depositAt: Date.now(),
      status: "queued",
      earnedAil: 0,
      paidAil: 0,
      exitReqAt: 0,
      exitTx: "",
      returnTx: "",
      returnAmt: "",
      exitedAt: 0
    });
  }
  return addAil;
}

// 1. 客户三币任选参与某期拼车（链上 Transfer 回执严格核验 + 防重放）
async function handleJoin(env, kv, cfg, b) {
  if (!isAddr(cfg.vault)) return J({ ok: false, error: "撮合专户钱包尚未绑定，请等待站长启用" }, 503);
  if (cfg.paused) return J({ ok: false, error: "当前暂停新单接入，已有期次收益与撤出不受影响" }, 400);

  const a = low(b.a), batchId = String(b.batchId || "").trim(), side = b.side === "ail" ? "ail" : b.side === "tokB" ? "tokB" : "", tx = low(b.tx);
  if (!isAddr(a) || !batchId || !side || !isTx(tx)) return J({ ok: false, error: "缺少期次、币种方向或交易哈希" }, 400);

  const dup = await kv.get("lpmatch:tx:" + tx);
  if (dup) {
    const [eList, pendEn] = await Promise.all([
      kv.get(K_ENTRIES, "json").then((x) => x || []),
      kv.get(K_PEND_PREFIX + tx, "json").catch(() => null)
    ]);
    const en = eList.find((x) => low(x && x.depositTx) === tx) || (pendEn && pendEn.depositTx ? pendEn : null);
    if (en) return J({ ok: true, again: true, entry: en });
  }

  const batches = (await kv.get(K_BATCHES, "json")) || [];
  const bt = batches.find((x) => x.id === batchId);
  if (!bt) return J({ ok: false, error: "找不到这个拼车期次" }, 404);
  if (bt.status !== "open") return J({ ok: false, error: "本期已发车或已关闭，请选择正在拼车中的期次" }, 400);

  const tok = tokenMetaFor(bt.poolId, side);
  if (!tok) return J({ ok: false, error: "池子配置异常" }, 400);
  if (bt.ailOnly && side === "tokB") {
    return J({ ok: false, code: "AIL_ONLY", error: "🔥 本期对手币排队充裕，当前仅开放单币 AiLGNS 通道（享 50% 净收益 · 0 平台抽成），暂不接收新的 " + tok.sym + " 转入！" }, 400);
  }

  let rc, blk;
  try {
    rc = await rpc("eth_getTransactionReceipt", [tx]);
    if (rc) blk = await rpc("eth_getBlockByNumber", [rc.blockNumber, false]);
  } catch (e) {
    return J({ ok: false, error: "读链超时，请 3 秒后重试（不会重复扣币）" }, 502);
  }
  if (!rc) return J({ ok: false, error: "链上尚未出块确认，请 3 秒后点击重试" }, 202);
  if (rc.status !== "0x1") return J({ ok: false, error: "该笔链上转账未成功，请检查钱包记录" }, 400);

  const amtWei = sumTransfer(rc, tok.addr, a, cfg.vault);
  if (amtWei <= 0n) {
    return J({ ok: false, error: "未查到你的钱包向专户转入 " + tok.sym + " 的链上记录" }, 400);
  }

  const chain = await readVaultChain(cfg.vault);
  const amtNum = toDec(amtWei, tok.dec);
  const px = side === "ail" ? chain.ailPx : (bt.poolId === "lgns" ? chain.lgnsPx : chain.glgnsPx);
  const sideDai = px > 0 ? amtNum * px : 0;

  let entries = (await kv.get(K_ENTRIES, "json")) || [];
  try {
    const mg = await mergePendingEntries(kv, batches, entries, chain, cfg);
    entries = mg.entries;
  } catch (e) {}
  const curEnriched = enrichBatch(bt, entries, chain);
  const depositAt = (blk && blk.timestamp) ? parseInt(blk.timestamp, 16) * 1000 : Date.now();
  const closeAt = curEnriched.closeAt || 0;
  if (closeAt > 0 && depositAt > closeAt + 300e3) {
    try {
      await alertOwner(
        env,
        "⚠️ 拦截到倒计时截止后转入（" + bt.title + "）：客户 " + a.slice(0, 8) + "… 转入 " + amtNum + " " + tok.sym + "（tx " + tx + "），本期倒计时已截止未入账，请核实后原路退回！"
      );
    } catch (e) {}
    return J({ ok: false, error: "本期拼车倒计时已截止，不再接收新转入；已通知站长核实该笔链上转账并原路退回" }, 400);
  }

  const curFull = !curEnriched.unlimited && (side === "ail" ? curEnriched.ailFull : curEnriched.tokBFull);
  const curRemTok = side === "ail" ? curEnriched.ailRemainNum : curEnriched.tokBRemainNum;
  const curRemDai = side === "ail" ? curEnriched.ailRemainDai : curEnriched.tokBRemainDai;

  if (curFull) {
    try {
      await alertOwner(
        env,
        "⚠️ 拦截到满额后误转入（" + bt.title + "）：客户 " + a.slice(0, 8) + "… 转入 " + amtNum + " " + tok.sym + "（tx " + tx + "），该端已满额未入账，请核实后原路退回！"
      );
    } catch (e) {}
    return J({ ok: false, error: "本期 " + tok.sym + " 已满额，不允许再转入该币种；已通知站长核实该笔链上转账并原路退回" }, 400);
  }

  const maxAcceptTok = side === "ail"
    ? (curRemTok + 0.0005)
    : (curRemTok * 1.03 + (tok.dec === 9 ? 1 : 0.00001));
  if (!curEnriched.unlimited && curRemTok > 0 && amtNum > maxAcceptTok) {
    try {
      await alertOwner(
        env,
        "⚠️ 拦截到超额转入（" + bt.title + "）：客户 " + a.slice(0, 8) + "… 转入 " + amtNum + " " + tok.sym + "，超出剩余额度 " + curRemTok + " " + tok.sym + "（tx " + tx + "），未入账请核实处理！"
      );
    } catch (e) {}
    return J({ ok: false, error: "转入数量（" + amtNum + " " + tok.sym + "）超出本期剩余额度（最多约 " + curRemTok + " " + tok.sym + "），已拦截未入账并通知站长核实退回" }, 400);
  }

  const effectiveMinDai = (!curEnriched.unlimited && curRemDai > 0) ? Math.min(LPMATCH.minEntryDai, curRemDai) : LPMATCH.minEntryDai;
  if (sideDai > 0 && sideDai < effectiveMinDai * 0.85) {
    return J({ ok: false, error: "单笔拼车金额太小（最低约 " + effectiveMinDai + " DAI 等值），请联系站长原路退回" }, 400);
  }
  const entry = {
    id: "EN-" + Date.now().toString(36).toUpperCase() + "-" + Math.random().toString(36).slice(2, 5).toUpperCase(),
    batchId: bt.id,
    poolId: bt.poolId,
    side,
    tokenSym: tok.sym,
    tokenAddr: tok.addr,
    tokenDec: tok.dec,
    user: a,
    amtWei: amtWei.toString(),
    amtNum: tok.dec === 9 ? Math.floor(amtNum * 100) / 100 : r6(amtNum),
    sideDaiAtJoin: Math.round(sideDai * 100) / 100,
    lpShares: "0",
    depositTx: tx,
    depositAt,
    status: "queued",
    earnedAil: 0,
    paidAil: 0,
    exitReqAt: 0,
    exitTx: "",
    returnTx: "",
    returnAmt: "",
    exitedAt: 0
  };
  await Promise.all([
    kv.put(K_PEND_PREFIX + tx, JSON.stringify({ ...entry, stagedAt: Date.now() }), { expirationTtl: 600 }),
    kv.put("lpmatch:tx:" + tx, entry.id)
  ]);
  entries.unshift(entry);
  const reb = rebalanceQueuedAil(batches, entries, chain, cfg);
  const nextEntries = trimEntries(reb.entries);
  const autoMatchedAil = reb.summary ? (reb.summary.autoAddedVaultAil || 0) : 0;

  await kv.put(K_ENTRIES, JSON.stringify(nextEntries));

  const enriched = enrichBatch(bt, nextEntries, chain);
  const allocTxt = (reb.summary && reb.summary.allocations && reb.summary.allocations.length)
    ? reb.summary.allocations.map((al) => (al.poolId === "lgns" ? "LGNS" : "gLGNS") + " 已配平 " + al.matchedAil).join(" / ") + " AiLGNS"
    : ("当前可配平 " + enriched.matchableAilEq + " AiLGNS");
  try {
    const blHit = getRefundBlockInfo(a, await loadBlacklistMap(kv));
    await alertOwner(
      env,
      (blHit ? "🚨【注意：防盗黑名单地址入单】" : "") +
      "🤝 撮合 LP 拼车入单（" + bt.title + "）：客户 " + a.slice(0, 8) + "… 转入 " + entry.amtNum + " " + tok.sym + "（≈$" + Math.round(sideDai) + "）" +
      (autoMatchedAil > 0 ? (" · ⚡ 已自动配入专户 " + autoMatchedAil + " AiLGNS") : "") +
      " · ⚡ 跨池撮合：" + allocTxt +
      (blHit ? (" · 已自动保持防盗冻结拦截状态（" + blHit.reason + "）") : "")
    );
  } catch (e) {}

  return J({ ok: true, entry, batch: enriched, autoMatchedAil, matchSummary: reb.summary });
}

// 2. 零 Gas 签名申请领取已结清 AiLGNS 收益
async function handleRequestClaim(env, kv, b) {
  const a = low(b.a), amt = r6(Number(b.amt)), ts = Number(b.ts) || 0, sig = String(b.sig || "");
  if (!isAddr(a) || !(amt > 0) || !sig) return J({ ok: false, error: "缺少钱包地址、数量或签名" }, 400);
  if (!(Math.abs(Date.now() - ts) < 900e3)) return J({ ok: false, error: "签名已过期，请重新点击" }, 400);

  let who = "";
  try { who = low(recoverAddress(claimText(a, String(b.amt || ""), ts), sig)); } catch (e) { who = ""; }
  if (who !== a) return J({ ok: false, error: "钱包签名校验失败" }, 400);

  const blHit = getRefundBlockInfo(a, await loadBlacklistMap(kv));
  if (blHit) {
    try { await alertOwner(env, "🚨 拦截被盗/黑名单地址尝试领取 LP 分红：" + a + "（申请 " + amt + " AiLGNS）— " + blHit.reason); } catch (e) {}
    return J({ ok: false, code: "BLACKLISTED_ADDR", error: blockedUserError(blHit) }, 403);
  }

  const [entries, payouts] = await Promise.all([
    kv.get(K_ENTRIES, "json").then((x) => x || []),
    kv.get(K_PAYOUTS, "json").then((x) => x || [])
  ]);

  const sm = userSummaryOf(entries, payouts, a);
  if (amt > sm.claimableAil + 1e-6) {
    return J({ ok: false, error: "可领收益不足（当前最多可领 " + sm.claimableAil.toFixed(6) + " AiLGNS）" }, 400);
  }

  const py = {
    id: "PY-" + Date.now().toString(36).toUpperCase() + "-" + Math.random().toString(36).slice(2, 4).toUpperCase(),
    kind: "reward",
    to: a,
    tokenSym: "AiLGNS",
    tokenAddr: LPMATCH.tokens.ailgns.addr,
    tokenDec: 18,
    amt,
    status: "requested",
    reqAt: Date.now(),
    paidAt: 0,
    payTx: "",
    note: "541 分红领取"
  };
  payouts.unshift(py);
  await kv.put(K_PAYOUTS, JSON.stringify(payouts.slice(0, 600)));

  try {
    await alertOwner(env, "💸 撮合 LP 收益领取：" + a.slice(0, 8) + "… 申请 " + amt + " AiLGNS，请到 #/lpmatch/admin 统一打款。");
  } catch (e) {}

  return J({ ok: true, payout: py });
}

// 2.5 零 Gas 一键将可领 AiLGNS 分红直接复投进下一期拼车（自动滚雪球复利）
async function handleReinvestClaim(env, kv, cfg, b) {
  if (!isAddr(cfg.vault)) return J({ ok: false, error: "撮合专户钱包尚未绑定，请等待站长启用" }, 503);
  if (cfg.paused) return J({ ok: false, error: "当前暂停新单接入，暂不可复投，请直接申请领取到钱包" }, 400);

  const a = low(b.a), amt = r6(Number(b.amt)), ts = Number(b.ts) || 0, sig = String(b.sig || "");
  if (!isAddr(a) || !(amt >= 0.001) || !sig) return J({ ok: false, error: "单次复投最低 0.001 AiLGNS" }, 400);
  if (!(Math.abs(Date.now() - ts) < 900e3)) return J({ ok: false, error: "签名已过期，请重新点击" }, 400);

  let who = "";
  try { who = low(recoverAddress(reinvestText(a, String(b.amt || ""), ts), sig)); } catch (e) { who = ""; }
  if (who !== a) return J({ ok: false, error: "钱包签名校验失败" }, 400);

  const blHit = getRefundBlockInfo(a, await loadBlacklistMap(kv));
  if (blHit) {
    try { await alertOwner(env, "🚨 拦截被盗/黑名单地址尝试复投 LP 分红：" + a + "（" + amt + " AiLGNS）— " + blHit.reason); } catch (e) {}
    return J({ ok: false, code: "BLACKLISTED_ADDR", error: blockedUserError(blHit) }, 403);
  }

  const [batches, entries, payouts, chain] = await Promise.all([
    kv.get(K_BATCHES, "json").then((x) => x || []),
    kv.get(K_ENTRIES, "json").then((x) => x || []),
    kv.get(K_PAYOUTS, "json").then((x) => x || []),
    readVaultChain(cfg.vault)
  ]);

  const sm = userSummaryOf(entries, payouts, a);
  if (amt > sm.claimableAil + 1e-6) {
    return J({ ok: false, error: "可复投分红不足（当前最多可用 " + sm.claimableAil.toFixed(6) + " AiLGNS）" }, 400);
  }

  const nowMs = Date.now();
  const prioRank = (bt) => (cfg.matchPriority === "apr_first"
    ? (bt.poolId === "glgns" ? 0 : 1)
    : (bt.poolId === "lgns" ? 0 : 1));
  const openList = batches
    .filter((bt) => {
      if (!bt || bt.status !== "open") return false;
      const cAt = Number(bt.closeAt) || ((Number(bt.createdAt) || nowMs) + (Number(bt.countdownDays) || LPMATCH.defaultCountdownDays) * 86400e3);
      return !(cAt > 0 && nowMs >= cAt);
    })
    .sort((x, y) => (prioRank(x) - prioRank(y)) || ((Number(x.createdAt) || 0) - (Number(y.createdAt) || 0)));
  const targetBt = openList[0];
  if (!targetBt) {
    return J({ ok: false, error: "当前暂无募集中的期次，请稍后再复投或直接申请领取" }, 400);
  }

  let rem = amt;
  for (const e of entries) {
    if (low(e.user) !== a || rem <= 0) continue;
    const due = r6(Math.max(0, (Number(e.earnedAil) || 0) - (Number(e.paidAil) || 0)));
    if (due <= 0) continue;
    const take = rem < due ? rem : due;
    e.paidAil = r6((Number(e.paidAil) || 0) + take);
    rem = r6(rem - take);
  }

  const amtWei = (BigInt(Math.round(amt * 1e6)) * 1000000000000n).toString();
  const ailPx = (chain && chain.ailPx) || 900;
  const entry = {
    id: "EN-" + nowMs.toString(36).toUpperCase() + "-" + Math.random().toString(36).slice(2, 5).toUpperCase(),
    batchId: targetBt.id,
    poolId: targetBt.poolId,
    side: "ail",
    tokenSym: "AiLGNS",
    tokenAddr: LPMATCH.tokens.ailgns.addr,
    tokenDec: 18,
    user: a,
    amtWei,
    amtNum: amt,
    sideDaiAtJoin: Math.round(amt * ailPx * 100) / 100,
    lpShares: "0",
    depositTx: "reinvest-compound",
    reinvested: true,
    depositAt: nowMs,
    status: "queued",
    earnedAil: 0,
    paidAil: 0,
    exitReqAt: 0,
    exitTx: "",
    returnTx: "",
    returnAmt: "",
    exitedAt: 0
  };
  entries.unshift(entry);

  const py = {
    id: "PY-" + nowMs.toString(36).toUpperCase() + "-" + Math.random().toString(36).slice(2, 4).toUpperCase(),
    kind: "reinvest",
    to: a,
    tokenSym: "AiLGNS",
    tokenAddr: LPMATCH.tokens.ailgns.addr,
    tokenDec: 18,
    amt,
    status: "paid",
    reqAt: nowMs,
    paidAt: nowMs,
    payTx: "reinvest-compound",
    note: "0 Gas 分红复投拼车"
  };
  payouts.unshift(py);

  const reb = rebalanceQueuedAil(batches, entries, chain, cfg);
  await Promise.all([
    kv.put(K_ENTRIES, JSON.stringify(trimEntries(reb.entries))),
    kv.put(K_PAYOUTS, JSON.stringify(payouts.slice(0, 600)))
  ]);

  try {
    await alertOwner(env, "🔁 撮合 LP 分红复投：" + a.slice(0, 8) + "… 0 Gas 复投 " + amt + " AiLGNS 进 " + targetBt.title);
  } catch (e) {}
  try {
    await pushInbox(kv, a, "sys", "🔁 已 0 Gas 将 " + amt + " AiLGNS 分红自动复投进当前拼车期次，复利滚雪球已启动！", "#/lpmatch");
  } catch (e) {}

  return J({ ok: true, entry, payout: py, matchSummary: reb.summary });
}

// 3. 满 30 天后零 Gas 签名申请/取消到期撤出（排入下次 3 天结算日统一撤池）
async function handleExitToggle(env, kv, b, cancel) {
  const a = low(b.a), entryId = String(b.entryId || "").trim(), ts = Number(b.ts) || 0, sig = String(b.sig || "");
  if (!isAddr(a) || !entryId || !sig) return J({ ok: false, error: "缺少份额编号或签名" }, 400);
  if (!(Math.abs(Date.now() - ts) < 900e3)) return J({ ok: false, error: "签名已过期，请重新点击" }, 400);

  let who = "";
  try { who = low(recoverAddress((cancel ? cancelExitText : exitText)(a, entryId, ts), sig)); } catch (e) { who = ""; }
  if (who !== a) return J({ ok: false, error: "钱包签名不匹配" }, 400);

  const blHit = getRefundBlockInfo(a, await loadBlacklistMap(kv));
  if (blHit) {
    try { await alertOwner(env, "🚨 拦截被盗/黑名单地址尝试" + (cancel ? "取消撤出" : "申请撤出") + "：" + a + "（份额 " + entryId + "）— " + blHit.reason); } catch (e) {}
    return J({ ok: false, code: "BLACKLISTED_ADDR", error: blockedUserError(blHit) }, 403);
  }

  const [batches, entries] = await Promise.all([
    kv.get(K_BATCHES, "json").then((x) => x || []),
    kv.get(K_ENTRIES, "json").then((x) => x || [])
  ]);
  const en = entries.find((x) => x.id === entryId);
  if (!en) return J({ ok: false, error: "找不到这笔份额" }, 404);
  if (low(en.user) !== a) return J({ ok: false, error: "只能操作自己的份额" }, 403);
  const bt = batches.find((x) => x.id === en.batchId);

  if (cancel) {
    if (en.status !== "exit_requested") return J({ ok: false, error: "当前份额不在撤出队列中" }, 400);
    en.status = "active";
    en.exitReqAt = 0;
  } else {
    if (en.status !== "active") return J({ ok: false, error: "当前份额状态不可申请撤出" }, 400);
    if (bt && bt.unlockAt && Date.now() < bt.unlockAt) {
      return J({ ok: false, error: "尚未满最少锁定期（" + (bt.lockDays || 30) + " 天），到期后可随时申请撤出" }, 400);
    }
    en.status = "exit_requested";
    en.exitReqAt = Date.now();
  }

  await kv.put(K_ENTRIES, JSON.stringify(entries));
  if (!cancel) {
    try {
      await alertOwner(env, "📤 撮合 LP 撤出排期：" + (bt ? bt.title : en.batchId) + " 客户 " + a.slice(0, 8) + "…（" + en.amtNum + " " + en.tokenSym + "），将在下一次 3 天结算日统一撤池退单币。");
    } catch (e) {}
  }
  return J({ ok: true, entry: en });
}

// 3b. 发车前零 Gas 签名申请/撤销原路退回（2 天倒计时或 1 天处理期内均可登记，链上严格对账 + 防并发打款竞态 + 防反复刷单）
async function handleRefundToggle(env, kv, cfg, b, cancel) {
  const a = low(b.a), entryId = String(b.entryId || "").trim(), ts = Number(b.ts) || 0, sig = String(b.sig || "");
  if (!isAddr(a) || !entryId || !sig) return J({ ok: false, error: "缺少份额编号或签名" }, 400);
  if (!(Math.abs(Date.now() - ts) < 900e3)) return J({ ok: false, error: "签名已过期，请重新点击" }, 400);

  let who = "";
  try { who = low(recoverAddress((cancel ? cancelRefundText : refundReqText)(a, entryId, ts), sig)); } catch (e) { who = ""; }
  if (who !== a) return J({ ok: false, error: "钱包签名不匹配" }, 400);

  const blMap = await loadBlacklistMap(kv);
  const blHit = getRefundBlockInfo(a, blMap);
  if (blHit) {
    try { await alertOwner(env, "🚨 拦截被盗/黑名单地址尝试" + (cancel ? "撤销退款" : "申请退款") + "：" + a + "（份额 " + entryId + "）— " + blHit.reason); } catch (e) {}
    return J({ ok: false, code: "BLACKLISTED_ADDR", error: blockedUserError(blHit) }, 403);
  }

  let [batches, entries, payouts, rfLedger] = await Promise.all([
    kv.get(K_BATCHES, "json").then((x) => x || []),
    kv.get(K_ENTRIES, "json").then((x) => x || []),
    kv.get(K_PAYOUTS, "json").then((x) => x || []),
    loadRfLedger(kv)
  ]);
  const chain = isAddr(cfg.vault) ? await readVaultChain(cfg.vault).catch(() => null) : null;
  try {
    const mg = await mergePendingEntries(kv, batches, entries, chain, cfg);
    entries = mg.entries;
  } catch (e) {}
  entries = reconcileEntriesWithRefundLedger(entries, rfLedger).entries;

  const baseIdOf = (id) => String(id || "").replace(/-M\d+$/, "");
  const wantBase = baseIdOf(entryId);
  let target = entries.find((x) => x.id === entryId) || entries.find((x) => baseIdOf(x.id) === wantBase && low(x.user) === a);
  if (!target) return J({ ok: false, error: "找不到这笔份额" }, 404);
  if (low(target.user) !== a) return J({ ok: false, error: "只能操作自己的份额" }, 403);
  if (low(target.depositTx) === "vault-balance") {
    return J({ ok: false, error: "专户内部计入单请在工作台操作" }, 400);
  }
  if (target.disputeHold) {
    return J({ ok: false, error: "⏸ 该笔份额正处于人工争议核实期，暂不支持自助切换，请等待客服核实处理" }, 409);
  }
  const bt = batches.find((x) => x.id === target.batchId);
  if (bt && bt.status !== "open") {
    return J({ ok: false, error: cancel ? "该期已发车上池，不能再撤销退款恢复拼车（将在处理期原路退回）" : "该期已发车上池，不能再申请发车前退回（满 30 天锁定期后可申请到期撤出）" }, 400);
  }
  const nowMs = Date.now();
  if (!cancel && bt && bt.status === "open") {
    const cAtB = Number(bt.closeAt) > 0 ? Number(bt.closeAt) : ((Number(bt.createdAt) || 0) + Math.round((Number(bt.countdownDays) || LPMATCH.defaultCountdownDays) * 86400e3));
    const pDaysB = (bt.processDays !== undefined && bt.processDays !== null && Number(bt.processDays) >= 0) ? Number(bt.processDays) : LPMATCH.defaultProcessDays;
    const lAtB = Number(bt.launchAt) > 0 ? Number(bt.launchAt) : (cAtB + Math.round(pDaysB * 86400e3));
    if (cAtB > 0 && nowMs >= cAtB && nowMs >= lAtB) {
      return J({ ok: false, error: "🚀 本期退款处理已结束，正处于统一发车上池中，暂不再受理新的发车前退回申请" }, 400);
    }
  }

  // 防频繁反复切换刷单保护（冷却 + 次数上限）
  const prevToggleAt = Number(target.lastRefundToggleAt) || 0;
  const prevCount = Number(target.refundToggleCount) || 0;
  if (prevToggleAt > 0 && nowMs - prevToggleAt < LPMATCH.refundToggleCooldownMs) {
    const waitSec = Math.ceil((LPMATCH.refundToggleCooldownMs - (nowMs - prevToggleAt)) / 1000);
    return J({ ok: false, error: "操作太频繁，请 " + waitSec + " 秒后再切换退款状态" }, 429);
  }
  if (prevCount >= LPMATCH.maxRefundToggles) {
    return J({ ok: false, error: "单笔份额发车前最多支持 " + LPMATCH.maxRefundToggles + " 次退款/撤销切换，如需继续调整请联系在线客服或提交工单" }, 400);
  }

  if (cancel) {
    if (target.status !== "refund_requested") return J({ ok: false, error: "当前份额不在退款队列中" }, 400);
    // 撤销退款前强制全链路链上核验：已打款锁、永久账本或链上已有专户退币一律拦截，绝不允许退完又恢复拼车！
    const audit = await auditEntryForRefund(kv, cfg, target, batches, entries, payouts, rfLedger, { forCancel: true, requireScan: true });
    if (!audit.ok) return J({ ok: false, error: audit.error }, audit.code === "RPC_FAIL" || audit.code === "SCAN_UNAVAILABLE" ? 502 : 400);
    if (audit.scan && audit.scan.unrecordedOuts && audit.scan.unrecordedOuts.length > 0) {
      return J({ ok: false, error: "链上检测到专户已向您的钱包退回该笔币种，不能撤销退款重复拼车，请到账本核对查收！" }, 400);
    }
    target.status = "queued";
    target.refundReqAt = 0;
    target.refundToggleCount = prevCount + 1;
    target.lastRefundToggleAt = nowMs;
  } else {
    if (target.status !== "queued") return J({ ok: false, error: "仅发车前的排队份额可申请退回" }, 400);
    // 先把因跨池智能撮合拆出的同交易排队片段合并计算，再用完整金额做链上核验（绝不超退、不重退）
    const txL = low(target.depositTx);
    const siblings = entries.filter((x) => {
      if (!x || x.status !== "queued" || low(x.user) !== a) return false;
      if (txL && txL !== "reinvest-compound" && low(x.depositTx) === txL) return true;
      return baseIdOf(x.id) === wantBase;
    });
    let mergedCandidate = target;
    let sumW = toBi(target.amtWei), sumDai = Number(target.sideDaiAtJoin) || 0, minAt = Number(target.depositAt) || 0;
    if (siblings.length > 1) {
      sumW = 0n; sumDai = 0;
      for (const s of siblings) {
        sumW += toBi(s.amtWei);
        sumDai += Number(s.sideDaiAtJoin) || 0;
        if (Number(s.depositAt) > 0 && (!minAt || Number(s.depositAt) < minAt)) minAt = Number(s.depositAt);
      }
      const primary = siblings.find((s) => s.id === wantBase) || siblings[0];
      const dec = Number(primary.tokenDec) || 18;
      mergedCandidate = {
        ...primary,
        id: wantBase,
        amtWei: sumW.toString(),
        amtNum: dec === 9 ? Math.floor(toDec(sumW, 9) * 100) / 100 : r6(toDec(sumW, dec)),
        sideDaiAtJoin: Math.round(sumDai * 100) / 100,
        depositAt: minAt
      };
    }

    const audit = await auditEntryForRefund(kv, cfg, mergedCandidate, batches, entries, payouts, rfLedger, { forCancel: false, requireScan: true });
    if (!audit.ok) return J({ ok: false, error: audit.error }, audit.code === "RPC_FAIL" || audit.code === "SCAN_UNAVAILABLE" ? 502 : 400);
    if (!audit.canSendNewTx) {
      const custMsg = audit.blockCode === "UNRECORDED_ONCHAIN_OUT"
        ? "链上检测到专户已向您的钱包退回过该币种，为防重复退款已拦截，请先到中文账本核对入账记录！"
        : audit.blockReason;
      return J({ ok: false, error: custMsg }, 400);
    }

    if (siblings.length > 1) {
      const primary = siblings.find((s) => s.id === wantBase) || siblings[0];
      const dec = Number(primary.tokenDec) || 18;
      primary.id = wantBase;
      primary.amtWei = sumW.toString();
      primary.amtNum = dec === 9 ? Math.floor(toDec(sumW, 9) * 100) / 100 : r6(toDec(sumW, dec));
      primary.sideDaiAtJoin = Math.round(sumDai * 100) / 100;
      primary.depositAt = minAt;
      primary.status = "refund_requested";
      primary.refundReqAt = nowMs;
      primary.refundToggleCount = prevCount + 1;
      primary.lastRefundToggleAt = nowMs;
      const dropIds = new Set(siblings.filter((s) => s !== primary).map((s) => s.id));
      entries = entries.filter((x) => !dropIds.has(x.id));
      target = primary;
    } else {
      target.status = "refund_requested";
      target.refundReqAt = nowMs;
      target.refundToggleCount = prevCount + 1;
      target.lastRefundToggleAt = nowMs;
    }
  }

  const reb = rebalanceQueuedAil(batches, entries, chain, cfg);
  await kv.put(K_ENTRIES, JSON.stringify(trimEntries(reb.entries)));

  if (cancel) {
    try {
      await alertOwner(env, "✅ LP 拼车客户已撤销退款（恢复拼车）：" + (bt ? bt.title : target.batchId) + " 客户 " + a.slice(0, 8) + "… 撤销退回 " + target.amtNum + " " + target.tokenSym + "（份额 " + target.id + "），请勿再为其打款！");
    } catch (e) {}
    try {
      await pushInbox(kv, a, "sys", "✅ 已撤销退款申请（" + target.amtNum + " " + target.tokenSym + "，份额 " + target.id + "）：该笔份额已恢复正常排队拼车，将按规则统一发车上池。", "#/lpmatch");
    } catch (e) {}
  } else {
    try {
      await alertOwner(env, "↩️ LP 拼车发车前退款申请（链上核验通过）：" + (bt ? bt.title : target.batchId) + " 客户 " + a.slice(0, 8) + "… 申请退回 " + target.amtNum + " " + target.tokenSym + "（份额 " + target.id + "），已移出发车池，请到后台多重核验后退回。");
    } catch (e) {}
    try {
      await pushInbox(kv, a, "sys", "↩️ 已登记发车前退回申请（" + target.amtNum + " " + target.tokenSym + "，份额 " + target.id + "）：该笔资金已锁定不参与发车，将在本期 1 天处理期内原路退回至你的钱包（专户打款前随时可点「撤销退款」恢复拼车）。", "#/lpmatch");
    } catch (e) {}
  }
  return J({ ok: true, entry: target, matchSummary: reb.summary });
}

// 4. 管理员 / 专户工作台动作
async function handleAdmin(env, kv, cfg, b, hdrKey) {
  const auth = verifyAdmin(env, cfg, b, hdrKey);
  if (!auth.ok) return J({ ok: false, error: auth.error }, 403);

  const act = b.action;

  // 4.1 绑定/修改专户与默认参数（支持绑定 .ailgns / .lgns 官方主域名并做链上双向核验）
  if (act === "set_config") {
    const vault = b.vault !== undefined ? low(String(b.vault).trim()) : cfg.vault;
    const leader = b.leader !== undefined ? low(String(b.leader).trim()) : cfg.leader;
    const operator = b.operator !== undefined ? low(String(b.operator).trim()) : cfg.operator;
    if (vault && !isAddr(vault)) return J({ ok: false, error: "专户普通地址格式不对（需 0x 开头 42 位）" }, 400);
    if (leader && !isAddr(leader)) return J({ ok: false, error: "提供方地址格式不对" }, 400);
    if (operator && !isAddr(operator)) return J({ ok: false, error: "运营地址格式不对" }, 400);

    let vaultDomain = cfg.vaultDomain || "";
    if (b.vaultDomain !== undefined) {
      const rawDom = String(b.vaultDomain || "").trim();
      if (!rawDom) {
        vaultDomain = "";
      } else {
        const pd = parseDomainInput(rawDom);
        if (!pd || pd.bad) return J({ ok: false, error: "官方域名格式不对，请填类似 撮合池.ailgns 或 lpmatch.ailgns" }, 400);
        if (!vault) return J({ ok: false, error: "请先绑定专户地址再绑定域名" }, 400);
        // 链上双向核验：resolve(label) === vault 且 nameOf(vault) === label
        const [resHex, priHex] = await Promise.all([
          rpc("eth_call", [{ to: pd.reg, data: SEL.resolve + encAbiStr(pd.label) }, "latest"]).catch(() => ""),
          rpc("eth_call", [{ to: pd.reg, data: SEL.nameOf + padRaw(vault) }, "latest"]).catch(() => "")
        ]);
        const resolved = resHex && resHex.length >= 66 ? low("0x" + resHex.slice(-40)) : "";
        const priLabel = decAbiStr(priHex).trim().toLowerCase();
        if (resolved !== vault) {
          return J({ ok: false, error: "链上核验未通过：" + pd.full + " 当前未指向专户地址 " + vault.slice(0, 8) + "…，请先用专户钱包在「域名」页注册并指向本地址" }, 400);
        }
        if (priLabel !== pd.label) {
          return J({ ok: false, error: "链上核验未通过：专户地址尚未把 " + pd.full + " 设为「主名字」，请到「域名」页点设为我的主名字后再绑定" }, 400);
        }
        vaultDomain = pd.full;
      }
    }

    const recoupBps = b.recoupBps !== undefined
      ? Math.max(LPMATCH.minRecoupBps, Math.min(LPMATCH.maxRecoupBps, Math.round(Number(b.recoupBps))))
      : cfg.recoupBps;
    const lockDays = b.lockDays !== undefined
      ? Math.max(LPMATCH.minLockDays, Math.min(LPMATCH.maxLockDays, Math.round(Number(b.lockDays))))
      : cfg.lockDays;
    const settleEveryDays = b.settleEveryDays !== undefined
      ? Math.max(LPMATCH.minSettleDays, Math.min(LPMATCH.maxSettleDays, Math.round(Number(b.settleEveryDays))))
      : cfg.settleEveryDays;
    const paused = b.paused !== undefined ? !!b.paused : cfg.paused;
    const autoMatchVault = b.autoMatchVault !== undefined ? !!b.autoMatchVault : cfg.autoMatchVault;
    const matchPriority = b.matchPriority !== undefined
      ? (b.matchPriority === "apr_first" ? "apr_first" : "lgns_first")
      : (cfg.matchPriority || LPMATCH.defaultMatchPriority);

    const nextCfg = {
      vault,
      vaultDomain,
      leader: leader || vault,
      operator: operator || vault || LPMATCH.owner,
      owner: LPMATCH.owner,
      recoupBps,
      lockDays,
      settleEveryDays,
      paused,
      autoMatchVault,
      matchPriority,
      note: b.note !== undefined ? String(b.note).slice(0, 200) : cfg.note,
      batchSender: cfg.batchSender || "",
      updatedAt: Date.now(),
      ailSideBps: LPMATCH.ailSideBps,
      tokBSideBps: LPMATCH.tokBSideBps,
      platBps: LPMATCH.platBps,
      minEntryDai: LPMATCH.minEntryDai,
      minLaunchSideDai: LPMATCH.minLaunchSideDai
    };
    await kv.put(K_CFG, JSON.stringify(nextCfg));
    let chain = null;
    try { chain = await readVaultChain(vault); } catch (e) { chain = null; }
    return J({ ok: true, cfg: nextCfg, chain });
  }

  // 4.2 开新一期拼车批次（默认 2 天拼车倒计时 + 1 天处理期 = 3 天一期 · 不限参与额度）
  if (act === "create_batch") {
    if (!isAddr(cfg.vault)) return J({ ok: false, error: "请先绑定普通专户地址" }, 400);
    const poolId = b.poolId === "lgns" ? "lgns" : "glgns";
    const pool = LPMATCH.pools[poolId];
    const unlimited = b.unlimited !== false;
    const rawDays = Number(b.countdownDays);
    const countdownDays = rawDays > 0
      ? Math.max(LPMATCH.minCountdownDays, Math.min(LPMATCH.maxCountdownDays, Math.round(rawDays * 10) / 10))
      : LPMATCH.defaultCountdownDays;
    const rawProc = b.processDays !== undefined && b.processDays !== "" ? Number(b.processDays) : LPMATCH.defaultProcessDays;
    const processDays = (isFinite(rawProc) && rawProc >= 0)
      ? Math.max(LPMATCH.minProcessDays, Math.min(LPMATCH.maxProcessDays, Math.round(rawProc * 10) / 10))
      : LPMATCH.defaultProcessDays;
    const nowMs = Date.now();
    const closeAt = nowMs + Math.round(countdownDays * 86400e3);
    const launchAt = closeAt + Math.round(processDays * 86400e3);

    const reqAil = Number(b.targetAil) || 0;
    let targetSideDai = 0;
    let targetAil = 0;
    if (!unlimited) {
      targetSideDai = Number(b.targetSideDai) || 0;
      if (reqAil > 0) {
        targetAil = Math.max(0.1, Math.min(5000, r6(reqAil)));
        let ailPx = 910;
        try { const ch = await readVaultChain(cfg.vault); if (ch && ch.ailPx > 0) ailPx = ch.ailPx; } catch (e) {}
        targetSideDai = Math.max(LPMATCH.minLaunchSideDai, Math.min(5000000, Math.round(targetAil * ailPx)));
      } else {
        targetSideDai = Math.max(LPMATCH.minLaunchSideDai, Math.min(5000000, Math.round(targetSideDai || 2000)));
      }
    }
    const lockDays = Math.max(LPMATCH.minLockDays, Math.min(LPMATCH.maxLockDays, Math.round(Number(b.lockDays) || cfg.lockDays)));
    const settleEveryDays = Math.max(LPMATCH.minSettleDays, Math.min(LPMATCH.maxSettleDays, Math.round(Number(b.settleEveryDays) || cfg.settleEveryDays)));

    const batches = (await kv.get(K_BATCHES, "json")) || [];
    const nextNum = batches.reduce((m, x) => Math.max(m, Number(x.num) || 0), 0) + 1;
    const bt = {
      id: "BT-" + nextNum,
      num: nextNum,
      title: String(b.title || ("当前期 · " + pool.name)).trim().slice(0, 40),
      poolId,
      unlimited,
      countdownDays,
      processDays,
      closeAt,
      launchAt,
      targetSideDai,
      targetAil,
      lockDays,
      settleEveryDays,
      status: "open",
      createdAt: nowMs,
      launchedAt: 0,
      unlockAt: 0,
      nextSettleAt: 0,
      stakeTx: "",
      initialLp: "0",
      activeLp: "0",
      launchedAil: 0,
      launchedTokB: 0,
      note: String(b.note || "").slice(0, 120)
    };
    batches.unshift(bt);
    await kv.put(K_BATCHES, JSON.stringify(batches.slice(0, 200)));
    return J({ ok: true, batch: bt });
  }

  // 4.2b 调整拼车中批次的封车倒计时（重设天数 / 顺延天数 / 立即提前封车）
  if (act === "set_batch_countdown") {
    const batchId = String(b.batchId || "").trim();
    if (!batchId) return J({ ok: false, error: "缺少期次编号" }, 400);
    const [batches, entries] = await Promise.all([
      kv.get(K_BATCHES, "json").then((x) => x || []),
      kv.get(K_ENTRIES, "json").then((x) => x || [])
    ]);
    const bt = batches.find((x) => x.id === batchId);
    if (!bt || bt.status !== "open") return J({ ok: false, error: "仅可调整拼车中的期次倒计时" }, 400);

    const nowMs = Date.now();
    const curCloseAt = Number(bt.closeAt) > 0
      ? Number(bt.closeAt)
      : ((Number(bt.createdAt) || nowMs) + Math.round((Number(bt.countdownDays) || LPMATCH.defaultCountdownDays) * 86400e3));

    if (b.finishProcessNow === true) {
      bt.closeAt = Math.min(curCloseAt, nowMs);
      bt.processDays = 0;
      bt.launchAt = nowMs;
      if (b.ailOnly !== undefined) bt.ailOnly = !!b.ailOnly;
      bt.unlimited = true;
      bt.targetAil = 0;
      bt.targetSideDai = 0;
      await kv.put(K_BATCHES, JSON.stringify(batches));
      const chain = isAddr(cfg.vault) ? await readVaultChainCached(kv, cfg.vault).catch(() => null) : null;
      return J({ ok: true, batch: enrichBatch(bt, entries, chain) });
    }
    const onlyToggleAil = (b.ailOnly !== undefined) && !b.closeNow && !(Number(b.addDays) > 0) && (b.countdownDays === undefined || b.countdownDays === "");
    if (onlyToggleAil) {
      bt.ailOnly = !!b.ailOnly;
      await kv.put(K_BATCHES, JSON.stringify(batches));
      const chain = isAddr(cfg.vault) ? await readVaultChainCached(kv, cfg.vault).catch(() => null) : null;
      return J({ ok: true, batch: enrichBatch(bt, entries, chain) });
    }
    if (b.closeNow === true || b.countdownDays === 0 || b.countdownDays === "0") {
      bt.closeAt = nowMs;
    } else if (Number(b.addDays) > 0) {
      const addD = Math.min(30, Math.round(Number(b.addDays) * 10) / 10);
      bt.closeAt = Math.max(nowMs, curCloseAt) + Math.round(addD * 86400e3);
      bt.countdownDays = Math.max(LPMATCH.minCountdownDays, Math.round(((bt.closeAt - (Number(bt.createdAt) || nowMs)) / 86400e3) * 10) / 10);
    } else {
      const rawDays = Number(b.countdownDays);
      if (!(rawDays > 0)) return J({ ok: false, error: "请提供有效的倒计时天数" }, 400);
      const days = Math.max(LPMATCH.minCountdownDays, Math.min(LPMATCH.maxCountdownDays, Math.round(rawDays * 10) / 10));
      bt.countdownDays = days;
      bt.closeAt = nowMs + Math.round(days * 86400e3);
    }
    if (b.ailOnly !== undefined) bt.ailOnly = !!b.ailOnly;
    const pDays = (b.processDays !== undefined && b.processDays !== "" && Number(b.processDays) >= 0)
      ? Math.max(LPMATCH.minProcessDays, Math.min(LPMATCH.maxProcessDays, Math.round(Number(b.processDays) * 10) / 10))
      : ((bt.processDays !== undefined && bt.processDays !== null && Number(bt.processDays) >= 0) ? Number(bt.processDays) : LPMATCH.defaultProcessDays);
    bt.processDays = pDays;
    bt.launchAt = bt.closeAt + Math.round(pDays * 86400e3);
    bt.unlimited = true;
    bt.targetAil = 0;
    bt.targetSideDai = 0;
    await kv.put(K_BATCHES, JSON.stringify(batches));
    const chain = isAddr(cfg.vault) ? await readVaultChainCached(kv, cfg.vault).catch(() => null) : null;
    return J({ ok: true, batch: enrichBatch(bt, entries, chain) });
  }

  // 4.3 关闭空期次（零资金才允许关闭）
  if (act === "close_empty_batch") {
    const batchId = String(b.batchId || "").trim();
    const [batches, entries] = await Promise.all([
      kv.get(K_BATCHES, "json").then((x) => x || []),
      kv.get(K_ENTRIES, "json").then((x) => x || [])
    ]);
    const bt = batches.find((x) => x.id === batchId);
    if (!bt || bt.status !== "open") return J({ ok: false, error: "仅可关闭拼车中的空期次" }, 400);
    if (entries.some((e) => e.batchId === batchId && (e.status === "queued" || e.status === "refund_requested"))) {
      return J({ ok: false, error: "本期还有未退回的拼车资金，请先退回后再关闭" }, 400);
    }
    bt.status = "closed";
    await kv.put(K_BATCHES, JSON.stringify(batches));
    return J({ ok: true, batch: bt });
  }

  // 4.3b 用专户钱包里已有的余额一键计入某期拼车（例如领导已直接转 AiLGNS 到专户地址，无需再自转一笔）
  if (act === "vault_fill_side") {
    const batchId = String(b.batchId || "").trim();
    const side = b.side === "tokB" ? "tokB" : "ail";
    const amtNum = Number(b.amt) || 0;
    if (!batchId || !(amtNum > 0)) return J({ ok: false, error: "请输入有效的投入数量" }, 400);
    if (!isAddr(cfg.vault)) return J({ ok: false, error: "尚未绑定专户地址" }, 400);

    const [batches, entries] = await Promise.all([
      kv.get(K_BATCHES, "json").then((x) => x || []),
      kv.get(K_ENTRIES, "json").then((x) => x || [])
    ]);
    const bt = batches.find((x) => x.id === batchId);
    if (!bt || bt.status !== "open") return J({ ok: false, error: "该期次不在拼车中" }, 400);

    const tok = tokenMetaFor(bt.poolId, side);
    const chain = await readVaultChain(cfg.vault);
    const curEnriched = enrichBatch(bt, entries, chain);
    if (!curEnriched.unlimited) {
      const curFull = side === "ail" ? curEnriched.ailFull : curEnriched.tokBFull;
      const curRem = side === "ail" ? curEnriched.ailRemainNum : curEnriched.tokBRemainNum;
      if (curFull) return J({ ok: false, error: "本期该端已满额（100%），无需再计入余额" }, 400);
      if (amtNum > curRem + 1e-4) return J({ ok: false, error: "计入数量超出本期剩余额度" }, 400);
    }
    const v = chain && chain.vault;
    const onChainBal = !v ? 0 : side === "ail" ? v.ailBal : (bt.poolId === "lgns" ? v.lgnsBal : v.glgnsBal);
    // 扣除其它拼车中同币种已占用的额度
    let alreadyQueued = 0;
    for (const e of entries) {
      if ((e.status === "queued" || e.status === "refund_requested") && low(e.tokenAddr) === low(tok.addr)) alreadyQueued += Number(e.amtNum) || 0;
    }
    const freeBal = Math.max(0, onChainBal - alreadyQueued);
    if (amtNum > freeBal + 1e-6) {
      return J({ ok: false, error: "专户可用 " + tok.sym + " 不足（链上余 " + onChainBal.toFixed(4) + "，扣除已排队后可用 " + freeBal.toFixed(4) + "）" }, 400);
    }

    const scale = Math.pow(10, tok.dec === 9 ? 2 : 6);
    const cleanAmt = Math.floor(amtNum * scale + 1e-9) / scale;
    const amtWei = BigInt(Math.round(cleanAmt * scale)) * (10n ** BigInt(tok.dec - (tok.dec === 9 ? 2 : 6)));
    const px = side === "ail" ? chain.ailPx : (bt.poolId === "lgns" ? chain.lgnsPx : chain.glgnsPx);
    const ownerAddr = low(b.user && isAddr(b.user) ? b.user : (cfg.leader || cfg.vault));

    const entry = {
      id: "EN-" + Date.now().toString(36).toUpperCase() + "-" + Math.random().toString(36).slice(2, 5).toUpperCase(),
      batchId: bt.id,
      poolId: bt.poolId,
      side,
      tokenSym: tok.sym,
      tokenAddr: tok.addr,
      tokenDec: tok.dec,
      user: ownerAddr,
      amtWei: amtWei.toString(),
      amtNum: cleanAmt,
      sideDaiAtJoin: Math.round(cleanAmt * px * 100) / 100,
      lpShares: "0",
      depositTx: "vault-balance",
      depositAt: Date.now(),
      status: "queued",
      earnedAil: 0,
      paidAil: 0,
      exitReqAt: 0,
      exitTx: "",
      returnTx: "",
      returnAmt: "",
      exitedAt: 0
    };
    entries.unshift(entry);
    const reb = rebalanceQueuedAil(batches, entries, chain, cfg);
    await kv.put(K_ENTRIES, JSON.stringify(trimEntries(reb.entries)));
    return J({ ok: true, entry, batch: enrichBatch(bt, reb.entries, chain), matchSummary: reb.summary });
  }

  // 4.3c 撤回专户余额的虚拟计入单（不涉及链上转账，只释放占用额度）
  if (act === "vault_unfill") {
    const entryId = String(b.entryId || "").trim();
    if (!entryId) return J({ ok: false, error: "缺少记录编号" }, 400);
    const [batches, entries] = await Promise.all([
      kv.get(K_BATCHES, "json").then((x) => x || []),
      kv.get(K_ENTRIES, "json").then((x) => x || [])
    ]);
    const idx = entries.findIndex((x) => x.id === entryId);
    if (idx < 0) return J({ ok: false, error: "找不到这笔记录" }, 404);
    const en = entries[idx];
    if (en.status !== "queued" || en.depositTx !== "vault-balance") {
      return J({ ok: false, error: "仅排队中的专户余额计入单可直接撤回" }, 400);
    }
    entries.splice(idx, 1);
    const chain = isAddr(cfg.vault) ? await readVaultChain(cfg.vault).catch(() => null) : null;
    const reb = rebalanceQueuedAil(batches, entries, chain, { ...cfg, autoMatchVault: false });
    await kv.put(K_ENTRIES, JSON.stringify(trimEntries(reb.entries)));
    return J({ ok: true, removedId: en.id });
  }

  // 4.3d 一键跨池自动撮合：汇总全部排队中的 AiLGNS + 专户空闲余额，按优先顺序（默认 LGNS 优先，余量配 gLGNS）重配各池
  if (act === "auto_match_vault") {
    if (!isAddr(cfg.vault)) return J({ ok: false, error: "尚未绑定专户地址" }, 400);
    let [batches, rawEntries] = await Promise.all([
      kv.get(K_BATCHES, "json").then((x) => x || []),
      kv.get(K_ENTRIES, "json").then((x) => x || [])
    ]);
    const openBatches = batches.filter((x) => x.status === "open");
    if (!openBatches.length) return J({ ok: false, error: "当前没有拼车中的期次" }, 400);
    const chain = await readVaultChain(cfg.vault);
    try {
      const mg = await mergePendingEntries(kv, batches, rawEntries, chain, cfg);
      rawEntries = mg.entries;
    } catch (e) {}
    const reb = rebalanceQueuedAil(batches, rawEntries, chain, { ...cfg, autoMatchVault: true });
    await kv.put(K_ENTRIES, JSON.stringify(trimEntries(reb.entries)));
    const summary = reb.summary || { priority: cfg.matchPriority || "lgns_first", totalAilNum: 0, autoAddedVaultAil: 0, allocations: [] };
    return J({
      ok: true,
      summary,
      totalAllocatedAil: summary.totalAilNum,
      autoAddedVaultAil: summary.autoAddedVaultAil,
      matchedBatches: summary.allocations
    });
  }

  // 4.4a 退款前链上多重核验并加 3 分钟互斥锁（防多退、防重复退款、防客户打款瞬间撤销退款）
  if (act === "precheck_refund") {
    const entryId = String(b.entryId || "").trim();
    if (!entryId) return J({ ok: false, error: "缺少份额编号" }, 400);
    if (!isAddr(cfg.vault)) return J({ ok: false, error: "尚未绑定专户地址" }, 400);

    let [batches, entries, payouts, rfLedger] = await Promise.all([
      kv.get(K_BATCHES, "json").then((x) => x || []),
      kv.get(K_ENTRIES, "json").then((x) => x || []),
      kv.get(K_PAYOUTS, "json").then((x) => x || []),
      loadRfLedger(kv)
    ]);
    try {
      const mg = await mergePendingEntries(kv, batches, entries, null, cfg);
      entries = mg.entries;
    } catch (e) {}
    entries = reconcileEntriesWithRefundLedger(entries, rfLedger).entries;

    const en = entries.find((x) => x.id === entryId);
    if (!en) return J({ ok: false, error: "找不到这笔份额" }, 404);
    if (en.disputeHold) {
      return J({ ok: false, code: "DISPUTE_HOLD", error: "⏸ 争议暂缓拦截（" + (en.disputeHold.label || "争议待核实") + "）：" + (en.disputeHold.reason || "先不退") + " — 须核实后先点「解除暂缓」再核销！" }, 409);
    }

    const audit = await auditEntryForRefund(kv, cfg, en, batches, entries, payouts, rfLedger, {
      forPayout: true,
      requireScan: true,
      ignoreLockToken: b.lockToken || ""
    });
    if (!audit.ok) {
      return J({
        ok: false,
        code: audit.code,
        error: audit.error,
        checks: audit.checks || [],
        blockInfo: audit.blockInfo || null,
        eip7702: audit.eip7702 || null
      }, audit.code === "RPC_FAIL" || audit.code === "SCAN_UNAVAILABLE" ? 502 : (audit.code === "BLACKLISTED_ADDR" || audit.code === "MALICIOUS_EIP7702" ? 403 : 400));
    }

    let lockToken = "";
    if (audit.canSendNewTx && !b.scanOnly) {
      lockToken = "RFL-" + Date.now().toString(36).toUpperCase() + "-" + Math.random().toString(36).slice(2, 8).toUpperCase();
      const lockObj = {
        entryId: en.id,
        depositTx: low(en.depositTx),
        user: low(en.user),
        tokenAddr: low(en.tokenAddr),
        maxWei: audit.cap.maxRefundableWei,
        by: auth.by,
        lockedAt: Date.now(),
        lockToken
      };
      const puts = [kv.put(K_RF_LOCK_EN + en.id, JSON.stringify(lockObj), { expirationTtl: LPMATCH.refundLockTtlSec })];
      if (isTx(en.depositTx)) {
        puts.push(kv.put(K_RF_LOCK_TX + low(en.depositTx), JSON.stringify(lockObj), { expirationTtl: LPMATCH.refundLockTtlSec }));
      }
      await Promise.all(puts);
    }

    return J({
      ok: true,
      blocked: !audit.canSendNewTx,
      blockCode: audit.blockCode || "",
      blockReason: audit.blockReason || "",
      lockToken,
      lockTtlSec: LPMATCH.refundLockTtlSec,
      audit
    });
  }

  // 4.4b 释放退款互斥锁（管理员关闭核验弹窗时立即释放，不卡住客户）
  if (act === "release_refund_lock") {
    const entryId = String(b.entryId || "").trim();
    const lockToken = String(b.lockToken || "").trim();
    if (!entryId) return J({ ok: false, error: "缺少份额编号" }, 400);
    const cur = await kv.get(K_RF_LOCK_EN + entryId, "json").catch(() => null);
    if (cur && (!lockToken || cur.lockToken === lockToken)) {
      const dels = [kv.delete(K_RF_LOCK_EN + entryId).catch(() => {})];
      if (cur.depositTx && isTx(cur.depositTx)) {
        dels.push(kv.delete(K_RF_LOCK_TX + cur.depositTx).catch(() => {}));
      }
      await Promise.all(dels);
    }
    return J({ ok: true, released: true });
  }

  // 4.4c 管理员协助撤销退款（恢复排队拼车；同样强制链上核验无已退记录）
  if (act === "admin_cancel_refund") {
    const entryId = String(b.entryId || "").trim();
    if (!entryId) return J({ ok: false, error: "缺少份额编号" }, 400);

    let [batches, entries, payouts, rfLedger] = await Promise.all([
      kv.get(K_BATCHES, "json").then((x) => x || []),
      kv.get(K_ENTRIES, "json").then((x) => x || []),
      kv.get(K_PAYOUTS, "json").then((x) => x || []),
      loadRfLedger(kv)
    ]);
    try {
      const mg = await mergePendingEntries(kv, batches, entries, null, cfg);
      entries = mg.entries;
    } catch (e) {}
    entries = reconcileEntriesWithRefundLedger(entries, rfLedger).entries;

    const en = entries.find((x) => x.id === entryId);
    if (!en) return J({ ok: false, error: "找不到这笔份额" }, 404);
    if (en.disputeHold) {
      return J({ ok: false, code: "DISPUTE_HOLD", error: "⏸ 争议暂缓拦截（" + (en.disputeHold.label || "争议待核实") + "）：" + (en.disputeHold.reason || "先不退") + " — 须核实后先点「解除暂缓」再核销！" }, 409);
    }

    const audit = await auditEntryForRefund(kv, cfg, en, batches, entries, payouts, rfLedger, {
      forCancel: true,
      requireScan: true
    });
    if (!audit.ok) {
      return J({ ok: false, code: audit.code, error: audit.error }, audit.code === "RPC_FAIL" || audit.code === "SCAN_UNAVAILABLE" ? 502 : 400);
    }
    if (audit.scan && audit.scan.unrecordedOuts && audit.scan.unrecordedOuts.length > 0) {
      return J({ ok: false, error: "链上检测到专户近期已向该用户转出过未登记的 " + en.tokenSym + "，严禁撤销退款恢复拼车！请先在核验弹窗绑定该笔退币核销。" }, 400);
    }

    en.status = "queued";
    en.refundReqAt = 0;
    en.lastRefundToggleAt = Date.now();
    const chain = isAddr(cfg.vault) ? await readVaultChain(cfg.vault).catch(() => null) : null;
    const reb = rebalanceQueuedAil(batches, entries, chain, cfg);
    await kv.put(K_ENTRIES, JSON.stringify(trimEntries(reb.entries)));
    try {
      await pushInbox(kv, en.user, "sys", "✅ 专户已为你撤销退款申请（" + en.amtNum + " " + en.tokenSym + "，份额 " + en.id + "），该笔份额已恢复正常排队拼车！", "#/lpmatch");
    } catch (e) {}
    return J({ ok: true, entry: en, matchSummary: reb.summary });
  }

  // 4.4d 发车前原路退回单笔拼车（链上回执 + 时间序 + 上限严格核销 + 写入永久防重账本）
  if (act === "refund_entry") {
    const entryId = String(b.entryId || "").trim(), refundTx = low(b.refundTx || b.tx || "");
    if (!entryId || !isTx(refundTx)) return J({ ok: false, error: "缺少份额编号或退币交易号" }, 400);
    const prevRfTxVal = await kv.get("lpmatch:rftx:" + refundTx).catch(() => null);

    let [batches, entries, payouts, rfLedger] = await Promise.all([
      kv.get(K_BATCHES, "json").then((x) => x || []),
      kv.get(K_ENTRIES, "json").then((x) => x || []),
      kv.get(K_PAYOUTS, "json").then((x) => x || []),
      loadRfLedger(kv)
    ]);
    try {
      const mg = await mergePendingEntries(kv, batches, entries, null, cfg);
      entries = mg.entries;
    } catch (e) {}
    const recSingle = reconcileEntriesWithRefundLedger(entries, rfLedger);
    entries = recSingle.entries;

    const en = entries.find((x) => x.id === entryId);
    if (!en) return J({ ok: false, error: "找不到这笔份额" }, 404);

    // 幂等自愈：若权威防重账本已登记过同一笔 refundTx（此前派生键写入部分超时），直接补齐派生键并释放锁，绝不重发
    const prevDoneRec = rfLedger.byEntry && rfLedger.byEntry[entryId];
    if (prevDoneRec && low(prevDoneRec.refundTx) === refundTx) {
      const txLHeal = low(en.depositTx);
      const chainHeal = isAddr(cfg.vault) ? await readVaultChainCached(kv, cfg.vault).catch(() => null) : null;
      const rebHeal = rebalanceQueuedAil(batches, entries, chainHeal, cfg);
      const healFails = [];
      const healOps = [
        kv.put(K_ENTRIES, JSON.stringify(trimEntries(rebHeal.entries))).catch((e) => { healFails.push("entries:" + ((e && e.message) || e)); }),
        kv.put("lpmatch:rftx:" + refundTx, en.id).catch((e) => { healFails.push("rftx:" + ((e && e.message) || e)); }),
        kv.put(K_RF_DONE_EN + en.id, JSON.stringify(prevDoneRec)).catch((e) => { healFails.push("done_en:" + ((e && e.message) || e)); })
      ];
      if (isTx(txLHeal) && rfLedger.byTx && rfLedger.byTx[txLHeal]) {
        healOps.push(kv.put(K_RF_DONE_TX + txLHeal, JSON.stringify(rfLedger.byTx[txLHeal])).catch((e) => { healFails.push("done_tx:" + ((e && e.message) || e)); }));
      }
      await Promise.all(healOps);
      if (healFails.length) {
        return J({
          ok: false,
          partialSync: true,
          ledgerCommitted: true,
          refundTx,
          error: "⚠️ 永久防重账本已落盘（绝不会重发），但状态同步重试仍部分超时（" + healFails.join("; ") + "），请再点一次核销完成自愈！"
        }, 503);
      }
      await Promise.all([
        kv.delete(K_RF_LOCK_EN + en.id).catch(() => {}),
        isTx(txLHeal) ? kv.delete(K_RF_LOCK_TX + txLHeal).catch(() => {}) : Promise.resolve()
      ]);
      return J({ ok: true, healed: true, entry: en });
    }
    if (prevRfTxVal) return J({ ok: false, error: "该笔退币交易已登记过，严禁重复核销！" }, 400);
    if (en.disputeHold) {
      return J({ ok: false, code: "DISPUTE_HOLD", error: "⏸ 争议暂缓拦截（" + (en.disputeHold.label || "争议待核实") + "）：" + (en.disputeHold.reason || "先不退") + " — 须核实后先点「解除暂缓」再核销！" }, 409);
    }
    const blMapRf = await loadBlacklistMap(kv);
    const blRfHit = getRefundBlockInfo(en.user, blMapRf);
    let targetTo = low(en.user);
    let isRedirectedRf = false;
    let redirectTkRf = "";
    if (blRfHit) {
      const hasSafe = Boolean(
        blRfHit.kind === "stolen" &&
        isAddr(blRfHit.safeRefundTo) &&
        low(blRfHit.safeRefundTo) !== low(en.user) &&
        !getRefundBlockInfo(blRfHit.safeRefundTo, blMapRf)
      );
      if (!hasSafe) {
        return J({ ok: false, code: "BLACKLISTED_ADDR", error: "🚨 安全拦截：该地址已列入防盗黑名单（" + blRfHit.reason + "），严禁执行退款或核销给黑客！" }, 403);
      }
      targetTo = low(blRfHit.safeRefundTo);
      isRedirectedRf = true;
      redirectTkRf = String(blRfHit.safeRefundTicket || blRfHit.ticketId || "");
    }
    if (en.status === "refunded") return J({ ok: false, error: "该份额已完成过原路退款，严禁重复核销！" }, 400);
    if (en.status !== "queued" && en.status !== "refund_requested") return J({ ok: false, error: "仅发车前的拼车份额可原路退回" }, 400);

    const audit = await auditEntryForRefund(kv, cfg, en, batches, entries, payouts, rfLedger, {
      forPayout: true,
      requireScan: false,
      bindRefundTx: refundTx,
      ignoreLockToken: b.lockToken || "",
      blacklistMap: blMapRf
    });
    if (!audit.ok) {
      return J({ ok: false, code: audit.code, error: audit.error }, audit.code === "RPC_FAIL" ? 502 : (audit.code === "BLACKLISTED_ADDR" || audit.code === "MALICIOUS_EIP7702" ? 403 : 400));
    }

    let rc = null, blk = null;
    try {
      rc = await rpc("eth_getTransactionReceipt", [refundTx]);
      if (rc && rc.blockNumber) blk = await rpc("eth_getBlockByNumber", [rc.blockNumber, false]).catch(() => null);
    } catch (e) {
      return J({ ok: false, error: "读链核验退币交易失败，请 3 秒后重试（不会重复发币）" }, 502);
    }
    if (!rc || rc.status !== "0x1") return J({ ok: false, error: "链上未确认该笔退币交易成功" }, 400);
    const backWei = sumTransfer(rc, en.tokenAddr, cfg.vault, targetTo);
    const refundBlockAtMs = (blk && blk.timestamp) ? parseInt(blk.timestamp, 16) * 1000 : 0;

    const allowFeeDeduct = b.allowFeeDeduct === true;
    const feeNote = allowFeeDeduct ? String(b.feeNote || "").trim().slice(0, 120) : "";
    if (allowFeeDeduct && feeNote.length < 2) {
      return J({ ok: false, error: "扣费差额核销必须填写明确的手续费说明（feeNote）" }, 400);
    }

    const reqWei = toBi(en.amtWei);
    const feeWei = (allowFeeDeduct && reqWei > backWei) ? (reqWei - backWei) : 0n;
    const settledWei = (allowFeeDeduct && reqWei > backWei) ? reqWei : backWei;
    const val = validateRefundSettlement({
      reqWei,
      maxRefundableWei: toBi(audit.cap.strictKvCapWei),
      backWei,
      settledWei,
      depositAtMs: audit.entry.depositAt,
      refundBlockAtMs,
      minAcceptBps: allowFeeDeduct ? 5000 : 10000
    });
    if (!val.ok) return J({ ok: false, code: val.code, error: val.error }, 400);

    const nowMs = Date.now();
    const rawDecStr = (en.tokenDec !== null && en.tokenDec !== undefined) ? String(en.tokenDec).trim() : "";
    const parsedDec = /^[0-9]+$/.test(rawDecStr) ? Number(rawDecStr) : NaN;
    const tokenDec = (Number.isInteger(parsedDec) && parsedDec >= 0 && parsedDec <= 36) ? parsedDec : 18;
    const returnAmt = fmtWeiClean(backWei, tokenDec);
    const feeAmt = feeWei > 0n ? fmtWeiClean(feeWei, tokenDec) : "";

    en.status = "refunded";
    en.returnTx = refundTx;
    en.returnAmt = returnAmt;
    en.refundedAt = nowMs;
    if (feeWei > 0n) {
      en.feeDeductedWei = feeWei.toString();
      en.feeDeductedAmt = feeAmt;
      en.feeNote = feeNote;
    }
    if (isRedirectedRf) {
      en.refundedTo = targetTo;
      en.redirectTicket = redirectTkRf;
    }

    const txL = low(en.depositTx);
    const doneEnRec = {
      entryId: en.id,
      depositTx: txL,
      refundTx,
      user: low(en.user),
      refundedTo: targetTo,
      isRedirected: isRedirectedRf,
      redirectTicket: redirectTkRf,
      tokenAddr: low(en.tokenAddr),
      tokenSym: en.tokenSym,
      tokenDec,
      refundedWei: backWei.toString(),
      settledWei: settledWei.toString(),
      returnAmt,
      ...(feeWei > 0n ? { feeDeductedWei: feeWei.toString(), feeDeductedAmt: feeAmt, feeNote } : {}),
      at: nowMs
    };
    rfLedger.byEntry[en.id] = doneEnRec;

    let doneTxRec = null;
    if (isTx(txL)) {
      const prevTxRec = (await kv.get(K_RF_DONE_TX + txL, "json").catch(() => null)) || rfLedger.byTx[txL] || {
        depositTx: txL,
        user: low(en.user),
        tokenAddr: low(en.tokenAddr),
        tokenSym: en.tokenSym,
        tokenDec,
        onChainDepositWei: audit.cap.onChainDepositWei,
        totalRefundedWei: "0",
        refundTxs: []
      };
      const prevSum = toBi(prevTxRec.totalRefundedWei);
      const nextSum = prevSum + settledWei;
      const txsArr = Array.isArray(prevTxRec.refundTxs) ? prevTxRec.refundTxs.slice(0, 20) : [];
      txsArr.unshift({
        tx: refundTx,
        entryId: en.id,
        wei: backWei.toString(),
        settledWei: settledWei.toString(),
        amt: returnAmt,
        ...(feeWei > 0n ? { feeDeductedAmt: feeAmt, feeNote } : {}),
        at: nowMs
      });
      doneTxRec = {
        ...prevTxRec,
        onChainDepositWei: audit.cap.onChainDepositWei,
        totalRefundedWei: nextSum.toString(),
        refundTxs: txsArr,
        updatedAt: nowMs
      };
      rfLedger.byTx[txL] = doneTxRec;
    }

    const chain = isAddr(cfg.vault) ? await readVaultChainCached(kv, cfg.vault).catch(() => null) : null;
    const reb = rebalanceQueuedAil(batches, entries, chain, cfg);

    // 1) 唯一权威提交点：永久防重账本最先落盘；若此步失败，零脏状态且锁仍保持，直接重试原交易核销即可
    await kv.put(K_RF_LEDGER, JSON.stringify(rfLedger));

    // 2) 同步写入派生视图（份额表、交易防重键、单笔回执键）；任一失败不释放互斥锁，返回 503 由同一 refundTx 重试自愈
    const syncFails = [];
    const syncOps = [
      kv.put(K_ENTRIES, JSON.stringify(trimEntries(reb.entries))).catch((e) => { syncFails.push("entries:" + ((e && e.message) || e)); }),
      kv.put("lpmatch:rftx:" + refundTx, en.id).catch((e) => { syncFails.push("rftx:" + ((e && e.message) || e)); }),
      kv.put(K_RF_DONE_EN + en.id, JSON.stringify(doneEnRec)).catch((e) => { syncFails.push("done_en:" + ((e && e.message) || e)); })
    ];
    if (doneTxRec && isTx(txL)) {
      syncOps.push(kv.put(K_RF_DONE_TX + txL, JSON.stringify(doneTxRec)).catch((e) => { syncFails.push("done_tx:" + ((e && e.message) || e)); }));
    }
    await Promise.all(syncOps);
    if (syncFails.length) {
      return J({
        ok: false,
        partialSync: true,
        ledgerCommitted: true,
        refundTx,
        error: "⚠️ 永久防重账本已落盘（绝不会重复发币），但份额状态部分同步超时（" + syncFails.join("; ") + "）。请用同一交易哈希再点一次核销完成自愈，切勿重发！"
      }, 503);
    }

    // 3) 全部写入确认后最后释放互斥锁
    await Promise.all([
      kv.delete(K_RF_LOCK_EN + en.id).catch(() => {}),
      isTx(txL) ? kv.delete(K_RF_LOCK_TX + txL).catch(() => {}) : Promise.resolve()
    ]);

    try {
      const feePart = feeAmt ? ("（已扣除约定手续费 " + feeAmt + " " + en.tokenSym + "）") : "";
      const msgRf = isRedirectedRf
        ? ("↩️ 你的被盗钱包 LP 拼车份额 " + en.id + " 已按工单 #" + (redirectTkRf || "核实") + " 核验安全退回 " + en.returnAmt + " " + en.tokenSym + feePart + " 至核实新钱包 " + targetTo + "。")
        : ("↩️ 你的撮合 LP 拼车份额 " + en.id + " 已原路退回 " + en.returnAmt + " " + en.tokenSym + feePart + " 至钱包。");
      await pushInbox(kv, targetTo, "sys", msgRf, "#/lpmatch");
    } catch (e) {}
    return J({ ok: true, entry: en });
  }

  // 4.5 满额 / 有多少配多少 一键统一发车（支持按 FIFO 自动上池配平部分、多余资金自动滚入下期队首）
  if (act === "launch_batch") {
    const batchId = String(b.batchId || "").trim(), stakeTx = low(b.stakeTx || b.tx || "");
    const addLpTx = low(b.addLpTx || "");
    if (!batchId || !isTx(stakeTx)) return J({ ok: false, error: "缺少期次编号或质押交易号" }, 400);
    if (!isAddr(cfg.vault)) return J({ ok: false, error: "尚未绑定专户地址" }, 400);
    if (await kv.get("lpmatch:stx:" + stakeTx)) return J({ ok: false, error: "这笔质押交易号已登记过，不能重复绑定" }, 400);

    let [batches, entries, rfLedger] = await Promise.all([
      kv.get(K_BATCHES, "json").then((x) => x || []),
      kv.get(K_ENTRIES, "json").then((x) => x || []),
      loadRfLedger(kv)
    ]);
    try {
      const mg = await mergePendingEntries(kv, batches, entries, null, cfg);
      entries = mg.entries;
    } catch (e) {}
    entries = reconcileEntriesWithRefundLedger(entries, rfLedger).entries;
    const bt = batches.find((x) => x.id === batchId);
    if (!bt || bt.status !== "open") return J({ ok: false, error: "该期次不是待发车状态" }, 400);

    const pool = LPMATCH.pools[bt.poolId];
    let rc, blk, addRc = null, chain = null;
    try {
      [rc, addRc, chain] = await Promise.all([
        rpc("eth_getTransactionReceipt", [stakeTx]),
        isTx(addLpTx) ? rpc("eth_getTransactionReceipt", [addLpTx]).catch(() => null) : Promise.resolve(null),
        readVaultChain(cfg.vault).catch(() => null)
      ]);
      if (rc) blk = await rpc("eth_getBlockByNumber", [rc.blockNumber, false]);
    } catch (e) { return J({ ok: false, error: "读链失败，请重试" }, 502); }
    if (!rc || rc.status !== "0x1" || !blk) return J({ ok: false, error: "链上未确认该笔质押交易" }, 400);

    const lpWei = sumTransfer(rc, pool.pair, cfg.vault, LPMATCH.contracts.gaugeMgr);
    if (lpWei <= 0n) {
      return J({ ok: false, error: "回执未查到专户向官方 Gauge 质押 " + pool.name + " LP 的记录" }, 400);
    }

    const reb = rebalanceQueuedAil(batches, entries, chain, cfg);
    const workEntries = reb.entries;
    // 严格剔除已挂起争议/抵扣暂缓的份额（如 0x9ba2 抵扣单），绝不误上池生息！
    const qList = workEntries.filter((e) => e.batchId === batchId && e.status === "queued" && !e.disputeHold);
    const ailList = qList.filter((e) => e.side === "ail");
    const bList = qList.filter((e) => e.side === "tokB");
    if (!ailList.length || !bList.length) {
      return J({ ok: false, error: "左右两端均须有拼车资金后才能统一发车" }, 400);
    }

    let sumAilW = 0n, sumBW = 0n;
    for (const e of ailList) sumAilW += toBi(e.amtWei);
    for (const e of bList) sumBW += toBi(e.amtWei);

    let usedAilWei = 0n, usedBWei = 0n;
    if (addRc && addRc.status === "0x1") {
      const outA = sumTransfer(addRc, LPMATCH.tokens.ailgns.addr, cfg.vault, null);
      const inA  = sumTransfer(addRc, LPMATCH.tokens.ailgns.addr, null, cfg.vault);
      const outB = sumTransfer(addRc, LPMATCH.tokens[pool.tokB].addr, cfg.vault, null);
      const inB  = sumTransfer(addRc, LPMATCH.tokens[pool.tokB].addr, null, cfg.vault);
      const netA = outA > inA ? outA - inA : 0n;
      const netB = outB > inB ? outB - inB : 0n;
      if (netA > 0n && netB > 0n) {
        usedAilWei = netA > sumAilW ? sumAilW : netA;
        usedBWei = netB > sumBW ? sumBW : netB;
      }
    }
    if ((usedAilWei <= 0n || usedBWei <= 0n) && toBi(b.ailUsedWei) > 0n && toBi(b.tokBUsedWei) > 0n) {
      const ca = toBi(b.ailUsedWei), cb = toBi(b.tokBUsedWei);
      usedAilWei = ca > sumAilW ? sumAilW : ca;
      usedBWei = cb > sumBW ? sumBW : cb;
    }
    if (usedAilWei <= 0n || usedBWei <= 0n) {
      const resPair = chain && chain.reserves && chain.reserves[bt.poolId];
      const r0 = resPair ? toBi(resPair.r0) : 0n;
      const r1 = resPair ? toBi(resPair.r1) : 0n;
      if (r0 > 0n && r1 > 0n) {
        const bNeed = (sumAilW * r1) / r0;
        if (bNeed <= sumBW) {
          usedAilWei = sumAilW;
          usedBWei = bNeed;
        } else {
          usedBWei = sumBW;
          const aNeed = (sumBW * r0) / r1;
          usedAilWei = aNeed > sumAilW ? sumAilW : aNeed;
        }
      } else {
        usedAilWei = sumAilW;
        usedBWei = sumBW;
      }
    }

    const otherOpen = batches.find((x) => x.id !== bt.id && x.status === "open" && x.poolId === bt.poolId);
    const nextBatchNum = batches.reduce((m, x) => Math.max(m, Number(x.num) || 0), 0) + 1;
    const nextBatchId = otherOpen ? otherOpen.id : ("BT-" + nextBatchNum);

    const resA = allocateLaunchFifo(ailList, usedAilWei, lpWei, nextBatchId, 18);
    const resB = allocateLaunchFifo(bList, usedBWei, lpWei, nextBatchId, pool.tokBDec);
    const hasRoll = (resA.rolloverNewEntries.length + resA.rolloverMoves.length + resB.rolloverNewEntries.length + resB.rolloverMoves.length) > 0;

    let createdNextBt = null;
    if (hasRoll && !otherOpen) {
      const rollDays = LPMATCH.defaultCountdownDays;
      // 若当期已提前结束处理期（processDays=0），顺延新期仍默认恢复为 1 天处理期
      const rollProcDays = Number(bt.processDays) > 0 ? Number(bt.processDays) : LPMATCH.defaultProcessDays;
      const nowMs = Date.now();
      const rollCloseAt = nowMs + Math.round(rollDays * 86400e3);
      createdNextBt = {
        id: nextBatchId,
        num: nextBatchNum,
        title: "当前期 · " + pool.name,
        poolId: bt.poolId,
        unlimited: true,
        countdownDays: rollDays,
        processDays: rollProcDays,
        closeAt: rollCloseAt,
        launchAt: rollCloseAt + Math.round(rollProcDays * 86400e3),
        targetSideDai: 0,
        targetAil: 0,
        lockDays: bt.lockDays,
        settleEveryDays: bt.settleEveryDays,
        status: "open",
        createdAt: nowMs,
        launchedAt: 0,
        unlockAt: 0,
        nextSettleAt: 0,
        stakeTx: "",
        initialLp: "0",
        activeLp: "0",
        launchedAil: 0,
        launchedTokB: 0,
        note: ""
      };
      batches.unshift(createdNextBt);
    }

    const launchedAt = parseInt(blk.timestamp, 16) * 1000 || Date.now();
    bt.status = "active";
    bt.stakeTx = stakeTx;
    if (isTx(addLpTx)) bt.addLpTx = addLpTx;
    bt.launchedAt = launchedAt;
    bt.unlockAt = launchedAt + (bt.lockDays || 30) * 86400e3;
    bt.nextSettleAt = launchedAt + (bt.settleEveryDays || 3) * 86400e3;
    bt.initialLp = lpWei.toString();
    bt.activeLp = lpWei.toString();
    bt.launchedAil = resA.matchedWei > 0n ? r6(toDec(resA.matchedWei, 18)) : (Number(b.ailUsed) > 0 ? r6(Number(b.ailUsed)) : r6(toDec(sumAilW, 18)));
    const bDec = pool.tokBDec;
    bt.launchedTokB = resB.matchedWei > 0n
      ? (bDec === 9 ? Math.floor(toDec(resB.matchedWei, 9) * 100) / 100 : r6(toDec(resB.matchedWei, bDec)))
      : (Number(b.tokBUsed) > 0 ? r6(Number(b.tokBUsed)) : r6(toDec(sumBW, bDec)));

    const entryMap = new Map(workEntries.map((x) => [x.id, x]));
    const activeUsers = new Set();
    const rolledUsers = new Set();
    const applyRes = (res) => {
      for (const u of res.activeUpdates) {
        const en = entryMap.get(u.entryId);
        if (!en) continue;
        en.status = "active";
        en.lpShares = u.lpShares;
        if (u.split) {
          en.amtWei = u.newAmtWei;
          en.amtNum = u.newAmtNum;
          en.sideDaiAtJoin = u.newSideDai;
        }
        activeUsers.add(low(en.user));
      }
      for (const mv of res.rolloverMoves) {
        const en = entryMap.get(mv.entryId);
        if (!en) continue;
        en.batchId = mv.nextBatchId;
        en.rolledFrom = mv.rolledFrom;
        rolledUsers.add(low(en.user));
      }
      for (const ne of res.rolloverNewEntries) {
        rolledUsers.add(low(ne.user));
      }
    };
    applyRes(resA);
    applyRes(resB);
    const rolloverNewAll = resA.rolloverNewEntries.concat(resB.rolloverNewEntries);
    if (rolloverNewAll.length) workEntries.unshift(...rolloverNewAll);
    const rolloverCount = rolloverNewAll.length + resA.rolloverMoves.length + resB.rolloverMoves.length;

    await Promise.all([
      kv.put(K_BATCHES, JSON.stringify(batches)),
      kv.put(K_ENTRIES, JSON.stringify(trimEntries(workEntries))),
      kv.put("lpmatch:stx:" + stakeTx, bt.id)
    ]);

    // 严守 Cloudflare Worker 50 子请求上限：发车涉及数百地址时绝不循环写 120 次 KV 站内信，
    // 仅小规模（≤10 人）同步发通知；大期次客户在「我的份额」实时看到「🟢 生息中」与「⏭️ 上期顺延队首」
    const allNotified = new Set([...activeUsers, ...rolledUsers]);
    if (allNotified.size <= 10) {
      for (const addr of Array.from(allNotified)) {
        const hasAct = activeUsers.has(addr);
        const hasRollU = rolledUsers.has(addr);
        let msg;
        if (hasAct && hasRollU) {
          msg = "🚀 " + bt.title + " 已先配平 " + bt.launchedAil + " AiLGNS 发车起息！你的份额已部分上池，未配满余量已自动顺延至 " + nextBatchId + " 队首继续排队。";
        } else if (hasRollU && !hasAct) {
          msg = "⏭️ " + bt.title + " 已按当前可配平额度（" + bt.launchedAil + " AiLGNS）先行发车；你的排队单已自动顺延至 " + nextBatchId + " 队首继续等待配对（0 损耗、无需重转）。";
        } else {
          msg = "🚀 " + bt.title + " 已发车上池！即日起锁 " + bt.lockDays + " 天（到期默认自动续期），每 " + bt.settleEveryDays + " 天统一结算 541 分红（AiLGNS 端 50% · 对手币 40% · 平台 10%）。";
        }
        try { await pushInbox(kv, addr, "sys", msg, "#/lpmatch"); } catch (e) {}
      }
    }
    return J({
      ok: true,
      batch: bt,
      nextBatch: createdNextBt || (hasRoll ? otherOpen : null),
      rolloverCount,
      launchedAil: bt.launchedAil,
      launchedTokB: bt.launchedTokB
    });
  }

  // 4.6 每 3 天统一结算 541 分红（链上核验涡轮解锁 AiLGNS 真实到账）
  if (act === "settle_unlock") {
    const unlockTx = low(b.unlockTx || b.tx || "");
    const poolId = b.poolId === "glgns" || b.poolId === "lgns" ? b.poolId : "all";
    if (!isTx(unlockTx)) return J({ ok: false, error: "缺少涡轮解锁交易号" }, 400);
    if (!isAddr(cfg.vault)) return J({ ok: false, error: "尚未绑定专户地址" }, 400);
    if (await kv.get("lpmatch:utx:" + unlockTx)) return J({ ok: false, error: "这笔解锁交易已完成过 541 分账，不能重复结算" }, 400);

    let rc, blk;
    try {
      rc = await rpc("eth_getTransactionReceipt", [unlockTx]);
      if (rc) blk = await rpc("eth_getBlockByNumber", [rc.blockNumber, false]);
    } catch (e) { return J({ ok: false, error: "读链失败，请重试" }, 502); }
    if (!rc || rc.status !== "0x1" || !blk) return J({ ok: false, error: "链上未确认该笔解锁交易" }, 400);

    const fromTurb = sumTransfer(rc, LPMATCH.tokens.ailgns.addr, LPMATCH.contracts.turbine, cfg.vault);
    const fromLfeo = sumTransfer(rc, LPMATCH.tokens.ailgns.addr, LPMATCH.contracts.lfeo, cfg.vault);
    const grossWei = fromTurb + fromLfeo;
    if (grossWei <= 0n) {
      return J({ ok: false, error: "回执未查到从官方涡轮/LFEO 解锁转入专户的 AiLGNS 记录" }, 400);
    }

    const grossAil = toDec(grossWei, 18);
    const bps = b.recoupBps !== undefined ? Number(b.recoupBps) : cfg.recoupBps;

    const [batches, entries, settles, accts] = await Promise.all([
      kv.get(K_BATCHES, "json").then((x) => x || []),
      kv.get(K_ENTRIES, "json").then((x) => x || []),
      kv.get(K_SETTLES, "json").then((x) => x || []),
      loadAccts(kv)
    ]);

    const active = entries.filter((e) => (e.status === "active" || e.status === "exit_requested") && (poolId === "all" || e.poolId === poolId));
    if (!active.length) return J({ ok: false, error: "当前所选池子没有在押活跃份额，无法分账" }, 400);

    const res = splitBatchSettlement(grossAil, bps, active);
    const allocMap = {};
    for (const al of res.allocs) allocMap[al.entryId] = al.amt;

    const notified = {};
    for (const e of entries) {
      const add = allocMap[e.id];
      if (add > 0) {
        e.earnedAil = r6((Number(e.earnedAil) || 0) + add);
        notified[low(e.user)] = r6((notified[low(e.user)] || 0) + add);
      }
    }

    const nowMs = parseInt(blk.timestamp, 16) * 1000 || Date.now();
    for (const bt of batches) {
      if (bt.status === "active" && (poolId === "all" || bt.poolId === poolId)) {
        bt.nextSettleAt = nowMs + (bt.settleEveryDays || cfg.settleEveryDays || 3) * 86400e3;
      }
    }

    accts.platform.earned = r6(accts.platform.earned + res.platTotal);
    accts.platform.recouped = r6(accts.platform.recouped + res.recoupAil);

    const round = {
      id: "ST-" + Date.now().toString(36).toUpperCase(),
      poolId,
      unlockTx,
      at: nowMs,
      grossAil: res.grossAil,
      recoupBps: res.recoupBps,
      recoupAil: res.recoupAil,
      netAil: res.netAil,
      ailSideTotal: res.ailSideTotal,
      tokBSideTotal: res.tokBSideTotal,
      platTotal: res.platTotal,
      entryCount: res.entryCount
    };
    settles.unshift(round);

    await Promise.all([
      kv.put(K_BATCHES, JSON.stringify(batches)),
      kv.put(K_ENTRIES, JSON.stringify(entries)),
      kv.put(K_SETTLES, JSON.stringify(settles.slice(0, 300))),
      kv.put(K_ACCTS, JSON.stringify(accts)),
      kv.put("lpmatch:utx:" + unlockTx, round.id)
    ]);

    for (const addr of Object.keys(notified).slice(0, 60)) {
      try {
        await pushInbox(kv, addr, "sys", "🎉 撮合 LP 本期 3 天 541 分红已到账：+" + notified[addr].toFixed(6) + " AiLGNS，随时可在「LP 拼车」页申请领取。", "#/lpmatch");
      } catch (e) {}
    }

    return J({ ok: true, round });
  }

  // 4.7 满 30 天统一日部分/全部撤出（只拆申请撤出的 LP 占比，不撤的人原地 0 损耗续期）
  if (act === "process_batch_exit") {
    const batchId = String(b.batchId || "").trim();
    const removeTx = low(b.removeTx || b.tx || "");
    const exitTx = low(b.exitTx || "");
    if (!batchId || !isTx(removeTx)) return J({ ok: false, error: "缺少期次编号或拆池交易号" }, 400);
    if (await kv.get("lpmatch:rtx:" + removeTx)) return J({ ok: false, error: "这笔拆池交易已核销过，不能重复生成退币单" }, 400);

    const [batches, entries, payouts] = await Promise.all([
      kv.get(K_BATCHES, "json").then((x) => x || []),
      kv.get(K_ENTRIES, "json").then((x) => x || []),
      kv.get(K_PAYOUTS, "json").then((x) => x || [])
    ]);
    const bt = batches.find((x) => x.id === batchId);
    if (!bt || bt.status !== "active") return J({ ok: false, error: "该期次不在活跃状态" }, 400);

    const actList = entries.filter((e) => e.batchId === batchId && (e.status === "active" || e.status === "exit_requested"));
    const reqList = actList.filter((e) => e.status === "exit_requested");
    if (!reqList.length) return J({ ok: false, error: "本期暂无申请撤出的份额" }, 400);

    const pool = LPMATCH.pools[bt.poolId];
    const tokB = LPMATCH.tokens[pool.tokB];
    const rc = await rpc("eth_getTransactionReceipt", [removeTx]).catch(() => null);
    if (!rc || rc.status !== "0x1") return J({ ok: false, error: "链上未确认该笔拆池交易" }, 400);

    const ailOutWei = sumTransfer(rc, LPMATCH.tokens.ailgns.addr, pool.pair, cfg.vault);
    const bOutWei = sumTransfer(rc, tokB.addr, pool.pair, cfg.vault);
    if (ailOutWei <= 0n || bOutWei <= 0n) {
      return J({ ok: false, error: "回执未查到官方拆池返回专户的 AiLGNS 和 " + tokB.sym + " 记录" }, 400);
    }

    const ailOutNum = toDec(ailOutWei, 18);
    const bOutNum = toDec(bOutWei, tokB.dec);
    const exitSet = new Set(reqList.map((x) => x.id));
    const plan = planBatchExit(bt, actList, reqList);
    const dist = distributeBatchExit(plan, actList, exitSet, ailOutNum, bOutNum, tokB.dec);

    const updMap = {};
    for (const u of dist.updates) updMap[u.entryId] = u;
    const nowMs = Date.now();
    for (const e of entries) {
      const u = updMap[e.id];
      if (!u) continue;
      e.lpShares = u.newLpShares;
      e.status = u.status;
      if (u.status === "exited") {
        e.exitTx = isTx(exitTx) ? exitTx : removeTx;
        e.exitedAt = nowMs;
        e.returnAmt = String(u.returnedAmt);
      }
    }

    bt.activeLp = plan.remainingLp.toString();
    if (plan.fullExit || plan.remainingLp <= 0n) bt.status = "closed";

    const createdPayouts = [];
    for (const p of dist.payouts) {
      if (!(p.amt > 0)) continue;
      const isAil = p.side === "ail";
      const py = {
        id: "PY-" + Date.now().toString(36).toUpperCase() + "-" + Math.random().toString(36).slice(2, 5).toUpperCase(),
        kind: "principal",
        subKind: p.kind, // exit_principal | partial_release
        batchId: bt.id,
        entryId: p.entryId,
        to: p.user,
        tokenSym: isAil ? "AiLGNS" : tokB.sym,
        tokenAddr: isAil ? LPMATCH.tokens.ailgns.addr : tokB.addr,
        tokenDec: isAil ? 18 : tokB.dec,
        amt: p.amt,
        status: "requested",
        reqAt: nowMs,
        paidAt: 0,
        payTx: "",
        removeTx,
        note: bt.title + (p.kind === "partial_release" ? "（对方撤出顺带释放本金）" : "（到期撤回原单币）")
      };
      payouts.unshift(py);
      createdPayouts.push(py);
    }

    await Promise.all([
      kv.put(K_BATCHES, JSON.stringify(batches)),
      kv.put(K_ENTRIES, JSON.stringify(entries)),
      kv.put(K_PAYOUTS, JSON.stringify(payouts.slice(0, 600))),
      kv.put("lpmatch:rtx:" + removeTx, bt.id)
    ]);

    return J({ ok: true, batch: bt, ailOut: ailOutNum, tokBOut: bOutNum, payoutsCreated: createdPayouts.length });
  }

  // 4.8 统一打款核销（分红 AiLGNS / 到期退回原单币；若收款地址就是专户本人支持直接留专户核销）
  if (act === "mark_paid") {
    const payoutId = String(b.payoutId || "").trim();
    const payTx = low(b.payTx || b.tx || "");
    const keepInVault = !!b.keepInVault;

    const [entries, payouts] = await Promise.all([
      kv.get(K_ENTRIES, "json").then((x) => x || []),
      kv.get(K_PAYOUTS, "json").then((x) => x || [])
    ]);
    const py = payouts.find((x) => x.id === payoutId);
    if (!py) return J({ ok: false, error: "找不到这笔待打款单" }, 404);
    if (py.status === "paid") return J({ ok: false, error: "该笔已打款核销过" }, 400);

    if (!keepInVault) {
      const blPayHit = getRefundBlockInfo(py.to, await loadBlacklistMap(kv));
      if (blPayHit) {
        return J({ ok: false, code: "BLACKLISTED_ADDR", error: "🚨 安全拦截：收款地址已列入被盗/黑客防盗黑名单（" + blPayHit.reason + "），严禁打款给黑客！" }, 403);
      }
      const p7702 = await checkAddrEip7702(py.to).catch(() => ({ malicious: false }));
      if (p7702 && p7702.malicious) {
        return J({ ok: false, code: "MALICIOUS_EIP7702", error: "🚨 链上实时拦截：收款地址绑定了恶意 EIP-7702 自动扫币合约（" + p7702.delegate + "），严禁打款给黑客！" }, 403);
      }
    }

    let paidAmt = Number(py.amt) || 0;
    if (keepInVault) {
      if (low(py.to) !== low(cfg.vault)) return J({ ok: false, error: "仅收款地址为专户本身时可直接留专户核销" }, 400);
      py.payTx = "vault-retained";
    } else {
      if (!isTx(payTx)) return J({ ok: false, error: "缺少链上打款交易号" }, 400);
      if (await kv.get("lpmatch:ptx:" + payTx)) return J({ ok: false, error: "这笔打款交易号已核销过" }, 400);
      const rc = await rpc("eth_getTransactionReceipt", [payTx]).catch(() => null);
      if (!rc || rc.status !== "0x1") return J({ ok: false, error: "链上未确认这笔打款交易" }, 400);
      const sentWei = sumTransfer(rc, py.tokenAddr, cfg.vault, py.to);
      if (sentWei <= 0n) return J({ ok: false, error: "回执未查到专户向 " + py.to.slice(0, 8) + "… 发送 " + py.tokenSym + " 的记录" }, 400);
      paidAmt = py.tokenDec === 9 ? Math.floor(toDec(sentWei, 9) * 100) / 100 : r6(toDec(sentWei, py.tokenDec));
      py.payTx = payTx;
      await kv.put("lpmatch:ptx:" + payTx, py.id);
    }

    if (py.kind === "reward") {
      let rem = paidAmt;
      for (const e of entries) {
        if (low(e.user) !== low(py.to) || rem <= 0) continue;
        const due = r6(Math.max(0, (Number(e.earnedAil) || 0) - (Number(e.paidAil) || 0)));
        if (due <= 0) continue;
        const take = rem < due ? rem : due;
        e.paidAil = r6((Number(e.paidAil) || 0) + take);
        rem = r6(rem - take);
      }
    } else if (py.entryId && py.payTx !== "vault-retained") {
      const en = entries.find((x) => x.id === py.entryId);
      if (en && !en.returnTx) en.returnTx = py.payTx;
    }

    py.status = "paid";
    py.paidAt = Date.now();
    py.amt = paidAmt;

    await Promise.all([
      kv.put(K_ENTRIES, JSON.stringify(entries)),
      kv.put(K_PAYOUTS, JSON.stringify(payouts))
    ]);

    if (!keepInVault) {
      try {
        await pushInbox(
          kv, py.to, "sys",
          (py.kind === "reward" ? "💰 撮合 LP 分红 " : "🔓 撮合 LP 原单币本金 ") + paidAmt + " " + py.tokenSym + " 已链上打款至你的钱包。",
          "#/lpmatch"
        );
      } catch (e) {}
    }

    return J({ ok: true, payout: py });
  }

  // 4.9 管理员全库链上转账对账补录（分页安全，每次最多扫 6 页 / 导入 12 笔，防超出 Worker 子请求上限）
  if (act === "sync_vault_txs") {
    if (!isAddr(cfg.vault)) return J({ ok: false, error: "尚未绑定专户地址" }, 400);
    const maxImport = Math.max(1, Math.min(18, Number(b.maxImport) || 12));
    const maxPages = Math.max(1, Math.min(10, Number(b.maxPages) || 6));
    const cursor = (b.cursor && typeof b.cursor === "object") ? b.cursor : null;
    let [batches, entries] = await Promise.all([
      kv.get(K_BATCHES, "json").then((x) => x || []),
      kv.get(K_ENTRIES, "json").then((x) => x || [])
    ]);
    const chain = await readVaultChain(cfg.vault);
    try {
      const mg = await mergePendingEntries(kv, batches, entries, chain, cfg);
      entries = mg.entries;
    } catch (e) {}
    let sy;
    try {
      sy = await discoverAndImportTransfers(env, kv, cfg, batches, entries, chain, { fullVault: true, maxImport, maxPages, cursor });
    } catch (e) {
      return J({ ok: false, error: "链上扫描失败：" + (e && e.message ? e.message : "请求超时") }, 502);
    }
    return J({
      ok: true,
      imported: sy.imported,
      importedEntries: sy.importedEntries.map((e) => ({ id: e.id, user: e.user, sym: e.tokenSym, amt: e.amtNum, tx: e.depositTx })),
      scannedPages: sy.scannedPages,
      nextCursor: sy.nextCursor,
      done: sy.done,
      totalEntries: sy.entries.length
    });
  }

  // 4.10 动态添加被盗/黑客防盗黑名单（立即冻结退款/打款，并释放并发锁）
  if (act === "add_blacklist") {
    const addr = low(String(b.addr || "").trim());
    const reason = String(b.reason || "").trim().slice(0, 240) || "钱包被盗，防盗冻结禁止原路退款给黑客";
    const ticketId = String(b.ticketId || "").trim().replace(/^#/, "").slice(0, 20);
    const kind = b.kind === "hacker" ? "hacker" : "stolen";
    if (!isAddr(addr)) return J({ ok: false, error: "请填入正确的 0x 开头 42 位钱包地址" }, 400);
    if (addr === low(cfg.vault) || addr === low(LPMATCH.owner)) {
      return J({ ok: false, error: "不可将官方专户或管理员地址加入黑名单" }, 400);
    }
    const [blMap, entries, payouts] = await Promise.all([
      loadBlacklistMap(kv),
      kv.get(K_ENTRIES, "json").then((x) => x || []),
      kv.get(K_PAYOUTS, "json").then((x) => x || [])
    ]);
    blMap[addr] = { reason, ticketId, kind, at: Date.now(), by: auth.by };
    await kv.put(K_BLACKLIST, JSON.stringify(blMap));

    // 若该地址存在进行中的退款互斥锁，顺手清理，防止残留锁状态干扰
    const matched = entries.filter((e) => e && low(e.user) === addr && (e.status === "refund_requested" || e.status === "queued" || e.status === "active"));
    const delLocks = [];
    for (const e of matched.slice(0, 12)) {
      delLocks.push(kv.delete(K_RF_LOCK_EN + e.id).catch(() => {}));
      if (isTx(e.depositTx)) delLocks.push(kv.delete(K_RF_LOCK_TX + low(e.depositTx)).catch(() => {}));
    }
    if (delLocks.length) await Promise.all(delLocks);

    try {
      await alertOwner(env, "🛡️ 已将钱包拉入 LP 拼车防盗黑名单：" + addr + "（" + (kind === "hacker" ? "黑客地址" : "被盗钱包") + " · 涉及 " + matched.length + " 笔份额 · " + reason + "），已全局拦截退款与打款！");
    } catch (e) {}

    const blInfo = buildAdminBlacklist(blMap, entries, payouts);
    return J({ ok: true, addr, entry: blMap[addr], affectedCount: matched.length, blacklist: blInfo.list, blacklistMap: blInfo.map });
  }

  // 4.11 解除动态防盗黑名单（仅允许解除后台动态加入的地址；代码内置永久黑名单需改代码发布）
  if (act === "remove_blacklist") {
    const addr = low(String(b.addr || "").trim());
    if (!isAddr(addr)) return J({ ok: false, error: "缺少合法的钱包地址" }, 400);
    const [blMap, entries, payouts] = await Promise.all([
      loadBlacklistMap(kv),
      kv.get(K_ENTRIES, "json").then((x) => x || []),
      kv.get(K_PAYOUTS, "json").then((x) => x || [])
    ]);
    const hasStatic = !!(STOLEN_VICTIMS[addr] || FLAGGED[addr]);
    if (!blMap[addr]) {
      return J({ ok: false, error: hasStatic ? "该地址为代码内置永久防盗黑名单，如需解除请联系技术核实并更新代码发布" : "该地址不在动态黑名单中" }, 400);
    }
    delete blMap[addr];
    await kv.put(K_BLACKLIST, JSON.stringify(blMap));
    try {
      await alertOwner(env, "🔓 已从 LP 拼车动态黑名单移除地址：" + addr + (hasStatic ? "（注：该地址仍受代码内置永久名单保护）" : ""));
    } catch (e) {}
    const blInfo = buildAdminBlacklist(blMap, entries, payouts);
    return J({ ok: true, removed: addr, stillStatic: hasStatic, blacklist: blInfo.list, blacklistMap: blInfo.map });
  }

  // 4.12 为已核实失主身份的被盗钱包登记/更新安全新退款地址（原被盗地址继续保持黑名单禁退，仅允许改派至新地址）
  if (act === "set_safe_refund") {
    const addr = low(String(b.addr || "").trim());
    const safeTo = low(String(b.safeRefundTo || "").trim());
    const safeTicket = String(b.safeRefundTicket || b.ticketId || "").trim().replace(/^#/, "").slice(0, 20);
    const safeNote = String(b.safeRefundNote || b.note || "").trim().slice(0, 240);
    if (!isAddr(addr)) return J({ ok: false, error: "缺少合法的原被盗钱包地址" }, 400);
    const [blMap, entries, payouts] = await Promise.all([
      loadBlacklistMap(kv),
      kv.get(K_ENTRIES, "json").then((x) => x || []),
      kv.get(K_PAYOUTS, "json").then((x) => x || [])
    ]);
    const existingBlock = getRefundBlockInfo(addr, blMap);
    if (!existingBlock || existingBlock.kind !== "stolen") {
      return J({ ok: false, error: "仅支持为已拉黑的「被盗受害钱包」登记改派安全新退款地址" }, 400);
    }
    if (safeTo) {
      if (!isAddr(safeTo)) return J({ ok: false, error: "请填入正确的 0x 开头 42 位安全新退款地址" }, 400);
      if (safeTo === addr) return J({ ok: false, error: "安全新退款地址不能与原被盗地址相同！" }, 400);
      if (safeTo === low(cfg.vault) || safeTo === low(LPMATCH.owner)) {
        return J({ ok: false, error: "不能将官方专户或管理员地址设为客户新退款地址" }, 400);
      }
      if (getRefundBlockInfo(safeTo, blMap)) {
        return J({ ok: false, error: "🚨 安全拦截：该新地址也在被盗/黑客黑名单中，严禁登记！" }, 403);
      }
      const chk7702 = await checkAddrEip7702(safeTo).catch(() => ({ is7702: false, malicious: false, delegate: "" }));
      if (chk7702.malicious) {
        return J({ ok: false, error: "🚨 链上拦截：该新地址绑定了已知恶意 EIP-7702 扫币合约（" + chk7702.delegate + "），严禁登记！" }, 403);
      }
    }
    const prev = blMap[addr] || {
      reason: existingBlock.reason,
      ticketId: existingBlock.ticketId,
      kind: "stolen",
      at: existingBlock.at || Date.now(),
      by: auth.by
    };
    blMap[addr] = {
      ...prev,
      kind: "stolen",
      safeRefundTo: safeTo,
      safeRefundTicket: safeTo ? (safeTicket || prev.safeRefundTicket || "") : "",
      safeRefundNote: safeTo ? (safeNote || ("站长已核实失主身份" + (safeTicket ? ("（工单 #" + safeTicket + "）") : "") + "，改派安全新地址退款")) : "",
      safeRefundAt: safeTo ? Date.now() : 0,
      safeRefundBy: auth.by
    };
    await kv.put(K_BLACKLIST, JSON.stringify(blMap));
    try {
      await alertOwner(env, safeTo
        ? ("✅ 已为被盗钱包 " + addr + " 登记核实安全新退款地址：" + safeTo + (safeTicket ? ("（工单 #" + safeTicket + "）") : "") + "，原地址继续保持防盗冻结。")
        : ("🔒 已清除被盗钱包 " + addr + " 的改派退款地址，恢复全锁定状态。"));
    } catch (e) {}
    const blInfo = buildAdminBlacklist(blMap, entries, payouts);
    return J({ ok: true, addr, entry: blMap[addr], blacklist: blInfo.list, blacklistMap: blInfo.map });
  }

  // 4.13 绑定已部署的零托管批量发送合约（强制逐字节核对链上运行时字节码，绝不接受第三方未知合约）
  if (act === "set_batch_sender") {
    const addr = low(String(b.addr || "").trim());
    if (!isAddr(addr)) return J({ ok: false, error: "缺少合法的批量发送合约地址" }, 400);
    let code = "";
    try {
      code = low(await rpc("eth_getCode", [addr, "latest"]));
    } catch (e) {
      return J({ ok: false, error: "读取链上合约代码失败，请稍后重试" }, 502);
    }
    if (code !== low(BATCH_TRANSFER.deployedBytecode)) {
      return J({ ok: false, error: "🚨 安全拦截：该地址的链上字节码与官方零托管 AilgnsBatchTransfer 不一致，严禁绑定！" }, 400);
    }
    const nextCfg = { ...cfg, batchSender: addr, updatedAt: Date.now() };
    await kv.put(K_CFG, JSON.stringify(nextCfg));
    return J({ ok: true, cfg: nextCfg, batchSender: addr });
  }

  // 4.13b 极速批量链上核验（单次 KV 读取 + 单次批量 RPC + 单次专户全量转出扫描，87 笔 3 秒全通过且 0 限流）
  if (act === "batch_precheck_refund") {
    const rawIds = Array.isArray(b.entryIds) ? b.entryIds : [];
    const ids = [...new Set(rawIds.map((x) => String(x || "").trim()).filter(Boolean))].slice(0, 30);
    if (!ids.length) return J({ ok: false, error: "缺少份额列表" }, 400);
    if (!isAddr(cfg.vault)) return J({ ok: false, error: "尚未绑定专户地址" }, 400);

    let [batches, entries, payouts, rfLedger, blMap] = await Promise.all([
      kv.get(K_BATCHES, "json").then((x) => x || []),
      kv.get(K_ENTRIES, "json").then((x) => x || []),
      kv.get(K_PAYOUTS, "json").then((x) => x || []),
      loadRfLedger(kv),
      loadBlacklistMap(kv)
    ]);
    try {
      const mg = await mergePendingEntries(kv, batches, entries, null, cfg);
      entries = mg.entries;
    } catch (e) {}
    entries = reconcileEntriesWithRefundLedger(entries, rfLedger).entries;

    const entryMap = {};
    for (const e of entries) if (e && e.id) entryMap[e.id] = e;
    const batchMap = {};
    for (const bt of batches) if (bt && bt.id) batchMap[bt.id] = bt;

    const prep = [];
    const uniqDepTxs = [];
    const depTxSet = new Set();
    const uniqDests = [];
    const destSet = new Set();
    let minDepositAtMs = 0;

    for (const id of ids) {
      const en = entryMap[id];
      if (!en) { prep.push({ id, earlyErr: "找不到这笔份额" }); continue; }
      if (en.disputeHold) {
        prep.push({ id, earlyErr: "⏸ 争议暂缓（" + (en.disputeHold.label || "争议待核实") + "）：" + (en.disputeHold.reason || "核实后再退"), code: "DISPUTE_HOLD" });
        continue;
      }
      const bl = getRefundBlockInfo(en.user, blMap);
      let refundTo = low(en.user), isRedirected = false, redirectTicket = "";
      if (bl) {
        const canSafe = Boolean(bl.kind === "stolen" && isAddr(bl.safeRefundTo) && low(bl.safeRefundTo) !== low(en.user) && !getRefundBlockInfo(bl.safeRefundTo, blMap));
        if (!canSafe) {
          prep.push({ id, earlyErr: "🚨 防盗黑名单拦截：" + bl.reason, code: "BLACKLISTED_ADDR" });
          continue;
        }
        refundTo = low(bl.safeRefundTo);
        isRedirected = true;
        redirectTicket = String(bl.safeRefundTicket || bl.ticketId || "");
      }
      if (en.status === "refunded" || (rfLedger.byEntry && rfLedger.byEntry[id])) {
        prep.push({ id, earlyErr: "永久防重账本显示该份额已退回，严禁重复发币！" });
        continue;
      }
      if (en.status !== "queued" && en.status !== "refund_requested") {
        prep.push({ id, earlyErr: "仅发车前份额可退回（当前状态：" + en.status + "）" });
        continue;
      }
      const bt = batchMap[en.batchId];
      if (bt && bt.status !== "open") {
        prep.push({ id, earlyErr: "所属期次已发车，禁止退回" });
        continue;
      }
      const txL = low(en.depositTx);
      if (isTx(txL) && !depTxSet.has(txL)) { depTxSet.add(txL); uniqDepTxs.push(txL); }
      if (!destSet.has(refundTo)) { destSet.add(refundTo); uniqDests.push(refundTo); }
      const dAt = Number(en.depositAt) || 0;
      if (dAt > 0 && (!minDepositAtMs || dAt < minDepositAtMs)) minDepositAtMs = dAt;
      prep.push({ id, en, refundTo, isRedirected, redirectTicket });
    }

    const activePrep = prep.filter((p) => !p.earlyErr);
    // 1) 单次批量 RPC（所有入场回执 + 所有收款地址 EIP-7702 代码）+ 单次专户转出流扫描（filter=from，彻底杜绝 429 限流）
    const rpcCalls = uniqDepTxs.map((tx) => ({ method: "eth_getTransactionReceipt", params: [tx] }))
      .concat(uniqDests.map((d) => ({ method: "eth_getCode", params: [d, "latest"] })));

    const nowMsPre = Date.now();
    const [rpcRes, batchLocksPre, vaultOutRes] = await Promise.all([
      rpcCalls.length ? rpcBatch(rpcCalls).catch(() => null) : Promise.resolve([]),
      loadBatchLocks(kv, nowMsPre),
      scanVaultOutgoingOnce(cfg.vault, minDepositAtMs)
    ]);

    const depRcMap = {};
    const destCodeMap = {};
    if (Array.isArray(rpcRes)) {
      for (let i = 0; i < uniqDepTxs.length; i++) depRcMap[uniqDepTxs[i]] = rpcRes[i];
      for (let i = 0; i < uniqDests.length; i++) destCodeMap[uniqDests[i]] = low(rpcRes[uniqDepTxs.length + i] || "0x");
    }

    // 把专户全部转出记录按收款地址分组，O(1) 匹配每个用户原地址 & 改派新地址
    const vaultOutByTo = {};
    if (vaultOutRes.ok) {
      for (const it of vaultOutRes.items) {
        const toA = low(it && it.to && it.to.hash);
        if (!toA) continue;
        if (!vaultOutByTo[toA]) vaultOutByTo[toA] = [];
        vaultOutByTo[toA].push(it);
      }
    }

    const recRefundSet = new Set();
    for (const e of entries) if (e && isTx(e.returnTx)) recRefundSet.add(low(e.returnTx));
    if (rfLedger && rfLedger.byEntry) {
      for (const rec of Object.values(rfLedger.byEntry)) if (rec && isTx(rec.refundTx)) recRefundSet.add(low(rec.refundTx));
    }
    const recPayoutSet = new Set();
    for (const py of payouts) if (py && isTx(py.payTx)) recPayoutSet.add(low(py.payTx));

    const results = [];
    const nowMs = Date.now();
    for (const p of prep) {
      if (p.earlyErr) {
        results.push({ id: p.id, ok: false, blocked: true, error: p.earlyErr, code: p.code || "" });
        continue;
      }
      const doneKv = rfLedger.byEntry && rfLedger.byEntry[p.id];
      const lockKv = batchLocksPre[p.id];
      const en = p.en;
      const tokenAddr = low(en.tokenAddr);
      const tokenDec = Number(en.tokenDec) || 18;
      const reqWei = toBi(en.amtWei);

      if (doneKv) {
        results.push({ id: p.id, ok: false, blocked: true, error: "永久防重账本显示该份额已退回！" });
        continue;
      }
      if (lockKv && (nowMs - (Number(lockKv.lockedAt) || 0)) < LPMATCH.refundLockTtlSec * 1000) {
        results.push({ id: p.id, ok: false, blocked: true, error: "该份额正被另一窗口锁定退币中，请稍候" });
        continue;
      }
      if (!Array.isArray(rpcRes)) {
        results.push({ id: p.id, ok: false, blocked: true, error: "RPC 节点读取超时，请点重试" });
        continue;
      }
      if (!vaultOutRes.ok) {
        results.push({ id: p.id, ok: false, blocked: true, error: "区块浏览器扫描专户转出超时（" + vaultOutRes.err + "），请点重试" });
        continue;
      }

      const codeHex = destCodeMap[p.refundTo] || "0x";
      let eip7702 = { is7702: false, delegate: "", malicious: false, maliciousReason: "" };
      if (codeHex.startsWith("0xef0100") && codeHex.length >= 48) {
        const del = "0x" + codeHex.slice(8, 48);
        const mal = MALICIOUS_7702[del] || "";
        eip7702 = { is7702: true, delegate: del, malicious: !!mal, maliciousReason: mal };
        if (mal) {
          results.push({ id: p.id, ok: false, blocked: true, code: "MALICIOUS_EIP7702", error: "🚨 链上拦截：收款地址绑定已知恶意 EIP-7702 扫币合约（" + del + "）！", eip7702 });
          continue;
        }
      }

      const txL = low(en.depositTx);
      let onChainDepositWei = reqWei;
      if (isTx(txL)) {
        const drc = depRcMap[txL];
        if (!drc || drc.status !== "0x1") {
          results.push({ id: p.id, ok: false, blocked: true, error: "原入场交易在链上未成功或未确认" });
          continue;
        }
        onChainDepositWei = sumTransfer(drc, tokenAddr, en.user, cfg.vault);
        if (onChainDepositWei <= 0n) {
          results.push({ id: p.id, ok: false, blocked: true, error: "链上未核验到该交易向专户转入对应币种" });
          continue;
        }
      }

      const depAtMs = Number(en.depositAt) || 0;
      const uOuts = vaultOutByTo[low(en.user)] || [];
      const clsU = classifyUserVaultTransfers(uOuts, {
        vault: low(cfg.vault), user: low(en.user), tokenAddr, tokenDec, depositAtMs: depAtMs,
        recordedRefundTxs: recRefundSet, recordedPayoutTxs: recPayoutSet
      });
      const unrecList = (clsU.unrecordedOuts || []).slice();
      if (p.isRedirected) {
        const rOuts = vaultOutByTo[p.refundTo] || [];
        const clsR = classifyUserVaultTransfers(rOuts, {
          vault: low(cfg.vault), user: p.refundTo, tokenAddr, tokenDec, depositAtMs: depAtMs,
          recordedRefundTxs: recRefundSet, recordedPayoutTxs: recPayoutSet
        });
        for (const o of (clsR.unrecordedOuts || [])) unrecList.push(o);
      }

      let unrecWei = 0n;
      let realUnrecCnt = 0;
      for (const o of unrecList.slice(0, 6)) {
        const [kr, kp] = await Promise.all([
          kv.get("lpmatch:rftx:" + o.tx).catch(() => null),
          kv.get("lpmatch:ptx:" + o.tx).catch(() => null)
        ]);
        if (kr || kp) continue;
        realUnrecCnt++;
        unrecWei += toBi(o.wei);
      }
      if (realUnrecCnt > 0) {
        results.push({ id: p.id, ok: false, blocked: true, code: "UNRECORDED_ONCHAIN_OUT", error: "链上检测到专户在入场后已向该地址转出过 " + realUnrecCnt + " 笔未登记的 " + en.tokenSym + "，请单笔打开核验弹窗核对！" });
        continue;
      }

      const uSame = sameTxUsageOf(en, entries, rfLedger);
      const cap = computeRefundCap({
        onChainDepositWei,
        activeOrExitedSameTxWei: uSame.activeOrExitedSameTxWei,
        kvRefundedSameTxWei: uSame.kvRefundedSameTxWei,
        unrecordedOutWei: unrecWei
      });
      if (reqWei <= 0n || reqWei > cap.maxRefundableWei) {
        results.push({ id: p.id, ok: false, blocked: true, code: "OVER_CAP", error: "本笔退回金额超出链上实收可退上限！" });
        continue;
      }

      results.push({
        id: p.id,
        ok: true,
        blocked: false,
        canSendNewTx: true,
        user: low(en.user),
        refundTo: p.refundTo,
        isRedirected: p.isRedirected,
        redirectTicket: p.redirectTicket,
        eip7702
      });
    }
    return J({ ok: true, results });
  }

  // 4.14 批量退款发币前统一加并发互斥锁 + 权威二次核验（返回后端核定的实际收款地址与金额）
  if (act === "acquire_batch_locks") {
    const rawIds = Array.isArray(b.entryIds) ? b.entryIds : [];
    const ids = [...new Set(rawIds.map((x) => String(x || "").trim()).filter(Boolean))];
    if (!ids.length || ids.length > BATCH_TRANSFER.maxChunk) {
      return J({ ok: false, error: "单批最多支持 " + BATCH_TRANSFER.maxChunk + " 笔份额" }, 400);
    }
    if (!isAddr(cfg.vault)) return J({ ok: false, error: "尚未绑定专户地址" }, 400);

    const nowMs = Date.now();
    let [batches, entries, rfLedger, blMap, payouts, batchLocks] = await Promise.all([
      kv.get(K_BATCHES, "json").then((x) => x || []),
      kv.get(K_ENTRIES, "json").then((x) => x || []),
      loadRfLedger(kv),
      loadBlacklistMap(kv),
      kv.get(K_PAYOUTS, "json").then((x) => x || []),
      loadBatchLocks(kv, nowMs)
    ]);
    try {
      const mg = await mergePendingEntries(kv, batches, entries, null, cfg);
      entries = mg.entries;
    } catch (e) {}
    entries = reconcileEntriesWithRefundLedger(entries, rfLedger).entries;

    const picked = [];
    let commonTok = "", commonSym = "", commonDec = 18;
    let minDepositAtMs = 0;
    for (const id of ids) {
      const en = entries.find((x) => x && x.id === id);
      if (!en) return J({ ok: false, error: "找不到份额 " + id }, 404);
      if (en.disputeHold) {
        return J({ ok: false, code: "DISPUTE_HOLD", error: "⏸ 争议暂缓拦截：份额 " + id + "（" + (en.disputeHold.label || "争议待核实") + "）已挂起先不退，禁止进入批量退款！" }, 409);
      }
      if (en.status === "refunded" || (rfLedger.byEntry && rfLedger.byEntry[id])) {
        return J({ ok: false, error: "份额 " + id + " 已完成过退款，严禁重复退币！" }, 400);
      }
      if (en.status !== "queued" && en.status !== "refund_requested") {
        return J({ ok: false, error: "份额 " + id + " 状态不可退（" + en.status + "）" }, 400);
      }
      const ta = low(en.tokenAddr);
      if (!commonTok) { commonTok = ta; commonSym = en.tokenSym; commonDec = Number(en.tokenDec) || 18; }
      else if (ta !== commonTok) return J({ ok: false, error: "同一批次必须为相同币种" }, 400);

      const bl = getRefundBlockInfo(en.user, blMap);
      let dest = low(en.user), isRedir = false, redirTk = "";
      if (bl) {
        const hasSafe = Boolean(bl.kind === "stolen" && isAddr(bl.safeRefundTo) && low(bl.safeRefundTo) !== low(en.user) && !getRefundBlockInfo(bl.safeRefundTo, blMap));
        if (!hasSafe) {
          return J({ ok: false, code: "BLACKLISTED_ADDR", error: "🚨 安全拦截：份额 " + id + " 所属钱包在防盗黑名单中且无核实新地址，严禁批量退款！" }, 403);
        }
        dest = low(bl.safeRefundTo);
        isRedir = true;
        redirTk = String(bl.safeRefundTicket || bl.ticketId || "");
      }
      const dAt = Number(en.depositAt) || 0;
      if (dAt > 0 && (!minDepositAtMs || dAt < minDepositAtMs)) minDepositAtMs = dAt;
      picked.push({ en, dest, isRedir, redirTk });
    }

    // 铁闸：发币前强制并发核对 1) EIP-7702 代码 + 2) 实时扫描专户链上最新转出流水（防任何原因重复发币，失败即拒绝放行！）
    const uniqDests = [...new Set(picked.map((p) => p.dest))];
    const [destCodes, vaultOutRes] = await Promise.all([
      rpcBatch(uniqDests.map((d) => ({ method: "eth_getCode", params: [d, "latest"] }))).catch(() => null),
      scanVaultOutgoingOnce(cfg.vault, minDepositAtMs)
    ]);
    if (!destCodes) return J({ ok: false, error: "链上读取收款地址代码失败，请稍后重试" }, 502);
    if (!vaultOutRes.ok) {
      return J({ ok: false, code: "VAULT_SCAN_FAIL", error: "🚨 防重退安全熔断：链上专户转出流水核验暂时超时（" + vaultOutRes.err + "），已禁止本次发币，请 3 秒后重试！" }, 502);
    }

    const vaultOutByTo = {};
    for (const it of vaultOutRes.items) {
      const toA = low(it && it.to && it.to.hash);
      if (!toA) continue;
      if (!vaultOutByTo[toA]) vaultOutByTo[toA] = [];
      vaultOutByTo[toA].push(it);
    }
    const recRefundSet = new Set();
    for (const e of entries) if (e && isTx(e.returnTx)) recRefundSet.add(low(e.returnTx));
    if (rfLedger && rfLedger.byEntry) {
      for (const rec of Object.values(rfLedger.byEntry)) if (rec && isTx(rec.refundTx)) recRefundSet.add(low(rec.refundTx));
    }
    const recPayoutSet = new Set();
    for (const py of payouts) if (py && isTx(py.payTx)) recPayoutSet.add(low(py.payTx));

    const ignTok = String(b.ignoreLockToken || "").trim();
    for (let i = 0; i < picked.length; i++) {
      const p = picked[i];
      if (rfLedger.byEntry && rfLedger.byEntry[p.en.id]) {
        return J({ ok: false, error: "份额 " + p.en.id + " 在永久防重账本中已退过！" }, 400);
      }
      const lk = batchLocks[p.en.id];
      if (lk && lk.lockToken !== ignTok && (nowMs - (Number(lk.lockedAt) || 0)) < LPMATCH.refundLockTtlSec * 1000) {
        return J({ ok: false, error: "份额 " + p.en.id + " 已被锁单（可能正在发币或待核销），严禁重复发出！请先点「一键核销」或 3 分钟后再查链上。" }, 409);
      }
      const depAtMs = Number(p.en.depositAt) || 0;
      const clsU = classifyUserVaultTransfers(vaultOutByTo[low(p.en.user)] || [], {
        vault: low(cfg.vault), user: low(p.en.user), tokenAddr: commonTok, tokenDec: commonDec, depositAtMs: depAtMs,
        recordedRefundTxs: recRefundSet, recordedPayoutTxs: recPayoutSet
      });
      const unrecs = (clsU.unrecordedOuts || []).slice();
      if (p.isRedir) {
        const clsR = classifyUserVaultTransfers(vaultOutByTo[p.dest] || [], {
          vault: low(cfg.vault), user: p.dest, tokenAddr: commonTok, tokenDec: commonDec, depositAtMs: depAtMs,
          recordedRefundTxs: recRefundSet, recordedPayoutTxs: recPayoutSet
        });
        for (const o of (clsR.unrecordedOuts || [])) unrecs.push(o);
      }
      if (unrecs.length > 0) {
        return J({
          ok: false,
          code: "ALREADY_SENT_ONCHAIN",
          tx: unrecs[0].tx,
          error: "🚨 链上实时拦截（严禁重复发币）：检测到专户在入场后已向 " + p.dest + " 转出过未核销的 " + commonSym + "（交易 " + unrecs[0].tx.slice(0, 14) + "…）！请先核销该笔链上交易，绝不允许重复打款！"
        }, 409);
      }
    }
    for (let i = 0; i < uniqDests.length; i++) {
      const code = low(destCodes[i] || "");
      if (code.startsWith("0xef0100") && code.length >= 48) {
        const del = "0x" + code.slice(8, 48);
        if (MALICIOUS_7702[del]) {
          return J({ ok: false, code: "MALICIOUS_EIP7702", error: "🚨 链上紧急拦截：收款地址 " + uniqDests[i] + " 绑定已知恶意 EIP-7702 扫币合约（" + del + "）！" }, 403);
        }
      }
    }

    const batchLockToken = "BFL-" + nowMs.toString(36).toUpperCase() + "-" + Math.random().toString(36).slice(2, 8).toUpperCase();
    let totalWei = 0n;
    const items = [];
    for (const p of picked) {
      const amtWei = toBi(p.en.amtWei);
      if (amtWei <= 0n) return J({ ok: false, error: "份额 " + p.en.id + " 金额异常" }, 400);
      totalWei += amtWei;
      batchLocks[p.en.id] = {
        entryId: p.en.id,
        depositTx: low(p.en.depositTx),
        user: low(p.en.user),
        refundTo: p.dest,
        tokenAddr: commonTok,
        maxWei: amtWei.toString(),
        by: auth.by,
        lockedAt: nowMs,
        lockToken: batchLockToken
      };
      items.push({
        entryId: p.en.id,
        batchId: p.en.batchId,
        user: low(p.en.user),
        refundTo: p.dest,
        isRedirected: p.isRedir,
        redirectTicket: p.redirTk,
        amtWei: amtWei.toString(),
        amtNum: p.en.amtNum
      });
    }
    await kv.put(K_RF_BATCH_LOCKS, JSON.stringify(batchLocks));
    return J({
      ok: true,
      batchLockToken,
      tokenAddr: commonTok,
      tokenSym: commonSym,
      tokenDec: commonDec,
      totalWei: totalWei.toString(),
      items
    });
  }

  // 4.15 批量释放退款互斥锁（单次 KV 读写，不耗子请求额度）
  if (act === "release_batch_locks") {
    const rawIds = Array.isArray(b.entryIds) ? b.entryIds : [];
    const ids = [...new Set(rawIds.map((x) => String(x || "").trim()).filter(Boolean))].slice(0, 60);
    const tok = String(b.batchLockToken || b.lockToken || "").trim();
    if (ids.length) {
      const nowMs = Date.now();
      const batchLocks = await loadBatchLocks(kv, nowMs);
      let changed = false;
      for (const id of ids) {
        const cur = batchLocks[id];
        if (cur && (!tok || cur.lockToken === tok)) {
          delete batchLocks[id];
          changed = true;
        }
      }
      if (changed) await kv.put(K_RF_BATCH_LOCKS, JSON.stringify(batchLocks));
    }
    return J({ ok: true, released: ids.length });
  }

  // 4.16 一键批量退款链上回执核销（单笔 batchTransferFrom 交易一次性核销多笔；严格逐人汇总校验 Transfer 日志 + 幂等防重）
  if (act === "batch_refund_entries") {
    const refundTx = low(b.refundTx || b.tx || "");
    const rawIds = Array.isArray(b.entryIds) ? b.entryIds : [];
    const ids = [...new Set(rawIds.map((x) => String(x || "").trim()).filter(Boolean))];
    if (!isTx(refundTx) || !ids.length || ids.length > BATCH_TRANSFER.maxChunk) {
      return J({ ok: false, error: "缺少合法退币交易号或份额列表（单批 1–" + BATCH_TRANSFER.maxChunk + " 笔）" }, 400);
    }
    if (!isAddr(cfg.vault)) return J({ ok: false, error: "尚未绑定专户地址" }, 400);

    const prevTxRaw = await kv.get("lpmatch:rftx:" + refundTx).catch(() => null);
    let prevBatchRec = null;
    if (prevTxRaw) {
      try {
        const parsed = JSON.parse(prevTxRaw);
        if (parsed && parsed.batch === true) prevBatchRec = parsed;
      } catch (e) {}
      if (!prevBatchRec) {
        return J({ ok: false, error: "该笔退币交易已作为单笔退款核销过，严禁重复核销！" }, 400);
      }
    }

    const nowMsStart = Date.now();
    let [batches, entries, rfLedger, blMap, batchLocks] = await Promise.all([
      kv.get(K_BATCHES, "json").then((x) => x || []),
      kv.get(K_ENTRIES, "json").then((x) => x || []),
      loadRfLedger(kv),
      loadBlacklistMap(kv),
      loadBatchLocks(kv, nowMsStart)
    ]);
    try {
      const mg = await mergePendingEntries(kv, batches, entries, null, cfg);
      entries = mg.entries;
    } catch (e) {}
    const recBatch = reconcileEntriesWithRefundLedger(entries, rfLedger);
    entries = recBatch.entries;

    let rc = null, blk = null;
    try {
      rc = await rpc("eth_getTransactionReceipt", [refundTx]);
      if (rc && rc.blockNumber) blk = await rpc("eth_getBlockByNumber", [rc.blockNumber, false]).catch(() => null);
    } catch (e) {
      return J({ ok: false, error: "读链核验批量退币交易失败，请 3 秒后重试（不会重复发币）" }, 502);
    }
    if (!rc || rc.status !== "0x1") return J({ ok: false, error: "链上未确认该笔批量退币交易成功" }, 400);
    const refundBlockAtMs = (blk && blk.timestamp) ? parseInt(blk.timestamp, 16) * 1000 : 0;

    const alreadySettled = [];
    const alreadySettledOther = [];
    const toSettle = [];
    let commonTok = "", commonSym = "", commonDec = 18;

    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      const en = entries.find((x) => x && x.id === id);
      if (!en) return J({ ok: false, error: "找不到份额 " + id }, 404);
      if (en.disputeHold) {
        return J({ ok: false, code: "DISPUTE_HOLD", error: "⏸ 争议暂缓拦截：份额 " + id + " 已挂起先不退，禁止批量核销！" }, 409);
      }
      const doneRec = rfLedger.byEntry && rfLedger.byEntry[id];
      if (en.status === "refunded" || doneRec) {
        const doneTx = low((doneRec && doneRec.refundTx) || en.returnTx || "");
        if (doneTx === refundTx) { alreadySettled.push(id); continue; }
        alreadySettledOther.push({ id, doneTx });
        continue;
      }
      if (en.status !== "queued" && en.status !== "refund_requested") {
        return J({ ok: false, error: "份额 " + id + " 状态不可退（" + en.status + "）" }, 400);
      }
      const ta = low(en.tokenAddr);
      if (!commonTok) { commonTok = ta; commonSym = en.tokenSym; commonDec = Number(en.tokenDec) || 18; }
      else if (ta !== commonTok) return J({ ok: false, error: "同一批次必须为相同币种" }, 400);

      const bl = getRefundBlockInfo(en.user, blMap);
      let targetTo = low(en.user), isRedir = false, redirTk = "";
      if (bl) {
        const hasSafe = Boolean(bl.kind === "stolen" && isAddr(bl.safeRefundTo) && low(bl.safeRefundTo) !== low(en.user) && !getRefundBlockInfo(bl.safeRefundTo, blMap));
        if (!hasSafe) {
          return J({ ok: false, code: "BLACKLISTED_ADDR", error: "🚨 安全拦截：份额 " + id + " 在防盗黑名单中且无核实安全新地址，严禁核销！" }, 403);
        }
        targetTo = low(bl.safeRefundTo);
        isRedir = true;
        redirTk = String(bl.safeRefundTicket || bl.ticketId || "");
      }
      toSettle.push({ en, targetTo, isRedir, redirTk });
    }

    if (!toSettle.length) {
      // 幂等自愈：若权威防重账本此前已提交同一笔 refundTx，但派生状态（K_ENTRIES / lpmatch:rftx / batchLocks）曾因部分写入超时未落齐，在此彻底补齐自愈
      let healed = false;
      const prevRecIds = (prevBatchRec && Array.isArray(prevBatchRec.entryIds)) ? prevBatchRec.entryIds : [];
      const needHealEntries = recBatch.fixed > 0;
      const needHealRftx = alreadySettled.length > 0 && (!prevBatchRec || alreadySettled.some((id) => !prevRecIds.includes(id)));
      const needHealLocks = alreadySettled.some((id) => Boolean(batchLocks[id]));
      if (alreadySettled.length > 0 && (needHealEntries || needHealRftx || needHealLocks)) {
        const healFails = [];
        const healOps = [];
        if (needHealEntries) {
          const chainHeal = isAddr(cfg.vault) ? await readVaultChainCached(kv, cfg.vault).catch(() => null) : null;
          const rebHeal = rebalanceQueuedAil(batches, entries, chainHeal, cfg);
          healOps.push(kv.put(K_ENTRIES, JSON.stringify(trimEntries(rebHeal.entries))).catch((e) => { healFails.push("entries:" + ((e && e.message) || e)); }));
        }
        if (needHealRftx) {
          // 从权威账本完整重算该笔 refundTx 覆盖的全部份额与每个收款地址已核销额
          const allRecsForTx = Object.values((rfLedger && rfLedger.byEntry) || {}).filter((rec) => rec && low(rec.refundTx) === refundTx);
          const rebuiltIds = [...new Set([...prevRecIds, ...alreadySettled, ...allRecsForTx.map((r) => r.entryId).filter(Boolean)])];
          const rebuiltUsedByTo = {};
          let hTok = (prevBatchRec && prevBatchRec.tokenAddr) || "";
          let hSym = (prevBatchRec && prevBatchRec.tokenSym) || "";
          for (const rec of allRecsForTx) {
            const toA = low(rec.refundedTo || rec.user);
            if (!toA) continue;
            rebuiltUsedByTo[toA] = (toBi(rebuiltUsedByTo[toA] || "0") + toBi(rec.refundedWei || "0")).toString();
            if (!hTok && rec.tokenAddr) hTok = low(rec.tokenAddr);
            if (!hSym && rec.tokenSym) hSym = rec.tokenSym;
          }
          const healedBatchRec = {
            batch: true,
            refundTx,
            tokenAddr: hTok,
            tokenSym: hSym,
            entryIds: rebuiltIds,
            usedByTo: rebuiltUsedByTo,
            updatedAt: Date.now()
          };
          healOps.push(kv.put("lpmatch:rftx:" + refundTx, JSON.stringify(healedBatchRec)).catch((e) => { healFails.push("rftx:" + ((e && e.message) || e)); }));
        }
        await Promise.all(healOps);
        if (healFails.length) {
          return J({
            ok: false,
            partialSync: true,
            ledgerCommitted: true,
            refundTx,
            error: "⚠️ 永久防重账本已落盘（绝不会重复发币），但状态自愈仍部分超时（" + healFails.join("; ") + "）。请直接再点一次「一键核销」，切勿重发！"
          }, 503);
        }
        if (needHealLocks) {
          for (const id of alreadySettled) delete batchLocks[id];
          await kv.put(K_RF_BATCH_LOCKS, JSON.stringify(batchLocks)).catch(() => {});
        }
        healed = true;
      }
      if (alreadySettledOther.length) {
        return J({
          ok: true,
          healed,
          settledCount: 0,
          alreadySettledCount: alreadySettled.length + alreadySettledOther.length,
          alreadySettledOther: alreadySettledOther.length,
          refundTx,
          settledIds: []
        });
      }
      return J({ ok: true, healed, settledCount: 0, alreadySettledCount: alreadySettled.length, refundTx, settledIds: [] });
    }

    // 批量 RPC 一次性读取全部原始入场交易回执（核验每笔链上实收上限，防超退）
    const uniqDepTxs = [...new Set(toSettle.map((x) => low(x.en.depositTx)).filter(isTx))];
    let depReceipts = [];
    try {
      depReceipts = uniqDepTxs.length ? await rpcBatch(uniqDepTxs.map((tx) => ({ method: "eth_getTransactionReceipt", params: [tx] }))) : [];
    } catch (e) {
      return J({ ok: false, error: "读链核验原始入场回执失败，请稍后重试（不会重复发币）" }, 502);
    }
    const depRcMap = {};
    for (let i = 0; i < uniqDepTxs.length; i++) depRcMap[uniqDepTxs[i]] = depReceipts[i];

    // 逐笔校验可退上限与时间序 + 按实际收款地址汇总所需转账总额（同入场交易拆分多片段也累计不超上限）
    const needByTo = {};
    const pendingByDepTx = {};
    const settledCaps = [];
    for (const item of toSettle) {
      const en = item.en;
      const reqWei = toBi(en.amtWei);
      const txL = low(en.depositTx);
      let onChainDepositWei = reqWei;
      if (isTx(txL)) {
        const drc = depRcMap[txL];
        if (!drc || drc.status !== "0x1") return J({ ok: false, error: "份额 " + en.id + " 的原始入场交易在链上未成功" }, 400);
        onChainDepositWei = sumTransfer(drc, en.tokenAddr, en.user, cfg.vault);
        if (onChainDepositWei <= 0n) return J({ ok: false, error: "份额 " + en.id + " 在链上未核验到转入专户实收" }, 400);
      }
      const uSame = sameTxUsageOf(en, entries, rfLedger);
      const cap = computeRefundCap({
        onChainDepositWei,
        activeOrExitedSameTxWei: uSame.activeOrExitedSameTxWei,
        kvRefundedSameTxWei: uSame.kvRefundedSameTxWei,
        unrecordedOutWei: 0n
      });
      const cumDep = isTx(txL) ? ((pendingByDepTx[txL] || 0n) + reqWei) : reqWei;
      if (cumDep > cap.maxRefundableWei) {
        return J({ ok: false, error: "份额 " + en.id + " 同入场交易累计退回超出链上实收可退上限！" }, 400);
      }
      if (isTx(txL)) pendingByDepTx[txL] = cumDep;
      const val = validateRefundSettlement({
        reqWei,
        backWei: reqWei,
        maxRefundableWei: cap.maxRefundableWei,
        depositAtMs: Number(en.depositAt) || 0,
        refundBlockAtMs
      });
      if (!val.ok) return J({ ok: false, error: "份额 " + en.id + " 核验失败：" + val.error }, 400);
      settledCaps.push({ item, reqWei, cap });
      needByTo[item.targetTo] = (needByTo[item.targetTo] || 0n) + reqWei;
    }

    // 严格核对批量退币交易回执中「专户 → 每个核定收款地址」的真实 Transfer 日志累计金额
    const prevUsedByTo = (prevBatchRec && prevBatchRec.usedByTo) ? { ...prevBatchRec.usedByTo } : {};
    for (const [toAddr, needWei] of Object.entries(needByTo)) {
      const sentWei = sumTransfer(rc, commonTok, cfg.vault, toAddr);
      const alreadyUsed = toBi(prevUsedByTo[toAddr] || "0");
      if (sentWei < alreadyUsed + needWei) {
        return J({
          ok: false,
          error: "链上回执金额不足：专户向 " + toAddr + " 实转 " + toDec(sentWei, commonDec) + " " + commonSym +
            "，低于本次需核销额（含已用 " + toDec(alreadyUsed + needWei, commonDec) + " " + commonSym + "）"
        }, 400);
      }
      prevUsedByTo[toAddr] = (alreadyUsed + needWei).toString();
    }

    // 全部核验通过：一次性原子落库（仅 4 次 KV put，彻底杜绝 25 笔批次超 Cloudflare 子请求上限）
    const nowMs = Date.now();
    const settledIds = [];
    const inboxJobs = [];
    const prevIds = (prevBatchRec && Array.isArray(prevBatchRec.entryIds)) ? prevBatchRec.entryIds.slice() : [];
    if (!Array.isArray(rfLedger.recent)) rfLedger.recent = [];

    for (const sc of settledCaps) {
      const { item, reqWei, cap } = sc;
      const en = item.en;
      const dec = Number(en.tokenDec) || 18;
      const returnAmt = dec === 9 ? Math.floor(toDec(reqWei, 9) * 100) / 100 : r6(toDec(reqWei, dec));
      en.status = "refunded";
      en.returnTx = refundTx;
      en.returnAmt = returnAmt;
      en.refundedAt = nowMs;
      if (item.isRedir) {
        en.refundedTo = item.targetTo;
        en.redirectTicket = item.redirTk;
      }

      const txL = low(en.depositTx);
      const doneEnRec = {
        entryId: en.id,
        depositTx: txL,
        refundTx,
        user: low(en.user),
        refundedTo: item.targetTo,
        isRedirected: item.isRedir,
        redirectTicket: item.redirTk,
        tokenAddr: low(en.tokenAddr),
        tokenSym: en.tokenSym,
        tokenDec: dec,
        refundedWei: reqWei.toString(),
        returnAmt,
        refundedAmt: returnAmt,
        at: nowMs,
        refundedAt: nowMs,
        refundBlockAtMs,
        by: auth.by,
        batchRefund: true
      };
      rfLedger.byEntry[en.id] = doneEnRec;
      rfLedger.recent.unshift(doneEnRec);
      delete batchLocks[en.id];

      if (isTx(txL)) {
        const prevTxRec = (rfLedger.byTx && rfLedger.byTx[txL]) || {
          depositTx: txL,
          user: low(en.user),
          tokenAddr: low(en.tokenAddr),
          tokenSym: en.tokenSym,
          tokenDec: dec,
          onChainDepositWei: cap.onChainDepositWei.toString(),
          totalRefundedWei: "0",
          refundTxs: []
        };
        const nextSum = toBi(prevTxRec.totalRefundedWei) + reqWei;
        const txsArr = Array.isArray(prevTxRec.refundTxs) ? prevTxRec.refundTxs.slice(0, 20) : [];
        txsArr.unshift({ tx: refundTx, entryId: en.id, wei: reqWei.toString(), amt: returnAmt, at: nowMs });
        const doneTxRec = {
          ...prevTxRec,
          onChainDepositWei: cap.onChainDepositWei.toString(),
          totalRefundedWei: nextSum.toString(),
          refundTxs: txsArr,
          updatedAt: nowMs
        };
        rfLedger.byTx[txL] = doneTxRec;
      }

      settledIds.push(en.id);
      if (!prevIds.includes(en.id)) prevIds.push(en.id);
      const msgRf = item.isRedir
        ? ("↩️ 你的被盗钱包 LP 拼车份额 " + en.id + " 已按工单 #" + (item.redirTk || "核实") + " 核验安全退回 " + returnAmt + " " + en.tokenSym + " 至核实新钱包 " + item.targetTo + "。")
        : ("↩️ 你的撮合 LP 拼车份额 " + en.id + " 已原路退回 " + returnAmt + " " + en.tokenSym + " 至钱包。");
      inboxJobs.push({ to: item.targetTo, msg: msgRf });
    }

    if (rfLedger.recent.length > 1000) rfLedger.recent = rfLedger.recent.slice(0, 1000);
    const nextBatchRec = {
      batch: true,
      refundTx,
      tokenAddr: commonTok,
      tokenSym: commonSym,
      entryIds: prevIds,
      usedByTo: prevUsedByTo,
      updatedAt: nowMs
    };

    const chain = isAddr(cfg.vault) ? await readVaultChainCached(kv, cfg.vault).catch(() => null) : null;
    const reb = rebalanceQueuedAil(batches, entries, chain, cfg);

    // 严格三阶段顺序落库（杜绝 Promise.all 部分成功导致「已收币但仍待退款 / rftx 先写导致重试失败 / 提前解锁」）：
    // 1) 唯一权威提交点：永久防重账本最先落盘。一旦落盘，GET 读路径立刻按账本对账展示「已退回」，且锁死绝不重发；若此步失败，零脏写且互斥锁仍在，重试即可。
    await kv.put(K_RF_LEDGER, JSON.stringify(rfLedger));

    // 2) 同步写入派生视图（份额表 K_ENTRIES + 交易防重记录 lpmatch:rftx:）；任一失败绝不释放互斥锁，返回 503 让前端保留原 tx 草稿并一键重试自愈
    const syncFails = [];
    await Promise.all([
      kv.put(K_ENTRIES, JSON.stringify(trimEntries(reb.entries))).catch((e) => { syncFails.push("entries:" + ((e && e.message) || e)); }),
      kv.put("lpmatch:rftx:" + refundTx, JSON.stringify(nextBatchRec)).catch((e) => { syncFails.push("rftx:" + ((e && e.message) || e)); })
    ]);
    if (syncFails.length) {
      return J({
        ok: false,
        partialSync: true,
        ledgerCommitted: true,
        refundTx,
        settledIds,
        error: "⚠️ 永久防重账本已落盘（绝不会重复发币），但份额状态同步部分超时（" + syncFails.join("; ") + "）。请直接用同一交易哈希再点一次「一键核销」完成状态自愈，切勿重发！"
      }, 503);
    }

    // 3) 账本 + 份额表 + rftx 全部确认落盘后，最后清理互斥锁（即使此步失败也会 TTL 自动过期且已被账本永久封死）
    await kv.put(K_RF_BATCH_LOCKS, JSON.stringify(batchLocks)).catch(() => {});

    // 仅小批量（≤6 笔）同步推送站内信，大批量跳过以严守 Worker 子请求上限（用户可在「我的份额」直接看到已退回+交易链接）
    if (inboxJobs.length <= 6) {
      await Promise.allSettled(inboxJobs.map((j) => pushInbox(kv, j.to, "sys", j.msg, "#/lpmatch")));
    }
    return J({
      ok: true,
      settledCount: settledIds.length,
      alreadySettledCount: alreadySettled.length + alreadySettledOther.length,
      refundTx,
      settledIds
    });
  }

  // 4.17 争议订单分类挂起 / 核实解除暂缓（挂起后自动移出可退/批量退款列表，后台与链上双层锁死防误退）
  if (act === "set_refund_hold") {
    const entryId = String(b.entryId || "").trim();
    const hold = Boolean(b.hold);
    if (!entryId) return J({ ok: false, error: "缺少份额编号" }, 400);
    const HOLD_CATS = {
      stolen_dispute: "🔴 被盗归属争议",
      eip7702_review: "🟠 EIP-7702 合约核实",
      ticket_dispute: "🟡 工单金额疑问",
      other_hold:     "⏸ 人工争议暂缓"
    };
    const cat = HOLD_CATS[b.category] ? b.category : "other_hold";
    const label = HOLD_CATS[cat];
    const reason = String(b.reason || "").trim().slice(0, 260);
    const ticketId = String(b.ticketId || "").trim().replace(/^#/, "").slice(0, 40);

    let [batches, entries, rfLedger] = await Promise.all([
      kv.get(K_BATCHES, "json").then((x) => x || []),
      kv.get(K_ENTRIES, "json").then((x) => x || []),
      loadRfLedger(kv)
    ]);
    try {
      const mg = await mergePendingEntries(kv, batches, entries, null, cfg);
      entries = mg.entries;
    } catch (e) {}
    entries = reconcileEntriesWithRefundLedger(entries, rfLedger).entries;

    const en = entries.find((x) => x && x.id === entryId);
    if (!en) return J({ ok: false, error: "找不到这笔份额" }, 404);
    if (en.status === "refunded") return J({ ok: false, error: "该份额已完成退款，无法挂起" }, 400);

    if (hold) {
      en.disputeHold = {
        category: cat,
        label,
        reason: reason || "站长标记为争议订单，先暂缓不退，核实后再处理",
        ticketId,
        at: Date.now(),
        by: auth.by
      };
      await Promise.all([
        kv.put(K_ENTRIES, JSON.stringify(trimEntries(entries))),
        kv.delete(K_RF_LOCK_EN + en.id).catch(() => {})
      ]);
    } else {
      delete en.disputeHold;
      await kv.put(K_ENTRIES, JSON.stringify(trimEntries(entries)));
    }
    return J({ ok: true, entry: en, hold });
  }

  return J({ ok: false, error: "未知操作" }, 400);
}

async function handleSyncUser(env, kv, cfg, b) {
  const a = low(b.a);
  if (!isAddr(a)) return J({ ok: false, error: "请先连接你的钱包" }, 400);
  if (!isAddr(cfg.vault)) return J({ ok: false, error: "专户地址尚未绑定" }, 503);

  const btnKey = "lpmatch:usync_btn:" + a;
  const prev = Number(await kv.get(btnKey)) || 0;
  if (Date.now() - prev < 10000) {
    const entriesNow = (await kv.get(K_ENTRIES, "json")) || [];
    return J({
      ok: true,
      imported: 0,
      throttled: true,
      totalMyEntries: entriesNow.filter((e) => low(e && e.user) === a).length
    });
  }

  let [batches, entries] = await Promise.all([
    kv.get(K_BATCHES, "json").then((x) => x || []),
    kv.get(K_ENTRIES, "json").then((x) => x || [])
  ]);
  const chain = await readVaultChain(cfg.vault).catch(() => null);
  try {
    const mg = await mergePendingEntries(kv, batches, entries, chain, cfg);
    entries = mg.entries;
  } catch (e) {}

  let sy;
  try {
    sy = await discoverAndImportTransfers(env, kv, cfg, batches, entries, chain, { userAddr: a, maxImport: 10, maxPages: 3 });
  } catch (e) {
    return J({ ok: false, error: "链上扫描暂时繁忙，请 5 秒后再点一次重试" }, 502);
  }
  const nowStr = String(Date.now());
  await Promise.all([
    kv.put(btnKey, nowStr, { expirationTtl: 60 }),
    kv.put("lpmatch:usync:" + a, nowStr, { expirationTtl: 60 })
  ]);
  return J({
    ok: true,
    imported: sy.imported,
    entries: sy.importedEntries,
    totalMyEntries: sy.entries.filter((e) => low(e && e.user) === a).length
  });
}

export async function onRequestPost({ request, env }) {
  try {
    const kv = env.TEAM_KV;
    if (!kv) return J({ ok: false, error: "当前预览环境未绑定 KV 存储" }, 503);
    let b;
    try { b = await request.json(); } catch (e) { return J({ ok: false, error: "请求格式不对" }, 400); }
    if (!b || !b.action) return J({ ok: false, error: "缺少 action" }, 400);

    const cfg = await loadCfg(kv);
    if (b.action === "join") return await handleJoin(env, kv, cfg, b);
    if (b.action === "sync_user") return await handleSyncUser(env, kv, cfg, b);
    if (b.action === "request_claim") return await handleRequestClaim(env, kv, b);
    if (b.action === "reinvest_claim") return await handleReinvestClaim(env, kv, cfg, b);
    if (b.action === "request_exit") return await handleExitToggle(env, kv, b, false);
    if (b.action === "cancel_exit") return await handleExitToggle(env, kv, b, true);
    if (b.action === "request_refund") return await handleRefundToggle(env, kv, cfg, b, false);
    if (b.action === "cancel_refund") return await handleRefundToggle(env, kv, cfg, b, true);
    return await handleAdmin(env, kv, cfg, b, request.headers.get("x-key") || "");
  } catch (err) {
    return J({ ok: false, error: "服务端异常（交易若已上链请勿重发，请点一键核销）：" + ((err && err.message) || String(err)) }, 500);
  }
}
