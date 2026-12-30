// 💸 站长独立结算与高频互转台接口（/api/settle）
// 1) 仅站长写口令（FEEDBACK_KEY / BACKUP_KEY，拒 PARTNER_KEY 与 URL ?key=）+ /64 IP 防爆破 429 + no-store
// 2) D1 强一致账户簿（WHERE ver = ? CAS）+ 流水（永久保留 tx_hash 去重，无 D1 时写操作严格 503 fail-closed）
// 3) 流水入账前通过 Anubis 官方优先 RPC 核验链上 status=0x1 与 ERC-20 Transfer(from,to,amtWei)；区分幂等(200)与冲突(409)
// 4) 实时调用 calcUnsweptCnhPrincipal 直算主钱包待归集 CNH 客户本金（DAI/AiLGNS/LGNS）
import {
  SETTLE_OWNER_SRC, SETTLE_TRANSIT, SETTLE_MAX_TXLOG, SETTLE_TOKEN_META,
  createInitialBook, normalizeStoredBook, applySettleAction, validateTxLogInput, parseDecimalUnitsStrict,
} from "../../lib/settle.js";
import { calcUnsweptCnhPrincipal } from "../../lib/cnh-rev.js";
import { FLAGGED, STOLEN_VICTIMS } from "../../lib/flagged.js";
import { adminKeyOk, readAdminKey, safeJsonBody, normRateIp, checkAtomicRateLimits } from "../../lib/sec.js";

const KV_BOOK_KEY = "ptn:settle:book:v1";
const KV_TXLOG_KEY = "ptn:settle:txlog:v1";
const TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const TX_COLS = "tx_hash AS tx, ts, from_addr AS fromAddr, from_name AS fromName, to_addr AS toAddr, to_name AS toName, tok, amt, amt_wei AS amtWei, usd, note";
const TX_INS_SQL = "INSERT OR IGNORE INTO settle_txlog (tx_hash, ts, from_addr, from_name, to_addr, to_name, tok, amt, amt_wei, usd, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)";
const ANUBIS_RPCS = ["https://rpc.anubispace.org", "https://rpc4.anubispace.org", "https://rpc2.anubispace.org", "https://rpc3.anubispace.org", "https://rpc.ailgns.dev"];

const json = (o, s) => Response.json(o, { status: s || 200, headers: { "cache-control": "no-store" } });
const padTopicAddr = (addr) => "0x" + String(addr || "").replace(/^0x/i, "").toLowerCase().padStart(64, "0");

class StorageError extends Error {
  constructor(msg, status) { super(msg); this.status = status || 500; }
}

const schemaReadyByDb = new WeakMap();
export async function ensureSettleSchema(db) {
  if (!db) return false;
  let p = schemaReadyByDb.get(db);
  if (!p) {
    p = (async () => {
      await db.batch([
        db.prepare("CREATE TABLE IF NOT EXISTS settle_book (k TEXT PRIMARY KEY, ver INTEGER NOT NULL, data TEXT NOT NULL, updated_at INTEGER NOT NULL)"),
        db.prepare("CREATE TABLE IF NOT EXISTS settle_txlog (tx_hash TEXT PRIMARY KEY, ts INTEGER NOT NULL, from_addr TEXT NOT NULL, from_name TEXT NOT NULL DEFAULT '', to_addr TEXT NOT NULL, to_name TEXT NOT NULL DEFAULT '', tok TEXT NOT NULL, amt TEXT NOT NULL, amt_wei TEXT NOT NULL DEFAULT '', usd REAL, note TEXT NOT NULL DEFAULT '')"),
        db.prepare("CREATE INDEX IF NOT EXISTS idx_settle_txlog_ts ON settle_txlog(ts DESC)"),
        db.prepare("CREATE TABLE IF NOT EXISTS settle_meta (k TEXT PRIMARY KEY, v TEXT NOT NULL, updated_at INTEGER NOT NULL)"),
      ]);
      try { await db.prepare("ALTER TABLE settle_txlog ADD COLUMN amt_wei TEXT NOT NULL DEFAULT ''").run(); } catch (e) {}
      return true;
    })().catch((e) => { schemaReadyByDb.delete(db); throw e; });
    schemaReadyByDb.set(db, p);
  }
  return p;
}

async function anubisRpc(payload, timeoutMs, isBatch) {
  const ms = Number(timeoutMs) || 3500;
  let lastErr = null;
  for (const url of ANUBIS_RPCS) {
    try {
      const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload), signal: AbortSignal.timeout(ms) });
      if (!r.ok) { lastErr = new Error("RPC HTTP " + r.status); continue; }
      const j = await r.json();
      if (isBatch) {
        if (!Array.isArray(j)) { lastErr = new Error("RPC batch format invalid"); continue; }
        const byId = new Map();
        let hasErr = false;
        for (const it of j) { if (!it || it.error) hasErr = true; else byId.set(it.id, it.result); }
        if (hasErr && byId.size < payload.length) { lastErr = new Error("RPC partial error"); continue; }
        return payload.map((c) => byId.get(c.id));
      }
      if (!j || j.error) { lastErr = new Error((j && j.error && j.error.message) || "RPC error"); continue; }
      return j.result;
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error("Anubis RPC 不可达");
}
const anubisRpcBatch = (calls, ms) => Array.isArray(calls) && calls.length ? anubisRpc(calls, ms, true) : Promise.resolve([]);
const anubisRpcOne = (method, params, ms) => anubisRpc({ jsonrpc: "2.0", id: 1, method, params }, ms, false);

async function verifyTransferOnChain(rec) {
  const tokMeta = SETTLE_TOKEN_META[rec.tok];
  if (!tokMeta) return { ok: false, status: 400, error: "不支持的币种" };
  let rc;
  try { rc = await anubisRpcOne("eth_getTransactionReceipt", [rec.tx], 4500); }
  catch (e) { return { ok: false, status: 503, retryable: true, error: "Anubis 链节点暂不可达，无法核验回执，请稍后重试" }; }
  if (!rc) return { ok: false, status: 409, retryable: true, error: "链上尚未查到该笔交易回执，请等待出块确认后重试" };
  const st = String(rc.status || "").toLowerCase();
  if (st !== "0x1") return { ok: false, status: 422, error: "链上回执显示该笔交易未成功（status=" + (st || "unknown") + "），拒绝入账" };

  const wantWei = BigInt(rec.amtWei), wantFrom = padTopicAddr(rec.from), wantTo = padTopicAddr(rec.to), wantContract = tokMeta.addr.toLowerCase();
  let matchedSum = 0n;
  for (const lg of (Array.isArray(rc.logs) ? rc.logs : [])) {
    if (!lg || String(lg.address || "").toLowerCase() !== wantContract) continue;
    const tp = Array.isArray(lg.topics) ? lg.topics : [];
    if (tp.length < 3 || String(tp[0] || "").toLowerCase() !== TRANSFER_TOPIC || String(tp[1] || "").toLowerCase() !== wantFrom || String(tp[2] || "").toLowerCase() !== wantTo) continue;
    const dataHex = String(lg.data || "");
    if (!/^0x[0-9a-fA-F]{64}$/.test(dataHex)) continue;
    const v = BigInt(dataHex);
    if (v === wantWei) return { ok: true };
    matchedSum += v;
  }
  if (matchedSum > 0n && matchedSum === wantWei) return { ok: true };

  if (rec.tok === "DAI") {
    try {
      const txObj = await anubisRpcOne("eth_getTransactionByHash", [rec.tx], 4000);
      if (txObj && String(txObj.from || "").toLowerCase() === rec.from && String(txObj.to || "").toLowerCase() === rec.to &&
        /^0x[0-9a-fA-F]+$/.test(String(txObj.value || "")) && BigInt(txObj.value) === wantWei) return { ok: true };
    } catch (e) {}
  }
  return { ok: false, status: 422, error: "链上回执中的实际代币转账（合约/收付款方/金额）与提交明细不一致，已拒绝写入流水" };
}

function clientIp(req) {
  const h = req && req.headers;
  return normRateIp(String((h && (h.get("cf-connecting-ip") || h.get("x-forwarded-for"))) || "").split(",")[0]);
}

async function isAuthRateLimited(env, ip) {
  const key = "settle:authfail:" + ip;
  if (env && env.CNH_DB) {
    try {
      const row = await env.CNH_DB.prepare("SELECT cnt, expires_at FROM sec_rl WHERE k = ?").bind(key).first();
      if (row && Number(row.expires_at) > Date.now() && Number(row.cnt) >= 20) return true;
    } catch (e) {}
    return false;
  }
  if (env && env.TEAM_KV) {
    try { if (Number((await env.TEAM_KV.get("srl:" + key)) || 0) >= 20) return true; } catch (e) {}
  }
  return false;
}

async function requireOwner(env, ctx, request, body) {
  const ip = clientIp(request);
  if (await isAuthRateLimited(env, ip)) return { ok: false, res: json({ error: "口令尝试过于频繁，请 10 分钟后再试" }, 429) };
  const k = readAdminKey(request, body, { allowQuery: false });
  if (!(await adminKeyOk(env, k))) {
    await checkAtomicRateLimits(env, env && env.TEAM_KV, ctx, [{ name: "settle_auth", key: "settle:authfail:" + ip, ttlMs: 10 * 60e3, limit: 20 }]).catch(() => {});
    return { ok: false, res: json({ error: "仅站长口令可进入独立结算台" }, 403) };
  }
  return { ok: true, key: k };
}

async function loadOrInitBook(env) {
  const db = env && env.CNH_DB, kv = env && env.TEAM_KV, now = Date.now();
  if (db) {
    await ensureSettleSchema(db);
    let row = await db.prepare("SELECT ver, data, updated_at FROM settle_book WHERE k = 'main'").first();
    if (!row) {
      let seed = null;
      if (kv) {
        let legacy;
        try { legacy = await kv.get(KV_BOOK_KEY, "json"); }
        catch (e) { throw new StorageError("初始化迁移读取旧账户簿异常，已停止初始化以防复活已删账户", 503); }
        if (legacy !== null && legacy !== undefined) seed = normalizeStoredBook(legacy, now, { strict: true });
      }
      if (!seed) seed = createInitialBook(now);
      await db.prepare("INSERT OR IGNORE INTO settle_book (k, ver, data, updated_at) VALUES ('main', ?, ?, ?)").bind(seed.ver, JSON.stringify(seed), seed.updatedAt).run();
      row = await db.prepare("SELECT ver, data, updated_at FROM settle_book WHERE k = 'main'").first();
    }
    if (!row || typeof row.data !== "string") throw new StorageError("结算账户簿读取失败（记录缺失或损坏）", 500);
    let parsed;
    try { parsed = JSON.parse(row.data); }
    catch (e) { throw new StorageError("结算账户簿 JSON 数据损坏（ver=" + row.ver + "），已停止读取以防覆盖", 500); }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || !Array.isArray(parsed.accounts)) {
      throw new StorageError("结算账户簿结构损坏（ver=" + row.ver + "），已停止读取以防覆盖", 500);
    }
    const rowVer = Number(row.ver);
    if (!Number.isInteger(rowVer) || rowVer < 1) throw new StorageError("结算账户簿版本号异常，已停止读取", 500);
    const book = normalizeStoredBook(Object.assign({}, parsed, { ver: rowVer, updatedAt: Number(row.updated_at) || now }), now, { strict: true });
    return { book, backend: "d1", readOnly: false };
  }
  if (kv) {
    let raw;
    try { raw = await kv.get(KV_BOOK_KEY, "json"); }
    catch (e) { throw new StorageError("读取只读备用账户簿失败", 503); }
    return { book: raw == null ? createInitialBook(now) : normalizeStoredBook(raw, now, { strict: true }), backend: "kv_readonly", readOnly: true };
  }
  throw new StorageError("服务端存储未就绪", 503);
}

async function saveBookCas(env, nextBook, expectedVer) {
  const db = env && env.CNH_DB;
  if (!db) throw new StorageError("强一致数据库（CNH_DB）暂未就绪，已暂停账户簿写入以防并发覆盖", 503);
  await ensureSettleSchema(db);
  const res = await db.prepare("UPDATE settle_book SET ver = ?, data = ?, updated_at = ? WHERE k = 'main' AND ver = ?")
    .bind(nextBook.ver, JSON.stringify(nextBook), nextBook.updatedAt, expectedVer).run();
  return res && res.meta && Number(res.meta.changes) === 1 ? { ok: true } : { ok: false, conflict: true };
}

const bindTxIns = (db, r) => db.prepare(TX_INS_SQL).bind(r.tx, r.ts, r.from, r.fromName, r.to, r.toName, r.tok, r.amt, r.amtWei, r.usd, r.note);

async function ensureTxLogMigrated(env) {
  const db = env && env.CNH_DB, kv = env && env.TEAM_KV;
  if (!db || !kv) return;
  await ensureSettleSchema(db);
  const flag = await db.prepare("SELECT v FROM settle_meta WHERE k = 'txlog_migrated_v1'").first();
  if (flag && flag.v === "1") return;
  let legacy;
  try { legacy = await kv.get(KV_TXLOG_KEY, "json"); }
  catch (e) { throw new StorageError("迁移历史流水读取 KV 失败，已保留原状态", 503); }
  if (Array.isArray(legacy) && legacy.length) {
    const stmts = [];
    for (const item of legacy) {
      const v = validateTxLogInput(item);
      if (v.ok) stmts.push(bindTxIns(db, v.value));
    }
    if (stmts.length) await db.batch(stmts);
  }
  await db.prepare("INSERT OR REPLACE INTO settle_meta (k, v, updated_at) VALUES ('txlog_migrated_v1', '1', ?)").bind(Date.now()).run();
}

const mapTxRow = (r) => ({
  tx: r.tx, ts: Number(r.ts) || 0, from: r.fromAddr, fromName: r.fromName || "",
  to: r.toAddr, toName: r.toName || "", tok: r.tok, amt: r.amt, amtWei: r.amtWei || "",
  usd: r.usd == null ? null : Number(r.usd), note: r.note || "",
});

function txRowsMatch(ex, inc) {
  if (!ex || !inc || String(ex.fromAddr || "").toLowerCase() !== inc.from || String(ex.toAddr || "").toLowerCase() !== inc.to || String(ex.tok || "") !== inc.tok) return false;
  let exWei = String(ex.amtWei || "");
  if (!exWei) {
    const meta = SETTLE_TOKEN_META[ex.tok], p = meta ? parseDecimalUnitsStrict(ex.amt, meta.dec) : null;
    exWei = p && p.ok ? p.value.toString() : "";
  }
  return exWei !== "" && exWei === String(inc.amtWei || "");
}

async function loadTxLog(env) {
  const db = env && env.CNH_DB, kv = env && env.TEAM_KV;
  if (db) {
    await ensureTxLogMigrated(env);
    const res = await db.prepare("SELECT " + TX_COLS + " FROM settle_txlog ORDER BY ts DESC LIMIT ?").bind(SETTLE_MAX_TXLOG).all();
    return ((res && res.results) || []).map(mapTxRow);
  }
  if (kv) {
    let arr;
    try { arr = await kv.get(KV_TXLOG_KEY, "json"); }
    catch (e) { throw new StorageError("读取只读备用流水失败", 503); }
    return Array.isArray(arr) ? arr.slice(0, SETTLE_MAX_TXLOG) : [];
  }
  throw new StorageError("服务端存储未就绪", 503);
}

const findExistingTx = (db, txHash) => db.prepare("SELECT " + TX_COLS + " FROM settle_txlog WHERE tx_hash = ?").bind(txHash).first();

async function insertTxLog(env, rec) {
  const db = env && env.CNH_DB;
  if (!db) throw new StorageError("强一致数据库（CNH_DB）暂未就绪，已暂停流水入账，请稍后自动重试", 503);
  await ensureTxLogMigrated(env);
  const existing = await findExistingTx(db, rec.tx);
  if (existing) {
    return txRowsMatch(existing, rec)
      ? { ok: true, duplicate: true, txlog: await loadTxLog(env) }
      : { ok: false, status: 409, conflict: true, error: "该交易哈希已登记不同收付款/币种/金额明细，拒绝覆盖" };
  }
  const chainChk = await verifyTransferOnChain(rec);
  if (!chainChk.ok) return { ok: false, status: chainChk.status || 422, retryable: !!chainChk.retryable, error: chainChk.error };
  const ins = await bindTxIns(db, rec).run();
  if (!ins || !ins.meta || Number(ins.meta.changes) !== 1) {
    const raced = await findExistingTx(db, rec.tx);
    return txRowsMatch(raced, rec)
      ? { ok: true, duplicate: true, txlog: await loadTxLog(env) }
      : { ok: false, status: 409, conflict: true, error: "并发写入同一交易哈希且明细冲突，拒绝覆盖" };
  }
  return { ok: true, duplicate: false, txlog: await loadTxLog(env) };
}

async function loadDynamicBlacklist(kv) {
  if (!kv) return {};
  try { const bl = await kv.get("lpmatch:blacklist", "json"); return bl && typeof bl === "object" && !Array.isArray(bl) ? bl : {}; }
  catch (e) { return {}; }
}

async function computeLiveCnhGuard(env, nowMs) {
  const db = env && env.CNH_DB, kv = env && env.TEAM_KV;
  const blank = (source) => ({ pendingDai: 0, pendingAil: 0, pendingLgns: 0, pendingN: 0, pendingOk: false, checkedAt: nowMs, source });
  if (!db) return blank("no_db");
  try {
    const u = await calcUnsweptCnhPrincipal(db, kv, (calls) => anubisRpcBatch(calls, 3000), { blockTag: "latest", nowMs });
    const pDai = Number(u && u.pendingDai), pAil = Number(u && u.pendingAil), pLgns = Number(u && u.pendingLgns);
    const numsOk = Number.isFinite(pDai) && pDai >= 0 && Number.isFinite(pAil) && pAil >= 0 && Number.isFinite(pLgns) && pLgns >= 0;
    return {
      pendingDai: numsOk ? pDai : 0, pendingAil: numsOk ? pAil : 0, pendingLgns: numsOk ? pLgns : 0,
      pendingN: (Number(u && u.pendingN) || 0) + (Number(u && u.pendingAilN) || 0) + (Number(u && u.pendingLgnsN) || 0),
      pendingOk: !!(u && u.ok === true && numsOk), checkedAt: nowMs, source: "live_d1",
    };
  } catch (e) { return blank("live_d1_err"); }
}

export async function onRequestGet(ctx) {
  const env = ctx.env, auth = await requireOwner(env, ctx, ctx.request, null);
  if (!auth.ok) return auth.res;
  const kv = env && env.TEAM_KV, nowMs = Date.now();
  try {
    const [{ book, backend, readOnly }, txlog, liveCnhGuard, ptnRes, allocLogRaw, dynBl] = await Promise.all([
      loadOrInitBook(env), loadTxLog(env), computeLiveCnhGuard(env, nowMs),
      kv ? kv.get("ptn:res2", "json").catch(() => null) : Promise.resolve(null),
      kv ? kv.get("ptn:alloclog", "json").catch(() => ({ __err: true })) : Promise.resolve([]),
      loadDynamicBlacklist(kv),
    ]);
    const sp = (ptnRes && ptnRes.split) || {};
    const pxNow = (ptnRes && ptnRes.pxNow) || { ail: (ptnRes && ptnRes.price) || 0, lgns: 0, glgns: 0 };
    const blockedAddrs = Array.from(new Set(Object.keys(FLAGGED).concat(Object.keys(STOLEN_VICTIMS), Object.keys(dynBl || {})).map((x) => String(x || "").toLowerCase()).filter((x) => /^0x[0-9a-f]{40}$/.test(x))));
    return json({
      ok: true, backend, readOnly: !!readOnly, book, txlog, blockedAddrs,
      meta: {
        ownerSrc: SETTLE_OWNER_SRC, transit: SETTLE_TRANSIT, partnerAt: (ptnRes && ptnRes.at) || 0, pxNow,
        cnhGuard: Object.assign({}, liveCnhGuard, { totalOk: !!(liveCnhGuard.pendingOk && ptnRes && sp.totalOk === true), rawTotal: Number(sp.rawTotal) || 0, total: Number(sp.total) || 0, hasSnapshot: !!ptnRes }),
        srcBal: (ptnRes && ptnRes.bal && ptnRes.bal.src) || null, transitBal: (sp && sp.transit) || null,
        alloclog: Array.isArray(allocLogRaw) ? allocLogRaw.slice(0, 20) : [], allocLogErr: !!(allocLogRaw && allocLogRaw.__err),
      },
    });
  } catch (e) {
    return json({ error: "读取结算台失败：" + String((e && e.message) || e).slice(0, 180) }, (e instanceof StorageError && e.status) || 500);
  }
}

export async function onRequestPost(ctx) {
  const env = ctx.env, parsed = await safeJsonBody(ctx.request, 65536);
  if (!parsed.ok) return json({ error: parsed.error }, 400);
  const body = parsed.body, auth = await requireOwner(env, ctx, ctx.request, body);
  if (!auth.ok) return auth.res;
  const action = String(body.action || "").trim();
  if (!action) return json({ error: "缺少操作类型 action" }, 400);

  if (action === "log_tx") {
    const v = validateTxLogInput(body.tx || body);
    if (!v.ok) return json({ error: v.error }, 400);
    try {
      const ins = await insertTxLog(env, v.value);
      if (!ins.ok) return json({ error: ins.error, conflict: !!ins.conflict, retryable: !!ins.retryable }, ins.status || 422);
      return json({ ok: true, duplicate: !!ins.duplicate, txlog: ins.txlog });
    } catch (e) {
      const status = (e instanceof StorageError && e.status) || 500;
      return json({ error: "记录转账流水失败：" + String((e && e.message) || e).slice(0, 160), retryable: status >= 500 }, status);
    }
  }
  if (!["add", "update", "delete", "pin", "restore_defaults"].includes(action)) return json({ error: "不支持的操作：" + action }, 400);
  const expectedVer = Number(body.expectedVer);
  if (!Number.isInteger(expectedVer) || expectedVer < 1) return json({ error: "缺少有效版本号 expectedVer，请刷新页面后重试" }, 400);

  try {
    const [{ book, readOnly }, dynBl] = await Promise.all([loadOrInitBook(env), loadDynamicBlacklist(env && env.TEAM_KV)]);
    if (readOnly) return json({ error: "强一致数据库（CNH_DB）暂未就绪，当前为只读模式，暂停账户簿修改" }, 503);
    if (book.ver !== expectedVer) return json({ error: "账户簿已在其它窗口/设备更新，已自动为您同步最新版本，请核对后再试", conflict: true, book }, 409);
    const res = applySettleAction(book, action, body.account || body, { dynamicBlacklist: dynBl });
    if (!res.ok) return json({ error: res.error }, res.status || 400);
    const saved = await saveBookCas(env, res.book, expectedVer);
    if (!saved.ok && saved.conflict) {
      const fresh = await loadOrInitBook(env);
      return json({ error: "账户簿发生并发修改，已同步最新版本，请重试", conflict: true, book: fresh.book }, 409);
    }
    return json({ ok: true, book: res.book, account: res.account || null, removed: res.removed || null, added: res.added || 0 });
  } catch (e) {
    return json({ error: "保存账户簿失败：" + String((e && e.message) || e).slice(0, 180) }, (e instanceof StorageError && e.status) || 500);
  }
}
