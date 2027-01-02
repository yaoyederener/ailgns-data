// 💴 币种直转人民币 API（Anubis 链 DAI / AiLGNS / LGNS 一键直兑 + BAXS 外部 USDT 充币）
//   GET  /api/cnh[?order=CNH-...&orders=id1,id2&a=0x...]
//        → 公开返回：实时 Anubis 链币价（DAI / AiLGNS / LGNS）、通道配置、HKT 换汇窗口 + 客户本人脱敏单据
//        → 携带管理口令（x-key / key，admin=1）：返回全量隐私脱敏订单列表、D1 机器人实时状态与急停开关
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
import { readOnlyCockpitKeyOk } from "../../lib/cockpit-auth.js";
import { alertOwner } from "../../lib/alert.js";
import { getRefundBlockInfo } from "../../lib/flagged.js";
import { recoverAddress } from "../../lib/evmsig.js";
import { isStolen } from "../../lib/stolen.js";
import { upsertCnhRevOrder, loadCnhAdminSummary, calcOrderPlatformFee, invalidateCnhDayCaches } from "../../lib/cnh-rev.js";
import { normalizeRefLabel, bindCnhReferrer, enqueuePendingRefBind, recordCnhIdentityFingerprints, settleCnhRefOrder, reverseCnhRefOrder } from "../../lib/cnh-ref.js";
import { maskSensitivePiiText } from "../../lib/pii.js";
import {
  ANUBIS_TOKENS,
  ANUBIS_TOKEN_LIST,
  CNH_NETS,
  CNH_BANKS,
  CNH_STATUS_META,
  DOMAIN_RENAME_MAX,
  normalizeCfg,
  normalizeAsset,
  isValidAnubisAsset,
  calcAssetQuote,
  getCnhFxWindow,
  isValidNet,
  isValidDepositAddr,
  isValidChainTx,
  normalizeChainTx,
  validateRecipientName,
  validateRecipient,
  maskName,
  maskOrderPublic,
  maskOrderAdmin,
  sanitizePublicCnhText,
  sanitizeIssuerName,
  makeOrderId,
  buildCnhOrderSignText,
  buildCnhDomainRenameSignText,
  buildCnhCancelPendingSignText,
  round2,
  round6
} from "../../lib/cnh.js";

const T_XFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const T_REG = "0xa15b66031269f1c32be8db1e4353108dc76c84574a7c6697527e431ad921462a";
const NAMES_AILGNS = "0xbc408e9d7350967e7247c917a086cb4ece0ed988";
const RE_TOKEN_ID = /^0x[0-9a-f]{64}$/;
const RE_ABI_WORD = /^0x[0-9a-fA-F]{64}$/;
const LEGACY_DOMAIN_BIND_CUTOFF_MS = Date.parse("2026-12-20T00:00:00Z");
const DOMAIN_SUMMARY_CACHE = new Map();
const DOMAIN_SUMMARY_TTL_MS = 20e3;
const DOMAIN_REFRESH_COOLDOWN_MS = 5e3;
const ALLOWED_CNH_HOSTS = new Set([
  "ailgns.dev",
  "www.ailgns.dev",
  "ailgnsotc.com",
  "ailgnsotc.net",
  "ailgnsotc.org",
  "ailgnsotc.xyz",
  "data.juzhang.org"
]);
const K_CFG = "cnh:cfg:v1";
const K_IDX = "cnh:idx:v1";
const K_ORD = (id) => "cnh:o:" + id;
const K_TX = (net, tx) => "cnh:tx:" + net + ":" + tx;
const AUTO_ARCHIVE_PENDING_MS = 24 * 3600e3;
// 经人工逐笔核验冻结的 2026-12-15~18 历史测试单精确单号白名单（纯后台展示归档，绝不修改或删除任何 KV/D1 记录）
const LEGACY_TEST_ARCHIVE_IDS = new Set([
  "CNH-20261217-CFE8", "CNH-20261217-5SQ8", "CNH-20261217-1J9M", "CNH-20261217-MV4D",
  "CNH-20261217-F0GL", "CNH-20261217-BO33", "CNH-20261217-WSB8", "CNH-20261216-8RL0",
  "CNH-20261216-GBIC", "CNH-20261216-2JZZ", "CNH-20261216-GW1Y", "CNH-20261215-T0B5",
  "CNH-20261215-4HR8", "CNH-20261215-UIBA", "CNH-20261218-JS4Z"
]);

const RE_ORDER_ID = /^CNH-\d{8}-[A-Z0-9]{4,8}$/;
const RE_FO_REF = /^FO[A-Z0-9]{8,24}$/;
const RE_PAID_STATUS = /^(Bank Paid Out|Completed|Paid Out)$/i;
const RE_RENAME_ALLOW_BANK_REJECTED = /^(?:rejected|transfer\s*rejected|bank\s*rejected|returned)$/i;

const low = (s) => String(s || "").toLowerCase();
const isAddr = (s) => /^0x[0-9a-f]{40}$/.test(low(s));
const isTokenId = (s) => RE_TOKEN_ID.test(low(s));
const padTopic = (a) => "0x" + low(a).replace(/^0x/, "").padStart(64, "0");
const padCall = (a) => low(a).replace(/^0x/, "").padStart(64, "0");
const cleanId = (s, max) => String(s || "").trim().replace(/[^a-zA-Z0-9._:-]/g, "").slice(0, max || 48);
const isReservedWorkerId = (w) => low(w) === "admin";
// Cloudflare Pages 边缘在路由前即执行 SNI 与 Host 严格校验（实测向 *.pages.dev 伪造 Host: ailgns.dev 会被边缘直接返回 HTTP 403），
// 结合物理清空历史旧预览部署，此处白名单用于纵深拒绝直连当前 pages.dev 默认域名的敏感/写请求。
function isAllowedCnhHost(request) {
  try {
    const u = new URL(request.url);
    const h = low(u.hostname);
    return ALLOWED_CNH_HOSTS.has(h);
  } catch (e) {
    return false;
  }
}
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

const hexToNum = (v) => {
  const s = String(v === undefined || v === null ? "" : v).trim();
  if (/^0x[0-9a-fA-F]+$/.test(s)) {
    const n = Number(BigInt(s));
    return Number.isSafeInteger(n) ? n : -1;
  }
  if (/^\d+$/.test(s)) {
    const n = Number(s);
    return Number.isSafeInteger(n) ? n : -1;
  }
  return -1;
};
// Blockscout/Etherscan 在 logIndex 为 0 时可能返回 "0x"
const parseLogIdx = (v) => {
  const s = String(v === undefined || v === null ? "" : v).trim();
  if (s === "0x" || s === "0X") return 0;
  return hexToNum(s);
};

const cleanDomainLabel = (s) => String(s || "")
  .replace(/[\u0000-\u001f\u007f<>'"`\\]/g, "")
  .trim()
  .slice(0, 64);

async function rpcBatchCallSafe(calls) {
  if (!calls || !calls.length) return { ok: true, results: [] };
  const CHUNK = 24;
  const allOut = [];
  for (let start = 0; start < calls.length; start += CHUNK) {
    const slice = calls.slice(start, start + CHUNK);
    const payload = JSON.stringify(slice.map((c, idx) => ({
      jsonrpc: "2.0",
      id: idx,
      method: "eth_call",
      params: [{ to: c.to, data: c.data }, "latest"]
    })));
    let lastErr = "rpc batch error";
    let chunkRes = null;
    for (let k = 0; k < RPCS.length * 2; k++) {
      try {
        const r = await rpcFetch(RPCS[k % RPCS.length], {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: payload
        });
        const j = await r.json();
        if (!Array.isArray(j)) { lastErr = "non-array batch"; continue; }
        const byId = Object.create(null);
        for (const item of j) {
          if (item && typeof item.id === "number") byId[item.id] = item;
        }
        const out = [];
        let transportBad = false;
        for (let i = 0; i < slice.length; i++) {
          const it = byId[i];
          if (!it) { transportBad = true; break; }
          if (it.error) {
            const msg = String(it.error.message || it.error.data || "rpc error");
            // 仅将明确 EVM 合约 revert 识别为无效域名；节点传输超时/状态过期（如 request expired）一律归为 error 触发 fail-closed 503
            if (it.error.code === 3 || /execution\s+reverted|EXPIRED_OR_NONE|ERC721NonexistentToken|invalid\s+token\s+ID/i.test(msg)) {
              out.push({ status: "revert", message: msg });
            } else {
              out.push({ status: "error", message: msg });
            }
          } else if (typeof it.result === "string" && it.result.startsWith("0x")) {
            out.push({ status: "ok", result: it.result });
          } else {
            out.push({ status: "error", message: "empty result" });
          }
        }
        if (!transportBad) { chunkRes = out; break; }
        lastErr = "incomplete batch";
      } catch (e) {
        lastErr = String((e && e.message) || e);
      }
    }
    if (!chunkRes) return { ok: false, error: lastErr, results: [] };
    for (const item of chunkRes) allOut.push(item);
  }
  return { ok: true, results: allOut };
}

async function rpcCallSafe(to, data) {
  const b = await rpcBatchCallSafe([{ to, data }]);
  if (!b.ok || !b.results.length) return { status: "error", message: b.error || "rpc error" };
  return b.results[0];
}

function decAbiStr(hex) {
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

const NAMES_AILGNS_DEPLOY_BLK = 18161697;
const NMLOGS_REG_KV_KEY = "nmlogs:" + NAMES_AILGNS + ":" + T_REG.slice(2, 10);
const KV_FALLBACK_MAX_LAG = 4500;
const KV_REORG_OVERLAP = 16;

const sleepMs = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchAilgnsExplorerRegLogs(params) {
  const qs = new URLSearchParams(Object.assign({
    module: "logs",
    action: "getLogs",
    fromBlock: "0",
    toBlock: "latest",
    address: NAMES_AILGNS,
    topic0: T_REG
  }, params));
  const url = "https://browser.anubispace.org/api?" + qs.toString();
  let lastErr = new Error("explorer unavailable");
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await fetch(url, {
        headers: { accept: "application/json", "user-agent": "AiLGNS-CNH/1.0" },
        signal: AbortSignal.timeout(6500)
      });
      if (!r.ok) {
        lastErr = new Error("explorer http " + r.status);
        if (r.status === 400 || r.status === 404) throw lastErr;
      } else {
        const j = await r.json();
        if (Array.isArray(j && j.result)) return j.result;
        if (j && /No (logs|records) found/i.test(String(j.message || ""))) return [];
        lastErr = new Error(String((j && (j.message || j.result)) || "explorer invalid"));
      }
    } catch (e) {
      lastErr = e instanceof Error ? e : new Error(String(e || "explorer error"));
      if (/explorer http 40[04]\b/.test(lastErr.message)) throw lastErr;
    }
    if (attempt < 2) await sleepMs(250 * (attempt + 1));
  }
  throw lastErr;
}

// 区块浏览器故障/限频时的只读权威兜底：使用 TEAM_KV 全量注册日志快照 + 官方 RPC 实时补齐尾部最新块（含 16 块重组重叠区间），超过 4500 块延迟直接 fail-closed 抛错
async function fetchAilgnsRegLogsWithKvFallback(kv, opts) {
  const isTopic1 = !!(opts && opts.topic1);
  const explorerParams = isTopic1
    ? { topic1: opts.topic1, topic0_1_opr: "and" }
    : { topic2: opts.topic2, topic0_2_opr: "and" };
  try {
    return await fetchAilgnsExplorerRegLogs(explorerParams);
  } catch (expErr) {
    if (!kv) throw expErr;
    const snap = await kv.get(NMLOGS_REG_KV_KEY, "json");
    if (!snap || !Array.isArray(snap.l) || !Number.isSafeInteger(snap.to) || snap.to < NAMES_AILGNS_DEPLOY_BLK - 1) {
      throw expErr;
    }
    const safeSnapTo = Math.max(NAMES_AILGNS_DEPLOY_BLK - 1, snap.to - KV_REORG_OVERLAP);
    const wantT1 = isTopic1 ? low(opts.topic1) : "";
    const wantT2 = !isTopic1 ? low(opts.topic2) : "";
    const rpcTopics = isTopic1 ? [T_REG, wantT1] : [T_REG, null, wantT2];
    const batchPayload = JSON.stringify([
      { jsonrpc: "2.0", id: 0, method: "eth_blockNumber", params: [] },
      {
        jsonrpc: "2.0",
        id: 1,
        method: "eth_getLogs",
        params: [{
          address: NAMES_AILGNS,
          fromBlock: "0x" + (safeSnapTo + 1).toString(16),
          toBlock: "latest",
          topics: rpcTopics
        }]
      }
    ]);
    let tail = null;
    let lastRpcErr = "kv tail rpc failed";
    for (let k = 0; k < RPCS.length * 2; k++) {
      try {
        const r = await rpcFetch(RPCS[k % RPCS.length], {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: batchPayload
        });
        const arr = await r.json();
        if (!Array.isArray(arr)) { lastRpcErr = "non-array tail batch"; continue; }
        let blkItem = null, logItem = null;
        for (const it of arr) {
          if (it && it.id === 0) blkItem = it;
          else if (it && it.id === 1) logItem = it;
        }
        const nodeHead = blkItem && !blkItem.error ? hexToNum(blkItem.result) : -1;
        if (nodeHead < snap.to) { lastRpcErr = "rpc node behind kv snapshot"; continue; }
        if (nodeHead - safeSnapTo > KV_FALLBACK_MAX_LAG) {
          throw new Error("kv reg snapshot lag too high (" + (nodeHead - safeSnapTo) + ")");
        }
        if (!logItem || logItem.error || !Array.isArray(logItem.result)) {
          lastRpcErr = (logItem && logItem.error && logItem.error.message) || "invalid tail eth_getLogs";
          continue;
        }
        tail = logItem.result;
        break;
      } catch (e) {
        if (/kv reg snapshot lag too high/.test(String((e && e.message) || e))) throw e;
        lastRpcErr = String((e && e.message) || e);
      }
    }
    if (!tail) throw new Error(lastRpcErr);
    const out = [];
    for (let idx = 0; idx < snap.l.length; idx++) {
      const row = snap.l[idx];
      if (!Array.isArray(row) || row.length < 2) continue;
      const blk = Number(row[0]);
      const tp = Array.isArray(row[1]) ? row[1] : [];
      if (!Number.isSafeInteger(blk) || blk < NAMES_AILGNS_DEPLOY_BLK || blk > safeSnapTo) continue;
      if (tp.length < 3 || low(tp[0]) !== T_REG) continue;
      if (wantT1 && low(tp[1]) !== wantT1) continue;
      if (wantT2 && low(tp[2]) !== wantT2) continue;
      out.push({
        address: NAMES_AILGNS,
        topics: tp,
        blockNumber: "0x" + blk.toString(16),
        logIndex: "0x" + idx.toString(16)
      });
    }
    for (const lg of tail) {
      if (lg && !lg.removed && low(lg.address) === NAMES_AILGNS) out.push(lg);
    }
    return out;
  }
}

// 辅助候选排序提示（零信任，仅用于将钱包当前仍持有的较早自注册域名置顶，避免历史注册 >24 枚时截断；每枚候选仍须通过链上 ownerOf/expires/最后注册人严格核验）
async function fetchAdvisoryHeldAilgnsTokenIds(wallet) {
  const me = low(wallet);
  if (!isAddr(me)) return [];
  try {
    const qs = new URLSearchParams({
      module: "account",
      action: "tokennfttx",
      contractaddress: NAMES_AILGNS,
      address: me,
      sort: "asc"
    });
    const r = await fetch("https://browser.anubispace.org/api?" + qs.toString(), {
      headers: { accept: "application/json", "user-agent": "AiLGNS-CNH/1.0" },
      signal: AbortSignal.timeout(4500)
    });
    if (!r.ok) return [];
    const j = await r.json();
    if (!Array.isArray(j && j.result) || !j.result.length) return [];
    const rows = j.result.slice().sort((a, b) => {
      const ba = hexToNum(a && a.blockNumber), bb = hexToNum(b && b.blockNumber);
      if (ba !== bb) return ba - bb;
      const ta = hexToNum(a && a.transactionIndex), tb = hexToNum(b && b.transactionIndex);
      if (ta !== tb) return ta - tb;
      return parseLogIdx(a && a.logIndex) - parseLogIdx(b && b.logIndex);
    });
    const held = new Set();
    for (const row of rows) {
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
    return Array.from(held);
  } catch (e) {
    return [];
  }
}

// 严格实时核对单枚 tokenId 最近一次链上 NameRegistered 归属人必须为 wallet（逐条回验 address/topic0/topic1，遇到不可解析区块号即 fail-closed 503）
async function verifyLastRegistrantIsWallet(kv, wallet, tokenId) {
  const me = low(wallet);
  const tid = low(tokenId);
  try {
    const logs = await fetchAilgnsRegLogsWithKvFallback(kv, { topic1: tid });
    let bestBlk = -1, bestIdx = -1, lastReg = "";
    for (const lg of logs) {
      if (!lg || low(lg.address) !== NAMES_AILGNS) continue;
      const tp = Array.isArray(lg.topics) ? lg.topics : [];
      if (tp.length < 3 || low(tp[0]) !== T_REG || low(tp[1]) !== tid || !tp[2]) continue;
      const b = hexToNum(lg.blockNumber);
      const li = parseLogIdx(lg.logIndex);
      if (b < 0 || li < 0) return { status: "error", message: "unparseable explorer log order" };
      if (b > bestBlk || (b === bestBlk && li >= bestIdx)) {
        bestBlk = b;
        bestIdx = li;
        lastReg = "0x" + low(String(tp[2])).slice(-40);
      }
    }
    return lastReg === me ? { status: "ok" } : { status: "invalid" };
  } catch (e) {
    return { status: "error", message: String((e && e.message) || "registrant lookup unavailable") };
  }
}

// 校验单枚 tokenId 是否仍归 wallet 持有、未过期、非被盗，且最近一次链上注册记录直接注册到 wallet 名下（单次批量 RPC，严格校验 ABI 长度）
async function verifySingleSelfRegToken(kv, wallet, tokenId) {
  const me = low(wallet);
  const tid = low(tokenId);
  if (!isAddr(me) || !isTokenId(tid)) return { status: "invalid" };
  if (isStolen(tid)) return { status: "invalid" };

  const idHex = tid.slice(2);
  const batch = await rpcBatchCallSafe([
    { to: NAMES_AILGNS, data: "0x6352211e" + idHex },
    { to: NAMES_AILGNS, data: "0xcb52c823" + idHex },
    { to: NAMES_AILGNS, data: "0x36bf1f0c" + idHex }
  ]);
  if (!batch.ok || batch.results.length < 3) return { status: "error", message: batch.error || "rpc error" };
  const [owRes, expRes, lbRes] = batch.results;
  if (owRes.status === "revert" || expRes.status === "revert") return { status: "invalid" };
  if (owRes.status !== "ok" || expRes.status !== "ok") return { status: "error", message: owRes.message || expRes.message || "rpc error" };
  if (!RE_ABI_WORD.test(owRes.result) || !RE_ABI_WORD.test(expRes.result)) {
    return { status: "error", message: "malformed abi word" };
  }

  const owner = "0x" + low(owRes.result.slice(-40));
  if (owner !== me) return { status: "invalid" };
  let expSec = 0n;
  try { expSec = BigInt(expRes.result); } catch (e) { return { status: "error", message: "bad expires" }; }
  if (expSec <= BigInt(Math.floor(Date.now() / 1000))) return { status: "invalid" };

  const regChk = await verifyLastRegistrantIsWallet(kv, me, tid);
  if (regChk.status !== "ok") return regChk;

  const lb = lbRes.status === "ok" ? cleanDomainLabel(decAbiStr(lbRes.result)) : "";
  return { status: "ok", tokenId: tid, domain: lb ? (lb + ".ailgns") : "" };
}

// 枚举钱包当前有效持有的本人自注册 .ailgns 域名候选（balanceOf 快速剪枝 + 游标可续扫分页 + 当前持仓优先置顶 + 两步批量 RPC 省子请求 + 严格 fail-closed）
async function listSelfRegisteredDomains(kv, wallet, opts) {
  const me = low(wallet);
  if (!isAddr(me)) return { ok: false, status: 400, error: "钱包地址无效", domains: [], heldActive: [], truncated: false, nextCursor: null };
  const cfgOpt = opts && typeof opts === "object" ? opts : {};
  const priorityTokenIds = Array.isArray(cfgOpt.priorityTokenIds) ? cfgOpt.priorityTokenIds : [];
  const excludeSet = cfgOpt.excludeTokenIds instanceof Set ? cfgOpt.excludeTokenIds : new Set();
  const maxCands = Math.min(96, Math.max(1, Number(cfgOpt.maxCands) || 96));
  const maxVerifyReg = cfgOpt.maxVerifyReg;
  const cursor = cfgOpt.cursor && Number.isSafeInteger(cfgOpt.cursor.b) && Number.isSafeInteger(cfgOpt.cursor.i) ? cfgOpt.cursor : null;

  // 1) balanceOf(me) 快速预检：若当前钱包 1 枚 .ailgns 域名都未持有，直接判定 0 持仓（避免扫描上百条历史过期记录）
  let balCount = null;
  const balRes = await rpcCallSafe(NAMES_AILGNS, "0x70a08231" + padCall(me));
  if (balRes.status === "ok" && RE_ABI_WORD.test(balRes.result)) {
    try { balCount = BigInt(balRes.result); } catch (e) { balCount = null; }
  }
  if (balCount === 0n) {
    return { ok: true, domains: [], heldActive: [], hadRpcErr: false, hasNonSelfDomain: false, truncated: false, nextCursor: null };
  }

  const me64 = padTopic(me);
  const candOrder = [];
  const candCursorMap = Object.create(null);
  const seen = new Set();
  let truncated = false;
  let nextCursor = null;

  const pushCand = (tid, cur) => {
    const t = low(tid);
    if (!isTokenId(t) || isStolen(t) || excludeSet.has(t) || seen.has(t)) return false;
    if (candOrder.length >= maxCands) { truncated = true; return false; }
    seen.add(t);
    candOrder.push(t);
    if (cur) candCursorMap[t] = cur;
    return true;
  };
  for (const pt of priorityTokenIds) pushCand(pt, null);

  try {
    const logs = await fetchAilgnsRegLogsWithKvFallback(kv, { topic2: me64 });
    const filtered = [];
    for (const lg of logs) {
      if (!lg || low(lg.address) !== NAMES_AILGNS) continue;
      const tp = Array.isArray(lg.topics) ? lg.topics : [];
      if (tp.length < 3 || low(tp[0]) !== T_REG || low(tp[2]) !== me64 || !isTokenId(tp[1])) continue;
      const b = hexToNum(lg.blockNumber);
      const li = parseLogIdx(lg.logIndex);
      if (b < 0 || li < 0) {
        return { ok: false, status: 503, error: "链上域名注册日志序号异常，已安全暂停，请稍后重试", domains: [], heldActive: [], truncated: false, nextCursor: null };
      }
      filtered.push({ tid: low(tp[1]), b, li });
    }
    filtered.sort((a, b) => (b.b !== a.b ? b.b - a.b : b.li - a.li));
    // 按最新注册记录去重并剔除已排除/被盗 token
    const eligible = [];
    const eligSeen = new Set();
    for (const it of filtered) {
      if (eligSeen.has(it.tid) || isStolen(it.tid) || excludeSet.has(it.tid)) continue;
      eligSeen.add(it.tid);
      eligible.push(it);
    }

    if (cursor) {
      // 续扫模式下始终先检查头部 8 枚最新注册（确保用户刚新注的域名立刻命中），其余名额严格从 cursor 之后顺延推进！
      const headBudget = Math.min(8, maxCands);
      for (let i = 0; i < eligible.length && candOrder.length < headBudget; i++) {
        pushCand(eligible[i].tid, { b: eligible[i].b, i: eligible[i].li });
      }
      let lastPaged = null;
      for (const it of eligible) {
        if (it.b > cursor.b || (it.b === cursor.b && it.li >= cursor.i)) continue;
        if (seen.has(it.tid)) continue;
        if (candOrder.length >= maxCands) { truncated = true; break; }
        pushCand(it.tid, { b: it.b, i: it.li });
        lastPaged = { b: it.b, i: it.li };
      }
      if (truncated && lastPaged) nextCursor = lastPaged;
    } else {
      // 历史注册记录超过本批上限 maxCands 时，借用零信任持仓提示把钱包当前仍持有的最多 12 枚较早自注册域名置顶，避免旧域名被截断且始终保留足够名额给最新倒序游标
      if (eligible.length > maxCands) {
        const advHeld = await fetchAdvisoryHeldAilgnsTokenIds(me);
        if (advHeld.length) {
          const advSet = new Set(advHeld);
          let hoisted = 0;
          const maxHoist = Math.min(12, Math.max(0, maxCands - candOrder.length - 12));
          for (const it of eligible) {
            if (hoisted >= maxHoist) break;
            if (!advSet.has(it.tid) || seen.has(it.tid)) continue;
            pushCand(it.tid, null);
            hoisted++;
          }
        }
      }
      let lastAdded = null;
      for (const it of eligible) {
        if (seen.has(it.tid)) continue;
        if (candOrder.length >= maxCands) { truncated = true; break; }
        pushCand(it.tid, { b: it.b, i: it.li });
        lastAdded = { b: it.b, i: it.li };
      }
      if (truncated && lastAdded) nextCursor = lastAdded;
    }
  } catch (e) {
    return { ok: false, status: 503, error: "链上域名注册核验服务暂时繁忙，已安全暂停，请稍后重试", domains: [], heldActive: [], truncated: false, nextCursor: null };
  }

  // 2) 分片批量 RPC（每片 ≤ 24 call，仅查 ownerOf + expires = 每批筛 12 枚域名）筛出当前仍归该钱包持有且未过期的域名
  const heldActive = [];
  let hadRpcErr = false;
  const nowSec = BigInt(Math.floor(Date.now() / 1000));
  if (candOrder.length) {
    const calls = [];
    for (const tid of candOrder) {
      const idHex = tid.slice(2);
      calls.push({ to: NAMES_AILGNS, data: "0x6352211e" + idHex });
      calls.push({ to: NAMES_AILGNS, data: "0xcb52c823" + idHex });
    }
    const batch = await rpcBatchCallSafe(calls);
    if (!batch.ok) {
      hadRpcErr = true;
    } else {
      for (let i = 0; i < candOrder.length; i++) {
        const owRes = batch.results[i * 2];
        const expRes = batch.results[i * 2 + 1];
        if (!owRes || !expRes) { hadRpcErr = true; continue; }
        if (owRes.status === "revert" || expRes.status === "revert") continue;
        if (owRes.status !== "ok" || expRes.status !== "ok") { hadRpcErr = true; continue; }
        if (!RE_ABI_WORD.test(owRes.result) || !RE_ABI_WORD.test(expRes.result)) { hadRpcErr = true; continue; }
        const owner = "0x" + low(owRes.result.slice(-40));
        if (owner !== me) continue;
        let expSec = 0n;
        try { expSec = BigInt(expRes.result); } catch (e) { hadRpcErr = true; continue; }
        if (expSec <= nowSec) continue;
        heldActive.push({ tokenId: candOrder[i], domain: "", cursor: candCursorMap[candOrder[i]] || null });
      }
    }
  }

  // 仅对命中的有效持仓域名批量读取 labelOf（最多前 24 枚）
  if (heldActive.length) {
    const lbTargets = heldActive.slice(0, 24);
    const lbBatch = await rpcBatchCallSafe(lbTargets.map((it) => ({ to: NAMES_AILGNS, data: "0x36bf1f0c" + it.tokenId.slice(2) })));
    if (lbBatch.ok) {
      for (let i = 0; i < lbTargets.length; i++) {
        const r = lbBatch.results[i];
        const lb = r && r.status === "ok" ? cleanDomainLabel(decAbiStr(r.result)) : "";
        if (lb) lbTargets[i].domain = lb + ".ailgns";
      }
    }
  }

  // maxVerifyReg === 0 时由调用方按需逐枚核验最后注册人；> 0 时复核前 N 枚
  const valid = [];
  const cap = maxVerifyReg === 0 ? 0 : (Number(maxVerifyReg) > 0 ? Math.min(heldActive.length, Number(maxVerifyReg)) : heldActive.length);
  for (let i = 0; i < cap; i++) {
    const item = heldActive[i];
    const regChk = await verifyLastRegistrantIsWallet(kv, me, item.tokenId);
    if (regChk.status === "ok") valid.push(item);
    else if (regChk.status === "error") hadRpcErr = true;
  }

  const hasNonSelfDomain = !heldActive.length && !hadRpcErr && !excludeSet.size && !truncated && balCount !== null && balCount > 0n;
  return { ok: true, domains: valid, heldActive, hadRpcErr, hasNonSelfDomain, truncated, nextCursor };
}

// D1 自注册域名绑定与改名审计表惰性迁移（先用 PRAGMA table_info 只读探测避免重复写锁，非 duplicate column 异常一律 fail-closed 上抛）
const domainRenameSchemaReady = new WeakSet();
async function ensureDomainRenameSchema(db) {
  if (!db) return false;
  if (domainRenameSchemaReady.has(db)) return true;
  const colsRes = await db.prepare("PRAGMA table_info(cnh_domain_name_bindings)").all();
  const cols = (colsRes && colsRes.results) || [];
  const hasBindings = cols.length > 0;
  const hasRenameCount = cols.some((c) => String((c && c.name) || "").toLowerCase() === "rename_count");
  const stmts = [];
  if (!hasBindings) {
    stmts.push(
      db.prepare(
        "CREATE TABLE IF NOT EXISTS cnh_domain_name_bindings (" +
        "token_id TEXT PRIMARY KEY, " +
        "bound_name TEXT NOT NULL, " +
        "wallet TEXT NOT NULL, " +
        "domain_name TEXT NOT NULL DEFAULT '', " +
        "first_order_id TEXT NOT NULL DEFAULT '', " +
        "rename_count INTEGER NOT NULL DEFAULT 0, " +
        "created_at INTEGER NOT NULL, " +
        "updated_at INTEGER NOT NULL)"
      )
    );
  }
  stmts.push(
    db.prepare(
      "CREATE TABLE IF NOT EXISTS cnh_domain_name_renames (" +
      "id INTEGER PRIMARY KEY AUTOINCREMENT, " +
      "token_id TEXT NOT NULL, " +
      "wallet TEXT NOT NULL, " +
      "domain_name TEXT NOT NULL DEFAULT '', " +
      "old_name TEXT NOT NULL, " +
      "new_name TEXT NOT NULL, " +
      "rename_no INTEGER NOT NULL, " +
      "sig_ts INTEGER NOT NULL, " +
      "created_at INTEGER NOT NULL)"
    ),
    db.prepare("CREATE INDEX IF NOT EXISTS idx_cnh_dom_renames_tid ON cnh_domain_name_renames(token_id, created_at)"),
    db.prepare("CREATE INDEX IF NOT EXISTS idx_cnh_dom_renames_wal ON cnh_domain_name_renames(wallet, created_at)")
  );
  await db.batch(stmts);
  if (hasBindings && !hasRenameCount) {
    try {
      await db.prepare("ALTER TABLE cnh_domain_name_bindings ADD COLUMN rename_count INTEGER NOT NULL DEFAULT 0").run();
    } catch (e) {
      if (!/duplicate\s+column/i.test(String((e && e.message) || e))) throw e;
    }
  }
  domainRenameSchemaReady.add(db);
  return true;
}

async function queryDomainBindings(db, tokenIds) {
  const map = Object.create(null);
  if (!db || !tokenIds || !tokenIds.length) return map;
  await ensureDomainRenameSchema(db);
  const uniq = Array.from(new Set(tokenIds.map(low).filter(isTokenId)));
  for (let i = 0; i < uniq.length; i += 40) {
    const ids = uniq.slice(i, i + 40);
    const ph = ids.map(() => "?").join(",");
    const rows = await db.prepare(
      "SELECT token_id, bound_name, wallet, domain_name, COALESCE(rename_count, 0) AS rename_count FROM cnh_domain_name_bindings WHERE token_id IN (" + ph + ")"
    ).bind(...ids).all();
    for (const r of (rows && rows.results) || []) {
      map[low(r.token_id)] = {
        boundName: String(r.bound_name || ""),
        wallet: low(r.wallet || ""),
        domainName: cleanDomainLabel(String(r.domain_name || "").replace(/\.ailgns$/i, "")) ? (cleanDomainLabel(String(r.domain_name || "").replace(/\.ailgns$/i, "")) + ".ailgns") : "",
        renameCount: Math.max(0, Number(r.rename_count || 0))
      };
    }
  }
  return map;
}

// 为出金单原子选择并绑定「1 枚自注册域名 ↔ 1 个收款人姓名」（默认 1 绑 1，支持 0 Gas 签名自助修改最多 3 次；同名历史复用与新域名分页续扫彻底分离）
async function bindSelfRegDomainForOrder(kv, db, wallet, recipientName, orderId) {
  const me = low(wallet);
  const name = String(recipientName || "").trim();
  if (!db) return { ok: false, status: 503, error: "CNH_DB 未绑定，无法校验域名绑定关系（fail-closed）" };
  if (!isAddr(me) || !name) return { ok: false, status: 400, error: "付款钱包或收款人姓名无效" };

  let walletRows = [];
  try {
    await ensureDomainRenameSchema(db);
    const qr = await db.prepare(
      "SELECT token_id, bound_name, domain_name, COALESCE(rename_count, 0) AS rename_count FROM cnh_domain_name_bindings WHERE wallet = ?"
    ).bind(me).all();
    walletRows = (qr && qr.results) || [];
  } catch (e) {
    return { ok: false, status: 503, error: "域名姓名绑定表读取异常，已安全暂停，请稍后重试" };
  }

  // 1) 独立复用通道：优先检查本钱包已绑定该姓名的所有历史域名（不受新域名候选上限影响）
  const sameNameRows = walletRows.filter((r) => String(r.bound_name || "") === name && isTokenId(r.token_id));
  for (const row of sameNameRows) {
    const chk = await verifySingleSelfRegToken(kv, me, row.token_id);
    if (chk.status === "ok") {
      return { ok: true, tokenId: chk.tokenId, domain: chk.domain || String(row.domain_name || ""), boundName: name };
    }
    if (chk.status === "error") {
      return { ok: false, status: 503, error: "链上域名所有权核验繁忙，已安全暂停，请稍后重试" };
    }
  }

  // 2) 新域名发现通道：排除已绑定其他姓名的全部 tokenId，支持单批 96 枚 + KV 短期游标续扫（彻底消除超过上限永久 503 停滞！）
  const otherBoundRows = walletRows.filter((r) => String(r.bound_name || "") !== name && isTokenId(r.token_id));
  const excludeTokenIds = new Set(otherBoundRows.map((r) => low(r.token_id)));
  const scanKey = "cnh:domscan:" + me;
  let scanCursor = null;
  if (kv) {
    try {
      const c = await kv.get(scanKey, "json");
      if (c && Number.isSafeInteger(c.b) && Number.isSafeInteger(c.i)) scanCursor = c;
    } catch (e) {}
  }

  const listed = await listSelfRegisteredDomains(kv, me, { excludeTokenIds, maxCands: 96, maxVerifyReg: 0, cursor: scanCursor });
  if (!listed.ok) return listed;

  const heldActive = listed.heldActive || [];
  let hadRpcErr = !!listed.hadRpcErr;

  if (!heldActive.length) {
    // 若存在瞬时 RPC 异常，绝不推进分页游标以免跳过未核验候选（原位重试）；仅当本批 0 RPC 异常且确有更多候选时推进游标
    if (hadRpcErr) {
      return { ok: false, status: 503, error: "链上域名所有权核验繁忙，已安全暂停，请稍后重试" };
    }
    if (listed.truncated && listed.nextCursor) {
      let curSaved = false;
      if (kv) { try { await kv.put(scanKey, JSON.stringify(listed.nextCursor), { expirationTtl: 600 }); curSaved = true; } catch (e) {} }
      return { ok: false, status: 503, error: curSaved ? "历史注册域名较多，已记录分页进度，请立即重试以继续核验剩余域名" : "历史注册域名较多且分页进度暂存失败，请稍后重试" };
    }
    if (scanCursor && kv) { try { await kv.delete(scanKey); } catch (e) {} }
    if (otherBoundRows.length) {
      const ownSample = otherBoundRows.map((r) => {
        const dn = String(r.domain_name || "") || (low(r.token_id).slice(0, 10) + "…");
        return r.bound_name ? (dn + "→" + maskName(r.bound_name)) : dn;
      }).slice(0, 3).join("、");
      const canRenameAny = otherBoundRows.some((r) => Number(r.rename_count || 0) < DOMAIN_RENAME_MAX);
      return {
        ok: false,
        status: 403,
        error: canRenameAny
          ? ("您当前钱包的自注册域名（" + ownSample + "）已绑定其他收款人姓名。每个自注册域名支持免费修改绑定姓名最多 " + DOMAIN_RENAME_MAX + " 次，请先在第 1 步「核验域名」点击「修改绑定姓名」后再下单，或用当前钱包再新注册 1 枚 .ailgns 域名。")
          : ("您当前钱包的自注册域名（" + ownSample + "）均已绑定其他收款人姓名，且 " + DOMAIN_RENAME_MAX + " 次修改机会已用完。如需为新姓名出金，请用当前钱包再新注册 1 枚 .ailgns 域名后再下单。")
      };
    }
    return {
      ok: false,
      status: 403,
      error: listed.hasNonSelfDomain
        ? "检测到当前钱包仅持有二级市场购买或他人转赠的域名。OTC 合规法币出金必须由当前付款钱包亲手新注册至少 1 枚 .ailgns 域名并持续持有（从别人那里购买或转赠均不算），请先前往「域名」页注册后再下单。"
        : "OTC 合规法币出金安全防线要求：当前付款钱包必须亲手新注册至少 1 枚 .ailgns 域名并持续持有（从别人那里购买或转赠的不算）。请先前往「域名」页注册 1 枚（5 DAI/年起）后再发起出金。"
    };
  }

  let bindMap;
  try {
    bindMap = await queryDomainBindings(db, heldActive.map((d) => d.tokenId));
  } catch (e) {
    return { ok: false, status: 503, error: "域名姓名绑定表查询异常，已安全暂停，请稍后重试" };
  }

  const checkReg = (tid) => verifyLastRegistrantIsWallet(kv, me, tid);

  // 3) 寻找未绑定的有效自注册域名并原子落盘绑定（1 个域名永久只绑 1 个姓名；限制单次最多探查 12 枚并支持游标续扫）
  const now = Date.now();
  let regVerifiedAny = false;
  let regProbeCount = 0;
  let probeCapped = false;
  let probeCursor = null;
  for (const d of heldActive) {
    if (bindMap[d.tokenId]) continue;
    if (regProbeCount >= 12) {
      probeCapped = true;
      break;
    }
    regProbeCount++;
    const rc = await checkReg(d.tokenId);
    if (rc.status === "error") { hadRpcErr = true; continue; }
    if (d.cursor && !hadRpcErr) probeCursor = d.cursor;
    if (rc.status !== "ok") continue;
    regVerifiedAny = true;
    try {
      await db.prepare(
        "INSERT INTO cnh_domain_name_bindings (token_id, bound_name, wallet, domain_name, first_order_id, created_at, updated_at) " +
        "VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(token_id) DO NOTHING"
      ).bind(d.tokenId, name, me, d.domain || "", String(orderId || ""), now, now).run();
      const row = await db.prepare(
        "SELECT bound_name, wallet, domain_name FROM cnh_domain_name_bindings WHERE token_id = ?"
      ).bind(d.tokenId).first();
      if (row && String(row.bound_name || "") === name && low(row.wallet || "") === me) {
        if (scanCursor && kv) { try { await kv.delete(scanKey); } catch (e) {} }
        return { ok: true, tokenId: d.tokenId, domain: d.domain || String(row.domain_name || ""), boundName: name };
      }
    } catch (e) {
      return { ok: false, status: 503, error: "域名姓名绑定写入异常，已安全暂停，请稍后重试" };
    }
  }

  // 存在瞬时 RPC/Explorer 失败时严禁推进游标，保持原位重试避免跳过未核验候选！
  if (hadRpcErr) {
    return { ok: false, status: 503, error: "部分自注册域名链上核验超时，已安全暂停，请稍后重试" };
  }
  const resumeCur = (probeCapped && probeCursor) ? probeCursor : (listed.truncated ? listed.nextCursor : null);
  if (resumeCur) {
    let curSaved = false;
    if (kv) { try { await kv.put(scanKey, JSON.stringify(resumeCur), { expirationTtl: 600 }); curSaved = true; } catch (e) {} }
    return { ok: false, status: 503, error: curSaved ? "历史注册域名较多，已记录分页进度，请立即重试以继续核验剩余域名" : "历史注册域名较多且分页进度暂存失败，请稍后重试" };
  }
  if (scanCursor && kv) { try { await kv.delete(scanKey); } catch (e) {} }

  const boundOwned = heldActive.filter((d) => !!bindMap[d.tokenId]);
  if (!boundOwned.length && !otherBoundRows.length && !regVerifiedAny) {
    return {
      ok: false,
      status: 403,
      error: "检测到当前钱包仅持有购买、转赠或已被他人重新注册的域名。OTC 合规法币出金必须由当前付款钱包亲手新注册至少 1 枚 .ailgns 域名并持续持有，请先前往「域名」页注册后再下单。"
    };
  }

  // 仅回显归属当前钱包的历史绑定脱敏姓名（绝不泄露前任持有者绑定的姓名！）
  const ownSamples = [];
  let canRenameAny = false;
  for (const d of boundOwned) {
    const b = bindMap[d.tokenId];
    const dn = d.domain || (b && b.wallet === me && b.domainName) || (d.tokenId.slice(0, 10) + "…");
    if (b && b.wallet === me && Number(b.renameCount || 0) < DOMAIN_RENAME_MAX) canRenameAny = true;
    ownSamples.push(b && b.wallet === me && b.boundName ? (dn + "→" + maskName(b.boundName)) : dn);
  }
  for (const r of otherBoundRows) {
    if (Number(r.rename_count || 0) < DOMAIN_RENAME_MAX) canRenameAny = true;
    if (ownSamples.length >= 3) continue;
    const dn = String(r.domain_name || "") || (low(r.token_id).slice(0, 10) + "…");
    ownSamples.push(r.bound_name ? (dn + "→" + maskName(r.bound_name)) : dn);
  }
  return {
    ok: false,
    status: 403,
    error: canRenameAny
      ? ("您当前钱包的自注册域名（" + ownSamples.slice(0, 3).join("、") + "）已绑定其他收款人姓名。每个自注册域名支持免费修改绑定姓名最多 " + DOMAIN_RENAME_MAX + " 次，请先在第 1 步「核验域名」点击「修改绑定姓名」后再下单，或用当前钱包再新注册 1 枚 .ailgns 域名。")
      : ("您当前钱包的自注册域名（" + ownSamples.slice(0, 3).join("、") + "）均已绑定其他收款人姓名，且 " + DOMAIN_RENAME_MAX + " 次修改机会已用完。如需为新姓名出金，请用当前钱包再新注册 1 枚 .ailgns 域名后再下单。")
  };
}

// 复核订单已绑定的自注册域名是否仍有效持有且 D1 绑定姓名完全一致（allowLegacyBind 仅限升级截止时间前存量真单且须具权威凭据）
async function verifyOrderDomainGate(kv, db, order, allowLegacyBind) {
  if (!db) return { ok: false, status: 503, error: "CNH_DB 未绑定，拒绝放行域名防线校验" };
  if (!order || order.net !== "ANUBIS" || normalizeAsset(order.asset) !== "DAI") {
    return { ok: false, status: 403, error: "仅允许 Anubis 链 DAI 合规出金单通过自动防线校验" };
  }
  if (order.walletVerified !== true || !isAddr(order.wallet)) {
    return { ok: false, status: 403, error: "订单缺少经过 EIP-191 签名验证的付款钱包，禁止放行" };
  }
  const me = low(order.wallet);
  const recName = String((order.recipient && order.recipient.name) || "").trim();
  if (!recName) return { ok: false, status: 400, error: "订单缺少收款人姓名" };

  if (order.domainVerified === true && isTokenId(order.selfRegTokenId)) {
    const tid = low(order.selfRegTokenId);
    let row;
    try {
      row = await db.prepare(
        "SELECT bound_name, wallet, domain_name FROM cnh_domain_name_bindings WHERE token_id = ?"
      ).bind(tid).first();
    } catch (e) {
      return { ok: false, status: 503, error: "D1 域名绑定记录读取异常，已安全暂停" };
    }
    if (!row || String(row.bound_name || "") !== recName || low(row.wallet || "") !== me) {
      return { ok: false, status: 403, error: "该订单绑定的自注册域名与收款人姓名或付款钱包不一致（1 个域名只能绑定 1 个姓名），已拦截" };
    }
    const chk = await verifySingleSelfRegToken(kv, me, tid);
    if (chk.status === "error") {
      return { ok: false, status: 503, error: "链上域名所有权核验服务繁忙，已安全暂停，请稍后重试" };
    }
    if (chk.status !== "ok") {
      return { ok: false, status: 403, error: "检测到付款钱包已不再持有本单绑定的自注册 .ailgns 域名（已转出/过期/非本人注册），已拦截自动入队或出款" };
    }
    return { ok: true, tokenId: tid, domain: chk.domain || String(row.domain_name || order.selfRegDomain || ""), boundName: recName };
  }

  const createdMs = Number(order.createdAt || 0);
  const isLegacyWindow = createdMs > 0 && createdMs < LEGACY_DOMAIN_BIND_CUTOFF_MS;

  // 只读 D1 最终一致性兜底：bot_claim 刚为升级前存量真单补绑后 KV 尚未完全传播时，遍历全部同名 D1 绑定只读验真（绝不新增绑定）
  if (!allowLegacyBind && isLegacyWindow && order.walletVerified === true && low(order.fromAddr) === me) {
    let existingRows = [];
    try {
      const qr = await db.prepare(
        "SELECT token_id, domain_name FROM cnh_domain_name_bindings WHERE wallet = ? AND bound_name = ?"
      ).bind(me, recName).all();
      existingRows = (qr && qr.results) || [];
    } catch (e) {
      return { ok: false, status: 503, error: "D1 域名绑定记录读取异常，已安全暂停" };
    }
    for (const r of existingRows) {
      if (!isTokenId(r.token_id)) continue;
      const chk = await verifySingleSelfRegToken(kv, me, r.token_id);
      if (chk.status === "error") {
        return { ok: false, status: 503, error: "链上域名所有权核验服务繁忙，已安全暂停，请稍后重试" };
      }
      if (chk.status === "ok") {
        return { ok: true, tokenId: low(r.token_id), domain: chk.domain || String(r.domain_name || ""), boundName: recName };
      }
    }
  }

  // 允许对升级截止时间前已创建且通过 EIP-191 签名与本人付款校验的存量 DAI 单补录完整自注册域名校验与原子姓名绑定；
  // 凡已标记链上验真或已入队的订单（含 effStatus 回退场景），均须同时存在权威 D1 cnh_tx_claims 链上实收记录，绝不信任孤立 KV 标记！
  if (allowLegacyBind && isLegacyWindow && order.walletVerified === true && (!order.fromAddr || low(order.fromAddr) === me)) {
    const needClaimProof = order.chainVerified === true || order.status === "usdt_received" || order.status === "baxs_processing";
    if (needClaimProof) {
      const txH = normalizeChainTx("ANUBIS", order.txHash || "");
      if (!txH) return { ok: false, status: 403, error: "存量订单缺少有效链上交易哈希，禁止补绑放行" };
      let txRow = null;
      try {
        txRow = await db.prepare(
          "SELECT order_id FROM cnh_tx_claims WHERE net = 'ANUBIS' AND tx_hash = ? AND order_id = ?"
        ).bind(txH, order.id).first();
      } catch (e) {
        return { ok: false, status: 503, error: "D1 交易归属记录核验异常，已安全暂停" };
      }
      if (!txRow) {
        return { ok: false, status: 403, error: "该存量订单缺少 D1 权威链上收款登记记录，禁止自动补绑放行" };
      }
    }
    const bound = await bindSelfRegDomainForOrder(kv, db, me, recName, order.id);
    if (!bound.ok) return bound;
    return { ok: true, tokenId: bound.tokenId, domain: bound.domain, boundName: recName, newlyBound: true };
  }

  return { ok: false, status: 403, error: "该订单未完成自注册 .ailgns 域名防线绑定，禁止自动入队或出款" };
}

async function getWalletDomainGateSummary(kv, db, wallet, bypassCache) {
  const me = low(wallet);
  if (!isAddr(me)) return null;
  const now = Date.now();
  const cached = DOMAIN_SUMMARY_CACHE.get(me);
  // 正常读取走 20s 读缓存；即便是主动 refresh=1 也施加 5s 单钱包最小冷却间隔防止未鉴权高频刷穿上游 RPC/Explorer
  if (cached) {
    const withinNormal = !bypassCache && cached.exp > now;
    const withinCooldown = bypassCache && (now - cached.at) < DOMAIN_REFRESH_COOLDOWN_MS;
    if (withinNormal || withinCooldown) return cached.val;
  }
  const setSummaryCache = (val, ttlMs) => {
    const ts = Date.now();
    if (!DOMAIN_SUMMARY_CACHE.has(me) && DOMAIN_SUMMARY_CACHE.size >= 200) {
      const oldestKey = DOMAIN_SUMMARY_CACHE.keys().next().value;
      if (oldestKey !== undefined) DOMAIN_SUMMARY_CACHE.delete(oldestKey);
    }
    DOMAIN_SUMMARY_CACHE.delete(me);
    DOMAIN_SUMMARY_CACHE.set(me, { at: ts, exp: ts + ttlMs, val });
    return val;
  };
  if (!db) {
    return setSummaryCache({ wallet: me, ok: null, checked: false, selfCount: 0, unboundCount: 0, hasMore: false, domains: [], hasNonSelfDomain: false, reason: "域名姓名绑定服务暂未就绪，请稍后刷新" }, DOMAIN_REFRESH_COOLDOWN_MS);
  }
  let walletRows = [];
  try {
    await ensureDomainRenameSchema(db);
    const qr = await db.prepare(
      "SELECT token_id, bound_name, domain_name, COALESCE(rename_count, 0) AS rename_count FROM cnh_domain_name_bindings WHERE wallet = ?"
    ).bind(me).all();
    walletRows = (qr && qr.results) || [];
  } catch (e) {
    return setSummaryCache({ wallet: me, ok: null, checked: false, selfCount: 0, unboundCount: 0, hasMore: false, domains: [], hasNonSelfDomain: false, reason: "域名姓名绑定表查询异常，请稍后刷新" }, DOMAIN_REFRESH_COOLDOWN_MS);
  }
  // 最多取 12 条历史绑定置顶，至少预留 12 个候选槽给最新注册的未绑定域名，避免历史绑定占满前端展示列表
  const summaryPriorityIds = walletRows.map((r) => low(r.token_id)).filter(isTokenId).slice(0, 12);
  const listed = await listSelfRegisteredDomains(kv, me, { priorityTokenIds: summaryPriorityIds, maxCands: 72, maxVerifyReg: 6 });
  if (!listed.ok) {
    return setSummaryCache({ wallet: me, ok: null, checked: false, selfCount: 0, unboundCount: 0, hasMore: false, domains: [], hasNonSelfDomain: false, reason: listed.error }, DOMAIN_REFRESH_COOLDOWN_MS);
  }
  const heldTotal = (listed.heldActive || []).length;
  let bindMap = Object.create(null);
  if (db && listed.domains.length) {
    try {
      bindMap = await queryDomainBindings(db, listed.domains.map((d) => d.tokenId));
    } catch (e) {
      return setSummaryCache({ wallet: me, ok: null, checked: false, selfCount: 0, unboundCount: 0, hasMore: false, domains: [], hasNonSelfDomain: false, reason: "域名姓名绑定表查询异常，请稍后刷新" }, DOMAIN_REFRESH_COOLDOWN_MS);
    }
  }
  const items = listed.domains.map((d) => {
    const b = bindMap[d.tokenId];
    const ownedBinding = !!(b && b.wallet === me && b.boundName);
    const renameCount = ownedBinding ? Math.max(0, Number(b.renameCount || 0)) : 0;
    const renameRemain = ownedBinding ? Math.max(0, DOMAIN_RENAME_MAX - renameCount) : 0;
    return {
      tokenId: d.tokenId,
      domain: d.domain || (b && b.wallet === me && b.domainName) || "",
      bound: !!(b && b.boundName),
      ownedBinding,
      boundNameMask: ownedBinding ? maskName(b.boundName) : "",
      renameCount,
      renameRemain,
      renameMax: DOMAIN_RENAME_MAX,
      canRename: ownedBinding && renameRemain > 0
    };
  });
  const unboundCount = items.filter((x) => !x.bound).length;
  // 若仅复核了前 6 枚且未全部扫描完（heldTotal > 6 或 truncated），未命中时不误判/缓存为 ok=false，返回 ok=null 待下单时全量核验
  const incomplete = heldTotal > 6 || !!listed.truncated;
  const ok = items.length > 0 ? true : ((listed.hadRpcErr || incomplete) ? null : false);
  const reason = ok === false
    ? (listed.hasNonSelfDomain
      ? "检测到当前钱包仅持有购买或转赠的域名，出金需本钱包亲手新注册至少 1 枚 .ailgns 域名"
      : "当前钱包尚未注册 .ailgns 域名，出金需亲手注册至少 1 枚（购买/转赠不算，1 枚域名默认绑 1 个姓名，支持修改最多 3 次）")
    : (ok === null ? "链上域名核验繁忙，请稍后刷新" : "");
  const exposedDomains = items.slice(0, 10);
  const out = {
    wallet: me,
    ok,
    checked: ok !== null,
    selfCount: items.length,
    unboundCount,
    hasMore: incomplete,
    domains: exposedDomains,
    renameMax: DOMAIN_RENAME_MAX,
    canRenameAny: exposedDomains.some((x) => x.canRename),
    hasNonSelfDomain: !!listed.hasNonSelfDomain,
    reason
  };
  return setSummaryCache(out, out.checked ? DOMAIN_SUMMARY_TTL_MS : DOMAIN_REFRESH_COOLDOWN_MS);
}

// 改名前实时拦截该域名下全部非终态出金单（含待付款 pending_usdt、已付/核验中/认领中/非退单打款中及全部未结清 cnh_tx_claims），
// 并以单次 D1 db.batch 同事务快照捕获三表 OCC 计数与最大时间戳，彻底杜绝并发 TOCTOU 与已转 DAI 旧草稿单被锁死！
async function findInFlightOrderForDomain(kv, db, wallet, tokenId, boundName, now) {
  const me = low(wallet);
  const tid = low(tokenId);
  const curName = String(boundName || "").trim();
  let batchRes;
  try {
    batchRes = await db.batch([
      db.prepare("SELECT COUNT(*) AS cnt, COALESCE(MAX(updated_at), 0) AS max_u FROM cnh_active_orders WHERE status IN ('pending_usdt', 'paid_usdt', 'usdt_received', 'baxs_processing')"),
      db.prepare("SELECT order_id, status FROM cnh_active_orders WHERE status IN ('pending_usdt', 'paid_usdt', 'usdt_received', 'baxs_processing') ORDER BY updated_at DESC LIMIT 201"),
      db.prepare("SELECT COUNT(*) AS cnt, COALESCE(MAX(updated_at), 0) AS max_u FROM cnh_locks WHERE state = 'submitting' OR (state = 'claimed' AND expires_at > ?)").bind(now),
      db.prepare("SELECT order_id, state, baxs_ref, baxs_status, expires_at FROM cnh_locks WHERE state = 'submitting' OR (state = 'claimed' AND expires_at > ?) LIMIT 101").bind(now),
      db.prepare("SELECT COUNT(*) AS cnt, COALESCE(MAX(claimed_at), 0) AS max_c FROM cnh_tx_claims"),
      db.prepare(
        "SELECT tc.order_id FROM cnh_tx_claims tc " +
        "LEFT JOIN cnh_locks lk ON lk.order_id = tc.order_id " +
        "WHERE lk.order_id IS NULL OR lk.state NOT IN ('done', 'refunded', 'cancelled') LIMIT 101"
      )
    ]);
  } catch (e) {
    return { ok: false, status: 503, error: "在途订单状态核验异常，已安全暂停改名，请稍后重试" };
  }

  const actSnap = (batchRes[0] && batchRes[0].results && batchRes[0].results[0]) || null;
  const actRows = (batchRes[1] && batchRes[1].results) || [];
  const lockSnap = (batchRes[2] && batchRes[2].results && batchRes[2].results[0]) || null;
  const lockRows = (batchRes[3] && batchRes[3].results) || [];
  const claimSnap = (batchRes[4] && batchRes[4].results && batchRes[4].results[0]) || null;
  const unsettledClaims = (batchRes[5] && batchRes[5].results) || [];

  if (actRows.length > 200 || lockRows.length > 100 || unsettledClaims.length > 100) {
    return { ok: false, status: 503, error: "当前在途出金单较多，请稍后再试修改绑定姓名" };
  }

  const actMap = Object.create(null);
  const lockMap = Object.create(null);
  const claimSet = new Set();
  const candSet = new Set();
  for (const r of actRows) {
    const oid = String(r.order_id || "");
    if (oid) { actMap[oid] = String(r.status || ""); candSet.add(oid); }
  }
  for (const r of lockRows) {
    const oid = String(r.order_id || "");
    if (oid) { lockMap[oid] = r; candSet.add(oid); }
  }
  for (const r of unsettledClaims) {
    const oid = String(r.order_id || "");
    if (oid) { claimSet.add(oid); candSet.add(oid); }
  }

  const candIds = Array.from(candSet);
  const kvOrders = [];
  try {
    for (let i = 0; i < candIds.length; i += 20) {
      const slice = candIds.slice(i, i + 20);
      const loaded = await Promise.all(slice.map((oid) => kv.get(K_ORD(oid), "json")));
      for (let j = 0; j < slice.length; j++) {
        const oid = slice[j];
        const ord = loaded[j];
        if (!ord || !ord.id) {
          // 凡在活跃队列、活跃锁或未结清链上认领中的订单，KV 缺失一律 fail-closed 503，绝不静默放行
          return { ok: false, status: 503, error: "在途订单镜像读取不完整，已安全暂停改名，请稍后重试" };
        }
        kvOrders.push(ord);
      }
    }
  } catch (e) {
    return { ok: false, status: 503, error: "订单存储读取异常，已安全暂停改名，请稍后重试" };
  }

  // 批量预读尚未在 lockMap 中的候选锁状态（单次查询防 N+1）
  const extraLockIds = kvOrders.map((o) => o.id).filter((oid) => oid && !lockMap[oid]);
  try {
    for (let i = 0; i < extraLockIds.length; i += 80) {
      const chunk = extraLockIds.slice(i, i + 80);
      const ph = chunk.map(() => "?").join(",");
      const lr = await db.prepare("SELECT order_id, state, baxs_ref, baxs_status, expires_at FROM cnh_locks WHERE order_id IN (" + ph + ")").bind(...chunk).all();
      for (const row of (lr && lr.results) || []) lockMap[String(row.order_id)] = row;
    }
  } catch (e) {
    return { ok: false, status: 503, error: "订单锁状态读取异常，已安全暂停改名，请稍后重试" };
  }

  let pendingBlocker = null;
  for (const o of kvOrders) {
    if (low(o.wallet) !== me && low(o.fromAddr) !== me) continue;
    const matchesDom = (isTokenId(o.selfRegTokenId) && low(o.selfRegTokenId) === tid) ||
      (!isTokenId(o.selfRegTokenId) && String((o.recipient && o.recipient.name) || "").trim() === curName);
    if (!matchesDom) continue;

    const lk = lockMap[o.id] || null;
    if (lk && (lk.state === "done" || lk.state === "refunded" || lk.state === "cancelled")) continue;
    if (!lk && (o.status === "done" || o.status === "refunded" || o.status === "cancelled")) continue;

    // 严格仅放行已拿正式 FO 回执号且被收款行明确退单（Rejected / Returned）的单据（机器人已置 bank_failed 绝不会自动重试）
    const isBankRej = !!(
      lk &&
      lk.state === "submitting" &&
      String(lk.baxs_ref || o.baxsRef || "").trim() !== "" &&
      RE_RENAME_ALLOW_BANK_REJECTED.test(String(lk.baxs_status || o.baxsStatus || "").trim())
    );
    if (isBankRej) continue;

    const actSt = actMap[o.id] || "";
    const isPaidOrProc =
      actSt === "paid_usdt" || actSt === "usdt_received" || actSt === "baxs_processing" ||
      o.status === "paid_usdt" || o.status === "usdt_received" || o.status === "baxs_processing" ||
      claimSet.has(o.id) ||
      !!(lk && (lk.state === "submitting" || (lk.state === "claimed" && Number(lk.expires_at) > now)));
    if (isPaidOrProc) {
      return {
        ok: false,
        status: 409,
        blockingOrderId: o.id,
        error: "该域名名下存在进行中的出金单 " + o.id + "，请等待本笔到账完成后再修改绑定姓名"
      };
    }

    // 未付款草稿单（pending_usdt）同样拦截改名，防止客户已链上转出 DAI 尚未点核验就被改名锁死；返回 blockingPendingOrderId 引导核验或先自助作废草稿
    if ((actSt === "pending_usdt" || o.status === "pending_usdt") && !pendingBlocker) {
      pendingBlocker = o.id;
    }
  }

  if (pendingBlocker) {
    return {
      ok: false,
      status: 409,
      blockingOrderId: pendingBlocker,
      blockingPendingOrderId: pendingBlocker,
      error: "该域名名下存在待付款出金单 " + pendingBlocker + "。若您已转出 DAI 请先完成核验到账；若尚未转出 DAI，请先作废该未付款草稿单后再修改绑定姓名。"
    };
  }

  return {
    ok: true,
    occ: {
      actCnt: Number((actSnap && actSnap.cnt) || 0),
      actMaxU: Number((actSnap && actSnap.max_u) || 0),
      lockCnt: Number((lockSnap && lockSnap.cnt) || 0),
      lockMaxU: Number((lockSnap && lockSnap.max_u) || 0),
      claimCnt: Number((claimSnap && claimSnap.cnt) || 0),
      claimMaxC: Number((claimSnap && claimSnap.max_c) || 0)
    }
  };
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

// 纯只读后台视图归档判定（不动任何 D1/KV 状态）：
// 100% 保留所有已收款/打款中/已完成/有回执/有实付/真实退款及 24h 内待付款订单；
// 仅自动归档：超 24h 未付款草稿、无链上付款的 cancelled 废单、以及冻结的 15 笔历史测试单。
function isAutoArchivedAdminOrder(o, now, realLockIdSet) {
  if (!o || !o.id) return false;
  const st = String(o.status || "");
  if (st === "paid_usdt" || st === "usdt_received" || st === "baxs_processing" || st === "done") return false;
  if (String(o.baxsRef || "").trim() !== "" || Number(o.actualCnh || 0) > 0) return false;
  const hasChain = o.chainVerified === true || String(o.txHash || "").trim() !== "";
  // 若 D1 锁表明确记录为 done/submitting/claimed/refunded（除唯一 0 付款历史测试退单 JS4Z 外），绝不归档
  if (realLockIdSet && realLockIdSet.has(o.id)) {
    if (o.id === "CNH-20261218-JS4Z" && st === "refunded" && !hasChain) return true;
    return false;
  }
  if (st === "pending_usdt" && !hasChain) {
    const createdAt = Number(o.createdAt || 0);
    return Number.isFinite(createdAt) && createdAt > 0 && (now - createdAt) >= AUTO_ARCHIVE_PENDING_MS;
  }
  if (st === "cancelled" && !hasChain) return true;
  if (LEGACY_TEST_ARCHIVE_IDS.has(o.id)) {
    if (st === "cancelled") return true;
    if (st === "refunded" && !hasChain) return true;
  }
  return false;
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
    issuerName: sanitizeIssuerName(cfg.issuerName || ""),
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

  // 7) 链上转账、付款人归属、黑名单、金额与锁价全部通过后，校验并绑定自注册域名防线（支持升级前已创建且已签名的存量 pending_usdt DAI 单平滑补绑）
  const domVer = await verifyOrderDomainGate(kv, db, order, true);
  if (!domVer.ok) {
    return { ok: false, status: domVer.status || 403, error: domVer.error };
  }

  const now = Date.now();
  order.txHash = txHash;
  order.fromAddr = boundWallet;
  order.domainVerified = true;
  order.selfRegTokenId = domVer.tokenId;
  order.selfRegDomain = domVer.domain || order.selfRegDomain || "";
  order.domainBoundName = domVer.boundName;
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
    const domMatchSql = "EXISTS (SELECT 1 FROM cnh_domain_name_bindings WHERE token_id = ? AND wallet = ? AND bound_name = ?)";
    const insRes = await db.prepare(
      "INSERT INTO cnh_tx_claims (net, tx_hash, order_id, claimed_at) " +
      "SELECT 'ANUBIS', ?, ?, ? WHERE " + lockBlockSql + " AND " + domMatchSql + " " +
      "ON CONFLICT(net, tx_hash) DO NOTHING"
    ).bind(txHash, order.id, now, order.id, now, domVer.tokenId, boundWallet, domVer.boundName).run();
    if (!insRes || !insRes.meta || insRes.meta.changes !== 1) {
      const existing = await db.prepare("SELECT order_id, claimed_at FROM cnh_tx_claims WHERE net = 'ANUBIS' AND tx_hash = ?").bind(txHash).first();
      if (existing && existing.order_id && existing.order_id !== order.id) {
        return { ok: false, status: 409, error: "该笔交易哈希已绑定过订单 " + existing.order_id + "，不能重复使用" };
      }
      if (!existing || existing.order_id !== order.id) {
        return { ok: false, status: 409, error: "该订单已被认领、确认到账、绑定姓名已变更或进入打款/终态，无法登记该交易哈希" };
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
        "UPDATE cnh_tx_claims SET claimed_at = ? WHERE net = 'ANUBIS' AND tx_hash = ? AND order_id = ? AND claimed_at = ? AND " + lockBlockSql + " AND " + domMatchSql
      ).bind(now, txHash, order.id, prevClaimedAt, order.id, now, domVer.tokenId, boundWallet, domVer.boundName).run();
      if (!casRes || !casRes.meta || casRes.meta.changes !== 1) {
        return { ok: false, status: 409, recoverableOrderId: order.id, error: "订单核验状态正在并发同步或绑定姓名已变更，请稍后刷新核对" };
      }
      claimMode = "cas_repair";
    }
    const qRes = await db.prepare(
      "INSERT INTO cnh_active_orders (order_id, status, created_at, updated_at) " +
      "SELECT ?, 'usdt_received', ?, ? WHERE EXISTS (SELECT 1 FROM cnh_tx_claims WHERE net = 'ANUBIS' AND tx_hash = ? AND order_id = ? AND claimed_at = ?) " +
      "AND " + lockBlockSql + " AND " + domMatchSql + " " +
      "ON CONFLICT(order_id) DO UPDATE SET status = 'usdt_received', updated_at = excluded.updated_at " +
      "WHERE cnh_active_orders.status IN ('pending_usdt', 'paid_usdt', 'usdt_received')"
    ).bind(order.id, createdAtMs, now, txHash, order.id, now, order.id, now, domVer.tokenId, boundWallet, domVer.boundName).run();
    if (!qRes || !qRes.meta || qRes.meta.changes !== 1) {
      return { ok: false, status: 409, error: "该订单在入队瞬间已被认领、绑定姓名已变更或进入打款/终态，已安全阻止覆盖" };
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
  try { await upsertCnhRevOrder(db, order, { txHash, claimedAt: now }); } catch (e) {}
  try {
    const fpWal = isAddr(order.wallet) ? order.wallet : (isAddr(order.fromAddr) ? order.fromAddr : "");
    if (fpWal && order.recipient) await recordCnhIdentityFingerprints(db, env, fpWal, order.recipient, now, false);
  } catch (e) {}
  try { await invalidateCnhDayCaches(kv, blockTsMs, txHash); } catch (e) {}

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

  const hostAllowed = isAllowedCnhHost(request);
  if (wantAdmin && !hostAllowed) return J({ ok: false, error: "禁止通过预览或非官方域名访问管理接口" }, 403);
  if (wantBot && !hostAllowed) return J({ ok: false, error: "禁止通过预览或非官方域名访问机器人接口" }, 403);
  if (!hostAllowed && (url.searchParams.has("a") || url.searchParams.has("order") || url.searchParams.has("orders"))) {
    return J({ ok: false, error: "禁止通过预览或非官方域名查询个人出金或域名绑定信息" }, 403);
  }
  if (wantAdmin && !(await keyOk(env, hdrKey)) && !(await readOnlyCockpitKeyOk(request, env))) return J({ ok: false, error: "管理口令不对（仅限 x-key 请求头）" }, 403);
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

    // 🔁 只读归集候选订单查询（bot=1&sweep=1&since=<ms>[&jit=1&cursorAt=<ms>&cursorId=<id>&limit=10..40]）：
    //   1) 已位于上方 wantBot + hostAllowed + botKeyOk 鉴权之后；
    //   2) 非 jit 模式保持旧版 cnh_locks 已履约查询 100% 向后兼容；
    //   3) jit=1 零垫资模式以 D1 cnh_tx_claims(net='ANUBIS') 为权威游标源，严格按 (claimed_at ASC, order_id ASC) 元组游标分页：
    //      · 联合读取 D1 cnh_active_orders + cnh_locks + KV 镜像，严禁仅信 KV；
    //      · 允许已链上验真且通过 EIP-191 钱包签名与自注册域名防线的 usdt_received / baxs_processing / done 订单进入即时归集；
    //      · 明确排除已退款/已取消单；KV 暂未同步或待补齐的单据写入 skippedPending，确保归集端高水位绝不越过未决单漏扫；
    //      · 响应同步提供十进制精确字符串 creditedAmtStr / actualAmtStr，零 PII。
    if (url.searchParams.get("sweep") === "1") {
      const rawSince = Number(url.searchParams.get("since"));
      if (!Number.isFinite(rawSince) || rawSince <= 0) {
        return J({ ok: false, error: "sweep 查询必须携带合法 since 毫秒时间戳" }, 400);
      }
      const sinceMs = Math.floor(rawSince);
      const sweepLimit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(40, Math.max(10, Math.round(rawLimit))) : 30;
      const isJit = url.searchParams.get("jit") === "1";
      const LOCKED_TREASURY_LOW = "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6";

      if (isJit) {
        let botState, claimRes, all, activeRowsRes, lockRowsRes;
        let pageRows = [];
        let hasMore = false;
        let nextCursor = null;
        try {
          const claimStmt = (curAt > 0 && RE_ORDER_ID.test(curId))
            ? db.prepare(
                "SELECT order_id, tx_hash, claimed_at FROM cnh_tx_claims " +
                "WHERE net = 'ANUBIS' AND claimed_at >= ? AND (claimed_at > ? OR (claimed_at = ? AND order_id > ?)) " +
                "ORDER BY claimed_at ASC, order_id ASC LIMIT ?"
              ).bind(sinceMs, curAt, curAt, curId, sweepLimit + 1)
            : db.prepare(
                "SELECT order_id, tx_hash, claimed_at FROM cnh_tx_claims " +
                "WHERE net = 'ANUBIS' AND claimed_at >= ? " +
                "ORDER BY claimed_at ASC, order_id ASC LIMIT ?"
              ).bind(sinceMs, sweepLimit + 1);
          [botState, claimRes] = await Promise.all([readBotState(db, true), claimStmt.all()]);
          const rawRows = (claimRes && claimRes.results) || [];
          hasMore = rawRows.length > sweepLimit;
          pageRows = hasMore ? rawRows.slice(0, sweepLimit) : rawRows;
          if (hasMore && pageRows.length) {
            const tail = pageRows[pageRows.length - 1];
            nextCursor = { cursorAt: Number(tail.claimed_at || 0), cursorId: String(tail.order_id || "") };
          }
          const ids = pageRows.map((r) => String(r.order_id || "")).filter(Boolean);
          if (ids.length) {
            const ph = ids.map(() => "?").join(",");
            [all, activeRowsRes, lockRowsRes] = await Promise.all([
              loadOrdersByIds(kv, ids),
              db.prepare("SELECT order_id, status, updated_at FROM cnh_active_orders WHERE order_id IN (" + ph + ")").bind(...ids).all(),
              db.prepare("SELECT order_id, state, baxs_ref, updated_at, done_at FROM cnh_locks WHERE order_id IN (" + ph + ")").bind(...ids).all()
            ]);
            await overlayD1Locks(db, all, true, false);
          } else {
            all = [];
            activeRowsRes = { results: [] };
            lockRowsRes = { results: [] };
          }
        } catch (e) {
          return J({ ok: false, error: "JIT 归集候选或 D1 权威状态读取失败（安全闭锁）" }, 503);
        }
        const activeById = {};
        for (const r of (activeRowsRes && activeRowsRes.results) || []) activeById[String(r.order_id || "")] = r;
        const lockById = {};
        for (const r of (lockRowsRes && lockRowsRes.results) || []) lockById[String(r.order_id || "")] = r;
        const ordById = {};
        for (const x of all) { if (x && x.id) ordById[x.id] = x; }

        const candidates = [];
        const skippedPending = [];
        for (const r of pageRows) {
          const oid = String(r.order_id || "").trim().toUpperCase();
          const claimTx = normalizeChainTx("ANUBIS", r.tx_hash || "");
          const claimedAt = Number(r.claimed_at || 0);
          if (!RE_ORDER_ID.test(oid) || !claimTx) continue;
          const lk = lockById[oid];
          const act = activeById[oid];
          const lkState = String((lk && lk.state) || "");
          const lkRef = String((lk && lk.baxs_ref) || "").trim();
          if (lkState === "refunded" || lkState === "cancelled") continue;

          const x = ordById[oid];
          const d1ActiveOk = !!(act && (act.status === "usdt_received" || act.status === "baxs_processing"));
          const d1FulfilledOk = lkState === "done" || (lkState === "submitting" && Boolean(lkRef));
          if (!x || !x.id) {
            skippedPending.push({ id: oid, claimedAt, reason: "kv_missing" });
            continue;
          }
          if (x.status === "refunded" || x.status === "cancelled") continue;
          if (x.net !== "ANUBIS" || normalizeAsset(x.asset) !== "DAI") continue;
          if (low(x.depositAddr || "") !== LOCKED_TREASURY_LOW) continue;
          if (!d1ActiveOk && !d1FulfilledOk) {
            skippedPending.push({ id: oid, claimedAt, reason: "d1_not_queued" });
            continue;
          }
          if (x.chainVerified !== true || x.status === "pending_usdt" || x.status === "paid_usdt") {
            skippedPending.push({ id: oid, claimedAt, reason: "kv_lag" });
            continue;
          }
          if (x.walletVerified !== true || x.domainVerified !== true) {
            skippedPending.push({ id: oid, claimedAt, reason: "gate_unverified" });
            continue;
          }
          if (!isValidChainTx("ANUBIS", x.txHash || "") || normalizeChainTx("ANUBIS", x.txHash) !== claimTx) {
            skippedPending.push({ id: oid, claimedAt, reason: "tx_mismatch" });
            continue;
          }
          if (x.status !== "usdt_received" && x.status !== "baxs_processing" && x.status !== "done") {
            skippedPending.push({ id: oid, claimedAt, reason: "status_ineligible" });
            continue;
          }
          if (typeof x.creditedAmt !== "number" || typeof x.actualAmt !== "number") {
            skippedPending.push({ id: oid, claimedAt, reason: "missing_amt" });
            continue;
          }
          const credited = x.creditedAmt;
          const actual = x.actualAmt;
          if (!Number.isFinite(credited) || credited < 10 || !Number.isFinite(actual) || actual < credited) {
            skippedPending.push({ id: oid, claimedAt, reason: "amt_invalid" });
            continue;
          }
          const creditedR = round6(credited);
          const actualR = round6(actual);
          candidates.push({
            id: x.id,
            createdAt: Number(x.createdAt || 0),
            updatedAt: claimedAt,
            claimedAt,
            status: x.status,
            baxsRef: lkRef,
            net: "ANUBIS",
            asset: "DAI",
            wallet: low(x.wallet || x.fromAddr || ""),
            depositAddr: low(x.depositAddr || ""),
            txHash: claimTx,
            creditedAmt: creditedR,
            creditedAmtStr: creditedR.toFixed(6),
            actualAmt: actualR,
            actualAmtStr: actualR.toFixed(6),
            chainBlock: Number(x.chainBlock || 0),
            jit: true
          });
        }
        return J({
          ok: true,
          now: Date.now(),
          jit: true,
          botState,
          since: sinceMs,
          hasMore,
          nextCursor,
          candidates,
          skippedPending
        });
      }

      let botState, lockRes, all;
      let pageRows = [];
      let hasMore = false;
      let nextCursor = null;
      try {
        const lockStmt = (curAt > 0 && RE_ORDER_ID.test(curId))
          ? db.prepare(
              "SELECT order_id, state, baxs_ref, updated_at, done_at FROM cnh_locks " +
              "WHERE ((state = 'done') OR (state = 'submitting' AND COALESCE(baxs_ref, '') != '')) " +
              "AND updated_at >= ? AND (updated_at > ? OR (updated_at = ? AND order_id > ?)) " +
              "ORDER BY updated_at ASC, order_id ASC LIMIT ?"
            ).bind(sinceMs, curAt, curAt, curId, sweepLimit + 1)
          : db.prepare(
              "SELECT order_id, state, baxs_ref, updated_at, done_at FROM cnh_locks " +
              "WHERE ((state = 'done') OR (state = 'submitting' AND COALESCE(baxs_ref, '') != '')) " +
              "AND updated_at >= ? " +
              "ORDER BY updated_at ASC, order_id ASC LIMIT ?"
            ).bind(sinceMs, sweepLimit + 1);
        [botState, lockRes] = await Promise.all([readBotState(db, true), lockStmt.all()]);
        const rawRows = (lockRes && lockRes.results) || [];
        hasMore = rawRows.length > sweepLimit;
        pageRows = hasMore ? rawRows.slice(0, sweepLimit) : rawRows;
        if (hasMore && pageRows.length) {
          const tail = pageRows[pageRows.length - 1];
          nextCursor = { cursorAt: Number(tail.updated_at || 0), cursorId: String(tail.order_id || "") };
        }
        const ids = pageRows.map((r) => String(r.order_id || "")).filter(Boolean);
        all = await loadOrdersByIds(kv, ids);
        await overlayD1Locks(db, all, true, false);
      } catch (e) {
        return J({ ok: false, error: "归集候选或 D1 锁读取失败（安全闭锁）" }, 503);
      }
      const lockById = {};
      for (const r of pageRows) lockById[String(r.order_id || "")] = r;
      const ordById = {};
      for (const x of all) { if (x && x.id) ordById[x.id] = x; }

      const candidates = [];
      for (const r of pageRows) {
        const oid = String(r.order_id || "");
        const x = ordById[oid];
        if (!x || !x.id) continue;
        if (x.net !== "ANUBIS" || normalizeAsset(x.asset) !== "DAI") continue;
        if (x.chainVerified !== true || !isValidChainTx("ANUBIS", x.txHash || "")) continue;
        const lk = lockById[oid];
        const lkRef = String((lk && lk.baxs_ref) || "").trim();
        const lkState = String((lk && lk.state) || "");
        const fulfilled = lkState === "done" || (lkState === "submitting" && Boolean(lkRef));
        if (!fulfilled) continue;
        if (x.status !== "done" && x.status !== "baxs_processing") continue;
        if (low(x.depositAddr || "") !== LOCKED_TREASURY_LOW) continue;
        if (typeof x.creditedAmt !== "number" || typeof x.actualAmt !== "number") continue;
        const credited = x.creditedAmt;
        const actual = x.actualAmt;
        if (!Number.isFinite(credited) || credited < 10) continue;
        if (!Number.isFinite(actual) || actual < credited) continue;
        candidates.push({
          id: x.id,
          createdAt: Number(x.createdAt || 0),
          updatedAt: Number(lk.updated_at || 0),
          status: x.status,
          baxsRef: lkRef,
          net: x.net,
          asset: "DAI",
          wallet: low(x.wallet || x.fromAddr || ""),
          depositAddr: low(x.depositAddr || ""),
          txHash: normalizeChainTx("ANUBIS", x.txHash),
          creditedAmt: round6(credited),
          chainBlock: Number(x.chainBlock || 0)
        });
      }
      return J({
        ok: true,
        now: Date.now(),
        botState,
        since: sinceMs,
        hasMore,
        nextCursor,
        candidates
      });
    }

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

  // 站长后台：管理配置表单严格回填站长基准 K_CFG（防止机器人遥测汇率反向污染基准价）；
  // 纯只读并入 D1 活跃单与非取消锁单，自动将超 24h 未付草稿与历史测试废单归档至次级视图，KPI 与默认列表仅展示真实有效订单
  if (wantAdmin) {
    const now = Date.now();
    const showArchived = url.searchParams.get("archived") === "1";
    const [adminBase, idx, botState, d1Act, d1RealLocks] = await Promise.all([
      loadAdminCfg(kv, false),
      loadIndex(kv),
      readBotState(db, false),
      db ? db.prepare(
        "SELECT order_id FROM cnh_active_orders " +
        "ORDER BY CASE WHEN status = 'pending_usdt' THEN 1 ELSE 0 END ASC, created_at DESC LIMIT 120"
      ).all().catch(() => null) : Promise.resolve(null),
      db ? db.prepare(
        "SELECT order_id FROM cnh_locks WHERE state IN ('done', 'submitting', 'claimed', 'refunded') " +
        "ORDER BY updated_at DESC LIMIT 120"
      ).all().catch(() => null) : Promise.resolve(null)
    ]);
    const mergedIds = [];
    const seenIds = new Set();
    const realLockIdSet = new Set();
    for (const r of (d1Act && d1Act.results) || []) {
      const oid = String(r.order_id || "");
      if (oid && !seenIds.has(oid)) { mergedIds.push(oid); seenIds.add(oid); }
    }
    for (const r of (d1RealLocks && d1RealLocks.results) || []) {
      const oid = String(r.order_id || "");
      if (oid) {
        realLockIdSet.add(oid);
        if (!seenIds.has(oid)) { mergedIds.push(oid); seenIds.add(oid); }
      }
    }
    for (const oid of idx) {
      if (oid && !seenIds.has(oid)) { mergedIds.push(oid); seenIds.add(oid); }
      if (mergedIds.length >= 300) break;
    }
    const [allOrders, d1Summary] = await Promise.all([
      loadOrdersByIds(kv, mergedIds.slice(0, 300)),
      loadCnhAdminSummary(db, kv, now).catch(() => null)
    ]);
    await overlayD1Locks(db, allOrders, false, false);
    allOrders.sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));

    const realOrders = [];
    const archivedOrders = [];
    for (const o of allOrders) {
      if (isAutoArchivedAdminOrder(o, now, realLockIdSet)) archivedOrders.push(o);
      else realOrders.push(o);
    }
    const doneReal = realOrders.filter((x) => x.status === "done");
    const fallbackDoneUsdt = round2(doneReal.reduce((s, x) => s + Number(x.usdt || 0), 0));
    const fallbackDoneCnh = round2(doneReal.reduce((s, x) => s + Number(x.actualCnh || (x.quote && x.quote.cnhNet) || 0), 0));
    const fallbackDoneFee = round2(doneReal.reduce((s, x) => s + calcOrderPlatformFee(x).feeUsd, 0));
    const useD1 = !!(d1Summary && d1Summary.ok && d1Summary.complete);
    const doneCnt = useD1 ? d1Summary.doneAll : doneReal.length;
    const CNH_TERMINAL_OR_UNPAID = new Set(["pending_usdt", "done", "canceled", "cancelled", "expired", "refunded", "rejected"]);
    const activeObligations = realOrders.filter((x) => x && !CNH_TERMINAL_OR_UNPAID.has(String(x.status || "")));
    const activeObligationIds = activeObligations.map((x) => String(x.id || "").trim()).filter(Boolean).sort();
    const stats = {
      total: Math.max(realOrders.length, doneCnt),
      pending: realOrders.filter((x) => x.status === "pending_usdt" || x.status === "paid_usdt" || x.status === "usdt_received" || x.status === "baxs_processing").length,
      activeObligationIds,
      activeObligationTruncated: activeObligations.length >= 120,
      done: doneCnt,
      archived: archivedOrders.length,
      doneUsdt: useD1 ? d1Summary.doneVolUsdAll : fallbackDoneUsdt,
      doneCnh: useD1 ? d1Summary.doneCnhAll : fallbackDoneCnh,
      doneFeeUsd: useD1 ? d1Summary.doneFeeUsdAll : fallbackDoneFee,
      doneBaxsFeeUsd: useD1 ? d1Summary.doneBaxsFeeAll : 0,
      todayDone: useD1 ? d1Summary.todayDone : 0,
      todayVolUsd: useD1 ? d1Summary.todayVolUsd : 0,
      todayCnh: useD1 ? d1Summary.todayCnh : 0,
      todayFeeUsd: useD1 ? d1Summary.todayFeeUsd : 0,
      inFlightN: useD1 ? d1Summary.inFlightN : 0,
      inFlightDai: useD1 ? d1Summary.inFlightDai : 0,
      inFlightVolUsd: useD1 ? d1Summary.inFlightVolUsd : 0,
      inFlightFeeUsd: useD1 ? d1Summary.inFlightFeeUsd : 0,
      d1Full: useD1
    };
    return J({
      ok: true,
      now,
      showingArchived: showArchived,
      cfg: buildPublicCfg(adminBase, prices, true),
      effectiveCfg: pubCfg,
      prices,
      fxWindow,
      botState,
      banks: CNH_BANKS,
      statusMeta: CNH_STATUS_META,
      stats,
      orders: (showArchived ? archivedOrders : realOrders).slice(0, 120).map(maskOrderAdmin)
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
  const bypassDomCache = url.searchParams.get("refresh") === "1";
  let domainGate = null;
  if (isAddr(wallet)) {
    const [idx, dg] = await Promise.all([loadIndex(kv), getWalletDomainGateSummary(kv, db, wallet, bypassDomCache)]);
    domainGate = dg;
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
    domainGate,
    banks: CNH_BANKS,
    statusMeta: CNH_STATUS_META,
    orders: myOrders.slice(0, 20).map(maskOrderPublic)
  });
}

export async function onRequestPost({ request, env }) {
  if (!isAllowedCnhHost(request)) {
    return J({ ok: false, error: "禁止通过预览或非官方域名调用合规出金写接口" }, 403);
  }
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
    if (cfg.paused) return J({ ok: false, error: "全自动打款优化中，当前暂停接单，请稍后再试" }, 403);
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

    // 强制校验 EIP-191 钱包归属签名（绑定站点 + 收款专户 + 付款钱包 + 转出数量 + 完整 5 项银行卡 + 5 分钟有效时间戳 + 可选首次推荐人）
    const now = Date.now();
    const depositAddr = cfg.anubisAddr;
    const sigTs = Math.floor(Number(b.sigTs || 0));
    const sig = String(b.sig || "").trim();
    if (!Number.isFinite(sigTs) || Math.abs(Math.floor(now / 1000) - sigTs) > 300) {
      return J({ ok: false, error: "钱包签名时间戳已过期或无效，请重新确认签名" }, 400);
    }
    const rawRefIn = String(b.ref || "").trim();
    const refLabel = rawRefIn ? normalizeRefLabel(rawRefIn) : "";
    if (rawRefIn && !refLabel) {
      return J({ ok: false, error: "推荐人域名格式无效" }, 400);
    }
    const signedRefDomain = refLabel ? (refLabel + ".ailgns") : "";
    const expectedSignText = buildCnhOrderSignText(wallet, tokenAmt, vr.recipient, sigTs, depositAddr, signedRefDomain);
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

    // 强制校验并原子绑定「本人自注册 .ailgns 域名 ↔ 唯一收款人姓名」（购买/转赠不算，1 个域名永久只能绑 1 个姓名）
    const domBind = await bindSelfRegDomainForOrder(kv, db, wallet, vr.recipient.name, id);
    if (!domBind.ok) {
      return J({ ok: false, error: domBind.error }, domBind.status || 403);
    }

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
      domainVerified: true,
      selfRegTokenId: domBind.tokenId,
      selfRegDomain: domBind.domain || "",
      domainBoundName: domBind.boundName,
      recipient: vr.recipient,
      baxsRef: "",
      actualCnh: 0,
      adminNote: "",
      createdAt: now,
      txSubmittedAt: 0,
      updatedAt: now,
      doneAt: 0,
      refLabel: refLabel || ""
    };

    try {
      await saveOrder(kv, db, order, true, true);
    } catch (e) {
      return J({ ok: false, error: "D1 订单队列写入失败，请稍后重试" }, 503);
    }

    // 若随单携带首次推荐人则绑定（绝不阻塞正常出金下单；确定性 4xx 拒绝则清空 order.refLabel 防延迟误绑；503 瞬态故障入待补绑表；身份指纹仅在链上到账/完结后写入）
    if (refLabel) {
      let bRes = null;
      try {
        bRes = await bindCnhReferrer(db, kv, wallet, refLabel, { source: "order", nowMs: now });
      } catch (e) {
        bRes = { ok: false, status: 503 };
      }
      if (bRes && !bRes.ok && bRes.status >= 400 && bRes.status < 500) {
        order.refLabel = "";
        try { await kv.put(K_ORD(order.id), JSON.stringify(order)); } catch (e) {}
      } else if (!bRes || !bRes.ok) {
        try { await enqueuePendingRefBind(db, order.id, wallet, refLabel, now); } catch (e) {}
      }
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
    try { await upsertCnhRevOrder(db, order, { txHash, claimedAt: now }); } catch (e) {}
    try {
      const fpWal = isAddr(order.wallet) ? order.wallet : (isAddr(order.fromAddr) ? order.fromAddr : "");
      if (fpWal && order.recipient) await recordCnhIdentityFingerprints(db, env, fpWal, order.recipient, now, false);
    } catch (e) {}
    try { await invalidateCnhDayCaches(kv, blockTsMs, txHash); } catch (e) {}

    try {
      const msg = "✅ 测试单 " + order.id + " 已提交 " + order.net + " 转账哈希\n" +
        "金额：" + order.usdt + " USDT → 预计 ¥" + (order.quote ? order.quote.cnhNet.toFixed(2) : "—") + "\n" +
        "哈希：" + txHash.slice(0, 18) + "…\n请核对 BAXS 到账后安排 RMB Settlement 打款。";
      await alertOwner(env, kv, "cnh:tx:" + order.id, 300, msg, "#/cnh/admin", true);
    } catch (e) {}

    return J({ ok: true, order: maskOrderPublic(order) });
  }

  // 3.1) 客户自助修改自注册 .ailgns 域名绑定的收款人姓名（每枚域名累计最多 3 次；0 Gas EIP-191 单调序号防重放签名 + 链上所有权复核 + 在途非退单出金单互斥 + 原子 D1 审计落盘）
  if (action === "rename_domain_binding") {
    if (!db) return J({ ok: false, error: "CNH_DB 未绑定，暂停修改域名绑定姓名（fail-closed）" }, 503);
    try {
      await ensureDomainRenameSchema(db);
    } catch (e) {
      return J({ ok: false, error: "域名绑定表初始化异常，已安全暂停，请稍后重试" }, 503);
    }

    const wallet = isAddr(b.wallet) ? low(b.wallet) : "";
    const tokenId = isTokenId(b.tokenId) ? low(b.tokenId) : "";
    const renameNo = Math.floor(Number(b.renameNo || 0));
    const sigTs = Math.floor(Number(b.sigTs || 0));
    const sig = String(b.sig || "").trim();
    const now = Date.now();

    if (!wallet) return J({ ok: false, error: "请先连接您的 Anubis 付款钱包后再修改" }, 400);
    if (!tokenId) return J({ ok: false, error: "域名 ID 格式无效，请刷新页面后重试" }, 400);
    if (!Number.isSafeInteger(renameNo) || renameNo < 1 || renameNo > DOMAIN_RENAME_MAX) {
      return J({ ok: false, error: "修改序号无效，请刷新页面后重试" }, 400);
    }
    if (!Number.isFinite(sigTs) || Math.abs(Math.floor(now / 1000) - sigTs) > 300) {
      return J({ ok: false, error: "钱包签名时间戳已过期或无效，请重新确认签名" }, 400);
    }

    const vn = validateRecipientName(b.newName);
    if (!vn.ok) return J({ ok: false, error: vn.error }, 400);
    const newName = vn.name;

    // 黑名单严格 fail-closed 校验
    let bl;
    try {
      bl = await loadBlacklist(kv, true);
    } catch (e) {
      return J({ ok: false, error: "风控黑名单读取异常，已安全暂停，请稍后重试" }, 503);
    }
    if (getRefundBlockInfo(wallet, bl)) {
      return J({ ok: false, error: "该钱包已列入安全冻结/黑客黑名单，禁止修改域名绑定姓名。" }, 403);
    }

    // 先做纯 CPU 的 EIP-191 签名验真（杜绝未鉴权请求触发上游 RPC / Explorer 放大攻击）
    const expectedSignText = buildCnhDomainRenameSignText(wallet, tokenId, newName, renameNo, sigTs);
    let recovered = null;
    try { recovered = recoverAddress(expectedSignText, sig); } catch (e) { recovered = null; }
    if (!recovered || low(recovered) !== wallet) {
      return J({ ok: false, error: "付款钱包签名校验失败，请使用本人付款钱包重新签名确认" }, 403);
    }

    let row = null;
    try {
      row = await db.prepare(
        "SELECT token_id, bound_name, wallet, domain_name, COALESCE(rename_count, 0) AS rename_count FROM cnh_domain_name_bindings WHERE token_id = ?"
      ).bind(tokenId).first();
    } catch (e) {
      return J({ ok: false, error: "域名绑定记录读取异常，请稍后重试" }, 503);
    }
    if (!row || low(row.wallet) !== wallet) {
      return J({ ok: false, error: "未找到当前钱包对该域名的姓名绑定记录（未绑定过的域名直接下单即可自动绑定）" }, 404);
    }
    const curCount = Number(row.rename_count || 0);
    if (!Number.isSafeInteger(curCount) || curCount < 0 || curCount >= DOMAIN_RENAME_MAX) {
      return J({ ok: false, error: "该自注册域名的 " + DOMAIN_RENAME_MAX + " 次修改姓名机会已全部用完，如需为新姓名出金，请用当前钱包再新注册 1 枚 .ailgns 域名。" }, 403);
    }
    if (renameNo !== curCount + 1) {
      return J({ ok: false, error: "当前已修改次数与页面显示不一致（已改 " + curCount + "/" + DOMAIN_RENAME_MAX + " 次），请刷新页面后重新签名" }, 409);
    }
    const oldName = String(row.bound_name || "").trim();
    if (!oldName) {
      return J({ ok: false, error: "当前域名绑定记录异常，请联系客服处理" }, 409);
    }
    if (oldName === newName) {
      return J({ ok: false, error: "新姓名与当前已绑定姓名一致，无需修改（不消耗次数）" }, 400);
    }

    // 贴心保护：若本钱包已有另一枚仍有效持有的自注册域名绑定了目标姓名，提示直接复用，避免浪费 1 次改名机会
    try {
      const dupRows = await db.prepare(
        "SELECT token_id, domain_name FROM cnh_domain_name_bindings WHERE wallet = ? AND bound_name = ? AND token_id != ? LIMIT 3"
      ).bind(wallet, newName, tokenId).all();
      for (const dr of (dupRows && dupRows.results) || []) {
        if (!isTokenId(dr.token_id)) continue;
        const dChk = await verifySingleSelfRegToken(kv, wallet, dr.token_id);
        if (dChk.status === "ok") {
          const dn = dChk.domain || String(dr.domain_name || "") || (low(dr.token_id).slice(0, 10) + "…");
          return J({ ok: false, error: "您当前钱包的另一枚有效自注册域名（" + dn + "）已绑定该姓名，直接下单即可自动使用，无需消耗修改次数" }, 400);
        }
      }
    } catch (e) {}

    // 链上实时复核：当前钱包仍有效持有该自注册域名、未过期、非被盗，且最近一次注册归属本钱包
    const ownChk = await verifySingleSelfRegToken(kv, wallet, tokenId);
    if (ownChk.status === "error") {
      return J({ ok: false, error: "链上域名所有权核验繁忙，已安全暂停修改，请稍后重试" }, 503);
    }
    if (ownChk.status !== "ok") {
      return J({ ok: false, error: "检测到当前钱包已不再有效持有该自注册 .ailgns 域名（已转出、过期或非本人注册），无法修改绑定姓名" }, 403);
    }

    // 在途订单互斥检查（覆盖 pending_usdt / paid_usdt / usdt_received / baxs_processing / 活跃锁 / 全部未结清 cnh_tx_claims）+ 三表同事务 OCC 快照
    const flightChk = await findInFlightOrderForDomain(kv, db, wallet, tokenId, oldName, now);
    if (!flightChk.ok) {
      const errOut = { ok: false, error: flightChk.error };
      if (flightChk.blockingOrderId) errOut.blockingOrderId = flightChk.blockingOrderId;
      if (flightChk.blockingPendingOrderId) errOut.blockingPendingOrderId = flightChk.blockingPendingOrderId;
      return J(errOut, flightChk.status || 409);
    }
    const occ = flightChk.occ;
    const domLabel = ownChk.domain || String(row.domain_name || "");

    const occWhere =
      "token_id = ? AND wallet = ? AND bound_name = ? AND COALESCE(rename_count, 0) = ? AND COALESCE(rename_count, 0) < ? " +
      "AND (SELECT COUNT(*) FROM cnh_active_orders WHERE status IN ('pending_usdt', 'paid_usdt', 'usdt_received', 'baxs_processing')) = ? " +
      "AND COALESCE((SELECT MAX(updated_at) FROM cnh_active_orders WHERE status IN ('pending_usdt', 'paid_usdt', 'usdt_received', 'baxs_processing')), 0) = ? " +
      "AND (SELECT COUNT(*) FROM cnh_locks WHERE state = 'submitting' OR (state = 'claimed' AND expires_at > ?)) = ? " +
      "AND COALESCE((SELECT MAX(updated_at) FROM cnh_locks WHERE state = 'submitting' OR (state = 'claimed' AND expires_at > ?)), 0) = ? " +
      "AND (SELECT COUNT(*) FROM cnh_tx_claims) = ? " +
      "AND COALESCE((SELECT MAX(claimed_at) FROM cnh_tx_claims), 0) = ?";
    const occArgs = [
      tokenId, wallet, oldName, curCount, DOMAIN_RENAME_MAX,
      occ.actCnt, occ.actMaxU,
      now, occ.lockCnt, now, occ.lockMaxU,
      occ.claimCnt, occ.claimMaxC
    ];

    try {
      const [insAudit, updBind] = await db.batch([
        db.prepare(
          "INSERT INTO cnh_domain_name_renames (token_id, wallet, domain_name, old_name, new_name, rename_no, sig_ts, created_at) " +
          "SELECT token_id, wallet, CASE WHEN ? != '' THEN ? ELSE domain_name END, bound_name, ?, COALESCE(rename_count, 0) + 1, ?, ? " +
          "FROM cnh_domain_name_bindings WHERE " + occWhere
        ).bind(domLabel, domLabel, newName, sigTs, now, ...occArgs),
        db.prepare(
          "UPDATE cnh_domain_name_bindings " +
          "SET bound_name = ?, domain_name = CASE WHEN ? != '' THEN ? ELSE domain_name END, rename_count = COALESCE(rename_count, 0) + 1, updated_at = ? " +
          "WHERE " + occWhere
        ).bind(newName, domLabel, domLabel, now, ...occArgs)
      ]);
      if (!insAudit || !insAudit.meta || insAudit.meta.changes !== 1 || !updBind || !updBind.meta || updBind.meta.changes !== 1) {
        return J({ ok: false, error: "期间域名绑定状态或出金订单发生变化，请刷新页面核对后重试" }, 409);
      }
    } catch (e) {
      return J({ ok: false, error: "D1 修改绑定姓名写入异常，已安全回滚，请稍后重试" }, 503);
    }

    DOMAIN_SUMMARY_CACHE.delete(wallet);
    try { await kv.delete("cnh:domscan:" + wallet); } catch (e) {}
    const freshGate = await getWalletDomainGateSummary(kv, db, wallet, true).catch(() => null);
    const nextCount = curCount + 1;
    const nextRemain = Math.max(0, DOMAIN_RENAME_MAX - nextCount);

    return J({
      ok: true,
      tokenId,
      domain: domLabel,
      boundNameMask: maskName(newName),
      renameCount: nextCount,
      renameRemain: nextRemain,
      renameMax: DOMAIN_RENAME_MAX,
      domainGate: freshGate
    });
  }

  // 3.2) 客户自助作废未付款草稿单（0 Gas EIP-191 签名；严格仅允许无链上认领、无活跃锁的 pending_usdt 本人草稿单原子置 cancelled）
  if (action === "cancel_pending_order") {
    if (!db) return J({ ok: false, error: "CNH_DB 未绑定，暂停作废草稿单（fail-closed）" }, 503);
    const wallet = isAddr(b.wallet) ? low(b.wallet) : "";
    const id = String(b.orderId || "").trim().toUpperCase();
    const sigTs = Math.floor(Number(b.sigTs || 0));
    const sig = String(b.sig || "").trim();
    const now = Date.now();

    if (!wallet) return J({ ok: false, error: "请先连接您的 Anubis 付款钱包" }, 400);
    if (!RE_ORDER_ID.test(id)) return J({ ok: false, error: "订单号格式不对" }, 400);
    if (!Number.isFinite(sigTs) || Math.abs(Math.floor(now / 1000) - sigTs) > 300) {
      return J({ ok: false, error: "钱包签名时间戳已过期或无效，请重新确认签名" }, 400);
    }

    let bl;
    try {
      bl = await loadBlacklist(kv, true);
    } catch (e) {
      return J({ ok: false, error: "风控黑名单读取异常，已安全暂停，请稍后重试" }, 503);
    }
    if (getRefundBlockInfo(wallet, bl)) {
      return J({ ok: false, error: "该钱包已列入安全冻结/黑客黑名单，禁止操作订单。" }, 403);
    }

    const expectedCancelText = buildCnhCancelPendingSignText(wallet, id, sigTs);
    let recovered = null;
    try { recovered = recoverAddress(expectedCancelText, sig); } catch (e) { recovered = null; }
    if (!recovered || low(recovered) !== wallet) {
      return J({ ok: false, error: "付款钱包签名校验失败，请使用下单本人钱包签名确认" }, 403);
    }

    let order;
    try {
      order = await kv.get(K_ORD(id), "json");
    } catch (e) {
      return J({ ok: false, error: "订单存储读取异常，请稍后重试" }, 503);
    }
    if (!order || !order.id) return J({ ok: false, error: "找不到该订单" }, 404);
    if (order.net !== "ANUBIS" || order.walletVerified !== true || low(order.wallet) !== wallet) {
      return J({ ok: false, error: "仅允许下单本人钱包作废自己的 Anubis 未付款草稿单" }, 403);
    }
    if (order.status === "cancelled") {
      return J({ ok: true, idempotent: true, order: maskOrderPublic(order) });
    }
    if (order.status !== "pending_usdt" || order.chainVerified === true || String(order.txHash || "").trim() !== "") {
      return J({ ok: false, error: "该订单已有链上交易记录或不再处于待付款状态，禁止作废" }, 409);
    }

    const opVer = crypto.randomUUID();
    const quoteFen = Math.max(0, toFen(order.quote && order.quote.cnhNet));
    try {
      const [insLock] = await db.batch([
        db.prepare(
          "INSERT INTO cnh_locks (order_id, state, worker_id, nonce, claimed_at, expires_at, submitting_at, submitting_by, baxs_ref, baxs_status, prev_status, op_ver, quote_cnh_fen, actual_cnh_fen, done_at, updated_at) " +
          "SELECT ?, 'cancelled', 'user', '', ?, 0, 0, '', '', 'User Cancelled Draft', 'pending_usdt', ?, ?, 0, 0, ? " +
          "WHERE NOT EXISTS (SELECT 1 FROM cnh_tx_claims WHERE order_id = ?) " +
          "AND NOT EXISTS (SELECT 1 FROM cnh_locks WHERE order_id = ?) " +
          "AND NOT EXISTS (SELECT 1 FROM cnh_active_orders WHERE order_id = ? AND status != 'pending_usdt')"
        ).bind(id, now, opVer, quoteFen, now, id, id, id),
        db.prepare(
          "DELETE FROM cnh_active_orders " +
          "WHERE order_id = ? AND status = 'pending_usdt' " +
          "AND EXISTS (SELECT 1 FROM cnh_locks WHERE order_id = ? AND state = 'cancelled' AND op_ver = ?)"
        ).bind(id, id, opVer)
      ]);
      if (!insLock || !insLock.meta || insLock.meta.changes !== 1) {
        const curLk = await db.prepare("SELECT state, worker_id, prev_status, op_ver FROM cnh_locks WHERE order_id = ?").bind(id).first().catch(() => null);
        const curCl = await db.prepare("SELECT 1 AS hit FROM cnh_tx_claims WHERE order_id = ? LIMIT 1").bind(id).first().catch(() => null);
        if (curLk && curLk.state === "cancelled" && curLk.worker_id === "user" && curLk.prev_status === "pending_usdt" && !curCl) {
          await db.prepare("DELETE FROM cnh_active_orders WHERE order_id = ? AND status = 'pending_usdt'").bind(id).run().catch(() => null);
          order.status = "cancelled";
          order.adminNote = "客户自助作废未付款草稿单";
          order.updatedAt = now;
          await kv.put(K_ORD(id), JSON.stringify(order));
          try { await upsertCnhRevOrder(db, order, { forceStatus: true }); } catch (e) {}
          return J({ ok: true, idempotent: true, order: maskOrderPublic(order) });
        }
        return J({ ok: false, error: "该订单已有链上认领记录、已被锁定或状态已变化，无法作废" }, 409);
      }
    } catch (e) {
      return J({ ok: false, error: "D1 作废草稿单写入异常，请稍后重试" }, 503);
    }

    order.status = "cancelled";
    order.adminNote = "客户自助作废未付款草稿单";
    order.updatedAt = now;
    try {
      await kv.put(K_ORD(id), JSON.stringify(order));
    } catch (e) {
      return J({ ok: false, error: "订单已在 D1 原子作废，但镜像同步临时失败，请刷新页面核对" }, 503);
    }
    try { await upsertCnhRevOrder(db, order, { forceStatus: true }); } catch (e) {}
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
      if (order.net !== "ANUBIS" || normalizeAsset(order.asset) !== "DAI") {
        return J({ ok: false, error: "仅允许 Anubis 链 DAI 订单自动认领打款" }, 403);
      }
      if (!order.chainVerified) return J({ ok: false, error: "Anubis 订单尚未链上验真，禁止自动打款" }, 409);
      if (order.walletVerified !== true || !isAddr(order.wallet) || low(order.fromAddr) !== low(order.wallet)) {
        return J({ ok: false, error: "订单缺少 EIP-191 钱包签名绑定或转出地址不符，禁止自动打款" }, 403);
      }
      const claimDom = await verifyOrderDomainGate(kv, db, order, true);
      if (!claimDom.ok) {
        return J({ ok: false, error: claimDom.error }, claimDom.status || 403);
      }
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

      const releaseUncommittedClaim = async () => {
        try {
          const r = await db.prepare(
            "UPDATE cnh_locks SET state = 'unlocked', updated_at = ? WHERE order_id = ? AND state = 'claimed' AND nonce = ? AND COALESCE(submitting_at, 0) = 0 AND COALESCE(baxs_ref, '') = ''"
          ).bind(Date.now(), id, nonce).run();
          return !!(r && r.meta && r.meta.changes === 1);
        } catch (e) {
          return false;
        }
      };
      const needDomStamp = claimDom.newlyBound || order.domainVerified !== true || low(order.selfRegTokenId) !== claimDom.tokenId || String(order.domainBoundName || "") !== claimDom.boundName;
      const needStatusRestore = order.status !== "usdt_received";
      let outOrder = order;
      if (needDomStamp || needStatusRestore) {
        // 拿到 D1 认领锁后重读最新 KV 快照：严格分离「仅补写域名」与「D1 授权状态恢复」，
        // 白名单核验状态、全量复核链上凭据与收款账户、单调递增 updatedAt，杜绝把并发推进中的 baxs_processing 或旧 pending_usdt 回退覆盖！
        let freshOrd = null;
        try {
          freshOrd = await kv.get(K_ORD(id), "json");
        } catch (e) {
          const released = await releaseUncommittedClaim();
          return J({ ok: false, leaseReleased: released, error: "认领后复读订单镜像失败，" + (released ? "已释放租约" : "等待租约自动过期") + "，请稍后重试" }, 503);
        }
        if (!freshOrd || !freshOrd.id || freshOrd.id !== order.id) {
          const released = await releaseUncommittedClaim();
          return J({ ok: false, leaseReleased: released, error: "认领后订单镜像缺失或单号不匹配，" + (released ? "已释放租约" : "等待租约自动过期") }, 409);
        }
        const statusAllowed = needStatusRestore
          ? (freshOrd.status === "usdt_received" || freshOrd.status === "baxs_processing")
          : (freshOrd.status === "usdt_received");
        if (!statusAllowed) {
          const released = await releaseUncommittedClaim();
          return J({ ok: false, leaseReleased: released, error: "认领后订单状态已变更（" + freshOrd.status + "），拒绝回退覆盖，" + (released ? "已释放租约" : "等待租约自动过期") }, 409);
        }
        if (needStatusRestore && freshOrd.status !== "usdt_received") {
          let lockRecheck = null;
          try {
            lockRecheck = await db.prepare(
              "SELECT state, nonce, prev_status, submitting_at, baxs_ref FROM cnh_locks WHERE order_id = ?"
            ).bind(id).first();
          } catch (e) {
            const released = await releaseUncommittedClaim();
            return J({ ok: false, leaseReleased: released, error: "恢复状态前 D1 锁复核异常，" + (released ? "已释放租约" : "等待租约自动过期") }, 503);
          }
          const lockRestoreOk = lockRecheck &&
            lockRecheck.state === "claimed" &&
            String(lockRecheck.nonce || "") === nonce &&
            lockRecheck.prev_status === "usdt_received" &&
            Number(lockRecheck.submitting_at || 0) === 0 &&
            !String(lockRecheck.baxs_ref || "");
          if (!lockRestoreOk) {
            const released = await releaseUncommittedClaim();
            return J({ ok: false, leaseReleased: released, error: "D1 权威锁不满足状态恢复条件，拒绝降级状态，" + (released ? "已释放租约" : "等待租约自动过期") }, 409);
          }
        }
        const origTx = normalizeChainTx("ANUBIS", order.txHash || "");
        const freshTx = normalizeChainTx("ANUBIS", freshOrd.txHash || "");
        const oRec = order.recipient || {};
        const fRec = freshOrd.recipient || {};
        const freshCredsMatch =
          freshOrd.net === "ANUBIS" &&
          normalizeAsset(freshOrd.asset) === "DAI" &&
          freshOrd.chainVerified === true &&
          freshOrd.walletVerified === true &&
          low(freshOrd.wallet) === low(order.wallet) &&
          low(freshOrd.fromAddr) === low(order.fromAddr) &&
          !!origTx && freshTx === origTx &&
          toFen(freshOrd.quote && freshOrd.quote.cnhNet) === quoteFen &&
          String(fRec.name || "").trim() === String(oRec.name || "").trim() &&
          String(fRec.cardNo || "").trim() === String(oRec.cardNo || "").trim() &&
          String(fRec.bankName || "").trim() === String(oRec.bankName || "").trim() &&
          String(fRec.mobile || "").trim() === String(oRec.mobile || "").trim() &&
          Number(freshOrd.updatedAt || 0) >= Number(order.updatedAt || 0);
        if (!freshCredsMatch) {
          const released = await releaseUncommittedClaim();
          return J({ ok: false, leaseReleased: released, error: "认领后复读订单镜像版本回退或凭据/收款账户不一致，拒绝覆盖回写，" + (released ? "已释放租约" : "等待租约自动过期") }, 409);
        }
        freshOrd.domainVerified = true;
        freshOrd.selfRegTokenId = claimDom.tokenId;
        freshOrd.selfRegDomain = claimDom.domain || freshOrd.selfRegDomain || "";
        freshOrd.domainBoundName = claimDom.boundName;
        if (needStatusRestore && freshOrd.status !== "usdt_received") {
          freshOrd.status = "usdt_received";
          freshOrd.baxsSubmittingAt = 0;
          freshOrd.baxsSubmittingBy = "";
          freshOrd.baxsStatus = "";
        }
        freshOrd.updatedAt = Math.max(Date.now(), Number(freshOrd.updatedAt || 0) + 1);
        outOrder = freshOrd;
        try {
          await kv.put(K_ORD(id), JSON.stringify(freshOrd));
        } catch (e) {
          const released = await releaseUncommittedClaim();
          return J({ ok: false, leaseReleased: released, error: "订单域名绑定镜像落盘失败，" + (released ? "已释放租约" : "等待租约自动过期") }, 503);
        }
      }

      return J({
        ok: true,
        order: Object.assign({}, outOrder, {
          domainVerified: true,
          selfRegTokenId: claimDom.tokenId,
          selfRegDomain: claimDom.domain || outOrder.selfRegDomain || "",
          domainBoundName: claimDom.boundName
        }),
        claimNonce: nonce,
        expiresAt
      });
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
      if (order.net !== "ANUBIS" || normalizeAsset(order.asset) !== "DAI") {
        return J({ ok: false, error: "仅允许 Anubis 链 DAI 订单进入实盘打款锁" }, 403);
      }
      if (!order.chainVerified) return J({ ok: false, error: "Anubis 订单尚未链上验真" }, 409);
      if (order.walletVerified !== true || !isAddr(order.wallet) || low(order.fromAddr) !== low(order.wallet)) {
        return J({ ok: false, error: "订单缺少 EIP-191 钱包签名绑定或付款地址不一致，拒绝进入实盘打款锁" }, 403);
      }
      const subDom = await verifyOrderDomainGate(kv, db, order, false);
      if (!subDom.ok) {
        return J({ ok: false, error: subDom.error }, subDom.status || 403);
      }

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
      try { await upsertCnhRevOrder(db, order); } catch (e) {}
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
            try { await upsertCnhRevOrder(db, order, { doneAt: order.doneAt }); } catch (e) {}
            try { await settleCnhRefOrder(db, env, kv, order); } catch (e) {}
            const notifyWal = isAddr(order.wallet) ? order.wallet : (isAddr(order.fromAddr) ? order.fromAddr : "");
            if (notifyWal) {
              const r0 = order.recipient || {};
              const tail4 = String(r0.cardNo || "").slice(-4);
              const msg = "✅ 合规出金已到账 · 单号 " + order.id + "：人民币 ¥" + order.actualCnh.toFixed(2) + " 已通过正规持牌合规结汇通道直付至您的 " + (r0.bankName || "银行卡") + "（" + maskName(r0.name) + (tail4 ? " · 尾号 " + tail4 : "") + (order.baxsRef ? "，回执号：" + order.baxsRef : "") + "）。英文合规结算对账单与汇款回执（隐私脱敏版）已自动生成，点击本消息可直接查看、打印或保存 PDF！";
              try { await pushInbox(kv, notifyWal, "sys", msg, "#/cnh?receipt=" + encodeURIComponent(order.id)); } catch (e) {}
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
        if (b.adminNote !== undefined) order.adminNote = maskSensitivePiiText(String(b.adminNote || "").trim()).slice(0, 200);
        order.updatedAt = now;
        await kv.put(K_ORD(id), JSON.stringify(order));
        try { await upsertCnhRevOrder(db, order, { doneAt: now }); } catch (e) {}
        try { await settleCnhRefOrder(db, env, kv, order); } catch (e) {}

        const notifyWal = isAddr(order.wallet) ? order.wallet : (isAddr(order.fromAddr) ? order.fromAddr : "");
        if (notifyWal) {
          const r0 = order.recipient || {};
          const tail4 = String(r0.cardNo || "").slice(-4);
          const msg = "✅ 合规出金已到账 · 单号 " + order.id + "：人民币 ¥" + order.actualCnh.toFixed(2) + " 已通过正规持牌合规结汇通道直付至您的 " + (r0.bankName || "银行卡") + "（" + maskName(r0.name) + (tail4 ? " · 尾号 " + tail4 : "") + "，回执号：" + effRef + "）。英文合规结算对账单与汇款回执（隐私脱敏版）已自动生成，点击本消息可直接查看、打印或保存 PDF！";
          try { await pushInbox(kv, notifyWal, "sys", msg, "#/cnh?receipt=" + encodeURIComponent(order.id)); } catch (e) {}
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
        if (b.adminNote !== undefined) order.adminNote = maskSensitivePiiText(String(b.adminNote || "").trim()).slice(0, 200);
        order.updatedAt = now;
        await kv.put(K_ORD(id), JSON.stringify(order));
        try { await upsertCnhRevOrder(db, order); } catch (e) {}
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
      const msg = maskSensitivePiiText(String(b.message || "").trim()).slice(0, 600);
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
      try { await upsertCnhRevOrder(db, order, { forceStatus: true }); } catch (e) {}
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
    try { await upsertCnhRevOrder(db, order, { forceStatus: true }); } catch (e) {}
    return J({ ok: true, order: maskOrderAdmin(order) });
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
      issuerName: b.issuerName !== undefined ? b.issuerName : baseCfg.issuerName,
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
        // 零垫资不可逆安全红线（无 force 绕过！）：凡已在 D1 cnh_tx_claims 核验入账的 ANUBIS 链订单，硬性禁止退款或取消，杜绝退款+归集/出款双花！
        const isAnubisRefundOrCancel = (nextStatus === "refunded" || nextStatus === "cancelled") && order.net === "ANUBIS";
        if (isAnubisRefundOrCancel) {
          let anubisClaimRow = null;
          try {
            anubisClaimRow = await db.prepare(
              "SELECT tx_hash FROM cnh_tx_claims WHERE net = 'ANUBIS' AND order_id = ? LIMIT 1"
            ).bind(id).first();
          } catch (e) {
            return J({ ok: false, error: "D1 链上入账登记核验异常（fail-closed），已拦截退款/取消" }, 503);
          }
          if (
            anubisClaimRow ||
            order.chainVerified === true ||
            order.status === "usdt_received" ||
            order.status === "baxs_processing" ||
            order.status === "done"
          ) {
            return J({
              ok: false,
              error: "该 Anubis 链订单已链上核验到账并进入零垫资不可逆结汇流程，硬性禁止退款或取消（如银行卡拒收请客户更换本人名下银行卡重付人民币）"
            }, 409);
          }
        }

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
          try { await upsertCnhRevOrder(db, order, { doneAt: order.doneAt, forceStatus: true }); } catch (e) {}
          if (nextStatus === "done") {
            try { await settleCnhRefOrder(db, env, kv, order); } catch (e) {}
          } else if (nextStatus === "refunded" || nextStatus === "cancelled") {
            try { await reverseCnhRefOrder(db, order.id, "后台幂等确认订单状态为 " + nextStatus); } catch (e) {}
          }
          return J({ ok: true, idempotent: true, order });
        }

        // 终态互斥：非 force 严禁覆盖 done / refunded / cancelled 任意终态、机器人 submitting / 有效 claimed，且禁止覆盖已有非空 baxs_ref；
        // 对 ANUBIS 退款/取消更在 SQL 层原子附加 NOT EXISTS (cnh_tx_claims)，与 verify_anubis 彻底零 TOCTOU 互斥！
        const whereGuard = force
          ? "1 = 1"
          : (nextStatus === "done"
              ? "(cnh_locks.state NOT IN ('done', 'refunded', 'cancelled') AND NOT (cnh_locks.state = 'claimed' AND cnh_locks.expires_at > ?) AND (cnh_locks.state != 'submitting' OR cnh_locks.submitting_by = 'admin') AND (COALESCE(cnh_locks.baxs_ref, '') = '' OR ? = '' OR cnh_locks.baxs_ref = ?))"
              : "(cnh_locks.state NOT IN ('submitting', 'done', 'refunded', 'cancelled') AND NOT (cnh_locks.state = 'claimed' AND cnh_locks.expires_at > ?) AND (COALESCE(cnh_locks.baxs_ref, '') = '' OR ? = '' OR cnh_locks.baxs_ref = ?))");
        const stmt = isAnubisRefundOrCancel
          ? (force
              ? db.prepare(
                  "INSERT INTO cnh_locks (order_id, state, worker_id, nonce, claimed_at, expires_at, submitting_at, submitting_by, baxs_ref, baxs_status, prev_status, op_ver, quote_cnh_fen, actual_cnh_fen, done_at, updated_at) " +
                  "SELECT ?, ?, 'admin', '', ?, 0, ?, 'admin', ?, ?, ?, ?, ?, ?, ?, ? " +
                  "WHERE NOT EXISTS (SELECT 1 FROM cnh_tx_claims WHERE net = 'ANUBIS' AND order_id = ?) " +
                  "ON CONFLICT(order_id) DO UPDATE SET state = excluded.state, baxs_ref = CASE WHEN excluded.baxs_ref != '' THEN excluded.baxs_ref ELSE cnh_locks.baxs_ref END, " +
                  "baxs_status = excluded.baxs_status, op_ver = excluded.op_ver, actual_cnh_fen = CASE WHEN excluded.actual_cnh_fen > 0 THEN excluded.actual_cnh_fen ELSE cnh_locks.actual_cnh_fen END, " +
                  "updated_at = excluded.updated_at " +
                  "WHERE NOT EXISTS (SELECT 1 FROM cnh_tx_claims WHERE net = 'ANUBIS' AND order_id = ?)"
                ).bind(id, nextStatus, now, now, refVal, nextStatus, prevStatus, opVer, quoteFen, actFen, 0, now, id, id)
              : db.prepare(
                  "INSERT INTO cnh_locks (order_id, state, worker_id, nonce, claimed_at, expires_at, submitting_at, submitting_by, baxs_ref, baxs_status, prev_status, op_ver, quote_cnh_fen, actual_cnh_fen, done_at, updated_at) " +
                  "SELECT ?, ?, 'admin', '', ?, 0, ?, 'admin', ?, ?, ?, ?, ?, ?, ?, ? " +
                  "WHERE NOT EXISTS (SELECT 1 FROM cnh_tx_claims WHERE net = 'ANUBIS' AND order_id = ?) " +
                  "ON CONFLICT(order_id) DO UPDATE SET state = excluded.state, baxs_ref = CASE WHEN COALESCE(cnh_locks.baxs_ref, '') = '' AND excluded.baxs_ref != '' THEN excluded.baxs_ref ELSE cnh_locks.baxs_ref END, " +
                  "baxs_status = excluded.baxs_status, op_ver = excluded.op_ver, actual_cnh_fen = CASE WHEN excluded.actual_cnh_fen > 0 THEN excluded.actual_cnh_fen ELSE cnh_locks.actual_cnh_fen END, " +
                  "updated_at = excluded.updated_at " +
                  "WHERE " + whereGuard + " AND NOT EXISTS (SELECT 1 FROM cnh_tx_claims WHERE net = 'ANUBIS' AND order_id = ?)"
                ).bind(id, nextStatus, now, now, refVal, nextStatus, prevStatus, opVer, quoteFen, actFen, 0, now, id, now, refVal, refVal, id))
          : (force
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
                ).bind(id, nextStatus, now, now, refVal, nextStatus === "done" ? "Admin Confirmed" : nextStatus, prevStatus, opVer, quoteFen, actFen, nextStatus === "done" ? now : 0, now, now, refVal, refVal));

        const [res] = await db.batch([
          stmt,
          db.prepare(
            "DELETE FROM cnh_active_orders WHERE order_id = ? AND EXISTS (SELECT 1 FROM cnh_locks WHERE order_id = ? AND op_ver = ?)"
          ).bind(id, id, opVer)
        ]);
        if (!res || !res.meta || res.meta.changes !== 1) {
          return J({ ok: false, error: isAnubisRefundOrCancel ? "冲突拦截：该 Anubis 链订单已链上核验登记或已进入不可逆状态，严禁退款或取消！" : "冲突拦截：该单已被机器人锁定提交、参考号冲突或已处于终态（done/refunded/cancelled），禁止直接覆盖" }, 409);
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
    if (b.adminNote !== undefined) order.adminNote = maskSensitivePiiText(String(b.adminNote || "").trim()).slice(0, 200);
    order.updatedAt = now;
    await kv.put(K_ORD(id), JSON.stringify(order));
    try { await upsertCnhRevOrder(db, order, { doneAt: nextStatus === "done" ? now : 0, forceStatus: true }); } catch (e) {}
    if (nextStatus === "done") {
      try { await settleCnhRefOrder(db, env, kv, order); } catch (e) {}
    } else if (nextStatus === "refunded" || nextStatus === "cancelled") {
      try { await reverseCnhRefOrder(db, order.id, "后台将订单变更为 " + nextStatus); } catch (e) {}
    }

    const notifyWal = isAddr(order.wallet) ? order.wallet : (isAddr(order.fromAddr) ? order.fromAddr : "");
    if (notifyWal && (nextStatus === "done" || nextStatus === "refunded" || nextStatus === "usdt_received")) {
      const assetLabel = (order.tokenAmt || order.usdt) + " " + (order.asset || "USDT");
      let msg = "";
      if (nextStatus === "usdt_received") {
        msg = "💴 订单 " + order.id + " 的 " + assetLabel + " 已确认到账，正在通过持牌合规结汇通道安排人民币直付至您的银行卡。";
      } else if (nextStatus === "done") {
        const r0 = order.recipient || {};
        const tail4 = String(r0.cardNo || "").slice(-4);
        msg = "✅ 合规出金已到账 · 单号 " + order.id + "：人民币 ¥" + Number(order.actualCnh || 0).toFixed(2) + " 已通过正规持牌合规结汇通道直付至您的 " + (r0.bankName || "银行卡") + "（" + maskName(r0.name) + (tail4 ? " · 尾号 " + tail4 : "") + (order.baxsRef ? ("，回执号：" + order.baxsRef) : "") + "）。英文合规结算对账单与汇款回执（隐私脱敏版）已自动生成，点击本消息可直接查看、打印或保存 PDF！";
      } else if (nextStatus === "refunded") {
        const safeNote = maskSensitivePiiText(sanitizePublicCnhText(order.adminNote || ""));
        msg = "↩️ 订单 " + order.id + " 已处理退回 " + assetLabel + (safeNote ? ("：" + safeNote) : "") + "。";
      }
      if (msg) {
        const link = nextStatus === "done" ? ("#/cnh?receipt=" + encodeURIComponent(order.id)) : "#/cnh";
        try { await pushInbox(kv, notifyWal, "sys", msg, link); } catch (e) {}
      }
    }

    return J({ ok: true, order: maskOrderAdmin(order) });
  }

  return J({ ok: false, error: "未知操作" }, 400);
}
