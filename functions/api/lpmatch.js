// 🤝 撮合 LP v2 接口（三币分期拼车 · 满额统一发车 · 满 30 天默认自动续期 · 每 3 天统一结算与部分撤出）
// 纯普通 EOA 专户模式（零自定义托管合约），全链路链上 Transfer 回执核验 + 防重放。

import { rpcFetch } from "../../lib/rpcfetch.js";
import { RPCS } from "../../lib/teamlib.js";
import { recoverAddress } from "../../lib/evmsig.js";
import { pushInbox, pushMany } from "../../lib/inbox.js";
import { alertOwner } from "../../lib/alert.js";
import { FLAGGED, STOLEN_VICTIMS, MALICIOUS_7702, SAFE_7702, getRefundBlockInfo, listStaticBlacklist } from "../../lib/flagged.js";
import {
  LPMATCH,
  BATCH_TRANSFER,
  BATCH_TRANSFER_V2,
  payoutOrderId,
  refundOrderId,
  splitBatchSettlement,
  splitMultiSliceSettlement,
  computeResyncSettlementPlan,
  planBatchExit,
  lpNear,
  LP_DUST,
  distributeBatchExit,
  allocateLaunchFifo,
  trustedTokenMetaForPayout,
  payoutReqWei,
  computeVaultFreeTokenWeiStrict,
  computeVaultFreeTokenWei,
  computeVaultFreeAilWei,
  buildDisputedEntryMatcher,
  rebalanceQueuedAil,
  buildQueueInfo,
  reconcileEntriesWithRefundLedger,
  computeRefundCap,
  validateRefundSettlement,
  classifyUserVaultTransfers,
  decimalToWei,
  formatWeiExact,
  validateStrictPositiveWei,
  toMicro,
  microToNum,
  planRewardEntryCredits,
  reconcileWithPayLedger,
  validatePayoutSettlement,
  claimText,
  reinvestText,
  autoReinvestText,
  exitText,
  cancelExitText,
  refundReqText,
  cancelRefundText,
  waiver7702Text,
  adminParamsCanonical,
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
const K_RF_STATE   = "lpmatch:rf_st:";         // 逐笔退款权威独立状态机键（acquired -> broadcasting[无TTL] -> broadcasted[无TTL] -> refunded[永久不可变]）
const K_RF_TX_USE  = "lpmatch:rf_tx_use:";     // 逐笔退款链上交易消费权威键（与 K_PAY_TX_USE 对称：先占位再写逐笔终态，杜绝非 V2 跨单与跨账本重放）
const K_RF_BROADCASTS = "lpmatch:rf_broadcasts"; // 活跃已广播未核销退款批次索引（单笔与批量统一）
const K_VFILL_OP   = "lpmatch:vfill_op:";      // 专户余额计入操作级幂等键（opId 防重放/重试双计入）
const K_PAY_LEDGER = "lpmatch:pay_ledger";
const K_PAY_STATE  = "lpmatch:pay_st:";      // 逐笔打款权威独立状态机键（acquired -> broadcasting[无TTL] -> broadcasted[无TTL] -> paid[永久不可变]）
const K_PAY_NONCE  = "lpmatch:pay_nonce:";   // 逐笔打款 EVM Nonce 永久钉住键（广播前写入、不确定解锁后强制沿用同 nonce 重发，数学级杜绝链上双付）
const K_PAY_TX_USE = "lpmatch:pay_tx_use:";  // 逐笔链上交易消费权威键（单次写入先行占位，防跨单与跨账本重放）
const K_PAY_REQ    = "lpmatch:pay_req:";     // 独立待打款/复投同步请求持久化键（分页全量读取，防并发写 K_PAYOUTS 丢单或孤立权威键）
const K_USER_PAY_REQS = "lpmatch:u_preq:";   // 单用户精确待打款/复投请求索引键（精确 kv.get 绕开 KV list 60s 最终一致性延迟与跨用户写 K_PAYOUTS 丢单）
const K_USER_AUTO_REINV = "lpmatch:u_ar:";   // 单用户默认自动复投偏好键（缺失默认 enabled:true；含 monotonic ts 防旧签名重放）
const K_SIG_USED   = "lpmatch:sig_used:";    // 领取/复投签名一次性幂等消费键（防网络重试双执行，未同步完支持幂等续跑）
const K_PAY_BROADCASTS = "lpmatch:pay_broadcasts"; // 活跃已广播未核销批次索引（换设备/清缓存仍强制提示核销）
const K_UCLAIM_LOCK = "lpmatch:uclaim_lock:"; // 单用户领取/复投短互斥锁（防同用户并发双领）
const K_UCLAIM_COOLDOWN = "lpmatch:uclaim_cd:"; // 单用户提交后 65s 冷却防重键（独立于 K_UCLAIM_LOCK，不阻塞冲正检查，且允许同签名幂等续跑）
const K_LAUNCH_PLAN = "lpmatch:launch_plan:"; // 发车前不可变冻结配对快照计划键（防加池后余额归零覆盖专户份额或无回执降级）
const K_LAUNCH_OP   = "lpmatch:launch_op:";   // 发车分阶段提交可恢复记录键（按 stakeTx 唯一定位，幂等续跑绝不半截卡死）
const K_LAUNCH_ACTIVE_OP = "lpmatch:launch_active_op:"; // O(1) 在途发车互斥与未落盘索引键（提交完成后删除，避免全量扫历史 K_LAUNCH_OP）
const K_SETTLE_OP   = "lpmatch:settle_op:";   // 541 分账分阶段幂等提交键（按 unlockTx 唯一定位，单份 earnedBy[unlockTx] 绝不重复加息）
const K_CLAIM_LEDGER = "lpmatch:claim_ledger"; // 链上 RPC 实证的 Gauge 领息与涡轮 lockId 归因总账（防跨池混算与错窗分配）
const K_RESYNC_OP   = "lpmatch:resync_op:";   // 历史错账冲正分阶段幂等提交键（按 unlockTx 唯一定位，绝不重复调账）
const K_RESYNC_ACTIVE = "lpmatch:resync_active"; // 持久化未完成冲正索引键（阶段1前落盘，全部终态写完后才删，防阶段4半截提前解锁！）
const K_SETTLE_RESYNC_LOCK = "lpmatch:resync_lock"; // 错账冲正期间短期全局写锁（防并发领取/复投/打款竞态）
const K_ADM_SIG     = "lpmatch:admsig:";      // 管理员钱包签名一次性消费防重放键（绑定全业务参数摘要）
const K_EXIT_PLAN   = "lpmatch:exit_plan:";   // 拆池前不可变冻结退出计划键（绑定 baseActiveLp/exitLp/份额集合，防核销漂移或静默截断）
const K_EXIT_OP     = "lpmatch:exit_op:";     // 拆池退出持久化操作键（含 stage2Done/stage3Done/baseActiveLp，支持同 removeTx 安全续跑且绝不覆盖新退出申请）
const K_EXIT_ACTIVE_OP = "lpmatch:exit_active_op:"; // 期次在途拆池操作互斥键（未完成 committed 前禁止同一期次新建退出计划）
const K_BLACKLIST   = "lpmatch:blacklist";
const K_7702_BAD    = "lpmatch:bad7702:";       // 逐委托独立动态黑名单键（仅 mode=bad 写入、仅显式 mode=clear 删除；mode=safe 永不碰触，数学上杜绝同委托并发 safe 覆盖 bad！）
const K_7702_SAFE   = "lpmatch:safe7702:";      // 逐委托独立动态白名单键（含 64 位字节码 SHA-256 钉死；读取优先级恒低于 MALICIOUS_7702 与 K_7702_BAD）
const K_7702_WAIVER = "lpmatch:waiver7702:";    // 客户 0-Gas EIP-7702 自担风险确认记录（仅展示与审计存证，绝不自动绕过后端风控拦截）

function randId(prefix) {
  const u = (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function")
    ? crypto.randomUUID().replace(/-/g, "").slice(0, 10).toUpperCase()
    : (Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 10).toUpperCase());
  return String(prefix || "ID") + "-" + Date.now().toString(36).toUpperCase() + "-" + u;
}
const BLOCKSCOUT_API = "https://browser.anubispace.org/api/v2";
const PEND_CLEANUP_AGE_MS = 90000;

const SEL = {
  bal: "0x70a08231",
  reserves: "0x0902f1ac",
  lpOf: "0x963fdeb3",
  pending: "0xb3204c26",
  turbClaimed: "0x9886c2a5",
  turbLocksOf: "0xc3f9ab58",
  turbLockOf: "0x632a4861",
  nameOf: "0xf5c57382",
  resolve: "0x461a4478",
  addLp: "0xe8e33700",
  remLp: "0x44483d53",
  deposit: "0x47e7ef24",
  exit: "0xef693bed"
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
// Cloudflare 代理层会将 Pages Function 返回的 HTTP 502 替换成 6402B 英文 HTML 报错页，导致前端丢失中文 JSON 提示；
// 统一映射为 HTTP 503，完整透传中文 JSON 错误信息并保持「上游/读链暂时繁忙、请重试」语义（不影响业务拦截状态码与锁）。
const J = (o, s) => new Response(JSON.stringify(o), {
  status: s === 502 ? 503 : (s || 200),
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

// KV 同一个键一秒只许写一次，太快会回 429。退款核销先写「占位」再写「完成」，退 1 单时两次挨得太近，就会报「部分超时」要人再点一次：
// 等一秒把同样的内容再写一遍，还不行才算失败
async function kvPutAgain(kv, key, val) {
  try { await kv.put(key, val); } catch (e) { await new Promise((r) => setTimeout(r, 1100)); await kv.put(key, val); }
}

// 锁单刚写完就登记发送（V2 长期授权后中间不再隔着一次钱包授权），同一张单的状态会在一秒内写第二遍：
// 被限速就等一秒，看清这张单还是自己的锁才再写；被别的窗口换了锁就照旧报错停下，绝不盖掉别人的
async function putOwnedState(kv, key, rec) {
  try { await kv.put(key, JSON.stringify(rec)); } catch (e) {
    await new Promise((r) => setTimeout(r, 1100));
    const cur = await kvGetJsonStrict(kv, key, "锁单状态");
    const step = ["acquired", "broadcasting", "broadcasted"];
    if (!cur.ok || !cur.data || !rec.lockToken || cur.data.lockToken !== rec.lockToken || step.indexOf(cur.data.state) < 0 || step.indexOf(cur.data.state) > step.indexOf(rec.state)) throw e;
    await kv.put(key, JSON.stringify(rec));
  }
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

// 管理员退款/打款核验专用极速批量 RPC：默认优先走官方节点（rpc / rpc4 / rpc2 / rpc3），本站自建节点 NODE_RPC 排末尾作备用兜底；严格校验全量 id 无错无缺并可选校验最新块 60s 新鲜度（fail-closed）
async function rpcBatchFast(calls, opts) {
  if (!Array.isArray(calls) || !calls.length) return [];
  const requireFreshHead = Boolean(opts && opts.requireFreshHead);
  const fullCalls = requireFreshHead
    ? calls.concat([{ method: "eth_getBlockByNumber", params: ["latest", false] }])
    : calls;
  const payload = fullCalls.map((c, i) => ({ jsonrpc: "2.0", id: i, method: c.method, params: c.params || [] }));
  const nodes = logRpcOrder();
  let lastErr = "RPC_FAST_FAIL";
  for (let k = 0; k < nodes.length; k++) {
    try {
      const r = await rpcFetch(nodes[k], {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload)
      });
      if (!r.ok) { lastErr = "RPC_HTTP_" + r.status; continue; }
      const arr = await r.json();
      if (!Array.isArray(arr) || arr.length !== fullCalls.length) { lastErr = "RPC_BAD_BATCH_LEN"; continue; }
      const out = new Array(fullCalls.length);
      const seen = new Set();
      let bad = false;
      for (const it of arr) {
        const idNum = (it && typeof it.id === "number")
          ? it.id
          : ((it && typeof it.id === "string" && /^\d+$/.test(it.id)) ? Number(it.id) : -1);
        if (!it || !Number.isInteger(idNum) || idNum < 0 || idNum >= fullCalls.length || seen.has(idNum) || it.error) {
          bad = true;
          lastErr = (it && it.error && typeof it.error.code === "number") ? ("RPC_ERR_" + it.error.code) : "RPC_ITEM_ERR";
          break;
        }
        seen.add(idNum);
        out[idNum] = it.result;
      }
      if (bad || seen.size !== fullCalls.length) continue;
      if (requireFreshHead) {
        const headBlk = out[calls.length];
        const headNum = headBlk && parseStrictHexInt(headBlk.number);
        const headTsSec = headBlk && parseStrictHexInt(headBlk.timestamp);
        const headHash = low(headBlk && headBlk.hash);
        const nowSec = Math.floor(Date.now() / 1000);
        if (headNum === null || headNum <= 0 || headTsSec === null || headTsSec <= 0 || !isTx(headHash)) {
          lastErr = "RPC_BAD_HEAD";
          continue;
        }
        if (Math.abs(nowSec - headTsSec) > 60) {
          lastErr = "RPC_STALE_HEAD";
          continue;
        }
        return out.slice(0, calls.length);
      }
      return out;
    } catch (e) {
      const em = String((e && e.name) || (e && e.message) || "");
      lastErr = /abort|timeout/i.test(em) ? "RPC_TIMEOUT" : "RPC_NET_ERR";
    }
  }
  throw new Error(lastErr);
}

function trimEntries(list, pendingExitEntryIds) {
  const arr = Array.isArray(list) ? list : [];
  const pendEx = pendingExitEntryIds instanceof Set ? pendingExitEntryIds : null;
  const live = [];
  const done = [];
  for (const e of arr) {
    if (!e) continue;
    const earnedM = toMicro(e.earnedAil || 0);
    const paidM = toMicro(e.paidAil || 0);
    const hasUnpaid = earnedM === null || paidM === null || earnedM > paidM;
    const hasPendingExit = Boolean(pendEx && e.id && pendEx.has(String(e.id)));
    // Astra R7 B9 + Fable R7 W4：已退出份额必须确认全额本金已结清（fullPrincipalSettled 或非仅 partial_release 的主 returnTx，含 vault-retained）且无待付退出单方可裁剪！
    let principalSettled = false;
    if (e.status === "refunded") {
      principalSettled = Boolean(e.returnTx);
    } else if (e.status === "exited") {
      if (e.fullPrincipalSettled === true) {
        principalSettled = true;
      } else if (Boolean(e.returnTx)) {
        const retVals = (e.returnTxs && typeof e.returnTxs === "object") ? Object.values(e.returnTxs) : [];
        const onlyPartial = retVals.length > 0 && retVals.every((rv) => rv && (rv.subKind === "partial_release" || rv.kind === "partial_release"));
        principalSettled = !onlyPartial;
      }
    }
    // 刚退出的先留 60 天：退出前领的收益还在涡轮里排队，裁掉了那几天的分红就分不到他
    const justExited = e.status === "exited" && Date.now() - Number(e.exitedAt || 0) < 60 * 864e5;
    if ((e.status === "exited" || e.status === "refunded") && principalSettled && !hasUnpaid && !hasPendingExit && !justExited) done.push(e);
    else live.push(e);
  }
  return live.concat(done.slice(0, 600));
}

function isBatchLaunchPlanActive(bt, nowMs) {
  const t = Number(nowMs) || Date.now();
  return Boolean(bt && bt.status === "open" && bt.launchPlanId && (bt.launchPlanStatus === "executing" || Number(bt.planExpiresAt || 0) > t));
}

function trimBatches(batches, entries, payouts) {
  const arr = Array.isArray(batches) ? batches : [];
  const refIds = new Set();
  for (const e of (entries || [])) {
    if (e && e.batchId) refIds.add(String(e.batchId));
  }
  for (const p of (payouts || [])) {
    if (p && p.status === "requested" && p.batchId) refIds.add(String(p.batchId));
  }
  const keep = [];
  const archived = [];
  for (const bt of arr) {
    if (!bt) continue;
    const live = bt.status === "open" || bt.status === "active" || isBatchLaunchPlanActive(bt) || refIds.has(String(bt.id));
    if (live) keep.push(bt);
    else archived.push(bt);
  }
  return keep.concat(archived.slice(0, 200));
}

// Astra R9 B1：在任何 Map/Set 去重之前先严格校验同 payoutId 的 (to, kind, tokenAddr, amtWei, status) 一致性，任意冲突一律熔断 DUPLICATE_PAYOUT_CONFLICT（与数组顺序无关）！
function mergePayoutListsConflictSafe(baseList, extraList, opts) {
  const allowPaidSupersede = Boolean(opts && opts.allowBasePaidSupersedeExtraRequested);
  const sigOf = (p) => {
    const id = String((p && p.id) || "").trim();
    const to = low((p && p.to) || "");
    const kind = String((p && p.kind) || "");
    const status = String((p && p.status) || "");
    const meta = trustedTokenMetaForPayout(p);
    let reqW = meta ? payoutReqWei(p, meta) : 0n;
    if (reqW <= 0n && status === "paid" && p && p.paidWei !== undefined && p.paidWei !== null && /^[0-9]+$/.test(String(p.paidWei).trim())) {
      reqW = BigInt(String(p.paidWei).trim());
    }
    return {
      id,
      to,
      kind,
      status,
      tokenAddr: meta ? low(meta.addr) : low((p && p.tokenAddr) || ""),
      amtWei: reqW,
      validRequested: status !== "requested" || Boolean(meta && reqW > 0n)
    };
  };
  const byId = new Map();
  const extraNoId = [];
  for (const p of (Array.isArray(baseList) ? baseList : [])) {
    if (!p || typeof p !== "object") continue;
    if (!p.id) { extraNoId.push(p); continue; }
    const s = sigOf(p);
    const prev = byId.get(s.id);
    if (prev) {
      if (prev.sig.to !== s.to || prev.sig.kind !== s.kind || prev.sig.status !== s.status || prev.sig.tokenAddr !== s.tokenAddr || prev.sig.amtWei !== s.amtWei || !prev.sig.validRequested || !s.validRequested) {
        return {
          ok: false,
          status: 500,
          code: "DUPLICATE_PAYOUT_CONFLICT",
          payoutId: s.id,
          error: "🚨 检测到重复打款单号 " + s.id + " 且关键字段/金额冲突（与记录顺序无关），已熔断禁止计算专户可用余额！"
        };
      }
      continue;
    }
    byId.set(s.id, { p, sig: s });
  }
  for (const p of (Array.isArray(extraList) ? extraList : [])) {
    if (!p || typeof p !== "object" || !p.id) continue;
    const s = sigOf(p);
    const prev = byId.get(s.id);
    if (prev) {
      const coreSame = prev.sig.to === s.to && prev.sig.kind === s.kind && prev.sig.tokenAddr === s.tokenAddr && prev.sig.amtWei === s.amtWei && prev.sig.validRequested && s.validRequested;
      const statusOk = prev.sig.status === s.status || (allowPaidSupersede && prev.sig.status === "paid" && (s.status === "requested" || s.status === "prepared"));
      if (!coreSame || !statusOk) {
        return {
          ok: false,
          status: 500,
          code: "DUPLICATE_PAYOUT_CONFLICT",
          payoutId: s.id,
          error: "🚨 检测到跨源重复打款单号 " + s.id + " 且字段/金额/状态冲突，已熔断禁止计算专户可用余额！"
        };
      }
      continue;
    }
    byId.set(s.id, { p, sig: s });
  }
  return { ok: true, payouts: Array.from(byId.values()).map((x) => x.p).concat(extraNoId) };
}

// Round 11：严格校验十六进制 Nonce（杜绝 parseInt 对非法尾巴或前导空白宽松解析）
function parseHexNonceStrict(v) {
  if (typeof v !== "string") return null;
  const s = v.trim();
  if (!/^0x(0|[1-9a-fA-F][0-9a-fA-F]*)$/.test(s)) return null;
  const n = Number(BigInt(s));
  if (!Number.isSafeInteger(n) || n < 0) return null;
  return n;
}

// Fable R10 B2：检查是否存在尚未登记链上哈希的 executing 发车或拆池锁，供打款/退款 broadcasting 源头拦截防推进专户 Nonce！
async function findTxlessExecutingVaultOpStrict(kv) {
  if (!kv) return { ok: true, blocked: false };
  const [btRes, exKeysRes] = await Promise.all([
    kvGetArrayStrict(kv, K_BATCHES, "期次表"),
    listKvKeysPaged(kv, K_EXIT_ACTIVE_OP, 200)
  ]);
  if (!btRes.ok || !exKeysRes.ok) {
    return { ok: false, error: btRes.error || exKeysRes.error };
  }
  for (const bt of btRes.data) {
    if (bt && bt.status === "open" && bt.launchPlanStatus === "executing" && !isTx(bt.pendingAddLpTx) && !isTx(bt.pendingStakeTx)) {
      return {
        ok: true,
        blocked: true,
        kind: "launch",
        batchId: bt.id,
        planId: bt.launchPlanId || "",
        error: "🚨 期次 " + bt.id + " 正处于无交易哈希的发车执行锁（executing）期间，严禁并发发起打款/退款推进专户 Nonce！请先完成发车核销或执行链上实证解锁！"
      };
    }
  }
  if (exKeysRes.keys.length) {
    const ops = await Promise.all(exKeysRes.keys.map((k) => kvGetJsonStrict(kv, k.name, "在途拆池锁")));
    for (const r of ops) {
      if (!r.ok) return { ok: false, error: r.error };
      const aop = r.data;
      if (aop && aop.status === "executing" && !isTx(aop.exitTx) && !isTx(aop.removeTx)) {
        return {
          ok: true,
          blocked: true,
          kind: "exit",
          batchId: aop.batchId || "",
          planId: aop.planId || "",
          error: "🚨 期次 " + (aop.batchId || "?") + " 正处于无交易哈希的拆池执行锁（executing）期间，严禁并发发起打款/退款推进专户 Nonce！请先完成拆池核销或执行链上实证解锁！"
        };
      }
    }
  }
  return { ok: true, blocked: false };
}

// Fable R10 B2 + Astra R10 B6 + Round 12：支持零交易直验 + 带链上实证的越 Nonce / 首笔回滚交易解锁核验（覆盖 [nonceBefore, curLatest) 全部连续 nonce；精准按目标池限定且识别另一侧已核销的官方交易防误杀！）
async function verifyVaultNoPoolMutationProof(kv, cfg, pool, nonceBefore, curLatest, proofTxsInput, extraRevertedTxs, kind) {
  if (curLatest < nonceBefore) {
    return { ok: false, status: 409, code: "TX_MAY_HAVE_BROADCAST", error: "🚨 链上最新 Nonce（" + curLatest + "）小于进入执行前快照（" + nonceBefore + "），节点可能落后或重组，严禁解锁！" };
  }
  if (curLatest === nonceBefore) {
    return { ok: true, mode: "zero_tx", verifiedTxs: [] };
  }
  const gap = curLatest - nonceBefore;
  if (gap > 45) {
    return { ok: false, status: 409, code: "NONCE_GAP_TOO_LARGE", error: "🚨 专户 Nonce 已推进 " + gap + " 笔（超过实证上限 45 笔），严禁自动解锁，请人工逐笔核对链上流水！" };
  }
  const rawList = [];
  if (Array.isArray(proofTxsInput)) {
    for (const x of proofTxsInput) rawList.push(String(x || "").trim());
  } else if (typeof proofTxsInput === "string" && proofTxsInput.trim()) {
    for (const part of proofTxsInput.split(/[\s,;]+/)) if (part.trim()) rawList.push(part.trim());
  }
  for (const x of (extraRevertedTxs || [])) if (isTx(x)) rawList.push(low(x));
  const proofTxs = [...new Set(rawList.filter((x) => isTx(x)).map((x) => low(x)))];
  if (proofTxs.length !== gap) {
    return {
      ok: false,
      status: 409,
      code: "TX_MAY_HAVE_BROADCAST",
      nonceBefore,
      curLatest,
      neededNonces: gap,
      error: "🚨 专户 Nonce 已从 " + nonceBefore + " 推进至 " + curLatest + "（共 " + gap + " 笔交易）。请提供覆盖 nonce [" + nonceBefore + ".." + (curLatest - 1) + "] 全部 " + gap + " 笔交易的哈希（proofTxs）进行链上逐笔核验；若目标交易已发出请改走手工双哈希核销！"
    };
  }
  const calls = [];
  for (const h of proofTxs) {
    calls.push({ method: "eth_getTransactionByHash", params: [h] });
    calls.push({ method: "eth_getTransactionReceipt", params: [h] });
  }
  let res;
  try {
    res = await rpcBatch(calls);
  } catch (e) {
    return { ok: false, status: 502, code: "RPC_FAIL", error: "读链核验证明交易（proofTxs）失败，已保留执行锁请重试" };
  }
  const vaultL = low(cfg.vault);
  const pairL = low(pool.pair);
  const tokBMetaP = pool && pool.tokB ? LPMATCH.tokens[pool.tokB] : null;
  const tokBL = tokBMetaP ? low(tokBMetaP.addr) : "";
  const ailL = low(LPMATCH.tokens.ailgns.addr);
  const gaugeL = low(LPMATCH.contracts.gaugeMgr);
  const routerL = low(LPMATCH.contracts.router);
  const zeroPad = pad("0x0000000000000000000000000000000000000000");
  const vaultPad = pad(vaultL);
  const gaugePad = pad(gaugeL);
  const pairPad = pad(pairL);
  const seenNonces = new Set();
  const verifiedTxs = [];
  for (let i = 0; i < proofTxs.length; i++) {
    const h = proofTxs[i];
    const txObj = res && res[i * 2];
    const rc = res && res[i * 2 + 1];
    if (!txObj || !rc || (rc.status !== "0x0" && rc.status !== "0x1")) {
      return { ok: false, status: 409, code: "TX_MAY_HAVE_BROADCAST", txHash: h, error: "🚨 证明交易 " + h.slice(0, 14) + "… 尚未确认或不存在，严禁解锁！" };
    }
    if (low(txObj.from) !== vaultL) {
      return { ok: false, status: 409, code: "PROOF_TX_INVALID", txHash: h, error: "🚨 证明交易 " + h.slice(0, 14) + "… 发起方并非官方专户，严禁解锁！" };
    }
    const txNonce = parseHexNonceStrict(txObj.nonce);
    if (txNonce === null || txNonce < nonceBefore || txNonce >= curLatest || seenNonces.has(txNonce)) {
      return { ok: false, status: 409, code: "PROOF_TX_INVALID", txHash: h, error: "🚨 证明交易 " + h.slice(0, 14) + "… 的 Nonce（" + String(txNonce) + "）不在区间 [" + nonceBefore + "," + curLatest + ") 或重复，严禁解锁！" };
    }
    seenNonces.add(txNonce);
    if (rc.status === "0x1") {
      // Round 12：若该笔成功交易已永久核销归属于另一侧的官方协议操作（如 launch 侧遇到已核销的 etx/rtx，或 exit 侧遇到已核销的 addtx/stx），则已实证并非本笔待中止交易！
      let committedOrthogonal = false;
      if (kv && kind === "launch") {
        const [etxK, rtxK] = await Promise.all([
          kvGetTextStrict(kv, "lpmatch:etx:" + h, "已核销撤押防重键"),
          kvGetTextStrict(kv, "lpmatch:rtx:" + h, "已核销拆池防重键")
        ]);
        if (!etxK.ok || !rtxK.ok) return { ok: false, status: 503, error: etxK.error || rtxK.error };
        if ((!etxK.missing && etxK.data) || (!rtxK.missing && rtxK.data)) committedOrthogonal = true;
      } else if (kv && kind === "exit") {
        const [addK, stxK] = await Promise.all([
          kvGetTextStrict(kv, "lpmatch:addtx:" + h, "已核销加池防重键"),
          kvGetTextStrict(kv, "lpmatch:stx:" + h, "已核销质押防重键")
        ]);
        if (!addK.ok || !stxK.ok) return { ok: false, status: 503, error: addK.error || stxK.error };
        if ((!addK.missing && addK.data) || (!stxK.missing && stxK.data)) committedOrthogonal = true;
      }
      if (!committedOrthogonal) {
        const inp = low(txObj.input || txObj.data || "");
        if (low(txObj.to) === gaugeL && (inp.startsWith(SEL.deposit) || inp.startsWith(SEL.exit))) {
          const argPair = inp.length >= 74 ? ("0x" + inp.slice(34, 74)) : "";
          if (!argPair || argPair === pairL) {
            return { ok: false, status: 409, code: "TX_MAY_HAVE_BROADCAST", txHash: h, error: "🚨 证明交易 " + h.slice(0, 14) + "… 成功调用了目标池 Gauge 质押/撤押合约，说明主交易已上链，严禁解锁！" };
          }
        }
        if (low(txObj.to) === routerL && (inp.startsWith(SEL.addLp) || inp.startsWith(SEL.remLp))) {
          const arg0 = inp.length >= 138 ? ("0x" + inp.slice(34, 74)) : "";
          const arg1 = inp.length >= 138 ? ("0x" + inp.slice(98, 138)) : "";
          const isTargetPool = !tokBL || !arg0 || !arg1 || (arg0 === ailL && arg1 === tokBL) || (arg0 === tokBL && arg1 === ailL);
          if (isTargetPool) {
            return { ok: false, status: 409, code: "TX_MAY_HAVE_BROADCAST", txHash: h, error: "🚨 证明交易 " + h.slice(0, 14) + "… 成功调用了目标池官方路由加池/拆池合约，严禁解锁！" };
          }
        }
        for (const lg of (rc.logs || [])) {
          if (!lg) continue;
          const lgAddr = low(lg.address);
          const topics = Array.isArray(lg.topics) ? lg.topics.map((t) => low(t)) : [];
          if (lgAddr === pairL && topics.length >= 3 && topics[0] === T_XFER) {
            const fr = topics[1], to = topics[2];
            if (fr === zeroPad || to === zeroPad || fr === vaultPad || to === vaultPad || fr === gaugePad || to === gaugePad) {
              return { ok: false, status: 409, code: "TX_MAY_HAVE_BROADCAST", txHash: h, error: "🚨 证明交易 " + h.slice(0, 14) + "… 存在目标池 LP 铸造/销毁或专户/Gauge 划转记录，严禁解锁！" };
            }
          }
          if (lgAddr === gaugeL && topics.some((t) => t === pairPad)) {
            return { ok: false, status: 409, code: "TX_MAY_HAVE_BROADCAST", txHash: h, error: "🚨 证明交易 " + h.slice(0, 14) + "… 触发了目标池 Gauge 状态事件，严禁解锁！" };
          }
        }
      }
    }
    verifiedTxs.push({ hash: h, nonce: txNonce, status: rc.status, reverted: rc.status === "0x0" });
  }
  if (seenNonces.size !== gap) {
    return { ok: false, status: 409, code: "TX_MAY_HAVE_BROADCAST", error: "🚨 证明交易未能完整覆盖区间 [" + nonceBefore + "," + curLatest + ") 的全部 Nonce，严禁解锁！" };
  }
  return { ok: true, mode: "proof_txs", verifiedTxs };
}

async function loadPendingVaultObligationsStrict(kv, basePayouts, opts) {
  const allowDegraded = Boolean(opts && opts.allowDegradedRebalance);
  let prMeta;
  try {
    prMeta = await mergePendingPayoutReqs(kv, Array.isArray(basePayouts) ? basePayouts : [], { strict: true, withMeta: true });
  } catch (e) {
    return { ok: false, status: (e && e.status) || 503, code: (e && e.code) || "", error: (e && e.message) || "待打款请求键枚举失败" };
  }
  const prepRes = await sumPreparedReinvestWeiStrict(kv);
  if (!prepRes.ok) return { ok: false, status: 503, error: prepRes.error };

  let mergedList = Array.isArray(prMeta.payouts) ? prMeta.payouts.slice() : [];
  const initCheck = mergePayoutListsConflictSafe(mergedList, [], {});
  if (!initCheck.ok) return initCheck;
  mergedList = initCheck.payouts;

  const pendingExitEntryIds = new Set();
  for (const p of mergedList) {
    if (p && p.status === "requested" && p.kind === "principal" && !p.partialRelease && p.subKind !== "partial_release" && p.entryId) {
      pendingExitEntryIds.add(String(p.entryId));
    }
  }

  // Fable R8 B2 + Astra R8 B4 + Fable R10 B1 + Astra R10 B4 + Fable R11 W5：
  // 全面覆盖「拆池在途（K_EXIT_ACTIVE_OP）」与「发车在途（开放期次 executing + O(1) 在途发车锁 K_LAUNCH_ACTIVE_OP）」！
  // 使用提交后即删除的 K_LAUNCH_ACTIVE_OP 避免全量扫描历史 K_LAUNCH_OP 逼近 KV 子请求上限。
  let balanceUnavailable = false;
  const [activeExitKeysRes, batchesObRes, activeLaunchKeysRes] = await Promise.all([
    kv ? listKvKeysPaged(kv, K_EXIT_ACTIVE_OP, 200) : Promise.resolve({ ok: true, keys: [] }),
    (opts && Array.isArray(opts.batches)) ? Promise.resolve({ ok: true, data: opts.batches }) : (kv ? kvGetArrayStrict(kv, K_BATCHES, "期次表") : Promise.resolve({ ok: true, data: [] })),
    kv ? listKvKeysPaged(kv, K_LAUNCH_ACTIVE_OP, 200) : Promise.resolve({ ok: true, keys: [] })
  ]);
  if (!activeExitKeysRes.ok || !batchesObRes.ok || !activeLaunchKeysRes.ok) {
    return { ok: false, status: 503, error: activeExitKeysRes.error || batchesObRes.error || activeLaunchKeysRes.error };
  }
  for (const btOb of batchesObRes.data) {
    if (!btOb || btOb.status !== "open") continue;
    let isLaunchExec = btOb.launchPlanStatus === "executing";
    if (!isLaunchExec && btOb.launchPlanId && kv) {
      const lpObR = await kvGetJsonStrict(kv, K_LAUNCH_PLAN + btOb.launchPlanId, "核验发车主计划状态");
      if (!lpObR.ok) return { ok: false, status: 503, error: lpObR.error };
      if (lpObR.data && lpObR.data.status === "executing") isLaunchExec = true;
    }
    if (isLaunchExec) {
      if (!allowDegraded) {
        return {
          ok: false,
          status: 409,
          code: "LAUNCH_IN_FLIGHT_UNSETTLED",
          batchId: btOb.id,
          error: "🚨 期次 " + btOb.id + " 正处于发车上链执行阶段（executing，加池可能已扣除专户余额但份额尚未转为活跃），已冻结专户余额分配与新发车计划，请先完成发车核销或实证解锁！"
        };
      }
      balanceUnavailable = true;
    }
  }
  if (activeLaunchKeysRes.keys.length) {
    const launchActOps = await Promise.all(activeLaunchKeysRes.keys.map((k) => kvGetJsonStrict(kv, k.name, "在途发车互斥键")));
    for (const loR of launchActOps) {
      if (!loR.ok) return { ok: false, status: 503, error: loR.error };
      const lo = loR.data;
      if (lo && lo.status !== "committed") {
        let settledEntries = Boolean(lo.stageEntriesDone);
        if (!settledEntries && isTx(lo.stakeTx)) {
          const fullLoR = await kvGetJsonStrict(kv, K_LAUNCH_OP + low(lo.stakeTx), "在途发车操作记录");
          if (!fullLoR.ok) return { ok: false, status: 503, error: fullLoR.error };
          settledEntries = Boolean(fullLoR.data && (fullLoR.data.status === "committed" || fullLoR.data.stageEntriesDone));
        }
        if (!settledEntries) {
          if (!allowDegraded) {
            return {
              ok: false,
              status: 409,
              code: "LAUNCH_IN_FLIGHT_UNSETTLED",
              batchId: lo.batchId || "",
              error: "🚨 期次 " + (lo.batchId || "?") + " 正处于发车提交中且份额表尚未完成转活跃（committing），已冻结专户余额分配，请先用原 stakeTx 续跑核销！"
            };
          }
          balanceUnavailable = true;
        }
      }
    }
  }
  if (activeExitKeysRes.keys.length) {
    const activeOps = await Promise.all(activeExitKeysRes.keys.map((k) => kvGetJsonStrict(kv, k.name, "在途拆池锁")));
    for (const opR of activeOps) {
      if (!opR.ok) return { ok: false, status: 503, error: opR.error };
      const aop = opR.data;
      if (!aop || aop.status === "committed") continue;
      let isExitExec = aop.status === "executing" || (aop.status === "prepared" && (isTx(aop.removeTx) || isTx(aop.exitTx)));
      if (!isExitExec && aop.status === "prepared" && aop.planId && kv) {
        const epObR = await kvGetJsonStrict(kv, K_EXIT_PLAN + aop.planId, "核验拆池主计划状态");
        if (!epObR.ok) return { ok: false, status: 503, error: epObR.error };
        if (epObR.data && epObR.data.status === "executing") isExitExec = true;
      }
      if (isExitExec) {
        if (!allowDegraded) {
          return {
            ok: false,
            status: 409,
            code: "EXIT_IN_FLIGHT_UNSETTLED",
            batchId: aop.batchId || "",
            error: "🚨 期次 " + (aop.batchId || "?") + " 正处于拆池执行阶段（executing，资金可能已拆回专户但本金单尚未落盘），已冻结专户余额分配与发车计划，请先完成拆池核销！"
          };
        }
        balanceUnavailable = true;
        continue;
      }
      if (aop.status === "committing") {
        if (!isTx(aop.removeTx)) {
          if (!allowDegraded) {
            return { ok: false, status: 409, code: "EXIT_IN_FLIGHT_UNSETTLED", error: "🚨 在途拆池锁（committing）缺少 removeTx，已熔断禁止动用专户余额！" };
          }
          balanceUnavailable = true;
          continue;
        }
        const exOpR = await kvGetJsonStrict(kv, K_EXIT_OP + low(aop.removeTx), "在途拆池操作记录");
        if (!exOpR.ok) return { ok: false, status: 503, error: exOpR.error };
        const exOp = exOpR.data;
        if (exOpR.missing || !exOp || !Array.isArray(exOp.createdPayouts)) {
          if (!allowDegraded) {
            return {
              ok: false,
              status: 409,
              code: "EXIT_IN_FLIGHT_UNSETTLED",
              removeTx: aop.removeTx,
              error: "🚨 期次 " + (aop.batchId || "?") + " 已进入拆池提交（committing）但缺少有效操作记录 K_EXIT_OP，已熔断禁止动用专户余额，请先用原 removeTx 续跑核销！"
            };
          }
          balanceUnavailable = true;
          continue;
        }
        if (exOp.status !== "committed" && !exOp.stage3Done) {
          // Astra R12 B3：合并在途拆池清单前排除已在权威状态 K_PAY_STATE 核销为 paid 的单号，杜绝历史裁剪后已付单重新形成负债！
          const exIdsAll = exOp.createdPayouts.filter((cp) => cp && cp.id).map((cp) => String(cp.id));
          const exStR = exIdsAll.length ? await loadPayStatesStrict(kv, exIdsAll) : { ok: true, map: {} };
          if (!exStR.ok) return { ok: false, status: 503, error: exStR.error };
          const exExtra = [];
          for (const cp of exOp.createdPayouts) {
            if (!cp || !cp.id) continue;
            const stCp = exStR.map[String(cp.id)];
            if (stCp && stCp.state === "paid") continue;
            exExtra.push({ ...cp, status: "requested" });
            if (cp.kind === "principal" && !cp.partialRelease && cp.subKind !== "partial_release" && cp.entryId) {
              pendingExitEntryIds.add(String(cp.entryId));
            }
          }
          if (exExtra.length) {
            const mEx = mergePayoutListsConflictSafe(mergedList, exExtra, { allowBasePaidSupersedeExtraRequested: true });
            if (!mEx.ok) return mEx;
            mergedList = mEx.payouts;
          }
        }
      }
    }
  }
  return {
    ok: true,
    payouts: mergedList,
    reqIds: prMeta.reqIds || [],
    pendingExitEntryIds,
    prepStatesMap: prepRes.statesMap,
    prepReinvWei: prepRes.totalWei,
    balanceUnavailable
  };
}

function buildRebalanceOpts(payouts, rfLedger, payStatesMap, extraReservedWei, extraFlags) {
  const forbiddenIds = new Set();
  if (rfLedger && rfLedger.byEntry) {
    for (const id of Object.keys(rfLedger.byEntry)) {
      if (id) forbiddenIds.add(id);
    }
  }
  let prepWei = toBi(extraReservedWei || 0n);
  if (payStatesMap && typeof payStatesMap === "object") {
    for (const st of Object.values(payStatesMap)) {
      if (st && st.kind === "reinvest" && st.state === "prepared") {
        prepWei += toBi(st.paidWei || st.reqWei || 0n);
      }
    }
  }
  return {
    payouts: Array.isArray(payouts) ? payouts : [],
    extraReservedWei: prepWei,
    forbiddenIds,
    ...(extraFlags && typeof extraFlags === "object" ? extraFlags : {})
  };
}

function parsePermanentTxRec(raw) {
  if (!raw) return null;
  if (typeof raw === "object") return raw;
  const s = String(raw).trim();
  if (!s) return null;
  if (s.startsWith("{")) {
    try { return JSON.parse(s); } catch (e) {}
  }
  return { v: 1, state: "committed", entryId: s };
}

function formatPermanentTxRec(en, state) {
  const st = state === "prepared" || state === "archived" ? state : "committed";
  return JSON.stringify({
    v: 3,
    state: st,
    entryId: String(en.id || ""),
    user: low(en.user || ""),
    tokenAddr: low(en.tokenAddr || ""),
    tokenSym: String(en.tokenSym || ""),
    amtWei: String(en.amtWei || "0"),
    batchId: String(en.batchId || ""),
    depositAt: Number(en.depositAt) || 0,
    entry: en,
    at: Date.now()
  });
}

async function listKvKeysPaged(kv, prefix, maxPages) {
  if (!kv) return { ok: true, keys: [] };
  const keys = [];
  let cursor = undefined;
  const lim = Math.max(1, Math.min(20, Number(maxPages) || 10));
  try {
    for (let pg = 0; pg < lim; pg++) {
      const lr = await kv.list(cursor ? { prefix, limit: 1000, cursor } : { prefix, limit: 1000 });
      for (const k of ((lr && lr.keys) || [])) if (k && k.name) keys.push(k);
      if (!lr || lr.list_complete !== false || !lr.cursor) break;
      cursor = lr.cursor;
    }
  } catch (e) {
    return { ok: false, keys: [], error: "KV 枚举键（" + prefix + "）异常：" + ((e && e.message) || e) };
  }
  return { ok: true, keys };
}

async function sumPreparedReinvestWeiStrict(kv) {
  if (!kv) return { ok: true, totalWei: 0n, statesMap: {} };
  const listed = await listKvKeysPaged(kv, K_PAY_REQ, 10);
  if (!listed.ok) return { ok: false, error: listed.error, totalWei: 0n, statesMap: {} };
  const ids = listed.keys.map((k) => String(k.name || "").slice(K_PAY_REQ.length)).filter(Boolean);
  if (!ids.length) return { ok: true, totalWei: 0n, statesMap: {} };
  const stR = await loadPayStatesStrict(kv, ids);
  if (!stR.ok) return { ok: false, error: stR.error, totalWei: 0n, statesMap: {} };
  let totalWei = 0n;
  for (const st of Object.values(stR.map || {})) {
    if (st && st.kind === "reinvest" && st.state === "prepared") {
      totalWei += toBi(st.paidWei || st.reqWei || 0n);
    }
  }
  return { ok: true, totalWei, statesMap: stR.map || {} };
}

function fmtWeiClean(wei, dec) {
  const v = toDec(toBi(wei), dec);
  return dec === 9 ? v.toFixed(2).replace(/\.?0+$/, "") : v.toFixed(6).replace(/\.?0+$/, "");
}

async function kvGetJsonStrict(kv, key, label) {
  if (!kv) return { ok: false, error: (label || key) + " 未绑定 KV 存储" };
  let raw = null;
  try {
    raw = await kv.get(key, "text");
  } catch (e) {
    return { ok: false, error: (label || key) + " KV 读取异常（已熔断防误判）：" + ((e && e.message) || e) };
  }
  if (raw === null || raw === undefined) return { ok: true, missing: true, data: null };
  try {
    return { ok: true, missing: false, data: JSON.parse(raw) };
  } catch (e) {
    return { ok: false, corrupt: true, error: (label || key) + " 存储 JSON 损坏（已熔断暂停资金操作）" };
  }
}

async function kvGetTextStrict(kv, key, label) {
  if (!kv) return { ok: false, error: (label || key) + " 未绑定 KV 存储" };
  try {
    const raw = await kv.get(key, "text");
    return { ok: true, missing: raw === null || raw === undefined, data: raw };
  } catch (e) {
    return { ok: false, error: (label || key) + " KV 读取异常（已熔断）：" + ((e && e.message) || e) };
  }
}

async function kvGetArrayStrict(kv, key, label) {
  const r = await kvGetJsonStrict(kv, key, label);
  if (!r.ok) return { ok: false, error: r.error };
  if (r.missing) return { ok: true, missing: true, data: [] };
  if (!Array.isArray(r.data)) {
    return { ok: false, corrupt: true, error: (label || key) + " 存储结构异常（非数组，已熔断禁止空表覆盖写）" };
  }
  return { ok: true, missing: false, data: r.data };
}

async function readTokenAllowanceStrict(tokenAddr, ownerAddr, spenderAddr) {
  const tL = low(tokenAddr), oL = low(ownerAddr), sL = low(spenderAddr);
  if (!isAddr(tL) || !isAddr(oL) || !isAddr(sL)) return { ok: false, error: "读取授权额度参数地址无效" };
  try {
    const hex = await rpc("eth_call", [{ to: tL, data: "0xdd62ed3e" + padRaw(oL) + padRaw(sL) }, "latest"]);
    if (typeof hex !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(hex)) {
      return { ok: false, error: "链上读取 ERC20 allowance 返回格式异常（已熔断）" };
    }
    return { ok: true, wei: BigInt(hex) };
  } catch (e) {
    return { ok: false, error: "链上读取 ERC20 allowance 失败（已熔断）：" + ((e && e.message) || e) };
  }
}

function buildV2ExecutedBatchCall(v2Addr, vaultAddr, orderIds) {
  const v2L = low(v2Addr);
  const vL = low(vaultAddr);
  const rawList = Array.isArray(orderIds) ? orderIds : [];
  if (!isAddr(v2L) || !isAddr(vL)) {
    return { ok: false, error: "V2 防重合约或专户地址无效" };
  }
  if (!rawList.length) return { ok: true, empty: true, oids: [], call: null };
  const ZERO_B32 = "0x" + "0".repeat(64);
  const oids = [];
  const seen = new Set();
  for (const raw of rawList) {
    const x = low(raw);
    if (!/^0x[0-9a-f]{64}$/.test(x) || x === ZERO_B32) {
      return { ok: false, error: "V2 链上查重拦截：存在格式非法或零值订单编号（严禁静默过滤）！" };
    }
    if (seen.has(x)) {
      return { ok: false, error: "V2 链上查重拦截：同一批次存在重复订单编号 " + x.slice(0, 14) + "…！" };
    }
    seen.add(x);
    oids.push(x);
  }
  const data = BATCH_TRANSFER_V2.isExecutedBatchSel +
    padRaw(vL) +
    "0000000000000000000000000000000000000000000000000000000000000040" +
    oids.length.toString(16).padStart(64, "0") +
    oids.map((id) => id.slice(2)).join("");
  return { ok: true, empty: false, oids, call: { method: "eth_call", params: [{ to: v2L, data }, "latest"] } };
}

function decodeV2ExecutedBatchHex(hex, oids) {
  if (!Array.isArray(oids) || !oids.length) {
    return { ok: true, map: {}, anyExecuted: false, executedOrderIds: [] };
  }
  if (typeof hex !== "string" || !hex.startsWith("0x") || hex.length < 2 + (2 + oids.length) * 64) {
    return { ok: false, error: "V2 合约 isExecutedBatch 返回数据格式异常（已熔断）" };
  }
  const off = Number(bi(word(hex, 0)));
  const len = Number(bi(word(hex, 1)));
  if (off !== 32 || len !== oids.length) {
    return { ok: false, error: "V2 合约 isExecutedBatch 返回数组长度不匹配（已熔断）" };
  }
  const map = {};
  const executedOrderIds = [];
  for (let i = 0; i < oids.length; i++) {
    const v = bi(word(hex, 2 + i));
    if (v !== 0n && v !== 1n) {
      return { ok: false, error: "V2 合约 isExecutedBatch 返回布尔值异常（已熔断）" };
    }
    const paid = v === 1n;
    map[oids[i]] = paid;
    if (paid) executedOrderIds.push(oids[i]);
  }
  return { ok: true, map, anyExecuted: executedOrderIds.length > 0, executedOrderIds };
}

async function queryV2ExecutedBatch(v2Addr, vaultAddr, orderIds) {
  const built = buildV2ExecutedBatchCall(v2Addr, vaultAddr, orderIds);
  if (!built.ok) return { ok: false, error: built.error };
  if (built.empty) return { ok: true, map: {}, anyExecuted: false, executedOrderIds: [] };
  let hex = "";
  try {
    const res = await rpcBatchFast([built.call], { requireFreshHead: true });
    hex = res && res[0];
  } catch (e) {
    return { ok: false, error: "读链查询 V2 合约订单执行状态失败（已熔断）：" + ((e && e.message) || e) };
  }
  return decodeV2ExecutedBatchHex(hex, built.oids);
}

function verifyV2OrderTransferredLogs(rc, v2Addr, vaultAddr, tokenAddr, expectedItems, opts) {
  const v2L = low(v2Addr);
  const vPad = pad(vaultAddr);
  const tkPad = pad(tokenAddr);
  const topic0 = low(BATCH_TRANSFER_V2.orderTransferredTopic);
  const ZERO_B32 = "0x" + "0".repeat(64);
  const foundByOid = new Map();
  for (const l of ((rc && rc.logs) || [])) {
    if (!l || low(l.address) !== v2L || !Array.isArray(l.topics) || l.topics.length < 4) continue;
    if (low(l.topics[0]) !== topic0) continue;
    if (low(l.topics[1]) !== vPad || low(l.topics[2]) !== tkPad) continue;
    const oid = low(l.topics[3]);
    if (!/^0x[0-9a-f]{64}$/.test(oid) || oid === ZERO_B32) {
      return { ok: false, error: "V2 OrderTransferred 订单编号格式异常" };
    }
    const d = String(l.data || "");
    if (!d.startsWith("0x") || d.length < 130) {
      return { ok: false, error: "V2 OrderTransferred 事件数据格式损坏" };
    }
    const toA = low("0x" + d.slice(26, 66));
    const amt = bi("0x" + d.slice(66, 130));
    if (foundByOid.has(oid)) {
      return { ok: false, error: "回执检测到重复 OrderTransferred 订单编号 " + oid.slice(0, 14) + "…" };
    }
    foundByOid.set(oid, { to: toA, amt });
  }
  const expList = Array.isArray(expectedItems) ? expectedItems : [];
  const expOids = new Set();
  for (const it of expList) {
    const oid = low(it.orderId);
    if (!/^0x[0-9a-f]{64}$/.test(oid) || oid === ZERO_B32 || expOids.has(oid)) {
      return { ok: false, error: "预期 V2 订单编号非法或重复：" + (it.id || oid) };
    }
    expOids.add(oid);
    const ev = foundByOid.get(oid);
    if (!ev) {
      return { ok: false, error: "V2 合约回执未查到订单 " + (it.id || oid.slice(0, 14)) + " 的 OrderTransferred 执行凭证（拒绝拿无关交易核销）！" };
    }
    if (ev.to !== low(it.to) || ev.amt !== toBi(it.amtWei)) {
      return { ok: false, error: "V2 合约回执订单 " + (it.id || oid.slice(0, 14)) + " 的收款人或金额与预期不符！" };
    }
  }
  if (foundByOid.size !== expOids.size) {
    return { ok: false, error: "V2 合约回执包含与本次核销集合不一致的额外 OrderTransferred 订单（期望 " + expOids.size + " 笔，链上 " + foundByOid.size + " 笔），请全批核销！" };
  }
  return { ok: true, matchedCount: expList.length, totalLogOrders: foundByOid.size };
}

function sumPreparedReinvestMicroForUser(userAddr, payouts, payStatesMap, excludePayoutId) {
  const uL = low(userAddr);
  const exId = String(excludePayoutId || "").trim();
  const seen = new Map();
  for (const p of (payouts || [])) {
    if (!p || !p.id || p.kind !== "reinvest" || p.status !== "prepared" || low(p.to) !== uL) continue;
    const pid = String(p.id);
    if (exId && pid === exId) continue;
    const st = payStatesMap && payStatesMap[pid];
    if (st && (st.state === "paid" || st.state === "rejected_overdraft")) continue;
    seen.set(pid, p);
  }
  if (payStatesMap && typeof payStatesMap === "object") {
    for (const [pid, st] of Object.entries(payStatesMap)) {
      if (!st || st.kind !== "reinvest" || st.state !== "prepared" || low(st.to) !== uL) continue;
      if (exId && String(pid) === exId) continue;
      seen.set(String(pid), st);
    }
  }
  let totalMicro = 0n;
  const ids = [];
  for (const [pid, rec] of seen.entries()) {
    let m = null;
    if (rec.paidWei !== undefined && rec.paidWei !== null && /^[0-9]+$/.test(String(rec.paidWei))) {
      const w = toBi(rec.paidWei);
      m = (w + (10n ** 12n - 1n)) / (10n ** 12n);
    } else {
      m = toMicro(rec.paidAmt !== undefined ? rec.paidAmt : (rec.amt || 0));
    }
    if (m === null || m < 0n) {
      return { ok: false, error: "在途准备态复投单 " + pid + " 金额精度异常，已熔断暂停操作！" };
    }
    totalMicro += m;
    ids.push(pid);
  }
  return { ok: true, totalMicro, ids };
}

async function loadBatchLocksStrict(kv, nowMs) {
  const r = await kvGetJsonStrict(kv, K_RF_BATCH_LOCKS, "批量退款锁表");
  if (!r.ok) return { ok: false, error: r.error };
  if (r.missing) return { ok: true, map: {} };
  if (!r.data || typeof r.data !== "object" || Array.isArray(r.data)) {
    return { ok: false, error: "批量退款锁表结构异常（已熔断）" };
  }
  const out = {};
  const ttlMs = LPMATCH.refundLockTtlSec * 1000;
  for (const [k, v] of Object.entries(r.data)) {
    if (v && (nowMs - (Number(v.lockedAt) || 0)) < ttlMs) out[k] = v;
  }
  return { ok: true, map: out };
}

async function loadRfStatesStrict(kv, ids) {
  const uniq = [...new Set((ids || []).map((x) => String(x || "").trim()).filter(Boolean))];
  if (!uniq.length) return { ok: true, map: {} };
  const resList = await Promise.all(uniq.map((id) => kvGetJsonStrict(kv, K_RF_STATE + id, "退款权威状态 " + id)));
  const map = {};
  for (let i = 0; i < uniq.length; i++) {
    const r = resList[i];
    if (!r.ok) return { ok: false, error: r.error };
    if (!r.missing) {
      if (!r.data || typeof r.data !== "object" || Array.isArray(r.data)) {
        return { ok: false, error: "退款权威状态键 " + uniq[i] + " 数据结构异常" };
      }
      map[uniq[i]] = r.data;
    }
  }
  return { ok: true, map };
}

function isRfLockBlocking(st, nowMs) {
  if (!st || typeof st !== "object") return false;
  if (st.state === "refunded") return true;
  if (st.state === "broadcasting" || st.state === "broadcasted") return true; // 广播前后永不因 TTL 自动释放！
  if (st.state === "acquired") {
    return (nowMs - (Number(st.lockedAt) || 0)) < LPMATCH.refundLockTtlSec * 1000;
  }
  return true; // 未知状态默认 fail-closed
}

async function loadPendingRfBroadcasts(kv) {
  if (!kv) return [];
  const rawRes = await kvGetJsonStrict(kv, K_RF_BROADCASTS, "退款广播待核销索引");
  if (!rawRes.ok) return [{ lockToken: "READ_ERR", state: "broadcasting", refundTx: "", entryIds: ["ERR"], count: 0, tokenSym: "读取异常", totalNum: rawRes.error }];
  const arr = Array.isArray(rawRes.data) ? rawRes.data : [];
  if (!arr.length) return [];
  const allIds = [];
  for (const b of arr) {
    if (b && Array.isArray(b.entryIds)) {
      for (const id of b.entryIds) if (id && allIds.length < 2 * BATCH_MAX_ANY) allIds.push(String(id));
    }
  }
  const stRes = await loadRfStatesStrict(kv, allIds);
  if (!stRes.ok) return arr;
  const active = [];
  for (const b of arr) {
    if (!b || !Array.isArray(b.entryIds) || !b.entryIds.length) continue;
    const stillPend = b.entryIds.filter((id) => {
      const s = stRes.map[id];
      return !s || s.state === "broadcasting" || s.state === "broadcasted";
    });
    if (stillPend.length) {
      const firstSt = stRes.map[stillPend[0]] || {};
      if (firstSt.state === "broadcasting" || firstSt.state === "broadcasted" || !stRes.map[stillPend[0]]) {
        active.push({
          ...b,
          entryIds: stillPend,
          count: stillPend.length,
          state: firstSt.state || b.state || "broadcasting",
          refundTx: firstSt.refundTx || b.refundTx || ""
        });
      }
    }
  }
  return active;
}

async function upsertRfBroadcastIndex(kv, rec) {
  for (let k = 0; ; k++) {
    const rawRes = await kvGetJsonStrict(kv, K_RF_BROADCASTS, "退款广播索引");
    if (!rawRes.ok) throw new Error(rawRes.error);
    const prev = Array.isArray(rawRes.data) ? rawRes.data : [];
    const arr = prev.filter((x) => x && x.lockToken !== rec.lockToken);
    arr.unshift(rec);
    try { await kv.put(K_RF_BROADCASTS, JSON.stringify(arr.slice(0, 30))); return; } catch (e) { if (k) throw e; }
    await new Promise((r) => setTimeout(r, 1100)); // 同一个键一秒只许写一次：等一秒，重读最新的再写
  }
}

async function pruneRfBroadcastIndex(kv, settledOrReleasedIds) {
  const dropSet = new Set((settledOrReleasedIds || []).map((x) => String(x || "")));
  if (!dropSet.size) return;
  const rawRes = await kvGetJsonStrict(kv, K_RF_BROADCASTS, "退款广播索引清理");
  if (!rawRes.ok || !Array.isArray(rawRes.data) || !rawRes.data.length) return;
  const next = [];
  for (const b of rawRes.data) {
    if (!b || !Array.isArray(b.entryIds)) continue;
    const rem = b.entryIds.filter((id) => !dropSet.has(String(id)));
    if (rem.length) next.push({ ...b, entryIds: rem, count: rem.length });
  }
  await kv.put(K_RF_BROADCASTS, JSON.stringify(next.slice(0, 30)));
}

function computeRfTxUsedByTo(refundTx, tokenAddr, rfLedger, prevBatchRec, rfStatesMap, rfTxUseRec, selfMatch) {
  const txL = low(refundTx);
  const tokL = low(tokenAddr);
  const seenEntries = new Set();
  const usedByTo = {};
  const entryIds = [];
  const consumeRec = (eid, rec) => {
    if (!rec || (rec.refundTx && low(rec.refundTx) !== txL)) return;
    if (tokL && rec.tokenAddr && low(rec.tokenAddr) !== tokL) return;
    const keyId = String(rec.entryId || eid || "").trim();
    if (!keyId || seenEntries.has(keyId)) return;
    seenEntries.add(keyId);
    entryIds.push(keyId);
    const toA = low(rec.refundedTo || rec.refundTo || rec.to || rec.user);
    if (!isAddr(toA)) return;
    usedByTo[toA] = (usedByTo[toA] || 0n) + toBi(rec.refundedWei || rec.amtWei || "0");
  };
  // Astra R8 B3：对称 computePayTxUsedByTo —— 仅在 K_RF_TX_USE 为 committing 占位且与本次 selfMatch[eid] 完全匹配（to/wei/orderId）时豁免自身，允许原交易失败后续跑；其他订单与 committed 记录一律计入已用！
  if (rfTxUseRec && rfTxUseRec.records && typeof rfTxUseRec.records === "object") {
    const recTokOk = !tokL || !rfTxUseRec.tokenAddr || low(rfTxUseRec.tokenAddr) === tokL;
    if (recTokOk) {
      for (const [eid, r] of Object.entries(rfTxUseRec.records)) {
        if (!r) continue;
        const sm = selfMatch && selfMatch[eid];
        const orderMatchOk = sm && sm.requireOrderId
          ? Boolean(r.orderId && sm.orderId && low(r.orderId) === low(sm.orderId))
          : Boolean(!r.orderId || !sm || !sm.orderId || low(r.orderId) === low(sm.orderId));
        const isSelfCommitting = Boolean(
          sm &&
          r.status === "committing" &&
          low(r.to || r.refundedTo) === low(sm.to) &&
          toBi(r.refundedWei || r.amtWei) === toBi(sm.wei) &&
          orderMatchOk
        );
        if (isSelfCommitting) continue;
        consumeRec(eid, { ...r, refundTx: txL, tokenAddr: r.tokenAddr || rfTxUseRec.tokenAddr });
      }
    }
  }
  if (rfStatesMap && typeof rfStatesMap === "object") {
    for (const [eid, st] of Object.entries(rfStatesMap)) {
      if (st && st.state === "refunded") consumeRec(eid, st);
    }
  }
  if (rfLedger && rfLedger.byEntry && typeof rfLedger.byEntry === "object") {
    for (const [eid, rec] of Object.entries(rfLedger.byEntry)) {
      consumeRec(eid, rec);
    }
  }
  if (prevBatchRec && prevBatchRec.usedByTo && typeof prevBatchRec.usedByTo === "object") {
    for (const [toA, wStr] of Object.entries(prevBatchRec.usedByTo)) {
      const aL = low(toA);
      const w = toBi(wStr);
      if (isAddr(aL) && w > (usedByTo[aL] || 0n)) usedByTo[aL] = w;
    }
  }
  return { usedByTo, entryIds };
}

function backfillRfLedgerFromStates(rfLedger, refundTx, entryIds, rfStatesMap) {
  let changed = false;
  if (!rfLedger.byEntry || typeof rfLedger.byEntry !== "object") rfLedger.byEntry = {};
  if (!rfLedger.byTx || typeof rfLedger.byTx !== "object") rfLedger.byTx = {};
  if (!Array.isArray(rfLedger.recent)) rfLedger.recent = [];
  for (const id of (entryIds || [])) {
    const stRec = rfStatesMap && rfStatesMap[id] && rfStatesMap[id].state === "refunded" ? rfStatesMap[id] : null;
    if (stRec && !rfLedger.byEntry[id]) {
      rfLedger.byEntry[id] = stRec;
      changed = true;
    }
    const authRec = rfLedger.byEntry[id] || stRec;
    if (!authRec) continue;
    if (!rfLedger.recent.some((r) => r && r.entryId === id)) {
      rfLedger.recent.unshift(authRec);
      changed = true;
    }
    const dtxL = low(authRec.depositTx);
    if (isTx(dtxL)) {
      const curByTx = rfLedger.byTx[dtxL];
      const hasInTx = curByTx && Array.isArray(curByTx.refundTxs) && curByTx.refundTxs.some((t) => t && t.entryId === id);
      if (!hasInTx) {
        const addW = toBi(authRec.settledWei || authRec.refundedWei || authRec.amtWei || "0");
        const txsA = Array.isArray(curByTx && curByTx.refundTxs) ? curByTx.refundTxs.slice(0, 20) : [];
        txsA.unshift({ tx: low(authRec.refundTx || refundTx), entryId: id, wei: addW.toString(), amt: authRec.returnAmt || "", at: authRec.at || Date.now() });
        rfLedger.byTx[dtxL] = {
          ...(curByTx || { depositTx: dtxL, user: low(authRec.user), tokenAddr: low(authRec.tokenAddr), tokenSym: authRec.tokenSym || "", tokenDec: Number(authRec.tokenDec) || 18 }),
          totalRefundedWei: (toBi(curByTx && curByTx.totalRefundedWei) + addW).toString(),
          refundTxs: txsA,
          updatedAt: Date.now()
        };
        changed = true;
      }
    }
  }
  return changed;
}

async function loadRfLedger(kv) {
  const raw = kv ? await kv.get(K_RF_LEDGER, "json").catch(() => null) : null;
  return {
    byEntry: (raw && raw.byEntry && typeof raw.byEntry === "object") ? raw.byEntry : {},
    byTx: (raw && raw.byTx && typeof raw.byTx === "object") ? raw.byTx : {},
    recent: (raw && Array.isArray(raw.recent)) ? raw.recent : []
  };
}

async function loadRfLedgerStrict(kv) {
  const r = await kvGetJsonStrict(kv, K_RF_LEDGER, "退款防重账本");
  if (!r.ok) return { ok: false, error: r.error };
  if (r.missing) return { ok: true, byEntry: {}, byTx: {}, recent: [] };
  if (!r.data || typeof r.data !== "object" || Array.isArray(r.data)) {
    return { ok: false, error: "退款防重账本结构异常" };
  }
  return {
    ok: true,
    byEntry: (r.data.byEntry && typeof r.data.byEntry === "object") ? r.data.byEntry : {},
    byTx: (r.data.byTx && typeof r.data.byTx === "object") ? r.data.byTx : {},
    recent: Array.isArray(r.data.recent) ? r.data.recent : []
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

function trimPayouts(list) {
  const arr = Array.isArray(list) ? list : [];
  const live = [];
  const done = [];
  for (const p of arr) {
    if (!p) continue;
    if (p.status === "requested") live.push(p);
    else done.push(p);
  }
  return live.concat(done.slice(0, 600));
}

async function loadPayLedger(kv) {
  const raw = kv ? await kv.get(K_PAY_LEDGER, "json").catch(() => null) : null;
  return {
    byPayout: (raw && raw.byPayout && typeof raw.byPayout === "object") ? raw.byPayout : {},
    recent: (raw && Array.isArray(raw.recent)) ? raw.recent : []
  };
}

async function loadPayLedgerStrict(kv) {
  const r = await kvGetJsonStrict(kv, K_PAY_LEDGER, "打款账本索引");
  if (!r.ok) return { ok: false, error: r.error };
  if (r.missing) return { ok: true, byPayout: {}, recent: [] };
  if (!r.data || typeof r.data !== "object" || Array.isArray(r.data)) {
    return { ok: false, error: "打款账本索引结构异常" };
  }
  return {
    ok: true,
    byPayout: (r.data.byPayout && typeof r.data.byPayout === "object") ? r.data.byPayout : {},
    recent: Array.isArray(r.data.recent) ? r.data.recent : []
  };
}

async function loadBlacklistMapStrict(kv) {
  const r = await kvGetJsonStrict(kv, K_BLACKLIST, "防盗黑名单");
  if (!r.ok) return { ok: false, error: r.error };
  if (r.missing) return { ok: true, map: {} };
  if (!r.data || typeof r.data !== "object" || Array.isArray(r.data)) {
    return { ok: false, error: "防盗黑名单结构异常" };
  }
  const map = {};
  for (const [k, v] of Object.entries(r.data)) {
    const a = low(k);
    if (isAddr(a) && v && typeof v === "object") map[a] = v;
  }
  return { ok: true, map };
}

function extract7702DelegatesFromCodes(codes) {
  const out = [];
  const seen = new Set();
  for (const raw of (codes || [])) {
    if (typeof raw !== "string") continue;
    const c = low(raw);
    if (c.startsWith("0xef0100") && c.length === 48) {
      const del = "0x" + c.slice(8, 48);
      if (isAddr(del) && !seen.has(del)) { seen.add(del); out.push(del); }
    }
  }
  return out;
}

function validate7702RuleRecord(expectedDelegate, expectedMode, raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "EIP-7702 策略键 " + expectedDelegate + " 数据结构异常（已熔断禁止发币）" };
  }
  if (low(raw.delegate) !== expectedDelegate) {
    return { ok: false, error: "EIP-7702 策略键 " + expectedDelegate + " 委托地址字段不匹配（已熔断禁止发币）" };
  }
  if (raw.mode !== expectedMode) {
    return { ok: false, error: "EIP-7702 策略键 " + expectedDelegate + " 策略类型非法（已熔断禁止发币）" };
  }
  if (expectedMode === "safe" && !/^[0-9a-f]{64}$/.test(low(raw.codeHash || ""))) {
    return { ok: false, error: "EIP-7702 白名单键 " + expectedDelegate + " 缺少完整 64 位字节码哈希钉死（已熔断禁止放行）" };
  }
  return { ok: true, rec: raw };
}

// 资金路径已全面放行 EIP-7702 智能钱包（2026-12-24 站长策略：不再拦截 7702 合约，保留真实被盗报失黑名单与 #/rescue 资产代抢）；仅 adminView=true 后台视图枚举历史只读策略
async function load7702PolicyForDelegatesStrict(kv, delegates, opts) {
  if (!opts || opts.adminView !== true) {
    return { ok: true, safe: {}, bad: {}, hashMismatch: {}, verifiedSafe: {} };
  }
  const uniq = [...new Set((delegates || []).map((x) => low(x)).filter(isAddr))];
  if (!uniq.length) return { ok: true, safe: {}, bad: {}, hashMismatch: {}, verifiedSafe: {} };
  if (!kv) return { ok: true, safe: {}, bad: {}, hashMismatch: {}, verifiedSafe: {} };
  const [badListR, safeListR] = await Promise.all([
    Promise.all(uniq.map((del) => kvGetJsonStrict(kv, K_7702_BAD + del, "EIP-7702 黑名单键 " + del))),
    Promise.all(uniq.map((del) => kvGetJsonStrict(kv, K_7702_SAFE + del, "EIP-7702 白名单键 " + del)))
  ]);
  const safe = {};
  const bad = {};
  const hashMismatch = {};
  const verifiedSafe = {};
  for (let i = 0; i < uniq.length; i++) {
    const del = uniq[i];
    const rb = badListR[i];
    const rs = safeListR[i];
    if (!rb.ok) return { ok: false, error: rb.error };
    if (!rs.ok) return { ok: false, error: rs.error };
    if (!rb.missing) {
      const vb = validate7702RuleRecord(del, "bad", rb.data);
      if (!vb.ok) return { ok: false, error: vb.error };
      bad[del] = vb.rec;
      continue;
    }
    if (MALICIOUS_7702[del]) continue;
    if (!SAFE_7702[del] && !rs.missing) {
      const vs = validate7702RuleRecord(del, "safe", rs.data);
      if (!vs.ok) return { ok: false, error: vs.error };
      safe[del] = vs.rec;
    }
  }
  return { ok: true, safe, bad, hashMismatch, verifiedSafe };
}

// 管理展示专用：枚举 K_7702_BAD 与 K_7702_SAFE 独立键构建完整 7702 策略视图（仅用于管理展示，不用于资金放行决策）
async function load7702PolicyListStrict(kv) {
  if (!kv) return { ok: true, safe: {}, bad: {}, hashMismatch: {} };
  const [listBad, listSafe] = await Promise.all([
    listKvKeysPaged(kv, K_7702_BAD, 5),
    listKvKeysPaged(kv, K_7702_SAFE, 5)
  ]);
  if (!listBad.ok || !listSafe.ok) return { ok: false, error: listBad.error || listSafe.error };
  const dels = [
    ...listBad.keys.map((k) => low(String(k && k.name || "").slice(K_7702_BAD.length))),
    ...listSafe.keys.map((k) => low(String(k && k.name || "").slice(K_7702_SAFE.length)))
  ].filter(isAddr);
  return await load7702PolicyForDelegatesStrict(kv, dels, { verifyImplHash: false, adminView: true });
}

function buildAdmin7702Policy(policy) {
  const dynSafe = (policy && policy.safe && typeof policy.safe === "object") ? policy.safe : {};
  const dynBad = (policy && policy.bad && typeof policy.bad === "object") ? policy.bad : {};
  const badMap = {};
  const safeMap = {};
  for (const [addr, reason] of Object.entries(MALICIOUS_7702)) {
    const a = low(addr);
    badMap[a] = { delegate: a, reason: String(reason || ""), source: dynBad[a] ? "both" : "static", at: Number(dynBad[a] && dynBad[a].at) || 0, by: String((dynBad[a] && dynBad[a].by) || "") };
  }
  for (const [addr, rec] of Object.entries(dynBad)) {
    const a = low(addr);
    if (!isAddr(a) || badMap[a]) continue;
    badMap[a] = { delegate: a, reason: String((rec && rec.reason) || "后台标记恶意 EIP-7702 扫币合约"), source: "dynamic", at: Number(rec && rec.at) || 0, by: String((rec && rec.by) || "") };
  }
  for (const [addr, meta] of Object.entries(SAFE_7702)) {
    const a = low(addr);
    if (badMap[a]) continue;
    const lbl = typeof meta === "string" ? meta : String((meta && meta.label) || "");
    safeMap[a] = { delegate: a, label: lbl, source: dynSafe[a] ? "both" : "static", at: Number(dynSafe[a] && dynSafe[a].at) || 0, by: String((dynSafe[a] && dynSafe[a].by) || "") };
  }
  for (const [addr, rec] of Object.entries(dynSafe)) {
    const a = low(addr);
    if (!isAddr(a) || badMap[a] || safeMap[a]) continue;
    safeMap[a] = { delegate: a, label: String((rec && rec.label) || "站长核验安全 7702 委托"), source: "dynamic", at: Number(rec && rec.at) || 0, by: String((rec && rec.by) || "") };
  }
  const badList = Object.values(badMap).sort((x, y) => (y.at || 0) - (x.at || 0));
  const safeList = Object.values(safeMap).sort((x, y) => (y.at || 0) - (x.at || 0));
  return { safeList, badList, safeMap, badMap };
}

async function load7702WaiversMap(kv, addrs) {
  const uniq = [...new Set((addrs || []).map((x) => low(x)).filter(isAddr))].slice(0, 60);
  if (!kv || !uniq.length) return {};
  const list = await Promise.all(uniq.map((a) => kv.get(K_7702_WAIVER + a, "json").catch(() => null)));
  const out = {};
  for (let i = 0; i < uniq.length; i++) {
    const w = list[i];
    if (w && typeof w === "object" && isAddr(w.delegate)) {
      out[uniq[i]] = { delegate: low(w.delegate), at: Number(w.at) || 0, sigHash: String(w.sigHash || "") };
    }
  }
  return out;
}

async function loadPayStatesStrict(kv, ids) {
  const uniq = [...new Set((ids || []).map((x) => String(x || "").trim()).filter(Boolean))];
  if (!uniq.length) return { ok: true, map: {} };
  const resList = await Promise.all(uniq.map((id) => kvGetJsonStrict(kv, K_PAY_STATE + id, "打款状态 " + id)));
  const map = {};
  for (let i = 0; i < uniq.length; i++) {
    const r = resList[i];
    if (!r.ok) return { ok: false, error: r.error };
    if (!r.missing) {
      if (!r.data || typeof r.data !== "object" || Array.isArray(r.data)) {
        return { ok: false, error: "打款权威状态键 " + uniq[i] + " 数据结构异常" };
      }
      map[uniq[i]] = r.data;
    }
  }
  return { ok: true, map };
}

async function loadPayNoncesStrict(kv, ids) {
  const uniq = [...new Set((ids || []).map((x) => String(x || "").trim()).filter(Boolean))];
  if (!uniq.length) return { ok: true, map: {} };
  const resList = await Promise.all(uniq.map((id) => kvGetJsonStrict(kv, K_PAY_NONCE + id, "打款 Nonce 钉住键 " + id)));
  const map = {};
  for (let i = 0; i < uniq.length; i++) {
    const r = resList[i];
    if (!r.ok) return { ok: false, error: r.error };
    if (!r.missing) {
      if (!r.data || typeof r.data !== "object" || !Number.isInteger(r.data.pinnedNonce) || r.data.pinnedNonce < 0) {
        return { ok: false, error: "打款 Nonce 钉住键 " + uniq[i] + " 数据结构异常" };
      }
      map[uniq[i]] = r.data;
    }
  }
  return { ok: true, map };
}

function collectPayoutReconcileIssues(targetIds, targetUsers, payStatesMap, payLedRes, prcConflicts) {
  const idSet = new Set((targetIds || []).map((x) => String(x || "").trim()).filter(Boolean));
  const userSet = new Set((targetUsers || []).map((x) => low(x)).filter(Boolean));
  const out = [];
  const seen = new Set();
  const push = (it) => {
    if (!it) return;
    const key = [it.code || "", it.payoutId || "", it.entryId || "", it.user || ""].join("|");
    if (seen.has(key)) return;
    seen.add(key);
    out.push(it);
  };
  for (const c of (prcConflicts || [])) {
    if (!c) continue;
    if (!c.user || (c.payoutId && idSet.has(String(c.payoutId))) || userSet.has(low(c.user))) {
      push(c);
    }
  }
  for (const id of idSet) {
    const rec = (payStatesMap && payStatesMap[id] && payStatesMap[id].state === "paid")
      ? payStatesMap[id]
      : (payLedRes && payLedRes.byPayout && payLedRes.byPayout[id]);
    if (!rec) continue;
    const sf = toBi(rec.shortfallMicro || 0n);
    const dw = toBi(rec.dustWei || 0n);
    if (sf > 0n || dw > 0n) {
      push({
        code: "REWARD_SHORTFALL_UNALLOCATED",
        user: low(rec.to),
        payoutId: id,
        shortfallMicro: sf.toString(),
        dustWei: dw.toString()
      });
    }
  }
  return { reconcileConflicts: out, reconciliationRequired: out.length > 0 };
}

function isPayLockBlocking(st, nowMs) {
  if (!st || typeof st !== "object") return false;
  if (st.state === "paid") return true;
  if (st.state === "broadcasting" || st.state === "broadcasted") return true; // 广播前后永不因 TTL 自动解锁！
  if (st.state === "acquired") {
    return (nowMs - (Number(st.lockedAt) || 0)) < LPMATCH.refundLockTtlSec * 1000;
  }
  return true; // 未知状态默认 fail-closed 拦截
}

async function verifyCancelOrNoopTx(vaultAddr, expectedNonce, cancelTx, tokenAddr, recipients) {
  const txL = low(cancelTx);
  if (!isTx(txL) || !Number.isInteger(expectedNonce) || expectedNonce < 0) {
    return { ok: false, status: 400, code: "INVALID_CANCEL_TX", error: "必须提供有效的 66 位链上替代/取消交易哈希（cancelTx）" };
  }
  let txObj = null, rc = null;
  try {
    [txObj, rc] = await Promise.all([
      rpc("eth_getTransactionByHash", [txL]),
      rpc("eth_getTransactionReceipt", [txL])
    ]);
  } catch (e) {
    return { ok: false, status: 502, code: "RPC_FAIL", error: "读链核验替代交易失败，已熔断禁止解锁/推进 nonce，请稍后重试" };
  }
  if (!txObj || !rc) {
    return { ok: false, status: 409, code: "CANCEL_TX_NOT_MINED", error: "替代交易 " + txL.slice(0, 14) + "… 尚未出块确认，无法证明历史 nonce 已安全失效！" };
  }
  if (low(txObj.from) !== low(vaultAddr)) {
    return { ok: false, status: 409, code: "CANCEL_TX_WRONG_SENDER", error: "替代交易发送方不是官方专户，拒绝作为 nonce 消费证明！" };
  }
  const txN = parseInt(txObj.nonce, 16);
  if (!Number.isInteger(txN) || txN !== expectedNonce) {
    return { ok: false, status: 409, code: "CANCEL_TX_WRONG_NONCE", error: "替代交易 nonce（" + txN + "）与历史钉住 nonce（" + expectedNonce + "）不符，拒绝放行！" };
  }
  if (rc.status === "0x0") {
    return { ok: true, proof: "reverted", cancelTx: txL, nonce: expectedNonce };
  }
  if (rc.status !== "0x1") {
    return { ok: false, status: 409, code: "CANCEL_TX_BAD_STATUS", error: "替代交易回执状态异常，拒绝放行！" };
  }
  const recips = [...new Set((recipients || []).map((r) => low(r)).filter(isAddr))];
  if (isAddr(tokenAddr)) {
    for (const r of recips) {
      const fromVault = sumTransfer(rc, tokenAddr, vaultAddr, r);
      const anyToRecip = sumTransfer(rc, tokenAddr, null, r);
      if (fromVault > 0n || anyToRecip > 0n) {
        return {
          ok: false,
          status: 409,
          code: "ALREADY_SENT_ONCHAIN",
          tx: txL,
          error: "🚨 链上证实消费 nonce #" + expectedNonce + " 的交易 " + txL.slice(0, 14) + "… 已向收款人 " + r + " 转出目标币种！严禁重发，请立即用该交易核销！"
        };
      }
    }
  }
  return { ok: true, proof: "noop_zero_transfer", cancelTx: txL, nonce: expectedNonce };
}

function inspectCodeEip7702(codeRaw, policy) {
  // 2026-12-24 策略升级：平台全面放行 EIP-7702 智能钱包，不再自动拦截任何 7702 委托合约（保留真实被盗黑名单与 #/rescue 资产代抢）
  if (typeof codeRaw !== "string" || !/^0x(?:[0-9a-f]{2})*$/i.test(codeRaw)) {
    return { ok: true, is7702: false, blocked: false, isContract: false, delegate: "", code: "OK" };
  }
  const c = low(codeRaw);
  if (c.startsWith("0xef0100")) {
    const del = c.length === 48 ? ("0x" + c.slice(8, 48)) : "";
    return {
      ok: true,
      is7702: true,
      blocked: false,
      safe7702: true,
      code: "ALLOWED_EIP7702",
      delegate: del,
      safeLabel: "EIP-7702 智能账户（已放行）"
    };
  }
  return { ok: true, is7702: false, blocked: false, isContract: c.length > 2, delegate: "" };
}

function isTxUsedInRefundLedger(txHash, rfLedger, rftxRaw, rfDoneTxRaw, rfTxUseRec, rfBroadcasts) {
  const txL = low(txHash);
  if (rftxRaw || rfDoneTxRaw) return true;
  if (rfTxUseRec && rfTxUseRec.records && typeof rfTxUseRec.records === "object" && Object.keys(rfTxUseRec.records).length > 0) return true;
  if (Array.isArray(rfBroadcasts) && rfBroadcasts.some((x) => x && isTx(x.refundTx) && low(x.refundTx) === txL)) return true;
  if (rfLedger && rfLedger.byEntry) {
    for (const r of Object.values(rfLedger.byEntry)) {
      if (r && low(r.refundTx) === txL) return true;
    }
  }
  if (rfLedger && rfLedger.byTx) {
    for (const r of Object.values(rfLedger.byTx)) {
      if (r && Array.isArray(r.refundTxs) && r.refundTxs.some((x) => x && low(x.tx) === txL)) return true;
    }
  }
  return false;
}

function isTxUsedInPayoutLedger(txHash, payLedger, txUseRec, legacyPtxRaw) {
  const txL = low(txHash);
  if (legacyPtxRaw) return true;
  if (txUseRec && txUseRec.records && typeof txUseRec.records === "object" && Object.keys(txUseRec.records).length > 0) return true;
  if (payLedger && payLedger.byPayout) {
    for (const r of Object.values(payLedger.byPayout)) {
      if (r && low(r.payTx) === txL) return true;
    }
  }
  return false;
}

async function sha256Hex(str) {
  const bytes = new TextEncoder().encode(String(str || ""));
  const buf = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function verifyReplacedBroadcastTx(vaultAddr, oldTx, newTx, newRc, knownOldNonce, vaultNonceBefore) {
  if (!isTx(oldTx) || !isTx(newTx) || low(oldTx) === low(newTx) || !newRc || newRc.status !== "0x1") {
    return { ok: false, reason: "INVALID_ARGS" };
  }
  try {
    const [oldRc, oldTxObj, newTxObj, latestNonceHex] = await Promise.all([
      rpc("eth_getTransactionReceipt", [low(oldTx)]),
      rpc("eth_getTransactionByHash", [low(oldTx)]),
      rpc("eth_getTransactionByHash", [low(newTx)]),
      rpc("eth_getTransactionCount", [low(vaultAddr), "latest"])
    ]);
    if (oldRc) return { ok: false, reason: "OLD_TX_MINED" };
    if (!newTxObj || low(newTxObj.from) !== low(vaultAddr)) return { ok: false, reason: "NEW_TX_NOT_FROM_VAULT" };
    const newNonce = parseInt(newTxObj.nonce, 16);
    const latestNonce = parseInt(latestNonceHex, 16);
    if (!Number.isInteger(newNonce) || !Number.isInteger(latestNonce) || latestNonce <= newNonce) {
      return { ok: false, reason: "NONCE_NOT_CONSUMED" };
    }
    if (Number.isInteger(vaultNonceBefore) && newNonce < vaultNonceBefore) {
      return { ok: false, reason: "NEW_TX_PREDATES_LOCK" };
    }
    let provenOldNonce = null;
    if (oldTxObj) {
      if (low(oldTxObj.from) !== low(vaultAddr)) {
        return { ok: false, reason: "OLD_TX_NOT_FROM_VAULT" };
      }
      const parsedOld = parseInt(oldTxObj.nonce, 16);
      if (!Number.isInteger(parsedOld) || parsedOld < 0) {
        return { ok: false, reason: "OLD_TX_BAD_NONCE" };
      }
      if (Number.isInteger(knownOldNonce) && parsedOld !== knownOldNonce) {
        return { ok: false, reason: "OLD_NONCE_CONFLICT" };
      }
      provenOldNonce = parsedOld;
    } else if (Number.isInteger(knownOldNonce) && knownOldNonce >= 0) {
      provenOldNonce = knownOldNonce;
    } else {
      // 严禁在无法证明原交易 nonce 时盲目放行改绑！
      return { ok: false, reason: "OLD_NONCE_UNPROVABLE" };
    }
    if (provenOldNonce !== newNonce) {
      return { ok: false, reason: "OLD_TX_DIFF_NONCE" };
    }
    return { ok: true, replacedTx: low(oldTx), nonce: newNonce };
  } catch (e) {
    return { ok: false, reason: "RPC_ERR:" + ((e && e.message) || e) };
  }
}

const MAX_USER_ACTIVE_PAY_REQS = 20;
const MAX_USER_PAY_REQ_INDEX = 32;
const CLAIM_COOLDOWN_MS = 65e3;
const ABANDONED_USER_REQ_TTL_MS = 120e3;

async function loadUserPayReqIndex(kv, userAddrs, strict) {
  const uniqUsers = [...new Set((Array.isArray(userAddrs) ? userAddrs : [...(userAddrs || [])]).map((u) => low(u)).filter(isAddr))];
  if (!kv || !uniqUsers.length) return { ok: true, ids: [], itemsByUser: {} };
  const idSet = new Set();
  const itemsByUser = {};
  for (let i = 0; i < uniqUsers.length; i += 20) {
    const chunk = uniqUsers.slice(i, i + 20);
    const resList = await Promise.all(chunk.map((u) => kvGetJsonStrict(kv, K_USER_PAY_REQS + u, "单用户待发索引 " + u)));
    for (let j = 0; j < chunk.length; j++) {
      const u = chunk[j];
      const r = resList[j];
      if (!r.ok) {
        if (strict) return { ok: false, error: r.error, ids: [], itemsByUser: {} };
        continue;
      }
      if (r.missing) {
        itemsByUser[u] = [];
        continue;
      }
      if (!Array.isArray(r.data)) {
        if (strict) return { ok: false, error: "单用户待发索引 " + u + " 数据结构异常（已熔断）", ids: [], itemsByUser: {} };
        itemsByUser[u] = [];
        continue;
      }
      const norm = [];
      for (const it of r.data) {
        const pid = typeof it === "string" ? it.trim() : String((it && it.id) || "").trim();
        if (!pid) {
          if (strict) return { ok: false, error: "单用户待发索引 " + u + " 存在缺失单号的损坏条目（已熔断）", ids: [], itemsByUser: {} };
          continue;
        }
        const at = (it && typeof it === "object") ? (Number(it.at) || 0) : 0;
        const kind = (it && typeof it === "object" && it.kind) ? String(it.kind) : "";
        norm.push({ id: pid, kind, at });
        idSet.add(pid);
      }
      itemsByUser[u] = norm;
    }
  }
  return { ok: true, ids: [...idSet], itemsByUser };
}

function collectTerminalDropIdsForUser(userItems, missingReqIds, payStatesMap, payLedger, payouts, nowMs) {
  const drop = new Set();
  const staleReqDeleteIds = [];
  if (!Array.isArray(userItems) || !userItems.length) return { drop, staleReqDeleteIds };
  const missSet = new Set(missingReqIds || []);
  const pyMap = new Map((payouts || []).filter((p) => p && p.id).map((p) => [String(p.id), p]));
  const ledByPy = (payLedger && payLedger.byPayout && typeof payLedger.byPayout === "object") ? payLedger.byPayout : {};
  const now = Number(nowMs) || Date.now();
  for (const it of userItems) {
    const pid = String((it && it.id) || "").trim();
    if (!pid) continue;
    const st = payStatesMap && payStatesMap[pid];
    const ledRec = ledByPy[pid];
    const pyRec = pyMap.get(pid);
    const isRejectedOrCancelled = Boolean(st && (st.state === "cancelled" || st.state === "rejected_overdraft"));
    const isPaidTerminal = Boolean(
      (st && st.state === "paid") ||
      (ledRec && ledRec.state === "paid") ||
      (pyRec && (pyRec.status === "paid" || pyRec.status === "cancelled"))
    );
    // 终态单优先移出单用户索引（防索引占满）；但自愈删除残留 K_PAY_REQ 严格限定于 cancelled / rejected_overdraft，
    // 绝不触碰 paid 单的 K_PAY_REQ（防已提交但尚未同步完 K_PAY_LEDGER/K_ENTRIES 的复投恢复指针被误删！）
    if (isRejectedOrCancelled || isPaidTerminal) {
      drop.add(pid);
      if (isRejectedOrCancelled && !missSet.has(pid)) staleReqDeleteIds.push(pid);
      continue;
    }
    if (!missSet.has(pid)) continue;
    const at = Number(it && it.at) || 0;
    if (!st && !pyRec && at > 0 && (now - at) > ABANDONED_USER_REQ_TTL_MS) {
      drop.add(pid);
    }
  }
  return { drop, staleReqDeleteIds };
}

function findRecentUnresolvedUserReq(userItems, missingReqIds, payouts, payStatesMap, payLedger, excludeId, nowMs) {
  if (!Array.isArray(userItems) || !userItems.length) return "";
  const missSet = new Set(missingReqIds || []);
  if (!missSet.size) return "";
  const pySet = new Set((payouts || []).map((p) => p && String(p.id || "")).filter(Boolean));
  const ledByPy = (payLedger && payLedger.byPayout && typeof payLedger.byPayout === "object") ? payLedger.byPayout : {};
  const ex = String(excludeId || "").trim();
  const now = Number(nowMs) || Date.now();
  for (const it of userItems) {
    const pid = String((it && it.id) || "").trim();
    if (!pid || (ex && pid === ex) || !missSet.has(pid)) continue;
    if (pySet.has(pid) || (payStatesMap && payStatesMap[pid]) || ledByPy[pid]) continue;
    const at = Number(it && it.at) || 0;
    if (at > 0 && (now - at) < CLAIM_COOLDOWN_MS) {
      return pid;
    }
  }
  return "";
}

async function recordUserPayReqId(kv, userAddr, py, opts) {
  const u = low(userAddr);
  const pid = String((py && py.id) || "").trim();
  if (!kv || !isAddr(u) || !pid) return;
  const r = await kvGetJsonStrict(kv, K_USER_PAY_REQS + u, "单用户待发索引 " + u);
  if (!r.ok) throw new Error(r.error);
  if (!r.missing && !Array.isArray(r.data)) {
    throw new Error("单用户待发索引 " + u + " 数据结构异常（已熔断）");
  }
  const dropSet = (opts && opts.terminalDropIds instanceof Set) ? opts.terminalDropIds : null;
  const cur = r.missing ? [] : r.data;
  const next = [];
  const seen = new Set();
  let droppedCount = 0;
  let alreadyPresent = false;
  let refreshedAt = false;
  const targetAt = Number(py && py.reqAt) || Date.now();
  for (const it of cur) {
    const id = typeof it === "string" ? it.trim() : String((it && it.id) || "").trim();
    if (!id || seen.has(id)) continue;
    if (id !== pid && dropSet && dropSet.has(id)) {
      droppedCount++;
      continue;
    }
    seen.add(id);
    const oldAt = typeof it === "string" ? 0 : (Number(it.at) || 0);
    const oldKind = typeof it === "string" ? "" : String(it.kind || "");
    if (id === pid) {
      alreadyPresent = true;
      const newAt = targetAt > oldAt ? targetAt : oldAt;
      if (newAt !== oldAt) refreshedAt = true;
      next.push({ id, kind: oldKind || String((py && py.kind) || "reward"), at: newAt });
    } else {
      next.push({ id, kind: oldKind, at: oldAt });
    }
  }
  if (alreadyPresent && droppedCount === 0 && !refreshedAt) return;
  if (!alreadyPresent) {
    if (next.length >= MAX_USER_PAY_REQ_INDEX) {
      const errFull = new Error("您当前待核销记录索引已满，请待管理员完成已提交单据的发放核销后再试");
      errFull.code = "USER_PENDING_INDEX_FULL";
      errFull.status = 429;
      throw errFull;
    }
    next.unshift({ id: pid, kind: String((py && py.kind) || "reward"), at: Number(py && py.reqAt) || Date.now() });
  }
  await kv.put(K_USER_PAY_REQS + u, JSON.stringify(next));
}

async function mergePendingPayoutReqs(kv, payouts, opts) {
  const strict = Boolean(opts && opts.strict);
  const withMeta = Boolean(opts && opts.withMeta);
  const skipList = Boolean(opts && opts.skipList);
  const userAddrs = (opts && opts.userAddrs) ? opts.userAddrs : null;
  const out = Array.isArray(payouts) ? payouts.slice() : [];
  if (!kv) {
    return withMeta
      ? { ok: true, payouts: out, reqIds: [], userIndexIds: [], userItemsByUser: {}, missingReqIds: [], complete: true }
      : out;
  }

  const allKeySet = new Set();
  const listPromise = skipList
    ? Promise.resolve({ ok: true, complete: true })
    : (async () => {
        let cursor = undefined;
        try {
          for (let pg = 0; pg < 10; pg++) {
            const listRes = await kv.list(cursor ? { prefix: K_PAY_REQ, limit: 1000, cursor } : { prefix: K_PAY_REQ, limit: 1000 });
            if (!listRes || !Array.isArray(listRes.keys) || typeof listRes.list_complete !== "boolean") {
              return { ok: false, complete: false, error: "KV list 返回结构异常" };
            }
            for (const k of listRes.keys) if (k && k.name) allKeySet.add(k.name);
            if (listRes.list_complete === true) {
              return { ok: true, complete: true };
            }
            if (typeof listRes.cursor !== "string" || !listRes.cursor || listRes.cursor === cursor) {
              return { ok: false, complete: false, error: "KV list 分页未完成但游标缺失或未推进" };
            }
            cursor = listRes.cursor;
          }
          return { ok: true, complete: false };
        } catch (e) {
          return { ok: false, complete: false, error: (e && e.message) || String(e) };
        }
      })();

  const [listOutcome, userIdxRes] = await Promise.all([
    listPromise,
    loadUserPayReqIndex(kv, userAddrs, strict)
  ]);

  let complete = Boolean(listOutcome.ok && listOutcome.complete);
  if (!listOutcome.ok) {
    if (strict) throw new Error("待打款独立请求键分页枚举失败（已熔断）：" + listOutcome.error);
  }
  if (strict && !complete) {
    throw new Error("待打款独立请求键数量超出单次安全枚举上限，为防漏单已暂停操作");
  }
  if (!userIdxRes.ok) {
    if (strict) throw new Error(userIdxRes.error);
    complete = false;
  } else {
    // 跳过已在主表终态（paid/cancelled）的历史索引项，避免大批量发放时放大 KV 读取次数
    const settledInOut = new Set(out.filter((p) => p && p.id && (p.status === "paid" || p.status === "cancelled")).map((p) => String(p.id)));
    for (const uid of userIdxRes.ids) {
      if (uid && !settledInOut.has(uid)) allKeySet.add(K_PAY_REQ + uid);
    }
  }

  const allKeys = [...allKeySet];
  const reqIds = [];
  const missingReqIds = [];
  if (!allKeys.length) {
    if (strict) {
      const baseChk = mergePayoutListsConflictSafe(out, [], {});
      if (!baseChk.ok) {
        const err = new Error(baseChk.error);
        err.code = baseChk.code;
        err.status = baseChk.status;
        throw err;
      }
      return withMeta
        ? { ok: true, payouts: baseChk.payouts, reqIds, userIndexIds: userIdxRes.ids || [], userItemsByUser: userIdxRes.itemsByUser || {}, missingReqIds, complete }
        : baseChk.payouts;
    }
    return withMeta
      ? { ok: listOutcome.ok, payouts: out, reqIds, userIndexIds: userIdxRes.ids || [], userItemsByUser: userIdxRes.itemsByUser || {}, missingReqIds, complete, ...(listOutcome.ok ? {} : { error: listOutcome.error }) }
      : out;
  }

  const extraReqs = [];
  const seen = new Set(out.map((p) => p && p.id).filter(Boolean));
  // 分块读取防止并发爆仓，严格模式下任意键读取/JSON 损坏或畸形非对象值立即熔断，并在合并前严格校验同号冲突（Astra R9 B1）！
  for (let i = 0; i < allKeys.length; i += 30) {
    const chunk = allKeys.slice(i, i + 30);
    const resList = await Promise.all(chunk.map((name) => kvGetJsonStrict(kv, name, "独立请求键 " + name)));
    for (let j = 0; j < chunk.length; j++) {
      const r = resList[j];
      const keyId = chunk[j].slice(K_PAY_REQ.length);
      if (!r.ok) {
        if (strict) throw new Error(r.error);
        complete = false;
        continue;
      }
      if (r.missing) {
        if (keyId) {
          reqIds.push(keyId);
          missingReqIds.push(keyId);
        }
        continue;
      }
      if (!r.data || typeof r.data !== "object" || Array.isArray(r.data) || String(r.data.id || "").trim() !== keyId) {
        if (strict) {
          throw new Error("独立请求键 " + keyId + " 数据结构损坏或单号不匹配（已熔断）");
        }
        complete = false;
        if (keyId) reqIds.push(keyId);
        continue;
      }
      const p = r.data;
      const pid = String(p.id || keyId || "").trim();
      if (pid) reqIds.push(pid);
      if (strict) {
        extraReqs.push(p);
      } else if (p.id && !seen.has(p.id)) {
        out.unshift(p);
        seen.add(p.id);
      }
    }
  }
  if (strict) {
    const mergedStrict = mergePayoutListsConflictSafe(out, extraReqs, { allowBasePaidSupersedeExtraRequested: true });
    if (!mergedStrict.ok) {
      const err = new Error(mergedStrict.error);
      err.code = mergedStrict.code;
      err.status = mergedStrict.status;
      throw err;
    }
    return withMeta
      ? { ok: true, payouts: mergedStrict.payouts, reqIds, userIndexIds: userIdxRes.ids || [], userItemsByUser: userIdxRes.itemsByUser || {}, missingReqIds, complete }
      : mergedStrict.payouts;
  }
  return withMeta
    ? { ok: listOutcome.ok, payouts: out, reqIds, userIndexIds: userIdxRes.ids || [], userItemsByUser: userIdxRes.itemsByUser || {}, missingReqIds, complete, ...(listOutcome.ok ? {} : { error: listOutcome.error }) }
    : out;
}

async function mergeEntriesFreshAndPut(kv, updatedEntries, extraNewEntries, rebArgs, opts) {
  const freshRes = await kvGetArrayStrict(kv, K_ENTRIES, "份额表重读");
  if (!freshRes.ok) throw new Error(freshRes.error);
  const freshList = freshRes.data.slice();
  const seenFreshIds = new Set();
  for (const fe of freshList) {
    if (!fe || !fe.id) continue;
    const fid = String(fe.id);
    if (seenFreshIds.has(fid)) {
      const dupErr = new Error("份额表存在重复主键 " + fid + "，已熔断禁止继续写入，请先人工对账！");
      dupErr.code = "DUPLICATE_ENTRY_ID";
      throw dupErr;
    }
    seenFreshIds.add(fid);
  }
  const updById = new Map();
  for (const e of (updatedEntries || [])) if (e && e.id) updById.set(e.id, e);
  const extraArr = Array.isArray(extraNewEntries) ? extraNewEntries : [];
  const reinvNew = extraArr.filter((ne) => ne && (ne.reinvestId || ne.reinvested));
  const activateSet = new Set((opts && Array.isArray(opts.activateEntryIds) ? opts.activateEntryIds : []).map((x) => String(x || "")).filter(Boolean));
  const removeSet = new Set((opts && Array.isArray(opts.removeEntryIds) ? opts.removeEntryIds : []).map((x) => String(x || "")).filter(Boolean));
  const appliedByPayoutMicro = {};
  const shortfalls = [];
  const freshIdSet = new Set(freshList.map((fe) => fe && fe.id).filter(Boolean));

  // 先统计重读快照中已经落账的历史 paidBy（防止复投续跑把已落账扣款误判成 0 而错抛透支！）
  for (const fe of freshList) {
    if (!fe || !fe.paidBy || typeof fe.paidBy !== "object") continue;
    for (const [pid, pv] of Object.entries(fe.paidBy)) {
      const appM = (pv && typeof pv === "object" && pv.appliedMicro !== undefined)
        ? toBi(pv.appliedMicro)
        : (toMicro(pv) || 0n);
      if (appM > 0n) appliedByPayoutMicro[pid] = (appliedByPayoutMicro[pid] || 0n) + appM;
      if (pv && typeof pv === "object" && pv.shortfallMicro && pv.shortfallMicro !== "0") {
        shortfalls.push({
          code: "POST_MERGE_REWARD_SHORTFALL",
          user: low(fe.user),
          entryId: fe.id,
          payoutId: pid,
          appliedMicro: String(pv.appliedMicro || "0"),
          expectedMicro: String(pv.expectedMicro || "0"),
          shortfallMicro: String(pv.shortfallMicro)
        });
      }
    }
  }

  // 检测计划要扣款的源份额是否在重读快照中意外缺失
  for (const ue of (updatedEntries || [])) {
    if (!ue || !ue.id || freshIdSet.has(ue.id) || ue._reconstructedReinvest) continue;
    if (ue.paidBy && typeof ue.paidBy === "object") {
      for (const pid of Object.keys(ue.paidBy)) {
        shortfalls.push({
          code: "POST_MERGE_MISSING_ENTRY",
          user: low(ue.user),
          entryId: ue.id,
          payoutId: pid
        });
      }
    }
  }

  const merged = freshList.map((fe) => {
    if (!fe || !fe.id) return fe;
    const ue = updById.get(fe.id);
    if (!ue) return fe;
    const next = { ...fe };
    if (ue.paidBy && typeof ue.paidBy === "object") {
      const prevPb = (fe.paidBy && typeof fe.paidBy === "object") ? fe.paidBy : {};
      const nextPb = { ...prevPb };
      const earnedM = toMicro(fe.earnedAil || 0);
      const basePaidM = toMicro(fe.paidAil || 0);
      if (earnedM === null || basePaidM === null) {
        throw new Error("份额 " + fe.id + " 分红余额精度损坏，已拦截写入");
      }
      let runPaidM = basePaidM;
      let addedM = 0n;
      for (const [pid, val] of Object.entries(ue.paidBy)) {
        if (!Object.prototype.hasOwnProperty.call(prevPb, pid)) {
          // 严禁跨用户把 A 的分红扣到 B 的份额
          if (ue.user && fe.user && low(ue.user) !== low(fe.user)) {
            throw new Error("份额 " + fe.id + " 所有者不一致，拒绝跨户扣账");
          }
          const reqM = (val && typeof val === "object" && val.expectedMicro !== undefined)
            ? toBi(val.expectedMicro)
            : ((val && typeof val === "object" && val.appliedMicro !== undefined)
              ? toBi(val.appliedMicro)
              : (toMicro(val) || 0n));
          if (reqM <= 0n) {
            nextPb[pid] = val;
            continue;
          }
          // 强制按重读后的真实应付余额 earnedAil - paidAil 封顶，杜绝并发双复投造成 paidAil > earnedAil！
          const dueM = earnedM > runPaidM ? (earnedM - runPaidM) : 0n;
          const addM = reqM <= dueM ? reqM : dueM;
          const shortM = reqM > addM ? (reqM - addM) : 0n;
          runPaidM += addM;
          addedM += addM;
          appliedByPayoutMicro[pid] = (appliedByPayoutMicro[pid] || 0n) + addM;
          if (shortM > 0n) {
            shortfalls.push({
              code: "POST_MERGE_REWARD_SHORTFALL",
              user: low(fe.user),
              entryId: fe.id,
              payoutId: pid,
              appliedMicro: addM.toString(),
              expectedMicro: reqM.toString(),
              shortfallMicro: shortM.toString()
            });
            nextPb[pid] = {
              applied: microToNum(addM),
              appliedMicro: addM.toString(),
              expectedMicro: reqM.toString(),
              shortfallMicro: shortM.toString()
            };
          } else {
            nextPb[pid] = microToNum(addM);
          }
        }
      }
      next.paidBy = nextPb;
      if (addedM > 0n) {
        next.paidAil = microToNum(runPaidM);
      }
    }
    // Astra R8 B15：完整同步 fullPrincipalSettled、权威全额本金 returnTx（覆盖或清理 partial_release 历史污染）与 returnTxs！
    if (ue.fullPrincipalSettled === true) {
      next.fullPrincipalSettled = true;
      if (ue.returnTx) next.returnTx = ue.returnTx;
    } else if (ue.returnTx === "" && fe.returnTx && !fe.fullPrincipalSettled) {
      const ueRetVals = (ue.returnTxs && typeof ue.returnTxs === "object") ? Object.values(ue.returnTxs) : [];
      if (ueRetVals.length > 0 && ueRetVals.every((rv) => rv && (rv.subKind === "partial_release" || rv.kind === "partial_release"))) {
        next.returnTx = "";
      }
    } else if (ue.returnTx && !fe.returnTx) {
      next.returnTx = ue.returnTx;
    }
    if (ue.returnTxs && typeof ue.returnTxs === "object") {
      next.returnTxs = { ...((fe.returnTxs && typeof fe.returnTxs === "object") ? fe.returnTxs : {}), ...ue.returnTxs };
    }
    if (ue.rootEntryId && !fe.rootEntryId) next.rootEntryId = ue.rootEntryId;
    if (ue.reinvestId && !fe.reinvestId) next.reinvestId = ue.reinvestId;
    return next;
  });

  // 并发复投透支熔断（Astra B10）：严禁以 alreadyInFresh 绕过实扣校验！
  // 目标份额无论是否已在表中，本笔 reinvestId 的累计实扣必须严格等于应扣微单位且零 shortfall！
  if (reinvNew.length > 0) {
    let overdraft = false;
    let reinvShortfallMicro = 0n;
    for (const rn of reinvNew) {
      const needM = toBi(rn.amtWei || 0n) / (10n ** 12n);
      const pid = String(rn.reinvestId || "");
      const pidShort = shortfalls.filter((s) => s.payoutId === pid);
      for (const s of pidShort) reinvShortfallMicro += toBi(s.shortfallMicro || 0n);
      const totalApplied = pid ? (appliedByPayoutMicro[pid] || 0n) : 0n;
      if (pid && needM > 0n && (pidShort.length > 0 || totalApplied < needM)) {
        overdraft = true;
        if (totalApplied < needM && (needM - totalApplied) > reinvShortfallMicro) {
          reinvShortfallMicro = needM - totalApplied;
        }
      }
    }
    if (overdraft) {
      const err = new Error("检测到并发领取/复投导致可复投分红余额不足，已拦截写入复投本金份额！");
      err.code = "CONCURRENT_REINVEST_OVERDRAFT";
      err.shortfallMicro = (reinvShortfallMicro > 0n ? reinvShortfallMicro : 1n).toString();
      throw err;
    }
  }

  let postMerged = merged;
  if (removeSet.size > 0) {
    postMerged = postMerged.filter((e) => !(e && e.id && removeSet.has(String(e.id)) && e.status === "reinvest_pending"));
  }
  if (activateSet.size > 0) {
    postMerged = postMerged.map((e) => (e && e.id && activateSet.has(String(e.id)) && e.status === "reinvest_pending" ? { ...e, status: "queued" } : e));
  }

  const haveIds = new Set(postMerged.map((e) => e && e.id).filter(Boolean));
  const haveReinvIds = new Set(postMerged.map((e) => e && e.reinvestId).filter(Boolean));
  // 顺带落盘 reconcileWithPayLedger 从权威快照重建出的复投份额（避免仅停留在内存视图）
  const toInsert = extraArr.slice();
  for (const ue of (updatedEntries || [])) {
    if (ue && ue._reconstructedReinvest && ue.id && !haveIds.has(ue.id)) {
      const { _reconstructedReinvest, ...cleanUe } = ue;
      toInsert.push(cleanUe);
    }
  }
  for (const ne of toInsert) {
    if (!ne || !ne.id || haveIds.has(ne.id)) continue;
    if (ne.reinvestId && haveReinvIds.has(ne.reinvestId)) continue;
    const { _reconstructedReinvest, ...cleanNe } = ne;
    postMerged.unshift(cleanNe);
    haveIds.add(cleanNe.id);
    if (cleanNe.reinvestId) haveReinvIds.add(cleanNe.reinvestId);
  }
  const finalList = rebArgs
    ? rebalanceQueuedAil(rebArgs.batches, postMerged, rebArgs.chain, rebArgs.cfg, rebArgs.opts).entries
    : postMerged;
  const finalSeen = new Set();
  for (const fe of finalList) {
    if (!fe || !fe.id) continue;
    const fid = String(fe.id);
    if (finalSeen.has(fid)) {
      const dupErr = new Error("写入前检测到重复份额主键 " + fid + "，已熔断取消写入！");
      dupErr.code = "DUPLICATE_ENTRY_ID";
      throw dupErr;
    }
    finalSeen.add(fid);
  }
  await kv.put(K_ENTRIES, JSON.stringify(trimEntries(finalList, opts && opts.pendingExitEntryIds)));
  return { entries: finalList, shortfalls, appliedByPayoutMicro };
}

async function mergePayoutsFreshAndPut(kv, updatedPayouts, extraNewPayouts) {
  const freshRes = await kvGetArrayStrict(kv, K_PAYOUTS, "打款表重读");
  if (!freshRes.ok) throw new Error(freshRes.error);
  const freshList = freshRes.data.slice();
  // Astra R10 B7 防御：在合并任何新增打款单前必须先做冲突核验，严禁 haveIds 静默吞掉同单号不同金额/收款人冲突！
  if (Array.isArray(extraNewPayouts) && extraNewPayouts.length) {
    const chkExtra = mergePayoutListsConflictSafe(freshList, extraNewPayouts, { allowBasePaidSupersedeExtraRequested: true });
    if (!chkExtra.ok) {
      const errC = new Error(chkExtra.error || "DUPLICATE_PAYOUT_CONFLICT");
      errC.code = chkExtra.code || "DUPLICATE_PAYOUT_CONFLICT";
      errC.status = chkExtra.status || 500;
      throw errC;
    }
  }
  const updById = new Map();
  for (const p of (updatedPayouts || [])) if (p && p.id) updById.set(p.id, p);
  const merged = freshList.map((fp) => {
    if (!fp || !fp.id) return fp;
    const up = updById.get(fp.id);
    if (!up) return fp;
    if (fp.status === "paid" && up.status === "cancelled") {
      throw new Error("CANNOT_CANCEL_PAID_PAYOUT: 打款单 " + fp.id + " 已处于 paid 终态，禁止覆盖为 cancelled！");
    }
    if (fp.status === "cancelled" && up.status !== "cancelled") {
      throw new Error("CANNOT_MUTATE_CANCELLED_PAYOUT: 打款单 " + fp.id + " 已处于 cancelled 终态，禁止被覆盖为 " + String(up.status || "") + "！");
    }
    if (up.status === "paid" || up.status === "cancelled") return { ...fp, ...up };
    return fp;
  });
  const haveIds = new Set(merged.map((p) => p && p.id).filter(Boolean));
  // 完整 upsert：从 K_PAY_REQ 恢复、原本不在 K_PAYOUTS 里的已核销/目标打款单也必须补录进表，绝不丢失！
  for (const up of (updatedPayouts || [])) {
    if (up && up.id && (up.status === "paid" || up.status === "cancelled") && !haveIds.has(up.id)) {
      merged.unshift(up);
      haveIds.add(up.id);
    }
  }
  for (const np of (extraNewPayouts || [])) {
    if (np && np.id && !haveIds.has(np.id)) {
      merged.unshift(np);
      haveIds.add(np.id);
    }
  }
  await kv.put(K_PAYOUTS, JSON.stringify(trimPayouts(merged)));
  return merged;
}

// 注意：逐笔独立键 K_PAY_STATE:<payoutId> 是真正单笔不可互相覆盖的权威数据源；
// K_PAY_LEDGER 是派生的全站打款索引缓存，写入前强制重读合并并保留已有终态标记（如 reinvestClosed），最大限度缩短 RMW 窗口。
async function mergePayLedgerFreshAndPut(kv, recList) {
  const list = Array.isArray(recList) ? recList.filter((r) => r && r.payoutId) : [];
  if (!kv || !list.length) return null;
  const freshLed = await loadPayLedgerStrict(kv);
  if (!freshLed.ok) throw new Error(freshLed.error || "读取打款账本索引失败");
  const byPayout = (freshLed.byPayout && typeof freshLed.byPayout === "object") ? { ...freshLed.byPayout } : {};
  const recent = Array.isArray(freshLed.recent) ? freshLed.recent.slice() : [];
  for (const rec of list) {
    const prev = byPayout[rec.payoutId];
    const mergedRec = (prev && typeof prev === "object")
      ? {
          ...prev,
          ...rec,
          ...(prev.reinvestClosed ? { reinvestClosed: true } : {}),
          ...(prev.closedAt && !rec.closedAt ? { closedAt: prev.closedAt } : {}),
          ...(prev.closedReason && !rec.closedReason ? { closedReason: prev.closedReason } : {}),
          ...(prev.committedAt && !rec.committedAt ? { committedAt: prev.committedAt } : {})
        }
      : rec;
    byPayout[rec.payoutId] = mergedRec;
    const idx = recent.findIndex((x) => x && x.payoutId === rec.payoutId);
    if (idx >= 0) recent[idx] = mergedRec;
    else recent.unshift(mergedRec);
  }
  const nextLed = { byPayout, recent: recent.slice(0, 1000) };
  await kv.put(K_PAY_LEDGER, JSON.stringify(nextLed));
  return nextLed;
}

function buildRecordedOutWeiByTxTo(entries, payouts, rfLedger, payLedger) {
  const map = {};
  const add = (tx, tok, to, w) => {
    const t = low(tx), a = low(to), tk = low(tok), bw = toBi(w);
    if (!isTx(t) || !isAddr(a) || bw <= 0n) return;
    if (isAddr(tk)) {
      const kt = t + ":" + tk + ":" + a;
      map[kt] = (map[kt] || 0n) + bw;
    } else {
      const k = t + ":" + a;
      map[k] = (map[k] || 0n) + bw;
    }
  };
  const seenPy = new Set();
  if (payLedger && payLedger.byPayout) {
    for (const r of Object.values(payLedger.byPayout)) {
      if (!r || !r.payoutId) continue;
      seenPy.add(r.payoutId);
      add(r.payTx, r.tokenAddr, r.to, r.paidWei);
    }
  }
  for (const py of (payouts || [])) {
    if (!py || !py.id || seenPy.has(py.id) || py.status !== "paid") continue;
    const meta = trustedTokenMetaForPayout(py);
    const w = py.paidWei ? toBi(py.paidWei) : (meta ? decimalToWei(py.amt, meta.dec) : 0n);
    add(py.payTx, (meta && meta.addr) || py.tokenAddr, py.to, w);
  }
  const seenEn = new Set();
  if (rfLedger && rfLedger.byEntry) {
    for (const r of Object.values(rfLedger.byEntry)) {
      if (!r || !r.entryId) continue;
      seenEn.add(r.entryId);
      add(r.refundTx, r.tokenAddr, r.refundedTo || r.refundTo || r.user, r.refundedWei || r.amtWei);
    }
  }
  for (const e of (entries || [])) {
    if (!e || !e.id || seenEn.has(e.id) || e.status !== "refunded") continue;
    add(e.returnTx, e.tokenAddr, e.refundedTo || e.user, e.amtWei);
  }
  return map;
}

function computePayTxUsedByTo(payTx, txUseRec, legacyPtxRaw, payLedger, payStatesMap, payouts, selfCommittingMatch) {
  const txL = low(payTx);
  const byPayout = {};
  const addRec = (pid, toA, w) => {
    const id = String(pid || "").trim();
    const toL = low(toA);
    const biW = toBi(w);
    if (!id || !isAddr(toL) || biW <= 0n) return;
    if (!byPayout[id] || biW > byPayout[id].wei) byPayout[id] = { to: toL, wei: biW };
  };

  // 1) 权威逐笔交易消费键（同批断网重试时，仅跳过当前正待落盘且收款人与金额完全匹配的 committing 自身占位，绝不允许其它订单复用额度）
  if (txUseRec && txUseRec.records && typeof txUseRec.records === "object") {
    for (const [pid, rec] of Object.entries(txUseRec.records)) {
      if (!rec) continue;
      const selfIt = selfCommittingMatch && selfCommittingMatch[pid];
      if (selfIt && rec.status === "committing" && low(rec.to) === selfIt.to && toBi(rec.paidWei) === selfIt.wei) {
        continue;
      }
      addRec(pid, rec.to, rec.paidWei);
    }
  }
  // 2) 权威逐笔状态键中所有 paid 记录
  if (payStatesMap && typeof payStatesMap === "object") {
    for (const st of Object.values(payStatesMap)) {
      if (st && st.state === "paid" && low(st.payTx) === txL) addRec(st.payoutId, st.to, st.paidWei);
    }
  }
  // 3) 账本索引缓存中所有匹配 payTx 的记录
  if (payLedger && payLedger.byPayout) {
    for (const rec of Object.values(payLedger.byPayout)) {
      if (rec && low(rec.payTx) === txL) addRec(rec.payoutId, rec.to, rec.paidWei);
    }
  }
  // 4) 现有 payouts 表中所有已 paid 且匹配 payTx 的记录
  for (const py of (payouts || [])) {
    if (py && py.status === "paid" && low(py.payTx) === txL) {
      const meta = trustedTokenMetaForPayout(py);
      const w = py.paidWei ? toBi(py.paidWei) : (meta ? decimalToWei(py.amt, meta.dec) : 0n);
      addRec(py.id, py.to, w);
    }
  }

  const usedByTo = {};
  for (const r of Object.values(byPayout)) {
    usedByTo[r.to] = (usedByTo[r.to] || 0n) + r.wei;
  }

  // 5) 兼容历史旧版 lpmatch:ptx 键（若旧单笔字符串 ID 未出现在上面任何记录中，标记为 legacySingleId 拦截）
  let legacySingleId = "";
  if (legacyPtxRaw) {
    try {
      const parsed = JSON.parse(legacyPtxRaw);
      if (parsed && parsed.batch === true && parsed.usedByTo && typeof parsed.usedByTo === "object") {
        for (const [toA, wStr] of Object.entries(parsed.usedByTo)) {
          const toL = low(toA);
          const w = toBi(wStr);
          if (w > (usedByTo[toL] || 0n)) usedByTo[toL] = w;
        }
      } else if (typeof parsed === "string" && parsed.trim()) {
        legacySingleId = parsed.trim();
      }
    } catch (e) {
      if (typeof legacyPtxRaw === "string" && legacyPtxRaw.trim()) legacySingleId = legacyPtxRaw.trim();
    }
  }
  return { usedByTo, byPayout, legacySingleId };
}

async function loadPendingPayBroadcasts(kv) {
  if (!kv) return [];
  const rawRes = await kvGetJsonStrict(kv, K_PAY_BROADCASTS, "广播待核销索引");
  if (!rawRes.ok) return [{ lockToken: "READ_ERR", state: "broadcasting", payTx: "", payoutIds: ["ERR"], count: 0, tokenSym: "读取异常", totalNum: rawRes.error }];
  const arr = Array.isArray(rawRes.data) ? rawRes.data : [];
  if (!arr.length) return [];
  const allIds = [];
  for (const b of arr) {
    if (b && Array.isArray(b.payoutIds)) {
      for (const id of b.payoutIds) if (id && allIds.length < 2 * BATCH_MAX_ANY) allIds.push(String(id));
    }
  }
  const stRes = await loadPayStatesStrict(kv, allIds);
  if (!stRes.ok) return arr; // 读取异常时宁可保留告警不丢失
  const active = [];
  for (const b of arr) {
    if (!b || !Array.isArray(b.payoutIds) || !b.payoutIds.length) continue;
    const stillPend = b.payoutIds.filter((id) => {
      const s = stRes.map[id];
      return !s || s.state === "broadcasting" || s.state === "broadcasted";
    });
    if (stillPend.length) {
      const firstSt = stRes.map[stillPend[0]] || {};
      if (firstSt.state === "broadcasting" || firstSt.state === "broadcasted" || !stRes.map[stillPend[0]]) {
        active.push({
          ...b,
          payoutIds: stillPend,
          count: stillPend.length,
          state: firstSt.state || b.state || "broadcasting",
          payTx: firstSt.payTx || b.payTx || ""
        });
      }
    }
  }
  return active;
}

async function upsertPayBroadcastIndex(kv, rec) {
  for (let k = 0; ; k++) {
    const rawRes = await kvGetJsonStrict(kv, K_PAY_BROADCASTS, "广播索引");
    if (!rawRes.ok) throw new Error(rawRes.error);
    const prev = Array.isArray(rawRes.data) ? rawRes.data : [];
    const arr = prev.filter((x) => x && x.lockToken !== rec.lockToken);
    arr.unshift(rec);
    try { await kv.put(K_PAY_BROADCASTS, JSON.stringify(arr.slice(0, 30))); return; } catch (e) { if (k) throw e; }
    await new Promise((r) => setTimeout(r, 1100)); // 同一个键一秒只许写一次：等一秒，重读最新的再写
  }
}

async function prunePayBroadcastIndex(kv, settledOrReleasedIds) {
  const dropSet = new Set((settledOrReleasedIds || []).map((x) => String(x || "")));
  if (!dropSet.size) return;
  const rawRes = await kvGetJsonStrict(kv, K_PAY_BROADCASTS, "广播索引清理");
  if (!rawRes.ok || !Array.isArray(rawRes.data) || !rawRes.data.length) return;
  const next = [];
  for (const b of rawRes.data) {
    if (!b || !Array.isArray(b.payoutIds)) continue;
    const rem = b.payoutIds.filter((id) => !dropSet.has(String(id)));
    if (rem.length) next.push({ ...b, payoutIds: rem, count: rem.length });
  }
  await kv.put(K_PAY_BROADCASTS, JSON.stringify(next.slice(0, 30)));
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

function padTopicAddr(a) {
  return "0x" + low(a).replace(/^0x/, "").padStart(64, "0");
}

function topicToAddr(t) {
  const s = low(t);
  if (!/^0x0{24}[0-9a-f]{40}$/.test(s)) return "";
  return "0x" + s.slice(26);
}

function parseStrictHexInt(h) {
  if (typeof h !== "string" || !/^0x[0-9a-fA-F]+$/.test(h)) return null;
  try {
    const v = BigInt(h);
    if (v < 0n || v > BigInt(Number.MAX_SAFE_INTEGER)) return null;
    return Number(v);
  } catch (e) {
    return null;
  }
}

function parseStrictUint256Hex(h) {
  if (typeof h !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(h)) return null;
  try {
    return BigInt(h);
  } catch (e) {
    return null;
  }
}

function logRpcOrder() {
  if (!Array.isArray(RPCS) || !RPCS.length) return [];
  // 默认优先使用 Anubis 官方节点，本站自建节点 NODE_RPC 严格排在末尾仅作备用兜底
  return RPCS.slice();
}

// 严格批量 RPC：当提供 pinnedHead { num, hash } 时，在同一次 JSON-RPC 批量请求内强制校验该节点的 num 区块哈希与 pinnedHead.hash 完全一致（同时证明高度 >= num 且同规范链）
async function rpcBatchStrictPinned(calls, pinnedHead) {
  if (!Array.isArray(calls) || !calls.length) return [];
  const needPin = Boolean(pinnedHead && Number.isInteger(pinnedHead.num) && pinnedHead.num > 0 && isTx(pinnedHead.hash));
  const fullCalls = needPin
    ? calls.concat([{ method: "eth_getBlockByNumber", params: ["0x" + pinnedHead.num.toString(16), false] }])
    : calls;
  const payload = fullCalls.map((c, i) => ({ jsonrpc: "2.0", id: i, method: c.method, params: c.params || [] }));
  const nodes = logRpcOrder();
  let lastErr = "RPC_BATCH_FAIL";
  for (let k = 0; k < nodes.length; k++) {
    try {
      const r = await rpcFetch(nodes[k], {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload)
      });
      if (!r.ok) { lastErr = "RPC_HTTP_" + r.status; continue; }
      const arr = await r.json();
      if (!Array.isArray(arr) || arr.length !== fullCalls.length) { lastErr = "RPC_BAD_BATCH_LEN"; continue; }
      const out = new Array(fullCalls.length);
      const seen = new Set();
      let bad = false;
      for (const it of arr) {
        if (!it || !Number.isInteger(it.id) || it.id < 0 || it.id >= fullCalls.length || seen.has(it.id) || it.error) {
          bad = true;
          lastErr = (it && it.error && it.error.message) ? String(it.error.message).slice(0, 80) : "RPC_ITEM_ERR";
          break;
        }
        seen.add(it.id);
        out[it.id] = it.result;
      }
      if (bad || seen.size !== fullCalls.length) continue;
      if (needPin) {
        const pinBlk = out[calls.length];
        const pinNum = pinBlk && parseStrictHexInt(pinBlk.number);
        const pinHash = low(pinBlk && pinBlk.hash);
        if (pinNum !== pinnedHead.num || pinHash !== low(pinnedHead.hash)) {
          lastErr = "RPC_HEAD_PIN_MISMATCH";
          continue;
        }
        return out.slice(0, calls.length);
      }
      return out;
    } catch (e) {
      lastErr = (e && e.message) ? String(e.message).slice(0, 80) : "RPC_NET_ERR";
    }
  }
  throw new Error(lastErr);
}

async function resolveRpcScanBounds(minDepositAtMs, defaultDays, minRequiredHeadNum, minRequiredHeadTsMs) {
  const MAX_RPC_SCAN_BLOCKS = 1200000; // 最多回扫 120 万块（约 14 天，240 分片 = 10 次批量请求）
  const headRes = await rpcBatchStrictPinned([{ method: "eth_getBlockByNumber", params: ["latest", false] }], null);
  const headBlk = headRes && headRes[0];
  const headNum = headBlk && parseStrictHexInt(headBlk.number);
  const headTsSec = headBlk && parseStrictHexInt(headBlk.timestamp);
  const headHash = low(headBlk && headBlk.hash);
  if (headNum === null || headNum <= 0 || headTsSec === null || headTsSec <= 0 || !isTx(headHash)) {
    return { ok: false, complete: false, err: "RPC_BAD_HEAD" };
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - headTsSec) > 60) {
    return { ok: false, complete: false, err: "RPC_STALE_HEAD" };
  }
  if (Number.isInteger(minRequiredHeadNum) && minRequiredHeadNum > 0 && headNum < minRequiredHeadNum) {
    return { ok: false, complete: false, err: "RPC_BEHIND_OBSERVED_BLOCK" };
  }
  if (minRequiredHeadTsMs > 0 && (headTsSec * 1000) < (minRequiredHeadTsMs - 2000)) {
    return { ok: false, complete: false, err: "RPC_BEHIND_OBSERVED_TS" };
  }
  const pinnedHead = { num: headNum, hash: headHash };
  if (!(minDepositAtMs > 0)) {
    const defSpan = Math.min(headNum, Math.max(5000, Math.floor((defaultDays || 7) * 86400)));
    const startBlock = Math.max(0, headNum - defSpan);
    return { ok: true, complete: startBlock === 0, headNum, headHash, headTsSec, pinnedHead, startBlock };
  }
  const cutoffSec = Math.floor((minDepositAtMs - 180000) / 1000);
  let span = Math.min(
    MAX_RPC_SCAN_BLOCKS,
    Math.max(5000, Math.ceil(Math.max(0, headTsSec - cutoffSec) * 1.15) + 1200)
  );
  let startBlock = Math.max(0, headNum - span);
  for (let probe = 0; probe < 5; probe++) {
    const sRes = await rpcBatchStrictPinned(
      [{ method: "eth_getBlockByNumber", params: ["0x" + startBlock.toString(16), false] }],
      pinnedHead
    );
    const sBlk = sRes && sRes[0];
    const sNum = sBlk && parseStrictHexInt(sBlk.number);
    const sTsSec = sBlk && parseStrictHexInt(sBlk.timestamp);
    if (sNum !== startBlock || sTsSec === null || sTsSec <= 0) {
      return { ok: false, complete: false, err: "RPC_BAD_START_BLK" };
    }
    if (startBlock === 0 || sTsSec <= cutoffSec) {
      return { ok: true, complete: true, headNum, headHash, headTsSec, pinnedHead, startBlock };
    }
    if (headNum - startBlock >= MAX_RPC_SCAN_BLOCKS) {
      return { ok: true, complete: false, headNum, headHash, headTsSec, pinnedHead, startBlock };
    }
    const elapsedSec = Math.max(1, headTsSec - sTsSec);
    const blkRate = Math.max(0.2, Math.min(20, (headNum - startBlock) / elapsedSec));
    const needMore = Math.ceil((sTsSec - cutoffSec) * blkRate * 1.2) + 5000;
    span = Math.min(MAX_RPC_SCAN_BLOCKS, (headNum - startBlock) + needMore);
    startBlock = Math.max(0, headNum - span);
  }
  return { ok: true, complete: false, headNum, headHash, headTsSec, pinnedHead, startBlock };
}

function extractObservedRequirements(observedItems, matchFn, minDepositAtMs) {
  const cutoffMs = minDepositAtMs > 0 ? (minDepositAtMs - 180000) : 0;
  let maxBlockNum = 0;
  let maxTsMs = 0;
  const relevant = [];
  const seenIndexed = new Map();
  for (const it of (Array.isArray(observedItems) ? observedItems : [])) {
    const tok = low((it && it.token && (it.token.address_hash || it.token.address)) || "");
    const from = low((it && it.from && it.from.hash) || "");
    const to = low((it && it.to && it.to.hash) || "");
    if (!isAddr(tok) || !isAddr(from)) continue;
    if (!matchFn(tok, from, to)) continue;
    if (!isAddr(to)) return { ok: false, err: "OBS_MALFORMED_TO" };
    const tx = low((it && (it.transaction_hash || it.tx_hash)) || "");
    if (!isTx(tx)) return { ok: false, err: "OBS_MALFORMED_TX" };
    const rawVal = it && it.total && it.total.value;
    const rawValStr = (rawVal === undefined || rawVal === null) ? "" : String(rawVal).trim();
    if (!/^\d+$/.test(rawValStr)) return { ok: false, err: "OBS_MALFORMED_VAL" };
    const wei = BigInt(rawValStr);
    if (wei === 0n) continue;
    const blk = Number(it && it.block_number);
    if (Number.isSafeInteger(blk) && blk > maxBlockNum) maxBlockNum = blk;
    const tsMs = Date.parse((it && it.timestamp) || "") || 0;
    if (tsMs > maxTsMs) maxTsMs = tsMs;
    if (cutoffMs > 0 && tsMs > 0 && tsMs < cutoffMs) continue;
    const rawLogIdx = (it && it.log_index !== undefined && it.log_index !== null)
      ? it.log_index
      : ((it && it.logIndex !== undefined && it.logIndex !== null) ? it.logIndex : null);
    let logIdx = null;
    if (rawLogIdx !== null && String(rawLogIdx).trim() !== "") {
      const ls = String(rawLogIdx).trim();
      if (!/^\d+$/.test(ls)) return { ok: false, err: "OBS_MALFORMED_LOG_IDX" };
      const ln = Number(ls);
      if (!Number.isSafeInteger(ln) || ln < 0) return { ok: false, err: "OBS_MALFORMED_LOG_IDX" };
      logIdx = ln;
    }
    if (logIdx !== null) {
      const idxKey = tx + ":" + logIdx;
      const prev = seenIndexed.get(idxKey);
      if (prev) {
        if (prev.tok !== tok || prev.from !== from || prev.to !== to || prev.wei !== wei) {
          return { ok: false, err: "OBS_CONFLICTING_DUP" };
        }
        continue;
      }
      seenIndexed.set(idxKey, { tok, from, to, wei });
    }
    relevant.push({ tx, tok, from, to, wei, logIdx });
  }
  return { ok: true, maxBlockNum, maxTsMs, relevant };
}

function reconcileObservedWithRpc(obsRelevant, rpcItems) {
  if (!obsRelevant || !obsRelevant.length) return { ok: true };
  const rpcPool = [];
  const rpcByIdx = new Map();
  for (const it of (Array.isArray(rpcItems) ? rpcItems : [])) {
    const tok = low((it && it.token && (it.token.address_hash || it.token.address)) || "");
    const from = low((it && it.from && it.from.hash) || "");
    const to = low((it && it.to && it.to.hash) || "");
    const tx = low((it && (it.transaction_hash || it.tx_hash)) || "");
    const rawVal = it && it.total && it.total.value;
    const rawValStr = (rawVal === undefined || rawVal === null) ? "" : String(rawVal).trim();
    if (!/^\d+$/.test(rawValStr)) continue;
    const wei = BigInt(rawValStr);
    const logIdx = Number.isInteger(it && it.log_index) ? it.log_index : null;
    if (!isTx(tx) || !isAddr(tok) || !isAddr(from) || !isAddr(to) || wei <= 0n) continue;
    const rec = { tx, tok, from, to, wei, logIdx, used: false };
    rpcPool.push(rec);
    if (logIdx !== null) {
      const k = tx + ":" + logIdx;
      if (rpcByIdx.has(k)) return { ok: false, err: "RPC_DUP_LOG_CONFLICT" };
      rpcByIdx.set(k, rec);
    }
  }
  // 第一阶段：带 logIndex 的已观察记录优先逐笔唯一匹配并消耗对应 RPC 流水（严禁被无索引记录二次复用）
  const unindexedObs = [];
  for (const ob of obsRelevant) {
    if (ob.logIdx !== null) {
      const k = ob.tx + ":" + ob.logIdx;
      const rec = rpcByIdx.get(k);
      if (!rec || rec.used || rec.tok !== ob.tok || rec.from !== ob.from || rec.to !== ob.to || rec.wei !== ob.wei) {
        return { ok: false, err: "RPC_MISSING_OBSERVED_TX" };
      }
      rec.used = true;
    } else {
      unindexedObs.push(ob);
    }
  }
  // 第二阶段：无 logIndex 的已观察记录仅允许在「尚未被消耗的剩余 RPC 流水」中按 (tx,tok,from,to,exactWei) 多重集逐笔消耗
  if (unindexedObs.length) {
    const remMultiset = new Map();
    for (const rec of rpcPool) {
      if (rec.used) continue;
      const mk = rec.tx + ":" + rec.tok + ":" + rec.from + ":" + rec.to + ":" + rec.wei.toString();
      remMultiset.set(mk, (remMultiset.get(mk) || 0) + 1);
    }
    for (const ob of unindexedObs) {
      const mk = ob.tx + ":" + ob.tok + ":" + ob.from + ":" + ob.to + ":" + ob.wei.toString();
      const cnt = remMultiset.get(mk) || 0;
      if (cnt <= 0) return { ok: false, err: "RPC_MISSING_OBSERVED_TX" };
      remMultiset.set(mk, cnt - 1);
    }
  }
  return { ok: true };
}

async function parseAndVerifyErc20LogsStrict(rawLogs, allowedTokens, pinnedHead, concurrency, scannedPages) {
  const parsed = [];
  const seenByKey = new Map();
  const expectedHashByBlkHex = {};
  for (const row of rawLogs) {
    const { lg, fr, to, tplAddrSet, tplTopics } = row;
    if (!lg || typeof lg !== "object") return { ok: false, complete: false, scannedPages, err: "RPC_BAD_LOG_OBJ", items: [] };
    if (lg.removed === true) return { ok: false, complete: false, scannedPages, err: "RPC_REORG_RETRY", items: [] };
    const topics = Array.isArray(lg.topics) ? lg.topics : [];
    // 严禁静默跳过任何来自受监控 ERC-20 代币合约的畸形 Transfer 日志（必须严格 3 个规范地址主题 + 32 字节金额）
    if (topics.length !== 3 || low(topics[0]) !== T_XFER) {
      return { ok: false, complete: false, scannedPages, err: "RPC_MALFORMED_TOPICS", items: [] };
    }
    const tx = low(lg.transactionHash);
    const tok = low(lg.address);
    const fromA = topicToAddr(topics[1]);
    const toA = topicToAddr(topics[2]);
    const blkNum = parseStrictHexInt(lg.blockNumber);
    const logIdx = parseStrictHexInt(lg.logIndex);
    const blkHash = low(lg.blockHash);
    const valWei = parseStrictUint256Hex(lg.data);
    if (!isTx(tx) || !isTx(blkHash) || !allowedTokens.has(tok) || !tplAddrSet.has(tok) || !isAddr(fromA) || !isAddr(toA) || blkNum === null || logIdx === null || valWei === null) {
      return { ok: false, complete: false, scannedPages, err: "RPC_MALFORMED_LOG", items: [] };
    }
    // 严格校验返回日志落在所属分片的区块区间且匹配发起查询的 topics 过滤条件
    if (blkNum < fr || blkNum > to) {
      return { ok: false, complete: false, scannedPages, err: "RPC_LOG_OUT_OF_RANGE", items: [] };
    }
    for (let ti = 0; ti < tplTopics.length; ti++) {
      const want = tplTopics[ti];
      if (want === null || want === undefined) continue;
      const gotT = low(topics[ti]);
      const matchT = Array.isArray(want) ? want.some((w) => low(w) === gotT) : (low(want) === gotT);
      if (!matchT) {
        return { ok: false, complete: false, scannedPages, err: "RPC_LOG_TOPIC_MISMATCH", items: [] };
      }
    }
    const blkHex = "0x" + blkNum.toString(16);
    if (expectedHashByBlkHex[blkHex] && expectedHashByBlkHex[blkHex] !== blkHash) {
      return { ok: false, complete: false, scannedPages, err: "RPC_REORG_HASH_CONFLICT", items: [] };
    }
    expectedHashByBlkHex[blkHex] = blkHash;
    // 重复日志仅允许完全一致的幂等副本；任何合约/区块号/区块哈希/地址/金额冲突均立即熔断（含 0 金额日志）
    const dedupKey = tx + ":" + logIdx;
    const prev = seenByKey.get(dedupKey);
    if (prev) {
      if (prev.tok !== tok || prev.blkNum !== blkNum || prev.blkHash !== blkHash || prev.fromA !== fromA || prev.toA !== toA || prev.valWei !== valWei) {
        return { ok: false, complete: false, scannedPages, err: "RPC_DUP_LOG_CONFLICT", items: [] };
      }
      continue;
    }
    seenByKey.set(dedupKey, { tok, blkNum, blkHash, fromA, toA, valWei });
    if (valWei === 0n) continue;
    parsed.push({ tx, tok, fromA, toA, valWei, blkNum, blkHex, logIdx });
  }

  const blkTsMap = {};
  const blkList = Object.keys(expectedHashByBlkHex);
  const blkBatches = [];
  for (let i = 0; i < blkList.length; i += 40) {
    blkBatches.push(blkList.slice(i, i + 40));
  }
  let blkBatchIdx = 0;
  let blkErr = null;
  async function blkWorker() {
    while (!blkErr) {
      const my = blkBatchIdx++;
      if (my >= blkBatches.length) break;
      const sub = blkBatches[my];
      try {
        const bRes = await rpcBatchStrictPinned(
          sub.map((h) => ({ method: "eth_getBlockByNumber", params: [h, false] })),
          pinnedHead
        );
        for (let j = 0; j < sub.length; j++) {
          const bObj = bRes && bRes[j];
          const gotNum = bObj && parseStrictHexInt(bObj.number);
          const tsSec = bObj && parseStrictHexInt(bObj.timestamp);
          const gotHash = low(bObj && bObj.hash);
          if (gotNum !== parseStrictHexInt(sub[j]) || tsSec === null || tsSec <= 0 || gotHash !== expectedHashByBlkHex[sub[j]]) {
            throw new Error("RPC_BLK_VERIFY_FAIL");
          }
          blkTsMap[sub[j]] = new Date(tsSec * 1000).toISOString();
        }
      } catch (e) {
        if (!blkErr) blkErr = e;
      }
    }
  }
  if (blkBatches.length) {
    await Promise.all(Array.from({ length: Math.min(concurrency || 3, blkBatches.length) }, () => blkWorker()));
  }
  if (blkErr) {
    return { ok: false, complete: false, scannedPages, err: (blkErr && blkErr.message) || "RPC_BLK_VERIFY_FAIL", items: [] };
  }

  parsed.sort((a, b) => (b.blkNum - a.blkNum) || (b.logIdx - a.logIdx));
  const items = parsed.map((p) => ({
    token: { address_hash: p.tok, address: p.tok },
    from: { hash: p.fromA },
    to: { hash: p.toA },
    transaction_hash: p.tx,
    total: { value: p.valWei.toString() },
    timestamp: blkTsMap[p.blkHex],
    log_index: p.logIdx,
    block_number: p.blkNum
  }));
  return { ok: true, items };
}

async function scanErc20LogsViaRpc(filterTemplates, minDepositAtMs, opts) {
  const SPAN = 5000;
  const BATCH_SIZE = 25;
  const CONCURRENCY = 5;
  const MAX_LOGS_PER_CHUNK = 5000;
  try {
    if (!Array.isArray(filterTemplates) || !filterTemplates.length) {
      return { ok: false, complete: false, scannedPages: 0, err: "RPC_EMPTY_FILTERS", items: [] };
    }
    const allowedTokens = new Set();
    const normTemplates = [];
    for (const tpl of filterTemplates) {
      let addrs = [];
      if (Array.isArray(tpl && tpl.address)) addrs = tpl.address.map((a) => low(a)).filter((a) => isAddr(a));
      else if (typeof (tpl && tpl.address) === "string" && isAddr(tpl.address)) addrs = [low(tpl.address)];
      if (!addrs.length || !Array.isArray(tpl && tpl.topics) || low(tpl.topics[0]) !== T_XFER) {
        return { ok: false, complete: false, scannedPages: 0, err: "RPC_MISSING_ADDR_FILTER", items: [] };
      }
      for (const a of addrs) allowedTokens.add(a);
      normTemplates.push({ address: addrs.length === 1 ? addrs[0] : addrs, addrSet: new Set(addrs), topics: tpl.topics });
    }

    const bounds = await resolveRpcScanBounds(
      minDepositAtMs,
      (opts && opts.defaultDays) || 7,
      (opts && opts.minRequiredHeadNum) || 0,
      (opts && opts.minRequiredHeadTsMs) || 0
    );
    if (!bounds.ok) return { ok: false, complete: false, scannedPages: 0, err: bounds.err || "RPC_BOUNDS_FAIL", items: [] };
    if (opts && opts.requireComplete && !bounds.complete) {
      return { ok: false, complete: false, scannedPages: 0, err: "RPC_RANGE_EXCEEDED", items: [] };
    }
    const chunks = [];
    for (let fr = bounds.startBlock; fr <= bounds.headNum; fr += SPAN) {
      chunks.push([fr, Math.min(bounds.headNum, fr + SPAN - 1)]);
    }
    const allCallMeta = [];
    for (const tpl of normTemplates) {
      for (const [fr, to] of chunks) {
        allCallMeta.push({
          call: {
            method: "eth_getLogs",
            params: [{
              address: tpl.address,
              fromBlock: "0x" + fr.toString(16),
              toBlock: "0x" + to.toString(16),
              topics: tpl.topics
            }]
          },
          fr,
          to,
          tplAddrSet: tpl.addrSet,
          tplTopics: tpl.topics
        });
      }
    }
    const batches = [];
    for (let i = 0; i < allCallMeta.length; i += BATCH_SIZE) {
      batches.push(allCallMeta.slice(i, i + BATCH_SIZE));
    }
    const rawLogs = [];
    let batchIdx = 0;
    let firstErr = null;
    async function worker() {
      while (!firstErr) {
        const my = batchIdx++;
        if (my >= batches.length) break;
        try {
          const batchMeta = batches[my];
          const resList = await rpcBatchStrictPinned(batchMeta.map((m) => m.call), bounds.pinnedHead);
          for (let ri = 0; ri < resList.length; ri++) {
            const logs = resList[ri];
            if (!Array.isArray(logs)) throw new Error("RPC_BAD_LOGS_ARRAY");
            if (logs.length >= MAX_LOGS_PER_CHUNK) throw new Error("RPC_LOG_CAP");
            const meta = batchMeta[ri];
            for (const lg of logs) {
              rawLogs.push({ lg, fr: meta.fr, to: meta.to, tplAddrSet: meta.tplAddrSet, tplTopics: meta.tplTopics });
            }
          }
        } catch (e) {
          if (!firstErr) firstErr = e;
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, Math.max(1, batches.length)) }, () => worker()));
    if (firstErr) {
      return { ok: false, complete: false, scannedPages: batches.length, err: (firstErr && firstErr.message) || "RPC_LOGS_FAIL", items: [] };
    }

    const verified = await parseAndVerifyErc20LogsStrict(rawLogs, allowedTokens, bounds.pinnedHead, CONCURRENCY, batches.length);
    if (!verified.ok) return verified;
    return {
      ok: true,
      complete: bounds.complete,
      scannedPages: batches.length,
      source: "rpc",
      startBlock: bounds.startBlock,
      headNum: bounds.headNum,
      headTsSec: bounds.headTsSec,
      items: verified.items
    };
  } catch (e) {
    return { ok: false, complete: false, scannedPages: 0, err: (e && e.message) || "RPC_SCAN_FAIL", items: [] };
  }
}

function recordTargetPairMinAt(pairMap, addr, tokenAddr, tsMs) {
  const a = low(addr);
  const t = low(tokenAddr);
  if (!isAddr(a) || !isAddr(t)) return false;
  const k = a + ":" + t;
  const ts = Number(tsMs) || 0;
  const prev = pairMap.get(k);
  if (!prev) {
    pairMap.set(k, { addr: a, tokenAddr: t, minAtMs: ts > 0 ? ts : 0 });
  } else if (prev.minAtMs === 0 || !(ts > 0)) {
    prev.minAtMs = 0; // 只要同目标任一关联份额缺入场时间，即保守退回全历史覆盖
  } else if (ts < prev.minAtMs) {
    prev.minAtMs = ts;
  }
  return true;
}

function buildVaultTargetLogFilters(vaultL, pairs) {
  const byTok = new Map();
  for (const p of pairs) {
    if (!byTok.has(p.tokenAddr)) byTok.set(p.tokenAddr, new Set());
    byTok.get(p.tokenAddr).add(p.addr);
  }
  const filters = [];
  const vaultTopic = padTopicAddr(vaultL);
  for (const [tok, addrSet] of byTok.entries()) {
    const arr = [...addrSet];
    for (let i = 0; i < arr.length; i += 100) {
      const sub = arr.slice(i, i + 100).map(padTopicAddr);
      filters.push({
        address: tok,
        topics: [T_XFER, vaultTopic, sub.length === 1 ? sub[0] : sub]
      });
    }
  }
  return filters;
}

// 链上权威最近 5,000 块（约 83 分钟）精准定向尾部扫描：并发消除 Blockscout 索引滞后空窗，零放宽校验
async function scanRecentVaultTailViaRpc(filterTemplates, tailSpanBlocks) {
  const MAX_LOGS_PER_CHUNK = 5000;
  const span = Math.max(1, Math.min(5000, Number(tailSpanBlocks) || 5000));
  try {
    if (!Array.isArray(filterTemplates) || !filterTemplates.length) {
      return { ok: false, err: "TAIL_EMPTY_FILTERS", items: [] };
    }
    const allowedTokens = new Set();
    const normTemplates = [];
    for (const tpl of filterTemplates) {
      let addrs = [];
      if (Array.isArray(tpl && tpl.address)) addrs = tpl.address.map((a) => low(a)).filter((a) => isAddr(a));
      else if (typeof (tpl && tpl.address) === "string" && isAddr(tpl.address)) addrs = [low(tpl.address)];
      if (!addrs.length || !Array.isArray(tpl && tpl.topics) || low(tpl.topics[0]) !== T_XFER) {
        return { ok: false, err: "TAIL_MISSING_ADDR_FILTER", items: [] };
      }
      for (const a of addrs) allowedTokens.add(a);
      normTemplates.push({ address: addrs.length === 1 ? addrs[0] : addrs, addrSet: new Set(addrs), topics: tpl.topics });
    }

    const headRes = await rpcBatchStrictPinned([{ method: "eth_getBlockByNumber", params: ["latest", false] }], null);
    const headBlk = headRes && headRes[0];
    const headNum = headBlk && parseStrictHexInt(headBlk.number);
    const headTsSec = headBlk && parseStrictHexInt(headBlk.timestamp);
    const headHash = low(headBlk && headBlk.hash);
    if (headNum === null || headNum <= 0 || headTsSec === null || headTsSec <= 0 || !isTx(headHash)) {
      return { ok: false, err: "TAIL_BAD_HEAD", items: [] };
    }
    const nowSec = Math.floor(Date.now() / 1000);
    if (Math.abs(nowSec - headTsSec) > 60) {
      return { ok: false, err: "TAIL_STALE_HEAD", items: [] };
    }
    const pinnedHead = { num: headNum, hash: headHash };
    const tailStartBlock = Math.max(0, headNum - (span - 1));
    const callMeta = normTemplates.map((tpl) => ({
      call: {
        method: "eth_getLogs",
        params: [{
          address: tpl.address,
          fromBlock: "0x" + tailStartBlock.toString(16),
          toBlock: "0x" + headNum.toString(16),
          topics: tpl.topics
        }]
      },
      fr: tailStartBlock,
      to: headNum,
      tplAddrSet: tpl.addrSet,
      tplTopics: tpl.topics
    }));
    const resList = await rpcBatchStrictPinned(callMeta.map((m) => m.call), pinnedHead);
    const rawLogs = [];
    for (let i = 0; i < resList.length; i++) {
      const logs = resList[i];
      if (!Array.isArray(logs)) return { ok: false, err: "TAIL_BAD_LOGS_ARRAY", items: [] };
      if (logs.length >= MAX_LOGS_PER_CHUNK) return { ok: false, err: "TAIL_LOG_CAP", items: [] };
      const meta = callMeta[i];
      for (const lg of logs) {
        rawLogs.push({ lg, fr: meta.fr, to: meta.to, tplAddrSet: meta.tplAddrSet, tplTopics: meta.tplTopics });
      }
    }
    const verified = await parseAndVerifyErc20LogsStrict(rawLogs, allowedTokens, pinnedHead, 3, 1);
    if (!verified.ok) return { ok: false, err: verified.err || "TAIL_VERIFY_FAIL", items: [] };
    return { ok: true, headNum, headTsSec, pinnedHead, tailStartBlock, items: verified.items };
  } catch (e) {
    return { ok: false, err: (e && e.message) || "TAIL_RPC_FAIL", items: [] };
  }
}

// 跨源严格合并（RPC 权威日志 + Blockscout 历史观察）：同 (tx, token, logIndex) 必须字段完全一致否则熔断，绝不丢单亦不重复累加
function mergeVaultOutItemsStrict(vaultL, rpcItems, bsItems) {
  const byLogKey = new Map();
  const rpcMetaList = [];
  const out = [];
  const parseLogIdxStrict = (it) => {
    const raw = (it && it.log_index !== undefined && it.log_index !== null)
      ? it.log_index
      : ((it && it.logIndex !== undefined && it.logIndex !== null) ? it.logIndex : null);
    if (raw === null || String(raw).trim() === "") return { present: false, val: null };
    const s = String(raw).trim();
    if (!/^\d+$/.test(s)) return { present: true, bad: true, val: null };
    const n = Number(s);
    if (!Number.isSafeInteger(n) || n < 0) return { present: true, bad: true, val: null };
    return { present: true, bad: false, val: n };
  };

  for (const it of (Array.isArray(rpcItems) ? rpcItems : [])) {
    const tok = low((it && it.token && (it.token.address_hash || it.token.address)) || "");
    const from = low((it && it.from && it.from.hash) || "");
    const to = low((it && it.to && it.to.hash) || "");
    const tx = low((it && (it.transaction_hash || it.tx_hash)) || "");
    const valStr = String((it && it.total && it.total.value !== undefined && it.total.value !== null) ? it.total.value : "").trim();
    const li = parseLogIdxStrict(it);
    if (!isAddr(tok) || from !== vaultL || !isAddr(to) || !isTx(tx) || !/^\d+$/.test(valStr) || !li.present || li.bad) {
      return { ok: false, err: "RPC_MERGE_MALFORMED", items: [] };
    }
    const wei = BigInt(valStr);
    if (wei <= 0n) continue;
    const k = tx + ":" + tok + ":" + li.val;
    const prev = byLogKey.get(k);
    if (prev) {
      if (prev.from !== from || prev.to !== to || prev.wei !== wei) {
        return { ok: false, err: "RPC_MERGE_CONFLICT", items: [] };
      }
      continue;
    }
    const rec = { tx, tok, from, to, wei, logIdx: li.val, source: "rpc", usedByUnindexed: false };
    byLogKey.set(k, rec);
    rpcMetaList.push(rec);
    out.push(it);
  }

  for (const it of (Array.isArray(bsItems) ? bsItems : [])) {
    const tok = low((it && it.token && (it.token.address_hash || it.token.address)) || "");
    const from = low((it && it.from && it.from.hash) || "");
    const to = low((it && it.to && it.to.hash) || "");
    if (from !== vaultL) continue;
    const tx = low((it && (it.transaction_hash || it.tx_hash)) || "");
    const valStr = String((it && it.total && it.total.value !== undefined && it.total.value !== null) ? it.total.value : "").trim();
    const li = parseLogIdxStrict(it);
    if (!isAddr(tok) || !isAddr(to) || !isTx(tx) || !/^\d+$/.test(valStr) || li.bad) {
      return { ok: false, err: "BS_MERGE_MALFORMED", items: [] };
    }
    const wei = BigInt(valStr);
    if (wei <= 0n) continue;
    if (li.present) {
      const k = tx + ":" + tok + ":" + li.val;
      const prev = byLogKey.get(k);
      if (prev) {
        if (prev.from !== from || prev.to !== to || prev.wei !== wei) {
          return { ok: false, err: "CROSS_SOURCE_CONFLICT", items: [] };
        }
        continue;
      }
      byLogKey.set(k, { tx, tok, from, to, wei, logIdx: li.val, source: "bs", usedByUnindexed: false });
      out.push(it);
    } else {
      // 无 log_index 历史兼容：若与未消费的 RPC 权威记录五元组完全吻合则去重，否则保留绝不丢单
      let dupRpc = null;
      for (const r of rpcMetaList) {
        if (!r.usedByUnindexed && r.tx === tx && r.tok === tok && r.from === from && r.to === to && r.wei === wei) {
          dupRpc = r;
          break;
        }
      }
      if (dupRpc) {
        dupRpc.usedByUnindexed = true;
        continue;
      }
      out.push(it);
    }
  }
  return { ok: true, items: out };
}

// 专户自己的转出清单（同一个浏览器索引，只是从付款那头看）：按币种从新到旧翻，一页 50 笔。
// 返回 reachedMs = 已经完整翻到哪一刻；end = 翻到头了。混进别的币 / 别的付款人、区块顺序乱、缺时间，一律当没查过（reachedMs = Infinity）。
// stopOf(已翻页数, 翻到哪一刻, 最新一笔的时间) 返回 true 就不再往下翻（页数不划算时由调用方喊停），已经翻完的部分照样算数。
async function readVaultOutList(vaultL, tokenAddr, retryOpts, stopOf) {
  const bad = (pages, err) => ({ items: [], pages, reachedMs: Infinity, end: false, err });
  const items = [];
  let cursor = null, pages = 0, reachedMs = Infinity, topMs = 0, lastBlk = Infinity;
  try {
    for (;;) {
      let url = `${BLOCKSCOUT_API}/addresses/${vaultL}/token-transfers?filter=from&token=${tokenAddr}`;
      if (cursor) {
        const qs = new URLSearchParams();
        for (const [k, v] of Object.entries(cursor)) if (v !== undefined && v !== null) qs.set(k, String(v));
        const s = qs.toString();
        if (s) url += "&" + s;
      }
      const data = await fetchJsonWithRetry(url, 6000, retryOpts);
      if (!data || typeof data !== "object" || !Array.isArray(data.items)) return bad(pages, "LIST_BAD_SHAPE");
      pages++;
      let lastTs = 0;
      for (const it of data.items) {
        const tok = low((it && it.token && (it.token.address_hash || it.token.address)) || "");
        const from = low((it && it.from && it.from.hash) || "");
        const blk = Number(it && it.block_number);
        const ts = Date.parse((it && it.timestamp) || "") || 0;
        if (tok !== tokenAddr || from !== vaultL || !Number.isSafeInteger(blk) || blk <= 0 || blk > lastBlk || !(ts > 0)) return bad(pages, "LIST_BAD_ITEM");
        lastBlk = blk;
        lastTs = ts;
        if (!topMs) topMs = ts;
        items.push(it);
      }
      const next = (data.next_page_params && typeof data.next_page_params === "object") ? data.next_page_params : null;
      if (!next) return { items, pages, reachedMs: 0, end: true, err: "" };
      if (!data.items.length || JSON.stringify(next) === JSON.stringify(cursor)) return bad(pages, "LIST_BAD_CURSOR");
      cursor = next;
      reachedMs = lastTs;
      if (stopOf(pages, reachedMs, topMs)) return { items, pages, reachedMs, end: false, err: "" };
    }
  } catch (e) {
    // 半路断了：前面翻完的几页仍是完整的，只是没翻到更早
    return { items, pages, reachedMs, end: false, err: (e && e.message) || "LIST_FAIL" };
  }
}

// 精准定向双层权威专户转出核验（0 安全降级）：
// 0) 极短账龄（≤70 分钟）直连 1 片 NODE_RPC 定向 eth_getLogs（~280ms，零浏览器依赖）；
// 1) 常规/老单并发三防线：按 (收款人, 代币) 精准查 Blockscout 历史 + 链上最近 5,000 块（~83 分钟）权威定向 RPC 尾部防滞后 + Blockscout 代币流水索引器新鲜度零空窗证明；
// 2) 重叠区间跨源逐笔对账，任一目标未覆盖或索引器滞后即自动仅对未覆盖目标走精准定向 RPC 兜底并逐笔核对，全程 fail-closed。
async function scanVaultOutgoingTargeted(vaultL, minDepositAtMs, rawTargetPairs, trackedSet, opts) {
  const MAX_TARGET_PAIRS = 2 * BATCH_MAX_ANY; // 一批 100 单，每单最多两个地址（原地址 + 改派的新地址）
  const pairMap = new Map();
  for (const raw of (Array.isArray(rawTargetPairs) ? rawTargetPairs : [])) {
    const a = low(raw && raw.addr);
    const t = low(raw && raw.tokenAddr);
    if (!isAddr(a) || !isAddr(t) || !trackedSet.has(t)) {
      return { ok: false, complete: false, scannedPages: 0, err: "BAD_TARGET_PAIR", items: [] };
    }
    const ts = Number(raw && raw.minAtMs) || 0;
    recordTargetPairMinAt(pairMap, a, t, ts);
  }
  const pairs = [...pairMap.values()];
  if (!pairs.length) {
    return { ok: true, complete: true, scannedPages: 0, source: "targeted_empty", items: [] };
  }
  if (pairs.length > MAX_TARGET_PAIRS) {
    return { ok: false, fallbackLegacy: true };
  }

  const allFilters = buildVaultTargetLogFilters(vaultL, pairs);
  const nowMs = Date.now();
  const allHavePositiveMin = pairs.every((p) => p.minAtMs > 0);
  const earliestPositiveMin = allHavePositiveMin ? Math.min(...pairs.map((p) => p.minAtMs)) : 0;

  // 快车道 0：整批入场均在最近 50 分钟内（(3000+180)*1.15+1200 = 4857 ≤ 5000 块，严格单片 eth_getLogs），零 Blockscout 依赖
  if (allHavePositiveMin && earliestPositiveMin > 0 && (nowMs - earliestPositiveMin) <= 3000 * 1000) {
    const directRes = await scanErc20LogsViaRpc(allFilters, earliestPositiveMin, { requireComplete: true });
    if (directRes.ok && directRes.complete) {
      return { ok: true, complete: true, scannedPages: directRes.scannedPages, source: "targeted_rpc_recent", items: directRes.items };
    }
    return { ok: false, complete: false, scannedPages: directRes.scannedPages || 0, err: "RPC_RECENT:" + (directRes.err || "FAIL"), items: [] };
  }

  // 防线 A（按目标精准查 Blockscout 历史） + 防线 B（链上最近 5,000 块权威定向 RPC） + 防线 C（Blockscout 代币流水尖端新鲜度 + 历史区块索引完整性 finished_indexing_blocks）
  // 统一走单扫描实例限速排队门（最多 2 并发 + 180ms 启停间隔 + 429 自适应退避），且防线 C 优先占前 2 槽，杜绝并发风暴触发 browser.anubispace.org HTTP 429 误判 BS_STALE
  const maxUserPages = Math.max(1, Math.min(5, Number(opts && opts.maxUserPages) || 3));
  const BS_CONCURRENCY = 2;
  const bsPacer = createBsPacer(BS_CONCURRENCY, 180);
  const bsProbeRetryOpts = { pacer: bsPacer, priority: 0, maxAttempts: 4, maxTotalMs: 14000 };
  const bsBulkRetryOpts = { pacer: bsPacer, priority: 1, maxAttempts: 4, maxTotalMs: 14000 };
  const pairStates = pairs.map((p) => ({
    ...p,
    key: p.addr + ":" + p.tokenAddr,
    items: [],
    scannedPages: 0,
    bsOk: false,
    bsComplete: false,
    bsErr: ""
  }));

  // 收款人多（一批最多 100 单）时，挨个问「这个人收过没有」太慢（100 人约 34 秒）：先翻专户自己的转出清单，几页就能盖住这一批。
  // 只有清单完整翻到「比这一单还早 3 分钟」或翻到头，这一单才算查过；没盖住的照旧挨个问。防线 B、防线 C 和逐笔对账一样不少。
  const LIST_MIN_PAIRS = 12;
  const LIST_MAX_PAGES = 24;
  const SCAN_DEADLINE_MS = 44000; // 香港中转 60 秒就断：到点还没查完就明说太慢（此时一把锁都没写），别让后台自己跑完再锁单
  const scanStartMs = Date.now();
  let listPages = 0;
  const prefillFromVaultList = async () => {
    const byTok = new Map();
    for (const st of pairStates) {
      if (!byTok.has(st.tokenAddr)) byTok.set(st.tokenAddr, []);
      byTok.get(st.tokenAddr).push(st);
    }
    for (const [tok, sts] of byTok.entries()) {
      if (sts.length <= LIST_MIN_PAIRS) continue;
      const bounded = sts.filter((s) => s.minAtMs > 0).map((s) => s.minAtMs - 180000).sort((x, y) => y - x);
      const res = await readVaultOutList(vaultL, tok, bsBulkRetryOpts, (pages, reachedMs, topMs) => {
        const left = bounded.filter((c) => reachedMs >= c);
        if (!left.length || pages >= LIST_MAX_PAGES || Date.now() - scanStartMs > SCAN_DEADLINE_MS) return true;
        if (pages < 4) return false; // 刚发完一批时头两页全是同一秒，看不出疏密，先多翻两页
        // 一页约等于问两个人：只要还有一拨人，翻到他们那儿比挨个问他们省事，就接着翻；都不划算就停，剩下的挨个问
        const perPage = Math.max(2 * 3600e3, (topMs - reachedMs) / pages);
        return !left.some((c, i) => Math.ceil((reachedMs - c) / perPage) <= Math.min(LIST_MAX_PAGES - pages, Math.ceil((i + 1) / 2)));
      });
      listPages += res.pages;
      if (res.reachedMs === Infinity) continue;
      const byTo = new Map();
      for (const it of res.items) {
        const to = low((it && it.to && it.to.hash) || "");
        if (!byTo.has(to)) byTo.set(to, []);
        byTo.get(to).push(it);
      }
      for (const st of sts) {
        if (!res.end && !(st.minAtMs > 0 && res.reachedMs < st.minAtMs - 180000)) continue;
        st.items = byTo.get(st.addr) || [];
        st.bsOk = true;
        st.bsComplete = true;
        st.viaList = true;
      }
    }
  };

  let pIdx = 0;
  let scanLate = false;
  async function bsPairWorker() {
    await listPromise;
    while (true) {
      const my = pIdx++;
      if (my >= pairStates.length) break;
      const st = pairStates[my];
      if (st.viaList) continue;
      if (Date.now() - scanStartMs > SCAN_DEADLINE_MS) { scanLate = true; break; }
      const cutoffMs = st.minAtMs > 0 ? (st.minAtMs - 180000) : 0;
      let cursor = null;
      let hitOld = false;
      try {
        for (let pg = 0; pg < maxUserPages; pg++) {
          if (Date.now() - scanStartMs > SCAN_DEADLINE_MS) { scanLate = true; break; }
          let url = `${BLOCKSCOUT_API}/addresses/${st.addr}/token-transfers?filter=to&token=${st.tokenAddr}`;
          if (cursor) {
            const qs = new URLSearchParams();
            for (const [k, v] of Object.entries(cursor)) if (v !== undefined && v !== null) qs.set(k, String(v));
            const s = qs.toString();
            if (s) url += "&" + s;
          }
          const data = await fetchJsonWithRetry(url, 6000, bsBulkRetryOpts);
          if (!data || typeof data !== "object" || !Array.isArray(data.items)) {
            st.bsErr = "BAD_BLOCKSCOUT_SHAPE";
            break;
          }
          st.scannedPages++;
          const list = data.items;
          for (const it of list) st.items.push(it);
          const lastItem = list.length ? list[list.length - 1] : null;
          const lastTs = lastItem ? (Date.parse((lastItem && lastItem.timestamp) || "") || 0) : 0;
          if (cutoffMs > 0 && lastTs > 0 && lastTs < cutoffMs) hitOld = true;
          cursor = (data && data.next_page_params && typeof data.next_page_params === "object") ? data.next_page_params : null;
          if (hitOld || !cursor || list.length === 0) {
            st.bsOk = true;
            st.bsComplete = hitOld || !cursor;
            break;
          }
          if (pg === maxUserPages - 1) {
            st.bsOk = true;
            st.bsComplete = false;
          }
        }
      } catch (e) {
        st.bsErr = (e && e.message) || "BS_USER_SCAN_FAIL";
      }
    }
  }

  const probeBsFreshness = async () => {
    try {
      const [ttData, idxData] = await Promise.all([
        fetchJsonWithRetry(`${BLOCKSCOUT_API}/token-transfers`, 6500, bsProbeRetryOpts),
        fetchJsonWithRetry(`${BLOCKSCOUT_API}/main-page/indexing-status`, 6500, bsProbeRetryOpts)
      ]);
      const top = ttData && Array.isArray(ttData.items) && ttData.items[0] ? ttData.items[0] : null;
      const topBlk = Number(top && top.block_number);
      const topTsMs = Date.parse((top && top.timestamp) || "") || 0;
      const blocksComplete = Boolean(
        idxData &&
        typeof idxData === "object" &&
        idxData.finished_indexing_blocks === true &&
        (idxData.indexed_blocks_ratio === undefined || idxData.indexed_blocks_ratio === null || String(idxData.indexed_blocks_ratio) === "1.00" || Number(idxData.indexed_blocks_ratio) >= 1)
      );
      if (!Number.isSafeInteger(topBlk) || topBlk <= 0 || !(topTsMs > 0)) {
        return { ok: false, err: "BS_PROBE_BAD_SHAPE" };
      }
      return { ok: true, topBlk, topTsMs, blocksComplete };
    } catch (e) {
      return { ok: false, err: (e && e.message) || "BS_PROBE_FAIL" };
    }
  };

  // 先将防线 C 两个轻量探针排入队首，再并发启动防线 B（直连 RPC，不同主机）与防线 A（队列后续槽位）
  const freshPromise = probeBsFreshness();
  const tailPromise = scanRecentVaultTailViaRpc(allFilters, 5000);
  const listPromise = pairStates.length > LIST_MIN_PAIRS ? freshPromise.then(prefillFromVaultList).catch(() => {}) : Promise.resolve(); // 清单这条快路出任何意外都不算数，照旧挨个问
  const [, tailRes, freshRes] = await Promise.all([
    Promise.all(Array.from({ length: Math.min(BS_CONCURRENCY, pairStates.length) }, () => bsPairWorker())),
    tailPromise,
    freshPromise
  ]);

  let totalScannedPages = pairStates.reduce((s, x) => s + x.scannedPages, 0) + listPages + 1;
  if (scanLate) {
    return { ok: false, complete: false, scannedPages: totalScannedPages, err: "这一批要翻的历史太长，" + Math.round(SCAN_DEADLINE_MS / 1000) + " 秒没查完，请少勾一些再试", items: [] };
  }
  // 防线 B（直连链上 5,000 块实时尾部）不可用即 fail-closed 熔断，绝不裸信第三方浏览器
  if (!tailRes.ok) {
    return { ok: false, complete: false, scannedPages: totalScannedPages, err: "RPC_TAIL:" + (tailRes.err || "FAIL"), items: [] };
  }

  // 防线 C 完整性 + 新鲜度证明：
  // 1) finished_indexing_blocks === true（确保 Blockscout 无历史回补空洞）；
  // 2) 尖端代币流水块至少与防线 B 重叠 >= 300 块（~5 分钟余量）且无异常超前
  const minOverlapBlk = Math.min(tailRes.headNum, tailRes.tailStartBlock + 300);
  const bsFreshEnough = Boolean(
    freshRes.ok &&
    freshRes.blocksComplete &&
    freshRes.topBlk >= minOverlapBlk &&
    freshRes.topBlk <= (tailRes.headNum + 120) &&
    freshRes.topTsMs >= (tailRes.headTsSec - 4500) * 1000
  );
  const bsFreshFailReason = !freshRes.ok
    ? ("BS_PROBE:" + String(freshRes.err || "FAIL").slice(0, 32))
    : (!freshRes.blocksComplete
      ? "BS_INDEXING"
      : (freshRes.topBlk < minOverlapBlk
        ? "BS_STALE_BLK"
        : (freshRes.topBlk > (tailRes.headNum + 120) ? "BS_AHEAD_BLK" : "BS_STALE_TS")));

  // 对防线 A 收集到的所有与专户匹配的观察记录做严格格式校验，并校验落在 [tailStartBlock, headNum] 重叠区间内的记录全部出现在防线 B RPC 日志中
  const tailOverlapItems = [];
  const bsCoveredItems = [];
  const fallbackStates = [];
  for (const st of pairStates) {
    const obsChk = extractObservedRequirements(
      st.items,
      (tok, from, to) => tok === st.tokenAddr && from === vaultL && to === st.addr,
      st.minAtMs
    );
    if (!obsChk.ok) {
      return { ok: false, complete: false, scannedPages: totalScannedPages, err: obsChk.err || "OBS_INVALID", items: [] };
    }
    st.obsReq = obsChk;
    for (const it of st.items) {
      const tok = low((it && it.token && (it.token.address_hash || it.token.address)) || "");
      const from = low((it && it.from && it.from.hash) || "");
      const to = low((it && it.to && it.to.hash) || "");
      if (tok !== st.tokenAddr || from !== vaultL || to !== st.addr) continue;
      const blk = Number(it && it.block_number);
      if (Number.isSafeInteger(blk) && blk >= tailRes.tailStartBlock && blk <= tailRes.headNum) {
        tailOverlapItems.push(it);
      }
    }
    if (bsFreshEnough && st.bsOk && st.bsComplete) {
      for (const it of st.items) {
        const tok = low((it && it.token && (it.token.address_hash || it.token.address)) || "");
        const from = low((it && it.from && it.from.hash) || "");
        const to = low((it && it.to && it.to.hash) || "");
        if (tok === st.tokenAddr && from === vaultL && to === st.addr) bsCoveredItems.push(it);
      }
    } else {
      fallbackStates.push(st);
    }
  }

  if (tailOverlapItems.length) {
    const overlapObs = extractObservedRequirements(tailOverlapItems, () => true, 0);
    if (!overlapObs.ok) {
      return { ok: false, complete: false, scannedPages: totalScannedPages, err: overlapObs.err || "OVERLAP_OBS_INVALID", items: [] };
    }
    const overlapRec = reconcileObservedWithRpc(overlapObs.relevant, tailRes.items);
    if (!overlapRec.ok) {
      return { ok: false, complete: false, scannedPages: totalScannedPages, err: "TAIL_" + (overlapRec.err || "MISSING_OBSERVED_TX"), items: [] };
    }
  }

  // 阶段 2：仅对未由 Blockscout+完整性证明覆盖的个别目标发起精准定向 RPC 兜底；
  // 严格 fail-closed：对缺入场时间（minAtMs <= 0）且无法由 Blockscout 扫至创世尽头的无界目标，绝不用 7 天截断窗口放行！
  const rpcItemsAll = tailRes.items.slice();
  if (fallbackStates.length) {
    const unboundedFb = fallbackStates.filter((st) => !(st.minAtMs > 0));
    if (unboundedFb.length) {
      // 缺失入场时间且未能经完整浏览器翻至创世尽头（!cursor）的无界目标，严禁以 7 天截断窗口放行，直接 fail-closed 熔断！
      return {
        ok: false,
        complete: false,
        scannedPages: totalScannedPages,
        err: "UNBOUNDED_TARGET_INCOMPLETE",
        items: []
      };
    }
    const fbFilters = buildVaultTargetLogFilters(vaultL, fallbackStates);
    const fbObsRelevant = [];
    let fbMaxBlk = 0;
    let fbMaxTs = 0;
    for (const st of fallbackStates) {
      if (st.obsReq.maxBlockNum > fbMaxBlk) fbMaxBlk = st.obsReq.maxBlockNum;
      if (st.obsReq.maxTsMs > fbMaxTs) fbMaxTs = st.obsReq.maxTsMs;
      for (const r of st.obsReq.relevant) fbObsRelevant.push(r);
    }
    const fbMinAtMs = Math.min(...fallbackStates.map((st) => st.minAtMs));
    const fbRpc = await scanErc20LogsViaRpc(fbFilters, fbMinAtMs, {
      defaultDays: 7,
      requireComplete: true,
      minRequiredHeadNum: fbMaxBlk,
      minRequiredHeadTsMs: fbMaxTs
    });
    totalScannedPages += fbRpc.scannedPages || 0;
    if (!fbRpc.ok || !fbRpc.complete) {
      // 抗外部粉尘 DoS 回退（Fable 建议）：若仅因单地址活跃/粉尘导致超 14 天 RPC_RANGE_EXCEEDED 且浏览器整体新鲜完整，尝试按专户 filter=from&token= 完整覆盖
      if (bsFreshEnough && fbRpc.err === "RPC_RANGE_EXCEEDED") {
        const fbToks = [...new Set(fallbackStates.map((s) => s.tokenAddr))];
        const fbTargetKeySet = new Set(fallbackStates.map((s) => s.addr + ":" + s.tokenAddr));
        const vaultCutoff = fbMinAtMs - 180000;
        let vaultFallbackOk = true;
        const vaultFallbackItems = [];
        for (const tok of fbToks) {
          let vCur = null;
          let vHitOld = false;
          let vDone = false;
          try {
            for (let pg = 0; pg < 8; pg++) {
              let url = `${BLOCKSCOUT_API}/addresses/${vaultL}/token-transfers?filter=from&token=${tok}`;
              if (vCur) {
                const qs = new URLSearchParams();
                for (const [k, v] of Object.entries(vCur)) if (v !== undefined && v !== null) qs.set(k, String(v));
                const s = qs.toString();
                if (s) url += "&" + s;
              }
              const data = await fetchJsonWithRetry(url, 6000, bsBulkRetryOpts);
              if (!data || typeof data !== "object" || !Array.isArray(data.items)) break;
              totalScannedPages++;
              const list = data.items;
              for (const it of list) vaultFallbackItems.push(it);
              const lastItem = list.length ? list[list.length - 1] : null;
              const lastTs = lastItem ? (Date.parse((lastItem && lastItem.timestamp) || "") || 0) : 0;
              if (lastTs > 0 && lastTs < vaultCutoff) vHitOld = true;
              vCur = (data && data.next_page_params && typeof data.next_page_params === "object") ? data.next_page_params : null;
              if (vHitOld || !vCur || list.length === 0) {
                vDone = vHitOld || !vCur;
                break;
              }
            }
          } catch (e) { vDone = false; }
          if (!vDone) { vaultFallbackOk = false; break; }
        }
        if (vaultFallbackOk) {
          const vObs = extractObservedRequirements(
            vaultFallbackItems,
            (tok, from, to) => from === vaultL && fbTargetKeySet.has(to + ":" + tok),
            fbMinAtMs
          );
          if (!vObs.ok) {
            return { ok: false, complete: false, scannedPages: totalScannedPages, err: vObs.err || "VAULT_FB_OBS_INVALID", items: [] };
          }
          // 校验专户回退在 [tailStartBlock, headNum] 内观察到的记录均与防线 B 一致
          const vTailItems = vaultFallbackItems.filter((it) => {
            const tok = low((it && it.token && (it.token.address_hash || it.token.address)) || "");
            const from = low((it && it.from && it.from.hash) || "");
            const to = low((it && it.to && it.to.hash) || "");
            const blk = Number(it && it.block_number);
            return from === vaultL && fbTargetKeySet.has(to + ":" + tok) && Number.isSafeInteger(blk) && blk >= tailRes.tailStartBlock && blk <= tailRes.headNum;
          });
          if (vTailItems.length) {
            const vtObs = extractObservedRequirements(vTailItems, () => true, 0);
            if (!vtObs.ok) return { ok: false, complete: false, scannedPages: totalScannedPages, err: vtObs.err || "VAULT_FB_TAIL_INVALID", items: [] };
            const vtRec = reconcileObservedWithRpc(vtObs.relevant, tailRes.items);
            if (!vtRec.ok) return { ok: false, complete: false, scannedPages: totalScannedPages, err: "VAULT_FB_TAIL_" + (vtRec.err || "MISSING_TX"), items: [] };
          }
          for (const it of vaultFallbackItems) {
            const tok = low((it && it.token && (it.token.address_hash || it.token.address)) || "");
            const from = low((it && it.from && it.from.hash) || "");
            const to = low((it && it.to && it.to.hash) || "");
            if (from === vaultL && fbTargetKeySet.has(to + ":" + tok)) bsCoveredItems.push(it);
          }
          const mergedFb = mergeVaultOutItemsStrict(vaultL, rpcItemsAll, bsCoveredItems);
          if (!mergedFb.ok) return { ok: false, complete: false, scannedPages: totalScannedPages, err: mergedFb.err || "MERGE_FAIL", items: [] };
          return { ok: true, complete: true, scannedPages: totalScannedPages, source: "targeted_hybrid_vault_fb", items: mergedFb.items };
        }
      }
      const bsHints = fallbackStates.map((s) => s.bsErr || (s.bsOk ? "BS_INCOMPLETE" : bsFreshFailReason)).slice(0, 2).join(",");
      return { ok: false, complete: false, scannedPages: totalScannedPages, err: (bsFreshEnough ? bsHints : bsFreshFailReason) + "|RPC:" + (fbRpc.err || "RANGE_EXCEEDED"), items: [] };
    }
    const fbRec = reconcileObservedWithRpc(fbObsRelevant, fbRpc.items);
    if (!fbRec.ok) {
      return { ok: false, complete: false, scannedPages: totalScannedPages, err: fbRec.err || "RPC_MISSING_OBSERVED_TX", items: [] };
    }
    for (const it of fbRpc.items) rpcItemsAll.push(it);
  }

  const merged = mergeVaultOutItemsStrict(vaultL, rpcItemsAll, bsCoveredItems);
  if (!merged.ok) {
    return { ok: false, complete: false, scannedPages: totalScannedPages, err: merged.err || "MERGE_FAIL", items: [] };
  }
  return {
    ok: true,
    complete: true,
    scannedPages: totalScannedPages,
    source: fallbackStates.length ? "targeted_hybrid_rpc" : "targeted_hybrid",
    items: merged.items
  };
}

async function scanVaultOutgoingOnce(vaultAddr, minDepositAtMs, opts) {
  const vaultL = low(vaultAddr);
  if (!isAddr(vaultL)) {
    return { ok: false, complete: false, scannedPages: 0, err: "BAD_VAULT_ADDR", items: [] };
  }
  const trackedTokens = [...new Set(
    Object.values(LPMATCH.tokens || {})
      .map((t) => low(t && t.addr))
      .concat(opts && isAddr(opts.tokenAddr) ? [low(opts.tokenAddr)] : [])
      .filter((a) => isAddr(a))
  )];
  if (!trackedTokens.length) {
    return { ok: false, complete: false, scannedPages: 0, err: "NO_TRACKED_TOKENS", items: [] };
  }
  const trackedSet = new Set(trackedTokens);

  // 若调用方传入精确目标 (收款人, 代币) 清单，优先走精准定向双层权威核验（0 安全降级，免除盲扫全站专户流水）
  if (opts && Array.isArray(opts.targetPairs) && opts.targetPairs.length > 0) {
    const targeted = await scanVaultOutgoingTargeted(vaultL, minDepositAtMs, opts.targetPairs, trackedSet, opts);
    if (!targeted.fallbackLegacy) return targeted;
  }

  const maxPages = Math.max(1, Math.min(10, Number(opts && opts.maxPages) || 8));
  const outItems = [];
  let cursor = null;
  let hitOld = false;
  let scannedPages = 0;
  let bsOk = false;
  let bsComplete = false;
  let bsErr = "";
  const cutoff = minDepositAtMs > 0 ? (minDepositAtMs - 180000) : 0;
  try {
    for (let pg = 0; pg < maxPages; pg++) {
      let url = `${BLOCKSCOUT_API}/addresses/${vaultL}/token-transfers?filter=from`;
      if (cursor) {
        const qs = new URLSearchParams();
        for (const [k, v] of Object.entries(cursor)) if (v !== undefined && v !== null) qs.set(k, String(v));
        const s = qs.toString();
        if (s) url += "&" + s;
      }
      const data = await fetchJsonWithRetry(url, 6000);
      if (!data || typeof data !== "object" || !Array.isArray(data.items)) {
        bsErr = "BAD_BLOCKSCOUT_SHAPE";
        break;
      }
      scannedPages++;
      const list = data.items;
      for (const it of list) {
        outItems.push(it);
        const ts = Date.parse((it && it.timestamp) || "") || 0;
        if (cutoff > 0 && ts > 0 && ts < cutoff) hitOld = true;
      }
      cursor = (data && data.next_page_params && typeof data.next_page_params === "object") ? data.next_page_params : null;
      if (hitOld || !cursor || list.length === 0) {
        bsOk = true;
        bsComplete = hitOld || !cursor;
        break;
      }
      if (pg === maxPages - 1) {
        bsOk = true;
        bsComplete = false;
      }
    }
  } catch (e) {
    bsErr = (e && e.message) || "VAULT_SCAN_FAIL";
  }
  if (bsOk && (minDepositAtMs <= 0 || bsComplete)) {
    return { ok: true, complete: bsComplete, scannedPages, source: "blockscout", items: outItems };
  }
  // Blockscout 报 500/超时或分页不够覆盖入场时间窗时，自动降级为直连链上 RPC 严格分片 eth_getLogs 权威扫描：
  // 1) 强制校验受监控代币名单非空（杜绝无 address 过滤遭假合约注入）
  // 2) 强制用部分 Blockscout 已观察到的出账记录逐笔唯一消耗对账，确保 RPC 不漏任何一笔已确认转出
  const obsReq = extractObservedRequirements(
    outItems,
    (tok, from) => trackedSet.has(tok) && from === vaultL,
    minDepositAtMs
  );
  if (!obsReq.ok) {
    return { ok: false, complete: false, scannedPages, err: obsReq.err || "OBS_INVALID", items: [] };
  }
  const rpcRes = await scanErc20LogsViaRpc(
    [{ address: trackedTokens, topics: [T_XFER, padTopicAddr(vaultL)] }],
    minDepositAtMs,
    {
      defaultDays: 7,
      requireComplete: minDepositAtMs > 0,
      minRequiredHeadNum: obsReq.maxBlockNum,
      minRequiredHeadTsMs: obsReq.maxTsMs
    }
  );
  if (rpcRes.ok) {
    if (minDepositAtMs > 0 && !rpcRes.complete) {
      return { ok: false, complete: false, scannedPages: rpcRes.scannedPages, source: "rpc", err: "RPC_RANGE_EXCEEDED", items: [] };
    }
    const rec = reconcileObservedWithRpc(obsReq.relevant, rpcRes.items);
    if (!rec.ok) {
      return { ok: false, complete: false, scannedPages: rpcRes.scannedPages, err: rec.err || "RPC_MISSING_OBSERVED_TX", items: [] };
    }
    return rpcRes;
  }
  return {
    ok: false,
    complete: false,
    scannedPages,
    err: (bsOk && !bsComplete ? "BS_INCOMPLETE" : (bsErr || "BS_FAIL")) + "|RPC:" + (rpcRes.err || "FAIL"),
    items: []
  };
}

// 单次扫描共享的区块浏览器限速排队门：严格控制并发上限 + 启动间隔 + 收到 429 后全队列自适应退避
function createBsPacer(maxConcurrent, minStartGapMs) {
  const cap = Math.max(1, Number(maxConcurrent) || 2);
  const gap = Math.max(0, Number(minStartGapMs) || 180);
  let active = 0;
  let nextStartAt = 0;
  const queue = [];
  let drainTimer = null;

  function scheduleDrain() {
    if (drainTimer || active >= cap || !queue.length) return;
    const wait = nextStartAt - Date.now();
    if (wait > 0) {
      drainTimer = setTimeout(() => {
        drainTimer = null;
        drain();
      }, wait);
      return;
    }
    drain();
  }

  function drain() {
    while (active < cap && queue.length) {
      const now = Date.now();
      if (now < nextStartAt) {
        scheduleDrain();
        return;
      }
      const job = queue.shift();
      active++;
      nextStartAt = now + gap;
      Promise.resolve()
        .then(() => job.fn())
        .then(job.resolve, job.reject)
        .finally(() => {
          active--;
          scheduleDrain();
        });
    }
  }

  return {
    run(fn, priority) {
      const pri = Number(priority) || 0;
      return new Promise((resolve, reject) => {
        const entry = { fn, pri, resolve, reject };
        if (pri === 0) {
          let pos = queue.length;
          for (let i = 0; i < queue.length; i++) {
            if (queue[i].pri > pri) { pos = i; break; }
          }
          queue.splice(pos, 0, entry);
        } else {
          queue.push(entry);
        }
        scheduleDrain();
      });
    },
    coolDown(waitMs) {
      const ms = Math.max(150, Math.min(3500, Number(waitMs) || 800));
      const until = Date.now() + ms;
      if (until > nextStartAt) nextStartAt = until;
    }
  };
}

function parseRetryAfterMs(headerVal) {
  if (!headerVal) return 0;
  const s = String(headerVal).trim();
  if (/^\d+(\.\d+)?$/.test(s)) {
    const sec = Number(s);
    if (Number.isFinite(sec) && sec > 0) return Math.max(400, Math.min(3000, Math.round(sec * 1000)));
  }
  const dt = Date.parse(s);
  if (Number.isFinite(dt)) {
    const diff = dt - Date.now();
    if (diff > 0) return Math.max(400, Math.min(3000, diff));
  }
  return 0;
}

async function fetchJsonWithRetry(url, timeoutMs, retryOpts) {
  const ms = timeoutMs || 7000;
  const opts = (retryOpts && typeof retryOpts === "object") ? retryOpts : null;
  const pacer = opts && opts.pacer && typeof opts.pacer.run === "function" ? opts.pacer : null;
  const priority = opts ? (Number(opts.priority) || 0) : 0;
  const maxAttempts = Math.max(1, Math.min(5, (opts && Number(opts.maxAttempts)) || 4));
  const maxTotalMs = Math.max(ms, (opts && Number(opts.maxTotalMs)) || 15000);
  const startedAt = Date.now();
  let lastErr = null;
  let nextBackoffMs = 0;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (attempt > 0) {
      const remaining = maxTotalMs - (Date.now() - startedAt);
      if (remaining <= 250) break;
      const waitMs = Math.min(nextBackoffMs || (450 * attempt), Math.max(200, remaining - 200));
      await new Promise((r) => setTimeout(r, waitMs));
    }
    const doOne = async () => {
      const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
      let timedOut = false;
      const timer = ctrl ? setTimeout(() => { timedOut = true; try { ctrl.abort(); } catch (e) {} }, ms) : null;
      try {
        const r = await fetch(url, {
          headers: { "user-agent": "AiLGNS-Audit/1.0", "accept": "application/json" },
          signal: ctrl ? ctrl.signal : undefined
        });
        if (!r.ok) {
          const err = new Error("HTTP_" + r.status);
          if (r.status === 429) {
            err.retryAfterMs = parseRetryAfterMs(r.headers && r.headers.get && r.headers.get("retry-after"));
          }
          if (r.status >= 400 && r.status < 500 && r.status !== 429) {
            err.noRetry = true;
          }
          throw err;
        }
        const j = await r.json();
        return j;
      } catch (e) {
        if (timedOut || (e && e.name === "AbortError")) throw new Error("HTTP_TIMEOUT");
        throw e;
      } finally {
        if (timer) clearTimeout(timer);
      }
    };
    try {
      return pacer ? await pacer.run(doOne, priority) : await doOne();
    } catch (e) {
      lastErr = e;
      if (e && e.noRetry) break;
      const msg = String((e && e.message) || "");
      if (msg === "HTTP_429") {
        const base = (e && e.retryAfterMs) ? e.retryAfterMs : Math.min(2400, 550 * (attempt + 1));
        nextBackoffMs = base + Math.floor(Math.random() * 180);
        if (pacer && typeof pacer.coolDown === "function") pacer.coolDown(nextBackoffMs);
      } else {
        nextBackoffMs = Math.min(1800, 350 * (attempt + 1));
      }
    }
  }
  throw lastErr || new Error("FETCH_FAIL");
}

async function scanAddrTransfersWithFallback(vaultAddr, targetAddr, tokenAddr, depositAtMs, includeIncoming) {
  const vaultL = low(vaultAddr);
  const targetL = low(targetAddr);
  const tokL = low(tokenAddr);
  const cutoffMs = depositAtMs > 0 ? (depositAtMs - 180000) : 0;
  const allItems = [];
  let curCursor = null;
  let hitOld = false;
  let scannedPages = 0;
  let bsOk = false;
  let bsComplete = false;
  let bsErr = "";
  try {
    for (let p = 0; p < 6; p++) {
      let url = `${BLOCKSCOUT_API}/addresses/${targetL}/token-transfers`;
      if (curCursor) {
        const qs = new URLSearchParams();
        for (const [k, v] of Object.entries(curCursor)) {
          if (v !== undefined && v !== null) qs.set(k, String(v));
        }
        const qStr = qs.toString();
        if (qStr) url += "?" + qStr;
      }
      const data = await fetchJsonWithRetry(url, 6000);
      if (!data || typeof data !== "object" || !Array.isArray(data.items)) {
        bsErr = "BAD_BLOCKSCOUT_SHAPE";
        break;
      }
      scannedPages++;
      const items = data.items;
      for (const it of items) {
        allItems.push(it);
        const ts = Date.parse((it && it.timestamp) || "") || 0;
        if (cutoffMs > 0 && ts > 0 && ts < cutoffMs) hitOld = true;
      }
      curCursor = (data && data.next_page_params && typeof data.next_page_params === "object") ? data.next_page_params : null;
      if (hitOld || !curCursor || items.length === 0) {
        bsOk = true;
        bsComplete = hitOld || !curCursor;
        break;
      }
      if (p === 5) {
        bsOk = true;
        bsComplete = false;
      }
    }
  } catch (e) {
    bsErr = (e && e.message) || "SCAN_FAIL";
  }
  if (bsOk && bsComplete) {
    return { ok: true, complete: true, scannedPages, items: allItems };
  }
  if (depositAtMs > 0 && isAddr(vaultL) && isAddr(targetL) && isAddr(tokL)) {
    const obsReq = extractObservedRequirements(
      allItems,
      (tok, from, to) => tok === tokL && ((from === vaultL && to === targetL) || (includeIncoming && from === targetL && to === vaultL)),
      depositAtMs
    );
    if (!obsReq.ok) {
      return { ok: false, complete: false, scannedPages, err: obsReq.err || "OBS_INVALID", items: [] };
    }
    const filters = [{ address: tokL, topics: [T_XFER, padTopicAddr(vaultL), padTopicAddr(targetL)] }];
    if (includeIncoming) {
      filters.push({ address: tokL, topics: [T_XFER, padTopicAddr(targetL), padTopicAddr(vaultL)] });
    }
    const rpcRes = await scanErc20LogsViaRpc(filters, depositAtMs, {
      requireComplete: true,
      minRequiredHeadNum: obsReq.maxBlockNum,
      minRequiredHeadTsMs: obsReq.maxTsMs
    });
    if (rpcRes.ok && rpcRes.complete) {
      const rec = reconcileObservedWithRpc(obsReq.relevant, rpcRes.items);
      if (!rec.ok) {
        return { ok: false, complete: false, scannedPages: rpcRes.scannedPages, err: rec.err || "RPC_MISSING_OBSERVED_TX", items: [] };
      }
      return { ok: true, complete: true, scannedPages: rpcRes.scannedPages, items: rpcRes.items };
    }
    if (bsOk && !bsComplete) return { ok: false, complete: false, scannedPages, err: "INCOMPLETE_HISTORY", items: [] };
    return {
      ok: false,
      complete: false,
      scannedPages,
      err: (bsErr || "SCAN_FAIL") + "|RPC:" + (rpcRes.err || "INCOMPLETE"),
      items: []
    };
  }
  if (bsOk && !bsComplete) return { ok: false, complete: false, scannedPages, err: "INCOMPLETE_HISTORY", items: [] };
  return { ok: false, complete: false, scannedPages, err: bsErr || "SCAN_FAIL", items: [] };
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
    if (x && x.status === "refunded" && isTx(x.returnTx)) recRefundSet.add(low(x.returnTx));
  }
  for (const py of (payouts || [])) {
    if (py && py.status === "paid" && isTx(py.payTx)) recPayoutSet.add(low(py.payTx));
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
  const payLedgerForScanRes = kv ? await loadPayLedgerStrict(kv) : { ok: true, byPayout: {}, recent: [] };
  if (!payLedgerForScanRes.ok) {
    return {
      scanOk: false,
      scanErr: "PAY_LEDGER_FAIL:" + payLedgerForScanRes.error,
      scannedPages: 0,
      inTxs: [],
      outTxs: [],
      unrecordedOuts: [],
      totalInWei: 0n,
      totalOutWei: 0n,
      unrecordedOutAfterDepositWei: 0n
    };
  }
  const recordedOutWeiByTxTo = buildRecordedOutWeiByTxTo(entries, payouts, rfLedger, payLedgerForScanRes);

  const userScan = await scanAddrTransfersWithFallback(vault, user, tokenAddr, depositAtMs, true);
  let scannedPages = userScan.scannedPages || 0;
  if (!userScan.ok) {
    return {
      scanOk: false,
      scanErr: userScan.err || "SCAN_FAIL",
      scannedPages,
      inTxs: [],
      outTxs: [],
      unrecordedOuts: [],
      totalInWei: 0n,
      totalOutWei: 0n,
      unrecordedOutAfterDepositWei: 0n
    };
  }

  const raw = classifyUserVaultTransfers(userScan.items, {
    vault,
    user,
    tokenAddr,
    tokenDec,
    depositAtMs,
    recordedRefundTxs: recRefundSet,
    recordedPayoutTxs: recPayoutSet,
    recordedOutWeiByTxTo
  });

  // 若已核实改派安全新退款地址，同样完整扫描「专户 → 新退款地址」的转出流水并校验分页覆盖，彻底杜绝向新地址重复退币
  let extraOutTxs = [];
  if (extraAddr) {
    const extraScan = await scanAddrTransfersWithFallback(vault, extraAddr, tokenAddr, depositAtMs, false);
    scannedPages += (extraScan.scannedPages || 0);
    if (!extraScan.ok) {
      return {
        scanOk: false,
        scanErr: "SAFE_ADDR_" + (extraScan.err || "SCAN_FAIL"),
        scannedPages,
        inTxs: [],
        outTxs: [],
        unrecordedOuts: [],
        totalInWei: 0n,
        totalOutWei: 0n,
        unrecordedOutAfterDepositWei: 0n
      };
    }
    const rawExtra = classifyUserVaultTransfers(extraScan.items, {
      vault,
      user: extraAddr,
      tokenAddr,
      tokenDec,
      depositAtMs,
      recordedRefundTxs: recRefundSet,
      recordedPayoutTxs: recPayoutSet,
      recordedOutWeiByTxTo
    });
    extraOutTxs = (rawExtra.outTxs || []).map((o) => ({ ...o, toAddr: extraAddr }));
    for (const o of (rawExtra.unrecordedOuts || [])) {
      raw.unrecordedOuts.push({ ...o, toAddr: extraAddr });
    }
  }

  // 严禁静默截断候选未登记转出（超出单次安全复核上限立即 fail-closed 拦截！）
  if (raw.unrecordedOuts.length > 10) {
    return {
      scanOk: false,
      scanErr: "TOO_MANY_UNRECORDED_OUTS:" + raw.unrecordedOuts.length,
      scannedPages,
      inTxs: raw.inTxs,
      outTxs: raw.outTxs.concat(extraOutTxs),
      unrecordedOuts: [],
      totalInWei: raw.totalInWei,
      totalOutWei: raw.totalOutWei,
      unrecordedOutAfterDepositWei: 0n
    };
  }

  // 对 Blockscout 标出的全部未登记转出，二次直连 RPC 严格核验回执并按 (tx,tokenAddr,to) 精确净额核对（废除无金额记录的交易级放行，RPC/KV 异常一律 fail-closed！）
  const verifiedUnrec = [];
  let unrecWei = 0n;
  const tokAddrL = low(tokenAddr);
  for (const o of raw.unrecordedOuts) {
    if (bindTxL && o.tx === bindTxL) continue;
    const toCheck = low(o.toAddr || user);
    let kvRfRes, kvPtRes, txUseRes, rfTxUseRes, rc;
    try {
      [kvRfRes, kvPtRes, txUseRes, rfTxUseRes, rc] = await Promise.all([
        kv ? kvGetTextStrict(kv, "lpmatch:rftx:" + o.tx, "退款防重键") : Promise.resolve({ ok: true, missing: true, data: null }),
        kv ? kvGetTextStrict(kv, "lpmatch:ptx:" + o.tx, "打款防重键") : Promise.resolve({ ok: true, missing: true, data: null }),
        kv ? kvGetJsonStrict(kv, K_PAY_TX_USE + o.tx, "打款交易消费键") : Promise.resolve({ ok: true, missing: true, data: null }),
        kv ? kvGetJsonStrict(kv, K_RF_TX_USE + o.tx, "退款交易消费键") : Promise.resolve({ ok: true, missing: true, data: null }),
        rpc("eth_getTransactionReceipt", [o.tx])
      ]);
    } catch (e) {
      return {
        scanOk: false,
        scanErr: "RPC_VERIFY_FAIL:" + ((e && e.message) || e),
        scannedPages,
        inTxs: raw.inTxs,
        outTxs: raw.outTxs.concat(extraOutTxs),
        unrecordedOuts: [],
        totalInWei: raw.totalInWei,
        totalOutWei: raw.totalOutWei,
        unrecordedOutAfterDepositWei: 0n
      };
    }
    if (!kvRfRes.ok || !kvPtRes.ok || !txUseRes.ok || !rfTxUseRes.ok) {
      return {
        scanOk: false,
        scanErr: "KV_VERIFY_FAIL",
        scannedPages,
        inTxs: raw.inTxs,
        outTxs: raw.outTxs.concat(extraOutTxs),
        unrecordedOuts: [],
        totalInWei: raw.totalInWei,
        totalOutWei: raw.totalOutWei,
        unrecordedOutAfterDepositWei: 0n
      };
    }
    // Astra B2 严格熔断：Blockscout 已报告专户转出候选，若 RPC 返回 null、格式异常或与索引矛盾（status !== 0x1），严禁跳过放行！
    if (!rc || typeof rc !== "object" || rc.status !== "0x1") {
      return {
        scanOk: false,
        scanErr: !rc ? ("RECEIPT_NULL:" + o.tx) : ("RECEIPT_STATUS_CONFLICT:" + String(rc.status || "missing") + ":" + o.tx),
        scannedPages,
        inTxs: raw.inTxs,
        outTxs: raw.outTxs.concat(extraOutTxs),
        unrecordedOuts: [],
        totalInWei: raw.totalInWei,
        totalOutWei: raw.totalOutWei,
        unrecordedOutAfterDepositWei: 0n
      };
    }
    const exactWei = sumTransfer(rc, tokenAddr, vault, toCheck);
    if (exactWei <= 0n) continue;
    // Astra R7 W6：优先按 (tx:tokenAddr:to) 三元键读取已核销净额，仅在历史无币种记录时回退 tx:to！
    const tokKey = o.tx + ":" + tokAddrL + ":" + toCheck;
    let recForTxTo = (recordedOutWeiByTxTo[tokKey] !== undefined ? recordedOutWeiByTxTo[tokKey] : recordedOutWeiByTxTo[o.tx + ":" + toCheck]) || 0n;
    const kvRf = kvRfRes.data;
    const kvPt = kvPtRes.data;
    if (kvRf) {
      try {
        const pr = JSON.parse(kvRf);
        if (pr && pr.batch === true && (!pr.tokenAddr || low(pr.tokenAddr) === tokAddrL) && pr.usedByTo && pr.usedByTo[toCheck]) {
          const w = toBi(pr.usedByTo[toCheck]);
          if (w > recForTxTo) recForTxTo = w;
        }
      } catch (e) {}
    }
    if (kvPt) {
      try {
        const pp = JSON.parse(kvPt);
        if (pp && pp.batch === true && (!pp.tokenAddr || low(pp.tokenAddr) === tokAddrL) && pp.usedByTo && pp.usedByTo[toCheck]) {
          const w = toBi(pp.usedByTo[toCheck]);
          if (w > recForTxTo) recForTxTo = w;
        }
      } catch (e) {}
    }
    if (txUseRes.data && txUseRes.data.records && typeof txUseRes.data.records === "object" && (!txUseRes.data.tokenAddr || low(txUseRes.data.tokenAddr) === tokAddrL)) {
      let useSum = 0n;
      for (const r of Object.values(txUseRes.data.records)) {
        if (r && low(r.to) === toCheck) useSum += toBi(r.paidWei);
      }
      if (useSum > recForTxTo) recForTxTo = useSum;
    }
    if (rfTxUseRes.data && rfTxUseRes.data.records && typeof rfTxUseRes.data.records === "object" && (!rfTxUseRes.data.tokenAddr || low(rfTxUseRes.data.tokenAddr) === tokAddrL)) {
      let rfUseSum = 0n;
      for (const r of Object.values(rfTxUseRes.data.records)) {
        if (r && low(r.to || r.refundedTo) === toCheck) rfUseSum += toBi(r.refundedWei || r.amtWei);
      }
      if (rfUseSum > recForTxTo) recForTxTo = rfUseSum;
    }
    const netUnrec = exactWei > recForTxTo ? (exactWei - recForTxTo) : 0n;
    if (netUnrec <= 0n) { o.matchedKind = "recorded_full"; continue; }
    o.wei = netUnrec.toString();
    o.amtNum = tokenDec === 9 ? Math.floor(toDec(netUnrec, 9) * 100) / 100 : r6(toDec(netUnrec, tokenDec));
    o.rpcVerified = true;
    verifiedUnrec.push(o);
    unrecWei += netUnrec;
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
 * 单笔与批量退款共用的 0 Gas 复投权威来源核验：
 * 强制核查 K_PAY_STATE（或降级回查 K_PAY_LEDGER）的 paid 终态、所有者、币种、无差额、未关闭及累计已用/已退本金！
 */
async function verifyReinvestSource(kv, en, entries, payouts, rfLedger, payLedResOpt) {
  const txL = low(en && en.depositTx);
  const explicitReinvId = String((en && en.reinvestId) || (txL.startsWith("reinvest-") && txL !== "reinvest-compound" ? String(en.depositTx || "").slice("reinvest-".length) : "")).trim();
  const isLegacyReinvest = !explicitReinvId && txL === "reinvest-compound";
  if (!explicitReinvId && !isLegacyReinvest) {
    return { ok: false, code: "MISSING_DEPOSIT_TX", error: "份额缺少合法的链上入场交易哈希或复投凭证，严禁退款！" };
  }
  const ailAddr = low(LPMATCH.tokens.ailgns.addr);
  if (low(en.tokenAddr) !== ailAddr) {
    return { ok: false, code: "NO_REINVEST_REC", error: "复投份额币种与 AiLGNS 不符，严禁退款！" };
  }

  let activeOrExitedSameTxWei = 0n;
  let kvRefundedSameTxWei = 0n;
  let onChainDepositWei = 0n;
  let depositAtMs = Number(en.depositAt) || 0;
  let reinvKey = "";

  if (explicitReinvId) {
    reinvKey = "reinv:" + explicitReinvId;
    let authRec = null;
    if (kv) {
      const stR = await kvGetJsonStrict(kv, K_PAY_STATE + explicitReinvId, "复投权威凭证 " + explicitReinvId);
      if (!stR.ok) return { ok: false, code: "KV_FAIL", status: 503, error: stR.error };
      if (!stR.missing && stR.data) authRec = stR.data;
    }
    if (!authRec) {
      let plR = payLedResOpt;
      if (!plR && kv) {
        plR = await loadPayLedgerStrict(kv);
        if (!plR.ok) return { ok: false, code: "KV_FAIL", status: 503, error: plR.error };
      }
      authRec = (plR && plR.byPayout) ? plR.byPayout[explicitReinvId] : null;
    }
    const authOk = Boolean(
      authRec &&
      authRec.state === "paid" &&
      authRec.kind === "reinvest" &&
      !authRec.reinvestClosed &&
      low(authRec.to) === low(en.user) &&
      low(authRec.tokenAddr) === ailAddr &&
      (!authRec.shortfallMicro || authRec.shortfallMicro === "0")
    );
    if (!authOk) {
      return { ok: false, code: "NO_REINVEST_REC", error: "未查到有效且足额的 0 Gas 复投权威记录（" + explicitReinvId + "），严禁退款！" };
    }
    onChainDepositWei = toBi(authRec.paidWei);
    if (onChainDepositWei <= 0n) {
      return { ok: false, code: "NO_REINVEST_REC", error: "复投权威金额异常（≤ 0），严禁退款！" };
    }
    if (Number(authRec.at) > 0) depositAtMs = Number(authRec.at);
    const expectedDepTxL = low("reinvest-" + explicitReinvId);
    let usedReinvWei = 0n;
    for (const x of (entries || [])) {
      if (!x || low(x.user) !== low(en.user)) continue;
      const matchReinv = (x.reinvestId && String(x.reinvestId) === explicitReinvId) || low(x.depositTx) === expectedDepTxL;
      if (!matchReinv) continue;
      if (x.status === "active" || x.status === "exit_requested" || x.status === "exited") {
        activeOrExitedSameTxWei += toBi(x.amtWei);
      } else if (x.status === "refunded") {
        usedReinvWei += toBi(x.amtWei);
      }
    }
    let rfLedReinvWei = 0n;
    if (rfLedger && rfLedger.byEntry) {
      for (const r of Object.values(rfLedger.byEntry)) {
        if (r && (String(r.reinvestId || "") === explicitReinvId || low(r.depositTx) === expectedDepTxL)) {
          rfLedReinvWei += toBi(r.settledWei || r.refundedWei || 0n);
        }
      }
    }
    kvRefundedSameTxWei = rfLedReinvWei > usedReinvWei ? rfLedReinvWei : usedReinvWei;
    return {
      ok: true,
      reinvKey,
      explicitReinvId,
      isLegacyReinvest: false,
      onChainDepositWei,
      depositAtMs,
      activeOrExitedSameTxWei,
      kvRefundedSameTxWei,
      label: "复投凭证 " + explicitReinvId + " 权威实扣 " + fmtWeiClean(onChainDepositWei, 18) + " AiLGNS"
    };
  }

  // 历史旧版 reinvest-compound 隔离兼容
  reinvKey = "legacy-reinv:" + low(en.user);
  let totalReinvWei = 0n;
  for (const py of (payouts || [])) {
    if (py && py.kind === "reinvest" && py.status === "paid" && low(py.to) === low(en.user) && (!py.payTx || low(py.payTx) === "reinvest-compound")) {
      totalReinvWei += py.paidWei ? toBi(py.paidWei) : decimalToWei(py.amt, 18);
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
  let rfLedLegacyWei = 0n;
  if (rfLedger && rfLedger.byEntry) {
    for (const r of Object.values(rfLedger.byEntry)) {
      if (r && low(r.user) === low(en.user) && low(r.depositTx) === "reinvest-compound") {
        rfLedLegacyWei += toBi(r.settledWei || r.refundedWei || 0n);
      }
    }
  }
  onChainDepositWei = totalReinvWei;
  kvRefundedSameTxWei = rfLedLegacyWei > usedReinvWei ? rfLedLegacyWei : usedReinvWei;
  if (onChainDepositWei <= 0n) {
    return { ok: false, code: "NO_REINVEST_REC", error: "未查到有效的历史 0 Gas 分红复投来源记录，严禁退款！" };
  }
  return {
    ok: true,
    reinvKey,
    explicitReinvId: "",
    isLegacyReinvest: true,
    onChainDepositWei,
    depositAtMs,
    activeOrExitedSameTxWei,
    kvRefundedSameTxWei,
    label: "累计已核销历史复投 " + fmtWeiClean(onChainDepositWei, 18) + " AiLGNS（隔离核算）"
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

async function checkAddrEip7702(addr, policy) {
  const a = low(addr);
  if (!isAddr(a)) return { ok: false, is7702: false, blocked: true, delegate: "", safe7702: false, malicious: false, maliciousReason: "地址格式非法" };
  let code;
  try { code = await rpc("eth_getCode", [a, "latest"]); } catch (e) {
    return { ok: false, is7702: false, blocked: true, delegate: "", safe7702: false, malicious: false, maliciousReason: "链上读取地址代码超时" };
  }
  const chk = inspectCodeEip7702(code, policy);
  if (!chk.ok) return { ok: false, is7702: false, blocked: true, delegate: "", safe7702: false, malicious: false, maliciousReason: chk.error || "代码核验失败" };
  if (!chk.is7702) return { ok: true, is7702: false, blocked: false, delegate: "", safe7702: false, malicious: false, maliciousReason: "" };
  return {
    ok: true,
    is7702: true,
    blocked: !!chk.blocked,
    delegate: chk.delegate || "",
    safe7702: !!chk.safe7702,
    safeLabel: chk.safeLabel || "",
    malicious: chk.code === "MALICIOUS_EIP7702",
    maliciousReason: chk.code === "MALICIOUS_EIP7702" ? (chk.error || "") : ""
  };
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
  const explicitReinvId = String(en.reinvestId || (txL.startsWith("reinvest-") && txL !== "reinvest-compound" ? String(en.depositTx || "").slice("reinvest-".length) : "")).trim();
  const isLegacyReinvest = !explicitReinvId && txL === "reinvest-compound";
  const isReinvest = Boolean(explicitReinvId) || isLegacyReinvest;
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

  // 0) 最高优先级：被盗/黑客防盗黑名单严格读取与硬拦截（fail-closed：KV 读取失败一律拒放行！）
  let blMap = opts.blacklistMap || null;
  if (!blMap) {
    if (kv) {
      const blStrict = await loadBlacklistMapStrict(kv);
      if (!blStrict.ok) {
        addChk(false, "防盗黑名单校验", blStrict.error, "bad");
        return { ok: false, code: "KV_FAIL", status: 503, error: blStrict.error, checks };
      }
      blMap = blStrict.map;
    } else {
      blMap = {};
    }
  }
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
      if (opts.skipPreBroadcastBlocks === true) {
        addChk(true, "广播后黑名单审计标记", "⚠️ 该笔交易已上链广播，当前地址已被列入黑名单（" + blockInfo.reason + "），按链上事实记账并告警", "warn");
      } else {
        addChk(false, "防盗黑名单拦截", blockInfo.reason, "bad");
        return {
          ok: false,
          code: "BLACKLISTED_ADDR",
          error: "🚨 安全拦截：该钱包已列入被盗/黑客安全黑名单（" + blockInfo.reason + "），严禁原路退款或打款给黑客！如需核实真实失主，请人工核对工单后再登记安全新退款地址。",
          checks,
          blockInfo
        };
      }
    } else {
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
    }
  } else {
    addChk(true, "防盗黑名单校验", "该地址未在被盗/黑客黑名单中");
  }

  // 0b) 2026-12-24 策略升级：平台已全面放行 EIP-7702 智能钱包（不再自动拦截 7702 合约；被盗报失继续由第 0 步防盗黑名单与 #/rescue 资产代抢保障）
  const eip7702 = { is7702: false, delegate: "", safe7702: false, safeLabel: "", malicious: false, maliciousReason: "" };
  if (opts.forPayout || opts.requireScan !== false) {
    addChk(true, "EIP-7702 放行策略", "平台已全面放行 EIP-7702 智能钱包（仅防盗黑名单与争议挂起拦截）");
  }

  // 1) 独立永久防重键 + 权威状态机 K_RF_STATE + 互斥打款锁全部严格读取（Astra B1 & B3：零静默吞错、单笔与批量双向互斥！）
  const nowMsAud = Date.now();
  let doneEn = null, doneTx = null, lockEn = null, lockTx = null, rfState = null, batchLocksMap = {};
  if (kv) {
    const [doneEnR, doneTxR, lockEnR, lockTxR, rfStR, batchLkR] = await Promise.all([
      kvGetJsonStrict(kv, K_RF_DONE_EN + en.id, "单笔退款永久防重键"),
      hasOnChainTx ? kvGetJsonStrict(kv, K_RF_DONE_TX + txL, "入场交易退款防重键") : Promise.resolve({ ok: true, missing: true, data: null }),
      kvGetJsonStrict(kv, K_RF_LOCK_EN + en.id, "单笔退款锁键"),
      hasOnChainTx ? kvGetJsonStrict(kv, K_RF_LOCK_TX + txL, "入场交易退款锁键") : Promise.resolve({ ok: true, missing: true, data: null }),
      kvGetJsonStrict(kv, K_RF_STATE + en.id, "退款权威状态机键"),
      loadBatchLocksStrict(kv, nowMsAud)
    ]);
    if (!doneEnR.ok || !doneTxR.ok || !lockEnR.ok || !lockTxR.ok || !rfStR.ok || !batchLkR.ok) {
      const kErr = doneEnR.error || doneTxR.error || lockEnR.error || lockTxR.error || rfStR.error || batchLkR.error;
      addChk(false, "防重与互斥锁读取", kErr, "bad");
      return { ok: false, code: "KV_FAIL", status: 503, error: kErr, checks };
    }
    doneEn = doneEnR.data;
    doneTx = doneTxR.data;
    lockEn = lockEnR.data;
    lockTx = lockTxR.data;
    rfState = rfStR.data;
    batchLocksMap = batchLkR.map;
  }
  const lockBatch = batchLocksMap && batchLocksMap[en.id] ? batchLocksMap[en.id] : null;

  const ledgerEn = rfLedger && rfLedger.byEntry ? rfLedger.byEntry[en.id] : null;
  const ledgerTx = (hasOnChainTx && rfLedger && rfLedger.byTx) ? rfLedger.byTx[txL] : null;

  if (en.status === "refunded" || doneEn || ledgerEn || (rfState && rfState.state === "refunded")) {
    const prevTx = (doneEn && doneEn.refundTx) || (rfState && rfState.refundTx) || (ledgerEn && ledgerEn.refundTx) || en.returnTx || "";
    addChk(false, "永久防重账本校验", "该份额已完成原路退款" + (prevTx ? ("（交易 " + prevTx.slice(0, 12) + "…）") : ""));
    return { ok: false, code: "ALREADY_REFUNDED", error: "该份额已完成原路退款" + (prevTx ? ("（交易 " + prevTx.slice(0, 12) + "…）") : "") + "，严禁重复退款！", checks, prevTx };
  }
  addChk(true, "永久防重账本校验", "该份额从未退过款");

  // 权威退款状态机优先互斥检查（broadcasting/broadcasted 永不因 TTL 失效；单笔/批量统一拦截！）
  if (rfState && isRfLockBlocking(rfState, nowMsAud)) {
    const sameOwnedAcq = Boolean(!opts.forCancel && ignoreLockToken && rfState.lockToken === ignoreLockToken && rfState.state === "acquired");
    const sameBindTx = Boolean(!opts.forCancel && bindRefundTx && rfState.state === "broadcasted" && isTx(rfState.refundTx) && low(rfState.refundTx) === bindRefundTx);
    const sameOwnedBc = Boolean(!opts.forCancel && bindRefundTx && ignoreLockToken && rfState.lockToken === ignoreLockToken && (rfState.state === "broadcasting" || rfState.state === "broadcasted"));
    if (!sameOwnedAcq && !sameBindTx && !sameOwnedBc) {
      const msg = rfState.state === "broadcasted" && rfState.refundTx
        ? ("该份额已广播退币交易（" + rfState.refundTx.slice(0, 14) + "…），请直接核销该笔交易，严禁重复发币或撤销！")
        : (rfState.state === "broadcasting"
          ? "该份额正处于链上广播退币保护期（无 TTL 自动解锁），严禁重复发币或撤销！"
          : "该份额正在被另一窗口/批次锁定退币中，请勿重复操作！");
      addChk(false, "权威退款状态机互斥锁", msg, "bad");
      return { ok: false, code: "PAYOUT_LOCKED", status: 409, error: msg, checks, lock: rfState };
    }
  }

  const activeLock = (lockEn && (!ignoreLockToken || lockEn.lockToken !== ignoreLockToken))
    ? lockEn
    : ((lockBatch && (!ignoreLockToken || lockBatch.lockToken !== ignoreLockToken))
      ? lockBatch
      : ((lockTx && (!ignoreLockToken || lockTx.lockToken !== ignoreLockToken)) ? lockTx : null));
  if (activeLock) {
    const ageSec = Math.max(0, Math.round((nowMsAud - (Number(activeLock.lockedAt) || 0)) / 1000));
    addChk(false, "防并发打款互斥锁", "已被另一窗口锁定处理中（" + ageSec + " 秒前）");
    return {
      ok: false,
      code: "PAYOUT_LOCKED",
      status: 409,
      error: opts.forCancel
        ? "专户正在核验打款退币中，暂不可撤销退款，请等待链上到账或 3 分钟后刷新重试"
        : "该笔份额正在被另一窗口/设备核验退款中（" + ageSec + " 秒前锁定），请勿重复点击！如需解除请 3 分钟后再试或关闭原窗口。",
      checks,
      lock: activeLock
    };
  }
  addChk(true, "防并发打款互斥锁", "当前无并发打款冲突");

  // 1b) 若已部署 V2 链上订单防重合约，退款发币与撤销退款前一律直查合约 executedOrder(vault, refundOrderId(en.id))，已执行立即熔断！
  if ((opts.forPayout === true || opts.forCancel === true) && !bindRefundTx && isAddr(cfg.batchSenderV2)) {
    const oidChk = refundOrderId(en.id);
    const v2Chk = await queryV2ExecutedBatch(cfg.batchSenderV2, cfg.vault, [oidChk]);
    if (!v2Chk.ok) {
      addChk(false, "V2 合约链上防重核验", v2Chk.error, "bad");
      return { ok: false, code: "RPC_FAIL", status: 502, error: v2Chk.error, checks };
    }
    if (v2Chk.anyExecuted) {
      addChk(false, "V2 合约链上防重核验", "链上 V2 合约已永久标记该订单执行完成！", "bad");
      return { ok: false, code: "ALREADY_EXECUTED_ONCHAIN", status: 409, error: "🚨 链上 V2 防重合约证实份额 " + en.id + " 已执行过退币！严禁重发或撤销退款，请粘贴链上交易哈希核销！", checks };
    }
    addChk(true, "V2 合约链上防重核验", "链上防重表确认为未执行状态");
  }

  if (txL === "vault-balance") {
    addChk(false, "份额来源校验", "专户虚拟计入单不可发链上退款");
    return { ok: false, code: "VAULT_VIRTUAL", error: "专户内部计入单请使用「撤回余额」，严禁发链上退款", checks };
  }

  const bt = (batches || []).find((x) => x.id === en.batchId) || null;
  if (bt && isBatchLaunchPlanActive(bt, nowMsAud) && !bindRefundTx) {
    addChk(false, "发车计划互斥锁", "期次 " + bt.id + " 已冻结发车计划（" + bt.launchPlanId + "），核销或作废计划前禁止变更退款状态", "bad");
    return { ok: false, code: "BATCH_LAUNCH_LOCKED", status: 409, error: "🚨 期次 " + bt.id + " 已冻结发车计划，发车完成或作废计划前禁止变更退款状态！", checks };
  }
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
    if (en.status === "refund_requested" && bt && bt.status !== "open" && toBi(en.lpShares) > 0n) {
      return { ok: false, code: "LP_SHARES_ALLOCATED", error: "该份额已分配 LP 份额，禁止走发车前退款", checks };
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
    const rv = await verifyReinvestSource(kv, en, entries, payouts, rfLedger, opts.payLedger || null);
    if (!rv.ok) {
      addChk(false, "0 Gas 复投权威来源核验", rv.error);
      return { ok: false, code: rv.code || "NO_REINVEST_REC", error: rv.error, checks };
    }
    onChainDepositWei = rv.onChainDepositWei;
    depositAtMs = rv.depositAtMs;
    activeOrExitedSameTxWei = rv.activeOrExitedSameTxWei;
    kvRefundedSameTxWei = rv.kvRefundedSameTxWei;
    addChk(true, "0 Gas 复投权威来源核验", rv.label);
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

async function stagePendingEntries(kv, entryList) {
  if (!kv) return { ok: true, staged: [], failedIds: [] };
  const list = (Array.isArray(entryList) ? entryList : []).filter((en) => en && en.id && isTx(low(en.depositTx)));
  if (!list.length) return { ok: true, staged: [], failedIds: [] };
  const now = Date.now();
  const staged = [];
  const failedIds = [];
  await Promise.all(list.map(async (en) => {
    try {
      await kv.put(K_PEND_PREFIX + en.id, JSON.stringify({ ...en, stagedAt: now }), { expirationTtl: 7 * 86400 });
      staged.push(en.id);
    } catch (e) {
      failedIds.push(String(en.id));
    }
  }));
  return {
    ok: failedIds.length === 0,
    staged,
    failedIds,
    error: failedIds.length ? ("并发防丢保护键写入失败（" + failedIds.join(",") + "），请 3 秒后重试") : ""
  };
}

function hasEntryOrSiblingInList(entries, txL, entryId) {
  const eid = String(entryId || "");
  const pref = eid ? (eid + "-") : "";
  let fallback = null;
  for (const x of (entries || [])) {
    if (!x) continue;
    const txMatch = isTx(txL) && low(x.depositTx) === txL;
    const idMatch = Boolean(eid && String(x.id || "") === eid);
    if (txMatch && (!eid || idMatch)) return x; // 优先返回 depositTx 与 id 精确匹配的本尊份额
    if (!fallback && (txMatch || idMatch)) fallback = x;
    if (!fallback && eid) {
      const xid = String(x.id || "");
      const xroot = String(x.rootEntryId || "");
      if (xroot === eid || (pref && xid.startsWith(pref))) fallback = x;
    }
  }
  return fallback;
}

function classifyLedgerConsumptionForEntry(txL, entryId, rfLedger, payLedger, payouts) {
  const eid = String(entryId || "");
  const pref = eid ? (eid + "-") : "";
  if (rfLedger) {
    if (isTx(txL) && rfLedger.byTx && rfLedger.byTx[txL]) return { full: "rf_ledger_tx", partialOrActive: "" };
    if (eid && rfLedger.byEntry && rfLedger.byEntry[eid]) return { full: "rf_ledger_entry", partialOrActive: "" };
    for (const r of Object.values((rfLedger && rfLedger.byEntry) || {})) {
      if (!r) continue;
      if (isTx(txL) && low(r.depositTx) === txL) return { full: "rf_ledger_entry_tx", partialOrActive: "" };
      if (eid) {
        const rid = String(r.entryId || "");
        const rroot = String(r.rootEntryId || "");
        if (rid === eid || rroot === eid || (pref && rid.startsWith(pref))) return { full: "rf_ledger_root", partialOrActive: "" };
      }
    }
  }
  // 三态分离：全额本金退出 -> full（永久已消费可归档）；reward/reinvest/partial_release -> partialOrActive（禁按 100% 原快照重建 queued，但绝不误标 archived 锁死人工核查）
  let partialOrActive = "";
  const hitEntryRec = (r) => {
    if (isTx(txL) && low(r.depositTx) === txL) return true;
    if (!eid) return false;
    const rid = String(r.entryId || "");
    const rroot = String(r.rootEntryId || "");
    return rid === eid || rroot === eid || (pref && rid.startsWith(pref));
  };
  if (payLedger && payLedger.byPayout) {
    for (const r of Object.values(payLedger.byPayout)) {
      if (!r || !hitEntryRec(r)) continue;
      if (r.kind === "reward" || r.kind === "reinvest" || r.partialRelease || r.subKind === "partial_release") {
        if (!partialOrActive) partialOrActive = "pay_ledger_" + (r.partialRelease || r.subKind === "partial_release" ? "partial_release" : String(r.kind || "active"));
        continue;
      }
      return { full: isTx(txL) && low(r.depositTx) === txL ? "pay_ledger_tx" : "pay_ledger_entry", partialOrActive: "" };
    }
  }
  if (Array.isArray(payouts)) {
    for (const p of payouts) {
      if (!p || !hitEntryRec(p)) continue;
      if (p.kind === "principal" && !p.partialRelease && p.subKind !== "partial_release") {
        return { full: isTx(txL) && low(p.depositTx) === txL ? "payouts_tx" : "payouts_entry", partialOrActive: "" };
      }
      if (!partialOrActive) partialOrActive = "payouts_" + (p.partialRelease || p.subKind === "partial_release" ? "partial_release" : String(p.kind || "active"));
    }
  }
  return { full: "", partialOrActive };
}

async function checkPermanentEntryConsumedStrict(kv, tx, entryId, opts) {
  opts = opts || {};
  const txL = low(tx);
  const eid = String(entryId || "").trim();
  if (!kv || !isTx(txL) || !eid) {
    return { ok: false, consumed: false, blockedByPartialOrActive: false, locked: false, reason: "", error: "缺少必要防重校验参数" };
  }
  const nowMs = Number(opts.nowMs) || Date.now();
  const lockTtlMs = (Number(LPMATCH.refundLockTtlSec) || 180) * 1000;

  const [rfDoneTxR, rfDoneEnR, rfStateR, rfLockEnR, rfLockTxR, batchLocksR, rfLedR, payLedR, pyR, txRecR] = await Promise.all([
    opts.rfDoneTxRes ? Promise.resolve(opts.rfDoneTxRes) : kvGetJsonStrict(kv, K_RF_DONE_TX + txL, "入场交易退款防重键"),
    kvGetJsonStrict(kv, K_RF_DONE_EN + eid, "单笔退款防重键"),
    opts.rfStateRes ? Promise.resolve(opts.rfStateRes) : kvGetJsonStrict(kv, K_RF_STATE + eid, "退款权威状态键"),
    kvGetJsonStrict(kv, K_RF_LOCK_EN + eid, "单笔退款互斥锁"),
    kvGetJsonStrict(kv, K_RF_LOCK_TX + txL, "交易退款互斥锁"),
    opts.batchLocksMap ? Promise.resolve({ ok: true, map: opts.batchLocksMap }) : loadBatchLocksStrict(kv, nowMs),
    opts.rfLedger ? Promise.resolve({ ok: true, ...opts.rfLedger }) : loadRfLedgerStrict(kv),
    opts.payLedger ? Promise.resolve({ ok: true, ...opts.payLedger }) : loadPayLedgerStrict(kv),
    Array.isArray(opts.payouts) ? Promise.resolve({ ok: true, data: opts.payouts }) : kvGetArrayStrict(kv, K_PAYOUTS, "打款表"),
    opts.txRec !== undefined ? Promise.resolve({ ok: true, missing: !opts.txRec, data: opts.txRec }) : kvGetTextStrict(kv, "lpmatch:tx:" + txL, "永久入账键")
  ]);

  for (const r of [rfDoneTxR, rfDoneEnR, rfStateR, rfLockEnR, rfLockTxR, batchLocksR, rfLedR, payLedR, pyR, txRecR]) {
    if (!r || !r.ok) {
      return { ok: false, consumed: false, blockedByPartialOrActive: false, locked: false, reason: "", error: (r && r.error) || "防重账本严格读取失败" };
    }
  }

  const prevRec = opts.txRec !== undefined ? opts.txRec : (!txRecR.missing && txRecR.data ? parsePermanentTxRec(txRecR.data) : null);
  if (prevRec && prevRec.state === "archived") {
    return { ok: true, consumed: true, blockedByPartialOrActive: false, locked: false, reason: "tx_archived", prevRec };
  }
  if (!rfDoneTxR.missing && rfDoneTxR.data) {
    return { ok: true, consumed: true, blockedByPartialOrActive: false, locked: false, reason: "rf_done_tx", prevRec };
  }
  if (!rfDoneEnR.missing && rfDoneEnR.data) {
    return { ok: true, consumed: true, blockedByPartialOrActive: false, locked: false, reason: "rf_done_en", prevRec };
  }
  if (!rfStateR.missing && rfStateR.data) {
    return { ok: true, consumed: true, blockedByPartialOrActive: false, locked: false, reason: "rf_state", prevRec };
  }
  const ledCls = classifyLedgerConsumptionForEntry(txL, eid, rfLedR, payLedR, pyR.data);
  if (ledCls.full) {
    return { ok: true, consumed: true, blockedByPartialOrActive: false, locked: false, reason: ledCls.full, prevRec };
  }
  if (ledCls.partialOrActive) {
    return { ok: true, consumed: false, blockedByPartialOrActive: true, locked: false, reason: ledCls.partialOrActive, prevRec };
  }

  const isLockAlive = (lk) => Boolean(lk && typeof lk === "object" && (nowMs - (Number(lk.lockedAt) || 0)) < lockTtlMs);
  const bLocks = batchLocksR.map || {};
  if (isLockAlive(rfLockEnR.data) || isLockAlive(rfLockTxR.data) || Boolean(bLocks[eid])) {
    return { ok: true, consumed: false, blockedByPartialOrActive: false, locked: true, reason: "refund_lock_active", prevRec };
  }

  if (opts.checkV2 === true && opts.cfg && isAddr(opts.cfg.batchSenderV2) && isAddr(opts.cfg.vault)) {
    const v2Chk = await queryV2ExecutedBatch(opts.cfg.batchSenderV2, opts.cfg.vault, [refundOrderId(eid)]);
    if (!v2Chk.ok) {
      return { ok: false, consumed: false, blockedByPartialOrActive: false, locked: false, reason: "", error: v2Chk.error || "V2 合约链上防重查询失败" };
    }
    if (v2Chk.anyExecuted) {
      return { ok: true, consumed: true, blockedByPartialOrActive: false, locked: false, reason: "v2_executed_onchain", prevRec };
    }
  }

  return { ok: true, consumed: false, blockedByPartialOrActive: false, locked: false, reason: "", prevRec };
}

// 全同池发车操作核验（fail-closed）：遍历同池全部已发车/发车中/入场后关闭期次，彻底拦截顺延上池份额被二次建单！
async function verifyNotIncludedInAnySamePoolLaunchStrict(kv, batches, snap, prevEid, txL, depAtMs, nowMs) {
  const poolId = String((snap && snap.poolId) || "");
  if (!kv || !poolId || !prevEid) {
    return { ok: false, status: 400, code: "INVALID_LAUNCH_CHECK_ARGS", error: "缺少发车核验参数" };
  }
  const origBt = (batches || []).find((x) => x && x.id === snap.batchId) || null;
  if (!origBt) {
    return { ok: false, status: 409, code: "ORPHAN_BATCH_RECORD_MISSING", error: "🚨 原期次记录（" + String(snap.batchId || "") + "）已不在期次表中，无法验证发车归属，已 fail-closed 拦截！" };
  }
  const samePool = (batches || []).filter((x) => x && x.poolId === poolId);
  const prefEid = prevEid + "-";
  for (const bt of samePool) {
    if (isBatchLaunchPlanActive(bt, nowMs) || bt.launchPlanStatus === "executing") {
      return { ok: false, status: 409, code: "SAME_POOL_LAUNCH_IN_PROGRESS", error: "🚨 同池期次 " + bt.id + " 正处于发车冻结/执行中，暂停孤单补录以防状态竞态！" };
    }
    if (bt.status === "open") continue;
    const launchedAt = Number(bt.launchedAt) || 0;
    const stx = low(bt.stakeTx || "");
    const actuallyLaunched = Boolean(bt.status === "active" || bt.status === "exited" || launchedAt > 0 || isTx(stx));
    if (!actuallyLaunched) continue; // 从未发车的空关闭期次跳过
    const closeAtMs = Number(bt.closeAt) || 0;
    const couldContain = Boolean(
      bt.id === snap.batchId
      || !(depAtMs > 0)
      || (launchedAt === 0 && closeAtMs === 0)
      || (launchedAt > 0 && launchedAt >= depAtMs - 300e3)
      || (closeAtMs > 0 && closeAtMs >= depAtMs - 300e3)
    );
    if (!couldContain) continue;
    if (!isTx(stx)) {
      return { ok: false, status: 409, code: "LAUNCH_OP_UNVERIFIABLE", error: "🚨 同池已发车期次 " + bt.id + " 缺少 stakeTx，无法验证该份额是否已上池，已 fail-closed 拦截！" };
    }
    const lopR = await kvGetJsonStrict(kv, K_LAUNCH_OP + stx, "同池期次发车操作记录(" + bt.id + ")");
    if (!lopR.ok) {
      return { ok: false, status: 503, code: "KV_FAIL", error: lopR.error };
    }
    if (lopR.missing || !lopR.data || !Array.isArray(lopR.data.activeUpdates)) {
      return { ok: false, status: 409, code: "LAUNCH_OP_MISSING", error: "🚨 同池已发车期次 " + bt.id + " 缺少发车操作记录 K_LAUNCH_OP，无法确认该份额未上池，已 fail-closed 拦截！" };
    }
    const inLaunchActive = lopR.data.activeUpdates.some((u) => {
      if (!u) return false;
      const uid = String(u.id || "");
      const uroot = String(u.rootEntryId || "");
      const utx = low(u.depositTx || "");
      return uid === prevEid || uroot === prevEid || uid.startsWith(prefEid) || (isTx(txL) && utx === txL);
    });
    if (inLaunchActive) {
      return { ok: false, status: 409, code: "ALREADY_INCLUDED_IN_LAUNCH", error: "🚨 同池期次 " + bt.id + " 发车记录证实该份额（" + prevEid + "）已纳入上池 LP，严禁重复补录！" };
    }
  }
  return { ok: true, origBt };
}

async function verifyOrphanEntryOnChainStrict(kv, cfg, en, entries, payouts, rfLedger, opts) {
  opts = opts || {};
  const txL = low(en && en.depositTx);
  const userL = low(en && en.user);
  const tokL = low(en && en.tokenAddr);
  const expectedWei = toBi(en && en.amtWei);
  if (!isTx(txL) || !isAddr(userL) || !isAddr(tokL) || expectedWei <= 0n || !isAddr(cfg && cfg.vault)) {
    return { ok: false, code: "INVALID_ORPHAN_SNAPSHOT", status: 400, error: "永久入账快照字段不完整，拒绝恢复" };
  }
  if (excludedSenders(cfg).has(userL)) {
    return { ok: false, code: "PROTOCOL_SENDER_BLOCKED", status: 400, error: "协议内部地址禁止恢复为客户份额" };
  }
  const tokMeta = tokenMetaFor(en && en.poolId, en && en.side);
  if (!tokMeta || low(tokMeta.addr) !== tokL) {
    return { ok: false, code: "SNAPSHOT_TOKEN_MISMATCH", status: 400, error: "永久入账快照的池子、币种方向与代币合约不一致，拒绝恢复" };
  }
  let rc = (opts.receipt && low(opts.receipt.transactionHash || "") === txL) ? opts.receipt : null;
  let depAtMs = Number(en.depositAt) || 0;
  if (!rc) {
    try {
      rc = await rpc("eth_getTransactionReceipt", [txL]);
    } catch (e) {
      return { ok: false, code: "RPC_FAIL", status: 502, error: "链上 RPC 核验原入账交易超时，请 3 秒后重试" };
    }
  }
  if (!rc) {
    return { ok: false, code: "TX_RECEIPT_PENDING", status: 502, error: "链上暂未返回该入场交易回执，请 3 秒后重试" };
  }
  if (rc.status !== "0x1") {
    return { ok: false, code: "BAD_DEPOSIT_TX", status: 400, error: "链上回执未确认该笔入场交易成功，拒绝恢复" };
  }
  const actualWei = sumTransfer(rc, tokL, userL, cfg.vault);
  if (actualWei !== expectedWei) {
    return { ok: false, code: "DEPOSIT_AMT_MISMATCH", status: 409, error: "链上实收金额与永久入账快照不一致，拒绝自动恢复" };
  }
  // 始终从链上区块读取真实入场时间，并与快照时间取较小值作为扫链起点，防时间偏差漏扫专户手工退币
  let blkTsMs = 0;
  if (rc.blockNumber) {
    const blkD = await rpc("eth_getBlockByNumber", [rc.blockNumber, false]).catch(() => null);
    blkTsMs = (blkD && blkD.timestamp) ? parseInt(blkD.timestamp, 16) * 1000 : 0;
  }
  if (!(blkTsMs > 0)) {
    return { ok: false, code: "BLOCK_TIME_MISSING", status: 502, error: "链上读取入场区块时间失败，请 3 秒后重试" };
  }
  const scanStartMs = depAtMs > 0 ? Math.min(depAtMs, blkTsMs) : blkTsMs;
  const scan = await scanUserVaultOnChain(kv, cfg, en, entries, payouts, rfLedger, scanStartMs, "", "");
  if (!scan || !scan.scanOk) {
    return { ok: false, code: "SCAN_UNAVAILABLE", status: 502, error: "链上转出流水核验暂时繁忙（" + ((scan && scan.scanErr) || "timeout") + "），请 3 秒后重试" };
  }
  if (scan.unrecordedOuts && scan.unrecordedOuts.length > 0) {
    return { ok: false, code: "ONCHAIN_REFUND_DETECTED", status: 409, error: "🚨 链上检测到专户在入场后已向该用户转出未登记的 " + en.tokenSym + "（共 " + scan.unrecordedOuts.length + " 笔），严禁重复恢复份额！" };
  }
  return { ok: true, depositAt: blkTsMs, actualWei, scan };
}

async function mergePendingEntries(kv, batches, entries, chain, cfg, opts) {
  const readOnly = Boolean(opts && opts.readOnly);
  const origEntries = Array.isArray(entries) ? entries.slice() : [];
  if (!kv) return { ok: true, entries: origEntries, mergedCount: 0, persisted: false };
  let keys = [];
  if (opts && Object.prototype.hasOwnProperty.call(opts, "prefetchedListRes")) {
    const lr = opts.prefetchedListRes;
    keys = (lr && Array.isArray(lr.keys)) ? lr.keys.filter((k) => k && k.name && !k.name.startsWith(K_PEND_PREFIX + "reinv:")) : [];
  } else {
    const lr = await listKvKeysPaged(kv, K_PEND_PREFIX, 4);
    if (!lr.ok) return { ok: false, entries: origEntries, mergedCount: 0, persisted: false, listFailed: true, error: lr.error || "枚举待合并键失败" };
    keys = (lr.keys || []).filter((k) => k && k.name && !k.name.startsWith(K_PEND_PREFIX + "reinv:"));
  }
  if (!keys.length) return { ok: true, entries: origEntries, mergedCount: 0, persisted: false };

  // 先在内存中按键名后缀优先筛选“主表缺失的 pend 键”，防止 40 条已在主表的旧键队头阻塞真正新入单！
  const mainIdSet = new Set();
  for (const e of origEntries) {
    if (!e) continue;
    if (e.id) mainIdSet.add(String(e.id));
    if (e.rootEntryId) mainIdSet.add(String(e.rootEntryId));
  }
  const missingKeyCandidates = [];
  const presentKeyCandidates = [];
  for (const k of keys) {
    const sufId = String(k.name).slice(K_PEND_PREFIX.length);
    if (sufId && mainIdSet.has(sufId)) presentKeyCandidates.push(k);
    else missingKeyCandidates.push(k);
  }
  // 优先取缺失候选（最多 25 条）+ 已在主表待清理候选（最多 15 条），总计 <= 40 条防 Workers 子请求上限
  const cappedKeys = missingKeyCandidates.slice(0, 25).concat(presentKeyCandidates.slice(0, 15));
  const vals = await Promise.all(cappedKeys.map((k) => kvGetJsonStrict(kv, k.name, "待合并份额键")));
  const now = Date.now();
  const NEG_CACHE_GUARD_MS = Math.max(PEND_CLEANUP_AGE_MS, 600e3);
  const workEntries = origEntries.slice();
  const batchMapMg = new Map((batches || []).filter((b) => b && b.id).map((b) => [b.id, b]));
  let mergedCount = 0;
  const mergedNewItems = [];
  const toDelete = [];
  const missingItems = [];

  for (let i = 0; i < cappedKeys.length; i++) {
    const k = cappedKeys[i];
    const vr = vals[i];
    if (!vr || !vr.ok) continue; // 瞬时 KV 读错绝不删键
    if (vr.missing) continue;
    const p = vr.data;
    if (!p || typeof p !== "object" || !p.id || !isTx(low(p.depositTx))) {
      if (!readOnly) toDelete.push(k.name);
      continue;
    }
    const txL = low(p.depositTx);
    const hasDup = Boolean(hasEntryOrSiblingInList(workEntries, txL, p.id));
    if (hasDup) {
      if (!readOnly && now - (Number(p.stagedAt) || 0) > PEND_CLEANUP_AGE_MS) {
        toDelete.push(k.name);
      }
    } else {
      // 内存前置过滤：若 pend 标注的原期次已非 open 或已锁定发车计划，直接跳过，不白耗 6 次 KV + V2 + 扫链！
      const pendBt = batchMapMg.get(p.batchId);
      if (!pendBt || pendBt.status !== "open" || isBatchLaunchPlanActive(pendBt, now)) continue;
      missingItems.push({ keyName: k.name, p, txL });
    }
  }

  let sharedRfLed = (opts && opts.rfLedger) ? { ok: true, ...opts.rfLedger } : null;
  let sharedPayLed = (opts && opts.payLedger) ? { ok: true, ...opts.payLedger } : null;
  let sharedPayouts = (opts && Array.isArray(opts.payouts)) ? { ok: true, data: opts.payouts } : null;

  if (missingItems.length > 0) {
    const [rfR, payR, pyR, blkR, blMapR] = await Promise.all([
      sharedRfLed ? Promise.resolve(sharedRfLed) : loadRfLedgerStrict(kv),
      sharedPayLed ? Promise.resolve(sharedPayLed) : loadPayLedgerStrict(kv),
      sharedPayouts ? Promise.resolve(sharedPayouts) : kvGetArrayStrict(kv, K_PAYOUTS, "打款表"),
      loadBatchLocksStrict(kv, now),
      loadBlacklistMapStrict(kv)
    ]);
    sharedRfLed = rfR;
    sharedPayLed = payR;
    sharedPayouts = pyR;

    if (!rfR.ok || !payR.ok || !pyR.ok || !blkR.ok || !blMapR.ok) {
      if (!readOnly) {
        return {
          ok: false,
          entries: origEntries,
          mergedCount: 0,
          persisted: false,
          error: rfR.error || payR.error || pyR.error || blkR.error || blMapR.error || "合并待入账份额时严格读取账本失败"
        };
      }
    } else {
      const MAX_SLOW_VERIFY = 6;
      let slowVerified = 0;
      for (const item of missingItems) {
        const { keyName, p, txL } = item;
        if (hasEntryOrSiblingInList(workEntries, txL, p.id)) continue;
        const pendAgeMs = now - (Number(p.stagedAt) || 0);
        if (readOnly && !(pendAgeMs >= 0 && pendAgeMs <= PEND_CLEANUP_AGE_MS)) continue;
        if (!readOnly && slowVerified >= MAX_SLOW_VERIFY) break;

        const chk = await checkPermanentEntryConsumedStrict(kv, txL, String(p.id), {
          nowMs: now,
          rfLedger: rfR,
          payLedger: payR,
          payouts: pyR.data,
          batchLocksMap: blkR.map,
          checkV2: !readOnly,
          cfg
        });
        if (!chk.ok) continue; // fail-closed：读取异常绝不合并也不删键
        if (chk.consumed) {
          if (!readOnly && (chk.reason !== "tx_archived" || pendAgeMs > PEND_CLEANUP_AGE_MS)) {
            toDelete.push(keyName);
          }
          continue;
        }
        // 若存在收益/复投/部分释放本金记录，严禁按 100% 原快照重建 queued，但也不删除 pend 键
        if (chk.blockedByPartialOrActive || chk.locked) continue;

        const prevRec = chk.prevRec;
        const snap = prevRec && Number(prevRec.v) >= 3 && prevRec.entry && typeof prevRec.entry === "object" ? prevRec.entry : null;
        if (!snap || low(snap.depositTx) !== txL || String(snap.id || prevRec.entryId || "") !== String(p.id) || low(snap.user) !== low(p.user) || String(snap.amtWei) !== String(p.amtWei) || low(snap.tokenAddr) !== low(p.tokenAddr)) {
          // 防跨机房 KV 60s 负缓存击穿：!prevRec 必须满 10 分钟保护窗才允许清理
          if (!readOnly && !prevRec && pendAgeMs > NEG_CACHE_GUARD_MS) {
            toDelete.push(keyName);
          }
          continue;
        }
        if (excludedSenders(cfg).has(low(snap.user))) {
          if (!readOnly && pendAgeMs > PEND_CLEANUP_AGE_MS) toDelete.push(keyName);
          continue;
        }
        if (getRefundBlockInfo(low(snap.user), blMapR.map)) continue;

        // 严格只允许合并回原开放未锁定期次，绝不自动跨期重映射！
        const origBt = batchMapMg.get(snap.batchId);
        if (!origBt || origBt.status !== "open" || isBatchLaunchPlanActive(origBt, now)) continue;

        if (!readOnly) {
          slowVerified++;
          const onChainMg = await verifyOrphanEntryOnChainStrict(kv, cfg, snap, workEntries, pyR.data, rfR);
          if (!onChainMg.ok) continue;
        }

        const clean = { ...snap, batchId: origBt.id, poolId: origBt.poolId, status: "queued" };
        workEntries.unshift(clean);
        mergedNewItems.push({ entry: clean, wasPrepared: prevRec.state === "prepared" });
        mergedCount++;
      }
    }
  }

  if (readOnly) {
    return { ok: true, entries: workEntries, mergedCount, persisted: false };
  }

  let finalEntries = workEntries;
  let persistedCount = 0;
  if (mergedCount > 0) {
    // Gemini+Fable TOCTOU 防护：慢速 RPC 扫链结束后，写回 K_ENTRIES 前必须并行重读最新主表、期次表、账本、退款锁与永久键，杜绝旧快照回滚发车/退款状态或错投已锁定期次！
    const freshNow = Date.now();
    const [freshEnR, freshBtR, freshRfR, freshPayR, freshPyR, freshBlkR, freshTxRecs] = await Promise.all([
      kvGetArrayStrict(kv, K_ENTRIES, "待合并落盘前重读份额表"),
      kvGetArrayStrict(kv, K_BATCHES, "待合并落盘前重读期次表"),
      loadRfLedgerStrict(kv),
      loadPayLedgerStrict(kv),
      kvGetArrayStrict(kv, K_PAYOUTS, "待合并落盘前重读打款表"),
      loadBatchLocksStrict(kv, freshNow),
      Promise.all(mergedNewItems.map((m) => kvGetJsonStrict(kv, "lpmatch:tx:" + low(m.entry.depositTx), "待合并落盘前重读永久键")))
    ]);
    if (!freshEnR.ok || !freshBtR.ok || !freshRfR.ok || !freshPayR.ok || !freshPyR.ok || !freshBlkR.ok || freshTxRecs.some((r) => !r || !r.ok)) {
      return {
        ok: false,
        entries: origEntries,
        mergedCount: 0,
        persisted: false,
        error: freshEnR.error || freshBtR.error || freshRfR.error || freshPayR.error || freshPyR.error || freshBlkR.error || "待合并落盘前重读最新账表失败"
      };
    }
    const freshEntries = freshEnR.data.slice();
    const freshBatches = freshBtR.data;
    const freshBatchMap = new Map(freshBatches.filter((b) => b && b.id).map((b) => [b.id, b]));
    const freshPyArr = freshPyR.data;
    const obMg = await loadPendingVaultObligationsStrict(kv, freshPyArr, { allowDegradedRebalance: true });
    if (!obMg.ok) {
      return { ok: false, entries: origEntries, mergedCount: 0, persisted: false, error: obMg.error || "待合并落盘前负债核验失败" };
    }
    const fullFreshPayouts = Array.from(new Map([...(freshPyArr || []), ...(obMg.payouts || [])].filter((x) => x && x.id).map((x) => [x.id, x])).values());

    const survivors = [];
    for (let i = 0; i < mergedNewItems.length; i++) {
      const m = mergedNewItems[i];
      const txL = low(m.entry.depositTx);
      const eid = String(m.entry.id || "");
      if (hasEntryOrSiblingInList(freshEntries, txL, eid)) continue;
      const freshBt = freshBatchMap.get(m.entry.batchId);
      if (!freshBt || freshBt.status !== "open" || isBatchLaunchPlanActive(freshBt, freshNow)) continue;
      const freshPrevRec = freshTxRecs[i] && !freshTxRecs[i].missing ? freshTxRecs[i].data : null;
      if (!freshPrevRec || freshPrevRec.state === "archived" || (freshPrevRec.state !== "prepared" && freshPrevRec.state !== "committed")) continue;
      if (freshRfR.byEntry[eid] || freshRfR.byTx[txL]) continue;
      if (freshBlkR.map && freshBlkR.map[eid]) continue;
      const ledClsFresh = classifyLedgerConsumptionForEntry(eid, txL, freshPayR, fullFreshPayouts);
      if (ledClsFresh.principalConsumed || ledClsFresh.partialOrActive) continue;
      survivors.push({ entry: m.entry, freshWasPrepared: freshPrevRec.state === "prepared" });
    }

    if (survivors.length > 0) {
      for (let i = survivors.length - 1; i >= 0; i--) {
        freshEntries.unshift(survivors[i].entry);
      }
      const reb = rebalanceQueuedAil(freshBatches, freshEntries, chain, cfg, buildRebalanceOpts(obMg.payouts, freshRfR, obMg.prepStatesMap, 0n, { balanceUnavailable: obMg.balanceUnavailable }));
      finalEntries = trimEntries(reb.entries, obMg.pendingExitEntryIds);
      // 落盘前强断言所有刚合并份额仍在最终表中（防 trim 误剔）
      if (survivors.some((m) => !hasEntryOrSiblingInList(finalEntries, low(m.entry.depositTx), m.entry.id))) {
        return { ok: false, entries: origEntries, mergedCount: 0, persisted: false, error: "待合并份额落盘前完整性校验失败" };
      }
      try {
        await kv.put(K_ENTRIES, JSON.stringify(finalEntries));
      } catch (e) {
        return { ok: false, entries: origEntries, mergedCount: 0, persisted: false, error: "待合并份额写回主表超时：" + ((e && e.message) || e) };
      }
      persistedCount = survivors.length;
      // 仅对最新重读状态仍为 prepared 的落盘项幂等晋升为 committed，严禁覆盖已归档记录！
      const prepToSeal = survivors.filter((m) => m.freshWasPrepared);
      if (prepToSeal.length) {
        await Promise.all(prepToSeal.map((m) =>
          kv.put("lpmatch:tx:" + low(m.entry.depositTx), formatPermanentTxRec(m.entry, "committed")).catch(() => {})
        ));
      }
    } else {
      finalEntries = freshEntries;
    }
  }
  if (toDelete.length) {
    await Promise.all(toDelete.slice(0, 25).map((name) => kv.delete(name).catch(() => {})));
  }
  return { ok: true, entries: finalEntries, mergedCount: persistedCount, persisted: persistedCount > 0 };
}

async function discoverAndImportTransfers(env, kv, cfg, batches, entries, chain, opts) {
  opts = opts || {};
  const nowMsDisc = Date.now();
  const openBatches = (batches || []).filter((b) => b && b.status === "open" && !isBatchLaunchPlanActive(b, nowMsDisc));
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
      const btCreatedAt = Number(tInfo.bt.createdAt) || 0;
      if (btCreatedAt > 0 && tsMs > 0 && tsMs < btCreatedAt - 300000) continue;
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

  // Astra R7 B4 + R8 B2 + Fable R8 B1：自动补录强制严格读取 rfLedger、payLedger、lpmatch:tx:、K_RF_DONE_TX 与协议内部防重键；
  // 遇到 state==="prepared" 的滞留入账键主动核验未消费后幂等恢复补入 K_ENTRIES 并晋升 committed，committed 写入失败不吞错！
  const [rfLedDisc, payLedDisc, pyDiscR] = await Promise.all([
    loadRfLedgerStrict(kv),
    loadPayLedgerStrict(kv),
    kvGetArrayStrict(kv, K_PAYOUTS, "打款表")
  ]);
  if (!rfLedDisc.ok) throw new Error(rfLedDisc.error || "退款防重账本读取失败");
  if (!payLedDisc.ok) throw new Error(payLedDisc.error || "打款防重账本读取失败");
  if (!pyDiscR.ok) throw new Error(pyDiscR.error || "打款表读取失败");
  const rfRefundedDepTxSet = new Set();
  const rfRefundedRootSet = new Set();
  for (const k of Object.keys(rfLedDisc.byTx || {})) if (isTx(k)) rfRefundedDepTxSet.add(low(k));
  for (const r of Object.values(rfLedDisc.byEntry || {})) {
    if (!r) continue;
    if (isTx(r.depositTx)) rfRefundedDepTxSet.add(low(r.depositTx));
    if (r.entryId) rfRefundedRootSet.add(String(r.entryId));
    if (r.rootEntryId) rfRefundedRootSet.add(String(r.rootEntryId));
  }
  const exitedEntryIdSetDisc = new Set();
  for (const r of Object.values(payLedDisc.byPayout || {})) {
    if (r && r.kind !== "reward" && r.kind !== "reinvest" && !r.partialRelease && r.subKind !== "partial_release") {
      if (r.entryId) exitedEntryIdSetDisc.add(String(r.entryId));
      if (r.rootEntryId) exitedEntryIdSetDisc.add(String(r.rootEntryId));
    }
  }
  for (const p of (pyDiscR.data || [])) {
    if (p && p.kind === "principal") {
      if (p.entryId) exitedEntryIdSetDisc.add(String(p.entryId));
      if (p.rootEntryId) exitedEntryIdSetDisc.add(String(p.rootEntryId));
    }
  }

  const importedEntries = [];
  const recoveredPrepared = [];
  let skippedOnErr = 0;
  for (let i = 0; i < toVerify.length; i += 4) {
    const chunk = toVerify.slice(i, i + 4);
    const [receipts, txChecks, rfChecks, protoChecks] = await Promise.all([
      Promise.all(chunk.map((c) => rpc("eth_getTransactionReceipt", [c.tx]).catch(() => null))),
      Promise.all(chunk.map((c) => kvGetTextStrict(kv, "lpmatch:tx:" + c.tx, "永久入账键"))),
      Promise.all(chunk.map((c) => kvGetJsonStrict(kv, K_RF_DONE_TX + c.tx, "入场退款防重键"))),
      Promise.all(chunk.map((c) => Promise.all([
        kvGetTextStrict(kv, "lpmatch:rtx:" + c.tx, "拆池键"),
        kvGetTextStrict(kv, "lpmatch:utx:" + c.tx, "解锁键"),
        kvGetTextStrict(kv, "lpmatch:etx:" + c.tx, "撤押键"),
        kvGetTextStrict(kv, "lpmatch:stx:" + c.tx, "质押键"),
        kvGetTextStrict(kv, "lpmatch:addtx:" + c.tx, "加池键")
      ])))
    ]);
    for (let j = 0; j < chunk.length; j++) {
      const c = chunk[j];
      const txR = txChecks[j], rfR = rfChecks[j], prArr = protoChecks[j];
      if (!txR.ok || !rfR.ok || prArr.some((x) => !x.ok)) {
        skippedOnErr++;
        continue;
      }
      const hasRefundHist = Boolean((!rfR.missing && rfR.data) || rfRefundedDepTxSet.has(c.tx));
      if (prArr.some((x) => !x.missing && x.data)) continue;
      if (!txR.missing && txR.data) {
        const prevRec = parsePermanentTxRec(txR.data);
        const isPrepRec = Boolean(prevRec && Number(prevRec.v) >= 3 && prevRec.state === "prepared");
        const isCommRec = Boolean(prevRec && Number(prevRec.v) >= 3 && prevRec.state === "committed");
        if ((isPrepRec || isCommRec) && prevRec.entry && typeof prevRec.entry === "object" && low(prevRec.entry.depositTx) === c.tx) {
          const prevId = String(prevRec.entry.id || prevRec.entryId || "");
          if (!prevId) continue;
          const alreadyEn = hasEntryOrSiblingInList(entries, c.tx, prevId);
          if (alreadyEn) {
            if (isPrepRec && low(alreadyEn.depositTx) === c.tx && String(alreadyEn.id || "") === prevId) {
              await kv.put("lpmatch:tx:" + c.tx, formatPermanentTxRec(alreadyEn, "committed")).catch(() => { skippedOnErr++; });
            }
            continue;
          }
          const blDiscR = await loadBlacklistMapStrict(kv);
          if (!blDiscR.ok) { skippedOnErr++; continue; }
          if (getRefundBlockInfo(prevRec.entry.user, blDiscR.map)) continue; // 黑名单地址禁自助复活，交人工核查

          const consChk = await checkPermanentEntryConsumedStrict(kv, c.tx, prevId, {
            nowMs: nowMsDisc,
            rfDoneTxRes: rfR,
            rfLedger: rfLedDisc,
            payLedger: payLedDisc,
            payouts: pyDiscR.data,
            txRec: prevRec,
            checkV2: true,
            cfg
          });
          if (!consChk.ok) { skippedOnErr++; continue; }
          if (consChk.consumed) {
            if (isPrepRec) {
              await kv.put("lpmatch:tx:" + c.tx, formatPermanentTxRec(prevRec.entry, "archived")).catch(() => { skippedOnErr++; });
            }
            continue;
          }
          if (consChk.blockedByPartialOrActive || consChk.locked) { skippedOnErr++; continue; }

          // 无论 prepared 还是 committed，原期次必须仍 open 且未冻结发车计划；绝不自动跨期重映射！
          const origBt = batches.find((x) => x && x.id === prevRec.entry.batchId);
          const targetBtRec = (origBt && origBt.status === "open" && !isBatchLaunchPlanActive(origBt, nowMsDisc)) ? origBt : null;
          if (!targetBtRec) {
            try {
              await alertOwner(
                env, kv, "lpmatch:disc_orphan_closed:" + c.tx.slice(0, 14), 3600,
                "🚨 链上扫描发现非开放期零消费孤单（" + (isPrepRec ? "prepared" : "committed") + "）：客户 " + low(prevRec.entry.user).slice(0, 10) + "… " + prevRec.entry.amtNum + " " + prevRec.entry.tokenSym + "（tx " + c.tx + "），原期次已关闭/锁定，请用 recover_orphan_tx 人工核查补录！",
                "#/lpmatch/admin", false
              );
            } catch (e) {}
            continue;
          }
          const onChainOk = await verifyOrphanEntryOnChainStrict(kv, cfg, prevRec.entry, entries, pyDiscR.data, rfLedDisc, { receipt: receipts[j] });
          if (!onChainOk.ok) {
            if (onChainOk.status === 502) skippedOnErr++;
            continue;
          }
          const recEn = {
            ...prevRec.entry,
            batchId: targetBtRec.id,
            poolId: targetBtRec.poolId,
            status: "queued",
            depositAt: onChainOk.depositAt || prevRec.entry.depositAt,
            ...(isCommRec ? { recoveredAt: nowMsDisc } : {})
          };
          recoveredPrepared.push(recEn);
          importedEntries.push(recEn);
        }
        continue;
      }
      if (hasRefundHist) continue;
      const rc = receipts[j];
      if (!rc || rc.status !== "0x1") continue;
      let depTsMs = c.tsMs > 0 ? c.tsMs : 0;
      if (!(depTsMs > 0) && rc.blockNumber) {
        const blkD = await rpc("eth_getBlockByNumber", [rc.blockNumber, false]).catch(() => null);
        depTsMs = (blkD && blkD.timestamp) ? parseInt(blkD.timestamp, 16) * 1000 : 0;
      }
      // Astra R7 W7：严禁区块时间缺失时回退 Date.now()！
      if (!(depTsMs > 0)) {
        skippedOnErr++;
        continue;
      }
      const btCreatedD = Number(c.tInfo.bt.createdAt) || 0;
      const closeAtD = Number(c.tInfo.bt.closeAt) > 0
        ? Number(c.tInfo.bt.closeAt)
        : (btCreatedD + Math.round((Number(c.tInfo.bt.countdownDays) || LPMATCH.defaultCountdownDays) * 86400e3));
      if (btCreatedD > 0 && depTsMs < btCreatedD - 300000) continue;
      if (closeAtD > 0 && depTsMs > closeAtD + 300000) continue;
      const amtWei = sumTransfer(rc, c.tokAddr, c.from, cfg.vault);
      if (amtWei <= 0n) continue;
      const amtNum = c.tInfo.dec === 9 ? Math.floor(toDec(amtWei, 9) * 100) / 100 : r6(toDec(amtWei, c.tInfo.dec));
      if (amtNum < c.tInfo.minAmt) continue;

      const px = c.tInfo.side === "ail"
        ? ((chain && chain.ailPx) || 0)
        : (c.tInfo.bt.poolId === "lgns" ? ((chain && chain.lgnsPx) || 0) : ((chain && chain.glgnsPx) || 0));
      const sideDai = px > 0 ? amtNum * px : 0;
      const id = randId("EN");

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
        depositAt: depTsMs,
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

  let commitFails = 0;
  let committedImports = [];
  if (importedEntries.length) {
    const recTxSet = new Set(recoveredPrepared.map((x) => low(x.depositTx)));
    // Gemini TOCTOU 防护：耗时多页扫链与 RPC 核验结束后，落盘前必须重读最新 K_ENTRIES、K_BATCHES、K_PAYOUTS 与账本，绝不以旧表回滚并发发车/退款状态或错投已锁定期次！
    const freshNowImp = Date.now();
    const [freshEnImpR, freshBtImpR, pyImpR, freshRfImpR, freshPayImpR] = await Promise.all([
      kvGetArrayStrict(kv, K_ENTRIES, "扫链落盘前重读份额表"),
      kvGetArrayStrict(kv, K_BATCHES, "扫链落盘前重读期次表"),
      kvGetArrayStrict(kv, K_PAYOUTS, "打款表"),
      loadRfLedgerStrict(kv),
      loadPayLedgerStrict(kv)
    ]);
    if (!freshEnImpR.ok || !freshBtImpR.ok || !pyImpR.ok || !freshRfImpR.ok || !freshPayImpR.ok) {
      throw new Error(freshEnImpR.error || freshBtImpR.error || pyImpR.error || freshRfImpR.error || freshPayImpR.error);
    }
    const obImp = await loadPendingVaultObligationsStrict(kv, pyImpR.data, { allowDegradedRebalance: true });
    if (!obImp.ok) throw new Error(obImp.error);

    const freshEntriesImp = freshEnImpR.data.slice();
    const freshBatchesImp = freshBtImpR.data;
    const freshBtMapImp = new Map(freshBatchesImp.filter((b) => b && b.id).map((b) => [b.id, b]));
    const fullPyImp = Array.from(new Map([...(pyImpR.data || []), ...(obImp.payouts || [])].filter((x) => x && x.id).map((x) => [x.id, x])).values());

    const eligibleImports = [];
    for (const en of importedEntries) {
      const txL = low(en.depositTx);
      const eid = String(en.id || "");
      if (hasEntryOrSiblingInList(freshEntriesImp, txL, eid)) continue;
      if (freshRfImpR.byEntry[eid] || freshRfImpR.byTx[txL]) continue;
      const ledClsImp = classifyLedgerConsumptionForEntry(eid, txL, freshPayImpR, fullPyImp);
      if (ledClsImp.principalConsumed || ledClsImp.partialOrActive) continue;
      const freshBt = freshBtMapImp.get(en.batchId);
      if (!freshBt || freshBt.status !== "open" || isBatchLaunchPlanActive(freshBt, freshNowImp)) {
        // 扫链窗口期内原期次已锁定/发车：绝不写回已关闭期次也不写 pend，仅对新单保留 prepared 快照并告警站长人工对账！
        if (!recTxSet.has(txL)) {
          await kv.put("lpmatch:tx:" + txL, formatPermanentTxRec(en, "prepared")).catch(() => {});
        }
        try {
          await alertOwner(env, kv, "lpmatch:disc_bt_closed:" + txL.slice(0, 14), 1800,
            "⚠️ 扫链入账发现目标期次（" + en.batchId + "）在扫链期间已锁定或发车：客户 " + low(en.user).slice(0, 8) + "… " + en.amtNum + " " + en.tokenSym + "（tx " + txL + "）已留存 prepared 快照未注入已关期次，请核查补录或退回！",
            "#/lpmatch/admin", false);
        } catch (e) {}
        skippedOnErr++;
        continue;
      }
      eligibleImports.push(en);
    }

    committedImports = eligibleImports;
    if (committedImports.length) {
      const freshImports = committedImports.filter((en) => !recTxSet.has(low(en.depositTx)));
      // Astra R7 B3 + R8 B2 + 并发防丢加固：先写 prepared，再写独立单笔 pend 键防并发覆写，落盘 K_ENTRIES 成功后再晋升 committed！
      if (freshImports.length) {
        await Promise.all(freshImports.map((en) => kv.put("lpmatch:tx:" + en.depositTx, formatPermanentTxRec(en, "prepared"))));
      }
      const stgImp = await stagePendingEntries(kv, committedImports);
      if (!stgImp.ok) {
        const failSet = new Set(stgImp.failedIds);
        skippedOnErr += failSet.size;
        committedImports = committedImports.filter((en) => !failSet.has(String(en.id)));
      }
      if (committedImports.length) {
        for (let i = committedImports.length - 1; i >= 0; i--) {
          if (!hasEntryOrSiblingInList(freshEntriesImp, low(committedImports[i].depositTx), committedImports[i].id)) {
            freshEntriesImp.unshift(committedImports[i]);
          }
        }
        const reb = rebalanceQueuedAil(freshBatchesImp, freshEntriesImp, chain, cfg, buildRebalanceOpts(obImp.payouts, freshRfImpR, obImp.prepStatesMap, 0n, { balanceUnavailable: obImp.balanceUnavailable }));
        entries = trimEntries(reb.entries, obImp.pendingExitEntryIds);
        await kv.put(K_ENTRIES, JSON.stringify(entries));
        // 仅对确认落入最终 entries 的记录晋升 committed（防 trim 剔除造成状态错位）
        const persistedImports = committedImports.filter((en) => Boolean(hasEntryOrSiblingInList(entries, low(en.depositTx), en.id)));
        skippedOnErr += (committedImports.length - persistedImports.length);
        committedImports = persistedImports;
        await Promise.all(committedImports.map((en) =>
          kv.put("lpmatch:tx:" + en.depositTx, formatPermanentTxRec(en, "committed")).catch(() => { commitFails++; })
        ));
      } else {
        entries = freshEntriesImp;
      }
    } else {
      entries = freshEntriesImp;
    }
  }

  return {
    entries,
    imported: committedImports.length,
    recoveredPrepared: recoveredPrepared.filter((x) => committedImports.some((c) => c.id === x.id)).length,
    importedEntries: committedImports,
    scannedPages,
    nextCursor: outCursor,
    done: !hasMore && skippedOnErr === 0 && commitFails === 0,
    partial: skippedOnErr > 0 || commitFails > 0,
    skippedOnErr: skippedOnErr + commitFails
  };
}

function adminKeyMatch(env, k) {
  return !!k && ((env.FEEDBACK_KEY && k === env.FEEDBACK_KEY) || (env.BACKUP_KEY && k === env.BACKUP_KEY));
}

const SECP256K1_HALF_N = 0x7fffffffffffffffffffffffffffffff5d576e7357a4501ddfe92f46681b20a0n;

async function verifyAdmin(env, kv, cfg, b, hdrKey) {
  if (adminKeyMatch(env, b.key || hdrKey)) return { ok: true, by: "key" };
  const a = low(b.adminAddr || b.a), ts = Number(b.ts) || 0, sig = String(b.sig || "").trim();
  if (!isAddr(a) || !sig) return { ok: false, error: "需要站长/专户钱包签名或管理口令" };
  // Astra R7 B11：强制规范 65 字节 0x 十六进制签名与低-s（EIP-2），杜绝编码/可延展性变体！
  if (!/^0x[0-9a-fA-F]{130}$/.test(sig)) return { ok: false, error: "管理签名格式非法（须为规范 65 字节 0x 签名）" };
  try {
    const sVal = BigInt("0x" + sig.slice(66, 130));
    if (sVal <= 0n || sVal > SECP256K1_HALF_N) return { ok: false, error: "管理签名 s 值非规范低位（已拒绝可延展签名）" };
  } catch (e) {
    return { ok: false, error: "管理签名解析失败" };
  }
  const allowed = [low(LPMATCH.owner), low(cfg.vault), low(cfg.operator)].filter(isAddr);
  if (allowed.indexOf(a) < 0) return { ok: false, error: "当前钱包不是撮合专户或管理员钱包" };
  // Fable R7 B3：单向紧缩时间窗口 [-60s, +900s]（总跨度 960s）且 K_ADM_SIG TTL 设为 2000s，防重放键绝不早于签名过期！
  const skewMs = Date.now() - ts;
  if (!(ts > 0) || skewMs < -60e3 || skewMs > 900e3) return { ok: false, error: "管理签名已过期或时钟偏差过大，请重新点击确认" };
  const expectedParamsHash = (await sha256Hex(adminParamsCanonical(b.action, b))).slice(0, 32);
  const refStr = b.ref || b.batchId || b.entryId || b.tx || b.payoutId || "-";
  let who = "";
  try { who = low(recoverAddress(adminText(a, b.action, refStr, ts, expectedParamsHash), sig)); } catch (e) { who = ""; }
  if (who !== a) return { ok: false, error: "钱包签名校验未通过（参数摘要与签名不匹配）" };
  if (kv) {
    // Astra R7 B11：消费键严格派生自规范化签名原文摘要（与 sig 十六进制大小写/v 编码/可延展性完全无关！）
    const sigKey = K_ADM_SIG + (await sha256Hex("adm:" + a + ":" + String(b.action || "").trim() + ":" + String(refStr) + ":" + String(ts) + ":" + expectedParamsHash)).slice(0, 32);
    const usedR = await kvGetTextStrict(kv, sigKey, "管理签名防重放键");
    if (!usedR.ok) return { ok: false, error: usedR.error };
    if (!usedR.missing && usedR.data) return { ok: false, error: "该管理签名已使用，请重新发起确认" };
    await kv.put(sigKey, JSON.stringify({ by: a, action: b.action, paramsHash: expectedParamsHash, at: Date.now() }), { expirationTtl: 2000 });
  }
  return { ok: true, by: a };
}

// 专户历史领息与激活候选交易索引（仅用于无 Blockscout 时的候选发现；每笔均强制经实时 RPC 回执与合约存储校验，零信任放行）
const DEFAULT_VAULT_CLAIM_SEEDS = {
  claims: [
    "0xfb11aec6064fa9556ce06800f3931fa843d0755cd8fa62f9086fc7da9859ecc3",
    "0xf12fbe257629e9a335aee7926c72063e8e23ef7548e0edafc8f76f7af032e76a",
    "0x4c0bfe2051756b85466e7577848b9f082194c9e46f0b0605c4261d273dc65b07"
  ],
  activates: [
    "0xad2e23429136fe81bbd413e28b89beedaf170251cf0809183cc523c2ecde24fd",
    "0xd810ee9a1a9b67ca2f3d02830dc55234c3cd8c07d5bb16ef968220ea353753f8",
    "0x9845ee0572ace117038958221a9fd25ae18d933c76e9b6d870bebe1b5b1ebb53"
  ]
};

function poolIdFromPairAddr(pairAddr) {
  const p = low(pairAddr);
  if (p === low(LPMATCH.pools.glgns.pair)) return "glgns";
  if (p === low(LPMATCH.pools.lgns.pair)) return "lgns";
  return "";
}

async function checkResyncLockBusy(kv) {
  if (!kv) return { ok: true, busy: false };
  const [rLk, rAct] = await Promise.all([
    kvGetTextStrict(kv, K_SETTLE_RESYNC_LOCK, "分账校准互斥锁"),
    kvGetJsonStrict(kv, K_RESYNC_ACTIVE, "在途校准索引")
  ]);
  if (!rLk.ok || !rAct.ok) return { ok: false, error: rLk.error || rAct.error };
  if ((!rLk.missing && rLk.data) || (!rAct.missing && rAct.data && rAct.data.unlockTx)) {
    return { ok: true, busy: true, error: "⏳ 系统正在执行分账校准或批量自动复投，请稍候刷新重试" };
  }
  return { ok: true, busy: false };
}

async function hasPendingLegacyResyncStrict(kv) {
  if (!kv) return { ok: true, pending: false };
  const [stR, actR] = await Promise.all([
    kvGetArrayStrict(kv, K_SETTLES, "结息记录表"),
    kvGetJsonStrict(kv, K_RESYNC_ACTIVE, "在途校准索引")
  ]);
  if (!stR.ok || !actR.ok) return { ok: false, error: stR.error || actR.error };
  if (!actR.missing && actR.data && isTx(actR.data.unlockTx)) {
    return { ok: true, pending: true, roundId: actR.data.roundId || "", unlockTx: low(actR.data.unlockTx), resuming: true };
  }
  const hit = stR.data.find((s) => s && s.poolId === "all" && !s.resynced && Number(s.v || 0) < 5 && isTx(s.unlockTx));
  if (hit) {
    return { ok: true, pending: true, roundId: hit.id || "", unlockTx: low(hit.unlockTx) };
  }
  return { ok: true, pending: false };
}

// 统一的前置与阶段 3 准入谓词：凡 paid / broadcasting / broadcasted / prepared / 未过期 acquired 一律视作阻塞在途态；仅 absent / cancelled / rejected_overdraft / 已过期 acquired 非阻塞
function isResyncBlockingPayState(pst, nowMs) {
  if (!pst || typeof pst !== "object") return false;
  if (pst.state === "cancelled" || pst.state === "rejected_overdraft") return false;
  if (pst.state === "paid" || pst.state === "broadcasting" || pst.state === "broadcasted" || pst.state === "prepared") return true;
  if (pst.state === "acquired") return isPayLockBlocking(pst, nowMs);
  return true; // 未知状态默认 fail-closed
}

// 严格只读校锁（无盲覆 kv.put 续期，彻底杜绝租约过期后旧持有者覆盖新持有者令牌！配合初始 300s 长租约与截止时间余量保护）
async function assertResyncLockOwned(kv, lockTok, expectedActiveResyncId, lockExpiresAtMs) {
  if (!kv || !lockTok) return { ok: false, status: 409, code: "RESYNC_LOCK_LOST", error: "🚨 校准全局锁令牌缺失，已中止写入！" };
  if (Number(lockExpiresAtMs) > 0 && Date.now() >= (Number(lockExpiresAtMs) - 20000)) {
    return { ok: false, status: 409, code: "RESYNC_LOCK_EXPIRING", error: "🚨 校准互斥锁租约临近到期，已安全中止写入（绝不覆盖续租），请重试续跑！" };
  }
  const [cur, actCur] = await Promise.all([
    kvGetTextStrict(kv, K_SETTLE_RESYNC_LOCK, "校准全局锁所有权校验"),
    expectedActiveResyncId ? kvGetJsonStrict(kv, K_RESYNC_ACTIVE, "在途校准归属校验") : Promise.resolve({ ok: true, missing: true, data: null })
  ]);
  if (!cur.ok || !actCur.ok) return { ok: false, status: 503, error: cur.error || actCur.error };
  if (cur.missing || cur.data !== lockTok) {
    return { ok: false, status: 409, code: "RESYNC_LOCK_LOST", error: "🚨 校准全局锁已过期或被覆盖，已中止写入保护账本！" };
  }
  if (expectedActiveResyncId && (actCur.missing || !actCur.data || actCur.data.resyncId !== expectedActiveResyncId)) {
    return { ok: false, status: 409, code: "RESYNC_ACTIVE_MISMATCH", error: "🚨 持久化校准门禁归属已漂移，已中止写入保护账本！" };
  }
  return { ok: true };
}

// Astra B1 修复：核验缓存领息/激活记录的 blockHash 与链上当前主链规范区块哈希严格一致（捕获等额链重组导致的时间戳/顺序漂移！）
async function verifyCachedLedgerCanonicalBlocks(ledger) {
  const expectedByBlock = new Map();
  const checkRec = (rec) => {
    if (!rec) return true;
    const bn = Number(rec.blockNumber || 0);
    const bh = low(rec.blockHash || "");
    if (!(bn > 0) || !isTx(bh)) return false;
    const prev = expectedByBlock.get(bn);
    if (prev && prev !== bh) return false;
    expectedByBlock.set(bn, bh);
    return true;
  };
  for (const c of (ledger && Array.isArray(ledger.claims) ? ledger.claims : [])) {
    if (!checkRec(c)) return { ok: true, canonical: false };
  }
  for (const a of (ledger && Array.isArray(ledger.activates) ? ledger.activates : [])) {
    if (!checkRec(a)) return { ok: true, canonical: false };
  }
  const entries = Array.from(expectedByBlock.entries());
  if (!entries.length) return { ok: true, canonical: true };
  for (let i = 0; i < entries.length; i += 25) {
    const chunk = entries.slice(i, i + 25);
    let blks;
    try {
      blks = await rpcBatch(chunk.map(([bn]) => ({
        method: "eth_getBlockByNumber",
        params: ["0x" + bn.toString(16), false]
      })));
    } catch (e) {
      return { ok: false, status: 503, error: "RPC 复核领息历史区块哈希失败：" + ((e && e.message) || e) };
    }
    for (let j = 0; j < chunk.length; j++) {
      const blk = blks && blks[j];
      if (!blk || low(blk.hash) !== chunk[j][1]) {
        return { ok: true, canonical: false };
      }
    }
  }
  return { ok: true, canonical: true };
}

// 链上 RPC 实证 GaugeLPManager.claim(pair) 回执：核验合约地址、vault、pair 归属与转入涡轮的精确 AiLGNS wei
async function verifyGaugeClaimReceipt(claimTx, vaultAddr) {
  const txL = low(claimTx);
  const vL = low(vaultAddr);
  if (!isTx(txL) || !isAddr(vL)) return { ok: false, error: "非法的领息交易号或专户地址" };
  let rc, blk;
  try {
    rc = await rpc("eth_getTransactionReceipt", [txL]);
    if (rc) blk = await rpc("eth_getBlockByNumber", [rc.blockNumber, false]);
  } catch (e) {
    return { ok: false, retryable: true, error: "RPC 读取领息回执失败：" + ((e && e.message) || e) };
  }
  if (!rc || rc.status !== "0x1" || !blk || low(rc.blockHash) !== low(blk.hash)) {
    return { ok: false, error: "链上未确认该笔领息交易或区块哈希不一致：" + txL.slice(0, 14) + "…" };
  }
  const gaugeL = low(LPMATCH.contracts.gaugeMgr);
  const topicClaimed = low(LPMATCH.topics.gaugeClaimed);
  const padVault = pad(vL);
  const claims = [];
  for (const lg of (rc.logs || [])) {
    if (low(lg.address) !== gaugeL) continue;
    const t = lg.topics || [];
    if (t.length < 3 || low(t[0]) !== topicClaimed || low(t[1]) !== padVault) continue;
    const pairAddr = "0x" + low(t[2]).slice(-40);
    const poolId = poolIdFromPairAddr(pairAddr);
    if (!poolId) continue;
    const amtW = bi(lg.data);
    if (amtW <= 0n) continue;
    claims.push({
      claimTx: txL,
      blockHash: low(rc.blockHash || blk.hash || ""),
      blockNumber: parseInt(rc.blockNumber, 16) || 0,
      txIndex: parseInt(rc.transactionIndex, 16) || 0,
      logIndex: parseInt(lg.logIndex, 16) || 0,
      claimAtMs: (parseInt(blk.timestamp, 16) || 0) * 1000,
      poolId,
      pair: pairAddr,
      amountWei: amtW.toString()
    });
  }
  if (!claims.length) {
    return { ok: false, error: "交易 " + txL.slice(0, 14) + "… 未包含本专户的官方 Gauge 领息事件" };
  }
  let sumClaimedW = 0n;
  for (const c of claims) sumClaimedW += BigInt(c.amountWei);
  const xferToTurbW = sumTransfer(rc, LPMATCH.tokens.ailgns.addr, LPMATCH.contracts.gaugeMgr, LPMATCH.contracts.turbine);
  if (xferToTurbW !== sumClaimedW) {
    return { ok: false, error: "领息事件金额(" + sumClaimedW.toString() + ")与链上转入涡轮金额(" + xferToTurbW.toString() + ")不符" };
  }
  return { ok: true, claims };
}

// 链上 RPC 实证 Turbine.activate() 回执：提取 lockId 并用 Turbine.lockOf(lockId) 读取权威锁定 wei（杜绝 AMM 买回零头偏差）
async function verifyTurbineActivateReceipt(activateTx, vaultAddr) {
  const txL = low(activateTx);
  const vL = low(vaultAddr);
  if (!isTx(txL) || !isAddr(vL)) return { ok: false, error: "非法的涡轮激活交易号或专户地址" };
  let rc, blk;
  try {
    rc = await rpc("eth_getTransactionReceipt", [txL]);
    if (rc) blk = await rpc("eth_getBlockByNumber", [rc.blockNumber, false]);
  } catch (e) {
    return { ok: false, retryable: true, error: "RPC 读取涡轮激活回执失败：" + ((e && e.message) || e) };
  }
  if (!rc || rc.status !== "0x1" || !blk || low(rc.blockHash) !== low(blk.hash)) {
    return { ok: false, error: "链上未确认该笔涡轮激活交易或区块哈希不一致：" + txL.slice(0, 14) + "…" };
  }
  const turbL = low(LPMATCH.contracts.turbine);
  const topicAct = low(LPMATCH.topics.turbineActivated);
  const padVault = pad(vL);
  const found = [];
  for (const lg of (rc.logs || [])) {
    if (low(lg.address) !== turbL) continue;
    const t = lg.topics || [];
    if (t.length < 2 || low(t[0]) !== topicAct || low(t[1]) !== padVault) continue;
    const hex = String(lg.data || "");
    if (hex.length < 2 + 64 * 6) continue;
    const lockIdBi = bi(word(hex, 4));
    const unlockAtSec = Number(bi(word(hex, 5)));
    if (lockIdBi <= 0n) continue;
    found.push({
      activateTx: txL,
      blockHash: low(rc.blockHash || blk.hash || ""),
      blockNumber: parseInt(rc.blockNumber, 16) || 0,
      txIndex: parseInt(rc.transactionIndex, 16) || 0,
      logIndex: parseInt(lg.logIndex, 16) || 0,
      activateAtMs: (parseInt(blk.timestamp, 16) || 0) * 1000,
      lockId: lockIdBi.toString(),
      unlockAtMs: unlockAtSec * 1000
    });
  }
  if (!found.length) {
    return { ok: false, error: "交易 " + txL.slice(0, 14) + "… 未包含本专户的官方涡轮激活事件" };
  }
  // 调用官方合约 Turbine.lockOf(lockId) 获取权威锁定 wei 与归属核验
  const calls = found.map((f) => ({
    method: "eth_call",
    params: [{ to: LPMATCH.contracts.turbine, data: SEL.turbLockOf + BigInt(f.lockId).toString(16).padStart(64, "0") }, "latest"]
  }));
  let lockRes;
  try {
    lockRes = await rpcBatch(calls);
  } catch (e) {
    return { ok: false, retryable: true, error: "RPC 读取 Turbine.lockOf 失败：" + ((e && e.message) || e) };
  }
  const activates = [];
  for (let i = 0; i < found.length; i++) {
    const h = lockRes[i] || "";
    if (h.length < 2 + 64 * 4) return { ok: false, error: "Turbine.lockOf(" + found[i].lockId + ") 返回格式异常" };
    const owner = "0x" + word(h, 0).slice(-40);
    const amtW = bi(word(h, 1));
    const unlockAtSec = Number(bi(word(h, 2)));
    if (low(owner) !== vL || amtW <= 0n) {
      return { ok: false, error: "Turbine.lockOf(" + found[i].lockId + ") 归属或锁定金额校验失败" };
    }
    activates.push({
      ...found[i],
      amountWei: amtW.toString(),
      unlockAtMs: unlockAtSec > 0 ? unlockAtSec * 1000 : found[i].unlockAtMs
    });
  }
  return { ok: true, activates };
}

// 从 unlockTx 回执中提取所有官方 Turbine 解锁 lockId 与金额，并与 AiLGNS Transfer 严格交叉核验
function parseTurbineUnlockedLocks(rc, vaultAddr) {
  const turbL = low(LPMATCH.contracts.turbine);
  const topicUnl = low(LPMATCH.topics.turbineUnlocked);
  const padVault = pad(low(vaultAddr));
  const locks = [];
  for (const lg of (rc && rc.logs ? rc.logs : [])) {
    if (low(lg.address) !== turbL) continue;
    const t = lg.topics || [];
    if (t.length < 3 || low(t[0]) !== topicUnl || low(t[1]) !== padVault) continue;
    const lockIdBi = bi(t[2]);
    const amtW = bi(lg.data);
    if (lockIdBi > 0n && amtW > 0n) {
      locks.push({ lockId: lockIdBi.toString(), amountWei: amtW });
    }
  }
  return locks;
}

// 严格读取链上 Turbine 完整状态（locksOf + 增量 lockOf 校验 + 永久缓存已解锁 done=1 历史锁，无 500 条硬上限！）
async function fetchVaultTurbineStateRpc(vaultAddr, cachedDoneLocks) {
  const vL = low(vaultAddr);
  if (!isAddr(vL)) return { ok: false, error: "专户地址无效" };
  let baseRes;
  try {
    baseRes = await rpcBatch([
      { method: "eth_call", params: [{ to: LPMATCH.contracts.turbine, data: SEL.turbLocksOf + padRaw(vL) }, "latest"] },
      { method: "eth_call", params: [{ to: LPMATCH.contracts.turbine, data: SEL.turbClaimed + padRaw(vL) }, "latest"] }
    ]);
  } catch (e) {
    return { ok: false, error: "RPC 读取 Turbine 状态失败：" + ((e && e.message) || e) };
  }
  const locksHex = String((baseRes && baseRes[0]) || "");
  const waitHex = String((baseRes && baseRes[1]) || "");
  if (!/^0x[0-9a-fA-F]+$/.test(locksHex) || locksHex.length < 130 || !/^0x[0-9a-fA-F]{64}$/.test(waitHex)) {
    return { ok: false, error: "RPC 返回 Turbine.locksOf/claimed ABI 格式异常（已熔断）" };
  }
  const off = bi(word(locksHex, 0));
  const nBi = bi(word(locksHex, 1));
  if (off !== 32n || nBi > 50000n) {
    return { ok: false, error: "RPC 返回 Turbine.locksOf 动态数组偏移或长度越界（已熔断）" };
  }
  const n = Number(nBi);
  if (locksHex.length < 2 + 64 * (2 + n)) {
    return { ok: false, error: "RPC 返回 Turbine.locksOf 字节长度不足（疑似截断，已熔断）" };
  }
  const lockIds = [];
  for (let i = 0; i < n; i++) {
    lockIds.push(bi(word(locksHex, 2 + i)).toString());
  }
  const waitWei = bi(waitHex);
  const doneCache = (cachedDoneLocks && typeof cachedDoneLocks === "object") ? cachedDoneLocks : {};
  const lockAmtById = new Map();
  const newlyDoneLocks = {};
  const toQuery = [];
  let totalActivatedWei = 0n;
  for (const id of lockIds) {
    const cachedAmtStr = doneCache[id];
    if (cachedAmtStr && /^[0-9]+$/.test(String(cachedAmtStr))) {
      const cw = BigInt(String(cachedAmtStr));
      if (cw > 0n) {
        lockAmtById.set(id, cw);
        totalActivatedWei += cw;
        continue;
      }
    }
    toQuery.push(id);
  }
  // 分批批量查询尚未缓存为 done=1 终态的 lockId，每批次 25 笔并受单次预算上限保护（历史 done=1 锁永久缓存，绝不随期数增长爆子请求）
  for (let i = 0; i < toQuery.length; i += 25) {
    const chunk = toQuery.slice(i, i + 25);
    let lr;
    try {
      lr = await rpcBatch(chunk.map((id) => ({
        method: "eth_call",
        params: [{ to: LPMATCH.contracts.turbine, data: SEL.turbLockOf + BigInt(id).toString(16).padStart(64, "0") }, "latest"]
      })));
    } catch (e) {
      return { ok: false, error: "RPC 批量读取 Turbine.lockOf 失败：" + ((e && e.message) || e) };
    }
    for (let j = 0; j < chunk.length; j++) {
      const h = String((lr && lr[j]) || "");
      if (!/^0x[0-9a-fA-F]+$/.test(h) || h.length < 2 + 64 * 4) {
        return { ok: false, error: "Turbine.lockOf(" + chunk[j] + ") 返回截断或格式异常" };
      }
      const owner = "0x" + word(h, 0).slice(-40);
      const amtW = bi(word(h, 1));
      const doneBi = bi(word(h, 3));
      if (low(owner) !== vL || amtW <= 0n) {
        return { ok: false, error: "Turbine.lockOf(" + chunk[j] + ") 归属或金额核验失败" };
      }
      lockAmtById.set(chunk[j], amtW);
      totalActivatedWei += amtW;
      if (doneBi > 0n) newlyDoneLocks[chunk[j]] = amtW.toString();
    }
  }
  return {
    ok: true,
    lockIds,
    lockAmtById,
    newlyDoneLocks,
    totalActivatedWei,
    waitWei,
    totalClaimedEverWei: totalActivatedWei + waitWei
  };
}

// 纯函数：按严格区块顺序计算每笔 Gauge.claim 的 [windowStartMs, windowEndMs]，并用 FIFO 精确归因到每个 Turbine lockId
function rebuildClaimLedgerAttribution(rawClaims, rawActivates, batches) {
  const cmpChain = (a, b) => (a.blockNumber - b.blockNumber) || (a.txIndex - b.txIndex) || (a.logIndex - b.logIndex);
  const claimMap = new Map();
  for (const c of (Array.isArray(rawClaims) ? rawClaims : [])) {
    if (!c || !isTx(c.claimTx)) continue;
    const key = low(c.claimTx) + ":" + Number(c.logIndex || 0);
    claimMap.set(key, {
      claimTx: low(c.claimTx),
      ...(c.blockHash ? { blockHash: low(c.blockHash) } : {}),
      blockNumber: Number(c.blockNumber) || 0,
      txIndex: Number(c.txIndex) || 0,
      logIndex: Number(c.logIndex) || 0,
      claimAtMs: Number(c.claimAtMs) || 0,
      ...(Number(c.windowStartMs) > 0 ? { windowStartMs: Number(c.windowStartMs) } : {}),
      poolId: String(c.poolId || "").toLowerCase(),
      pair: low(c.pair || ""),
      amountWei: String(c.amountWei || "0")
    });
  }
  const claims = Array.from(claimMap.values()).sort(cmpChain);

  const actMap = new Map();
  for (const a of (Array.isArray(rawActivates) ? rawActivates : [])) {
    if (!a || !a.lockId) continue;
    actMap.set(String(a.lockId), {
      activateTx: low(a.activateTx || ""),
      ...(a.blockHash ? { blockHash: low(a.blockHash) } : {}),
      blockNumber: Number(a.blockNumber) || 0,
      txIndex: Number(a.txIndex) || 0,
      logIndex: Number(a.logIndex) || 0,
      activateAtMs: Number(a.activateAtMs) || 0,
      lockId: String(a.lockId),
      amountWei: String(a.amountWei || "0"),
      unlockAtMs: Number(a.unlockAtMs) || 0
    });
  }
  const activates = Array.from(actMap.values()).sort(cmpChain);

  // 1) 为每笔领息计算所属池子的精确起止时间窗 [windowStartMs, claimAtMs]（兼容同区块同时间戳连续两笔领息）
  const lastClaimAtByPool = { lgns: 0, glgns: 0 };
  const lastWinStartByPool = { lgns: 0, glgns: 0 };
  const batchList = Array.isArray(batches) ? batches : [];
  for (const c of claims) {
    const pid = c.poolId;
    let ws = lastClaimAtByPool[pid] || 0;
    if (ws > 0 && ws >= c.claimAtMs && (lastWinStartByPool[pid] || 0) > 0 && lastWinStartByPool[pid] < c.claimAtMs) {
      ws = lastWinStartByPool[pid];
    }
    if (!(ws > 0) && Number(c.windowStartMs) > 0 && Number(c.windowStartMs) < c.claimAtMs) {
      ws = Number(c.windowStartMs);
    }
    if (!(ws > 0)) {
      let earliest = 0;
      for (const bt of batchList) {
        if (!bt || String(bt.poolId || "").toLowerCase() !== pid) continue;
        const la = Number(bt.launchedAt) || 0;
        if (la > 0 && la < c.claimAtMs && (!earliest || la < earliest)) earliest = la;
      }
      ws = earliest;
    }
    c.windowStartMs = ws;
    c.windowEndMs = c.claimAtMs;
    if (ws > 0 && ws < c.claimAtMs) lastWinStartByPool[pid] = ws;
    if (c.claimAtMs > (lastClaimAtByPool[pid] || 0)) lastClaimAtByPool[pid] = c.claimAtMs;
  }

  // 2) 按链上严格先后顺序执行 FIFO 匹配：仅 claim <= activate 的未激活领息可进入该 lockId
  const remByClaim = claims.map((c) => toBi(c.amountWei));
  for (const act of activates) {
    let need = toBi(act.amountWei);
    const slices = [];
    for (let i = 0; i < claims.length && need > 0n; i++) {
      const c = claims[i];
      if (cmpChain(c, act) > 0) break;
      const avail = remByClaim[i];
      if (avail <= 0n) continue;
      const take = avail <= need ? avail : need;
      remByClaim[i] -= take;
      need -= take;
      slices.push({
        claimTx: c.claimTx,
        lockId: act.lockId,
        poolId: c.poolId,
        amountWei: take.toString(),
        windowStartMs: c.windowStartMs,
        windowEndMs: c.windowEndMs
      });
    }
    act.slices = slices;
    if (need > 0n) {
      act.attributionError = "MISSING_CLAIMS";
      act.missingWei = need.toString();
    } else {
      delete act.attributionError;
      delete act.missingWei;
    }
  }

  const unactivatedWeiByPool = { lgns: 0n, glgns: 0n };
  for (let i = 0; i < claims.length; i++) {
    claims[i].remainingUnactivatedWei = remByClaim[i].toString();
    if (remByClaim[i] > 0n && (claims[i].poolId === "lgns" || claims[i].poolId === "glgns")) {
      unactivatedWeiByPool[claims[i].poolId] += remByClaim[i];
    }
  }
  return {
    claims,
    activates,
    lastClaimAtByPool,
    unactivatedWeiByPool: { lgns: unactivatedWeiByPool.lgns.toString(), glgns: unactivatedWeiByPool.glgns.toString() }
  };
}

// 同步并 RPC 实证专户全部 Gauge 领息与 Turbine 激活记录（兼容 Blockscout 临时故障，可纯 RPC 传入哈希补齐）
async function syncClaimLedger(kv, cfg, batches, opts) {
  const o = (opts && typeof opts === "object") ? opts : {};
  const vL = low(cfg && cfg.vault);
  if (!isAddr(vL)) return { ok: false, status: 400, error: "尚未绑定专户地址" };
  const prevRes = await kvGetJsonStrict(kv, K_CLAIM_LEDGER, "领息归因总账");
  if (!prevRes.ok) return { ok: false, status: 503, error: prevRes.error };
  const prev = (!prevRes.missing && prevRes.data && typeof prevRes.data === "object") ? prevRes.data : {};
  const sameVault = !prev.vault || low(prev.vault) === vL;
  const existingClaims = sameVault && Array.isArray(prev.claims) ? prev.claims : [];
  const existingActivates = sameVault && Array.isArray(prev.activates) ? prev.activates : [];

  const forceReverify = o.forceReverify === true;
  const knownClaimTxs = new Set(forceReverify ? [] : existingClaims.map((c) => low(c.claimTx)));
  const knownActTxs = new Set(forceReverify ? [] : existingActivates.map((a) => low(a.activateTx)));

  const candClaims = new Set();
  const candActs = new Set();
  if (forceReverify) {
    for (const c of existingClaims) if (c && isTx(c.claimTx)) candClaims.add(low(c.claimTx));
    for (const a of existingActivates) if (a && isTx(a.activateTx)) candActs.add(low(a.activateTx));
  }
  for (const h of (Array.isArray(o.claimTxs) ? o.claimTxs : [])) if (isTx(h)) candClaims.add(low(h));
  for (const h of (Array.isArray(o.activateTxs) ? o.activateTxs : [])) if (isTx(h)) candActs.add(low(h));

  if (vL === low(LPMATCH.defaultVault)) {
    for (const h of DEFAULT_VAULT_CLAIM_SEEDS.claims) if (!knownClaimTxs.has(low(h))) candClaims.add(low(h));
    for (const h of DEFAULT_VAULT_CLAIM_SEEDS.activates) if (!knownActTxs.has(low(h))) candActs.add(low(h));
  }

  // 可选：向 Blockscout 索引发现外部手动操作交易（仅作哈希发现，全部回执由 RPC 独立核验；Blockscout 500 时优雅降级）
  if (o.scanBlockscout !== false) {
    try {
      let params = "";
      const maxPages = Math.max(1, Math.min(4, Number(o.maxPages) || 2));
      const gaugeL = low(LPMATCH.contracts.gaugeMgr);
      const turbL = low(LPMATCH.contracts.turbine);
      for (let pg = 0; pg < maxPages; pg++) {
        const respBs = await fetch(BLOCKSCOUT_API + "/addresses/" + vL + "/transactions" + params, {
          headers: { accept: "application/json" }
        });
        if (!respBs.ok) break;
        const j = await respBs.json().catch(() => null);
        if (!j || !Array.isArray(j.items)) break;
        for (const tx of j.items) {
          if (!tx || !isTx(tx.hash) || tx.status === "error") continue;
          const toL = low(tx.to && tx.to.hash);
          const inp = low(tx.raw_input || "");
          if (toL === gaugeL && inp.startsWith("0x1e83409a") && !knownClaimTxs.has(low(tx.hash))) {
            candClaims.add(low(tx.hash));
          } else if (toL === turbL && inp.startsWith("0xd96c5110") && !knownActTxs.has(low(tx.hash))) {
            candActs.add(low(tx.hash));
          }
        }
        if (!j.next_page_params) break;
        params = "?" + Object.entries(j.next_page_params).map(([k, v]) => encodeURIComponent(k) + "=" + encodeURIComponent(String(v))).join("&");
      }
    } catch (e) {}
  }

  const mergedClaims = forceReverify ? [] : existingClaims.slice();
  const mergedActivates = forceReverify ? [] : existingActivates.slice();
  const verifyErrors = [];
  let addedClaims = 0, addedActivates = 0, prunedClaims = 0, prunedActivates = 0;
  const origClaimTxs = new Set(existingClaims.map((c) => low(c.claimTx)));
  const origActTxs = new Set(existingActivates.map((a) => low(a.activateTx)));

  for (const h of candClaims) {
    if (knownClaimTxs.has(h)) continue;
    const vr = await verifyGaugeClaimReceipt(h, vL);
    if (!vr.ok) {
      if (vr.retryable && forceReverify) {
        return { ok: false, status: 503, error: "RPC 复核历史领息失败（未删任何记录，请重试）：" + vr.error };
      }
      if (Array.isArray(o.claimTxs) && o.claimTxs.map(low).includes(h)) {
        return { ok: false, status: vr.retryable ? 503 : 400, error: vr.error };
      }
      if (forceReverify && origClaimTxs.has(h)) prunedClaims += 1;
      verifyErrors.push(vr.error);
      continue;
    }
    for (const c of vr.claims) mergedClaims.push(c);
    knownClaimTxs.add(h);
    if (!origClaimTxs.has(h)) addedClaims += vr.claims.length;
  }

  for (const h of candActs) {
    if (knownActTxs.has(h)) continue;
    const vr = await verifyTurbineActivateReceipt(h, vL);
    if (!vr.ok) {
      if (vr.retryable && forceReverify) {
        return { ok: false, status: 503, error: "RPC 复核历史涡轮激活失败（未删任何记录，请重试）：" + vr.error };
      }
      if (Array.isArray(o.activateTxs) && o.activateTxs.map(low).includes(h)) {
        return { ok: false, status: vr.retryable ? 503 : 400, error: vr.error };
      }
      if (forceReverify && origActTxs.has(h)) prunedActivates += 1;
      verifyErrors.push(vr.error);
      continue;
    }
    for (const a of vr.activates) mergedActivates.push(a);
    knownActTxs.add(h);
    if (!origActTxs.has(h)) addedActivates += vr.activates.length;
  }

  const prevVerifiedDone = (!forceReverify && sameVault && prev.verifiedDoneLocks && typeof prev.verifiedDoneLocks === "object") ? { ...prev.verifiedDoneLocks } : {};
  const built = rebuildClaimLedgerAttribution(mergedClaims, mergedActivates, batches);
  const ledger = {
    v: 1,
    vault: vL,
    claims: built.claims,
    activates: built.activates,
    verifiedDoneLocks: prevVerifiedDone,
    lastClaimAtByPool: built.lastClaimAtByPool,
    unactivatedWeiByPool: built.unactivatedWeiByPool,
    updatedAt: Date.now()
  };
  if (kv && o.persist !== false && (forceReverify || addedClaims > 0 || addedActivates > 0 || prunedClaims > 0 || prunedActivates > 0 || prevRes.missing || !sameVault)) {
    await kv.put(K_CLAIM_LEDGER, JSON.stringify(ledger));
  }
  return { ok: true, ledger, addedClaims, addedActivates, prunedClaims, prunedActivates, verifyErrors };
}

// 严格解析 unlockTx 对应的全部单池按时窗领息切片（纯 Turbine 全链 wei 守恒证明 + 链重组自动复核自愈；LFEO 未接入链上归因前 fail-closed 拦截！）
async function resolveUnlockSlicesStrict(kv, cfg, batches, unlockRc, grossWei, opts) {
  const o = (opts && typeof opts === "object") ? opts : {};
  const fromTurb = sumTransfer(unlockRc, LPMATCH.tokens.ailgns.addr, LPMATCH.contracts.turbine, cfg.vault);
  const fromLfeo = sumTransfer(unlockRc, LPMATCH.tokens.ailgns.addr, LPMATCH.contracts.lfeo, cfg.vault);
  if (fromTurb + fromLfeo <= 0n || fromTurb + fromLfeo !== grossWei) {
    return { ok: false, status: 400, code: "TURBINE_TRANSFER_MISMATCH", error: "解锁回执中的涡轮/LFEO 转入额与总入账额不一致" };
  }
  // Grok + Astra B2：禁止信任客户端传入的 lfeoSlices，LFEO 在接入独立链上事件归因核验前一律 fail-closed 拒绝！
  if (fromLfeo > 0n) {
    return {
      ok: false,
      status: 409,
      code: "LFEO_ONCHAIN_ATTRIBUTION_UNSUPPORTED",
      error: "🚨 检测到 LFEO 渠道转入（" + toDec(fromLfeo, 18) + " AiLGNS），当前尚未接入 LFEO 链上单池事件归因核验，为防跨池错分已熔断拦截！"
    };
  }

  const slices = [];
  let unlockedLocks = [];
  let ledger = null;

  if (fromTurb > 0n) {
    unlockedLocks = parseTurbineUnlockedLocks(unlockRc, cfg.vault);
    if (!unlockedLocks.length) {
      return { ok: false, status: 400, code: "MISSING_UNLOCK_EVENTS", error: "解锁回执未查到官方 Turbine lockId 解锁事件" };
    }
    let sumUnlockedW = 0n;
    for (const lk of unlockedLocks) sumUnlockedW += lk.amountWei;
    if (sumUnlockedW !== fromTurb) {
      return {
        ok: false,
        status: 400,
        code: "UNLOCK_EVENT_SUM_MISMATCH",
        error: "解锁事件合计(" + sumUnlockedW.toString() + ")与链上转入 AiLGNS(" + fromTurb.toString() + ")不符"
      };
    }

    // Astra B1/B3：同步并在内存中同时检验主链区块哈希规范性（防等额链重组！）与全链 wei 守恒；任一不符自动触发一次 forceReverify 全量 live RPC 重建！
    let syncRes = await syncClaimLedger(kv, cfg, batches, { ...o, persist: false });
    if (!syncRes.ok) return syncRes;
    ledger = syncRes.ledger;
    const canonChk = await verifyCachedLedgerCanonicalBlocks(ledger);
    if (!canonChk.ok) return { ok: false, status: 503, code: "RPC_FAIL", error: canonChk.error };

    let onchainTurb = await fetchVaultTurbineStateRpc(cfg.vault, canonChk.canonical ? ledger.verifiedDoneLocks : {});
    if (!onchainTurb.ok) return { ok: false, status: 503, code: "RPC_FAIL", error: onchainTurb.error };

    const inspectConservation = (ldg, turb) => {
      const actByLockId = new Map();
      let ledgerActSumW = 0n;
      for (const a of (ldg.activates || [])) {
        if (!a || !a.lockId) continue;
        actByLockId.set(String(a.lockId), a);
        ledgerActSumW += toBi(a.amountWei);
      }
      let ledgerClaimSumW = 0n;
      for (const c of (ldg.claims || [])) if (c) ledgerClaimSumW += toBi(c.amountWei);
      const missingLocks = [];
      for (const lid of turb.lockIds) {
        const a = actByLockId.get(String(lid));
        const chainAmt = turb.lockAmtById.get(String(lid));
        if (!a || toBi(a.amountWei) !== chainAmt) missingLocks.push(String(lid));
      }
      return { actByLockId, ledgerActSumW, ledgerClaimSumW, missingLocks };
    };

    let chk = inspectConservation(ledger, onchainTurb);
    if (!canonChk.canonical || chk.missingLocks.length > 0 || chk.ledgerActSumW !== onchainTurb.totalActivatedWei || chk.ledgerClaimSumW !== onchainTurb.totalClaimedEverWei) {
      // 链重组/区块哈希不符/失配自愈：触发一次全量 live RPC 复核重建权威账本
      const reSync = await syncClaimLedger(kv, cfg, batches, { ...o, forceReverify: true, persist: false });
      if (!reSync.ok) return reSync;
      ledger = reSync.ledger;
      const reCanon = await verifyCachedLedgerCanonicalBlocks(ledger);
      if (!reCanon.ok) return { ok: false, status: 503, code: "RPC_FAIL", error: reCanon.error };
      if (!reCanon.canonical) {
        return { ok: false, status: 409, code: "CLAIM_BLOCK_NOT_CANONICAL", error: "🚨 领息/激活历史区块哈希与主链规范链仍不一致（疑似链重组进行中），已熔断请稍后重试！" };
      }
      onchainTurb = await fetchVaultTurbineStateRpc(cfg.vault, {});
      if (!onchainTurb.ok) return { ok: false, status: 503, code: "RPC_FAIL", error: onchainTurb.error };
      chk = inspectConservation(ledger, onchainTurb);
    }

    const { actByLockId, ledgerActSumW, ledgerClaimSumW, missingLocks } = chk;

    // 铁律校验 1：本次解锁的所有 lockId 必须存在于链上 Turbine.locksOf(vault) 且金额一致
    for (const ulk of unlockedLocks) {
      const chainAmt = onchainTurb.lockAmtById.get(String(ulk.lockId));
      if (chainAmt === undefined || chainAmt !== ulk.amountWei) {
        return {
          ok: false,
          status: 409,
          code: "ONCHAIN_LOCK_MISSING_OR_MISMATCH",
          error: "🚨 链上 Turbine.locksOf 核验未通过（lockId=" + ulk.lockId + " 缺失或金额不符），已熔断禁止结算！"
        };
      }
    }

    // 铁律校验 2：链上全部历史 lockId 均已登记进 activates 且金额逐笔一致
    if (missingLocks.length > 0 || ledgerActSumW !== onchainTurb.totalActivatedWei) {
      return {
        ok: false,
        status: 409,
        code: "MISSING_CLAIM_ATTRIBUTION",
        missingLockIds: missingLocks,
        error: "🚨 领息归因总账缺少链上历史涡轮激活单（lockId: " + (missingLocks.join(", ") || "总额不符") + "），为防 FIFO 池子错位已熔断！请先点「同步领息账本」或补充对应 activateTx 后重试。"
      };
    }

    // 铁律校验 3（数学全链守恒证明）：账本全部 Gauge.claim 总额必须逐 wei 等于链上 Σ(locksOf) + Turbine.claimed(vault)！
    if (ledgerClaimSumW !== onchainTurb.totalClaimedEverWei) {
      return {
        ok: false,
        status: 409,
        code: "CLAIM_LEDGER_INCOMPLETE",
        ledgerClaimSumWei: ledgerClaimSumW.toString(),
        onchainClaimedEverWei: onchainTurb.totalClaimedEverWei.toString(),
        error: "🚨 领息总账不完整：已登记 Gauge.claim 合计(" + toDec(ledgerClaimSumW, 18) + ") !== 链上历史累计领息(" + toDec(onchainTurb.totalClaimedEverWei, 18) + ")，严禁在缺口状态下执行 FIFO 归因！请点「同步领息账本」或补充缺失的 claimTx 哈希。"
      };
    }

    for (const ulk of unlockedLocks) {
      const act = actByLockId.get(String(ulk.lockId));
      if (!act || act.attributionError || !Array.isArray(act.slices) || !act.slices.length) {
        return {
          ok: false,
          status: 409,
          code: "MISSING_CLAIM_ATTRIBUTION",
          error: "🚨 涡轮单 lockId=" + ulk.lockId + " 缺少完整的 Gauge.claim 链上领息来源记录（缺口 " + String((act && act.missingWei) || "未知") + " wei），已拦截禁止跨池盲分！"
        };
      }
      if (toBi(act.amountWei) !== ulk.amountWei) {
        return {
          ok: false,
          status: 409,
          code: "LOCK_AMOUNT_MISMATCH",
          error: "🚨 涡轮单 lockId=" + ulk.lockId + " 解锁额与激活锁定额不符，已拦截！"
        };
      }
      for (const sl of act.slices) {
        if (!(Number(sl.windowStartMs) > 0 && Number(sl.windowEndMs) > Number(sl.windowStartMs))) {
          return {
            ok: false,
            status: 409,
            code: "INVALID_SLICE_WINDOW",
            error: "🚨 领息切片 " + String(sl.claimTx || "").slice(0, 14) + "… 缺少有效发车起息时间窗，已拦截！"
          };
        }
        slices.push(sl);
      }
    }

    // 全部 3 项链上守恒与区块哈希规范性校验通过后，合并新 done=1 锁并在非 preview 模式下严格落盘权威领息账本（不吞错！）
    if (onchainTurb.newlyDoneLocks && Object.keys(onchainTurb.newlyDoneLocks).length > 0) {
      ledger.verifiedDoneLocks = { ...(ledger.verifiedDoneLocks || {}), ...onchainTurb.newlyDoneLocks };
    }
    if (kv && o.persist !== false) {
      try {
        await kv.put(K_CLAIM_LEDGER, JSON.stringify(ledger));
      } catch (e) {
        return { ok: false, status: 503, code: "CLAIM_LEDGER_PERSIST_FAIL", error: "⚠️ 链上领息归因校验已通过，但落盘 K_CLAIM_LEDGER 超时，请直接重试！" };
      }
    }
  }

  return { ok: true, slices, unlockedLocks, ledger };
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
  // 2026-12-15 安全升级：默认关闭专户空闲 AiLGNS 自动参团，防止涡轮退回的周转 AiLGNS 被静默锁进下一期 30 天 LP 池！
  const autoMatchVault = saved ? saved.autoMatchVault === true : false;
  const matchPriority = (saved && saved.matchPriority === "apr_first") ? "apr_first" : LPMATCH.defaultMatchPriority;
  const note = String((saved && saved.note) || "");
  const batchSender = isAddr(saved && saved.batchSender) ? low(saved.batchSender) : "";
  const batchSenderV2 = isAddr(saved && saved.batchSenderV2) ? low(saved.batchSenderV2) : "";
  const prevBatchSendersV2 = Array.isArray(saved && saved.prevBatchSendersV2)
    ? [...new Set(saved.prevBatchSendersV2.map(low).filter(isAddr))]
    : [];
  return {
    vault, vaultDomain, leader, operator, owner: LPMATCH.owner,
    recoupBps, lockDays, settleEveryDays, paused, autoMatchVault, matchPriority, note, batchSender, batchSenderV2,
    ...(prevBatchSendersV2.length ? { prevBatchSendersV2 } : {}),
    updatedAt: (saved && saved.updatedAt) || 0,
    ailSideBps: LPMATCH.ailSideBps,
    tokBSideBps: LPMATCH.tokBSideBps,
    platBps: LPMATCH.platBps,
    minEntryDai: LPMATCH.minEntryDai,
    minLaunchSideDai: LPMATCH.minLaunchSideDai
  };
}

// Astra R10 B1：彻底移除平台账本读取路径中的浮点 r6，严格使用 BigInt 微单位（1e6）十进制字符串解析与持久化！
function parseAcctMicroStrict(microStr, numVal) {
  const hasMicro = microStr !== undefined && microStr !== null && String(microStr).trim() !== "";
  const hasNum = numVal !== undefined && numVal !== null && String(numVal).trim() !== "";
  let mFromStr = null;
  if (hasMicro) {
    const s = String(microStr).trim();
    if (!/^[0-9]+$/.test(s)) return null;
    mFromStr = BigInt(s);
  }
  let mFromNum = null;
  if (hasNum) {
    mFromNum = toMicro(numVal);
    if (mFromNum === null) return null;
  }
  if (mFromStr !== null && mFromNum !== null && mFromStr !== mFromNum) return null;
  if (mFromStr !== null) return mFromStr;
  if (mFromNum !== null) return mFromNum;
  return 0n;
}

function normalizeAcctsObjStrict(a) {
  const p = (a && a.platform && typeof a.platform === "object" && !Array.isArray(a.platform)) ? a.platform : {};
  const applied = (p.appliedSettles && typeof p.appliedSettles === "object" && !Array.isArray(p.appliedSettles))
    ? { ...p.appliedSettles }
    : {};
  const earnedM = parseAcctMicroStrict(p.earnedMicro, p.earned);
  const paidM = parseAcctMicroStrict(p.paidMicro, p.paid);
  const recoupedM = parseAcctMicroStrict(p.recoupedMicro, p.recouped);
  if (earnedM === null || paidM === null || recoupedM === null) {
    return { ok: false, error: "平台分账账本微单位或数值精度损坏" };
  }
  return {
    ok: true,
    accts: {
      platform: {
        earned: microToNum(earnedM),
        earnedMicro: earnedM.toString(),
        paid: microToNum(paidM),
        paidMicro: paidM.toString(),
        recouped: microToNum(recoupedM),
        recoupedMicro: recoupedM.toString(),
        appliedSettles: applied
      }
    }
  };
}

function normalizeAcctsObj(a) {
  const r = normalizeAcctsObjStrict(a);
  if (r.ok) return r.accts;
  const p = (a && a.platform && typeof a.platform === "object") ? a.platform : {};
  const applied = (p.appliedSettles && typeof p.appliedSettles === "object" && !Array.isArray(p.appliedSettles)) ? { ...p.appliedSettles } : {};
  const safeM = (ms, nv) => {
    const v = parseAcctMicroStrict(ms, nv);
    if (v !== null) return v;
    const t = toMicro(nv || 0);
    return t !== null ? t : 0n;
  };
  const eM = safeM(p.earnedMicro, p.earned);
  const pM = safeM(p.paidMicro, p.paid);
  const rM = safeM(p.recoupedMicro, p.recouped);
  return {
    platform: {
      earned: microToNum(eM),
      earnedMicro: eM.toString(),
      paid: microToNum(pM),
      paidMicro: pM.toString(),
      recouped: microToNum(rM),
      recoupedMicro: rM.toString(),
      appliedSettles: applied
    }
  };
}

async function loadAccts(kv) {
  const a = (kv ? await kv.get(K_ACCTS, "json").catch(() => null) : null) || {};
  return normalizeAcctsObj(a);
}

async function loadAcctsStrict(kv) {
  const r = await kvGetJsonStrict(kv, K_ACCTS, "平台分账账本");
  if (!r.ok) return { ok: false, error: r.error };
  if (r.missing) return { ok: true, accts: normalizeAcctsObj({}) };
  if (!r.data || typeof r.data !== "object" || Array.isArray(r.data)) {
    return { ok: false, error: "平台分账账本结构异常" };
  }
  const nr = normalizeAcctsObjStrict(r.data);
  if (!nr.ok) return { ok: false, error: nr.error };
  return { ok: true, accts: nr.accts };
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
  const ailPxLive = Boolean(rDaiA > 0n && rDaiB > 0n);
  const ailPx = ailPxLive ? toDec(rDaiB, 18) / toDec(rDaiA, 18) : 900;

  const r0G = bi(word(res[1], 0)), r1G = bi(word(res[1], 1));
  const glgnsPx = r0G > 0n && r1G > 0n ? (toDec(r0G, 18) * ailPx) / toDec(r1G, 18) : 0;

  const r0L = bi(word(res[2], 0)), r1L = bi(word(res[2], 1));
  const lgnsPx = r0L > 0n && r1L > 0n ? (toDec(r0L, 18) * ailPx) / toDec(r1L, 9) : 0;

  const out = {
    ailPx, ailPxLive, glgnsPx, lgnsPx,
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
    // Astra R9 B4：ERC20 balanceOf 必须严格具备 32 字节（64 位十六进制）完整 ABI uint256 字长，拒收 0x1 等截断或超长异常返回值！
    const isStrictU256Hex = (h) => typeof h === "string" && /^0x[0-9a-fA-F]{64}$/.test(h);
    const rpcBalFailed = !(isStrictU256Hex(res[o]) && isStrictU256Hex(res[o + 1]) && isStrictU256Hex(res[o + 2]) && isStrictU256Hex(res[o + 3]));
    const ailBalW = isStrictU256Hex(res[o]) ? BigInt(res[o]) : 0n;
    const daiBalW = isStrictU256Hex(res[o + 1]) ? BigInt(res[o + 1]) : 0n;
    const glgnsBalW = isStrictU256Hex(res[o + 2]) ? BigInt(res[o + 2]) : 0n;
    const lgnsBalW = isStrictU256Hex(res[o + 3]) ? BigInt(res[o + 3]) : 0n;
    out.vault = {
      ailBal:        toDec(ailBalW, 18),
      ...(isStrictU256Hex(res[o]) ? { ailBalWei: ailBalW.toString() } : {}),
      daiBal:        toDec(daiBalW, 18),
      ...(isStrictU256Hex(res[o + 1]) ? { daiBalWei: daiBalW.toString() } : {}),
      glgnsBal:      toDec(glgnsBalW, 18),
      ...(isStrictU256Hex(res[o + 2]) ? { glgnsBalWei: glgnsBalW.toString() } : {}),
      lgnsBal:       toDec(lgnsBalW, 9),
      ...(isStrictU256Hex(res[o + 3]) ? { lgnsBalWei: lgnsBalW.toString() } : {}),
      rpcFailed:     rpcBalFailed,
      lpGlgns:       isStrictU256Hex(res[o + 4]) ? BigInt(res[o + 4]).toString() : "0",
      lpLgns:        isStrictU256Hex(res[o + 5]) ? BigInt(res[o + 5]).toString() : "0",
      pendGlgns:     isStrictU256Hex(res[o + 6]) ? toDec(BigInt(res[o + 6]), 18) : 0,
      pendLgns:      isStrictU256Hex(res[o + 7]) ? toDec(BigInt(res[o + 7]), 18) : 0,
      turbClaimed:   isStrictU256Hex(res[o + 8]) ? toDec(BigInt(res[o + 8]), 18) : 0,
      primaryDomain
    };
  }
  return out;
}

const CHAIN_CACHE_TTL_MS = 15000;
const CHAIN_SWR_MAX_MS = 60000;
async function readVaultChainCached(kv, vault, forceFresh, runBg, allowPubSwr) {
  const vKey = low(vault) || "none";
  // R1-2 隔离：匿名公开 SWR 使用独立只读键，严禁与权威额度键 lpmatch:chain_cache:<vault> 互相覆写
  const key = (allowPubSwr ? "lpmatch:chain_cache_pub:" : "lpmatch:chain_cache:") + vKey;
  if (kv && !forceFresh) {
    try {
      const hit = await kv.get(key, "json");
      if (hit && hit.at && hit.data && !(hit.data.vault && hit.data.vault.rpcFailed)) {
        const age = Date.now() - Number(hit.at);
        if (age < CHAIN_CACHE_TTL_MS) {
          return hit.data;
        }
        if (allowPubSwr && typeof runBg === "function" && age < CHAIN_SWR_MAX_MS) {
          const hitAt = Number(hit.at);
          runBg(
            readVaultChain(vault).then(async (freshBg) => {
              if (!freshBg || (freshBg.vault && freshBg.vault.rpcFailed)) return;
              const cur = await kv.get(key, "json").catch(() => null);
              if (cur && Number(cur.at) > hitAt) return;
              await kv.put(key, JSON.stringify({ at: Date.now(), data: freshBg }), { expirationTtl: 120 }).catch(() => {});
            }).catch(() => {})
          );
          return hit.data;
        }
      }
    } catch (e) {}
  }
  const fresh = await readVaultChain(vault);
  if (kv && fresh && !(fresh.vault && fresh.vault.rpcFailed)) {
    const putP = kv.put(key, JSON.stringify({ at: Date.now(), data: fresh }), { expirationTtl: 120 }).catch(() => {});
    if (typeof runBg === "function") runBg(putP);
  }
  return fresh;
}

const POOL_M_ADDR = {
  clock:     "0x6c5352e15a8327c3f44898fe220100edc2989c58",
  gaugeReg:  "0x8b52b9e85f7ce788c2c141cc2eb98965c705abb0",
  gaugeVot:  "0x81a42a20f754dbecf7aee69685d844a880dea618",
  gaugeHlt:  "0xb8bc3c6b90aadd9aff393ecb4297b7fd6876f510",
  gaugeDist: "0xdb752f219a79c8d9d6f6674e5ea295c2c5431d1f"
};
const POOL_M_SEL = {
  curEpoch:    "0x76671808",
  distDay:     "0x80bc7175",
  totalSupply: "0x18160ddd",
  statusOf:    "0x97a5d5b5",
  hltLatest:   "0x4a4aac1a",
  totalActive: "0x5ce84e86",
  weightOf:    "0x8935ced5"
};
const TOPIC_GAUGE_DIST = "0x9ab1f227ac68ed053b161511ab619ab07a2cfba0b4918c5eccc252150aa1da3c";
const CLOCK_START_SEC = 1790524800;
const EPOCH_BUDGET_AIL = 2019.230769;
const K_POOL_METRICS = "lpmatch:pool_metrics_v1";
const K_DAILY_EMIT   = "lpmatch:daily_emit_v1";
const POOL_METRICS_TTL_MS = 60000;
const POOL_METRICS_SWR_MS = 300000;
const PUB_CACHE_PATH = "/api/lpmatch?__pub=v1";
// 严控客户端 3s / 共享边缘与代理 5s 新鲜上限（不设 stale-while-revalidate 避免浏览器超窗复用）
const PUB_CACHE_CTL = "public, max-age=3, s-maxage=5";
const TARGET_POOL_PAIRS = [low(LPMATCH.pools.glgns.pair), low(LPMATCH.pools.lgns.pair)];

function hasBothTargetPairs(map) {
  if (!map || typeof map !== "object") return false;
  return Number(map[TARGET_POOL_PAIRS[0]] || 0) > 0 && Number(map[TARGET_POOL_PAIRS[1]] || 0) > 0;
}
function hasAnyTargetPair(map) {
  if (!map || typeof map !== "object") return false;
  return Number(map[TARGET_POOL_PAIRS[0]] || 0) > 0 || Number(map[TARGET_POOL_PAIRS[1]] || 0) > 0;
}
function uHex64(n) {
  const v = BigInt(Math.max(0, Math.floor(Number(n) || 0)));
  return v.toString(16).padStart(64, "0");
}
function toNumF(wei, dec) {
  const b = BigInt(wei || 0n);
  if (b <= 0n) return 0;
  return Number(b) / Math.pow(10, dec);
}
function parseDistLogsMap(logs, out) {
  if (!Array.isArray(logs)) return;
  for (const lg of logs) {
    if (!lg || !lg.topics || lg.topics.length < 2 || !lg.data || lg.data.length < 130) continue;
    const pr = ("0x" + String(lg.topics[1]).slice(-40)).toLowerCase();
    if (pr !== TARGET_POOL_PAIRS[0] && pr !== TARGET_POOL_PAIRS[1]) continue;
    let netLp = toNumF(bi(word(lg.data, 1)), 18);
    if (!(netLp > 0)) netLp = toNumF(bi(word(lg.data, 0)), 18);
    if (netLp > 0) out[pr] = netLp;
  }
}
async function fetchDailyEmitLogs(day, headNum, headTs) {
  const dayTopic = "0x" + uHex64(day);
  const estFrom = Math.max(1, headNum - Math.max(0, headTs - (CLOCK_START_SEC + day * 86400)) - 300);
  const estTo = Math.min(headNum, estFrom + 4500);
  const qWin = (f, t, tp) => rpc("eth_getLogs", [{
    address: LPMATCH.contracts.gaugeMgr,
    fromBlock: "0x" + f.toString(16),
    toBlock: "0x" + t.toString(16),
    topics: [TOPIC_GAUGE_DIST, null, tp]
  }]).catch(() => null);
  const curMap = {};
  const r1 = await qWin(estFrom, estTo, dayTopic);
  parseDistLogsMap(r1, curMap);
  if (hasBothTargetPairs(curMap)) {
    return { map: curMap, exactDay: true };
  }
  const curExtras = [];
  if (estTo < headNum) curExtras.push(qWin(estTo + 1, Math.min(headNum, estTo + 4500), dayTopic));
  if (estFrom > 1) curExtras.push(qWin(Math.max(1, estFrom - 4500), estFrom - 1, dayTopic));
  if (curExtras.length) {
    const rCur = await Promise.all(curExtras);
    for (const ls of rCur) parseDistLogsMap(ls, curMap);
  }
  if (hasBothTargetPairs(curMap)) {
    return { map: curMap, exactDay: true };
  }
  // 当日目标池未齐全时，仅用前一日单独补齐缺失池子（绝不覆写已查到的当日值，且不标为当日完整缓存）
  const out = { ...curMap };
  if (day > 1) {
    const pf = Math.max(1, headNum - Math.max(0, headTs - (CLOCK_START_SEC + (day - 1) * 86400)) - 300);
    const prevLogs = await qWin(pf, Math.min(headNum, pf + 4500), "0x" + uHex64(day - 1));
    const prevMap = {};
    parseDistLogsMap(prevLogs, prevMap);
    for (const pr of TARGET_POOL_PAIRS) {
      if (!(Number(out[pr] || 0) > 0) && Number(prevMap[pr] || 0) > 0) out[pr] = prevMap[pr];
    }
  }
  return { map: out, exactDay: false };
}
async function readDailyEmitCached(kv, day, headNum, headTs, runBg) {
  let cached = null;
  if (kv) {
    try { cached = await kv.get(K_DAILY_EMIT, "json"); } catch (e) {}
  }
  if (!(day > 0 && headNum > 0 && headTs > 0)) {
    return (cached && cached.map) ? cached.map : null;
  }
  if (cached && Number(cached.day) === day && cached.map) {
    if (cached.exactDay === true && hasBothTargetPairs(cached.map)) {
      return cached.map;
    }
    if (cached.nextCheckAt && Date.now() < Number(cached.nextCheckAt) && hasAnyTargetPair(cached.map)) {
      return cached.map;
    }
  }
  const fetchTask = fetchDailyEmitLogs(day, headNum, headTs).then(async (res) => {
    const out = (res && res.map) ? res.map : {};
    const exactDay = Boolean(res && res.exactDay && hasBothTargetPairs(out));
    if (kv && hasAnyTargetPair(out)) {
      const ttl = exactDay ? 86400 : 600;
      const rec = {
        day,
        at: Date.now(),
        exactDay,
        ...(exactDay ? {} : { nextCheckAt: Date.now() + 300000 }),
        map: out
      };
      await kv.put(K_DAILY_EMIT, JSON.stringify(rec), { expirationTtl: ttl }).catch(() => {});
    }
    return hasAnyTargetPair(out) ? out : ((cached && cached.map) ? cached.map : null);
  }).catch(() => (cached && cached.map) ? cached.map : null);
  let timedOut = false;
  let timerId = null;
  const raceRes = await Promise.race([
    fetchTask.finally(() => { if (timerId) clearTimeout(timerId); }),
    new Promise((resolve) => { timerId = setTimeout(() => { timedOut = true; resolve(null); }, 2200); })
  ]);
  if (timedOut) {
    if (typeof runBg === "function") runBg(fetchTask);
    return (cached && cached.map) ? cached.map : null;
  }
  return raceRes;
}
async function readPoolMetricsFresh(kv, runBg) {
  const poolList = [LPMATCH.pools.glgns, LPMATCH.pools.lgns];
  const calls = [
    { method: "eth_call", params: [{ to: POOL_M_ADDR.clock, data: POOL_M_SEL.curEpoch }, "latest"] },
    { method: "eth_call", params: [{ to: LPMATCH.contracts.pairDai, data: SEL.reserves }, "latest"] },
    { method: "eth_call", params: [{ to: POOL_M_ADDR.gaugeDist, data: POOL_M_SEL.distDay }, "latest"] },
    { method: "eth_getBlockByNumber", params: ["latest", false] }
  ];
  for (const p of poolList) {
    calls.push({ method: "eth_call", params: [{ to: p.pair, data: SEL.reserves }, "latest"] });
    calls.push({ method: "eth_call", params: [{ to: p.pair, data: POOL_M_SEL.totalSupply }, "latest"] });
    calls.push({ method: "eth_call", params: [{ to: POOL_M_ADDR.gaugeReg, data: POOL_M_SEL.statusOf + padRaw(p.pair) }, "latest"] });
    calls.push({ method: "eth_call", params: [{ to: POOL_M_ADDR.gaugeHlt, data: POOL_M_SEL.hltLatest + padRaw(p.pair) }, "latest"] });
    calls.push({ method: "eth_call", params: [{ to: LPMATCH.contracts.gaugeMgr, data: POOL_M_SEL.totalActive + padRaw(p.pair) }, "latest"] });
    calls.push({ method: "eth_call", params: [{ to: p.pair, data: SEL.bal + padRaw(LPMATCH.contracts.gaugeMgr) }, "latest"] });
  }
  const rs = await rpcBatch(calls);
  const epochRaw = bi(rs[0]);
  const rDai0 = bi(word(rs[1], 0)), rDai1 = bi(word(rs[1], 1));
  if (!(epochRaw > 0n && rDai0 > 0n && rDai1 > 0n)) return null;
  const epoch = Number(epochRaw);
  const ailPx = toNumF(rDai1, 18) / toNumF(rDai0, 18);
  const distDay = Number(bi(rs[2]) || 0n);
  const headBlk = (rs[3] && typeof rs[3] === "object") ? rs[3] : {};
  const headNum = headBlk.number ? Number(bi(headBlk.number)) : 0;
  const headTs = headBlk.timestamp ? Number(bi(headBlk.timestamp)) : 0;
  const wCalls = [];
  for (const p of poolList) {
    wCalls.push({ method: "eth_call", params: [{ to: POOL_M_ADDR.gaugeVot, data: POOL_M_SEL.weightOf + uHex64(epoch) + padRaw(p.pair) }, "latest"] });
    wCalls.push({ method: "eth_call", params: [{ to: POOL_M_ADDR.gaugeVot, data: POOL_M_SEL.weightOf + uHex64(Math.max(1, epoch - 1)) + padRaw(p.pair) }, "latest"] });
  }
  const [ws, dailyMap] = await Promise.all([
    rpcBatch(wCalls),
    readDailyEmitCached(kv, distDay, headNum, headTs, runBg)
  ]);
  const isStrictU256 = (h) => typeof h === "string" && /^0x[0-9a-fA-F]{64}$/.test(h);
  const map = {};
  for (let i = 0; i < poolList.length; i++) {
    const p = poolList[i];
    const b = 4 + i * 6;
    const r0 = bi(word(rs[b], 0)), r1 = bi(word(rs[b], 1));
    const sup = bi(rs[b + 1]);
    if (!(r0 > 0n && r1 > 0n && sup > 0n && isStrictU256(rs[b + 2]))) return null;
    const status = Number(bi(rs[b + 2]));
    const hlt = rs[b + 3] || "";
    const capBps = hlt.length >= 194 ? Number(bi(word(hlt, 2))) : 5000;
    const activeLp = bi(rs[b + 4]), gaugeLp = bi(rs[b + 5]);
    const wCur = Number(bi(ws[i * 2])), wPrev = Number(bi(ws[i * 2 + 1]));
    const weightBps = wCur > 0 ? wCur : wPrev;
    const aNum = toNumF(r0, 18), bNum = toNumF(r1, p.tokBDec);
    const bPx = bNum > 0 ? (aNum * ailPx / bNum) : 0;
    const tvl = aNum * ailPx * 2;
    const stakedLp = activeLp > 0n ? activeLp : gaugeLp;
    const stakedTvl = sup > 0n ? tvl * Math.min(1, toNumF(stakedLp, 18) / toNumF(sup, 18)) : 0;
    const realDaily = dailyMap ? Number(dailyMap[low(p.pair)] || 0) : 0;
    const dailyAil = (status === 1 && realDaily > 0)
      ? realDaily
      : ((status === 1 && weightBps > 0 && capBps > 0) ? (EPOCH_BUDGET_AIL * (weightBps / 10000) * (capBps / 10000) / 7) : 0);
    const apr = (dailyAil > 0 && stakedTvl > 1000) ? ((dailyAil * 365 * ailPx) / stakedTvl * 100) : 0;
    map[p.id] = {
      id: p.id,
      r0: r0.toString(),
      r1: r1.toString(),
      sup: sup.toString(),
      bPx,
      tvl,
      stakedTvl,
      dailyAil,
      apr,
      active: status === 1,
      realEmit: realDaily > 0
    };
  }
  return { at: Date.now(), epoch, ailPx, distDay, pools: map };
}
async function readPoolMetricsCached(kv, forceFresh, runBg) {
  let staleHit = null;
  if (kv && !forceFresh) {
    try {
      const hit = await kv.get(K_POOL_METRICS, "json");
      if (hit && hit.at && hit.pools && hit.pools.glgns && hit.pools.lgns && hit.pools.glgns.tvl > 0 && hit.pools.lgns.tvl > 0) {
        staleHit = hit;
        const age = Date.now() - Number(hit.at);
        const hasReal = !!(hit.pools.glgns.realEmit && hit.pools.lgns.realEmit);
        const freshWin = hasReal ? POOL_METRICS_TTL_MS : 30000;
        if (age < freshWin) return hit;
        if (age < POOL_METRICS_SWR_MS && typeof runBg === "function") {
          const hitAt = Number(hit.at);
          runBg(
            readPoolMetricsFresh(kv, runBg).then(async (freshBg) => {
              if (!freshBg || !freshBg.pools || !freshBg.pools.glgns || !freshBg.pools.lgns || !(freshBg.pools.glgns.tvl > 0) || !(freshBg.pools.lgns.tvl > 0)) return;
              const cur = await kv.get(K_POOL_METRICS, "json").catch(() => null);
              if (cur && Number(cur.at) > hitAt) return;
              const ttlBg = (freshBg.pools.glgns.realEmit && freshBg.pools.lgns.realEmit) ? 600 : 120;
              await kv.put(K_POOL_METRICS, JSON.stringify(freshBg), { expirationTtl: ttlBg }).catch(() => {});
            }).catch(() => {})
          );
          return hit;
        }
      }
    } catch (e) {}
  }
  const fresh = await readPoolMetricsFresh(kv, runBg).catch(() => null);
  if (fresh && fresh.pools && fresh.pools.glgns && fresh.pools.lgns && fresh.pools.glgns.tvl > 0 && fresh.pools.lgns.tvl > 0) {
    if (kv) {
      const ttl = (fresh.pools.glgns.realEmit && fresh.pools.lgns.realEmit) ? 600 : 120;
      const putP = kv.put(K_POOL_METRICS, JSON.stringify(fresh), { expirationTtl: ttl }).catch(() => {});
      if (typeof runBg === "function") runBg(putP);
    }
    return fresh;
  }
  return staleHit;
}
function withSoftTimeout(promise, ms, runBg) {
  let timedOut = false;
  let tid = null;
  const wrapped = Promise.resolve(promise).catch(() => null);
  return Promise.race([
    wrapped.finally(() => { if (tid) clearTimeout(tid); }),
    new Promise((resolve) => { tid = setTimeout(() => { timedOut = true; resolve(null); }, ms); })
  ]).then((res) => {
    if (timedOut && typeof runBg === "function") runBg(wrapped);
    return res;
  });
}
function slimPublicBatch(bt) {
  if (!bt || typeof bt !== "object") return bt;
  const out = { ...bt };
  delete out.launchPlanId;
  delete out.launchOpId;
  delete out.launchPlanStatus;
  delete out.launchVaultNonceBefore;
  delete out.pendingAddLpTx;
  delete out.pendingStakeTx;
  delete out.planExecutingAt;
  delete out.planExpiresAt;
  delete out.planLockedAt;
  delete out.createdByLaunchOp;
  delete out.exitPlan;
  return out;
}
function slimPublicSettle(st) {
  if (!st || typeof st !== "object") return st;
  return {
    id: st.id,
    poolId: st.poolId,
    at: st.at,
    entryCount: st.entryCount,
    posCount: st.posCount,
    grossAil: st.grossAil,
    netAil: st.netAil,
    recoupBps: st.recoupBps,
    recoupAil: st.recoupAil,
    ailSideTotal: st.ailSideTotal,
    tokBSideTotal: st.tokBSideTotal,
    platTotal: st.platTotal,
    unlockTx: st.unlockTx,
    ...(st.resynced ? { resynced: true } : {})
  };
}

// 一笔交易调了哪个函数、第几个参数是什么
// 客户「申请到期退出 / 取消」：一份额一行，单独记在小表里。几十个人同一秒点也不会互相盖掉；份额表里的「已申请」以这张小表为准
const XREQ_SQL = "CREATE TABLE IF NOT EXISTS lpm_xreq (id TEXT PRIMARY KEY, a TEXT NOT NULL, w INTEGER NOT NULL, t INTEGER NOT NULL)";
const noTable = (e) => /no such table/i.test(String((e && e.message) || e));
async function loadExitReqs(env) {
  try {
    const r = await env.CNH_DB.prepare("SELECT id, w, t FROM lpm_xreq").all();
    return { ok: true, map: new Map(((r && r.results) || []).map((x) => [String(x.id), x])) };
  } catch (e) {
    if (noTable(e)) return { ok: true, map: new Map() };
    return { ok: false, map: new Map(), error: "读「申请退出」登记失败，没有动任何东西，请过几秒再点一次" };
  }
}
async function saveExitReq(env, id, a, want) {
  const put = () => env.CNH_DB.prepare("INSERT INTO lpm_xreq (id, a, w, t) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET a = excluded.a, w = excluded.w, t = excluded.t").bind(id, a, want ? 1 : 0, Date.now()).run();
  try { await put(); } catch (e) {
    if (!noTable(e)) throw e;
    await env.CNH_DB.prepare(XREQ_SQL).run();
    await put();
  }
}

// 退出的总闸：整个专户同一时间只有一份退出计划能走，只有一个窗口能走到「弹钱包」那一步。放数据库里，先到先得，不会两个都放行
// p = 哪份计划占着（空 = 没人），s = 0 刚冻结 / 1 已经放行去弹钱包
const XLOCK_SQL = "CREATE TABLE IF NOT EXISTS lpm_xlock (k TEXT PRIMARY KEY, p TEXT NOT NULL, s INTEGER NOT NULL, t INTEGER NOT NULL)";
async function xlockRun(env, sql, args) {
  const run = async () => { const r = await env.CNH_DB.prepare(sql).bind(...args).run(); return Number((r && r.meta && r.meta.changes) || 0); };
  try { return await run(); } catch (e) {
    if (!noTable(e)) throw e;
    await env.CNH_DB.prepare(XLOCK_SQL).run();
    return run();
  }
}
// 占住。别人占着、但那份计划其实早就结束了（完成 / 作废 / 过期没用上），就接过来
async function xlockTake(env, kv, planId, st) {
  const now = Date.now();
  if (await xlockRun(env, "INSERT INTO lpm_xlock (k, p, s, t) VALUES ('exit', ?, ?, ?) ON CONFLICT(k) DO UPDATE SET p = excluded.p, s = excluded.s, t = excluded.t WHERE lpm_xlock.p = ''", [planId, st, now])) return { ok: true };
  const cur = await env.CNH_DB.prepare("SELECT p, s, t FROM lpm_xlock WHERE k = 'exit'").first();
  const old = (cur && cur.p) || "", plR = old ? await kvGetJsonStrict(kv, K_EXIT_PLAN + old, "占着的退出计划") : { ok: true, data: null };
  if (!plR.ok) throw new Error(plR.error);
  const pl = plR.data, age = now - Number((cur && cur.t) || 0);
  const over = pl ? (pl.status === "committed" || pl.status === "cancelled" || (pl.status === "prepared" && Number(pl.expiresAt) > 0 && now > Number(pl.expiresAt))) : age > 30 * 60e3;
  if (over && await xlockRun(env, "UPDATE lpm_xlock SET p = ?, s = ?, t = ? WHERE k = 'exit' AND p = ? AND t = ?", [planId, st, now, old, Number(cur.t)])) return { ok: true };
  return { ok: false, planId: old, batchId: (pl && pl.batchId) || "" };
}
const xlockFree = (env, planId) => (planId ? xlockRun(env, "UPDATE lpm_xlock SET p = '' WHERE k = 'exit' AND p = ?", [planId]).catch(() => 0) : Promise.resolve(0));
const XLOCK_ERR = "没连上数据库，没有动任何东西，请过几秒再点一次";

function foldExitReqs(entries, map) {
  for (const e of entries || []) {
    const r = e && map.get(String(e.id));
    if (!r || (e.status !== "active" && e.status !== "exit_requested")) continue;
    e.status = Number(r.w) ? "exit_requested" : "active";
    e.exitReqAt = Number(r.w) ? Number(r.t) : 0;
  }
}

// 一份退出的结果写进一行份额（核销时用，补写时也用同一份）
function applyExitUpdate(e, u, exitOp, removeTx, bt) {
  const prevLpStr = String(e.lpShares || "0");
  const segFromMs = Number(e.lpSegStartMs || bt.launchedAt || 0);
  if (toBi(prevLpStr) > 0n && segFromMs > 0 && exitOp.at > segFromMs) {
    if (!Array.isArray(e.lpSegments)) e.lpSegments = [];
    e.lpSegments.push({ fromMs: segFromMs, toMs: exitOp.at, lp: prevLpStr });
    e.lpSegStartMs = exitOp.at;
  }
  e.lpShares = u.newLpShares;
  e.exitOpId = removeTx;
  if (u.status === "exited") {
    if (!e.preExitLpShares && toBi(prevLpStr) > 0n) e.preExitLpShares = prevLpStr;
    e.status = "exited";
    e.exitTx = exitOp.exitTx || removeTx;
    e.exitedAt = e.exitedAt || exitOp.at;
    e.returnAmt = String(u.returnedAmt);
    if (u.returnedWei) e.returnWei = String(u.returnedWei);
  } else if (e.status !== "exit_requested") {
    // 若留池客户在阶段 1~2 期间已提交新的 exit_requested，严禁覆写回 active！
    e.status = u.status;
  }
}

// 退出的结果写进份额表以后，可能被别人拿着几十秒前的旧表整张盖回去。退出记录一直在：动账之前先对一遍，少了就照记录补回来
async function healExits(kv, batches, entries) {
  let n = 0;
  for (const bt of batches || []) {
    if (!bt || !isTx(bt.exitOpId)) continue;
    const live = entries.filter((e) => e && e.batchId === bt.id && (e.status === "active" || e.status === "exit_requested"));
    const sumOf = (ail) => live.reduce((t, e) => ((e.side === "ail") === ail ? t + toBi(e.lpShares) : t), 0n);
    const want = bt.status === "active" ? toBi(bt.activeLp) : 0n;
    if (lpNear(sumOf(true), want) && lpNear(sumOf(false), want)) continue;
    const opR = await kvGetJsonStrict(kv, K_EXIT_OP + bt.exitOpId, "退出记录");
    if (!opR.ok) return { ok: false, error: opR.error };
    const op = opR.data, base = (op && op.entryBaseLpShares) || {};
    if (!op || op.batchId !== bt.id || !op.stage2Done) continue;
    for (const u of op.updates || []) {
      const e = entries.find((x) => x && x.id === u.entryId);
      if (!e || e.exitOpId === bt.exitOpId || base[u.entryId] === undefined || String(e.lpShares || "0") !== String(base[u.entryId])) continue;
      applyExitUpdate(e, u, op, bt.exitOpId, bt);
      n++;
    }
  }
  if (n) {
    try { await kvPutAgain(kv, K_ENTRIES, JSON.stringify(entries)); } catch (e) { return { ok: false, error: "补写退出记录没写进去，请过几秒再点一次" }; }
  }
  return { ok: true, healed: n };
}

// 专户从某个序号起、已经上链的每一笔交易号（官方浏览器的流水，一页 50 笔）。一笔都不能少，拿不全就当没拿到
async function vaultSentSince(vaultL, nonceFrom, nonceTo) {
  const need = nonceTo - nonceFrom, late = { ok: false, error: "⏳ 官方浏览器还没显示专户最近的几笔交易，没有动任何东西。请过一两分钟再点一次" };
  if (need <= 0) return { ok: true, txs: [] };
  if (need > 45) return { ok: false, error: "专户在这之后又发了 " + need + " 笔交易，太多了没法自动找。请把退出那笔的交易号贴到下面那一栏" };
  try {
    const d = await fetchJsonWithRetry(`${BLOCKSCOUT_API}/addresses/${vaultL}/transactions?filter=from`, 8000);
    const m = new Map();
    for (const it of (d && d.items) || []) {
      const n = Number(it && it.nonce);
      if (isTx(it && it.hash) && low(it.from && it.from.hash) === vaultL && Number.isInteger(n) && n >= nonceFrom && n < nonceTo) m.set(n, low(it.hash));
    }
    return m.size === need ? { ok: true, txs: [...m.values()] } : late;
  } catch (e) { return late; }
}

const EXIT_OPEN_STEP = 250;
// 官方的规矩：退完以后一个池子剩下的不到 100 DAI，会把剩下的也一起强制退掉。留足余量，价格抖一下也碰不到；顺带对一遍：链上押着的不能比账上少
const REST_MIN_DAI = 150;
async function exitRoomCheck(pool, poolId, batches, stakedLp, exitLp) {
  const book = (batches || []).filter((x) => x && x.status === "active" && x.poolId === poolId).reduce((t, x) => t + toBi(x.activeLp), 0n);
  if (stakedLp + LP_DUST < book) {
    return { status: 409, code: "STAKE_BEHIND_BOOK", error: "🚨 链上押着的 LP 比账上少 " + (book - stakedLp).toString() + "：多半是有一笔退出已经在链上做了、账还没核销。先停下，没有动任何东西，请联系技术对账" };
  }
  const restLp = stakedLp - exitLp;
  if (restLp <= 0n) return null;
  const rest = await lpValueDai(pool.pair, restLp);
  if (rest === null) return { status: 502, code: "RPC_FAIL", error: "读官方价格失败，没有动任何东西，请 3 秒后重试" };
  if (rest < REST_MIN_DAI) return { status: 409, code: "REST_TOO_SMALL", restDai: rest, error: "⚠️ 这次退完，这个池子只剩约 " + rest.toFixed(1) + " DAI，官方会把不到 100 DAI 的也一起强制退掉，没申请的客户会被带出来。已先停下，没有动任何东西；请等剩下的客户也申请退出，再一起退。" };
  return null;
}

function callArgs(tx) {
  const d = low((tx && (tx.input || tx.data)) || ""), w = (i) => d.slice(10 + 64 * i, 74 + 64 * i);
  return { sel: d.slice(0, 10), addr: (i) => (w(i).length === 64 ? "0x" + w(i).slice(24) : ""), num: (i) => (/^[0-9a-f]{64}$/.test(w(i)) ? BigInt("0x" + w(i)) : -1n) };
}

// 一些 LP 按官方自己的算法值多少 DAI：占池子的比例 × 池里的 AiLGNS × 2 × 官方一小时平均价。读不到返回 null
const OFFICIAL_AVG_PRICE = "0x732e959fed889626686f9fbe57233fe32b771963";
async function lpValueDai(pair, lp) {
  try {
    const q = (to, data) => ({ method: "eth_call", params: [{ to, data }, "latest"] });
    const r = await rpcBatch([q(pair, "0x0902f1ac"), q(pair, "0x18160ddd"), q(pair, "0x0dfe1681"), q(OFFICIAL_AVG_PRICE, "0xed450b30")]);
    const w = (h, i) => BigInt("0x" + String(h).slice(2 + 64 * i, 66 + 64 * i));
    if (!/^0x0{24}[0-9a-fA-F]{40}$/.test(String(r[2])) || BigInt(r[2]) === 0n) return null;
    const isT0 = "0x" + String(r[2]).slice(-40).toLowerCase() === low(LPMATCH.tokens.ailgns.addr);
    const ail = w(r[0], isT0 ? 0 : 1), sup = w(r[1], 0), px = w(r[3], 0);
    if (ail <= 0n || sup <= 0n || px <= 0n) return null;
    return Number(toBi(lp) * ail * 2n * px / sup / (10n ** 30n)) / 1e6;
  } catch (e) { return null; }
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

  let ailQWei = 0n, bQWei = 0n, queuedCount = 0, disputeHoldQueuedCount = 0, activeCount = 0, exitReqCount = 0;
  let refundReqCount = 0, refundReqAilWei = 0n, refundReqBWei = 0n;
  let ailActiveCount = 0, bActiveCount = 0;
  const isDisp = buildDisputedEntryMatcher(entries);
  for (const e of bEntries) {
    if (e.status === "queued") {
      if (isDisp(e)) {
        disputeHoldQueuedCount++;
      } else {
        queuedCount++;
        if (e.side === "ail") ailQWei += toBi(e.amtWei);
        else bQWei += toBi(e.amtWei);
      }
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
    // 两种币要一起拆：申请少的那一边，没申请的人也会按比例跟着退一部分本金。先告诉站长
    for (const [ail, tot, ex] of [[true, pl.ailTotalLp, pl.ailExitLp], [false, pl.bTotalLp, pl.bExitLp]]) {
      const stay = tot - ex, more = activeLp > 0n ? tot * pl.exitLp / activeLp - ex : 0n;
      if (stay > 0n && more > LP_DUST) exitPlan.also = { sym: ail ? "AiLGNS" : tokB.sym, n: actList.filter((e) => (e.side === "ail") === ail && e.status !== "exit_requested").length, pct: Math.round(Number(more * 1000n / stay)) / 10 };
    }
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
    disputeHoldQueuedCount,
    activeCount,
    ailActiveCount,
    bActiveCount,
    exitReqCount,
    exitPlan
  };
}

function userSummaryOf(entries, payouts, addr, payStatesMap) {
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
    if (py && py.kind === "reward" && low(py.to) === a && py.status === "requested") {
      reqLocked = r6(reqLocked + (Number(py.amt) || 0));
    }
  }
  const prepReinv = sumPreparedReinvestMicroForUser(a, payouts, payStatesMap || {});
  if (prepReinv.ok && prepReinv.totalMicro > 0n) {
    reqLocked = r6(reqLocked + microToNum(prepReinv.totalMicro));
  }
  const unpaid = r6(Math.max(0, earned - paid));
  const claimable = r6(Math.max(0, unpaid - reqLocked));
  return { earnedAil: earned, paidAil: paid, reqLockedAil: reqLocked, claimableAil: claimable, activeCount, queuedCount, refundReqCount };
}

async function loadUserAutoReinvestStrict(kv, addr) {
  const u = low(addr);
  if (!isAddr(u)) {
    return { ok: false, error: "钱包地址格式非法" };
  }
  if (!kv) {
    return { ok: true, enabled: true, explicit: false, ts: 0, updatedAt: 0, sigHash: "" };
  }
  const r = await kvGetJsonStrict(kv, K_USER_AUTO_REINV + u, "自动复投偏好 " + u);
  if (!r.ok) return { ok: false, error: r.error };
  // 仅确认键不存在（r.missing === true）时默认开启；已存在但为 null/非对象/缺字段均按损坏 fail-closed 处理！
  if (r.missing) {
    return { ok: true, enabled: true, explicit: false, ts: 0, updatedAt: 0, sigHash: "" };
  }
  const d = r.data;
  if (
    !d ||
    typeof d !== "object" ||
    Array.isArray(d) ||
    d.v !== 1 ||
    low(d.addr) !== u ||
    typeof d.enabled !== "boolean" ||
    typeof d.ts !== "number" ||
    !Number.isSafeInteger(d.ts) ||
    d.ts <= 0 ||
    typeof d.sigHash !== "string" ||
    !/^[0-9a-f]{64}$/.test(d.sigHash)
  ) {
    return { ok: false, error: "自动复投偏好记录损坏（" + u + "）" };
  }
  const updAt = Number(d.updatedAt || d.at);
  return {
    ok: true,
    enabled: d.enabled,
    explicit: true,
    ts: d.ts,
    updatedAt: Number.isSafeInteger(updAt) && updAt > 0 ? updAt : d.ts,
    sigHash: d.sigHash
  };
}

function buildAutoReinvestCandidates(entries, payouts, payStatesMap, blMap, cfg, conflicts, nowMs) {
  const minMicro = BigInt(LPMATCH.autoReinvestMinMicro || 5000);
  const vaultL = low(cfg && cfg.vault);
  const stMap = (payStatesMap && typeof payStatesMap === "object") ? payStatesMap : {};
  const now = Number(nowMs) || Date.now();
  const conflictUsers = new Set();
  for (const c of (Array.isArray(conflicts) ? conflicts : [])) {
    if (!c) continue;
    if (!c.user) {
      return {
        ok: false,
        code: "LEDGER_CONFLICT",
        error: "🚨 检测到全局分红账本冲突，已暂停默认自动复投，请先人工对账！"
      };
    }
    conflictUsers.add(low(c.user));
  }

  const byUser = new Map();
  const badPrecisionUsers = new Set();
  const prepReinvUsers = new Set();
  for (const e of (Array.isArray(entries) ? entries : [])) {
    if (!e || typeof e !== "object") continue;
    const u = low(e.user);
    if (!isAddr(u)) continue;
    const em = toMicro(e.earnedAil === undefined ? 0 : e.earnedAil);
    const pm = toMicro(e.paidAil === undefined ? 0 : e.paidAil);
    if (em === null || pm === null) {
      badPrecisionUsers.add(u);
      continue;
    }
    if (e.status === "reinvest_pending") {
      prepReinvUsers.add(u);
    }
    let rec = byUser.get(u);
    if (!rec) {
      rec = { earnedM: 0n, paidM: 0n, reqLockedM: 0n, activeReqCnt: 0, blockingPayLock: false };
      byUser.set(u, rec);
    }
    rec.earnedM += em;
    rec.paidM += pm;
  }

  // O(P) 预分组 prepared 复投状态，避免按用户嵌套遍历打款表
  for (const st of Object.values(stMap)) {
    if (st && typeof st === "object" && st.kind === "reinvest" && st.state === "prepared" && isAddr(low(st.to))) {
      prepReinvUsers.add(low(st.to));
    }
  }

  for (const p of (Array.isArray(payouts) ? payouts : [])) {
    if (!p || typeof p !== "object") continue;
    const u = low(p.to);
    if (!isAddr(u)) continue;
    if (p.kind === "reinvest" && p.status === "prepared") {
      prepReinvUsers.add(u);
      continue;
    }
    if (p.kind !== "reward" || p.status !== "requested") continue;
    const lm = toMicro(p.amt);
    if (lm === null || lm <= 0n) {
      badPrecisionUsers.add(u);
      continue;
    }
    let rec = byUser.get(u);
    if (!rec) {
      rec = { earnedM: 0n, paidM: 0n, reqLockedM: 0n, activeReqCnt: 0, blockingPayLock: false };
      byUser.set(u, rec);
    }
    rec.reqLockedM += lm;
    rec.activeReqCnt += 1;
    const pst = stMap[p.id];
    if (pst && isPayLockBlocking(pst, now)) {
      rec.blockingPayLock = true;
    }
  }

  const sortedUsers = Array.from(byUser.keys()).sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));
  const candidates = [];
  let totalCandidateMicro = 0n;
  let belowThresholdUsers = 0;
  let belowThresholdMicro = 0n;
  let skippedBlocked = 0;
  let skippedConflict = 0;
  let skippedInFlight = 0;

  for (const u of sortedUsers) {
    if (vaultL && u === vaultL) continue;
    const rec = byUser.get(u);
    if (!rec) continue;
    const unpaidM = rec.earnedM > rec.paidM ? (rec.earnedM - rec.paidM) : 0n;
    if (unpaidM <= 0n) continue;
    if (badPrecisionUsers.has(u) || conflictUsers.has(u)) {
      skippedConflict++;
      continue;
    }
    if (getRefundBlockInfo(u, blMap || {})) {
      skippedBlocked++;
      continue;
    }
    if (rec.blockingPayLock || prepReinvUsers.has(u)) {
      skippedInFlight++;
      continue;
    }
    const claimableM = unpaidM > rec.reqLockedM ? (unpaidM - rec.reqLockedM) : 0n;
    if (claimableM <= 0n) continue;
    if (claimableM < minMicro) {
      belowThresholdUsers++;
      belowThresholdMicro += claimableM;
      continue;
    }
    if (rec.activeReqCnt >= MAX_USER_ACTIVE_PAY_REQS) {
      skippedInFlight++;
      continue;
    }
    candidates.push({ user: u, claimableM });
    totalCandidateMicro += claimableM;
  }

  return {
    ok: true,
    minMicro,
    minAil: LPMATCH.autoReinvestMinAil,
    candidates,
    candidateUsers: candidates.length,
    candidateAil: microToNum(totalCandidateMicro),
    belowThresholdUsers,
    belowThresholdAil: microToNum(belowThresholdMicro),
    skippedBlocked,
    skippedConflict,
    skippedInFlight
  };
}

const THANKS_ALLOWED_STATUS = new Set(["active", "exit_requested", "exited", "queued"]);
const THANKS_LIVE_STATUS = new Set(["active", "exit_requested", "queued"]);

function buildAilThanksBoard(entries, rfLedger, userAddr) {
  const byUser = new Map();
  let totalWeiAll = 0n;
  let liveWeiAll = 0n;
  const rfByEntry = (rfLedger && rfLedger.byEntry) ? rfLedger.byEntry : null;

  for (const e of (entries || [])) {
    if (!e || typeof e !== "object") continue;
    if (e.side !== "ail") continue;
    if (!THANKS_ALLOWED_STATUS.has(e.status)) continue;
    if (e.disputeHold) continue;
    if (rfByEntry && e.id && Object.prototype.hasOwnProperty.call(rfByEntry, e.id)) continue;
    const u = low(e.user);
    if (!isAddr(u)) continue;
    const w = toBi(e.amtWei);
    if (w <= 0n) continue;

    totalWeiAll += w;
    const isLive = THANKS_LIVE_STATUS.has(e.status);
    if (isLive) liveWeiAll += w;

    let rec = byUser.get(u);
    if (!rec) {
      rec = { a: u, totalWei: 0n, liveWei: 0n, txSet: new Set(), firstAt: 0, lastAt: 0 };
      byUser.set(u, rec);
    }
    rec.totalWei += w;
    if (isLive) rec.liveWei += w;
    const txKey = isTx(e.depositTx) ? low(e.depositTx) : String(e.id || (u + ":" + (e.depositAt || 0)));
    rec.txSet.add(txKey);
    const ts = Number(e.depositAt || e.createdAt || 0) || 0;
    if (ts > 0) {
      if (!rec.firstAt || ts < rec.firstAt) rec.firstAt = ts;
      if (ts > rec.lastAt) rec.lastAt = ts;
    }
  }

  const weiToAil6 = (w) => {
    if (w <= 0n) return 0;
    const micro = w / 1000000000000n;
    return Number(micro) / 1e6;
  };

  const sorted = [...byUser.values()].sort((x, y) => {
    if (y.totalWei !== x.totalWei) return y.totalWei > x.totalWei ? 1 : -1;
    if (y.liveWei !== x.liveWei) return y.liveWei > x.liveWei ? 1 : -1;
    if (y.txSet.size !== x.txSet.size) return y.txSet.size - x.txSet.size;
    if (x.firstAt !== y.firstAt) return (x.firstAt || Number.MAX_SAFE_INTEGER) - (y.firstAt || Number.MAX_SAFE_INTEGER);
    return x.a < y.a ? -1 : (x.a > y.a ? 1 : 0);
  });

  const toRow = (rec, idx) => ({
    rank: idx + 1,
    a: rec.a,
    ail: weiToAil6(rec.totalWei),
    activeAil: weiToAil6(rec.liveWei),
    count: rec.txSet.size,
    lastAt: rec.lastAt
  });

  const top = sorted.slice(0, 20).map(toRow);
  const targetA = low(userAddr);
  let me = null;
  if (isAddr(targetA)) {
    const meIdx = sorted.findIndex((r) => r.a === targetA);
    if (meIdx >= 0) me = toRow(sorted[meIdx], meIdx);
  }

  return {
    totalAil: weiToAil6(totalWeiAll),
    activeAil: weiToAil6(liveWeiAll),
    contributorCount: sorted.length,
    top,
    me
  };
}

export async function onRequestGet({ request, env, waitUntil }) {
  const u = new URL(request.url);
  const a = low(u.searchParams.get("a"));
  const forceFresh = u.searchParams.get("fresh") === "1" || u.searchParams.get("sync") === "1";
  const hasKeyHdr = request.headers.has("x-key");
  const hdrKey = request.headers.get("x-key") || "";
  const runBg = typeof waitUntil === "function" ? (p) => { try { waitUntil(p); } catch (e) {} } : null;
  // 严格仅限无参数且无 x-key 头部的匿名公开 GET 允许命中短期边缘缓存（5s），带 ?a= / ?fresh= / ?_t= 或 x-key 一律直通不走缓存
  const isPublicCacheable = request.method === "GET" && u.search === "" && !hasKeyHdr;
  const pubCacheKey = isPublicCacheable ? new Request(u.origin + PUB_CACHE_PATH, { method: "GET" }) : null;
  if (pubCacheKey && typeof caches !== "undefined" && caches.default) {
    try {
      const hit = await caches.default.match(pubCacheKey);
      if (hit && hit.ok) {
        const hdrs = new Headers(hit.headers);
        hdrs.set("content-type", "application/json");
        hdrs.set("cache-control", PUB_CACHE_CTL);
        hdrs.set("vary", "x-key");
        hdrs.set("x-lpm-cache", "HIT");
        return new Response(hit.body, { status: 200, headers: hdrs });
      }
    } catch (e) {}
  }
  const kv = env.TEAM_KV;
  const cfg = await loadCfg(kv);
  const keyOk = adminKeyMatch(env, hdrKey);
  // Astra W7：敏感管理全表视图严格仅凭已验证管理口令放行（绝不信任未签名 query ?a=<owner>）！
  const isAdmin = Boolean(keyOk);

  const [chain, poolInfoSrv, batches0, entries0, settles0, payouts0, accts, rfLedger, payLedger, blMap, myArRes, xrGet] = await Promise.all([
    readVaultChainCached(kv, cfg.vault, forceFresh, runBg, isPublicCacheable).catch(() => null),
    // 展示用池子年化始终走缓存（禁止未鉴权 ?fresh=1 放大 RPC）并加 2.0s 外层软超时，超时不拖慢主体响应且后台补齐 KV
    withSoftTimeout(readPoolMetricsCached(kv, Boolean(forceFresh && isAdmin), runBg), 2000, runBg),
    kv ? kv.get(K_BATCHES, "json") : [],
    kv ? kv.get(K_ENTRIES, "json") : [],
    kv ? kv.get(K_SETTLES, "json") : [],
    kv ? kv.get(K_PAYOUTS, "json") : [],
    kv ? loadAccts(kv) : { platform: { earned: 0, paid: 0, recouped: 0 } },
    kv ? loadRfLedger(kv) : { byEntry: {}, byTx: {} },
    kv ? loadPayLedger(kv) : { byPayout: {}, recent: [] },
    kv ? loadBlacklistMap(kv) : {},
    kv && isAddr(a) ? loadUserAutoReinvestStrict(kv, a).catch(() => ({ ok: false })) : Promise.resolve({ ok: true, enabled: true, explicit: false, ts: 0, updatedAt: 0 }),
    loadExitReqs(env)
  ]);

  const rawBatches = Array.isArray(batches0) ? batches0 : [];
  let entries = Array.isArray(entries0) ? entries0 : [];
  foldExitReqs(entries, xrGet.map);
  const settles = Array.isArray(settles0) ? settles0 : [];
  let payouts = Array.isArray(payouts0) ? payouts0 : [];

  // GET 路径对业务账表严格只读（仅 readVaultChainCached 缓存链上行情快照）：严禁回写整块 K_ENTRIES / K_PAYOUTS 覆盖并发写入
  try {
    const mg = await mergePendingEntries(kv, rawBatches, entries, chain, cfg, { readOnly: true, rfLedger, payLedger, payouts });
    entries = mg.entries;
  } catch (e) {}
  let reqPayIdsMeta = [];
  let userPayIdxIdsRead = [];
  try {
    const pr = await mergePendingPayoutReqs(kv, payouts, { withMeta: true, userAddrs: isAddr(a) ? [a] : [] });
    payouts = pr.payouts;
    reqPayIdsMeta = pr.reqIds || [];
    userPayIdxIdsRead = pr.userIndexIds || [];
  } catch (e) {}

  // 永久防重账本对账（业务账表只读内存视图，不回写覆写并发写入）
  const recRes = reconcileEntriesWithRefundLedger(entries, rfLedger);
  entries = recRes.entries;
  const rawReinvPendingEntries = entries.filter((e) => e && e.status === "reinvest_pending");
  // 优先读取当前登录用户的精确索引（≤32）与 reinvest_pending 复投单号，避免用户自身状态被 200 条上限截断
  const reqPayIdsForRead = kv
    ? [...new Set([
        ...userPayIdxIdsRead,
        ...rawReinvPendingEntries.map((e) => String(e.reinvestId || "")).filter(Boolean),
        ...payouts.filter((p) => p && p.status === "requested").map((p) => p.id),
        ...reqPayIdsMeta
      ].filter(Boolean))].slice(0, 200)
    : [];
  const payStatesRead = reqPayIdsForRead.length
    ? await loadPayStatesStrict(kv, reqPayIdsForRead).catch(() => ({ ok: false, map: {} }))
    : { ok: true, map: {} };
  const payRecRes = reconcileWithPayLedger(entries, payouts, payLedger, payStatesRead.ok ? payStatesRead.map : null, rfLedger);
  entries = payRecRes.entries;
  payouts = payRecRes.payouts;

  // 注：自动导入链上直转已迁移至显式 POST sync_user / sync_vault_txs，保证 GET 路径 100% 纯只读零写竞态

  const reb = rebalanceQueuedAil(rawBatches, entries, chain, cfg, buildRebalanceOpts(payouts, rfLedger, payStatesRead.ok ? payStatesRead.map : null));
  const viewEntries = reb.entries;
  const prioRank = (b) => (cfg.matchPriority === "apr_first"
    ? (b.poolId === "glgns" ? 0 : 1)
    : (b.poolId === "lgns" ? 0 : 1));
  const rawSorted = rawBatches.filter((b) => b && b.status === "open")
    .sort((a, b) => (prioRank(a) - prioRank(b)) || ((Number(a.createdAt) || 0) - (Number(b.createdAt) || 0)))
    .concat(rawBatches.filter((b) => !b || b.status !== "open"));
  const batches = rawSorted.map((bt) => enrichBatch(bt, viewEntries, chain));
  let qInfo = {};
  try { if (isAddr(a)) qInfo = buildQueueInfo(viewEntries, batches, a); } catch (e) {}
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

  const vaultAil = (chain && chain.vault) ? chain.vault.ailBal : 0;
  const availableMatchAil = r6(Math.max(0, vaultAil - unpaidRewardAil));

  let myEntries = isAddr(a)
    ? viewEntries.filter((e) => low(e.user) === a).map((e) => (e.status === "queued"
      ? { ...e, ...(e.side === "ail" ? { autoPool: true } : {}), ...(qInfo[e.id] ? { queueInfo: qInfo[e.id] } : {}) }
      : e))
    : [];
  if (kv && myEntries.length) {
    const myRfList = myEntries.filter((e) => e.status === "refund_requested").slice(0, 12);
    if (myRfList.length) {
      const nowMsRd = Date.now();
      const [locks, rfStRes] = await Promise.all([
        Promise.all(myRfList.map((e) => kv.get(K_RF_LOCK_EN + e.id).catch(() => null))),
        loadRfStatesStrict(kv, myRfList.map((e) => e.id)).catch(() => ({ ok: false, map: {} }))
      ]);
      const lockedSet = new Set();
      myRfList.forEach((e, idx) => {
        if (locks[idx] || (rfStRes.ok && isRfLockBlocking(rfStRes.map[e.id], nowMsRd))) lockedSet.add(e.id);
      });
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
    poolInfo: poolInfoSrv || null,
    matchSummary: reb.summary,
    // 兼容 #/labs 实时状态读取
    quota: { vaultAilBal: vaultAil, unpaidRewardAil, availableMatchAil },
    batches: isAdmin ? batches.slice(0, 40) : batches.slice(0, 40).map(slimPublicBatch),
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
      platformAcct: { earned: accts.platform.earned, paid: accts.platform.paid, recouped: accts.platform.recouped }
    },
    settles: isAdmin ? settles.slice(0, 30) : settles.slice(0, 20).map(slimPublicSettle),
    thanksBoard: (() => { try { return buildAilThanksBoard(entries, rfLedger, a); } catch (e) { return null; } })(),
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
    myEip7702: null,
    myAutoReinvest: isAddr(a)
      ? (myArRes && myArRes.ok
          ? { ok: true, enabled: myArRes.enabled, explicit: myArRes.explicit, updatedAt: myArRes.updatedAt || 0, minAil: LPMATCH.autoReinvestMinAil }
          : { ok: false, enabled: null, explicit: false, updatedAt: 0, minAil: LPMATCH.autoReinvestMinAil })
      : null,
    mySummary: isAddr(a) ? userSummaryOf(entries, payouts, a, payStatesRead.ok ? payStatesRead.map : null) : null,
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
          ...(e.reinvestId ? { reinvestId: e.reinvestId } : {}),
          ...(e.reinvested ? { reinvested: true } : {}),
          ...(e.autoReinvested ? { autoReinvested: true } : {}),
          ...(e.rolledFrom ? { rolledFrom: e.rolledFrom } : {})
        }
      : e);
    resp.allEntries = liveAll.map(slimQueued).concat(doneAll.slice(0, 60));
    const pendPayoutsAll = payouts.filter((p) => p && p.status === "requested");
    const donePayoutsAll = payouts.filter((p) => p && p.status !== "requested");
    resp.allPayouts = pendPayoutsAll.concat(donePayoutsAll.slice(0, 60));
    resp.blacklist = blInfo.list;
    resp.blacklistMap = blInfo.map;
    const pol7702Get = kv ? await load7702PolicyListStrict(kv).catch(() => ({ ok: false, safe: {}, bad: {} })) : { ok: true, safe: {}, bad: {} };
    resp.policy7702 = buildAdmin7702Policy((pol7702Get && pol7702Get.ok) ? pol7702Get : { safe: {}, bad: {} });
    if (pol7702Get && !pol7702Get.ok) resp.policy7702LoadErr = pol7702Get.error || "KV_LIST_FAIL";
    const [pendPayBc, pendRfBc, exActKeysAdmin] = kv
      ? await Promise.all([
          loadPendingPayBroadcasts(kv).catch(() => []),
          loadPendingRfBroadcasts(kv).catch(() => []),
          listKvKeysPaged(kv, K_EXIT_ACTIVE_OP, 20).catch(() => ({ ok: false, keys: [] }))
        ])
      : [[], [], { ok: true, keys: [] }];
    resp.pendingPayBroadcasts = pendPayBc;
    resp.pendingRfBroadcasts = pendRfBc;
    let activeExitOps = [];
    if (kv && exActKeysAdmin && exActKeysAdmin.ok && exActKeysAdmin.keys.length) {
      const vals = await Promise.all(exActKeysAdmin.keys.slice(0, 20).map((k) => kv.get(k.name, "json").catch(() => null)));
      activeExitOps = vals.filter((x) => x && typeof x === "object" && x.status && x.status !== "committed");
    }
    resp.activeExitOps = activeExitOps;
    const prepReinvMap = new Map();
    for (const s of Object.values((payStatesRead.ok && payStatesRead.map) || {})) {
      if (s && s.kind === "reinvest" && s.state === "prepared" && s.payoutId) {
        prepReinvMap.set(String(s.payoutId), {
          payoutId: s.payoutId,
          entryId: s.entryId,
          to: s.to,
          user: low(s.to || ""),
          amt: s.paidAmt,
          at: s.at,
          subState: "prepared"
        });
      }
    }
    for (const e of rawReinvPendingEntries) {
      const pid = String(e.reinvestId || "").trim();
      if (!pid || prepReinvMap.has(pid)) continue;
      const stRec = (payStatesRead.ok && payStatesRead.map) ? payStatesRead.map[pid] : null;
      const subSt = !payStatesRead.ok
        ? "read_error"
        : ((stRec && typeof stRec === "object" && stRec.state) ? String(stRec.state) : "missing_state");
      prepReinvMap.set(pid, {
        payoutId: pid,
        entryId: e.id,
        to: e.user,
        user: low(e.user || ""),
        amt: (stRec && stRec.paidAmt !== undefined) ? stRec.paidAmt : e.amtNum,
        at: (stRec && stRec.at) || e.depositAt || 0,
        subState: subSt
      });
    }
    // 也暴露仅有孤立 K_PAY_REQ（kind=reinvest, status=prepared）但缺少 K_PAY_STATE 的残留单，便于后台一键清理
    for (const p of payouts) {
      if (!p || p.kind !== "reinvest" || p.status !== "prepared" || !p.id || prepReinvMap.has(String(p.id))) continue;
      const pid = String(p.id);
      const stRec = (payStatesRead.ok && payStatesRead.map) ? payStatesRead.map[pid] : null;
      const subSt = !payStatesRead.ok
        ? "read_error"
        : ((stRec && typeof stRec === "object" && stRec.state) ? String(stRec.state) : "missing_state");
      if (subSt === "rejected_overdraft" || subSt === "cancelled") continue;
      prepReinvMap.set(pid, {
        payoutId: pid,
        entryId: p.entryId || "",
        to: p.to || "",
        user: low(p.to || ""),
        amt: p.amt || 0,
        at: p.reqAt || 0,
        subState: subSt
      });
    }
    resp.preparedReinvests = Array.from(prepReinvMap.values());
    const activeResyncRec = kv ? await kv.get(K_RESYNC_ACTIVE, "json").catch(() => null) : null;
    const rcList = settles
      .filter((s) => s && s.poolId === "all" && !s.resynced && Number(s.v || 0) < 5 && isTx(s.unlockTx))
      .map((s) => ({ id: s.id, unlockTx: low(s.unlockTx), grossAil: s.grossAil, netAil: s.netAil, at: s.at, entryCount: s.entryCount }));
    if (activeResyncRec && isTx(activeResyncRec.unlockTx) && !rcList.some((x) => x.unlockTx === low(activeResyncRec.unlockTx))) {
      rcList.unshift({ id: activeResyncRec.roundId || "RESYNC", unlockTx: low(activeResyncRec.unlockTx), grossAil: activeResyncRec.grossAil || 0, netAil: activeResyncRec.netAil || 0, at: activeResyncRec.at || 0, resuming: true });
    }
    resp.resyncCandidates = rcList;
    // 计算专户可安全卖回 DAI 额度（严苛扣减客户排队本金、待领分红与在途退出单，并排除发车冻结中的专户排队份额，绝不超余额或误卖客户币）
    const vaultAilBalWeiAdmin = (chain && chain.vault && !chain.vault.rpcFailed) ? toBi(chain.vault.ailBalWei) : 0n;
    const freeNowResAdmin = computeVaultFreeTokenWeiStrict(entries, payouts, LPMATCH.tokens.ailgns.addr, vaultAilBalWeiAdmin, 0n, cfg.vault, { balanceUnavailable: !chain || !chain.vault || chain.vault.rpcFailed });
    let vaultAutoQueuedWei = 0n;
    const vaultAutoQueuedIds = [];
    for (const e of entries) {
      if (e && e.status === "queued" && e.side === "ail" && e.depositTx === "vault-balance") {
        const btAuto = batches.find((x) => x && x.id === e.batchId);
        if (btAuto && isBatchLaunchPlanActive(btAuto)) continue;
        vaultAutoQueuedWei += toBi(e.amtWei);
        vaultAutoQueuedIds.push(e.id);
      }
    }
    const freeNowWeiAdmin = freeNowResAdmin.ok ? freeNowResAdmin.freeWei : 0n;
    const rawAfterUnfillWei = freeNowResAdmin.ok ? (freeNowWeiAdmin + vaultAutoQueuedWei) : 0n;
    const safeSellAfterUnfillWei = rawAfterUnfillWei > vaultAilBalWeiAdmin ? vaultAilBalWeiAdmin : rawAfterUnfillWei;
    const custReservedAilWei = vaultAilBalWeiAdmin > safeSellAfterUnfillWei ? (vaultAilBalWeiAdmin - safeSellAfterUnfillWei) : 0n;
    resp.vaultCashflow = {
      ok: freeNowResAdmin.ok,
      vaultAil: toDec(vaultAilBalWeiAdmin, 18),
      customerReservedAil: toDec(custReservedAilWei, 18),
      vaultAutoQueuedAil: toDec(vaultAutoQueuedWei, 18),
      vaultAutoQueuedIds,
      safeSellNowAil: toDec(freeNowWeiAdmin, 18),
      safeSellAfterUnfillAil: toDec(safeSellAfterUnfillWei, 18),
      autoMatchVault: !!cfg.autoMatchVault
    };
    const claimLedRead = kv ? await kv.get(K_CLAIM_LEDGER, "json").catch(() => null) : null;
    resp.claimLedgerSummary = claimLedRead && typeof claimLedRead === "object"
      ? {
          claimCount: Array.isArray(claimLedRead.claims) ? claimLedRead.claims.length : 0,
          activateCount: Array.isArray(claimLedRead.activates) ? claimLedRead.activates.length : 0,
          lastClaimAtByPool: claimLedRead.lastClaimAtByPool || {},
          updatedAt: claimLedRead.updatedAt || 0
        }
      : { claimCount: 0, activateCount: 0, lastClaimAtByPool: {}, updatedAt: 0 };
    const nowAdmAr = Date.now();
    const hasOpenBatchAr = rawBatches.some((bt) => {
      if (!bt || bt.status !== "open" || isBatchLaunchPlanActive(bt, nowAdmAr)) return false;
      const cAt = Number(bt.closeAt) || ((Number(bt.createdAt) || nowAdmAr) + (Number(bt.countdownDays) || LPMATCH.defaultCountdownDays) * 86400e3);
      return !(cAt > 0 && nowAdmAr >= cAt);
    });
    const arCandSum = !payStatesRead.ok
      ? { ok: false, error: "待发权威状态读取超时，自动复投候选摘要暂不可用，请刷新重试" }
      : buildAutoReinvestCandidates(entries, payouts, payStatesRead.map, blMap, cfg, payRecRes.conflicts || [], nowAdmAr);
    resp.autoReinvestSummary = arCandSum.ok
      ? {
          ok: true,
          minAil: arCandSum.minAil,
          candidateUsers: arCandSum.candidateUsers,
          candidateAil: arCandSum.candidateAil,
          belowThresholdUsers: arCandSum.belowThresholdUsers,
          belowThresholdAil: arCandSum.belowThresholdAil,
          skippedBlocked: arCandSum.skippedBlocked,
          skippedConflict: arCandSum.skippedConflict,
          skippedInFlight: arCandSum.skippedInFlight,
          hasOpenBatch: hasOpenBatchAr
        }
      : { ok: false, minAil: LPMATCH.autoReinvestMinAil, candidateUsers: 0, candidateAil: 0, belowThresholdUsers: 0, belowThresholdAil: 0, hasOpenBatch: hasOpenBatchAr, error: arCandSum.error };
    resp.batchTransferBytecode = BATCH_TRANSFER.bytecode;
    const capsNow = batchCapsOf(cfg);
    resp.batchTransferMaxChunk = capsNow.refund;
    resp.batchPayoutMaxChunk = capsNow.payout;
    resp.batchTransferV2Bytecode = BATCH_TRANSFER_V2.bytecode;
    resp.batchTransferV2MaxChunk = BATCH_TRANSFER_V2.maxChunk;
    resp.batchTransferV2MaxPayoutChunk = BATCH_TRANSFER_V2.maxPayoutChunk;
  }
  if (
    isPublicCacheable &&
    !isAdmin &&
    !hasKeyHdr &&
    !isAddr(a) &&
    resp.ok === true &&
    !resp.noKv &&
    resp.isAdmin === false &&
    resp.chain &&
    !(resp.chain.vault && resp.chain.vault.rpcFailed) &&
    Array.isArray(resp.myEntries) && resp.myEntries.length === 0 &&
    Array.isArray(resp.myPayouts) && resp.myPayouts.length === 0 &&
    resp.mySummary == null &&
    resp.myBlocked == null &&
    resp.myAutoReinvest == null &&
    !resp.allEntries &&
    !resp.allPayouts
  ) {
    const bodyStr = JSON.stringify(resp);
    const pubResp = new Response(bodyStr, {
      status: 200,
      headers: {
        "content-type": "application/json",
        "cache-control": PUB_CACHE_CTL,
        "vary": "x-key",
        "x-lpm-cache": "MISS"
      }
    });
    if (pubCacheKey && typeof caches !== "undefined" && caches.default) {
      const storeResp = new Response(bodyStr, {
        status: 200,
        headers: {
          "content-type": "application/json",
          "cache-control": "public, max-age=5, s-maxage=5",
          "vary": "x-key"
        }
      });
      const putP = caches.default.put(pubCacheKey, storeResp).catch(() => {});
      if (runBg) runBg(putP);
      else await putP;
    }
    return pubResp;
  }
  return J(resp);
}

function applyAutoVaultMatchToBatch(bt, batches, entries, cfg, chain, payouts, extraReservedWei) {
  const vaultAil = (chain && chain.vault) ? chain.vault.ailBal : 0;
  if (!(vaultAil > 0.0001) || !bt || bt.status !== "open" || isBatchLaunchPlanActive(bt)) return 0;
  const vaultBalWei = BigInt(Math.floor(Math.max(0, Number(vaultAil) || 0) * 1e6 + 1e-9)) * (10n ** 12n);
  const freeAilWei = computeVaultFreeAilWei(entries, payouts || [], vaultBalWei, extraReservedWei || 0n, cfg && cfg.vault);
  const freeAil = r6(toDec(freeAilWei, 18));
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
      id: randId("EN"),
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
  const rsLkJn = await checkResyncLockBusy(kv);
  if (!rsLkJn.ok) return J({ ok: false, error: rsLkJn.error }, 503);
  if (rsLkJn.busy) return J({ ok: false, code: "RESYNC_IN_PROGRESS", error: rsLkJn.error }, 409);
  if (!isAddr(cfg.vault)) return J({ ok: false, error: "撮合专户钱包尚未绑定，请等待站长启用" }, 503);
  if (cfg.paused) return J({ ok: false, error: "当前暂停新单接入，已有期次收益与撤出不受影响" }, 400);

  const a = low(b.a), batchId = String(b.batchId || "").trim(), side = b.side === "ail" ? "ail" : b.side === "tokB" ? "tokB" : "", tx = low(b.tx);
  if (!isAddr(a) || !batchId || !side || !isTx(tx)) return J({ ok: false, error: "缺少期次、币种方向或交易哈希" }, 400);
  // Astra R7 B5：统一排除专户自身、Pair、Gauge、Turbine、LFEO 等协议内部资金流，严禁把拆池回款或解锁收益登记为客户本金！
  if (excludedSenders(cfg).has(a)) {
    return J({ ok: false, code: "PROTOCOL_SENDER_BLOCKED", error: "🚨 安全拦截：该地址为官方协议合约或专户内部地址，严禁作为客户入单登记！" }, 400);
  }

  const [dupR, rfDoneTxR, rfLedJ, payLedJ, pyResJ, rtxC, utxC, etxC, stxC, addtxC] = await Promise.all([
    kvGetTextStrict(kv, "lpmatch:tx:" + tx, "永久入账防重键"),
    kvGetJsonStrict(kv, K_RF_DONE_TX + tx, "入场交易退款防重键"),
    loadRfLedgerStrict(kv),
    loadPayLedgerStrict(kv),
    kvGetArrayStrict(kv, K_PAYOUTS, "打款表"),
    kvGetTextStrict(kv, "lpmatch:rtx:" + tx, "拆池防重键"),
    kvGetTextStrict(kv, "lpmatch:utx:" + tx, "解锁防重键"),
    kvGetTextStrict(kv, "lpmatch:etx:" + tx, "撤押防重键"),
    kvGetTextStrict(kv, "lpmatch:stx:" + tx, "质押防重键"),
    kvGetTextStrict(kv, "lpmatch:addtx:" + tx, "加池防重键")
  ]);
  if (!dupR.ok || !rfDoneTxR.ok || !rfLedJ.ok || !payLedJ.ok || !pyResJ.ok || !rtxC.ok || !utxC.ok || !etxC.ok || !stxC.ok || !addtxC.ok) {
    return J({ ok: false, error: dupR.error || rfDoneTxR.error || rfLedJ.error || payLedJ.error || pyResJ.error || rtxC.error || utxC.error || etxC.error || stxC.error || addtxC.error }, 503);
  }
  if ((!rtxC.missing && rtxC.data) || (!utxC.missing && utxC.data) || (!etxC.missing && etxC.data) || (!stxC.missing && stxC.data) || (!addtxC.missing && addtxC.data)) {
    return J({ ok: false, code: "INTERNAL_TX_REPLAY", error: "🚨 安全拦截：该交易哈希为官方发车/拆池/涡轮解锁内部协议交易，严禁重复登记为客户本金！" }, 409);
  }
  const obJ = await loadPendingVaultObligationsStrict(kv, pyResJ.data, { allowDegradedRebalance: true });
  if (!obJ.ok) return J({ ok: false, error: obJ.error }, obJ.status || 503);
  const rfLedgerJ = rfLedJ;
  const payoutsJ = obJ.payouts;
  const alreadyRefundedHist = Boolean(
    (!rfDoneTxR.missing && rfDoneTxR.data) ||
    (rfLedgerJ.byTx && rfLedgerJ.byTx[tx]) ||
    Object.values(rfLedgerJ.byEntry || {}).some((r) => r && low(r.depositTx) === tx)
  );
  if (!dupR.missing && dupR.data) {
    const prevRec = parsePermanentTxRec(dupR.data);
    const [eList, btRecR] = await Promise.all([
      kvGetArrayStrict(kv, K_ENTRIES, "份额表"),
      kvGetArrayStrict(kv, K_BATCHES, "期次表")
    ]);
    if (!eList.ok || !btRecR.ok) return J({ ok: false, error: eList.error || btRecR.error }, 503);
    const prevEid = String((prevRec && (prevRec.entryId || (prevRec.entry && prevRec.entry.id))) || "");
    // 先直接查持久化主表，绝不先走无链上扫描的 merge 短路 V2 与专户转出核验！
    const enInMain = hasEntryOrSiblingInList(eList.data, tx, prevEid);
    if (enInMain) {
      if (prevRec && prevRec.state === "prepared" && low(enInMain.depositTx) === tx && (!prevEid || String(enInMain.id || "") === prevEid)) {
        try {
          await kv.put("lpmatch:tx:" + tx, formatPermanentTxRec(enInMain, "committed"));
        } catch (e) {
          return J({ ok: false, partialSync: true, entry: enInMain, error: "⚠️ 份额已在表内，但入账终态封口超时，请 3 秒后重试完成封口！" }, 503);
        }
      }
      return J({ ok: true, again: true, entry: enInMain });
    }
    // Astra R8 B2 + Fable R8 B1 + 开放期并发孤单安全自愈：主表缺失时一律强制完整黑名单 + V2 + 链上专户零未登记退币核验！
    const isPrepDup = Boolean(prevRec && Number(prevRec.v) >= 3 && prevRec.state === "prepared");
    const isCommDup = Boolean(prevRec && Number(prevRec.v) >= 3 && prevRec.state === "committed");
    if ((isPrepDup || isCommDup) && prevRec.entry && typeof prevRec.entry === "object" && low(prevRec.entry.depositTx) === tx && prevEid) {
      if (low(prevRec.entry.user) !== a) {
        return J({ ok: false, code: "USER_MISMATCH", error: "🚨 该笔链上转账归属钱包与当前连接钱包不一致！" }, 403);
      }
      const blDupR = await loadBlacklistMapStrict(kv);
      if (!blDupR.ok) return J({ ok: false, error: blDupR.error }, 503);
      const blHitDup = getRefundBlockInfo(a, blDupR.map);
      if (blHitDup) {
        return J({ ok: false, code: "BLACKLISTED_ADDR", error: blockedUserError(blHitDup) }, 403);
      }
      const fullPayoutsJ = Array.from(new Map([...(pyResJ.data || []), ...(payoutsJ || [])].filter((x) => x && x.id).map((x) => [x.id, x])).values());
      const consChkJ = await checkPermanentEntryConsumedStrict(kv, tx, prevEid, {
        rfDoneTxRes: rfDoneTxR,
        rfLedger: rfLedgerJ,
        payLedger: payLedJ,
        payouts: fullPayoutsJ,
        txRec: prevRec,
        checkV2: true,
        cfg
      });
      if (!consChkJ.ok) return J({ ok: false, error: consChkJ.error }, 503);
      if (consChkJ.locked) {
        return J({ ok: false, code: "REFUND_LOCK_ACTIVE", error: "⚠️ 该份额正在核验退款打款中，请 3 分钟后再刷新核对！" }, 409);
      }
      if (consChkJ.blockedByPartialOrActive) {
        return J({ ok: false, code: "PARTIAL_OR_ACTIVE_PAYOUT_EXISTS", entryId: prevEid, error: "🚨 该份额存在已发放收益或部分本金释放记录（" + consChkJ.reason + "），禁止按原入账金额全额重建排队份额，请联系站长人工核对剩余本金！" }, 409);
      }
      if (consChkJ.consumed) {
        if (isPrepDup) {
          await kv.put("lpmatch:tx:" + tx, formatPermanentTxRec(prevRec.entry, "archived")).catch(() => {});
        }
        return J({
          ok: false,
          code: "TX_ALREADY_CONSUMED",
          entryId: prevEid,
          error: "🚨 该笔链上转账已永久入账消费并归档（原份额 " + (prevEid || "历史单") + "），严禁重复入账！"
        }, 409);
      }
      const nowDup = Date.now();
      const origBtDup = btRecR.data.find((x) => x && x.id === prevRec.entry.batchId);
      // 无论 prepared 还是 committed，仅当原期次仍 open 且未锁定发车计划时允许自助自愈，彻底禁止自动跨期重映射！
      const targetBtRec = (origBtDup && origBtDup.status === "open" && !isBatchLaunchPlanActive(origBtDup, nowDup)) ? origBtDup : null;
      if (!targetBtRec) {
        let alertedBoss = false;
        try {
          await alertOwner(
            env, kv, "lpmatch:join_orphan_closed:" + tx.slice(0, 14), 1800,
            "🚨 检测到原期次已关闭/锁定的未消费孤单（" + (isPrepDup ? "prepared" : "committed") + "）：客户 " + a.slice(0, 10) + "… " + prevRec.entry.amtNum + " " + prevRec.entry.tokenSym + "（tx " + tx + "），请人工核查并通过 recover_orphan_tx 补录或退回！",
            "#/lpmatch/admin", false
          );
          alertedBoss = true;
        } catch (e) {}
        return J({
          ok: false,
          code: "ORPHAN_BATCH_CLOSED_MANUAL_RECONCILE",
          entryId: prevEid,
          alertedBoss,
          error: "🚨 原拼车期次已发车或锁定，需站长人工核查补录或原路退回（原份额 " + prevEid + "），请勿重复转币！"
        }, 409);
      }
      const onChainDup = await verifyOrphanEntryOnChainStrict(kv, cfg, prevRec.entry, eList.data, fullPayoutsJ, rfLedgerJ);
      if (!onChainDup.ok) {
        return J({ ok: false, code: onChainDup.code, error: onChainDup.error }, onChainDup.status || 409);
      }
      // 慢速扫链完成后重读最新主表与期次表，防止扫链窗口期覆盖并发状态变更或发车！
      const [freshEnDupR, freshBtDupR] = await Promise.all([
        kvGetArrayStrict(kv, K_ENTRIES, "重读最新份额表"),
        kvGetArrayStrict(kv, K_BATCHES, "重读最新期次表")
      ]);
      if (!freshEnDupR.ok || !freshBtDupR.ok) {
        return J({ ok: false, partialSync: true, error: freshEnDupR.error || freshBtDupR.error }, 503);
      }
      const freshAlreadyDup = hasEntryOrSiblingInList(freshEnDupR.data, tx, prevEid);
      if (freshAlreadyDup) {
        if (isPrepDup && low(freshAlreadyDup.depositTx) === tx && String(freshAlreadyDup.id || "") === prevEid) {
          await kv.put("lpmatch:tx:" + tx, formatPermanentTxRec(freshAlreadyDup, "committed")).catch(() => {});
        }
        return J({ ok: true, again: true, entry: freshAlreadyDup });
      }
      const freshOrigBtDup = freshBtDupR.data.find((x) => x && x.id === targetBtRec.id);
      if (!freshOrigBtDup || freshOrigBtDup.status !== "open" || isBatchLaunchPlanActive(freshOrigBtDup, Date.now())) {
        return J({ ok: false, code: "ORPHAN_BATCH_CLOSED_MANUAL_RECONCILE", entryId: prevEid, error: "🚨 核验期间原期次已进入发车锁定，请联系站长人工核查补录！" }, 409);
      }
      const recEntry = {
        ...prevRec.entry,
        batchId: freshOrigBtDup.id,
        poolId: freshOrigBtDup.poolId,
        status: "queued",
        depositAt: onChainDup.depositAt || prevRec.entry.depositAt,
        ...(isCommDup ? { recoveredAt: Date.now() } : {})
      };
      const stgRec = await stagePendingEntries(kv, [recEntry]);
      if (!stgRec.ok) {
        return J({ ok: false, partialSync: true, error: "⚠️ " + stgRec.error }, 503);
      }
      const chainRec = isAddr(cfg.vault) ? await readVaultChain(cfg.vault).catch(() => null) : null;
      const recList = freshEnDupR.data.slice();
      recList.unshift(recEntry);
      const rebRec = rebalanceQueuedAil(freshBtDupR.data, recList, chainRec, cfg, buildRebalanceOpts(payoutsJ, rfLedgerJ, obJ.prepStatesMap, 0n, { balanceUnavailable: obJ.balanceUnavailable }));
      const nextRec = trimEntries(rebRec.entries, obJ.pendingExitEntryIds);
      if (!hasEntryOrSiblingInList(nextRec, tx, recEntry.id)) {
        return J({ ok: false, code: "RECOVER_TRIM_GUARD", error: "⚠️ 恢复份额校验异常，已中止封口，请联系站长核查！" }, 500);
      }
      try {
        await kv.put(K_ENTRIES, JSON.stringify(nextRec));
      } catch (e) {
        return J({ ok: false, partialSync: true, error: "⚠️ 入账补齐份额表写入超时，请 3 秒后重试（不会重复计入）！" }, 503);
      }
      try {
        await kv.put("lpmatch:tx:" + tx, formatPermanentTxRec(recEntry, "committed"));
      } catch (e) {
        return J({ ok: false, partialSync: true, entry: recEntry, error: "⚠️ 份额已补齐但入账终态封口超时，请 3 秒后重试完成封口！" }, 503);
      }
      return J({ ok: true, recovered: true, again: true, entry: recEntry });
    }
    // Astra B1 + R8 B2：永久入账键已 archived 或旧版不可验真快照，绝不允许穿透复活重建份额！
    return J({
      ok: false,
      code: "TX_ALREADY_CONSUMED",
      entryId: prevEid,
      error: "🚨 该笔链上转账已永久入账消费并归档（原份额 " + (prevEid || "历史单") + "），严禁重复入账！"
    }, 409);
  }
  if (alreadyRefundedHist) {
    return J({ ok: false, code: "TX_ALREADY_CONSUMED", error: "🚨 该笔链上转账已有永久退款记录，严禁重复入账！" }, 409);
  }

  const btResJ = await kvGetArrayStrict(kv, K_BATCHES, "期次表");
  if (!btResJ.ok) return J({ ok: false, error: btResJ.error }, 503);
  const batches = btResJ.data;
  const bt = batches.find((x) => x.id === batchId);
  if (!bt) return J({ ok: false, error: "找不到这个拼车期次" }, 404);
  if (bt.status !== "open") return J({ ok: false, error: "本期已发车或已关闭，请选择正在拼车中的期次" }, 400);
  if (isBatchLaunchPlanActive(bt)) {
    return J({ ok: false, code: "BATCH_LAUNCH_LOCKED", error: "🚀 本期已生成发车冻结计划，暂停新单入场，请稍候新期次或联系站长！" }, 409);
  }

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
  // Astra R7 W7：严禁区块时间缺失时回退 Date.now()，直接 502 暂停入账！
  const depositAt = (blk && blk.timestamp) ? parseInt(blk.timestamp, 16) * 1000 : 0;
  if (!(depositAt > 0)) {
    return J({ ok: false, code: "BLOCK_TIME_MISSING", error: "读链获取入账区块时间失败，为防误用历史旧转账已暂停入账，请 3 秒后重试！" }, 502);
  }

  const amtWei = sumTransfer(rc, tok.addr, a, cfg.vault);
  if (amtWei <= 0n) {
    return J({ ok: false, error: "未查到你的钱包向专户转入 " + tok.sym + " 的链上记录" }, 400);
  }

  const chain = await readVaultChain(cfg.vault);
  const amtNum = toDec(amtWei, tok.dec);
  const px = side === "ail" ? chain.ailPx : (bt.poolId === "lgns" ? chain.lgnsPx : chain.glgnsPx);
  const sideDai = px > 0 ? amtNum * px : 0;

  const enResJ = await kvGetArrayStrict(kv, K_ENTRIES, "份额表");
  if (!enResJ.ok) return J({ ok: false, error: enResJ.error }, 503);
  let entries = enResJ.data;
  const mg = await mergePendingEntries(kv, batches, entries, chain, cfg);
  if (!mg || !mg.ok) {
    return J({ ok: false, error: (mg && mg.error) || "合并待入账份额暂时繁忙，请 3 秒后重试" }, 503);
  }
  entries = mg.entries;
  // Astra R7 B3 反向兜底：若合并旧临时键后已存在同一 depositTx 的份额，直接固化永久键并返回，绝不重复建单！
  const existingAfterMerge = hasEntryOrSiblingInList(entries, tx, "");
  if (existingAfterMerge) {
    try {
      await kv.put("lpmatch:tx:" + tx, formatPermanentTxRec(existingAfterMerge, "committed"));
    } catch (e) {
      return J({ ok: false, partialSync: true, entry: existingAfterMerge, error: "⚠️ 份额已在表内，但入账终态封口超时，请 3 秒后重试完成封口！" }, 503);
    }
    return J({ ok: true, again: true, entry: existingAfterMerge });
  }
  const curEnriched = enrichBatch(bt, entries, chain);
  const btCreatedAtJ = Number(bt.createdAt) || 0;
  if (btCreatedAtJ > 0 && depositAt > 0 && depositAt < btCreatedAtJ - 300e3) {
    try {
      await alertOwner(env, kv, "lpmatch:join_old:" + tx.slice(0, 14), 1800, "⚠️ 拦截到早于期次开放时间的旧转入（" + bt.title + "）：客户 " + a.slice(0, 8) + "… 转入 " + amtNum + " " + tok.sym + "（tx " + tx + "），未入账请核查！", "#/lpmatch/admin", false);
    } catch (e) {}
    return J({ ok: false, code: "TX_BEFORE_BATCH", error: "🚨 该笔链上转账时间早于本期拼车开放时间，严禁将历史旧转账登记到新期次！" }, 400);
  }
  const closeAt = curEnriched.closeAt || 0;
  if (closeAt > 0 && depositAt > closeAt + 300e3) {
    try {
      await alertOwner(
        env, kv, "lpmatch:join_late:" + tx.slice(0, 14), 1800,
        "⚠️ 拦截到倒计时截止后转入（" + bt.title + "）：客户 " + a.slice(0, 8) + "… 转入 " + amtNum + " " + tok.sym + "（tx " + tx + "），本期倒计时已截止未入账，请核实后原路退回！",
        "#/lpmatch/admin", false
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
        env, kv, "lpmatch:join_full:" + tx.slice(0, 14), 1800,
        "⚠️ 拦截到满额后误转入（" + bt.title + "）：客户 " + a.slice(0, 8) + "… 转入 " + amtNum + " " + tok.sym + "（tx " + tx + "），该端已满额未入账，请核实后原路退回！",
        "#/lpmatch/admin", false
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
        env, kv, "lpmatch:join_over:" + tx.slice(0, 14), 1800,
        "⚠️ 拦截到超额转入（" + bt.title + "）：客户 " + a.slice(0, 8) + "… 转入 " + amtNum + " " + tok.sym + "，超出剩余额度 " + curRemTok + " " + tok.sym + "（tx " + tx + "），未入账请核实处理！",
        "#/lpmatch/admin", false
      );
    } catch (e) {}
    return J({ ok: false, error: "转入数量（" + amtNum + " " + tok.sym + "）超出本期剩余额度（最多约 " + curRemTok + " " + tok.sym + "），已拦截未入账并通知站长核实退回" }, 400);
  }

  const effectiveMinDai = (!curEnriched.unlimited && curRemDai > 0) ? Math.min(LPMATCH.minEntryDai, curRemDai) : LPMATCH.minEntryDai;
  if (sideDai > 0 && sideDai < effectiveMinDai * 0.85) {
    return J({ ok: false, error: "单笔拼车金额太小（最低约 " + effectiveMinDai + " DAI 等值），请联系站长原路退回" }, 400);
  }
  const entry = {
    id: randId("EN"),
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
  // Astra R7 B3 + R8 B2 + 并发防丢加固：1) 写 prepared；2) 写独立单笔 pend 键扛 KV 并发覆写；3) 写 K_ENTRIES；4) 晋升 committed
  await kv.put("lpmatch:tx:" + tx, formatPermanentTxRec(entry, "prepared"));
  const stgJoin = await stagePendingEntries(kv, [entry]);
  if (!stgJoin.ok) {
    return J({ ok: false, partialSync: true, error: "⚠️ 入账记录已暂存（不会丢单），" + stgJoin.error }, 503);
  }
  entries.unshift(entry);
  const reb = rebalanceQueuedAil(batches, entries, chain, cfg, buildRebalanceOpts(payoutsJ, rfLedgerJ, obJ.prepStatesMap, 0n, { balanceUnavailable: obJ.balanceUnavailable }));
  const nextEntries = trimEntries(reb.entries, obJ.pendingExitEntryIds);
  if (!hasEntryOrSiblingInList(nextEntries, tx, entry.id)) {
    return J({ ok: false, partialSync: true, error: "⚠️ 入账记录已暂存，主表容量保护触发，请联系站长核实！" }, 503);
  }
  const autoMatchedAil = reb.summary ? (reb.summary.autoAddedVaultAil || 0) : 0;

  try {
    await kv.put(K_ENTRIES, JSON.stringify(nextEntries));
  } catch (e) {
    return J({ ok: false, partialSync: true, error: "⚠️ 入账记录已暂存（不会丢单），份额表写入超时，请 3 秒后重试完成入账！" }, 503);
  }
  try {
    await kv.put("lpmatch:tx:" + tx, formatPermanentTxRec(entry, "committed"));
  } catch (e) {
    return J({ ok: false, partialSync: true, entry, error: "⚠️ 份额已写入但入账终态封口超时，请 3 秒后重试完成封口！" }, 503);
  }

  const enriched = enrichBatch(bt, nextEntries, chain);
  const allocTxt = (reb.summary && reb.summary.allocations && reb.summary.allocations.length)
    ? reb.summary.allocations.map((al) => (al.poolId === "lgns" ? "LGNS" : "gLGNS") + " 已配平 " + al.matchedAil).join(" / ") + " AiLGNS"
    : ("当前可配平 " + enriched.matchableAilEq + " AiLGNS");
  try {
    const blHit = getRefundBlockInfo(a, await loadBlacklistMap(kv));
    await alertOwner(
      env, kv, "lpmatch:join:" + entry.id, 1800,
      (blHit ? "🚨【注意：防盗黑名单地址入单】" : "") +
      "🤝 撮合 LP 拼车入单（" + bt.title + "）：客户 " + a.slice(0, 8) + "… 转入 " + entry.amtNum + " " + tok.sym + "（≈$" + Math.round(sideDai) + "）" +
      (autoMatchedAil > 0 ? (" · ⚡ 已自动配入专户 " + autoMatchedAil + " AiLGNS") : "") +
      " · ⚡ 跨池撮合：" + allocTxt +
      (blHit ? (" · 已自动保持防盗冻结拦截状态（" + blHit.reason + "）") : ""),
      "#/lpmatch/admin", !blHit
    );
  } catch (e) {}

  return J({ ok: true, entry, batch: enriched, autoMatchedAil, matchSummary: reb.summary });
}

// 2. 零 Gas 签名申请领取已结清 AiLGNS 收益（纯整数微单位守恒 + 单用户短锁 + 权威键 fail-closed）
async function handleRequestClaim(env, kv, b) {
  const a = low(b.a), ts = Number(b.ts) || 0, sig = String(b.sig || "");
  const amtMicro = toMicro(b.amt);
  if (!isAddr(a) || amtMicro === null || amtMicro <= 0n || !sig) {
    return J({ ok: false, error: "缺少钱包地址、合法数量（最多 6 位小数）或签名" }, 400);
  }
  const amtWei = amtMicro * (10n ** 12n);
  const amt = microToNum(amtMicro);
  if (!(Math.abs(Date.now() - ts) < 900e3)) return J({ ok: false, error: "签名已过期，请重新点击" }, 400);

  let who = "";
  try { who = low(recoverAddress(claimText(a, String(b.amt || ""), ts), sig)); } catch (e) { who = ""; }
  if (who !== a) return J({ ok: false, error: "钱包签名校验失败" }, 400);

  // 确定性业务 ID + 签名一次性幂等消费键：同一授权签名恒对应同一 pyId，未写完可安全续跑补偿
  const sigHash = await sha256Hex("claim:" + a + ":" + String(b.amt || "") + ":" + ts + ":" + low(sig));
  const detPyId = "PY-RW-" + sigHash.slice(0, 12).toUpperCase();
  const sigKey = K_SIG_USED + sigHash;
  const [sigPrev, reqPrev, stPrevClaim] = await Promise.all([
    kvGetJsonStrict(kv, sigKey, "领取签名幂等键"),
    kvGetJsonStrict(kv, K_PAY_REQ + detPyId, "确定性领取请求键"),
    kvGetJsonStrict(kv, K_PAY_STATE + detPyId, "确定性领取状态键")
  ]);
  if (!sigPrev.ok || !reqPrev.ok || !stPrevClaim.ok) return J({ ok: false, error: sigPrev.error || reqPrev.error || stPrevClaim.error }, 503);
  if (!stPrevClaim.missing && stPrevClaim.data && stPrevClaim.data.state === "cancelled") {
    return J({ ok: false, code: "PAYOUT_CANCELLED_RESYNC", error: "该笔旧领取单已随分账校准自动作废，请刷新页面按最新可领余额重新申请" }, 409);
  }
  const rsLkClaim = await checkResyncLockBusy(kv);
  if (!rsLkClaim.ok) return J({ ok: false, error: rsLkClaim.error }, 503);
  if (rsLkClaim.busy) return J({ ok: false, code: "RESYNC_IN_PROGRESS", error: rsLkClaim.error }, 409);
  const legRsClaim = await hasPendingLegacyResyncStrict(kv);
  if (!legRsClaim.ok) return J({ ok: false, error: legRsClaim.error }, 503);
  if (legRsClaim.pending) return J({ ok: false, code: "LEGACY_SETTLEMENT_RESYNC_REQUIRED", error: "⏳ 平台正在进行首轮分红精准校准，预计 1 分钟内完成，请稍后刷新再提交领取！" }, 409);
  if (!stPrevClaim.missing && stPrevClaim.data && stPrevClaim.data.state === "paid") {
    const paidPy = {
      ...((!sigPrev.missing && sigPrev.data && sigPrev.data.payout) || (!reqPrev.missing && reqPrev.data) || { id: detPyId, kind: "reward", to: a, amt }),
      status: "paid",
      payTx: stPrevClaim.data.payTx || "",
      paidAt: stPrevClaim.data.at || 0
    };
    await kv.put(sigKey, JSON.stringify({ action: "request_claim", payout: paidPy, synced: true, at: Date.now() })).catch(() => {});
    return J({ ok: true, again: true, payout: paidPy });
  }
  if (!sigPrev.missing && sigPrev.data && sigPrev.data.payout && sigPrev.data.synced === true) {
    return J({ ok: true, again: true, payout: sigPrev.data.payout });
  }
  const resumePy = (!reqPrev.missing && reqPrev.data && reqPrev.data.id === detPyId)
    ? reqPrev.data
    : ((!sigPrev.missing && sigPrev.data && sigPrev.data.payout && sigPrev.data.payout.id === detPyId) ? sigPrev.data.payout : null);
  if (resumePy) {
    // 持单用户短锁再做续跑补写（防与同用户新单并发覆写 K_USER_PAY_REQS），且索引补写/冷却补写按尽力而为不阻断已提交单据收尾
    const resLockKey = K_UCLAIM_LOCK + a;
    const resPrevLock = await kvGetTextStrict(kv, resLockKey, "续跑并发锁");
    if (!resPrevLock.ok) return J({ ok: false, error: resPrevLock.error }, 503);
    if (!resPrevLock.missing && resPrevLock.data) {
      return J({ ok: false, error: "上一笔领取/复投请求正在处理中，请 3 秒后刷新重试" }, 429);
    }
    const resLockTok = randId("CR");
    await kv.put(resLockKey, resLockTok, { expirationTtl: 60 });
    const resVerifyLock = await kvGetTextStrict(kv, resLockKey, "续跑并发锁回读");
    if (!resVerifyLock.ok || resVerifyLock.data !== resLockTok) {
      return J({ ok: false, error: "检测到并发领取操作，已拦截防重复提交，请刷新后重试" }, 409);
    }
    try {
      const rsLkClaimRes = await checkResyncLockBusy(kv);
      if (!rsLkClaimRes.ok) return J({ ok: false, error: rsLkClaimRes.error }, 503);
      if (rsLkClaimRes.busy) return J({ ok: false, code: "RESYNC_IN_PROGRESS", error: rsLkClaimRes.error }, 409);
      const syncFails = [];
      const stResumeR = await kvGetJsonStrict(kv, K_PAY_STATE + detPyId, "续跑状态重读");
      if (!stResumeR.ok) return J({ ok: false, error: stResumeR.error }, 503);
      const stResState = (!stResumeR.missing && stResumeR.data) ? stResumeR.data.state : "";
      if (stResState === "paid") {
        const paidPyR = { ...resumePy, status: "paid", payTx: stResumeR.data.payTx || "", paidAt: stResumeR.data.at || 0 };
        await kv.put(sigKey, JSON.stringify({ action: "request_claim", payout: paidPyR, synced: true, at: Date.now() })).catch(() => {});
        return J({ ok: true, again: true, payout: paidPyR });
      }
      if (stResState === "cancelled" || stResState === "rejected_overdraft") {
        return J({ ok: false, code: "PAYOUT_CANCELLED_RESYNC", error: "该笔旧领取单已作废，请刷新页面按最新可领余额重新申请" }, 409);
      }
      const opsRes = [
        kv.put(K_PAY_REQ + detPyId, JSON.stringify(resumePy)).catch((e) => { syncFails.push("pay_req:" + ((e && e.message) || e)); }),
        mergePayoutsFreshAndPut(kv, [], [resumePy]).catch((e) => { syncFails.push("payouts:" + ((e && e.message) || e)); }),
        recordUserPayReqId(kv, a, resumePy).catch(() => {})
      ];
      const ageMs = Date.now() - (Number(resumePy.reqAt) || 0);
      if (ageMs >= 0 && ageMs < CLAIM_COOLDOWN_MS) {
        opsRes.push((async () => {
          const cdOld = await kvGetJsonStrict(kv, K_UCLAIM_COOLDOWN + a, "续跑冷却读取");
          if (cdOld.ok && cdOld.missing) {
            await kv.put(K_UCLAIM_COOLDOWN + a, JSON.stringify({ id: detPyId, kind: "reward", at: Number(resumePy.reqAt) || Date.now() }), { expirationTtl: 65 });
          }
        })().catch(() => {}));
      }
      await Promise.all(opsRes);
      if (syncFails.length) {
        return J({ ok: false, partialSync: true, payout: resumePy, error: "领取单补同步超时（" + syncFails.join("; ") + "），请点击重试继续完成" }, 503);
      }
      await kv.put(sigKey, JSON.stringify({ action: "request_claim", payout: resumePy, synced: true, at: Date.now() })).catch(() => {});
      return J({ ok: true, again: true, resumed: true, payout: resumePy });
    } finally {
      try { if ((await kv.get(resLockKey)) === resLockTok) await kv.delete(resLockKey); } catch (e) {}
    }
  }

  const blRes = await loadBlacklistMapStrict(kv);
  if (!blRes.ok) return J({ ok: false, error: blRes.error }, 503);
  const blHit = getRefundBlockInfo(a, blRes.map);
  if (blHit) {
    try { await alertOwner(env, kv, "lpmatch:blclaim:" + a, 1800, "🚨 拦截被盗/黑名单地址尝试领取 LP 分红：" + a + "（申请 " + amt + " AiLGNS）— " + blHit.reason, "#/lpmatch/admin", false); } catch (e) {}
    return J({ ok: false, code: "BLACKLISTED_ADDR", error: blockedUserError(blHit) }, 403);
  }

  // 单用户短期互斥锁 + 回读核验，防止同一用户并发双提交超额领取
  const lockKey = K_UCLAIM_LOCK + a;
  const prevLock = await kvGetTextStrict(kv, lockKey, "领取并发锁");
  if (!prevLock.ok) return J({ ok: false, error: prevLock.error }, 503);
  if (!prevLock.missing && prevLock.data) {
    return J({ ok: false, error: "上一笔领取/复投请求正在处理中，请 3 秒后刷新重试" }, 429);
  }
  const claimLockTok = randId("CL");
  await kv.put(lockKey, claimLockTok, { expirationTtl: 60 });
  const verifyLock = await kvGetTextStrict(kv, lockKey, "领取并发锁回读");
  if (!verifyLock.ok || verifyLock.data !== claimLockTok) {
    return J({ ok: false, error: "检测到并发领取操作，已拦截防重复提交，请刷新后重试" }, 409);
  }

  try {
    // 持单用户短锁后二次核查全局互斥锁，封堵与分账校准/批量自动复投之间的 TOCTOU 竞态窗口
    const rsLkClaimIn = await checkResyncLockBusy(kv);
    if (!rsLkClaimIn.ok) return J({ ok: false, error: rsLkClaimIn.error }, 503);
    if (rsLkClaimIn.busy) return J({ ok: false, code: "RESYNC_IN_PROGRESS", error: rsLkClaimIn.error }, 409);

    // 65s 跨边缘节点防重冷却：同一用户刚提交过不同领取/复投单时，防 KV list 最终一致性窗口内重复下单（同签名重试已在上方 resumePy 放行）
    const cdRes = await kvGetJsonStrict(kv, K_UCLAIM_COOLDOWN + a, "单用户领取冷却键");
    if (!cdRes.ok) return J({ ok: false, error: cdRes.error }, 503);
    if (!cdRes.missing && cdRes.data && typeof cdRes.data === "object" && cdRes.data.id && cdRes.data.id !== detPyId && (Date.now() - (Number(cdRes.data.at) || 0)) < CLAIM_COOLDOWN_MS) {
      return J({
        ok: false,
        code: "CLAIM_COOLDOWN",
        pendingId: cdRes.data.id,
        error: "您刚刚已提交过一笔领取/复投单（" + cdRes.data.id + "），系统正在同步账本，请 1 分钟后刷新查看状态，切勿重复提交"
      }, 429);
    }

    const [enRes, pyRes, rfLedRes, payLedRes] = await Promise.all([
      kvGetArrayStrict(kv, K_ENTRIES, "份额表"),
      kvGetArrayStrict(kv, K_PAYOUTS, "打款表"),
      loadRfLedgerStrict(kv),
      loadPayLedgerStrict(kv)
    ]);
    if (!enRes.ok || !pyRes.ok || !rfLedRes.ok || !payLedRes.ok) {
      return J({ ok: false, error: (enRes.error || pyRes.error || rfLedRes.error || payLedRes.error) }, 503);
    }
    let entries = enRes.data;
    let prMeta;
    try {
      prMeta = await mergePendingPayoutReqs(kv, pyRes.data, { strict: true, withMeta: true, userAddrs: [a] });
    } catch (e) {
      return J({ ok: false, error: (e && e.message) || "待打款请求键枚举失败" }, 503);
    }
    let payouts = prMeta.payouts;
    const stateCheckIds = [...new Set([
      ...payouts.filter((p) => p && low(p.to) === a).map((p) => p.id),
      ...(prMeta.userIndexIds || []),
      ...(prMeta.reqIds || [])
    ].filter(Boolean))];
    const stRes = await loadPayStatesStrict(kv, stateCheckIds);
    if (!stRes.ok) return J({ ok: false, error: stRes.error }, 503);

    entries = reconcileEntriesWithRefundLedger(entries, rfLedRes).entries;
    const prc = reconcileWithPayLedger(entries, payouts, payLedRes, stRes.map, rfLedRes);
    entries = prc.entries;
    payouts = prc.payouts;
    const myConflicts = (prc.conflicts || []).filter((c) => !c.user || low(c.user) === a);
    if (myConflicts.length > 0) {
      return J({ ok: false, error: "账户分红账本存在未对账差异，已暂停自助领取并通知站长核查！" }, 409);
    }

    const nowClaimCheckMs = Date.now();
    const recentUnresId = findRecentUnresolvedUserReq(
      (prMeta.userItemsByUser && prMeta.userItemsByUser[a]) || [],
      prMeta.missingReqIds || [],
      payouts,
      stRes.map,
      payLedRes,
      detPyId,
      nowClaimCheckMs
    );
    if (recentUnresId) {
      return J({
        ok: false,
        code: "CLAIM_COOLDOWN",
        pendingId: recentUnresId,
        error: "您刚刚已提交过一笔领取/复投单（" + recentUnresId + "），系统正在同步账本，请 1 分钟后刷新查看状态，切勿重复提交"
      }, 429);
    }

    let earnedM = 0n, paidM = 0n, reqLockedM = 0n;
    let activeUserReqCnt = 0;
    for (const e of entries) {
      if (!e || low(e.user) !== a) continue;
      const em = toMicro(e.earnedAil || 0);
      const pm = toMicro(e.paidAil || 0);
      if (em === null || pm === null) return J({ ok: false, error: "份额分红精度异常，已暂停领取等待人工核查" }, 500);
      earnedM += em;
      paidM += pm;
    }
    for (const p of payouts) {
      if (p && p.kind === "reward" && low(p.to) === a && p.status === "requested") {
        const lm = toMicro(p.amt || 0);
        if (lm === null) return J({ ok: false, error: "在途领取单精度异常，已暂停领取" }, 500);
        reqLockedM += lm;
        activeUserReqCnt++;
      }
    }
    // Fable R5 HIGH：把该用户所有在途 prepared 复投单也计入已占用额度，彻底封堵「同笔分红既链上领走又复投变本金」！
    const prepReinvClaim = sumPreparedReinvestMicroForUser(a, payouts, stRes.map);
    if (!prepReinvClaim.ok) return J({ ok: false, error: prepReinvClaim.error }, 500);
    reqLockedM += prepReinvClaim.totalMicro;
    activeUserReqCnt += (prepReinvClaim.ids || []).length;
    if (activeUserReqCnt >= MAX_USER_ACTIVE_PAY_REQS) {
      return J({ ok: false, code: "TOO_MANY_PENDING_CLAIMS", error: "您当前在途待发放/复投单已达 20 笔上限，请待站长发放核销后再提交新申请" }, 429);
    }
    const unpaidM = earnedM > paidM ? (earnedM - paidM) : 0n;
    const claimableM = unpaidM > reqLockedM ? (unpaidM - reqLockedM) : 0n;
    if (amtMicro > claimableM) {
      return J({ ok: false, error: "可领收益不足（当前最多可领 " + formatWeiExact(claimableM * (10n ** 12n), 18) + " AiLGNS）" }, 400);
    }

    const nowClaimMs = Date.now();
    const py = {
      id: detPyId,
      kind: "reward",
      to: a,
      tokenSym: "AiLGNS",
      tokenAddr: LPMATCH.tokens.ailgns.addr,
      tokenDec: 18,
      amt,
      amtWei: amtWei.toString(),
      status: "requested",
      reqAt: nowClaimMs,
      paidAt: 0,
      payTx: "",
      note: "541 分红领取"
    };
    const dropRes = collectTerminalDropIdsForUser(
      (prMeta.userItemsByUser && prMeta.userItemsByUser[a]) || [],
      prMeta.missingReqIds || [],
      stRes.map,
      payLedRes,
      payouts,
      nowClaimMs
    );
    // 1) 先登记单用户精确索引与 65s 冷却键（未写 K_PAY_REQ 前失败零资金残留），再落盘独立订单请求键 K_PAY_REQ（唯一提交点）
    try {
      await recordUserPayReqId(kv, a, py, { terminalDropIds: dropRes.drop });
      await kv.put(K_UCLAIM_COOLDOWN + a, JSON.stringify({ id: py.id, kind: "reward", at: nowClaimMs }), { expirationTtl: 65 });
    } catch (e) {
      const isFull = Boolean(e && e.code === "USER_PENDING_INDEX_FULL");
      return J({
        ok: false,
        code: isFull ? "USER_PENDING_INDEX_FULL" : "USER_INDEX_FAIL",
        error: isFull ? e.message : "单用户待发索引写入失败，请稍后重试"
      }, isFull ? 429 : 503);
    }
    if (dropRes.staleReqDeleteIds.length) {
      await Promise.all(dropRes.staleReqDeleteIds.map((sid) => kv.delete(K_PAY_REQ + sid).catch(() => {})));
    }
    try {
      await kv.put(K_PAY_REQ + py.id, JSON.stringify(py));
    } catch (e) {
      // 提交点未落盘时仅在冷却键仍指向本单时安全清理，绝不误删并发胜出单冷却
      try {
        const cdCur = await kvGetJsonStrict(kv, K_UCLAIM_COOLDOWN + a, "回滚冷却读取");
        if (cdCur.ok && !cdCur.missing && cdCur.data && cdCur.data.id === py.id) {
          await kv.delete(K_UCLAIM_COOLDOWN + a);
        }
      } catch (e2) {}
      return J({ ok: false, error: "领取单落盘超时，尚未提交生效，请稍后重试" }, 503);
    }
    await kv.put(sigKey, JSON.stringify({ action: "request_claim", payout: py, synced: false, at: nowClaimMs }));
    try {
      await mergePayoutsFreshAndPut(kv, [], [py]);
    } catch (e) {
      return J({ ok: false, partialSync: true, payout: py, error: "⚠️ 独立领取单已落盘，但打款列表同步超时，请重新点击一次完成同步（不会重复下单）！" }, 503);
    }
    await kv.put(sigKey, JSON.stringify({ action: "request_claim", payout: py, synced: true, at: Date.now() })).catch(() => {});

    try {
      await alertOwner(env, kv, "lpmatch:claim_notify", 3600, "💸 撮合 LP 收益领取：" + a.slice(0, 8) + "… 申请 " + formatWeiExact(amtWei, 18) + " AiLGNS，请打开 #/lpmatch/admin 核验后点「第 4 步：一键批量发放」。", "#/lpmatch/admin", true);
    } catch (e) {}

    return J({ ok: true, payout: py });
  } finally {
    try { if ((await kv.get(lockKey)) === claimLockTok) await kv.delete(lockKey); } catch (e) {}
  }
}

// 2.5 零 Gas 一键将可领 AiLGNS 分红直接复投进下一期拼车（确定性 ID + 权威键先行 + 重读封顶防并发透支 + 可续跑自愈）
async function handleReinvestClaim(env, kv, cfg, b) {
  if (!isAddr(cfg.vault)) return J({ ok: false, error: "撮合专户钱包尚未绑定，请等待站长启用" }, 503);
  if (cfg.paused) return J({ ok: false, error: "当前暂停新单接入，暂不可复投，请直接申请领取到钱包" }, 400);

  const a = low(b.a), ts = Number(b.ts) || 0, sig = String(b.sig || "");
  const amtMicro = toMicro(b.amt);
  if (!isAddr(a) || amtMicro === null || amtMicro < 1000n || !sig) {
    return J({ ok: false, error: "单次复投最低 0.001 AiLGNS（最多 6 位小数）" }, 400);
  }
  const amtWei = amtMicro * (10n ** 12n);
  const amt = microToNum(amtMicro);
  if (!(Math.abs(Date.now() - ts) < 900e3)) return J({ ok: false, error: "签名已过期，请重新点击" }, 400);

  let who = "";
  try { who = low(recoverAddress(reinvestText(a, String(b.amt || ""), ts), sig)); } catch (e) { who = ""; }
  if (who !== a) return J({ ok: false, error: "钱包签名校验失败" }, 400);

  // 确定性复投 ID + 权威键/签名键双查：即使首次落盘仅写了 K_PAY_STATE 或派生同步中断，同签名重试恒能精准发现并续跑完成
  const sigHash = await sha256Hex("reinvest:" + a + ":" + String(b.amt || "") + ":" + ts + ":" + low(sig));
  const detPyId = "PY-RV-" + sigHash.slice(0, 12).toUpperCase();
  const detEnId = "EN-RV-" + sigHash.slice(0, 12).toUpperCase();
  const sigKey = K_SIG_USED + sigHash;
  const [sigPrev, stPrev] = await Promise.all([
    kvGetJsonStrict(kv, sigKey, "复投签名幂等键"),
    kvGetJsonStrict(kv, K_PAY_STATE + detPyId, "确定性复投权威键")
  ]);
  if (!sigPrev.ok || !stPrev.ok) return J({ ok: false, error: sigPrev.error || stPrev.error }, 503);
  const rsLkReinv = await checkResyncLockBusy(kv);
  if (!rsLkReinv.ok) return J({ ok: false, error: rsLkReinv.error }, 503);
  if (rsLkReinv.busy) return J({ ok: false, code: "RESYNC_IN_PROGRESS", error: rsLkReinv.error }, 409);
  if (!stPrev.missing && stPrev.data && stPrev.data.state === "rejected_overdraft") {
    return J({ ok: false, code: "CONCURRENT_REINVEST_OVERDRAFT", error: "该笔复投因并发余额不足已被拦截作废，请刷新余额后重新操作" }, 409);
  }
  if (!sigPrev.missing && sigPrev.data && sigPrev.data.rejectedOverdraft) {
    return J({ ok: false, code: "CONCURRENT_REINVEST_OVERDRAFT", error: "该笔复投因并发余额不足已被拦截作废，请刷新余额后重新操作" }, 409);
  }
  if (!sigPrev.missing && sigPrev.data && sigPrev.data.synced === true && sigPrev.data.entry && sigPrev.data.payout) {
    return J({ ok: true, again: true, entry: sigPrev.data.entry, payout: sigPrev.data.payout });
  }

  const blRes = await loadBlacklistMapStrict(kv);
  if (!blRes.ok) return J({ ok: false, error: blRes.error }, 503);
  const blHit = getRefundBlockInfo(a, blRes.map);
  if (blHit) {
    try { await alertOwner(env, kv, "lpmatch:blreinv:" + a, 1800, "🚨 拦截被盗/黑名单地址尝试复投 LP 分红：" + a + "（" + amt + " AiLGNS）— " + blHit.reason, "#/lpmatch/admin", false); } catch (e) {}
    return J({ ok: false, code: "BLACKLISTED_ADDR", error: blockedUserError(blHit) }, 403);
  }

  // Fable R5 HIGH：无论是新发起还是 prepared 续跑，一律先取 K_UCLAIM_LOCK 持锁串行核验！
  const lockKey = K_UCLAIM_LOCK + a;
  const prevLock = await kvGetTextStrict(kv, lockKey, "复投并发锁");
  if (!prevLock.ok) return J({ ok: false, error: prevLock.error }, 503);
  if (!prevLock.missing && prevLock.data) {
    return J({ ok: false, error: "上一笔领取/复投请求正在处理中，请 3 秒后刷新重试" }, 429);
  }
  const claimLockTok = randId("RV");
  await kv.put(lockKey, claimLockTok, { expirationTtl: 60 });
  const verifyLock = await kvGetTextStrict(kv, lockKey, "复投并发锁回读");
  if (!verifyLock.ok || verifyLock.data !== claimLockTok) {
    return J({ ok: false, error: "检测到并发领取/复投操作，已拦截防超额复投，请刷新后重试" }, 409);
  }

  try {
    // 持单用户短锁后二次核查全局互斥锁，封堵与分账校准/批量自动复投之间的 TOCTOU 竞态窗口
    const rsLkReinvIn = await checkResyncLockBusy(kv);
    if (!rsLkReinvIn.ok) return J({ ok: false, error: rsLkReinvIn.error }, 503);
    if (rsLkReinvIn.busy) return J({ ok: false, code: "RESYNC_IN_PROGRESS", error: rsLkReinvIn.error }, 409);

    // 持锁后重读确定性状态键，确保并发 prepared/paid 转换严格串行可见
    const stNow = await kvGetJsonStrict(kv, K_PAY_STATE + detPyId, "确定性复投权威键重读");
    if (!stNow.ok) return J({ ok: false, error: stNow.error }, 503);
    if (!stNow.missing && stNow.data && stNow.data.state === "rejected_overdraft") {
      return J({ ok: false, code: "CONCURRENT_REINVEST_OVERDRAFT", error: "该笔复投因并发余额不足已被拦截作废，请刷新余额后重新操作" }, 409);
    }

    // 续跑补偿路径（持锁执行）：支持 prepared（待扣账确认）与 paid（已永久提交、仅补齐派生表）两种状态；已 paid 绝不可降级作废！
    if (!stNow.missing && stNow.data && (stNow.data.state === "paid" || stNow.data.state === "prepared") && stNow.data.reinvestEntry) {
      const rec0 = stNow.data;
      const wasPrepared = rec0.state === "prepared";
      // Grok/Astra 联合防线：历史错账校准前禁止将未提交的 prepared 复投转为真实 LP 本金（防把虚高分红做成新份额），请由后台点「↩️ 回滚恢复可领」清退后校准；仅已永久提交的 paid 复投可幂等补齐派生表！
      if (wasPrepared) {
        const legRsPrep = await hasPendingLegacyResyncStrict(kv);
        if (!legRsPrep.ok) return J({ ok: false, error: legRsPrep.error }, 503);
        if (legRsPrep.pending) {
          return J({ ok: false, code: "LEGACY_SETTLEMENT_RESYNC_REQUIRED", error: "⏳ 平台正在进行首轮分红精准校准，待确认复投暂不可提交入池，请待管理员校准完成后再操作！" }, 409);
        }
      }
      const entryFinal = { ...rec0.reinvestEntry, status: "queued" };
      const entryPending = { ...rec0.reinvestEntry, status: wasPrepared ? "reinvest_pending" : "queued" };
      const py = {
        id: rec0.payoutId,
        kind: "reinvest",
        entryId: rec0.entryId,
        rootEntryId: rec0.rootEntryId || rec0.entryId,
        reinvestId: rec0.payoutId,
        to: rec0.to,
        tokenSym: rec0.tokenSym || "AiLGNS",
        tokenAddr: rec0.tokenAddr || LPMATCH.tokens.ailgns.addr,
        tokenDec: rec0.tokenDec || 18,
        amt: rec0.paidAmt,
        paidWei: rec0.paidWei,
        status: "paid",
        reqAt: rec0.at,
        paidAt: rec0.at,
        payTx: rec0.payTx,
        note: "0 Gas 分红复投拼车"
      };
      const [btResR, enResR, pyResR, rfLedR, payLedR, chainR] = await Promise.all([
        kvGetArrayStrict(kv, K_BATCHES, "期次表"),
        kvGetArrayStrict(kv, K_ENTRIES, "份额表"),
        kvGetArrayStrict(kv, K_PAYOUTS, "打款表"),
        loadRfLedgerStrict(kv),
        loadPayLedgerStrict(kv),
        readVaultChain(cfg.vault).catch(() => null)
      ]);
      if (!btResR.ok || !enResR.ok || !pyResR.ok || !rfLedR.ok || !payLedR.ok) {
        return J({ ok: false, partialSync: true, ledgerCommitted: !wasPrepared, error: btResR.error || enResR.error || pyResR.error || rfLedR.error || payLedR.error }, 503);
      }
      const batchesR = btResR.data;
      let prMetaR;
      try {
        prMetaR = await mergePendingPayoutReqs(kv, pyResR.data, { strict: true, withMeta: true, userAddrs: [a] });
      } catch (e) {
        return J({ ok: false, partialSync: true, ledgerCommitted: !wasPrepared, error: (e && e.message) || "待打款请求键枚举失败" }, 503);
      }
      const stateIdsR = [...new Set([
        ...prMetaR.payouts.filter((p) => p && low(p.to) === a).map((p) => p.id),
        ...(prMetaR.reqIds || []),
        rec0.payoutId
      ].filter(Boolean))];
      const stAllR = await loadPayStatesStrict(kv, stateIdsR);
      if (!stAllR.ok) {
        return J({ ok: false, partialSync: true, ledgerCommitted: !wasPrepared, error: stAllR.error }, 503);
      }
      const nowMsR = Date.now();
      const baseEntriesR = reconcileEntriesWithRefundLedger(enResR.data, rfLedR).entries;
      const baseRecR = reconcileWithPayLedger(baseEntriesR, prMetaR.payouts, payLedR, stAllR.map, rfLedR);
      const baseConflictsR = (baseRecR.conflicts || []).filter((c) => (!c.user || low(c.user) === a) && c.payoutId !== rec0.payoutId);
      if (wasPrepared && baseConflictsR.length > 0) {
        return J({ ok: false, code: "LEDGER_CONFLICT", error: "🚨 账户分红账本存在未对账差异，已暂停准备态复投续跑，请先人工对账！" }, 409);
      }

      const needMicroR = toBi(rec0.paidWei || 0n) / (10n ** 12n);
      let alreadyAppliedMicroR = 0n;
      let alreadyShortfallR = false;
      for (const e of baseRecR.entries) {
        if (!e || low(e.user) !== a || !e.paidBy || typeof e.paidBy !== "object") continue;
        const pv = e.paidBy[rec0.payoutId];
        if (pv === undefined) continue;
        if (pv && typeof pv === "object") {
          alreadyAppliedMicroR += toBi(pv.appliedMicro || 0n);
          if (pv.shortfallMicro && pv.shortfallMicro !== "0") alreadyShortfallR = true;
        } else {
          alreadyAppliedMicroR += (toMicro(pv) || 0n);
        }
      }

      if (wasPrepared) {
        // Fable R5 HIGH (2)：若用户有任意在途 requested 分红单已被站长加锁/广播（acquired/broadcasting/broadcasted），必须返回 409 等待核销后再续跑！
        for (const p of baseRecR.payouts) {
          if (!p || p.kind !== "reward" || p.status !== "requested" || low(p.to) !== a) continue;
          const pst = stAllR.map[p.id];
          if (pst && isPayLockBlocking(pst, nowMsR)) {
            return J({ ok: false, code: "PAYOUT_IN_FLIGHT", error: "您有一笔分红领取单（" + p.id + "）正在链上打款处理中，请待该笔核销完成后再继续复投！" }, 409);
          }
        }
        // Fable R5 HIGH (1)：若尚未在份额表完成全额扣账，必须按最新 earned - paid - Σ(requested分红) - Σ(其它prepared复投) 严格复核额度！
        if (alreadyShortfallR || alreadyAppliedMicroR < needMicroR) {
          let earnedMR = 0n, paidMR = 0n, reqLockedMR = 0n;
          for (const e of baseRecR.entries) {
            if (!e || low(e.user) !== a) continue;
            const em = toMicro(e.earnedAil || 0);
            const pm = toMicro(e.paidAil || 0);
            if (em === null || pm === null) return J({ ok: false, error: "份额分红精度异常，已暂停续跑" }, 500);
            earnedMR += em;
            paidMR += pm;
          }
          for (const p of baseRecR.payouts) {
            if (p && p.kind === "reward" && p.status === "requested" && low(p.to) === a) {
              const lm = toMicro(p.amt || 0);
              if (lm === null) return J({ ok: false, error: "在途领取单精度异常，已暂停续跑" }, 500);
              reqLockedMR += lm;
            }
          }
          const otherPrepR = sumPreparedReinvestMicroForUser(a, baseRecR.payouts, stAllR.map, rec0.payoutId);
          if (!otherPrepR.ok) return J({ ok: false, error: otherPrepR.error }, 500);
          reqLockedMR += otherPrepR.totalMicro;
          const unpaidMR = earnedMR > paidMR ? (earnedMR - paidMR) : 0n;
          const remainClaimableMR = unpaidMR > reqLockedMR ? (unpaidMR - reqLockedMR) : 0n;
          const remainNeedMR = needMicroR > alreadyAppliedMicroR ? (needMicroR - alreadyAppliedMicroR) : 0n;
          if (alreadyShortfallR || remainNeedMR > remainClaimableMR) {
            try {
              await kv.put(K_PAY_STATE + rec0.payoutId, JSON.stringify({ ...rec0, state: "rejected_overdraft", reinvestClosed: true, shortfallMicro: (remainNeedMR > remainClaimableMR ? (remainNeedMR - remainClaimableMR) : 1n).toString(), rejectedAt: Date.now() }));
            } catch (e2) {
              return J({ ok: false, partialReject: true, error: "⚠️ 复投余额不足已拦截，但作废状态落盘超时（准备态无本金效力），请重试！" }, 503);
            }
            await Promise.all([
              mergeEntriesFreshAndPut(kv, [], [], null, { removeEntryIds: [rec0.entryId] }).catch(() => {}),
              kv.delete(K_PAY_REQ + rec0.payoutId).catch(() => {}),
              kv.put(sigKey, JSON.stringify({ action: "reinvest_claim", rejectedOverdraft: true, at: Date.now() })).catch(() => {})
            ]);
            return J({ ok: false, code: "CONCURRENT_REINVEST_OVERDRAFT", error: "检测到已有在途领取/复投占用余额，可复投分红不足，已自动拦截作废！" }, 409);
          }
        }
      }

      const simPaidRec = { ...rec0, state: "paid" };
      const entriesSimR = reconcileWithPayLedger(
        baseEntriesR,
        prMetaR.payouts,
        payLedR,
        { ...stAllR.map, [rec0.payoutId]: simPaidRec },
        rfLedR
      ).entries;

      const obR0 = await loadPendingVaultObligationsStrict(kv, prMetaR.payouts, { allowDegradedRebalance: true });
      const rebOptsR0 = buildRebalanceOpts(obR0.ok ? obR0.payouts : prMetaR.payouts, rfLedR, { ...((obR0.ok && obR0.prepStatesMap) || {}), ...(stAllR.map || {}) }, 0n, { balanceUnavailable: !obR0.ok || obR0.balanceUnavailable });
      const syncFailsR = [];
      try {
        await mergeEntriesFreshAndPut(kv, entriesSimR, [entryPending], wasPrepared ? null : { batches: batchesR, chain: chainR, cfg, opts: rebOptsR0 }, { pendingExitEntryIds: obR0.ok ? obR0.pendingExitEntryIds : null });
      } catch (e) {
        if (e && e.code === "CONCURRENT_REINVEST_OVERDRAFT") {
          if (wasPrepared) {
            try {
              await kv.put(K_PAY_STATE + rec0.payoutId, JSON.stringify({ ...rec0, state: "rejected_overdraft", reinvestClosed: true, shortfallMicro: e.shortfallMicro || "1", rejectedAt: Date.now() }));
            } catch (e2) {
              return J({ ok: false, partialReject: true, error: "⚠️ 复投余额不足已拦截，但作废状态落盘超时（准备态无本金效力，已保留恢复记录），请重试！" }, 503);
            }
            await Promise.all([
              mergeEntriesFreshAndPut(kv, [], [], null, { removeEntryIds: [rec0.entryId] }).catch(() => {}),
              kv.delete(K_PAY_REQ + rec0.payoutId).catch(() => {}),
              kv.put(sigKey, JSON.stringify({ action: "reinvest_claim", rejectedOverdraft: true, at: Date.now() })).catch(() => {})
            ]);
            return J({ ok: false, code: "CONCURRENT_REINVEST_OVERDRAFT", error: e.message }, 409);
          }
          try { await alertOwner(env, kv, "lpmatch:reinv_rec:" + rec0.payoutId, 1800, "🚨 已提交复投续跑检测份额余额冲突（" + rec0.payoutId + "），已保留权威凭证与恢复键等待人工对账！", "#/lpmatch/admin", false); } catch (e2) {}
          return J({ ok: false, reconciliationRequired: true, ledgerCommitted: true, error: "⚠️ 已提交复投续跑检测到份额账本冲突（已保留权威记录与待恢复索引，严禁降级作废），请联系站长对账！" }, 409);
        }
        syncFailsR.push("entries:" + ((e && e.message) || e));
      }

      if (wasPrepared && syncFailsR.length) {
        return J({ ok: false, partialSync: true, ledgerCommitted: false, error: "⚠️ 复投扣账写入超时（" + syncFailsR.join("; ") + "），尚未生效，请再试一次！" }, 503);
      }

      let doneRec = rec0;
      if (wasPrepared) {
        doneRec = { ...rec0, state: "paid", reinvestEntry: entryFinal, committedAt: Date.now() };
        try {
          await kv.put(K_PAY_STATE + doneRec.payoutId, JSON.stringify(doneRec));
        } catch (e) {
          return J({ ok: false, partialSync: true, ledgerCommitted: false, error: "⚠️ 复投扣账已完成但权威确认键落盘超时（准备态份额不会参与发车/退款），请再点一次重试完成提交！" }, 503);
        }
      }

      payLedR.byPayout[doneRec.payoutId] = doneRec;
      if (!Array.isArray(payLedR.recent)) payLedR.recent = [];
      if (!payLedR.recent.some((r) => r && r.payoutId === doneRec.payoutId)) {
        payLedR.recent.unshift(doneRec);
        if (payLedR.recent.length > 1000) payLedR.recent = payLedR.recent.slice(0, 1000);
      }
      // 先补派生索引与打款表，再原地激活份额（保证任一步失败均可安全重入重试，不陷入已激活却缺账本的死状态）
      await Promise.all([
        mergePayLedgerFreshAndPut(kv, [doneRec]).catch((e) => { syncFailsR.push("ledger:" + ((e && e.message) || e)); }),
        mergePayoutsFreshAndPut(kv, [py], [py]).catch((e) => { syncFailsR.push("payouts:" + ((e && e.message) || e)); })
      ]);
      if (!syncFailsR.length) {
        await mergeEntriesFreshAndPut(kv, [], [], { batches: batchesR, chain: chainR, cfg, opts: rebOptsR0 }, { activateEntryIds: [entryFinal.id], pendingExitEntryIds: obR0.ok ? obR0.pendingExitEntryIds : null }).then((mr) => {
          const listMr = (mr && Array.isArray(mr.entries)) ? mr.entries : [];
          const stillPend = listMr.some((x) => x && (x.id === entryFinal.id || String(x.reinvestId || "") === String(doneRec.payoutId || "")) && x.status === "reinvest_pending");
          const hasLive = listMr.some((x) => x && (x.id === entryFinal.id || x.rootEntryId === entryFinal.id || String(x.reinvestId || "") === String(doneRec.payoutId || "")) && x.status !== "reinvest_pending" && x.status !== "refunded" && x.status !== "exited" && x.status !== "voided");
          if (stillPend || !hasLive) {
            syncFailsR.push("activate:entry_not_activated");
          }
        }).catch((e) => { syncFailsR.push("activate:" + ((e && e.message) || e)); });
      }
      if (syncFailsR.length) {
        return J({ ok: false, partialSync: true, ledgerCommitted: true, entry: entryFinal, payout: py, error: "⚠️ 复投权威记录已提交，但派生同步仍有部分超时（" + syncFailsR.join("; ") + "），请再试一次完成同步！" }, 503);
      }
      await Promise.all([
        kv.delete(K_PAY_REQ + doneRec.payoutId).catch(() => {}),
        kv.put(sigKey, JSON.stringify({ action: "reinvest_claim", entry: entryFinal, payout: py, synced: true, at: Date.now() })).catch(() => {})
      ]);
      return J({ ok: true, again: true, resumed: true, entry: entryFinal, payout: py });
    }

    // Astra B1 修复：仅拦截新建复投，允许既有 prepared/paid 复投完成幂等恢复，彻底打破「校准等 prepared、prepared 等校准」循环死锁！
    const legRsReinvNew = await hasPendingLegacyResyncStrict(kv);
    if (!legRsReinvNew.ok) return J({ ok: false, error: legRsReinvNew.error }, 503);
    if (legRsReinvNew.pending) return J({ ok: false, code: "LEGACY_SETTLEMENT_RESYNC_REQUIRED", error: "⏳ 平台正在进行首轮分红精准校准，预计 1 分钟内完成，请稍后刷新再复投！" }, 409);

    // 65s 跨边缘节点防重冷却：新建复投前检查是否刚提交过不同单号（同签名续跑已在上方 stNow 放行）
    const cdResRv = await kvGetJsonStrict(kv, K_UCLAIM_COOLDOWN + a, "单用户复投冷却键");
    if (!cdResRv.ok) return J({ ok: false, error: cdResRv.error }, 503);
    if (!cdResRv.missing && cdResRv.data && typeof cdResRv.data === "object" && cdResRv.data.id && cdResRv.data.id !== detPyId && (Date.now() - (Number(cdResRv.data.at) || 0)) < CLAIM_COOLDOWN_MS) {
      return J({
        ok: false,
        code: "CLAIM_COOLDOWN",
        pendingId: cdResRv.data.id,
        error: "您刚刚已提交过一笔领取/复投单（" + cdResRv.data.id + "），系统正在同步账本，请 1 分钟后刷新查看状态，切勿重复提交"
      }, 429);
    }

    const [btRes, enRes, pyRes, rfLedRes, payLedRes, chain] = await Promise.all([
      kvGetArrayStrict(kv, K_BATCHES, "期次表"),
      kvGetArrayStrict(kv, K_ENTRIES, "份额表"),
      kvGetArrayStrict(kv, K_PAYOUTS, "打款表"),
      loadRfLedgerStrict(kv),
      loadPayLedgerStrict(kv),
      readVaultChain(cfg.vault)
    ]);
    if (!btRes.ok || !enRes.ok || !pyRes.ok || !rfLedRes.ok || !payLedRes.ok) {
      return J({ ok: false, error: (btRes.error || enRes.error || pyRes.error || rfLedRes.error || payLedRes.error) }, 503);
    }
    const batches = btRes.data;
    let entries = enRes.data;
    let prMeta;
    try {
      prMeta = await mergePendingPayoutReqs(kv, pyRes.data, { strict: true, withMeta: true, userAddrs: [a] });
    } catch (e) {
      return J({ ok: false, error: (e && e.message) || "待打款请求键枚举失败" }, 503);
    }
    let payouts = prMeta.payouts;
    const stateCheckIds = [...new Set([
      ...payouts.filter((p) => p && low(p.to) === a).map((p) => p.id),
      ...(prMeta.userIndexIds || []),
      ...(prMeta.reqIds || [])
    ].filter(Boolean))];
    const stRes = await loadPayStatesStrict(kv, stateCheckIds);
    if (!stRes.ok) return J({ ok: false, error: stRes.error }, 503);

    entries = reconcileEntriesWithRefundLedger(entries, rfLedRes).entries;
    const prcReinv = reconcileWithPayLedger(entries, payouts, payLedRes, stRes.map, rfLedRes);
    entries = prcReinv.entries;
    payouts = prcReinv.payouts;
    const myReinvConflicts = (prcReinv.conflicts || []).filter((c) => !c.user || low(c.user) === a);
    if (myReinvConflicts.length > 0) {
      return J({ ok: false, error: "账户分红账本存在未对账差异，已暂停复投并通知站长核查！" }, 409);
    }

    const recentUnresIdRv = findRecentUnresolvedUserReq(
      (prMeta.userItemsByUser && prMeta.userItemsByUser[a]) || [],
      prMeta.missingReqIds || [],
      payouts,
      stRes.map,
      payLedRes,
      detPyId,
      Date.now()
    );
    if (recentUnresIdRv) {
      return J({
        ok: false,
        code: "CLAIM_COOLDOWN",
        pendingId: recentUnresIdRv,
        error: "您刚刚已提交过一笔领取/复投单（" + recentUnresIdRv + "），系统正在同步账本，请 1 分钟后刷新查看状态，切勿重复提交"
      }, 429);
    }

    let earnedM = 0n, paidM = 0n, reqLockedM = 0n;
    let activeUserReqCntRv = 0;
    for (const e of entries) {
      if (!e || low(e.user) !== a) continue;
      const em = toMicro(e.earnedAil || 0);
      const pm = toMicro(e.paidAil || 0);
      if (em === null || pm === null) return J({ ok: false, error: "份额分红精度异常，已暂停复投" }, 500);
      earnedM += em;
      paidM += pm;
    }
    for (const p of payouts) {
      if (p && p.kind === "reward" && low(p.to) === a && p.status === "requested") {
        const lm = toMicro(p.amt || 0);
        if (lm === null) return J({ ok: false, error: "在途领取单精度异常，已暂停复投" }, 500);
        reqLockedM += lm;
        activeUserReqCntRv++;
      }
    }
    // Fable R5 HIGH：把该用户已有 prepared 复投也计入已占用额度！
    const prepReinvNew = sumPreparedReinvestMicroForUser(a, payouts, stRes.map, detPyId);
    if (!prepReinvNew.ok) return J({ ok: false, error: prepReinvNew.error }, 500);
    reqLockedM += prepReinvNew.totalMicro;
    activeUserReqCntRv += (prepReinvNew.ids || []).length;
    if (activeUserReqCntRv >= MAX_USER_ACTIVE_PAY_REQS) {
      return J({ ok: false, code: "TOO_MANY_PENDING_CLAIMS", error: "您当前在途待发放/复投单已达 20 笔上限，请待站长发放核销后再提交新申请" }, 429);
    }

    const unpaidM = earnedM > paidM ? (earnedM - paidM) : 0n;
    const claimableM = unpaidM > reqLockedM ? (unpaidM - reqLockedM) : 0n;
    if (amtMicro > claimableM) {
      return J({ ok: false, error: "可复投分红不足（当前最多可用 " + formatWeiExact(claimableM * (10n ** 12n), 18) + " AiLGNS）" }, 400);
    }

    const nowMs = Date.now();
    const prioRank = (bt) => (cfg.matchPriority === "apr_first"
      ? (bt.poolId === "glgns" ? 0 : 1)
      : (bt.poolId === "lgns" ? 0 : 1));
    const openList = batches
      .filter((bt) => {
        if (!bt || bt.status !== "open" || isBatchLaunchPlanActive(bt, nowMs)) return false;
        const cAt = Number(bt.closeAt) || ((Number(bt.createdAt) || nowMs) + (Number(bt.countdownDays) || LPMATCH.defaultCountdownDays) * 86400e3);
        return !(cAt > 0 && nowMs >= cAt);
      })
      .sort((x, y) => (prioRank(x) - prioRank(y)) || ((Number(x.createdAt) || 0) - (Number(y.createdAt) || 0)));
    const targetBt = openList[0];
    if (!targetBt) {
      return J({ ok: false, error: "当前暂无募集中的期次，请稍后再复投或直接申请领取" }, 400);
    }

    const plan = planRewardEntryCredits(entries, a, { wei: amtWei, dec: 18 });
    if (!plan.ok || plan.shortfallMicro > 0n) {
      return J({ ok: false, error: "份额可复投余额核验未通过，请刷新后重试" }, 400);
    }

    const ailPx = (chain && chain.ailPx) || 900;
    const pyId = detPyId;
    const uniqueReinvTx = "reinvest-" + pyId;
    // Astra B11：步骤 2 落盘时先使用不可发车、不可退款的 reinvest_pending 隔离态，待步骤 3 权威 paid 确认后再激活为 queued！
    const entryBase = {
      id: detEnId,
      rootEntryId: detEnId,
      batchId: targetBt.id,
      poolId: targetBt.poolId,
      side: "ail",
      tokenSym: "AiLGNS",
      tokenAddr: LPMATCH.tokens.ailgns.addr,
      tokenDec: 18,
      user: a,
      amtWei: amtWei.toString(),
      amtNum: amt,
      sideDaiAtJoin: Math.round(amt * ailPx * 100) / 100,
      lpShares: "0",
      depositTx: uniqueReinvTx,
      reinvestId: pyId,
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
    const entryPending = { ...entryBase, status: "reinvest_pending" };
    const py = {
      id: pyId,
      kind: "reinvest",
      entryId: entryBase.id,
      rootEntryId: entryBase.id,
      reinvestId: pyId,
      to: a,
      tokenSym: "AiLGNS",
      tokenAddr: LPMATCH.tokens.ailgns.addr,
      tokenDec: 18,
      amt,
      paidWei: amtWei.toString(),
      status: "paid",
      reqAt: nowMs,
      paidAt: nowMs,
      payTx: uniqueReinvTx,
      note: "0 Gas 分红复投拼车"
    };
    const prepRec = {
      v: 2,
      state: "prepared", // 严格准备态先行：未确认份额扣账前绝不具备 paid 本金凭证效力！
      payoutId: py.id,
      kind: "reinvest",
      entryId: entryBase.id,
      rootEntryId: entryBase.id,
      reinvestId: py.id,
      reinvestEntry: entryBase,
      to: a,
      tokenAddr: LPMATCH.tokens.ailgns.addr,
      tokenSym: "AiLGNS",
      tokenDec: 18,
      paidWei: amtWei.toString(),
      reqWei: amtWei.toString(),
      paidAmt: amt,
      payTx: uniqueReinvTx,
      at: nowMs,
      payBlockAtMs: nowMs,
      by: a,
      batchPayout: false,
      entryCredits: plan.credits,
      shortfallMicro: "0"
    };

    // 1) 先登记单用户精确索引与 65s 冷却键（失败零残留），再建立可发现的准备态记录（K_PAY_REQ + K_PAY_STATE[prepared] + sigKey[synced:false]）
    const dropResRv = collectTerminalDropIdsForUser(
      (prMeta.userItemsByUser && prMeta.userItemsByUser[a]) || [],
      prMeta.missingReqIds || [],
      stRes.map,
      payLedRes,
      payouts,
      nowMs
    );
    try {
      await recordUserPayReqId(kv, a, { ...py, status: "prepared" }, { terminalDropIds: dropResRv.drop });
      await kv.put(K_UCLAIM_COOLDOWN + a, JSON.stringify({ id: py.id, kind: "reinvest", at: nowMs }), { expirationTtl: 65 });
    } catch (e) {
      const isFullRv = Boolean(e && e.code === "USER_PENDING_INDEX_FULL");
      return J({
        ok: false,
        code: isFullRv ? "USER_PENDING_INDEX_FULL" : "USER_INDEX_FAIL",
        error: isFullRv ? e.message : "单用户待发索引写入失败，请稍后重试"
      }, isFullRv ? 429 : 503);
    }
    if (dropResRv.staleReqDeleteIds.length) {
      await Promise.all(dropResRv.staleReqDeleteIds.map((sid) => kv.delete(K_PAY_REQ + sid).catch(() => {})));
    }
    try {
      await kv.put(K_PAY_REQ + py.id, JSON.stringify({ ...py, status: "prepared", isReinvestSync: true }));
    } catch (e) {
      try {
        const cdCurRv = await kvGetJsonStrict(kv, K_UCLAIM_COOLDOWN + a, "回滚复投冷却读取");
        if (cdCurRv.ok && !cdCurRv.missing && cdCurRv.data && cdCurRv.data.id === py.id) {
          await kv.delete(K_UCLAIM_COOLDOWN + a);
        }
      } catch (e2) {}
      return J({ ok: false, error: "复投准备单落盘超时，尚未提交生效，请稍后重试" }, 503);
    }
    await Promise.all([
      kv.put(K_PAY_STATE + py.id, JSON.stringify(prepRec)),
      kv.put(sigKey, JSON.stringify({ action: "reinvest_claim", entry: entryBase, payout: py, synced: false, at: nowMs }))
    ]);

    entries.unshift(entryPending);
    payouts.unshift(py);
    const appliedReinv = reconcileWithPayLedger(entries, payouts, payLedRes, { [py.id]: { ...prepRec, state: "paid" } }, rfLedRes);
    entries = appliedReinv.entries;
    payouts = appliedReinv.payouts;

    // 2) 先执行重读封顶合并 K_ENTRIES（此时新份额以不可发车、不可退款的 reinvest_pending 态写入）；透支立即拦截并转 rejected_overdraft！
    const syncFails = [];
    try {
      await mergeEntriesFreshAndPut(kv, entries, [entryPending], null);
    } catch (e) {
      if (e && e.code === "CONCURRENT_REINVEST_OVERDRAFT") {
        try {
          await kv.put(K_PAY_STATE + py.id, JSON.stringify({ ...prepRec, state: "rejected_overdraft", reinvestClosed: true, shortfallMicro: e.shortfallMicro || "1", rejectedAt: Date.now() }));
        } catch (e2) {
          return J({ ok: false, partialReject: true, error: "⚠️ 检测到并发余额不足已拦截，但作废状态落盘超时（准备态无本金效力，已保留恢复记录），请重试！" }, 503);
        }
        // 严禁在并发透支回滚时无条件删除 K_UCLAIM_COOLDOWN（防误删并发胜出单刚建立的 65s 冷却保护）
        await Promise.all([
          kv.delete(K_PAY_REQ + py.id).catch(() => {}),
          kv.put(sigKey, JSON.stringify({ action: "reinvest_claim", rejectedOverdraft: true, at: Date.now() })).catch(() => {})
        ]);
        try { await alertOwner(env, kv, "lpmatch:reinv_od:" + a, 1800, "🚨 拦截并发双复投透支尝试：" + a + "（" + formatWeiExact(amtWei, 18) + " AiLGNS），已自动作废透支单并保护账本！", "#/lpmatch/admin", false); } catch (e2) {}
        return J({ ok: false, code: "CONCURRENT_REINVEST_OVERDRAFT", error: e.message }, 409);
      }
      return J({
        ok: false,
        partialSync: true,
        ledgerCommitted: false,
        entry: entryBase,
        payout: py,
        error: "⚠️ 复投扣账写入超时（" + ((e && e.message) || e) + "），尚未提交生效，请再点一次继续完成！"
      }, 503);
    }

    // 3) 份额实扣确认后，正式将 K_PAY_STATE 晋升为永久权威 paid！
    const doneRec = { ...prepRec, state: "paid", reinvestEntry: entryBase, committedAt: Date.now() };
    try {
      await kv.put(K_PAY_STATE + py.id, JSON.stringify(doneRec));
    } catch (e) {
      return J({
        ok: false,
        partialSync: true,
        ledgerCommitted: false,
        entry: entryBase,
        payout: py,
        error: "⚠️ 复投扣账已落盘，但权威状态晋升超时（准备态份额已隔离不可发车），请再点一次完成最终提交！"
      }, 503);
    }

    payLedRes.byPayout[py.id] = doneRec;
    if (!Array.isArray(payLedRes.recent)) payLedRes.recent = [];
    payLedRes.recent.unshift(doneRec);
    if (payLedRes.recent.length > 1000) payLedRes.recent = payLedRes.recent.slice(0, 1000);

    // 4) 权威 paid 落盘后：先写派生账本与打款表，成功后原地激活 reinvest_pending -> queued（确保部分失败时原行仍可重入自愈）
    let finalEntries = entries;
    const obRv = await loadPendingVaultObligationsStrict(kv, payouts, { allowDegradedRebalance: true });
    const rebOptsRv = buildRebalanceOpts(obRv.ok ? obRv.payouts : payouts, rfLedRes, { ...((obRv.ok && obRv.prepStatesMap) || {}), ...(stRes.map || {}) }, 0n, { balanceUnavailable: !obRv.ok || obRv.balanceUnavailable });
    await Promise.all([
      mergePayLedgerFreshAndPut(kv, [doneRec]).catch((e) => { syncFails.push("ledger:" + ((e && e.message) || e)); }),
      mergePayoutsFreshAndPut(kv, [py], [py]).catch((e) => { syncFails.push("payouts:" + ((e && e.message) || e)); })
    ]);
    if (!syncFails.length) {
      await mergeEntriesFreshAndPut(kv, [], [], { batches, chain, cfg, opts: rebOptsRv }, { activateEntryIds: [entryBase.id], pendingExitEntryIds: obRv.ok ? obRv.pendingExitEntryIds : null }).then((mr) => {
        if (mr && Array.isArray(mr.entries)) finalEntries = mr.entries;
        const listMr = (mr && Array.isArray(mr.entries)) ? mr.entries : [];
        const stillPend = listMr.some((x) => x && (x.id === entryBase.id || String(x.reinvestId || "") === String(py.id || "")) && x.status === "reinvest_pending");
        const hasLive = listMr.some((x) => x && (x.id === entryBase.id || x.rootEntryId === entryBase.id || String(x.reinvestId || "") === String(py.id || "")) && x.status !== "reinvest_pending" && x.status !== "refunded" && x.status !== "exited" && x.status !== "voided");
        if (stillPend || !hasLive) {
          syncFails.push("activate:entry_not_activated");
        }
      }).catch((e) => { syncFails.push("activate:" + ((e && e.message) || e)); });
    }
    if (syncFails.length) {
      return J({
        ok: false,
        partialSync: true,
        ledgerCommitted: true,
        entry: entryBase,
        payout: py,
        error: "⚠️ 复投权威记录（含份额快照）已永久落盘，但派生列表同步超时（" + syncFails.join("; ") + "）。请再点一次或刷新页面完成补齐，切勿重复复投！"
      }, 503);
    }

    // 5) 全部派生落盘成功后，再删除临时同步发现键 K_PAY_REQ 并标记签名键 synced:true
    await Promise.all([
      kv.delete(K_PAY_REQ + py.id).catch(() => {}),
      kv.put(sigKey, JSON.stringify({ action: "reinvest_claim", entry: entryBase, payout: py, synced: true, at: nowMs })).catch(() => {})
    ]);

    const reb = rebalanceQueuedAil(batches, finalEntries, chain, cfg, rebOptsRv);

    try {
      await alertOwner(env, kv, "lpmatch:reinv", 3600, "🔁 撮合 LP 分红复投：" + a.slice(0, 8) + "… 0 Gas 复投 " + formatWeiExact(amtWei, 18) + " AiLGNS 进 " + targetBt.title, "#/lpmatch/admin", true);
    } catch (e) {}
    try {
      await pushInbox(kv, a, "sys", "🔁 已 0 Gas 将 " + formatWeiExact(amtWei, 18) + " AiLGNS 分红自动复投进当前拼车期次，复利滚雪球已启动！", "#/lpmatch");
    } catch (e) {}

    return J({ ok: true, entry: entryBase, payout: py, matchSummary: reb.summary });
  } finally {
    try { if ((await kv.get(lockKey)) === claimLockTok) await kv.delete(lockKey); } catch (e) {}
  }
}

// 3. 满 30 天后零 Gas 签名申请/取消到期撤出（排入下次 3 天结算日统一撤池）
async function handleExitToggle(env, kv, b, cancel) {
  const a = low(b.a), entryId = String(b.entryId || "").trim(), ts = Number(b.ts) || 0, sig = String(b.sig || "");
  if (!isAddr(a) || !entryId || !sig) return J({ ok: false, error: "缺少份额编号或签名" }, 400);
  if (!(Math.abs(Date.now() - ts) < 900e3)) return J({ ok: false, error: "签名已过期，请重新点击" }, 400);

  let who = "";
  try { who = low(recoverAddress((cancel ? cancelExitText : exitText)(a, entryId, ts), sig)); } catch (e) { who = ""; }
  if (who !== a) return J({ ok: false, error: "钱包签名不匹配" }, 400);

  const blExStrict = await loadBlacklistMapStrict(kv);
  if (!blExStrict.ok) return J({ ok: false, error: blExStrict.error }, 503);
  const blHit = getRefundBlockInfo(a, blExStrict.map);
  if (blHit) {
    try { await alertOwner(env, kv, "lpmatch:blexit:" + a, 1800, "🚨 拦截被盗/黑名单地址尝试" + (cancel ? "取消撤出" : "申请撤出") + "：" + a + "（份额 " + entryId + "）— " + blHit.reason, "#/lpmatch/admin", false); } catch (e) {}
    return J({ ok: false, code: "BLACKLISTED_ADDR", error: blockedUserError(blHit) }, 403);
  }

  const [btResEx, enResEx, xrEx] = await Promise.all([
    kvGetArrayStrict(kv, K_BATCHES, "期次表"),
    kvGetArrayStrict(kv, K_ENTRIES, "份额表"),
    loadExitReqs(env)
  ]);
  if (!btResEx.ok || !enResEx.ok || !xrEx.ok) return J({ ok: false, error: btResEx.error || enResEx.error || xrEx.error }, 503);
  const batches = btResEx.data;
  const entries = enResEx.data;
  foldExitReqs(entries, xrEx.map);
  const en = entries.find((x) => x.id === entryId);
  if (!en) return J({ ok: false, error: "找不到这笔份额" }, 404);
  if (low(en.user) !== a) return J({ ok: false, error: "只能操作自己的份额" }, 403);
  const bt = batches.find((x) => x.id === en.batchId);
  // Astra B10：若本期已冻结退出计划或正在执行拆池撤押，严禁切换撤出状态！
  const exOpChk = await kvGetJsonStrict(kv, K_EXIT_ACTIVE_OP + en.batchId, "期次拆池在途锁");
  if (!exOpChk.ok) return J({ ok: false, error: exOpChk.error }, 503);
  if (!exOpChk.missing && exOpChk.data) {
    let exActive = exOpChk.data.status !== "prepared" || Date.now() < Number(exOpChk.data.expiresAt || 0);
    // Astra R12 B2：若在途锁仍为已过期 prepared，必须同步核查按 planId 落盘的主计划是否已进入 executing（防部分写断点后允许取消退出申请）！
    if (!exActive && exOpChk.data.planId) {
      const epMainChk = await kvGetJsonStrict(kv, K_EXIT_PLAN + exOpChk.data.planId, "核验拆池主计划");
      if (!epMainChk.ok) return J({ ok: false, error: epMainChk.error }, 503);
      if (epMainChk.data && epMainChk.data.status === "executing") exActive = true;
    }
    if (exActive) {
      return J({ ok: false, code: "EXIT_IN_PROGRESS", error: "🚨 本期已进入撤池结算冻结/执行阶段，暂不可变更撤出申请状态，请待本轮结算完成后刷新！" }, 409);
    }
  }

  if (cancel) {
    if (en.status !== "exit_requested") return J({ ok: false, error: "当前份额不在撤出队列中" }, 400);
    en.status = "active";
    en.exitReqAt = 0;
  } else {
    if (en.status !== "active") return J({ ok: false, error: "当前份额状态不可申请撤出" }, 400);
    // Astra R8 B8：强制核验期次已完整提交进入 active 且存在有效 unlockAt 并已到期，杜绝发车 Stage 2->3 期间提前挂撤出！
    if (!bt || bt.status !== "active" || !(Number(bt.unlockAt) > 0)) {
      return J({ ok: false, code: "BATCH_NOT_READY_FOR_EXIT", error: "该期次发车尚未完全确认或缺少锁定期记录，暂不可申请撤出" }, 409);
    }
    if (Date.now() < Number(bt.unlockAt)) {
      return J({ ok: false, error: "尚未满最少锁定期（" + (bt.lockDays || 30) + " 天），到期后可随时申请撤出" }, 400);
    }
    en.status = "exit_requested";
    en.exitReqAt = Date.now();
  }

  // 只写自己那一行，不碰整张份额表
  try { await saveExitReq(env, entryId, a, !cancel); } catch (e) { return J({ ok: false, error: "没有登记上，请过几秒再点一次" }, 503); }
  if (!cancel) {
    try {
      // 到期那天一下子几十上百个人：一期六小时只提醒一次，总数在后台看
      await alertOwner(env, kv, "lpmatch:exitreq:" + en.batchId, 21600, "📤 撮合 LP 撤出排期：" + (bt ? bt.title : en.batchId) + " 客户 " + a.slice(0, 8) + "…（" + en.amtNum + " " + en.tokenSym + "），将在下一次 3 天结算日统一撤池退单币。", "#/lpmatch/admin", true);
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

  const blStrictTg = await loadBlacklistMapStrict(kv);
  if (!blStrictTg.ok) return J({ ok: false, error: blStrictTg.error }, 503);
  const blMap = blStrictTg.map;
  const blHit = getRefundBlockInfo(a, blMap);
  if (blHit) {
    try { await alertOwner(env, kv, "lpmatch:blrf:" + a, 1800, "🚨 拦截被盗/黑名单地址尝试" + (cancel ? "撤销退款" : "申请退款") + "：" + a + "（份额 " + entryId + "）— " + blHit.reason, "#/lpmatch/admin", false); } catch (e) {}
    return J({ ok: false, code: "BLACKLISTED_ADDR", error: blockedUserError(blHit) }, 403);
  }

  const [btResTg, enResTg, pyResTg, rfLedTg, payLedTg] = await Promise.all([
    kvGetArrayStrict(kv, K_BATCHES, "期次表"),
    kvGetArrayStrict(kv, K_ENTRIES, "份额表"),
    kvGetArrayStrict(kv, K_PAYOUTS, "打款表"),
    loadRfLedgerStrict(kv),
    loadPayLedgerStrict(kv)
  ]);
  if (!btResTg.ok || !enResTg.ok || !pyResTg.ok || !rfLedTg.ok || !payLedTg.ok) {
    return J({ ok: false, error: btResTg.error || enResTg.error || pyResTg.error || rfLedTg.error || payLedTg.error }, 503);
  }
  const batches = btResTg.data;
  let entries = enResTg.data;
  const payouts = pyResTg.data;
  const rfLedger = rfLedTg;
  const payLedger = payLedTg;
  const chain = isAddr(cfg.vault) ? await readVaultChain(cfg.vault).catch(() => null) : null;
  const mg = await mergePendingEntries(kv, batches, entries, chain, cfg);
  if (!mg || !mg.ok) {
    return J({ ok: false, error: (mg && mg.error) || "合并待入账份额暂时繁忙，请 3 秒后重试" }, 503);
  }
  entries = mg.entries;
  entries = reconcileEntriesWithRefundLedger(entries, rfLedger).entries;
  const prcRf = reconcileWithPayLedger(entries, payouts, payLedger, null, rfLedger);
  entries = prcRf.entries;
  if (!cancel && (prcRf.conflicts || []).some((c) => !c.user || low(c.user) === a)) {
    return J({ ok: false, code: "LEDGER_CONFLICT", error: "账户分红/复投账本存在待核查差异，已暂缓发车前退款申请并通知站长对账！" }, 409);
  }

  const rootOf = (e) => (e && e.rootEntryId ? String(e.rootEntryId) : String((e && e.id) || "").replace(/-M\d+$/, ""));
  const wantBase = String(entryId || "").replace(/-M\d+$/, "");
  let target = entries.find((x) => x && x.id === entryId) || entries.find((x) => x && (rootOf(x) === entryId || rootOf(x) === wantBase) && low(x.user) === a);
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
  if (bt && isBatchLaunchPlanActive(bt, nowMs)) {
    return J({ ok: false, code: "BATCH_LAUNCH_LOCKED", error: "🚀 本期已冻结发车计划，发车核销或作废计划前暂不允许切换退款状态！" }, 409);
  }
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
    // 撤销退款前强制全链路链上核验：已打款锁、V2 链上已执行、永久账本或链上已有专户退币一律拦截，绝不允许退完又恢复拼车！
    const audit = await auditEntryForRefund(kv, cfg, target, batches, entries, payouts, rfLedger, { forCancel: true, requireScan: true, payLedger });
    if (!audit.ok) return J({ ok: false, code: audit.code, error: audit.error }, audit.status || (audit.code === "RPC_FAIL" || audit.code === "SCAN_UNAVAILABLE" ? 502 : (audit.code === "ALREADY_EXECUTED_ONCHAIN" || audit.code === "PAYOUT_LOCKED" || audit.code === "BATCH_LAUNCH_LOCKED" ? 409 : 400)));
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
    const targetRoot = target.rootEntryId ? String(target.rootEntryId) : rootOf(target);
    const siblings = entries.filter((x) => {
      if (!x || x.status !== "queued" || low(x.user) !== a) return false;
      if (target.reinvestId && x.reinvestId) return String(x.reinvestId) === String(target.reinvestId);
      if (txL && txL !== "reinvest-compound" && low(x.depositTx) === txL) return true;
      return rootOf(x) === targetRoot;
    });
    // Astra R10 B2：在任何同源求和、合并或删除之前，先用共用严格校验函数检查目标份额及全部兄弟份额的原始 amtWei，发现任一损坏立即拦截并完整保留原始凭证！
    const checkTargets = siblings.length ? siblings : [target];
    for (const s of checkTargets) {
      const wChk = validateStrictPositiveWei(s && s.amtWei);
      if (!wChk.ok) {
        return J({
          ok: false,
          code: "CORRUPT_ENTRY_PRINCIPAL",
          entryId: String((s && s.id) || ""),
          error: "🚨 检测到同源份额 " + String((s && s.id) || "?") + " 的本金字段 amtWei 损坏，已拦截退款申请并完整保留所有原始凭证，请人工对账！"
        }, 409);
      }
    }
    let mergedCandidate = target;
    let sumW = validateStrictPositiveWei(target.amtWei).wei, sumDai = Number(target.sideDaiAtJoin) || 0, minAt = Number(target.depositAt) || 0;
    let mergedPrimary = target;
    let mergedEntryId = target.id;
    if (siblings.length > 1) {
      // Astra R8 B13：同源合并必须核验全部兄弟份额均无 disputeHold，严禁合并丢掉争议挂起！
      if (siblings.some((s) => s && s.disputeHold)) {
        return J({ ok: false, code: "DISPUTE_HOLD", error: "⏸ 同笔资金存在处于争议暂缓核实期的片段，暂不支持自助申请退款，请联系客服！" }, 409);
      }
      // 检查所有同源拆出兄弟片段所属期次均未冻结发车计划，且无任何在途/已执行退款状态
      for (const s of siblings) {
        const sBt = batches.find((x) => x && x.id === s.batchId);
        if (sBt && isBatchLaunchPlanActive(sBt, nowMs)) {
          return J({ ok: false, code: "BATCH_LAUNCH_LOCKED", error: "🚀 同笔资金在 " + sBt.id + " 的拆出片段已冻结发车计划，请等待发车完成或计划作废后再申请退回！" }, 409);
        }
      }
      const sibIds = siblings.map((s) => s.id);
      const sibStR = await loadRfStatesStrict(kv, sibIds);
      if (!sibStR.ok) return J({ ok: false, error: sibStR.error }, 503);
      for (const sid of sibIds) {
        const sst = sibStR.map[sid];
        if (sst && (sst.state === "refunded" || isRfLockBlocking(sst, nowMs))) {
          return J({ ok: false, code: "PAYOUT_LOCKED", error: "该笔资金的拆出片段（" + sid + "）已在退款处理或已退完，严禁合并重申！" }, 409);
        }
      }
      if (isAddr(cfg.batchSenderV2)) {
        const sibV2 = await queryV2ExecutedBatch(cfg.batchSenderV2, cfg.vault, sibIds.map((sid) => refundOrderId(sid)));
        if (!sibV2.ok) return J({ ok: false, error: sibV2.error }, 502);
        if (sibV2.anyExecuted) {
          return J({ ok: false, code: "ALREADY_EXECUTED_ONCHAIN", error: "🚨 链上 V2 合约证实该笔资金的拆出片段已执行退币，严禁重复申请！" }, 409);
        }
      }
      sumW = 0n; sumDai = 0;
      for (const s of siblings) {
        sumW += validateStrictPositiveWei(s.amtWei).wei;
        sumDai += Number(s.sideDaiAtJoin) || 0;
        if (Number(s.depositAt) > 0 && (!minAt || Number(s.depositAt) < minAt)) minAt = Number(s.depositAt);
      }
      const sibSet = new Set(siblings);
      const otherIds = new Set(entries.filter((x) => x && !sibSet.has(x) && x.id).map((x) => x.id));
      // 严禁把已被其它活跃/已退份额占用的 rootEntryId 覆写为合并后的主键 id，杜绝全表主键碰撞！
      const rootFree = !otherIds.has(targetRoot);
      mergedPrimary = (rootFree && siblings.find((s) => s.id === targetRoot)) || siblings.find((s) => !otherIds.has(s.id)) || siblings[0];
      mergedEntryId = rootFree ? targetRoot : (!otherIds.has(mergedPrimary.id) ? mergedPrimary.id : randId("EN"));
      const dec = Number(mergedPrimary.tokenDec) || 18;
      mergedCandidate = {
        ...mergedPrimary,
        id: mergedEntryId,
        rootEntryId: targetRoot,
        amtWei: sumW.toString(),
        amtNum: dec === 9 ? Math.floor(toDec(sumW, 9) * 100) / 100 : r6(toDec(sumW, dec)),
        sideDaiAtJoin: Math.round(sumDai * 100) / 100,
        depositAt: minAt
      };
    }

    const audit = await auditEntryForRefund(kv, cfg, mergedCandidate, batches, entries, payouts, rfLedger, { forCancel: false, requireScan: true, payLedger });
    if (!audit.ok) return J({ ok: false, error: audit.error }, audit.code === "RPC_FAIL" || audit.code === "SCAN_UNAVAILABLE" ? 502 : 400);
    if (!audit.canSendNewTx) {
      const custMsg = audit.blockCode === "UNRECORDED_ONCHAIN_OUT"
        ? "链上检测到专户已向您的钱包退回过该币种，为防重复退款已拦截，请先到中文账本核对入账记录！"
        : audit.blockReason;
      return J({ ok: false, error: custMsg }, 400);
    }

    if (siblings.length > 1) {
      const dec = Number(mergedPrimary.tokenDec) || 18;
      mergedPrimary.id = mergedEntryId;
      mergedPrimary.rootEntryId = targetRoot;
      mergedPrimary.amtWei = sumW.toString();
      mergedPrimary.amtNum = dec === 9 ? Math.floor(toDec(sumW, 9) * 100) / 100 : r6(toDec(sumW, dec));
      mergedPrimary.sideDaiAtJoin = Math.round(sumDai * 100) / 100;
      mergedPrimary.depositAt = minAt;
      mergedPrimary.status = "refund_requested";
      mergedPrimary.refundReqAt = nowMs;
      mergedPrimary.refundToggleCount = prevCount + 1;
      mergedPrimary.lastRefundToggleAt = nowMs;
      const dropSet = new Set(siblings.filter((s) => s !== mergedPrimary));
      entries = entries.filter((x) => !dropSet.has(x));
      target = mergedPrimary;
    } else {
      target.status = "refund_requested";
      target.refundReqAt = nowMs;
      target.refundToggleCount = prevCount + 1;
      target.lastRefundToggleAt = nowMs;
    }
  }

  const obRfTg = await loadPendingVaultObligationsStrict(kv, payouts, { allowDegradedRebalance: true });
  const reb = rebalanceQueuedAil(
    batches,
    entries,
    chain,
    cfg,
    buildRebalanceOpts(obRfTg.ok ? obRfTg.payouts : payouts, rfLedger, obRfTg.ok ? obRfTg.prepStatesMap : null, 0n, { balanceUnavailable: !obRfTg.ok || obRfTg.balanceUnavailable })
  );
  if (reb.summary && reb.summary.balanceCheckCode === "CORRUPT_ENTRY_PRINCIPAL") {
    return J({ ok: false, code: "CORRUPT_ENTRY_PRINCIPAL", error: reb.summary.balanceCheckError || "🚨 份额表存在本金字段损坏，已拦截写入！" }, 409);
  }
  await kv.put(K_ENTRIES, JSON.stringify(trimEntries(reb.entries, obRfTg.ok ? obRfTg.pendingExitEntryIds : null)));

  if (cancel) {
    try {
      await alertOwner(env, kv, "lpmatch:rfcan:" + target.id, 1800, "✅ LP 拼车客户已撤销退款（恢复拼车）：" + (bt ? bt.title : target.batchId) + " 客户 " + a.slice(0, 8) + "… 撤销退回 " + target.amtNum + " " + target.tokenSym + "（份额 " + target.id + "），请勿再为其打款！", "#/lpmatch/admin", true);
    } catch (e) {}
    try {
      await pushInbox(kv, a, "sys", "✅ 已撤销退款申请（" + target.amtNum + " " + target.tokenSym + "，份额 " + target.id + "）：该笔份额已恢复正常排队拼车，将按规则统一发车上池。", "#/lpmatch");
    } catch (e) {}
  } else {
    try {
      await alertOwner(env, kv, "lpmatch:rfreq:" + target.id, 1800, "↩️ LP 拼车发车前退款申请（链上核验通过）：" + (bt ? bt.title : target.batchId) + " 客户 " + a.slice(0, 8) + "… 申请退回 " + target.amtNum + " " + target.tokenSym + "（份额 " + target.id + "），已移出发车池，请到后台多重核验后退回。", "#/lpmatch/admin", false);
    } catch (e) {}
    try {
      await pushInbox(kv, a, "sys", "↩️ 已登记发车前退回申请（" + target.amtNum + " " + target.tokenSym + "，份额 " + target.id + "）：该笔资金已锁定不参与发车，将在本期 1 天处理期内原路退回至你的钱包（专户打款前随时可点「撤销退款」恢复拼车）。", "#/lpmatch");
    } catch (e) {}
  }
  return J({ ok: true, entry: target, matchSummary: reb.summary });
}

// 一笔交易最多装几单，跟着付款通道走：V2 订单防重合约是 100（合约自己的上限）；旧 V1 合约 / 直转仍是 25 笔退款、10 笔打款
function batchCapsOf(cfg) {
  const c = cfg && isAddr(cfg.batchSenderV2) ? BATCH_TRANSFER_V2 : BATCH_TRANSFER;
  return { refund: c.maxChunk, payout: c.maxPayoutChunk };
}
// 登记广播、核销、解锁时一律按最大的收：当时发得出去的，事后就一定核销得了，不会因为中途换了通道卡在半路
// 香港中转 60 秒就断线。锁单查账查到这会儿才完，页面多半马上就要收到「超时」了：干脆一把锁也不写，让页面重来
const LOCK_TOO_LATE_MS = 50000;
// 查账可能要几十秒：写锁前把逐单状态再读一遍，这段时间里被别的窗口锁了、发了或核销了就停下，绝不盖掉别人的
const lockMoved = (again, first, ids) => !again.ok ? { ok: false, error: again.error } : ids.some((id) => JSON.stringify(again.map[id] || null) !== JSON.stringify(first[id] || null)) ? { ok: false, code: "LOCK_RACE", error: "🚨 查账的时候，这批里有单子被另一个窗口锁走或发掉了。这边没有锁单、也没有发币，请刷新页面核对后再来！" } : null;
const lockTooLate = (t0) => Date.now() - t0 > LOCK_TOO_LATE_MS ? { ok: false, code: "LOCK_TOO_LATE", error: "这次查账太慢（超过 " + LOCK_TOO_LATE_MS / 1000 + " 秒），没有锁单，也没有发币。请再点一次，或少勾一些" } : null;
const BATCH_MAX_ANY = Math.max(BATCH_TRANSFER.maxChunk, BATCH_TRANSFER.maxPayoutChunk, BATCH_TRANSFER_V2.maxChunk, BATCH_TRANSFER_V2.maxPayoutChunk);

// 站内信后台异步推送（仅在全部资金状态与封口键落盘后调用，绝不阻塞 HTTP 响应导致 504 假超时）
async function fireInboxBg(runBg, kv, pairs) {
  if (!kv || !Array.isArray(pairs) || pairs.length === 0) return;
  const capped = pairs.slice(0, 2 * BATCH_MAX_ANY); // 一批最多 100 单，每单一条；留一倍余量
  const work = pushMany(kv, capped, "sys", "#/lpmatch").catch(() => {});
  if (typeof runBg === "function") {
    try { runBg(work); } catch (e) {}
    return;
  }
  await work;
}

// 4. 管理员 / 专户工作台动作
async function handleAdmin(env, kv, cfg, b, hdrKey, runBg) {
  const auth = await verifyAdmin(env, kv, cfg, b, hdrKey);
  if (!auth.ok) return J({ ok: false, error: auth.error }, 403);

  const act = b.action;

  // 4.1 绑定/修改专户与默认参数（支持绑定 .ailgns / .lgns 官方主域名并做链上双向核验）
  if (act === "set_config") {
    const rawVault = b.vault !== undefined ? low(String(b.vault).trim()) : cfg.vault;
    const leader = b.leader !== undefined ? low(String(b.leader).trim()) : cfg.leader;
    const operator = b.operator !== undefined ? low(String(b.operator).trim()) : cfg.operator;
    if (rawVault && !isAddr(rawVault)) return J({ ok: false, error: "专户普通地址格式不对（需 0x 开头 42 位）" }, 400);
    if (leader && !isAddr(leader)) return J({ ok: false, error: "提供方地址格式不对" }, 400);
    if (operator && !isAddr(operator)) return J({ ok: false, error: "运营地址格式不对" }, 400);
    // Astra R7 B11：先解析最终生效专户地址（含显式清空时 loadCfg 将回退到的 defaultVault），任何清空或切换均强制过完整在途迁移检查！
    const vault = rawVault;
    const effectiveVault = rawVault || low(LPMATCH.defaultVault || "");
    const vaultChangingOrClearing = Boolean(isAddr(cfg.vault) && (!rawVault || effectiveVault !== low(cfg.vault)));
    if (vaultChangingOrClearing) {
      const [btCfgR, enCfgR, pyCfgR, payBcR, rfBcR, exOpKeysCfg] = await Promise.all([
        kvGetArrayStrict(kv, K_BATCHES, "期次表"),
        kvGetArrayStrict(kv, K_ENTRIES, "份额表"),
        kvGetArrayStrict(kv, K_PAYOUTS, "打款表"),
        loadPendingPayBroadcasts(kv).catch(() => null),
        loadPendingRfBroadcasts(kv).catch(() => null),
        listKvKeysPaged(kv, K_EXIT_ACTIVE_OP, 200)
      ]);
      if (!btCfgR.ok || !enCfgR.ok || !pyCfgR.ok || payBcR === null || rfBcR === null || !exOpKeysCfg.ok) {
        return J({ ok: false, error: "读取专户在途状态失败，已拒绝更换或清空专户地址" }, 503);
      }
      const obCfg = await loadPendingVaultObligationsStrict(kv, pyCfgR.data);
      if (!obCfg.ok) return J({ ok: false, code: obCfg.code || "", error: "读取专户待付负债失败，已拒绝更换或清空专户地址：" + obCfg.error }, obCfg.status || 503);
      const hasLiveB = btCfgR.data.some((x) => x && (x.status === "open" || x.status === "active" || isBatchLaunchPlanActive(x)));
      const hasLiveE = enCfgR.data.some((x) => {
        if (!x) return false;
        if (x.status === "queued" || x.status === "refund_requested" || x.status === "active" || x.status === "exit_requested" || x.status === "reinvest_pending") return true;
        if (x.status === "exited" && x.fullPrincipalSettled !== true && !x.returnTx) return true;
        return false;
      });
      // Astra R8 B17：已退出/已退款份额若仍存在未领取分红（earnedAil > paidAil）或精度损坏，同样属于未结清客户负债，严禁更换或清空专户！
      const hasUnpaidReward = enCfgR.data.some((x) => {
        if (!x) return false;
        const em = toMicro(x.earnedAil || 0);
        const pm = toMicro(x.paidAil || 0);
        return em === null || pm === null || em > pm;
      });
      const hasPendP = obCfg.payouts.some((x) => x && x.status === "requested") || obCfg.prepReinvWei > 0n;
      const hasActiveExOp = exOpKeysCfg.keys.length > 0;
      if (hasLiveB || hasLiveE || hasUnpaidReward || hasPendP || hasActiveExOp || payBcR.length > 0 || rfBcR.length > 0) {
        return J({ ok: false, code: "VAULT_CHANGE_BLOCKED", error: "🚨 当前仍存在在途期次、份额、未结清退出本金、未领取分红收益、待打款或未核销广播交易，严禁更换或清空资金专户地址（防 V2/账本执行域割裂）！" }, 409);
      }
    }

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
      batchSenderV2: cfg.batchSenderV2 || "",
      ...(Array.isArray(cfg.prevBatchSendersV2) && cfg.prevBatchSendersV2.length ? { prevBatchSendersV2: cfg.prevBatchSendersV2 } : {}),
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

    // Astra R8 B18：严格读取期次/份额/打款表并使用 trimBatches，永久保留全部开放/活跃/冻结及被引用的期次！
    const [btResCb, enResCb, pyResCb] = await Promise.all([
      kvGetArrayStrict(kv, K_BATCHES, "期次表"),
      kvGetArrayStrict(kv, K_ENTRIES, "份额表"),
      kvGetArrayStrict(kv, K_PAYOUTS, "打款表")
    ]);
    if (!btResCb.ok || !enResCb.ok || !pyResCb.ok) {
      return J({ ok: false, error: btResCb.error || enResCb.error || pyResCb.error }, 503);
    }
    const batches = btResCb.data;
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
    await kv.put(K_BATCHES, JSON.stringify(trimBatches(batches, enResCb.data, pyResCb.data)));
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

  // 4.3b 用专户钱包里已有的余额一键计入某期拼车（Astra R8 B10/B11/B12：strict b.user 与签名规范化一致 + prepared 先落盘 + entries.opId 查重 + rpcFailed 熔断！）
  if (act === "vault_fill_side") {
    const rsLkVf = await checkResyncLockBusy(kv);
    if (!rsLkVf.ok) return J({ ok: false, error: rsLkVf.error }, 503);
    if (rsLkVf.busy) return J({ ok: false, code: "RESYNC_IN_PROGRESS", error: rsLkVf.error }, 409);
    const batchId = String(b.batchId || "").trim();
    const side = b.side === "tokB" ? "tokB" : "ail";
    const amtNum = Number(b.amt) || 0;
    const opId = String(b.opId || "").trim().slice(0, 64);
    if (!batchId || !(amtNum > 0)) return J({ ok: false, error: "请输入有效的投入数量" }, 400);
    if (!isAddr(cfg.vault)) return J({ ok: false, error: "尚未绑定专户地址" }, 400);
    // Astra R8 B12：显式传入 b.user 时先 trim 再严格校验合法地址，非法值直接 400 拒绝，绝不静默回退 leader/vault！
    const hasExplicitUser = b.user !== undefined && b.user !== null && String(b.user).trim() !== "";
    let ownerAddr = low(cfg.leader || cfg.vault);
    if (hasExplicitUser) {
      const trimmedUser = low(String(b.user).trim());
      if (!isAddr(trimmedUser)) {
        return J({ ok: false, code: "INVALID_USER_ADDR", error: "指定的所有者钱包地址格式不合法（须为 0x 开头 42 位地址）" }, 400);
      }
      ownerAddr = trimmedUser;
    }

    let prevOpRec = null;
    if (opId) {
      const prevOpR = await kvGetJsonStrict(kv, K_VFILL_OP + opId, "专户计入幂等键");
      if (!prevOpR.ok) return J({ ok: false, error: prevOpR.error }, 503);
      if (!prevOpR.missing && prevOpR.data && prevOpR.data.entry) {
        prevOpRec = prevOpR.data;
        if (prevOpRec.state === "committed" || !prevOpRec.state) {
          return J({ ok: true, again: true, entry: prevOpRec.entry });
        }
      }
    }

    const [btResVf, enResVf, pyResVf, rfLedVf] = await Promise.all([
      kvGetArrayStrict(kv, K_BATCHES, "期次表"),
      kvGetArrayStrict(kv, K_ENTRIES, "份额表"),
      kvGetArrayStrict(kv, K_PAYOUTS, "打款表"),
      loadRfLedgerStrict(kv)
    ]);
    if (!btResVf.ok || !enResVf.ok || !pyResVf.ok || !rfLedVf.ok) {
      return J({ ok: false, error: btResVf.error || enResVf.error || pyResVf.error || rfLedVf.error }, 503);
    }
    const entries = enResVf.data;
    // Astra R8 B11 + R9 B3：即使上次 K_VFILL_OP 封口失败，先查份额表中已带该 opId 或确定性主键的记录并补齐 committed 封口，绝不双计入！
    if (opId) {
      const detIdChk = "EN-VF-" + (await sha256Hex("vf:" + opId)).slice(0, 12).toUpperCase();
      const existingByOp = entries.find((x) => x && (x.opId === opId || x.id === detIdChk || (Array.isArray(x.opIds) && x.opIds.includes(opId))));
      if (existingByOp) {
        try {
          await kv.put(K_VFILL_OP + opId, JSON.stringify({ v: 2, state: "committed", opId, entry: existingByOp, at: Date.now() }), { expirationTtl: 86400 * 7 });
        } catch (e) {
          return J({ ok: false, partialSync: true, entry: existingByOp, error: "⚠️ 专户计入份额已在表内，但幂等键封口超时，请重试完成封口！" }, 503);
        }
        return J({ ok: true, again: true, entry: existingByOp });
      }
    }
    const obVf = await loadPendingVaultObligationsStrict(kv, pyResVf.data);
    if (!obVf.ok) return J({ ok: false, code: obVf.code || "", error: obVf.error }, obVf.status || 503);
    const batches = btResVf.data;
    const payoutsVf = obVf.payouts;
    const rfLedgerVf = rfLedVf;
    const bt = batches.find((x) => x.id === batchId);
    if (!bt || bt.status !== "open") return J({ ok: false, error: "该期次不在拼车中" }, 400);
    if (isBatchLaunchPlanActive(bt)) {
      return J({ ok: false, code: "BATCH_LAUNCH_LOCKED", error: "🚨 期次 " + bt.id + " 已冻结发车计划，禁止修改专户计入份额！" }, 409);
    }

    const tok = tokenMetaFor(bt.poolId, side);
    const chain = await readVaultChain(cfg.vault);
    if (!chain || !chain.vault || chain.vault.rpcFailed) {
      return J({ ok: false, code: "VAULT_BALANCE_RPC_FAIL", error: "🚨 链上读取专户余额失败（已熔断拦截），请 3 秒后重试！" }, 502);
    }
    const curEnriched = enrichBatch(bt, entries, chain);
    if (!curEnriched.unlimited) {
      const curFull = side === "ail" ? curEnriched.ailFull : curEnriched.tokBFull;
      const curRem = side === "ail" ? curEnriched.ailRemainNum : curEnriched.tokBRemainNum;
      if (curFull) return J({ ok: false, error: "本期该端已满额（100%），无需再计入余额" }, 400);
      if (amtNum > curRem + 1e-4) return J({ ok: false, error: "计入数量超出本期剩余额度" }, 400);
    }
    const v = chain.vault;
    const onChainBal = side === "ail" ? v.ailBal : (bt.poolId === "lgns" ? v.lgnsBal : v.glgnsBal);
    const rawBalWeiStr = side === "ail" ? v.ailBalWei : (bt.poolId === "lgns" ? v.lgnsBalWei : v.glgnsBalWei);
    if (!rawBalWeiStr || !/^[0-9]+$/.test(String(rawBalWeiStr))) {
      return J({ ok: false, code: "VAULT_BALANCE_RPC_FAIL", error: "🚨 链上专户余额精度字段缺失，已熔断拦截！" }, 502);
    }
    const scale = Math.pow(10, tok.dec === 9 ? 2 : 6);
    const cleanAmt = Math.floor(amtNum * scale + 1e-9) / scale;
    const amtWei = BigInt(Math.round(cleanAmt * scale)) * (10n ** BigInt(tok.dec - (tok.dec === 9 ? 2 : 6)));
    const onChainBalWei = BigInt(String(rawBalWeiStr));
    // Astra R7 B2/B8 + R8 B9：严格合并 K_PAY_REQ + Exit 阶段 2->3 未落盘本金单 + 准备态复投，非法负债直接 500 熔断绝不放行！
    const extraResW = side === "ail" ? obVf.prepReinvWei : 0n;
    const freeRes = computeVaultFreeTokenWeiStrict(entries, payoutsVf, tok.addr, onChainBalWei, extraResW, cfg.vault);
    if (!freeRes.ok) {
      return J({ ok: false, code: freeRes.code, error: "🚨 " + freeRes.error }, 500);
    }
    const freeBalWei = freeRes.freeWei;
    const freeBal = toDec(freeBalWei, tok.dec);
    if (amtWei <= 0n || amtWei > freeBalWei) {
      return J({ ok: false, code: "INSUFFICIENT_FREE_VAULT_BAL", error: "专户可支配 " + tok.sym + " 不足（链上余 " + onChainBal.toFixed(4) + "，扣除客户本金/未付分红/待付本金及拆池在途负债后可用 " + freeBal.toFixed(6) + "）" }, 400);
    }

    const px = side === "ail" ? chain.ailPx : (bt.poolId === "lgns" ? chain.lgnsPx : chain.glgnsPx);
    let entry = null;
    if (prevOpRec && prevOpRec.state === "prepared" && prevOpRec.entry) {
      const pe = prevOpRec.entry;
      if (pe.batchId !== bt.id || pe.side !== side || String(pe.amtWei) !== amtWei.toString() || low(pe.user) !== ownerAddr) {
        return J({ ok: false, code: "VFILL_OP_MISMATCH", error: "🚨 同一 opId 对应的专户计入参数与上次准备记录不一致，已拦截！" }, 409);
      }
      entry = { ...pe };
    } else {
      const detId = opId ? ("EN-VF-" + (await sha256Hex("vf:" + opId)).slice(0, 12).toUpperCase()) : randId("EN");
      entry = {
        id: detId,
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
        exitedAt: 0,
        ...(opId ? { opId } : {})
      };
      // Astra R8 B11：先写 prepared 操作记录（含确定性 entryId），再落盘 K_ENTRIES，最后严格晋升 committed！
      if (opId) {
        await kv.put(K_VFILL_OP + opId, JSON.stringify({ v: 2, state: "prepared", opId, entry, at: Date.now() }), { expirationTtl: 86400 * 7 });
      }
    }

    if (!entries.some((x) => x && x.id === entry.id)) entries.unshift(entry);
    const reb = rebalanceQueuedAil(batches, entries, chain, cfg, buildRebalanceOpts(payoutsVf, rfLedgerVf, obVf.prepStatesMap));
    if (reb.summary && reb.summary.balanceCheckFailed) {
      return J({ ok: false, code: reb.summary.balanceCheckCode || "BALANCE_CHECK_FAILED", error: "🚨 再平衡严格余额核验失败，已拦截写入！" }, 500);
    }
    await kv.put(K_ENTRIES, JSON.stringify(trimEntries(reb.entries, obVf.pendingExitEntryIds)));
    if (opId) {
      try {
        await kv.put(K_VFILL_OP + opId, JSON.stringify({ v: 2, state: "committed", opId, entry, at: Date.now() }), { expirationTtl: 86400 * 7 });
      } catch (e) {
        return J({ ok: false, partialSync: true, entry, error: "⚠️ 专户计入份额已写入，但幂等键封口超时，请用同一 opId 重试完成封口！" }, 503);
      }
    }
    return J({ ok: true, entry, batch: enrichBatch(bt, reb.entries, chain), matchSummary: reb.summary });
  }

  // 4.3c 撤回专户余额的虚拟计入单（不涉及链上转账，只释放占用额度）
  if (act === "vault_unfill") {
    const rsLkVu = await checkResyncLockBusy(kv);
    if (!rsLkVu.ok) return J({ ok: false, error: rsLkVu.error }, 503);
    if (rsLkVu.busy) return J({ ok: false, code: "RESYNC_IN_PROGRESS", error: rsLkVu.error }, 409);
    const entryId = String(b.entryId || "").trim();
    if (!entryId) return J({ ok: false, error: "缺少记录编号" }, 400);
    const [btResVu, enResVu, pyResVu, rfLedVu] = await Promise.all([
      kvGetArrayStrict(kv, K_BATCHES, "期次表"),
      kvGetArrayStrict(kv, K_ENTRIES, "份额表"),
      kvGetArrayStrict(kv, K_PAYOUTS, "打款表"),
      loadRfLedgerStrict(kv)
    ]);
    if (!btResVu.ok || !enResVu.ok || !pyResVu.ok || !rfLedVu.ok) {
      return J({ ok: false, error: btResVu.error || enResVu.error || pyResVu.error || rfLedVu.error }, 503);
    }
    const obVu = await loadPendingVaultObligationsStrict(kv, pyResVu.data, { allowDegradedRebalance: true });
    if (!obVu.ok) return J({ ok: false, code: obVu.code || "", error: obVu.error }, obVu.status || 503);
    const batches = btResVu.data;
    const entries = enResVu.data;
    const idx = entries.findIndex((x) => x.id === entryId);
    if (idx < 0) return J({ ok: false, error: "找不到这笔记录" }, 404);
    const en = entries[idx];
    if (en.status !== "queued" || en.depositTx !== "vault-balance") {
      return J({ ok: false, error: "仅排队中的专户余额计入单可直接撤回" }, 400);
    }
    const enBt = batches.find((x) => x && x.id === en.batchId);
    let btLockedVu = Boolean(enBt && isBatchLaunchPlanActive(enBt));
    if (!btLockedVu && enBt && enBt.launchPlanId) {
      const lpMainVu = await kvGetJsonStrict(kv, K_LAUNCH_PLAN + enBt.launchPlanId, "核验发车主计划");
      if (!lpMainVu.ok) return J({ ok: false, error: lpMainVu.error }, 503);
      if (lpMainVu.data && lpMainVu.data.status === "executing") btLockedVu = true;
    }
    if (btLockedVu) {
      return J({ ok: false, code: "BATCH_LAUNCH_LOCKED", error: "🚨 该期次已冻结发车计划，禁止撤回专户计入份额！" }, 409);
    }
    entries.splice(idx, 1);
    const chain = isAddr(cfg.vault) ? await readVaultChain(cfg.vault).catch(() => null) : null;
    const reb = rebalanceQueuedAil(batches, entries, chain, { ...cfg, autoMatchVault: false }, buildRebalanceOpts(obVu.payouts, rfLedVu, obVu.prepStatesMap, 0n, { balanceUnavailable: obVu.balanceUnavailable }));
    await kv.put(K_ENTRIES, JSON.stringify(trimEntries(reb.entries, obVu.pendingExitEntryIds)));
    return J({ ok: true, removedId: en.id });
  }

  // 4.3d 一键跨池自动撮合：汇总全部排队中的 AiLGNS + 专户空闲余额，按优先顺序（默认 LGNS 优先，余量配 gLGNS）重配各池
  if (act === "auto_match_vault") {
    const rsLkAm = await checkResyncLockBusy(kv);
    if (!rsLkAm.ok) return J({ ok: false, error: rsLkAm.error }, 503);
    if (rsLkAm.busy) return J({ ok: false, code: "RESYNC_IN_PROGRESS", error: rsLkAm.error }, 409);
    if (!isAddr(cfg.vault)) return J({ ok: false, error: "尚未绑定专户地址" }, 400);
    const [btResAm, enResAm, pyResAm, rfLedAm] = await Promise.all([
      kvGetArrayStrict(kv, K_BATCHES, "期次表"),
      kvGetArrayStrict(kv, K_ENTRIES, "份额表"),
      kvGetArrayStrict(kv, K_PAYOUTS, "打款表"),
      loadRfLedgerStrict(kv)
    ]);
    if (!btResAm.ok || !enResAm.ok || !pyResAm.ok || !rfLedAm.ok) {
      return J({ ok: false, error: btResAm.error || enResAm.error || pyResAm.error || rfLedAm.error }, 503);
    }
    const obAm = await loadPendingVaultObligationsStrict(kv, pyResAm.data);
    if (!obAm.ok) return J({ ok: false, code: obAm.code || "", error: obAm.error }, obAm.status || 503);
    const batches = btResAm.data;
    let rawEntries = enResAm.data;
    const openBatches = batches.filter((x) => x.status === "open");
    if (!openBatches.length) return J({ ok: false, error: "当前没有拼车中的期次" }, 400);
    if (openBatches.some((x) => isBatchLaunchPlanActive(x))) {
      return J({ ok: false, code: "BATCH_LAUNCH_LOCKED", error: "🚨 当前有开放期次处于发车冻结计划中，请先完成发车核销或作废计划后再执行一键跨池重配！" }, 409);
    }
    const chain = await readVaultChain(cfg.vault);
    if (!chain || !chain.vault || chain.vault.rpcFailed) {
      return J({ ok: false, code: "VAULT_BALANCE_RPC_FAIL", error: "🚨 链上读取专户余额失败（已熔断拦截），请 3 秒后重试！" }, 502);
    }
    try {
      const mg = await mergePendingEntries(kv, batches, rawEntries, chain, cfg);
      rawEntries = mg.entries;
    } catch (e) {}
    const reb = rebalanceQueuedAil(batches, rawEntries, chain, { ...cfg, autoMatchVault: true }, buildRebalanceOpts(obAm.payouts, rfLedAm, obAm.prepStatesMap));
    if (reb.summary && reb.summary.balanceCheckFailed) {
      return J({ ok: false, code: reb.summary.balanceCheckCode || "BALANCE_CHECK_FAILED", error: "🚨 专户可支配余额严格核验未通过（可能存在损坏负债记录），已拦截写回保护既有份额！" }, 500);
    }
    await kv.put(K_ENTRIES, JSON.stringify(trimEntries(reb.entries, obAm.pendingExitEntryIds)));
    const summary = reb.summary || { priority: cfg.matchPriority || "lgns_first", totalAilNum: 0, autoAddedVaultAil: 0, allocations: [] };
    return J({
      ok: true,
      summary,
      totalAllocatedAil: summary.totalAilNum,
      autoAddedVaultAil: summary.autoAddedVaultAil,
      matchedBatches: summary.allocations
    });
  }

  // 4.4a 退款前链上多重核验并加统一权威互斥锁 K_RF_STATE（单笔与批量完全共用同一权威锁状态机 + 账本冲突拦截 + V2 订单号）
  if (act === "precheck_refund") {
    const entryId = String(b.entryId || "").trim();
    if (!entryId) return J({ ok: false, error: "缺少份额编号" }, 400);
    if (!isAddr(cfg.vault)) return J({ ok: false, error: "尚未绑定专户地址" }, 400);

    const [btResPre1, enResPre1, pyResPre1, rfLedPre1, payLedPre1, blResPre1] = await Promise.all([
      kvGetArrayStrict(kv, K_BATCHES, "期次表"),
      kvGetArrayStrict(kv, K_ENTRIES, "份额表"),
      kvGetArrayStrict(kv, K_PAYOUTS, "打款表"),
      loadRfLedgerStrict(kv),
      loadPayLedgerStrict(kv),
      loadBlacklistMapStrict(kv)
    ]);
    if (!btResPre1.ok || !enResPre1.ok || !pyResPre1.ok || !rfLedPre1.ok || !payLedPre1.ok || !blResPre1.ok) {
      return J({ ok: false, error: btResPre1.error || enResPre1.error || pyResPre1.error || rfLedPre1.error || payLedPre1.error || blResPre1.error }, 503);
    }
    const batches = btResPre1.data;
    let entries = enResPre1.data;
    const payouts = pyResPre1.data;
    const rfLedger = rfLedPre1;
    const payLedger = payLedPre1;
    try {
      const mg = await mergePendingEntries(kv, batches, entries, null, cfg);
      entries = mg.entries;
    } catch (e) {}
    entries = reconcileEntriesWithRefundLedger(entries, rfLedger).entries;
    const prcPre1 = reconcileWithPayLedger(entries, payouts, payLedger, null, rfLedger);
    entries = prcPre1.entries;

    const en = entries.find((x) => x && x.id === entryId);
    if (!en) return J({ ok: false, error: "找不到这笔份额" }, 404);
    if ((prcPre1.conflicts || []).some((c) => !c.user || low(c.user) === low(en.user))) {
      return J({ ok: false, code: "LEDGER_CONFLICT", error: "🚨 账本对账冲突拦截：该账户存在未对账差异，已禁止单笔退款，请先人工核查对账！" }, 409);
    }
    if (en.disputeHold) {
      return J({ ok: false, code: "DISPUTE_HOLD", error: "⏸ 争议暂缓拦截（" + (en.disputeHold.label || "争议待核实") + "）：" + (en.disputeHold.reason || "先不退") + " — 须核实后先点「解除暂缓」再核销！" }, 409);
    }

    const reqAllow7702Del = (b.allowUnknown7702 === true && isAddr(b.allowDelegate)) ? low(b.allowDelegate) : "";
    const audit = await auditEntryForRefund(kv, cfg, en, batches, entries, payouts, rfLedger, {
      forPayout: true,
      requireScan: true,
      ignoreLockToken: b.lockToken || "",
      blacklistMap: blResPre1.map,
      payLedger,
      allowUnknown7702Delegate: reqAllow7702Del
    });
    if (!audit.ok) {
      const stCode = audit.status || (audit.code === "RPC_FAIL" || audit.code === "SCAN_UNAVAILABLE" ? 502 : (audit.code === "BLACKLISTED_ADDR" || audit.code === "MALICIOUS_EIP7702" || audit.code === "UNKNOWN_EIP7702" || audit.code === "MALFORMED_EIP7702" ? 403 : (audit.code === "PAYOUT_LOCKED" || audit.code === "ALREADY_EXECUTED_ONCHAIN" ? 409 : 400)));
      return J({
        ok: false,
        code: audit.code,
        error: audit.error,
        checks: audit.checks || [],
        blockInfo: audit.blockInfo || null,
        eip7702: audit.eip7702 || null,
        customerWaiver: audit.customerWaiver || null
      }, stCode);
    }

    const approvedUnknown7702Del = (
      reqAllow7702Del &&
      audit.eip7702 &&
      audit.eip7702.is7702 &&
      !audit.eip7702.malicious &&
      !audit.eip7702.safe7702 &&
      !audit.entry.isRedirected &&
      low(audit.eip7702.delegate) === reqAllow7702Del
    ) ? reqAllow7702Del : "";

    let lockToken = "";
    const orderId = refundOrderId(en.id);
    const v2SingleAddr = isAddr(cfg.batchSenderV2) ? low(cfg.batchSenderV2) : "";
    const singleChannel = v2SingleAddr ? "v2" : "direct";
    if (audit.canSendNewTx && !b.scanOnly) {
      lockToken = randId("RFL");
      const nowMsLk = Date.now();
      const lockObj = {
        v: 3,
        state: "acquired",
        chainId: 6714,
        vault: low(cfg.vault),
        channel: singleChannel,
        contractAddr: v2SingleAddr,
        entryId: en.id,
        orderId,
        depositTx: low(en.depositTx),
        user: low(en.user),
        refundTo: audit.entry.refundTo,
        tokenAddr: low(en.tokenAddr),
        tokenSym: en.tokenSym,
        tokenDec: Number(en.tokenDec) || 18,
        amtWei: String(en.amtWei),
        maxWei: audit.cap.maxRefundableWei,
        by: auth.by,
        lockedAt: nowMsLk,
        lockToken,
        batchSenderV2: v2SingleAddr,
        ...(approvedUnknown7702Del ? { allowUnknown7702Delegate: approvedUnknown7702Del, allowUnknown7702By: auth.by } : {})
      };
      const puts = [
        kv.put(K_RF_STATE + en.id, JSON.stringify(lockObj), { expirationTtl: LPMATCH.refundLockTtlSec }),
        kv.put(K_RF_LOCK_EN + en.id, JSON.stringify(lockObj), { expirationTtl: LPMATCH.refundLockTtlSec })
      ];
      if (isTx(en.depositTx)) {
        puts.push(kv.put(K_RF_LOCK_TX + low(en.depositTx), JSON.stringify(lockObj), { expirationTtl: LPMATCH.refundLockTtlSec }));
      }
      await Promise.all(puts);
      const vrf = await kvGetJsonStrict(kv, K_RF_STATE + en.id, "单笔退款锁回读");
      if (!vrf.ok || !vrf.data || vrf.data.state !== "acquired" || vrf.data.lockToken !== lockToken) {
        return J({ ok: false, code: "LOCK_RACE", error: "🚨 检测到并发抢锁，已拦截禁止发币，请刷新核对！" }, 409);
      }
    }

    return J({
      ok: true,
      blocked: !audit.canSendNewTx,
      blockCode: audit.blockCode || "",
      blockReason: audit.blockReason || "",
      lockToken,
      orderId,
      channel: singleChannel,
      contractAddr: v2SingleAddr,
      batchSenderV2: v2SingleAddr,
      lockTtlSec: LPMATCH.refundLockTtlSec,
      allowUnknown7702Delegate: approvedUnknown7702Del,
      audit
    });
  }

  // 4.4b 释放单笔退款互斥锁（Fable B1 + Astra B6：V2 广播态解锁必须实证回滚 OR 交易不可再执行——txObj===null 且 nonce已占位或 allowance===0 + pending===latest + isExecuted===false！）
  if (act === "release_refund_lock") {
    const entryId = String(b.entryId || "").trim();
    const lockToken = String(b.lockToken || "").trim();
    const userRejected = b.userRejected === true;
    const forceAudit = b.forceAudit === true || b.forceNonceAudit === true;
    if (!entryId) return J({ ok: false, error: "缺少份额编号" }, 400);
    const [stR, curEnR] = await Promise.all([
      kvGetJsonStrict(kv, K_RF_STATE + entryId, "退款权威状态"),
      kvGetJsonStrict(kv, K_RF_LOCK_EN + entryId, "单笔退款锁")
    ]);
    if (!stR.ok || !curEnR.ok) return J({ ok: false, error: stR.error || curEnR.error }, 503);
    const st = stR.data;
    const cur = curEnR.data;
    if (st) {
      if (st.state === "refunded") return J({ ok: false, code: "ALREADY_REFUNDED", error: "该份额已完成退款核销，不可释放！" }, 409);
      if (lockToken && st.lockToken && st.lockToken !== lockToken) {
        return J({ ok: false, code: "LOCK_MISMATCH", error: "锁凭证不匹配，拒绝释放！" }, 409);
      }
      if (st.state === "broadcasting" || st.state === "broadcasted") {
        const stV2Addr = low(st.contractAddr || st.batchSenderV2 || "");
        const lockUsedV2 = Boolean((st.channel === "v2" || isAddr(stV2Addr)) && isAddr(stV2Addr));
        let revertedConfirmed = false;
        let bcTxObj = null;
        if (st.state === "broadcasted" && isTx(st.refundTx)) {
          let rcChk = null;
          try {
            [rcChk, bcTxObj] = await Promise.all([
              rpc("eth_getTransactionReceipt", [low(st.refundTx)]),
              rpc("eth_getTransactionByHash", [low(st.refundTx)])
            ]);
          } catch (e) {
            return J({ ok: false, error: "读链核验退币交易回执失败，禁止结果未明时解锁！" }, 502);
          }
          if (rcChk && rcChk.status === "0x1") {
            return J({ ok: false, code: "TX_SUCCEEDED", refundTx: low(st.refundTx), error: "🚨 链上证实退币交易已成功！严禁解锁重发，请立即核销！" }, 409);
          }
          if (rcChk && rcChk.status === "0x0") {
            revertedConfirmed = true;
          } else if (!lockUsedV2) {
            return J({ ok: false, code: "TX_STILL_PENDING", refundTx: low(st.refundTx), error: "🚨 退币交易尚无链上回滚确认（非 V2 通道），严禁自动解锁重发！请核对中文账本或贴真实交易核销！" }, 409);
          } else if (bcTxObj !== null) {
            return J({ ok: false, code: "TX_STILL_PENDING", refundTx: low(st.refundTx), error: "🚨 退币交易仍在链上内存池排队（未回滚也未掉出），严禁解锁以防原交易随后出块！" }, 409);
          }
        }
        if (lockUsedV2 && !revertedConfirmed) {
          if (!userRejected && !(forceAudit && (Date.now() - (Number(st.broadcastingAt || st.lockedAt) || 0)) >= 15000)) {
            return J({ ok: false, code: "BROADCAST_UNCERTAIN", error: "退币已进入广播阶段，请等待 15 秒后点「核验 V2 未执行并解锁」或贴交易核销" }, 409);
          }
          const v2Chk = await queryV2ExecutedBatch(stV2Addr, cfg.vault, [st.orderId || refundOrderId(entryId)]);
          if (!v2Chk.ok) return J({ ok: false, error: v2Chk.error }, 502);
          if (v2Chk.anyExecuted) {
            return J({ ok: false, code: "ALREADY_EXECUTED_ONCHAIN", error: "🚨 V2 合约证实该份额已在链上执行退币，严禁解锁重发，请直接核销！" }, 409);
          }
          let curLatest = -1, curPending = -1;
          try {
            const nr = await rpcBatch([
              { method: "eth_getTransactionCount", params: [low(cfg.vault), "latest"] },
              { method: "eth_getTransactionCount", params: [low(cfg.vault), "pending"] }
            ]);
            curLatest = parseInt(nr && nr[0], 16);
            curPending = parseInt(nr && nr[1], 16);
            if (!Number.isInteger(curLatest) || curLatest < 0 || !Number.isInteger(curPending) || curPending < 0) throw new Error("BAD_NONCE");
          } catch (e) {
            return J({ ok: false, error: "读链核验专户 latest/pending nonce 失败，禁止解锁！" }, 502);
          }
          if (curPending !== curLatest) {
            return J({ ok: false, code: "TX_STILL_PENDING", error: "🚨 专户链上 pending/latest nonce 不一致（pending=" + curPending + " !== latest=" + curLatest + "），严禁解锁！" }, 409);
          }
          const nonceConsumed = st.state === "broadcasted" && bcTxObj === null && Number.isInteger(st.verifiedTxNonce) && curLatest > st.verifiedTxNonce;
          if (!nonceConsumed) {
            const alR = await readTokenAllowanceStrict(st.tokenAddr, cfg.vault, stV2Addr);
            if (!alR.ok) return J({ ok: false, error: "读链核验 V2 授权失败：" + alR.error }, 502);
            if (alR.wei > 0n) {
              return J({
                ok: false,
                code: "ALLOWANCE_NONZERO",
                contractAddr: stV2Addr,
                tokenAddr: low(st.tokenAddr || ""),
                tokenSym: st.tokenSym || "TOKEN",
                allowanceWei: alR.wei.toString(),
                error: "🚨 专户对 V2 合约仍有未归零的 " + (st.tokenSym || "代币") + " 授权！为彻底杜绝在途退币交易稍后上链，请先将授权 approve(0) 归零并出块后再解锁！"
              }, 409);
            }
          }
        } else if (!lockUsedV2 && st.state === "broadcasting") {
          return J({ ok: false, code: "BROADCAST_UNCERTAIN", error: "🚨 非 V2 退币已进入广播阶段，严禁无证明直接解锁，请先到中文账本核对或通过统一解锁入口审计！" }, 409);
        }
      }
      await kv.delete(K_RF_STATE + entryId);
      await pruneRfBroadcastIndex(kv, [entryId]).catch(() => {});
    }
    if (cur && (!lockToken || cur.lockToken === lockToken)) {
      const dels = [kv.delete(K_RF_LOCK_EN + entryId).catch(() => {})];
      if (cur.depositTx && isTx(cur.depositTx)) {
        dels.push(kv.delete(K_RF_LOCK_TX + cur.depositTx).catch(() => {}));
      }
      await Promise.all(dels);
    }
    const blLk = await loadBatchLocksStrict(kv, Date.now());
    if (blLk.ok && blLk.map[entryId] && (!lockToken || blLk.map[entryId].lockToken === lockToken)) {
      delete blLk.map[entryId];
      await kv.put(K_RF_BATCH_LOCKS, JSON.stringify(blLk.map)).catch(() => {});
    }
    return J({ ok: true, released: true });
  }

  // 4.4c 管理员协助撤销退款（恢复排队拼车；同样全严格读取 + 强制链上核验无已退/在途广播记录）
  if (act === "admin_cancel_refund") {
    const entryId = String(b.entryId || "").trim();
    if (!entryId) return J({ ok: false, error: "缺少份额编号" }, 400);

    const [btResC, enResC, pyResC, rfLedC, payLedC, blResC] = await Promise.all([
      kvGetArrayStrict(kv, K_BATCHES, "期次表"),
      kvGetArrayStrict(kv, K_ENTRIES, "份额表"),
      kvGetArrayStrict(kv, K_PAYOUTS, "打款表"),
      loadRfLedgerStrict(kv),
      loadPayLedgerStrict(kv),
      loadBlacklistMapStrict(kv)
    ]);
    if (!btResC.ok || !enResC.ok || !pyResC.ok || !rfLedC.ok || !payLedC.ok || !blResC.ok) {
      return J({ ok: false, error: btResC.error || enResC.error || pyResC.error || rfLedC.error || payLedC.error || blResC.error }, 503);
    }
    const batches = btResC.data;
    let entries = enResC.data;
    const payouts = pyResC.data;
    const rfLedger = rfLedC;
    try {
      const mg = await mergePendingEntries(kv, batches, entries, null, cfg);
      entries = mg.entries;
    } catch (e) {}
    entries = reconcileEntriesWithRefundLedger(entries, rfLedger).entries;
    entries = reconcileWithPayLedger(entries, payouts, payLedC, null, rfLedger).entries;

    const en = entries.find((x) => x && x.id === entryId);
    if (!en) return J({ ok: false, error: "找不到这笔份额" }, 404);
    if (en.disputeHold) {
      return J({ ok: false, code: "DISPUTE_HOLD", error: "⏸ 争议暂缓拦截（" + (en.disputeHold.label || "争议待核实") + "）：" + (en.disputeHold.reason || "先不退") + " — 须核实后先点「解除暂缓」再核销！" }, 409);
    }

    const audit = await auditEntryForRefund(kv, cfg, en, batches, entries, payouts, rfLedger, {
      forCancel: true,
      requireScan: true,
      blacklistMap: blResC.map,
      payLedger: payLedC
    });
    if (!audit.ok) {
      return J({ ok: false, code: audit.code, error: audit.error }, audit.status || (audit.code === "RPC_FAIL" || audit.code === "SCAN_UNAVAILABLE" ? 502 : 400));
    }
    if (audit.scan && audit.scan.unrecordedOuts && audit.scan.unrecordedOuts.length > 0) {
      return J({ ok: false, error: "链上检测到专户近期已向该用户转出过未登记的 " + en.tokenSym + "，严禁撤销退款恢复拼车！请先在核验弹窗绑定该笔退币核销。" }, 400);
    }

    en.status = "queued";
    en.refundReqAt = 0;
    en.lastRefundToggleAt = Date.now();
    const chain = isAddr(cfg.vault) ? await readVaultChain(cfg.vault).catch(() => null) : null;
    const obCan = await loadPendingVaultObligationsStrict(kv, payouts, { allowDegradedRebalance: true });
    if (!obCan.ok) return J({ ok: false, code: obCan.code || "", error: obCan.error }, obCan.status || 503);
    const reb = rebalanceQueuedAil(batches, entries, chain, cfg, buildRebalanceOpts(obCan.payouts, rfLedger, obCan.prepStatesMap, 0n, { balanceUnavailable: obCan.balanceUnavailable }));
    await kv.put(K_ENTRIES, JSON.stringify(trimEntries(reb.entries, obCan.pendingExitEntryIds)));
    try {
      await pushInbox(kv, en.user, "sys", "✅ 专户已为你撤销退款申请（" + en.amtNum + " " + en.tokenSym + "，份额 " + en.id + "），该笔份额已恢复正常排队拼车！", "#/lpmatch");
    } catch (e) {}
    return J({ ok: true, entry: en, matchSummary: reb.summary });
  }

  // 4.4d 发车前原路退回单笔拼车（全严格读取 + K_RF_TX_USE 先占位 + K_PAY_BROADCASTS 冲突拦截 + V2 强通道校验 + 广播后拉黑/争议如实记账）
  if (act === "refund_entry") {
    const rsLkRf = await checkResyncLockBusy(kv);
    if (!rsLkRf.ok) return J({ ok: false, error: rsLkRf.error }, 503);
    if (rsLkRf.busy) return J({ ok: false, code: "RESYNC_IN_PROGRESS", error: rsLkRf.error }, 409);
    const entryId = String(b.entryId || "").trim(), refundTx = low(b.refundTx || b.tx || "");
    if (!entryId || !isTx(refundTx)) return J({ ok: false, error: "缺少份额编号或退币交易号" }, 400);
    const [prevRfTxRes, rfTxUseRes, payTxUseChk, payLegacyChk, payLedChk, payBcChk, btResR1, enResR1, pyResR1, rfLedR1, blResR1, rfStR1] = await Promise.all([
      kvGetTextStrict(kv, "lpmatch:rftx:" + refundTx, "退款交易防重键"),
      kvGetJsonStrict(kv, K_RF_TX_USE + refundTx, "退款交易消费键"),
      kvGetJsonStrict(kv, K_PAY_TX_USE + refundTx, "打款交易消费键"),
      kvGetTextStrict(kv, "lpmatch:ptx:" + refundTx, "历史打款交易键"),
      loadPayLedgerStrict(kv),
      loadPendingPayBroadcasts(kv).catch(() => null),
      kvGetArrayStrict(kv, K_BATCHES, "期次表"),
      kvGetArrayStrict(kv, K_ENTRIES, "份额表"),
      kvGetArrayStrict(kv, K_PAYOUTS, "打款表"),
      loadRfLedgerStrict(kv),
      loadBlacklistMapStrict(kv),
      kvGetJsonStrict(kv, K_RF_STATE + entryId, "单笔退款权威状态")
    ]);
    const errR1 = !prevRfTxRes.ok ? prevRfTxRes.error : !rfTxUseRes.ok ? rfTxUseRes.error : !payTxUseChk.ok ? payTxUseChk.error : !payLegacyChk.ok ? payLegacyChk.error
      : !payLedChk.ok ? payLedChk.error : payBcChk === null ? "在途打款广播索引读取失败" : !btResR1.ok ? btResR1.error : !enResR1.ok ? enResR1.error : !pyResR1.ok ? pyResR1.error
      : !rfLedR1.ok ? rfLedR1.error : !blResR1.ok ? blResR1.error : !rfStR1.ok ? rfStR1.error : "";
    if (errR1) return J({ ok: false, error: errR1 }, 503);
    if (isTxUsedInPayoutLedger(refundTx, payLedChk, payTxUseChk.data, payLegacyChk.data) || payBcChk.some((x) => x && isTx(x.payTx) && low(x.payTx) === refundTx)) {
      return J({ ok: false, code: "PAYOUT_TX_REPLAY", error: "🚨 跨账本防重放拦截：该交易哈希已用于分红/本金打款（或在途广播），严禁拿打款交易核销发车前退款！" }, 400);
    }
    const prevRfTxVal = prevRfTxRes.data;
    const prevRfTxUseRec = (!rfTxUseRes.missing && rfTxUseRes.data && typeof rfTxUseRes.data === "object") ? rfTxUseRes.data : null;
    const batches = btResR1.data;
    let entries = enResR1.data;
    const payouts = pyResR1.data;
    const rfLedger = rfLedR1;
    const blMapRf = blResR1.map;
    const curRfSt = rfStR1.data;
    try {
      const mg = await mergePendingEntries(kv, batches, entries, null, cfg);
      entries = mg.entries;
    } catch (e) {}
    const recSingle = reconcileEntriesWithRefundLedger(entries, rfLedger);
    entries = recSingle.entries;
    const prcSingle = reconcileWithPayLedger(entries, payouts, payLedChk, null, rfLedger);
    entries = prcSingle.entries;

    const en = entries.find((x) => x && x.id === entryId);
    if (!en) return J({ ok: false, error: "找不到这笔份额" }, 404);

    // 幂等自愈（Astra B11 + R7 B12）：先反向补齐 rfLedger.byEntry + byTx + K_RF_TX_USE，再按最新权威账本重算份额表，最后全落盘才放锁！
    const prevDoneRec = (curRfSt && curRfSt.state === "refunded") ? curRfSt : (rfLedger.byEntry && rfLedger.byEntry[entryId]);
    if (prevDoneRec && low(prevDoneRec.refundTx) === refundTx) {
      const txLHeal = low(en.depositTx);
      const needPutLedgerHeal = backfillRfLedgerFromStates(rfLedger, refundTx, [en.id], curRfSt ? { [en.id]: curRfSt } : { [en.id]: { ...prevDoneRec, state: "refunded" } });
      entries = reconcileEntriesWithRefundLedger(entries, rfLedger).entries;
      const healedEn = entries.find((x) => x && x.id === entryId) || en;
      const chainHeal = isAddr(cfg.vault) ? await readVaultChain(cfg.vault).catch(() => null) : null;
      const obHealRf1 = await loadPendingVaultObligationsStrict(kv, payouts, { allowDegradedRebalance: true });
      const rebHeal = rebalanceQueuedAil(batches, entries, chainHeal, cfg, buildRebalanceOpts(obHealRf1.ok ? obHealRf1.payouts : payouts, rfLedger, obHealRf1.ok ? obHealRf1.prepStatesMap : null, 0n, { balanceUnavailable: !obHealRf1.ok || obHealRf1.balanceUnavailable }));
      const nextRfUseHeal = {
        refundTx,
        tokenAddr: low(prevDoneRec.tokenAddr || en.tokenAddr),
        tokenSym: prevDoneRec.tokenSym || en.tokenSym,
        records: {
          ...((prevRfTxUseRec && prevRfTxUseRec.records) || {}),
          [en.id]: {
            to: low(prevDoneRec.refundedTo || prevDoneRec.refundTo || prevDoneRec.user || en.user),
            refundedWei: String(prevDoneRec.refundedWei || prevDoneRec.amtWei || en.amtWei),
            orderId: prevDoneRec.orderId || refundOrderId(en.id),
            status: "committed",
            at: prevDoneRec.at || Date.now()
          }
        },
        updatedAt: Date.now()
      };
      const healFails = [];
      const healOps = [
        kv.put(K_RF_TX_USE + refundTx, JSON.stringify(nextRfUseHeal)).catch((e) => { healFails.push("rf_tx_use:" + ((e && e.message) || e)); }),
        kv.put(K_ENTRIES, JSON.stringify(trimEntries(rebHeal.entries))).catch((e) => { healFails.push("entries:" + ((e && e.message) || e)); }),
        kv.put("lpmatch:rftx:" + refundTx, en.id).catch((e) => { healFails.push("rftx:" + ((e && e.message) || e)); }),
        kv.put(K_RF_DONE_EN + en.id, JSON.stringify(prevDoneRec)).catch((e) => { healFails.push("done_en:" + ((e && e.message) || e)); }),
        kv.put(K_RF_STATE + en.id, JSON.stringify({ ...prevDoneRec, v: 2, state: "refunded", orderId: prevDoneRec.orderId || refundOrderId(en.id) })).catch((e) => { healFails.push("rf_st:" + ((e && e.message) || e)); })
      ];
      if (needPutLedgerHeal) {
        healOps.push(kv.put(K_RF_LEDGER, JSON.stringify(rfLedger)).catch((e) => { healFails.push("rf_ledger:" + ((e && e.message) || e)); }));
      }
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
        isTx(txLHeal) ? kv.delete(K_RF_LOCK_TX + txLHeal).catch(() => {}) : Promise.resolve(),
        pruneRfBroadcastIndex(kv, [en.id]).catch(() => {})
      ]);
      return J({ ok: true, healed: true, entry: healedEn });
    }
    if (prevDoneRec && low(prevDoneRec.refundTx) !== refundTx) {
      return J({ ok: false, code: "REFUND_TX_CONFLICT", error: "🚨 冲突拦截：该份额已由另一笔交易（" + String(prevDoneRec.refundTx || "").slice(0, 14) + "…）核销，严禁重复记账！" }, 409);
    }
    if (prevRfTxVal) return J({ ok: false, error: "该笔退币交易已登记过，严禁重复核销！" }, 400);
    if ((prcSingle.conflicts || []).some((c) => !c.user || low(c.user) === low(en.user))) {
      return J({ ok: false, code: "LEDGER_CONFLICT", error: "🚨 账本对账冲突拦截：该账户存在未对账差异，已禁止单笔退款核销，请先人工对账！" }, 409);
    }

    // Fable R7 W3 + Astra R7 B15：若退款已广播上链（K_RF_STATE===broadcasted 且哈希匹配），即使事后新加争议挂起或黑名单，也按链上真实资金流如实记账并标审计告警，杜绝账实割裂！
    const alreadyBroadcastSameTx = Boolean(curRfSt && curRfSt.state === "broadcasted" && isTx(curRfSt.refundTx) && low(curRfSt.refundTx) === refundTx);
    let flaggedDisputeHold = false;
    let flaggedBlacklist = false;
    let blReasonRf = "";
    if (en.disputeHold) {
      if (!alreadyBroadcastSameTx) {
        return J({ ok: false, code: "DISPUTE_HOLD", error: "⏸ 争议暂缓拦截（" + (en.disputeHold.label || "争议待核实") + "）：" + (en.disputeHold.reason || "先不退") + " — 须核实后先点「解除暂缓」再核销！" }, 409);
      }
      flaggedDisputeHold = true;
    }
    const blRfHit = getRefundBlockInfo(en.user, blMapRf);
    let targetTo = alreadyBroadcastSameTx && isAddr(curRfSt.refundTo) ? low(curRfSt.refundTo) : low(en.user);
    let isRedirectedRf = targetTo !== low(en.user);
    let redirectTkRf = "";
    if (blRfHit) {
      const hasSafe = Boolean(
        blRfHit.kind === "stolen" &&
        isAddr(blRfHit.safeRefundTo) &&
        low(blRfHit.safeRefundTo) !== low(en.user) &&
        !getRefundBlockInfo(blRfHit.safeRefundTo, blMapRf)
      );
      if (alreadyBroadcastSameTx) {
        flaggedBlacklist = !hasSafe || targetTo !== low(blRfHit.safeRefundTo);
        blReasonRf = String(blRfHit.reason || "广播后已列入防盗黑名单");
        if (hasSafe && targetTo === low(blRfHit.safeRefundTo)) {
          isRedirectedRf = true;
          redirectTkRf = String(blRfHit.safeRefundTicket || blRfHit.ticketId || "");
        }
      } else {
        if (!hasSafe) {
          return J({ ok: false, code: "BLACKLISTED_ADDR", error: "🚨 安全拦截：该地址已列入防盗黑名单（" + blRfHit.reason + "），严禁执行退款或核销给黑客！" }, 403);
        }
        targetTo = low(blRfHit.safeRefundTo);
        isRedirectedRf = true;
        redirectTkRf = String(blRfHit.safeRefundTicket || blRfHit.ticketId || "");
      }
    }
    if (en.status === "refunded") return J({ ok: false, error: "该份额已完成过原路退款，严禁重复核销！" }, 400);
    if (en.status !== "queued" && en.status !== "refund_requested") return J({ ok: false, error: "仅发车前的拼车份额可原路退回" }, 400);

    const hasMatchingLockRf = Boolean(
      curRfSt && (alreadyBroadcastSameTx || (b.lockToken && curRfSt.lockToken && curRfSt.lockToken === String(b.lockToken)))
    );
    const lockAllow7702Del = (hasMatchingLockRf && isAddr(curRfSt.allowUnknown7702Delegate)) ? low(curRfSt.allowUnknown7702Delegate) : "";
    const reqAllow7702DelRf = (b.allowUnknown7702 === true && isAddr(b.allowDelegate)) ? low(b.allowDelegate) : "";
    if (!alreadyBroadcastSameTx && hasMatchingLockRf && reqAllow7702DelRf && reqAllow7702DelRf !== lockAllow7702Del) {
      return J({ ok: false, code: "DELEGATE_MISMATCH", error: "🚨 放行委托地址与退款锁记录不一致（禁止向普通锁补写 7702 放行），拒绝核销！" }, 409);
    }
    const effAllow7702Del = hasMatchingLockRf ? lockAllow7702Del : reqAllow7702DelRf;
    const effAllow7702Src = effAllow7702Del ? (hasMatchingLockRf ? "precheck_lock_signed" : "manual_bind_signed") : "";
    const effAllow7702By = effAllow7702Del ? (hasMatchingLockRf ? String((curRfSt && curRfSt.allowUnknown7702By) || auth.by || "") : String(auth.by || "")) : "";

    const audit = await auditEntryForRefund(kv, cfg, en, batches, entries, payouts, rfLedger, {
      forPayout: true,
      requireScan: false,
      bindRefundTx: refundTx,
      ignoreLockToken: b.lockToken || "",
      blacklistMap: alreadyBroadcastSameTx ? {} : blMapRf,
      skipPreBroadcastBlocks: alreadyBroadcastSameTx,
      payLedger: payLedChk,
      allowUnknown7702Delegate: effAllow7702Del
    });
    if (!audit.ok) {
      return J({ ok: false, code: audit.code, error: audit.error }, audit.status || (audit.code === "RPC_FAIL" ? 502 : (audit.code === "BLACKLISTED_ADDR" || audit.code === "MALICIOUS_EIP7702" || audit.code === "UNKNOWN_EIP7702" ? 403 : 400)));
    }

    let rc = null, blk = null, rfTxObj = null;
    try {
      [rc, rfTxObj] = await Promise.all([
        rpc("eth_getTransactionReceipt", [refundTx]),
        rpc("eth_getTransactionByHash", [refundTx])
      ]);
      if (rc && rc.status === "0x1" && rc.blockNumber) blk = await rpc("eth_getBlockByNumber", [rc.blockNumber, false]);
    } catch (e) {
      return J({ ok: false, error: "读链核验退币交易及区块时间失败，请 3 秒后重试（不会重复发币）" }, 502);
    }
    if (!rc || rc.status !== "0x1") return J({ ok: false, error: "链上未确认该笔退币交易成功" }, 400);
    if (!rfTxObj || typeof rfTxObj !== "object") {
      return J({ ok: false, code: "TX_OBJ_MISSING", error: "读链缺少完整交易对象（无法核验发送方），请 3 秒后重试！" }, 502);
    }
    if (low(rfTxObj.from) !== low(cfg.vault)) {
      return J({ ok: false, code: "TX_NOT_FROM_VAULT", error: "🚨 该笔退币交易发送方不是官方专户，拒绝核销！" }, 409);
    }
    // Fable W2：退币区块时间缺失严禁吞成 0，直接返回 502 暂停核销！
    const refundBlockAtMs = (blk && blk.timestamp) ? parseInt(blk.timestamp, 16) * 1000 : 0;
    if (!(refundBlockAtMs > 0)) {
      return J({ ok: false, code: "BLOCK_TIME_MISSING", error: "读链获取退币区块时间失败，为防误用历史旧交易已暂停核销，请 3 秒后重试！" }, 502);
    }
    // Astra B7：锁定为 V2 通道的订单必须走对应 V2 合约核销，禁止静默降级为普通直转！
    const lockedV2Single = curRfSt && isRfLockBlocking(curRfSt, Date.now()) && (curRfSt.channel === "v2" || isAddr(curRfSt.batchSenderV2))
      ? low(curRfSt.contractAddr || curRfSt.batchSenderV2)
      : "";
    if (lockedV2Single && low(rfTxObj.to) !== lockedV2Single) {
      return J({ ok: false, code: "CHANNEL_MISMATCH", error: "🚨 该退款单已锁定 V2 防重合约通道（" + lockedV2Single + "），严禁以非 V2 交易核销（防降级双付）！" }, 409);
    }
    const usedV2SingleTx = Boolean(lockedV2Single || (isAddr(cfg.batchSenderV2) && low(rfTxObj.to) === low(cfg.batchSenderV2)));
    const verifyV2ContractSingle = lockedV2Single || low(cfg.batchSenderV2 || "");

    if (curRfSt && curRfSt.state === "broadcasted" && isTx(curRfSt.refundTx) && low(curRfSt.refundTx) !== refundTx) {
      if (!usedV2SingleTx) {
        const repRf = await verifyReplacedBroadcastTx(cfg.vault, curRfSt.refundTx, refundTx, rc, Number.isInteger(curRfSt.verifiedTxNonce) ? curRfSt.verifiedTxNonce : null, curRfSt.vaultNonceBefore);
        if (!repRf.ok) {
          return J({ ok: false, code: "BROADCAST_TX_MISMATCH", error: "🚨 该份额已绑定广播退币交易 " + curRfSt.refundTx.slice(0, 14) + "…，未证实已被同 nonce 替换（" + repRf.reason + "），拒绝改绑！" }, 409);
        }
      }
    }

    const allowFeeDeduct = b.allowFeeDeduct === true;
    const feeNote = allowFeeDeduct ? String(b.feeNote || "").trim().slice(0, 120) : "";
    if (allowFeeDeduct && feeNote.length < 2) {
      return J({ ok: false, error: "扣费差额核销必须填写明确的手续费说明（feeNote）" }, 400);
    }

    const reqWei = toBi(en.amtWei);
    const grossBackWei = sumTransfer(rc, en.tokenAddr, cfg.vault, targetTo);
    // Astra R8 B3：对称 computePayTxUsedByTo —— 允许同一退币单在 K_RF_TX_USE=committing 后因 K_RF_STATE 超时重试恢复自身占位，严禁跨单复用！
    const selfOrderId1 = refundOrderId(en.id);
    let selfMatchSingle = { [en.id]: { to: targetTo, wei: reqWei, orderId: selfOrderId1, requireOrderId: usedV2SingleTx } };
    let feeDeductSelfWei = null;
    if (allowFeeDeduct && prevRfTxUseRec && prevRfTxUseRec.records && prevRfTxUseRec.records[en.id]) {
      const sr = prevRfTxUseRec.records[en.id];
      const srW = toBi(sr.refundedWei || sr.amtWei);
      const ordOk = usedV2SingleTx ? (sr.orderId && low(sr.orderId) === low(selfOrderId1)) : (!sr.orderId || low(sr.orderId) === low(selfOrderId1));
      if (sr.status === "committing" && low(sr.to || sr.refundedTo) === targetTo && ordOk && srW > 0n && srW * 10000n >= reqWei * 5000n && srW <= reqWei) {
        selfMatchSingle = { [en.id]: { to: targetTo, wei: srW, orderId: selfOrderId1, requireOrderId: usedV2SingleTx } };
        feeDeductSelfWei = srW;
      }
    }
    const singleRfUsage = computeRfTxUsedByTo(refundTx, en.tokenAddr, rfLedger, null, curRfSt ? { [en.id]: curRfSt } : null, prevRfTxUseRec, selfMatchSingle);
    const alreadyUsedSingleWei = singleRfUsage.usedByTo[targetTo] || 0n;
    const backWei = grossBackWei > alreadyUsedSingleWei ? (grossBackWei - alreadyUsedSingleWei) : 0n;
    if (feeDeductSelfWei !== null && backWei !== feeDeductSelfWei) {
      return J({ ok: false, code: "RF_SELF_RECOVER_MISMATCH", error: "🚨 扣费退款续跑金额与原占位记录不一致，已熔断请人工对账！" }, 409);
    }
    if (usedV2SingleTx) {
      const expectedV2AmtWei = allowFeeDeduct ? backWei : reqWei;
      const v2Ev = verifyV2OrderTransferredLogs(rc, verifyV2ContractSingle, cfg.vault, en.tokenAddr, [{ id: en.id, orderId: refundOrderId(en.id), to: targetTo, amtWei: expectedV2AmtWei }]);
      if (!v2Ev.ok) {
        return J({ ok: false, code: "V2_ORDER_LOG_MISMATCH", error: "🚨 " + v2Ev.error }, 400);
      }
    }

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
    if (flaggedBlacklist) en.flaggedBlacklist = true;
    if (flaggedDisputeHold) en.flaggedDisputeHold = true;

    const txL = low(en.depositTx);
    const doneEnRec = {
      entryId: en.id,
      orderId: refundOrderId(en.id),
      rootEntryId: en.rootEntryId || en.id,
      ...(en.reinvestId ? { reinvestId: en.reinvestId } : {}),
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
      ...(flaggedBlacklist ? { flaggedBlacklist: true, blReason: blReasonRf } : {}),
      ...(flaggedDisputeHold ? { flaggedDisputeHold: true } : {}),
      ...(effAllow7702Del && audit.eip7702 && audit.eip7702.is7702 && low(audit.eip7702.delegate) === effAllow7702Del ? { allowUnknown7702Delegate: effAllow7702Del, allowUnknown7702Source: effAllow7702Src, allowUnknown7702By: effAllow7702By } : {}),
      at: nowMs
    };
    rfLedger.byEntry[en.id] = doneEnRec;

    let doneTxRec = null;
    if (isTx(txL)) {
      const prevTxR = await kvGetJsonStrict(kv, K_RF_DONE_TX + txL, "入场交易退款防重键");
      if (!prevTxR.ok) return J({ ok: false, error: prevTxR.error }, 503);
      const prevTxRec = prevTxR.data || rfLedger.byTx[txL] || {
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

    const chain = isAddr(cfg.vault) ? await readVaultChain(cfg.vault).catch(() => null) : null;
    const obRf1 = await loadPendingVaultObligationsStrict(kv, payouts, { allowDegradedRebalance: true });
    const reb = rebalanceQueuedAil(batches, entries, chain, cfg, buildRebalanceOpts(obRf1.ok ? obRf1.payouts : payouts, rfLedger, obRf1.ok ? obRf1.prepStatesMap : null, 0n, { balanceUnavailable: !obRf1.ok || obRf1.balanceUnavailable }));

    // 1) 权威落盘顺序（Astra R7 B12 + R8 B3 对称 K_PAY_TX_USE）：
    //    1a) 先写 K_RF_TX_USE=committing 交易消费权威占位键；
    //    1b) 再写逐笔权威状态键 K_RF_STATE（无 TTL）与永久防重账本 K_RF_LEDGER；
    //    2) 派生视图同步时将 K_RF_TX_USE 明确晋升为 committed！
    const nextRfTxUseRecords = {
      ...((prevRfTxUseRec && prevRfTxUseRec.records) || {}),
      [en.id]: { to: targetTo, refundedWei: backWei.toString(), orderId: refundOrderId(en.id), status: "committing", at: nowMs }
    };
    const committedRfTxUseRecords = {
      ...nextRfTxUseRecords,
      [en.id]: { ...nextRfTxUseRecords[en.id], status: "committed" }
    };
    await kv.put(K_RF_TX_USE + refundTx, JSON.stringify({ refundTx, tokenAddr: low(en.tokenAddr), tokenSym: en.tokenSym, records: nextRfTxUseRecords, updatedAt: nowMs }));
    await kvPutAgain(kv, K_RF_STATE + en.id, JSON.stringify({ ...doneEnRec, v: 2, state: "refunded", orderId: refundOrderId(en.id) }));
    await kv.put(K_RF_LEDGER, JSON.stringify(rfLedger));
    if (flaggedBlacklist || flaggedDisputeHold) {
      try {
        await alertOwner(env, kv, "lpmatch:rfpostflag:" + en.id, 1800, "🚨 紧急审计：退款份额 " + en.id + " 已按链上已广播交易 " + refundTx + " 如实核销（" + (flaggedBlacklist ? ("收款人广播后入黑名单:" + blReasonRf) : "") + (flaggedDisputeHold ? " 广播后挂争议" : "") + "），请人工复核处置！", "#/lpmatch/admin", false);
      } catch (e) {}
    }

    // 2) 同步写入派生视图（K_RF_TX_USE 晋升 committed + 份额表 + 交易防重键 + 单笔回执键）；任一失败不释放互斥锁，返回 503 由同一 refundTx 重试自愈
    const syncFails = [];
    const syncOps = [
      kvPutAgain(kv, K_RF_TX_USE + refundTx, JSON.stringify({ refundTx, tokenAddr: low(en.tokenAddr), tokenSym: en.tokenSym, records: committedRfTxUseRecords, updatedAt: nowMs })).catch((e) => { syncFails.push("rf_tx_use:" + ((e && e.message) || e)); }),
      kv.put(K_ENTRIES, JSON.stringify(trimEntries(reb.entries, obRf1.ok ? obRf1.pendingExitEntryIds : null))).catch((e) => { syncFails.push("entries:" + ((e && e.message) || e)); }),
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

    // 3) 全部写入确认后最后释放临时锁与广播索引（保留永久 K_RF_STATE[refunded]）
    const blClean = await loadBatchLocksStrict(kv, Date.now());
    const cleanOps = [
      kv.delete(K_RF_LOCK_EN + en.id).catch(() => {}),
      isTx(txL) ? kv.delete(K_RF_LOCK_TX + txL).catch(() => {}) : Promise.resolve(),
      pruneRfBroadcastIndex(kv, [en.id]).catch(() => {})
    ];
    if (blClean.ok && blClean.map[en.id]) {
      delete blClean.map[en.id];
      cleanOps.push(kv.put(K_RF_BATCH_LOCKS, JSON.stringify(blClean.map)).catch(() => {}));
    }
    await Promise.all(cleanOps);

    try {
      const feePart = feeAmt ? ("（已扣除约定手续费 " + feeAmt + " " + en.tokenSym + "）") : "";
      const msgRf = isRedirectedRf
        ? ("↩️ 你的被盗钱包 LP 拼车份额 " + en.id + " 已按工单 #" + (redirectTkRf || "核实") + " 核验安全退回 " + en.returnAmt + " " + en.tokenSym + feePart + " 至核实新钱包 " + targetTo + "。")
        : ("↩️ 你的撮合 LP 拼车份额 " + en.id + " 已原路退回 " + en.returnAmt + " " + en.tokenSym + feePart + " 至钱包。");
      await pushInbox(kv, targetTo, "sys", msgRf, "#/lpmatch");
    } catch (e) {}
    return J({ ok: true, entry: en });
  }

  // 4.4e 管理员修复滞留 prepared 复投单（持有全局写锁 K_SETTLE_RESYNC_LOCK + 目标用户锁，支持无 K_PAY_STATE 孤立准备单清理）
  if (act === "reconcile_reinvest_prepared") {
    const payoutId = String(b.payoutId || "").trim();
    const rejectIfUnapplied = b.rejectIfUnapplied === true;
    if (!payoutId) return J({ ok: false, error: "缺少复投单号（payoutId）" }, 400);

    const rsLkRecReinv = await checkResyncLockBusy(kv);
    if (!rsLkRecReinv.ok) return J({ ok: false, error: rsLkRecReinv.error }, 503);
    if (rsLkRecReinv.busy) return J({ ok: false, code: "RESYNC_IN_PROGRESS", error: rsLkRecReinv.error }, 409);

    const lockTokRec = randId("RRLK");
    const lockExpRec = Date.now() + 180000;
    let recUserLockKey = "";
    let recUserLockTok = "";
    try {
      await kv.put(K_SETTLE_RESYNC_LOCK, lockTokRec, { expirationTtl: 180 });
      const chkRecLk = await kvGetTextStrict(kv, K_SETTLE_RESYNC_LOCK, "复投修复全局写锁回读");
      if (!chkRecLk.ok || chkRecLk.data !== lockTokRec) {
        return J({ ok: false, code: "RESYNC_LOCK_RACE", error: "检测到并发校准/复投操作，已拦截请重试" }, 409);
      }
      const actRecChk = await kvGetJsonStrict(kv, K_RESYNC_ACTIVE, "在途校准门禁复查");
      if (!actRecChk.ok) return J({ ok: false, error: actRecChk.error }, 503);
      if (!actRecChk.missing && actRecChk.data && actRecChk.data.unlockTx) {
        return J({ ok: false, code: "RESYNC_IN_PROGRESS", error: "🚨 检测到在途分账校准门禁，暂不可执行复投修复！" }, 409);
      }

      const [stR, reqFallbackR, btR, enR, pyR, rfLed, payLed] = await Promise.all([
        kvGetJsonStrict(kv, K_PAY_STATE + payoutId, "复投权威状态"),
        kvGetJsonStrict(kv, K_PAY_REQ + payoutId, "复投准备请求键"),
        kvGetArrayStrict(kv, K_BATCHES, "期次表"),
        kvGetArrayStrict(kv, K_ENTRIES, "份额表"),
        kvGetArrayStrict(kv, K_PAYOUTS, "打款表"),
        loadRfLedgerStrict(kv),
        loadPayLedgerStrict(kv)
      ]);
      if (!stR.ok || !reqFallbackR.ok || !btR.ok || !enR.ok || !pyR.ok || !rfLed.ok || !payLed.ok) {
        return J({ ok: false, error: stR.error || reqFallbackR.error || btR.error || enR.error || pyR.error || rfLed.error || payLed.error }, 503);
      }
      const rec = stR.data;
      // 兜底清理孤立 K_PAY_REQ（无 K_PAY_STATE 的 prepared 复投请求，确认 0 扣账与无生效份额后安全作废清理）
      if (stR.missing || !rec) {
        const orphanReq = (!reqFallbackR.missing && reqFallbackR.data && typeof reqFallbackR.data === "object") ? reqFallbackR.data : null;
        if (!orphanReq || orphanReq.kind !== "reinvest" || orphanReq.status !== "prepared") {
          return J({ ok: false, error: "找不到该复投单权威状态" }, 404);
        }
        const orphUser = low(orphanReq.to || "");
        const entriesOrph = reconcileEntriesWithRefundLedger(enR.data, rfLed).entries;
        let orphAppliedM = 0n;
        for (const e of entriesOrph) {
          if (!e || !e.paidBy || typeof e.paidBy !== "object") continue;
          if (Object.prototype.hasOwnProperty.call(e.paidBy, payoutId)) {
            const pv = e.paidBy[payoutId];
            orphAppliedM += (pv && typeof pv === "object") ? toBi(pv.appliedMicro || 0n) : (toMicro(pv) || 0n);
          }
        }
        const hasLiveOrphEn = enR.data.some((e) => e && (String(e.reinvestId || "") === payoutId || (orphanReq.entryId && e.id === orphanReq.entryId)) && e.status !== "reinvest_pending" && e.status !== "voided");
        if (orphAppliedM > 0n || hasLiveOrphEn) {
          return J({ ok: false, code: "ORPHAN_REQ_HAS_LEDGER_EFFECT", error: "🚨 该缺失状态复投单已在份额表产生扣账或份额记录，禁止自动作废，请人工核查！" }, 409);
        }
        if (!rejectIfUnapplied) {
          return J({ ok: false, code: "MISSING_PAY_STATE_ORPHAN", error: "该复投单仅有孤立准备请求且确认未扣账（applied=0），请点「🧹 清理孤立准备单」（rejectIfUnapplied=true）安全作废！" }, 409);
        }
        const lkOwnOrph = await assertResyncLockOwned(kv, lockTokRec, "", lockExpRec);
        if (!lkOwnOrph.ok) return J({ ok: false, code: lkOwnOrph.code || "", error: lkOwnOrph.error }, lkOwnOrph.status || 409);
        await kv.put(K_PAY_STATE + payoutId, JSON.stringify({
          v: 2,
          state: "rejected_overdraft",
          payoutId,
          kind: "reinvest",
          autoReinvest: orphanReq.autoReinvest === true,
          entryId: orphanReq.entryId || "",
          to: orphUser,
          reinvestClosed: true,
          orphanReqCleaned: true,
          rejectedAt: Date.now(),
          rejectedBy: auth.by
        }));
        await Promise.all([
          orphanReq.entryId ? mergeEntriesFreshAndPut(kv, [], [], null, { removeEntryIds: [orphanReq.entryId] }).catch(() => {}) : Promise.resolve(),
          kv.delete(K_PAY_REQ + payoutId).catch(() => {})
        ]);
        return J({ ok: true, state: "rejected_overdraft", payoutId, orphanReqCleaned: true });
      }
      if (rec.kind !== "reinvest") return J({ ok: false, error: "找不到该复投单权威状态" }, 404);
      const uAddr = low(rec.to);
      if (isAddr(uAddr)) {
        recUserLockKey = K_UCLAIM_LOCK + uAddr;
        const prevRecULk = await kvGetTextStrict(kv, recUserLockKey, "复投修复用户互斥锁");
        if (!prevRecULk.ok) return J({ ok: false, error: prevRecULk.error }, 503);
        if (!prevRecULk.missing && prevRecULk.data) {
          return J({ ok: false, code: "USER_LOCK_BUSY", error: "目标用户当前有并发领取/复投操作进行中，请 3 秒后重试" }, 409);
        }
        recUserLockTok = randId("RRU");
        await kv.put(recUserLockKey, recUserLockTok, { expirationTtl: 120 });
        const verRecULk = await kvGetTextStrict(kv, recUserLockKey, "复投修复用户互斥锁回读");
        if (!verRecULk.ok || verRecULk.data !== recUserLockTok) {
          return J({ ok: false, code: "USER_LOCK_RACE", error: "检测到目标用户并发操作，已拦截请重试" }, 409);
        }
      }
      if (!rejectIfUnapplied && rec.state === "prepared") {
        const legRsRec = await hasPendingLegacyResyncStrict(kv);
        if (!legRsRec.ok) return J({ ok: false, error: legRsRec.error }, 503);
        if (legRsRec.pending) {
          return J({ ok: false, code: "LEGACY_SETTLEMENT_RESYNC_REQUIRED", error: "🚨 存在待校准的历史跨池分账，禁止强行核验入池！请点「↩️ 回滚恢复可领」退回待确认复投，再完成分账校准。" }, 409);
        }
      }
      if (rec.state === "rejected_overdraft") {
        await Promise.all([
          mergeEntriesFreshAndPut(kv, [], [], null, { removeEntryIds: [rec.entryId] }).catch(() => {}),
          kv.delete(K_PAY_REQ + payoutId).catch(() => {})
        ]);
        return J({ ok: true, state: "rejected_overdraft", payoutId });
      }
      // Fable W4 + Astra B12：严禁对非 prepared/paid 状态的复投单复活已退/已裁剪本金份额！
      // 若权威状态已是 paid，仅允许对 K_ENTRIES 中仍然在表且处于 reinvest_pending 的同一份额执行「原地激活（不插入新行）」并补齐派生索引！
      if (rec.state !== "prepared" && rec.state !== "paid") {
        return J({ ok: false, code: "NOT_PREPARED", state: rec.state, error: "🚨 该复投单当前状态为 " + rec.state + "（非准备态），禁止通过修复接口重写或重新插入份额！" }, 409);
      }
      const isPaidPendingHeal = rec.state === "paid";
      const needM = toBi(rec.paidWei || 0n) / (10n ** 12n);
      const entriesNow = reconcileEntriesWithRefundLedger(enR.data, rfLed).entries;
      let appliedM = 0n;
      let hasShortfall = false;
      for (const e of entriesNow) {
        if (!e || low(e.user) !== uAddr || !e.paidBy || typeof e.paidBy !== "object") continue;
        const pv = e.paidBy[payoutId];
        if (pv === undefined) continue;
        if (pv && typeof pv === "object") {
          appliedM += toBi(pv.appliedMicro || 0n);
          if (pv.shortfallMicro && pv.shortfallMicro !== "0") hasShortfall = true;
        } else {
          appliedM += (toMicro(pv) || 0n);
        }
      }
      const rawMatches = enR.data.filter((e) => e && (e.id === rec.entryId || e.rootEntryId === rec.entryId || String(e.reinvestId || "") === payoutId));
      const rawTargetEn = rawMatches.length === 1 ? rawMatches[0] : null;
      const targetEn = entriesNow.find((e) => e && (e.id === rec.entryId || String(e.reinvestId || "") === payoutId));
      const ledgerPrevRec = (payLed.byPayout && typeof payLed.byPayout === "object") ? payLed.byPayout[payoutId] : null;
      let isPaidIndexBackfillOnly = false;
      if (isPaidPendingHeal) {
        if (rejectIfUnapplied) {
          return J({ ok: false, code: "CANNOT_REJECT_PAID", state: "paid", error: "🚨 该复投单权威状态已是 paid，严禁回滚作废，请点「✅ 一键激活入池」原地激活！" }, 409);
        }
        if (rec.reinvestClosed || (ledgerPrevRec && ledgerPrevRec.reinvestClosed)) {
          return J({ ok: false, code: "REINVEST_CLOSED", state: "paid", error: "🚨 该复投单已关闭（reinvestClosed），禁止原地激活！" }, 409);
        }
        if (toBi(rec.shortfallMicro || 0n) > 0n || toBi(rec.dustWei || 0n) > 0n) {
          return J({ ok: false, code: "REINVEST_HAS_SHORTFALL", state: "paid", error: "🚨 该复投单存在未分配差额或尾差，已拦截禁止自动激活！" }, 409);
        }
        const hasLiveQueuedOnly = Boolean(
          rawMatches.length >= 1 &&
          rawMatches.every((x) => x && x.status !== "reinvest_pending" && x.status !== "refunded" && x.status !== "exited" && x.status !== "voided" && low(x.user) === uAddr && !x.returnTx && !x.exitedAt && !(rfLed.byEntry && rfLed.byEntry[x.id])) &&
          (!ledgerPrevRec || !pyR.data.some((p) => p && p.id === payoutId && p.status === "paid"))
        );
        if (hasLiveQueuedOnly) {
          isPaidIndexBackfillOnly = true;
        } else {
          if (rawMatches.length !== 1 || !rawTargetEn || !targetEn || rawTargetEn.status !== "reinvest_pending" || targetEn.status !== "reinvest_pending") {
            return J({ ok: false, code: "NOT_PREPARED", state: rec.state, error: "🚨 该复投单当前状态为 paid 且份额表中不存在唯一待激活的 reinvest_pending 原行，严禁复活或重新插入份额！" }, 409);
          }
          if (
            rawTargetEn.id !== rec.entryId ||
            String(rawTargetEn.reinvestId || "") !== payoutId ||
            low(rawTargetEn.user) !== uAddr ||
            String(rawTargetEn.amtWei || "") !== String(rec.paidWei || "") ||
            Boolean(rfLed.byEntry && rfLed.byEntry[rawTargetEn.id]) ||
            Boolean(rawTargetEn.returnTx || rawTargetEn.exitedAt)
          ) {
            return J({ ok: false, code: "PAID_REINVEST_MISMATCH", state: "paid", error: "🚨 该复投单原行与权威 paid 记录身份/金额/终态校验不一致，已拦截！" }, 409);
          }
        }
        if (hasShortfall || needM <= 0n || appliedM !== needM) {
          return J({ ok: false, code: "PARTIAL_REINVEST_CONFLICT", appliedMicro: appliedM.toString(), needMicro: needM.toString(), error: "🚨 该已提交复投单在份额表中的分红实扣额与权威金额不完全一致，已拦截禁止激活！" }, 409);
        }
        const chkPaidRec = reconcileWithPayLedger(enR.data, pyR.data, payLed, { [payoutId]: rec }, rfLed);
        const hitConf = (chkPaidRec.conflicts || []).find((c) => c && (c.payoutId === payoutId || c.entryId === rec.entryId));
        if (hitConf) {
          return J({ ok: false, code: hitConf.code || "REINVEST_CONFLICT", error: "🚨 复投对账检测到账本冲突（" + (hitConf.code || "CONFLICT") + "），已拦截禁止自动激活！" }, 409);
        }
      } else {
        if (hasShortfall || (appliedM > 0n && appliedM < needM)) {
          return J({ ok: false, code: "PARTIAL_REINVEST_CONFLICT", appliedMicro: appliedM.toString(), needMicro: needM.toString(), error: "🚨 该准备态复投单仅部分扣账或存在差额，已拦截禁止自动晋升，请人工对账！" }, 409);
        }
        if (appliedM === 0n) {
          if (!rejectIfUnapplied) {
            return J({ ok: false, code: "UNAPPLIED_PREPARED", error: "该准备态复投单尚未在份额表扣账（applied=0）。若客户签名已过期且确认放弃，请传 rejectIfUnapplied=true 作废并释放额度！" }, 409);
          }
          const lkOwnRej = await assertResyncLockOwned(kv, lockTokRec, "", lockExpRec);
          if (!lkOwnRej.ok) return J({ ok: false, code: lkOwnRej.code || "", error: lkOwnRej.error }, lkOwnRej.status || 409);
          await kv.put(K_PAY_STATE + payoutId, JSON.stringify({ ...rec, state: "rejected_overdraft", reinvestClosed: true, rejectedAt: Date.now(), rejectedBy: auth.by }));
          await Promise.all([
            mergeEntriesFreshAndPut(kv, [], [], null, { removeEntryIds: [rec.entryId] }).catch(() => {}),
            kv.delete(K_PAY_REQ + payoutId).catch(() => {})
          ]);
          return J({ ok: true, state: "rejected_overdraft", payoutId });
        }
        if (!targetEn) {
          return J({ ok: false, code: "MISSING_REINVEST_ENTRY", error: "🚨 该准备态复投单虽已扣账，但目标份额不在份额表中，请人工核对后再晋升！" }, 409);
        }
      }
      const lkOwnRec1 = await assertResyncLockOwned(kv, lockTokRec, "", lockExpRec);
      if (!lkOwnRec1.ok) return J({ ok: false, code: lkOwnRec1.code || "", error: lkOwnRec1.error }, lkOwnRec1.status || 409);

      const entryFinal = isPaidPendingHeal
        ? (rawTargetEn ? { ...rawTargetEn, status: "queued" } : { id: rec.entryId, status: "queued" })
        : { ...(rec.reinvestEntry || targetEn), status: "queued" };
      const doneRec = isPaidPendingHeal
        ? rec
        : { ...rec, state: "paid", reinvestEntry: entryFinal, committedAt: rec.committedAt || Date.now(), reconciledBy: auth.by };
      if (!isPaidPendingHeal) {
        await kv.put(K_PAY_STATE + payoutId, JSON.stringify(doneRec));
      }
      const pyObj = {
        id: doneRec.payoutId,
        kind: "reinvest",
        entryId: doneRec.entryId,
        rootEntryId: doneRec.rootEntryId || doneRec.entryId,
        reinvestId: doneRec.payoutId,
        to: doneRec.to,
        tokenSym: doneRec.tokenSym || "AiLGNS",
        tokenAddr: doneRec.tokenAddr || LPMATCH.tokens.ailgns.addr,
        tokenDec: doneRec.tokenDec || 18,
        amt: doneRec.paidAmt,
        paidWei: doneRec.paidWei,
        status: "paid",
        reqAt: doneRec.at,
        paidAt: doneRec.at,
        payTx: doneRec.payTx,
        ...(doneRec.autoReinvest ? { autoReinvest: true } : {}),
        note: doneRec.autoReinvest ? "默认自动 0 Gas 分红复投拼车" : "0 Gas 分红复投拼车"
      };
      // 严格先补齐派生索引 K_PAY_LEDGER 与 K_PAYOUTS，全部落盘成功后再原地激活 K_ENTRIES，杜绝部分写入后失去重试入口！
      await Promise.all([
        mergePayLedgerFreshAndPut(kv, [doneRec]),
        mergePayoutsFreshAndPut(kv, [pyObj], [pyObj])
      ]);
      if (!isPaidIndexBackfillOnly) {
        const lkOwnRec2 = await assertResyncLockOwned(kv, lockTokRec, "", lockExpRec);
        if (!lkOwnRec2.ok) return J({ ok: false, code: lkOwnRec2.code || "", error: lkOwnRec2.error }, lkOwnRec2.status || 409);
        const chainRc = isAddr(cfg.vault) ? await readVaultChain(cfg.vault).catch(() => null) : null;
        const obRc = await loadPendingVaultObligationsStrict(kv, pyR.data, { allowDegradedRebalance: true });
        const mgRes = await mergeEntriesFreshAndPut(
          kv,
          [],
          isPaidPendingHeal ? [] : [entryFinal],
          { batches: btR.data, chain: chainRc, cfg, opts: buildRebalanceOpts(obRc.ok ? obRc.payouts : pyR.data, rfLed, obRc.ok ? obRc.prepStatesMap : null, 0n, { balanceUnavailable: !obRc.ok || obRc.balanceUnavailable }) },
          { activateEntryIds: [entryFinal.id], pendingExitEntryIds: obRc.ok ? obRc.pendingExitEntryIds : null }
        );
        const mgList = (mgRes && Array.isArray(mgRes.entries)) ? mgRes.entries : [];
        const stillPendMg = mgList.some((x) => x && (x.id === entryFinal.id || String(x.reinvestId || "") === payoutId) && x.status === "reinvest_pending");
        const hasLiveMg = mgList.some((x) => x && (x.id === entryFinal.id || x.rootEntryId === entryFinal.id || String(x.reinvestId || "") === payoutId) && x.status !== "reinvest_pending" && x.status !== "refunded" && x.status !== "exited" && x.status !== "voided");
        if (stillPendMg || !hasLiveMg) {
          return J({ ok: false, code: "ACTIVATE_NOT_CONFIRMED", error: "⚠️ 份额表并发写入未确认激活，请 3 秒后重试一次！" }, 503);
        }
      }
      let reqCleanupFailed = false;
      try {
        await kv.delete(K_PAY_REQ + payoutId);
      } catch (e) {
        reqCleanupFailed = true;
      }
      return J({ ok: true, state: "paid", payoutId, entryId: entryFinal.id, healedPaidPending: isPaidPendingHeal, indexBackfillOnly: isPaidIndexBackfillOnly, ...(reqCleanupFailed ? { reqCleanupFailed: true } : {}) });
    } finally {
      if (recUserLockKey && recUserLockTok) {
        try { if ((await kv.get(recUserLockKey)) === recUserLockTok) await kv.delete(recUserLockKey); } catch (e) {}
      }
      try { if ((await kv.get(K_SETTLE_RESYNC_LOCK)) === lockTokRec) await kv.delete(K_SETTLE_RESYNC_LOCK); } catch (e) {}
    }
  }

  // 4.5a 发车前不可变冻结配对快照计划（Fable B2 + Astra B2/B5 + Fable W8：整表配平落盘 + 锁期次防漂移 + 查在途/V2退款 + 试算守恒 + 30 分钟有效期）
  if (act === "prepare_launch_plan") {
    const batchId = String(b.batchId || "").trim();
    if (!batchId) return J({ ok: false, error: "缺少期次编号" }, 400);
    if (!isAddr(cfg.vault)) return J({ ok: false, error: "尚未绑定专户地址" }, 400);

    const [btResP, enResP, pyResP, rfLedP, payLedP, chainP] = await Promise.all([
      kvGetArrayStrict(kv, K_BATCHES, "期次表"),
      kvGetArrayStrict(kv, K_ENTRIES, "份额表"),
      kvGetArrayStrict(kv, K_PAYOUTS, "打款表"),
      loadRfLedgerStrict(kv),
      loadPayLedgerStrict(kv),
      readVaultChain(cfg.vault)
    ]);
    if (!btResP.ok || !enResP.ok || !pyResP.ok || !rfLedP.ok || !payLedP.ok) {
      return J({ ok: false, error: btResP.error || enResP.error || pyResP.error || rfLedP.error || payLedP.error }, 503);
    }
    const batches = btResP.data;
    let entries = enResP.data;
    const obP = await loadPendingVaultObligationsStrict(kv, pyResP.data);
    if (!obP.ok) return J({ ok: false, code: obP.code || "", error: obP.error }, obP.status || 503);
    if (!chainP || !chainP.vault || chainP.vault.rpcFailed) {
      return J({ ok: false, code: "VAULT_BALANCE_RPC_FAIL", error: "🚨 链上读取专户余额失败（已熔断拦截），请 3 秒后重试！" }, 502);
    }
    try {
      const mg = await mergePendingEntries(kv, batches, entries, chainP, cfg);
      entries = mg.entries;
    } catch (e) {}

    // 校验全表主键唯一性（绝不允许重复 EN-VLT 或其它主键进入发车！）
    const seenIdsP = new Set();
    for (const e of entries) {
      if (!e || !e.id) continue;
      if (seenIdsP.has(String(e.id))) {
        return J({ ok: false, code: "DUPLICATE_ENTRY_ID", error: "🚨 检测到重复份额主键 " + e.id + "，已暂停发车请先对账清理！" }, 409);
      }
      seenIdsP.add(String(e.id));
    }

    const reinvIdsInEntries = [...new Set(entries.filter((e) => e && e.reinvestId).map((e) => String(e.reinvestId)))];
    const checkStIds = [...new Set([...(obP.reqIds || []), ...reinvIdsInEntries])];
    const stResP = await loadPayStatesStrict(kv, checkStIds);
    if (!stResP.ok) return J({ ok: false, error: stResP.error }, 503);

    entries = reconcileEntriesWithRefundLedger(entries, rfLedP).entries;
    const prcP = reconcileWithPayLedger(entries, obP.payouts, payLedP, stResP.map, rfLedP);
    entries = prcP.entries;

    const bt = batches.find((x) => x && x.id === batchId);
    if (!bt || bt.status !== "open") return J({ ok: false, error: "该期次不是待发车状态" }, 400);
    const nowMsP = Date.now();
    if (isBatchLaunchPlanActive(bt, nowMsP)) {
      return J({ ok: false, code: "LAUNCH_PLAN_ACTIVE", planId: bt.launchPlanId, expiresAt: bt.planExpiresAt, error: "🚨 本期已有生效中的发车冻结计划（" + bt.launchPlanId + "），请先核销完成或作废旧计划！" }, 409);
    }
    const otherActivePlanBt = batches.find((x) => x && x.id !== batchId && isBatchLaunchPlanActive(x, nowMsP));
    if (otherActivePlanBt) {
      return J({ ok: false, code: "OTHER_LAUNCH_PLAN_ACTIVE", otherBatchId: otherActivePlanBt.id, error: "🚨 另一开放期次 " + otherActivePlanBt.id + " 已有生效中的发车冻结计划，为防跨池共享 AiLGNS 总额漂移，请先完成或作废该计划后再冻结本期！" }, 409);
    }

    // 拦截同批次内未落完的 reinvest_pending 准备态份额
    const pendingReinvInBatch = entries.filter((e) => e && e.batchId === batchId && e.status === "reinvest_pending");
    if (pendingReinvInBatch.length > 0) {
      return J({
        ok: false,
        code: "PENDING_REINVEST_IN_BATCH",
        pendingEntries: pendingReinvInBatch.map((e) => ({ id: e.id, reinvestId: e.reinvestId || "", user: low(e.user) })),
        error: "🚨 本期存在 " + pendingReinvInBatch.length + " 笔尚未完成最终确认的准备态复投份额（reinvest_pending），请先点「修复准备态复投」后再发车！"
      }, 409);
    }

    const rebOptsP = buildRebalanceOpts(obP.payouts, rfLedP, { ...(obP.prepStatesMap || {}), ...(stResP.map || {}) });
    const reb = rebalanceQueuedAil(batches, entries, chainP, cfg, rebOptsP);
    if (reb.summary && reb.summary.balanceCheckFailed) {
      return J({ ok: false, code: reb.summary.balanceCheckCode || "BALANCE_CHECK_FAILED", error: "🚨 发车前专户余额严格核验未通过（可能存在损坏负债），已拦截生成发车计划！" }, 500);
    }
    const workEntries = reb.entries;
    const isDispP = buildDisputedEntryMatcher(workEntries);
    const qList = workEntries.filter((e) => e && e.batchId === batchId && e.status === "queued" && !isDispP(e));
    const conflictUsersP = new Set((prcP.conflicts || []).map((c) => c && low(c.user)).filter(Boolean));
    const hasGlobalConflictP = (prcP.conflicts || []).some((c) => c && !c.user);
    if (hasGlobalConflictP || qList.some((e) => conflictUsersP.has(low(e.user)))) {
      return J({ ok: false, code: "LEDGER_CONFLICT", error: "🚨 发车前账本对账检测到冲突，已暂停发车请先人工对账！" }, 409);
    }

    // Astra B5 + Fable B1：检查本期全部排队份额及其同源拆分兄弟份额在全表中的在途退款锁（K_RF_STATE）与 V2 链上已执行状态！
    const srcKeyOf = (e) => (e.rootEntryId ? String(e.rootEntryId) : String(e.id || "").replace(/-M\d+$/, ""));
    const qRootSet = new Set(qList.filter((e) => low(e.depositTx) !== "vault-balance").map(srcKeyOf));
    const qDepTxSet = new Set(qList.map((e) => low(e.depositTx)).filter(isTx));
    const relatedIdsSet = new Set();
    for (const e of workEntries) {
      if (!e || !e.id || low(e.depositTx) === "vault-balance") continue;
      if (qRootSet.has(srcKeyOf(e)) || (isTx(e.depositTx) && qDepTxSet.has(low(e.depositTx)))) {
        relatedIdsSet.add(String(e.id));
      }
    }
    for (const e of entries) {
      if (!e || !e.id || low(e.depositTx) === "vault-balance") continue;
      if (qRootSet.has(srcKeyOf(e)) || (isTx(e.depositTx) && qDepTxSet.has(low(e.depositTx)))) {
        relatedIdsSet.add(String(e.id));
      }
    }
    const relatedIds = Array.from(relatedIdsSet);
    if (relatedIds.length > 0) {
      const rfStP = await loadRfStatesStrict(kv, relatedIds);
      if (!rfStP.ok) return J({ ok: false, error: rfStP.error }, 503);
      for (const rid of relatedIds) {
        const st = rfStP.map[rid];
        if (st && (st.state === "refunded" || isRfLockBlocking(st, nowMsP))) {
          return J({ ok: false, code: "REFUND_IN_FLIGHT", entryId: rid, error: "🚨 份额 " + rid + "（或其同源拆分片段）正处于退款锁/广播/已退状态，严禁进入发车计划，请先核清退款！" }, 409);
        }
      }
      if (isAddr(cfg.batchSenderV2)) {
        const v2RfChkP = await queryV2ExecutedBatch(cfg.batchSenderV2, cfg.vault, relatedIds.map((rid) => refundOrderId(rid)));
        if (!v2RfChkP.ok) return J({ ok: false, error: v2RfChkP.error }, 502);
        if (v2RfChkP.anyExecuted) {
          return J({ ok: false, code: "ALREADY_REFUNDED_ONCHAIN", error: "🚨 链上 V2 合约证实本期存在已执行退币的排队份额（或其同源片段），严禁发车上池，请立即核销退款！" }, 409);
        }
      }
    }

    // 逐笔确认每个复投排队份额均具有权威 K_PAY_STATE === "paid" 且零差额、未关闭！
    for (const e of qList) {
      const txL = low(e.depositTx);
      const rid = String(e.reinvestId || (txL.startsWith("reinvest-") && txL !== "reinvest-compound" ? String(e.depositTx || "").slice("reinvest-".length) : "")).trim();
      if (!rid) continue;
      const st = stResP.map[rid] || (payLedP.byPayout && payLedP.byPayout[rid]);
      const okReinv = Boolean(st && st.state === "paid" && st.kind === "reinvest" && !st.reinvestClosed && low(st.to) === low(e.user) && (!st.shortfallMicro || st.shortfallMicro === "0"));
      if (!okReinv) {
        return J({ ok: false, code: "UNVERIFIED_REINVEST_ENTRY", entryId: e.id, reinvestId: rid, error: "🚨 份额 " + e.id + " 的复投权威凭证（" + rid + "）未达 paid 终态或存在差额，禁止参与发车！" }, 409);
      }
    }

    const ailList = qList.filter((e) => e.side === "ail");
    const bList = qList.filter((e) => e.side === "tokB");
    if (!ailList.length || !bList.length) {
      return J({ ok: false, error: "左右两端均须有拼车资金后才能统一发车" }, 400);
    }
    let sumAilW = 0n, sumBW = 0n;
    for (const e of ailList) sumAilW += toBi(e.amtWei);
    for (const e of bList) sumBW += toBi(e.amtWei);
    const pool = LPMATCH.pools[bt.poolId];
    const resPair = chainP && chainP.reserves && chainP.reserves[bt.poolId];
    const r0 = resPair ? toBi(resPair.r0) : 0n;
    const r1 = resPair ? toBi(resPair.r1) : 0n;
    let recAilW = sumAilW, recBW = sumBW;
    if (r0 > 0n && r1 > 0n) {
      const bNeed = (sumAilW * r1) / r0;
      if (bNeed <= sumBW) { recAilW = sumAilW; recBW = bNeed; }
      else { recBW = sumBW; const aNeed = (sumBW * r0) / r1; recAilW = aNeed > sumAilW ? sumAilW : aNeed; }
    }
    if (recAilW <= 0n || recBW <= 0n) {
      return J({ ok: false, error: "当前池子可配平金额不足，无法生成发车计划" }, 400);
    }
    // Fable W8 + Astra R7 B13：发车前先试算 FIFO 守恒校验且严禁出现任何 0 LP 死份额！
    const dryLp = 10n ** 18n;
    const dryA = allocateLaunchFifo(ailList.map((e) => ({ ...e })), recAilW, dryLp, "BT-DRY", 18);
    const dryB = allocateLaunchFifo(bList.map((e) => ({ ...e })), recBW, dryLp, "BT-DRY", pool.tokBDec);
    const dryLpA = dryA.activeUpdates.reduce((s, u) => s + toBi(u.lpShares), 0n);
    const dryLpB = dryB.activeUpdates.reduce((s, u) => s + toBi(u.lpShares), 0n);
    if (dryA.hasZeroLpShare || dryB.hasZeroLpShare || dryLpA !== dryLp || dryLpB !== dryLp || dryA.matchedWei !== recAilW || dryB.matchedWei !== recBW) {
      return J({ ok: false, code: "LAUNCH_CONSERVATION_FAIL", error: "🚨 发车前试算 LP/本金守恒或非零份额权重核验未通过，已拦截生成冻结计划！" }, 500);
    }

    // Fable B2 + Astra B2：按本金来源汇总全表排队总额快照，连同整表配平结果一起落盘并给期次加冻结期（30 分钟）！
    const sourceTotalsBi = {};
    for (const e of workEntries) {
      if (!e || e.status !== "queued" || low(e.depositTx) === "vault-balance") continue;
      const sk = srcKeyOf(e);
      sourceTotalsBi[sk] = (sourceTotalsBi[sk] || 0n) + toBi(e.amtWei);
    }
    const sourceTotals = {};
    for (const [k, v] of Object.entries(sourceTotalsBi)) sourceTotals[k] = v.toString();

    const planId = randId("LPL");
    const expiresAt = nowMsP + 30 * 60e3;
    const planObj = {
      v: 3,
      planId,
      batchId,
      poolId: bt.poolId,
      status: "prepared",
      ailEntries: ailList,
      bEntries: bList,
      sourceTotals,
      sumAilWei: sumAilW.toString(),
      sumBWei: sumBW.toString(),
      recommendedAilWei: recAilW.toString(),
      recommendedBWei: recBW.toString(),
      reserves: resPair || null,
      createdAt: nowMsP,
      expiresAt,
      by: auth.by
    };
    bt.launchPlanId = planId;
    bt.launchPlanStatus = "prepared";
    bt.planLockedAt = nowMsP;
    bt.planExpiresAt = expiresAt;
    // Fable R10 W5：落盘前统一剥离仅用于内存对账的 _reconstructedReinvest 标记，严格先写 K_ENTRIES 并锁定 K_BATCHES，随后落盘 K_LAUNCH_PLAN
    const cleanWorkEntriesP = workEntries.map((we) => {
      if (!we || !we._reconstructedReinvest) return we;
      const { _reconstructedReinvest, ...cleanWe } = we;
      return cleanWe;
    });
    await kv.put(K_ENTRIES, JSON.stringify(trimEntries(cleanWorkEntriesP, obP.pendingExitEntryIds)));
    await Promise.all([
      kv.put(K_BATCHES, JSON.stringify(batches)),
      kv.put(K_LAUNCH_PLAN + batchId, JSON.stringify(planObj)),
      kv.put(K_LAUNCH_PLAN + planId, JSON.stringify(planObj))
    ]);
    return J({
      ok: true,
      plan: {
        planId,
        batchId,
        poolId: bt.poolId,
        sumAilWei: planObj.sumAilWei,
        sumBWei: planObj.sumBWei,
        recommendedAilWei: planObj.recommendedAilWei,
        recommendedBWei: planObj.recommendedBWei,
        ailCount: ailList.length,
        bCount: bList.length,
        expiresAt
      }
    });
  }

  // 4.5a-exec 标记发车计划进入不可自动过期的链上执行阶段（Astra R7 B7 + Fable R7 W1：唤起钱包前或拿到 addLpTx/stakeTx 后持久化 executing，永不因 30 分钟解冻或被作废！）
  if (act === "mark_launch_executing") {
    const batchId = String(b.batchId || "").trim();
    const reqPlanId = String(b.planId || "").trim();
    const addLpTx = isTx(b.addLpTx) ? low(b.addLpTx) : "";
    const stakeTx = isTx(b.stakeTx) ? low(b.stakeTx) : "";
    if (!batchId) return J({ ok: false, error: "缺少期次编号" }, 400);
    const btResMe = await kvGetArrayStrict(kv, K_BATCHES, "期次表");
    if (!btResMe.ok) return J({ ok: false, error: btResMe.error }, 503);
    const batches = btResMe.data;
    const bt = batches.find((x) => x && x.id === batchId);
    if (!bt) return J({ ok: false, error: "找不到该期次" }, 404);
    if (bt.status !== "open") return J({ ok: false, error: "该期已发车或已关闭" }, 409);
    const targetPlanId = reqPlanId || bt.launchPlanId || "";
    if (!targetPlanId) return J({ ok: false, code: "MISSING_LAUNCH_PLAN", error: "缺少发车冻结计划（planId）" }, 400);
    const plRes = await kvGetJsonStrict(kv, K_LAUNCH_PLAN + targetPlanId, "发车冻结计划");
    if (!plRes.ok) return J({ ok: false, error: plRes.error }, 503);
    const plan = plRes.data;
    if (!plan || plan.batchId !== batchId || (plan.status !== "prepared" && plan.status !== "executing")) {
      return J({ ok: false, code: "INVALID_LAUNCH_PLAN", error: "找不到可进入执行阶段的发车计划（状态：" + ((plan && plan.status) || "缺失") + "）" }, 409);
    }
    if (bt.launchPlanId && bt.launchPlanId !== plan.planId) {
      return J({ ok: false, code: "LAUNCH_PLAN_MISMATCH", error: "期次当前锁定计划与传入 planId 不一致" }, 409);
    }
    const nowMsMe = Date.now();
    // Round 12：若 K_BATCHES 已处于本计划的 executing（例如上次部分写失败后恢复），豁免 30 分钟过期限制，严防永久死锁！
    const btAlreadyExecThis = bt.launchPlanId === plan.planId && bt.launchPlanStatus === "executing";
    if (plan.status === "prepared" && !btAlreadyExecThis && !addLpTx && !stakeTx && plan.expiresAt && nowMsMe > Number(plan.expiresAt)) {
      return J({ ok: false, code: "LAUNCH_PLAN_EXPIRED", error: "发车计划已过期且尚无链上交易，请作废后重新生成计划" }, 409);
    }
    // Round 12 + Astra R12 B2 串行化与断点重验保护：只要期次表尚未进入本计划 executing 且无 tx（含首次进入与部分写恢复），均须检查另一侧在途锁（含其主计划）并重验冻结份额无漂移！
    if (!btAlreadyExecThis && !addLpTx && !stakeTx) {
      const exActChk = await listKvKeysPaged(kv, K_EXIT_ACTIVE_OP, 200);
      if (!exActChk.ok) return J({ ok: false, error: exActChk.error }, 503);
      if (exActChk.keys.length) {
        const exOpsM = await Promise.all(exActChk.keys.map((k) => kvGetJsonStrict(kv, k.name, "在途拆池锁")));
        for (const rM of exOpsM) {
          if (!rM.ok) return J({ ok: false, error: rM.error }, 503);
          const aopM = rM.data;
          if (!aopM) continue;
          let otherExExec = aopM.status === "executing";
          if (!otherExExec && aopM.status === "prepared" && aopM.planId) {
            const epM = await kvGetJsonStrict(kv, K_EXIT_PLAN + aopM.planId, "核验拆池主计划");
            if (!epM.ok) return J({ ok: false, error: epM.error }, 503);
            if (epM.data && epM.data.status === "executing") otherExExec = true;
          }
          if (otherExExec) {
            return J({ ok: false, code: "VAULT_OP_EXECUTING", kind: "exit", batchId: aopM.batchId || "", error: "🚨 期次 " + (aopM.batchId || "?") + " 正处于拆池上链执行锁（executing）期间，严禁并发开启发车执行锁，请先完成拆池核销或实证解锁！" }, 409);
          }
        }
      }
      // Round 13：无论首次 prepared -> executing 还是部分写恢复，进入 executing 前一律重验冻结份额集合无漂移！
      const enChkMe = await kvGetArrayStrict(kv, K_ENTRIES, "发车执行锁重验份额表");
      if (!enChkMe.ok) return J({ ok: false, error: enChkMe.error }, 503);
      const byIdMe = new Map(enChkMe.data.filter((e) => e && e.id).map((e) => [e.id, e]));
      const allFrozenL = (Array.isArray(plan.ailEntries) ? plan.ailEntries : []).concat(Array.isArray(plan.bEntries) ? plan.bEntries : []);
      const isDispMe = buildDisputedEntryMatcher(enChkMe.data);
      for (const pe of allFrozenL) {
        const fe = byIdMe.get(pe.id);
        if (!fe || fe.batchId !== batchId || fe.status !== "queued" || isDispMe(fe) || String(fe.amtWei) !== String(pe.amtWei) || low(fe.user) !== low(pe.user) || fe.side !== pe.side) {
          return J({ ok: false, code: "LAUNCH_PLAN_STALE", entryId: pe.id, error: "🚨 发车执行锁拦截：冻结份额 " + pe.id + " 已漂移，严禁继续广播，请先实证中止（abort_launch_executing）或作废后重新生成计划！" }, 409);
        }
      }
    }
    // Fable R9 B1 + R10 B2 + Astra R10 W3：首次进入 executing（尚未广播交易）时连续两次严格十六进制读取 latest/pending nonce 与专户 LP/在押/双币快照，防单节点延迟并支持后续链上实证安全解锁！
    let launchProofSnap = {};
    if (plan.status === "prepared" && !addLpTx && !stakeTx) {
      const poolMe = LPMATCH.pools[bt.poolId];
      const tokBMe = poolMe ? LPMATCH.tokens[poolMe.tokB] : null;
      if (!poolMe || !tokBMe || !isAddr(cfg.vault)) {
        return J({ ok: false, error: "池子或专户配置不完整，无法进入发车执行阶段" }, 400);
      }
      const isU256 = (h) => typeof h === "string" && /^0x[0-9a-fA-F]{64}$/.test(h);
      let snapRes, snapRes2;
      try {
        snapRes = await rpcBatch([
          { method: "eth_getTransactionCount", params: [low(cfg.vault), "latest"] },
          { method: "eth_getTransactionCount", params: [low(cfg.vault), "pending"] },
          { method: "eth_call", params: [{ to: poolMe.pair, data: SEL.bal + padRaw(cfg.vault) }, "latest"] },
          { method: "eth_call", params: [{ to: LPMATCH.contracts.gaugeMgr, data: SEL.lpOf + padRaw(poolMe.pair) + padRaw(cfg.vault) }, "latest"] },
          { method: "eth_call", params: [{ to: LPMATCH.tokens.ailgns.addr, data: SEL.bal + padRaw(cfg.vault) }, "latest"] },
          { method: "eth_call", params: [{ to: tokBMe.addr, data: SEL.bal + padRaw(cfg.vault) }, "latest"] }
        ]);
        snapRes2 = await rpcBatch([
          { method: "eth_getTransactionCount", params: [low(cfg.vault), "latest"] },
          { method: "eth_getTransactionCount", params: [low(cfg.vault), "pending"] }
        ]);
      } catch (e) {
        return J({ ok: false, code: "RPC_FAIL", error: "进入发车执行前读链快照失败（已中止防死锁），请 3 秒后重试" }, 502);
      }
      const latestN = parseHexNonceStrict(snapRes && snapRes[0]);
      const pendingN = parseHexNonceStrict(snapRes && snapRes[1]);
      const latestN2 = parseHexNonceStrict(snapRes2 && snapRes2[0]);
      const pendingN2 = parseHexNonceStrict(snapRes2 && snapRes2[1]);
      if (latestN === null || pendingN === null || latestN2 === null || pendingN2 === null || !isU256(snapRes[2]) || !isU256(snapRes[3]) || !isU256(snapRes[4]) || !isU256(snapRes[5])) {
        return J({ ok: false, code: "RPC_FAIL", error: "进入发车执行前链上快照格式异常，已中止请重试" }, 502);
      }
      if (pendingN !== latestN || pendingN2 !== latestN2 || latestN !== latestN2) {
        return J({ ok: false, code: "PENDING_TX_IN_MEMPOOL", latestNonce: latestN2, pendingNonce: pendingN2, error: "🚨 专户链上尚有在途交易未确认或节点区块未对齐（" + latestN + "/" + pendingN + " vs " + latestN2 + "/" + pendingN2 + "），请等 3 秒后再发起发车！" }, 409);
      }
      launchProofSnap = {
        vaultNonceBefore: pendingN2,
        vaultLpBalBefore: BigInt(snapRes[2]).toString(),
        stakedLpBefore: BigInt(snapRes[3]).toString(),
        ailBalBefore: BigInt(snapRes[4]).toString(),
        tokBBalBefore: BigInt(snapRes[5]).toString()
      };
    }
    const nextPlan = {
      ...plan,
      ...launchProofSnap,
      status: "executing",
      executingAt: plan.executingAt || nowMsMe,
      ...(addLpTx ? { addLpTx } : {}),
      ...(stakeTx ? { stakeTx } : {}),
      updatedAt: nowMsMe,
      executingBy: auth.by
    };
    bt.launchPlanId = plan.planId;
    bt.launchPlanStatus = "executing";
    bt.planExecutingAt = nextPlan.executingAt;
    if (nextPlan.vaultNonceBefore !== undefined) bt.launchVaultNonceBefore = nextPlan.vaultNonceBefore;
    if (addLpTx) bt.pendingAddLpTx = addLpTx;
    if (stakeTx) bt.pendingStakeTx = stakeTx;
    // Round 12 写序加固：先严格落盘 K_LAUNCH_PLAN + planId（固化 executing + Nonce 快照），再写 K_BATCHES 与 K_LAUNCH_PLAN + batchId，杜绝先改 K_BATCHES 导致 plan 过期卡死！
    try {
      await kv.put(K_LAUNCH_PLAN + plan.planId, JSON.stringify(nextPlan));
    } catch (e) {
      return J({ ok: false, partialSync: true, planId: plan.planId, error: "⚠️ 写入发车执行计划超时，请重试！" }, 503);
    }
    const meFailsL = [];
    await Promise.all([
      kv.put(K_BATCHES, JSON.stringify(batches)).catch((e) => { meFailsL.push("batches:" + ((e && e.message) || e)); }),
      kv.put(K_LAUNCH_PLAN + batchId, JSON.stringify(nextPlan)).catch((e) => { meFailsL.push("plan_bt:" + ((e && e.message) || e)); })
    ]);
    if (meFailsL.length) {
      return J({ ok: false, partialSync: true, planId: plan.planId, error: "⚠️ 发车计划已标 executing，但期次表同步超时（" + meFailsL.join("; ") + "），请直接重试 mark_launch_executing 补齐！" }, 503);
    }
    return J({ ok: true, status: "executing", batchId, planId: plan.planId, addLpTx: nextPlan.addLpTx || "", stakeTx: nextPlan.stakeTx || "", vaultNonceBefore: nextPlan.vaultNonceBefore });
  }

  // 4.5a-abort 带链上实证中止发车执行锁（Fable R9 B1 + Fable R10 B2 + Astra R10 B5/B6）：
  //  - 支持零交易直验、越 Nonce 实证（proofTxs 覆盖 [nonceBefore, curLatest) 全部连续 nonce 且零目标池 LP/Gauge 变动）及首笔 addLpTx 链上回滚（status=0x0）安全解锁；
  //  - 严格三步可重入状态机（aborting -> 清 K_BATCHES 锁 -> cancelled），任意写入点失败均可原样重试恢复，绝不死锁！
  if (act === "abort_launch_executing") {
    const batchId = String(b.batchId || "").trim();
    const reqPlanId = String(b.planId || "").trim();
    if (!batchId) return J({ ok: false, error: "缺少期次编号" }, 400);
    if (!isAddr(cfg.vault)) return J({ ok: false, error: "尚未绑定专户地址" }, 400);
    const btResAb = await kvGetArrayStrict(kv, K_BATCHES, "期次表");
    if (!btResAb.ok) return J({ ok: false, error: btResAb.error }, 503);
    const batches = btResAb.data;
    const bt = batches.find((x) => x && x.id === batchId);
    if (!bt) return J({ ok: false, error: "找不到该期次" }, 404);
    if (bt.status !== "open") return J({ ok: false, error: "该期已发车或已关闭，不可中止" }, 409);
    let targetPlanId = reqPlanId || bt.launchPlanId || "";
    if (!targetPlanId) {
      const btPlanFallback = await kvGetJsonStrict(kv, K_LAUNCH_PLAN + batchId, "按期次查发车计划");
      if (!btPlanFallback.ok) return J({ ok: false, error: btPlanFallback.error }, 503);
      if (btPlanFallback.data && btPlanFallback.data.planId && (btPlanFallback.data.status === "aborting" || btPlanFallback.data.status === "executing")) {
        targetPlanId = String(btPlanFallback.data.planId);
      }
    }
    if (!targetPlanId) return J({ ok: false, code: "MISSING_LAUNCH_PLAN", error: "当前期次没有执行中的发车计划" }, 400);
    const [plRes, lActOpRes] = await Promise.all([
      kvGetJsonStrict(kv, K_LAUNCH_PLAN + targetPlanId, "发车冻结计划"),
      kvGetJsonStrict(kv, K_LAUNCH_ACTIVE_OP + batchId, "在途发车互斥键")
    ]);
    if (!plRes.ok || !lActOpRes.ok) return J({ ok: false, error: plRes.error || lActOpRes.error }, 503);
    if (lActOpRes.data && lActOpRes.data.status === "committing") {
      return J({ ok: false, code: "LAUNCH_TX_RECORDED", stakeTx: lActOpRes.data.stakeTx || "", error: "🚨 该期已进入发车提交阶段（committing），严禁中止解锁！请用原双哈希继续核销！" }, 409);
    }
    const plan = plRes.data;
    if (!plan || plan.batchId !== batchId) {
      return J({ ok: false, code: "NOT_EXECUTING_LAUNCH", error: "找不到匹配的发车计划（" + targetPlanId + "）" }, 409);
    }
    const btHoldsThisLock = bt.launchPlanId === targetPlanId && bt.launchPlanStatus === "executing";
    // Astra R10 B5 恢复场景 C：K_BATCHES 锁已被清掉但两份计划终态之一在阶段 3 写入超时（plan 为 aborting 或 cancelled 且含 abortProof），幂等补齐两份 cancelled 终态而不触碰任何新计划！
    if (!btHoldsThisLock && (plan.status === "aborting" || plan.status === "cancelled") && plan.abortProof) {
      const cancFin = { ...plan, status: "cancelled", abortedAt: plan.abortedAt || Date.now(), abortedBy: plan.abortedBy || auth.by };
      const finFails = [];
      const finOps = [kv.put(K_LAUNCH_PLAN + targetPlanId, JSON.stringify(cancFin)).catch((e) => { finFails.push("plan_id:" + ((e && e.message) || e)); })];
      if (!bt.launchPlanId || bt.launchPlanId === targetPlanId) {
        finOps.push(kv.put(K_LAUNCH_PLAN + batchId, JSON.stringify(cancFin)).catch((e) => { finFails.push("plan_bt:" + ((e && e.message) || e)); }));
      }
      await Promise.all(finOps);
      if (finFails.length) {
        return J({ ok: false, partialSync: true, planId: targetPlanId, error: "⚠️ 发车锁已解除但计划终态补写超时（" + finFails.join("; ") + "），请重试！" }, 503);
      }
      return J({ ok: true, aborted: true, resumed: true, batchId, planId: targetPlanId, verifiedNonce: plan.abortProof.nonce });
    }
    const canResumeCancelledLock = Boolean(btHoldsThisLock && (plan.status === "aborting" || (plan.status === "cancelled" && plan.abortProof)));
    const canRecoverPartialMark = Boolean(!btHoldsThisLock && plan.status === "executing" && (!bt.launchPlanId || bt.launchPlanId === targetPlanId));
    if ((!btHoldsThisLock && !canRecoverPartialMark) || (plan.status !== "executing" && !canResumeCancelledLock)) {
      return J({ ok: false, code: "NOT_EXECUTING_LAUNCH", error: "发车计划当前状态不是 executing（实际：" + ((plan && plan.status) || "缺失") + "），无法执行链上实证中止" }, 409);
    }
    if (isTx(plan.stakeTx) || isTx(bt.pendingStakeTx)) {
      return J({ ok: false, code: "LAUNCH_TX_RECORDED", error: "🚨 该发车计划已登记质押交易哈希，严禁中止解锁！请粘贴 addLpTx + stakeTx 双哈希完成核销！" }, 409);
    }
    const poolAb = LPMATCH.pools[bt.poolId];
    const tokBAb = poolAb ? LPMATCH.tokens[poolAb.tokB] : null;
    if (!poolAb || !tokBAb) return J({ ok: false, error: "池子配置异常" }, 400);
    // Astra R10 B6：若已登记首笔 addLpTx，查链严格核验交易发送方、目标路由合约、addLiquidity 调用参数（双币地址）与失败回执（status=0x0）；仅确认回滚的原目标交易允许纳入实证解锁！
    const recordedAddLpTx = isTx(plan.addLpTx) ? low(plan.addLpTx) : (isTx(bt.pendingAddLpTx) ? low(bt.pendingAddLpTx) : "");
    const extraRevertedTxsL = [];
    if (recordedAddLpTx) {
      let addPairRes;
      try {
        addPairRes = await rpcBatch([
          { method: "eth_getTransactionByHash", params: [recordedAddLpTx] },
          { method: "eth_getTransactionReceipt", params: [recordedAddLpTx] }
        ]);
      } catch (e) {
        return J({ ok: false, code: "RPC_FAIL", error: "读链核验已登记加池交易失败，已保留锁请重试" }, 502);
      }
      const addTxObj = addPairRes && addPairRes[0];
      const addRc = addPairRes && addPairRes[1];
      if (!addTxObj || !addRc || addRc.status !== "0x0") {
        return J({ ok: false, code: "LAUNCH_TX_RECORDED", addLpTx: recordedAddLpTx, error: "🚨 该发车计划已登记加池交易且未确认回滚（状态：" + ((addRc && addRc.status) || "待确认") + "），严禁中止解锁！请查链完成质押并贴双哈希核销！" }, 409);
      }
      const addInp = low(addTxObj.input || addTxObj.data || "");
      const addTok0 = addInp.length >= 138 ? ("0x" + addInp.slice(34, 74)) : "";
      const addTok1 = addInp.length >= 138 ? ("0x" + addInp.slice(98, 138)) : "";
      const ailL = low(LPMATCH.tokens.ailgns.addr);
      const tokBL = low(tokBAb.addr);
      const pairTokOk = (addTok0 === ailL && addTok1 === tokBL) || (addTok0 === tokBL && addTok1 === ailL);
      if (low(addTxObj.from) !== low(cfg.vault) || low(addTxObj.to) !== low(LPMATCH.contracts.router) || !addInp.startsWith(SEL.addLp) || !pairTokOk) {
        return J({ ok: false, code: "PROOF_TX_INVALID", addLpTx: recordedAddLpTx, error: "🚨 已登记的回滚加池交易与目标路由合约或本池双币参数不匹配，严禁解锁！" }, 409);
      }
      extraRevertedTxsL.push(recordedAddLpTx);
    }
    const nonceBefore = Number.isInteger(plan.vaultNonceBefore) ? plan.vaultNonceBefore : (Number.isInteger(bt.launchVaultNonceBefore) ? bt.launchVaultNonceBefore : null);
    if (nonceBefore === null || plan.vaultLpBalBefore === undefined || plan.stakedLpBefore === undefined || plan.ailBalBefore === undefined || plan.tokBBalBefore === undefined) {
      return J({ ok: false, code: "MISSING_NONCE_PROOF", error: "🚨 缺少进入执行前的链上 Nonce/余额证明快照，为防重复加池禁止自动解锁，请人工核实链上后处理！" }, 409);
    }
    const isU256 = (h) => typeof h === "string" && /^0x[0-9a-fA-F]{64}$/.test(h);
    let curRes;
    try {
      curRes = await rpcBatch([
        { method: "eth_getTransactionCount", params: [low(cfg.vault), "latest"] },
        { method: "eth_getTransactionCount", params: [low(cfg.vault), "pending"] },
        { method: "eth_call", params: [{ to: poolAb.pair, data: SEL.bal + padRaw(cfg.vault) }, "latest"] },
        { method: "eth_call", params: [{ to: LPMATCH.contracts.gaugeMgr, data: SEL.lpOf + padRaw(poolAb.pair) + padRaw(cfg.vault) }, "latest"] },
        { method: "eth_call", params: [{ to: LPMATCH.tokens.ailgns.addr, data: SEL.bal + padRaw(cfg.vault) }, "latest"] },
        { method: "eth_call", params: [{ to: tokBAb.addr, data: SEL.bal + padRaw(cfg.vault) }, "latest"] }
      ]);
    } catch (e) {
      return J({ ok: false, code: "RPC_FAIL", error: "读链核验专户 Nonce 与余额失败，已保留锁请 3 秒后重试" }, 502);
    }
    const curLatest = parseHexNonceStrict(curRes && curRes[0]);
    const curPending = parseHexNonceStrict(curRes && curRes[1]);
    if (curLatest === null || curPending === null || !isU256(curRes[2]) || !isU256(curRes[3]) || !isU256(curRes[4]) || !isU256(curRes[5])) {
      return J({ ok: false, code: "RPC_FAIL", error: "链上返回格式异常，已保留发车执行锁请重试" }, 502);
    }
    const curVaultLp = BigInt(curRes[2]);
    const curStakedLp = BigInt(curRes[3]);
    const curAilBal = BigInt(curRes[4]);
    const curTokBBal = BigInt(curRes[5]);
    if (curPending !== curLatest) {
      return J({
        ok: false,
        code: "TX_MAY_HAVE_BROADCAST",
        nonceBefore,
        curLatest,
        curPending,
        error: "🚨 专户仍有在途交易未确认（pending=" + curPending + " !== latest=" + curLatest + "），严禁解锁请稍后再查链！"
      }, 409);
    }
    const proofChkL = await verifyVaultNoPoolMutationProof(kv, cfg, poolAb, nonceBefore, curLatest, b.proofTxs, extraRevertedTxsL, "launch");
    if (!proofChkL.ok) {
      return J({
        ok: false,
        code: proofChkL.code || "TX_MAY_HAVE_BROADCAST",
        nonceBefore,
        curLatest,
        curPending,
        error: proofChkL.error
      }, proofChkL.status || 409);
    }
    const lpViolatedL = curVaultLp > BigInt(plan.vaultLpBalBefore) || curStakedLp > BigInt(plan.stakedLpBefore);
    const balViolatedZeroTxL = proofChkL.mode === "zero_tx" && (curAilBal < BigInt(plan.ailBalBefore) || curTokBBal < BigInt(plan.tokBBalBefore));
    if (lpViolatedL || balViolatedZeroTxL) {
      return J({
        ok: false,
        code: "TX_MAY_HAVE_BROADCAST",
        nonceBefore,
        curLatest,
        curPending,
        error: "🚨 链上核验未通过：目标池 LP/在押余额已增加或零交易场景下双币余额下降，严禁解锁，请查链粘贴 addLpTx + stakeTx 手工核销！"
      }, 409);
    }
    const nowAb = Date.now();
    const abortProofObj = { nonceBefore, nonce: curLatest, mode: proofChkL.mode, verifiedTxs: proofChkL.verifiedTxs, at: nowAb };
    // 步骤 1（Astra R10 B5）：先将计划标记为可重入 aborting 并持久化实证，再清 K_BATCHES 锁，最后双写 cancelled 终态！
    const abortingObj = { ...plan, status: "aborting", abortedAt: nowAb, abortedBy: auth.by, abortProof: abortProofObj };
    try {
      await kv.put(K_LAUNCH_PLAN + targetPlanId, JSON.stringify(abortingObj));
    } catch (e) {
      return J({ ok: false, partialSync: true, planId: targetPlanId, error: "⚠️ 写入发车中止证明状态超时，请重试！" }, 503);
    }
    if (bt.launchPlanId === targetPlanId) {
      bt.launchPlanId = "";
      bt.launchPlanStatus = "";
      bt.planLockedAt = 0;
      bt.planExpiresAt = 0;
      bt.planExecutingAt = 0;
      bt.launchVaultNonceBefore = 0;
      bt.pendingAddLpTx = "";
      bt.pendingStakeTx = "";
      try {
        await kv.put(K_BATCHES, JSON.stringify(batches));
      } catch (e) {
        return J({ ok: false, partialSync: true, planId: targetPlanId, error: "⚠️ 发车中止证明已保存但期次表解锁写入超时，请直接重试 abort_launch_executing 完成解锁！" }, 503);
      }
    }
    const cancObj = { ...abortingObj, status: "cancelled" };
    const cancFailsL = [];
    await Promise.all([
      kv.put(K_LAUNCH_PLAN + targetPlanId, JSON.stringify(cancObj)).catch((e) => { cancFailsL.push("plan_id:" + ((e && e.message) || e)); }),
      kv.put(K_LAUNCH_PLAN + batchId, JSON.stringify(cancObj)).catch((e) => { cancFailsL.push("plan_bt:" + ((e && e.message) || e)); })
    ]);
    if (cancFailsL.length) {
      return J({ ok: false, partialSync: true, planId: targetPlanId, error: "⚠️ 期次发车锁已解除，但计划终态封口部分超时（" + cancFailsL.join("; ") + "），请直接重试补齐！" }, 503);
    }
    return J({ ok: true, aborted: true, batchId, planId: targetPlanId, verifiedNonce: curLatest, proofMode: proofChkL.mode });
  }

  // 4.5a-cancel 作废未执行的发车冻结计划并解除期次锁（Fable B2；executing 阶段严禁作废！）
  if (act === "cancel_launch_plan") {
    const batchId = String(b.batchId || "").trim();
    const reqPlanId = String(b.planId || "").trim();
    if (!batchId) return J({ ok: false, error: "缺少期次编号" }, 400);
    const btResCl = await kvGetArrayStrict(kv, K_BATCHES, "期次表");
    if (!btResCl.ok) return J({ ok: false, error: btResCl.error }, 503);
    const batches = btResCl.data;
    const bt = batches.find((x) => x && x.id === batchId);
    if (!bt) return J({ ok: false, error: "找不到该期次" }, 404);
    if (bt.status !== "open") return J({ ok: false, error: "该期已发车或已关闭，不可作废发车计划" }, 409);
    const targetPlanId = reqPlanId || bt.launchPlanId || "";
    const plRes = targetPlanId ? await kvGetJsonStrict(kv, K_LAUNCH_PLAN + targetPlanId, "发车冻结计划") : { ok: true, missing: true, data: null };
    if (!plRes.ok) return J({ ok: false, error: plRes.error }, 503);
    if (plRes.data && plRes.data.status === "committed") {
      return J({ ok: false, code: "PLAN_ALREADY_COMMITTED", error: "该发车计划已核销提交，禁止作废！" }, 409);
    }
    if (bt.launchPlanStatus === "executing" || (plRes.data && plRes.data.status === "executing")) {
      return J({ ok: false, code: "CANNOT_CANCEL_EXECUTING_LAUNCH", error: "🚨 该发车计划已进入链上执行阶段（executing），严禁普通作废！请贴原 addLpTx / stakeTx 完成核销或人工对账！" }, 409);
    }
    bt.launchPlanId = "";
    bt.launchPlanStatus = "";
    bt.planLockedAt = 0;
    bt.planExpiresAt = 0;
    bt.planExecutingAt = 0;
    const cancelOps = [kv.put(K_BATCHES, JSON.stringify(batches))];
    if (plRes.data) {
      const cancObj = { ...plRes.data, status: "cancelled", cancelledAt: Date.now(), cancelledBy: auth.by };
      cancelOps.push(kv.put(K_LAUNCH_PLAN + targetPlanId, JSON.stringify(cancObj)));
      cancelOps.push(kv.put(K_LAUNCH_PLAN + batchId, JSON.stringify(cancObj)));
    }
    await Promise.all(cancelOps);
    return J({ ok: true, cancelled: true, batchId, planId: targetPlanId });
  }

  // 4.5 满额 / 有多少配多少 一键统一发车（强制冻结快照计划 + 严校份额与跨期来源总额零漂移 + addLpTx/stakeTx 双向防重 + K_LAUNCH_OP 分阶段可续跑提交）
  if (act === "launch_batch") {
    const rsLkLb = await checkResyncLockBusy(kv);
    if (!rsLkLb.ok) return J({ ok: false, error: rsLkLb.error }, 503);
    if (rsLkLb.busy) return J({ ok: false, code: "RESYNC_IN_PROGRESS", error: rsLkLb.error }, 409);
    const batchId = String(b.batchId || "").trim(), stakeTx = low(b.stakeTx || b.tx || "");
    const addLpTx = low(b.addLpTx || "");
    const reqPlanId = String(b.planId || "").trim();
    if (!batchId || !isTx(stakeTx) || !isTx(addLpTx)) {
      return J({ ok: false, code: "MISSING_LAUNCH_TXS", error: "发车核销必须同时提供合法的加池交易号（addLpTx）与质押交易号（stakeTx），禁止无回执估算写账！" }, 400);
    }
    if (!isAddr(cfg.vault)) return J({ ok: false, error: "尚未绑定专户地址" }, 400);
    const [stxRes, addTxRes, launchOpRes] = await Promise.all([
      kvGetTextStrict(kv, "lpmatch:stx:" + stakeTx, "质押交易防重键"),
      kvGetTextStrict(kv, "lpmatch:addtx:" + addLpTx, "加池交易防重键"),
      kvGetJsonStrict(kv, K_LAUNCH_OP + stakeTx, "发车阶段提交记录")
    ]);
    if (!stxRes.ok || !addTxRes.ok || !launchOpRes.ok) {
      return J({ ok: false, error: stxRes.error || addTxRes.error || launchOpRes.error }, 503);
    }

    let launchOp = (!launchOpRes.missing && launchOpRes.data && typeof launchOpRes.data === "object") ? launchOpRes.data : null;
    if (launchOp) {
      if (launchOp.batchId !== batchId || low(launchOp.addLpTx) !== addLpTx) {
        return J({ ok: false, code: "LAUNCH_OP_MISMATCH", error: "🚨 该质押交易已绑定至另一期次或加池交易，严禁跨单复用！" }, 409);
      }
      if (launchOp.status === "committed") {
        // Astra R10 W1：已 committed 续跑时同步补齐 stx、addtx 与两份冻结计划终态并检查全部写入结果，绝不遗留 executing 计划！
        const resFailsL = [];
        await Promise.all([
          kv.put("lpmatch:stx:" + stakeTx, batchId).catch((e) => { resFailsL.push("stx:" + ((e && e.message) || e)); }),
          kv.put("lpmatch:addtx:" + addLpTx, batchId).catch((e) => { resFailsL.push("addtx:" + ((e && e.message) || e)); }),
          launchOp.planCommittedObj ? kv.put(K_LAUNCH_PLAN + batchId, JSON.stringify(launchOp.planCommittedObj)).catch((e) => { resFailsL.push("plan_bt:" + ((e && e.message) || e)); }) : Promise.resolve(),
          launchOp.planCommittedObj && launchOp.planId ? kv.put(K_LAUNCH_PLAN + launchOp.planId, JSON.stringify(launchOp.planCommittedObj)).catch((e) => { resFailsL.push("plan_id:" + ((e && e.message) || e)); }) : Promise.resolve()
        ]);
        if (resFailsL.length) {
          return J({ ok: false, partialSync: true, error: "⚠️ 发车续跑封口部分超时（" + resFailsL.join("; ") + "），请重试！" }, 503);
        }
        const curLActRes = await kvGetJsonStrict(kv, K_LAUNCH_ACTIVE_OP + batchId, "清理已提交在途发车锁");
        if (curLActRes.ok && curLActRes.data && low(curLActRes.data.stakeTx) === stakeTx) {
          await kv.delete(K_LAUNCH_ACTIVE_OP + batchId).catch(() => {});
        }
        const btCurR = await kvGetArrayStrict(kv, K_BATCHES, "期次表");
        const btCur = (btCurR.ok && btCurR.data.find((x) => x && x.id === batchId)) || launchOp.btSnapshot;
        return J({
          ok: true,
          resumed: true,
          batch: btCur,
          nextBatch: launchOp.nextBatchId ? { id: launchOp.nextBatchId } : null,
          rolloverCount: launchOp.rolloverCount || 0,
          launchedAil: launchOp.launchedAil,
          launchedTokB: launchOp.launchedTokB,
          activeCount: Array.isArray(launchOp.activeUpdates) ? launchOp.activeUpdates.length : 0,
          addLpTx,
          stakeTx,
          initialLp: String((btCur && btCur.initialLp) || (launchOp.btSnapshot && launchOp.btSnapshot.initialLp) || "0")
        });
      }
    } else {
      if (!stxRes.missing && stxRes.data) return J({ ok: false, error: "这笔质押交易号已登记过，不能重复绑定" }, 400);
      if (!addTxRes.missing && addTxRes.data) return J({ ok: false, code: "ADDLP_TX_REPLAY", error: "这笔加池交易号（addLpTx）已绑定过发车，严禁重复消费！" }, 400);

      const [btResL, enResL, pyResL, rfLedL, payLedL, planResL] = await Promise.all([
        kvGetArrayStrict(kv, K_BATCHES, "期次表"),
        kvGetArrayStrict(kv, K_ENTRIES, "份额表"),
        kvGetArrayStrict(kv, K_PAYOUTS, "打款表"),
        loadRfLedgerStrict(kv),
        loadPayLedgerStrict(kv),
        kvGetJsonStrict(kv, K_LAUNCH_PLAN + (reqPlanId || batchId), "发车冻结计划")
      ]);
      if (!btResL.ok || !enResL.ok || !pyResL.ok || !rfLedL.ok || !payLedL.ok || !planResL.ok) {
        return J({ ok: false, error: btResL.error || enResL.error || pyResL.error || rfLedL.error || payLedL.error || planResL.error }, 503);
      }
      const plan = planResL.data;
      if (!plan || plan.batchId !== batchId || (plan.status !== "prepared" && plan.status !== "executing") || !Array.isArray(plan.ailEntries) || !Array.isArray(plan.bEntries)) {
        return J({ ok: false, code: "MISSING_LAUNCH_PLAN", error: "🚨 缺少有效的发车前冻结配对计划（planId），请先执行 prepare_launch_plan 冻结加池前快照后再发车！" }, 400);
      }
      if (reqPlanId && plan.planId !== reqPlanId) {
        return J({ ok: false, code: "LAUNCH_PLAN_MISMATCH", error: "🚨 提供的 planId 与冻结计划不一致！" }, 409);
      }
      const nowMsL = Date.now();
      // Astra R7 B7 + Fable R7 W1：已进入 executing 链上执行阶段的计划豁免 30 分钟过期限制，绝不因超时卡死核销！
      if (plan.status !== "executing" && plan.expiresAt && nowMsL > Number(plan.expiresAt)) {
        return J({ ok: false, code: "LAUNCH_PLAN_EXPIRED", error: "🚨 该发车冻结计划已超过 30 分钟有效期，请核对链上交易或作废后重新生成计划！" }, 409);
      }
      const batches = btResL.data;
      let entries = enResL.data;
      let prMetaL;
      try {
        prMetaL = await mergePendingPayoutReqs(kv, pyResL.data, { strict: true, withMeta: true });
      } catch (e) {
        return J({ ok: false, error: (e && e.message) || "待打款请求键枚举失败" }, 503);
      }
      const rfLedger = rfLedL;
      const payLedger = payLedL;
      try {
        const mg = await mergePendingEntries(kv, batches, entries, null, cfg);
        entries = mg.entries;
      } catch (e) {}

      const planAllEntries = plan.ailEntries.concat(plan.bEntries);
      const reinvIdsPlan = [...new Set(planAllEntries.filter((e) => e && e.reinvestId).map((e) => String(e.reinvestId)))];
      const stResL = await loadPayStatesStrict(kv, [...new Set([...(prMetaL.reqIds || []), ...reinvIdsPlan])]);
      if (!stResL.ok) return J({ ok: false, error: stResL.error }, 503);

      entries = reconcileEntriesWithRefundLedger(entries, rfLedger).entries;
      const prcLch = reconcileWithPayLedger(entries, prMetaL.payouts, payLedger, stResL.map, rfLedger);
      entries = prcLch.entries;
      const conflictUsersLch = new Set((prcLch.conflicts || []).map((c) => c && low(c.user)).filter(Boolean));
      const hasGlobalConflictLch = (prcLch.conflicts || []).some((c) => c && !c.user);
      const bt = batches.find((x) => x && x.id === batchId);
      if (!bt || bt.status !== "open") return J({ ok: false, error: "该期次不是待发车状态" }, 400);
      if (bt.launchPlanId && bt.launchPlanId !== plan.planId) {
        return J({ ok: false, code: "LAUNCH_PLAN_MISMATCH", error: "🚨 期次当前锁定的发车计划为 " + bt.launchPlanId + "，与本次提交计划不一致！" }, 409);
      }

      // Fable B2 + Astra B2/B5：严格校验每笔计划份额在当前表里原样存在（id/batchId/amtWei/user/side/status 全一致）+ 同源全表排队总额无漂移 + 无在途/V2已执行退款！
      const freshById = new Map(entries.filter((e) => e && e.id).map((e) => [e.id, e]));
      const srcKeyOfL = (e) => (e.rootEntryId ? String(e.rootEntryId) : String(e.id || "").replace(/-M\d+$/, ""));
      const curSourceTotals = {};
      for (const e of entries) {
        if (!e || e.status !== "queued" || low(e.depositTx) === "vault-balance") continue;
        const sk = srcKeyOfL(e);
        curSourceTotals[sk] = (curSourceTotals[sk] || 0n) + toBi(e.amtWei);
      }
      const planNonVaultIds = [];
      const isDispL = buildDisputedEntryMatcher(entries);
      for (const pe of planAllEntries) {
        if (hasGlobalConflictLch || conflictUsersLch.has(low(pe.user))) {
          return J({ ok: false, code: "LEDGER_CONFLICT", error: "🚨 发车拦截：冻结快照份额 " + pe.id + " 所属账户存在未对账冲突，请先人工对账！" }, 409);
        }
        const fe = freshById.get(pe.id);
        if (!fe || fe.batchId !== batchId || fe.status !== "queued" || isDispL(fe) || String(fe.amtWei) !== String(pe.amtWei) || low(fe.user) !== low(pe.user) || fe.side !== pe.side) {
          return J({ ok: false, code: "LAUNCH_PLAN_STALE", entryId: pe.id, error: "🚨 冻结快照份额 " + pe.id + " 与当前份额表不一致（缺失/金额/期次/状态已漂移），禁止按过期计划发车！" }, 409);
        }
        if (pe.depositTx !== "vault-balance") {
          planNonVaultIds.push(String(pe.id));
          if (rfLedger.byEntry && rfLedger.byEntry[pe.id]) {
            return J({ ok: false, code: "LAUNCH_PLAN_STALE", error: "🚨 冻结快照份额 " + pe.id + " 已退款，禁止发车分配 LP！" }, 409);
          }
          if (plan.sourceTotals && typeof plan.sourceTotals === "object") {
            const sk = srcKeyOfL(pe);
            if (plan.sourceTotals[sk] !== undefined && (curSourceTotals[sk] || 0n) !== toBi(plan.sourceTotals[sk])) {
              return J({ ok: false, code: "LAUNCH_PLAN_STALE", rootEntryId: sk, error: "🚨 本金来源 " + sk + " 在全表的排队总额已相对冻结计划发生漂移（计划=" + plan.sourceTotals[sk] + "，当前=" + (curSourceTotals[sk] || 0n).toString() + "），禁止发车！" }, 409);
            }
          }
        }
        const txL = low(pe.depositTx);
        const rid = String(pe.reinvestId || (txL.startsWith("reinvest-") && txL !== "reinvest-compound" ? String(pe.depositTx || "").slice("reinvest-".length) : "")).trim();
        if (rid) {
          const st = stResL.map[rid] || (payLedger.byPayout && payLedger.byPayout[rid]);
          const okReinv = Boolean(st && st.state === "paid" && st.kind === "reinvest" && !st.reinvestClosed && low(st.to) === low(pe.user) && (!st.shortfallMicro || st.shortfallMicro === "0"));
          if (!okReinv) {
            return J({ ok: false, code: "UNVERIFIED_REINVEST_ENTRY", error: "🚨 冻结份额 " + pe.id + " 复投权威凭证（" + rid + "）未核实为 paid，拒绝发车！" }, 409);
          }
        }
      }
      // Astra R7 W3：提交阶段同样构造全表同源关联份额集合，逐一复查 K_RF_STATE 与 V2 链上已执行状态！
      const planRootSetL = new Set(planAllEntries.filter((e) => e && low(e.depositTx) !== "vault-balance").map(srcKeyOfL));
      const planDepTxSetL = new Set(planAllEntries.map((e) => low(e && e.depositTx)).filter(isTx));
      const relatedIdsSetL = new Set(planNonVaultIds);
      for (const e of entries) {
        if (!e || !e.id || low(e.depositTx) === "vault-balance") continue;
        if (planRootSetL.has(srcKeyOfL(e)) || (isTx(e.depositTx) && planDepTxSetL.has(low(e.depositTx)))) {
          relatedIdsSetL.add(String(e.id));
        }
      }
      const relatedIdsL = Array.from(relatedIdsSetL);
      if (relatedIdsL.length > 0) {
        const rfStL = await loadRfStatesStrict(kv, relatedIdsL);
        if (!rfStL.ok) return J({ ok: false, error: rfStL.error }, 503);
        for (const pid of relatedIdsL) {
          const st = rfStL.map[pid];
          if (st && (st.state === "refunded" || isRfLockBlocking(st, nowMsL))) {
            return J({ ok: false, code: "REFUND_IN_FLIGHT", entryId: pid, error: "🚨 份额 " + pid + "（或其同源拆分片段）存在在途或已完成的退款锁，严禁发车上池！" }, 409);
          }
        }
        if (isAddr(cfg.batchSenderV2)) {
          const v2RfL = await queryV2ExecutedBatch(cfg.batchSenderV2, cfg.vault, relatedIdsL.map((pid) => refundOrderId(pid)));
          if (!v2RfL.ok) return J({ ok: false, error: v2RfL.error }, 502);
          if (v2RfL.anyExecuted) {
            return J({ ok: false, code: "ALREADY_REFUNDED_ONCHAIN", error: "🚨 链上 V2 合约证实计划份额（或其同源片段）已执行退币，严禁发车上池！" }, 409);
          }
        }
      }

      const pool = LPMATCH.pools[bt.poolId];
      let rc, blk, addRc = null, stakeTxObj = null, addTxObj = null;
      try {
        [rc, addRc, stakeTxObj, addTxObj] = await Promise.all([
          rpc("eth_getTransactionReceipt", [stakeTx]),
          rpc("eth_getTransactionReceipt", [addLpTx]),
          rpc("eth_getTransactionByHash", [stakeTx]),
          rpc("eth_getTransactionByHash", [addLpTx])
        ]);
        if (rc && rc.status === "0x1" && rc.blockNumber) blk = await rpc("eth_getBlockByNumber", [rc.blockNumber, false]);
      } catch (e) { return J({ ok: false, error: "读链核验加池/质押交易失败，请 3 秒后重试" }, 502); }
      if (!rc || rc.status !== "0x1" || !blk) return J({ ok: false, error: "链上未确认该笔质押交易" }, 400);
      if (!addRc || addRc.status !== "0x1") return J({ ok: false, error: "链上未确认该笔加池（addLiquidity）交易，严禁无回执估算写账！" }, 400);
      if (!stakeTxObj || !addTxObj) return J({ ok: false, error: "读链缺少完整加池或质押交易对象，请 3 秒后重试！" }, 502);
      if (low(stakeTxObj.from) !== low(cfg.vault) || low(addTxObj.from) !== low(cfg.vault)) {
        return J({ ok: false, code: "TX_NOT_FROM_VAULT", error: "🚨 加池或质押交易发送方不是官方专户，拒绝核销！" }, 409);
      }

      const ZERO_ADDR = "0x0000000000000000000000000000000000000000";
      const mintedLpWei = sumTransfer(addRc, pool.pair, ZERO_ADDR, cfg.vault);
      const lpWei = sumTransfer(rc, pool.pair, cfg.vault, LPMATCH.contracts.gaugeMgr);
      if (mintedLpWei <= 0n || lpWei <= 0n) {
        return J({ ok: false, error: "回执未查到专户铸造并质押 " + pool.name + " LP 的完整链上记录" }, 400);
      }
      if (lpWei !== mintedLpWei) {
        return J({ ok: false, code: "LAUNCH_LP_MISMATCH", error: "🚨 链上校验拦截：质押 LP（" + lpWei.toString() + "）与加池实铸 LP（" + mintedLpWei.toString() + "）不一致，请人工核对！" }, 409);
      }

      const ailList = plan.ailEntries.map((e) => ({ ...e }));
      const bList = plan.bEntries.map((e) => ({ ...e }));
      let sumAilW = 0n, sumBW = 0n;
      for (const e of ailList) sumAilW += toBi(e.amtWei);
      for (const e of bList) sumBW += toBi(e.amtWei);

      const outA = sumTransfer(addRc, LPMATCH.tokens.ailgns.addr, cfg.vault, null);
      const inA  = sumTransfer(addRc, LPMATCH.tokens.ailgns.addr, null, cfg.vault);
      const outB = sumTransfer(addRc, LPMATCH.tokens[pool.tokB].addr, cfg.vault, null);
      const inB  = sumTransfer(addRc, LPMATCH.tokens[pool.tokB].addr, null, cfg.vault);
      const netA = outA > inA ? outA - inA : 0n;
      const netB = outB > inB ? outB - inB : 0n;
      if (netA <= 0n || netB <= 0n) {
        return J({ ok: false, code: "LAUNCH_ADDLP_ZERO", error: "🚨 加池回执未检测到专户双边净投入，严禁估算写账！" }, 400);
      }
      if (netA > sumAilW || netB > sumBW) {
        return J({
          ok: false,
          code: "LAUNCH_AMOUNT_MISMATCH",
          error: "🚨 发车金额校验拦截：链上实际加池投入（AiLGNS=" + formatWeiExact(netA, 18) + ", " + pool.tokB.toUpperCase() + "=" + formatWeiExact(netB, pool.tokBDec) + "）超出冻结计划总额（AiLGNS=" + formatWeiExact(sumAilW, 18) + ", " + pool.tokB.toUpperCase() + "=" + formatWeiExact(sumBW, pool.tokBDec) + "），已停止自动分配 LP！"
        }, 409);
      }
      const usedAilWei = netA;
      const usedBWei = netB;

      const otherOpen = batches.find((x) => x.id !== bt.id && x.status === "open" && x.poolId === bt.poolId);
      const nextBatchNum = batches.reduce((m, x) => Math.max(m, Number(x.num) || 0), 0) + 1;
      // Astra R8 B7：顺延新建期次使用全局唯一 randId("BT") 替代顺序号，彻底消除阶段 1~3 期间与 create_batch 编号撞车！
      const nextBatchId = otherOpen ? otherOpen.id : randId("BT");

      const resA = allocateLaunchFifo(ailList, usedAilWei, lpWei, nextBatchId, 18);
      const resB = allocateLaunchFifo(bList, usedBWei, lpWei, nextBatchId, pool.tokBDec);
      const sumLpA = resA.activeUpdates.reduce((s, u) => s + toBi(u.lpShares), 0n);
      const sumLpB = resB.activeUpdates.reduce((s, u) => s + toBi(u.lpShares), 0n);
      if (resA.hasZeroLpShare || resB.hasZeroLpShare || sumLpA !== lpWei || sumLpB !== lpWei || resA.matchedWei !== usedAilWei || resB.matchedWei !== usedBWei) {
        return J({ ok: false, code: "LAUNCH_CONSERVATION_FAIL", error: "🚨 发车 LP/本金精确守恒或非零份额权重核验未通过，已拦截提交！" }, 500);
      }
      const planIdSet = new Set(planAllEntries.map((e) => e.id));
      const unplannedInBatch = entries.filter((e) => e && e.batchId === batchId && e.status === "queued" && !planIdSet.has(e.id));
      const hasRoll = (resA.rolloverNewEntries.length + resA.rolloverMoves.length + resB.rolloverNewEntries.length + resB.rolloverMoves.length + unplannedInBatch.length) > 0;

      let createdNextBt = null;
      if (hasRoll && !otherOpen) {
        const rollDays = LPMATCH.defaultCountdownDays;
        const rollProcDays = Number(bt.processDays) > 0 ? Number(bt.processDays) : LPMATCH.defaultProcessDays;
        const rollCloseAt = nowMsL + Math.round(rollDays * 86400e3);
        createdNextBt = {
          id: nextBatchId,
          num: nextBatchNum,
          title: "当前期 · " + pool.name,
          poolId: bt.poolId,
          createdByLaunchOp: stakeTx,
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
          createdAt: nowMsL,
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
      }

      const launchedAt = parseInt(blk.timestamp, 16) * 1000 || nowMsL;
      const bDec = pool.tokBDec;
      const btSnapshot = {
        ...bt,
        status: "active",
        launchOpId: stakeTx,
        stakeTx,
        addLpTx,
        launchPlanId: plan.planId,
        launchPlanStatus: "",
        planLockedAt: 0,
        planExpiresAt: 0,
        planExecutingAt: 0,
        launchedAt,
        unlockAt: launchedAt + (bt.lockDays || 30) * 86400e3,
        nextSettleAt: launchedAt + (bt.settleEveryDays || 3) * 86400e3,
        initialLp: lpWei.toString(),
        activeLp: lpWei.toString(),
        launchedAil: r6(toDec(resA.matchedWei, 18)),
        launchedTokB: bDec === 9 ? Math.floor(toDec(resB.matchedWei, 9) * 100) / 100 : r6(toDec(resB.matchedWei, bDec))
      };

      // Fable R7 B2 + Astra R7 B6：K_LAUNCH_OP 只存增量变更集 + 基准版本（绝不存整张 workEntries 快照！），阶段 2 每次必重读最新 K_ENTRIES 按 entryId 幂等应用，绝不回滚并发新入金/结息/退单！
      const activeUpdatesAll = resA.activeUpdates.concat(resB.activeUpdates);
      const rolloverMovesAll = resA.rolloverMoves.concat(resB.rolloverMoves);
      const rolloverNewAll = resA.rolloverNewEntries.concat(resB.rolloverNewEntries);
      const unplannedEntryIds = unplannedInBatch.map((e) => e.id);
      const baseEntriesMap = {};
      const activeUsers = new Set();
      const rolledUsers = new Set();
      for (const u of activeUpdatesAll) {
        const curE = freshById.get(u.entryId);
        if (curE) {
          baseEntriesMap[u.entryId] = { batchId: curE.batchId, amtWei: String(curE.amtWei || "0"), status: curE.status };
          activeUsers.add(low(curE.user));
        }
      }
      for (const mv of rolloverMovesAll) {
        const curE = freshById.get(mv.entryId);
        if (curE) {
          baseEntriesMap[mv.entryId] = { batchId: curE.batchId, amtWei: String(curE.amtWei || "0"), status: curE.status };
          rolledUsers.add(low(curE.user));
        }
      }
      for (const ue of unplannedInBatch) {
        baseEntriesMap[ue.id] = { batchId: ue.batchId, amtWei: String(ue.amtWei || "0"), status: ue.status };
        rolledUsers.add(low(ue.user));
      }
      for (const ne of rolloverNewAll) rolledUsers.add(low(ne.user));
      const rolloverCount = rolloverNewAll.length + rolloverMovesAll.length + unplannedEntryIds.length;

      launchOp = {
        v: 4,
        status: "committing",
        stageEntriesDone: false,
        stageBatchesDone: false,
        batchId,
        poolId: bt.poolId,
        expectedNextPoolId: bt.poolId,
        planId: plan.planId,
        stakeTx,
        addLpTx,
        nextBatchId,
        otherOpenId: otherOpen ? otherOpen.id : "",
        createdNextBt,
        btSnapshot,
        activeUpdates: activeUpdatesAll,
        rolloverMoves: rolloverMovesAll,
        rolloverNewEntries: rolloverNewAll,
        unplannedEntryIds,
        baseEntriesMap,
        rolloverCount,
        launchedAil: btSnapshot.launchedAil,
        launchedTokB: btSnapshot.launchedTokB,
        activeUsers: Array.from(activeUsers),
        rolledUsers: Array.from(rolledUsers),
        planCommittedObj: { ...plan, status: "committed", stakeTx, addLpTx, committedAt: nowMsL },
        at: nowMsL
      };
      // 阶段 1（Fable R8 W3 + R11 W3/W5）：先持久化 O(1) 在途发车互斥键 K_LAUNCH_ACTIVE_OP + 操作记录 K_LAUNCH_OP，并严格同步期次/计划为 executing（绝不吞错！）
      await Promise.all([
        kv.put(K_LAUNCH_ACTIVE_OP + batchId, JSON.stringify({ batchId, planId: plan.planId, addLpTx, stakeTx, status: "committing", stageEntriesDone: false, at: nowMsL })),
        kv.put(K_LAUNCH_OP + stakeTx, JSON.stringify(launchOp))
      ]);
      if (bt.launchPlanStatus !== "executing") {
        bt.launchPlanStatus = "executing";
        bt.planExecutingAt = bt.planExecutingAt || nowMsL;
        bt.pendingAddLpTx = addLpTx;
        bt.pendingStakeTx = stakeTx;
        const execPlanObj = { ...plan, status: "executing", addLpTx, stakeTx, executingAt: plan.executingAt || nowMsL, updatedAt: nowMsL };
        const st1FailsL = [];
        await Promise.all([
          kv.put(K_LAUNCH_PLAN + plan.planId, JSON.stringify(execPlanObj)).catch((e) => { st1FailsL.push("plan_id:" + ((e && e.message) || e)); }),
          kv.put(K_LAUNCH_PLAN + batchId, JSON.stringify(execPlanObj)).catch((e) => { st1FailsL.push("plan_bt:" + ((e && e.message) || e)); }),
          kv.put(K_BATCHES, JSON.stringify(batches)).catch((e) => { st1FailsL.push("batches:" + ((e && e.message) || e)); })
        ]);
        if (st1FailsL.length) {
          return J({ ok: false, partialSync: true, error: "⚠️ 发车操作记录已固化但执行锁同步超时（" + st1FailsL.join("; ") + "），请直接用同一 stakeTx 重试续跑！" }, 503);
        }
      }
    }

    // 阶段 2（Fable R7 B2 + Astra R7 B6）：每次（含首次与续跑）严格重读最新 K_ENTRIES，按 entryId 幂等应用增量并打标 launchOpId=stakeTx，完整保留并发新入金/结息/退单！
    if (!launchOp.stageEntriesDone) {
      const freshEnL = await kvGetArrayStrict(kv, K_ENTRIES, "发车阶段2重读份额表");
      if (!freshEnL.ok) {
        return J({ ok: false, partialSync: true, error: "⚠️ 发车计划已固化但份额表重读超时，请用同一 stakeTx 重试续跑！" }, 503);
      }
      const freshEntries = freshEnL.data.map((e) => (e ? { ...e } : e)).filter(Boolean);
      const entryMapL = new Map(freshEntries.map((x) => [x.id, x]));
      const baseMapL = launchOp.baseEntriesMap || {};
      const verifyBase = (en) => {
        const bSnap = baseMapL[en.id];
        if (!bSnap) return true;
        return en.batchId === bSnap.batchId && String(en.amtWei || "0") === String(bSnap.amtWei) && en.status === bSnap.status;
      };
      for (const u of (launchOp.activeUpdates || [])) {
        const en = entryMapL.get(u.entryId);
        if (!en) {
          return J({ ok: false, code: "LAUNCH_STATE_DRIFT", entryId: u.entryId, error: "🚨 发车续跑拦截：计划份额 " + u.entryId + " 在最新份额表中缺失，请人工对账！" }, 409);
        }
        if (en.launchOpId === stakeTx) continue;
        if (!verifyBase(en)) {
          return J({ ok: false, code: "LAUNCH_STATE_DRIFT", entryId: u.entryId, error: "🚨 发车续跑拦截：份额 " + u.entryId + " 状态或金额已发生并发漂移，严禁覆盖！" }, 409);
        }
        en.status = "active";
        en.lpShares = u.lpShares;
        en.launchOpId = stakeTx;
        if (u.split) {
          en.amtWei = u.newAmtWei;
          en.amtNum = u.newAmtNum;
          en.sideDaiAtJoin = u.newSideDai;
        }
      }
      for (const mv of (launchOp.rolloverMoves || [])) {
        const en = entryMapL.get(mv.entryId);
        if (!en) {
          return J({ ok: false, code: "LAUNCH_STATE_DRIFT", entryId: mv.entryId, error: "🚨 发车续跑拦截：顺延份额 " + mv.entryId + " 缺失，请人工对账！" }, 409);
        }
        if (en.launchOpId === stakeTx) continue;
        if (!verifyBase(en)) {
          return J({ ok: false, code: "LAUNCH_STATE_DRIFT", entryId: mv.entryId, error: "🚨 发车续跑拦截：顺延份额 " + mv.entryId + " 已发生漂移，严禁覆盖！" }, 409);
        }
        en.batchId = mv.nextBatchId;
        en.rolledFrom = mv.rolledFrom;
        en.launchOpId = stakeTx;
      }
      for (const uid of (launchOp.unplannedEntryIds || [])) {
        const en = entryMapL.get(uid);
        if (!en) continue;
        if (en.launchOpId === stakeTx) continue;
        if (en.batchId === batchId && (en.status === "queued" || en.status === "reinvest_pending")) {
          en.batchId = launchOp.nextBatchId;
          en.rolledFrom = batchId;
          en.launchOpId = stakeTx;
        }
      }
      // Fable R8 W4 + R9 W3：重扫阶段 1~2 期间仍滞留在 batchId 下无 launchOpId 的任何额外 queued/reinvest_pending 份额，顺延至目标期次（若阶段 1 原无顺延期次则即时按 nextBatchId 补建，避免已质押后 409 卡死！）
      const lateEntries = [];
      for (const en of freshEntries) {
        if (!en || en.batchId !== batchId || en.launchOpId === stakeTx) continue;
        if (en.status !== "queued" && en.status !== "reinvest_pending") continue;
        lateEntries.push(en);
      }
      if (lateEntries.length > 0 && !launchOp.createdNextBt && !launchOp.otherOpenId) {
        const poolLate = LPMATCH.pools[launchOp.poolId || (launchOp.btSnapshot && launchOp.btSnapshot.poolId) || "lgns"] || LPMATCH.pools.lgns;
        const btRefLate = launchOp.btSnapshot || {};
        const rollDaysLate = LPMATCH.defaultCountdownDays;
        const rollProcLate = Number(btRefLate.processDays) > 0 ? Number(btRefLate.processDays) : LPMATCH.defaultProcessDays;
        const nowLate = Date.now();
        const rollCloseLate = nowLate + Math.round(rollDaysLate * 86400e3);
        const lazyNextBt = {
          id: launchOp.nextBatchId || randId("BT"),
          num: (Number(btRefLate.num) || 0) + 1,
          title: "当前期 · " + poolLate.name,
          poolId: launchOp.poolId || btRefLate.poolId || "lgns",
          createdByLaunchOp: stakeTx,
          unlimited: true,
          countdownDays: rollDaysLate,
          processDays: rollProcLate,
          closeAt: rollCloseLate,
          launchAt: rollCloseLate + Math.round(rollProcLate * 86400e3),
          targetSideDai: 0, targetAil: 0,
          lockDays: btRefLate.lockDays || 30,
          settleEveryDays: btRefLate.settleEveryDays || 3,
          status: "open", createdAt: nowLate, launchedAt: 0, unlockAt: 0, nextSettleAt: 0,
          stakeTx: "", initialLp: "0", activeLp: "0", launchedAil: 0, launchedTokB: 0, note: ""
        };
        launchOp = { ...launchOp, nextBatchId: lazyNextBt.id, createdNextBt: lazyNextBt };
        await kv.put(K_LAUNCH_OP + stakeTx, JSON.stringify(launchOp));
      }
      for (const en of lateEntries) {
        en.batchId = launchOp.nextBatchId;
        en.rolledFrom = batchId;
        en.launchOpId = stakeTx;
      }
      const toInsertNew = [];
      for (const ne of (launchOp.rolloverNewEntries || [])) {
        if (!ne || !ne.id) continue;
        if (entryMapL.has(ne.id)) continue;
        toInsertNew.push({ ...ne, launchOpId: stakeTx });
      }
      if (toInsertNew.length) freshEntries.unshift(...toInsertNew);
      // 落盘前强校验全表主键唯一性
      const finalLaunchIds = new Set();
      for (const e of freshEntries) {
        if (!e || !e.id) continue;
        if (finalLaunchIds.has(String(e.id))) {
          return J({ ok: false, code: "DUPLICATE_ENTRY_ID", error: "🚨 发车落盘前检测到重复份额主键 " + e.id + "，已中止提交！" }, 500);
        }
        finalLaunchIds.add(String(e.id));
      }
      try {
        await kv.put(K_ENTRIES, JSON.stringify(trimEntries(freshEntries)));
      } catch (e) {
        return J({ ok: false, partialSync: true, error: "⚠️ 发车计划已固化但份额表写入超时（" + ((e && e.message) || e) + "），请用同一 stakeTx 重试续跑！" }, 503);
      }
      launchOp = { ...launchOp, stageEntriesDone: true, stageEntriesAt: Date.now() };
      await kv.put(K_LAUNCH_OP + stakeTx, JSON.stringify(launchOp)).catch(() => {});
    }

    // 阶段 3（Astra R8 B6 + B7）：严格按 launchOpId 增量幂等更新期次（绝不整条覆盖后续 activeLp/exitOpId/nextSettleAt！），并严格校验顺延目标期次的池子与开放状态！
    let finalBtL = launchOp.btSnapshot;
    let finalNextBt = launchOp.createdNextBt || null;
    if (!launchOp.stageBatchesDone) {
      const freshBtR = await kvGetArrayStrict(kv, K_BATCHES, "发车续跑重读期次表");
      if (!freshBtR.ok) {
        return J({ ok: false, partialSync: true, error: "⚠️ 份额表已更新但期次表重读超时，请用同一 stakeTx 重试续跑！" }, 503);
      }
      const freshBatches = freshBtR.data.slice();
      const bIdx = freshBatches.findIndex((x) => x && x.id === batchId);
      if (bIdx < 0) {
        return J({ ok: false, code: "LAUNCH_BATCH_MISSING", error: "🚨 发车阶段 3 拦截：原期次 " + batchId + " 在最新期次表中缺失，禁止继续提交！" }, 409);
      }
      const curBtFresh = freshBatches[bIdx];
      const alreadyAppliedBt = Boolean(curBtFresh.launchOpId === stakeTx || (curBtFresh.status !== "open" && low(curBtFresh.stakeTx) === stakeTx));
      let needPutBatches = false;
      if (alreadyAppliedBt) {
        // 已应用同一发车操作：保留后续结息/部分退出等业务字段，绝不回滚覆盖！
        finalBtL = curBtFresh;
      } else {
        if (curBtFresh.status !== "open") {
          return J({ ok: false, code: "LAUNCH_BATCH_DRIFT", error: "🚨 发车阶段 3 拦截：期次 " + batchId + " 已变更为 " + curBtFresh.status + "，严禁覆盖！" }, 409);
        }
        freshBatches[bIdx] = { ...launchOp.btSnapshot, launchOpId: stakeTx };
        finalBtL = freshBatches[bIdx];
        needPutBatches = true;
      }
      const expPoolId = launchOp.expectedNextPoolId || launchOp.poolId || (launchOp.btSnapshot && launchOp.btSnapshot.poolId) || "";
      if (launchOp.otherOpenId) {
        const reuseBt = freshBatches.find((x) => x && x.id === launchOp.otherOpenId);
        if (!reuseBt || (expPoolId && reuseBt.poolId !== expPoolId)) {
          return J({ ok: false, code: "NEXT_BATCH_CONFLICT", error: "🚨 顺延复用的目标期次 " + launchOp.otherOpenId + " 不存在或池子不匹配，已拦截！" }, 409);
        }
        if (!alreadyAppliedBt && reuseBt.status !== "open") {
          return J({ ok: false, code: "NEXT_BATCH_CONFLICT", error: "🚨 顺延复用的目标期次 " + launchOp.otherOpenId + " 已不再开放（" + reuseBt.status + "），已拦截！" }, 409);
        }
        finalNextBt = reuseBt;
      }
      if (launchOp.createdNextBt) {
        const exNext = freshBatches.find((x) => x && x.id === launchOp.createdNextBt.id);
        if (exNext) {
          if ((expPoolId && exNext.poolId !== expPoolId) || (exNext.createdByLaunchOp && exNext.createdByLaunchOp !== stakeTx)) {
            return J({ ok: false, code: "NEXT_BATCH_CONFLICT", error: "🚨 顺延新建期次编号 " + launchOp.createdNextBt.id + " 与其他池子或期次冲突，已拦截！" }, 409);
          }
          finalNextBt = exNext;
        } else {
          const nextObj = { ...launchOp.createdNextBt, createdByLaunchOp: stakeTx };
          freshBatches.unshift(nextObj);
          finalNextBt = nextObj;
          needPutBatches = true;
        }
      }
      if (needPutBatches) {
        try {
          await kv.put(K_BATCHES, JSON.stringify(freshBatches));
        } catch (e) {
          return J({ ok: false, partialSync: true, error: "⚠️ 份额表已更新但期次表写入超时（" + ((e && e.message) || e) + "），请用同一 stakeTx 重试续跑！" }, 503);
        }
      }
      launchOp = { ...launchOp, stageBatchesDone: true, stageBatchesAt: Date.now() };
      try {
        await kv.put(K_LAUNCH_OP + stakeTx, JSON.stringify(launchOp));
      } catch (e) {
        return J({ ok: false, partialSync: true, error: "⚠️ 期次表已更新但操作进度键写入超时，请用同一 stakeTx 重试完成封口！" }, 503);
      }
    }

    // 阶段 4：永久封口 stx + addtx 防重键，并严格将 launchOp/plan 标为 committed（绝不吞任何终态写错误！Astra R9 W2）
    const st4FailsL = [];
    await Promise.all([
      kv.put("lpmatch:stx:" + stakeTx, batchId).catch((e) => { st4FailsL.push("stx:" + ((e && e.message) || e)); }),
      kv.put("lpmatch:addtx:" + addLpTx, batchId).catch((e) => { st4FailsL.push("addtx:" + ((e && e.message) || e)); }),
      kv.put(K_LAUNCH_OP + stakeTx, JSON.stringify({ ...launchOp, workEntries: undefined, status: "committed", committedAt: Date.now() })).catch((e) => { st4FailsL.push("launch_op:" + ((e && e.message) || e)); }),
      launchOp.planCommittedObj ? kv.put(K_LAUNCH_PLAN + batchId, JSON.stringify(launchOp.planCommittedObj)).catch((e) => { st4FailsL.push("plan_bt:" + ((e && e.message) || e)); }) : Promise.resolve(),
      launchOp.planCommittedObj && launchOp.planId ? kv.put(K_LAUNCH_PLAN + launchOp.planId, JSON.stringify(launchOp.planCommittedObj)).catch((e) => { st4FailsL.push("plan_id:" + ((e && e.message) || e)); }) : Promise.resolve()
    ]);
    if (st4FailsL.length) {
      return J({ ok: false, partialSync: true, error: "⚠️ 发车已落账但终态封口部分超时（" + st4FailsL.join("; ") + "），请用同一 stakeTx 重试完成封口！" }, 503);
    }
    const curLActFinal = await kvGetJsonStrict(kv, K_LAUNCH_ACTIVE_OP + batchId, "校验在途发车锁归属");
    if (curLActFinal.ok && curLActFinal.data && low(curLActFinal.data.stakeTx) === stakeTx) {
      await kv.delete(K_LAUNCH_ACTIVE_OP + batchId).catch(() => {});
    }

    const activeUsersSet = new Set(launchOp.activeUsers || []);
    const rolledUsersSet = new Set(launchOp.rolledUsers || []);
    const allNotified = new Set([...activeUsersSet, ...rolledUsersSet]);
    if (allNotified.size > 0) {
      const launchPairs = [];
      for (const addr of Array.from(allNotified).slice(0, 60)) {
        const hasAct = activeUsersSet.has(addr);
        const hasRollU = rolledUsersSet.has(addr);
        let msg;
        if (hasAct && hasRollU) {
          msg = "🚀 " + finalBtL.title + " 已先配平 " + finalBtL.launchedAil + " AiLGNS 发车起息！你的份额已部分上池，未配满余量已自动顺延至 " + launchOp.nextBatchId + " 队首继续排队。";
        } else if (hasRollU && !hasAct) {
          msg = "⏭️ " + finalBtL.title + " 已按当前可配平额度（" + finalBtL.launchedAil + " AiLGNS）先行发车；你的排队单已自动顺延至 " + launchOp.nextBatchId + " 队首继续等待配对（0 损耗、无需重转）。";
        } else {
          msg = "🚀 " + finalBtL.title + " 已发车上池！即日起锁 " + finalBtL.lockDays + " 天（到期默认自动续期），每 " + finalBtL.settleEveryDays + " 天统一结算 541 分红（AiLGNS 端 50% · 对手币 40% · 平台 10%）。";
        }
        launchPairs.push([addr, msg]);
      }
      await fireInboxBg(runBg, kv, launchPairs);
    }
    const activeCountL = Array.isArray(launchOp.activeUpdates) ? launchOp.activeUpdates.length : 0;
    try {
      const pMetaL = LPMATCH.pools[finalBtL.poolId] || { tokBSym: "" };
      const lpFmtL = formatWeiExact(BigInt(finalBtL.initialLp || "0"), 18);
      const ownerLaunchMsg = "🎉 撮合 LP 发车质押成功：" + (finalBtL.num ? ("#" + finalBtL.num + " ") : "") + (finalBtL.title || finalBtL.id) + "（" + finalBtL.id + "）已配平 " + finalBtL.launchedAil + " AiLGNS + " + finalBtL.launchedTokB + " " + (pMetaL.tokBSym || "") + "（" + activeCountL + " 笔起息 · 质押 " + lpFmtL + " LP），已确认押入官方 Gauge 开始产息" + (launchOp.rolloverCount > 0 ? ("；剩余 " + launchOp.rolloverCount + " 笔已顺延至 " + launchOp.nextBatchId + "。") : "。") + " 质押回执：" + stakeTx;
      await alertOwner(env, kv, "lpmatch:launched:" + stakeTx.slice(0, 14), 86400, ownerLaunchMsg, "#/scan/" + stakeTx, true);
    } catch (e) { /* 提醒失败绝不影响已落账发车结果 */ }
    return J({
      ok: true,
      batch: finalBtL,
      nextBatch: finalNextBt,
      rolloverCount: launchOp.rolloverCount,
      launchedAil: finalBtL.launchedAil,
      launchedTokB: finalBtL.launchedTokB,
      activeCount: activeCountL,
      addLpTx,
      stakeTx,
      initialLp: String(finalBtL.initialLp || "0")
    });
  }

  // 4.6 每 3 天统一结算 541 分红（v5 强制按链上 Gauge.claim 分池隔离 + 毫秒级在池时长加权 + K_SETTLE_OP 不可变分账清单幂等续跑！）
  if (act === "settle_unlock") {
    const rsLkSt = await checkResyncLockBusy(kv);
    if (!rsLkSt.ok) return J({ ok: false, error: rsLkSt.error }, 503);
    if (rsLkSt.busy) return J({ ok: false, code: "RESYNC_IN_PROGRESS", error: rsLkSt.error }, 409);

    const unlockTx = low(b.unlockTx || b.tx || "");
    const reqPoolFilter = (b.poolId === "glgns" || b.poolId === "lgns") ? b.poolId : "";
    if (!isTx(unlockTx)) return J({ ok: false, error: "缺少涡轮解锁交易号" }, 400);
    if (!isAddr(cfg.vault)) return J({ ok: false, error: "尚未绑定专户地址" }, 400);
    const [utxRes, settleOpRes] = await Promise.all([
      kvGetTextStrict(kv, "lpmatch:utx:" + unlockTx, "解锁分账防重键"),
      kvGetJsonStrict(kv, K_SETTLE_OP + unlockTx, "结息分账操作记录")
    ]);
    if (!utxRes.ok || !settleOpRes.ok) return J({ ok: false, error: utxRes.error || settleOpRes.error }, 503);

    let settleOp = (!settleOpRes.missing && settleOpRes.data && typeof settleOpRes.data === "object") ? settleOpRes.data : null;
    if (settleOp && settleOp.status === "committed") {
      await kv.put("lpmatch:utx:" + unlockTx, settleOp.round && settleOp.round.id ? settleOp.round.id : unlockTx).catch(() => {});
      return J({ ok: true, resumed: true, round: settleOp.round });
    }
    if (!settleOp) {
      if (!utxRes.missing && utxRes.data) return J({ ok: false, error: "这笔解锁交易已完成过 541 分账，不能重复结算" }, 400);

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

      const bps = b.recoupBps !== undefined ? Number(b.recoupBps) : cfg.recoupBps;
      const [btResS0, enResS] = await Promise.all([
        kvGetArrayStrict(kv, K_BATCHES, "期次表"),
        kvGetArrayStrict(kv, K_ENTRIES, "份额表")
      ]);
      if (!btResS0.ok || !enResS.ok) return J({ ok: false, error: btResS0.error || enResS.error }, 503);
      const batches0 = btResS0.data;
      const entries0 = enResS.data;

      // 结息前校验全表主键唯一性，防止重复 id 被 allocMap 重复计提收益！
      const seenSettleIds = new Set();
      for (const e of entries0) {
        if (!e || !e.id) continue;
        if (seenSettleIds.has(String(e.id))) {
          return J({ ok: false, code: "DUPLICATE_ENTRY_ID", error: "🚨 结息拦截：份额表存在重复主键 " + e.id + "，请先人工对账清理！" }, 409);
        }
        seenSettleIds.add(String(e.id));
      }
      // 有一期在链上已经退了、账还没核销：这时候分红，退出来的人还会按原来的份数分到钱。先把退出点完
      const exKeysS = await listKvKeysPaged(kv, K_EXIT_ACTIVE_OP, 200);
      if (!exKeysS.ok) return J({ ok: false, error: exKeysS.error }, 503);
      for (const k of exKeysS.keys) {
        const opS = await kvGetJsonStrict(kv, k.name, "在途拆池锁");
        if (!opS.ok) return J({ ok: false, error: opS.error }, 503);
        if (opS.data && (opS.data.status === "committing" || (opS.data.status === "executing" && isTx(opS.data.exitTx)))) {
          return J({ ok: false, code: "EXIT_NOT_SETTLED", batchId: opS.data.batchId || "", error: "⚠️ 有一期到期退出做到一半（" + (opS.data.batchId || "") + "）。请先把它点完，再来分红，不然已经退出的人还会分到钱。现在没有动任何东西。" }, 409);
        }
      }
      const healS = await healExits(kv, batches0, entries0);
      if (!healS.ok) return J({ ok: false, error: healS.error }, 503);

      // 严禁跨池盲分！必须先在链上 RPC 实证该笔 unlockTx 对应的全部 lockId -> Gauge.claim(pair) 切片与精确时间窗
      const sliceRes = await resolveUnlockSlicesStrict(kv, cfg, batches0, rc, grossWei, {
        claimTxs: b.claimTxs,
        activateTxs: b.activateTxs
      });
      if (!sliceRes.ok) {
        return J({ ok: false, code: sliceRes.code || "SLICE_RESOLVE_FAIL", missingLockIds: sliceRes.missingLockIds || [], error: sliceRes.error }, sliceRes.status || 409);
      }
      if (reqPoolFilter && sliceRes.slices.some((sl) => sl.poolId !== reqPoolFilter)) {
        return J({ ok: false, code: "POOL_FILTER_MISMATCH", error: "🚨 链上实证该笔解锁归属池子与手动所选池子（" + reqPoolFilter + "）不一致，已拦截！" }, 400);
      }

      let res;
      try {
        res = splitMultiSliceSettlement(grossWei, bps, entries0, batches0, sliceRes.slices);
      } catch (e) {
        return J({ ok: false, code: "SETTLE_MATH_BLOCKED", error: "🚨 分池按时窗分账校验拦截：" + ((e && e.message) || e) }, 409);
      }

      const nowMs = parseInt(blk.timestamp, 16) * 1000 || Date.now();
      const slicePools = [...new Set(sliceRes.slices.map((s) => s.poolId))];
      const round = {
        v: 5,
        id: "ST-" + Date.now().toString(36).toUpperCase(),
        poolId: res.poolId,
        slicePools,
        unlockTx,
        unlockedLockIds: sliceRes.unlockedLocks.map((x) => x.lockId),
        at: nowMs,
        grossAil: res.grossAil,
        grossMicro: res.grossMicro,
        recoupBps: res.recoupBps,
        recoupAil: res.recoupAil,
        recoupMicro: res.recoupMicro,
        netAil: res.netAil,
        ailSideTotal: res.ailSideTotal,
        tokBSideTotal: res.tokBSideTotal,
        platTotal: res.platTotal,
        platMicro: res.platMicro,
        entryCount: res.entryCount,
        byBatch: res.byBatch,
        sliceBreakdown: res.sliceBreakdown
      };
      const allocsHash = await sha256Hex(JSON.stringify(res.allocs));
      settleOp = {
        v: 5,
        status: "committing",
        stageEntriesDone: false,
        stageAuxDone: false,
        unlockTx,
        poolId: res.poolId,
        slicePools,
        slices: sliceRes.slices,
        nowMs,
        allocs: res.allocs,
        allocsHash,
        allocCount: res.allocs.length,
        ailSideMicro: res.ailSideMicro,
        tokBSideMicro: res.tokBSideMicro,
        netMicro: res.netMicro,
        platTotal: res.platTotal,
        platMicro: res.platMicro,
        recoupAil: res.recoupAil,
        recoupMicro: res.recoupMicro,
        grossMicro: res.grossMicro,
        round,
        at: Date.now()
      };
      // 阶段 1：先持久化以 unlockTx 唯一标识的不可变分账清单与完整性摘要！
      await kv.put(K_SETTLE_OP + unlockTx, JSON.stringify(settleOp));
    }

    // Astra R10 B8：每次续跑进入阶段 2 / 阶段 3 前独立校验冻结分账清单完整性（摘要、条目数、entryId 唯一性、左右端与 grossMicro 总额绝对守恒），严禁损坏/截断清单继续提交！
    const verifySettleManifest = async (sop) => {
      if (!sop || !Array.isArray(sop.allocs)) {
        return { ok: false, code: "SETTLE_MANIFEST_CORRUPT", error: "🚨 冻结分账清单缺少 allocs 数组，已熔断禁止提交！" };
      }
      const isNonNegInt = (v) => v !== undefined && v !== null && /^[0-9]+$/.test(String(v).trim());
      if (!isNonNegInt(sop.grossMicro) || !isNonNegInt(sop.platMicro) || !isNonNegInt(sop.recoupMicro)) {
        return { ok: false, code: "SETTLE_MANIFEST_CORRUPT", error: "🚨 冻结分账清单缺少有效 grossMicro/platMicro/recoupMicro，已熔断禁止提交！" };
      }
      if (sop.allocCount !== undefined && sop.allocs.length !== Number(sop.allocCount)) {
        return { ok: false, code: "SETTLE_MANIFEST_CORRUPT", error: "🚨 冻结分账清单条目数与锁定值不符（" + sop.allocs.length + " !== " + sop.allocCount + "），已熔断禁止提交！" };
      }
      if (sop.allocsHash) {
        const curHash = await sha256Hex(JSON.stringify(sop.allocs));
        if (curHash !== sop.allocsHash) {
          return { ok: false, code: "SETTLE_MANIFEST_CORRUPT", error: "🚨 冻结分账清单摘要哈希校验不通过（allocsHash 漂移），已熔断禁止提交！" };
        }
      }
      const seenAlIds = new Set();
      let sumAlM = 0n, sumAilM = 0n, sumTokBM = 0n;
      for (const al of sop.allocs) {
        if (!al || !al.entryId) {
          return { ok: false, code: "SETTLE_MANIFEST_CORRUPT", error: "🚨 冻结分账清单包含缺少 entryId 的损坏记录，已熔断！" };
        }
        const eid = String(al.entryId);
        if (seenAlIds.has(eid)) {
          return { ok: false, code: "SETTLE_MANIFEST_CORRUPT", error: "🚨 冻结分账清单存在重复 entryId（" + eid + "），已熔断！" };
        }
        seenAlIds.add(eid);
        const m = isNonNegInt(al.amtMicro) ? BigInt(String(al.amtMicro).trim()) : toMicro(al.amt);
        if (m === null || m < 0n) {
          return { ok: false, code: "SETTLE_MANIFEST_CORRUPT", error: "🚨 冻结分账清单中份额 " + eid + " 的金额精度损坏，已熔断！" };
        }
        sumAlM += m;
        if (al.side === "ail") sumAilM += m;
        else if (al.side === "tokB") sumTokBM += m;
      }
      const grossM = BigInt(String(sop.grossMicro).trim());
      const platM = BigInt(String(sop.platMicro).trim());
      const recM = BigInt(String(sop.recoupMicro).trim());
      if (sumAlM + platM + recM !== grossM) {
        return {
          ok: false,
          code: "SETTLE_MANIFEST_CORRUPT",
          error: "🚨 冻结分账清单守恒校验失败：客户总分红(" + sumAlM + ") + 平台(" + platM + ") + 垫付回收(" + recM + ") !== 解锁总额(" + grossM + ")，可能发生记录截断，已熔断禁止提交！"
        };
      }
      if (sop.netMicro !== undefined) {
        if (!isNonNegInt(sop.netMicro) || BigInt(String(sop.netMicro).trim()) !== (grossM - recM)) {
          return { ok: false, code: "SETTLE_MANIFEST_CORRUPT", error: "🚨 冻结分账清单净分配额 netMicro 与 grossMicro-recoupMicro 不符，已熔断！" };
        }
      }
      if (sop.ailSideMicro !== undefined && (!isNonNegInt(sop.ailSideMicro) || sumAilM !== BigInt(String(sop.ailSideMicro).trim()))) {
        return { ok: false, code: "SETTLE_MANIFEST_CORRUPT", error: "🚨 冻结分账清单 AiLGNS 端总额与锁定 ailSideMicro 不符，已熔断！" };
      }
      if (sop.tokBSideMicro !== undefined && (!isNonNegInt(sop.tokBSideMicro) || sumTokBM !== BigInt(String(sop.tokBSideMicro).trim()))) {
        return { ok: false, code: "SETTLE_MANIFEST_CORRUPT", error: "🚨 冻结分账清单对手币端总额与锁定 tokBSideMicro 不符，已熔断！" };
      }
      return { ok: true, sumAlM, platM, recM, grossM };
    };

    const mfPre2 = await verifySettleManifest(settleOp);
    if (!mfPre2.ok) {
      return J({ ok: false, code: mfPre2.code, error: mfPre2.error }, 500);
    }

    const notifiedMicro = {};
    // 阶段 2（Astra R8 B16 + R9 B5 + R10 B8）：以已验证的冻结分账清单 settleOp.allocs 驱动逐笔纯 BigInt 微单位累加，同时强验 earnedBy、earnedAil 精确增量与总清单守恒！
    if (!settleOp.stageEntriesDone) {
      const enFresh = await kvGetArrayStrict(kv, K_ENTRIES, "结息重读份额表");
      if (!enFresh.ok) {
        return J({ ok: false, partialSync: true, error: "⚠️ 分账清单已落盘但份额表重读超时，请用同一 unlockTx 重试续跑！" }, 503);
      }
      const entries = enFresh.data;
      const entryByIdS = new Map();
      for (const e of entries) if (e && e.id) entryByIdS.set(String(e.id), e);
      let expectedTotalMicro = 0n;
      let appliedTotalMicro = 0n;
      for (const al of (settleOp.allocs || [])) {
        if (!al) continue;
        const expM = (al.amtMicro !== undefined && al.amtMicro !== null && /^[0-9]+$/.test(String(al.amtMicro)))
          ? BigInt(String(al.amtMicro))
          : toMicro(al.amt);
        if (expM === null) {
          return J({ ok: false, code: "SETTLE_CONSERVATION_FAIL", error: "🚨 分账清单金额精度异常，已拦截提交！" }, 500);
        }
        if (expM <= 0n) continue;
        expectedTotalMicro += expM;
        const e = entryByIdS.get(String(al.entryId || ""));
        if (!e || (al.user && low(e.user) !== low(al.user))) {
          return J({ ok: false, code: "SETTLE_ENTRY_MISSING", entryId: String(al.entryId || ""), error: "🚨 结息续跑拦截：冻结分账清单中的份额 " + String(al.entryId || "") + " 在份额表中缺失或所有者不一致，严禁静默漏计客户收益，请人工对账！" }, 409);
        }
        const prevEarnedM = toMicro(e.earnedAil || 0);
        if (prevEarnedM === null) {
          return J({ ok: false, code: "SETTLE_CONSERVATION_FAIL", entryId: e.id, error: "🚨 份额 " + e.id + " 历史 earnedAil 精度损坏，已拦截提交！" }, 500);
        }
        if (!e.earnedBy || typeof e.earnedBy !== "object") e.earnedBy = {};
        if (e.earnedBy[unlockTx] === undefined) {
          const nextEarnedM = prevEarnedM + expM;
          e.earnedBy[unlockTx] = microToNum(expM);
          e.earnedAil = microToNum(nextEarnedM);
          const verifyNextM = toMicro(e.earnedAil);
          if (verifyNextM === null || (verifyNextM - prevEarnedM) !== expM) {
            return J({ ok: false, code: "SETTLE_CONSERVATION_FAIL", entryId: e.id, error: "🚨 份额 " + e.id + " 累计分红增量校验未通过，已拦截提交！" }, 500);
          }
          const uL = low(e.user);
          notifiedMicro[uL] = (notifiedMicro[uL] || 0n) + expM;
        }
        const gotM = toMicro(e.earnedBy[unlockTx]);
        if (gotM === null || gotM !== expM) {
          return J({ ok: false, code: "SETTLE_CONSERVATION_FAIL", entryId: e.id, error: "🚨 份额 " + e.id + " 已入账分红与分账清单不一致，已拦截提交！" }, 409);
        }
        appliedTotalMicro += gotM;
      }
      if (appliedTotalMicro !== expectedTotalMicro || appliedTotalMicro !== mfPre2.sumAlM) {
        return J({ ok: false, code: "SETTLE_CONSERVATION_FAIL", error: "🚨 本轮结息实记总额与冻结分账清单总额不一致，已拦截提交！" }, 409);
      }
      try {
        await kv.put(K_ENTRIES, JSON.stringify(entries));
      } catch (e) {
        return J({ ok: false, partialSync: true, error: "⚠️ 分账清单已落盘但份额收益写入超时（" + ((e && e.message) || e) + "），请用同一 unlockTx 重试续跑（绝不重复计息）！" }, 503);
      }
      settleOp = { ...settleOp, stageEntriesDone: true, stageEntriesAt: Date.now() };
      await kv.put(K_SETTLE_OP + unlockTx, JSON.stringify(settleOp)).catch(() => {});
    }

    // 阶段 3：严格读取并幂等更新 K_BATCHES / K_SETTLES / K_ACCTS（纯 BigInt 微单位字符串持久化与 appliedSettles 增量双核验！Astra R7 B1 + R9 B5 + R10 B1）
    if (!settleOp.stageAuxDone) {
      const [btResS, stResS, acctsResS] = await Promise.all([
        kvGetArrayStrict(kv, K_BATCHES, "期次表"),
        kvGetArrayStrict(kv, K_SETTLES, "结息记录表"),
        loadAcctsStrict(kv)
      ]);
      if (!btResS.ok || !stResS.ok || !acctsResS.ok) {
        return J({ ok: false, partialSync: true, error: "⚠️ 份额收益已入账，但期次/结息/平台账本读取超时（" + (btResS.error || stResS.error || acctsResS.error) + "），请用同一 unlockTx 重试续跑！" }, 503);
      }
      const batches = btResS.data;
      const settles = stResS.data;
      const accts = acctsResS.accts;
      const settledPoolsSet = new Set(
        Array.isArray(settleOp.slicePools) && settleOp.slicePools.length
          ? settleOp.slicePools
          : (settleOp.poolId === "lgns" || settleOp.poolId === "glgns" ? [settleOp.poolId] : [])
      );
      for (const bt of batches) {
        if (bt.status === "active" && (settledPoolsSet.size ? settledPoolsSet.has(bt.poolId) : settleOp.poolId === "all")) {
          const targetNext = settleOp.nowMs + (bt.settleEveryDays || cfg.settleEveryDays || 3) * 86400e3;
          if ((Number(bt.nextSettleAt) || 0) < targetNext) bt.nextSettleAt = targetNext;
        }
      }
      if (!settles.some((s) => s && low(s.unlockTx) === unlockTx)) {
        settles.unshift(settleOp.round);
      }
      if (!accts.platform.appliedSettles || typeof accts.platform.appliedSettles !== "object") {
        accts.platform.appliedSettles = {};
      }
      if (!accts.platform.appliedSettles[unlockTx]) {
        const prevPlatM = parseAcctMicroStrict(accts.platform.earnedMicro, accts.platform.earned);
        const prevRecM = parseAcctMicroStrict(accts.platform.recoupedMicro, accts.platform.recouped);
        const addPlatM = mfPre2.platM;
        const addRecM = mfPre2.recM;
        if (prevPlatM === null || prevRecM === null) {
          return J({ ok: false, code: "SETTLE_CONSERVATION_FAIL", error: "🚨 平台账本历史累计精度损坏，已拦截提交！" }, 500);
        }
        const nextPlatM = prevPlatM + addPlatM;
        const nextRecM = prevRecM + addRecM;
        accts.platform.earnedMicro = nextPlatM.toString();
        accts.platform.recoupedMicro = nextRecM.toString();
        accts.platform.earned = microToNum(nextPlatM);
        accts.platform.recouped = microToNum(nextRecM);
        if (toMicro(accts.platform.earned) !== nextPlatM || toMicro(accts.platform.recouped) !== nextRecM || (nextPlatM - prevPlatM) !== addPlatM || (nextRecM - prevRecM) !== addRecM) {
          return J({ ok: false, code: "SETTLE_CONSERVATION_FAIL", error: "🚨 平台账本累计增量校验未通过，已拦截提交！" }, 500);
        }
        accts.platform.appliedSettles[unlockTx] = { platTotal: microToNum(addPlatM), platMicro: addPlatM.toString(), recoupAil: microToNum(addRecM), recoupMicro: addRecM.toString(), at: settleOp.nowMs };
        // 校验 appliedSettles 总和不超过累计余额，杜绝重复/截断漂移
        let sumAppPlat = 0n, sumAppRec = 0n;
        for (const av of Object.values(accts.platform.appliedSettles)) {
          if (!av || typeof av !== "object") continue;
          const pm = parseAcctMicroStrict(av.platMicro, av.platTotal);
          const rm = parseAcctMicroStrict(av.recoupMicro, av.recoupAil);
          if (pm === null || rm === null) {
            return J({ ok: false, code: "SETTLE_CONSERVATION_FAIL", error: "🚨 平台账本 appliedSettles 明细损坏，已拦截提交！" }, 500);
          }
          sumAppPlat += pm;
          sumAppRec += rm;
        }
        if (sumAppPlat > nextPlatM || sumAppRec > nextRecM) {
          return J({ ok: false, code: "SETTLE_CONSERVATION_FAIL", error: "🚨 平台账本累计额低于 appliedSettles 历史总和（疑似精度截断），已拦截提交！" }, 500);
        }
      }
      const auxFails = [];
      await Promise.all([
        kv.put(K_BATCHES, JSON.stringify(batches)).catch((e) => { auxFails.push("batches:" + ((e && e.message) || e)); }),
        kv.put(K_SETTLES, JSON.stringify(settles.slice(0, 300))).catch((e) => { auxFails.push("settles:" + ((e && e.message) || e)); }),
        kv.put(K_ACCTS, JSON.stringify(accts)).catch((e) => { auxFails.push("accts:" + ((e && e.message) || e)); })
      ]);
      if (auxFails.length) {
        return J({ ok: false, partialSync: true, error: "⚠️ 份额收益已入账，但汇总账本写入部分超时（" + auxFails.join("; ") + "），请用同一 unlockTx 重试续跑！" }, 503);
      }
      settleOp = { ...settleOp, stageAuxDone: true, stageAuxAt: Date.now() };
      await kv.put(K_SETTLE_OP + unlockTx, JSON.stringify(settleOp)).catch(() => {});
    }

    // 阶段 4：全部核对完成后严格封口 utx 并标 committed（绝不吞 committed 写错误！）
    const st4FailsS = [];
    await Promise.all([
      kv.put("lpmatch:utx:" + unlockTx, settleOp.round.id).catch((e) => { st4FailsS.push("utx:" + ((e && e.message) || e)); }),
      kv.put(K_SETTLE_OP + unlockTx, JSON.stringify({ ...settleOp, status: "committed", committedAt: Date.now() })).catch((e) => { st4FailsS.push("settle_op:" + ((e && e.message) || e)); })
    ]);
    if (st4FailsS.length) {
      return J({ ok: false, partialSync: true, error: "⚠️ 结息分账已入账但终态封口部分超时（" + st4FailsS.join("; ") + "），请用同一 unlockTx 重试完成封口！" }, 503);
    }

    const settleInboxPairs = Object.keys(notifiedMicro).slice(0, 60).map((addr) => [
      addr,
      "🎉 撮合 LP 本期 3 天 541 分红已到账：+" + microToNum(notifiedMicro[addr]).toFixed(6) + " AiLGNS（默认满 0.005 自动 0 Gas 复投拼车；也可到「LP 拼车 → 我的份额」随时关闭自动复投改为手动领取）。"
    ]);
    await fireInboxBg(runBg, kv, settleInboxPairs);

    return J({ ok: true, round: settleOp.round });
  }

  // 4.6b 实时登记单笔 Gauge.claim(pair) 链上回执到 K_CLAIM_LEDGER（防跨池归因丢失）
  if (act === "record_gauge_claim") {
    const claimTx = low(b.claimTx || b.tx || "");
    if (!isTx(claimTx)) return J({ ok: false, error: "缺少合法领息交易号" }, 400);
    if (!isAddr(cfg.vault)) return J({ ok: false, error: "尚未绑定专户地址" }, 400);
    const btResRc = await kvGetArrayStrict(kv, K_BATCHES, "期次表");
    if (!btResRc.ok) return J({ ok: false, error: btResRc.error }, 503);
    const sy = await syncClaimLedger(kv, cfg, btResRc.data, { claimTxs: [claimTx], scanBlockscout: false });
    if (!sy.ok) return J({ ok: false, error: sy.error }, sy.status || 400);
    return J({ ok: true, addedClaims: sy.addedClaims, claimCount: sy.ledger.claims.length, lastClaimAtByPool: sy.ledger.lastClaimAtByPool });
  }

  // 4.6c 实时登记单笔 Turbine.activate() 链上回执（绑定 lockId -> 领息池子与时间窗）
  if (act === "record_turbine_activate") {
    const activateTx = low(b.activateTx || b.tx || "");
    if (!isTx(activateTx)) return J({ ok: false, error: "缺少合法涡轮激活交易号" }, 400);
    if (!isAddr(cfg.vault)) return J({ ok: false, error: "尚未绑定专户地址" }, 400);
    const btResRa = await kvGetArrayStrict(kv, K_BATCHES, "期次表");
    if (!btResRa.ok) return J({ ok: false, error: btResRa.error }, 503);
    const sy = await syncClaimLedger(kv, cfg, btResRa.data, { activateTxs: [activateTx], scanBlockscout: true });
    if (!sy.ok) return J({ ok: false, error: sy.error }, sy.status || 400);
    return J({ ok: true, addedActivates: sy.addedActivates, activateCount: sy.ledger.activates.length });
  }

  // 4.6d 手动/自动全量同步专户 Gauge 领息与涡轮激活归因总账
  if (act === "sync_claim_ledger") {
    if (!isAddr(cfg.vault)) return J({ ok: false, error: "尚未绑定专户地址" }, 400);
    const btResSc = await kvGetArrayStrict(kv, K_BATCHES, "期次表");
    if (!btResSc.ok) return J({ ok: false, error: btResSc.error }, 503);
    const sy = await syncClaimLedger(kv, cfg, btResSc.data, {
      claimTxs: Array.isArray(b.claimTxs) ? b.claimTxs : [],
      activateTxs: Array.isArray(b.activateTxs) ? b.activateTxs : [],
      forceReverify: b.forceReverify === true,
      scanBlockscout: true,
      maxPages: 4
    });
    if (!sy.ok) return J({ ok: false, error: sy.error }, sy.status || 503);
    return J({
      ok: true,
      addedClaims: sy.addedClaims,
      addedActivates: sy.addedActivates,
      prunedClaims: sy.prunedClaims || 0,
      prunedActivates: sy.prunedActivates || 0,
      claimCount: sy.ledger.claims.length,
      activateCount: sy.ledger.activates.length,
      lastClaimAtByPool: sy.ledger.lastClaimAtByPool,
      verifyErrors: sy.verifyErrors
    });
  }

  // 4.6e 一键关闭专户自动参团并撤回所有开放期次中的专户自动排队份额（持有共享全局锁 K_SETTLE_RESYNC_LOCK + 禁止在未校准旧账前并发写份额！）
  if (act === "disable_vault_automatch") {
    if (!isAddr(cfg.vault)) return J({ ok: false, error: "尚未绑定专户地址" }, 400);
    const [rsLkDa0, legDa] = await Promise.all([
      checkResyncLockBusy(kv),
      hasPendingLegacyResyncStrict(kv)
    ]);
    if (!rsLkDa0.ok || !legDa.ok) return J({ ok: false, error: rsLkDa0.error || legDa.error }, 503);
    if (rsLkDa0.busy) return J({ ok: false, code: "RESYNC_IN_PROGRESS", error: rsLkDa0.error }, 409);
    if (legDa.pending) return J({ ok: false, code: "LEGACY_SETTLEMENT_RESYNC_REQUIRED", error: "🚨 请先完成页面顶部的「历史分账校准（" + legDa.roundId + "）」，再关闭专户自动参团！" }, 409);

    const chainDa = await readVaultChain(cfg.vault).catch(() => null);
    if (!chainDa || !chainDa.vault || chainDa.vault.rpcFailed) {
      return J({ ok: false, code: "VAULT_BALANCE_RPC_FAIL", error: "⚠️ 读链获取专户余额失败（已熔断），请 3 秒后重试" }, 503);
    }
    const rsLkDa1 = await checkResyncLockBusy(kv);
    if (!rsLkDa1.ok) return J({ ok: false, error: rsLkDa1.error }, 503);
    if (rsLkDa1.busy) return J({ ok: false, code: "RESYNC_IN_PROGRESS", error: rsLkDa1.error }, 409);

    const lockTokDa = randId("DALK");
    const lockExpDa = Date.now() + 180000;
    await kv.put(K_SETTLE_RESYNC_LOCK, lockTokDa, { expirationTtl: 180 });
    const chkDaLk = await kvGetTextStrict(kv, K_SETTLE_RESYNC_LOCK, "关闭自动参团写锁回读");
    if (!chkDaLk.ok || chkDaLk.data !== lockTokDa) {
      return J({ ok: false, code: "RESYNC_LOCK_RACE", error: "检测到并发校准或写锁竞争，请稍后重试" }, 409);
    }

    try {
      const [rawCfgDa, btResDa, enResDa, pyResDa, rfLedDa] = await Promise.all([
        kvGetJsonStrict(kv, K_CFG, "专户配置"),
        kvGetArrayStrict(kv, K_BATCHES, "期次表"),
        kvGetArrayStrict(kv, K_ENTRIES, "份额表"),
        kvGetArrayStrict(kv, K_PAYOUTS, "打款表"),
        loadRfLedgerStrict(kv)
      ]);
      if (!rawCfgDa.ok || !btResDa.ok || !enResDa.ok || !pyResDa.ok || !rfLedDa.ok) {
        return J({ ok: false, error: rawCfgDa.error || btResDa.error || enResDa.error || pyResDa.error || rfLedDa.error }, 503);
      }
      const obDa = await loadPendingVaultObligationsStrict(kv, pyResDa.data, { allowDegradedRebalance: true });
      if (!obDa.ok) return J({ ok: false, code: obDa.code || "", error: obDa.error }, obDa.status || 503);
      const batches = btResDa.data;
      const entries = enResDa.data;
      const targetIds = [];
      let releasedWei = 0n;
      for (const e of entries) {
        if (!e || e.status !== "queued" || e.side !== "ail" || e.depositTx !== "vault-balance") continue;
        const bt = batches.find((x) => x && x.id === e.batchId);
        if (bt && isBatchLaunchPlanActive(bt)) {
          return J({ ok: false, code: "BATCH_LAUNCH_LOCKED", error: "🚨 期次 " + bt.id + " 处于发车冻结中，暂不可撤回专户份额！" }, 409);
        }
        targetIds.push(e.id);
        releasedWei += toBi(e.amtWei);
      }
      const [lkOwnDa, actDaChk] = await Promise.all([
        assertResyncLockOwned(kv, lockTokDa, "", lockExpDa),
        kvGetJsonStrict(kv, K_RESYNC_ACTIVE, "在途校准复查")
      ]);
      if (!lkOwnDa.ok) return J({ ok: false, code: lkOwnDa.code || "", error: lkOwnDa.error }, lkOwnDa.status || 409);
      if (!actDaChk.ok) return J({ ok: false, error: actDaChk.error }, 503);
      if (!actDaChk.missing && actDaChk.data && actDaChk.data.unlockTx) {
        return J({ ok: false, code: "RESYNC_IN_PROGRESS", error: "🚨 检测到在途分账校准门禁（K_RESYNC_ACTIVE），已拦截禁止写份额！" }, 409);
      }
      const savedRawCfg = (!rawCfgDa.missing && rawCfgDa.data && typeof rawCfgDa.data === "object") ? rawCfgDa.data : {};
      const nextCfg = { ...savedRawCfg, vault: cfg.vault, autoMatchVault: false, updatedAt: Date.now() };
      await kv.put(K_CFG, JSON.stringify(nextCfg));
      if (targetIds.length) {
        const keptEntries = entries.filter((e) => !e || !targetIds.includes(e.id));
        const reb = rebalanceQueuedAil(batches, keptEntries, chainDa, { ...cfg, autoMatchVault: false }, buildRebalanceOpts(obDa.payouts, rfLedDa, obDa.prepStatesMap, 0n, { balanceUnavailable: obDa.balanceUnavailable }));
        try {
          await kv.put(K_ENTRIES, JSON.stringify(trimEntries(reb.entries, obDa.pendingExitEntryIds)));
        } catch (e) {
          return J({ ok: false, partialSync: true, autoMatchVault: false, error: "⚠️ 已关闭自动参团开关，但撤回专户排队份额写入超时，请直接再点一次完成清理！" }, 503);
        }
      }
      return J({
        ok: true,
        autoMatchVault: false,
        removedIds: targetIds,
        releasedAil: toDec(releasedWei, 18)
      });
    } finally {
      try { if ((await kv.get(K_SETTLE_RESYNC_LOCK)) === lockTokDa) await kv.delete(K_SETTLE_RESYNC_LOCK); } catch (e) {}
    }
  }

  // 4.6e2 全员默认自动 0 Gas 复投分批引擎（满 0.005 AiLGNS 自动入池，已手动关闭自动复投的客户严格跳过；单次最多处理 12 位防子请求超限）
  if (act === "run_auto_reinvest") {
    if (!isAddr(cfg.vault)) return J({ ok: false, error: "撮合专户钱包尚未绑定，无法执行自动复投" }, 400);
    if (cfg.paused) return J({ ok: false, error: "当前已暂停新单接入，暂不可执行自动复投" }, 400);

    // 严格 JSON 原始类型与范围校验（获锁/读取前拒收非法参数，杜绝 dryRun:"true" 触发真实扣账或 limit 静默放大！）
    const maxLim = LPMATCH.autoReinvestChunkLimit || 12;
    if (b.dryRun !== undefined && typeof b.dryRun !== "boolean") {
      return J({ ok: false, error: "参数 dryRun 必须为布尔值（true/false）" }, 400);
    }
    const dryRun = b.dryRun === true;
    let limit = maxLim;
    if (b.limit !== undefined) {
      if (typeof b.limit !== "number" || !Number.isSafeInteger(b.limit) || b.limit < 1 || b.limit > maxLim) {
        return J({ ok: false, error: "参数 limit 必须为 1 至 " + maxLim + " 的安全整数" }, 400);
      }
      limit = b.limit;
    }
    if (b.cursor !== undefined && typeof b.cursor !== "string") {
      return J({ ok: false, error: "参数 cursor 必须为字符串" }, 400);
    }
    const cursorRaw = typeof b.cursor === "string" ? b.cursor.trim() : "";
    const cursor = cursorRaw ? low(cursorRaw) : "";
    if (cursor && !isAddr(cursor)) {
      return J({ ok: false, error: "分页游标地址格式非法" }, 400);
    }

    const [rsLkAr0, legRsAr] = await Promise.all([
      checkResyncLockBusy(kv),
      hasPendingLegacyResyncStrict(kv)
    ]);
    if (!rsLkAr0.ok || !legRsAr.ok) return J({ ok: false, error: rsLkAr0.error || legRsAr.error }, 503);
    if (rsLkAr0.busy) return J({ ok: false, code: "RESYNC_IN_PROGRESS", error: rsLkAr0.error }, 409);
    if (legRsAr.pending) {
      return J({ ok: false, code: "LEGACY_SETTLEMENT_RESYNC_REQUIRED", error: "🚨 存在待校准的历史跨池分账，校准完成前禁止执行自动复投！" }, 409);
    }

    let lockTokAr = "";
    let lockExpAr = 0;
    const heldUserLocks = [];
    const releaseSingleUserLock = async (u, tok) => {
      const idx = heldUserLocks.findIndex((x) => x.u === u && x.tok === tok);
      if (idx >= 0) heldUserLocks.splice(idx, 1);
      try {
        if ((await kv.get(K_UCLAIM_LOCK + u)) === tok) await kv.delete(K_UCLAIM_LOCK + u);
      } catch (e) {}
    };

    try {
      if (!dryRun) {
        lockTokAr = randId("ARLK");
        lockExpAr = Date.now() + 240000;
        await kv.put(K_SETTLE_RESYNC_LOCK, lockTokAr, { expirationTtl: 240 });
        const chkArLk = await kvGetTextStrict(kv, K_SETTLE_RESYNC_LOCK, "自动复投全局写锁回读");
        if (!chkArLk.ok || chkArLk.data !== lockTokAr) {
          return J({ ok: false, code: "RESYNC_LOCK_RACE", error: "检测到并发校准/复投操作，已拦截请重试" }, 409);
        }
      }

      const [rawCfgAr, actArChk, btResAr, enResAr, pyResAr, rfLedAr, payLedAr, blResAr, chainArLive] = await Promise.all([
        kvGetJsonStrict(kv, K_CFG, "专户配置"),
        kvGetJsonStrict(kv, K_RESYNC_ACTIVE, "在途校准门禁"),
        kvGetArrayStrict(kv, K_BATCHES, "期次表"),
        kvGetArrayStrict(kv, K_ENTRIES, "份额表"),
        kvGetArrayStrict(kv, K_PAYOUTS, "打款表"),
        loadRfLedgerStrict(kv),
        loadPayLedgerStrict(kv),
        loadBlacklistMapStrict(kv),
        readVaultChain(cfg.vault).catch(() => null)
      ]);
      if (!rawCfgAr.ok || !actArChk.ok || !btResAr.ok || !enResAr.ok || !pyResAr.ok || !rfLedAr.ok || !payLedAr.ok || !blResAr.ok) {
        return J({ ok: false, error: rawCfgAr.error || actArChk.error || btResAr.error || enResAr.error || pyResAr.error || rfLedAr.error || payLedAr.error || blResAr.error }, 503);
      }
      if (!actArChk.missing && actArChk.data && actArChk.data.unlockTx) {
        return J({ ok: false, code: "RESYNC_IN_PROGRESS", error: "🚨 检测到在途分账校准门禁，已暂停自动复投！" }, 409);
      }
      const cfgLive = (!rawCfgAr.missing && rawCfgAr.data && typeof rawCfgAr.data === "object")
        ? { ...cfg, ...rawCfgAr.data }
        : cfg;
      if (cfgLive.paused) {
        return J({ ok: false, error: "当前已暂停新单接入，已中止自动复投" }, 400);
      }
      if (low(cfgLive.vault) !== low(cfg.vault)) {
        return J({ ok: false, code: "VAULT_CFG_CHANGED", error: "专户配置发生变更，请刷新后重试自动复投" }, 409);
      }

      let chainAr = chainArLive;
      let ailPxLive = (chainAr && chainAr.ailPxLive === true && Number.isFinite(Number(chainAr.ailPx)) && Number(chainAr.ailPx) > 0)
        ? Number(chainAr.ailPx)
        : 0;
      if (!(ailPxLive > 0)) {
        const cachedHit = await kv.get("lpmatch:chain_cache:" + low(cfgLive.vault), "json").catch(() => null);
        const cachedChain = (cachedHit && cachedHit.data && typeof cachedHit.data === "object") ? cachedHit.data : null;
        const cacheAge = cachedHit && cachedHit.at ? (Date.now() - Number(cachedHit.at)) : Infinity;
        if (
          cachedChain &&
          cachedChain.ailPxLive === true &&
          cacheAge >= 0 &&
          cacheAge < 300000 &&
          Number.isFinite(Number(cachedChain.ailPx)) &&
          Number(cachedChain.ailPx) > 0
        ) {
          ailPxLive = Number(cachedChain.ailPx);
          if (!chainAr || chainAr.ailPxLive !== true) chainAr = cachedChain;
        }
      }
      if (!dryRun && !(ailPxLive > 0)) {
        return J({
          ok: false,
          code: "PRICE_UNAVAILABLE",
          ledgerCommitted: false,
          deductionState: "not_committed",
          error: "链上 AiLGNS 实时价格读取失败（已拒用兜底估值且未扣账），请稍后重试"
        }, 503);
      }

      const batches = btResAr.data;
      let entries = enResAr.data;
      let prMetaAr;
      try {
        prMetaAr = await mergePendingPayoutReqs(kv, pyResAr.data, { strict: true, withMeta: true });
      } catch (e) {
        return J({ ok: false, error: (e && e.message) || "待打款请求键枚举失败" }, 503);
      }
      let payouts = prMetaAr.payouts;
      const payLedByPyInit = (payLedAr && payLedAr.byPayout && typeof payLedAr.byPayout === "object") ? payLedAr.byPayout : {};
      const stateCheckIdsAr = [...new Set([
        ...payouts.filter((p) => p && (p.status === "requested" || p.status === "prepared" || (p.kind === "reinvest" && !payLedByPyInit[p.id]))).map((p) => p.id),
        ...entries.filter((e) => e && e.status === "reinvest_pending" && e.reinvestId).map((e) => String(e.reinvestId)),
        ...(prMetaAr.reqIds || [])
      ].filter(Boolean))];
      const stResAr = await loadPayStatesStrict(kv, stateCheckIdsAr);
      if (!stResAr.ok) return J({ ok: false, error: stResAr.error }, 503);

      entries = reconcileEntriesWithRefundLedger(entries, rfLedAr).entries;
      const prcAr = reconcileWithPayLedger(entries, payouts, payLedAr, stResAr.map, rfLedAr);
      entries = prcAr.entries;
      payouts = prcAr.payouts;

      const pickOpenTargetBatch = (btList, refMs) => {
        const prioRank = (bt) => (cfgLive.matchPriority === "apr_first"
          ? (bt.poolId === "glgns" ? 0 : 1)
          : (bt.poolId === "lgns" ? 0 : 1));
        return (Array.isArray(btList) ? btList : [])
          .filter((bt) => {
            if (!bt || bt.status !== "open" || isBatchLaunchPlanActive(bt, refMs)) return false;
            const cAt = Number(bt.closeAt) || ((Number(bt.createdAt) || refMs) + (Number(bt.countdownDays) || LPMATCH.defaultCountdownDays) * 86400e3);
            return !(cAt > 0 && refMs >= cAt);
          })
          .sort((x, y) => (prioRank(x) - prioRank(y)) || ((Number(x.createdAt) || 0) - (Number(y.createdAt) || 0)))[0] || null;
      };

      const nowMs = Date.now();
      const targetBt = pickOpenTargetBatch(batches, nowMs);
      if (!targetBt) {
        return J({ ok: false, code: "NO_OPEN_BATCH", error: "当前暂无募集中的开放拼车期次，无法执行默认自动复投，请先新开一期拼车！" }, 409);
      }

      const candPack = buildAutoReinvestCandidates(entries, payouts, stResAr.map, blResAr.map, cfgLive, prcAr.conflicts || [], nowMs);
      if (!candPack.ok) {
        return J({ ok: false, code: candPack.code || "LEDGER_CONFLICT", error: candPack.error }, 409);
      }

      const afterCursor = cursor
        ? candPack.candidates.filter((c) => c.user > cursor)
        : candPack.candidates.slice();

      const MAX_SCAN = 48;
      const scanStartMs = Date.now();
      const selected = [];
      const skippedOptOut = [];
      const skippedBusy = [];
      const skippedReadErr = [];
      let scannedCount = 0;
      let lastScannedUser = "";

      const accountedRewardReqIds = new Set(
        payouts
          .filter((p) => p && p.kind === "reward" && p.status === "requested" && p.id)
          .map((p) => String(p.id))
      );

      for (const cand of afterCursor) {
        if (selected.length >= limit || scannedCount >= MAX_SCAN) break;
        if (!dryRun && selected.length > 0 && (Date.now() - scanStartMs) > 25000) break;
        scannedCount++;
        lastScannedUser = cand.user;

        // 1) 严格 fail-closed 读取单用户自动复投偏好（KV 异常或数据损坏绝不视为开启！）
        const pref1 = await loadUserAutoReinvestStrict(kv, cand.user);
        if (!pref1.ok) {
          skippedReadErr.push(cand.user);
          continue;
        }
        if (pref1.enabled === false) {
          skippedOptOut.push(cand.user);
          continue;
        }

        // 2) 非预演模式下先抢单用户 K_UCLAIM_LOCK（180s 租约覆盖整批提交窗口），再二次复读偏好与在途状态
        let uLockTok = "";
        if (!dryRun) {
          const prevULk = await kvGetTextStrict(kv, K_UCLAIM_LOCK + cand.user, "单用户复投互斥锁");
          if (!prevULk.ok) {
            skippedReadErr.push(cand.user);
            continue;
          }
          if (!prevULk.missing && prevULk.data) {
            skippedBusy.push(cand.user);
            continue;
          }
          uLockTok = randId("ARU");
          await kv.put(K_UCLAIM_LOCK + cand.user, uLockTok, { expirationTtl: 180 });
          const verULk = await kvGetTextStrict(kv, K_UCLAIM_LOCK + cand.user, "单用户复投互斥锁回读");
          if (!verULk.ok || verULk.data !== uLockTok) {
            try { if ((await kv.get(K_UCLAIM_LOCK + cand.user)) === uLockTok) await kv.delete(K_UCLAIM_LOCK + cand.user); } catch (e) {}
            skippedBusy.push(cand.user);
            continue;
          }
          heldUserLocks.push({ u: cand.user, tok: uLockTok });

          const pref2 = await loadUserAutoReinvestStrict(kv, cand.user);
          if (!pref2.ok) {
            await releaseSingleUserLock(cand.user, uLockTok);
            skippedReadErr.push(cand.user);
            continue;
          }
          if (pref2.enabled === false) {
            await releaseSingleUserLock(cand.user, uLockTok);
            skippedOptOut.push(cand.user);
            continue;
          }
        }

        // 3) 精确检查 65s 冷却键（损坏记录按 fail-closed 视为繁忙）+ 单用户精确索引 K_USER_PAY_REQS
        const [cdU, uIdxR] = await Promise.all([
          kvGetJsonStrict(kv, K_UCLAIM_COOLDOWN + cand.user, "单用户冷却键"),
          kvGetJsonStrict(kv, K_USER_PAY_REQS + cand.user, "单用户待发索引")
        ]);
        if (!cdU.ok || !uIdxR.ok || (!uIdxR.missing && !Array.isArray(uIdxR.data))) {
          if (uLockTok) await releaseSingleUserLock(cand.user, uLockTok);
          skippedReadErr.push(cand.user);
          continue;
        }
        if (!cdU.missing) {
          const cdAt = cdU.data && typeof cdU.data === "object" ? Number(cdU.data.at) : NaN;
          if (!cdU.data || typeof cdU.data !== "object" || !Number.isFinite(cdAt) || cdAt <= 0 || (Date.now() - cdAt) < CLAIM_COOLDOWN_MS) {
            if (uLockTok) await releaseSingleUserLock(cand.user, uLockTok);
            skippedBusy.push(cand.user);
            continue;
          }
        }

        const uItems = uIdxR.missing ? [] : uIdxR.data;
        const pyIdSet = new Set(payouts.map((p) => p && String(p.id || "")).filter(Boolean));
        const payLedByPy = (payLedAr && payLedAr.byPayout && typeof payLedAr.byPayout === "object") ? payLedAr.byPayout : {};
        const unknownIds = [];
        for (const it of uItems) {
          const id = typeof it === "string" ? it.trim() : String((it && it.id) || "").trim();
          if (!id) continue;
          if (!stResAr.map[id] && !payLedByPy[id]) {
            unknownIds.push({ id, at: typeof it === "string" ? 0 : (Number(it && it.at) || 0) });
          }
        }
        let userHasUnsettledIdx = false;
        let userIdxReadFailed = false;
        const extraStMap = {};
        const extraMissingReqIds = [];
        if (unknownIds.length > 0) {
          const checkSlice = unknownIds.slice(0, MAX_USER_PAY_REQ_INDEX);
          const [stChecks, reqChecks] = await Promise.all([
            Promise.all(checkSlice.map((x) => kvGetJsonStrict(kv, K_PAY_STATE + x.id, "单用户索引状态核查 " + x.id))),
            Promise.all(checkSlice.map((x) => kvGetJsonStrict(kv, K_PAY_REQ + x.id, "单用户索引请求核查 " + x.id)))
          ]);
          for (let i = 0; i < checkSlice.length; i++) {
            const x = checkSlice[i];
            const sr = stChecks[i];
            const rr = reqChecks[i];
            if (!sr.ok || !rr.ok) {
              userIdxReadFailed = true;
              break;
            }
            if (!sr.missing && sr.data && typeof sr.data === "object") {
              extraStMap[x.id] = sr.data;
              const stName = String(sr.data.state || "");
              // 若该单在另一边缘节点已 paid 但尚未进入本次读取的 payLedAr，或处于任何非 cancelled/rejected_overdraft 活跃态，严禁并发自动复投！
              if (stName !== "cancelled" && stName !== "rejected_overdraft") {
                userHasUnsettledIdx = true;
                break;
              }
            } else if (!rr.missing && rr.data) {
              // 若为已在 payouts 中计入 reqLockedM 且无打款锁的 reward/requested 单，允许对其剩余余额复投；其它（未入 payouts 的新单或 prepared 复投）一律拦截跳过！
              const isAlreadyAccountedRewardReq = Boolean(
                accountedRewardReqIds.has(x.id) &&
                rr.data.kind === "reward" &&
                rr.data.status === "requested"
              );
              if (!isAlreadyAccountedRewardReq) {
                userHasUnsettledIdx = true;
                break;
              }
            } else {
              extraMissingReqIds.push(x.id);
              if (!pyIdSet.has(x.id) && (!(x.at > 0) || (Date.now() - x.at) < CLAIM_COOLDOWN_MS)) {
                userHasUnsettledIdx = true;
                break;
              }
            }
          }
        }
        if (userIdxReadFailed) {
          if (uLockTok) await releaseSingleUserLock(cand.user, uLockTok);
          skippedReadErr.push(cand.user);
          continue;
        }
        if (userHasUnsettledIdx) {
          if (uLockTok) await releaseSingleUserLock(cand.user, uLockTok);
          skippedBusy.push(cand.user);
          continue;
        }

        const amtWei = cand.claimableM * (10n ** 12n);
        const amt = microToNum(cand.claimableM);
        const plan = planRewardEntryCredits(entries, cand.user, { wei: amtWei, dec: 18 });
        if (!plan.ok || plan.shortfallMicro > 0n) {
          if (uLockTok) await releaseSingleUserLock(cand.user, uLockTok);
          skippedBusy.push(cand.user);
          continue;
        }

        const mergedStForDrop = { ...stResAr.map, ...extraStMap };
        const dropRes = collectTerminalDropIdsForUser(
          uItems,
          extraMissingReqIds,
          mergedStForDrop,
          payLedAr,
          payouts,
          nowMs
        );
        selected.push({
          user: cand.user,
          claimableM: cand.claimableM,
          amtWei,
          amt,
          plan,
          dropRes,
          uLockTok
        });
      }

      const remainingAfter = lastScannedUser
        ? afterCursor.filter((c) => c.user > lastScannedUser).length
        : 0;
      const hasMore = remainingAfter > 0;
      const nextCursor = hasMore ? lastScannedUser : "";

      if (dryRun || selected.length === 0) {
        return J({
          ok: true,
          dryRun,
          targetBatchId: targetBt.id,
          targetBatchTitle: targetBt.title,
          processed: 0,
          totalReinvestedAil: 0,
          scannedCount,
          candidateTotal: candPack.candidateUsers,
          belowThresholdUsers: candPack.belowThresholdUsers,
          belowThresholdAil: candPack.belowThresholdAil,
          skippedOptOutCount: skippedOptOut.length,
          skippedBusyCount: skippedBusy.length,
          skippedReadErrCount: skippedReadErr.length,
          remainingCandidates: remainingAfter,
          hasMore,
          nextCursor,
          results: dryRun ? selected.map((x) => ({ user: x.user, amt: x.amt })) : []
        });
      }

      // Phase 0：提交前二次校验全局互斥锁所有权、无在途校准门禁，并复核目标期次仍开放未截止
      const [lkPre1, actPre1, btFreshPre] = await Promise.all([
        assertResyncLockOwned(kv, lockTokAr, "", lockExpAr),
        kvGetJsonStrict(kv, K_RESYNC_ACTIVE, "在途校准复查"),
        kvGetArrayStrict(kv, K_BATCHES, "期次表复查")
      ]);
      if (!lkPre1.ok) return J({ ok: false, code: lkPre1.code || "", ledgerCommitted: false, deductionState: "not_committed", error: lkPre1.error }, lkPre1.status || 409);
      if (!actPre1.ok || !btFreshPre.ok) return J({ ok: false, ledgerCommitted: false, deductionState: "not_committed", error: actPre1.error || btFreshPre.error }, 503);
      if (!actPre1.missing && actPre1.data && actPre1.data.unlockTx) {
        return J({ ok: false, code: "RESYNC_IN_PROGRESS", ledgerCommitted: false, deductionState: "not_committed", error: "🚨 检测到在途分账校准门禁，已中止自动复投！" }, 409);
      }
      const freshNowPre = Date.now();
      const targetBtLive = btFreshPre.data.find((bt) => bt && bt.id === targetBt.id) || null;
      const targetBtCloseAt = targetBtLive
        ? (Number(targetBtLive.closeAt) || ((Number(targetBtLive.createdAt) || freshNowPre) + (Number(targetBtLive.countdownDays) || LPMATCH.defaultCountdownDays) * 86400e3))
        : 0;
      if (!targetBtLive || targetBtLive.status !== "open" || isBatchLaunchPlanActive(targetBtLive, freshNowPre) || (targetBtCloseAt > 0 && freshNowPre >= targetBtCloseAt)) {
        return J({ ok: false, code: "BATCH_NO_LONGER_OPEN", ledgerCommitted: false, deductionState: "not_committed", error: "目标期次已截止或进入发车流程，本次未扣账，请刷新后重试！" }, 409);
      }

      const preparedItems = [];
      const phase1Failed = [];

      // Phase 1：逐用户复核单用户锁与偏好后，先落完整 K_PAY_STATE[prepared]，再写 K_PAY_REQ / 单用户索引 / 实时冷却键（任一步失败即回滚，绝不遗留无状态孤立 REQ！）
      for (const it of selected) {
        const [uLkCheck, pref3] = await Promise.all([
          kvGetTextStrict(kv, K_UCLAIM_LOCK + it.user, "Phase1用户锁复查"),
          loadUserAutoReinvestStrict(kv, it.user)
        ]);
        if (!uLkCheck.ok || uLkCheck.data !== it.uLockTok) {
          skippedBusy.push(it.user);
          continue;
        }
        if (!pref3.ok) {
          skippedReadErr.push(it.user);
          continue;
        }
        if (pref3.enabled === false) {
          skippedOptOut.push(it.user);
          continue;
        }

        const prepTs = Date.now();
        const arHash = await sha256Hex("auto_reinv:" + it.user + ":" + targetBt.id + ":" + it.amtWei.toString() + ":" + prepTs + ":" + lockTokAr + ":" + randId("N"));
        const pyId = "PY-AR-" + arHash.slice(0, 20).toUpperCase();
        const enId = "EN-AR-" + arHash.slice(0, 20).toUpperCase();
        const uniqueReinvTx = "reinvest-" + pyId;

        const existStChk = await kvGetJsonStrict(kv, K_PAY_STATE + pyId, "复投单号碰撞核查");
        if (!existStChk.ok || !existStChk.missing) {
          phase1Failed.push({ user: it.user, stage: "id_collision", error: existStChk.error || "ID_EXISTS" });
          continue;
        }

        const entryBase = {
          id: enId,
          rootEntryId: enId,
          batchId: targetBt.id,
          poolId: targetBt.poolId,
          side: "ail",
          tokenSym: "AiLGNS",
          tokenAddr: LPMATCH.tokens.ailgns.addr,
          tokenDec: 18,
          user: it.user,
          amtWei: it.amtWei.toString(),
          amtNum: it.amt,
          sideDaiAtJoin: Math.round(it.amt * ailPxLive * 100) / 100,
          lpShares: "0",
          depositTx: uniqueReinvTx,
          reinvestId: pyId,
          reinvested: true,
          autoReinvested: true,
          depositAt: prepTs,
          status: "queued",
          earnedAil: 0,
          paidAil: 0,
          exitReqAt: 0,
          exitTx: "",
          returnTx: "",
          returnAmt: "",
          exitedAt: 0
        };
        const entryPending = { ...entryBase, status: "reinvest_pending" };
        const py = {
          id: pyId,
          kind: "reinvest",
          autoReinvest: true,
          entryId: entryBase.id,
          rootEntryId: entryBase.id,
          reinvestId: pyId,
          to: it.user,
          tokenSym: "AiLGNS",
          tokenAddr: LPMATCH.tokens.ailgns.addr,
          tokenDec: 18,
          amt: it.amt,
          paidWei: it.amtWei.toString(),
          status: "paid",
          reqAt: prepTs,
          paidAt: prepTs,
          payTx: uniqueReinvTx,
          note: "默认自动 0 Gas 分红复投拼车"
        };
        const prepRec = {
          v: 2,
          state: "prepared",
          payoutId: py.id,
          kind: "reinvest",
          autoReinvest: true,
          entryId: entryBase.id,
          rootEntryId: entryBase.id,
          reinvestId: py.id,
          reinvestEntry: entryBase,
          to: it.user,
          tokenAddr: LPMATCH.tokens.ailgns.addr,
          tokenSym: "AiLGNS",
          tokenDec: 18,
          paidWei: it.amtWei.toString(),
          reqWei: it.amtWei.toString(),
          paidAmt: it.amt,
          payTx: uniqueReinvTx,
          at: prepTs,
          payBlockAtMs: prepTs,
          by: "auto:" + auth.by,
          batchPayout: false,
          entryCredits: it.plan.credits,
          shortfallMicro: "0"
        };

        // 1) 先落包含完整 entryCredits + reinvestEntry 的权威准备态 K_PAY_STATE（崩溃时尚无 K_PAY_REQ 与扣账，不阻塞用户！）
        try {
          await kv.put(K_PAY_STATE + py.id, JSON.stringify(prepRec));
        } catch (e) {
          phase1Failed.push({ user: it.user, stage: "pay_state", error: (e && e.message) || String(e) });
          continue;
        }
        const prepWrittenAt = Date.now();
        // 2) 再写可发现准备请求 K_PAY_REQ（携带完整恢复标识）
        try {
          await kv.put(K_PAY_REQ + py.id, JSON.stringify({ ...py, status: "prepared", isReinvestSync: true, autoReinvest: true }));
        } catch (e) {
          await kv.delete(K_PAY_STATE + py.id).catch(() => {});
          phase1Failed.push({ user: it.user, stage: "pay_req", error: (e && e.message) || String(e) });
          continue;
        }
        // 3) 最后写单用户索引与实时时间戳 65s 冷却键（失败连同 REQ 与 STATE 一并清理回滚）
        try {
          const cdNow = Date.now();
          await recordUserPayReqId(kv, it.user, { ...py, status: "prepared", reqAt: cdNow }, { terminalDropIds: it.dropRes.drop });
          await kv.put(K_UCLAIM_COOLDOWN + it.user, JSON.stringify({ id: py.id, kind: "reinvest", auto: true, at: cdNow }), { expirationTtl: 65 });
        } catch (e) {
          await kv.delete(K_PAY_REQ + py.id).catch(() => {});
          await kv.delete(K_PAY_STATE + py.id).catch(() => {});
          phase1Failed.push({ user: it.user, stage: "index", error: (e && e.message) || String(e) });
          continue;
        }
        preparedItems.push({ ...it, entryBase, entryPending, py, prepRec, prepWrittenAt });
      }

      if (preparedItems.length === 0) {
        if (phase1Failed.length === 0) {
          return J({
            ok: true,
            partialSync: false,
            targetBatchId: targetBt.id,
            targetBatchTitle: targetBt.title,
            processed: 0,
            totalReinvestedAil: 0,
            scannedCount,
            candidateTotal: candPack.candidateUsers,
            belowThresholdUsers: candPack.belowThresholdUsers,
            belowThresholdAil: candPack.belowThresholdAil,
            skippedOptOutCount: skippedOptOut.length,
            skippedBusyCount: skippedBusy.length,
            skippedReadErrCount: skippedReadErr.length,
            remainingCandidates: remainingAfter,
            hasMore,
            nextCursor,
            results: []
          });
        }
        return J({
          ok: false,
          code: "AUTO_REINVEST_PREPARE_FAILED",
          ledgerCommitted: false,
          deductionState: "not_committed",
          error: "本批自动复投准备态写入失败，尚未发生任何扣账，请稍后重试",
          phase1Failed
        }, 503);
      }

      // Phase 2：持锁复核后，保留完整 stResAr.map 做对账模拟，单次原子重读封顶写入 K_ENTRIES（新份额处于不可发车/不可退款的 reinvest_pending 隔离态）
      const lkPre2 = await assertResyncLockOwned(kv, lockTokAr, "", lockExpAr);
      if (!lkPre2.ok) {
        return J({
          ok: false,
          code: lkPre2.code || "",
          ledgerCommitted: false,
          deductionState: "not_committed",
          partialSync: true,
          preparedIds: preparedItems.map((x) => x.py.id),
          error: lkPre2.error
        }, lkPre2.status || 409);
      }

      const simEntries = preparedItems.map((x) => x.entryPending).concat(entries);
      const simPayouts = preparedItems.map((x) => x.py).concat(payouts);
      const simPaidMap = { ...(stResAr.map || {}) };
      const batchPyIdSet = new Set();
      for (const x of preparedItems) {
        simPaidMap[x.py.id] = { ...x.prepRec, state: "paid" };
        batchPyIdSet.add(x.py.id);
      }
      const appliedAr = reconcileWithPayLedger(simEntries, simPayouts, payLedAr, simPaidMap, rfLedAr);
      const newBatchConflicts = (appliedAr.conflicts || []).filter((c) => c && (!c.user || batchPyIdSet.has(String(c.payoutId || ""))));
      if (newBatchConflicts.length > 0) {
        await Promise.all(preparedItems.map(async (x) => {
          try {
            await kv.put(K_PAY_STATE + x.py.id, JSON.stringify({
              ...x.prepRec,
              state: "rejected_overdraft",
              reinvestClosed: true,
              rejectedAt: Date.now()
            }));
            await kv.delete(K_PAY_REQ + x.py.id).catch(() => {});
          } catch (e2) {}
        }));
        return J({
          ok: false,
          code: "LEDGER_CONFLICT",
          ledgerCommitted: false,
          deductionState: "not_committed",
          error: "🚨 复投对账模拟检测到账本冲突，已中止扣账并回滚准备态！"
        }, 409);
      }

      try {
        await mergeEntriesFreshAndPut(kv, appliedAr.entries, preparedItems.map((x) => x.entryPending), null);
      } catch (e) {
        if (e && e.code === "CONCURRENT_REINVEST_OVERDRAFT") {
          // mergeEntriesFreshAndPut 在落盘前熔断抛出，K_ENTRIES 未发生扣账：将本批 prepared 全部原子转 rejected_overdraft 并清理临时键
          await Promise.all(preparedItems.map(async (x) => {
            try {
              await kv.put(K_PAY_STATE + x.py.id, JSON.stringify({
                ...x.prepRec,
                state: "rejected_overdraft",
                reinvestClosed: true,
                shortfallMicro: e.shortfallMicro || "1",
                rejectedAt: Date.now()
              }));
              await kv.delete(K_PAY_REQ + x.py.id).catch(() => {});
              const cdCur = await kvGetJsonStrict(kv, K_UCLAIM_COOLDOWN + x.user, "回滚透支冷却");
              if (cdCur.ok && !cdCur.missing && cdCur.data && cdCur.data.id === x.py.id) {
                await kv.delete(K_UCLAIM_COOLDOWN + x.user).catch(() => {});
              }
            } catch (e2) {}
          }));
          return J({
            ok: false,
            code: "CONCURRENT_REINVEST_OVERDRAFT",
            ledgerCommitted: false,
            deductionState: "not_committed",
            error: e.message
          }, 409);
        }
        return J({
          ok: false,
          partialSync: true,
          ledgerCommitted: "unknown",
          deductionState: "unknown",
          preparedIds: preparedItems.map((x) => x.py.id),
          error: "⚠️ 批量自动复投扣账写入超时（结果未知，切勿盲目重跑；准备态份额已隔离保护），请查看后台红色修复框核验或回滚：" + ((e && e.message) || e)
        }, 503);
      }

      // Phase 3：份额实扣已确认！将每笔 K_PAY_STATE 晋升为永久权威 paid（兼容 KV 单键 1 次/秒限速，遇限速自动退避重试 1 次）
      const lkPre3 = await assertResyncLockOwned(kv, lockTokAr, "", lockExpAr);
      if (!lkPre3.ok) {
        return J({
          ok: false,
          partialSync: true,
          ledgerCommitted: true,
          deductionState: "committed",
          code: lkPre3.code || "",
          preparedIds: preparedItems.map((x) => x.py.id),
          error: lkPre3.error + "（份额已扣账且处于隔离态，请在后台红色修复框一键核验入池）"
        }, lkPre3.status || 409);
      }

      const promotedItems = [];
      const failedPromoteItems = [];
      const commitTs = Date.now();
      await Promise.all(preparedItems.map(async (x) => {
        const doneRec = { ...x.prepRec, state: "paid", reinvestEntry: x.entryBase, committedAt: commitTs };
        const tryPutPaid = async () => {
          await kv.put(K_PAY_STATE + x.py.id, JSON.stringify(doneRec));
        };
        try {
          const elapsed = Date.now() - (x.prepWrittenAt || 0);
          if (elapsed >= 0 && elapsed < 1100 && preparedItems.length <= 4) {
            await new Promise((r) => setTimeout(r, 1100 - elapsed));
          }
          await tryPutPaid();
          promotedItems.push({ ...x, doneRec });
        } catch (e1) {
          // Cloudflare KV 单键 1 次/秒写入限速自动退避重试 1 次
          try {
            await new Promise((r) => setTimeout(r, 1150));
            await tryPutPaid();
            promotedItems.push({ ...x, doneRec });
          } catch (e2) {
            failedPromoteItems.push({ ...x, payoutId: x.py.id, error: (e2 && e2.message) || String(e2) });
          }
        }
      }));

      if (promotedItems.length === 0) {
        return J({
          ok: false,
          partialSync: true,
          ledgerCommitted: true,
          deductionState: "committed",
          failedPromoteItems: failedPromoteItems.map((x) => ({ payoutId: x.py.id, user: x.user, error: x.error })),
          error: "⚠️ 自动复投份额已扣账，但权威状态晋升全部超时（准备态份额已隔离），请在后台红色修复框一键核验入池！"
        }, 503);
      }

      // Phase 4：严格按实际晋升结果构造派生列表与权威状态映射（严禁把未晋升项标为 paid！）
      const syncFails = [];
      const actualBatchPayouts = promotedItems.map((x) => x.py)
        .concat(failedPromoteItems.map((x) => ({ ...x.py, status: "prepared" })))
        .concat(payouts);
      const batchStatePatch = {};
      for (const x of promotedItems) batchStatePatch[x.py.id] = x.doneRec;
      for (const x of failedPromoteItems) {
        const reChk = await kvGetJsonStrict(kv, K_PAY_STATE + x.py.id, "失败晋升单复查").catch(() => ({ ok: false }));
        batchStatePatch[x.py.id] = (reChk.ok && !reChk.missing && reChk.data) ? reChk.data : x.prepRec;
      }

      const obAr = await loadPendingVaultObligationsStrict(kv, actualBatchPayouts, { allowDegradedRebalance: true });
      await Promise.all([
        mergePayLedgerFreshAndPut(kv, promotedItems.map((x) => x.doneRec)).catch((e) => { syncFails.push("ledger:" + ((e && e.message) || e)); }),
        mergePayoutsFreshAndPut(kv, promotedItems.map((x) => x.py), promotedItems.map((x) => x.py)).catch((e) => { syncFails.push("payouts:" + ((e && e.message) || e)); })
      ]);

      // 若存在部分晋升失败且当前无法取得一致负债快照，暂停配平与激活，保留恢复键供管理员一键完成！
      if (!syncFails.length && failedPromoteItems.length > 0 && !obAr.ok) {
        syncFails.push("obligations_unavailable_with_partial_promote");
      }

      if (!syncFails.length) {
        const lkPre4 = await assertResyncLockOwned(kv, lockTokAr, "", lockExpAr);
        if (!lkPre4.ok) {
          syncFails.push("lock:" + lkPre4.error);
        } else {
          const mergedPrepMapAr = {
            ...(stResAr.map || {}),
            ...((obAr.ok && obAr.prepStatesMap) || {}),
            ...batchStatePatch
          };
          const rebOptsAr = buildRebalanceOpts(
            obAr.ok ? obAr.payouts : actualBatchPayouts,
            rfLedAr,
            mergedPrepMapAr,
            0n,
            { balanceUnavailable: !obAr.ok || obAr.balanceUnavailable }
          );
          const actIds = promotedItems.map((x) => x.entryBase.id);
          const ALLOWED_ACTIVATED_STATUS = new Set(["queued", "active", "exit_requested", "refund_requested"]);
          const ailAddrL = low(LPMATCH.tokens.ailgns.addr);
          await mergeEntriesFreshAndPut(
            kv,
            [],
            [],
            { batches: btFreshPre.data, chain: chainAr, cfg: cfgLive, opts: rebOptsAr },
            { activateEntryIds: actIds, pendingExitEntryIds: obAr.ok ? obAr.pendingExitEntryIds : null }
          ).then((mr) => {
            const listMr = (mr && Array.isArray(mr.entries)) ? mr.entries : [];
            for (const x of promotedItems) {
              const seenIds = new Set();
              let hasPending = false;
              let hasInvalid = false;
              let sumWei = 0n;
              for (const e of listMr) {
                if (!e || !e.id) continue;
                const matchX = (e.id === x.entryBase.id || e.rootEntryId === x.entryBase.id || String(e.reinvestId || "") === String(x.py.id));
                if (!matchX || seenIds.has(e.id)) continue;
                seenIds.add(e.id);
                if (e.status === "reinvest_pending") {
                  hasPending = true;
                  continue;
                }
                if (
                  !ALLOWED_ACTIVATED_STATUS.has(e.status) ||
                  low(e.user) !== x.user ||
                  e.tokenSym !== "AiLGNS" ||
                  low(e.tokenAddr) !== ailAddrL
                ) {
                  hasInvalid = true;
                  continue;
                }
                sumWei += toBi(e.amtWei || 0n);
              }
              if (hasPending || hasInvalid || seenIds.size === 0 || sumWei !== x.amtWei) {
                syncFails.push("activate_verify:" + x.py.id);
              }
            }
          }).catch((e) => { syncFails.push("activate:" + ((e && e.message) || e)); });
        }
      }

      if (syncFails.length) {
        return J({
          ok: false,
          partialSync: true,
          ledgerCommitted: true,
          deductionState: "committed",
          processed: promotedItems.length,
          failedPromoteCount: failedPromoteItems.length,
          failedPromoteItems: failedPromoteItems.map((x) => ({ payoutId: x.py.id, user: x.user, error: x.error })),
          promotedIds: promotedItems.map((x) => x.py.id),
          error: "⚠️ " + promotedItems.length + " 笔自动复投权威记录已落盘，但派生同步/激活验收未完全通过（" + syncFails.join("; ") + "），请在后台红色修复框一键激活入池！"
        }, 503);
      }

      // Phase 5：全部激活验收通过后，清理临时 K_PAY_REQ 与过期索引键，并后台发送站内通知
      const delReqIds = new Set();
      for (const x of promotedItems) {
        delReqIds.add(x.py.id);
        for (const sid of (x.dropRes && x.dropRes.staleReqDeleteIds) || []) delReqIds.add(sid);
      }
      await Promise.all(Array.from(delReqIds).map((rid) => kv.delete(K_PAY_REQ + rid).catch(() => {})));

      let totalReinvestedMicro = 0n;
      const inboxPairs = [];
      for (const x of promotedItems) {
        totalReinvestedMicro += x.claimableM;
        inboxPairs.push([
          x.user,
          "🔁 LP 拼车分红已自动 0 Gas 复投进 " + targetBt.title + "：+" + formatWeiExact(x.amtWei, 18) + " AiLGNS（发车前可 0 Gas 申请退回，或到「LP 拼车 → 我的份额」随时关闭自动复投改为手动领取）。"
        ]);
      }
      await fireInboxBg(runBg, kv, inboxPairs);

      return J({
        ok: true,
        partialSync: failedPromoteItems.length > 0,
        ledgerCommitted: true,
        deductionState: "committed",
        targetBatchId: targetBt.id,
        targetBatchTitle: targetBt.title,
        processed: promotedItems.length,
        totalReinvestedAil: microToNum(totalReinvestedMicro),
        scannedCount,
        candidateTotal: candPack.candidateUsers,
        belowThresholdUsers: candPack.belowThresholdUsers,
        belowThresholdAil: candPack.belowThresholdAil,
        skippedOptOutCount: skippedOptOut.length,
        skippedBusyCount: skippedBusy.length,
        skippedReadErrCount: skippedReadErr.length,
        failedPromoteCount: failedPromoteItems.length,
        failedPromoteItems: failedPromoteItems.map((x) => ({ payoutId: x.py.id, user: x.user, error: x.error })),
        phase1FailedCount: phase1Failed.length,
        remainingCandidates: remainingAfter,
        hasMore,
        nextCursor,
        results: promotedItems.map((x) => ({
          user: x.user,
          payoutId: x.py.id,
          entryId: x.entryBase.id,
          amt: x.amt
        }))
      });
    } finally {
      await Promise.all(heldUserLocks.slice().map((lk) => releaseSingleUserLock(lk.u, lk.tok)));
      if (lockTokAr) {
        try { if ((await kv.get(K_SETTLE_RESYNC_LOCK)) === lockTokAr) await kv.delete(K_SETTLE_RESYNC_LOCK); } catch (e) {}
      }
    }
  }

  // 4.6f 历史旧版跨池错账一次性精准冲正（preview:true 100% 零写入只读 + 持久化 K_RESYNC_ACTIVE + 全前置校验 + 4 阶段严格顺序原子提交）
  if (act === "resync_settlement") {
    const unlockTx = low(b.unlockTx || b.tx || "");
    const previewOnly = b.preview === true;
    if (!isTx(unlockTx)) return J({ ok: false, error: "缺少待校准的解锁交易号 unlockTx" }, 400);
    if (!isAddr(cfg.vault)) return J({ ok: false, error: "尚未绑定专户地址" }, 400);

    let lockTokRs = "";
    let lockExpRs = 0;
    if (!previewOnly) {
      const [prevLk, actRsPre] = await Promise.all([
        kvGetTextStrict(kv, K_SETTLE_RESYNC_LOCK, "校准全局互斥锁"),
        kvGetJsonStrict(kv, K_RESYNC_ACTIVE, "在途校准索引")
      ]);
      if (!prevLk.ok || !actRsPre.ok) return J({ ok: false, error: prevLk.error || actRsPre.error }, 503);
      if (!prevLk.missing && prevLk.data) {
        return J({ ok: false, code: "RESYNC_IN_PROGRESS", error: "已有分账校准任务正在执行中，请稍候刷新" }, 409);
      }
      if (!actRsPre.missing && actRsPre.data && isTx(actRsPre.data.unlockTx) && low(actRsPre.data.unlockTx) !== unlockTx) {
        return J({ ok: false, code: "ANOTHER_RESYNC_ACTIVE", error: "🚨 存在另一笔未完成的分账校准（" + actRsPre.data.unlockTx.slice(0, 14) + "…），请先续跑完成！" }, 409);
      }
      lockTokRs = randId("RSLK");
      lockExpRs = Date.now() + 300000;
      await kv.put(K_SETTLE_RESYNC_LOCK, lockTokRs, { expirationTtl: 300 });
      const chkLk = await kvGetTextStrict(kv, K_SETTLE_RESYNC_LOCK, "校准全局锁回读");
      if (!chkLk.ok || chkLk.data !== lockTokRs) {
        return J({ ok: false, code: "RESYNC_LOCK_RACE", error: "检测到并发校准操作，已拦截请重试" }, 409);
      }
    }

    try {
      const [oldOpRes, resyncOpRes, btResRs, enResRs, pyResRs, stResRs, acctsResRs, rfLedRs, payLedRs] = await Promise.all([
        kvGetJsonStrict(kv, K_SETTLE_OP + unlockTx, "旧分账记录"),
        kvGetJsonStrict(kv, K_RESYNC_OP + unlockTx, "冲正操作记录"),
        kvGetArrayStrict(kv, K_BATCHES, "期次表"),
        kvGetArrayStrict(kv, K_ENTRIES, "份额表"),
        kvGetArrayStrict(kv, K_PAYOUTS, "打款表"),
        kvGetArrayStrict(kv, K_SETTLES, "结息记录表"),
        loadAcctsStrict(kv),
        loadRfLedgerStrict(kv),
        loadPayLedgerStrict(kv)
      ]);
      if (!oldOpRes.ok || !resyncOpRes.ok || !btResRs.ok || !enResRs.ok || !pyResRs.ok || !stResRs.ok || !acctsResRs.ok || !rfLedRs.ok || !payLedRs.ok) {
        return J({ ok: false, error: oldOpRes.error || resyncOpRes.error || btResRs.error || enResRs.error || pyResRs.error || stResRs.error || acctsResRs.error || rfLedRs.error || payLedRs.error }, 503);
      }

      let resyncOp = (!resyncOpRes.missing && resyncOpRes.data && typeof resyncOpRes.data === "object") ? resyncOpRes.data : null;
      // Astra B1 修复：无论 resyncOp 是否已存在，previewOnly 必须在任何写入阶段之前立即只读返回，绝不绕过锁执行写入！
      if (previewOnly && resyncOp) {
        return J({ ok: true, preview: true, existingStatus: resyncOp.status, summary: resyncOp.summary });
      }
      if (resyncOp && resyncOp.status === "committed") {
        // Astra B1 修复：持锁重读 K_RESYNC_ACTIVE，仅当 unlockTx 与 resyncId 均匹配本笔已提交操作时才清理门禁，绝不误删另一笔在途校准的门禁！
        const lkOwnDone = await assertResyncLockOwned(kv, lockTokRs, "", lockExpRs);
        if (!lkOwnDone.ok) return J({ ok: false, code: lkOwnDone.code || "", error: lkOwnDone.error }, lkOwnDone.status || 409);
        const actDoneR = await kvGetJsonStrict(kv, K_RESYNC_ACTIVE, "重放校准门禁复核");
        if (!actDoneR.ok) return J({ ok: false, partialSync: true, error: actDoneR.error }, 503);
        if (!actDoneR.missing && actDoneR.data && isTx(actDoneR.data.unlockTx)) {
          if (low(actDoneR.data.unlockTx) !== unlockTx || (resyncOp.id && actDoneR.data.resyncId && actDoneR.data.resyncId !== resyncOp.id)) {
            return J({ ok: false, code: "ANOTHER_RESYNC_ACTIVE", error: "🚨 检测到另一笔在途校准门禁（" + String(actDoneR.data.unlockTx).slice(0, 14) + "…），已拒绝误删！" }, 409);
          }
          try {
            await kv.delete(K_RESYNC_ACTIVE);
          } catch (e) {
            return J({ ok: false, partialSync: true, error: "⚠️ 校准已提交，但释放 K_RESYNC_ACTIVE 门禁超时，请再点一次完成清理！" }, 503);
          }
        }
        return J({ ok: true, resumed: true, preview: false, round: resyncOp.newRound, summary: resyncOp.summary });
      }

      const oldOp = (!oldOpRes.missing && oldOpRes.data && typeof oldOpRes.data === "object") ? oldOpRes.data : null;
      if (!resyncOp) {
        if (!oldOp || oldOp.status !== "committed") {
          return J({ ok: false, error: "找不到已提交的历史分账记录（" + unlockTx.slice(0, 14) + "…）" }, 404);
        }
        if (oldOp.resynced || Number(oldOp.v || 0) >= 5) {
          return J({ ok: false, error: "该笔结算已是新版分池按时窗分账或已完成校准，无需重复冲正" }, 409);
        }

        if (!previewOnly) {
          const uLocks = await listKvKeysPaged(kv, K_UCLAIM_LOCK, 100);
          if (!uLocks.ok) return J({ ok: false, error: uLocks.error }, 503);
          if (uLocks.keys.length > 0) {
            return J({ ok: false, code: "USER_CLAIM_IN_FLIGHT", error: "当前有客户正在提交领取或复投，请 3 秒后重试" }, 409);
          }
        }
        const batches0 = btResRs.data;
        if (batches0.some((bt) => bt && isBatchLaunchPlanActive(bt))) {
          return J({ ok: false, code: "BATCH_LAUNCH_LOCKED", error: "🚨 当前有期次处于发车冻结中，请先完成发车再执行分账校准" }, 409);
        }

        let prMetaRs;
        try {
          prMetaRs = await mergePendingPayoutReqs(kv, pyResRs.data, { strict: true, withMeta: true });
        } catch (e) {
          return J({ ok: false, error: (e && e.message) || "待打款请求枚举失败" }, 503);
        }
        const payouts0 = prMetaRs.payouts;
        const allPayIds = [...new Set([...payouts0.map((p) => p && p.id), ...(prMetaRs.reqIds || [])].filter(Boolean))];
        const stAllRs = await loadPayStatesStrict(kv, allPayIds);
        if (!stAllRs.ok) return J({ ok: false, error: stAllRs.error }, 503);

        const nowMsRs = Date.now();
        // 使用统一谓词检查所有在途阻塞打款/复投态（与阶段 3 100% 一致！）
        for (const [pid, pst] of Object.entries(stAllRs.map || {})) {
          if (!pst || typeof pst !== "object") continue;
          if (pst.state === "paid" || pst.state === "cancelled") continue;
          if (isResyncBlockingPayState(pst, nowMsRs)) {
            return J({ ok: false, code: pst.kind === "reinvest" && pst.state === "prepared" ? "REINVEST_PREPARED_IN_FLIGHT" : "PAYOUT_IN_FLIGHT", error: "🚨 单据 " + pid + " 处于在途保护态（" + pst.state + "），请先完成核销或解锁后再校准！" }, 409);
          }
        }

        const entriesBase = reconcileEntriesWithRefundLedger(enResRs.data, rfLedRs).entries;
        const recRs = reconcileWithPayLedger(entriesBase, payouts0, payLedRs, stAllRs.map, rfLedRs);
        if ((recRs.conflicts || []).length > 0) {
          return J({ ok: false, code: "LEDGER_CONFLICT", conflicts: recRs.conflicts.slice(0, 10), error: "🚨 校准前检测到历史账本未对账冲突（" + recRs.conflicts.length + " 条），已熔断拦截！" }, 409);
        }
        const entries0 = recRs.entries;
        const payoutsNorm = recRs.payouts;

        // 实时 RPC 复核 unlockTx 回执（支持纯 Turbine 与含 LFEO 历史交易，且前置阶段 persist:false 严守预检失败零写入！）
        let rcRs;
        try {
          rcRs = await rpc("eth_getTransactionReceipt", [unlockTx]);
        } catch (e) {
          return J({ ok: false, error: "RPC 读取解锁回执失败，请重试" }, 502);
        }
        if (!rcRs || rcRs.status !== "0x1") return J({ ok: false, error: "链上未确认该笔解锁交易" }, 400);
        const rawOldGrossStr = String(oldOp.grossMicro !== undefined ? oldOp.grossMicro : ((oldOp.round && oldOp.round.grossMicro) || "")).trim();
        if (!/^[0-9]+$/.test(rawOldGrossStr)) {
          return J({ ok: false, code: "OLD_SETTLE_CORRUPT", error: "🚨 旧分账记录缺少合法整数 grossMicro，已拦截！" }, 500);
        }
        const fromTurbRs = sumTransfer(rcRs, LPMATCH.tokens.ailgns.addr, LPMATCH.contracts.turbine, cfg.vault);
        const fromLfeoRs = sumTransfer(rcRs, LPMATCH.tokens.ailgns.addr, LPMATCH.contracts.lfeo, cfg.vault);
        const grossWeiRs = fromTurbRs + fromLfeoRs;
        if (grossWeiRs <= 0n || (grossWeiRs / (10n ** 12n)) !== BigInt(rawOldGrossStr)) {
          return J({ ok: false, error: "链上解锁实收额与旧分账 grossMicro 不符，已拦截！" }, 409);
        }

        const sliceResRs = await resolveUnlockSlicesStrict(kv, cfg, batches0, rcRs, grossWeiRs, {
          claimTxs: b.claimTxs,
          activateTxs: b.activateTxs,
          persist: false
        });
        if (!sliceResRs.ok) {
          return J({ ok: false, code: sliceResRs.code || "SLICE_RESOLVE_FAIL", error: sliceResRs.error }, sliceResRs.status || 409);
        }

        let newSplit;
        try {
          newSplit = splitMultiSliceSettlement(grossWeiRs, oldOp.round && oldOp.round.recoupBps !== undefined ? oldOp.round.recoupBps : cfg.recoupBps, entries0, batches0, sliceResRs.slices);
        } catch (e) {
          return J({ ok: false, code: "SETTLE_MATH_BLOCKED", error: "🚨 重新按分池时窗试算失败：" + ((e && e.message) || e) }, 409);
        }

        let plan;
        try {
          plan = computeResyncSettlementPlan(oldOp, newSplit, entries0, unlockTx);
        } catch (e) {
          return J({ ok: false, code: "RESYNC_PLAN_BLOCKED", error: "🚨 冲正计划校验拦截：" + ((e && e.message) || e) }, 409);
        }

        // Fable + Astra 前置校验修复：在任何 KV 写入（含阶段 1）之前，先严格核验平台累计账本可覆盖补贴！
        const acctsPre = acctsResRs.accts;
        const prevPlatPre = parseAcctMicroStrict(acctsPre.platform.earnedMicro, acctsPre.platform.earned);
        const prevPaidPre = parseAcctMicroStrict(acctsPre.platform.paidMicro, acctsPre.platform.paid);
        if (prevPlatPre === null || prevPaidPre === null) {
          return J({ ok: false, code: "RESYNC_ACCT_CORRUPT", error: "🚨 平台账本精度损坏，校准前置校验已拦截！" }, 500);
        }
        const nextPlatPre = prevPlatPre - BigInt(String(plan.oldPlatMicro)) + BigInt(String(plan.platMicro));
        if (nextPlatPre < 0n || nextPlatPre < prevPaidPre) {
          return J({ ok: false, code: "RESYNC_ACCT_UNDERFLOW", error: "🚨 平台累计未提余额不足以承担本次已发零头补贴（扣后 " + microToNum(nextPlatPre) + " < 已提 " + microToNum(prevPaidPre) + "），校准前已熔断拦截（零写入）！" }, 409);
        }

        // 计算校准后每用户的真实新未付余额，精准识别并作废「超额待打款分红请求」（已付款/阻塞锁定单绝不碰）
        const finalMap = new Map();
        for (const al of plan.finalAllocs) finalMap.set(al.entryId, BigInt(al.amtMicro));
        const oldMapRs = new Map();
        for (const al of (oldOp.allocs || [])) if (al && al.entryId) oldMapRs.set(String(al.entryId), (oldMapRs.get(String(al.entryId)) || 0n) + (al.amtMicro !== undefined ? BigInt(String(al.amtMicro)) : (toMicro(al.amt) || 0n)));

        const userNewUnpaidM = new Map();
        for (const e of entries0) {
          if (!e || !e.id) continue;
          const uL = low(e.user);
          const curE = toMicro(e.earnedAil || 0) || 0n;
          const curP = toMicro(e.paidAil || 0) || 0n;
          const oldM = oldMapRs.get(String(e.id)) || 0n;
          const newM = finalMap.get(String(e.id)) || 0n;
          const nextE = curE - oldM + newM;
          const unpaid = nextE > curP ? (nextE - curP) : 0n;
          userNewUnpaidM.set(uL, (userNewUnpaidM.get(uL) || 0n) + unpaid);
        }

        const reqRewardByUser = new Map();
        for (const p of payoutsNorm) {
          if (!p || !p.id || p.kind !== "reward" || p.status !== "requested") continue;
          const uL = low(p.to);
          if (!reqRewardByUser.has(uL)) reqRewardByUser.set(uL, []);
          reqRewardByUser.get(uL).push(p);
        }
        const cancelPayouts = [];
        for (const [uL, list] of reqRewardByUser.entries()) {
          let sumReqM = 0n;
          for (const p of list) sumReqM += (toMicro(p.amt || 0) || 0n);
          const availM = userNewUnpaidM.get(uL) || 0n;
          if (sumReqM > availM) {
            for (const p of list) {
              const pstC = stAllRs.map[p.id];
              if (pstC && isResyncBlockingPayState(pstC, nowMsRs)) {
                return J({ ok: false, code: "PAYOUT_IN_FLIGHT", error: "🚨 待作废单 " + p.id + " 处于在途状态（" + pstC.state + "），已拦截！" }, 409);
              }
              cancelPayouts.push({
                id: p.id,
                to: uL,
                kind: p.kind || "reward",
                tokenSym: p.tokenSym || "AiLGNS",
                tokenAddr: p.tokenAddr || LPMATCH.tokens.ailgns.addr,
                tokenDec: p.tokenDec || 18,
                amt: p.amt,
                ...(p.amtWei ? { amtWei: String(p.amtWei) } : {}),
                reqAt: p.reqAt || 0,
                note: p.note || "541 分红领取",
                availAfterAil: microToNum(availM)
              });
            }
          }
        }

        const touchedIds = Array.from(new Set([...oldMapRs.keys(), ...finalMap.keys()])).sort();
        const entryTargets = touchedIds.map((eid) => ({
          entryId: eid,
          oldMicro: (oldMapRs.get(eid) || 0n).toString(),
          finalMicro: (finalMap.get(eid) || 0n).toString()
        }));

        // Grok/Fable 联合前置逐份额硬校验（阶段 1 落盘任何 KV 之前！）：与阶段 2 完全同公式核验每笔份额存在、旧额无漂移且 nextEarned >= paidAil！
        const enMapPre = new Map();
        for (const e of entries0) if (e && e.id) enMapPre.set(String(e.id), e);
        let preSumFinalM = 0n;
        for (const t of entryTargets) {
          const e = enMapPre.get(String(t.entryId));
          if (!e) return J({ ok: false, code: "RESYNC_ENTRY_MISSING", error: "🚨 校准前置校验找不到份额 " + t.entryId + "（零写入已拦截）" }, 409);
          const oldM = BigInt(t.oldMicro);
          const finalM = BigInt(t.finalMicro);
          const curEarnedM = toMicro(e.earnedAil || 0);
          const curPaidM = toMicro(e.paidAil || 0);
          const curRecM = e.earnedBy && e.earnedBy[unlockTx] !== undefined ? (toMicro(e.earnedBy[unlockTx]) || 0n) : 0n;
          if (curEarnedM === null || curPaidM === null) return J({ ok: false, code: "RESYNC_ENTRY_CORRUPT", error: "🚨 份额 " + e.id + " 收益精度损坏（零写入已拦截）" }, 500);
          if (curRecM !== oldM) return J({ ok: false, code: "RESYNC_STATE_DRIFT", error: "🚨 份额 " + e.id + " 历史分红漂移（零写入已拦截）" }, 409);
          const nextEarnedM = curEarnedM - oldM + finalM;
          if (nextEarnedM < curPaidM || nextEarnedM < 0n) {
            return J({ ok: false, code: "RESYNC_PAID_EXCEEDS_EARNED", error: "🚨 份额 " + e.id + " 校准后收益低于已付金额（零写入已拦截）" }, 409);
          }
          preSumFinalM += finalM;
        }
        if (preSumFinalM !== (BigInt(plan.ailSideMicro) + BigInt(plan.tokBSideMicro))) {
          return J({ ok: false, code: "RESYNC_CONSERVATION_FAIL", error: "🚨 校准前置守恒校验未通过（零写入已拦截）" }, 500);
        }

        const slicePoolsRs = [...new Set(sliceResRs.slices.map((s) => s.poolId))];
        const newRound = {
          ...(oldOp.round || {}),
          v: 5,
          resynced: true,
          resyncedAt: nowMsRs,
          poolId: newSplit.poolId,
          slicePools: slicePoolsRs,
          unlockedLockIds: sliceResRs.unlockedLocks.map((x) => x.lockId),
          ailSideTotal: plan.ailSideTotal,
          tokBSideTotal: plan.tokBSideTotal,
          platTotal: plan.platTotal,
          platMicro: plan.platMicro,
          subsidyAil: plan.subsidyAil,
          subsidyMicro: plan.subsidyMicro,
          entryCount: plan.entryCount,
          byBatch: plan.byBatchNew,
          byBatchPure: newSplit.byBatch,
          sliceBreakdown: newSplit.sliceBreakdown,
          resyncedFrom: {
            poolId: oldOp.poolId,
            oldPlatTotal: plan.oldPlatTotal,
            byBatchOld: plan.byBatchOld,
            byBatchNew: plan.byBatchNew,
            byBatchSubsidy: plan.byBatchSubsidy,
            cancelledPayoutCount: cancelPayouts.length
          }
        };

        const summary = {
          unlockTx,
          roundId: newRound.id || "",
          grossAil: plan.grossAil,
          recoupAil: plan.recoupAil,
          netAil: plan.netAil,
          oldPlatAil: plan.oldPlatTotal,
          newPlatAil: plan.platTotal,
          subsidyAil: plan.subsidyAil,
          byBatchOld: plan.byBatchOld,
          byBatchNew: plan.byBatchNew,
          byBatchSubsidy: plan.byBatchSubsidy,
          sliceBreakdown: newSplit.sliceBreakdown,
          cancelPayouts,
          cancelledPayoutCount: cancelPayouts.length,
          affectedEntryCount: entryTargets.length
        };

        if (previewOnly) {
          return J({ ok: true, preview: true, summary });
        }

        const lkOwn1 = await assertResyncLockOwned(kv, lockTokRs, "", lockExpRs);
        if (!lkOwn1.ok) return J({ ok: false, code: lkOwn1.code || "", error: lkOwn1.error }, lkOwn1.status || 409);

        const newAllocsHash = await sha256Hex(JSON.stringify(plan.finalAllocs));
        const newSettleOp = {
          ...oldOp,
          v: 5,
          resynced: true,
          resyncedAt: nowMsRs,
          status: "committed",
          stageEntriesDone: true,
          stageAuxDone: true,
          poolId: newSplit.poolId,
          slicePools: slicePoolsRs,
          slices: sliceResRs.slices,
          allocs: plan.finalAllocs,
          allocsHash: newAllocsHash,
          allocCount: plan.finalAllocs.length,
          ailSideMicro: plan.ailSideMicro,
          tokBSideMicro: plan.tokBSideMicro,
          netMicro: plan.netMicro,
          platTotal: plan.platTotal,
          platMicro: plan.platMicro,
          subsidyMicro: plan.subsidyMicro,
          round: newRound
        };

        const resyncId = "RS-" + Date.now().toString(36).toUpperCase();
        resyncOp = {
          v: 1,
          id: resyncId,
          status: "committing",
          stageEntriesStarted: false,
          stageEntriesDone: false,
          stagePayoutsDone: false,
          stageAuxDone: false,
          unlockTx,
          entryTargets,
          cancelPayouts,
          ailSideMicro: plan.ailSideMicro,
          tokBSideMicro: plan.tokBSideMicro,
          oldPlatMicro: plan.oldPlatMicro,
          newPlatMicro: plan.platMicro,
          subsidyMicro: plan.subsidyMicro,
          newRound,
          newSettleOp,
          summary,
          at: nowMsRs
        };
        // 阶段 1：全部前置校验通过后再严格落盘领息账本、持久化门禁 K_RESYNC_ACTIVE 与冻结冲正计划 K_RESYNC_OP（绝不吞错！）
        if (sliceResRs.ledger) {
          await kv.put(K_CLAIM_LEDGER, JSON.stringify(sliceResRs.ledger));
        }
        await kv.put(K_RESYNC_ACTIVE, JSON.stringify({ unlockTx, resyncId, roundId: newRound.id || "", grossAil: plan.grossAil, netAil: plan.netAil, at: nowMsRs }));
        await kv.put(K_RESYNC_OP + unlockTx, JSON.stringify(resyncOp));
      } else {
        // 续跑路径：同样核验无发车冻结、无在途用户领取锁，并保证 K_RESYNC_ACTIVE 处于锁定态
        if (btResRs.data.some((bt) => bt && isBatchLaunchPlanActive(bt))) {
          return J({ ok: false, code: "BATCH_LAUNCH_LOCKED", error: "🚨 当前有期次处于发车冻结中，请先完成发车再续跑分账校准" }, 409);
        }
        const uLocksR = await listKvKeysPaged(kv, K_UCLAIM_LOCK, 100);
        if (!uLocksR.ok) return J({ ok: false, error: uLocksR.error }, 503);
        if (uLocksR.keys.length > 0) {
          return J({ ok: false, code: "USER_CLAIM_IN_FLIGHT", error: "当前有客户正在提交领取或复投，请 3 秒后重试续跑" }, 409);
        }
        await kv.put(K_RESYNC_ACTIVE, JSON.stringify({ unlockTx, resyncId: resyncOp.id, roundId: (resyncOp.newRound && resyncOp.newRound.id) || "", grossAil: (resyncOp.summary && resyncOp.summary.grossAil) || 0, netAil: (resyncOp.summary && resyncOp.summary.netAil) || 0, at: resyncOp.at || Date.now() }));
      }

      // 阶段 2：持锁+在途门禁归属复核 → 先写不可中止意图 stageEntriesStarted=true（绝不吞错！）→ 再写 K_ENTRIES → 再写 stageEntriesDone=true
      if (!resyncOp.stageEntriesDone) {
        const lkOwn2 = await assertResyncLockOwned(kv, lockTokRs, resyncOp.id, lockExpRs);
        if (!lkOwn2.ok) return J({ ok: false, code: lkOwn2.code || "", error: lkOwn2.error }, lkOwn2.status || 409);

        const enFreshRs = await kvGetArrayStrict(kv, K_ENTRIES, "冲正重读份额表");
        if (!enFreshRs.ok) return J({ ok: false, partialSync: true, error: "⚠️ 冲正计划已冻结，但重读份额表超时，请直接重试续跑！" }, 503);
        const entries = enFreshRs.data;
        const byId = new Map();
        for (const e of entries) if (e && e.id) byId.set(String(e.id), e);

        let verifySumM = 0n;
        for (const t of (resyncOp.entryTargets || [])) {
          const e = byId.get(String(t.entryId));
          if (!e) return J({ ok: false, code: "RESYNC_ENTRY_MISSING", error: "🚨 冲正阶段 2 找不到份额 " + t.entryId }, 409);
          const oldM = BigInt(String(t.oldMicro || "0"));
          const finalM = BigInt(String(t.finalMicro || "0"));
          const curEarnedM = toMicro(e.earnedAil || 0);
          const curPaidM = toMicro(e.paidAil || 0);
          if (curEarnedM === null || curPaidM === null) {
            return J({ ok: false, code: "RESYNC_ENTRY_CORRUPT", error: "🚨 份额 " + e.id + " 收益精度损坏，已熔断！" }, 500);
          }
          if (!e.earnedBy || typeof e.earnedBy !== "object") e.earnedBy = {};
          const alreadyTag = e.resyncedSettles && e.resyncedSettles[unlockTx] === resyncOp.id;
          const curRecM = e.earnedBy[unlockTx] !== undefined ? (toMicro(e.earnedBy[unlockTx]) || 0n) : 0n;

          if (!alreadyTag) {
            if (curRecM !== oldM) {
              return J({ ok: false, code: "RESYNC_STATE_DRIFT", error: "🚨 份额 " + e.id + " 的历史分红已漂移，禁止盲覆！" }, 409);
            }
            const nextEarnedM = curEarnedM - oldM + finalM;
            if (nextEarnedM < curPaidM || nextEarnedM < 0n) {
              return J({ ok: false, code: "RESYNC_PAID_EXCEEDS_EARNED", error: "🚨 份额 " + e.id + " 校准后收益低于已付金额，已熔断！" }, 409);
            }
            if (finalM > 0n) e.earnedBy[unlockTx] = microToNum(finalM);
            else delete e.earnedBy[unlockTx];
            e.earnedAil = microToNum(nextEarnedM);
            if (!e.resyncedSettles || typeof e.resyncedSettles !== "object") e.resyncedSettles = {};
            e.resyncedSettles[unlockTx] = resyncOp.id;
          } else {
            if (curRecM !== finalM || curEarnedM < curPaidM) {
              return J({ ok: false, code: "RESYNC_VERIFY_FAIL", error: "🚨 份额 " + e.id + " 续跑核验不通过，已熔断！" }, 409);
            }
          }
          verifySumM += finalM;
        }
        const expectedCustM = BigInt(String(resyncOp.ailSideMicro || "0")) + BigInt(String(resyncOp.tokBSideMicro || "0"));
        if (verifySumM !== expectedCustM) {
          return J({ ok: false, code: "RESYNC_CONSERVATION_FAIL", error: "🚨 冲正阶段 2 客户总分红守恒校验未通过！" }, 500);
        }
        // Fable + Astra + Grok 铁律：修改 K_ENTRIES 前先持久化不可中止标记 stageEntriesStarted=true（不吞错！），之后只允许续跑绝不允许 abort_resync！
        if (!resyncOp.stageEntriesStarted) {
          resyncOp = { ...resyncOp, stageEntriesStarted: true, stageEntriesStartAt: Date.now() };
          await kv.put(K_RESYNC_OP + unlockTx, JSON.stringify(resyncOp));
        }
        await kv.put(K_ENTRIES, JSON.stringify(entries));
        resyncOp = { ...resyncOp, stageEntriesStarted: true, stageEntriesDone: true, stageEntriesAt: Date.now() };
        try {
          await kv.put(K_RESYNC_OP + unlockTx, JSON.stringify(resyncOp));
        } catch (e) {
          return J({ ok: false, partialSync: true, error: "⚠️ 份额表已校准，但保存阶段 2 进度超时，请直接重试续跑！" }, 503);
        }
      }

      // 阶段 3：严格作废超领未打款单（先全量校验所有单据均非终态/阻塞态，全部通过后才统一启动写入！）
      if (!resyncOp.stagePayoutsDone) {
        const lkOwn3 = await assertResyncLockOwned(kv, lockTokRs, resyncOp.id, lockExpRs);
        if (!lkOwn3.ok) return J({ ok: false, code: lkOwn3.code || "", error: lkOwn3.error }, lkOwn3.status || 409);

        const cancelList = Array.isArray(resyncOp.cancelPayouts) ? resyncOp.cancelPayouts : [];
        if (cancelList.length > 0) {
          const cancIds = cancelList.map((x) => x.id);
          const stChk3 = await loadPayStatesStrict(kv, cancIds);
          if (!stChk3.ok) return J({ ok: false, partialSync: true, error: stChk3.error }, 503);
          const nowC = Date.now();
          const toCancelStates = [];
          const updPys = [];
          // 1) 先完整校验全部待作废单据，零写入！显式拒绝 paid / broadcasting / broadcasted 及任何阻塞在途态！
          for (const item of cancelList) {
            const curSt = stChk3.map[item.id];
            if (curSt && (curSt.state === "paid" || curSt.state === "broadcasting" || curSt.state === "broadcasted" || isResyncBlockingPayState(curSt, nowC))) {
              return J({ ok: false, code: "PAYOUT_STATE_CHANGED", error: "🚨 待作废单 " + item.id + " 状态已变为 " + curSt.state + "，已熔断拒绝作废！" }, 409);
            }
            if (!curSt || curSt.state !== "cancelled") {
              toCancelStates.push({
                payoutId: item.id,
                state: "cancelled",
                cancelReason: "settlement_resync",
                resyncId: resyncOp.id,
                to: low(item.to),
                at: nowC
              });
            }
            updPys.push({
              id: item.id,
              kind: item.kind || "reward",
              to: low(item.to),
              tokenSym: item.tokenSym || "AiLGNS",
              tokenAddr: item.tokenAddr || LPMATCH.tokens.ailgns.addr,
              tokenDec: item.tokenDec || 18,
              amt: item.amt,
              ...(item.amtWei ? { amtWei: String(item.amtWei) } : {}),
              reqAt: item.reqAt || 0,
              note: item.note || "541 分红领取",
              status: "cancelled",
              cancelReason: "settlement_resync",
              cancelledAt: nowC
            });
          }
          // 2) 全部校验通过后，再统一启动写入
          if (toCancelStates.length) {
            await Promise.all(toCancelStates.map((stObj) => kv.put(K_PAY_STATE + stObj.payoutId, JSON.stringify(stObj))));
          }
          await mergePayoutsFreshAndPut(kv, updPys, []);
          const delFails = [];
          await Promise.all(cancIds.map((id) => kv.delete(K_PAY_REQ + id).catch((e) => { delFails.push(id + ":" + ((e && e.message) || e)); })));
          if (delFails.length) {
            return J({ ok: false, partialSync: true, error: "⚠️ 超领单已置作废，但独立请求键清理部分超时（" + delFails.join("; ") + "），请直接重试续跑！" }, 503);
          }
        }
        resyncOp = { ...resyncOp, stagePayoutsDone: true, stagePayoutsAt: Date.now() };
        try {
          await kv.put(K_RESYNC_OP + unlockTx, JSON.stringify(resyncOp));
        } catch (e) {
          return J({ ok: false, partialSync: true, error: "⚠️ 超领单已作废，但保存阶段 3 进度超时，请直接重试续跑！" }, 503);
        }
      }

      // 阶段 4（Grok/Astra 强守恒防并发覆盖封口）：先重读 K_ENTRIES 复核全部 entryTargets 均已生效且 earnedAil >= paidAil，再先落盘 K_ACCTS + K_SETTLE_OP，再写 K_SETTLES + committed，最后严格删 K_RESYNC_ACTIVE！
      if (!resyncOp.stageAuxDone) {
        const lkOwn4 = await assertResyncLockOwned(kv, lockTokRs, resyncOp.id, lockExpRs);
        if (!lkOwn4.ok) return J({ ok: false, code: lkOwn4.code || "", error: lkOwn4.error }, lkOwn4.status || 409);

        const [enCheck4, stRes4, acctsRes4] = await Promise.all([
          kvGetArrayStrict(kv, K_ENTRIES, "阶段4复核份额表"),
          kvGetArrayStrict(kv, K_SETTLES, "结息记录表"),
          loadAcctsStrict(kv)
        ]);
        if (!enCheck4.ok || !stRes4.ok || !acctsRes4.ok) {
          return J({ ok: false, partialSync: true, error: "⚠️ 份额与超领单已校准，汇总账本重读超时，请直接重试续跑！" }, 503);
        }
        // 终态落盘前最终核验：确认阶段 2 写入的每一笔 resyncedSettles、earnedBy[unlockTx] 与 earnedAil >= paidAil 仍在最新 K_ENTRIES 中！
        const enMap4 = new Map();
        for (const e of enCheck4.data) if (e && e.id) enMap4.set(String(e.id), e);
        let stage2Clobbered = false;
        for (const t of (resyncOp.entryTargets || [])) {
          const e = enMap4.get(String(t.entryId));
          const expM = BigInt(String(t.finalMicro || "0"));
          const gotM = e && e.earnedBy && e.earnedBy[unlockTx] !== undefined ? (toMicro(e.earnedBy[unlockTx]) || 0n) : 0n;
          const eCurM = e ? toMicro(e.earnedAil || 0) : null;
          const pCurM = e ? toMicro(e.paidAil || 0) : null;
          if (!e || !e.resyncedSettles || e.resyncedSettles[unlockTx] !== resyncOp.id || gotM !== expM || eCurM === null || pCurM === null || eCurM < pCurM) {
            stage2Clobbered = true;
            break;
          }
        }
        if (stage2Clobbered) {
          // 保持 stageEntriesStarted=true，绝不恢复中止资格，仅允许续跑修复！
          resyncOp = { ...resyncOp, stageEntriesStarted: true, stageEntriesDone: false };
          await kv.put(K_RESYNC_OP + unlockTx, JSON.stringify(resyncOp)).catch(() => {});
          return J({ ok: false, code: "RESYNC_STAGE2_OVERWRITTEN", partialSync: true, error: "🚨 检测到份额表在阶段 2 后被并发写入覆盖或出现漂移！已阻止提前解锁并重置阶段 2，请直接重试一键重跑完成校准！" }, 409);
        }
        const settles = stRes4.data;
        const accts = acctsRes4.accts;
        const idxS = settles.findIndex((s) => s && low(s.unlockTx) === unlockTx);
        if (idxS >= 0) settles[idxS] = resyncOp.newRound;
        else settles.unshift(resyncOp.newRound);
        // 裁剪历史结息列表时严禁丢弃任何未校准旧账或本次更新轮次
        const keptSettles = settles.length <= 300
          ? settles
          : settles.filter((s, idx) => idx < 300 || (s && (low(s.unlockTx) === unlockTx || (s.poolId === "all" && !s.resynced && Number(s.v || 0) < 5))));

        if (!accts.platform.appliedResyncs || typeof accts.platform.appliedResyncs !== "object") {
          accts.platform.appliedResyncs = {};
        }
        if (!accts.platform.appliedResyncs[unlockTx]) {
          const prevPlatM = parseAcctMicroStrict(accts.platform.earnedMicro, accts.platform.earned);
          const prevPaidPlatM = parseAcctMicroStrict(accts.platform.paidMicro, accts.platform.paid);
          const oldPlatM = BigInt(String(resyncOp.oldPlatMicro || "0"));
          const newPlatM = BigInt(String(resyncOp.newPlatMicro || "0"));
          if (prevPlatM === null || prevPaidPlatM === null) {
            return J({ ok: false, code: "RESYNC_ACCT_CORRUPT", error: "🚨 平台账本精度损坏，已拦截！" }, 500);
          }
          const nextPlatM = prevPlatM - oldPlatM + newPlatM;
          if (nextPlatM < 0n || nextPlatM < prevPaidPlatM) {
            return J({ ok: false, code: "RESYNC_ACCT_UNDERFLOW", error: "🚨 平台累计余额不足以冲抵本次校准补贴，已拦截！" }, 409);
          }
          accts.platform.earnedMicro = nextPlatM.toString();
          accts.platform.earned = microToNum(nextPlatM);
          if (!accts.platform.appliedSettles || typeof accts.platform.appliedSettles !== "object") accts.platform.appliedSettles = {};
          const prevSettleRec = accts.platform.appliedSettles[unlockTx] || {};
          accts.platform.appliedSettles[unlockTx] = {
            ...prevSettleRec,
            platTotal: microToNum(newPlatM),
            platMicro: newPlatM.toString(),
            subsidyMicro: String(resyncOp.subsidyMicro || "0"),
            resyncedAt: Date.now()
          };
          accts.platform.appliedResyncs[unlockTx] = {
            resyncId: resyncOp.id,
            oldPlatMicro: oldPlatM.toString(),
            newPlatMicro: newPlatM.toString(),
            subsidyMicro: String(resyncOp.subsidyMicro || "0"),
            at: Date.now()
          };
        }
        // 子步 4a：先确认 K_ACCTS 与 K_SETTLE_OP 双落盘成功，绝不提前改 K_SETTLES 放开领取门禁！
        const aux4aFails = [];
        await Promise.all([
          kv.put(K_ACCTS, JSON.stringify(accts)).catch((e) => { aux4aFails.push("accts:" + ((e && e.message) || e)); }),
          kv.put(K_SETTLE_OP + unlockTx, JSON.stringify(resyncOp.newSettleOp)).catch((e) => { aux4aFails.push("settle_op:" + ((e && e.message) || e)); })
        ]);
        if (aux4aFails.length) {
          return J({ ok: false, partialSync: true, error: "⚠️ 平台账本或分账明细写入超时（" + aux4aFails.join("; ") + "），已保留校准门禁，请直接重试续跑！" }, 503);
        }
        // 子步 4b：再更新 K_SETTLES
        await kv.put(K_SETTLES, JSON.stringify(keptSettles));
        resyncOp = { ...resyncOp, stageAuxDone: true, stageAuxAt: Date.now() };
      }

      const finalOp = { ...resyncOp, status: "committed", committedAt: Date.now() };
      await kv.put(K_RESYNC_OP + unlockTx, JSON.stringify(finalOp));
      const lkOwnFin = await assertResyncLockOwned(kv, lockTokRs, resyncOp.id, lockExpRs);
      if (!lkOwnFin.ok) {
        return J({ ok: false, partialSync: true, code: lkOwnFin.code || "", error: "⚠️ 校准全部账本已提交，但清理门禁前锁校验失败，请再点一次完成释放：" + lkOwnFin.error }, 503);
      }
      try {
        await kv.delete(K_RESYNC_ACTIVE);
      } catch (e) {
        return J({ ok: false, partialSync: true, error: "⚠️ 校准全部账本已提交，但释放 K_RESYNC_ACTIVE 门禁超时，请再点一次完成清理！" }, 503);
      }

      const inboxPairs = [];
      for (const cp of (resyncOp.cancelPayouts || []).slice(0, 40)) {
        inboxPairs.push([
          low(cp.to),
          "📢 LP 拼车分红精准校准通知：首轮分红已按真实领息池子与在池时长重新精确归属，您此前的待打款领取单（" + cp.id + "）已自动撤销；当前最新可领余额为 " + Number(cp.availAfterAil || 0).toFixed(6) + " AiLGNS，如需领取请重新提交。"
        ]);
      }
      await fireInboxBg(runBg, kv, inboxPairs);

      return J({ ok: true, preview: false, round: finalOp.newRound, summary: finalOp.summary });
    } finally {
      if (lockTokRs) {
        try { if ((await kv.get(K_SETTLE_RESYNC_LOCK)) === lockTokRs) await kv.delete(K_SETTLE_RESYNC_LOCK); } catch (e) {}
      }
    }
  }

  // 4.6g 显式安全中止未动份额表的校准任务（必须先抢并持有 K_SETTLE_RESYNC_LOCK，再重读 K_RESYNC_OP + K_ENTRIES 实证零修改后才允许删除！）
  if (act === "abort_resync") {
    const unlockTx = low(b.unlockTx || b.tx || "");
    if (!isTx(unlockTx)) return J({ ok: false, error: "缺少待中止的解锁交易号 unlockTx" }, 400);
    const prevLkAb = await kvGetTextStrict(kv, K_SETTLE_RESYNC_LOCK, "中止校准互斥锁");
    if (!prevLkAb.ok) return J({ ok: false, error: prevLkAb.error }, 503);
    if (!prevLkAb.missing && prevLkAb.data) {
      return J({ ok: false, code: "RESYNC_IN_PROGRESS", error: "🚨 校准任务正在执行中，严禁并发中止！请等待当前请求结束后再查看状态。" }, 409);
    }
    const lockTokAb = randId("ABLK");
    const lockExpAb = Date.now() + 180000;
    await kv.put(K_SETTLE_RESYNC_LOCK, lockTokAb, { expirationTtl: 180 });
    const chkLkAb = await kvGetTextStrict(kv, K_SETTLE_RESYNC_LOCK, "中止校准锁回读");
    if (!chkLkAb.ok || chkLkAb.data !== lockTokAb) {
      return J({ ok: false, code: "RESYNC_LOCK_RACE", error: "检测到并发校准或中止操作，已拦截！" }, 409);
    }
    try {
      const [opR, actR, enR, oldSetR] = await Promise.all([
        kvGetJsonStrict(kv, K_RESYNC_OP + unlockTx, "待中止校准记录"),
        kvGetJsonStrict(kv, K_RESYNC_ACTIVE, "在途校准门禁"),
        kvGetArrayStrict(kv, K_ENTRIES, "中止实证重读份额表"),
        kvGetJsonStrict(kv, K_SETTLE_OP + unlockTx, "历史旧分账对照表")
      ]);
      if (!opR.ok || !actR.ok || !enR.ok || !oldSetR.ok) return J({ ok: false, error: opR.error || actR.error || enR.error || oldSetR.error }, 503);
      const op = (!opR.missing && opR.data && typeof opR.data === "object") ? opR.data : null;
      const actForThis = (!actR.missing && actR.data && low(actR.data.unlockTx) === unlockTx) ? actR.data : null;
      const opId = op && op.id ? String(op.id) : "";
      const actId = actForThis && actForThis.resyncId ? String(actForThis.resyncId) : "";
      if (opId && actId && opId !== actId) {
        return J({ ok: false, code: "RESYNC_IDENTITY_MISMATCH", error: "🚨 冲正计划与持久化门禁 resyncId 不一致（" + opId + " !== " + actId + "），严禁盲删！" }, 409);
      }
      if (op && op.status === "committed") {
        return J({ ok: false, error: "该校准已完成提交，无需中止" }, 409);
      }
      if (op && (op.stageEntriesStarted || op.stageEntriesDone || op.stagePayoutsDone || op.stageAuxDone)) {
        return J({ ok: false, code: "RESYNC_ALREADY_MUTATED", error: "🚨 校准已进入不可中止写入阶段（stageEntriesStarted/Done），严禁中止！请直接调用 resync_settlement 幂等续跑完成提交。" }, 409);
      }
      // Astra B2 修复：无论 K_RESYNC_OP 是否存在，一律全表扫描 K_ENTRIES 实证没有任何份额已写入 resyncedSettles[unlockTx]！
      const enByIdAb = new Map();
      for (const e of enR.data) {
        if (!e || !e.id) continue;
        enByIdAb.set(String(e.id), e);
        const tag = e.resyncedSettles && e.resyncedSettles[unlockTx];
        if (tag && (!opId || tag === opId || tag === actId)) {
          return J({ ok: false, code: "RESYNC_ALREADY_MUTATED", error: "🚨 实证份额 " + e.id + " 已写入本次校准标记(" + String(tag) + ")，严禁中止！请直接调用 resync_settlement 续跑提交。" }, 409);
        }
      }
      if (op && Array.isArray(op.entryTargets)) {
        for (const t of op.entryTargets) {
          const e = enByIdAb.get(String(t.entryId));
          const oldM = BigInt(String(t.oldMicro || "0"));
          const curRecM = e && e.earnedBy && e.earnedBy[unlockTx] !== undefined ? (toMicro(e.earnedBy[unlockTx]) || 0n) : 0n;
          if (!e || curRecM !== oldM) {
            return J({ ok: false, code: "RESYNC_ENTRIES_DRIFTED", error: "🚨 实证份额 " + String(t.entryId) + " 状态已非旧账原貌，严禁中止丢弃校准计划！请直接调用 resync_settlement 续跑核验。" }, 409);
          }
        }
      } else if (actForThis) {
        // 当 K_RESYNC_OP 缺失但门禁仍在时，必须用历史旧分账清单对照 K_ENTRIES 实证零改动后才允许释放门禁；若无法实证则 fail-closed 保留门禁！
        const oldOpAb = (!oldSetR.missing && oldSetR.data && Array.isArray(oldSetR.data.allocs)) ? oldSetR.data : null;
        if (!oldOpAb) {
          return J({ ok: false, code: "RESYNC_UNVERIFIABLE_STATE", error: "🚨 冲正计划与旧分账记录均缺失，无法实证份额表未被修改，已保留门禁请人工核查！" }, 409);
        }
        const oldMapAb = new Map();
        for (const al of oldOpAb.allocs) {
          if (!al || !al.entryId) continue;
          const m = al.amtMicro !== undefined ? BigInt(String(al.amtMicro)) : (toMicro(al.amt) || 0n);
          oldMapAb.set(String(al.entryId), (oldMapAb.get(String(al.entryId)) || 0n) + m);
        }
        for (const [eid, expOldM] of oldMapAb.entries()) {
          const e = enByIdAb.get(eid);
          const curRecM = e && e.earnedBy && e.earnedBy[unlockTx] !== undefined ? (toMicro(e.earnedBy[unlockTx]) || 0n) : 0n;
          if (!e || curRecM !== expOldM) {
            return J({ ok: false, code: "RESYNC_ENTRIES_DRIFTED", error: "🚨 缺失冲正计划且实证份额 " + eid + " 已偏离旧账，严禁释放门禁！" }, 409);
          }
        }
      }
      const lkStill = await assertResyncLockOwned(kv, lockTokAb, "", lockExpAb);
      if (!lkStill.ok) return J({ ok: false, code: lkStill.code || "", error: lkStill.error }, lkStill.status || 409);
      const delOps = [];
      if (actForThis) delOps.push(kv.delete(K_RESYNC_ACTIVE));
      if (op) delOps.push(kv.delete(K_RESYNC_OP + unlockTx));
      await Promise.all(delOps);
      return J({ ok: true, aborted: true, unlockTx });
    } finally {
      try { if ((await kv.get(K_SETTLE_RESYNC_LOCK)) === lockTokAb) await kv.delete(K_SETTLE_RESYNC_LOCK); } catch (e) {}
    }
  }

  // 4.7a 拆池前不可变冻结退出计划（Astra B5/B6/B10 + Fable W8：立即写 K_EXIT_ACTIVE_OP 冻结撤出集合 + 试算守恒 + 保存原始 amtWei）
  if (act === "prepare_exit_plan") {
    const batchId = String(b.batchId || "").trim();
    if (!batchId) return J({ ok: false, error: "缺少期次编号" }, 400);
    if (!isAddr(cfg.vault)) return J({ ok: false, error: "尚未绑定专户地址" }, 400);

    const [btResEp, enResEp, activeOpRes, xrEp] = await Promise.all([
      kvGetArrayStrict(kv, K_BATCHES, "期次表"),
      kvGetArrayStrict(kv, K_ENTRIES, "份额表"),
      kvGetJsonStrict(kv, K_EXIT_ACTIVE_OP + batchId, "在途拆池操作锁"),
      loadExitReqs(env)
    ]);
    if (!btResEp.ok || !enResEp.ok || !activeOpRes.ok || !xrEp.ok) {
      return J({ ok: false, error: btResEp.error || enResEp.error || activeOpRes.error || xrEp.error }, 503);
    }
    const healP = await healExits(kv, btResEp.data, enResEp.data);
    if (!healP.ok) return J({ ok: false, error: healP.error }, 503);
    foldExitReqs(enResEp.data, xrEp.map);
    const nowMsEp = Date.now();
    if (activeOpRes.data && activeOpRes.data.status !== "committed") {
      const canOverwriteExpiredPrep = Boolean(
        activeOpRes.data.status === "prepared" &&
        !activeOpRes.data.removeTx &&
        !activeOpRes.data.exitTx &&
        Number(activeOpRes.data.expiresAt || 0) > 0 &&
        nowMsEp > Number(activeOpRes.data.expiresAt)
      );
      if (!canOverwriteExpiredPrep) {
        return J({
          ok: false,
          code: "EXIT_OP_IN_PROGRESS",
          removeTx: activeOpRes.data.removeTx || "",
          planId: activeOpRes.data.planId || "",
          error: "🚨 该期存在尚未完成或生效中的拆池操作（" + (activeOpRes.data.removeTx ? ("removeTx " + String(activeOpRes.data.removeTx).slice(0, 14) + "…") : ("计划 " + (activeOpRes.data.planId || ""))) + "），请先续跑完成或作废准备计划！"
        }, 409);
      }
    }
    const bt = btResEp.data.find((x) => x && x.id === batchId);
    if (!bt || bt.status !== "active") return J({ ok: false, error: "该期次不在活跃状态" }, 400);
    // Astra R8 B8：生成拆池退出计划必须强制校验期次已完整发车且已满最短锁定期（unlockAt > 0 && now >= unlockAt）！
    if (!(Number(bt.unlockAt) > 0) || nowMsEp < Number(bt.unlockAt)) {
      return J({ ok: false, code: "LOCK_NOT_EXPIRED", unlockAt: bt.unlockAt || 0, error: "🚨 本期尚未满最短锁定期（或发车尚未完整提交），暂不可生成拆池退出计划！" }, 409);
    }

    const actList = enResEp.data.filter((e) => e && e.batchId === batchId && (e.status === "active" || e.status === "exit_requested"));
    const reqList = actList.filter((e) => e.status === "exit_requested");
    if (!reqList.length) return J({ ok: false, error: "本期暂无申请撤出的份额" }, 400);

    const plan = planBatchExit(bt, actList, reqList);
    if (plan.exitLp <= 0n) return J({ ok: false, error: "计算得出撤出 LP 数量为 0，无法拆池" }, 400);

    const pool = LPMATCH.pools[bt.poolId];
    // Fable W8 + Astra R8 B1：准备阶段试算双币付款总额 + 双侧留池总额 + 逐份额原 LP === 释放 LP + 剩余 LP（零 0-LP active 份额）！
    const dryAilOutW = 10n ** 18n;
    const dryBOutW = 10n ** BigInt(pool.tokBDec);
    const dryExitSet = new Set(reqList.map((e) => e.id));
    const dryDist = distributeBatchExit(plan, actList, dryExitSet, 1, 1, pool.tokBDec, { ailOutWei: dryAilOutW, bOutWei: dryBOutW });
    let dSumAil = 0n, dSumB = 0n, dStayAil = 0n, dStayB = 0n;
    for (const p of dryDist.payouts) {
      if (p.side === "ail") dSumAil += toBi(p.amtWei);
      else dSumB += toBi(p.amtWei);
    }
    const actByIdDry = new Map(actList.map((s) => [s.id, s]));
    let dryPerEntryOk = dryDist.updates.length === actList.length;
    for (const u of dryDist.updates) {
      const orig = actByIdDry.get(u.entryId);
      if (!orig) { dryPerEntryOk = false; break; }
      const origLp = toBi(orig.lpShares);
      const newLp = toBi(u.newLpShares);
      const relLp = toBi(u.releasedLp !== undefined ? u.releasedLp : (origLp - newLp));
      if (newLp + relLp !== origLp) { dryPerEntryOk = false; break; }
      if (u.status === "active") {
        if (newLp <= 0n) { dryPerEntryOk = false; break; }
        if (orig.side === "ail") dStayAil += newLp;
        else dStayB += newLp;
      } else if (newLp !== 0n) {
        dryPerEntryOk = false; break;
      }
    }
    const expDryRem = plan.fullExit ? 0n : plan.remainingLp;
    if (!dryPerEntryOk || dSumAil !== dryAilOutW || dSumB !== dryBOutW || !lpNear(dStayAil, expDryRem) || !lpNear(dStayB, expDryRem)) {
      return J({ ok: false, code: "EXIT_CONSERVATION_FAIL", error: "🚨 拆池计划预演逐份额 LP 守恒校验未通过，已拦截生成退出计划，请先人工核对份额 LP 权重！" }, 500);
    }

    let stakedLpHex = "", pendHex = "";
    try {
      [stakedLpHex, pendHex] = await rpcBatch([SEL.lpOf, SEL.pending].map((f) => ({ method: "eth_call", params: [{ to: LPMATCH.contracts.gaugeMgr, data: f + padRaw(pool.pair) + padRaw(cfg.vault) }, "latest"] })));
      if (!/^0x[0-9a-fA-F]{64}$/.test(String(stakedLpHex)) || !/^0x[0-9a-fA-F]{64}$/.test(String(pendHex))) throw new Error("BAD_HEX");
    } catch (e) {
      return J({ ok: false, error: "读链核验 Gauge 在押 LP 失败，请 3 秒后重试" }, 502);
    }
    // 官方退出时会顺带把没领的收益领进涡轮，那样这笔收益就没按「领息」登记，分红会漏。所以先领完再退
    // （一丁点零头不拦：核销时会照退出那笔的回执登记成领息）
    if (bi(pendHex) > 10n ** 16n) {
      return J({ ok: false, code: "CLAIM_FIRST", pendingWei: bi(pendHex).toString(), error: "⚠️ 这个池子还有 " + toDec(bi(pendHex), 18).toFixed(4) + " AiLGNS 收益没领。请先点上面的「🌾 一键领取双池排放」，领完再回来拆池（现在没有动任何东西）。" }, 409);
    }
    const stakedLp = bi(stakedLpHex);
    if (stakedLp < plan.exitLp) {
      return J({
        ok: false,
        code: "STAKED_LP_SHORTFALL",
        stakedLp: stakedLp.toString(),
        requiredExitLp: plan.exitLp.toString(),
        error: "🚨 链上在押 LP（" + stakedLp.toString() + "）低于冻结计划需撤出 LP（" + plan.exitLp.toString() + "），严禁静默截断，请先人工核对账本！"
      }, 409);
    }
    const roomP = await exitRoomCheck(pool, bt.poolId, btResEp.data, stakedLp, plan.exitLp);
    if (roomP) return J({ ok: false, code: roomP.code, restDai: roomP.restDai, error: roomP.error }, roomP.status);

    const planId = randId("EPL");
    // 两个窗口几乎同时点：总闸只放一个进来
    let took;
    try { took = await xlockTake(env, kv, planId, 0); } catch (e) { return J({ ok: false, error: XLOCK_ERR }, 503); }
    if (!took.ok) {
      const mine = !took.batchId || took.batchId === batchId;
      return J({ ok: false, code: mine ? "EXIT_OP_IN_PROGRESS" : "VAULT_OP_EXECUTING", planId: took.planId, batchId: took.batchId, error: mine ? "⚠️ 另一个窗口正在退这一期，这边先停下，没有动任何东西。请只留一个窗口，过一分钟再点" : "⚠️ 另一期（" + took.batchId + "）的退出还没做完，请先去把它点完。这边没有动任何东西" }, 409);
    }
    const expiresAt = nowMsEp + 30 * 60e3;
    const exitPlan = {
      v: 3,
      planId,
      batchId: bt.id,
      poolId: bt.poolId,
      baseActiveLp: String(bt.activeLp || "0"),
      exitLp: plan.exitLp.toString(),
      remainingLp: plan.remainingLp.toString(),
      fullExit: plan.fullExit,
      ailTotalLp: plan.ailTotalLp.toString(),
      bTotalLp: plan.bTotalLp.toString(),
      ailExitLp: plan.ailExitLp.toString(),
      bExitLp: plan.bExitLp.toString(),
      exitEntryIds: reqList.map((e) => e.id),
      activeEntrySnapshots: actList.map((e) => ({
        id: e.id,
        user: low(e.user),
        side: e.side,
        amtWei: String(e.amtWei || "0"),
        lpShares: String(e.lpShares || "0"),
        status: e.status,
        rootEntryId: e.rootEntryId || e.id,
        ...(e.reinvestId ? { reinvestId: e.reinvestId } : {})
      })),
      createdAt: nowMsEp,
      expiresAt,
      by: auth.by,
      status: "prepared"
    };
    // Astra B10：在 prepare_exit_plan 阶段立即落盘 K_EXIT_ACTIVE_OP，冻结撤出集合禁止用户中途撤销！
    await Promise.all([
      kvPutAgain(kv, K_EXIT_ACTIVE_OP + batchId, JSON.stringify({ status: "prepared", planId, batchId, poolId: bt.poolId, exitEntryIds: exitPlan.exitEntryIds, expiresAt, at: nowMsEp, by: auth.by })),
      kvPutAgain(kv, K_EXIT_PLAN + batchId, JSON.stringify(exitPlan)),
      kvPutAgain(kv, K_EXIT_PLAN + planId, JSON.stringify(exitPlan))
    ]);
    return J({ ok: true, plan: exitPlan });
  }

  // 4.7a-exec 标记拆池退出计划进入不可自动过期的链上执行阶段（Astra R7 B7 + Fable R7 W1：永不因 30 分钟解冻或被作废！）
  if (act === "mark_exit_executing") {
    const batchId = String(b.batchId || "").trim();
    const reqPlanId = String(b.planId || "").trim();
    const exitTx = isTx(b.exitTx) ? low(b.exitTx) : "";
    const removeTx = isTx(b.removeTx) ? low(b.removeTx) : "";
    if (!batchId) return J({ ok: false, error: "缺少期次编号" }, 400);
    const [activeOpR, planR] = await Promise.all([
      kvGetJsonStrict(kv, K_EXIT_ACTIVE_OP + batchId, "在途拆池操作锁"),
      kvGetJsonStrict(kv, K_EXIT_PLAN + (reqPlanId || batchId), "冻结退出计划")
    ]);
    if (!activeOpR.ok || !planR.ok) return J({ ok: false, error: activeOpR.error || planR.error }, 503);
    // Astra R8 B4：绝不允许 mark_exit_executing 把已进入 committing / committed 的在途拆池锁降级回 executing！
    if (activeOpR.data && (activeOpR.data.status === "committing" || activeOpR.data.status === "committed")) {
      return J({ ok: false, code: "EXIT_ALREADY_COMMITTING", status: activeOpR.data.status, error: "🚨 该期拆池已进入提交阶段（" + activeOpR.data.status + "），严禁降级为 executing！" }, 409);
    }
    const plan = planR.data;
    if (!plan || plan.batchId !== batchId || (plan.status !== "prepared" && plan.status !== "executing")) {
      return J({ ok: false, code: "MISSING_EXIT_PLAN", error: "找不到可进入执行阶段的冻结退出计划" }, 409);
    }
    if (activeOpR.data && activeOpR.data.planId && activeOpR.data.planId !== plan.planId) {
      return J({ ok: false, code: "EXIT_PLAN_MISMATCH", error: "期次当前在途拆池计划与传入 planId 不一致" }, 409);
    }
    const nowMsMe = Date.now();
    // Round 12：若在途拆池锁已进入本计划的 executing（例如上次部分写失败后恢复），豁免 30 分钟过期限制！
    const opAlreadyExecThis = Boolean(activeOpR.data && activeOpR.data.planId === plan.planId && activeOpR.data.status === "executing");
    if (plan.status === "prepared" && !opAlreadyExecThis && !exitTx && !removeTx && plan.expiresAt && nowMsMe > Number(plan.expiresAt)) {
      return J({ ok: false, code: "EXIT_PLAN_EXPIRED", error: "退出计划已过期且尚无链上交易，请作废后重建" }, 409);
    }
    // Round 12 + Astra R12 B2 串行化与断点重验保护：只要在途拆池锁尚未进入本计划 executing 且无 tx（含首次进入与部分写恢复），均须检查发车主计划/它期拆池主计划并重验冻结退出集合无漂移！
    if (!opAlreadyExecThis && !exitTx && !removeTx) {
      const [btSerR, exKeysSerR] = await Promise.all([
        kvGetArrayStrict(kv, K_BATCHES, "期次表"),
        listKvKeysPaged(kv, K_EXIT_ACTIVE_OP, 200)
      ]);
      if (!btSerR.ok || !exKeysSerR.ok) return J({ ok: false, error: btSerR.error || exKeysSerR.error }, 503);
      for (const btS of btSerR.data) {
        if (!btS || btS.status !== "open") continue;
        let otherLExec = btS.launchPlanStatus === "executing";
        if (!otherLExec && btS.launchPlanId) {
          const lpS = await kvGetJsonStrict(kv, K_LAUNCH_PLAN + btS.launchPlanId, "核验发车主计划");
          if (!lpS.ok) return J({ ok: false, error: lpS.error }, 503);
          if (lpS.data && lpS.data.status === "executing") otherLExec = true;
        }
        if (otherLExec) {
          return J({ ok: false, code: "VAULT_OP_EXECUTING", kind: "launch", batchId: btS.id, error: "🚨 期次 " + btS.id + " 正处于发车上链执行锁（executing）期间，严禁并发开启拆池执行锁，请先完成发车核销或实证解锁！" }, 409);
        }
      }
      if (exKeysSerR.keys.length) {
        const otherOps = await Promise.all(exKeysSerR.keys.map((k) => kvGetJsonStrict(kv, k.name, "在途拆池锁")));
        for (const rO of otherOps) {
          if (!rO.ok) return J({ ok: false, error: rO.error }, 503);
          const aopO = rO.data;
          if (!aopO || aopO.batchId === batchId) continue;
          let otherExExec = aopO.status === "executing";
          if (!otherExExec && aopO.status === "prepared" && aopO.planId) {
            const epO = await kvGetJsonStrict(kv, K_EXIT_PLAN + aopO.planId, "核验其它期次拆池主计划");
            if (!epO.ok) return J({ ok: false, error: epO.error }, 503);
            if (epO.data && epO.data.status === "executing") otherExExec = true;
          }
          if (otherExExec) {
            return J({ ok: false, code: "VAULT_OP_EXECUTING", kind: "exit", batchId: aopO.batchId || "", error: "🚨 另一期次 " + (aopO.batchId || "?") + " 正处于拆池执行锁期间，请先完成该期拆池或实证解锁！" }, 409);
          }
        }
      }
      // Round 13：无论首次 prepared -> executing 还是部分写恢复，进入拆池 executing 前一律重验期次 activeLp 与冻结退出集合无漂移！
      const btNowEx = btSerR.data.find((x) => x && x.id === batchId);
      const [enNowExR, xrMe] = await Promise.all([kvGetArrayStrict(kv, K_ENTRIES, "拆池执行锁重验份额表"), loadExitReqs(env)]);
      if (!enNowExR.ok || !xrMe.ok) return J({ ok: false, error: enNowExR.error || xrMe.error }, 503);
      foldExitReqs(enNowExR.data, xrMe.map);
      if (!btNowEx || btNowEx.status !== "active" || (plan.baseActiveLp !== undefined && String(btNowEx.activeLp || "0") !== String(plan.baseActiveLp))) {
        return J({ ok: false, code: "EXIT_STATE_DRIFT", error: "🚨 拆池执行锁拦截：期次状态或 activeLp 已漂移，严禁继续广播，请先实证中止（abort_exit_executing）或作废后重新生成退出计划！" }, 409);
      }
      const enMapEx = new Map(enNowExR.data.filter((e) => e && e.id).map((e) => [e.id, e]));
      const exitSetChk = new Set(Array.isArray(plan.exitEntryIds) ? plan.exitEntryIds : []);
      for (const eid of exitSetChk) {
        const eNow = enMapEx.get(eid);
        if (!eNow || eNow.batchId !== batchId || eNow.status !== "exit_requested") {
          return J({ ok: false, code: "EXIT_STATE_DRIFT", entryId: eid, error: "🚨 拆池执行锁拦截：退出申请份额 " + eid + " 状态已漂移，严禁继续广播，请先实证中止或作废后重建退出计划！" }, 409);
        }
      }
      // 冻结以后才申请的人不在这一轮里，留到下一轮退，不用为他们停下
      for (const snap of (Array.isArray(plan.activeEntrySnapshots) ? plan.activeEntrySnapshots : [])) {
        const eNow = enMapEx.get(snap.id);
        if (!eNow || eNow.batchId !== batchId || String(eNow.lpShares || "0") !== String(snap.lpShares || "0") || (eNow.status !== "active" && eNow.status !== "exit_requested")) {
          return J({ ok: false, code: "EXIT_STATE_DRIFT", entryId: snap.id, error: "🚨 拆池执行锁拦截：在押份额 " + snap.id + " 权重或状态已漂移，请先实证中止或作废后重建退出计划！" }, 409);
        }
      }
    }
    // Fable R9 B1 + R10 B2 + Astra R10 W3：首次进入 executing（尚未广播交易）时连续两次严格十六进制读取 latest/pending nonce 与 Gauge 在押/专户 LP 快照！
    let exitProofSnap = {};
    if (plan.status === "prepared" && !exitTx && !removeTx) {
      const poolExMe = LPMATCH.pools[plan.poolId];
      if (!poolExMe || !isAddr(cfg.vault)) {
        return J({ ok: false, error: "池子或专户配置不完整，无法进入拆池执行阶段" }, 400);
      }
      const isU256 = (h) => typeof h === "string" && /^0x[0-9a-fA-F]{64}$/.test(h);
      let snapEx, snapEx2;
      try {
        snapEx = await rpcBatch([
          { method: "eth_getTransactionCount", params: [low(cfg.vault), "latest"] },
          { method: "eth_getTransactionCount", params: [low(cfg.vault), "pending"] },
          { method: "eth_call", params: [{ to: LPMATCH.contracts.gaugeMgr, data: SEL.lpOf + padRaw(poolExMe.pair) + padRaw(cfg.vault) }, "latest"] },
          { method: "eth_call", params: [{ to: poolExMe.pair, data: SEL.bal + padRaw(cfg.vault) }, "latest"] }
        ]);
        snapEx2 = await rpcBatch([
          { method: "eth_getTransactionCount", params: [low(cfg.vault), "latest"] },
          { method: "eth_getTransactionCount", params: [low(cfg.vault), "pending"] }
        ]);
      } catch (e) {
        return J({ ok: false, code: "RPC_FAIL", error: "进入拆池执行前读链快照失败（已中止防死锁），请 3 秒后重试" }, 502);
      }
      const latestN = parseHexNonceStrict(snapEx && snapEx[0]);
      const pendingN = parseHexNonceStrict(snapEx && snapEx[1]);
      const latestN2 = parseHexNonceStrict(snapEx2 && snapEx2[0]);
      const pendingN2 = parseHexNonceStrict(snapEx2 && snapEx2[1]);
      if (latestN === null || pendingN === null || latestN2 === null || pendingN2 === null || !isU256(snapEx[2]) || !isU256(snapEx[3])) {
        return J({ ok: false, code: "RPC_FAIL", error: "进入拆池执行前链上快照格式异常，已中止请重试" }, 502);
      }
      if (pendingN !== latestN || pendingN2 !== latestN2 || latestN !== latestN2) {
        return J({ ok: false, code: "PENDING_TX_IN_MEMPOOL", latestNonce: latestN2, pendingNonce: pendingN2, error: "🚨 专户链上尚有在途交易未确认或节点区块未对齐（" + latestN + "/" + pendingN + " vs " + latestN2 + "/" + pendingN2 + "），请等 3 秒后再执行撤押拆池！" }, 409);
      }
      const btRoom = await kvGetArrayStrict(kv, K_BATCHES, "期次表");
      if (!btRoom.ok) return J({ ok: false, error: btRoom.error }, 503);
      const roomM = BigInt(snapEx[2]) < toBi(plan.exitLp)
        ? { status: 409, code: "STAKED_LP_SHORTFALL", error: "🚨 链上押着的 LP 比这次要退的还少，先停下，没有动任何东西" }
        : await exitRoomCheck(poolExMe, plan.poolId, btRoom.data, BigInt(snapEx[2]), toBi(plan.exitLp));
      if (roomM) return J({ ok: false, code: roomM.code, restDai: roomM.restDai, error: roomM.error }, roomM.status);
      exitProofSnap = {
        vaultNonceBefore: pendingN2,
        stakedLpBefore: BigInt(snapEx[2]).toString(),
        vaultLpBalBefore: BigInt(snapEx[3]).toString()
      };
    }
    const firstGo = exitProofSnap.vaultNonceBefore !== undefined;
    if (firstGo) {
      // 总闸放行：这份计划只放行一次，第二个窗口拿着同一份也过不去
      let go;
      try { go = await xlockRun(env, "UPDATE lpm_xlock SET s = 1, t = ? WHERE k = 'exit' AND p = ? AND s = 0", [nowMsMe, plan.planId]); } catch (e) { return J({ ok: false, error: XLOCK_ERR }, 503); }
      if (!go) return J({ ok: false, code: "EXIT_OP_IN_PROGRESS", planId: plan.planId, error: "⚠️ 另一个窗口正在退，这边先停下，没有弹钱包、没有动任何东西。请只留一个窗口，过一分钟再点" }, 409);
    }
    const nextPlan = {
      ...plan,
      ...exitProofSnap,
      status: "executing",
      executingAt: plan.executingAt || nowMsMe,
      ...(exitTx ? { exitTx } : {}),
      ...(removeTx ? { removeTx } : {}),
      updatedAt: nowMsMe,
      executingBy: auth.by
    };
    const nextActiveOp = {
      ...(activeOpR.data || {}),
      ...(nextPlan.vaultNonceBefore !== undefined ? { vaultNonceBefore: nextPlan.vaultNonceBefore } : {}),
      ...(nextPlan.stakedLpBefore !== undefined ? { stakedLpBefore: nextPlan.stakedLpBefore } : {}),
      ...(nextPlan.vaultLpBalBefore !== undefined ? { vaultLpBalBefore: nextPlan.vaultLpBalBefore } : {}),
      ...exitProofSnap,
      status: "executing",
      planId: plan.planId,
      batchId,
      poolId: plan.poolId || (activeOpR.data && activeOpR.data.poolId) || "",
      exitEntryIds: plan.exitEntryIds || (activeOpR.data && activeOpR.data.exitEntryIds) || [],
      ...(exitTx ? { exitTx } : {}),
      ...(removeTx ? { removeTx } : {}),
      executingAt: nextPlan.executingAt,
      updatedAt: nowMsMe,
      by: auth.by
    };
    // Round 12 写序加固：先严格持久化 K_EXIT_PLAN + planId（固化 executing + Nonce 快照），再写 K_EXIT_ACTIVE_OP 与 K_EXIT_PLAN + batchId！
    try {
      await kvPutAgain(kv, K_EXIT_PLAN + plan.planId, JSON.stringify(nextPlan));
    } catch (e) {
      // 计划没写进去、钱包也没弹：把放行收回来，这份还能作废
      if (firstGo) await xlockRun(env, "UPDATE lpm_xlock SET s = 0 WHERE k = 'exit' AND p = ? AND s = 1", [plan.planId]).catch(() => 0);
      return J({ ok: false, partialSync: true, planId: plan.planId, error: "⚠️ 写入拆池执行计划超时，请重试！" }, 503);
    }
    const meFailsE = [];
    await Promise.all([
      kvPutAgain(kv, K_EXIT_ACTIVE_OP + batchId, JSON.stringify(nextActiveOp)).catch((e) => { meFailsE.push("active_op:" + ((e && e.message) || e)); }),
      kvPutAgain(kv, K_EXIT_PLAN + batchId, JSON.stringify(nextPlan)).catch((e) => { meFailsE.push("plan_bt:" + ((e && e.message) || e)); })
    ]);
    if (meFailsE.length) {
      return J({ ok: false, partialSync: true, planId: plan.planId, error: "⚠️ 拆池计划已标 executing，但在途锁同步超时（" + meFailsE.join("; ") + "），请直接重试 mark_exit_executing 补齐！" }, 503);
    }
    return J({ ok: true, status: "executing", batchId, planId: plan.planId, exitTx: nextActiveOp.exitTx || "", removeTx: nextActiveOp.removeTx || "", vaultNonceBefore: nextActiveOp.vaultNonceBefore });
  }

  // 4.7a-abort 带链上实证中止拆池执行锁（Fable R9 B1 + Fable R10 B2 + Astra R10 B5/B6）：
  //  - 支持零交易直验、越 Nonce 实证（proofTxs 覆盖 [nonceBefore, curLatest) 全部连续 nonce 且零目标池 LP/Gauge 变动）及首笔 Gauge exitTx 链上回滚（status=0x0）安全解锁；
  //  - 严格三步可重入状态机（aborting -> 删除 K_EXIT_ACTIVE_OP -> cancelled），任意写入点失败均可原样重试恢复，绝不死锁！
  if (act === "abort_exit_executing") {
    const batchId = String(b.batchId || "").trim();
    const reqPlanId = String(b.planId || "").trim();
    if (!batchId) return J({ ok: false, error: "缺少期次编号" }, 400);
    if (!isAddr(cfg.vault)) return J({ ok: false, error: "尚未绑定专户地址" }, 400);
    const [activeOpR, planR, btResAbE] = await Promise.all([
      kvGetJsonStrict(kv, K_EXIT_ACTIVE_OP + batchId, "在途拆池操作锁"),
      kvGetJsonStrict(kv, K_EXIT_PLAN + (reqPlanId || batchId), "冻结退出计划"),
      kvGetArrayStrict(kv, K_BATCHES, "期次表")
    ]);
    if (!activeOpR.ok || !planR.ok || !btResAbE.ok) {
      return J({ ok: false, error: activeOpR.error || planR.error || btResAbE.error }, 503);
    }
    const curOp = activeOpR.data;
    const plan = planR.data;
    const pidAbE = reqPlanId || (curOp && curOp.planId) || (plan && plan.planId) || "";
    // Astra R10 B5 恢复场景 C：K_EXIT_ACTIVE_OP 已在步骤 2 删除，但两份计划终态之一在步骤 3 超时（plan 为 aborting 或 cancelled 且含 abortProof），幂等补写 cancelled 终态！
    if ((!curOp || (pidAbE && curOp.planId && curOp.planId !== pidAbE)) && plan && plan.batchId === batchId && (plan.status === "aborting" || plan.status === "cancelled") && plan.abortProof) {
      const cancFinE = { ...plan, status: "cancelled", abortedAt: plan.abortedAt || Date.now(), abortedBy: plan.abortedBy || auth.by };
      const finOpsE = [];
      const finFailsE = [];
      if (pidAbE) finOpsE.push(kvPutAgain(kv, K_EXIT_PLAN + pidAbE, JSON.stringify(cancFinE)).catch((e) => { finFailsE.push("plan_id:" + ((e && e.message) || e)); }));
      if (!curOp || curOp.planId === pidAbE) {
        finOpsE.push(kvPutAgain(kv, K_EXIT_PLAN + batchId, JSON.stringify(cancFinE)).catch((e) => { finFailsE.push("plan_bt:" + ((e && e.message) || e)); }));
      }
      await Promise.all(finOpsE);
      if (finFailsE.length) {
        return J({ ok: false, partialSync: true, error: "⚠️ 拆池锁已解除但计划终态补写超时（" + finFailsE.join("; ") + "），请重试！" }, 503);
      }
      await xlockFree(env, pidAbE);
      return J({ ok: true, aborted: true, resumed: true, batchId, planId: pidAbE, verifiedNonce: plan.abortProof.nonce });
    }
    const canRecoverPartialExitMark = Boolean(plan && plan.batchId === batchId && plan.status === "executing" && (!curOp || (curOp.status === "prepared" && (!curOp.planId || curOp.planId === plan.planId))));
    if ((!curOp || curOp.status !== "executing") && !canRecoverPartialExitMark) {
      return J({ ok: false, code: "EXIT_NOT_EXECUTING", status: (curOp && curOp.status) || "missing", error: "当前期次拆池锁不是 executing 状态（实际：" + ((curOp && curOp.status) || "无") + "），无法执行链上实证中止！" }, 409);
    }
    if (reqPlanId && curOp && curOp.planId && curOp.planId !== reqPlanId) {
      return J({ ok: false, code: "EXIT_PLAN_MISMATCH", error: "传入 planId 与在途拆池锁不一致" }, 409);
    }
    if ((curOp && isTx(curOp.removeTx)) || (plan && isTx(plan.removeTx))) {
      return J({ ok: false, code: "EXIT_TX_RECORDED", error: "🚨 该拆池计划已登记拆池交易哈希（removeTx），严禁中止解锁！请粘贴 exitTx + removeTx 完成核销！" }, 409);
    }
    const btAbE = btResAbE.data.find((x) => x && x.id === batchId);
    const poolIdAbE = (curOp && curOp.poolId) || (plan && plan.poolId) || (btAbE && btAbE.poolId) || "";
    const poolAbE = LPMATCH.pools[poolIdAbE];
    if (!poolAbE) return J({ ok: false, error: "找不到对应池子配置" }, 400);
    const nonceBefore = (curOp && Number.isInteger(curOp.vaultNonceBefore)) ? curOp.vaultNonceBefore : (plan && Number.isInteger(plan.vaultNonceBefore) ? plan.vaultNonceBefore : null);
    const stakedBefore = (curOp && curOp.stakedLpBefore !== undefined) ? curOp.stakedLpBefore : (plan && plan.stakedLpBefore);
    const vaultLpBefore = (curOp && curOp.vaultLpBalBefore !== undefined) ? curOp.vaultLpBalBefore : (plan && plan.vaultLpBalBefore);
    if (nonceBefore === null || stakedBefore === undefined || vaultLpBefore === undefined) {
      return J({ ok: false, code: "MISSING_NONCE_PROOF", error: "🚨 缺少进入执行前的链上 Nonce/LP 证明快照，为防重复拆池禁止自动解锁，请查链手工核销！" }, 409);
    }
    const isU256 = (h) => typeof h === "string" && /^0x[0-9a-fA-F]{64}$/.test(h);
    let curExRes;
    try {
      curExRes = await rpcBatch([
        { method: "eth_getTransactionCount", params: [low(cfg.vault), "latest"] },
        { method: "eth_getTransactionCount", params: [low(cfg.vault), "pending"] },
        { method: "eth_call", params: [{ to: LPMATCH.contracts.gaugeMgr, data: SEL.lpOf + padRaw(poolAbE.pair) + padRaw(cfg.vault) }, "latest"] },
        { method: "eth_call", params: [{ to: poolAbE.pair, data: SEL.bal + padRaw(cfg.vault) }, "latest"] }
      ]);
    } catch (e) {
      return J({ ok: false, code: "RPC_FAIL", error: "读链核验专户 Nonce 与 LP 失败，已保留拆池锁请 3 秒后重试" }, 502);
    }
    const curLatest = parseHexNonceStrict(curExRes && curExRes[0]);
    const curPending = parseHexNonceStrict(curExRes && curExRes[1]);
    if (curLatest === null || curPending === null || !isU256(curExRes[2]) || !isU256(curExRes[3])) {
      return J({ ok: false, code: "RPC_FAIL", error: "链上返回格式异常，已保留拆池执行锁请重试" }, 502);
    }
    const curStaked = BigInt(curExRes[2]);
    const curVaultLp = BigInt(curExRes[3]);
    // Astra R10 B6：若已登记首笔 Gauge 撤押 exitTx，查链严格核验交易发送方、目标 Gauge 合约、exit 调用参数（目标 Pair 地址）与失败回执（status=0x0）！
    const recordedExitTx = (curOp && isTx(curOp.exitTx)) ? low(curOp.exitTx) : (plan && isTx(plan.exitTx) ? low(plan.exitTx) : "");
    const extraRevertedTxsE = [];
    if (recordedExitTx) {
      let exPairRes;
      try {
        exPairRes = await rpcBatch([
          { method: "eth_getTransactionByHash", params: [recordedExitTx] },
          { method: "eth_getTransactionReceipt", params: [recordedExitTx] }
        ]);
      } catch (e) {
        return J({ ok: false, code: "RPC_FAIL", error: "读链核验已登记 Gauge 撤押交易失败，已保留拆池锁请重试" }, 502);
      }
      const exTxObj = exPairRes && exPairRes[0];
      const exRc = exPairRes && exPairRes[1];
      if (!exRc) {
        // 一直没有回执：钱包里点了「取消 / 加速」，它那个序号已经被别的交易用掉，就再也上不了链；要么节点早就不认识它、十分钟没动静
        const gone = exTxObj ? parseHexNonceStrict(exTxObj.nonce) : null;
        const upd = Math.max(Number((curOp && curOp.updatedAt) || 0), Number((plan && plan.updatedAt) || 0));
        if (!(gone !== null ? curLatest > gone : (curLatest > nonceBefore || Date.now() - upd > 600e3))) {
          return J({ ok: false, code: "EXIT_TX_PENDING", exitTx: recordedExitTx, error: "⏳ 退出那笔（" + recordedExitTx.slice(0, 12) + "…）还没上链，先不解锁。等它上链再点；要是不想要了，在钱包里把它取消，再回来点" }, 409);
        }
      } else if (!exTxObj || exRc.status !== "0x0") {
        return J({ ok: false, code: "EXIT_TX_RECORDED", exitTx: recordedExitTx, error: "🚨 该拆池计划已登记 Gauge 撤押交易且未确认回滚（状态：" + ((exRc && exRc.status) || "待确认") + "），严禁中止解锁！请继续拆池并贴双哈希核销！" }, 409);
      }
      if (exRc) {
      const exInp = low(exTxObj.input || exTxObj.data || "");
      const exPairArg = exInp.length >= 74 ? ("0x" + exInp.slice(34, 74)) : "";
      if (low(exTxObj.from) !== low(cfg.vault) || low(exTxObj.to) !== low(LPMATCH.contracts.gaugeMgr) || !exInp.startsWith(SEL.exit) || exPairArg !== low(poolAbE.pair)) {
        return J({ ok: false, code: "PROOF_TX_INVALID", exitTx: recordedExitTx, error: "🚨 已登记的回滚 Gauge 撤押交易与目标合约或池子 Pair 参数不匹配，严禁解锁！" }, 409);
      }
      extraRevertedTxsE.push(recordedExitTx);
      }
    }
    if (curPending !== curLatest) {
      return J({
        ok: false,
        code: "TX_MAY_HAVE_BROADCAST",
        nonceBefore,
        curLatest,
        curPending,
        error: "🚨 专户仍有在途交易未确认（pending=" + curPending + " !== latest=" + curLatest + "），严禁解锁请稍后再查链！"
      }, 409);
    }
    // 这段时间专户发过的每一笔自己去查，不用站长一笔笔贴；查不到再看有没有贴
    const sentE = await vaultSentSince(low(cfg.vault), nonceBefore, curLatest);
    const proofChkE = await verifyVaultNoPoolMutationProof(kv, cfg, poolAbE, nonceBefore, curLatest, sentE.ok ? sentE.txs : b.proofTxs, sentE.ok ? [] : extraRevertedTxsE, "exit");
    if (!proofChkE.ok) {
      return J({
        ok: false,
        code: proofChkE.code || "TX_MAY_HAVE_BROADCAST",
        nonceBefore,
        curLatest,
        curPending,
        error: proofChkE.error
      }, proofChkE.status || 409);
    }
    if (curStaked < BigInt(stakedBefore) || curVaultLp > BigInt(vaultLpBefore)) {
      return J({
        ok: false,
        code: "TX_MAY_HAVE_BROADCAST",
        nonceBefore,
        curLatest,
        curPending,
        error: "🚨 链上核验未通过：Gauge 在押 LP 减少或专户 LP 增加（撤押/拆池交易可能已生效！），严禁解锁，请粘贴 exitTx + removeTx 手工核销！"
      }, 409);
    }
    const nowAbE = Date.now();
    // 刚放行去弹钱包不到一分钟：人可能正在钱包里点确认，节点还没看到。除非页面明说是钱包里点了拒绝，不然先不解
    if (!b.sure && proofChkE.mode === "zero_tx" && nowAbE - Math.max(Number((curOp && curOp.updatedAt) || 0), Number((plan && plan.updatedAt) || 0)) < 60e3) {
      return J({ ok: false, code: "TOO_SOON", error: "⏳ 刚刚才开始，钱包里那一笔可能还在路上。请等一分钟再点" }, 409);
    }
    const abortProofE = { nonceBefore, nonce: curLatest, mode: proofChkE.mode, verifiedTxs: proofChkE.verifiedTxs, at: nowAbE };
    const abortingPlanE = { ...(plan || {}), planId: pidAbE, batchId, poolId: poolIdAbE, status: "aborting", abortedAt: nowAbE, abortedBy: auth.by, abortProof: abortProofE };
    try {
      if (pidAbE) await kvPutAgain(kv, K_EXIT_PLAN + pidAbE, JSON.stringify(abortingPlanE));
      else await kvPutAgain(kv, K_EXIT_PLAN + batchId, JSON.stringify(abortingPlanE));
    } catch (e) {
      return J({ ok: false, partialSync: true, planId: pidAbE, error: "⚠️ 写入拆池中止证明状态超时，请重试！" }, 503);
    }
    try {
      await kv.delete(K_EXIT_ACTIVE_OP + batchId);
    } catch (e) {
      return J({ ok: false, partialSync: true, planId: pidAbE, error: "⚠️ 拆池中止证明已保存但删除在途拆池锁超时，请直接重试 abort_exit_executing 完成解锁！" }, 503);
    }
    const cancPlan = { ...abortingPlanE, status: "cancelled" };
    const cancFailsE = [];
    const abOps = [kvPutAgain(kv, K_EXIT_PLAN + batchId, JSON.stringify(cancPlan)).catch((e) => { cancFailsE.push("plan_bt:" + ((e && e.message) || e)); })];
    if (pidAbE) abOps.push(kvPutAgain(kv, K_EXIT_PLAN + pidAbE, JSON.stringify(cancPlan)).catch((e) => { cancFailsE.push("plan_id:" + ((e && e.message) || e)); }));
    await Promise.all(abOps);
    if (cancFailsE.length) {
      return J({ ok: false, partialSync: true, planId: pidAbE, error: "⚠️ 拆池执行锁已解除，但退出计划终态封口部分超时（" + cancFailsE.join("; ") + "），请直接重试补齐！" }, 503);
    }
    await xlockFree(env, pidAbE);
    return J({ ok: true, aborted: true, batchId, planId: pidAbE, verifiedNonce: curLatest, proofMode: proofChkE.mode });
  }

  // 4.7a-find 点按钮的第一步：这一期的退出做到哪了。只看服务器的计划、和专户在链上真正发过的交易，不靠页面记的号。
  // 钱包里点过「加速」换了号、页面关了没记下、换了设备，都从这里接着做。只读，不发交易
  if (act === "find_exit_txs") {
    const batchId = String(b.batchId || "").trim();
    if (!batchId || !isAddr(cfg.vault)) return J({ ok: false, error: "缺少期次编号或专户地址" }, 400);
    const opF = await kvGetJsonStrict(kv, K_EXIT_ACTIVE_OP + batchId, "在途拆池操作锁");
    if (!opF.ok) return J({ ok: false, error: opF.error }, 503);
    let op = opF.data, late = false;
    if (!op || !op.planId || op.status === "committed") {
      // 锁已经解开了，卡在钱包里的那笔退出后来又自己上了链：把那份计划捡回来接着做，绝不能再退一次
      const lastF = await kvGetJsonStrict(kv, K_EXIT_PLAN + batchId, "上一份退出计划");
      if (!lastF.ok) return J({ ok: false, error: lastF.error }, 503);
      const L = lastF.data;
      if (!L || L.status !== "cancelled" || !L.abortProof || !L.planId || !Number.isInteger(L.vaultNonceBefore)) return J({ ok: true, state: "none" });
      late = true;
      op = { status: "executing", planId: L.planId, batchId, poolId: L.poolId, exitEntryIds: L.exitEntryIds, vaultNonceBefore: L.vaultNonceBefore, stakedLpBefore: L.stakedLpBefore, vaultLpBalBefore: L.vaultLpBalBefore };
    }
    const plF = await kvGetJsonStrict(kv, K_EXIT_PLAN + op.planId, "冻结退出计划");
    if (!plF.ok) return J({ ok: false, error: plF.error }, 503);
    const plan = plF.data || {};
    if (plan.status === "committed") {
      // 这份计划早就核销完了，只是锁没清掉
      await kv.delete(K_EXIT_ACTIVE_OP + batchId).catch(() => {});
      await xlockFree(env, op.planId);
      return J({ ok: true, state: "none" });
    }
    if (op.status === "committing") return J({ ok: true, state: "settle", planId: op.planId, exitTx: op.exitTx || "", removeTx: op.removeTx || "" });
    if (!late && (plan.status === "aborting" || plan.status === "cancelled")) return J({ ok: true, state: "free", planId: op.planId });
    if (op.status !== "executing" && plan.status !== "executing") return J({ ok: true, state: "prepared", planId: op.planId });
    const pool = LPMATCH.pools[op.poolId || plan.poolId], V = low(cfg.vault), want = toBi(plan.exitLp);
    const before = Number.isInteger(op.vaultNonceBefore) ? op.vaultNonceBefore : plan.vaultNonceBefore;
    if (!pool || !Number.isInteger(before) || want <= 0n) return J({ ok: false, code: "MISSING_NONCE_PROOF", error: "🚨 这份退出计划缺少发送前的记录，没法自动接着做，请联系技术" }, 409);
    const gaugeL = low(LPMATCH.contracts.gaugeMgr), pick = async (list) => {
      const L = [...new Set(list.filter((x) => isTx(x)).map((x) => low(x)))];
      if (!L.length) return { exitTx: "", removeTx: "", back: 0n };
      const r = await rpcBatch(L.flatMap((h) => [{ method: "eth_getTransactionByHash", params: [h] }, { method: "eth_getTransactionReceipt", params: [h] }]));
      const T = L.map((h, i) => ({ h, tx: r[i * 2], rc: r[i * 2 + 1] }))
        .filter((x) => x.tx && x.rc && x.rc.status === "0x1" && low(x.tx.from) === V)
        .map((x) => ({ ...x, n: parseHexNonceStrict(x.tx.nonce), c: callArgs(x.tx), to: low(x.tx.to) }))
        .filter((x) => x.n !== null && x.n >= before).sort((x, y) => x.n - y.n);
      const ex = T.find((x) => x.to === gaugeL && x.c.sel === SEL.exit && x.c.addr(0) === low(pool.pair) && x.c.num(1) === want);
      const back = ex ? sumTransfer(ex.rc, pool.pair, LPMATCH.contracts.gaugeMgr, cfg.vault) : 0n;
      const rm = ex && T.find((x) => x.n > ex.n && x.to === low(LPMATCH.contracts.router) && x.c.sel === SEL.remLp && x.c.num(2) === back);
      return { exitTx: ex ? ex.h : "", removeTx: rm ? rm.h : "", back };
    };
    let f, latest, pending, lpBal;
    try {
      const q = await rpcBatch([
        { method: "eth_getTransactionCount", params: [V, "latest"] },
        { method: "eth_getTransactionCount", params: [V, "pending"] },
        { method: "eth_call", params: [{ to: pool.pair, data: SEL.bal + padRaw(cfg.vault) }, "latest"] }
      ]);
      latest = parseHexNonceStrict(q[0]); pending = parseHexNonceStrict(q[1]); lpBal = bi(q[2]);
      if (latest === null || pending === null) throw new Error("BAD_NONCE");
      const known = [op.exitTx, op.removeTx, plan.exitTx, plan.removeTx, b.exitTx, b.removeTx];
      f = await pick(known);
      if (latest > before && (!f.exitTx || (!f.removeTx && lpBal < f.back))) {
        const sent = await vaultSentSince(V, before, latest);
        if (!sent.ok) return J({ ok: false, code: "LEDGER_LAG", error: sent.error }, 503);
        f = await pick(known.concat(sent.txs));
      }
    } catch (e) {
      return J({ ok: false, code: "RPC_FAIL", error: "读链失败，没有动任何东西，请 3 秒后再点一次" }, 502);
    }
    if (late) {
      const used = f.exitTx ? await kvGetTextStrict(kv, "lpmatch:etx:" + f.exitTx, "撤押防重键") : { ok: true, data: "" };
      if (!used.ok) return J({ ok: false, error: used.error }, 503);
      if (!f.exitTx || used.data) return J({ ok: true, state: "none" });
      try {
        const tk = await xlockTake(env, kv, op.planId, 1);
        if (!tk.ok && tk.planId !== op.planId) return J({ ok: false, code: "VAULT_OP_EXECUTING", error: "⚠️ 另一份退出正在做，请先把它点完，再回来接着做这一期" }, 409);
      } catch (e) { return J({ ok: false, error: XLOCK_ERR }, 503); }
      const now = Date.now(), back = { ...plan, status: "executing", exitTx: f.exitTx, updatedAt: now };
      try {
        await Promise.all([kvPutAgain(kv, K_EXIT_PLAN + op.planId, JSON.stringify(back)), kvPutAgain(kv, K_EXIT_PLAN + batchId, JSON.stringify(back)), kvPutAgain(kv, K_EXIT_ACTIVE_OP + batchId, JSON.stringify({ ...op, exitTx: f.exitTx, updatedAt: now, by: auth.by }))]);
      } catch (e) { return J({ ok: false, error: "没写进去，没有动任何东西，请过几秒再点一次" }, 503); }
    }
    let state = f.exitTx && f.removeTx ? "settle" : pending > latest ? "wait" : f.exitTx ? "remove" : "free";
    // 刚点完确认，节点可能还没看到：不到一分钟先当它在路上，别急着解锁
    if (state === "free" && Date.now() - Math.max(Number(op.updatedAt) || 0, Number(plan.updatedAt) || 0) < 60e3) state = "wait";
    return J({ ok: true, state, planId: op.planId, exitLp: want.toString(), exitTx: f.exitTx, removeTx: f.removeTx });
  }

  // 4.7a-cancel 作废尚未上链的拆池准备计划（Astra B10）
  if (act === "cancel_exit_plan") {
    const batchId = String(b.batchId || "").trim();
    if (!batchId) return J({ ok: false, error: "缺少期次编号" }, 400);
    const activeOpRes = await kvGetJsonStrict(kv, K_EXIT_ACTIVE_OP + batchId, "在途拆池操作锁");
    if (!activeOpRes.ok) return J({ ok: false, error: activeOpRes.error }, 503);
    const curOp = activeOpRes.data;
    if (!curOp) return J({ ok: true, cancelled: true, batchId });
    if (b.planId && curOp.planId && String(b.planId) !== String(curOp.planId)) return J({ ok: false, code: "EXIT_PLAN_MISMATCH", error: "⚠️ 现在这份退出计划是另一个窗口开的，这边没有动它" }, 409);
    if (curOp.status !== "prepared" || curOp.removeTx || curOp.exitTx) {
      return J({ ok: false, code: "CANNOT_CANCEL_ACTIVE_EXIT", error: "🚨 该期拆池已进入上链/提交阶段，严禁作废，请使用原 removeTx 续跑核销！" }, 409);
    }
    // 已经放行去弹钱包的不能作废（要走「查链解锁」）
    try {
      if (!await xlockRun(env, "UPDATE lpm_xlock SET p = '' WHERE k = 'exit' AND p = ? AND s = 0", [String(curOp.planId || "")])) {
        const held = await env.CNH_DB.prepare("SELECT p FROM lpm_xlock WHERE k = 'exit'").first();
        if (held && curOp.planId && held.p === curOp.planId) return J({ ok: false, code: "CANNOT_CANCEL_ACTIVE_EXIT", error: "⚠️ 这份退出已经到钱包确认那一步了，不能直接作废" }, 409);
      }
    } catch (e) { return J({ ok: false, error: XLOCK_ERR }, 503); }
    const cancOps = [kv.delete(K_EXIT_ACTIVE_OP + batchId)];
    if (curOp.planId) {
      cancOps.push(kvPutAgain(kv, K_EXIT_PLAN + curOp.planId, JSON.stringify({ planId: curOp.planId, batchId, status: "cancelled", cancelledAt: Date.now(), cancelledBy: auth.by })).catch(() => {}));
    }
    cancOps.push(kvPutAgain(kv, K_EXIT_PLAN + batchId, JSON.stringify({ planId: curOp.planId || "", batchId, status: "cancelled", cancelledAt: Date.now(), cancelledBy: auth.by })).catch(() => {}));
    await Promise.all(cancOps);
    return J({ ok: true, cancelled: true, batchId, planId: curOp.planId || "" });
  }

  // 4.7 满 30 天统一日部分/全部撤出（冻结退出计划 + exitTx/removeTx 双向消费防重 + 链上撤押/销毁 LP 精确量核验 + 双币与留池 LP 双守恒 + 分阶段防覆盖续跑）
  if (act === "process_batch_exit") {
    const rsLkPe = await checkResyncLockBusy(kv);
    if (!rsLkPe.ok) return J({ ok: false, error: rsLkPe.error }, 503);
    if (rsLkPe.busy) return J({ ok: false, code: "RESYNC_IN_PROGRESS", error: rsLkPe.error }, 409);
    const batchId = String(b.batchId || "").trim();
    const removeTx = low(b.removeTx || b.tx || "");
    const exitTx = low(b.exitTx || "");
    const reqPlanId = String(b.planId || "").trim();
    if (!batchId || !isTx(removeTx)) return J({ ok: false, error: "缺少期次编号或拆池交易号" }, 400);

    const [rtxRes, etxRes, exitOpRes, activeOpRes, btResEx, enResEx] = await Promise.all([
      kvGetTextStrict(kv, "lpmatch:rtx:" + removeTx, "拆池防重键"),
      isTx(exitTx) ? kvGetTextStrict(kv, "lpmatch:etx:" + exitTx, "撤押防重键") : Promise.resolve({ ok: true, missing: true, data: null }),
      kvGetJsonStrict(kv, K_EXIT_OP + removeTx, "拆池操作记录"),
      kvGetJsonStrict(kv, K_EXIT_ACTIVE_OP + batchId, "在途拆池操作锁"),
      kvGetArrayStrict(kv, K_BATCHES, "期次表"),
      kvGetArrayStrict(kv, K_ENTRIES, "份额表")
    ]);
    if (!rtxRes.ok || !etxRes.ok || !exitOpRes.ok || !activeOpRes.ok || !btResEx.ok || !enResEx.ok) {
      return J({ ok: false, error: rtxRes.error || etxRes.error || exitOpRes.error || activeOpRes.error || btResEx.error || enResEx.error }, 503);
    }
    const batches = btResEx.data;
    const entries = enResEx.data;
    const bt = batches.find((x) => x && x.id === batchId);
    if (!bt) return J({ ok: false, error: "找不到该期次" }, 404);

    // Astra R7 W4：先查 exitOpRes 再判 rtxRes，确保阶段 4 部分封口失败（rtx 已写但 etx/K_EXIT_ACTIVE_OP 清理失败）仍可幂等自愈！
    let exitOp = (!exitOpRes.missing && exitOpRes.data && typeof exitOpRes.data === "object") ? exitOpRes.data : null;
    if (exitOp) {
      if (exitOp.batchId !== batchId) {
        return J({ ok: false, error: "该拆池交易已绑定至另一期次（" + exitOp.batchId + "），严禁跨期复用！" }, 409);
      }
      const planNow = reqPlanId || (activeOpRes.data && activeOpRes.data.status !== "committed" && activeOpRes.data.planId) || "";
      if (planNow && exitOp.planId && planNow !== exitOp.planId) {
        return J({ ok: false, code: "EXIT_PLAN_MISMATCH", error: "🚨 这笔拆池交易是上一轮退出的，已经核销过，不能拿来核销这一轮。请核对交易号！" }, 409);
      }
      if (exitOp.status === "committed") {
        // Astra R8 B5 + R9 W3：历史已 committed 退出操作重试时，先确认防重键 rtx/etx 补齐成功，再仅在 (planId, removeTx) 严格非空匹配时释放自己的锁！
        const resumeFails = [];
        await Promise.all([
          kv.put("lpmatch:rtx:" + removeTx, bt.id).catch((e) => { resumeFails.push("rtx:" + ((e && e.message) || e)); }),
          isTx(exitOp.exitTx) ? kv.put("lpmatch:etx:" + low(exitOp.exitTx), bt.id).catch((e) => { resumeFails.push("etx:" + ((e && e.message) || e)); }) : Promise.resolve()
        ]);
        if (resumeFails.length) {
          return J({ ok: false, partialSync: true, error: "⚠️ 历史退出防重键补齐超时（" + resumeFails.join("; ") + "），请重试！" }, 503);
        }
        const canDelOwnLock = Boolean(
          activeOpRes.data &&
          exitOp.planId &&
          activeOpRes.data.planId === exitOp.planId &&
          isTx(activeOpRes.data.removeTx) &&
          low(activeOpRes.data.removeTx) === removeTx
        );
        if (canDelOwnLock || (activeOpRes.data && exitOp.planId && activeOpRes.data.planId === exitOp.planId)) await kv.delete(K_EXIT_ACTIVE_OP + batchId).catch(() => {});
        await xlockFree(env, exitOp.planId);
        const healR = await healExits(kv, batches, entries);
        if (!healR.ok) return J({ ok: false, partialSync: true, error: healR.error }, 503);
        return J({ ok: true, resumed: true, batch: bt, ailOut: exitOp.ailOutNum, tokBOut: exitOp.bOutNum, payoutsCreated: (exitOp.createdPayouts || []).length });
      }
    } else {
      if (!rtxRes.missing && rtxRes.data) {
        return J({ ok: false, error: "这笔拆池交易已核销过，不能重复生成退币单" }, 400);
      }
      if (!etxRes.missing && etxRes.data) {
        return J({ ok: false, code: "EXIT_TX_REPLAY", error: "🚨 这笔 Gauge 撤押交易号（exitTx）已核销过，严禁重复复用！" }, 400);
      }
      if (activeOpRes.data && activeOpRes.data.status !== "committed") {
        const aopSt = activeOpRes.data.status;
        if (aopSt !== "prepared" && aopSt !== "executing" && low(activeOpRes.data.removeTx) !== removeTx) {
          return J({ ok: false, code: "EXIT_OP_IN_PROGRESS", removeTx: activeOpRes.data.removeTx, error: "🚨 该期已有未完成的拆池操作（" + String(activeOpRes.data.removeTx || "").slice(0, 14) + "…），禁止并发启动新拆池！" }, 409);
        }
        if ((aopSt === "prepared" || aopSt === "executing") && reqPlanId && activeOpRes.data.planId && activeOpRes.data.planId !== reqPlanId) {
          return J({ ok: false, code: "EXIT_PLAN_MISMATCH", error: "🚨 本期当前生效的冻结退出计划为 " + activeOpRes.data.planId + "，与本次提交不一致！" }, 409);
        }
        if (aopSt === "executing" && isTx(activeOpRes.data.removeTx) && low(activeOpRes.data.removeTx) !== removeTx) {
          // 先记下的那笔没成（回滚了，或者被钱包「加速」换掉、一直没上链）才让换一笔；新的这笔照样要过下面全部核对
          let oldRm;
          try { oldRm = await rpc("eth_getTransactionReceipt", [low(activeOpRes.data.removeTx)]); } catch (e) { return J({ ok: false, error: "读链核验先前的拆池交易失败，请 3 秒后重试" }, 502); }
          if (oldRm && oldRm.status !== "0x0") return J({ ok: false, code: "EXIT_OP_IN_PROGRESS", removeTx: activeOpRes.data.removeTx, error: "🚨 本期执行中拆池计划已绑定 removeTx " + String(activeOpRes.data.removeTx).slice(0, 14) + "…，禁止混用另一笔交易！" }, 409);
        }
      }
      if (!isTx(exitTx)) {
        return J({ ok: false, code: "MISSING_EXIT_TX", error: "拆池核销必须同时提供 Gauge 撤押交易号（exitTx）与拆池交易号（removeTx）！" }, 400);
      }
      if (bt.status !== "active") return J({ ok: false, error: "该期次不在活跃状态" }, 400);
      // Astra R8 B8：提交退出核销时再次严格验证锁定期已满！
      if (!(Number(bt.unlockAt) > 0) || Date.now() < Number(bt.unlockAt)) {
        return J({ ok: false, code: "LOCK_NOT_EXPIRED", unlockAt: bt.unlockAt || 0, error: "🚨 本期尚未满最短锁定期，严禁核销拆池退出！" }, 409);
      }

      const planResEx = await kvGetJsonStrict(kv, K_EXIT_PLAN + (reqPlanId || batchId), "冻结退出计划");
      if (!planResEx.ok) return J({ ok: false, error: planResEx.error }, 503);
      const frozenPlan = planResEx.data;
      if (!frozenPlan || frozenPlan.batchId !== batchId || (frozenPlan.status !== "prepared" && frozenPlan.status !== "executing") || !Array.isArray(frozenPlan.activeEntrySnapshots)) {
        return J({ ok: false, code: "MISSING_EXIT_PLAN", error: "🚨 缺少有效的冻结退出计划（planId），请先执行 prepare_exit_plan 冻结撤出计划后再执行链上拆池！" }, 400);
      }
      if (frozenPlan.status !== "executing" && frozenPlan.expiresAt && Date.now() > Number(frozenPlan.expiresAt)) {
        return J({ ok: false, code: "EXIT_PLAN_EXPIRED", error: "🚨 该冻结退出计划已超过 30 分钟有效期，请核实后作废重建！" }, 409);
      }
      if (String(bt.activeLp || "0") !== String(frozenPlan.baseActiveLp || "0")) {
        return J({ ok: false, code: "EXIT_STATE_DRIFT", error: "🚨 期次 activeLp 已相对冻结计划发生变化，禁止自动核销，请人工对账！" }, 409);
      }
      const entryByIdNow = new Map(entries.filter((e) => e && e.id).map((e) => [e.id, e]));
      for (const snap of frozenPlan.activeEntrySnapshots) {
        const cur = entryByIdNow.get(snap.id);
        if (!cur || String(cur.lpShares || "0") !== String(snap.lpShares || "0")) {
          return J({ ok: false, code: "EXIT_STATE_DRIFT", error: "🚨 份额 " + snap.id + " 的 LP 权重已相对冻结计划变化，禁止自动核销！" }, 409);
        }
        // 「已申请」还是「在池里」不算数：冻结那一刻的名单已经在链上退掉了，迟到的取消不能把整期卡住
        if (cur.status !== "active" && cur.status !== "exit_requested") {
          return J({ ok: false, code: "EXIT_STATE_DRIFT", error: "🚨 原计划份额 " + snap.id + " 状态已变更为 " + cur.status + "，禁止按旧计划核销！" }, 409);
        }
      }

      const pool = LPMATCH.pools[bt.poolId];
      const tokB = LPMATCH.tokens[pool.tokB];
      let rc, remTxObj, exitRc, exitTxObj;
      try {
        [rc, remTxObj, exitRc, exitTxObj] = await Promise.all([
          rpc("eth_getTransactionReceipt", [removeTx]),
          rpc("eth_getTransactionByHash", [removeTx]),
          rpc("eth_getTransactionReceipt", [exitTx]),
          rpc("eth_getTransactionByHash", [exitTx])
        ]);
      } catch (e) {
        return J({ ok: false, error: "读链核验撤押/拆池交易失败，请 3 秒后重试" }, 502);
      }
      if (!exitRc || exitRc.status !== "0x1") return J({ ok: false, error: "链上未确认 Gauge 撤押交易（exitTx）成功" }, 400);
      if (!rc || rc.status !== "0x1") return J({ ok: false, error: "链上未确认该笔拆池交易（removeTx）成功" }, 400);
      if (!remTxObj || !exitTxObj) return J({ ok: false, error: "读链缺少完整撤押或拆池交易对象，请 3 秒后重试" }, 502);
      if (low(remTxObj.from) !== low(cfg.vault) || low(exitTxObj.from) !== low(cfg.vault)) {
        return J({ ok: false, code: "TX_NOT_FROM_VAULT", error: "🚨 撤押或拆池交易发送方不是官方专户，拒绝核销！" }, 409);
      }

      // Astra B5 链上精确撤押 + 精确销毁 LP 核验（严禁截断或错配拆池交易！）
      // 官方退出只还 95% 的 LP，5% 留在官方金库：离开质押合约的总数要正好等于计划数，回到专户的是 withdrawnLp，拆池拆的也要正好是 withdrawnLp
      const expectedExitLp = toBi(frozenPlan.exitLp);
      const ZERO_ADDR = "0x0000000000000000000000000000000000000000";
      const routerL = low(LPMATCH.contracts.router), pairL = low(pool.pair), ailL = low(LPMATCH.tokens.ailgns.addr), tokBL = low(tokB.addr);
      const exC = callArgs(exitTxObj), rmC = callArgs(remTxObj);
      if (low(exitTxObj.to) !== low(LPMATCH.contracts.gaugeMgr) || exC.sel !== SEL.exit || exC.addr(0) !== pairL || exC.num(1) !== expectedExitLp) {
        return J({ ok: false, code: "EXIT_TX_WRONG_CALL", error: "🚨 这笔撤押交易不是按这份冻结计划发的（合约、池子或数量不一样），没有核销，请核对交易号！" }, 409);
      }
      const withdrawnLp = sumTransfer(exitRc, pool.pair, LPMATCH.contracts.gaugeMgr, cfg.vault);
      const leftGaugeLp = sumTransfer(exitRc, pool.pair, LPMATCH.contracts.gaugeMgr, null);
      if (leftGaugeLp !== expectedExitLp || withdrawnLp <= 0n) {
        return J({ ok: false, code: "EXIT_LP_MISMATCH", error: "🚨 链上撤押核验拦截：官方实际撤出 LP（" + leftGaugeLp.toString() + "）与冻结计划撤出量（" + expectedExitLp.toString() + "）不一致，禁止自动核销！" }, 409);
      }
      const rmPair = [rmC.addr(0), rmC.addr(1)];
      if (low(remTxObj.to) !== routerL || rmC.sel !== SEL.remLp || !rmPair.includes(ailL) || !rmPair.includes(tokBL) || rmC.num(2) !== withdrawnLp) {
        return J({ ok: false, code: "REMOVE_TX_WRONG_CALL", error: "🚨 这笔拆池交易拆的不是这次退回来的 LP（合约、币种或数量不一样），没有核销，请核对交易号！" }, 409);
      }
      const sentLp = sumTransfer(rc, pool.pair, cfg.vault, null);
      const burnedLp = sumTransfer(rc, pool.pair, pool.pair, ZERO_ADDR);
      // 池子里可能躺着别人误转进去的零头，拆的时候会一起销毁，多出来的币也归这次退出的人；少了才不对
      if (sentLp !== withdrawnLp || burnedLp < withdrawnLp) {
        return J({ ok: false, code: "EXIT_BURN_MISMATCH", error: "🚨 链上拆池核验拦截：专户转出 LP（" + sentLp.toString() + "）、销毁 LP（" + burnedLp.toString() + "）与官方退回来的（" + withdrawnLp.toString() + "）不一致，禁止自动核销！" }, 409);
      }

      // 退出那一刻正好有没领的收益：官方已顺带领进涡轮，先把这笔登记成领息，再往下核销（登记是幂等的，失败就停下重试）
      const claimedInExit = (exitRc.logs || []).some((l) => low(l.address) === low(LPMATCH.contracts.gaugeMgr) && low((l.topics || [])[0] || "") === low(LPMATCH.topics.gaugeClaimed) && low((l.topics || [])[1] || "") === pad(low(cfg.vault)) && bi(l.data) > 0n);
      if (claimedInExit) {
        const syEx = await syncClaimLedger(kv, cfg, batches, { claimTxs: [exitTx], scanBlockscout: false });
        if (!syEx.ok) return J({ ok: false, code: "CLAIM_IN_EXIT_FAIL", error: "⚠️ 退出时顺带领到的收益还没登记上（" + syEx.error + "），拆池已成功、没有丢币，请过几秒再点一次核销。" }, 503);
      }

      // 退出时间按链上那一刻算，不按核销那一刻：晚几个小时核销，也不会让已经退出来的人继续分红
      let exitMs = 0;
      try { const exBlk = await rpc("eth_getBlockByNumber", [exitRc.blockNumber, false]); exitMs = parseInt(exBlk.timestamp, 16) * 1000; } catch (e) { exitMs = 0; }
      if (!(exitMs > 0)) return J({ ok: false, error: "读退出那笔的上链时间失败，请 3 秒后再点一次核销" }, 502);

      // 官方路由先收下两种币再转给专户，所以池子直接给的、路由转来的都算
      const gotCoin = (t) => sumTransfer(rc, t, pool.pair, cfg.vault) + sumTransfer(rc, t, LPMATCH.contracts.router, cfg.vault);
      const ailOutWei = gotCoin(LPMATCH.tokens.ailgns.addr);
      const bOutWei = gotCoin(tokB.addr);
      if (ailOutWei <= 0n || bOutWei <= 0n) {
        return J({ ok: false, error: "回执未查到官方拆池返回专户的 AiLGNS 和 " + tokB.sym + " 记录" }, 400);
      }

      const ailOutNum = toDec(ailOutWei, 18);
      const bOutNum = toDec(bOutWei, tokB.dec);
      const exitSet = new Set(frozenPlan.exitEntryIds || []);
      let ailTotalLpF = toBi(frozenPlan.ailTotalLp), bTotalLpF = toBi(frozenPlan.bTotalLp), ailExitLpF = toBi(frozenPlan.ailExitLp), bExitLpF = toBi(frozenPlan.bExitLp);
      if (ailTotalLpF <= 0n || bTotalLpF <= 0n) {
        ailTotalLpF = 0n; bTotalLpF = 0n; ailExitLpF = 0n; bExitLpF = 0n;
        for (const s of frozenPlan.activeEntrySnapshots) {
          const w = toBi(s.lpShares);
          if (s.side === "ail") { ailTotalLpF += w; if (exitSet.has(s.id)) ailExitLpF += w; }
          else { bTotalLpF += w; if (exitSet.has(s.id)) bExitLpF += w; }
        }
      }
      const planMath = {
        exitLp: expectedExitLp,
        remainingLp: toBi(frozenPlan.remainingLp),
        fullExit: Boolean(frozenPlan.fullExit),
        ailTotalLp: ailTotalLpF,
        bTotalLp: bTotalLpF,
        ailExitLp: ailExitLpF,
        bExitLp: bExitLpF
      };
      const dist = distributeBatchExit(planMath, frozenPlan.activeEntrySnapshots, exitSet, ailOutNum, bOutNum, tokB.dec, { ailOutWei, bOutWei });

      // 双重精确整数守恒校验（Astra R8 B1）：1) 双币付款总额 === 链上实收；2) 双侧留池总额 === remainingLp；3) 逐份额 origLp === newLp + releasedLp 且零 0-LP active 份额！
      let sumAilPayWei = 0n, sumBPayWei = 0n;
      for (const p of dist.payouts) {
        if (p.side === "ail") sumAilPayWei += toBi(p.amtWei);
        else sumBPayWei += toBi(p.amtWei);
      }
      const snapByIdChk = new Map(frozenPlan.activeEntrySnapshots.map((s) => [s.id, s]));
      let sumStayAilLp = 0n, sumStayBLp = 0n;
      let perEntryOk = dist.updates.length === frozenPlan.activeEntrySnapshots.length;
      for (const u of dist.updates) {
        const snapOrig = snapByIdChk.get(u.entryId);
        if (!snapOrig) { perEntryOk = false; break; }
        const origLp = toBi(snapOrig.lpShares);
        const newLp = toBi(u.newLpShares);
        const relLp = toBi(u.releasedLp !== undefined ? u.releasedLp : (origLp - newLp));
        if (newLp + relLp !== origLp) { perEntryOk = false; break; }
        if (u.status === "active") {
          if (newLp <= 0n) { perEntryOk = false; break; }
          if (snapOrig.side === "ail") sumStayAilLp += newLp;
          else sumStayBLp += newLp;
        } else if (newLp !== 0n) {
          perEntryOk = false; break;
        }
      }
      const expRemLp = planMath.fullExit ? 0n : planMath.remainingLp;
      if (!perEntryOk || sumAilPayWei !== ailOutWei || sumBPayWei !== bOutWei || !lpNear(sumStayAilLp, expRemLp) || !lpNear(sumStayBLp, expRemLp)) {
        return J({ ok: false, code: "EXIT_CONSERVATION_FAIL", error: "🚨 拆池分配精确整数守恒（付款 wei 与逐份额留池/释放 LP）核验未通过，已拦截提交请人工核查！" }, 500);
      }

      const nowMs = Date.now();
      const snapById = new Map(frozenPlan.activeEntrySnapshots.map((s) => [s.id, s]));
      const entryBaseLpShares = {};
      for (const s of frozenPlan.activeEntrySnapshots) entryBaseLpShares[s.id] = String(s.lpShares || "0");
      const createdPayouts = [];
      for (const p of dist.payouts) {
        const w = toBi(p.amtWei);
        if (w <= 0n) continue;
        const isAil = p.side === "ail";
        const srcSnap = snapById.get(p.entryId) || null;
        const pyHash = await sha256Hex("exit:" + removeTx + ":" + p.entryId + ":" + p.kind + ":" + p.side);
        createdPayouts.push({
          id: "PY-EX-" + pyHash.slice(0, 12).toUpperCase(),
          kind: "principal",
          subKind: p.kind, // exit_principal | partial_release
          partialRelease: p.kind === "partial_release",
          origPrincipalWei: String((srcSnap && srcSnap.amtWei) || ""),
          batchId: bt.id,
          entryId: p.entryId,
          rootEntryId: (srcSnap && srcSnap.rootEntryId) || p.entryId,
          ...(srcSnap && srcSnap.reinvestId ? { reinvestId: srcSnap.reinvestId } : {}),
          to: p.user,
          tokenSym: isAil ? "AiLGNS" : tokB.sym,
          tokenAddr: isAil ? LPMATCH.tokens.ailgns.addr : tokB.addr,
          tokenDec: isAil ? 18 : tokB.dec,
          amt: p.amt,
          amtStr: p.amtStr,
          amtWei: w.toString(),
          status: "requested",
          reqAt: nowMs,
          paidAt: 0,
          payTx: "",
          removeTx,
          note: bt.title + (p.kind === "partial_release" ? "（对方撤出顺带释放本金）" : "（到期撤回原单币）")
        });
      }

      exitOp = {
        v: 3,
        status: "committing",
        stage2Done: false,
        stage3Done: false,
        planId: frozenPlan.planId,
        removeTx,
        exitTx,
        batchId: bt.id,
        baseActiveLp: frozenPlan.baseActiveLp,
        exitLp: frozenPlan.exitLp,
        backLp: withdrawnLp.toString(),
        remainingLp: planMath.remainingLp.toString(),
        fullExit: planMath.fullExit,
        entryBaseLpShares,
        updates: dist.updates,
        createdPayouts,
        ailOutWei: ailOutWei.toString(),
        bOutWei: bOutWei.toString(),
        ailOutNum,
        bOutNum,
        at: exitMs
      };
      // 阶段 1（Fable R9 W7）：先锁定在途拆池键（保留 batchId/exitEntryIds/exitTx 元数据）+ 持久化退出操作计划！
      await kvPutAgain(kv, K_EXIT_ACTIVE_OP + batchId, JSON.stringify({
        ...(activeOpRes.data || {}),
        batchId,
        poolId: bt.poolId,
        exitEntryIds: frozenPlan.exitEntryIds || [],
        exitTx,
        removeTx,
        planId: frozenPlan.planId,
        status: "committing",
        at: nowMs
      }));
      await kvPutAgain(kv, K_EXIT_OP + removeTx, JSON.stringify(exitOp));
    }

    // 阶段 2（Astra B6）：仅在 !exitOp.stage2Done 时重读最新表、校对基准 activeLp/lpShares 后按 entryId 安全应用（绝不覆写后续新提交的 exit_requested 或后续期次版本！）
    if (!exitOp.stage2Done) {
      const [freshBtRes, freshEnRes] = await Promise.all([
        kvGetArrayStrict(kv, K_BATCHES, "拆池重读期次表"),
        kvGetArrayStrict(kv, K_ENTRIES, "拆池重读份额表")
      ]);
      if (!freshBtRes.ok || !freshEnRes.ok) {
        return J({ ok: false, partialSync: true, error: "⚠️ 拆池重读期次/份额失败：" + (freshBtRes.error || freshEnRes.error) }, 503);
      }
      const freshBatches = freshBtRes.data;
      const freshEntries = freshEnRes.data;
      const freshBt = freshBatches.find((x) => x && x.id === batchId);
      if (!freshBt) return J({ ok: false, error: "找不到期次 " + batchId }, 404);
      const btAlreadyApplied = freshBt.exitOpId === removeTx;
      if (!btAlreadyApplied && String(freshBt.activeLp || "0") !== String(exitOp.baseActiveLp || "0")) {
        return J({ ok: false, code: "EXIT_STATE_DRIFT", error: "🚨 续跑拦截：期次 activeLp 已被后续操作修改，严禁重放旧拆池计划覆盖！" }, 409);
      }

      const updMap = {};
      for (const u of (exitOp.updates || [])) updMap[u.entryId] = u;
      const baseMap = exitOp.entryBaseLpShares || {};
      for (const e of freshEntries) {
        const u = e && updMap[e.id];
        if (!u) continue;
        if (e.exitOpId === removeTx) continue; // 本笔已应用过，跳过绝不覆盖后续更新
        if (baseMap[e.id] !== undefined && String(e.lpShares || "0") !== String(baseMap[e.id])) {
          return J({ ok: false, code: "EXIT_STATE_DRIFT", error: "🚨 续跑拦截：份额 " + e.id + " 的 LP 权重已被后续操作修改，严禁覆盖！" }, 409);
        }
        applyExitUpdate(e, u, exitOp, removeTx, freshBt);
      }
      freshBt.activeLp = String(exitOp.remainingLp || "0");
      freshBt.exitOpId = removeTx;
      if (exitOp.fullExit || toBi(exitOp.remainingLp) <= 0n) {
        freshBt.status = "closed";
        freshBt.closedAt = freshBt.closedAt || exitOp.at;
      }

      const pendExitSetS2 = new Set((exitOp.createdPayouts || []).filter((p) => p && !p.partialRelease && p.subKind !== "partial_release" && p.entryId).map((p) => String(p.entryId)));
      const stage2Fails = [];
      await Promise.all([
        kv.put(K_BATCHES, JSON.stringify(freshBatches)).catch((e) => { stage2Fails.push("batches:" + ((e && e.message) || e)); }),
        kv.put(K_ENTRIES, JSON.stringify(trimEntries(freshEntries, pendExitSetS2))).catch((e) => { stage2Fails.push("entries:" + ((e && e.message) || e)); })
      ]);
      if (stage2Fails.length) {
        return J({
          ok: false,
          partialSync: true,
          error: "⚠️ 拆池退出计划已保存，但期次/份额更新超时（" + stage2Fails.join("; ") + "）。本金单尚未开放付款，请直接用同一拆池交易哈希重试续跑！"
        }, 503);
      }
      exitOp = { ...exitOp, stage2Done: true, stage2At: Date.now() };
      await kvPutAgain(kv, K_EXIT_OP + removeTx, JSON.stringify(exitOp));
    }

    // 阶段 3（仅在 !exitOp.stage3Done 时执行 · Astra R10 B7）：
    // 任何写入前先严格重验 createdPayouts 与 ailOutWei/bOutWei 双币总额守恒 + 严格重读既有 K_PAYOUTS 与逐笔 K_PAY_REQ 并跑冲突校验，冲突或损坏立即 500 熔断绝不覆盖原凭证或晋升 committed！
    const createdPayouts = Array.isArray(exitOp.createdPayouts) ? exitOp.createdPayouts : [];
    // 一次请求最多 1,000 次存储操作：人多的一期（最多的有 426 份）分几次开完，开到哪记到哪
    const from3 = Number(exitOp.stage3From) || 0, step3 = createdPayouts.slice(from3, from3 + EXIT_OPEN_STEP), to3 = from3 + step3.length;
    if (!exitOp.stage3Done) {
      const poolEx3 = LPMATCH.pools[bt.poolId];
      const tokBEx3 = poolEx3 ? LPMATCH.tokens[poolEx3.tokB] : null;
      const isNonNegIntStr = (v) => v !== undefined && v !== null && /^[0-9]+$/.test(String(v).trim());
      if (!poolEx3 || !tokBEx3 || !isNonNegIntStr(exitOp.ailOutWei) || !isNonNegIntStr(exitOp.bOutWei)) {
        return J({ ok: false, code: "EXIT_CONSERVATION_FAIL", error: "🚨 拆池阶段 3 冻结退出总额（ailOutWei/bOutWei）缺失或损坏，已熔断禁止写入！" }, 500);
      }
      let sumAilCreated = 0n, sumBCreated = 0n;
      const seenCrIds = new Set();
      for (const py of createdPayouts) {
        if (!py || !py.id || !isAddr(py.to) || py.status !== "requested") {
          return J({ ok: false, code: "EXIT_CONSERVATION_FAIL", error: "🚨 拆池阶段 3 存在格式异常的待打款单，已熔断禁止写入！" }, 500);
        }
        const pid3 = String(py.id);
        if (seenCrIds.has(pid3)) {
          return J({ ok: false, code: "DUPLICATE_PAYOUT_CONFLICT", payoutId: pid3, error: "🚨 拆池阶段 3 清单内存在重复打款单号 " + pid3 + "，已熔断！" }, 500);
        }
        seenCrIds.add(pid3);
        const meta3 = trustedTokenMetaForPayout(py);
        const wChk3 = validateStrictPositiveWei(py.amtWei);
        if (!meta3 || !wChk3.ok) {
          return J({ ok: false, code: "EXIT_CONSERVATION_FAIL", payoutId: pid3, error: "🚨 拆池阶段 3 本金单 " + pid3 + " 币种或金额损坏，已熔断！" }, 500);
        }
        if (low(meta3.addr) === low(LPMATCH.tokens.ailgns.addr)) sumAilCreated += wChk3.wei;
        else if (low(meta3.addr) === low(tokBEx3.addr)) sumBCreated += wChk3.wei;
        else {
          return J({ ok: false, code: "EXIT_CONSERVATION_FAIL", payoutId: pid3, error: "🚨 拆池阶段 3 本金单 " + pid3 + " 包含非本池币种，已熔断！" }, 500);
        }
      }
      if (sumAilCreated !== BigInt(String(exitOp.ailOutWei).trim()) || sumBCreated !== BigInt(String(exitOp.bOutWei).trim())) {
        return J({
          ok: false,
          code: "EXIT_CONSERVATION_FAIL",
          error: "🚨 拆池阶段 3 本金单总额守恒校验失败（AiLGNS:" + sumAilCreated + "!==" + exitOp.ailOutWei + ", 对手币:" + sumBCreated + "!==" + exitOp.bOutWei + "），冻结清单可能已损坏，已熔断禁止覆盖原凭证！"
        }, 500);
      }

      const [existingPaysR3, payStatesR3, ...existingReqRs3] = await Promise.all([
        kvGetArrayStrict(kv, K_PAYOUTS, "拆池阶段 3 重读打款表"),
        loadPayStatesStrict(kv, step3.map((py) => py.id)),
        ...step3.map((py) => kvGetJsonStrict(kv, K_PAY_REQ + py.id, "拆池阶段 3 重读独立本金请求键"))
      ]);
      if (!existingPaysR3.ok || !payStatesR3.ok || existingReqRs3.some((r) => !r.ok)) {
        const errRead3 = !existingPaysR3.ok ? existingPaysR3.error : (!payStatesR3.ok ? payStatesR3.error : (existingReqRs3.find((r) => !r.ok) || {}).error);
        return J({ ok: false, partialSync: true, error: "⚠️ 拆池阶段 3 前置冲突读取超时（" + errRead3 + "），请直接用同一 removeTx 重试！" }, 503);
      }
      const existingReqMap3 = new Map();
      const existingReqs3 = [];
      for (let idx3 = 0; idx3 < step3.length; idx3++) {
        const rr3 = existingReqRs3[idx3];
        if (!rr3.missing && rr3.data && typeof rr3.data === "object") {
          existingReqMap3.set(String(step3[idx3].id), rr3.data);
          existingReqs3.push(rr3.data);
        }
      }
      const chkEx1 = mergePayoutListsConflictSafe(existingPaysR3.data, existingReqs3, { allowBasePaidSupersedeExtraRequested: true });
      if (!chkEx1.ok) return J({ ok: false, code: chkEx1.code || "DUPLICATE_PAYOUT_CONFLICT", payoutId: chkEx1.payoutId || "", error: chkEx1.error }, 500);
      const chkEx2 = mergePayoutListsConflictSafe(chkEx1.payouts, step3, { allowBasePaidSupersedeExtraRequested: true });
      if (!chkEx2.ok) return J({ ok: false, code: chkEx2.code || "DUPLICATE_PAYOUT_CONFLICT", payoutId: chkEx2.payoutId || "", error: chkEx2.error }, 500);

      // Astra R12 B3：按权威 K_PAY_STATE 统一构造待写入清单，已 paid 单号同时跳过 K_PAY_REQ 与 K_PAYOUTS requested 新增，彻底杜绝历史裁剪后已付单重新变回 requested 负债！
      const unpaidCreated3 = step3.filter((py) => {
        const ps3 = payStatesR3.map && payStatesR3.map[String(py.id)];
        return !(ps3 && ps3.state === "paid");
      });
      const stage3Fails = [];
      let conflictErr3 = null;
      await Promise.all([
        ...unpaidCreated3.map((py) => {
          const pidS3 = String(py.id);
          if (existingReqMap3.has(pidS3)) return Promise.resolve();
          return kv.put(K_PAY_REQ + pidS3, JSON.stringify(py)).catch((e) => { stage3Fails.push("pay_req:" + pidS3 + ":" + ((e && e.message) || e)); });
        }),
        unpaidCreated3.length
          ? mergePayoutsFreshAndPut(kv, [], unpaidCreated3).catch((e) => {
              if (e && e.code === "DUPLICATE_PAYOUT_CONFLICT") conflictErr3 = e;
              else stage3Fails.push("payouts:" + ((e && e.message) || e));
            })
          : Promise.resolve()
      ]);
      if (conflictErr3) {
        return J({ ok: false, code: "DUPLICATE_PAYOUT_CONFLICT", error: conflictErr3.message || "打款单冲突，已熔断！" }, 500);
      }
      if (stage3Fails.length) {
        return J({
          ok: false,
          partialSync: true,
          error: "⚠️ 期次与份额已完成退出，但部分本金单开放超时（" + stage3Fails.join("; ") + "）。请直接用同一拆池交易哈希重试续跑补齐！"
        }, 503);
      }
      if (to3 < createdPayouts.length) {
        exitOp = { ...exitOp, stage3From: to3 };
        await kvPutAgain(kv, K_EXIT_OP + removeTx, JSON.stringify(exitOp));
        return J({ ok: false, partialSync: true, more: true, done: to3, total: createdPayouts.length, error: "⏳ 人多，分几次开单：已开好 " + to3 + " / " + createdPayouts.length + " 张，请再点一次接着开（不会重复开）" }, 503);
      }
      exitOp = { ...exitOp, stage3Done: true, stage3At: Date.now() };
      await kvPutAgain(kv, K_EXIT_OP + removeTx, JSON.stringify(exitOp));
    }

    // 阶段 4（Astra R8 B5）：先严格确认 rtx + etx + K_EXIT_OP[committed] 持久化成功，再按 (planId, removeTx) 精准释放自己的期次互斥锁！
    const st4FailsEx = [];
    await Promise.all([
      kv.put("lpmatch:rtx:" + removeTx, bt.id).catch((e) => { st4FailsEx.push("rtx:" + ((e && e.message) || e)); }),
      isTx(exitOp.exitTx) ? kv.put("lpmatch:etx:" + low(exitOp.exitTx), bt.id).catch((e) => { st4FailsEx.push("etx:" + ((e && e.message) || e)); }) : Promise.resolve(),
      kvPutAgain(kv, K_EXIT_OP + removeTx, JSON.stringify({ ...exitOp, status: "committed", committedAt: Date.now() })).catch((e) => { st4FailsEx.push("exit_op:" + ((e && e.message) || e)); }),
      exitOp.planId ? kvPutAgain(kv, K_EXIT_PLAN + exitOp.planId, JSON.stringify({ planId: exitOp.planId, batchId, status: "committed", removeTx, exitTx: exitOp.exitTx || "", committedAt: Date.now() })).catch(() => {}) : Promise.resolve(),
      kvPutAgain(kv, K_EXIT_PLAN + batchId, JSON.stringify({ planId: exitOp.planId || "", batchId, status: "committed", removeTx, exitTx: exitOp.exitTx || "", committedAt: Date.now() })).catch(() => {})
    ]);
    if (st4FailsEx.length) {
      return J({
        ok: false,
        partialSync: true,
        error: "⚠️ 拆池本金单已生成，但终态封口部分超时（" + st4FailsEx.join("; ") + "），已保留期次锁请用同一 removeTx 重试完成封口！"
      }, 503);
    }
    const curActOpFinal = await kvGetJsonStrict(kv, K_EXIT_ACTIVE_OP + batchId, "校验退出锁归属");
    if (curActOpFinal.ok && curActOpFinal.data && exitOp.planId && curActOpFinal.data.planId === exitOp.planId && isTx(curActOpFinal.data.removeTx) && low(curActOpFinal.data.removeTx) === removeTx) {
      await kv.delete(K_EXIT_ACTIVE_OP + batchId).catch(() => {});
    }

    // 退完的人那几行申请没用了，清掉（清不掉也不影响）
    await xlockFree(env, exitOp.planId);
    const gone = (exitOp.updates || []).filter((u) => u && u.status === "exited").map((u) => String(u.entryId));
    try { for (let i = 0; i < gone.length; i += 90) { const g = gone.slice(i, i + 90); await env.CNH_DB.prepare("DELETE FROM lpm_xreq WHERE id IN (" + g.map(() => "?").join(",") + ")").bind(...g).run(); } } catch (e) {}

    const finalBtR = await kvGetArrayStrict(kv, K_BATCHES, "期次表终态");
    const finalBt = (finalBtR.ok && finalBtR.data.find((x) => x && x.id === batchId)) || bt;
    return J({ ok: true, batch: finalBt, ailOut: exitOp.ailOutNum, tokBOut: exitOp.bOutNum, payoutsCreated: createdPayouts.length });
  }

  // 4.8 统一打款核销（分红 AiLGNS / 到期退回原单币；严格逐笔独立权威键 K_PAY_STATE + 先占交易额 K_PAY_TX_USE + fail-closed）
  if (act === "mark_paid") {
    const payoutId = String(b.payoutId || "").trim();
    const payTx = low(b.payTx || b.tx || "");
    const keepInVault = !!b.keepInVault;
    const lockTok = String(b.payLockToken || b.lockToken || "").trim();
    const nowMsStart = Date.now();
    if (!payoutId) return J({ ok: false, error: "缺少待打款单号" }, 400);

    const [enRes, pyRes, rfLedRes, payLedRes, blRes, stRes] = await Promise.all([
      kvGetArrayStrict(kv, K_ENTRIES, "份额表"),
      kvGetArrayStrict(kv, K_PAYOUTS, "打款表"),
      loadRfLedgerStrict(kv),
      loadPayLedgerStrict(kv),
      loadBlacklistMapStrict(kv),
      loadPayStatesStrict(kv, [payoutId])
    ]);
    if (!enRes.ok || !pyRes.ok || !rfLedRes.ok || !payLedRes.ok || !blRes.ok || !stRes.ok) {
      return J({ ok: false, error: (enRes.error || pyRes.error || rfLedRes.error || payLedRes.error || blRes.error || stRes.error) }, 503);
    }
    let entries = enRes.data;
    let prMeta;
    try {
      prMeta = await mergePendingPayoutReqs(kv, pyRes.data, { strict: true, withMeta: true });
    } catch (e) {
      return J({ ok: false, error: (e && e.message) || "待打款请求键枚举失败" }, 503);
    }
    let payouts = prMeta.payouts;
    const payStatesMap = stRes.map;
    entries = reconcileEntriesWithRefundLedger(entries, rfLedRes).entries;
    const prc0 = reconcileWithPayLedger(entries, payouts, payLedRes, payStatesMap, rfLedRes);
    entries = prc0.entries;
    payouts = prc0.payouts;

    const py = payouts.find((x) => x && x.id === payoutId);
    if (!py) return J({ ok: false, error: "找不到这笔待打款单" }, 404);
    const curState = payStatesMap[payoutId] || null;
    // Fable/Astra 死锁破解：仅拦截尚未广播上链的新单核销；已处于 broadcasting/broadcasted/paid 的在途链上打款允许完成幂等回执核销，再执行校准！
    const isAlreadyOnchainInFlight = Boolean(curState && (curState.state === "broadcasting" || curState.state === "broadcasted" || curState.state === "paid"));
    if (!isAlreadyOnchainInFlight) {
      const rsLkMp = await checkResyncLockBusy(kv);
      if (!rsLkMp.ok) return J({ ok: false, error: rsLkMp.error }, 503);
      if (rsLkMp.busy) return J({ ok: false, code: "RESYNC_IN_PROGRESS", error: rsLkMp.error }, 409);
      if (py.kind === "reward") {
        const legRsMp = await hasPendingLegacyResyncStrict(kv);
        if (!legRsMp.ok) return J({ ok: false, error: legRsMp.error }, 503);
        if (legRsMp.pending) {
          return J({ ok: false, code: "LEGACY_SETTLEMENT_RESYNC_REQUIRED", error: "🚨 检测到历史跨池分账（" + legRsMp.roundId + "）尚未校准，已拦截核销未广播分红单！请先完成一键冲正分账。" }, 409);
        }
      }
    }
    const doneRec0 = (curState && curState.state === "paid") ? curState : (payLedRes.byPayout && payLedRes.byPayout[payoutId]);

    if (keepInVault) {
      if (low(py.to) !== low(cfg.vault)) return J({ ok: false, error: "仅收款地址为专户本身时可直接留专户核销" }, 400);
      if (py.status === "paid" || doneRec0) {
        const doneTxK = low((doneRec0 && doneRec0.payTx) || py.payTx || "");
        if (doneTxK === "vault-retained") {
          const targetPyHealK = payouts.find((x) => x && x.id === payoutId) || py;
          const healFailsK = [];
          let mergeShortfallsK = [];
          const healOpsK = [];
          if (prc0.fixedEntries > 0) {
            const pendExitHealK = new Set(payouts.filter((p) => p && p.status === "requested" && p.kind === "principal" && !p.partialRelease && p.subKind !== "partial_release" && p.entryId).map((p) => String(p.entryId)));
            healOpsK.push(mergeEntriesFreshAndPut(kv, entries, [], null, { pendingExitEntryIds: pendExitHealK }).then((mr) => { mergeShortfallsK = (mr && mr.shortfalls) || []; }).catch((e) => { healFailsK.push("entries:" + ((e && e.message) || e)); }));
          }
          healOpsK.push(mergePayoutsFreshAndPut(kv, [targetPyHealK], []).catch((e) => { healFailsK.push("payouts:" + ((e && e.message) || e)); }));
          if (doneRec0 && !payLedRes.byPayout[payoutId]) {
            payLedRes.byPayout[payoutId] = doneRec0;
            healOpsK.push(kv.put(K_PAY_LEDGER, JSON.stringify({ byPayout: payLedRes.byPayout, recent: payLedRes.recent })).catch((e) => { healFailsK.push("ledger:" + ((e && e.message) || e)); }));
          }
          await Promise.all(healOpsK);
          const healIssuesK = collectPayoutReconcileIssues([payoutId], [low(py.to)], payStatesMap, payLedRes, (prc0.conflicts || []).concat(mergeShortfallsK));
          if (healFailsK.length) {
            return J({ ok: false, partialSync: true, ledgerCommitted: true, ...healIssuesK, error: "⚠️ 专户自留权威键已落盘，自愈同步超时（" + healFailsK.join("; ") + "），请重试！" }, 503);
          }
          if (!healIssuesK.reconciliationRequired) {
            await Promise.all([
              kv.delete(K_PAY_REQ + payoutId).catch(() => {}),
              kv.delete(K_PAY_NONCE + payoutId).catch(() => {})
            ]);
          }
          return J({ ok: true, alreadySettled: true, ledgerCommitted: true, payout: targetPyHealK, ...healIssuesK });
        }
        return J({ ok: false, error: "该笔已由链上交易核销过（权威防重账本已锁定）" }, 409);
      }
      if (curState && isPayLockBlocking(curState, nowMsStart)) {
        return J({ ok: false, error: "该笔打款单处于锁单保护中，暂不可核销" }, 409);
      }
      const meta = trustedTokenMetaForPayout(py);
      if (!meta) return J({ ok: false, error: "打款单币种配置不在可信白名单内" }, 400);
      const reqWei = payoutReqWei(py, meta);
      if (reqWei <= 0n) return J({ ok: false, error: "待打款金额无效（≤ 0 或超精度）" }, 400);
      const paidAmtStr = formatWeiExact(reqWei, meta.dec);
      const paidAmt = Number(paidAmtStr);
      const plan = py.kind === "reward" ? planRewardEntryCredits(entries, py.to, { wei: reqWei, dec: meta.dec }) : { ok: true, credits: [], shortfallMicro: 0n };
      if (py.kind === "reward" && (!plan.ok || plan.shortfallMicro > 0n)) {
        return J({ ok: false, error: "专户自留分红核销差额异常（份额应付余额不足），已拦截请先对账！" }, 400);
      }
      const nowMs = Date.now();
      const doneRec = {
        v: 2,
        state: "paid",
        payoutId: py.id,
        kind: py.kind,
        ...(py.subKind ? { subKind: py.subKind } : (py.partialRelease ? { subKind: "partial_release" } : (py.kind === "principal" ? { subKind: "exit_principal" } : {}))),
        ...(py.partialRelease || py.subKind === "partial_release" ? { partialRelease: true } : {}),
        ...(py.origPrincipalWei ? { origPrincipalWei: String(py.origPrincipalWei) } : {}),
        entryId: py.entryId || "",
        ...(py.rootEntryId ? { rootEntryId: py.rootEntryId } : {}),
        ...(py.reinvestId ? { reinvestId: py.reinvestId } : {}),
        to: low(py.to),
        tokenAddr: meta.addr,
        tokenSym: meta.sym,
        tokenDec: meta.dec,
        paidWei: reqWei.toString(),
        reqWei: reqWei.toString(),
        paidAmt,
        paidAmtStr,
        payTx: "vault-retained",
        at: nowMs,
        payBlockAtMs: nowMs,
        by: auth.by,
        batchPayout: false,
        entryCredits: plan.credits,
        shortfallMicro: "0"
      };
      // 权威逐笔键先落盘（永久不可变）
      await kv.put(K_PAY_STATE + py.id, JSON.stringify(doneRec));
      payStatesMap[py.id] = doneRec;
      payLedRes.byPayout[py.id] = doneRec;
      if (!Array.isArray(payLedRes.recent)) payLedRes.recent = [];
      payLedRes.recent.unshift(doneRec);
      if (payLedRes.recent.length > 1000) payLedRes.recent = payLedRes.recent.slice(0, 1000);
      const appliedKeep = reconcileWithPayLedger(entries, payouts, payLedRes, payStatesMap, rfLedRes);
      entries = appliedKeep.entries;
      payouts = appliedKeep.payouts;
      const updatedPyKeep = payouts.find((x) => x && x.id === payoutId) || { ...py, status: "paid", payTx: "vault-retained", paidAt: nowMs };
      const pendExitKeep = new Set(payouts.filter((p) => p && p.status === "requested" && p.kind === "principal" && !p.partialRelease && p.subKind !== "partial_release" && p.entryId).map((p) => String(p.entryId)));
      const syncFails = [];
      let keepMergeShortfalls = [];
      await Promise.all([
        kv.put(K_PAY_LEDGER, JSON.stringify({ byPayout: payLedRes.byPayout, recent: payLedRes.recent })).catch((e) => { syncFails.push("ledger:" + ((e && e.message) || e)); }),
        mergeEntriesFreshAndPut(kv, entries, [], null, { pendingExitEntryIds: pendExitKeep }).then((mr) => { keepMergeShortfalls = (mr && mr.shortfalls) || []; }).catch((e) => { syncFails.push("entries:" + ((e && e.message) || e)); }),
        mergePayoutsFreshAndPut(kv, [updatedPyKeep], []).catch((e) => { syncFails.push("payouts:" + ((e && e.message) || e)); })
      ]);
      const keepIssues = collectPayoutReconcileIssues([py.id], [low(py.to)], payStatesMap, payLedRes, (appliedKeep.conflicts || []).concat(keepMergeShortfalls));
      if (keepIssues.reconciliationRequired) {
        try { await alertOwner(env, kv, "lpmatch:shortfall:" + py.id, 1800, "⚠️ 专户自留核销后检测份额对账差额（" + py.id + "），请立即人工对账！", "#/lpmatch/admin", false); } catch (e) {}
      }
      if (syncFails.length) {
        return J({ ok: false, partialSync: true, ledgerCommitted: true, ...keepIssues, error: "⚠️ 权威打款键已落盘，派生视图同步超时（" + syncFails.join("; ") + "），请刷新重试！" }, 503);
      }
      if (!keepIssues.reconciliationRequired) {
        await Promise.all([
          kv.delete(K_PAY_REQ + py.id).catch(() => {}),
          kv.delete(K_PAY_NONCE + py.id).catch(() => {})
        ]);
      }
      return J({ ok: true, ledgerCommitted: true, payout: updatedPyKeep, ...keepIssues });
    }

    // 非专户自留：严格链上交易核销（与 batch_mark_paid 同口径）
    if (!isTx(payTx)) return J({ ok: false, error: "缺少合法链上打款交易号" }, 400);
    if (!isAddr(cfg.vault)) return J({ ok: false, error: "尚未绑定专户地址" }, 400);

    // 判重与冲突检测（含合并后真实对账差异回传与严格重读合并自愈，绝不用旧快照覆盖并发写）
    if (py.status === "paid" || doneRec0) {
      const doneTx = low((doneRec0 && doneRec0.payTx) || py.payTx || "");
      if (doneTx === payTx) {
        const targetPyHeal = payouts.find((x) => x && x.id === payoutId) || py;
        const healFails = [];
        let healMergeShortfalls = [];
        const healOps = [];
        if (prc0.fixedEntries > 0) {
          const pendExitHeal1 = new Set(payouts.filter((p) => p && p.status === "requested" && p.kind === "principal" && !p.partialRelease && p.subKind !== "partial_release" && p.entryId).map((p) => String(p.entryId)));
          healOps.push(mergeEntriesFreshAndPut(kv, entries, [], null, { pendingExitEntryIds: pendExitHeal1 }).then((mr) => { healMergeShortfalls = (mr && mr.shortfalls) || []; }).catch((e) => { healFails.push("entries:" + ((e && e.message) || e)); }));
        }
        healOps.push(mergePayoutsFreshAndPut(kv, [targetPyHeal], []).catch((e) => { healFails.push("payouts:" + ((e && e.message) || e)); }));
        if (doneRec0 && !payLedRes.byPayout[payoutId]) {
          payLedRes.byPayout[payoutId] = doneRec0;
          healOps.push(kv.put(K_PAY_LEDGER, JSON.stringify({ byPayout: payLedRes.byPayout, recent: payLedRes.recent })).catch((e) => { healFails.push("ledger:" + ((e && e.message) || e)); }));
        }
        await Promise.all(healOps);
        const healIssues = collectPayoutReconcileIssues([payoutId], [low(py.to)], payStatesMap, payLedRes, (prc0.conflicts || []).concat(healMergeShortfalls));
        if (healFails.length) {
          return J({ ok: false, partialSync: true, ledgerCommitted: true, payTx, ...healIssues, error: "⚠️ 权威打款键已落盘，自愈同步超时（" + healFails.join("; ") + "），请再点一次核销！" }, 503);
        }
        await prunePayBroadcastIndex(kv, [payoutId]).catch(() => {});
        if (!healIssues.reconciliationRequired) {
          await Promise.all([
            kv.delete(K_PAY_REQ + payoutId).catch(() => {}),
            kv.delete(K_PAY_NONCE + payoutId).catch(() => {})
          ]);
        }
        return J({ ok: true, alreadySettled: true, ledgerCommitted: true, payout: targetPyHeal, payTx, ...healIssues });
      }
      try {
        await alertOwner(env, kv, "lpmatch:payconflict:" + payoutId, 1800, "🚨 疑似重复打款冲突：打款单 " + payoutId + " 已由交易 " + doneTx + " 核销，本次又收到不同交易 " + payTx + "，请立即核对链上账本！", "#/lpmatch/admin", false);
      } catch (e) {}
      return J({ ok: false, code: "PAYOUT_TX_CONFLICT", conflict: { payoutId, existingPayTx: doneTx, submittedPayTx: payTx }, error: "🚨 冲突拦截：该笔打款单已由另一笔交易（" + doneTx.slice(0, 14) + "…）核销，严禁覆盖或重复记账！" }, 409);
    }

    // 锁所有权与准入校验（Fable W5：若无锁且未设 manualReconcile，允许在读链证实 V2 合约 OrderTransferred 逐单匹配后放行核销！）
    const manualReconcile = b.manualReconcile === true;
    let needSpeedupVerifyOldTx = "";
    let hasBlockingLock = false;
    let lockedV2PayAddr = "";
    if (curState && isPayLockBlocking(curState, nowMsStart)) {
      hasBlockingLock = true;
      if (curState.channel === "v2" || isAddr(curState.batchSenderV2)) {
        lockedV2PayAddr = low(curState.contractAddr || curState.batchSenderV2);
      }
      const owned = Boolean(lockTok && curState.lockToken === lockTok);
      const sameBroadcastTx = curState.state === "broadcasted" && isTx(curState.payTx) && low(curState.payTx) === payTx;
      if (curState.state === "broadcasted" && isTx(curState.payTx) && low(curState.payTx) !== payTx) {
        needSpeedupVerifyOldTx = low(curState.payTx);
      } else if (!owned && !sameBroadcastTx) {
        return J({ ok: false, error: "该笔打款单正被其他打款会话锁定（状态：" + curState.state + "），严禁跨会话误核销！" }, 409);
      }
    }

    // 跨账本防重放（对称核验 K_RF_TX_USE + K_RF_BROADCASTS！）+ 交易消费权威键读取（fail-closed）
    const [rftxRes, rfDoneRes, rfTxUseChk, rfBcChk, txUseRes, legacyPtxRes] = await Promise.all([
      kvGetTextStrict(kv, "lpmatch:rftx:" + payTx, "退款交易防重键"),
      kvGetTextStrict(kv, K_RF_DONE_TX + payTx, "退款权威交易键"),
      kvGetJsonStrict(kv, K_RF_TX_USE + payTx, "退款交易消费键"),
      loadPendingRfBroadcasts(kv).catch(() => null),
      kvGetJsonStrict(kv, K_PAY_TX_USE + payTx, "打款交易消费键"),
      kvGetTextStrict(kv, "lpmatch:ptx:" + payTx, "历史打款交易键")
    ]);
    if (!rftxRes.ok || !rfDoneRes.ok || !rfTxUseChk.ok || rfBcChk === null || !txUseRes.ok || !legacyPtxRes.ok) {
      return J({ ok: false, error: (rftxRes.error || rfDoneRes.error || rfTxUseChk.error || (rfBcChk === null ? "在途退款广播索引读取失败" : "") || txUseRes.error || legacyPtxRes.error) }, 503);
    }
    if (isTxUsedInRefundLedger(payTx, rfLedRes, rftxRes.data, rfDoneRes.data, rfTxUseChk.data, rfBcChk)) {
      return J({ ok: false, code: "REFUND_TX_REPLAY", error: "🚨 跨账本防重放拦截：该交易哈希已用于发车前退款（或在途广播），严禁拿退款交易核销分红/本金打款单！" }, 400);
    }

    const meta = trustedTokenMetaForPayout(py);
    if (!meta) return J({ ok: false, error: "打款单币种不在官方可信白名单内" }, 400);
    const toAddr = low(py.to);
    if (!isAddr(toAddr) || toAddr === low(cfg.vault)) return J({ ok: false, error: "收款地址不适用于链上核销" }, 400);
    const reqWei = payoutReqWei(py, meta);
    if (reqWei <= 0n) return J({ ok: false, error: "待打款金额无效（≤ 0 或超精度）" }, 400);

    // 读链回执 + 交易实证 nonce + 区块时间（fail-closed，缺失或异常一律 502）
    let rc = null, blk = null, payTxObj = null;
    try {
      [rc, payTxObj] = await Promise.all([
        rpc("eth_getTransactionReceipt", [payTx]),
        rpc("eth_getTransactionByHash", [payTx])
      ]);
      if (rc && rc.status === "0x1" && rc.blockNumber) {
        blk = await rpc("eth_getBlockByNumber", [rc.blockNumber, false]);
      }
    } catch (e) {
      return J({ ok: false, error: "读链核验打款交易及区块时间失败，请 3 秒后重试（不会重复发币）" }, 502);
    }
    if (!rc || rc.status !== "0x1") return J({ ok: false, error: "链上未确认这笔打款交易成功" }, 400);
    const payBlockAtMs = (blk && blk.timestamp) ? parseInt(blk.timestamp, 16) * 1000 : 0;
    if (!(payBlockAtMs > 0)) {
      return J({ ok: false, error: "读链获取交易区块时间失败，为防历史旧交易误核销已暂停，请 3 秒后重试" }, 502);
    }
    // Fable W9 / Astra W3：回执已存在时必须同时拿到完整交易对象与合法 nonce，严禁静默跳过发送方与 nonce 实证！
    if (!payTxObj || typeof payTxObj !== "object") {
      return J({ ok: false, code: "TX_OBJ_MISSING", error: "读链缺少完整打款交易对象（无法核验发送方与 nonce），请 3 秒后重试！" }, 502);
    }
    if (low(payTxObj.from) !== low(cfg.vault)) {
      return J({ ok: false, code: "TX_NOT_FROM_VAULT", error: "🚨 该笔打款交易发送方不是官方专户，拒绝核销！" }, 409);
    }
    const parsedN = parseInt(payTxObj.nonce, 16);
    if (!Number.isInteger(parsedN) || parsedN < 0) {
      return J({ ok: false, code: "BAD_TX_NONCE", error: "读链交易 nonce 格式异常，请 3 秒后重试！" }, 502);
    }
    const settledTxNonce = parsedN;
    let nonceMismatchAudit = false;
    const expN = curState && (Number.isInteger(curState.pinnedNonce) ? curState.pinnedNonce : curState.plannedNonce);
    if (Number.isInteger(expN) && settledTxNonce !== expN) nonceMismatchAudit = true;

    // Astra B7：已锁定为 V2 通道的打款单严禁以非 V2 交易核销！
    if (lockedV2PayAddr && low(payTxObj.to) !== lockedV2PayAddr) {
      return J({ ok: false, code: "CHANNEL_MISMATCH", error: "🚨 该打款单已锁定 V2 防重合约通道（" + lockedV2PayAddr + "），严禁以非 V2 交易核销！" }, 409);
    }
    const verifyV2PayContract = lockedV2PayAddr || (isAddr(cfg.batchSenderV2) ? low(cfg.batchSenderV2) : "");
    const usedV2PayTx = Boolean(verifyV2PayContract && low(payTxObj.to) === verifyV2PayContract);
    if (usedV2PayTx) {
      const v2Ev1 = verifyV2OrderTransferredLogs(rc, verifyV2PayContract, cfg.vault, meta.addr, [{ id: py.id, orderId: payoutOrderId(py.id), to: toAddr, amtWei: reqWei }]);
      if (!v2Ev1.ok) {
        return J({ ok: false, code: "V2_ORDER_LOG_MISMATCH", error: "🚨 " + v2Ev1.error }, 400);
      }
    }
    // Fable W5：无锁且未显式人工补录时，仅当链上证实为官方 V2 合约且 OrderTransferred 逐单精确匹配方可直接放行，否则返回 NO_ACTIVE_LOCK！
    if (!hasBlockingLock && !manualReconcile && !usedV2PayTx) {
      return J({ ok: false, code: "NO_ACTIVE_LOCK", error: "该笔打款单没有有效的广播锁记录（或锁已过期）。若系历史离线打款人工补录，请勾选「人工历史对账补录」显式确认！" }, 409);
    }
    let replacedTxAudit = "";
    if (needSpeedupVerifyOldTx && !usedV2PayTx) {
      // 仅传递链上已实证的 verifiedTxNonce，绝不把未经确认的 plannedNonce 当作替换依据！
      const verifiedOldN = (curState && Number.isInteger(curState.verifiedTxNonce)) ? curState.verifiedTxNonce : null;
      const rep = await verifyReplacedBroadcastTx(cfg.vault, needSpeedupVerifyOldTx, payTx, rc, verifiedOldN, curState && curState.vaultNonceBefore);
      if (!rep.ok) {
        return J({ ok: false, code: "BROADCAST_TX_MISMATCH", error: "🚨 该笔打款单已绑定广播交易 " + needSpeedupVerifyOldTx.slice(0, 14) + "…，且链上未证实其已被新交易同 nonce 替换（" + rep.reason + "），拒绝改绑！" }, 409);
      }
      replacedTxAudit = rep.replacedTx;
    }

    const txUseRec = (!txUseRes.missing && txUseRes.data && typeof txUseRes.data === "object")
      ? txUseRes.data
      : { payTx, tokenAddr: meta.addr, tokenSym: meta.sym, records: {} };
    const selfMatch = { [payoutId]: { to: toAddr, wei: reqWei } };
    const usage = computePayTxUsedByTo(payTx, txUseRec, legacyPtxRes.data, payLedRes, payStatesMap, payouts, selfMatch);
    if (usage.legacySingleId && usage.legacySingleId !== payoutId) {
      return J({ ok: false, error: "这笔打款交易号已核销过其它打款单（" + usage.legacySingleId + "），严禁重复使用！" }, 400);
    }
    const alreadyUsedWei = usage.usedByTo[toAddr] || 0n;
    const sentWei = sumTransfer(rc, meta.addr, cfg.vault, toAddr);
    const val = validatePayoutSettlement({
      reqWei,
      sentWei,
      alreadyUsedWei,
      reqAtMs: Number(py.reqAt) || 0,
      payBlockAtMs,
      requireTime: true,
      allowOverpay: false
    });
    if (!val.ok) return J({ ok: false, code: val.code, error: val.error }, 400);

    // 广播后若地址已被新拉黑：币已上链，仍记录链上事实并标记 flaggedBlacklist + 紧急告警（绝不漏账）
    const blPost = getRefundBlockInfo(toAddr, blRes.map);
    const flaggedBlacklist = !!blPost;
    const blReason = blPost ? String(blPost.reason || "已列入防盗黑名单") : "";

    const nowMs = Date.now();
    const paidAmtStr = formatWeiExact(reqWei, meta.dec);
    const paidAmt = Number(paidAmtStr);
    const plan = py.kind === "reward" ? planRewardEntryCredits(entries, toAddr, { wei: reqWei, dec: meta.dec }) : { ok: true, credits: [], shortfallMicro: 0n };
    const shortfallMicroStr = (plan.shortfallMicro && plan.shortfallMicro > 0n) ? plan.shortfallMicro.toString() : "0";

    const doneRec = {
      v: 2,
      state: "paid",
      payoutId: py.id,
      kind: py.kind,
      ...(py.subKind ? { subKind: py.subKind } : (py.partialRelease ? { subKind: "partial_release" } : (py.kind === "principal" ? { subKind: "exit_principal" } : {}))),
      ...(py.partialRelease || py.subKind === "partial_release" ? { partialRelease: true } : {}),
      ...(py.origPrincipalWei ? { origPrincipalWei: String(py.origPrincipalWei) } : {}),
      entryId: py.entryId || "",
      ...(py.rootEntryId ? { rootEntryId: py.rootEntryId } : {}),
      ...(py.reinvestId ? { reinvestId: py.reinvestId } : {}),
      to: toAddr,
      tokenAddr: meta.addr,
      tokenSym: meta.sym,
      tokenDec: meta.dec,
      paidWei: reqWei.toString(),
      reqWei: reqWei.toString(),
      paidAmt,
      paidAmtStr,
      payTx,
      at: nowMs,
      payBlockAtMs,
      by: auth.by,
      batchPayout: false,
      entryCredits: plan.credits,
      shortfallMicro: shortfallMicroStr,
      ...(settledTxNonce !== null ? { verifiedTxNonce: settledTxNonce } : {}),
      ...(nonceMismatchAudit ? { nonceMismatch: true, plannedNonce: curState && (curState.pinnedNonce !== undefined && curState.pinnedNonce !== null ? curState.pinnedNonce : curState.plannedNonce) } : {}),
      ...(replacedTxAudit ? { replacedTx: replacedTxAudit } : {}),
      ...(manualReconcile ? { manualReconcile: true, manualReconcileReason: String(b.manualReconcileReason || b.reason || "admin_manual_reconcile").slice(0, 160) } : {}),
      ...(usedV2PayTx ? { v2OrderId: payoutOrderId(py.id), batchSenderV2: low(cfg.batchSenderV2) } : {}),
      ...(flaggedBlacklist ? { flaggedBlacklist: true, blReason } : {})
    };

    // 严格落库顺序（单次写入 K_PAY_TX_USE 避免同键 1写/秒限流）：
    // 1a) 先写权威交易消费占用键（单次写入永久占位，完成态由逐笔 K_PAY_STATE 推导）
    const nextRecords = { ...(txUseRec.records || {}), [py.id]: { to: toAddr, paidWei: reqWei.toString(), status: "committing", at: nowMs } };
    await kv.put(K_PAY_TX_USE + payTx, JSON.stringify({ payTx, tokenAddr: meta.addr, tokenSym: meta.sym, records: nextRecords, updatedAt: nowMs }));

    // 1b) 写逐笔独立永久权威键 K_PAY_STATE（无 TTL、永不被其它打款覆盖）
    await kvPutAgain(kv, K_PAY_STATE + py.id, JSON.stringify(doneRec));

    // 2) 重读合并更新派生视图（绝不用旧快照覆盖并发结息/新入单/新领取）+ 收集重读合并后真实差额
    payStatesMap[py.id] = doneRec;
    payLedRes.byPayout[py.id] = doneRec;
    if (!Array.isArray(payLedRes.recent)) payLedRes.recent = [];
    payLedRes.recent.unshift(doneRec);
    if (payLedRes.recent.length > 1000) payLedRes.recent = payLedRes.recent.slice(0, 1000);

    const applied = reconcileWithPayLedger(entries, payouts, payLedRes, payStatesMap, rfLedRes);
    entries = applied.entries;
    payouts = applied.payouts;
    const updatedPy = payouts.find((x) => x && x.id === payoutId) || { ...py, status: "paid", payTx, paidAt: nowMs };

    const finalUsedByTo = {};
    for (const r of Object.values(nextRecords)) {
      if (!r || !isAddr(r.to)) continue;
      finalUsedByTo[low(r.to)] = (toBi(finalUsedByTo[low(r.to)] || "0") + toBi(r.paidWei)).toString();
    }
    const pendExitPaid1 = new Set(payouts.filter((p) => p && p.status === "requested" && p.kind === "principal" && !p.partialRelease && p.subKind !== "partial_release" && p.entryId).map((p) => String(p.entryId)));
    const syncFails = [];
    let postMergeShortfalls = [];
    await Promise.all([
      kv.put(K_PAY_LEDGER, JSON.stringify({ byPayout: payLedRes.byPayout, recent: payLedRes.recent })).catch((e) => { syncFails.push("ledger:" + ((e && e.message) || e)); }),
      mergeEntriesFreshAndPut(kv, entries, [], null, { pendingExitEntryIds: pendExitPaid1 }).then((mr) => { postMergeShortfalls = (mr && mr.shortfalls) || []; }).catch((e) => { syncFails.push("entries:" + ((e && e.message) || e)); }),
      mergePayoutsFreshAndPut(kv, [updatedPy], []).catch((e) => { syncFails.push("payouts:" + ((e && e.message) || e)); }),
      kv.put("lpmatch:ptx:" + payTx, JSON.stringify({ batch: true, payTx, tokenAddr: meta.addr, tokenSym: meta.sym, payoutIds: Object.keys(nextRecords), usedByTo: finalUsedByTo, updatedAt: nowMs })).catch((e) => { syncFails.push("ptx:" + ((e && e.message) || e)); })
    ]);
    const settleIssues = collectPayoutReconcileIssues([py.id], [toAddr], payStatesMap, payLedRes, (applied.conflicts || []).concat(postMergeShortfalls));
    if (manualReconcile || replacedTxAudit || nonceMismatchAudit) {
      try { await alertOwner(env, kv, "lpmatch:payaudit:" + py.id, 1800, "🧾 打款核销审计记录（" + py.id + "）：" + (nonceMismatchAudit ? ("⚠️ 钱包忽略指定 nonce，实际 nonce #" + settledTxNonce + " ") : "") + (replacedTxAudit ? ("钱包加速替换原交易 " + replacedTxAudit + " -> " + payTx) : ("核销 " + payTx)), "#/lpmatch/admin", !nonceMismatchAudit); } catch (e) {}
    }

    if (flaggedBlacklist) {
      try { await alertOwner(env, kv, "lpmatch:postbl:" + py.id, 1800, "🚨 紧急审计：打款单 " + py.id + " 已在链上打款核销（" + payTx + "），但收款地址 " + toAddr + " 当前处于黑名单（" + blReason + "），已记录链上事实并标记！", "#/lpmatch/admin", false); } catch (e) {}
    }
    if (settleIssues.reconciliationRequired) {
      try { await alertOwner(env, kv, "lpmatch:shortfall:" + py.id, 1800, "⚠️ LP 拼车分红核销份额差额告警：打款单 " + py.id + "（" + toAddr + "）核销时存在未对账差异（" + settleIssues.reconcileConflicts.map((c) => c.code).join(",") + "），请立即人工对账！", "#/lpmatch/admin", false); } catch (e) {}
    }
    if (syncFails.length) {
      // 派生同步失败时严禁删除 K_PAY_REQ / K_PAY_NONCE / 广播恢复索引，留待下次点击一键核销完整自愈！
      return J({
        ok: false,
        partialSync: true,
        ledgerCommitted: true,
        payTx,
        ...settleIssues,
        error: "⚠️ 逐笔权威打款键已落盘（绝不会重复打款），但派生视图部分超时（" + syncFails.join("; ") + "）。请点一键核销完成自愈，切勿重发！"
      }, 503);
    }

    await prunePayBroadcastIndex(kv, [py.id]).catch(() => {});
    // 若重读合并后发现真实份额差额，保留 K_PAY_REQ 便于持续告警对账；无差额则正常清理
    if (!settleIssues.reconciliationRequired) {
      await Promise.all([
        kv.delete(K_PAY_REQ + py.id).catch(() => {}),
        kv.delete(K_PAY_NONCE + py.id).catch(() => {})
      ]);
    } else {
      await kv.delete(K_PAY_NONCE + py.id).catch(() => {});
    }

    try {
      await pushInbox(
        kv, toAddr, "sys",
        (py.kind === "reward" ? "💰 撮合 LP 分红 " : "🔓 撮合 LP 原单币本金 ") + paidAmtStr + " " + meta.sym + " 已链上打款至你的钱包。",
        "#/lpmatch"
      );
    } catch (e) {}

    return J({ ok: true, ledgerCommitted: true, payout: updatedPy, flaggedBlacklist, nonceMismatch: nonceMismatchAudit, shortfallMicro: shortfallMicroStr, ...settleIssues });
  }

  // 4.9 管理员全库链上转账对账补录（全严格读取 + 分页安全，每次最多扫 6 页 / 导入 12 笔）
  if (act === "sync_vault_txs") {
    if (!isAddr(cfg.vault)) return J({ ok: false, error: "尚未绑定专户地址" }, 400);
    const maxImport = Math.max(1, Math.min(18, Number(b.maxImport) || 12));
    const maxPages = Math.max(1, Math.min(10, Number(b.maxPages) || 6));
    const cursor = (b.cursor && typeof b.cursor === "object") ? b.cursor : null;
    const [btSyncR, enSyncR] = await Promise.all([
      kvGetArrayStrict(kv, K_BATCHES, "期次表"),
      kvGetArrayStrict(kv, K_ENTRIES, "份额表")
    ]);
    if (!btSyncR.ok || !enSyncR.ok) {
      return J({ ok: false, error: btSyncR.error || enSyncR.error }, 503);
    }
    const batches = btSyncR.data;
    let entries = enSyncR.data;
    const chain = await readVaultChain(cfg.vault);
    const mg = await mergePendingEntries(kv, batches, entries, chain, cfg);
    if (!mg || !mg.ok) {
      return J({ ok: false, error: (mg && mg.error) || "合并待入账份额暂时繁忙，请 3 秒后重试" }, 503);
    }
    entries = mg.entries;
    let sy;
    try {
      sy = await discoverAndImportTransfers(env, kv, cfg, batches, entries, chain, { fullVault: true, maxImport, maxPages, cursor });
    } catch (e) {
      return J({ ok: false, error: "链上扫描失败：" + (e && e.message ? e.message : "请求超时") }, 502);
    }
    return J({
      ok: true,
      imported: sy.imported,
      recoveredPrepared: sy.recoveredPrepared || 0,
      importedEntries: sy.importedEntries.map((e) => ({ id: e.id, user: e.user, sym: e.tokenSym, amt: e.amtNum, tx: e.depositTx })),
      scannedPages: sy.scannedPages,
      nextCursor: sy.nextCursor,
      done: sy.done,
      partial: !!sy.partial,
      skippedOnErr: sy.skippedOnErr || 0,
      totalEntries: sy.entries.length
    });
  }

  // 4.9b 管理员显式历史期/并发孤单核验补录（七重 fail-closed 校验：永久快照 + 零消费 + V2 链上未执行 + RPC 实收 + 专户零未登记退币 + pend 防并发）
  if (act === "recover_orphan_tx") {
    const rsLkRo = await checkResyncLockBusy(kv);
    if (!rsLkRo.ok) return J({ ok: false, error: rsLkRo.error }, 503);
    if (rsLkRo.busy) return J({ ok: false, code: "RESYNC_IN_PROGRESS", error: rsLkRo.error }, 409);
    if (!isAddr(cfg.vault)) return J({ ok: false, error: "尚未绑定专户地址" }, 400);

    const tx = low(b.tx || "");
    const targetBatchId = String(b.targetBatchId || "").trim();
    const notifyUser = b.notify !== false;
    if (!isTx(tx)) return J({ ok: false, error: "请提供合法的 66 位入场交易哈希 tx" }, 400);

    const [txRecR, btRoR, enRoR, pyRoR, rfLedRo, payLedRo, rtxRo, utxRo, etxRo, stxRo, addtxRo] = await Promise.all([
      kvGetTextStrict(kv, "lpmatch:tx:" + tx, "永久入账键"),
      kvGetArrayStrict(kv, K_BATCHES, "期次表"),
      kvGetArrayStrict(kv, K_ENTRIES, "份额表"),
      kvGetArrayStrict(kv, K_PAYOUTS, "打款表"),
      loadRfLedgerStrict(kv),
      loadPayLedgerStrict(kv),
      kvGetTextStrict(kv, "lpmatch:rtx:" + tx, "拆池防重键"),
      kvGetTextStrict(kv, "lpmatch:utx:" + tx, "解锁防重键"),
      kvGetTextStrict(kv, "lpmatch:etx:" + tx, "撤押防重键"),
      kvGetTextStrict(kv, "lpmatch:stx:" + tx, "质押防重键"),
      kvGetTextStrict(kv, "lpmatch:addtx:" + tx, "加池防重键")
    ]);
    for (const r of [txRecR, btRoR, enRoR, pyRoR, rfLedRo, payLedRo, rtxRo, utxRo, etxRo, stxRo, addtxRo]) {
      if (!r || !r.ok) return J({ ok: false, error: (r && r.error) || "KV 读取失败" }, 503);
    }
    if ((!rtxRo.missing && rtxRo.data) || (!utxRo.missing && utxRo.data) || (!etxRo.missing && etxRo.data) || (!stxRo.missing && stxRo.data) || (!addtxRo.missing && addtxRo.data)) {
      return J({ ok: false, code: "INTERNAL_TX_REPLAY", error: "🚨 该交易为内部协议交易，严禁补录为客户本金！" }, 409);
    }
    if (txRecR.missing || !txRecR.data) {
      return J({ ok: false, code: "TX_RECORD_MISSING", error: "未找到该交易对应的永久入账快照（请先使用全库链上对账补录）" }, 404);
    }
    const prevRec = parsePermanentTxRec(txRecR.data);
    if (!prevRec || !(Number(prevRec.v) >= 3) || (prevRec.state !== "committed" && prevRec.state !== "prepared") || !prevRec.entry || typeof prevRec.entry !== "object" || low(prevRec.entry.depositTx) !== tx) {
      return J({ ok: false, code: "INVALID_TX_RECORD", error: "永久入账记录非可恢复快照状态（状态：" + String((prevRec && prevRec.state) || "unknown") + "）" }, 409);
    }
    const snap = prevRec.entry;
    const prevEid = String(snap.id || prevRec.entryId || "").trim();
    if (!prevEid || !isAddr(low(snap.user)) || excludedSenders(cfg).has(low(snap.user))) {
      return J({ ok: false, code: "INVALID_SNAPSHOT_USER", error: "永久入账快照用户信息异常或属协议地址，已拦截" }, 400);
    }

    const batches = btRoR.data;
    let entries = enRoR.data.slice();
    const payouts = pyRoR.data;
    const obRo = await loadPendingVaultObligationsStrict(kv, payouts, { allowDegradedRebalance: true });
    if (!obRo.ok) return J({ ok: false, error: obRo.error }, obRo.status || 503);
    const fullPayoutsRo = Array.from(new Map([...(payouts || []), ...(obRo.payouts || [])].filter((x) => x && x.id).map((x) => [x.id, x])).values());
    const chainRo = await readVaultChain(cfg.vault).catch(() => null);
    const mgRo = await mergePendingEntries(kv, batches, entries, chainRo, cfg, { rfLedger: rfLedRo, payLedger: payLedRo, payouts: fullPayoutsRo });
    if (!mgRo || !mgRo.ok) return J({ ok: false, error: (mgRo && mgRo.error) || "合并待落盘份额失败，已中止补录防覆写" }, 503);
    entries = mgRo.entries;
    entries = reconcileEntriesWithRefundLedger(entries, rfLedRo).entries;
    entries = reconcileWithPayLedger(entries, fullPayoutsRo, payLedRo, null, rfLedRo).entries;

    const alreadyIn = hasEntryOrSiblingInList(entries, tx, prevEid);
    if (alreadyIn) {
      if (prevRec.state === "prepared" && low(alreadyIn.depositTx) === tx && String(alreadyIn.id || "") === prevEid) {
        try {
          await kv.put("lpmatch:tx:" + tx, formatPermanentTxRec(alreadyIn, "committed"));
        } catch (e) {
          return J({ ok: false, partialSync: true, entry: alreadyIn, error: "⚠️ 份额已在主表但永久键封口超时，请 3 秒后重试完成封口！" }, 503);
        }
      }
      return J({ ok: true, again: true, entry: alreadyIn, notified: false });
    }

    const consRo = await checkPermanentEntryConsumedStrict(kv, tx, prevEid, {
      rfLedger: rfLedRo,
      payLedger: payLedRo,
      payouts: fullPayoutsRo,
      txRec: prevRec,
      checkV2: true,
      cfg
    });
    if (!consRo.ok) return J({ ok: false, error: consRo.error }, 503);
    if (consRo.locked) return J({ ok: false, code: "REFUND_LOCK_ACTIVE", error: "🚨 该份额当前存在有效退款锁，严禁补录！" }, 409);
    if (consRo.blockedByPartialOrActive) {
      return J({ ok: false, code: "PARTIAL_OR_ACTIVE_PAYOUT_EXISTS", reason: consRo.reason, error: "🚨 该份额存在已发放收益或部分本金释放记录（" + consRo.reason + "），禁止按 100% 原始本金重建排队份额，请人工核对净剩余本金！" }, 409);
    }
    if (consRo.consumed) {
      return J({ ok: false, code: "TX_ALREADY_CONSUMED", reason: consRo.reason, error: "🚨 该笔份额已有历史消费记录（" + consRo.reason + "），严禁重复补录！" }, 409);
    }

    const onChainRo = await verifyOrphanEntryOnChainStrict(kv, cfg, snap, entries, fullPayoutsRo, rfLedRo);
    if (!onChainRo.ok) {
      return J({ ok: false, code: onChainRo.code, error: onChainRo.error }, onChainRo.status || 409);
    }

    // 慢速扫链结束后重读最新主表与期次表，再做全同池 K_LAUNCH_OP 核验（fail-closed 防顺延上池与扫链窗口并发覆写！）
    const [freshEnRoR, freshBtRoR] = await Promise.all([
      kvGetArrayStrict(kv, K_ENTRIES, "补录前重读份额表"),
      kvGetArrayStrict(kv, K_BATCHES, "补录前重读期次表")
    ]);
    if (!freshEnRoR.ok || !freshBtRoR.ok) {
      return J({ ok: false, error: freshEnRoR.error || freshBtRoR.error }, 503);
    }
    const freshEntriesRo = freshEnRoR.data.slice();
    const freshBatchesRo = freshBtRoR.data;
    const freshAlreadyRo = hasEntryOrSiblingInList(freshEntriesRo, tx, prevEid);
    if (freshAlreadyRo) {
      if (prevRec.state === "prepared" && low(freshAlreadyRo.depositTx) === tx && String(freshAlreadyRo.id || "") === prevEid) {
        try {
          await kv.put("lpmatch:tx:" + tx, formatPermanentTxRec(freshAlreadyRo, "committed"));
        } catch (e) {
          return J({ ok: false, partialSync: true, entry: freshAlreadyRo, error: "⚠️ 份额已在主表但永久键封口超时，请 3 秒后重试完成封口！" }, 503);
        }
      }
      return J({ ok: true, again: true, entry: freshAlreadyRo, notified: false });
    }

    const nowRo = Date.now();
    const depCheckMs = (onChainRo.depositAt > 0 && Number(snap.depositAt) > 0)
      ? Math.min(onChainRo.depositAt, Number(snap.depositAt))
      : (onChainRo.depositAt || Number(snap.depositAt) || 0);
    const launchChkRo = await verifyNotIncludedInAnySamePoolLaunchStrict(kv, freshBatchesRo, snap, prevEid, tx, depCheckMs, nowRo);
    if (!launchChkRo.ok) {
      return J({ ok: false, code: launchChkRo.code, error: launchChkRo.error }, launchChkRo.status || 409);
    }
    const origBtRo = launchChkRo.origBt;

    let targetBt = null;
    if (targetBatchId) {
      targetBt = freshBatchesRo.find((x) => x && x.id === targetBatchId) || null;
      if (!targetBt) return J({ ok: false, error: "指定的目标期次不存在" }, 404);
      if (targetBt.poolId !== snap.poolId) return J({ ok: false, error: "目标期次池子与原份额池子不一致" }, 400);
      if (targetBt.status !== "open" || isBatchLaunchPlanActive(targetBt, nowRo)) {
        return J({ ok: false, code: "BATCH_NOT_OPEN", error: "目标期次已发车、关闭或冻结发车计划，请选择开放期次" }, 409);
      }
    } else {
      targetBt = (origBtRo && origBtRo.status === "open" && !isBatchLaunchPlanActive(origBtRo, nowRo))
        ? origBtRo
        : (freshBatchesRo.find((x) => x && x.poolId === snap.poolId && x.status === "open" && !isBatchLaunchPlanActive(x, nowRo)) || null);
      if (!targetBt) {
        return J({ ok: false, code: "NO_OPEN_BATCH", error: "当前无同池开放未冻结的拼车期次可承接该笔孤单" }, 409);
      }
    }

    const recEntry = {
      ...snap,
      batchId: targetBt.id,
      poolId: targetBt.poolId,
      status: "queued",
      depositAt: onChainRo.depositAt || snap.depositAt,
      recoveredAt: nowRo,
      ...(snap.batchId !== targetBt.id ? { recoveredFromBatch: snap.batchId } : {})
    };

    // 两阶段安全落盘 + 独立 pend 键防并发覆写
    await kv.put("lpmatch:tx:" + tx, formatPermanentTxRec(recEntry, "prepared"));
    const stgRo = await stagePendingEntries(kv, [recEntry]);
    if (!stgRo.ok) return J({ ok: false, partialSync: true, error: stgRo.error }, 503);

    freshEntriesRo.unshift(recEntry);
    const rebRo = rebalanceQueuedAil(freshBatchesRo, freshEntriesRo, chainRo, cfg, buildRebalanceOpts(obRo.payouts, rfLedRo, obRo.prepStatesMap, 0n, { balanceUnavailable: obRo.balanceUnavailable }));
    const nextEntriesRo = trimEntries(rebRo.entries, obRo.pendingExitEntryIds);
    if (!hasEntryOrSiblingInList(nextEntriesRo, tx, recEntry.id)) {
      return J({ ok: false, code: "RECOVER_TRIM_GUARD", error: "🚨 补录份额落盘前校验异常，已中止封口与通知！" }, 500);
    }
    try {
      await kv.put(K_ENTRIES, JSON.stringify(nextEntriesRo));
    } catch (e) {
      return J({ ok: false, partialSync: true, error: "⚠️ 孤单快照已暂存，份额表写入超时，请 3 秒后重试！" }, 503);
    }
    try {
      await kv.put("lpmatch:tx:" + tx, formatPermanentTxRec(recEntry, "committed"));
    } catch (e) {
      return J({ ok: false, partialSync: true, entry: recEntry, error: "⚠️ 份额已写入主表但永久键封口超时，请 3 秒后重试完成封口！" }, 503);
    }

    let notifiedOk = false;
    if (notifyUser) {
      const msgUser = "🎉 系统对账已为您自动补录 LP 拼车份额：" + recEntry.amtNum + " " + recEntry.tokenSym +
        "（份额 " + recEntry.id + "，交易 " + tx.slice(0, 10) + "…" + tx.slice(-6) + "），现已排入当前期「" + (targetBt.title || targetBt.id) + "」队首。您现在打开「我的份额」即可查看，若不想继续拼车也可直接点「申请退回」（免 Gas 原路退回）。";
      try {
        const pushR = await pushInbox(kv, low(recEntry.user), "sys", msgUser, "#/lpmatch", { id: "lpmatch:rec_orphan:" + tx });
        notifiedOk = Boolean(pushR && !pushR.skipped);
      } catch (e) {
        notifiedOk = false;
      }
    }
    try {
      await alertOwner(env, kv, "lpmatch:rec_orphan:" + tx.slice(0, 14), 1800, "✅ 管理员孤单核验补录完成：客户 " + low(recEntry.user).slice(0, 10) + "… " + recEntry.amtNum + " " + recEntry.tokenSym + "（" + recEntry.id + " → " + targetBt.id + "，操作者 " + auth.by + "）。", "#/lpmatch/admin", true);
    } catch (e) {}
    return J({ ok: true, recovered: true, entry: recEntry, targetBatchId: targetBt.id, notified: notifiedOk });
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
    // Astra B15：黑名单写入一律强制 loadBlacklistMapStrict，KV 读取失败绝不覆盖清零历史黑名单！
    const [blResAdd, enResAdd, pyResAdd] = await Promise.all([
      loadBlacklistMapStrict(kv),
      kvGetArrayStrict(kv, K_ENTRIES, "份额表"),
      kvGetArrayStrict(kv, K_PAYOUTS, "打款表")
    ]);
    if (!blResAdd.ok || !enResAdd.ok || !pyResAdd.ok) {
      return J({ ok: false, error: blResAdd.error || enResAdd.error || pyResAdd.error }, 503);
    }
    const blMap = blResAdd.map;
    const entries = enResAdd.data;
    let payouts = pyResAdd.data;
    try {
      payouts = await mergePendingPayoutReqs(kv, payouts, { strict: true });
    } catch (e) {
      return J({ ok: false, error: (e && e.message) || "待打款独立请求键读取失败" }, 503);
    }
    blMap[addr] = { reason, ticketId, kind, at: Date.now(), by: auth.by };
    await kv.put(K_BLACKLIST, JSON.stringify(blMap));

    // Astra R7 B15 + R8 B14：冻结拉黑时同步撤销所有尚未广播（state==="acquired"）的退款锁 K_RF_STATE 与打款锁 K_PAY_STATE（严禁碰触 broadcasting/broadcasted/refunded/paid！）
    const matched = entries.filter((e) => e && low(e.user) === addr && (e.status === "refund_requested" || e.status === "queued" || e.status === "active"));
    const matchedIds = matched.map((e) => e.id).filter(Boolean);
    const matchedPays = payouts.filter((p) => p && low(p.to) === addr && p.status !== "paid");
    const matchedPayIds = matchedPays.map((p) => p.id).filter(Boolean);
    const [rfStAddR, payStAddR, blLkAddR] = await Promise.all([
      matchedIds.length ? loadRfStatesStrict(kv, matchedIds) : Promise.resolve({ ok: true, map: {} }),
      matchedPayIds.length ? loadPayStatesStrict(kv, matchedPayIds) : Promise.resolve({ ok: true, map: {} }),
      loadBatchLocksStrict(kv, Date.now())
    ]);
    const delLocks = [];
    const revokedAcquiredIds = [];
    const revokedPayLockIds = [];
    for (const e of matched) {
      const st = rfStAddR.ok ? rfStAddR.map[e.id] : null;
      if (st && st.state === "acquired") {
        delLocks.push(kv.delete(K_RF_STATE + e.id).catch(() => {}));
        revokedAcquiredIds.push(e.id);
      }
      if (!st || st.state === "acquired") {
        delLocks.push(kv.delete(K_RF_LOCK_EN + e.id).catch(() => {}));
        if (isTx(e.depositTx)) delLocks.push(kv.delete(K_RF_LOCK_TX + low(e.depositTx)).catch(() => {}));
      }
    }
    for (const pid of matchedPayIds) {
      const pst = payStAddR.ok ? payStAddR.map[pid] : null;
      if (pst && pst.state === "acquired") {
        // Fable R9 W8：仅撤销未广播授权锁 K_PAY_STATE，保留历史 K_PAY_NONCE 钉住防 V1 重发丢失！
        delLocks.push(kv.delete(K_PAY_STATE + pid).catch(() => {}));
        revokedPayLockIds.push(pid);
      }
    }
    if (blLkAddR.ok && revokedAcquiredIds.length) {
      let chBlLk = false;
      for (const rid of revokedAcquiredIds) {
        if (blLkAddR.map[rid]) { delete blLkAddR.map[rid]; chBlLk = true; }
      }
      if (chBlLk) delLocks.push(kv.put(K_RF_BATCH_LOCKS, JSON.stringify(blLkAddR.map)).catch(() => {}));
    }
    if (delLocks.length) await Promise.all(delLocks);

    try {
      await alertOwner(env, kv, "lpmatch:addbl:" + addr, 1800, "🛡️ 已将钱包拉入 LP 拼车防盗黑名单：" + addr + "（" + (kind === "hacker" ? "黑客地址" : "被盗钱包") + " · 涉及 " + matched.length + " 笔份额 · 撤销未广播退款锁 " + revokedAcquiredIds.length + " 笔 · 撤销未广播打款锁 " + revokedPayLockIds.length + " 笔 · " + reason + "），已全局拦截退款与打款！", "#/lpmatch/admin", false);
    } catch (e) {}

    const blInfo = buildAdminBlacklist(blMap, entries, payouts);
    return J({ ok: true, addr, entry: blMap[addr], affectedCount: matched.length, revokedPayLocks: revokedPayLockIds.length, blacklist: blInfo.list, blacklistMap: blInfo.map });
  }

  // 4.11 解除动态防盗黑名单（仅允许解除后台动态加入的地址；代码内置永久黑名单需改代码发布）
  if (act === "remove_blacklist") {
    const addr = low(String(b.addr || "").trim());
    if (!isAddr(addr)) return J({ ok: false, error: "缺少合法的钱包地址" }, 400);
    // Astra B15：移除黑名单同样强制严格读取！
    const [blResRm, enResRm, pyResRm] = await Promise.all([
      loadBlacklistMapStrict(kv),
      kvGetArrayStrict(kv, K_ENTRIES, "份额表"),
      kvGetArrayStrict(kv, K_PAYOUTS, "打款表")
    ]);
    if (!blResRm.ok || !enResRm.ok || !pyResRm.ok) {
      return J({ ok: false, error: blResRm.error || enResRm.error || pyResRm.error }, 503);
    }
    const blMap = blResRm.map;
    const entries = enResRm.data;
    const payouts = pyResRm.data;
    const hasStatic = !!(STOLEN_VICTIMS[addr] || FLAGGED[addr]);
    if (!blMap[addr]) {
      return J({ ok: false, error: hasStatic ? "该地址为代码内置永久防盗黑名单，如需解除请联系技术核实并更新代码发布" : "该地址不在动态黑名单中" }, 400);
    }
    delete blMap[addr];
    await kv.put(K_BLACKLIST, JSON.stringify(blMap));
    try {
      await alertOwner(env, kv, "lpmatch:rmbl:" + addr, 1800, "🔓 已从 LP 拼车动态黑名单移除地址：" + addr + (hasStatic ? "（注：该地址仍受代码内置永久名单保护）" : ""), "#/lpmatch/admin", false);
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
    // Astra B15：登记改派安全新退款地址同样强制 loadBlacklistMapStrict，防 KV 异常清空现有黑名单！
    const [blResSf, enResSf, pyResSf] = await Promise.all([
      loadBlacklistMapStrict(kv),
      kvGetArrayStrict(kv, K_ENTRIES, "份额表"),
      kvGetArrayStrict(kv, K_PAYOUTS, "打款表")
    ]);
    if (!blResSf.ok || !enResSf.ok || !pyResSf.ok) {
      return J({ ok: false, error: blResSf.error || enResSf.error || pyResSf.error }, 503);
    }
    const blMap = blResSf.map;
    const entries = enResSf.data;
    const payouts = pyResSf.data;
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
      await alertOwner(env, kv, "lpmatch:saferf:" + addr, 1800, safeTo
        ? ("✅ 已为被盗钱包 " + addr + " 登记核实安全新退款地址：" + safeTo + (safeTicket ? ("（工单 #" + safeTicket + "）") : "") + "，原地址继续保持防盗冻结。")
        : ("🔒 已清除被盗钱包 " + addr + " 的改派退款地址，恢复全锁定状态。"), "#/lpmatch/admin", false);
    } catch (e) {}
    const blInfo = buildAdminBlacklist(blMap, entries, payouts);
    return J({ ok: true, addr, entry: blMap[addr], blacklist: blInfo.list, blacklistMap: blInfo.map });
  }

  // 4.12b 逐委托分离独立 KV 键管理 EIP-7702 白名单 / 黑名单（K_7702_BAD 与 K_7702_SAFE 彻底隔离：mode=safe 永不写删 K_7702_BAD，数学上彻底消除同委托并发 safe 覆盖 bad；完整 64 位 SHA-256 钉死实现字节码）
  if (act === "set_7702_policy") {
    const delegate = low(String(b.delegate || "").trim());
    const mode = b.mode === "safe" ? "safe" : b.mode === "bad" ? "bad" : b.mode === "clear" ? "clear" : "";
    const note = String(b.note || "").trim().slice(0, 200);
    if (!isAddr(delegate) || delegate === "0x0000000000000000000000000000000000000000") {
      return J({ ok: false, error: "请填入合法的 0x 开头 42 位 EIP-7702 委托合约地址" }, 400);
    }
    if (!mode) return J({ ok: false, error: "缺少合法策略动作（safe / bad / clear）" }, 400);
    if (delegate === low(cfg.vault) || delegate === low(LPMATCH.owner)) {
      return J({ ok: false, error: "不可将官方专户或管理员地址设为 7702 策略目标" }, 400);
    }
    const badKey = K_7702_BAD + delegate;
    const safeKey = K_7702_SAFE + delegate;
    let writtenRec = null;
    let safeCleanupIncomplete = false;
    if (mode === "safe") {
      if (MALICIOUS_7702[delegate]) {
        return J({ ok: false, code: "STATIC_MALICIOUS_7702", error: "🚨 该地址是代码内置永久恶意 EIP-7702 扫币合约，严禁加入白名单！" }, 403);
      }
      const curBadR1 = await kvGetJsonStrict(kv, badKey, "EIP-7702 黑名单键 " + delegate);
      if (!curBadR1.ok) return J({ ok: false, error: curBadR1.error }, 503);
      if (!curBadR1.missing) {
        return J({ ok: false, code: "IN_DYNAMIC_BAD_7702", error: "⚠️ 该委托合约当前位于动态恶意黑名单中，请先移除黑名单并核实代码安全后再加白！" }, 409);
      }
      let implCode = "";
      try { implCode = low(await rpc("eth_getCode", [delegate, "latest"])); } catch (e) {
        return J({ ok: false, error: "读链核验委托合约字节码失败，请 3 秒后重试" }, 502);
      }
      if (!/^0x(?:[0-9a-f]{2})+$/.test(implCode) || implCode.startsWith("0xef0100")) {
        return J({ ok: false, error: "该地址在链上不是有效智能合约实现（无字节码或为 7702 指针），不可加入白名单！" }, 400);
      }
      const codeHash = await sha256Hex(implCode);
      // 写前再次复核独立黑名单键（且永远不触碰 badKey，即使并发写入 bad 也绝对不被 safe 覆盖！）
      const curBadR2 = await kvGetJsonStrict(kv, badKey, "EIP-7702 黑名单键 " + delegate);
      if (!curBadR2.ok) return J({ ok: false, error: curBadR2.error }, 503);
      if (!curBadR2.missing) {
        return J({ ok: false, code: "IN_DYNAMIC_BAD_7702", error: "⚠️ 该委托合约已被并发拉黑，已拒绝加入白名单！" }, 409);
      }
      writtenRec = {
        delegate,
        mode: "safe",
        label: note || "站长核验安全 7702 智能钱包委托",
        codeHash,
        codeLen: (implCode.length - 2) / 2,
        at: Date.now(),
        by: auth.by
      };
      await kv.put(safeKey, JSON.stringify(writtenRec));
    } else if (mode === "bad") {
      writtenRec = {
        delegate,
        mode: "bad",
        reason: note || "站长标记恶意 EIP-7702 自动扫币合约",
        at: Date.now(),
        by: auth.by
      };
      // 先强制写入 badKey（读取优先级 bad > safe，立即生效拦截），再清理残留 safeKey 并显式回报清理异常
      await kv.put(badKey, JSON.stringify(writtenRec));
      try {
        await kv.delete(safeKey);
      } catch (e) {
        safeCleanupIncomplete = true;
      }
    } else {
      // 严格顺序清理：必须先确认 safeKey 删除成功，才允许删除 badKey；若 safeKey 删除失败立即中止并保留 badKey，彻底杜绝旧白名单复活！
      try {
        await kv.delete(safeKey);
      } catch (e) {
        return J({ ok: false, code: "CLEAR_SAFE_FAILED", error: "清除白名单键失败（为防旧白名单复活，已保留黑名单拦截状态），请重试清除操作！" }, 503);
      }
      try {
        await kv.delete(badKey);
      } catch (e) {
        return J({ ok: false, code: "CLEAR_BAD_FAILED", error: "旧白名单键已安全删除，但清除黑名单键失败（仍处于拦截态），请重试清除操作！" }, 503);
      }
    }
    const polAfter = await load7702PolicyListStrict(kv).catch(() => ({ ok: true, safe: {}, bad: {} }));
    const mergedSafe = { ...((polAfter && polAfter.ok && polAfter.safe) || {}) };
    const mergedBad = { ...((polAfter && polAfter.ok && polAfter.bad) || {}) };
    if (mode === "safe" && writtenRec) {
      // 绝不掩盖 polAfter 已观测到的并发黑名单记录：黑名单永远优先于白名单
      if (mergedBad[delegate]) delete mergedSafe[delegate];
      else mergedSafe[delegate] = writtenRec;
    } else if (mode === "bad" && writtenRec) {
      delete mergedSafe[delegate];
      mergedBad[delegate] = writtenRec;
    } else {
      delete mergedSafe[delegate];
      delete mergedBad[delegate];
    }
    try {
      const msg7 = mode === "safe"
        ? ("✅ 已将 EIP-7702 委托合约加入安全白名单（已钉死 64 位字节码哈希）：" + delegate + "（" + writtenRec.label + "），后续同款钱包将自动放行。")
        : mode === "bad"
          ? ("☠️ 已将 EIP-7702 委托合约拉黑：" + delegate + "（" + writtenRec.reason + "）。注：当前边缘节点已立即拦截，全球 KV 边缘缓存约 60 秒完全同步，请等待约 1 分钟后再执行批量发币！" + (safeCleanupIncomplete ? "（旧白名单键清理未完成，请稍后重试一次拉黑以完成清理）" : ""))
          : ("🔓 已从动态 EIP-7702 策略移除：" + delegate);
      await alertOwner(env, kv, "lpmatch:7702pol:" + mode + ":" + delegate, 600, msg7, "#/lpmatch/admin", false);
    } catch (e) {}
    return J({
      ok: true,
      delegate,
      mode,
      safeCleanupIncomplete,
      propagationNote: mode === "bad"
        ? ("当前节点已立即拦截；受 Cloudflare KV 边缘缓存特性限制，请等待约 60 秒待全球边缘同步后再进行批量发放。" + (safeCleanupIncomplete ? "（另：旧白名单键清理重试待补，再次点击拉黑即可幂等清净）" : ""))
        : "",
      stillStaticBad: Boolean(MALICIOUS_7702[delegate]),
      stillStaticSafe: Boolean(SAFE_7702[delegate] && !mergedBad[delegate]),
      policy7702: buildAdmin7702Policy({ safe: mergedSafe, bad: mergedBad })
    });
  }

  // 4.12c 批量发放分红/到期本金前置 EIP-7702 与黑名单极速扫描（只读，逐委托直读零 list 延迟，绝不因单笔未知 7702 拖垮整批正常订单）
  if (act === "batch_precheck_payout") {
    const rawIds = Array.isArray(b.payoutIds) ? b.payoutIds : [];
    const ids = [...new Set(rawIds.map((x) => String(x || "").trim()).filter(Boolean))].slice(0, 60);
    if (!ids.length) return J({ ok: false, error: "缺少打款单列表" }, 400);
    const [pyResP, blResP] = await Promise.all([
      kvGetArrayStrict(kv, K_PAYOUTS, "打款表"),
      loadBlacklistMapStrict(kv)
    ]);
    if (!pyResP.ok || !blResP.ok) {
      return J({ ok: false, error: pyResP.error || blResP.error }, 503);
    }
    let payouts = pyResP.data;
    try {
      payouts = await mergePendingPayoutReqs(kv, payouts, { strict: true });
    } catch (e) {
      return J({ ok: false, error: (e && e.message) || "待打款请求键读取失败" }, 503);
    }
    const pyMap = new Map(payouts.filter((p) => p && p.id).map((p) => [String(p.id), p]));
    const uniqDests = [];
    const destSet = new Set();
    const rows = [];
    for (const id of ids) {
      const py = pyMap.get(id);
      if (!py || py.status !== "requested") {
        rows.push({ id, earlyErr: !py ? "找不到该打款单" : "该打款单已处理", code: "NOT_PENDING" });
        continue;
      }
      const toAddr = low(py.to);
      if (!isAddr(toAddr) || toAddr === low(cfg.vault)) {
        rows.push({ id, to: toAddr, earlyErr: toAddr === low(cfg.vault) ? "专户自留单无需链上转出" : "收款地址无效", code: "SKIP_SELF" });
        continue;
      }
      const bl = getRefundBlockInfo(toAddr, blResP.map);
      if (bl) {
        rows.push({ id, to: toAddr, earlyErr: "🚨 防盗黑名单拦截：" + bl.reason, code: "BLACKLISTED_ADDR" });
        continue;
      }
      rows.push({ id, to: toAddr });
    }
    const results = rows.map((r) => {
      if (r.earlyErr) return { id: r.id, to: r.to || "", ok: false, blocked: true, code: r.code || "", error: r.earlyErr };
      return {
        id: r.id,
        to: r.to,
        ok: true,
        blocked: false,
        code: "OK",
        eip7702: { ok: true, is7702: false, blocked: false, safe7702: false, delegate: "" }
      };
    });
    return J({ ok: true, results });
  }

  // 4.13 绑定已部署的零托管批量发送合约（V1 / V2 均强制在途广播拦截 + 逐字节核对链上运行时字节码，绝不接受第三方未知合约）
  if (act === "set_batch_sender") {
    const addr = low(String(b.addr || "").trim());
    if (!isAddr(addr)) return J({ ok: false, error: "缺少合法的批量发送合约地址" }, 400);
    const [payBcV1, rfBcV1] = await Promise.all([
      loadPendingPayBroadcasts(kv).catch(() => null),
      loadPendingRfBroadcasts(kv).catch(() => null)
    ]);
    if (payBcV1 === null || rfBcV1 === null) {
      return J({ ok: false, error: "读取在途广播索引失败，已拒绝更换批量发送合约" }, 503);
    }
    if (payBcV1.length > 0 || rfBcV1.length > 0) {
      return J({ ok: false, code: "ACTIVE_BROADCASTS_EXIST", error: "🚨 存在 " + (payBcV1.length + rfBcV1.length) + " 笔尚未核销的在途广播交易，严禁此时更换批量发送合约！" }, 409);
    }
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

  // 4.13a 绑定已部署的零托管订单级永久防重合约 V2（防在途广播期换绑 + 首次绑定后禁止静默覆盖不同 V2 实例，迁移须清空旧授权！）
  if (act === "set_batch_sender_v2") {
    const addr = low(String(b.addr || "").trim());
    if (!isAddr(addr)) return J({ ok: false, error: "缺少合法的 V2 防重批量发送合约地址" }, 400);
    const [payBcV2, rfBcV2] = await Promise.all([
      loadPendingPayBroadcasts(kv).catch(() => null),
      loadPendingRfBroadcasts(kv).catch(() => null)
    ]);
    if (payBcV2 === null || rfBcV2 === null) {
      return J({ ok: false, error: "读取在途广播索引失败，已拒绝绑定/更换 V2 合约" }, 503);
    }
    if (payBcV2.length > 0 || rfBcV2.length > 0) {
      return J({ ok: false, code: "ACTIVE_BROADCASTS_EXIST", error: "🚨 存在 " + (payBcV2.length + rfBcV2.length) + " 笔尚未核销的在途广播交易，严禁此时绑定或更换 V2 合约！" }, 409);
    }
    if (isAddr(cfg.batchSenderV2) && low(cfg.batchSenderV2) !== addr) {
      if (b.migrateV2 !== true) {
        return J({ ok: false, code: "V2_ALREADY_BOUND", error: "🚨 已绑定 V2 防重合约 " + cfg.batchSenderV2 + "，严禁直接覆盖为新实例（新实例 executedOrder 为空会导致旧单失防）！确需迁移请显式传入 migrateV2:true 并先清零旧合约授权。" }, 409);
      }
      if (!isAddr(cfg.vault)) return J({ ok: false, error: "尚未绑定专户地址" }, 400);
      for (const tk of Object.values(LPMATCH.tokens)) {
        const alR = await readTokenAllowanceStrict(tk.addr, cfg.vault, cfg.batchSenderV2);
        if (!alR.ok) return J({ ok: false, error: "核验旧 V2 合约残留授权失败：" + alR.error }, 502);
        if (alR.wei > 0n) {
          return J({ ok: false, code: "OLD_V2_ALLOWANCE_NONZERO", error: "🚨 旧 V2 合约对 " + tk.sym + " 仍有非零授权，请先 approve(0) 归零后再迁移！" }, 409);
        }
      }
    }
    let code = "";
    try {
      code = low(await rpc("eth_getCode", [addr, "latest"]));
    } catch (e) {
      return J({ ok: false, error: "读取链上 V2 合约代码失败，请稍后重试" }, 502);
    }
    if (code !== low(BATCH_TRANSFER_V2.deployedBytecode)) {
      return J({ ok: false, error: "🚨 安全拦截：该地址的链上字节码与官方零托管 AilgnsBatchTransferV2 不一致，严禁绑定！" }, 400);
    }
    const prevV2List = Array.isArray(cfg.prevBatchSendersV2) ? cfg.prevBatchSendersV2.slice() : [];
    if (isAddr(cfg.batchSenderV2) && low(cfg.batchSenderV2) !== addr && !prevV2List.includes(low(cfg.batchSenderV2))) {
      prevV2List.push(low(cfg.batchSenderV2));
    }
    const nextCfg = { ...cfg, batchSenderV2: addr, ...(prevV2List.length ? { prevBatchSendersV2: prevV2List } : {}), updatedAt: Date.now() };
    await kv.put(K_CFG, JSON.stringify(nextCfg));
    return J({ ok: true, cfg: nextCfg, batchSenderV2: addr });
  }

  // 4.13b 极速批量链上核验（全严格数组/账本/双向锁读取 + V2 链上防重查询 + 单次批量 RPC + 单次专户全量转出扫描）
  if (act === "batch_precheck_refund") {
    const rawIds = Array.isArray(b.entryIds) ? b.entryIds : [];
    const ids = [...new Set(rawIds.map((x) => String(x || "").trim()).filter(Boolean))].slice(0, 30);
    if (!ids.length) return J({ ok: false, error: "缺少份额列表" }, 400);
    if (!isAddr(cfg.vault)) return J({ ok: false, error: "尚未绑定专户地址" }, 400);

    const nowMsPre = Date.now();
    const [btResPre, enResPre, pyResPre, rfLedPre, payLedPre, blResPre, batchLocksPreR, rfStatesPreR, pendListPre] = await Promise.all([
      kvGetArrayStrict(kv, K_BATCHES, "期次表"),
      kvGetArrayStrict(kv, K_ENTRIES, "份额表"),
      kvGetArrayStrict(kv, K_PAYOUTS, "打款表"),
      loadRfLedgerStrict(kv),
      loadPayLedgerStrict(kv),
      loadBlacklistMapStrict(kv),
      loadBatchLocksStrict(kv, nowMsPre),
      loadRfStatesStrict(kv, ids),
      kv.list({ prefix: K_PEND_PREFIX, limit: 100 }).catch(() => null)
    ]);
    if (!btResPre.ok || !enResPre.ok || !pyResPre.ok || !rfLedPre.ok || !payLedPre.ok || !blResPre.ok || !batchLocksPreR.ok || !rfStatesPreR.ok) {
      return J({ ok: false, error: btResPre.error || enResPre.error || pyResPre.error || rfLedPre.error || payLedPre.error || blResPre.error || batchLocksPreR.error || rfStatesPreR.error }, 503);
    }
    const batches = btResPre.data;
    let entries = enResPre.data;
    const payouts = pyResPre.data;
    const rfLedger = rfLedPre;
    const payLedger = payLedPre;
    const blMap = blResPre.map;
    const batchLocksPre = batchLocksPreR.map;
    const rfStatesPre = rfStatesPreR.map;
    try {
      const mg = await mergePendingEntries(kv, batches, entries, null, cfg, { prefetchedListRes: pendListPre });
      entries = mg.entries;
    } catch (e) {}
    entries = reconcileEntriesWithRefundLedger(entries, rfLedger).entries;
    const prcPre = reconcileWithPayLedger(entries, payouts, payLedger, null, rfLedger);
    entries = prcPre.entries;
    const conflictUsersPre = new Set((prcPre.conflicts || []).map((c) => c && low(c.user)).filter(Boolean));
    const hasGlobalConflictPre = (prcPre.conflicts || []).some((c) => c && !c.user);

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
      if (en.status === "queued" && bt && bt.status !== "open") {
        prep.push({ id, earlyErr: "所属期次已发车，禁止退回" });
        continue;
      }
      if (en.status === "refund_requested" && bt && bt.status !== "open" && toBi(en.lpShares) > 0n) {
        prep.push({ id, earlyErr: "该份额已分配 LP 份额，禁止走发车前退回" });
        continue;
      }
      if (bt && isBatchLaunchPlanActive(bt, nowMsPre)) {
        prep.push({ id, earlyErr: "所属期次已冻结发车计划，核销或作废计划前禁止退回", code: "BATCH_LAUNCH_LOCKED" });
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
    // 若含 0 Gas 复投份额，提前并发核验复投权威时间，确保定向扫描窗口完整覆盖复投凭证真实时间
    const reinvPreById = {};
    const reinvPreItems = activePrep.filter((p) => !isTx(low(p.en.depositTx)));
    if (reinvPreItems.length) {
      const rvListPre = await Promise.all(reinvPreItems.map((p) => verifyReinvestSource(kv, p.en, entries, payouts, rfLedger, payLedger)));
      for (let i = 0; i < reinvPreItems.length; i++) reinvPreById[reinvPreItems[i].id] = rvListPre[i];
    }
    const targetPairsPreMap = new Map();
    for (const p of activePrep) {
      const tokA = low(p.en.tokenAddr);
      let dAt = Number(p.en.depositAt) || 0;
      const rv = reinvPreById[p.id];
      if (rv && rv.ok && Number(rv.depositAtMs) > 0) {
        dAt = dAt > 0 ? Math.min(dAt, Number(rv.depositAtMs)) : Number(rv.depositAtMs);
      }
      if (dAt > 0 && (!minDepositAtMs || dAt < minDepositAtMs)) minDepositAtMs = dAt;
      if (!recordTargetPairMinAt(targetPairsPreMap, p.en.user, tokA, dAt)) {
        return J({ ok: false, code: "BAD_TARGET_PAIR", error: "份额 " + p.id + " 的用户地址或代币地址格式非法，已熔断禁止核验！" }, 400);
      }
      if (p.isRedirected && !recordTargetPairMinAt(targetPairsPreMap, p.refundTo, tokA, dAt)) {
        return J({ ok: false, code: "BAD_TARGET_PAIR", error: "份额 " + p.id + " 的改派收款地址格式非法，已熔断禁止核验！" }, 400);
      }
    }
    const targetPairsPre = [...targetPairsPreMap.values()];

    // 1) 单次极速批量 RPC（入场回执 + V2 防重查询合并 1 RTT + 60s 新鲜度校验）+ 精准定向双层专户转出核验（已全面放行 EIP-7702）
    const needV2Pre = Boolean(isAddr(cfg.batchSenderV2) && activePrep.length);
    const v2PreReq = needV2Pre ? buildV2ExecutedBatchCall(cfg.batchSenderV2, cfg.vault, activePrep.map((p) => refundOrderId(p.id))) : { ok: true, empty: true, oids: [], call: null };
    const rpcCalls = uniqDepTxs.map((tx) => ({ method: "eth_getTransactionReceipt", params: [tx] }))
      .concat(v2PreReq.ok && v2PreReq.call ? [v2PreReq.call] : []);

    const [rpcRes, vaultOutRes, singleLockPreList] = await Promise.all([
      rpcCalls.length ? rpcBatchFast(rpcCalls, { requireFreshHead: true }).catch(() => null) : Promise.resolve([]),
      activePrep.length
        ? scanVaultOutgoingOnce(cfg.vault, minDepositAtMs, { targetPairs: targetPairsPre })
        : Promise.resolve({ ok: true, complete: true, scannedPages: 0, items: [] }),
      Promise.all(activePrep.map((p) => kvGetJsonStrict(kv, K_RF_LOCK_EN + p.id, "单笔锁检查 " + p.id)))
    ]);
    let v2PreChk = { ok: true, map: {}, anyExecuted: false, executedOrderIds: [] };
    if (needV2Pre) {
      if (!v2PreReq.ok) v2PreChk = { ok: false, error: v2PreReq.error };
      else if (!Array.isArray(rpcRes) || rpcRes.length !== rpcCalls.length) v2PreChk = { ok: false, error: "读链查询 V2 合约订单执行状态失败（已熔断）：RPC_BATCH_FAIL" };
      else v2PreChk = decodeV2ExecutedBatchHex(rpcRes[uniqDepTxs.length], v2PreReq.oids);
    }
    const singleLockPreMap = {};
    for (let i = 0; i < activePrep.length; i++) {
      if (!singleLockPreList[i].ok) return J({ ok: false, error: singleLockPreList[i].error }, 503);
      if (!singleLockPreList[i].missing && singleLockPreList[i].data) singleLockPreMap[activePrep[i].id] = singleLockPreList[i].data;
    }

    const depRcMap = {};
    if (Array.isArray(rpcRes)) {
      for (let i = 0; i < uniqDepTxs.length; i++) depRcMap[uniqDepTxs[i]] = rpcRes[i];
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
    const recordedOutWeiByTxTo = buildRecordedOutWeiByTxTo(entries, payouts, rfLedger, payLedger);

    const results = [];
    const nowMs = Date.now();
    const pendingByDepTxPre = {};
    const pendingByReinvKeyPre = {};
    for (const p of prep) {
      if (p.earlyErr) {
        results.push({ id: p.id, ok: false, blocked: true, error: p.earlyErr, code: p.code || "" });
        continue;
      }
      const doneKv = rfLedger.byEntry && rfLedger.byEntry[p.id];
      const lockKv = batchLocksPre[p.id];
      const singleLk = singleLockPreMap[p.id];
      const rfSt = rfStatesPre[p.id];
      const en = p.en;
      const tokenAddr = low(en.tokenAddr);
      const tokenDec = Number(en.tokenDec) || 18;
      const reqWei = toBi(en.amtWei);

      if (hasGlobalConflictPre || conflictUsersPre.has(low(en.user))) {
        results.push({ id: p.id, ok: false, blocked: true, code: "LEDGER_CONFLICT", error: "🚨 该账户分红/复投账本存在未对账差异，已拦截禁止批量退款！" });
        continue;
      }
      if (doneKv || (rfSt && rfSt.state === "refunded")) {
        results.push({ id: p.id, ok: false, blocked: true, error: "永久防重账本显示该份额已退回！" });
        continue;
      }
      if (rfSt && isRfLockBlocking(rfSt, nowMs)) {
        results.push({ id: p.id, ok: false, blocked: true, code: "PAYOUT_LOCKED", error: rfSt.state === "broadcasted" ? "该份额已广播退币，请直接核销！" : "该份额正处于退款锁定/广播保护中，严禁重复发币！" });
        continue;
      }
      if ((lockKv && (nowMs - (Number(lockKv.lockedAt) || 0)) < LPMATCH.refundLockTtlSec * 1000) || (singleLk && (nowMs - (Number(singleLk.lockedAt) || 0)) < LPMATCH.refundLockTtlSec * 1000)) {
        results.push({ id: p.id, ok: false, blocked: true, error: "该份额正被另一窗口锁定退币中，请稍候" });
        continue;
      }
      if (!v2PreChk.ok) {
        results.push({ id: p.id, ok: false, blocked: true, error: v2PreChk.error });
        continue;
      }
      if (v2PreChk.map[refundOrderId(p.id)]) {
        results.push({ id: p.id, ok: false, blocked: true, code: "ALREADY_EXECUTED_ONCHAIN", error: "🚨 链上 V2 防重合约证实该份额已退过币，请粘贴交易哈希核销！" });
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
      if (!vaultOutRes.complete) {
        results.push({ id: p.id, ok: false, blocked: true, code: "VAULT_SCAN_INCOMPLETE", error: "🚨 专户链上转出历史超出单次扫描窗口，为防漏检重复退款已熔断拦截！" });
        continue;
      }

      const eip7702 = { is7702: false, safe7702: false, safeLabel: "", delegate: "", malicious: false, maliciousReason: "" };

      const txL = low(en.depositTx);
      let onChainDepositWei = 0n;
      let activeOrExitedSameTxWei = 0n;
      let kvRefundedSameTxWei = 0n;
      let depAtMs = Number(en.depositAt) || 0;
      let reinvKey = "";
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
        const uSame = sameTxUsageOf(en, entries, rfLedger);
        activeOrExitedSameTxWei = uSame.activeOrExitedSameTxWei;
        kvRefundedSameTxWei = uSame.kvRefundedSameTxWei;
      } else {
        const rv = reinvPreById[p.id] || await verifyReinvestSource(kv, en, entries, payouts, rfLedger, payLedger);
        if (!rv.ok) {
          results.push({ id: p.id, ok: false, blocked: true, code: rv.code || "NO_REINVEST_REC", error: rv.error });
          continue;
        }
        onChainDepositWei = rv.onChainDepositWei;
        activeOrExitedSameTxWei = rv.activeOrExitedSameTxWei;
        kvRefundedSameTxWei = rv.kvRefundedSameTxWei;
        depAtMs = rv.depositAtMs || depAtMs;
        reinvKey = rv.reinvKey;
      }

      const uOuts = vaultOutByTo[low(en.user)] || [];
      const clsU = classifyUserVaultTransfers(uOuts, {
        vault: low(cfg.vault), user: low(en.user), tokenAddr, tokenDec, depositAtMs: depAtMs,
        recordedRefundTxs: recRefundSet, recordedPayoutTxs: recPayoutSet, recordedOutWeiByTxTo
      });
      const unrecList = (clsU.unrecordedOuts || []).slice();
      if (p.isRedirected) {
        const rOuts = vaultOutByTo[p.refundTo] || [];
        const clsR = classifyUserVaultTransfers(rOuts, {
          vault: low(cfg.vault), user: p.refundTo, tokenAddr, tokenDec, depositAtMs: depAtMs,
          recordedRefundTxs: recRefundSet, recordedPayoutTxs: recPayoutSet, recordedOutWeiByTxTo
        });
        for (const o of (clsR.unrecordedOuts || [])) unrecList.push({ ...o, toAddr: p.refundTo });
      }
      if (unrecList.length > 0) {
        results.push({ id: p.id, ok: false, blocked: true, code: "UNRECORDED_ONCHAIN_OUT", error: "链上检测到专户在入场后已向该地址转出过 " + unrecList.length + " 笔未登记（或超额）的 " + en.tokenSym + "，请单笔打开核验弹窗核对！" });
        continue;
      }

      const cap = computeRefundCap({
        onChainDepositWei,
        activeOrExitedSameTxWei,
        kvRefundedSameTxWei,
        unrecordedOutWei: 0n
      });
      const cumSrc = isTx(txL)
        ? ((pendingByDepTxPre[txL] || 0n) + reqWei)
        : ((pendingByReinvKeyPre[reinvKey] || 0n) + reqWei);
      if (reqWei <= 0n || cumSrc > cap.maxRefundableWei) {
        results.push({ id: p.id, ok: false, blocked: true, code: "OVER_CAP", error: "本笔（或同来源累计）退回金额超出权威实收可退上限！" });
        continue;
      }
      if (isTx(txL)) pendingByDepTxPre[txL] = cumSrc;
      else if (reinvKey) pendingByReinvKeyPre[reinvKey] = cumSrc;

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

  // 4.14 批量/单笔退款发币前统一加权威状态机锁 K_RF_STATE + 双向检查单笔/批量锁 + V2 链上防重核验（Astra B1 & B13）
  if (act === "acquire_batch_locks") {
    const rawIds = Array.isArray(b.entryIds) ? b.entryIds : [];
    const ids = [...new Set(rawIds.map((x) => String(x || "").trim()).filter(Boolean))];
    const maxRfChunk = batchCapsOf(cfg).refund;
    if (!ids.length || ids.length > maxRfChunk) {
      return J({ ok: false, error: "单批最多支持 " + maxRfChunk + " 笔份额" }, 400);
    }
    if (!isAddr(cfg.vault)) return J({ ok: false, error: "尚未绑定专户地址" }, 400);

    const nowMs = Date.now();
    const [btResL, enResL, rfLedL, payLedL, blResL, pyResL, batchLocksR, rfStatesR, pendListL] = await Promise.all([
      kvGetArrayStrict(kv, K_BATCHES, "期次表"),
      kvGetArrayStrict(kv, K_ENTRIES, "份额表"),
      loadRfLedgerStrict(kv),
      loadPayLedgerStrict(kv),
      loadBlacklistMapStrict(kv),
      kvGetArrayStrict(kv, K_PAYOUTS, "打款表"),
      loadBatchLocksStrict(kv, nowMs),
      loadRfStatesStrict(kv, ids),
      kv.list({ prefix: K_PEND_PREFIX, limit: 100 }).catch(() => null)
    ]);
    if (!btResL.ok || !enResL.ok || !rfLedL.ok || !payLedL.ok || !blResL.ok || !pyResL.ok || !batchLocksR.ok || !rfStatesR.ok) {
      return J({ ok: false, error: btResL.error || enResL.error || rfLedL.error || payLedL.error || blResL.error || pyResL.error || batchLocksR.error || rfStatesR.error }, 503);
    }
    const batches = btResL.data;
    let entries = enResL.data;
    const payouts = pyResL.data;
    const rfLedger = rfLedL;
    const payLedgerRf = payLedL;
    const blMap = blResL.map;
    const batchLocks = batchLocksR.map;
    const rfStates = rfStatesR.map;
    try {
      const mg = await mergePendingEntries(kv, batches, entries, null, cfg, { prefetchedListRes: pendListL });
      entries = mg.entries;
    } catch (e) {}
    entries = reconcileEntriesWithRefundLedger(entries, rfLedger).entries;
    const prcLk = reconcileWithPayLedger(entries, payouts, payLedgerRf, null, rfLedger);
    entries = prcLk.entries;
    const conflictUsersLk = new Set((prcLk.conflicts || []).map((c) => c && low(c.user)).filter(Boolean));
    const hasGlobalConflictLk = (prcLk.conflicts || []).some((c) => c && !c.user);

    const picked = [];
    let commonTok = "", commonSym = "", commonDec = 18;
    let minDepositAtMs = 0;
    const uniqDepTxsLk = [];
    const depTxSetLk = new Set();
    for (const id of ids) {
      const en = entries.find((x) => x && x.id === id);
      if (!en) return J({ ok: false, badIds: [id], error: "找不到份额 " + id }, 404);
      if (hasGlobalConflictLk || conflictUsersLk.has(low(en.user))) {
        return J({ ok: false, badIds: hasGlobalConflictLk ? [] : [id], code: "LEDGER_CONFLICT", error: "🚨 账本对账冲突拦截：份额 " + id + " 所属账户存在未对账差异，已禁止批量退款！" }, 409);
      }
      if (en.disputeHold) {
        return J({ ok: false, badIds: [id], code: "DISPUTE_HOLD", error: "⏸ 争议暂缓拦截：份额 " + id + "（" + (en.disputeHold.label || "争议待核实") + "）已挂起先不退，禁止进入批量退款！" }, 409);
      }
      if (en.status === "refunded" || (rfLedger.byEntry && rfLedger.byEntry[id]) || (rfStates[id] && rfStates[id].state === "refunded")) {
        return J({ ok: false, badIds: [id], error: "份额 " + id + " 已完成过退款，严禁重复退币！" }, 400);
      }
      if (en.status !== "queued" && en.status !== "refund_requested") {
        return J({ ok: false, badIds: [id], error: "份额 " + id + " 状态不可退（" + en.status + "）" }, 400);
      }
      const btLk = batches.find((x) => x && x.id === en.batchId);
      if (en.status === "queued" && btLk && btLk.status !== "open") {
        return J({ ok: false, badIds: [id], error: "份额 " + id + " 所属期次已发车，禁止退回！" }, 400);
      }
      if (en.status === "refund_requested" && btLk && btLk.status !== "open" && toBi(en.lpShares) > 0n) {
        return J({ ok: false, badIds: [id], error: "份额 " + id + " 已分配 LP 份额，禁止走发车前退回！" }, 400);
      }
      if (btLk && isBatchLaunchPlanActive(btLk, nowMs)) {
        return J({ ok: false, code: "BATCH_LAUNCH_LOCKED", error: "🚨 份额 " + id + " 所属期次（" + btLk.id + "）已冻结发车计划，禁止发车前锁定退币！" }, 409);
      }
      const ta = low(en.tokenAddr);
      if (!commonTok) { commonTok = ta; commonSym = en.tokenSym; commonDec = Number(en.tokenDec) || 18; }
      else if (ta !== commonTok) return J({ ok: false, error: "同一批次必须为相同币种" }, 400);

      const bl = getRefundBlockInfo(en.user, blMap);
      let dest = low(en.user), isRedir = false, redirTk = "";
      if (bl) {
        const hasSafe = Boolean(bl.kind === "stolen" && isAddr(bl.safeRefundTo) && low(bl.safeRefundTo) !== low(en.user) && !getRefundBlockInfo(bl.safeRefundTo, blMap));
        if (!hasSafe) {
          return J({ ok: false, badIds: [id], code: "BLACKLISTED_ADDR", error: "🚨 安全拦截：份额 " + id + " 所属钱包在防盗黑名单中且无核实新地址，严禁批量退款！" }, 403);
        }
        dest = low(bl.safeRefundTo);
        isRedir = true;
        redirTk = String(bl.safeRefundTicket || bl.ticketId || "");
      }
      const txL = low(en.depositTx);
      if (isTx(txL) && !depTxSetLk.has(txL)) { depTxSetLk.add(txL); uniqDepTxsLk.push(txL); }
      const dAt = Number(en.depositAt) || 0;
      if (dAt > 0 && (!minDepositAtMs || dAt < minDepositAtMs)) minDepositAtMs = dAt;
      picked.push({ en, dest, isRedir, redirTk, orderId: refundOrderId(en.id) });
    }

    // 若含 0 Gas 复投份额，提前并发核验复投权威时间，确保精准扫描窗口完整覆盖复投凭证真实时间
    const reinvLkById = {};
    const reinvLkItems = picked.filter((p) => !isTx(low(p.en.depositTx)));
    if (reinvLkItems.length) {
      const rvListLk = await Promise.all(reinvLkItems.map((p) => verifyReinvestSource(kv, p.en, entries, payouts, rfLedger, payLedgerRf)));
      for (let i = 0; i < reinvLkItems.length; i++) reinvLkById[reinvLkItems[i].en.id] = rvListLk[i];
    }
    const targetPairsLkMap = new Map();
    for (const p of picked) {
      let dAt = Number(p.en.depositAt) || 0;
      const rv = reinvLkById[p.en.id];
      if (rv && rv.ok && Number(rv.depositAtMs) > 0) {
        dAt = dAt > 0 ? Math.min(dAt, Number(rv.depositAtMs)) : Number(rv.depositAtMs);
      }
      if (dAt > 0 && (!minDepositAtMs || dAt < minDepositAtMs)) minDepositAtMs = dAt;
      if (!recordTargetPairMinAt(targetPairsLkMap, p.en.user, commonTok, dAt)) {
        return J({ ok: false, badIds: [p.en.id], code: "BAD_TARGET_PAIR", error: "份额 " + p.en.id + " 的用户地址或代币地址格式非法，已熔断禁止加锁！" }, 400);
      }
      if (p.isRedir && !recordTargetPairMinAt(targetPairsLkMap, p.dest, commonTok, dAt)) {
        return J({ ok: false, badIds: [p.en.id], code: "BAD_TARGET_PAIR", error: "份额 " + p.en.id + " 的改派收款地址格式非法，已熔断禁止加锁！" }, 400);
      }
    }
    const targetPairsLk = [...targetPairsLkMap.values()];

    // 铁闸全并发单波次核验：1) 双向锁与永久防重键严格读取 + 2) 单次极速批量 RPC（原入场回执 + V2 链上防重 + 60s 新鲜度校验）+ 3) 精准定向双层权威专户转出核验（缺页/滞后/超时即 fail-closed！已全面放行 EIP-7702）
    const needV2Lk = isAddr(cfg.batchSenderV2);
    const v2LkReq = needV2Lk ? buildV2ExecutedBatchCall(cfg.batchSenderV2, cfg.vault, picked.map((p) => p.orderId)) : { ok: true, empty: true, oids: [], call: null };
    if (needV2Lk && !v2LkReq.ok) return J({ ok: false, error: v2LkReq.error }, 502);
    const rpcCallsLk = uniqDepTxsLk.map((tx) => ({ method: "eth_getTransactionReceipt", params: [tx] }))
      .concat(needV2Lk && v2LkReq.call ? [v2LkReq.call] : []);

    const [singleLockEnList, singleLockTxList, doneEnList, rpcResLk, vaultOutRes] = await Promise.all([
      Promise.all(picked.map((p) => kvGetJsonStrict(kv, K_RF_LOCK_EN + p.en.id, "单笔退款锁 " + p.en.id))),
      Promise.all(uniqDepTxsLk.map((tx) => kvGetJsonStrict(kv, K_RF_LOCK_TX + tx, "入场交易退款锁"))),
      Promise.all(picked.map((p) => kvGetJsonStrict(kv, K_RF_DONE_EN + p.en.id, "单笔永久退款键 " + p.en.id))),
      rpcCallsLk.length ? rpcBatchFast(rpcCallsLk, { requireFreshHead: true }).catch(() => null) : Promise.resolve([]),
      scanVaultOutgoingOnce(cfg.vault, minDepositAtMs, { targetPairs: targetPairsLk })
    ]);
    const singleLockTxMap = {};
    for (let i = 0; i < uniqDepTxsLk.length; i++) {
      if (!singleLockTxList[i].ok) return J({ ok: false, error: singleLockTxList[i].error }, 503);
      if (!singleLockTxList[i].missing && singleLockTxList[i].data) singleLockTxMap[uniqDepTxsLk[i]] = singleLockTxList[i].data;
    }
    for (let i = 0; i < picked.length; i++) {
      if (!singleLockEnList[i].ok) return J({ ok: false, error: singleLockEnList[i].error }, 503);
      if (!doneEnList[i].ok) return J({ ok: false, error: doneEnList[i].error }, 503);
      if (!doneEnList[i].missing && doneEnList[i].data) {
        return J({ ok: false, badIds: [picked[i].en.id], error: "份额 " + picked[i].en.id + " 独立防重键显示已退款，严禁重复退币！" }, 400);
      }
    }
    if (!Array.isArray(rpcResLk) || rpcResLk.length !== rpcCallsLk.length) {
      return J({ ok: false, error: "链上读取入场回执或 V2 防重状态失败，请稍后重试" }, 502);
    }
    if (needV2Lk && v2LkReq.call) {
      const v2ChkLk = decodeV2ExecutedBatchHex(rpcResLk[uniqDepTxsLk.length], v2LkReq.oids);
      if (!v2ChkLk.ok) return J({ ok: false, error: v2ChkLk.error }, 502);
      if (v2ChkLk.anyExecuted) {
        return J({ ok: false, code: "ALREADY_EXECUTED_ONCHAIN", executedOrderIds: v2ChkLk.executedOrderIds, error: "🚨 链上 V2 防重合约证实本批存在已执行过的退款单！严禁重发，请粘贴交易哈希核销！" }, 409);
      }
    }
    if (!vaultOutRes.ok) {
      return J({ ok: false, code: "VAULT_SCAN_FAIL", error: "🚨 防重退安全熔断：链上专户转出流水核验暂时超时（" + vaultOutRes.err + "），已禁止本次发币，请 3 秒后重试！" }, 502);
    }
    if (!vaultOutRes.complete) {
      return J({ ok: false, code: "VAULT_SCAN_INCOMPLETE", error: "🚨 防重退安全熔断：专户近期转出记录超出单次扫描窗口或缺失入场时间，无法证明未重复发币，已暂停发币！" }, 502);
    }
    const depRcMapLk = {};
    for (let i = 0; i < uniqDepTxsLk.length; i++) depRcMapLk[uniqDepTxsLk[i]] = rpcResLk[i];

    const vaultOutByTo = {};
    for (const it of vaultOutRes.items) {
      const toA = low(it && it.to && it.to.hash);
      if (!toA) continue;
      if (!vaultOutByTo[toA]) vaultOutByTo[toA] = [];
      vaultOutByTo[toA].push(it);
    }
    const recRefundSet = new Set();
    for (const e of entries) if (e && e.status === "refunded" && isTx(e.returnTx)) recRefundSet.add(low(e.returnTx));
    if (rfLedger && rfLedger.byEntry) {
      for (const rec of Object.values(rfLedger.byEntry)) if (rec && isTx(rec.refundTx)) recRefundSet.add(low(rec.refundTx));
    }
    const recPayoutSet = new Set();
    for (const py of payouts) if (py && py.status === "paid" && isTx(py.payTx)) recPayoutSet.add(low(py.payTx));
    const recordedOutWeiByTxTo = buildRecordedOutWeiByTxTo(entries, payouts, rfLedger, payLedgerRf);

    const ignTok = String(b.ignoreLockToken || "").trim();
    const pendingByDepTxLk = {};
    const pendingByReinvKeyLk = {};
    for (let i = 0; i < picked.length; i++) {
      const p = picked[i];
      const reqWei = toBi(p.en.amtWei);
      if (reqWei <= 0n) return J({ ok: false, badIds: [p.en.id], error: "份额 " + p.en.id + " 金额异常" }, 400);
      if (rfLedger.byEntry && rfLedger.byEntry[p.en.id]) {
        return J({ ok: false, badIds: [p.en.id], error: "份额 " + p.en.id + " 在永久防重账本中已退过！" }, 400);
      }
      const rfSt = rfStates[p.en.id];
      if (rfSt && isRfLockBlocking(rfSt, nowMs)) {
        const allowReuse = Boolean(ignTok && rfSt.lockToken === ignTok && rfSt.state === "acquired");
        if (!allowReuse) {
          const extra = rfSt.state === "broadcasted" && rfSt.refundTx
            ? ("（已广播交易 " + rfSt.refundTx.slice(0, 14) + "…，请点「一键核销」，绝不重发！）")
            : (rfSt.state === "broadcasting" ? "（正在广播退币保护期，请先核验或核销，绝不重发！）" : "（另一窗口锁定中）");
          return J({ ok: false, code: "PAYOUT_LOCKED", state: rfSt.state, refundTx: rfSt.refundTx || "", error: "份额 " + p.en.id + " 已被锁单保护" + extra }, 409);
        }
      }
      const lk = batchLocks[p.en.id];
      if (lk && lk.lockToken !== ignTok && (nowMs - (Number(lk.lockedAt) || 0)) < LPMATCH.refundLockTtlSec * 1000) {
        return J({ ok: false, code: "PAYOUT_LOCKED", error: "份额 " + p.en.id + " 已被批量锁单，严禁重复发出！" }, 409);
      }
      const slkEn = singleLockEnList[i].data;
      if (slkEn && slkEn.lockToken !== ignTok && (nowMs - (Number(slkEn.lockedAt) || 0)) < LPMATCH.refundLockTtlSec * 1000) {
        return J({ ok: false, code: "PAYOUT_LOCKED", error: "份额 " + p.en.id + " 正在单笔退款窗口核验锁定中，严禁批量并发重复发币！" }, 409);
      }
      const txL = low(p.en.depositTx);
      const slkTx = isTx(txL) ? singleLockTxMap[txL] : null;
      if (slkTx && slkTx.lockToken !== ignTok && (nowMs - (Number(slkTx.lockedAt) || 0)) < LPMATCH.refundLockTtlSec * 1000) {
        return J({ ok: false, code: "PAYOUT_LOCKED", error: "同入场交易份额 " + p.en.id + " 正在单笔退款锁定中，严禁并发发币！" }, 409);
      }

      // 逐笔权威核验资金来源（链上回执 OR 复投权威凭证）与同来源累计可退上限
      let onChainDepositWei = 0n;
      let activeOrExitedSameTxWei = 0n;
      let kvRefundedSameTxWei = 0n;
      let depAtMs = Number(p.en.depositAt) || 0;
      let reinvKey = "";
      if (isTx(txL)) {
        const drc = depRcMapLk[txL];
        if (!drc || drc.status !== "0x1") return J({ ok: false, badIds: [p.en.id], error: "份额 " + p.en.id + " 原始入场交易链上未确认成功" }, 400);
        onChainDepositWei = sumTransfer(drc, commonTok, p.en.user, cfg.vault);
        if (onChainDepositWei <= 0n) return J({ ok: false, badIds: [p.en.id], error: "份额 " + p.en.id + " 链上未核验到转入专户实收" }, 400);
        const uSame = sameTxUsageOf(p.en, entries, rfLedger);
        activeOrExitedSameTxWei = uSame.activeOrExitedSameTxWei;
        kvRefundedSameTxWei = uSame.kvRefundedSameTxWei;
      } else {
        const rv = reinvLkById[p.en.id] || await verifyReinvestSource(kv, p.en, entries, payouts, rfLedger, payLedgerRf);
        if (!rv.ok) return J({ ok: false, badIds: [p.en.id], code: rv.code || "NO_REINVEST_REC", error: "份额 " + p.en.id + "：" + rv.error }, rv.status || 400);
        onChainDepositWei = rv.onChainDepositWei;
        activeOrExitedSameTxWei = rv.activeOrExitedSameTxWei;
        kvRefundedSameTxWei = rv.kvRefundedSameTxWei;
        depAtMs = rv.depositAtMs || depAtMs;
        reinvKey = rv.reinvKey;
      }
      const capLk = computeRefundCap({ onChainDepositWei, activeOrExitedSameTxWei, kvRefundedSameTxWei, unrecordedOutWei: 0n });
      const cumSrcLk = isTx(txL) ? ((pendingByDepTxLk[txL] || 0n) + reqWei) : ((pendingByReinvKeyLk[reinvKey] || 0n) + reqWei);
      if (cumSrcLk > capLk.maxRefundableWei) {
        return J({ ok: false, badIds: [p.en.id], code: "OVER_CAP", error: "份额 " + p.en.id + " 同来源累计退回超出权威可退上限，已拦截禁止发币！" }, 400);
      }
      if (isTx(txL)) pendingByDepTxLk[txL] = cumSrcLk;
      else if (reinvKey) pendingByReinvKeyLk[reinvKey] = cumSrcLk;

      const clsU = classifyUserVaultTransfers(vaultOutByTo[low(p.en.user)] || [], {
        vault: low(cfg.vault), user: low(p.en.user), tokenAddr: commonTok, tokenDec: commonDec, depositAtMs: depAtMs,
        recordedRefundTxs: recRefundSet, recordedPayoutTxs: recPayoutSet, recordedOutWeiByTxTo
      });
      const unrecs = (clsU.unrecordedOuts || []).slice();
      if (p.isRedir) {
        const clsR = classifyUserVaultTransfers(vaultOutByTo[p.dest] || [], {
          vault: low(cfg.vault), user: p.dest, tokenAddr: commonTok, tokenDec: commonDec, depositAtMs: depAtMs,
          recordedRefundTxs: recRefundSet, recordedPayoutTxs: recPayoutSet, recordedOutWeiByTxTo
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

    const batchLockToken = randId("BFL");
    const v2AddrActive = isAddr(cfg.batchSenderV2) ? low(cfg.batchSenderV2) : "";
    const rfChannel = v2AddrActive ? "v2" : (isAddr(cfg.batchSender) ? "v1" : "direct");
    const rfContractAddr = v2AddrActive || (isAddr(cfg.batchSender) ? low(cfg.batchSender) : "");
    let totalWei = 0n;
    const items = [];
    const rfStateWrites = [];
    for (const p of picked) {
      const amtWei = toBi(p.en.amtWei);
      if (amtWei <= 0n) return J({ ok: false, badIds: [p.en.id], error: "份额 " + p.en.id + " 金额异常" }, 400);
      totalWei += amtWei;
      const stRec = {
        v: 3,
        state: "acquired",
        chainId: 6714,
        vault: low(cfg.vault),
        channel: rfChannel,
        contractAddr: rfContractAddr,
        entryId: p.en.id,
        orderId: p.orderId,
        depositTx: low(p.en.depositTx),
        user: low(p.en.user),
        refundTo: p.dest,
        tokenAddr: commonTok,
        tokenSym: commonSym,
        tokenDec: commonDec,
        amtWei: amtWei.toString(),
        maxWei: amtWei.toString(),
        by: auth.by,
        lockedAt: nowMs,
        lockToken: batchLockToken,
        batchSenderV2: v2AddrActive
      };
      batchLocks[p.en.id] = stRec;
      rfStateWrites.push({ id: p.en.id, rec: stRec });
      items.push({
        entryId: p.en.id,
        orderId: p.orderId,
        batchId: p.en.batchId,
        user: low(p.en.user),
        refundTo: p.dest,
        isRedirected: p.isRedir,
        redirectTicket: p.redirTk,
        amtWei: amtWei.toString(),
        amtNum: p.en.amtNum
      });
    }
    const movedRf = lockMoved(await loadRfStatesStrict(kv, ids), rfStates, ids);
    if (movedRf) return J(movedRf, movedRf.code ? 409 : 503);
    const lateRf = lockTooLate(nowMs);
    if (lateRf) return J(lateRf, 503);
    // 统一写入 K_RF_STATE（权威逐笔状态机）+ K_RF_BATCH_LOCKS 并回读验权（防并发抢锁）
    await Promise.all([
      ...rfStateWrites.map((w) => kv.put(K_RF_STATE + w.id, JSON.stringify(w.rec), { expirationTtl: LPMATCH.refundLockTtlSec })),
      kv.put(K_RF_BATCH_LOCKS, JSON.stringify(batchLocks))
    ]);
    const verifyRf = await loadRfStatesStrict(kv, ids);
    const lostRf = !verifyRf.ok || ids.some((id) => {
      const s = verifyRf.map[id];
      return !s || s.state !== "acquired" || s.lockToken !== batchLockToken;
    });
    if (lostRf) {
      if (verifyRf.ok) {
        const ownedRfIds = ids.filter((id) => verifyRf.map[id] && verifyRf.map[id].state === "acquired" && verifyRf.map[id].lockToken === batchLockToken);
        await Promise.all(ownedRfIds.map((id) => kv.delete(K_RF_STATE + id).catch(() => {})));
      }
      return J({ ok: false, code: "LOCK_RACE", error: "🚨 检测到并发抢退款锁，已自动回滚并禁止发币，请刷新页面核对！" }, 409);
    }
    return J({
      ok: true,
      batchLockToken,
      channel: rfChannel,
      contractAddr: rfContractAddr,
      batchSenderV2: v2AddrActive,
      tokenAddr: commonTok,
      tokenSym: commonSym,
      tokenDec: commonDec,
      totalWei: totalWei.toString(),
      items
    });
  }

  // 4.14b 退款权威广播状态机（Astra B1：单笔与批量统一持久化 broadcasting -> broadcasted，无 TTL 自动过期，写入 K_RF_BROADCASTS 恢复索引）
  if (act === "mark_refund_broadcast") {
    const rawIds = Array.isArray(b.entryIds) ? b.entryIds : (b.entryId ? [b.entryId] : []);
    const ids = [...new Set(rawIds.map((x) => String(x || "").trim()).filter(Boolean))];
    const tok = String(b.batchLockToken || b.lockToken || "").trim();
    const phase = b.phase === "broadcasted" ? "broadcasted" : b.phase === "broadcasting" ? "broadcasting" : "";
    const refundTx = low(b.refundTx || b.tx || "");
    if (!tok || !phase || !ids.length || ids.length > BATCH_MAX_ANY) {
      return J({ ok: false, error: "缺少退款锁凭证、合法阶段（broadcasting/broadcasted）或份额列表" }, 400);
    }
    if (phase === "broadcasted" && !isTx(refundTx)) {
      return J({ ok: false, error: "标记已广播退币必须提供合法 66 位交易哈希" }, 400);
    }
    let stRes, exLockChkRf = null, blBcR = null, enBcR = null, btBcR = null;
    if (phase === "broadcasting") {
      // 并发单波次读取广播前全部权威 KV 状态，按原顺序严格校验（零放宽、零重复等待）
      [stRes, exLockChkRf, blBcR, enBcR, btBcR] = await Promise.all([
        loadRfStatesStrict(kv, ids),
        findTxlessExecutingVaultOpStrict(kv),
        loadBlacklistMapStrict(kv),
        kvGetArrayStrict(kv, K_ENTRIES, "份额表"),
        kvGetArrayStrict(kv, K_BATCHES, "期次表")
      ]);
    } else {
      stRes = await loadRfStatesStrict(kv, ids);
    }
    if (!stRes.ok) return J({ ok: false, error: stRes.error }, 503);

    for (const id of ids) {
      const cur = stRes.map[id];
      if (!cur) return J({ ok: false, error: "份额 " + id + " 尚未持退款锁或锁已失效，严禁广播！" }, 409);
      if (cur.state === "refunded") return J({ ok: false, error: "份额 " + id + " 已完成退款核销，严禁广播！" }, 409);
      if (cur.lockToken !== tok) return J({ ok: false, error: "份额 " + id + " 退款锁凭证不匹配，严禁广播！" }, 409);
      if (phase === "broadcasting" && cur.state !== "acquired" && cur.state !== "broadcasting") {
        return J({ ok: false, error: "份额 " + id + " 当前处于 " + cur.state + " 状态，无法切回 broadcasting" }, 409);
      }
      if (phase === "broadcasted" && cur.state === "broadcasted" && cur.refundTx && low(cur.refundTx) !== refundTx) {
        return J({ ok: false, error: "份额 " + id + " 已绑定另一笔退币交易 " + cur.refundTx.slice(0, 14) + "…，严禁覆写！" }, 409);
      }
    }

    let vaultNonceBefore = null;
    let verifiedTxNonce = null;
    let verifiedUnknown7702Delegate = "";
    let verified7702State = "";
    if (phase === "broadcasting") {
      // Fable R10 B2：存在无交易哈希的发车或拆池 executing 锁时禁止并发发起退币广播，防推进专户 Nonce 造成死锁！
      if (!exLockChkRf.ok) return J({ ok: false, error: exLockChkRf.error }, 503);
      if (exLockChkRf.blocked) {
        return J({ ok: false, code: "VAULT_OP_EXECUTING", kind: exLockChkRf.kind, batchId: exLockChkRf.batchId, error: exLockChkRf.error }, 409);
      }
      // Astra R7 B15：acquired -> broadcasting 前必须重新严格核验最新黑名单、EIP-7702 策略、争议状态、lpShares、期次状态与最新收款目标，防止锁单后拉黑/挂起/发车/改派仍放行出款！
      if (!blBcR.ok || !enBcR.ok || !btBcR.ok) {
        return J({ ok: false, error: blBcR.error || enBcR.error || btBcR.error }, 503);
      }
      const nowMsBc = Date.now();
      const enMapBc = new Map(enBcR.data.filter((e) => e && e.id).map((e) => [e.id, e]));
      const btMapBc = new Map(btBcR.data.filter((x) => x && x.id).map((x) => [x.id, x]));
      const reqBcAllowDel = isAddr(b.allowDelegate) ? low(b.allowDelegate) : "";
      const bcChecks = [];
      for (const id of ids) {
        const cur = stRes.map[id];
        const liveEn = enMapBc.get(id);
        if (!liveEn) return J({ ok: false, code: "ENTRY_MISSING", error: "🚨 份额 " + id + " 在最新份额表中缺失，禁止广播退币！" }, 409);
        if (liveEn.status !== "queued" && liveEn.status !== "refund_requested") {
          return J({ ok: false, code: "ENTRY_STATUS_CHANGED", error: "🚨 份额 " + id + " 当前状态已变为 " + liveEn.status + "，严禁广播退币！" }, 409);
        }
        const liveBt = btMapBc.get(liveEn.batchId);
        if (liveBt && isBatchLaunchPlanActive(liveBt, nowMsBc)) {
          return J({ ok: false, code: "BATCH_LAUNCH_LOCKED", error: "🚨 期次 " + liveBt.id + " 已冻结发车计划，核销或作废计划前禁止广播退币！" }, 409);
        }
        if (liveEn.status === "queued" && liveBt && liveBt.status !== "open") {
          return J({ ok: false, code: "BATCH_LAUNCHED", error: "🚨 份额 " + id + " 所属期次已发车，禁止广播发车前退币！" }, 409);
        }
        if (liveEn.status === "refund_requested" && liveBt && liveBt.status !== "open" && toBi(liveEn.lpShares) > 0n) {
          return J({ ok: false, code: "LP_SHARES_ALLOCATED", error: "🚨 份额 " + id + " 已分配 LP 份额，禁止广播发车前退币！" }, 409);
        }
        if (liveEn.disputeHold) {
          return J({ ok: false, code: "DISPUTE_HOLD", error: "⏸ 争议暂缓拦截：份额 " + id + " 在锁单后已被挂起争议（" + (liveEn.disputeHold.reason || "先不退") + "），禁止进入广播！" }, 409);
        }
        const blNow = getRefundBlockInfo(liveEn.user, blBcR.map);
        let expectedToNow = low(liveEn.user);
        if (blNow) {
          const canSafeNow = Boolean(blNow.kind === "stolen" && isAddr(blNow.safeRefundTo) && low(blNow.safeRefundTo) !== low(liveEn.user) && !getRefundBlockInfo(blNow.safeRefundTo, blBcR.map));
          if (!canSafeNow) {
            return J({ ok: false, code: "BLACKLISTED_ADDR", error: "🚨 防盗黑名单拦截：份额 " + id + " 所属地址在锁单后已被冻结（" + blNow.reason + "），严禁广播退币！" }, 403);
          }
          expectedToNow = low(blNow.safeRefundTo);
        }
        if (low(cur.refundTo) !== expectedToNow) {
          return J({ ok: false, code: "REFUND_TARGET_CHANGED", error: "🚨 份额 " + id + " 的最新合法退币目标已变更为 " + expectedToNow + "（锁单目标 " + low(cur.refundTo) + "），严禁按旧授权广播，请重新核验！" }, 409);
        }
        if (isAddr(cur.allowUnknown7702Delegate) && ids.length !== 1) {
          return J({ ok: false, code: "OVERRIDE_SINGLE_ONLY", error: "🚨 未知 EIP-7702 站长放行仅允许单笔退款，严禁混入批量广播！" }, 403);
        }
        if (reqBcAllowDel && isAddr(cur.allowUnknown7702Delegate) && reqBcAllowDel !== low(cur.allowUnknown7702Delegate)) {
          return J({ ok: false, code: "DELEGATE_MISMATCH", error: "🚨 请求放行委托地址与锁单记录不一致，禁止广播！" }, 409);
        }
        bcChecks.push({ id, cur, liveEn, expectedToNow });
      }
      // 广播前合并单次极速批量读链（V2 isExecutedBatch + 专户 latest/pending nonce + 60s 新鲜度校验；已全面放行 EIP-7702，固定返回 verified7702State="clean" 兼容前端）
      const firstSt = stRes.map[ids[0]];
      const needV2Bc = Boolean(firstSt && firstSt.batchSenderV2 && isAddr(firstSt.batchSenderV2));
      const v2BcReq = needV2Bc
        ? buildV2ExecutedBatchCall(firstSt.batchSenderV2, cfg.vault, ids.map((id) => (stRes.map[id] && stRes.map[id].orderId) || refundOrderId(id)))
        : { ok: true, empty: true, oids: [], call: null };
      if (needV2Bc && !v2BcReq.ok) return J({ ok: false, error: v2BcReq.error }, 502);
      const bcRpcCalls = (needV2Bc && v2BcReq.call ? [v2BcReq.call] : [])
        .concat([
          { method: "eth_getTransactionCount", params: [low(cfg.vault), "latest"] },
          { method: "eth_getTransactionCount", params: [low(cfg.vault), "pending"] }
        ]);
      let bcRpcRes = [];
      let pubNonceRes = null;
      try {
        // 并发双视图校验（Fable 建议）：自建归档节点极速批量读 V2/nonce + 官方公共节点并发核对 latest/pending nonce，防止单一节点 txpool 盲区！
        [bcRpcRes, pubNonceRes] = await Promise.all([
          rpcBatchFast(bcRpcCalls, { requireFreshHead: true }),
          rpcBatch([
            { method: "eth_getTransactionCount", params: [low(cfg.vault), "latest"] },
            { method: "eth_getTransactionCount", params: [low(cfg.vault), "pending"] }
          ])
        ]);
      } catch (e) {
        return J({ ok: false, code: "RPC_FAIL", error: "广播前读链复核 V2 状态或专户双节点 nonce 失败，请 3 秒后重试" }, 502);
      }
      if (!Array.isArray(bcRpcRes) || bcRpcRes.length !== bcRpcCalls.length || !Array.isArray(pubNonceRes) || pubNonceRes.length !== 2) {
        return J({ ok: false, code: "RPC_FAIL", error: "广播前批量读链返回数量异常，请 3 秒后重试" }, 502);
      }
      verified7702State = "clean";
      // 若走 V2 合约，广播前再次链上核对 isExecutedBatch 防重
      let bcIdxOff = 0;
      if (needV2Bc && v2BcReq.call) {
        const v2ChkB = decodeV2ExecutedBatchHex(bcRpcRes[bcIdxOff++], v2BcReq.oids);
        if (!v2ChkB.ok) return J({ ok: false, error: v2ChkB.error }, 502);
        if (v2ChkB.anyExecuted) {
          return J({ ok: false, code: "ALREADY_EXECUTED_ONCHAIN", error: "🚨 链上 V2 合约证实本批已有订单执行过退币！严禁重复广播，请直接核销！" }, 409);
        }
      }
      const latestN = parseStrictHexInt(bcRpcRes[bcIdxOff]);
      const pendingN = parseStrictHexInt(bcRpcRes[bcIdxOff + 1]);
      const pubLatestN = parseStrictHexInt(pubNonceRes[0]);
      const pubPendingN = parseStrictHexInt(pubNonceRes[1]);
      if (!Number.isInteger(latestN) || latestN < 0 || !Number.isInteger(pendingN) || pendingN < 0 || !Number.isInteger(pubLatestN) || pubLatestN < 0 || !Number.isInteger(pubPendingN) || pubPendingN < 0) {
        return J({ ok: false, error: "退币广播前读取专户 latest/pending nonce 失败，请 3 秒后重试" }, 502);
      }
      if (pendingN !== latestN || pubPendingN !== pubLatestN) {
        return J({ ok: false, code: "PENDING_TX_IN_MEMPOOL", error: "🚨 专户链上 pending/latest nonce 不一致（自建=" + pendingN + "/" + latestN + "，官方=" + pubPendingN + "/" + pubLatestN + "），请等待确认后再退币！" }, 409);
      }
      vaultNonceBefore = Math.max(latestN, pubLatestN);
    } else {
      let txObj = null;
      try {
        const txArr = await rpcBatchFast([{ method: "eth_getTransactionByHash", params: [refundTx] }], { requireFreshHead: true });
        txObj = txArr && txArr[0];
        // 若首节点 txpool 尚未同步该刚广播交易返回 null，补查官方公共节点防止误跳过校验（Fable/Grok 建议）
        if (!txObj) {
          txObj = await rpc("eth_getTransactionByHash", [refundTx]);
        }
      } catch (e) {
        return J({ ok: false, code: "RPC_FAIL", error: "读链核验广播退币交易失败，请重试！" }, 502);
      }
      if (txObj) {
        if (low(txObj.from) !== low(cfg.vault)) {
          return J({ ok: false, code: "TX_NOT_FROM_VAULT", error: "🚨 交易 " + refundTx.slice(0, 14) + "… 发送方不是官方专户，拒绝绑定！" }, 409);
        }
        // Astra B7：V2 锁单广播必须发往锁定的 V2 合约，禁止降级绑定非 V2 交易！
        const firstStBc = stRes.map[ids[0]];
        const expV2Bc = firstStBc && (firstStBc.channel === "v2" || isAddr(firstStBc.batchSenderV2))
          ? low(firstStBc.contractAddr || firstStBc.batchSenderV2)
          : "";
        if (expV2Bc && low(txObj.to) !== expV2Bc) {
          return J({ ok: false, code: "CHANNEL_MISMATCH", error: "🚨 本批退款已锁定 V2 防重合约（" + expV2Bc + "），拒绝绑定目标地址不符的广播交易！" }, 409);
        }
        const tn = parseInt(txObj.nonce, 16);
        if (Number.isInteger(tn) && tn >= 0) verifiedTxNonce = tn;
      }
    }

    const nowMs = Date.now();
    let commonSym = "", commonTok = "", commonDec = 18, totalWei = 0n;
    const writes = [];
    for (const id of ids) {
      const cur = stRes.map[id];
      commonSym = cur.tokenSym || commonSym;
      commonTok = cur.tokenAddr || commonTok;
      if (Number.isInteger(cur.tokenDec)) commonDec = cur.tokenDec;
      totalWei += toBi(cur.amtWei);
      const next = phase === "broadcasting"
        ? { ...cur, state: "broadcasting", broadcastingAt: cur.broadcastingAt || nowMs, vaultNonceBefore: cur.vaultNonceBefore !== undefined ? cur.vaultNonceBefore : vaultNonceBefore }
        : { ...cur, state: "broadcasted", refundTx, broadcastedAt: cur.broadcastedAt || nowMs, ...(verifiedTxNonce !== null ? { verifiedTxNonce } : {}) };
      writes.push({ id, next });
    }
    // 无 TTL 永久持久化，直到明确核销或经链上实证安全解锁！
    await Promise.all(writes.map((w) => putOwnedState(kv, K_RF_STATE + w.id, w.next)));
    try {
      await upsertRfBroadcastIndex(kv, {
        lockToken: tok,
        state: phase,
        refundTx: phase === "broadcasted" ? refundTx : "",
        entryIds: ids,
        count: ids.length,
        tokenAddr: commonTok,
        tokenSym: commonSym || "TOKEN",
        totalNum: formatWeiExact(totalWei, commonDec),
        at: nowMs,
        by: auth.by
      });
    } catch (e) {
      if (phase === "broadcasting") {
        return J({ ok: false, code: "BROADCAST_INDEX_FAIL", error: "🚨 持久化退款广播索引失败，已中止广播（请勿向钱包发币）：" + ((e && e.message) || e) }, 503);
      }
    }
    return J({ ok: true, phase, refundTx: phase === "broadcasted" ? refundTx : "", count: ids.length, ...(vaultNonceBefore !== null ? { vaultNonceBefore } : {}), ...(verified7702State ? { verified7702State } : {}), ...(verifiedUnknown7702Delegate ? { verifiedUnknown7702Delegate } : {}) });
  }

  // 4.15 批量/统一释放退款互斥锁（严守 K_RF_STATE：broadcasting/broadcasted 须经链上 V2 未执行或回滚实证方可释放，绝不允许空回执盲解锁！）
  if (act === "release_batch_locks" || act === "release_refund_locks") {
    const rawIds = Array.isArray(b.entryIds) ? b.entryIds : (b.entryId ? [b.entryId] : []);
    const ids = [...new Set(rawIds.map((x) => String(x || "").trim()).filter(Boolean))].slice(0, BATCH_MAX_ANY);
    const tok = String(b.batchLockToken || b.lockToken || "").trim();
    const userRejected = b.userRejected === true;
    const forceAudit = b.forceAudit === true || b.forceNonceAudit === true;
    if (!ids.length) return J({ ok: false, error: "缺少份额列表" }, 400);

    const nowMs = Date.now();
    const [stRes, batchLocksR] = await Promise.all([
      loadRfStatesStrict(kv, ids),
      loadBatchLocksStrict(kv, nowMs)
    ]);
    if (!stRes.ok || !batchLocksR.ok) return J({ ok: false, error: stRes.error || batchLocksR.error }, 503);
    const batchLocks = batchLocksR.map;

    // Fable B1 + Astra B6：批量预查 V2 链上执行状态（按锁记录的 contractAddr/batchSenderV2 分组，不因换绑失效）
    const v2Ids = ids.filter((id) => {
      const s = stRes.map[id];
      const v2a = s ? low(s.contractAddr || s.batchSenderV2 || "") : "";
      return s && (s.state === "broadcasting" || s.state === "broadcasted") && (s.channel === "v2" || isAddr(s.batchSenderV2)) && isAddr(v2a);
    });
    let v2ExecMap = {};
    if (v2Ids.length) {
      const byV2Contract = {};
      for (const id of v2Ids) {
        const s = stRes.map[id];
        const v2a = low(s.contractAddr || s.batchSenderV2);
        if (!byV2Contract[v2a]) byV2Contract[v2a] = [];
        byV2Contract[v2a].push((s && s.orderId) || refundOrderId(id));
      }
      for (const [v2a, oids] of Object.entries(byV2Contract)) {
        const v2ChkRel = await queryV2ExecutedBatch(v2a, cfg.vault, oids);
        if (!v2ChkRel.ok) return J({ ok: false, error: v2ChkRel.error }, 502);
        if (v2ChkRel.anyExecuted) {
          return J({ ok: false, code: "ALREADY_EXECUTED_ONCHAIN", executedOrderIds: v2ChkRel.executedOrderIds, error: "🚨 链上 V2 防重合约证实本批存在已成功退币的订单！严禁解锁重发，请立即点「一键核销」！" }, 409);
        }
        Object.assign(v2ExecMap, v2ChkRel.map);
      }
    }

    const txRcCache = {};
    const v2AllowanceCache = {};
    let v2VaultNonceCache = null;
    const ensureVaultNoncesRf = async () => {
      if (v2VaultNonceCache) return v2VaultNonceCache;
      const nr = await rpcBatch([
        { method: "eth_getTransactionCount", params: [low(cfg.vault), "latest"] },
        { method: "eth_getTransactionCount", params: [low(cfg.vault), "pending"] }
      ]);
      const ln = parseInt(nr && nr[0], 16);
      const pn = parseInt(nr && nr[1], 16);
      if (!Number.isInteger(ln) || ln < 0 || !Number.isInteger(pn) || pn < 0) throw new Error("BAD_NONCE");
      v2VaultNonceCache = { latest: ln, pending: pn };
      return v2VaultNonceCache;
    };
    const toDeleteStates = [];
    const depositTxsToClean = [];
    for (const id of ids) {
      const st = stRes.map[id];
      if (!st) continue;
      if (st.state === "refunded") return J({ ok: false, code: "ALREADY_REFUNDED", error: "份额 " + id + " 已完成退款核销，不可释放！" }, 409);
      if (tok && st.lockToken && st.lockToken !== tok) return J({ ok: false, code: "LOCK_MISMATCH", error: "份额 " + id + " 锁凭证不匹配，拒绝释放！" }, 409);
      if (!tok && (st.state === "broadcasting" || st.state === "broadcasted")) {
        return J({ ok: false, error: "释放广播中的退款锁必须提供精确 batchLockToken" }, 400);
      }
      if (st.state === "acquired") {
        toDeleteStates.push(id);
        if (isTx(st.depositTx)) depositTxsToClean.push(low(st.depositTx));
        continue;
      }
      const stV2Addr = low(st.contractAddr || st.batchSenderV2 || "");
      const lockUsedV2 = Boolean((st.channel === "v2" || isAddr(st.batchSenderV2)) && isAddr(stV2Addr));
      if (st.state === "broadcasted") {
        const txL = low(st.refundTx || "");
        if (!isTx(txL)) return J({ ok: false, code: "BROADCAST_UNCERTAIN", error: "份额 " + id + " 缺少广播退币交易哈希，拒绝解锁！" }, 409);
        if (txRcCache[txL] === undefined) {
          try {
            const [rcC, txObjC] = await Promise.all([
              rpc("eth_getTransactionReceipt", [txL]),
              rpc("eth_getTransactionByHash", [txL])
            ]);
            txRcCache[txL] = { rc: rcC, txObj: txObjC };
          } catch (e) {
            return J({ ok: false, error: "读链核验退币回执失败，严禁结果未明时解锁！" }, 502);
          }
        }
        const { rc: rcChk, txObj: txObjChk } = txRcCache[txL];
        if (rcChk) {
          if (rcChk.status !== "0x0") {
            return J({ ok: false, code: "TX_SUCCEEDED", refundTx: txL, error: "🚨 链上证实退币交易 " + txL.slice(0, 14) + "… 已成功上链！严禁解锁重发，请立即点「一键核销」！" }, 409);
          }
          toDeleteStates.push(id);
          if (isTx(st.depositTx)) depositTxsToClean.push(low(st.depositTx));
        } else if (lockUsedV2 && v2ExecMap[st.orderId || refundOrderId(id)] === false && (userRejected || forceAudit)) {
          // Fable B1 + Astra B6：V2 broadcasted 无回执必须先证实已掉出内存池（txObj===null）+ pending===latest + (nonce已占位 OR allowance===0)！
          if (txObjChk !== null) {
            return J({ ok: false, code: "TX_STILL_PENDING", refundTx: txL, error: "🚨 退币交易 " + txL.slice(0, 14) + "… 仍在内存池排队（未掉出也未回滚），严禁解锁以防原交易随后上链！" }, 409);
          }
          let nInfo;
          try { nInfo = await ensureVaultNoncesRf(); } catch (e) {
            return J({ ok: false, error: "读链核验专户 Nonce 失败，请 3 秒后重试" }, 502);
          }
          if (nInfo.pending !== nInfo.latest) {
            return J({ ok: false, code: "TX_STILL_PENDING", error: "🚨 专户链上 pending/latest nonce 不一致（pending=" + nInfo.pending + " !== latest=" + nInfo.latest + "），严禁解锁！" }, 409);
          }
          const nonceConsumed = Number.isInteger(st.verifiedTxNonce) && nInfo.latest > st.verifiedTxNonce;
          if (!nonceConsumed) {
            const alKey = low(st.tokenAddr || "") + ":" + stV2Addr;
            if (v2AllowanceCache[alKey] === undefined) {
              const alR = await readTokenAllowanceStrict(st.tokenAddr, cfg.vault, stV2Addr);
              if (!alR.ok) return J({ ok: false, error: "读链核验 V2 授权失败：" + alR.error }, 502);
              v2AllowanceCache[alKey] = alR.wei;
            }
            if (v2AllowanceCache[alKey] > 0n) {
              return J({
                ok: false,
                code: "ALLOWANCE_NONZERO",
                contractAddr: stV2Addr,
                tokenAddr: low(st.tokenAddr || ""),
                tokenSym: st.tokenSym || "TOKEN",
                allowanceWei: v2AllowanceCache[alKey].toString(),
                error: "🚨 专户对 V2 合约仍有未归零的 " + (st.tokenSym || "代币") + " 授权！请先 approve(0) 归零并出块彻底切断在途交易后再解锁！"
              }, 409);
            }
          }
          toDeleteStates.push(id);
          if (isTx(st.depositTx)) depositTxsToClean.push(low(st.depositTx));
        } else {
          return J({ ok: false, code: "TX_STILL_PENDING", refundTx: txL, error: "🚨 退币交易 " + txL.slice(0, 14) + "… 尚未出块确认或回滚，严禁空回执自动解锁删除草稿！请等待确认或点「核验未执行后解锁」。" }, 409);
        }
      } else if (st.state === "broadcasting") {
        if (lockUsedV2 && v2ExecMap[st.orderId || refundOrderId(id)] === false) {
          if (!userRejected && !(forceAudit && (nowMs - (Number(st.broadcastingAt || st.lockedAt) || 0)) >= 15000)) {
            return J({ ok: false, code: "BROADCAST_UNCERTAIN", error: "退币已进入广播阶段，请等待 15 秒后点「核验 V2 未执行并解锁」或贴哈希核销！" }, 409);
          }
          let nInfo;
          try { nInfo = await ensureVaultNoncesRf(); } catch (e) {
            return J({ ok: false, error: "读链核验专户 Nonce 失败，请 3 秒后重试" }, 502);
          }
          if (nInfo.pending !== nInfo.latest) {
            return J({ ok: false, code: "TX_STILL_PENDING", error: "🚨 专户链上 pending/latest nonce 不一致（pending=" + nInfo.pending + " !== latest=" + nInfo.latest + "），严禁解锁！" }, 409);
          }
          const alKey = low(st.tokenAddr || "") + ":" + stV2Addr;
          if (v2AllowanceCache[alKey] === undefined) {
            const alR = await readTokenAllowanceStrict(st.tokenAddr, cfg.vault, stV2Addr);
            if (!alR.ok) return J({ ok: false, error: "读链核验 V2 授权失败：" + alR.error }, 502);
            v2AllowanceCache[alKey] = alR.wei;
          }
          if (v2AllowanceCache[alKey] > 0n) {
            return J({
              ok: false,
              code: "ALLOWANCE_NONZERO",
              contractAddr: stV2Addr,
              tokenAddr: low(st.tokenAddr || ""),
              tokenSym: st.tokenSym || "TOKEN",
              allowanceWei: v2AllowanceCache[alKey].toString(),
              error: "🚨 专户对 V2 合约仍有未归零的 " + (st.tokenSym || "代币") + " 授权！为防未回传哈希的退币交易稍后上链，请先 approve(0) 归零后再解锁！"
            }, 409);
          }
          toDeleteStates.push(id);
          if (isTx(st.depositTx)) depositTxsToClean.push(low(st.depositTx));
        } else {
          // 非 V2 传统通道（Astra W3）：严格要求 latest === pending === vaultNonceBefore！
          if (!userRejected && !(forceAudit && (nowMs - (Number(st.broadcastingAt || st.lockedAt) || 0)) >= 30000)) {
            return J({ ok: false, code: "BROADCAST_UNCERTAIN", error: "🚨 非 V2 退币已进入广播阶段，请等待 30 秒后点「链上查核解锁」或贴哈希核销！" }, 409);
          }
          if (!Number.isInteger(st.vaultNonceBefore)) {
            return J({ ok: false, code: "BROADCAST_UNCERTAIN", error: "🚨 缺少广播前专户 Nonce 快照，严禁自动解锁！" }, 409);
          }
          let nInfo;
          try { nInfo = await ensureVaultNoncesRf(); } catch (e) {
            return J({ ok: false, error: "读链核验专户 Nonce 失败，请 3 秒后重试" }, 502);
          }
          if (nInfo.pending !== nInfo.latest) {
            return J({ ok: false, code: "TX_STILL_PENDING", error: "🚨 专户链上 pending/latest nonce 不一致（pending=" + nInfo.pending + " !== latest=" + nInfo.latest + "），严禁解锁！" }, 409);
          }
          if (nInfo.latest !== st.vaultNonceBefore) {
            return J({ ok: false, code: "NONCE_ADVANCED", error: "🚨 专户链上 Nonce（#" + nInfo.latest + "）与广播前快照（#" + st.vaultNonceBefore + "）不一致，严禁解锁重发，请到账本核实后贴哈希核销！" }, 409);
          }
          toDeleteStates.push(id);
          if (isTx(st.depositTx)) depositTxsToClean.push(low(st.depositTx));
        }
      }
    }

    let changedBl = false;
    for (const id of ids) {
      const cur = batchLocks[id];
      if (cur && (!tok || cur.lockToken === tok)) {
        delete batchLocks[id];
        changedBl = true;
      }
    }
    const cleanOps = [
      ...toDeleteStates.map((id) => kv.delete(K_RF_STATE + id)),
      ...toDeleteStates.map((id) => kv.delete(K_RF_LOCK_EN + id).catch(() => {})),
      ...depositTxsToClean.map((tx) => kv.delete(K_RF_LOCK_TX + tx).catch(() => {}))
    ];
    if (changedBl) cleanOps.push(kv.put(K_RF_BATCH_LOCKS, JSON.stringify(batchLocks)));
    await Promise.all(cleanOps);
    if (toDeleteStates.length) await pruneRfBroadcastIndex(kv, toDeleteStates).catch(() => {});
    return J({ ok: true, released: toDeleteStates.length, releasedIds: toDeleteStates });
  }

  // 4.16 一键批量退款链上回执核销（严格重构已消费额 + V2 OrderTransferred 核验 + 永久 K_RF_STATE + 409 冲突阻断）
  if (act === "batch_refund_entries") {
    const rsLkBrf = await checkResyncLockBusy(kv);
    if (!rsLkBrf.ok) return J({ ok: false, error: rsLkBrf.error }, 503);
    if (rsLkBrf.busy) return J({ ok: false, code: "RESYNC_IN_PROGRESS", error: rsLkBrf.error }, 409);
    const refundTx = low(b.refundTx || b.tx || "");
    const rawIds = Array.isArray(b.entryIds) ? b.entryIds : [];
    const ids = [...new Set(rawIds.map((x) => String(x || "").trim()).filter(Boolean))];
    if (!isTx(refundTx) || !ids.length || ids.length > BATCH_MAX_ANY) {
      return J({ ok: false, error: "缺少合法退币交易号或份额列表（单批 1–" + BATCH_MAX_ANY + " 笔）" }, 400);
    }
    if (!isAddr(cfg.vault)) return J({ ok: false, error: "尚未绑定专户地址" }, 400);

    const [prevTxRes, rfTxUseBrRes, payTxUseChk, payLegacyChk, payLedChk, payBcBrChk] = await Promise.all([
      kvGetTextStrict(kv, "lpmatch:rftx:" + refundTx, "退款交易防重键"),
      kvGetJsonStrict(kv, K_RF_TX_USE + refundTx, "退款交易消费键"),
      kvGetJsonStrict(kv, K_PAY_TX_USE + refundTx, "打款交易消费键"),
      kvGetTextStrict(kv, "lpmatch:ptx:" + refundTx, "历史打款交易键"),
      loadPayLedgerStrict(kv),
      loadPendingPayBroadcasts(kv).catch(() => null)
    ]);
    if (!prevTxRes.ok || !rfTxUseBrRes.ok || !payTxUseChk.ok || !payLegacyChk.ok || !payLedChk.ok || payBcBrChk === null) {
      return J({ ok: false, error: (prevTxRes.error || rfTxUseBrRes.error || payTxUseChk.error || payLegacyChk.error || payLedChk.error || "在途打款广播索引读取失败") }, 503);
    }
    if (isTxUsedInPayoutLedger(refundTx, payLedChk, payTxUseChk.data, payLegacyChk.data) || payBcBrChk.some((x) => x && isTx(x.payTx) && low(x.payTx) === refundTx)) {
      return J({ ok: false, code: "PAYOUT_TX_REPLAY", error: "🚨 跨账本防重放拦截：该交易哈希已用于分红/本金打款（或在途广播），严禁拿打款交易核销发车前退款！" }, 400);
    }
    const prevRfTxUseBr = (!rfTxUseBrRes.missing && rfTxUseBrRes.data && typeof rfTxUseBrRes.data === "object") ? rfTxUseBrRes.data : null;
    const prevTxRaw = prevTxRes.data;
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
    const [btResBr, enResBr, pyResBr, rfLedBr, blResBr, batchLocksBrR, rfStatesBrR] = await Promise.all([
      kvGetArrayStrict(kv, K_BATCHES, "期次表"),
      kvGetArrayStrict(kv, K_ENTRIES, "份额表"),
      kvGetArrayStrict(kv, K_PAYOUTS, "打款表"),
      loadRfLedgerStrict(kv),
      loadBlacklistMapStrict(kv),
      loadBatchLocksStrict(kv, nowMsStart),
      loadRfStatesStrict(kv, ids)
    ]);
    if (!btResBr.ok || !enResBr.ok || !pyResBr.ok || !rfLedBr.ok || !blResBr.ok || !batchLocksBrR.ok || !rfStatesBrR.ok) {
      return J({ ok: false, error: btResBr.error || enResBr.error || pyResBr.error || rfLedBr.error || blResBr.error || batchLocksBrR.error || rfStatesBrR.error }, 503);
    }
    const batches = btResBr.data;
    let entries = enResBr.data;
    const payoutsBr = pyResBr.data;
    const rfLedger = rfLedBr;
    const blMap = blResBr.map;
    const batchLocks = batchLocksBrR.map;
    const rfStatesBr = rfStatesBrR.map;
    try {
      const mg = await mergePendingEntries(kv, batches, entries, null, cfg);
      entries = mg.entries;
    } catch (e) {}
    const recBatch = reconcileEntriesWithRefundLedger(entries, rfLedger);
    entries = recBatch.entries;
    const prcBr = reconcileWithPayLedger(entries, payoutsBr, payLedChk, null, rfLedger);
    entries = prcBr.entries;
    const conflictUsersBr = new Set((prcBr.conflicts || []).map((c) => c && low(c.user)).filter(Boolean));
    const hasGlobalConflictBr = (prcBr.conflicts || []).some((c) => c && !c.user);

    let rc = null, blk = null, rfTxObj = null;
    try {
      [rc, rfTxObj] = await Promise.all([
        rpc("eth_getTransactionReceipt", [refundTx]),
        rpc("eth_getTransactionByHash", [refundTx])
      ]);
      if (rc && rc.status === "0x1" && rc.blockNumber) blk = await rpc("eth_getBlockByNumber", [rc.blockNumber, false]);
    } catch (e) {
      return J({ ok: false, error: "读链核验批量退币交易及区块时间失败，请 3 秒后重试（不会重复发币）" }, 502);
    }
    if (!rc || rc.status !== "0x1") return J({ ok: false, error: "链上未确认该笔批量退币交易成功" }, 400);
    if (!rfTxObj || typeof rfTxObj !== "object") {
      return J({ ok: false, code: "TX_OBJ_MISSING", error: "读链缺少完整退币交易对象（无法核验发送方），请 3 秒后重试！" }, 502);
    }
    if (low(rfTxObj.from) !== low(cfg.vault)) {
      return J({ ok: false, code: "TX_NOT_FROM_VAULT", error: "🚨 该笔批量退币交易发送方不是官方专户，拒绝核销！" }, 409);
    }
    const refundBlockAtMs = (blk && blk.timestamp) ? parseInt(blk.timestamp, 16) * 1000 : 0;
    if (!(refundBlockAtMs > 0)) {
      return J({ ok: false, code: "BLOCK_TIME_MISSING", error: "读链获取批量退币区块时间失败，为防误用历史旧交易已暂停核销，请 3 秒后重试！" }, 502);
    }
    let lockedV2BatchRf = "";
    for (const id of ids) {
      const s = rfStatesBr[id];
      if (s && isRfLockBlocking(s, nowMsStart) && (s.channel === "v2" || isAddr(s.batchSenderV2))) {
        const expV2 = low(s.contractAddr || s.batchSenderV2);
        if (expV2 && low(rfTxObj.to) !== expV2) {
          return J({ ok: false, code: "CHANNEL_MISMATCH", error: "🚨 份额 " + id + " 已锁定 V2 防重合约（" + expV2 + "），严禁以非 V2 交易核销！" }, 409);
        }
        if (expV2) lockedV2BatchRf = expV2;
      }
    }
    const verifyV2BatchRfAddr = lockedV2BatchRf || (isAddr(cfg.batchSenderV2) ? low(cfg.batchSenderV2) : "");
    const usedV2BatchTx = Boolean(verifyV2BatchRfAddr && low(rfTxObj.to) === verifyV2BatchRfAddr);

    const alreadySettled = [];
    const alreadySettledOther = [];
    const toSettle = [];
    let commonTok = "", commonSym = "", commonDec = 18;

    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      const en = entries.find((x) => x && x.id === id);
      if (!en) return J({ ok: false, error: "找不到份额 " + id }, 404);
      const rfSt = rfStatesBr[id];
      const doneRec = (rfSt && rfSt.state === "refunded") ? rfSt : (rfLedger.byEntry && rfLedger.byEntry[id]);
      if (en.status === "refunded" || doneRec) {
        const doneTx = low((doneRec && doneRec.refundTx) || en.returnTx || "");
        if (doneTx === refundTx) { alreadySettled.push(id); continue; }
        alreadySettledOther.push({ entryId: id, existingRefundTx: doneTx, expectedRefundTx: refundTx });
        continue;
      }
      const alreadyBcSameTx = Boolean(rfSt && rfSt.state === "broadcasted" && isTx(rfSt.refundTx) && low(rfSt.refundTx) === refundTx);
      let flaggedDisputeHold = false;
      let flaggedBlacklist = false;
      let blReasonItem = "";
      if (en.disputeHold) {
        if (!alreadyBcSameTx) {
          return J({ ok: false, code: "DISPUTE_HOLD", error: "⏸ 争议暂缓拦截：份额 " + id + " 已挂起先不退，禁止批量核销！" }, 409);
        }
        flaggedDisputeHold = true;
      }
      if (rfSt && rfSt.state === "broadcasted" && isTx(rfSt.refundTx) && low(rfSt.refundTx) !== refundTx && !usedV2BatchTx) {
        const repRfB = await verifyReplacedBroadcastTx(cfg.vault, rfSt.refundTx, refundTx, rc, Number.isInteger(rfSt.verifiedTxNonce) ? rfSt.verifiedTxNonce : null, rfSt.vaultNonceBefore);
        if (!repRfB.ok) {
          return J({ ok: false, code: "BROADCAST_TX_MISMATCH", error: "🚨 份额 " + id + " 已绑定广播退币交易 " + rfSt.refundTx.slice(0, 14) + "…，未证实同 nonce 替换（" + repRfB.reason + "），拒绝改绑！" }, 409);
        }
      }
      if (en.status !== "queued" && en.status !== "refund_requested") {
        return J({ ok: false, error: "份额 " + id + " 状态不可退（" + en.status + "）" }, 400);
      }
      const ta = low(en.tokenAddr);
      if (!commonTok) { commonTok = ta; commonSym = en.tokenSym; commonDec = Number(en.tokenDec) || 18; }
      else if (ta !== commonTok) return J({ ok: false, error: "同一批次必须为相同币种" }, 400);

      const bl = getRefundBlockInfo(en.user, blMap);
      let targetTo = alreadyBcSameTx && isAddr(rfSt.refundTo) ? low(rfSt.refundTo) : low(en.user);
      let isRedir = targetTo !== low(en.user), redirTk = "";
      if (bl) {
        const hasSafe = Boolean(bl.kind === "stolen" && isAddr(bl.safeRefundTo) && low(bl.safeRefundTo) !== low(en.user) && !getRefundBlockInfo(bl.safeRefundTo, blMap));
        if (alreadyBcSameTx) {
          flaggedBlacklist = !hasSafe || targetTo !== low(bl.safeRefundTo);
          blReasonItem = String(bl.reason || "广播后已列入防盗黑名单");
          if (hasSafe && targetTo === low(bl.safeRefundTo)) {
            isRedir = true;
            redirTk = String(bl.safeRefundTicket || bl.ticketId || "");
          }
        } else {
          if (!hasSafe) {
            return J({ ok: false, code: "BLACKLISTED_ADDR", error: "🚨 安全拦截：份额 " + id + " 在防盗黑名单中且无核实安全新地址，严禁核销！" }, 403);
          }
          targetTo = low(bl.safeRefundTo);
          isRedir = true;
          redirTk = String(bl.safeRefundTicket || bl.ticketId || "");
        }
      }
      toSettle.push({ en, targetTo, isRedir, redirTk, orderId: refundOrderId(en.id), flaggedBlacklist, flaggedDisputeHold, blReason: blReasonItem });
    }

    if (!toSettle.length) {
      // Astra B11 + R7 B14：全量自愈共用 backfillRfLedgerFromStates 补齐 byEntry + byTx + recent 并同步 K_RF_TX_USE！
      let healed = false;
      const needHealLedger = backfillRfLedgerFromStates(rfLedger, refundTx, alreadySettled, rfStatesBr);
      const recHealAfter = reconcileEntriesWithRefundLedger(entries, rfLedger);
      entries = recHealAfter.entries;
      const rebuiltHeal = computeRfTxUsedByTo(refundTx, "", rfLedger, prevBatchRec, rfStatesBr, prevRfTxUseBr);
      const prevRecIds = (prevBatchRec && Array.isArray(prevBatchRec.entryIds)) ? prevBatchRec.entryIds : [];
      const needHealEntries = recBatch.fixed > 0 || recHealAfter.fixed > 0;
      const needHealRftx = alreadySettled.length > 0 && (
        !prevBatchRec || !prevRfTxUseBr ||
        alreadySettled.some((id) => !prevRecIds.includes(id)) ||
        alreadySettled.some((id) => prevRfTxUseBr && prevRfTxUseBr.records && prevRfTxUseBr.records[id] && prevRfTxUseBr.records[id].status !== "committed") ||
        needHealLedger
      );
      const needHealLocks = alreadySettled.some((id) => Boolean(batchLocks[id]) || (rfStatesBr[id] && rfStatesBr[id].state !== "refunded"));
      if (alreadySettled.length > 0 && (needHealLedger || needHealEntries || needHealRftx || needHealLocks)) {
        const healFails = [];
        const healOps = [];
        if (needHealLedger) {
          if (Array.isArray(rfLedger.recent) && rfLedger.recent.length > 1000) rfLedger.recent = rfLedger.recent.slice(0, 1000);
          healOps.push(kv.put(K_RF_LEDGER, JSON.stringify(rfLedger)).catch((e) => { healFails.push("rf_ledger:" + ((e && e.message) || e)); }));
        }
        if (needHealEntries) {
          const chainHeal = isAddr(cfg.vault) ? await readVaultChain(cfg.vault).catch(() => null) : null;
          const obHealBr = await loadPendingVaultObligationsStrict(kv, payoutsBr, { allowDegradedRebalance: true });
          const rebHeal = rebalanceQueuedAil(batches, entries, chainHeal, cfg, buildRebalanceOpts(obHealBr.ok ? obHealBr.payouts : payoutsBr, rfLedger, obHealBr.ok ? obHealBr.prepStatesMap : null, 0n, { balanceUnavailable: !obHealBr.ok || obHealBr.balanceUnavailable }));
          healOps.push(kv.put(K_ENTRIES, JSON.stringify(trimEntries(rebHeal.entries, obHealBr.ok ? obHealBr.pendingExitEntryIds : null))).catch((e) => { healFails.push("entries:" + ((e && e.message) || e)); }));
        }
        if (needHealRftx) {
          const rebuiltIds = [...new Set([...prevRecIds, ...alreadySettled, ...rebuiltHeal.entryIds])];
          const rebuiltUsedByToStr = {};
          for (const [k, v] of Object.entries(rebuiltHeal.usedByTo)) rebuiltUsedByToStr[k] = v.toString();
          let hTok = (prevBatchRec && prevBatchRec.tokenAddr) || (prevRfTxUseBr && prevRfTxUseBr.tokenAddr) || "";
          let hSym = (prevBatchRec && prevBatchRec.tokenSym) || (prevRfTxUseBr && prevRfTxUseBr.tokenSym) || "";
          const healRfUseRecords = { ...((prevRfTxUseBr && prevRfTxUseBr.records) || {}) };
          for (const id of alreadySettled) {
            const rec = (rfLedger.byEntry && rfLedger.byEntry[id]) || rfStatesBr[id];
            if (rec) {
              if (!hTok && rec.tokenAddr) hTok = low(rec.tokenAddr);
              if (!hSym && rec.tokenSym) hSym = rec.tokenSym;
              healRfUseRecords[id] = { to: low(rec.refundedTo || rec.refundTo || rec.user), refundedWei: String(rec.refundedWei || rec.amtWei || "0"), orderId: rec.orderId || refundOrderId(id), status: "committed", at: rec.at || Date.now() };
            }
          }
          healOps.push(kv.put(K_RF_TX_USE + refundTx, JSON.stringify({ refundTx, tokenAddr: hTok, tokenSym: hSym, records: healRfUseRecords, updatedAt: Date.now() })).catch((e) => { healFails.push("rf_tx_use:" + ((e && e.message) || e)); }));
          healOps.push(kv.put("lpmatch:rftx:" + refundTx, JSON.stringify({
            batch: true, refundTx, tokenAddr: hTok, tokenSym: hSym,
            entryIds: rebuiltIds, usedByTo: rebuiltUsedByToStr, updatedAt: Date.now()
          })).catch((e) => { healFails.push("rftx:" + ((e && e.message) || e)); }));
        }
        for (const id of alreadySettled) {
          const rec = (rfLedger.byEntry && rfLedger.byEntry[id]) || rfStatesBr[id];
          if (rec && (!rfStatesBr[id] || rfStatesBr[id].state !== "refunded")) {
            healOps.push(kv.put(K_RF_STATE + id, JSON.stringify({ ...rec, v: 2, state: "refunded", orderId: refundOrderId(id) })).catch((e) => { healFails.push("rf_st:" + id + ":" + ((e && e.message) || e)); }));
          }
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
          await Promise.all([
            kv.put(K_RF_BATCH_LOCKS, JSON.stringify(batchLocks)).catch(() => {}),
            ...alreadySettled.map((id) => kv.delete(K_RF_LOCK_EN + id).catch(() => {})),
            pruneRfBroadcastIndex(kv, alreadySettled).catch(() => {})
          ]);
        }
        healed = true;
      }
      // Astra B4：若存在已被其它交易核销的份额，绝不返回 ok:true 让前端删草稿，必须返回 409 hasConflicts:true！
      if (alreadySettledOther.length) {
        return J({
          ok: false,
          hasConflicts: true,
          ledgerCommitted: alreadySettled.length > 0,
          healed,
          settledCount: 0,
          alreadySettledCount: alreadySettled.length,
          alreadySettledSameTx: alreadySettled,
          alreadySettledOther: alreadySettledOther.length,
          conflicts: alreadySettledOther,
          refundTx,
          settledIds: [],
          error: "🚨 检测到 " + alreadySettledOther.length + " 笔份额已由其它退币交易核销（疑似重复退款冲突），已保留草稿请立即核对链上账本！"
        }, 409);
      }
      return J({ ok: true, healed, settledCount: 0, alreadySettledCount: alreadySettled.length, alreadySettledSameTx: alreadySettled, refundTx, settledIds: [] });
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

    // 逐笔校验可退上限与时间序 + 按实际收款地址汇总所需转账总额
    const needByTo = {};
    const pendingByDepTx = {};
    const pendingByReinvKey = {};
    const settledCaps = [];
    for (const item of toSettle) {
      const en = item.en;
      if (hasGlobalConflictBr || conflictUsersBr.has(low(en.user))) {
        return J({ ok: false, code: "LEDGER_CONFLICT", error: "🚨 账本对账冲突拦截：份额 " + en.id + " 所属账户存在未对账差异，禁止批量核销退款！" }, 409);
      }
      const reqWei = toBi(en.amtWei);
      const txL = low(en.depositTx);
      let onChainDepositWei = 0n;
      let activeOrExitedSameTxWei = 0n;
      let kvRefundedSameTxWei = 0n;
      let depAtMs = Number(en.depositAt) || 0;
      let reinvKey = "";
      if (isTx(txL)) {
        const drc = depRcMap[txL];
        if (!drc || drc.status !== "0x1") return J({ ok: false, error: "份额 " + en.id + " 的原始入场交易在链上未成功" }, 400);
        onChainDepositWei = sumTransfer(drc, en.tokenAddr, en.user, cfg.vault);
        if (onChainDepositWei <= 0n) return J({ ok: false, error: "份额 " + en.id + " 在链上未核验到转入专户实收" }, 400);
        const uSame = sameTxUsageOf(en, entries, rfLedger);
        activeOrExitedSameTxWei = uSame.activeOrExitedSameTxWei;
        kvRefundedSameTxWei = uSame.kvRefundedSameTxWei;
      } else {
        const rv = await verifyReinvestSource(kv, en, entries, payoutsBr, rfLedger, payLedChk);
        if (!rv.ok) return J({ ok: false, code: rv.code || "NO_REINVEST_REC", error: "份额 " + en.id + "：" + rv.error }, rv.status || 400);
        onChainDepositWei = rv.onChainDepositWei;
        activeOrExitedSameTxWei = rv.activeOrExitedSameTxWei;
        kvRefundedSameTxWei = rv.kvRefundedSameTxWei;
        depAtMs = rv.depositAtMs || depAtMs;
        reinvKey = rv.reinvKey;
      }
      const cap = computeRefundCap({
        onChainDepositWei,
        activeOrExitedSameTxWei,
        kvRefundedSameTxWei,
        unrecordedOutWei: 0n
      });
      const cumSrc = isTx(txL)
        ? ((pendingByDepTx[txL] || 0n) + reqWei)
        : ((pendingByReinvKey[reinvKey] || 0n) + reqWei);
      if (cumSrc > cap.maxRefundableWei) {
        return J({ ok: false, code: "OVER_CAP", error: "份额 " + en.id + " 同来源累计退回超出权威实收可退上限！" }, 400);
      }
      if (isTx(txL)) pendingByDepTx[txL] = cumSrc;
      else if (reinvKey) pendingByReinvKey[reinvKey] = cumSrc;
      const val = validateRefundSettlement({
        reqWei,
        backWei: reqWei,
        maxRefundableWei: cap.maxRefundableWei,
        depositAtMs: depAtMs,
        refundBlockAtMs
      });
      if (!val.ok) return J({ ok: false, error: "份额 " + en.id + " 核验失败：" + val.error }, 400);
      settledCaps.push({ item, reqWei, cap });
      needByTo[item.targetTo] = (needByTo[item.targetTo] || 0n) + reqWei;
    }

    // V2 合约回执精准逐单绑定 OrderTransferred 严格 1:1 全集合核验（Astra R7 B14：废除 allowSubset，从 toSettle ∪ alreadySettled ∪ K_RF_TX_USE 构建完整原交易订单集合！）
    if (usedV2BatchTx) {
      const v2MapBr = new Map();
      for (const sc of settledCaps) {
        v2MapBr.set(sc.item.en.id, { id: sc.item.en.id, orderId: sc.item.orderId, to: sc.item.targetTo, amtWei: sc.reqWei });
      }
      for (const sid of alreadySettled) {
        if (v2MapBr.has(sid)) continue;
        const sRec = (rfStatesBr[sid] && rfStatesBr[sid].state === "refunded") ? rfStatesBr[sid] : (rfLedger.byEntry && rfLedger.byEntry[sid]);
        if (sRec) {
          v2MapBr.set(sid, { id: sid, orderId: sRec.orderId || refundOrderId(sid), to: low(sRec.refundedTo || sRec.refundTo || sRec.user), amtWei: toBi(sRec.refundedWei || sRec.amtWei || "0") });
        }
      }
      if (prevRfTxUseBr && prevRfTxUseBr.records && typeof prevRfTxUseBr.records === "object") {
        for (const [eid, r] of Object.entries(prevRfTxUseBr.records)) {
          if (!r || v2MapBr.has(eid)) continue;
          v2MapBr.set(eid, { id: eid, orderId: r.orderId || refundOrderId(eid), to: low(r.to || r.refundedTo), amtWei: toBi(r.refundedWei || r.amtWei || "0") });
        }
      }
      const v2EvBr = verifyV2OrderTransferredLogs(rc, verifyV2BatchRfAddr, cfg.vault, commonTok, Array.from(v2MapBr.values()));
      if (!v2EvBr.ok) {
        return J({ ok: false, code: "V2_ORDER_LOG_MISMATCH", error: "🚨 " + v2EvBr.error }, 400);
      }
    }

    // Astra B4 + R7 B12 + R8 B3 + R9 W1：对称 computePayTxUsedByTo —— 允许本次待核销项排除自身完全匹配的 committing 占位实现原交易失败续跑，V2 记录强制四元组匹配！
    const selfMatchBr = {};
    for (const sc of settledCaps) {
      selfMatchBr[sc.item.en.id] = { to: sc.item.targetTo, wei: sc.reqWei, orderId: sc.item.orderId, requireOrderId: usedV2BatchTx };
    }
    const rebuiltAuth = computeRfTxUsedByTo(refundTx, commonTok, rfLedger, prevBatchRec, rfStatesBr, prevRfTxUseBr, selfMatchBr);
    const nextUsedByTo = {};
    for (const [k, v] of Object.entries(rebuiltAuth.usedByTo)) nextUsedByTo[k] = v.toString();
    for (const [toAddr, needWei] of Object.entries(needByTo)) {
      const sentWei = sumTransfer(rc, commonTok, cfg.vault, toAddr);
      const alreadyUsed = rebuiltAuth.usedByTo[toAddr] || 0n;
      if (sentWei < alreadyUsed + needWei) {
        return J({
          ok: false,
          error: "链上回执金额不足：专户向 " + toAddr + " 实转 " + toDec(sentWei, commonDec) + " " + commonSym +
            "，低于本次需核销额（含权威已用 " + toDec(alreadyUsed + needWei, commonDec) + " " + commonSym + "）"
        }, 400);
      }
      nextUsedByTo[toAddr] = (alreadyUsed + needWei).toString();
    }

    // 全部核验通过：写入永久 K_RF_STATE[refunded] + 永久 rfLedger + 派生视图
    const nowMs = Date.now();
    const settledIds = [];
    const inboxJobs = [];
    const prevIds = [...new Set([...((prevBatchRec && Array.isArray(prevBatchRec.entryIds)) ? prevBatchRec.entryIds : []), ...rebuiltAuth.entryIds, ...alreadySettled])];
    const doneStateWrites = [];
    const depositTxsDone = [];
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
      if (item.flaggedBlacklist) en.flaggedBlacklist = true;
      if (item.flaggedDisputeHold) en.flaggedDisputeHold = true;

      const txL = low(en.depositTx);
      const doneEnRec = {
        entryId: en.id,
        orderId: item.orderId,
        rootEntryId: en.rootEntryId || en.id,
        ...(en.reinvestId ? { reinvestId: en.reinvestId } : {}),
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
        batchRefund: true,
        ...(item.flaggedBlacklist ? { flaggedBlacklist: true, blReason: item.blReason } : {}),
        ...(item.flaggedDisputeHold ? { flaggedDisputeHold: true } : {})
      };
      rfLedger.byEntry[en.id] = doneEnRec;
      rfLedger.recent.unshift(doneEnRec);
      doneStateWrites.push({ id: en.id, rec: { ...doneEnRec, v: 2, state: "refunded" } });
      delete batchLocks[en.id];
      if (isTx(txL)) depositTxsDone.push(txL);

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
    // 混合重试自愈（Astra B11 + R7 B14）：共用 backfillRfLedgerFromStates 完整补齐 byEntry + byTx + recent，绝不漏计来源已退总额！
    backfillRfLedgerFromStates(rfLedger, refundTx, alreadySettled, rfStatesBr);
    const nextRfTxUseRecordsBr = { ...((prevRfTxUseBr && prevRfTxUseBr.records) || {}) };
    for (const sc of settledCaps) {
      nextRfTxUseRecordsBr[sc.item.en.id] = { to: sc.item.targetTo, refundedWei: sc.reqWei.toString(), orderId: sc.item.orderId, status: "committing", at: nowMs };
    }
    for (const sid of alreadySettled) {
      delete batchLocks[sid];
      const recPrev = (rfLedger.byEntry && rfLedger.byEntry[sid]) || (rfStatesBr[sid] && rfStatesBr[sid].state === "refunded" ? rfStatesBr[sid] : null);
      if (recPrev) {
        nextRfTxUseRecordsBr[sid] = { to: low(recPrev.refundedTo || recPrev.refundTo || recPrev.user), refundedWei: String(recPrev.refundedWei || recPrev.amtWei || "0"), orderId: recPrev.orderId || refundOrderId(sid), status: "committed", at: recPrev.at || nowMs };
        if (!rfStatesBr[sid] || rfStatesBr[sid].state !== "refunded") {
          doneStateWrites.push({ id: sid, rec: { ...recPrev, v: 2, state: "refunded", orderId: recPrev.orderId || refundOrderId(sid) } });
        }
      }
    }
    entries = reconcileEntriesWithRefundLedger(entries, rfLedger).entries;

    if (rfLedger.recent.length > 1000) rfLedger.recent = rfLedger.recent.slice(0, 1000);
    const nextBatchRec = {
      batch: true,
      refundTx,
      tokenAddr: commonTok,
      tokenSym: commonSym,
      entryIds: prevIds,
      usedByTo: nextUsedByTo,
      updatedAt: nowMs
    };

    const chain = isAddr(cfg.vault) ? await readVaultChain(cfg.vault).catch(() => null) : null;
    const obBr = await loadPendingVaultObligationsStrict(kv, payoutsBr, { allowDegradedRebalance: true });
    const reb = rebalanceQueuedAil(batches, entries, chain, cfg, buildRebalanceOpts(obBr.ok ? obBr.payouts : payoutsBr, rfLedger, obBr.ok ? obBr.prepStatesMap : null, 0n, { balanceUnavailable: !obBr.ok || obBr.balanceUnavailable }));

    // 1) 权威落盘顺序（Astra R7 B12 + R8 B3 对称 K_PAY_TX_USE）：
    //    1a) 先写 K_RF_TX_USE=committing 交易消费权威占位键；1b) 写逐笔 K_RF_STATE[refunded]；1c) 写永久 K_RF_LEDGER；2) 派生同步时明确晋升 K_RF_TX_USE 为 committed！
    await kv.put(K_RF_TX_USE + refundTx, JSON.stringify({ refundTx, tokenAddr: commonTok, tokenSym: commonSym, records: nextRfTxUseRecordsBr, updatedAt: nowMs }));
    const rfStFails = [];
    await Promise.all(doneStateWrites.map((w) => kvPutAgain(kv, K_RF_STATE + w.id, JSON.stringify(w.rec)).catch((e) => { rfStFails.push("rf_st:" + w.id + ":" + ((e && e.message) || e)); })));
    if (rfStFails.length) {
      return J({ ok: false, partialSync: true, refundTx, error: "⚠️ 逐笔退款权威键写入超时（" + rfStFails.join("; ") + "），请用同一交易号重试核销，绝不重发！" }, 503);
    }
    await kv.put(K_RF_LEDGER, JSON.stringify(rfLedger));
    const flaggedRfItems = settledCaps.filter((sc) => sc.item.flaggedBlacklist || sc.item.flaggedDisputeHold);
    if (flaggedRfItems.length > 0) {
      try {
        await alertOwner(env, kv, "lpmatch:rfpostflag:" + refundTx.slice(0, 14), 1800, "🚨 紧急审计：批量退款核销交易 " + refundTx + " 包含 " + flaggedRfItems.length + " 笔广播后被拉黑/挂争议的份额（" + flaggedRfItems.map((x) => x.item.en.id).join("、") + "），已按链上事实如实记账并标审计！", "#/lpmatch/admin", false);
      } catch (e) {}
    }

    // 2) 同步写入派生视图（K_RF_TX_USE 晋升 committed + K_ENTRIES + lpmatch:rftx:）
    const committedRfTxUseRecordsBr = { ...nextRfTxUseRecordsBr };
    for (const sc of settledCaps) {
      if (committedRfTxUseRecordsBr[sc.item.en.id]) {
        committedRfTxUseRecordsBr[sc.item.en.id] = { ...committedRfTxUseRecordsBr[sc.item.en.id], status: "committed" };
      }
    }
    const syncFails = [];
    await Promise.all([
      kvPutAgain(kv, K_RF_TX_USE + refundTx, JSON.stringify({ refundTx, tokenAddr: commonTok, tokenSym: commonSym, records: committedRfTxUseRecordsBr, updatedAt: nowMs })).catch((e) => { syncFails.push("rf_tx_use:" + ((e && e.message) || e)); }),
      kv.put(K_ENTRIES, JSON.stringify(trimEntries(reb.entries, obBr.ok ? obBr.pendingExitEntryIds : null))).catch((e) => { syncFails.push("entries:" + ((e && e.message) || e)); }),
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

    // 3) 全部落盘后清理临时锁与广播恢复索引（保留永久 K_RF_STATE[refunded]）
    const allSettledNow = settledIds.concat(alreadySettled);
    await Promise.all([
      kv.put(K_RF_BATCH_LOCKS, JSON.stringify(batchLocks)).catch(() => {}),
      ...allSettledNow.map((id) => kv.delete(K_RF_LOCK_EN + id).catch(() => {})),
      ...depositTxsDone.map((tx) => kv.delete(K_RF_LOCK_TX + tx).catch(() => {})),
      pruneRfBroadcastIndex(kv, allSettledNow).catch(() => {})
    ]);

    if (inboxJobs.length > 0) {
      await fireInboxBg(runBg, kv, inboxJobs.map((j) => [j.to, j.msg]));
    }
    if (alreadySettledOther.length > 0) {
      return J({
        ok: false,
        hasConflicts: true,
        ledgerCommitted: true,
        settledCount: settledIds.length,
        alreadySettledCount: alreadySettled.length,
        alreadySettledSameTx: alreadySettled,
        alreadySettledOther: alreadySettledOther.length,
        conflicts: alreadySettledOther,
        refundTx,
        settledIds,
        error: "⚠️ 本批 " + settledIds.length + " 笔已核销，但有 " + alreadySettledOther.length + " 笔曾由其它交易核销（疑似重复退款冲突），已保留草稿请核对账本！"
      }, 409);
    }
    return J({
      ok: true,
      settledCount: settledIds.length,
      alreadySettledCount: alreadySettled.length,
      alreadySettledSameTx: alreadySettled,
      conflicts: [],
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

    const [btHoldR, enHoldR, rfLedHoldR, rfStHoldR] = await Promise.all([
      kvGetArrayStrict(kv, K_BATCHES, "期次表"),
      kvGetArrayStrict(kv, K_ENTRIES, "份额表"),
      loadRfLedgerStrict(kv),
      kvGetJsonStrict(kv, K_RF_STATE + entryId, "单笔退款权威状态")
    ]);
    if (!btHoldR.ok || !enHoldR.ok || !rfLedHoldR.ok || !rfStHoldR.ok) {
      return J({ ok: false, error: btHoldR.error || enHoldR.error || rfLedHoldR.error || rfStHoldR.error }, 503);
    }
    const batches = btHoldR.data;
    let entries = enHoldR.data;
    const rfLedger = rfLedHoldR;
    const rfStHold = rfStHoldR.data;
    try {
      const mg = await mergePendingEntries(kv, batches, entries, null, cfg);
      entries = mg.entries;
    } catch (e) {}
    entries = reconcileEntriesWithRefundLedger(entries, rfLedger).entries;

    const en = entries.find((x) => x && x.id === entryId);
    if (!en) return J({ ok: false, error: "找不到这笔份额" }, 404);
    if (en.status === "refunded" || (rfStHold && rfStHold.state === "refunded")) return J({ ok: false, error: "该份额已完成退款，无法挂起" }, 400);

    if (hold) {
      // Fable R10 W3：所属期次处于发车冻结或 executing 期间禁止对计划内份额挂争议，防中途打断发车核销！
      const enBtHold = batches.find((x) => x && x.id === en.batchId);
      if (enBtHold && isBatchLaunchPlanActive(enBtHold, Date.now())) {
        return J({ ok: false, code: "BATCH_LAUNCH_LOCKED", batchId: enBtHold.id, error: "🚀 该份额所属期次 " + enBtHold.id + " 正处于发车冻结/执行期，暂不可挂争议暂缓，请等待发车核销完成或计划解除后再操作！" }, 409);
      }
      // Fable R7 W3 + Astra R7 B15：已进入广播阶段（broadcasting/broadcasted）的份额严禁挂争议，尚未广播（acquired）的锁立即撤销！
      if (rfStHold && (rfStHold.state === "broadcasting" || rfStHold.state === "broadcasted")) {
        return J({ ok: false, code: "REFUND_IN_FLIGHT", state: rfStHold.state, refundTx: rfStHold.refundTx || "", error: "🚨 该份额已进入退币广播阶段（" + rfStHold.state + "），严禁此时挂争议阻断核销，请先核实链上交易结果！" }, 409);
      }
      en.disputeHold = {
        category: cat,
        label,
        reason: reason || "站长标记为争议订单，先暂缓不退，核实后再处理",
        ticketId,
        at: Date.now(),
        by: auth.by
      };
      const holdOps = [
        kv.put(K_ENTRIES, JSON.stringify(trimEntries(entries))),
        kv.delete(K_RF_LOCK_EN + en.id).catch(() => {})
      ];
      if (isTx(en.depositTx)) holdOps.push(kv.delete(K_RF_LOCK_TX + low(en.depositTx)).catch(() => {}));
      if (rfStHold && rfStHold.state === "acquired") {
        holdOps.push(kv.delete(K_RF_STATE + en.id).catch(() => {}));
        const blLkHold = await loadBatchLocksStrict(kv, Date.now());
        if (blLkHold.ok && blLkHold.map[en.id]) {
          delete blLkHold.map[en.id];
          holdOps.push(kv.put(K_RF_BATCH_LOCKS, JSON.stringify(blLkHold.map)).catch(() => {}));
        }
      }
      await Promise.all(holdOps);
    } else {
      delete en.disputeHold;
      await kv.put(K_ENTRIES, JSON.stringify(trimEntries(entries)));
    }
    return J({ ok: true, entry: en, hold });
  }

  // 4.18 单笔/批量发放分红/本金统一加逐笔独立互斥锁 + 权威防重、严苛 EIP-7702 与链上流水全量熔断（单批上限见 batchCapsOf：V2 合约 100 笔、旧合约 10 笔）
  if (act === "acquire_payout_locks") {
    const rsLkAq = await checkResyncLockBusy(kv);
    if (!rsLkAq.ok) return J({ ok: false, error: rsLkAq.error }, 503);
    if (rsLkAq.busy) return J({ ok: false, code: "RESYNC_IN_PROGRESS", error: rsLkAq.error }, 409);
    const legRsAq = await hasPendingLegacyResyncStrict(kv);
    if (!legRsAq.ok) return J({ ok: false, error: legRsAq.error }, 503);
    const rawIds = Array.isArray(b.payoutIds) ? b.payoutIds : [];
    const ids = [...new Set(rawIds.map((x) => String(x || "").trim()).filter(Boolean))];
    const maxPayChunk = batchCapsOf(cfg).payout;
    if (!ids.length || ids.length > maxPayChunk) {
      return J({ ok: false, error: "单批支持 1–" + maxPayChunk + " 笔待打款单（逐笔独立权威锁保护）" }, 400);
    }
    if (!isAddr(cfg.vault)) return J({ ok: false, error: "尚未绑定专户地址" }, 400);

    const nowMs = Date.now();
    const [enRes, pyRes, rfLedRes, payLedRes, blRes, stRes, nonceRes] = await Promise.all([
      kvGetArrayStrict(kv, K_ENTRIES, "份额表"),
      kvGetArrayStrict(kv, K_PAYOUTS, "打款表"),
      loadRfLedgerStrict(kv),
      loadPayLedgerStrict(kv),
      loadBlacklistMapStrict(kv),
      loadPayStatesStrict(kv, ids),
      loadPayNoncesStrict(kv, ids)
    ]);
    if (!enRes.ok || !pyRes.ok || !rfLedRes.ok || !payLedRes.ok || !blRes.ok || !stRes.ok || !nonceRes.ok) {
      return J({ ok: false, error: (enRes.error || pyRes.error || rfLedRes.error || payLedRes.error || blRes.error || stRes.error || nonceRes.error) }, 503);
    }
    let entries = enRes.data;
    const preBatchUsers = [...new Set(ids.map((id) => {
      const py = pyRes.data.find((x) => x && x.id === id);
      return py ? low(py.to) : "";
    }).filter(isAddr))];
    let prMeta;
    try {
      prMeta = await mergePendingPayoutReqs(kv, pyRes.data, { strict: true, withMeta: true, userAddrs: preBatchUsers });
    } catch (e) {
      return J({ ok: false, error: (e && e.message) || "待打款请求键枚举失败" }, 503);
    }
    let payouts = prMeta.payouts;
    let mergedReqIds = Array.isArray(prMeta.reqIds) ? prMeta.reqIds.slice() : [];
    const mergedMissingReqIds = new Set(prMeta.missingReqIds || []);
    const mergedUserItemsByUser = { ...(prMeta.userItemsByUser || {}) };

    // 若本批明确指定的单号仍不在 payouts 中（可能刚落盘但 KV list 尚未传播），直接按键读取 K_PAY_REQ + id 补全
    const directMissingIds = ids.filter((id) => !payouts.some((x) => x && x.id === id));
    if (directMissingIds.length) {
      const directResList = await Promise.all(directMissingIds.map((id) => kvGetJsonStrict(kv, K_PAY_REQ + id, "定向读取打款请求键 " + id)));
      const directExtras = [];
      for (let i = 0; i < directMissingIds.length; i++) {
        const dr = directResList[i];
        const did = directMissingIds[i];
        if (!dr.ok) return J({ ok: false, error: dr.error }, 503);
        if (dr.missing) continue;
        if (!dr.data || typeof dr.data !== "object" || Array.isArray(dr.data) || String(dr.data.id || "").trim() !== did) {
          return J({ ok: false, error: "独立请求键 " + did + " 数据结构损坏（已熔断）" }, 500);
        }
        directExtras.push(dr.data);
        mergedReqIds.push(did);
      }
      if (directExtras.length) {
        const directMerge = mergePayoutListsConflictSafe(payouts, directExtras, { allowBasePaidSupersedeExtraRequested: true });
        if (!directMerge.ok) return J({ ok: false, code: directMerge.code, error: directMerge.error }, directMerge.status || 500);
        payouts = directMerge.payouts;
      }
    }

    const postBatchUsers = [...new Set(ids.map((id) => {
      const py = payouts.find((x) => x && x.id === id);
      return py ? low(py.to) : "";
    }).filter((u) => isAddr(u) && !preBatchUsers.includes(u)))];
    if (postBatchUsers.length) {
      try {
        const extraPr = await mergePendingPayoutReqs(kv, payouts, { strict: true, withMeta: true, userAddrs: postBatchUsers, skipList: true });
        payouts = extraPr.payouts;
        if (Array.isArray(extraPr.reqIds) && extraPr.reqIds.length) {
          mergedReqIds = [...new Set([...mergedReqIds, ...extraPr.reqIds])];
        }
        for (const mid of (extraPr.missingReqIds || [])) mergedMissingReqIds.add(mid);
        Object.assign(mergedUserItemsByUser, extraPr.userItemsByUser || {});
      } catch (e) {
        return J({ ok: false, error: (e && e.message) || "补查收款人精确待发索引失败" }, 503);
      }
    }
    const payStatesMap = stRes.map;
    // 若存在未同步完的独立请求/复投权威键，一并载入状态机以防遗漏复投扣减或 prepared 复投占用
    const allUserIdxIdsBatch = Object.values(mergedUserItemsByUser).flat().map((it) => it && it.id).filter(Boolean);
    const extraReqIds = [...new Set([...mergedReqIds, ...allUserIdxIdsBatch])].filter((rid) => rid && !payStatesMap[rid]);
    if (extraReqIds.length) {
      const extraSt = await loadPayStatesStrict(kv, extraReqIds);
      if (!extraSt.ok) return J({ ok: false, error: extraSt.error }, 503);
      Object.assign(payStatesMap, extraSt.map);
    }
    entries = reconcileEntriesWithRefundLedger(entries, rfLedRes).entries;
    const prc = reconcileWithPayLedger(entries, payouts, payLedRes, payStatesMap, rfLedRes);
    entries = prc.entries;
    payouts = prc.payouts;
    const batchUserSet = new Set(ids.map((id) => {
      const py = payouts.find((x) => x && x.id === id);
      return py ? low(py.to) : "";
    }).filter(Boolean));
    const batchConflicts = (prc.conflicts || []).filter((c) => !c.user || batchUserSet.has(low(c.user)));
    // 只跟某一单有关的拦截，把单号报给页面（badIds）：页面跳过它、其余重新锁，一单有问题不拖住另外 99 单。全局性的问题不报，照旧整批停下
    const idsOfUser = (u) => ids.filter((id) => { const py = payouts.find((x) => x && x.id === id); return py && low(py.to) === u; });
    if (batchConflicts.length > 0) {
      return J({ ok: false, badIds: batchConflicts.every((c) => c.user) ? [...new Set(batchConflicts.flatMap((c) => idsOfUser(low(c.user))))] : [], code: "LEDGER_CONFLICT", error: "🚨 账本对账检测到本批收款人份额差异，已暂停发币，请先人工核查对账！" }, 409);
    }
    // 防 65s 内跨键传播窗口盲发：若收款人精确索引内存在刚提交但 K_PAY_REQ 尚未可见的记录，暂停发币 1 分钟待同步完成
    for (const uAddr of batchUserSet) {
      const recentSyncId = findRecentUnresolvedUserReq(
        mergedUserItemsByUser[uAddr] || [],
        [...mergedMissingReqIds],
        payouts,
        payStatesMap,
        payLedRes,
        "",
        nowMs
      );
      if (recentSyncId) {
        return J({
          ok: false,
          badIds: idsOfUser(uAddr),
          code: "LEDGER_CONFLICT",
          error: "🚨 收款人 " + uAddr + " 有刚提交同步中的领取/复投单（" + recentSyncId + "），请 1 分钟后刷新再发币！"
        }, 409);
      }
    }
    if (legRsAq.pending) {
      const hasRewardInBatch = ids.some((id) => {
        const py = payouts.find((x) => x && x.id === id);
        return py && py.kind === "reward";
      });
      if (hasRewardInBatch) {
        return J({ ok: false, code: "LEGACY_SETTLEMENT_RESYNC_REQUIRED", error: "🚨 检测到历史跨池分账（" + legRsAq.roundId + "）尚未校准，已拦截发放分红！请先在后台顶部点击「一键冲正分账」后再发放。" }, 409);
      }
    }

    // Fable R5 HIGH 硬守恒校验：每个收款人全表在途 requested 分红单 + 在途 prepared 复投单合计必须 ≤ 剩余应付分红 (earned − paid)！
    for (const uAddr of batchUserSet) {
      let uEarnedM = 0n, uPaidM = 0n, uReqRewardM = 0n;
      for (const e of entries) {
        if (!e || low(e.user) !== uAddr) continue;
        const em = toMicro(e.earnedAil || 0);
        const pm = toMicro(e.paidAil || 0);
        if (em === null || pm === null) {
          return J({ ok: false, badIds: idsOfUser(uAddr), code: "LEDGER_CONFLICT", error: "🚨 收款人 " + uAddr + " 份额分红精度异常，已拦截禁止发币！" }, 409);
        }
        uEarnedM += em;
        uPaidM += pm;
      }
      for (const p of payouts) {
        if (p && p.kind === "reward" && p.status === "requested" && low(p.to) === uAddr) {
          const rm = toMicro(p.amt || 0);
          if (rm === null) {
            return J({ ok: false, badIds: idsOfUser(uAddr), code: "LEDGER_CONFLICT", error: "🚨 收款人 " + uAddr + " 存在精度异常的待打款分红单，已拦截禁止发币！" }, 409);
          }
          uReqRewardM += rm;
        }
      }
      const uPrepReinv = sumPreparedReinvestMicroForUser(uAddr, payouts, payStatesMap);
      if (!uPrepReinv.ok) {
        return J({ ok: false, badIds: idsOfUser(uAddr), code: "LEDGER_CONFLICT", error: "🚨 " + uPrepReinv.error }, 409);
      }
      const uTotalPendingM = uReqRewardM + uPrepReinv.totalMicro;
      const uUnpaidM = uEarnedM > uPaidM ? (uEarnedM - uPaidM) : 0n;
      if (uTotalPendingM > uUnpaidM) {
        return J({
          ok: false,
          badIds: idsOfUser(uAddr),
          code: "LEDGER_CONFLICT",
          error: "🚨 并发超领/复投占用拦截：收款人 " + uAddr + " 全表待打款分红及在途准备态复投合计（" + formatWeiExact(uTotalPendingM * (10n ** 12n), 18) + " AiLGNS）超出剩余应付分红（" + formatWeiExact(uUnpaidM * (10n ** 12n), 18) + " AiLGNS），已禁止发币请先对账！"
        }, 409);
      }
    }

    const picked = [];
    let commonTok = "", commonSym = "", commonDec = -1;
    let minReqAtMs = 0;
    const virtualPaidMicroMap = {};

    for (const id of ids) {
      const py = payouts.find((x) => x && x.id === id);
      if (!py) return J({ ok: false, badIds: [id], error: "找不到待打款单 " + id }, 404);
      const curSt = payStatesMap[id] || null;
      if (py.status !== "requested" || (curSt && curSt.state === "paid") || (payLedRes.byPayout && payLedRes.byPayout[id])) {
        return J({ ok: false, badIds: [id], error: "打款单 " + id + " 已核销或状态不可发，严禁重复打款！" }, 400);
      }
      if (curSt && isPayLockBlocking(curSt, nowMs)) {
        const extra = curSt.state === "broadcasted" && curSt.payTx
          ? ("（已广播交易 " + curSt.payTx.slice(0, 14) + "…，请点「一键核销」，绝不重发！）")
          : (curSt.state === "broadcasting" ? "（正在广播上链中，请到账本确认后再核销，绝不重发！）" : "（另一窗口处理中，请稍候）");
        return J({ ok: false, code: "PAYOUT_LOCKED", state: curSt.state, payTx: curSt.payTx || "", error: "打款单 " + id + " 已被锁单保护" + extra }, 409);
      }
      const toAddr = low(py.to);
      if (!isAddr(toAddr)) return J({ ok: false, badIds: [id], error: "打款单 " + id + " 收款地址无效" }, 400);
      if (toAddr === low(cfg.vault)) {
        return J({ ok: false, badIds: [id], error: "打款单 " + id + " 为专户自留单，请点「已在专户直接核销」，不要混入链上打款" }, 400);
      }
      const bl = getRefundBlockInfo(toAddr, blRes.map);
      if (bl) {
        return J({ ok: false, badIds: [id], code: "BLACKLISTED_ADDR", error: "🚨 安全拦截：打款单 " + id + " 收款地址 " + toAddr + " 在防盗黑名单中（" + bl.reason + "），严禁发币给黑客！" }, 403);
      }
      const meta = trustedTokenMetaForPayout(py);
      if (!meta) return J({ ok: false, badIds: [id], error: "打款单 " + id + " 币种不在官方可信白名单内" }, 400);
      if (!commonTok) { commonTok = meta.addr; commonSym = meta.sym; commonDec = meta.dec; }
      else if (meta.addr !== commonTok || meta.dec !== commonDec) {
        return J({ ok: false, error: "同一批次必须为相同币种" }, 400);
      }
      const amtWei = payoutReqWei(py, meta);
      if (amtWei <= 0n) return J({ ok: false, badIds: [id], error: "打款单 " + id + " 金额无效（≤ 0 或超精度）" }, 400);

      // 分红单精确整数微单位预演扣减：任一用户份额应付不足（shortfall > 0）即硬熔断禁发！
      if (py.kind === "reward") {
        const plan = planRewardEntryCredits(entries, toAddr, { wei: amtWei, dec: meta.dec }, virtualPaidMicroMap);
        if (!plan.ok || plan.shortfallMicro > 0n) {
          return J({
            ok: false,
            badIds: [id],
            code: "REWARD_CONSERVATION_FAIL",
            error: "🚨 金额守恒拦截：打款单 " + id + "（" + toAddr + "）应付分红份额余额不足（差额 " + formatWeiExact(plan.shortfallMicro * (10n ** 12n), 18) + " AiLGNS），已禁止发币！"
          }, 400);
        }
      }
      const rAt = Number(py.reqAt) || 0;
      if (!(rAt > 0)) {
        return J({ ok: false, badIds: [id], code: "MISSING_REQ_TIME", error: "打款单 " + id + " 缺少合法生成时间（reqAt），发币前已拦截防核销失败！" }, 400);
      }
      if (!minReqAtMs || rAt < minReqAtMs) minReqAtMs = rAt;
      picked.push({ py, toAddr, amtWei, meta, orderId: payoutOrderId(py.id) });
    }

    // 发币前并发双熔断：1) V2 isExecutedBatch（60s 新鲜度校验）+ 2) 精准定向双层专户转出核验！（已全面放行 EIP-7702）
    const targetPairsPayMap = new Map();
    for (const p of picked) {
      if (!recordTargetPairMinAt(targetPairsPayMap, p.toAddr, commonTok, Number(p.py.reqAt) || 0)) {
        return J({ ok: false, badIds: [p.py.id], code: "BAD_TARGET_PAIR", error: "打款单 " + p.py.id + " 的收款地址或代币地址格式非法，已熔断禁止发币！" }, 400);
      }
      if (isAddr(p.py.user) && low(p.py.user) !== p.toAddr) {
        recordTargetPairMinAt(targetPairsPayMap, low(p.py.user), commonTok, Number(p.py.reqAt) || 0);
      }
    }
    const targetPairsPay = [...targetPairsPayMap.values()];
    const needV2Pay = isAddr(cfg.batchSenderV2);
    const v2PayReq = needV2Pay ? buildV2ExecutedBatchCall(cfg.batchSenderV2, cfg.vault, picked.map((p) => p.orderId)) : { ok: true, empty: true, oids: [], call: null };
    if (needV2Pay && !v2PayReq.ok) return J({ ok: false, code: "RPC_FAIL", error: v2PayReq.error }, 502);
    const payRpcCalls = (needV2Pay && v2PayReq.call ? [v2PayReq.call] : []);

    const [payRpcRes, vaultOutRes] = await Promise.all([
      payRpcCalls.length ? rpcBatchFast(payRpcCalls, { requireFreshHead: true }).catch(() => null) : Promise.resolve([]),
      scanVaultOutgoingOnce(cfg.vault, minReqAtMs, { maxPages: 8, targetPairs: targetPairsPay })
    ]);
    if (!Array.isArray(payRpcRes) || payRpcRes.length !== payRpcCalls.length) {
      return J({ ok: false, error: "链上读取 V2 防重状态失败（已熔断禁止发币），请稍后重试" }, 502);
    }
    const v2PayChk = (needV2Pay && v2PayReq.call)
      ? decodeV2ExecutedBatchHex(payRpcRes[0], v2PayReq.oids)
      : { ok: true, map: {}, anyExecuted: false, executedOrderIds: [] };
    if (!v2PayChk.ok) {
      return J({ ok: false, code: "RPC_FAIL", error: v2PayChk.error }, 502);
    }
    if (v2PayChk.anyExecuted) {
      return J({ ok: false, code: "ALREADY_EXECUTED_ONCHAIN", executedOrderIds: v2PayChk.executedOrderIds, error: "🚨 链上 V2 防重合约证实本批存在已成功打款的订单！严禁重复发币，请立即粘贴交易哈希核销！" }, 409);
    }
    if (!vaultOutRes.ok) {
      return J({ ok: false, code: "VAULT_SCAN_FAIL", error: "🚨 防重发安全熔断：链上专户转出流水核验暂时超时（" + vaultOutRes.err + "），已禁止本次发币，请 3 秒后重试！" }, 502);
    }
    if (!vaultOutRes.complete) {
      return J({ ok: false, code: "VAULT_SCAN_INCOMPLETE", error: "🚨 防重发安全熔断：专户近期转出记录过多超出单次扫描窗口或历史未完整覆盖，为防漏检重复发币已暂停，请先核销近期交易或联系技术对账！" }, 502);
    }

    const vaultOutByTo = {};
    for (const it of vaultOutRes.items) {
      const toA = low(it && it.to && it.to.hash);
      if (!toA) continue;
      if (!vaultOutByTo[toA]) vaultOutByTo[toA] = [];
      vaultOutByTo[toA].push(it);
    }
    const recRefundSet = new Set();
    for (const e of entries) if (e && e.status === "refunded" && isTx(e.returnTx)) recRefundSet.add(low(e.returnTx));
    if (rfLedRes && rfLedRes.byEntry) {
      for (const rec of Object.values(rfLedRes.byEntry)) if (rec && isTx(rec.refundTx)) recRefundSet.add(low(rec.refundTx));
    }
    const recordedOutWeiByTxTo = buildRecordedOutWeiByTxTo(entries, payouts, rfLedRes, payLedRes);

    // 校验本批打款单是否存在历史已钉住的防重发 EVM Nonce：多单冲突直接拦截，统一则透传并强约束！
    let requiredNonce = null;
    for (const p of picked) {
      const pnRec = nonceRes.map[p.py.id];
      if (pnRec && Number.isInteger(pnRec.pinnedNonce)) {
        if (requiredNonce === null) requiredNonce = pnRec.pinnedNonce;
        else if (requiredNonce !== pnRec.pinnedNonce) {
          return J({ ok: false, code: "PINNED_NONCE_CONFLICT", error: "🚨 本批打款单绑定了不同的防重发历史 nonce（" + requiredNonce + " vs " + pnRec.pinnedNonce + "），请拆开单独发放！" }, 409);
        }
      }
    }

    for (const p of picked) {
      const cls = classifyUserVaultTransfers(vaultOutByTo[p.toAddr] || [], {
        vault: low(cfg.vault),
        user: p.toAddr,
        tokenAddr: commonTok,
        tokenDec: commonDec,
        depositAtMs: Number(p.py.reqAt) || 0,
        recordedRefundTxs: recRefundSet,
        recordedOutWeiByTxTo
      });
      const unrecPayOuts = (cls.unrecordedOuts || []).slice();
      if (isAddr(p.py.user) && low(p.py.user) !== p.toAddr) {
        const clsOrig = classifyUserVaultTransfers(vaultOutByTo[low(p.py.user)] || [], {
          vault: low(cfg.vault),
          user: low(p.py.user),
          tokenAddr: commonTok,
          tokenDec: commonDec,
          depositAtMs: Number(p.py.reqAt) || 0,
          recordedRefundTxs: recRefundSet,
          recordedOutWeiByTxTo
        });
        for (const o of (clsOrig.unrecordedOuts || [])) unrecPayOuts.push(o);
      }
      if (unrecPayOuts.length > 0) {
        return J({
          ok: false,
          code: "ALREADY_SENT_ONCHAIN",
          tx: unrecPayOuts[0].tx,
          error: "🚨 链上实时拦截（严禁重复打款）：检测到专户在申请后已向 " + p.toAddr + "（或原关联地址）转出过未核销的 " + commonSym + "（交易 " + unrecPayOuts[0].tx.slice(0, 14) + "…）！请先核销该笔交易，绝不允许重发！"
        }, 409);
      }
    }

    const payLockToken = randId("BPL");
    const v2PayAddr = isAddr(cfg.batchSenderV2) ? low(cfg.batchSenderV2) : "";
    const payChannel = v2PayAddr ? "v2" : (isAddr(cfg.batchSender) ? "v1" : "direct");
    const payContractAddr = v2PayAddr || (isAddr(cfg.batchSender) ? low(cfg.batchSender) : "");
    let totalWei = 0n;
    const items = [];
    const lockWrites = [];
    for (const p of picked) {
      totalWei += p.amtWei;
      const rec = {
        v: 3,
        state: "acquired",
        chainId: 6714,
        vault: low(cfg.vault),
        channel: payChannel,
        contractAddr: payContractAddr,
        payoutId: p.py.id,
        orderId: p.orderId,
        to: p.toAddr,
        tokenAddr: commonTok,
        tokenSym: commonSym,
        tokenDec: commonDec,
        amtWei: p.amtWei.toString(),
        by: auth.by,
        lockedAt: nowMs,
        lockToken: payLockToken,
        batchSenderV2: v2PayAddr,
        ...(requiredNonce !== null ? { requiredNonce } : {})
      };
      lockWrites.push({ id: p.py.id, rec });
      items.push({
        payoutId: p.py.id,
        orderId: p.orderId,
        kind: p.py.kind,
        to: p.toAddr,
        amtWei: p.amtWei.toString(),
        amt: formatWeiExact(p.amtWei, commonDec),
        tokenSym: commonSym
      });
    }

    const movedPay = lockMoved(await loadPayStatesStrict(kv, ids), stRes.map, ids);
    if (movedPay) return J(movedPay, movedPay.code ? 409 : 503);
    const latePay = lockTooLate(nowMs);
    if (latePay) return J(latePay, 503);
    // 逐笔写入独立锁键 + 强制回读校验所有权（检测并发竞态立即回滚仅己方拥有的锁）
    await Promise.all(lockWrites.map((lw) => kv.put(K_PAY_STATE + lw.id, JSON.stringify(lw.rec), { expirationTtl: LPMATCH.refundLockTtlSec })));
    const verifyRes = await loadPayStatesStrict(kv, ids);
    const lost = !verifyRes.ok || ids.some((id) => {
      const s = verifyRes.map[id];
      return !s || s.state !== "acquired" || s.lockToken !== payLockToken;
    });
    if (lost) {
      if (verifyRes.ok) {
        const ownedIds = ids.filter((id) => verifyRes.map[id] && verifyRes.map[id].state === "acquired" && verifyRes.map[id].lockToken === payLockToken);
        await Promise.all(ownedIds.map((id) => kv.delete(K_PAY_STATE + id).catch(() => {})));
      }
      return J({ ok: false, code: "LOCK_RACE", error: "🚨 检测到并发抢锁（另一窗口同时操作），已自动回滚并禁止发币，请刷新页面核对！" }, 409);
    }

    return J({
      ok: true,
      payLockToken,
      channel: payChannel,
      contractAddr: payContractAddr,
      batchSenderV2: v2PayAddr,
      tokenAddr: commonTok,
      tokenSym: commonSym,
      tokenDec: commonDec,
      totalWei: totalWei.toString(),
      totalStr: formatWeiExact(totalWei, commonDec),
      ...(requiredNonce !== null ? { pinnedNonce: requiredNonce, pinnedNonceHex: "0x" + requiredNonce.toString(16) } : {}),
      items
    });
  }

  // 4.18b 持久化广播状态机（EVM Nonce 钉住防双付 + 广播索引 fail-closed + 严校 tx.from === vault）
  if (act === "mark_payout_broadcast") {
    const rawIds = Array.isArray(b.payoutIds) ? b.payoutIds : [];
    const ids = [...new Set(rawIds.map((x) => String(x || "").trim()).filter(Boolean))];
    const maxPayChunk = BATCH_MAX_ANY;
    const tok = String(b.payLockToken || b.lockToken || "").trim();
    const phase = b.phase === "broadcasted" ? "broadcasted" : b.phase === "broadcasting" ? "broadcasting" : "";
    const payTx = low(b.payTx || b.tx || "");
    if (!tok || !phase || !ids.length || ids.length > maxPayChunk) {
      return J({ ok: false, error: "缺少锁凭证、合法阶段（broadcasting/broadcasted）或打款单列表" }, 400);
    }
    if (phase === "broadcasted" && !isTx(payTx)) {
      return J({ ok: false, error: "标记已广播必须提供合法 66 位交易哈希" }, 400);
    }

    const [stRes, nonceRes] = await Promise.all([
      loadPayStatesStrict(kv, ids),
      loadPayNoncesStrict(kv, ids)
    ]);
    if (!stRes.ok || !nonceRes.ok) return J({ ok: false, error: stRes.error || nonceRes.error }, 503);

    // 预检锁所有权与状态合法性
    let minLockedAt = 0;
    let existingPinnedNonce = null;
    for (const id of ids) {
      const cur = stRes.map[id];
      if (!cur) return J({ ok: false, error: "打款单 " + id + " 尚未持锁或锁已失效，严禁广播！" }, 409);
      if (cur.state === "paid") return J({ ok: false, error: "打款单 " + id + " 已核销完成，严禁广播！" }, 409);
      if (cur.lockToken !== tok) return J({ ok: false, error: "打款单 " + id + " 锁凭证不匹配（已被其他会话持有），严禁广播！" }, 409);
      if (phase === "broadcasting" && cur.state !== "acquired" && cur.state !== "broadcasting") {
        return J({ ok: false, error: "打款单 " + id + " 当前处于 " + cur.state + " 状态，无法切回 broadcasting" }, 409);
      }
      if (phase === "broadcasted" && cur.state === "broadcasted" && cur.payTx && low(cur.payTx) !== payTx) {
        return J({ ok: false, error: "打款单 " + id + " 已绑定另一笔交易 " + cur.payTx.slice(0, 14) + "…，严禁覆写交易哈希！" }, 409);
      }
      const lAt = Number(cur.lockedAt) || 0;
      if (lAt > 0 && (!minLockedAt || lAt < minLockedAt)) minLockedAt = lAt;
      const pn = (nonceRes.map[id] && Number.isInteger(nonceRes.map[id].pinnedNonce))
        ? nonceRes.map[id].pinnedNonce
        : (Number.isInteger(cur.requiredNonce) ? cur.requiredNonce : null);
      if (pn !== null) {
        if (existingPinnedNonce === null) existingPinnedNonce = pn;
        else if (existingPinnedNonce !== pn) {
          return J({ ok: false, code: "PINNED_NONCE_CONFLICT", error: "🚨 本批打款单存在冲突的历史钉住 nonce，请拆开单独发放！" }, 409);
        }
      }
    }

    // 广播前强读 latest + pending 双 nonce 并严格分离 plannedNonce 与 verifiedTxNonce；历史 nonce 已消费须提供规范链上 cancelTx 证明（禁止仅凭流水扫描推进！）
    let vaultNonceBefore = null;
    let pinnedNonce = null;
    let verifiedTxNonce = null;
    let nonceVerified = false;
    let nonceMismatch = false;
    let expectedPinnedOnBroadcast = null;
    let cancelProofRec = null;
    const batchRecipients = ids.map((id) => low(stRes.map[id] && stRes.map[id].to)).filter(isAddr);
    const batchTokenAddr = low((stRes.map[ids[0]] && stRes.map[ids[0]].tokenAddr) || "");

    if (phase === "broadcasting") {
      // Fable R10 B2：存在无交易哈希的发车或拆池 executing 锁时禁止并发发起打款广播，防推进专户 Nonce 造成死锁！
      const exLockChkPay = await findTxlessExecutingVaultOpStrict(kv);
      if (!exLockChkPay.ok) return J({ ok: false, error: exLockChkPay.error }, 503);
      if (exLockChkPay.blocked) {
        return J({ ok: false, code: "VAULT_OP_EXECUTING", kind: exLockChkPay.kind, batchId: exLockChkPay.batchId, error: exLockChkPay.error }, 409);
      }
      // Astra R8 B14 + TOCTOU 加固：进入打款广播前强制重读最新黑名单、最新逐委托 EIP-7702 策略与收款钱包实时链上字节码，拦截锁单后新增拉黑、恶意 7702 切换或单据漂移！
      const [blResBcP, pyResBcP] = await Promise.all([
        loadBlacklistMapStrict(kv),
        kvGetArrayStrict(kv, K_PAYOUTS, "打款表")
      ]);
      if (!blResBcP.ok || !pyResBcP.ok) {
        return J({ ok: false, error: blResBcP.error || pyResBcP.error }, 503);
      }
      let allPaysBcP;
      try {
        allPaysBcP = await mergePendingPayoutReqs(kv, pyResBcP.data, { strict: true });
      } catch (e) {
        return J({ ok: false, error: (e && e.message) || "待打款独立请求键读取失败" }, 503);
      }
      const pyMapBcP = new Map(allPaysBcP.filter((p) => p && p.id).map((p) => [String(p.id), p]));
      for (const id of ids) {
        const cur = stRes.map[id];
        const pyCur = pyMapBcP.get(id);
        if (!pyCur || pyCur.status === "paid") {
          return J({ ok: false, code: "PAYOUT_ALREADY_PAID_OR_MISSING", payoutId: id, error: "🚨 打款单 " + id + " 已核销或不存在，严禁进入广播！" }, 409);
        }
        const blHitBcP = getRefundBlockInfo(pyCur.to, blResBcP.map) || getRefundBlockInfo(cur.to, blResBcP.map);
        if (blHitBcP) {
          return J({ ok: false, code: "BLACKLISTED_ADDR", payoutId: id, error: "🚨 安全拦截：打款单 " + id + " 收款地址已列入防盗黑名单（" + blHitBcP.reason + "），广播前已紧急拦停！" }, 403);
        }
        const metaBcP = trustedTokenMetaForPayout(pyCur);
        const reqWeiBcP = metaBcP ? payoutReqWei(pyCur, metaBcP) : 0n;
        if (low(pyCur.to) !== low(cur.to) || reqWeiBcP <= 0n || reqWeiBcP.toString() !== String(cur.amtWei || "0")) {
          return J({ ok: false, code: "PAYOUT_LOCK_MISMATCH", payoutId: id, error: "🚨 打款单 " + id + " 的收款地址或金额与锁单快照不一致，严禁广播！" }, 409);
        }
      }
      // 平台已全面放行 EIP-7702 智能钱包；广播前继续保留防盗黑名单、快照一致、V2 isExecutedBatch 与双 nonce 核验
      // 若本批锁定为 V2 防重合约通道，广播前再次直查链上 isExecutedBatch，确认无任何订单已执行！
      const allUseV2Bc = ids.every((id) => {
        const s = stRes.map[id];
        return s && s.batchSenderV2 && isAddr(s.batchSenderV2) && isAddr(cfg.batchSenderV2) && low(s.batchSenderV2) === low(cfg.batchSenderV2);
      });
      if (allUseV2Bc) {
        const v2ChkBc = await queryV2ExecutedBatch(cfg.batchSenderV2, cfg.vault, ids.map((id) => (stRes.map[id] && stRes.map[id].orderId) || payoutOrderId(id)));
        if (!v2ChkBc.ok) return J({ ok: false, error: v2ChkBc.error }, 502);
        if (v2ChkBc.anyExecuted) {
          return J({ ok: false, code: "ALREADY_EXECUTED_ONCHAIN", executedOrderIds: v2ChkBc.executedOrderIds, error: "🚨 链上 V2 防重合约证实本批存在已成功打款的订单！严禁再次广播，请直接粘贴哈希核销！" }, 409);
        }
      }
      let latestN = -1, pendingN = -1;
      try {
        const resN = await rpcBatch([
          { method: "eth_getTransactionCount", params: [low(cfg.vault), "latest"] },
          { method: "eth_getTransactionCount", params: [low(cfg.vault), "pending"] }
        ]);
        latestN = parseInt(resN && resN[0], 16);
        pendingN = parseInt(resN && resN[1], 16);
        if (!Number.isInteger(latestN) || latestN < 0 || !Number.isInteger(pendingN) || pendingN < 0) {
          throw new Error("BAD_NONCE");
        }
      } catch (e) {
        return J({ ok: false, error: "广播前读取专户链上 latest/pending nonce 失败（已中止防状态失控），请 3 秒后重试" }, 502);
      }
      if (pendingN !== latestN) {
        return J({
          ok: false,
          code: "PENDING_TX_IN_MEMPOOL",
          latestNonce: latestN,
          pendingNonce: pendingN,
          error: "🚨 专户链上 pending/latest nonce 不一致（pending=" + pendingN + " !== latest=" + latestN + "），请等链上确认后再发起，防 nonce 错位或重发！"
        }, 409);
      }
      if (existingPinnedNonce !== null && !allUseV2Bc) {
        if (latestN < existingPinnedNonce) {
          return J({ ok: false, code: "NONCE_TOO_LOW", error: "专户链上 nonce（" + latestN + "）低于历史钉住 nonce（" + existingPinnedNonce + "），节点同步延迟请稍后重试" }, 409);
        } else if (latestN === existingPinnedNonce) {
          pinnedNonce = existingPinnedNonce;
        } else {
          // V1 传统通道铁律：严禁仅凭 Blockscout 流水扫描阴性结果推进历史钉住 nonce！
          const cancelTx = low(b.cancelTx || "");
          if (!isTx(cancelTx)) {
            return J({
              ok: false,
              code: "PINNED_NONCE_CONSUMED",
              pinnedNonce: existingPinnedNonce,
              latestNonce: latestN,
              error: "🚨 历史钉住 nonce #" + existingPinnedNonce + " 已被链上消费（当前 latest=" + latestN + "），严禁仅凭流水扫描自动推进 nonce！请定位消费该 nonce 的链上交易哈希：若为打款交易请直接核销，若为取消/授权/失败交易请传入 cancelTx 实证零转账后再继续！"
            }, 409);
          }
          const chk = await verifyCancelOrNoopTx(cfg.vault, existingPinnedNonce, cancelTx, batchTokenAddr, batchRecipients);
          if (!chk.ok) {
            return J({ ok: false, code: chk.code, tx: chk.tx || "", error: chk.error }, chk.status || 409);
          }
          cancelProofRec = { nonce: existingPinnedNonce, cancelTx: chk.cancelTx, proof: chk.proof, at: Date.now() };
          pinnedNonce = latestN;
        }
      } else {
        pinnedNonce = latestN;
      }
      vaultNonceBefore = pinnedNonce;
    } else if (phase === "broadcasted") {
      // 严禁吞掉 eth_getTransactionByHash 异常！RPC 查询失败直接返 502，暂不可见时仅记录 payTx 不伪造 verifiedTxNonce！
      let txObj = null;
      try {
        txObj = await rpc("eth_getTransactionByHash", [payTx]);
      } catch (e) {
        return J({ ok: false, code: "RPC_FAIL", error: "读链核验广播交易失败（已返回 502 暂停落态），请重试！" }, 502);
      }
      if (txObj) {
        if (low(txObj.from) !== low(cfg.vault)) {
          return J({ ok: false, code: "TX_NOT_FROM_VAULT", error: "🚨 交易 " + payTx.slice(0, 14) + "… 的发送方不是官方专户地址，拒绝绑定为广播交易！" }, 409);
        }
        // Astra B7：锁定 V2 通道的打款批次严禁绑定发往非 V2 地址的广播交易！
        const firstCurBc = stRes.map[ids[0]];
        const expV2PayBc = firstCurBc && (firstCurBc.channel === "v2" || isAddr(firstCurBc.batchSenderV2))
          ? low(firstCurBc.contractAddr || firstCurBc.batchSenderV2)
          : "";
        if (expV2PayBc && low(txObj.to) !== expV2PayBc) {
          return J({ ok: false, code: "CHANNEL_MISMATCH", error: "🚨 本批打款已锁定 V2 防重合约（" + expV2PayBc + "），拒绝绑定目标地址不符的广播交易！" }, 409);
        }
        const tn = parseInt(txObj.nonce, 16);
        if (!Number.isInteger(tn) || tn < 0) {
          return J({ ok: false, code: "BAD_TX_NONCE", error: "读链返回的交易 nonce 格式异常，请稍后重试" }, 502);
        }
        const firstCur = stRes.map[ids[0]];
        if (firstCur && Number.isInteger(firstCur.vaultNonceBefore) && tn < firstCur.vaultNonceBefore) {
          return J({ ok: false, code: "NONCE_PREDATES_LOCK", error: "🚨 该笔交易 nonce（" + tn + "）早于加锁前专户 nonce（" + firstCur.vaultNonceBefore + "），严禁绑定历史旧交易！" }, 409);
        }
        verifiedTxNonce = tn;
        nonceVerified = true;
        expectedPinnedOnBroadcast = (firstCur && Number.isInteger(firstCur.pinnedNonce))
          ? firstCur.pinnedNonce
          : ((firstCur && Number.isInteger(firstCur.plannedNonce)) ? firstCur.plannedNonce : null);
        if (expectedPinnedOnBroadcast !== null && tn !== expectedPinnedOnBroadcast) {
          nonceMismatch = true;
        }
      }
    }

    const nowMs = Date.now();
    const nextWrites = [];
    let commonSym = "", commonTok = batchTokenAddr, commonDec = 18, totalWei = 0n;
    for (const id of ids) {
      const cur = stRes.map[id];
      commonSym = cur.tokenSym || commonSym;
      if (!commonTok && cur.tokenAddr) commonTok = low(cur.tokenAddr);
      if (Number.isInteger(cur.tokenDec)) commonDec = cur.tokenDec;
      totalWei += toBi(cur.amtWei);
      const prevHist = Array.isArray(cur.nonceHistory) ? cur.nonceHistory : [];
      const nextHist = cancelProofRec ? prevHist.concat([cancelProofRec]) : prevHist;
      const next = phase === "broadcasting"
        ? {
            ...cur,
            state: "broadcasting",
            broadcastingAt: cur.broadcastingAt || nowMs,
            vaultNonceBefore: cancelProofRec ? vaultNonceBefore : (cur.vaultNonceBefore !== undefined ? cur.vaultNonceBefore : vaultNonceBefore),
            pinnedNonce: cancelProofRec ? pinnedNonce : (cur.pinnedNonce !== undefined ? cur.pinnedNonce : pinnedNonce),
            plannedNonce: pinnedNonce,
            ...(nextHist.length ? { nonceHistory: nextHist } : {})
          }
        : {
            ...cur,
            state: "broadcasted",
            payTx,
            broadcastedAt: cur.broadcastedAt || nowMs,
            nonceVerified: nonceVerified || Boolean(cur.nonceVerified),
            ...(verifiedTxNonce !== null ? { verifiedTxNonce, txNonce: verifiedTxNonce } : {}),
            ...(nonceMismatch ? { nonceMismatch: true, expectedPinnedNonce: expectedPinnedOnBroadcast } : {})
          };
      nextWrites.push({ id, next });
    }
    if (phase === "broadcasting") {
      // 写入前强断言全批 pinnedNonce 完全一致，绝不出现单批多 nonce 错位！
      const firstPn = nextWrites[0].next.pinnedNonce;
      if (!Number.isInteger(firstPn) || nextWrites.some((w) => w.next.pinnedNonce !== firstPn)) {
        return J({ ok: false, code: "PINNED_NONCE_CONFLICT", error: "🚨 本批打款单钉住 nonce 不一致，已拦截禁止广播！" }, 409);
      }
    }

    // 永久保留（无 TTL！）：broadcasting 阶段广播索引与 nonce 钉住键必须全部写成功，任一失败即 fail-closed 503 禁止前端发币！
    await Promise.all(nextWrites.map((w) => putOwnedState(kv, K_PAY_STATE + w.id, w.next)));
    if (phase === "broadcasting") {
      try {
        await Promise.all([
          ...nextWrites.map((w) => {
            const oldPn = nonceRes.map[w.id];
            const oldHist = (oldPn && Array.isArray(oldPn.history)) ? oldPn.history : [];
            const hist = cancelProofRec ? oldHist.concat([cancelProofRec]) : oldHist;
            return kvPutAgain(kv, K_PAY_NONCE + w.id, JSON.stringify({
              payoutId: w.id,
              pinnedNonce: w.next.pinnedNonce,
              lockToken: tok,
              at: nowMs,
              ...(hist.length ? { history: hist } : {})
            }));
          }),
          upsertPayBroadcastIndex(kv, {
            lockToken: tok,
            state: phase,
            payTx: "",
            payoutIds: ids,
            count: ids.length,
            tokenAddr: commonTok,
            tokenSym: commonSym || "AiLGNS",
            totalNum: formatWeiExact(totalWei, commonDec),
            pinnedNonce: nextWrites[0].next.pinnedNonce,
            at: nowMs,
            by: auth.by
          })
        ]);
      } catch (e) {
        return J({ ok: false, code: "BROADCAST_INDEX_FAIL", error: "🚨 持久化广播索引/Nonce 钉住键写入失败，已中止广播（请勿向钱包发币，稍后重试）：" + ((e && e.message) || e) }, 503);
      }
      const retNonce = nextWrites[0].next.pinnedNonce;
      return J({ ok: true, phase, payTx: "", pinnedNonce: retNonce, plannedNonce: retNonce, pinnedNonceHex: "0x" + retNonce.toString(16), count: ids.length });
    }

    if (nonceMismatch) {
      try {
        await alertOwner(env, kv, "lpmatch:noncemis:" + payTx.slice(0, 14), 1800, "🚨 严重预警：检测到钱包忽略 dApp 传入的 nonce！预期 #" + expectedPinnedOnBroadcast + "，链上实际 #" + verifiedTxNonce + "（交易 " + payTx + "），已冻结后续批次，请核查链上账本！", "#/lpmatch/admin", false);
      } catch (e) {}
    }

    let indexWarn = "";
    try {
      await upsertPayBroadcastIndex(kv, {
        lockToken: tok,
        state: phase,
        payTx,
        payoutIds: ids,
        count: ids.length,
        tokenAddr: commonTok,
        tokenSym: commonSym || "AiLGNS",
        totalNum: formatWeiExact(totalWei, commonDec),
        ...(verifiedTxNonce !== null ? { verifiedTxNonce } : {}),
        ...(nonceMismatch ? { nonceMismatch: true } : {}),
        at: nowMs,
        by: auth.by
      });
    } catch (e) {
      indexWarn = (e && e.message) || String(e);
    }

    return J({
      ok: true,
      phase,
      payTx,
      count: ids.length,
      nonceVerified,
      ...(verifiedTxNonce !== null ? { verifiedTxNonce } : {}),
      ...(nonceMismatch ? { nonceMismatch: true, expectedPinnedNonce: expectedPinnedOnBroadcast } : {}),
      ...(indexWarn ? { indexWarn } : {})
    });
  }

  // 4.19 严格释放打款互斥锁（必须提供精确非空 lockToken；broadcasting 须校验 latest===pending===vaultNonceBefore 且永久保留 K_PAY_NONCE 强制同 nonce 重发；broadcasted RPC 失败必须返 502！）
  if (act === "release_payout_locks") {
    const rawIds = Array.isArray(b.payoutIds) ? b.payoutIds : [];
    const ids = [...new Set(rawIds.map((x) => String(x || "").trim()).filter(Boolean))].slice(0, BATCH_MAX_ANY);
    const tok = String(b.payLockToken || b.lockToken || "").trim();
    const userRejected = b.userRejected === true;
    const forceNonceAudit = b.forceNonceAudit === true;
    if (!tok || !ids.length) {
      return J({ ok: false, error: "释放打款锁必须提供非空 payLockToken 与打款单列表" }, 400);
    }

    const [stRes, enRes, pyRes, rfLedRes, payLedRes, nonceResRel] = await Promise.all([
      loadPayStatesStrict(kv, ids),
      kvGetArrayStrict(kv, K_ENTRIES, "份额表"),
      kvGetArrayStrict(kv, K_PAYOUTS, "打款表"),
      loadRfLedgerStrict(kv),
      loadPayLedgerStrict(kv),
      loadPayNoncesStrict(kv, ids)
    ]);
    if (!stRes.ok || !enRes.ok || !pyRes.ok || !rfLedRes.ok || !payLedRes.ok || !nonceResRel.ok) {
      return J({ ok: false, error: (stRes.error || enRes.error || pyRes.error || rfLedRes.error || payLedRes.error || nonceResRel.error) }, 503);
    }
    const entries = enRes.data;
    const payouts = pyRes.data;
    const recRefundSet = new Set();
    for (const e of entries) if (e && e.status === "refunded" && isTx(e.returnTx)) recRefundSet.add(low(e.returnTx));
    if (rfLedRes && rfLedRes.byEntry) for (const r of Object.values(rfLedRes.byEntry)) if (r && isTx(r.refundTx)) recRefundSet.add(low(r.refundTx));
    const recordedOutWeiByTxTo = buildRecordedOutWeiByTxTo(entries, payouts, rfLedRes, payLedRes);

    // 批量预查 V2 链上执行状态（按锁记录的 contractAddr/batchSenderV2 分组，不因换绑失效）
    const v2PayRelIds = ids.filter((id) => {
      const s = stRes.map[id];
      const v2a = s ? low(s.contractAddr || s.batchSenderV2 || "") : "";
      return s && (s.state === "broadcasting" || s.state === "broadcasted") && (s.channel === "v2" || isAddr(s.batchSenderV2)) && isAddr(v2a);
    });
    let v2PayExecMap = {};
    if (v2PayRelIds.length) {
      const byV2PayC = {};
      for (const id of v2PayRelIds) {
        const s = stRes.map[id];
        const v2a = low(s.contractAddr || s.batchSenderV2);
        if (!byV2PayC[v2a]) byV2PayC[v2a] = [];
        byV2PayC[v2a].push((s && s.orderId) || payoutOrderId(id));
      }
      for (const [v2a, oids] of Object.entries(byV2PayC)) {
        const v2RelChk = await queryV2ExecutedBatch(v2a, cfg.vault, oids);
        if (!v2RelChk.ok) return J({ ok: false, error: v2RelChk.error }, 502);
        if (v2RelChk.anyExecuted) {
          return J({ ok: false, code: "ALREADY_EXECUTED_ONCHAIN", executedOrderIds: v2RelChk.executedOrderIds, error: "🚨 链上 V2 防重合约证实本批存在已成功打款的订单！严禁解锁重发，请立即点「一键核销」！" }, 409);
        }
        Object.assign(v2PayExecMap, v2RelChk.map);
      }
    }
    const v2PayAllowCache = {};
    let v2PayNonceCache = null;
    const ensureV2PayNonces = async () => {
      if (v2PayNonceCache) return v2PayNonceCache;
      const nr = await rpcBatch([
        { method: "eth_getTransactionCount", params: [low(cfg.vault), "latest"] },
        { method: "eth_getTransactionCount", params: [low(cfg.vault), "pending"] }
      ]);
      const ln = parseInt(nr && nr[0], 16);
      const pn = parseInt(nr && nr[1], 16);
      if (!Number.isInteger(ln) || ln < 0 || !Number.isInteger(pn) || pn < 0) throw new Error("BAD_VAULT_NONCE");
      v2PayNonceCache = { latest: ln, pending: pn };
      return v2PayNonceCache;
    };

    let cachedVaultNonce = null;
    let cachedPendingNonce = null;
    let cachedScan = null;
    const ensureVaultAudit = async (minAtMs, targets) => {
      if (cachedVaultNonce === null || cachedPendingNonce === null) {
        const resN = await rpcBatch([
          { method: "eth_getTransactionCount", params: [low(cfg.vault), "latest"] },
          { method: "eth_getTransactionCount", params: [low(cfg.vault), "pending"] }
        ]);
        const nVal = parseInt(resN && resN[0], 16);
        const pVal = parseInt(resN && resN[1], 16);
        if (!Number.isInteger(nVal) || nVal < 0 || !Number.isInteger(pVal) || pVal < 0) throw new Error("BAD_VAULT_NONCE");
        cachedVaultNonce = nVal;
        cachedPendingNonce = pVal;
      }
      if (cachedScan === null) {
        cachedScan = await scanVaultOutgoingOnce(cfg.vault, minAtMs, { maxPages: 8 });
      }
      if (!cachedScan.ok || (minAtMs > 0 && !cachedScan.complete)) {
        return { ok: false, status: 502, code: "VAULT_SCAN_FAIL", error: "读链核验专户流水未完成（已拒绝解锁防重发），请稍后重试" };
      }
      const outByTo = {};
      for (const it of cachedScan.items) {
        const toA = low(it && it.to && it.to.hash);
        if (toA) (outByTo[toA] || (outByTo[toA] = [])).push(it);
      }
      for (const t of targets) {
        const cls = classifyUserVaultTransfers(outByTo[low(t.to)] || [], {
          vault: low(cfg.vault),
          user: low(t.to),
          tokenAddr: low(t.tokenAddr),
          tokenDec: Number.isInteger(t.tokenDec) ? t.tokenDec : 18,
          depositAtMs: minAtMs,
          recordedRefundTxs: recRefundSet,
          recordedOutWeiByTxTo
        });
        if (cls.unrecordedOuts && cls.unrecordedOuts.length > 0) {
          return {
            ok: false, status: 409, code: "ALREADY_SENT_ONCHAIN", tx: cls.unrecordedOuts[0].tx,
            error: "🚨 链上检测到专户已向 " + t.to + " 转出未核销资金（" + cls.unrecordedOuts[0].tx.slice(0, 14) + "…），严禁解锁重发！请立即核销该交易。"
          };
        }
      }
      return { ok: true, vaultNonce: cachedVaultNonce, pendingNonce: cachedPendingNonce };
    };

    const toDelete = [];
    const pinNonces = []; // broadcasting 解锁后永久保留 K_PAY_NONCE，确保重发只能用同 EVM nonce 替换原交易
    const clearNonces = []; // 已确认链上回滚或 nonce 已被替代消耗的 broadcasted 单，可安全清理 K_PAY_NONCE
    const txCheckCache = {};
    const nowMs = Date.now();
    for (const id of ids) {
      const cur = stRes.map[id];
      if (!cur) continue;
      if (cur.state === "paid") {
        return J({ ok: false, code: "ALREADY_PAID", error: "打款单 " + id + " 已核销完成，不可释放！" }, 409);
      }
      if (cur.lockToken !== tok) {
        return J({ ok: false, code: "LOCK_MISMATCH", error: "打款单 " + id + " 锁凭证不匹配，拒绝释放！" }, 409);
      }
      const curV2PayAddr = low(cur.contractAddr || cur.batchSenderV2 || "");
      const lockUsedV2Pay = Boolean((cur.channel === "v2" || isAddr(cur.batchSenderV2)) && isAddr(curV2PayAddr));
      if (cur.state === "acquired") {
        toDelete.push(id);
      } else if (cur.state === "broadcasting") {
        if (lockUsedV2Pay && v2PayExecMap[cur.orderId || payoutOrderId(id)] === false) {
          if (!userRejected && !(forceNonceAudit && (nowMs - (Number(cur.broadcastingAt) || 0)) >= 15000)) {
            return J({ ok: false, code: "BROADCAST_UNCERTAIN", error: "🚨 该笔打款已进入广播阶段，请等待 15 秒后点「核验 V2 未执行并解锁」或贴交易核销。" }, 409);
          }
          // Fable B1 + Astra B6：V2 broadcasting 解锁同样要求 pending===latest 且 allowance(vault, V2)===0 切断一切在途未回报交易！
          let nPay;
          try { nPay = await ensureV2PayNonces(); } catch (e) {
            return J({ ok: false, error: "读链核验专户 latest/pending nonce 失败，请稍后重试。" }, 502);
          }
          if (nPay.pending !== nPay.latest) {
            return J({ ok: false, code: "TX_STILL_PENDING", error: "🚨 专户链上 pending/latest nonce 不一致（pending=" + nPay.pending + " !== latest=" + nPay.latest + "），严禁解锁！" }, 409);
          }
          const alKeyP = low(cur.tokenAddr || "") + ":" + curV2PayAddr;
          if (v2PayAllowCache[alKeyP] === undefined) {
            const alRp = await readTokenAllowanceStrict(cur.tokenAddr, cfg.vault, curV2PayAddr);
            if (!alRp.ok) return J({ ok: false, error: "读链核验 V2 授权失败：" + alRp.error }, 502);
            v2PayAllowCache[alKeyP] = alRp.wei;
          }
          if (v2PayAllowCache[alKeyP] > 0n) {
            return J({
              ok: false,
              code: "ALLOWANCE_NONZERO",
              contractAddr: curV2PayAddr,
              tokenAddr: low(cur.tokenAddr || ""),
              tokenSym: cur.tokenSym || "AiLGNS",
              allowanceWei: v2PayAllowCache[alKeyP].toString(),
              error: "🚨 专户对 V2 合约仍有未归零的 " + (cur.tokenSym || "代币") + " 授权！请先 approve(0) 归零并出块后再解锁！"
            }, 409);
          }
          toDelete.push(id);
          clearNonces.push(id);
          continue;
        }
        // V1 传统通道：绝不单凭客户端声明解锁！必须同时满足 latest === pending === vaultNonceBefore + 全量流水零转出，并保留历史证明钉住该 nonce！
        if (!userRejected && !(forceNonceAudit && (nowMs - (Number(cur.broadcastingAt) || 0)) >= 30000)) {
          return J({ ok: false, code: "BROADCAST_UNCERTAIN", error: "🚨 该笔打款已进入广播阶段且未收到钱包明确拒签（4001），严禁自动解锁！请等待 30 秒后点「链上核验未发出」或贴哈希核销。" }, 409);
        }
        let aud;
        try {
          aud = await ensureVaultAudit(Number(cur.lockedAt) || 0, [cur]);
        } catch (e) {
          return J({ ok: false, error: "读链核验专户 latest/pending nonce 失败，严禁在结果未明时解锁！请稍后重试。" }, 502);
        }
        if (!aud.ok) return J({ ok: false, code: aud.code, tx: aud.tx || "", error: aud.error }, aud.status);
        if (!Number.isInteger(cur.vaultNonceBefore)) {
          return J({ ok: false, code: "NONCE_UNPROVABLE", error: "🚨 该笔广播锁缺少加锁前专户 nonce 记录，严禁解锁重发，请人工到中文账本核查！" }, 409);
        }
        if (aud.pendingNonce !== aud.vaultNonce) {
          return J({ ok: false, code: "TX_STILL_PENDING", error: "🚨 专户链上 pending/latest nonce 不一致（pending=" + aud.pendingNonce + " !== latest=" + aud.vaultNonce + "），原交易可能尚未出块，严禁解锁重发！" }, 409);
        }
        if (aud.vaultNonce !== cur.vaultNonceBefore) {
          return J({ ok: false, code: "NONCE_ADVANCED", error: "🚨 链上检测到专户在广播后已发出新交易（nonce 已由 " + cur.vaultNonceBefore + " 增至 " + aud.vaultNonce + "），严禁解锁重发！请到中文账本核查该笔交易并粘贴哈希核销！" }, 409);
        }
        const prevPnRel = nonceResRel.map[id];
        const prevHistRel = (prevPnRel && Array.isArray(prevPnRel.history)) ? prevPnRel.history : (Array.isArray(cur.nonceHistory) ? cur.nonceHistory : []);
        pinNonces.push({
          id,
          rec: {
            payoutId: id,
            pinnedNonce: cur.vaultNonceBefore,
            reason: userRejected ? "user_rejected" : "force_nonce_audit",
            at: nowMs,
            ...(prevHistRel.length ? { history: prevHistRel } : {})
          }
        });
        toDelete.push(id);
      } else if (cur.state === "broadcasted") {
        const txL = low(cur.payTx || "");
        if (!isTx(txL)) {
          return J({ ok: false, code: "BROADCAST_UNCERTAIN", error: "打款单 " + id + " 处于已广播状态但缺少交易哈希，拒绝自动解锁！" }, 409);
        }
        if (txCheckCache[txL] === undefined) {
          try {
            const [rcChk, txObjChk] = await Promise.all([
              rpc("eth_getTransactionReceipt", [txL]),
              rpc("eth_getTransactionByHash", [txL])
            ]);
            txCheckCache[txL] = { rc: rcChk, txObj: txObjChk };
          } catch (e) {
            return J({ ok: false, error: "读链核验交易回执或内存池状态失败，严禁在结果未明时解锁！请稍后重试。" }, 502);
          }
        }
        const { rc: rcChk, txObj: txObjChk } = txCheckCache[txL];
        if (rcChk) {
          if (rcChk.status !== "0x0") {
            return J({ ok: false, code: "TX_SUCCEEDED", payTx: txL, error: "🚨 链上证实交易 " + txL.slice(0, 14) + "… 已成功上链！严禁解锁重发，请立即点「一键核销」！" }, 409);
          }
          toDelete.push(id);
          clearNonces.push(id);
        } else if (lockUsedV2Pay && v2PayExecMap[cur.orderId || payoutOrderId(id)] === false && (userRejected || forceNonceAudit)) {
          // Fable B1 + Astra B6：V2 broadcasted 无回执必须先证实 txObj===null + pending===latest + (nonce已占位 OR allowance===0)！
          if (txObjChk !== null) {
            return J({ ok: false, code: "TX_STILL_PENDING", payTx: txL, error: "🚨 打款交易 " + txL.slice(0, 14) + "… 仍在内存池排队（未回滚也未掉出），严禁解锁！" }, 409);
          }
          let nPay;
          try { nPay = await ensureV2PayNonces(); } catch (e) {
            return J({ ok: false, error: "读链核验专户 latest/pending nonce 失败，请稍后重试。" }, 502);
          }
          if (nPay.pending !== nPay.latest) {
            return J({ ok: false, code: "TX_STILL_PENDING", error: "🚨 专户链上 pending/latest nonce 不一致（pending=" + nPay.pending + " !== latest=" + nPay.latest + "），严禁解锁！" }, 409);
          }
          const nonceConsumedP = Number.isInteger(cur.verifiedTxNonce) && nPay.latest > cur.verifiedTxNonce;
          if (!nonceConsumedP) {
            const alKeyP = low(cur.tokenAddr || "") + ":" + curV2PayAddr;
            if (v2PayAllowCache[alKeyP] === undefined) {
              const alRp = await readTokenAllowanceStrict(cur.tokenAddr, cfg.vault, curV2PayAddr);
              if (!alRp.ok) return J({ ok: false, error: "读链核验 V2 授权失败：" + alRp.error }, 502);
              v2PayAllowCache[alKeyP] = alRp.wei;
            }
            if (v2PayAllowCache[alKeyP] > 0n) {
              return J({
                ok: false,
                code: "ALLOWANCE_NONZERO",
                contractAddr: curV2PayAddr,
                tokenAddr: low(cur.tokenAddr || ""),
                tokenSym: cur.tokenSym || "AiLGNS",
                allowanceWei: v2PayAllowCache[alKeyP].toString(),
                error: "🚨 专户对 V2 合约仍有未归零的 " + (cur.tokenSym || "代币") + " 授权！请先 approve(0) 归零并出块后再解锁！"
              }, 409);
            }
          }
          toDelete.push(id);
          clearNonces.push(id);
        } else {
          // V1 传统通道铁律：broadcasted 无回执须实证 replacedByCancelTx 消费 verifiedTxNonce 且回滚/0 转账！
          const replacedByCancelTx = low(b.replacedByCancelTx || b.cancelTx || "");
          if (txObjChk !== null || !Number.isInteger(cur.verifiedTxNonce) || !isTx(replacedByCancelTx)) {
            return J({
              ok: false,
              code: "TX_STILL_PENDING",
              payTx: txL,
              error: "🚨 交易 " + txL.slice(0, 14) + "… 未确认链上回滚（严禁仅凭流水扫描解锁）。若已在钱包用同 nonce 取消/替代该交易，请提交替代交易哈希（replacedByCancelTx）链上核验，或贴真实打款哈希核销！"
            }, 409);
          }
          const recipsRel = ids.map((rid) => low(stRes.map[rid] && stRes.map[rid].to)).filter(isAddr);
          const chkRel = await verifyCancelOrNoopTx(cfg.vault, cur.verifiedTxNonce, replacedByCancelTx, low(cur.tokenAddr || ""), recipsRel);
          if (!chkRel.ok) {
            return J({ ok: false, code: chkRel.code, tx: chkRel.tx || "", error: chkRel.error }, chkRel.status || 409);
          }
          toDelete.push(id);
          clearNonces.push(id);
        }
      } else {
        return J({ ok: false, error: "打款单 " + id + " 处于未知状态，拒绝自动解锁！" }, 409);
      }
    }

    if (pinNonces.length) {
      await Promise.all(pinNonces.map((pn) => kv.put(K_PAY_NONCE + pn.id, JSON.stringify(pn.rec))));
    }
    if (toDelete.length) {
      await Promise.all(toDelete.map((id) => kv.delete(K_PAY_STATE + id)));
      await prunePayBroadcastIndex(kv, toDelete).catch(() => {});
    }
    if (clearNonces.length) {
      await Promise.all(clearNonces.map((id) => kv.delete(K_PAY_NONCE + id).catch(() => {})));
    }
    return J({
      ok: true,
      released: toDelete.length,
      releasedIds: toDelete,
      ...(pinNonces.length ? { pinnedNonce: pinNonces[0].rec.pinnedNonce } : {})
    });
  }

  // 4.20 一键批量发放分红/本金链上回执核销（逐笔独立权威键 + 交易先占防重放 + 严格区块时间与精确整数守恒 + 显式冲突隔离）
  if (act === "batch_mark_paid") {
    const payTx = low(b.payTx || b.tx || "");
    const rawIds = Array.isArray(b.payoutIds) ? b.payoutIds : [];
    const ids = [...new Set(rawIds.map((x) => String(x || "").trim()).filter(Boolean))];
    const maxPayChunk = BATCH_MAX_ANY;
    if (!isTx(payTx) || !ids.length || ids.length > maxPayChunk) {
      return J({ ok: false, error: "缺少合法打款交易号或打款单列表（单批 1–" + maxPayChunk + " 笔）" }, 400);
    }
    if (!isAddr(cfg.vault)) return J({ ok: false, error: "尚未绑定专户地址" }, 400);

    const [enRes, pyRes, rfLedRes, payLedRes, blRes, stRes, rftxRes, rfDoneRes, rfTxUsePayChk, rfBcPayChk, txUseRes, legacyPtxRes] = await Promise.all([
      kvGetArrayStrict(kv, K_ENTRIES, "份额表"),
      kvGetArrayStrict(kv, K_PAYOUTS, "打款表"),
      loadRfLedgerStrict(kv),
      loadPayLedgerStrict(kv),
      loadBlacklistMapStrict(kv),
      loadPayStatesStrict(kv, ids),
      kvGetTextStrict(kv, "lpmatch:rftx:" + payTx, "退款交易防重键"),
      kvGetTextStrict(kv, K_RF_DONE_TX + payTx, "退款权威交易键"),
      kvGetJsonStrict(kv, K_RF_TX_USE + payTx, "退款交易消费键"),
      loadPendingRfBroadcasts(kv).catch(() => null),
      kvGetJsonStrict(kv, K_PAY_TX_USE + payTx, "打款交易消费键"),
      kvGetTextStrict(kv, "lpmatch:ptx:" + payTx, "历史打款交易键")
    ]);
    const firstErr = !enRes.ok ? enRes.error : !pyRes.ok ? pyRes.error : !rfLedRes.ok ? rfLedRes.error
      : !payLedRes.ok ? payLedRes.error : !blRes.ok ? blRes.error : !stRes.ok ? stRes.error
      : !rftxRes.ok ? rftxRes.error : !rfDoneRes.ok ? rfDoneRes.error : !rfTxUsePayChk.ok ? rfTxUsePayChk.error
      : rfBcPayChk === null ? "在途退款广播索引读取失败" : !txUseRes.ok ? txUseRes.error
      : !legacyPtxRes.ok ? legacyPtxRes.error : "";
    if (firstErr) return J({ ok: false, error: firstErr }, 503);

    if (isTxUsedInRefundLedger(payTx, rfLedRes, rftxRes.data, rfDoneRes.data, rfTxUsePayChk.data, rfBcPayChk)) {
      return J({ ok: false, code: "REFUND_TX_REPLAY", error: "🚨 跨账本防重放拦截：该交易哈希已用于发车前退款（或在途广播），严禁拿退款交易核销分红/本金！" }, 400);
    }

    let entries = enRes.data;
    let prMetaBatch;
    try {
      prMetaBatch = await mergePendingPayoutReqs(kv, pyRes.data, { strict: true, withMeta: true });
    } catch (e) {
      return J({ ok: false, error: (e && e.message) || "待打款请求键枚举失败" }, 503);
    }
    let payouts = prMetaBatch.payouts;
    const payStatesMap = stRes.map;
    entries = reconcileEntriesWithRefundLedger(entries, rfLedRes).entries;
    const prc0 = reconcileWithPayLedger(entries, payouts, payLedRes, payStatesMap, rfLedRes);
    entries = prc0.entries;
    payouts = prc0.payouts;
    // Fable/Astra 死锁破解：仅当批次包含尚未广播上链的打款单时才受待校准门禁拦截；已广播上链（broadcasting/broadcasted/paid）的在途批次允许完成幂等回执核销！
    const allAlreadyOnchainBmp = ids.every((id) => {
      const s = payStatesMap[id];
      return Boolean(s && (s.state === "broadcasting" || s.state === "broadcasted" || s.state === "paid"));
    });
    if (!allAlreadyOnchainBmp) {
      const rsLkBmp = await checkResyncLockBusy(kv);
      if (!rsLkBmp.ok) return J({ ok: false, error: rsLkBmp.error }, 503);
      if (rsLkBmp.busy) return J({ ok: false, code: "RESYNC_IN_PROGRESS", error: rsLkBmp.error }, 409);
      const hasRewardInBmp = ids.some((id) => {
        const p = payouts.find((x) => x && x.id === id);
        return p && p.kind === "reward";
      });
      if (hasRewardInBmp) {
        const legRsBmp = await hasPendingLegacyResyncStrict(kv);
        if (!legRsBmp.ok) return J({ ok: false, error: legRsBmp.error }, 503);
        if (legRsBmp.pending) {
          return J({ ok: false, code: "LEGACY_SETTLEMENT_RESYNC_REQUIRED", error: "🚨 检测到历史跨池分账（" + legRsBmp.roundId + "）尚未校准，已拦截未广播批量分红核销！请先完成一键冲正分账。" }, 409);
        }
      }
    }

    let rc = null, blk = null, batchTxObj = null;
    try {
      [rc, batchTxObj] = await Promise.all([
        rpc("eth_getTransactionReceipt", [payTx]),
        rpc("eth_getTransactionByHash", [payTx])
      ]);
      if (rc && rc.status === "0x1" && rc.blockNumber) {
        blk = await rpc("eth_getBlockByNumber", [rc.blockNumber, false]);
      }
    } catch (e) {
      return J({ ok: false, error: "读链核验批量打款交易及区块时间失败，请 3 秒后重试（不会重复发币）" }, 502);
    }
    if (!rc || rc.status !== "0x1") return J({ ok: false, error: "链上未确认该笔批量打款交易成功" }, 400);
    const payBlockAtMs = (blk && blk.timestamp) ? parseInt(blk.timestamp, 16) * 1000 : 0;
    if (!(payBlockAtMs > 0)) {
      return J({ ok: false, error: "读链获取区块时间失败，为防误用历史旧交易已暂停核销，请 3 秒后重试" }, 502);
    }
    // Fable W9 / Astra W3：回执已存在时必须拿到完整交易对象与合法 nonce，严禁静默跳过发送方与 nonce 校验！
    if (!batchTxObj || typeof batchTxObj !== "object") {
      return J({ ok: false, code: "TX_OBJ_MISSING", error: "读链缺少完整批量打款交易对象（无法核验发送方与 nonce），请 3 秒后重试！" }, 502);
    }
    if (low(batchTxObj.from) !== low(cfg.vault)) {
      return J({ ok: false, code: "TX_NOT_FROM_VAULT", error: "🚨 该笔批量打款交易发送方不是官方专户，拒绝核销！" }, 409);
    }
    const pnB = parseInt(batchTxObj.nonce, 16);
    if (!Number.isInteger(pnB) || pnB < 0) {
      return J({ ok: false, code: "BAD_TX_NONCE", error: "读链批量打款交易 nonce 格式异常，请 3 秒后重试！" }, 502);
    }
    const settledBatchNonce = pnB;
    let lockedV2BatchPay = "";
    const nowMsChChk = Date.now();
    for (const id of ids) {
      const s = payStatesMap[id];
      if (s && isPayLockBlocking(s, nowMsChChk) && (s.channel === "v2" || isAddr(s.batchSenderV2))) {
        const expV2 = low(s.contractAddr || s.batchSenderV2);
        if (expV2 && low(batchTxObj.to) !== expV2) {
          return J({ ok: false, code: "CHANNEL_MISMATCH", error: "🚨 打款单 " + id + " 已锁定 V2 防重合约（" + expV2 + "），严禁以非 V2 交易核销！" }, 409);
        }
        if (expV2) lockedV2BatchPay = expV2;
      }
    }
    const verifyV2BatchPayAddr = lockedV2BatchPay || (isAddr(cfg.batchSenderV2) ? low(cfg.batchSenderV2) : "");
    const usedV2BatchPayTx = Boolean(verifyV2BatchPayAddr && low(batchTxObj.to) === verifyV2BatchPayAddr);

    const alreadySettledSameTx = [];
    const conflicts = [];
    const toSettle = [];
    const lockTok = String(b.payLockToken || b.lockToken || "").trim();
    const manualReconcile = b.manualReconcile === true;
    const nowMsLockChk = Date.now();
    const replacedOldTxs = new Set();
    let batchNonceMismatch = false;
    let commonTok = "", commonSym = "", commonDec = -1;

    for (const id of ids) {
      const py = payouts.find((x) => x && x.id === id);
      if (!py) return J({ ok: false, error: "找不到待打款单 " + id }, 404);
      const curSt = payStatesMap[id] || null;
      const doneRec = (curSt && curSt.state === "paid") ? curSt : (payLedRes.byPayout && payLedRes.byPayout[id]);
      if (py.status === "paid" || doneRec) {
        const doneTx = low((doneRec && doneRec.payTx) || py.payTx || "");
        if (doneTx === payTx) { alreadySettledSameTx.push(id); continue; }
        conflicts.push({ payoutId: id, existingPayTx: doneTx, submittedPayTx: payTx });
        continue;
      }
      const toAddr = low(py.to);
      if (!isAddr(toAddr) || toAddr === low(cfg.vault)) {
        return J({ ok: false, error: "打款单 " + id + " 收款地址不适用于批量链上核销" }, 400);
      }
      // 统一核销准入与锁所有权校验（仅使用链上已实证的 verifiedTxNonce 校验加速替换；无锁历史补录须显式 manualReconcile=true）
      let replacedTxForItem = "";
      if (curSt && isPayLockBlocking(curSt, nowMsLockChk)) {
        const owned = Boolean(lockTok && curSt.lockToken === lockTok);
        const sameBroadcastTx = curSt.state === "broadcasted" && isTx(curSt.payTx) && low(curSt.payTx) === payTx;
        if (curSt.state === "broadcasted" && isTx(curSt.payTx) && low(curSt.payTx) !== payTx && !usedV2BatchPayTx) {
          const verifiedOldN = Number.isInteger(curSt.verifiedTxNonce) ? curSt.verifiedTxNonce : null;
          const rep = await verifyReplacedBroadcastTx(cfg.vault, curSt.payTx, payTx, rc, verifiedOldN, curSt.vaultNonceBefore);
          if (!rep.ok) {
            return J({ ok: false, code: "BROADCAST_TX_MISMATCH", error: "🚨 打款单 " + id + " 已绑定广播交易 " + curSt.payTx.slice(0, 14) + "…，且链上未证实已被新交易同 nonce 替换（" + rep.reason + "），拒绝改绑！" }, 409);
          }
          replacedTxForItem = rep.replacedTx;
          replacedOldTxs.add(rep.replacedTx);
        } else if (!owned && !sameBroadcastTx && !usedV2BatchPayTx) {
          return J({ ok: false, code: "LOCK_MISMATCH", error: "🚨 打款单 " + id + " 正由其他会话锁定（状态：" + curSt.state + "），锁凭证不匹配，拒绝跨会话核销！" }, 409);
        }
        const expNItem = Number.isInteger(curSt.pinnedNonce) ? curSt.pinnedNonce : curSt.plannedNonce;
        if (settledBatchNonce !== null && Number.isInteger(expNItem) && settledBatchNonce !== expNItem) {
          batchNonceMismatch = true;
        }
      } else if (!manualReconcile && !usedV2BatchPayTx) {
        return J({ ok: false, code: "NO_ACTIVE_LOCK", error: "打款单 " + id + " 没有有效的广播锁记录（或锁已过期）。若系离线历史打款补录，请显式启用人工对账补录（manualReconcile）！" }, 409);
      }
      const meta = trustedTokenMetaForPayout(py);
      if (!meta) return J({ ok: false, error: "打款单 " + id + " 币种不在官方可信白名单内" }, 400);
      if (!commonTok) { commonTok = meta.addr; commonSym = meta.sym; commonDec = meta.dec; }
      else if (meta.addr !== commonTok || meta.dec !== commonDec) {
        return J({ ok: false, error: "同一批次必须为相同币种" }, 400);
      }
      const reqWei = payoutReqWei(py, meta);
      if (reqWei <= 0n) return J({ ok: false, error: "打款单 " + id + " 金额异常（≤ 0 或超精度）" }, 400);
      const reqAtMs = Number(py.reqAt) || 0;
      if (!(reqAtMs > 0) || payBlockAtMs < reqAtMs - 15000) {
        return J({ ok: false, code: "OLD_TX", error: "打款单 " + id + " 核验失败：链上区块时间早于或缺失待打款单生成时间，严禁拿历史旧交易核销！" }, 400);
      }
      // 广播后若命中黑名单：币已上链，绝不阻断同批其它单，如实记账并标 flaggedBlacklist + 紧急告警
      const blPost = getRefundBlockInfo(toAddr, blRes.map);
      toSettle.push({
        py,
        toAddr,
        reqWei,
        meta,
        replacedTx: replacedTxForItem,
        flaggedBlacklist: !!blPost,
        blReason: blPost ? String(blPost.reason || "广播后已列入防盗黑名单") : ""
      });
    }

    const txUseRec = (!txUseRes.missing && txUseRes.data && typeof txUseRes.data === "object")
      ? txUseRes.data
      : { payTx, tokenAddr: commonTok, tokenSym: commonSym, records: {} };

    if (!toSettle.length) {
      // 幂等自愈派生视图（重读合并后实时纳入 post-merge shortfalls，全量回传 reconcileConflicts 与 reconciliationRequired）
      let healed = false;
      const healTargetUsers = alreadySettledSameTx.map((id) => {
        const p = payouts.find((x) => x && x.id === id);
        return p ? low(p.to) : "";
      }).filter(Boolean);
      let healMergeShortfalls = [];
      if (alreadySettledSameTx.length > 0) {
        const nextRecsHeal = { ...(txUseRec.records || {}) };
        let hTok = txUseRec.tokenAddr || "";
        let hSym = txUseRec.tokenSym || "";
        const healUpdatedPayouts = [];
        for (const id of alreadySettledSameTx) {
          const rec = (payStatesMap[id] && payStatesMap[id].state === "paid") ? payStatesMap[id] : payLedRes.byPayout[id];
          const pyObj = payouts.find((x) => x && x.id === id);
          if (pyObj) healUpdatedPayouts.push(pyObj);
          if (rec) {
            if (!payLedRes.byPayout[id]) payLedRes.byPayout[id] = rec;
            if (!Array.isArray(payLedRes.recent)) payLedRes.recent = [];
            if (!payLedRes.recent.some((r) => r && r.payoutId === id)) {
              payLedRes.recent.unshift(rec);
              if (payLedRes.recent.length > 1000) payLedRes.recent = payLedRes.recent.slice(0, 1000);
            }
            nextRecsHeal[id] = { to: low(rec.to), paidWei: String(rec.paidWei || "0"), status: "committed", at: rec.at || Date.now() };
            if (!hTok && rec.tokenAddr) hTok = low(rec.tokenAddr);
            if (!hSym && rec.tokenSym) hSym = rec.tokenSym;
          }
        }
        const usedByToHeal = {};
        for (const r of Object.values(nextRecsHeal)) {
          if (r && isAddr(r.to)) usedByToHeal[low(r.to)] = (toBi(usedByToHeal[low(r.to)] || "0") + toBi(r.paidWei)).toString();
        }
        const pendExitHealB = new Set(payouts.filter((p) => p && p.status === "requested" && p.kind === "principal" && !p.partialRelease && p.subKind !== "partial_release" && p.entryId).map((p) => String(p.entryId)));
        const healFails = [];
        await Promise.all([
          kv.put(K_PAY_TX_USE + payTx, JSON.stringify({ payTx, tokenAddr: hTok, tokenSym: hSym, records: nextRecsHeal, updatedAt: Date.now() })).catch((e) => { healFails.push("tx_use:" + ((e && e.message) || e)); }),
          kv.put(K_PAY_LEDGER, JSON.stringify({ byPayout: payLedRes.byPayout, recent: payLedRes.recent })).catch((e) => { healFails.push("ledger:" + ((e && e.message) || e)); }),
          mergeEntriesFreshAndPut(kv, entries, [], null, { pendingExitEntryIds: pendExitHealB }).then((mr) => { healMergeShortfalls = (mr && mr.shortfalls) || []; }).catch((e) => { healFails.push("entries:" + ((e && e.message) || e)); }),
          mergePayoutsFreshAndPut(kv, healUpdatedPayouts, []).catch((e) => { healFails.push("payouts:" + ((e && e.message) || e)); }),
          kv.put("lpmatch:ptx:" + payTx, JSON.stringify({ batch: true, payTx, tokenAddr: hTok, tokenSym: hSym, payoutIds: Object.keys(nextRecsHeal), usedByTo: usedByToHeal, updatedAt: Date.now() })).catch((e) => { healFails.push("ptx:" + ((e && e.message) || e)); })
        ]);
        const healIssues = collectPayoutReconcileIssues(alreadySettledSameTx, healTargetUsers, payStatesMap, payLedRes, (prc0.conflicts || []).concat(healMergeShortfalls));
        if (healFails.length) {
          return J({ ok: false, partialSync: true, ledgerCommitted: true, payTx, ...healIssues, error: "⚠️ 权威打款键已落盘（绝不重发），自愈部分超时（" + healFails.join("; ") + "），请再点一次核销！" }, 503);
        }
        // Astra W6：保留所有出现在 reconcileConflicts 中的订单 K_PAY_REQ，而非仅 post-merge shortfalls！
        const retainReqHeal = new Set((healIssues.reconcileConflicts || []).map((c) => c && c.payoutId).filter(Boolean));
        if (healIssues.reconciliationRequired) {
          for (const sid of alreadySettledSameTx) {
            const pObj = payouts.find((x) => x && x.id === sid);
            if (pObj && (healIssues.reconcileConflicts || []).some((c) => !c.user || low(c.user) === low(pObj.to))) retainReqHeal.add(sid);
          }
        }
        await Promise.all([
          prunePayBroadcastIndex(kv, alreadySettledSameTx).catch(() => {}),
          ...alreadySettledSameTx.filter((sid) => !retainReqHeal.has(sid)).map((sid) => kv.delete(K_PAY_REQ + sid).catch(() => {})),
          ...alreadySettledSameTx.map((sid) => kv.delete(K_PAY_NONCE + sid).catch(() => {}))
        ]);
        healed = true;
        const results = [
          ...alreadySettledSameTx.map((id) => ({ payoutId: id, status: "already_settled_same_tx", payTx })),
          ...conflicts.map((c) => ({ payoutId: c.payoutId, status: "conflict_other_tx", payTx: c.existingPayTx, expectedPayTx: payTx }))
        ];
        if (conflicts.length > 0) {
          try {
            await alertOwner(env, kv, "lpmatch:payconflict:" + payTx.slice(0, 14), 1800, "🚨 批量核销检测到 " + conflicts.length + " 笔交易归属冲突（疑似重复打款）：" + conflicts.map((c) => c.payoutId).join("、") + "，请立即核对账本！", "#/lpmatch/admin", false);
          } catch (e) {}
          return J({
            ok: false, hasConflicts: true, ledgerCommitted: alreadySettledSameTx.length > 0, healed, payTx,
            settledCount: 0, settledIds: [], alreadySettledSameTx, conflicts, ...healIssues, results,
            error: "🚨 检测到 " + conflicts.length + " 笔打款单已由其它交易号核销（疑似重复打款冲突），禁止自动清除草稿，请立即核对链上账本！"
          }, 409);
        }
        return J({
          ok: true, ledgerCommitted: true, healed, payTx, settledCount: 0,
          alreadySettledCount: alreadySettledSameTx.length, alreadySettledSameTx, settledIds: [], conflicts: [], ...healIssues, results
        });
      }
      const healIssuesEmpty = collectPayoutReconcileIssues([], [], payStatesMap, payLedRes, prc0.conflicts);
      const resultsEmpty = conflicts.map((c) => ({ payoutId: c.payoutId, status: "conflict_other_tx", payTx: c.existingPayTx, expectedPayTx: payTx }));
      if (conflicts.length > 0) {
        try {
          await alertOwner(env, kv, "lpmatch:payconflict:" + payTx.slice(0, 14), 1800, "🚨 批量核销检测到 " + conflicts.length + " 笔交易归属冲突（疑似重复打款）：" + conflicts.map((c) => c.payoutId).join("、") + "，请立即核对账本！", "#/lpmatch/admin", false);
        } catch (e) {}
        return J({
          ok: false, hasConflicts: true, ledgerCommitted: false, healed: false, payTx,
          settledCount: 0, settledIds: [], alreadySettledSameTx: [], conflicts, ...healIssuesEmpty, results: resultsEmpty,
          error: "🚨 检测到 " + conflicts.length + " 笔打款单已由其它交易号核销（疑似重复打款冲突），禁止自动清除草稿，请立即核对链上账本！"
        }, 409);
      }
      return J({
        ok: true, ledgerCommitted: true, healed: false, payTx, settledCount: 0,
        alreadySettledCount: 0, alreadySettledSameTx: [], settledIds: [], conflicts: [], ...healIssuesEmpty, results: []
      });
    }

    // 汇总本批各收款人应付总额 + 从权威账本推导该交易已消耗额度，严格执行精确整数守恒（短付或超额均拦截！）
    const needByTo = {};
    const maxReqAtByTo = {};
    const selfMatch = {};
    for (const it of toSettle) {
      needByTo[it.toAddr] = (needByTo[it.toAddr] || 0n) + it.reqWei;
      const rAt = Number(it.py.reqAt) || 0;
      if (rAt > (maxReqAtByTo[it.toAddr] || 0)) maxReqAtByTo[it.toAddr] = rAt;
      selfMatch[it.py.id] = { to: it.toAddr, wei: it.reqWei };
    }
    const usage = computePayTxUsedByTo(payTx, txUseRec, legacyPtxRes.data, payLedRes, payStatesMap, payouts, selfMatch);
    if (usage.legacySingleId && !selfMatch[usage.legacySingleId] && !alreadySettledSameTx.includes(usage.legacySingleId)) {
      return J({ ok: false, error: "该笔打款交易号已被历史单笔核销占用（" + usage.legacySingleId + "），严禁重复使用！" }, 400);
    }

    // V2 合约回执精准逐单绑定 OrderTransferred 严格 1:1 全集合核验（Astra R7 B14：废除 allowSubset，从 toSettle ∪ alreadySettledSameTx ∪ txUseRec.records 构建完整原交易订单集合！）
    if (usedV2BatchPayTx) {
      const v2PayMap = new Map();
      for (const it of toSettle) {
        v2PayMap.set(it.py.id, { id: it.py.id, orderId: payoutOrderId(it.py.id), to: it.toAddr, amtWei: it.reqWei });
      }
      for (const sid of alreadySettledSameTx) {
        if (v2PayMap.has(sid)) continue;
        const sRec = (payStatesMap[sid] && payStatesMap[sid].state === "paid") ? payStatesMap[sid] : (payLedRes.byPayout && payLedRes.byPayout[sid]);
        if (sRec) {
          v2PayMap.set(sid, { id: sid, orderId: sRec.v2OrderId || payoutOrderId(sid), to: low(sRec.to), amtWei: toBi(sRec.paidWei || sRec.reqWei || "0") });
        }
      }
      if (txUseRec && txUseRec.records && typeof txUseRec.records === "object") {
        for (const [pid, r] of Object.entries(txUseRec.records)) {
          if (!r || v2PayMap.has(pid)) continue;
          v2PayMap.set(pid, { id: pid, orderId: r.orderId || payoutOrderId(pid), to: low(r.to), amtWei: toBi(r.paidWei || "0") });
        }
      }
      const v2EvBatch = verifyV2OrderTransferredLogs(rc, verifyV2BatchPayAddr, cfg.vault, commonTok, Array.from(v2PayMap.values()));
      if (!v2EvBatch.ok) {
        return J({ ok: false, code: "V2_ORDER_LOG_MISMATCH", error: "🚨 " + v2EvBatch.error }, 400);
      }
    }

    for (const [toAddr, needWei] of Object.entries(needByTo)) {
      const sentWei = sumTransfer(rc, commonTok, cfg.vault, toAddr);
      const alreadyUsed = usage.usedByTo[toAddr] || 0n;
      const val = validatePayoutSettlement({
        reqWei: needWei,
        sentWei,
        alreadyUsedWei: alreadyUsed,
        reqAtMs: maxReqAtByTo[toAddr] || 0,
        payBlockAtMs,
        requireTime: true,
        allowOverpay: false
      });
      if (!val.ok) {
        return J({
          ok: false,
          code: val.code,
          error: "链上回执精确金额校验未通过（" + val.code + "）：专户向 " + toAddr + " 实转 " + formatWeiExact(sentWei, commonDec) + " " + commonSym +
            "，应匹配总额 " + formatWeiExact(alreadyUsed + needWei, commonDec) + " " + commonSym + "（" + val.error + "）"
        }, 400);
      }
    }

    // 确定性构建每笔永久权威记录（纯 BigInt 整数微单位）
    const nowMs = Date.now();
    const settledIds = [];
    const flaggedBlacklistIds = [];
    const reconcileWarnings = [];
    const inboxJobs = [];
    const virtualPaidMicroMap = {};
    const nextRecords = { ...(txUseRec.records || {}) };
    const doneWrites = [];
    if (!Array.isArray(payLedRes.recent)) payLedRes.recent = [];

    for (const it of toSettle) {
      const py = it.py;
      const paidAmtStr = formatWeiExact(it.reqWei, it.meta.dec);
      const paidAmt = Number(paidAmtStr);
      const plan = py.kind === "reward"
        ? planRewardEntryCredits(entries, it.toAddr, { wei: it.reqWei, dec: it.meta.dec }, virtualPaidMicroMap)
        : { ok: true, credits: [], shortfallMicro: 0n };
      const shortfallMicroStr = (plan.shortfallMicro && plan.shortfallMicro > 0n) ? plan.shortfallMicro.toString() : "0";
      if (shortfallMicroStr !== "0") {
        reconcileWarnings.push({ payoutId: py.id, to: it.toAddr, shortfallMicro: shortfallMicroStr });
      }
      if (it.flaggedBlacklist) flaggedBlacklistIds.push({ payoutId: py.id, to: it.toAddr, reason: it.blReason });

      const doneRec = {
        v: 2,
        state: "paid",
        payoutId: py.id,
        kind: py.kind,
        ...(py.subKind ? { subKind: py.subKind } : (py.partialRelease ? { subKind: "partial_release" } : (py.kind === "principal" ? { subKind: "exit_principal" } : {}))),
        ...(py.partialRelease || py.subKind === "partial_release" ? { partialRelease: true } : {}),
        ...(py.origPrincipalWei ? { origPrincipalWei: String(py.origPrincipalWei) } : {}),
        entryId: py.entryId || "",
        ...(py.rootEntryId ? { rootEntryId: py.rootEntryId } : {}),
        ...(py.reinvestId ? { reinvestId: py.reinvestId } : {}),
        to: it.toAddr,
        tokenAddr: commonTok,
        tokenSym: commonSym,
        tokenDec: it.meta.dec,
        paidWei: it.reqWei.toString(),
        reqWei: it.reqWei.toString(),
        paidAmt,
        paidAmtStr,
        payTx,
        at: nowMs,
        payBlockAtMs,
        by: auth.by,
        batchPayout: true,
        entryCredits: plan.credits,
        shortfallMicro: shortfallMicroStr,
        ...(settledBatchNonce !== null ? { verifiedTxNonce: settledBatchNonce } : {}),
        ...(batchNonceMismatch ? { nonceMismatch: true } : {}),
        ...(it.replacedTx ? { replacedTx: it.replacedTx } : {}),
        ...(manualReconcile ? { manualReconcile: true, manualReconcileReason: String(b.manualReconcileReason || b.reason || "admin_manual_reconcile").slice(0, 160) } : {}),
        ...(usedV2BatchPayTx ? { v2OrderId: payoutOrderId(py.id), batchSenderV2: low(cfg.batchSenderV2) } : {}),
        ...(it.flaggedBlacklist ? { flaggedBlacklist: true, blReason: it.blReason } : {})
      };
      doneWrites.push({ id: py.id, doneRec });
      nextRecords[py.id] = { to: it.toAddr, paidWei: it.reqWei.toString(), status: "committing", at: nowMs };
      settledIds.push(py.id);
      inboxJobs.push({
        to: it.toAddr,
        msg: (py.kind === "reward" ? "💰 撮合 LP 分红 " : "🔓 撮合 LP 原单币本金 ") + paidAmtStr + " " + commonSym + " 已链上打款至你的钱包。"
      });
    }

    // 混合重试自愈（Astra B8）：同批中先前已写入权威 paid 键的 alreadySettledSameTx 必须一并补入 K_PAY_TX_USE、K_PAY_LEDGER 与目标对账集合，绝不遗漏！
    const healedAlreadyUsers = [];
    for (const sid of alreadySettledSameTx) {
      const recPrev = (payStatesMap[sid] && payStatesMap[sid].state === "paid") ? payStatesMap[sid] : payLedRes.byPayout[sid];
      if (!recPrev) continue;
      if (!payLedRes.byPayout[sid]) payLedRes.byPayout[sid] = recPrev;
      if (!payLedRes.recent.some((r) => r && r.payoutId === sid)) payLedRes.recent.unshift(recPrev);
      if (!nextRecords[sid] || nextRecords[sid].status !== "committed") {
        nextRecords[sid] = { to: low(recPrev.to), paidWei: String(recPrev.paidWei || "0"), status: "committed", at: recPrev.at || nowMs };
      }
      if (isAddr(recPrev.to)) healedAlreadyUsers.push(low(recPrev.to));
    }

    // 严格落库顺序（单次写入 K_PAY_TX_USE 避免同键 1写/秒限流）：
    // 1a) 先写交易消费权威键（单次写入永久占位，立阻其它订单及退款侧重放同一 payTx）
    await kv.put(K_PAY_TX_USE + payTx, JSON.stringify({ payTx, tokenAddr: commonTok, tokenSym: commonSym, records: nextRecords, updatedAt: nowMs }));

    // 1b) 逐笔写入独立永久权威键 K_PAY_STATE（无 TTL、零跨单覆盖）
    const stateFails = [];
    await Promise.all(doneWrites.map((dw) => kvPutAgain(kv, K_PAY_STATE + dw.id, JSON.stringify(dw.doneRec)).catch((e) => { stateFails.push(dw.id + ":" + ((e && e.message) || e)); })));
    if (stateFails.length) {
      return J({
        ok: false,
        partialSync: true,
        payTx,
        error: "⚠️ 部分逐笔权威键写入超时（" + stateFails.join("; ") + "）。请直接用同一交易号再点一次「一键核销」自动补齐，绝不重发！"
      }, 503);
    }

    // 2) 全部逐笔权威键落盘成功 → 重读合并更新派生视图（绝不覆盖并发结息/新入单/新领取）+ 实时收集重读合并后真实差额！
    for (const dw of doneWrites) {
      payStatesMap[dw.id] = dw.doneRec;
      payLedRes.byPayout[dw.id] = dw.doneRec;
      if (!payLedRes.recent.some((r) => r && r.payoutId === dw.id)) payLedRes.recent.unshift(dw.doneRec);
    }
    if (payLedRes.recent.length > 1000) payLedRes.recent = payLedRes.recent.slice(0, 1000);

    const appliedBatch = reconcileWithPayLedger(entries, payouts, payLedRes, payStatesMap, rfLedRes);
    entries = appliedBatch.entries;
    payouts = appliedBatch.payouts;
    const allTargetIds = settledIds.concat(alreadySettledSameTx);
    const allTargetUsers = [...new Set(toSettle.map((it) => it.toAddr).concat(healedAlreadyUsers))];
    const updatedTargetPayouts = allTargetIds.map((sid) => payouts.find((x) => x && x.id === sid)).filter(Boolean);

    const finalUsedByTo = {};
    for (const r of Object.values(nextRecords)) {
      if (r && isAddr(r.to)) finalUsedByTo[low(r.to)] = (toBi(finalUsedByTo[low(r.to)] || "0") + toBi(r.paidWei)).toString();
    }
    const pendExitBatchP = new Set(payouts.filter((p) => p && p.status === "requested" && p.kind === "principal" && !p.partialRelease && p.subKind !== "partial_release" && p.entryId).map((p) => String(p.entryId)));
    const syncFails = [];
    let postMergeShortfallsB = [];
    await Promise.all([
      kv.put(K_PAY_LEDGER, JSON.stringify({ byPayout: payLedRes.byPayout, recent: payLedRes.recent })).catch((e) => { syncFails.push("ledger:" + ((e && e.message) || e)); }),
      mergeEntriesFreshAndPut(kv, entries, [], null, { pendingExitEntryIds: pendExitBatchP }).then((mr) => { postMergeShortfallsB = (mr && mr.shortfalls) || []; }).catch((e) => { syncFails.push("entries:" + ((e && e.message) || e)); }),
      mergePayoutsFreshAndPut(kv, updatedTargetPayouts, []).catch((e) => { syncFails.push("payouts:" + ((e && e.message) || e)); }),
      kv.put("lpmatch:ptx:" + payTx, JSON.stringify({ batch: true, payTx, tokenAddr: commonTok, tokenSym: commonSym, payoutIds: Object.keys(nextRecords), usedByTo: finalUsedByTo, updatedAt: nowMs })).catch((e) => { syncFails.push("ptx:" + ((e && e.message) || e)); })
    ]);
    const batchIssues = collectPayoutReconcileIssues(allTargetIds, allTargetUsers, payStatesMap, payLedRes, (appliedBatch.conflicts || []).concat(postMergeShortfallsB));
    if (manualReconcile || replacedOldTxs.size > 0 || batchNonceMismatch) {
      try { await alertOwner(env, kv, "lpmatch:payaudit:" + payTx.slice(0, 14), 1800, "🧾 批量打款审计记录（" + settledIds.length + " 笔）：" + (batchNonceMismatch ? ("⚠️ 钱包忽略指定 nonce，实际 #" + settledBatchNonce + " ") : "") + (replacedOldTxs.size ? ("钱包加速替换原交易 " + Array.from(replacedOldTxs).join(",") + " -> " + payTx) : ("核销 " + payTx)), "#/lpmatch/admin", !batchNonceMismatch); } catch (e) {}
    }

    // 紧急告警：广播后新拉黑 / 份额差额 / 跨交易冲突
    if (flaggedBlacklistIds.length > 0) {
      try { await alertOwner(env, kv, "lpmatch:postbl:" + payTx.slice(0, 14), 1800, "🚨 紧急审计：批量核销交易 " + payTx + " 包含 " + flaggedBlacklistIds.length + " 笔广播后已入黑名单单（" + flaggedBlacklistIds.map((x) => x.payoutId).join("、") + "），已如实记账并标审计！", "#/lpmatch/admin", false); } catch (e) {}
    }
    if (batchIssues.reconciliationRequired) {
      try { await alertOwner(env, kv, "lpmatch:shortfall:" + payTx.slice(0, 14), 1800, "⚠️ LP 拼车批量核销份额差额/对账差异告警（" + payTx + "）：发现 " + batchIssues.reconcileConflicts.length + " 项账务异常，请立即人工对账！", "#/lpmatch/admin", false); } catch (e) {}
    }

    if (syncFails.length) {
      // 派生同步失败时严禁删除 K_PAY_REQ / K_PAY_NONCE / 广播恢复索引，留待下次重试完整自愈！
      return J({
        ok: false,
        partialSync: true,
        ledgerCommitted: true,
        payTx,
        settledIds,
        ...batchIssues,
        error: "⚠️ 逐笔权威打款键已全部落盘（绝不会重复打款），但派生视图同步部分超时（" + syncFails.join("; ") + "）。请直接用同一交易号再点一次「一键核销」完成自愈，切勿重发！"
      }, 503);
    }

    // 全部派生同步确认落盘后，再清理恢复索引与 Nonce 钉住键；Astra W6：保留所有 reconcileConflicts / shortfallMicro 关联订单的 K_PAY_REQ！
    const retainReqIdsB = new Set([
      ...postMergeShortfallsB.map((s) => s && s.payoutId).filter(Boolean),
      ...reconcileWarnings.map((w) => w && w.payoutId).filter(Boolean),
      ...(batchIssues.reconcileConflicts || []).map((c) => c && c.payoutId).filter(Boolean)
    ]);
    if (batchIssues.reconciliationRequired) {
      const confUsersB = new Set((batchIssues.reconcileConflicts || []).map((c) => c && low(c.user)).filter(Boolean));
      const hasGlobalConfB = (batchIssues.reconcileConflicts || []).some((c) => c && !c.user);
      for (const sid of allTargetIds) {
        const pObj = payouts.find((x) => x && x.id === sid);
        if (hasGlobalConfB || (pObj && confUsersB.has(low(pObj.to)))) retainReqIdsB.add(sid);
      }
    }
    await Promise.all([
      prunePayBroadcastIndex(kv, allTargetIds).catch(() => {}),
      ...allTargetIds.filter((sid) => !retainReqIdsB.has(sid)).map((sid) => kv.delete(K_PAY_REQ + sid).catch(() => {})),
      ...allTargetIds.map((sid) => kv.delete(K_PAY_NONCE + sid).catch(() => {}))
    ]);

    if (inboxJobs.length > 0) {
      await fireInboxBg(runBg, kv, inboxJobs.map((j) => [j.to, j.msg]));
    }

    const results = [
      ...settledIds.map((id) => ({ payoutId: id, status: "settled", payTx })),
      ...alreadySettledSameTx.map((id) => ({ payoutId: id, status: "already_settled_same_tx", payTx })),
      ...conflicts.map((c) => ({ payoutId: c.payoutId, status: "conflict_other_tx", payTx: c.existingPayTx, expectedPayTx: payTx }))
    ];
    if (conflicts.length > 0) {
      try {
        await alertOwner(env, kv, "lpmatch:payconflict:" + payTx.slice(0, 14), 1800, "🚨 批量核销检测到 " + conflicts.length + " 笔交易归属冲突（其余 " + settledIds.length + " 笔已正常记账）：" + conflicts.map((c) => c.payoutId).join("、") + "，请立即核对账本！", "#/lpmatch/admin", false);
      } catch (e) {}
      return J({
        ok: false,
        hasConflicts: true,
        ledgerCommitted: true,
        payTx,
        nonceMismatch: batchNonceMismatch,
        settledCount: settledIds.length,
        settledIds,
        alreadySettledSameTx,
        conflicts,
        flaggedBlacklistIds,
        reconcileWarnings,
        ...batchIssues,
        results,
        error: "⚠️ 本批 " + settledIds.length + " 笔已安全落账，但有 " + conflicts.length + " 笔曾被其它交易号核销（疑似重复打款冲突），已保留草稿请立即核对链上账本！"
      }, 409);
    }

    return J({
      ok: true,
      ledgerCommitted: true,
      payTx,
      nonceMismatch: batchNonceMismatch,
      settledCount: settledIds.length,
      alreadySettledCount: alreadySettledSameTx.length,
      alreadySettledSameTx,
      settledIds,
      conflicts: [],
      flaggedBlacklistIds,
      reconcileWarnings,
      ...batchIssues,
      results
    });
  }

  return J({ ok: false, error: "未知操作" }, 400);
}

async function handleSyncUser(env, kv, cfg, b) {
  const rsLkSu = await checkResyncLockBusy(kv);
  if (!rsLkSu.ok) return J({ ok: false, error: rsLkSu.error }, 503);
  if (rsLkSu.busy) return J({ ok: false, code: "RESYNC_IN_PROGRESS", error: rsLkSu.error }, 409);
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

  const [btSuR, enSuR] = await Promise.all([
    kvGetArrayStrict(kv, K_BATCHES, "期次表"),
    kvGetArrayStrict(kv, K_ENTRIES, "份额表")
  ]);
  if (!btSuR.ok || !enSuR.ok) {
    return J({ ok: false, error: btSuR.error || enSuR.error }, 503);
  }
  const batches = btSuR.data;
  let entries = enSuR.data;
  const chain = await readVaultChain(cfg.vault).catch(() => null);
  const mg = await mergePendingEntries(kv, batches, entries, chain, cfg);
  if (!mg || !mg.ok) {
    return J({ ok: false, error: (mg && mg.error) || "合并待入账份额暂时繁忙，请 3 秒后重试" }, 503);
  }
  entries = mg.entries;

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

// 客户 0-Gas 签署 EIP-7702 委托自担风险确认声明（仅作为前台自检存证与后台快速核验参考，绝不自动绕过后端风控或恶意 7702 拦截）
async function handleConfirm7702Waiver(env, kv, b) {
  const a = low(b.a);
  const delegate = low(b.delegate);
  const ts = Number(b.ts) || 0;
  const sig = String(b.sig || "").trim();
  if (!isAddr(a) || !isAddr(delegate) || !sig) {
    return J({ ok: false, error: "缺少钱包地址、委托合约或签名" }, 400);
  }
  if (!/^0x[0-9a-fA-F]{130}$/.test(sig)) {
    return J({ ok: false, error: "签名格式非法（须为规范 65 字节 0x 签名）" }, 400);
  }
  try {
    const sVal = BigInt("0x" + sig.slice(66, 130));
    if (sVal <= 0n || sVal > SECP256K1_HALF_N) {
      return J({ ok: false, error: "签名 s 值非规范低位，请重新签名" }, 400);
    }
  } catch (e) {
    return J({ ok: false, error: "签名解析失败" }, 400);
  }
  const skewMs = Date.now() - ts;
  if (!(ts > 0) || skewMs < -60e3 || skewMs > 900e3) {
    return J({ ok: false, error: "签名已过期或设备时间偏差过大，请重新点击确认" }, 400);
  }
  let who = "";
  try { who = low(recoverAddress(waiver7702Text(a, delegate, ts), sig)); } catch (e) { who = ""; }
  if (who !== a) return J({ ok: false, error: "钱包签名校验未通过" }, 400);

  const blResW = await loadBlacklistMapStrict(kv);
  if (!blResW.ok) {
    return J({ ok: false, error: blResW.error }, 503);
  }
  const blHit = getRefundBlockInfo(a, blResW.map);
  if (blHit) {
    return J({ ok: false, code: "BLACKLISTED_ADDR", error: blockedUserError(blHit) }, 403);
  }
  return J({ ok: true, alreadySafe: true, delegate, note: "平台已全面放行 EIP-7702 智能钱包，无需再提交自担风险声明" });
}

// 客户 0-Gas 签名设置「自动复投偏好」（全员默认开启；关闭后分红留在可领余额，随时可手动领取或恢复自动复投）
async function handleSetAutoReinvest(env, kv, cfg, b) {
  const a = low(b.a);
  const enabled = b.enabled;
  const ts = Number(b.ts);
  const sig = String(b.sig || "").trim();
  if (!isAddr(a) || typeof enabled !== "boolean" || !Number.isSafeInteger(ts) || ts <= 0 || !sig) {
    return J({ ok: false, error: "缺少钱包地址、模式参数或签名" }, 400);
  }
  if (isAddr(cfg && cfg.vault) && a === low(cfg.vault)) {
    return J({ ok: false, error: "官方专户地址不支持设置客户自动复投偏好" }, 400);
  }
  if (!/^0x[0-9a-fA-F]{130}$/.test(sig)) {
    return J({ ok: false, error: "签名格式非法（须为规范 65 字节 0x 签名）" }, 400);
  }
  try {
    const sVal = BigInt("0x" + sig.slice(66, 130));
    if (sVal <= 0n || sVal > SECP256K1_HALF_N) {
      return J({ ok: false, error: "签名 s 值非规范低位，请重新签名" }, 400);
    }
  } catch (e) {
    return J({ ok: false, error: "签名解析失败" }, 400);
  }
  const skewMs = Date.now() - ts;
  if (skewMs < -60e3 || skewMs > 900e3) {
    return J({ ok: false, error: "签名已过期或设备时间偏差过大，请重新点击切换" }, 400);
  }
  let who = "";
  try { who = low(recoverAddress(autoReinvestText(a, enabled, ts), sig)); } catch (e) { who = ""; }
  if (who !== a) return J({ ok: false, error: "钱包签名校验未通过" }, 400);

  const [rsLkPre, blResAr] = await Promise.all([
    checkResyncLockBusy(kv),
    loadBlacklistMapStrict(kv)
  ]);
  if (!rsLkPre.ok || !blResAr.ok) return J({ ok: false, error: rsLkPre.error || blResAr.error }, 503);
  if (rsLkPre.busy) return J({ ok: false, code: "RESYNC_IN_PROGRESS", error: rsLkPre.error }, 409);
  const blHit = getRefundBlockInfo(a, blResAr.map);
  if (blHit) {
    return J({ ok: false, code: "BLACKLISTED_ADDR", error: blockedUserError(blHit) }, 403);
  }

  const lockKey = K_UCLAIM_LOCK + a;
  const prevLock = await kvGetTextStrict(kv, lockKey, "自动复投偏好互斥锁");
  if (!prevLock.ok) return J({ ok: false, error: prevLock.error }, 503);
  if (!prevLock.missing && prevLock.data) {
    return J({ ok: false, error: "账户正在处理上一笔领取/复投操作，请 3 秒后刷新重试" }, 429);
  }
  const lockTok = randId("ARP");

  try {
    await kv.put(lockKey, lockTok, { expirationTtl: 60 });
    const verLock = await kvGetTextStrict(kv, lockKey, "自动复投偏好互斥锁回读");
    if (!verLock.ok || verLock.data !== lockTok) {
      return J({ ok: false, error: "检测到并发操作，请 3 秒后重试" }, 409);
    }

    // 持单用户短锁后二次核查全局互斥锁，彻底杜绝批量自动复投执行期间中途切换偏好
    const rsLkIn = await checkResyncLockBusy(kv);
    if (!rsLkIn.ok) return J({ ok: false, error: rsLkIn.error }, 503);
    if (rsLkIn.busy) return J({ ok: false, code: "RESYNC_IN_PROGRESS", error: rsLkIn.error }, 409);

    const prevPref = await loadUserAutoReinvestStrict(kv, a);
    if (!prevPref.ok) return J({ ok: false, error: prevPref.error }, 503);
    const sigHash = await sha256Hex("set_auto_reinv:" + a + ":" + (enabled ? "1" : "0") + ":" + ts);
    const prevTs = Number(prevPref.ts) || 0;
    if (prevPref.explicit && prevTs > 0) {
      if (ts < prevTs) {
        return J({ ok: false, code: "STALE_PREF_SIG", error: "检测到过期或旧版偏好签名，请刷新页面重新操作" }, 409);
      }
      if (ts === prevTs) {
        if (prevPref.enabled === enabled && prevPref.sigHash === sigHash) {
          return J({
            ok: true,
            again: true,
            autoReinvest: { enabled, explicit: true, updatedAt: prevPref.updatedAt || 0, minAil: LPMATCH.autoReinvestMinAil }
          });
        }
        return J({ ok: false, code: "STALE_PREF_SIG", error: "检测到同时间戳冲突签名，请重新点击切换" }, 409);
      }
    }

    const nowMs = Date.now();
    await kv.put(K_USER_AUTO_REINV + a, JSON.stringify({
      v: 1,
      addr: a,
      enabled,
      ts,
      sigHash,
      updatedAt: nowMs
    }));

    // 写后回读核验单调 ts 与摘要未被更大时间戳的并发写覆盖
    const postPref = await loadUserAutoReinvestStrict(kv, a);
    if (!postPref.ok || postPref.ts !== ts || postPref.sigHash !== sigHash) {
      return J({ ok: false, code: "CONCURRENT_PREF_UPDATE", error: "检测到并发偏好切换，请刷新页面确认最新设置" }, 409);
    }

    try {
      await pushInbox(
        kv,
        a,
        "sys",
        enabled
          ? "🔁 已开启 LP 拼车自动复投：每次 541 分账满 0.005 AiLGNS 将自动 0 Gas 复投进拼车排队（发车前随时可退回）。"
          : "⏸️ 已关闭 LP 拼车自动复投：后续 541 分红将保留在你的可领取余额中，随时可手动申请领取到钱包或手动一键复投。",
        "#/lpmatch"
      );
    } catch (e) {}

    return J({
      ok: true,
      autoReinvest: { enabled, explicit: true, updatedAt: nowMs, minAil: LPMATCH.autoReinvestMinAil }
    });
  } finally {
    try { if ((await kv.get(lockKey)) === lockTok) await kv.delete(lockKey); } catch (e) {}
  }
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const runBg = (context && typeof context.waitUntil === "function")
    ? (p) => { try { context.waitUntil(p); } catch (e) {} }
    : null;
  try {
    const kv = env.TEAM_KV;
    if (!kv) return J({ ok: false, error: "当前预览环境未绑定 KV 存储" }, 503);
    let b;
    try { b = await request.json(); } catch (e) { return J({ ok: false, error: "请求格式不对" }, 400); }
    if (!b || !b.action) return J({ ok: false, error: "缺少 action" }, 400);

    const cfg = await loadCfg(kv);
    let res;
    if (b.action === "join") res = await handleJoin(env, kv, cfg, b);
    else if (b.action === "sync_user") res = await handleSyncUser(env, kv, cfg, b);
    else if (b.action === "request_claim") res = await handleRequestClaim(env, kv, b);
    else if (b.action === "reinvest_claim") res = await handleReinvestClaim(env, kv, cfg, b);
    else if (b.action === "set_auto_reinvest") res = await handleSetAutoReinvest(env, kv, cfg, b);
    else if (b.action === "request_exit") res = await handleExitToggle(env, kv, b, false);
    else if (b.action === "cancel_exit") res = await handleExitToggle(env, kv, b, true);
    else if (b.action === "request_refund") res = await handleRefundToggle(env, kv, cfg, b, false);
    else if (b.action === "cancel_refund") res = await handleRefundToggle(env, kv, cfg, b, true);
    else if (b.action === "confirm_7702_waiver") res = await handleConfirm7702Waiver(env, kv, b);
    else res = await handleAdmin(env, kv, cfg, b, request.headers.get("x-key") || "", runBg);
    // 任意成功写操作后立即异步失效本 PoP 公开边缘缓存及金库链缓存键，保障最新余额与状态快速可见
    if (res && res.status >= 200 && res.status < 300) {
      try {
        const vKeyPost = low(cfg && cfg.vault) || "none";
        const invTasks = [];
        if (typeof caches !== "undefined" && caches.default) {
          invTasks.push(caches.default.delete(new Request(new URL(request.url).origin + PUB_CACHE_PATH, { method: "GET" })).catch(() => {}));
        }
        if (kv) {
          invTasks.push(kv.delete("lpmatch:chain_cache:" + vKeyPost).catch(() => {}));
          invTasks.push(kv.delete("lpmatch:chain_cache_pub:" + vKeyPost).catch(() => {}));
        }
        if (invTasks.length) {
          const allInv = Promise.all(invTasks);
          if (runBg) runBg(allInv);
        }
      } catch (e) {}
    }
    return res;
  } catch (err) {
    return J({ ok: false, error: "服务端异常（交易若已上链请勿重发，请点一键核销）：" + ((err && err.message) || String(err)) }, 500);
  }
}
