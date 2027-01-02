// 🤖 代烧委托（站长 2026-11-14 定；2026-12-27 切至 svc.ailgns.dev 并完成 L2 红蓝联审全量加固）
//   客户在销毁页：① 在域名合约上把名字的操作权授给代注册机器人钱包 REG（setApprovalForAll）② 钱包签名委托文字 → POST 到这里
//   机器人（新加坡常驻 burn_bot.py）：GET ?key= 取待办 → 自己再核一遍签名 → 只把委托清单里、还在客户钱包里的名字转进黑洞 → POST progress 回报
// 2026-12-27 加固要点：
//   ① 通知接口切至 https://svc.ailgns.dev/regbot/kick?burn=1，口令比对升级为常量时间 timingSafeEq
//   ② 待办队列改用独立每单标记 bo:p:<id>（兼容迁移老队列 bo:pend 且保留未扫描队尾，彻底消除 >10 笔截断丢单、slice(-50) 静默丢单与并发覆盖）
//   ③ progress 校验 id 格式、阻断已终结订单被迟到旧进度回退、强制 done 单调递增、先持久化 bo:<id> 终态再清理待办并发站内信
//   ④ 下单遇已有 pending 委托时严格比对 n 与 keep：参数一致幂等返回 exists:true，参数不同（例如已更换主名字）返回 409 防止误烧新主名
import { recoverAddress } from "../../lib/evmsig.js";
import { pushInbox } from "../../lib/inbox.js";
import { bjDay } from "../../lib/stats.js";
import { payState, needCount, burnedCount, primaryName, burnCheck, jpNewOnly, drawBlk } from "../../lib/oracle.js";
import { bell } from "../../lib/bell.js";

const isAddr = (a) => /^0x[0-9a-f]{40}$/.test(a || "");
const isId = (s) => /^[0-9a-z]{6,24}$/.test(s || "");
const burnText = (n, keep, a, day) => "AiLGNS 代销毁委托\n请机器人把我钱包里的 " + n + " 个 .ailgns 名字转进黑洞地址（永久销毁，拿不回来），用来领取预言家大奖。\n不动的名字：" + (keep ? keep + ".ailgns" : "无") + "\n我的地址：" + a + "\n日期：" + day;
const json = (o, st) => Response.json(o, { status: st || 200, headers: { "cache-control": "no-store" } });
const PEND = "bo:pend", BMARK = "bo:p:", TTL = 14 * 86400, MAX_AGE = 2 * 86400e3, MAX_N = 3000, MAX_QUEUE = 50, HEAL = 45e3;
const BO_EMPTY_CK = new Request("https://ailgns.dev/__bo_empty_v1");
async function boEmptyCache() {
  try { return typeof caches !== "undefined" && typeof caches.open === "function" ? await caches.open("ailgns-q-empty") : null; } catch (e) { return null; }
}
const pub = (o) => ({ id: o.id, a: o.a, n: o.n, keep: o.keep, t: o.t, state: o.state, done: o.done || 0, fail: o.fail || 0, note: o.note || "", doneAt: o.doneAt || 0 });

const enc = new TextEncoder();
async function timingSafeEq(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || !a || !b) return false;
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(a)),
    crypto.subtle.digest("SHA-256", enc.encode(b)),
  ]);
  const ua = new Uint8Array(ha), ub = new Uint8Array(hb);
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
const kickBurn = () => fetch("https://svc.ailgns.dev/regbot/kick?burn=1", Object.assign({ method: "POST" }, typeof AbortSignal !== "undefined" && AbortSignal.timeout ? { signal: AbortSignal.timeout(4000) } : {})).catch(() => {});

async function clearBurnQueue(kv, id) {
  try {
    await kv.delete(BMARK + id);
    const old = (await kv.get(PEND, "json")) || [];
    if (old.includes(id)) await kv.put(PEND, JSON.stringify(old.filter((x) => x !== id)));
  } catch (e) {}
}

export async function onRequestGet(ctx) {
  const kv = ctx.env.TEAM_KV; if (!kv) return json({ error: "no kv" }, 503);
  const u = new URL(ctx.request.url), a = String(u.searchParams.get("a") || "").toLowerCase(), key = u.searchParams.get("key");
  if (key) {
    if (!(await keyOk(ctx.env, key))) return json({ error: "forbidden" }, 403);
    bell(ctx); // 🔔 机器人每分钟来看一次，顺手当整点闹钟（债券自动领）
    const qCache = !u.searchParams.get("fresh") ? await boEmptyCache() : null;
    if (qCache) {
      try { if (await qCache.match(BO_EMPTY_CK)) return json({ list: [] }); } catch (e) {}
    }
    const legacy = (await kv.get(PEND, "json")) || [], marks = [];
    let cur = null;
    do { const r = await kv.list({ prefix: BMARK, cursor: cur || undefined, limit: 1000 }); r.keys.forEach((k) => marks.push(k.name.slice(BMARK.length))); cur = r.list_complete ? null : r.cursor; } while (cur && marks.length < 1000);
    const ids = [...new Set(legacy.concat(marks))].sort(), list = [], gone = [];
    for (const id of ids) {
      if (list.length >= 10) break; // 仅扫描前 10 笔有效待办，未扫描的队尾绝不删去！
      const o = await kv.get("bo:" + id, "json");
      if (!o) {
        if (idAgeMs(id) > 5 * 60 * 1000) gone.push(id);
        continue;
      }
      if (o.state !== "pending") { gone.push(id); continue; }
      if (Date.now() - o.t > MAX_AGE) {
        o.state = "expired"; o.note = "超过 2 天没烧完，委托作废"; o.doneAt = Date.now();
        await kv.put("bo:" + id, JSON.stringify(o), { expirationTtl: TTL });
        gone.push(id);
        continue;
      }
      list.push(o);
    }
    for (const id of gone) if (marks.includes(id)) await kv.delete(BMARK + id);
    const nextLegacy = legacy.filter((id) => !gone.includes(id));
    if (nextLegacy.length !== legacy.length) await kv.put(PEND, JSON.stringify(nextLegacy));
    if (qCache && list.length === 0 && gone.length === 0) {
      ctx.waitUntil(qCache.put(BO_EMPTY_CK, new Response("1", { headers: { "cache-control": "public, max-age=25" } })).catch(() => {}));
    }
    return json({ list });
  }
  if (!isAddr(a)) return json({ error: "bad addr" }, 400);
  const id = await kv.get("bo:a:" + a), o = id ? await kv.get("bo:" + id, "json") : null;
  if (o && o.state === "pending" && Date.now() - (o.t || 0) > HEAL && Date.now() - (o.t || 0) < MAX_AGE) {
    try { if (!(await kv.get(BMARK + o.id))) { await kv.put(BMARK + o.id, "1", { expirationTtl: TTL }); ctx.waitUntil(boEmptyCache().then((c) => c && c.delete(BO_EMPTY_CK)).catch(() => {})); } } catch (e) {}
  }
  return json({ order: o ? pub(o) : null });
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
    bell(ctx); // 正忙着代烧的时候，报进度也算来过一次
    const id = String(b.id || "");
    if (!isId(id)) return json({ error: "bad id" }, 400);
    const o = await kv.get("bo:" + id, "json"); if (!o) return json({ error: "no order" }, 404);
    // 已终结（done / expired）的代烧单拒绝旧进度覆盖，确保不可逆销毁账目永不回退
    if (o.state !== "pending") return json({ ok: true, state: o.state, done: o.done || 0 });
    if (Number.isFinite(b.done)) {
      const nextDone = Math.max(0, Math.min(o.n, Math.floor(b.done)));
      o.done = Math.max(o.done || 0, nextDone); // 单调不减
    }
    if (Number.isFinite(b.fail)) {
      const nextFail = Math.max(0, Math.min(o.n * 5, Math.floor(b.fail)));
      o.fail = Math.max(o.fail || 0, nextFail);
    }
    if (Number.isFinite(b.blk0) && !o.blk0 && b.blk0 > 0) o.blk0 = Math.floor(b.blk0);
    if (typeof b.note === "string") o.note = b.note.slice(0, 200);
    else if (b.state === "done") o.note = "";
    o.seen = Date.now();
    const finishing = b.state === "done";
    const shouldNotify = finishing && !o.notified;
    if (finishing) {
      o.state = "done";
      o.doneAt = o.doneAt || Date.now();
      o.notified = true;
    }
    // 严格先持久化主订单终态，再清理队列与发送站内信（杜绝写失败导致脱离队列且错发通知）
    await kv.put("bo:" + o.id, JSON.stringify(o), { expirationTtl: TTL });
    if (finishing) {
      await clearBurnQueue(kv, o.id);
      if (shouldNotify) {
        const txt = "🤖 机器人代烧完成：已把 " + o.done + " 个名字转进黑洞。" + (o.note ? "（" + o.note + "）" : "") + "\n接下来两件事：① 回销毁页点「取消授权」（收回机器人的操作权）② 必须成功邀请 3 位好友加入 DeBox「Ailgns OTC2群」，把群内 3 人入群记录截图（1～5 张）到预言家页上传，AI 核验通过（或人工复核）后机器人自动发奖。";
        try { await pushInbox(kv, o.a, "sys", txt, "#/genesis"); } catch (e) {}
      }
    }
    return json({ ok: true });
  }

  const a = String(b.a || "").toLowerCase(), day = String(b.day || ""), sig = String(b.sig || ""), n = Math.floor(Number(b.n)), keep = String(b.keep || "").trim().toLowerCase();
  if (!isAddr(a)) return json({ error: "地址不对" }, 400);
  if (!(n >= 1 && n <= MAX_N)) return json({ error: "数量不对" }, 400);
  const today = bjDay(), yday = new Date(Date.parse(today + "T12:00:00+08:00") - 86400e3 + 8 * 3600e3).toISOString().slice(0, 10);
  if (day !== today && day !== yday) return json({ error: "日期不对，请重新签名" }, 400);
  let who = ""; try { who = recoverAddress(burnText(n, keep, a, day), sig); } catch (e) {}
  if (who !== a) return json({ error: "签名核对失败：请用中奖的那个钱包签名" }, 400);

  const old = await kv.get("bo:a:" + a), oo = old ? await kv.get("bo:" + old, "json") : null;
  if (oo && oo.state === "pending" && Date.now() - oo.t < MAX_AGE) {
    if (oo.n === n && String(oo.keep || "") === keep) {
      return json({ id: oo.id, n: oo.n, keep: oo.keep, exists: true }); // 参数完全一致才幂等返回
    }
    return json({
      error: "你已有一笔参数不同的代烧委托正在排队执行（数量 " + oo.n + "、不动名字 " + (oo.keep ? oo.keep + ".ailgns" : "无") + "），请先等待完成或取消链上授权后再重下",
      conflict: true,
      order: pub(oo),
    }, 409);
  }

  // 检查全局活跃代烧队列容量，满载明确返回 429 而不是 slice(-50) 静默丢弃旧单
  const qList = await kv.list({ prefix: BMARK, limit: MAX_QUEUE + 5 });
  if (qList.keys.length >= MAX_QUEUE) {
    return json({ error: "当前代烧排队较满，请稍后再试" }, 429);
  }

  const origin = new URL(ctx.request.url).origin;
  let pays = (await kv.get("or:pay", "json")) || [];
  try {
    pays = (await burnCheck(kv, origin, pays, Date.now())).pays;
  } catch (e) {
    return json({ error: "核对链上已销毁数量失败，请稍后再试" }, 503);
  }
  const jp = pays.filter((x) => x.a === a && (needCount(x) > 1 || jpNewOnly(x)) && payState(x) === "wait")[0];
  if (!jp) return json({ error: "这个钱包没有等着烧名字的大奖，不需要代烧" }, 400);
  const lack = needCount(jp) - burnedCount(jp);
  if (n > lack) return json({ error: "只差 " + lack + " 个了，请刷新页面重新委托" }, 400);
  let prim = null; try { prim = String(await primaryName(a) || ""); } catch (e) {}
  if (prim === null) return json({ error: "读链失败，请稍后再试" }, 503);
  const primLabel = /\.ailgns$/.test(prim) ? prim.replace(/\.ailgns$/, "") : "";
  if (primLabel !== keep) return json({ error: "主名字对不上，请刷新页面重新委托" }, 400);
  const own = await fetch(origin + "/api/name-owned?a=" + a).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (!own || !Array.isArray(own.list)) return json({ error: "读名字清单失败，请稍后再试" }, 503);
  const nw = jpNewOnly(jp), blk0 = nw ? await drawBlk(kv, jp) : 0;
  if (nw && !blk0) return json({ error: "开奖记录暂时读不到，请稍后再试" }, 503);
  const seenIds = new Set();
  const ids = own.list
    .filter((x) => x && /^[0-9a-f]{64}$/.test(String(x.id || "")) && !/^0+$/.test(x.id) && x.label && x.label !== keep && (!nw || (x.rs && x.rb > blk0)))
    .sort((x, y) => (y.no || 0) - (x.no || 0))
    .map((x) => String(x.id).toLowerCase())
    .filter((id0) => { if (seenIds.has(id0)) return false; seenIds.add(id0); return true; })
    .slice(0, n);
  if (ids.length < n) return json({ error: (nw ? "钱包里开奖后新注册、能烧的名字只有 " : "钱包里能烧的名字只有 ") + ids.length + " 个，请刷新页面重新委托" }, 400);

  const id = genOrderId(), o = { id, a, n, keep, day, sig, ids, t: Date.now(), state: "pending", done: 0, fail: 0, prize: jp.id };
  // 安全写入顺序：先主订单 → 再钱包索引 → 最后独立待办标记（不使用共享 bo:pend 覆盖）
  await kv.put("bo:" + id, JSON.stringify(o), { expirationTtl: TTL });
  await kv.put("bo:a:" + a, id, { expirationTtl: TTL });
  await kv.put(BMARK + id, "1", { expirationTtl: TTL });
  ctx.waitUntil(boEmptyCache().then((c) => c && c.delete(BO_EMPTY_CK)).catch(() => {}));
  ctx.waitUntil(kickBurn());
  return json({ id, n });
}
