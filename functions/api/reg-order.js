// 🤖 代注册委托（站长 2026-11-08 定；2026-12-27 深度修复并完成 L2 红蓝联审加固）
//   客户在网页：① 授权 DAI 给机器人钱包 REG（只授权这次的总额）② 用钱包签名委托文字 → POST 到这里
//   机器人（新加坡常驻 reg_daemon.py / reg_bot.py，官方 4 路 RPC 优先 + 本机兜底）：
//     GET ?key= 取待办（每张待办独立记号 ro:p:<id>） → 用客户的授权 transferFrom 收款 → register(名字, 归客户) → POST progress/result 回报
//   钱从头到尾不经过网站；机器人钱包只放 Gas。被抢先的名字不扣钱（先查可用再收款，注册失败原路退）。
// 2026-12-27 加固要点：
//   ① 通知与实时进度切至 https://svc.ailgns.dev/regbot/*（绕开 rpc.ailgns.dev WAF 403）
//   ② 严格 fail-closed：cancel 与冷单自动作废必须获得机器人 SLOCK 明确确认（HTTP 200 ok:true）并重读 KV 复核 isUnstarted 后才改终态，通信异常绝不误报「未扣款」
//   ③ GET ?a= 保持纯只读不触发外部 botCancel；GET ?key= 不单方面盲作废，统一交由机器人持本地锁调用 POST action:"expire"
//   ④ 单次 kv.put 原子结单（杜绝末批同键双写 429）、终态仍幂等合并迟到的链上成功域名、严格配对 fail/failn 且 result 自动补齐未执行项
//   ⑤ 支持每单唯一 nonce 签名模板（向下兼容旧缓存页无 nonce 模板）+ 归一化签名哈希 ro:sig:<hash> 一次性消费防 48h 重放且彻底修复撤单后同批重下被误吞
const MAX_NAMES = 2000; // 一张委托最多多少个名字（= 1 万 DAI）
import { recoverAddress } from "../../lib/evmsig.js";
import { pushInbox } from "../../lib/inbox.js";
import { bjDay } from "../../lib/stats.js";
import { bell } from "../../lib/bell.js";

const isAddr = (a) => /^0x[0-9a-f]{40}$/.test(a || "");
const isId = (s) => /^[0-9a-z]{6,24}$/.test(s || "");
const isNonce = (s) => /^[0-9a-zA-Z_-]{8,32}$/.test(s || "");
const chars = (s) => Array.from(s).length, cn = (s) => /[\u4e00-\u9fff]/.test(s);
const valid = (s) => { const n = chars(s); return /^[a-z0-9\u4e00-\u9fff-]+$/.test(s) && n >= (cn(s) ? 2 : 3) && n <= 32 && s[0] !== "-" && s[s.length - 1] !== "-"; };
const yearPrice = (s) => { const n = chars(s); return cn(s) ? (n === 2 ? 50 : 5) : n === 3 ? 640 : n === 4 ? 160 : 5; };
const botText = (names, total, a, day, nonce) =>
  "AiLGNS 代注册委托\n请机器人帮我注册（各 1 年，DAI 付款）：" + names.join("、") + "\n共 " + total + " DAI\n我的地址：" + a + "\n日期：" + day + (nonce ? "\n委托编号：" + nonce : "");
const cancelBotText = (id, a, day) =>
  "AiLGNS 取消代注册委托\n我要取消尚未开工的代注册排队委托：" + id + "\n我的地址：" + a + "\n日期：" + day;
const json = (o, st) => Response.json(o, { status: st || 200, headers: { "cache-control": "no-store" } });

const PEND = "ro:pend", MARK = "ro:p:", SIG_PFX = "ro:sig:";
const RO_EMPTY_CK = new Request("https://ailgns.dev/__ro_empty_v1");
async function roEmptyCache() {
  try { return typeof caches !== "undefined" && typeof caches.open === "function" ? await caches.open("ailgns-q-empty") : null; } catch (e) { return null; }
}
const TTL = 30 * 86400, SIG_TTL = 3 * 86400;
const HEAL = 45e3;
const COLD_EXPIRE_MS = 20 * 60 * 1000; // 未开工冷单统一 20 分钟阈值
const MAX_ACTIVE_PER_WALLET = 5;
const BOT_BASE = "https://svc.ailgns.dev/regbot";
const KICK = BOT_BASE + "/kick?";

const enc = new TextEncoder();
async function sha256Bytes(s) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(String(s || ""))));
}
async function sha256Hex(s) {
  return [...(await sha256Bytes(s))].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function timingSafeEq(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || !a || !b) return false;
  const [ua, ub] = await Promise.all([sha256Bytes(a), sha256Bytes(b)]);
  if (typeof crypto.subtle.timingSafeEqual === "function") return crypto.subtle.timingSafeEqual(ua, ub);
  let diff = 0;
  for (let i = 0; i < ua.length; i++) diff |= ua[i] ^ ub[i];
  return diff === 0;
}
async function keyOk(env, k) {
  if (!k || typeof k !== "string") return false;
  for (const field of ["REGBOT_KEY", "FEEDBACK_KEY", "BACKUP_KEY"]) {
    if (env && env[field] && (await timingSafeEq(k, env[field]))) return true;
  }
  return false;
}
function botSecretCandidates(env) {
  const out = [];
  for (const field of ["REGBOT_KEY", "FEEDBACK_KEY", "BACKUP_KEY"]) {
    const v = env && env[field];
    if (typeof v === "string" && v && !out.includes(v)) out.push(v);
  }
  return out;
}
function normalizeSig(sig) {
  const raw = String(sig || "").trim().toLowerCase().replace(/^0x/, "");
  if (!/^[0-9a-f]{130}$/.test(raw)) return raw;
  let v = parseInt(raw.slice(128), 16);
  if (v >= 27) v -= 27;
  return raw.slice(0, 128) + (v & 1).toString(16).padStart(2, "0");
}
function genOrderId() {
  const b = new Uint8Array(4);
  crypto.getRandomValues(b);
  let suffix = "";
  const alpha = "0123456789abcdefghijklmnopqrstuvwxyz";
  for (let i = 0; i < 4; i++) suffix += alpha[b[i] % 36];
  return Date.now().toString(36) + suffix;
}
function idAgeMs(id) {
  if (!isId(id) || id.length < 10) return Infinity;
  const ts = parseInt(id.slice(0, -4), 36);
  return Number.isFinite(ts) && ts > 0 ? Math.max(0, Date.now() - ts) : Infinity;
}
function isUnstarted(o) {
  return !!o &&
    o.state === "pending" &&
    !(o.done && o.done.length) &&
    !(o.fail && o.fail.length) &&
    !(o.failn && o.failn.length) &&
    !o.startedAt &&
    (!Array.isArray(o.todo) || o.todo.length === (o.names || []).length);
}
const withTimeout = (ms) => (typeof AbortSignal !== "undefined" && AbortSignal.timeout ? { signal: AbortSignal.timeout(ms) } : {});
const kick = (q) => fetch(KICK + q, Object.assign({ method: "POST" }, withTimeout(4000))).catch(() => {});

async function botCancel(env, id, timeoutMs = 4000) {
  const keys = botSecretCandidates(env);
  if (!keys.length) return { reachable: false, ok: false, status: 0, state: "" };
  let last = { reachable: false, ok: false, status: 0, state: "" };
  for (const k of keys) {
    try {
      const r = await fetch(BOT_BASE + "/cancel?id=" + encodeURIComponent(id), Object.assign({
        method: "POST",
        headers: { "X-Regbot-Key": k },
      }, withTimeout(timeoutMs)));
      let j = {};
      try { j = await r.json(); } catch (e) {}
      last = { reachable: true, ok: r.ok && !!j.ok, status: r.status, state: String(j.state || "") };
      if (last.ok || last.status === 409) return last;
      if (last.status !== 401 && last.status !== 403) return last; // 非口令错配不再重复打
    } catch (e) {
      return { reachable: false, ok: false, status: 0, state: "" };
    }
  }
  return last;
}

async function removeFromPend(kv, id) {
  try {
    await kv.delete(MARK + id);
    const old = (await kv.get(PEND, "json")) || [];
    if (old.includes(id)) await kv.put(PEND, JSON.stringify(old.filter((x) => x !== id)));
  } catch (e) {}
}

// 严格 fail-closed 的冷单过期：必须先获机器人 SLOCK 明确摘单确认（200 ok:true），再重读 KV 复核 isUnstarted 后才落库
async function maybeAutoExpire(kv, o, env, timeoutMs = 1800) {
  if (!isUnstarted(o) || !o.t || Date.now() - o.t <= COLD_EXPIRE_MS) return false;
  const bc = await botCancel(env, o.id, timeoutMs);
  if (!(bc.reachable && bc.ok)) return false;
  const fresh = await kv.get("ro:" + o.id, "json");
  if (!isUnstarted(fresh) || !fresh.t || Date.now() - fresh.t <= COLD_EXPIRE_MS) return false;
  fresh.state = "expired";
  fresh.doneAt = Date.now();
  fresh.reason = "排队超过 20 分钟自动作废（未扣款）";
  await kv.put("ro:" + fresh.id, JSON.stringify(fresh), { expirationTtl: TTL });
  await removeFromPend(kv, fresh.id);
  Object.assign(o, fresh);
  const txt = "⏰ 代注册委托已自动作废（排队超过 20 分钟未开工，未扣任何 DAI）：共 " + (fresh.names || []).length + " 个名字。如需注册请重新发起。";
  try { await pushInbox(kv, fresh.a, "sys", txt, "#/fast"); } catch (e) {}
  return true;
}

function activeSummary(act) {
  const names = Array.isArray(act.names) ? act.names : [];
  const left = Array.isArray(act.todo) ? act.todo.length : Math.max(0, names.length - (act.done || []).length);
  return {
    id: act.id,
    total: Number(act.total) || 0,
    totalCount: names.length,
    doneCount: (act.done || []).length,
    left,
    t: act.t || 0,
  };
}

// 统一按原始 o.names 集合幂等归集 done / fail / failn，保持 string[] 契约且绝不丢弃迟到的已上链成功域名
function mergeOrderResults(o, inDone, inFail, inFailn) {
  const orig = Array.isArray(o.names) ? o.names : [];
  const origSet = new Set(orig);
  const doneSet = new Set((Array.isArray(o.done) ? o.done : []).filter((n) => origSet.has(n)));
  const failMap = new Map();

  // 先还原历史 failn 与 fail 的映射关系
  const prevFailn = Array.isArray(o.failn) ? o.failn : [];
  const prevFail = Array.isArray(o.fail) ? o.fail : [];
  const unmatchedPrevFail = [];
  prevFailn.forEach((fn, idx) => {
    if (origSet.has(fn) && !doneSet.has(fn)) {
      const txt = typeof prevFail[idx] === "string" && prevFail[idx] ? prevFail[idx] : fn + "（未成功，没扣钱）";
      failMap.set(fn, txt);
    }
  });
  prevFail.forEach((f) => {
    if (typeof f !== "string" || !f) return;
    const matched = orig.find((n) => f === n || f.startsWith(n + "（") || f.startsWith(n + "("));
    if (matched) {
      if (!doneSet.has(matched) && !failMap.has(matched)) failMap.set(matched, f);
    } else if (!unmatchedPrevFail.includes(f)) {
      unmatchedPrevFail.push(f);
    }
  });

  let changed = false;
  // 合并本次成功（成功优先，覆盖旧失败记录）
  for (const n of inDone) {
    if (origSet.has(n)) {
      if (!doneSet.has(n)) { doneSet.add(n); changed = true; }
      if (failMap.delete(n)) changed = true;
    }
  }
  // 合并本次失败：优先按 failn[idx] 与 fail[idx] 严格配对；若缺失配对文案则自动补齐，确保每个离开 todo 的名字均有明确记录
  const usedFailIdx = new Set();
  for (let i = 0; i < inFailn.length; i++) {
    const fn = inFailn[i];
    if (!origSet.has(fn) || doneSet.has(fn)) continue;
    let txt = "";
    if (typeof inFail[i] === "string" && inFail[i] && (inFail[i] === fn || inFail[i].startsWith(fn + "（") || inFail[i].startsWith(fn + "("))) {
      txt = inFail[i];
      usedFailIdx.add(i);
    } else {
      const foundIdx = inFail.findIndex((f, j) => !usedFailIdx.has(j) && typeof f === "string" && (f === fn || f.startsWith(fn + "（") || f.startsWith(fn + "(")));
      if (foundIdx >= 0) {
        txt = inFail[foundIdx];
        usedFailIdx.add(foundIdx);
      } else if (typeof inFail[i] === "string" && inFail[i] && inFail.length === inFailn.length) {
        txt = fn + "（" + inFail[i] + "）";
        usedFailIdx.add(i);
      } else {
        txt = fn + "（未成功，没扣钱）";
      }
    }
    if (failMap.get(fn) !== txt) { failMap.set(fn, txt); changed = true; }
  }
  // 兼容仅传 inFail（如 action:"result"）的场景：提取带域名前缀的失败项
  for (let j = 0; j < inFail.length; j++) {
    if (usedFailIdx.has(j)) continue;
    const f = inFail[j];
    if (typeof f !== "string" || !f) continue;
    const matched = orig.find((n) => f === n || f.startsWith(n + "（") || f.startsWith(n + "("));
    if (matched) {
      if (!doneSet.has(matched) && failMap.get(matched) !== f) { failMap.set(matched, f); changed = true; }
    } else if (!unmatchedPrevFail.includes(f)) {
      unmatchedPrevFail.push(f);
      changed = true;
    }
  }

  const nextDone = orig.filter((n) => doneSet.has(n));
  const nextFailn = orig.filter((n) => !doneSet.has(n) && failMap.has(n));
  const nextFail = nextFailn.map((n) => failMap.get(n)).concat(unmatchedPrevFail);
  const nextTodo = orig.filter((n) => !doneSet.has(n) && !failMap.has(n));

  o.done = nextDone;
  o.failn = nextFailn;
  o.fail = nextFail;
  o.todo = nextTodo;
  return changed;
}

function buildDoneInboxText(o) {
  const done = o.done || [], fail = o.fail || [];
  return "🤖 代注册完成：成功 " + done.length + " 个" +
    (done.length ? "（" + done.slice(0, 20).map((n) => n + ".ailgns").join("、") + (done.length > 20 ? " 等 " + done.length + " 个" : "") + "）" : "") +
    (fail.length ? "；没成功 " + fail.length + " 个：" + fail.slice(0, 20).join("、") + "（没成功的不扣钱）" : "") +
    "。名字已在你钱包里。";
}

async function finalizeAndNotify(kv, o) {
  const shouldNotify = !o.notified;
  o.state = "done";
  o.doneAt = o.doneAt || Date.now();
  o.notified = true;
  await kv.put("ro:" + o.id, JSON.stringify(o), { expirationTtl: TTL });
  await removeFromPend(kv, o.id);
  if (shouldNotify) {
    try { await pushInbox(kv, o.a, "sys", buildDoneInboxText(o), "#/names/" + o.a); } catch (e) {}
  }
}

export async function onRequestGet(ctx) {
  const kv = ctx.env.TEAM_KV; if (!kv) return json({ error: "no kv" }, 503);
  const u = new URL(ctx.request.url), a = String(u.searchParams.get("a") || "").toLowerCase(), key = u.searchParams.get("key");
  if (key) {
    if (!(await keyOk(ctx.env, key))) return json({ error: "forbidden" }, 403);
    bell(ctx); // 🔔 机器人每几秒来一次，顺手当整点闹钟（债券自动领）
    const one = String(u.searchParams.get("id") || "");
    if (one) { // 只取这一张（any=1 时返回原始 order 状态供机器人收款前复核）
      if (!isId(one)) return json({ list: [], order: null });
      const o = await kv.get("ro:" + one, "json");
      const list = o && o.state === "pending" ? [Object.assign({}, o, { names: Array.isArray(o.todo) ? o.todo : o.names })] : [];
      if (u.searchParams.get("any") === "1") return json({ order: o || null, list });
      return json({ list });
    }
    const qCache = !u.searchParams.get("fresh") ? await roEmptyCache() : null;
    if (qCache) {
      try { if (await qCache.match(RO_EMPTY_CK)) return json({ list: [] }); } catch (e) {}
    }
    const legacy = (await kv.get(PEND, "json")) || [], marks = [];
    let cur = null;
    do { const r = await kv.list({ prefix: MARK, cursor: cur || undefined, limit: 1000 }); r.keys.forEach((k) => marks.push(k.name.slice(MARK.length))); cur = r.list_complete ? null : r.cursor; } while (cur && marks.length < 5000);
    const ids = [...new Set(legacy.concat(marks))].sort(), list = [], gone = [];
    for (const id of ids) {
      if (list.length >= 20) break;
      const o = await kv.get("ro:" + id, "json");
      if (o && o.state === "pending") {
        // 自动收尾历史残留的「state=pending 且 todo 为空」卡死单
        if (Array.isArray(o.todo) && o.todo.length === 0) {
          await finalizeAndNotify(kv, o);
          gone.push(id);
          continue;
        }
        // 不在此处用 checkBot=false 盲作废：直接交给单线程/持锁的机器人本身核对后调用 POST action:"expire"
        list.push(Object.assign({}, o, { names: Array.isArray(o.todo) ? o.todo : o.names }));
      } else if (o) {
        gone.push(id); // 明确为 done / cancelled / expired 才清理标记
      } else if (idAgeMs(id) > 5 * 60 * 1000) {
        gone.push(id); // 超过 5 分钟仍读不到订单才清理孤儿标记，防刚下单 KV 传播延迟被误删
      }
    }
    for (const id of gone) if (marks.includes(id)) await kv.delete(MARK + id);
    const left = legacy.filter((id) => !gone.includes(id));
    if (left.length !== legacy.length) await kv.put(PEND, JSON.stringify(left));
    if (qCache && list.length === 0 && gone.length === 0) {
      ctx.waitUntil(qCache.put(RO_EMPTY_CK, new Response("1", { headers: { "cache-control": "public, max-age=25" } })).catch(() => {}));
    }
    return json({ list });
  }
  if (!isAddr(a)) return json({ error: "bad addr" }, 400);
  // GET ?a= 保持轻量纯查询，严禁无鉴权发起外部 botCancel 放大请求
  const ids = (await kv.get("ro:a:" + a, "json")) || [];
  const rawList = await Promise.all(ids.slice(-10).map((id) => kv.get("ro:" + id, "json")));
  const list = rawList.filter(Boolean);
  for (const o of list) {
    if (o.state === "pending" && Array.isArray(o.todo) && o.todo.length === 0) {
      try { await finalizeAndNotify(kv, o); } catch (e) {}
      continue;
    }
    // 仅对未超龄的 pending 订单补齐丢失的 MARK（绝不复活已取消/已作废单）
    if (o.state === "pending" && Date.now() - (o.t || 0) > HEAL && (!isUnstarted(o) || Date.now() - (o.t || 0) <= COLD_EXPIRE_MS)) {
      try { if (!(await kv.get(MARK + o.id))) { await kv.put(MARK + o.id, "1", { expirationTtl: TTL }); ctx.waitUntil(roEmptyCache().then((c) => c && c.delete(RO_EMPTY_CK)).catch(() => {})); } } catch (e) {}
    }
  }
  return json({ list: list.reverse() });
}

export async function onRequestPost(ctx) {
  const kv = ctx.env.TEAM_KV; if (!kv) return json({ error: "no kv" }, 503);
  let b = {};
  try {
    const parsed = await ctx.request.json();
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) b = parsed;
  } catch (e) {}

  if (b.action === "progress") {
    if (!(await keyOk(ctx.env, b.key))) return json({ error: "forbidden" }, 403);
    bell(ctx); // 正忙着注册的时候，报进度也算来过一次
    const id = String(b.id || "");
    if (!isId(id)) return json({ error: "bad id" }, 400);
    const o = await kv.get("ro:" + id, "json"); if (!o) return json({ error: "no order" }, 404);
    const done = (Array.isArray(b.done) ? b.done : []).map(String);
    const fail = (Array.isArray(b.fail) ? b.fail : []).map(String);
    const failn = (Array.isArray(b.failn) ? b.failn : []).map(String);
    const changed = mergeOrderResults(o, done, fail, failn);
    if (done.length || fail.length || failn.length) o.startedAt = o.startedAt || Date.now();

    // 已终结（done）订单收到迟到的真实链上结果：仍幂等并入 done/fail 绝不丢弃已注册域名
    if (o.state === "done") {
      if (changed) await kv.put("ro:" + o.id, JSON.stringify(o), { expirationTtl: TTL });
      return json({ ok: true, left: 0 });
    }
    // 若极罕见与 cancelled/expired 撞车但链上实际已有成功/失败进展：不提前清空 todo，持续归集后续批次直至全部落账再结单
    if (o.state !== "pending") {
      if (!done.length && !fail.length && !failn.length) return json({ ok: true, left: 0 });
      o.raced = true;
      if (o.todo.length > 0) {
        await kv.put("ro:" + o.id, JSON.stringify(o), { expirationTtl: TTL });
        return json({ ok: true, left: o.todo.length });
      }
      await finalizeAndNotify(kv, o);
      return json({ ok: true, left: 0 });
    }
    // 正常 pending 订单：仍有剩余则单次写入；末批 todo 归零则在同一次 kv.put 中直接结单（杜绝同键双写 429）
    if (o.todo.length > 0) {
      await kv.put("ro:" + o.id, JSON.stringify(o), { expirationTtl: TTL });
      return json({ ok: true, left: o.todo.length });
    }
    await finalizeAndNotify(kv, o);
    return json({ ok: true, left: 0 });
  }

  if (b.action === "result") {
    if (!(await keyOk(ctx.env, b.key))) return json({ error: "forbidden" }, 403);
    const id = String(b.id || "");
    if (!isId(id)) return json({ error: "bad id" }, 400);
    const o = await kv.get("ro:" + id, "json"); if (!o) return json({ error: "no order" }, 404);
    const inDone = (Array.isArray(b.done) ? b.done : []).map(String);
    const inFail = (Array.isArray(b.fail) ? b.fail : []).map(String);
    const inFailn = (Array.isArray(b.failn) ? b.failn : []).map(String);
    mergeOrderResults(o, inDone, inFail, inFailn);
    // 显式终结时，若仍有未交代的名字，逐一补记「未执行/已终止，没扣钱」后再清空 todo 结单（既保账目完整，又防机器人死循环）
    if (o.todo && o.todo.length > 0) {
      const rem = o.todo.slice();
      mergeOrderResults(o, [], rem.map((n) => n + "（未执行/已终止，没扣钱）"), rem);
    }
    await finalizeAndNotify(kv, o);
    return json({ ok: true });
  }

  if (b.action === "expire") {
    if (!(await keyOk(ctx.env, b.key))) return json({ error: "forbidden" }, 403);
    const id = String(b.id || "");
    if (!isId(id)) return json({ error: "bad id" }, 400);
    const o = await kv.get("ro:" + id, "json"); if (!o) return json({ error: "no order" }, 404);
    if (o.state === "expired") return json({ ok: true, state: "expired", already: true });
    if (!isUnstarted(o)) return json({ ok: false, state: o.state, error: "not unstarted pending" }, 409);
    if (!o.t || Date.now() - o.t < COLD_EXPIRE_MS) return json({ ok: false, error: "too fresh" }, 400);
    o.state = "expired";
    o.doneAt = Date.now();
    o.reason = String(b.reason || "排队超过 20 分钟自动作废（未扣款）").slice(0, 200);
    await kv.put("ro:" + o.id, JSON.stringify(o), { expirationTtl: TTL });
    await removeFromPend(kv, o.id);
    const txt = "⏰ 代注册委托已自动作废（" + o.reason + "）：共 " + (o.names || []).length + " 个名字。如需注册请重新发起。";
    try { await pushInbox(kv, o.a, "sys", txt, "#/fast"); } catch (e) {}
    return json({ ok: true, state: "expired" });
  }

  if (b.action === "cancel") {
    const id = String(b.id || ""), a = String(b.a || "").toLowerCase(), day = String(b.day || ""), sig = String(b.sig || "");
    if (!isId(id) || !isAddr(a)) return json({ error: "参数不对" }, 400);
    const today = bjDay(), yday = new Date(Date.parse(today + "T12:00:00+08:00") - 86400e3 + 8 * 3600e3).toISOString().slice(0, 10);
    if (day !== today && day !== yday) return json({ error: "日期不对，请重新签名" }, 400);
    let who = ""; try { who = recoverAddress(cancelBotText(id, a, day), sig); } catch (e) {}
    if (who !== a) return json({ error: "取消签名核对失败：请用下单的钱包签名" }, 400);
    const o = await kv.get("ro:" + id, "json"); if (!o) return json({ error: "找不到这笔委托" }, 404);
    if (String(o.a || "").toLowerCase() !== a) return json({ error: "不是你的委托" }, 403);
    if (o.state === "cancelled" || o.state === "expired") return json({ ok: true, id, state: o.state, already: true });
    if (!isUnstarted(o)) return json({ error: "机器人已经开始上链注册，不能中途取消；已成功的域名有效，未成功的不扣钱", state: o.state }, 409);

    // 严格 fail-closed：必须拿到机器人 SLOCK 明确摘单落墓碑（200 ok:true）才能确认取消，绝不超时放行误报未扣款
    const bc = await botCancel(ctx.env, id, 4000);
    if (bc.reachable && bc.status === 409) {
      return json({ error: "机器人刚刚已开始注册这笔委托，请等待几秒查看实时进度", state: bc.state || "working" }, 409);
    }
    if (!(bc.reachable && bc.ok)) {
      return json({ error: "暂时无法连接机器人确认未扣款状态，为防误判暂不可取消；机器人恢复后排队超 20 分钟未开工的委托会自动作废不扣款，或请 5 秒后重试" }, 503);
    }
    // await botCancel 之后重读 KV 复核 isUnstarted，防止旧快照覆盖期间落库的 progress
    const fresh = await kv.get("ro:" + id, "json");
    if (!fresh) return json({ error: "找不到这笔委托" }, 404);
    if (fresh.state === "cancelled" || fresh.state === "expired") return json({ ok: true, id, state: fresh.state, already: true });
    if (!isUnstarted(fresh)) {
      return json({ error: "机器人刚刚已开始注册这笔委托，请等待几秒查看实时进度", state: fresh.state }, 409);
    }
    fresh.state = "cancelled";
    fresh.doneAt = Date.now();
    fresh.reason = "客户主动取消排队（未扣款）";
    await kv.put("ro:" + fresh.id, JSON.stringify(fresh), { expirationTtl: TTL });
    await removeFromPend(kv, fresh.id);
    return json({ ok: true, id, state: "cancelled", syncedBot: true });
  }

  // 默认 POST：创建新代注册委托
  const a = String(b.a || "").toLowerCase(), day = String(b.day || ""), sig = String(b.sig || "");
  const nonce = typeof b.nonce === "string" && b.nonce ? b.nonce.trim() : "";
  if (nonce && !isNonce(nonce)) return json({ error: "委托编号格式不对，请重试" }, 400);
  if (!isAddr(a)) return json({ error: "地址不对" }, 400);
  const names = [...new Set((Array.isArray(b.names) ? b.names : []).map((s) => String(s || "").trim().toLowerCase()))];
  if (!names.length || names.length > MAX_NAMES || names.some((n) => !valid(n))) return json({ error: "名字不合规或超过 " + MAX_NAMES + " 个" }, 400);
  const today = bjDay(), yday = new Date(Date.parse(today + "T12:00:00+08:00") - 86400e3 + 8 * 3600e3).toISOString().slice(0, 10);
  if (day !== today && day !== yday) return json({ error: "日期不对，请重新签名" }, 400);
  const total = names.reduce((s, n) => s + yearPrice(n), 0);
  let who = ""; try { who = recoverAddress(botText(names, total, a, day, nonce), sig); } catch (e) {}
  if (who !== a) return json({ error: "签名核对失败：请用付款的钱包签名" }, 400);

  const normSig = normalizeSig(sig);
  const sigHash = (await sha256Hex(a + ":" + day + ":" + (nonce || "legacy") + ":" + normSig)).slice(0, 32);

  // ① 一次性签名索引防重放与网络重试幂等（覆盖 3 天，包含 today+yday 全部有效期）
  const prevBySig = await kv.get(SIG_PFX + sigHash, "json");
  if (prevBySig && isId(prevBySig.id)) {
    const ex = await kv.get("ro:" + prevBySig.id, "json");
    if (ex) {
      if (ex.state === "pending" || (ex.state === "done" && !(ex.fail && ex.fail.length) && ex.t && Date.now() - ex.t < 60000)) {
        return json({ id: ex.id, total: ex.total, dedup: true });
      }
      // 带 nonce 的签名一旦取消/过期/结单即永久失效，杜绝 48h 重放攻击；未带 nonce 的旧缓存页允许用户撤单后重下同批名字
      if (nonce) {
        return json({ error: "该委托签名已使用或已作废，请重新点击按钮生成新签名" }, 409);
      }
    }
  }

  const mine = (await kv.get("ro:a:" + a, "json")) || [];
  const recent = (await Promise.all(mine.slice(-10).map((id) => kv.get("ro:" + id, "json")))).filter(Boolean);
  let expChecked = 0;
  for (const r0 of recent) {
    if (r0.state === "pending" && Array.isArray(r0.todo) && r0.todo.length === 0) {
      try { await finalizeAndNotify(kv, r0); } catch (e) {}
      continue;
    }
    if (expChecked < 1 && isUnstarted(r0) && r0.t && Date.now() - r0.t > COLD_EXPIRE_MS) {
      expChecked++;
      try { await maybeAutoExpire(kv, r0, ctx.env, 1800); } catch (e) {}
    }
  }
  // 兼容旧单无 ro:sig:<hash> 时的 pending 去重（严禁把 cancelled / expired / 失败单当 dedup 返回）
  const dup = recent.find((x) =>
    x && x.sigHash === sigHash && x.day === day &&
    Array.isArray(x.names) && x.names.length === names.length &&
    x.names.every((n, i) => n === names[i]) &&
    (x.state === "pending" || (x.state === "done" && !(x.fail && x.fail.length) && x.t && Date.now() - x.t < 60000))
  );
  if (dup) return json({ id: dup.id, total: dup.total, dedup: true });

  // ② 防叠单硬拦截：同一钱包已有排队中委托时，默认拒绝重下并返回现有委托
  const activeList = recent.filter((x) => x && x.state === "pending");
  if (activeList.length > 0 && !b.allowStack) {
    const act = activeList[activeList.length - 1];
    return json({
      error: "你还有一笔正在排队的代注册委托，请先等它完成或点取消排队后再下新单，避免重复扣款",
      conflict: true,
      active: activeSummary(act),
    }, 409);
  }
  if (activeList.length >= MAX_ACTIVE_PER_WALLET) {
    return json({ error: "当前排队中的委托已达上限（" + MAX_ACTIVE_PER_WALLET + " 笔），请先等待完成或取消后再下新单" }, 429);
  }

  const id = genOrderId();
  const o = { id, a, names, total, t: Date.now(), day, state: "pending", done: [], fail: [], failn: [], sigHash, nonce: nonce || undefined };
  // 安全写入顺序：先订单主记录与一次性签名键 → 再重读合并钱包索引 → 最后写待办标记（避免留下机器人可执行但客户历史查不到的孤儿单）
  await kv.put("ro:" + id, JSON.stringify(o), { expirationTtl: TTL });
  await kv.put(SIG_PFX + sigHash, JSON.stringify({ id, t: o.t }), { expirationTtl: SIG_TTL });
  const freshMine = (await kv.get("ro:a:" + a, "json")) || [];
  if (!freshMine.includes(id)) freshMine.push(id);
  await kv.put("ro:a:" + a, JSON.stringify(freshMine.slice(-50)), { expirationTtl: TTL });
  await kv.put(MARK + id, "1", { expirationTtl: TTL });
  ctx.waitUntil(roEmptyCache().then((c) => c && c.delete(RO_EMPTY_CK)).catch(() => {}));
  ctx.waitUntil(kick("id=" + id));
  return json({ id, total });
}
