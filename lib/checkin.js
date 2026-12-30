// 📅 每日签到送农场金币引擎（D1 SQLite ACID 原子防重领 + 农场幂等入账 + 严格自注册 .ailgns 主域名核验）
// 规则：
//   1. 钱包必须持有至少 1 枚本人亲手自注册的 .ailgns 域名，且已设为当前钱包主名字（买来或别人转赠的一律不算）；
//   2. 按北京时间 00:00 每日重置，0 Gas EIP-191 签名免费签到，7 天连签阶梯（2万/5万/10万/15万/20万/30万/100万，共 182 万金币循环）；
//   3. 金币实时直接发放到「🏡 开心农场」（#/farm）余额，仅限农场内使用，不可提现、不可转赠、不上链。
import { recoverAddress } from "./evmsig.js";
import { rpcFetch } from "./rpcfetch.js";
import { RPCS } from "./teamlib.js";
import { banned } from "./ban.js";
import { isStolen } from "./stolen.js";
import { load as loadFarm, creditCheckinCoins, level as farmLevel } from "./farm.js";

export const CHECKIN_REWARDS = [20000, 50000, 100000, 150000, 200000, 300000, 1000000];
export const CHECKIN_WEEK_TOTAL = 1820000;
export const NAMES_AILGNS = "0xbc408e9d7350967e7247c917a086cb4ece0ed988";

const NAMES_DEPLOY_BLK = 18161697;
const T_REG = "0xa15b66031269f1c32be8db1e4353108dc76c84574a7c6697527e431ad921462a";
const NMLOGS_REG_KV_KEY = "nmlogs:" + NAMES_AILGNS + ":" + T_REG.slice(2, 10);
const KV_FALLBACK_MAX_LAG = 4500;
const KV_REORG_OVERLAP = 16;
const LEASE_MS = 25000;
const PREVIEW_CACHE_TTL = 60;

const SEL_NAME_OF = "0xf5c57382";
const SEL_ID_OF = "0x5fd846f2";
const SEL_OWNER_OF = "0x6352211e";
const SEL_EXPIRES = "0xcb52c823";

const RE_ADDR = /^0x[0-9a-f]{40}$/;
const RE_TOKEN_ID = /^0x[0-9a-f]{64}$/;
const RE_ABI_WORD = /^0x[0-9a-fA-F]{64}$/;

const low = (s) => String(s || "").trim().toLowerCase();
const isAddr = (s) => RE_ADDR.test(low(s));
const isTokenId = (s) => RE_TOKEN_ID.test(low(s));
const padCall = (a) => low(a).replace(/^0x/, "").padStart(64, "0");
const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));

export function todayBJ(nowMs = Date.now()) {
  return new Date(nowMs + 8 * 3600e3).toISOString().slice(0, 10);
}

export function prevDayBJ(dayStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dayStr || ""));
  if (!m) return "";
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) - 86400e3);
  return dt.toISOString().slice(0, 10);
}

export function nextResetMs(nowMs = Date.now()) {
  const bjMs = nowMs + 8 * 3600e3;
  const nextMidnightBj = (Math.floor(bjMs / 86400e3) + 1) * 86400e3;
  return Math.max(1000, nextMidnightBj - bjMs);
}

export function rewardForStreak(streak) {
  const s = Math.max(1, Math.floor(Number(streak) || 1));
  const cycleDay = ((s - 1) % CHECKIN_REWARDS.length) + 1;
  return { streak: s, cycleDay, reward: CHECKIN_REWARDS[cycleDay - 1] };
}

// 签一次管 30 天，和收件箱登录一样（站长 2026-12-27：天天要签名，欧易就天天弹「此交易存在风险」）。
// 这个签名只能替签名的人自己签到领农场金币：别人拿到了也转不走任何东西，金币也只进签名人自己的账户
export const CHECKIN_SIGN_DAYS = 30;
const signHead = (wallet, day) => "AiLGNS 每日签到领金币\n钱包：" + low(wallet) + "\n日期：" + String(day || "").trim() + "（北京时间）\n";
export function buildCheckinSignText(wallet, day) {
  return signHead(wallet, day) + "签一次管 30 天，仅用于本人每日签到领取农场金币，不转账、不授权、0 Gas。";
}
/// sd = 签名那天（北京时间）。30 天内的新文字都认；换版时还开着旧页面的人签的是旧文字，只认当天
export function checkinSigOk(wallet, day, sd, sig) {
  if (!sig || !/^\d{4}-\d{2}-\d{2}$/.test(sd)) return false;
  const age = Math.round((Date.parse(day + "T00:00:00Z") - Date.parse(sd + "T00:00:00Z")) / 86400e3);
  if (!(age >= 0 && age < CHECKIN_SIGN_DAYS)) return false;
  return recoverAddress(buildCheckinSignText(wallet, sd), sig) === low(wallet) ||
    (age === 0 && recoverAddress(signHead(wallet, sd) + "仅用于确认本人每日签到领取农场金币，不转账、不授权、0 Gas。", sig) === low(wallet));
}

function hexToNum(v) {
  if (typeof v === "number" && Number.isSafeInteger(v) && v >= 0) return v;
  const s = String(v || "").trim();
  if (!s) return -1;
  if (/^0x[0-9a-fA-F]+$/.test(s)) {
    const n = parseInt(s, 16);
    return Number.isSafeInteger(n) && n >= 0 ? n : -1;
  }
  if (/^\d+$/.test(s)) {
    const n = Number(s);
    return Number.isSafeInteger(n) && n >= 0 ? n : -1;
  }
  return -1;
}

function parseLogIdx(v) {
  if (v === "0x" || v === "" || v === null || v === undefined) return 0;
  return hexToNum(v);
}

function encodeAbiStr(str) {
  const bytes = new TextEncoder().encode(String(str || ""));
  let hex = "";
  for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, "0");
  const padLen = Math.ceil(hex.length / 64) * 64 || 64;
  return "0000000000000000000000000000000000000000000000000000000000000020" +
    bytes.length.toString(16).padStart(64, "0") +
    hex.padEnd(padLen, "0");
}

// 严格解析 ABI 单字符串返回值：要求偏移等于 32 且拒绝裸 0x，明确区分「合法空字符串」与「畸形/空返回（fail-closed 503）」
function decAbiStrStrict(hex) {
  if (typeof hex !== "string" || !/^0x[0-9a-fA-F]+$/.test(hex)) return { ok: false, value: "" };
  const w = hex.slice(2);
  if (w.length < 128 || w.length % 64 !== 0) return { ok: false, value: "" };
  const offWord = BigInt("0x" + w.slice(0, 64));
  if (offWord !== 32n) return { ok: false, value: "" };
  const off = 64;
  const lenBig = BigInt("0x" + w.slice(off, off + 64));
  if (lenBig === 0n) return { ok: true, value: "" };
  if (lenBig > 180n) return { ok: false, value: "" };
  const len = Number(lenBig);
  if (off + 64 + len * 2 > w.length) return { ok: false, value: "" };
  try {
    const body = w.slice(off + 64, off + 64 + len * 2);
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = parseInt(body.slice(i * 2, i * 2 + 2), 16);
    return { ok: true, value: new TextDecoder("utf-8", { fatal: true }).decode(bytes).trim() };
  } catch (e) {
    return { ok: false, value: "" };
  }
}

function isRevertError(errObj) {
  const msg = String((errObj && errObj.message) || errObj || "");
  return /revert|invalid opcode|execution reverted/i.test(msg);
}

// 官方节点优先的 JSON-RPC 批量 eth_call（严格唯一整数 ID 校验 + 6.5s 单次超时，本站自建节点严格排最后仅作备用兜底）
async function rpcBatchCallSafe(calls) {
  if (!Array.isArray(calls) || !calls.length) return { ok: true, results: [] };
  const payload = JSON.stringify(calls.map((c, i) => ({
    jsonrpc: "2.0",
    id: i,
    method: "eth_call",
    params: [{ to: c.to, data: c.data }, "latest"]
  })));
  let lastErr = "rpc batch failed";
  for (let k = 0; k < RPCS.length * 2; k++) {
    try {
      const r = await rpcFetch(RPCS[k % RPCS.length], {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: payload,
        signal: AbortSignal.timeout(6500)
      });
      const arr = await r.json();
      if (!Array.isArray(arr) || arr.length !== calls.length) {
        lastErr = "invalid batch length";
        continue;
      }
      const out = new Array(calls.length).fill(null);
      const seenIds = new Set();
      let okAll = true;
      for (const item of arr) {
        if (!item || !Number.isInteger(item.id) || item.id < 0 || item.id >= calls.length || seenIds.has(item.id)) {
          okAll = false;
          break;
        }
        seenIds.add(item.id);
        if (item.error) {
          out[item.id] = isRevertError(item.error)
            ? { status: "revert", message: String(item.error.message || "revert") }
            : { status: "error", message: String(item.error.message || "rpc error") };
        } else if (typeof item.result === "string" && item.result.startsWith("0x")) {
          out[item.id] = { status: "ok", result: item.result };
        } else {
          out[item.id] = { status: "error", message: "empty rpc result" };
        }
      }
      if (!okAll || seenIds.size !== calls.length) {
        lastErr = "incomplete or duplicate batch ids";
        continue;
      }
      let hasErr = false;
      for (let i = 0; i < calls.length; i++) {
        if (!out[i] || out[i].status === "error") { hasErr = true; break; }
      }
      if (hasErr) {
        lastErr = "partial rpc error";
        continue;
      }
      return { ok: true, results: out };
    } catch (e) {
      lastErr = String((e && e.message) || e);
    }
  }
  return { ok: false, error: lastErr, results: [] };
}

async function fetchExplorerRegLogsByToken(tokenId) {
  const qs = new URLSearchParams({
    module: "logs",
    action: "getLogs",
    fromBlock: "0",
    toBlock: "latest",
    address: NAMES_AILGNS,
    topic0: T_REG,
    topic1: low(tokenId),
    topic0_1_opr: "and"
  });
  const url = "https://browser.anubispace.org/api?" + qs.toString();
  let lastErr = new Error("explorer unavailable");
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await fetch(url, {
        headers: { accept: "application/json", "user-agent": "AiLGNS-Checkin/1.0" },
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

// 权威注册日志查询：浏览器优先，故障时回退 TEAM_KV 全量注册快照 + 官方 Anubis RPC 尾部最新块（严格 fail-closed）
async function fetchRegLogsByTokenWithFallback(kv, tokenId) {
  const tid = low(tokenId);
  try {
    return await fetchExplorerRegLogsByToken(tid);
  } catch (expErr) {
    if (!kv) throw expErr;
    const snap = await kv.get(NMLOGS_REG_KV_KEY, "json");
    if (!snap || !Array.isArray(snap.l) || !Number.isSafeInteger(snap.to) || snap.to < NAMES_DEPLOY_BLK - 1) {
      throw expErr;
    }
    const safeSnapTo = Math.max(NAMES_DEPLOY_BLK - 1, snap.to - KV_REORG_OVERLAP);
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
          topics: [T_REG, tid]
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
          body: batchPayload,
          signal: AbortSignal.timeout(6500)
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
      if (!Number.isSafeInteger(blk) || blk < NAMES_DEPLOY_BLK || blk > safeSnapTo) continue;
      if (tp.length < 3 || low(tp[0]) !== T_REG || low(tp[1]) !== tid) continue;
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

// 严格核验：钱包当前已设 .ailgns 主名字 + 有效未过期且归本人持有 + 最近一次链上 NameRegistered 确由本钱包亲自注册（买来或转赠一律不算）
export async function verifySelfRegPrimary(kv, wallet, opts = {}) {
  const me = low(wallet);
  if (!isAddr(me)) {
    return { ok: true, eligible: false, reason: "bad_addr", primary: "", hasPrimary: false, selfRegistered: false };
  }
  const cacheKey = "chk:el:" + me;
  if (opts.usePreviewCache && kv) {
    try {
      const cached = await kv.get(cacheKey, "json");
      if (cached && cached.ok) return cached;
    } catch (e) {}
  }

  // 1) 读链上主名字 nameOf(wallet)
  const r1 = await rpcBatchCallSafe([{ to: NAMES_AILGNS, data: SEL_NAME_OF + padCall(me) }]);
  if (!r1.ok || !r1.results[0] || r1.results[0].status === "error") {
    return { ok: false, status: 503, reason: "rpc_unavailable", error: "Anubis 链上节点繁忙，请稍后重试" };
  }
  if (r1.results[0].status === "revert") {
    return { ok: true, eligible: false, reason: "no_primary", primary: "", hasPrimary: false, selfRegistered: false };
  }
  const dec1 = decAbiStrStrict(r1.results[0].result);
  if (!dec1.ok) {
    return { ok: false, status: 503, reason: "rpc_unavailable", error: "链上主名字数据格式异常，请稍后重试" };
  }
  const rawLabel = dec1.value.replace(/\.ailgns$/i, "").trim();
  const label = rawLabel.toLowerCase();
  if (!rawLabel || banned(label)) {
    return { ok: true, eligible: false, reason: "no_primary", primary: "", hasPrimary: false, selfRegistered: false };
  }
  const primary = rawLabel + ".ailgns";

  // 2) 由主名字查 tokenId：idOf(rawLabel)
  const r2 = await rpcBatchCallSafe([{ to: NAMES_AILGNS, data: SEL_ID_OF + encodeAbiStr(rawLabel) }]);
  if (!r2.ok || !r2.results[0] || r2.results[0].status === "error") {
    return { ok: false, status: 503, reason: "rpc_unavailable", error: "域名编号核验暂时繁忙，请稍后重试" };
  }
  if (r2.results[0].status === "revert") {
    return { ok: true, eligible: false, reason: "expired_or_not_owner", primary, hasPrimary: false, selfRegistered: false };
  }
  if (!RE_ABI_WORD.test(r2.results[0].result)) {
    return { ok: false, status: 503, reason: "rpc_unavailable", error: "链上域名编号返回异常，请稍后重试" };
  }
  const tokenId = low(r2.results[0].result);
  if (!isTokenId(tokenId) || tokenId === "0x" + "0".repeat(64)) {
    return { ok: true, eligible: false, reason: "expired_or_not_owner", primary, hasPrimary: false, selfRegistered: false };
  }
  if (isStolen(tokenId)) {
    return { ok: true, eligible: false, reason: "stolen_domain", primary, tokenId, hasPrimary: true, selfRegistered: false };
  }

  // 3) 核验 ownerOf(tokenId) === wallet 且 expires(tokenId) > now
  const idHex = tokenId.slice(2);
  const r3 = await rpcBatchCallSafe([
    { to: NAMES_AILGNS, data: SEL_OWNER_OF + idHex },
    { to: NAMES_AILGNS, data: SEL_EXPIRES + idHex }
  ]);
  if (!r3.ok || r3.results.length < 2) {
    return { ok: false, status: 503, reason: "rpc_unavailable", error: "域名归属核验暂时繁忙，请稍后重试" };
  }
  const [owRes, expRes] = r3.results;
  if (owRes.status === "revert" || expRes.status === "revert") {
    return { ok: true, eligible: false, reason: "expired_or_not_owner", primary, tokenId, hasPrimary: false, selfRegistered: false };
  }
  if (owRes.status !== "ok" || expRes.status !== "ok" || !RE_ABI_WORD.test(owRes.result) || !RE_ABI_WORD.test(expRes.result)) {
    return { ok: false, status: 503, reason: "rpc_unavailable", error: "链上域名数据返回异常，请稍后重试" };
  }
  const owner = "0x" + low(owRes.result.slice(-40));
  const expSec = BigInt(expRes.result);
  if (owner !== me || expSec <= BigInt(Math.floor(Date.now() / 1000))) {
    return { ok: true, eligible: false, reason: "expired_or_not_owner", primary, tokenId, hasPrimary: false, selfRegistered: false };
  }

  // 4) 核验最近一次 NameRegistered 注册人必须严格为本钱包（二级市场买来或别人转赠均不算，含创世域名买赠亦不算）
  let logs;
  try {
    logs = await fetchRegLogsByTokenWithFallback(kv, tokenId);
  } catch (e) {
    return { ok: false, status: 503, reason: "rpc_unavailable", error: "链上注册来源核验暂时繁忙，请稍后重试" };
  }
  let bestBlk = -1, bestIdx = -1, lastReg = "";
  for (const lg of logs) {
    if (!lg || low(lg.address) !== NAMES_AILGNS) continue;
    const tp = Array.isArray(lg.topics) ? lg.topics : [];
    if (tp.length < 3 || low(tp[0]) !== T_REG || low(tp[1]) !== tokenId || !tp[2]) continue;
    const b = hexToNum(lg.blockNumber);
    const li = parseLogIdx(lg.logIndex);
    if (b < 0 || li < 0) {
      return { ok: false, status: 503, reason: "rpc_unavailable", error: "注册日志序号解析异常，请稍后重试" };
    }
    if (b > bestBlk || (b === bestBlk && li >= bestIdx)) {
      bestBlk = b;
      bestIdx = li;
      lastReg = "0x" + low(String(tp[2])).slice(-40);
    }
  }
  const result = lastReg === me
    ? { ok: true, eligible: true, reason: "ok", primary, label, tokenId, expires: Number(expSec), hasPrimary: true, selfRegistered: true }
    : { ok: true, eligible: false, reason: "not_self_registered", primary, label, tokenId, expires: Number(expSec), hasPrimary: true, selfRegistered: false };

  if (kv && opts.usePreviewCache) {
    try { await kv.put(cacheKey, JSON.stringify(result), { expirationTtl: PREVIEW_CACHE_TTL }); } catch (e) {}
  }
  return result;
}

export function eligibilityReasonText(el) {
  if (!el) return "请先连接钱包核验资格";
  if (el.eligible) return "链上核验通过，可以立即签到领金币";
  if (el.reason === "no_primary") return "未检测到 .ailgns 主名字：请先亲手注册一枚 .ailgns 域名，并在域名页设为「我的主名字」。";
  if (el.reason === "expired_or_not_owner") return "当前主名字已过期或不在本钱包名下：请先续费或切换一枚本人自注册的 .ailgns 主名字。";
  if (el.reason === "stolen_domain") return "当前主名字涉及异常标记，请更换本人亲自注册的正常 .ailgns 域名并设为主名字。";
  if (el.reason === "not_self_registered") {
    return "你当前的主名字 " + (el.primary || "") + " 是二级市场买来或别人转赠的，不符合每日签到规则。请用当前钱包亲自注册一枚新的 .ailgns 域名并设为「主名字」即可参与。";
  }
  return el.error || "资格核验未通过，请稍后重试";
}

// D1 惰性建表（仅成功后缓存，避免中断导致永久假就绪）
const schemaReady = new WeakSet();
export async function ensureCheckinSchema(db) {
  if (!db) return false;
  if (schemaReady.has(db)) return true;
  await db.batch([
    db.prepare(
      "CREATE TABLE IF NOT EXISTS farm_checkin_claims (" +
      "wallet TEXT NOT NULL, " +
      "day TEXT NOT NULL, " +
      "streak INTEGER NOT NULL, " +
      "cycle_day INTEGER NOT NULL, " +
      "reward INTEGER NOT NULL, " +
      "domain TEXT NOT NULL, " +
      "token_id TEXT NOT NULL, " +
      "credited INTEGER NOT NULL DEFAULT 0, " +
      "claim_token TEXT NOT NULL DEFAULT '', " +
      "lease_until INTEGER NOT NULL DEFAULT 0, " +
      "created_at INTEGER NOT NULL, " +
      "updated_at INTEGER NOT NULL, " +
      "PRIMARY KEY (wallet, day))"
    ),
    db.prepare("CREATE UNIQUE INDEX IF NOT EXISTS idx_fchk_token_day ON farm_checkin_claims(token_id, day)"),
    db.prepare("CREATE INDEX IF NOT EXISTS idx_fchk_day_created ON farm_checkin_claims(day, created_at DESC)"),
    db.prepare("CREATE INDEX IF NOT EXISTS idx_fchk_created ON farm_checkin_claims(created_at DESC)"),
    db.prepare(
      "CREATE TABLE IF NOT EXISTS farm_checkin_stats (" +
      "wallet TEXT PRIMARY KEY, " +
      "streak INTEGER NOT NULL DEFAULT 0, " +
      "best_streak INTEGER NOT NULL DEFAULT 0, " +
      "total_days INTEGER NOT NULL DEFAULT 0, " +
      "total_coins INTEGER NOT NULL DEFAULT 0, " +
      "last_day TEXT NOT NULL DEFAULT '', " +
      "domain TEXT NOT NULL DEFAULT '', " +
      "updated_at INTEGER NOT NULL)"
    ),
    // 单语句事务原子触发器：当且仅当 credited 由 0 跃迁为 1 时，同事务单调更新 farm_checkin_stats（绝无确认成功但统计丢失或重复累加）
    db.prepare(
      "CREATE TRIGGER IF NOT EXISTS trg_fchk_credited_stats " +
      "AFTER UPDATE OF credited ON farm_checkin_claims " +
      "WHEN OLD.credited = 0 AND NEW.credited = 1 " +
      "BEGIN " +
      "INSERT INTO farm_checkin_stats (wallet, streak, best_streak, total_days, total_coins, last_day, domain, updated_at) " +
      "VALUES (NEW.wallet, NEW.streak, NEW.streak, 1, NEW.reward, NEW.day, NEW.domain, NEW.updated_at) " +
      "ON CONFLICT(wallet) DO UPDATE SET " +
      "streak = CASE WHEN NEW.day > farm_checkin_stats.last_day THEN NEW.streak ELSE farm_checkin_stats.streak END, " +
      "best_streak = MAX(farm_checkin_stats.best_streak, NEW.streak), " +
      "total_days = farm_checkin_stats.total_days + 1, " +
      "total_coins = farm_checkin_stats.total_coins + NEW.reward, " +
      "last_day = CASE WHEN NEW.day > farm_checkin_stats.last_day THEN NEW.day ELSE farm_checkin_stats.last_day END, " +
      "domain = CASE WHEN NEW.day > farm_checkin_stats.last_day THEN NEW.domain ELSE farm_checkin_stats.domain END, " +
      "updated_at = NEW.updated_at; " +
      "END"
    )
  ]);
  schemaReady.add(db);
  return true;
}

// 单条原子 UPDATE（借助 SQLite AFTER UPDATE 触发器同事务更新 stats），未命中 changes>0 时复读确认是否已由接管者完成
async function finalizeClaimAtomic(db, wallet, day, claimToken) {
  const doneAt = Date.now();
  const upd = await db.prepare(
    "UPDATE farm_checkin_claims SET credited = 1, lease_until = 0, updated_at = ? " +
    "WHERE wallet = ? AND day = ? AND claim_token = ? AND credited = 0"
  ).bind(doneAt, wallet, day, claimToken).run();
  if (upd && upd.meta && upd.meta.changes > 0) {
    return { settled: true, transitioned: true };
  }
  const cur = await db.prepare(
    "SELECT credited FROM farm_checkin_claims WHERE wallet = ? AND day = ?"
  ).bind(wallet, day).first();
  return { settled: Boolean(cur && Number(cur.credited) === 1), transitioned: false };
}

// 跨零点待确认记录对账：在读取/计算新一日连签前，循环补齐该钱包所有历史未确认（credited=0）记录；若旧记录仍在租约期或接管未确认则返回 409 串行等待
async function reconcilePriorPending(db, kv, wallet, currentDay) {
  if (!db || !kv || !isAddr(wallet)) return { ok: true };
  for (let round = 0; round < 3; round++) {
    const res = await db.prepare(
      "SELECT day, streak, cycle_day, reward, domain, lease_until FROM farm_checkin_claims " +
      "WHERE wallet = ? AND credited = 0 AND day < ? ORDER BY day ASC LIMIT 7"
    ).bind(wallet, currentDay).all();
    const rows = (res && res.results) || [];
    if (!rows.length) return { ok: true };
    for (const row of rows) {
      const rDay = String(row.day || "");
      const nowR = Date.now();
      if (Number(row.lease_until || 0) > nowR) {
        return { ok: false, status: 409, error: "前一日签到正在结算中，请 3 秒后重试" };
      }
      const recToken = crypto.randomUUID();
      const recLease = nowR + LEASE_MS;
      const take = await db.prepare(
        "UPDATE farm_checkin_claims SET claim_token = ?, lease_until = ?, updated_at = ? " +
        "WHERE wallet = ? AND day = ? AND credited = 0 AND lease_until <= ?"
      ).bind(recToken, recLease, nowR, wallet, rDay, nowR).run();
      if (!(take && take.meta && take.meta.changes > 0)) {
        return { ok: false, status: 409, error: "前一日签到正在对账中，请 3 秒后重试" };
      }
      try {
        await creditCheckinCoins(kv, wallet, Number(row.reward || 0), Number(row.streak || 1), rDay);
      } catch (e) {
        try {
          await db.prepare(
            "UPDATE farm_checkin_claims SET lease_until = 0, updated_at = ? WHERE wallet = ? AND day = ? AND claim_token = ? AND credited = 0"
          ).bind(Date.now(), wallet, rDay, recToken).run();
        } catch (e2) {}
        return { ok: false, status: 502, error: "历史签到补账繁忙，请稍后重试" };
      }
      const fin = await finalizeClaimAtomic(db, wallet, rDay, recToken);
      if (!fin.settled) {
        return { ok: false, status: 409, error: "前一日签到正在确认结算中，请 3 秒后重试" };
      }
    }
    if (rows.length < 7) return { ok: true };
  }
  const remain = await db.prepare(
    "SELECT 1 AS x FROM farm_checkin_claims WHERE wallet = ? AND credited = 0 AND day < ? LIMIT 1"
  ).bind(wallet, currentDay).first();
  if (remain) return { ok: false, status: 409, error: "历史签到对账中，请 3 秒后重试" };
  return { ok: true };
}

export async function getCheckinOverview(db, kv, rawWallet) {
  if (!db) throw new Error("数据库未绑定，请稍后重试");
  await ensureCheckinSchema(db);
  const wallet = low(rawWallet);
  const hasWallet = isAddr(wallet);

  let pendingReconcile = false;
  if (hasWallet && kv) {
    try {
      const rec = await reconcilePriorPending(db, kv, wallet, todayBJ(Date.now()));
      if (!rec.ok) pendingReconcile = true;
    } catch (e) {
      pendingReconcile = true;
    }
  }

  // 历史对账后再取当前北京时间，杜绝跨午夜时返回旧日期或过期签名文案
  const nowMs = Date.now();
  const day = todayBJ(nowMs);
  const yday = prevDayBJ(day);

  const [todayAgg, allAgg, recentRes] = await Promise.all([
    db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(reward), 0) AS coins FROM farm_checkin_claims WHERE day = ? AND credited = 1").bind(day).first(),
    db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(reward), 0) AS coins FROM farm_checkin_claims WHERE credited = 1").first(),
    db.prepare("SELECT domain, streak, cycle_day, reward, day, created_at FROM farm_checkin_claims WHERE credited = 1 ORDER BY created_at DESC LIMIT 15").all()
  ]);

  const recent = ((recentRes && recentRes.results) || []).map((r) => ({
    domain: String(r.domain || ""),
    streak: Number(r.streak || 1),
    cycleDay: Number(r.cycle_day || 1),
    reward: Number(r.reward || 0),
    day: String(r.day || ""),
    at: Number(r.created_at || 0)
  }));

  const base = {
    ok: true,
    day,
    nextResetMs: nextResetMs(nowMs),
    rewards: CHECKIN_REWARDS,
    weekTotal: CHECKIN_WEEK_TOTAL,
    global: {
      todayCount: Number((todayAgg && todayAgg.n) || 0),
      todayCoins: Number((todayAgg && todayAgg.coins) || 0),
      totalClaims: Number((allAgg && allAgg.n) || 0),
      totalCoins: Number((allAgg && allAgg.coins) || 0)
    },
    recent,
    me: null
  };

  if (!hasWallet) return base;

  const [elig, statRow, todayRow, farmUser] = await Promise.all([
    verifySelfRegPrimary(kv, wallet, { usePreviewCache: true }),
    db.prepare("SELECT streak, best_streak, total_days, total_coins, last_day, domain FROM farm_checkin_stats WHERE wallet = ?").bind(wallet).first(),
    db.prepare("SELECT streak, cycle_day, reward, credited, domain FROM farm_checkin_claims WHERE wallet = ? AND day = ?").bind(wallet, day).first(),
    kv ? loadFarm(kv, wallet).catch(() => null) : Promise.resolve(null)
  ]);

  const checkedToday = Boolean(todayRow && Number(todayRow.credited) === 1);
  const lastDay = String((statRow && statRow.last_day) || "");
  const savedStreak = Number((statRow && statRow.streak) || 0);
  const activeStreak = checkedToday
    ? Number(todayRow.streak || savedStreak || 1)
    : (lastDay === yday ? savedStreak : 0);
  const nextInfo = checkedToday
    ? rewardForStreak(activeStreak + 1)
    : rewardForStreak(activeStreak + 1);
  const todayPlan = checkedToday
    ? { streak: Number(todayRow.streak || activeStreak), cycleDay: Number(todayRow.cycle_day || 1), reward: Number(todayRow.reward || CHECKIN_REWARDS[0]) }
    : rewardForStreak(activeStreak + 1);

  base.me = {
    wallet,
    verifyOk: Boolean(elig && elig.ok),
    eligible: Boolean(elig && elig.ok && elig.eligible),
    reason: elig ? elig.reason : "rpc_unavailable",
    reasonText: eligibilityReasonText(elig),
    primary: (elig && elig.primary) || "",
    hasPrimary: Boolean(elig && elig.hasPrimary),
    selfRegistered: Boolean(elig && elig.selfRegistered),
    checkedToday,
    pendingReconcile,
    todayReward: todayPlan.reward,
    todayCycleDay: todayPlan.cycleDay,
    streak: activeStreak,
    bestStreak: Number((statRow && statRow.best_streak) || activeStreak),
    totalDays: Number((statRow && statRow.total_days) || 0),
    totalCoins: Number((statRow && statRow.total_coins) || 0),
    nextReward: nextInfo.reward,
    nextCycleDay: nextInfo.cycleDay,
    farmCoins: farmUser ? Number(farmUser.coins || 0) : 0,
    farmLv: farmUser ? farmLevel(farmUser.xp || 0) : 1,
    farmReady: Boolean(farmUser),
    signText: buildCheckinSignText(wallet, day)
  };
  return base;
}

export async function claimDailyCheckin(db, kv, body) {
  if (!db || !kv) return { ok: false, status: 503, error: "服务初始化中，请稍后重试" };
  const wallet = low(body && body.wallet);
  const sig = String((body && body.sig) || "").trim();
  const reqDay = String((body && body.day) || "").trim();
  if (!isAddr(wallet)) return { ok: false, status: 400, error: "钱包地址格式不对" };

  const nowMs = Date.now();
  const day = todayBJ(nowMs);
  if (reqDay !== day) {
    return { ok: false, status: 400, error: "签到日期已切换（北京时间 " + day + "），请刷新后重新签名签到" };
  }
  if (!checkinSigOk(wallet, day, String((body && body.sd) || reqDay).trim(), sig)) {
    return { ok: false, status: 401, resign: true, error: "钱包签名校验失败，请用当前钱包重新签名（0 Gas）" };
  }

  // 实时严格核验：必须本人亲手自注册并设为当前主名字的 .ailgns 域名（买来/转赠一律不算，不走缓存）
  const elig = await verifySelfRegPrimary(kv, wallet, { usePreviewCache: false });
  if (!elig.ok) {
    return { ok: false, status: elig.status || 503, error: elig.error || "链上核验繁忙，请稍后重试" };
  }
  if (!elig.eligible) {
    return { ok: false, status: 403, reason: elig.reason, primary: elig.primary || "", error: eligibilityReasonText(elig) };
  }

  await ensureCheckinSchema(db);

  // 跨北京时间零点前先完成历史未确认记录对账（确保前一日 23:59:59 写入农场但未确认 D1 的记录先落账，不中断连签且绝不并发竞态）
  const rec = await reconcilePriorPending(db, kv, wallet, day);
  if (!rec.ok) return rec;

  const yday = prevDayBJ(day);
  const statRow = await db.prepare("SELECT streak, best_streak, total_days, total_coins, last_day FROM farm_checkin_stats WHERE wallet = ?").bind(wallet).first();
  const prevStreak = (statRow && String(statRow.last_day || "") === yday) ? Number(statRow.streak || 0) : 0;
  const plan = rewardForStreak(prevStreak + 1);

  // 资格核验完成后重新校验当前北京时间日期（防核验耗时跨越 00:00 后落入旧日期新占位），并取最新时间戳设置租约
  const claimNow = Date.now();
  if (todayBJ(claimNow) !== day) {
    return { ok: false, status: 409, error: "北京时间已切换至新的一天（" + todayBJ(claimNow) + "），请刷新重新签名签到" };
  }
  const claimToken = crypto.randomUUID();
  const leaseUntil = claimNow + LEASE_MS;

  // 第一阶段：单条原子 SQL 占位（防同钱包/同域名重复 + 防新日回插 + 校验无历史未确认记录 + 校验昨日连签数未变化 CAS，彻底封死跨零点计划陈旧窗口）
  const ins = await db.prepare(
    "INSERT OR IGNORE INTO farm_checkin_claims " +
    "(wallet, day, streak, cycle_day, reward, domain, token_id, credited, claim_token, lease_until, created_at, updated_at) " +
    "SELECT ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ? " +
    "WHERE NOT EXISTS (SELECT 1 FROM farm_checkin_claims WHERE wallet = ? AND day > ?) " +
    "AND NOT EXISTS (SELECT 1 FROM farm_checkin_claims WHERE wallet = ? AND day < ? AND credited = 0) " +
    "AND COALESCE((SELECT streak FROM farm_checkin_stats WHERE wallet = ? AND last_day = ?), 0) = ?"
  ).bind(
    wallet, day, plan.streak, plan.cycleDay, plan.reward, elig.primary, elig.tokenId, claimToken, leaseUntil, claimNow, claimNow,
    wallet, day,
    wallet, day,
    wallet, yday, prevStreak
  ).run();

  let useStreak = plan.streak;
  let useCycleDay = plan.cycleDay;
  let useReward = plan.reward;
  let useDomain = elig.primary;

  if (!(ins && ins.meta && ins.meta.changes > 0)) {
    const [newer, priorPend, freshStat, existing] = await Promise.all([
      db.prepare("SELECT day FROM farm_checkin_claims WHERE wallet = ? AND day > ? LIMIT 1").bind(wallet, day).first(),
      db.prepare("SELECT day FROM farm_checkin_claims WHERE wallet = ? AND day < ? AND credited = 0 LIMIT 1").bind(wallet, day).first(),
      db.prepare("SELECT streak FROM farm_checkin_stats WHERE wallet = ? AND last_day = ?").bind(wallet, yday).first(),
      db.prepare("SELECT streak, cycle_day, reward, domain, credited, lease_until FROM farm_checkin_claims WHERE wallet = ? AND day = ?").bind(wallet, day).first()
    ]);
    if (newer) {
      return { ok: false, status: 409, error: "已存在更新日期（" + String(newer.day || "") + "）的签到记录，请刷新页面" };
    }
    if (priorPend) {
      return { ok: false, status: 409, error: "前一日签到正在结算对账中，请 3 秒后重试" };
    }
    const freshPrevStreak = Number((freshStat && freshStat.streak) || 0);
    if (!existing && freshPrevStreak !== prevStreak) {
      return { ok: false, status: 409, error: "连签进度刚刚更新，请再点一次立即按最新高档奖励签到" };
    }
    if (!existing) {
      return { ok: false, status: 409, reason: "token_used_today", error: "域名 " + elig.primary + " 今天已经签过到了，明天再来吧！" };
    }
    if (Number(existing.credited) === 1) {
      let overview = null;
      try { overview = await getCheckinOverview(db, kv, wallet); } catch (e) { console.error("checkin_already_overview_err", String((e && e.message) || e)); }
      return {
        ok: true,
        already: true,
        day,
        streak: Number(existing.streak || 1),
        cycleDay: Number(existing.cycle_day || 1),
        reward: Number(existing.reward || 0),
        domain: String(existing.domain || elig.primary),
        msg: "今天已经签过到啦（+" + Number(existing.reward || 0) + " 金币已到账农场），明天 00:00 再来！",
        overview
      };
    }
    const takeNow = Date.now();
    if (todayBJ(takeNow) !== day) {
      return { ok: false, status: 409, error: "北京时间已进入新的一天，请刷新页面重新签到" };
    }
    if (Number(existing.lease_until || 0) > takeNow) {
      return { ok: false, status: 409, error: "今日签到正在入账处理中，请 3 秒后刷新查看" };
    }
    // 上一次未完成入账且租约已过期：原子接管租约完成补偿入账
    const take = await db.prepare(
      "UPDATE farm_checkin_claims SET claim_token = ?, lease_until = ?, updated_at = ? " +
      "WHERE wallet = ? AND day = ? AND credited = 0 AND lease_until <= ?"
    ).bind(claimToken, takeNow + LEASE_MS, takeNow, wallet, day, takeNow).run();
    if (!(take && take.meta && take.meta.changes > 0)) {
      return { ok: false, status: 409, error: "今日签到正在处理中，请稍候刷新" };
    }
    useStreak = Number(existing.streak || plan.streak);
    useCycleDay = Number(existing.cycle_day || plan.cycleDay);
    useReward = Number(existing.reward || plan.reward);
    useDomain = String(existing.domain || elig.primary);
  }

  // 第二阶段：幂等发放金币至「开心农场」账户（u.chkDays[day] 防二次加币）
  let farmRes;
  try {
    farmRes = await creditCheckinCoins(kv, wallet, useReward, useStreak, day);
  } catch (e) {
    try {
      await db.prepare(
        "UPDATE farm_checkin_claims SET lease_until = 0, updated_at = ? WHERE wallet = ? AND day = ? AND claim_token = ? AND credited = 0"
      ).bind(Date.now(), wallet, day, claimToken).run();
    } catch (e2) {}
    return { ok: false, status: 502, error: "金币发放暂时繁忙，请点按钮重试（不会吞掉今天签到）" };
  }

  // 第三阶段：单条原子 UPDATE + SQLite 触发器同步提交 credited=1 与 stats；未确认落库绝不返回成功
  let fin;
  try {
    fin = await finalizeClaimAtomic(db, wallet, day, claimToken);
  } catch (e) {
    console.error("checkin_finalize_err", String((e && e.message) || e));
    return { ok: false, status: 502, error: "金币已发放到农场，请刷新确认今日签到状态" };
  }
  if (!fin.settled) {
    return { ok: false, status: 409, error: "签到正在确认结算中，请 3 秒后刷新查看" };
  }

  // 刷新预览缓存与概览（隔离非关键读失败，绝不把已确认成功的签到误报为 500）
  try { await kv.delete("chk:el:" + wallet); } catch (e) {}
  let overview = null;
  try { overview = await getCheckinOverview(db, kv, wallet); } catch (e) { console.error("checkin_overview_refresh_err", String((e && e.message) || e)); }
  const isAlready = !fin.transitioned;
  return {
    ok: true,
    already: isAlready,
    day,
    streak: useStreak,
    cycleDay: useCycleDay,
    reward: useReward,
    domain: useDomain,
    farmCoins: farmRes.coins,
    msg: isAlready
      ? ("今天已经签过到啦（+" + useReward + " 金币已到账农场），明天 00:00 再来！")
      : ("🎉 签到成功！连签第 " + useStreak + " 天，+" + useReward + " 金币已实时到账你的开心农场！"),
    overview
  };
}
