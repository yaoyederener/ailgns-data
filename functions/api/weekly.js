// 🏆 OTC 手续费周榜（规则在 lib/weekly.js）
// GET                          → 本周榜单、奖金钱包余额、每人预计分多少、上周结果、发放记录（公开，缓存 60 秒）
// GET  ?pay=1&key=BACKUP_KEY   → 可以发的奖（超过 50 DAI 的要烧了创世名；都要交了宣传凭证）（发奖机器人用）；顺手结算刚结束的那一周、核对烧名字
// POST { action: "lock", id, key }      → 机器人转账前先锁住这一笔（锁上才转；锁了没转成不会自动重发，提醒站长人工核对）
// POST { action: "unlock", id, key }    → 锁了以后一枚币都没买到（钱没动）：解锁，下轮再来
// POST { action: "paid", id, tx, ail, key } → 机器人买好 AiLGNS 转完后记为已发（ail = 实际转了多少枚）
// POST { action: "says", key } / { action: "approve", id, ok, key } → 工单后台：超过 100 DAI 的奖要交宣传截图 / 视频，团队点「通过」才发（2026-11-22；key 是工单口令）
// 这里不发交易、不碰私钥。预览站（没有数据库）返回示例数据，只给站长看页面长什么样。
import { WK_POOL, WK_FROM, WK_TOP, WK_BURN_DAYS, WK_GAS, WK_STUCK, WK_SAY_MIN, WK_SAY_ALL, wkNeedSay, wkSayHas, addDays, weekEnd, endAt, wkState, wkExpire, split, owedOf, availOf, boardOf, poolBal, settleWeek, loadPays, savePays, pinSet, botPin, pinForfeits, wkBurnCheck, WK_NOTE } from "../../lib/weekly.js";
import { payDue, bjDay, weekStart, burnedCount, needBurn, WK_BURN_MIN } from "../../lib/oracle.js";
// 🧷 中奖名单 wk:pay 一律用 loadPays 读（补回被「整份写回」盖掉的改动）；写回名单以后，关键改动按「谁在写」另外钉一份（见 lib/weekly.js，2026-11-30 工单 #575）
import { pushInbox } from "../../lib/inbox.js";
import { alertOwner } from "../../lib/alert.js";
import { claimPrimaryBatch, claimPrimaryOf } from "../../lib/invitereview.js";

const json = (o, s) => Response.json(o, { status: s || 200, headers: { "cache-control": "no-store" } });
const WK_PUB_CK = new Request("https://ailgns.dev/api/weekly/__pub_v1");
function clearWkEdge(ctx) {
  if (typeof caches !== "undefined" && caches.default) {
    try { ctx.waitUntil(caches.default.delete(WK_PUB_CK).catch(() => {})); } catch (e) {}
  }
}
const RETIRED = true; // 2026-12-21：周榜奖金已停办，余款回收至主账户并升级合并为统一奖池「幸运随机空投」
let wkRefAt = 0;
// 📣 站长 2026-11-23：「让中奖的人记得发截图或视频，上级领导要求我们加强宣传」→ 结算通知、到账通知里都带这一句。是提醒、自愿的（领奖前上传宣传凭证是另一条硬规定）
const WK_SHARE = "📣 奖金到账后，记得把到账截图或视频发到 DeBox 的 AiLGNS 群里晒一晒，让更多人看到周榜是真发奖。";
const rules = () => ({ top: WK_TOP, burnDays: WK_BURN_DAYS, gas: WK_GAS, from: WK_FROM, sayMin: WK_SAY_MIN, sayAll: WK_SAY_ALL, burnMin: WK_BURN_MIN });
const admOk = (env, k) => !!k && ((env.FEEDBACK_KEY && k === env.FEEDBACK_KEY) || (env.BACKUP_KEY && k === env.BACKUP_KEY)); // 工单后台看凭证、点「通过」用工单口令（和预言家一样）
const pub = (x) => ({ id: x.id, cyc: x.cyc, a: x.a, name: x.name, fee: x.fee, amt: x.amt, ail: x.ail || 0, st: wkState(x), tx: x.tx || "", due: payDue(x), burn: needBurn(x), say: wkNeedSay(x) ? { has: wkSayHas(x), ok: !!x.ok, dbx: (x.say && x.say.dbx) || "", inv: (x.say && x.say.inv) || "", shots: (x.say && x.say.n) || 0, video: !!(x.say && x.say.v), rej: (x.rej && x.rej.why) || "", ai: x.ai ? { ok: !!x.ai.ok, n: x.ai.n || 0, why: x.ai.why || "" } : null, tries: x.tries || 0, rv: !!x.aiRv } : null }); // say：邀3人进群人工审核状态

function demo(now) { // 预览站用的示例数据
  const cyc = weekStart(bjDay(now)), names = ["示例甲", "示例乙", "示例丙", "示例丁", "示例戊", "示例己", "示例庚", "示例辛", "示例壬", "示例癸"];
  const top = split(names.map((n, i) => ({ a: "0x" + String(i + 1).padStart(40, "0"), name: n + ".ailgns", fee: Math.round((320 - i * 29) * 100) / 100 })), 998);
  return { demo: true, on: true, pre: false, rules: rules(), cyc, to: weekEnd(cyc), endAt: endAt(cyc), n: 87, pool: { a: "0x" + "0".repeat(40), bal: 1000, owed: 0, avail: 998 }, top,
    last: { cyc: addDays(cyc, -7), to: addDays(cyc, -1), avail: 500, top: split(top.slice(0, 10).map((x) => ({ a: x.a, name: x.name, fee: x.fee })), 500) },
    pays: top.slice(0, 5).map((x, i) => ({ id: "wk:demo:" + i, cyc: addDays(cyc, -7), a: x.a, name: x.name, fee: x.fee, amt: [120.5, 180.4, 71.3, 46.2, 150.2][i], ail: i ? 0 : 0.144612, st: ["paid", "wait", "forfeit", "say", "review"][i], tx: i ? "" : "0x" + "ab".repeat(32), due: now + 2 * 86400e3, burn: [120.5, 180.4, 71.3, 46.2, 150.2][i] > WK_BURN_MIN, say: [{ has: true, ok: true }, { has: false, ok: false }, { has: false, ok: false }, { has: false, ok: false }, { has: true, ok: false, dbx: "志愿者+示例戊", inv: "志愿者+张三、志愿者+李四、志愿者+王五", rv: true }][i] })), at: now };
}

async function view(ctx, kv, now) {
  const today = bjDay(now), cyc = weekStart(today), pre = today < WK_FROM;
  let pays = (await loadPays(kv, now)).pays;
  if (pays.some((x) => wkState(x) === "wait")) { try { pays = (await wkBurnCheck(kv, new URL(ctx.request.url).origin, pays, now)).pays; } catch (e) { /* 核对不了就先按原样显示 */ } }
  let pool = null;
  if (WK_POOL) { try { const bal = await poolBal(), owed = owedOf(pays); pool = { a: WK_POOL, bal, owed, avail: availOf(bal, owed) }; } catch (e) { pool = { a: WK_POOL, bal: null, owed: owedOf(pays), avail: null }; } }
  const b = await boardOf(kv, cyc, weekEnd(cyc));
  const last = await kv.get("wk:res:" + addDays(cyc, -7), "json");
  const rows = pays.slice(-30).reverse().map(pub);
  const pendAddrs = rows.filter((x) => x.st === "wait" || x.st === "say" || x.st === "bad" || x.st === "review" || x.st === "ready").map((x) => x.a);
  if (pendAddrs.length) {
    try {
      const pm = await claimPrimaryBatch(pendAddrs);
      rows.forEach((x) => { if (x.a in pm) x.pri = pm[x.a]; });
    } catch (e) { /* 读不到先不标 */ }
  }
  return { retired: RETIRED, on: false, pre, rules: rules(), cyc, to: weekEnd(cyc), endAt: endAt(cyc), n: b.n, pool, top: split(b.top, 0),
    last: last ? { cyc: last.cyc, to: last.to, avail: last.avail, top: last.top } : null, pays: rows, at: now };
}

export async function onRequestGet(ctx) {
  const u = new URL(ctx.request.url), kv = ctx.env.TEAM_KV, now = Date.now();
  if (!kv) return /(\.pages\.dev|^localhost|^127\.0\.0\.1)$/.test(u.hostname) ? json(demo(now)) : new Response("no kv", { status: 503 });
  if (u.searchParams.get("pay")) {
    if (!ctx.env.BACKUP_KEY || u.searchParams.get("key") !== ctx.env.BACKUP_KEY) return new Response("forbidden", { status: 403 });
    if (RETIRED) return json({ pool: WK_POOL, retired: true, settled: null, pay: [], stuck: [] });
    let done = null;
    try { done = await settleWeek(kv, now); } catch (e) { return json({ error: "结算没成：" + String((e && e.message) || e).slice(0, 120), pay: [] }); }
    if (done) for (const w of done.top) if (w.amt > 0) { try { await pushInbox(kv, w.a, "sys", "🏆 OTC 手续费周榜\n你是 " + done.cyc + " 这一周的第 " + (done.top.indexOf(w) + 1) + " 名，分到 " + w.amt + " DAI。\n" + (needBurn({ kind: "week", amt: w.amt }) ? "你这笔超过 " + WK_BURN_MIN + " DAI：" + WK_BURN_DAYS + " 天内先销毁 1 枚创世名，保持钱包已设主域名，并邀请 3 位好友加入 DeBox「Ailgns OTC2群」，在周榜页「发放记录」里自己那一行填写你和 3 位好友的 DeBox 群昵称提交人工审核（截图选传，过期没烧名字算放弃）。" : WK_BURN_DAYS + " 天内保持钱包已设主域名并邀请 3 位好友加入 DeBox「Ailgns OTC2群」，在周榜页「发放记录」里自己那一行填写你和 3 位好友的 DeBox 群昵称提交人工审核（截图选传，不用销毁创世名，过期没交算放弃）。") + "\n人工审核通过后，机器人用这笔 DAI 在本站 OTC 买成 AiLGNS 自动转到你的钱包。\n" + WK_SHARE + "\n⚠️ 领奖全程在网页上自助，官方不会私聊你，不会索要助记词、私钥。", "#/weekly"); } catch (e) { /* 通知失败不影响结算 */ } }
    const ld = await loadPays(kv, now);
    let pays = ld.pays;
    let burnCh = false;
    try { const br = await wkBurnCheck(kv, u.origin, pays, now, true); pays = br.pays; burnCh = br.changed; } catch (e) { return json({ error: "烧名字核对没成", pay: [] }); } // true：名单最后一起写，同一次请求里 wk:pay 只写一次（1 秒内写两次会被 KV 拒绝）
    // 2026-11-23 改规矩：50 DAI 及以下不用烧名字、改成上传。① 第一周还没领的几位补发一条站内信（每人只发一次，x.n2）；② 过期没上传的记成放弃
    let touched = ld.changed || burnCh; // 补回了被盖掉的东西：这一轮顺手写回去（每 5 分钟一轮，名单很快就和钉子一致）
    const live = new Set(pays.filter((x) => !x.tx && !x.forfeit).map((x) => x.id));
    for (const x of pays) {
      if (x.cyc !== "2026-11-16" || x.tx || x.forfeit || x.n2 || Number(x.amt || 0) > WK_SAY_MIN || x.ok || wkSayHas(x)) continue; /* 超过 100 的早就知道要上传 */
      x.n2 = now; touched = true;
      const due = new Date(payDue(x) + 8 * 3600e3).toISOString(), dueCn = "北京时间 " + Number(due.slice(5, 7)) + " 月 " + Number(due.slice(8, 10)) + " 日 " + due.slice(11, 16);
      const how = "邀请 3 位好友加入 DeBox「Ailgns OTC2群」，把群内 3 人入群记录截图（1～5 张）传到周榜页「发放记录」里自己那一行（未邀请满 3 人进二群不发奖）";
      try { await pushInbox(kv, x.a, "sys", "🏆 OTC 手续费周榜 · 领奖规则调整\n你上周分到 " + x.amt + " DAI，还没领。" + (needBurn(x)
        ? "现在领奖多了一步：除了销毁 1 枚创世名，还要" + how + "。名字烧了、截图也传了，机器人就自动发。\n截止时间不变：" + dueCn + " 前没销毁创世名算放弃。"
        : "现在分到 " + WK_BURN_MIN + " DAI 及以下的不用销毁创世名了，改成：" + how + "，传上来机器人就自动发。\n截止时间不变：" + dueCn + " 前没上传算放弃。") + "\n⚠️ 领奖全程在网页上自助，官方不会私聊你，不会索要助记词、私钥。", "#/weekly"); } catch (e) { /* 通知失败不影响发奖 */ }
    }
    if (wkExpire(pays, now)) { touched = true; await pinForfeits(kv, pays, live); }
    if (touched) { if (done) await new Promise((r) => setTimeout(r, 1100)); await savePays(kv, pays); await kv.delete("wk:cache"); clearWkEdge(ctx); } // 这一轮刚结算、已经写过一次名单：等 1 秒多再写（同一个键 1 秒内写两次会被 KV 拒绝）
    const stuck = pays.filter((x) => wkState(x) === "sending" && now - x.lock > WK_STUCK);
    for (const x of stuck) { try { await alertOwner(ctx.env, kv, "wkstuck:" + x.id, 6 * 3600, "🏆 周榜有一笔奖金卡在「发放中」：" + x.name + " " + x.amt + " DAI（" + x.cyc + " 那一周）。机器人锁住后没记成已发，不会自动重发。请让技术人员到账本核对奖金钱包有没有转出这笔。", "#/scan/" + WK_POOL); } catch (e) { /* 提醒失败不影响发奖 */ } }
    const ready = pays.filter((x) => wkState(x) === "ready");
    const pm = ready.length ? await claimPrimaryBatch(ready.map((x) => x.a)) : {}; // 🌐 硬门槛：领奖钱包必须保持已设置主域名才放行发奖
    return json({ pool: WK_POOL, settled: done ? done.cyc : null, pay: ready.filter((x) => !!pm[x.a]).map((x) => ({ id: x.id, a: x.a, amt: x.amt })), stuck: stuck.map((x) => ({ id: x.id, a: x.a, amt: x.amt })) });
  }
  const cache = typeof caches !== "undefined" ? caches.default : null;
  if (cache) {
    try { const hit = await cache.match(WK_PUB_CK); if (hit) return hit; } catch (e) {}
  }
  let c = await kv.get("wk:cache", "json");
  if (!c) {
    try { c = await view(ctx, kv, now); ctx.waitUntil(kv.put("wk:cache", JSON.stringify(c), { expirationTtl: 600 })); } catch (e) { return json({ error: "读取失败，请稍后再试" }, 500); }
  } else if (now - c.at > 60e3 && now - wkRefAt > 15e3) {
    wkRefAt = now;
    ctx.waitUntil(view(ctx, kv, now).then((nc) => kv.put("wk:cache", JSON.stringify(nc), { expirationTtl: 600 })).catch(() => {}));
  }
  const resp = Response.json(c, { headers: { "cache-control": "public, max-age=30" } });
  if (cache) ctx.waitUntil(cache.put(WK_PUB_CK, resp.clone()).catch(() => {}));
  return resp;
}

export async function onRequestPost(ctx) {
  const kv = ctx.env.TEAM_KV;
  if (!kv) return new Response("no kv", { status: 503 });
  let b; try { b = await ctx.request.json(); } catch (e) { return json({ error: "格式不对" }, 400); }
  // 📣 工单后台（工单口令，走请求正文）：says = 还没发的周榜奖；approve = 通过 / 撤回；reject = 退回重填。返回的每一行和预言家的 says 同一个样子，后台同一块地方显示
  if (b.action === "says") {
    if (!admOk(ctx.env, b.key)) return json({ error: "口令不对" }, 403);
    if (RETIRED) return json({ list: [] });
    let pays = (await loadPays(kv)).pays;
    try { pays = (await wkBurnCheck(kv, new URL(ctx.request.url).origin, pays, Date.now())).pays; } catch (e) { /* 核对不了就按已记的显示 */ }
    return json({ list: pays.filter((x) => !x.tx && !x.forfeit && wkNeedSay(x)).map((x) => ({ id: x.id, src: "week", day: x.cyc + " 那一周", kind: "week", name: x.name, a: x.a, amt: x.amt, st: wkState(x), need: needBurn(x) ? 1 : 0, bn: burnedCount(x), due: payDue(x), say: "", dbx: (x.say && x.say.dbx) || "", inv: (x.say && x.say.inv) || "", shots: (x.say && x.say.n) || 0, video: !!(x.say && x.say.v), has: wkSayHas(x), ok: !!x.ok, auto: !!(x.ok && x.ok.auto), anom: Array.isArray(x.anom) ? x.anom.join("；") : "", rej: (x.rej && x.rej.why) || "", why: (x.rej && x.rej.why) || (x.ai && x.ai.why) || "", aiN: (x.ai && x.ai.n) || 0, tries: x.tries || 0, rv: !!x.aiRv })) });
  }
  if (RETIRED) return json({ error: "周榜奖金已停办并升级合并为统一奖池「幸运随机空投」", retired: true }, 410);
  if (b.action === "approve") {
    if (!admOk(ctx.env, b.key)) return json({ error: "口令不对" }, 403);
    const ld = await loadPays(kv), ps = ld.pays, x = ps.find((q) => q.id === String(b.id || ""));
    if (!x) return json({ error: "没有这一笔" }, 404);
    if (x.tx || x.lock) { if (ld.changed) await savePays(kv, ps); return json({ error: "这笔已经发出去了（或者机器人正在发）" }, 400); }
    const now = Date.now();
    if (b.ok === false) delete x.ok; else { x.ok = { at: now }; delete x.rej; delete x.anom; }
    await savePays(kv, ps);
    try { await pinSet(kv, x.id, x.ok ? { ok: x.ok, rejOff: now } : { okOff: now }); } catch (e) { /* 钉不上：名单里已经记了 */ }
    await kv.delete("wk:cache"); clearWkEdge(ctx);
    if (x.ok) { try { await pushInbox(kv, x.a, "sys", "✅ 你的周榜领奖申请已通过人工审核（" + x.cyc + " 那一周）。" + (wkState(x) === "ready" || !needBurn(x) ? "机器人几分钟内把 AiLGNS 发到这个钱包。" : "销毁 1 枚创世名以后，机器人自动把 AiLGNS 发到这个钱包。") + "\n⚠️ 领奖全程自助，官方不会私聊你。", "#/weekly"); } catch (e) { /* 通知失败不影响认证 */ } }
    return json({ ok: true, st: wkState(x) });
  }
  if (b.action === "reject") {
    if (!admOk(ctx.env, b.key)) return json({ error: "口令不对" }, 403);
    const ld = await loadPays(kv), ps = ld.pays, x = ps.find((q) => q.id === String(b.id || ""));
    if (!x) return json({ error: "没有这一笔" }, 404);
    if (x.tx || x.lock) { if (ld.changed) await savePays(kv, ps); return json({ error: "这笔已经发出去了（或者机器人正在发）" }, 400); }
    const why = String(b.why || "群里暂未核对满 3 位受邀好友，请核对好友群昵称后重新提交").trim().slice(0, 140);
    const now = Date.now();
    delete x.ok; delete x.aiRv;
    x.rej = { why, at: now };
    await savePays(kv, ps);
    try { await pinSet(kv, x.id, { rej: x.rej, okOff: now }); } catch (e) { /* 钉不上：名单里已经记了 */ }
    await kv.delete("wk:cache"); clearWkEdge(ctx);
    try { await pushInbox(kv, x.a, "sys", "❌ 你的周榜领奖申请暂未通过审核（" + x.cyc + " 那一周）\n原因：" + why + "\n请到周榜页核对或补充 3 位好友群昵称后重新提交。", "#/weekly"); } catch (e) { /* 通知失败不影响退回 */ }
    return json({ ok: true, st: wkState(x) });
  }
  if (b.action !== "paid" && b.action !== "lock" && b.action !== "unlock") return json({ error: "不认识的操作" }, 400);
  if (!ctx.env.BACKUP_KEY || b.key !== ctx.env.BACKUP_KEY) return new Response("forbidden", { status: 403 });
  if (b.action === "lock") {
    const ld = await loadPays(kv), ps = ld.pays, p = ps.find((q) => q.id === b.id);
    if (!p) return json({ error: "没有这笔" }, 404);
    if (wkState(p) !== "ready") { if (ld.changed) await savePays(kv, ps); return json({ ok: false, st: wkState(p) }); } /* 不是「可以发」的一律不给锁：已发 / 已锁 / 没烧 / 已放弃 / 还没交凭证或没通过 */
    const pri = await claimPrimaryOf(p.a);
    if (!pri.ok) return json({ ok: false, st: "no_primary" }); /* 领奖钱包未设主域名：暂不锁不发 */
    p.lock = Date.now();
    await savePays(kv, ps); // 先写名单：写不进就整个失败，机器人不会去买币
    await botPin(kv, p.id, { lock: p.lock }); // 再钉：名单被别处的旧一份盖掉，这把锁也会补回来
    return json({ ok: true, a: p.a, amt: p.amt });
  }
  if (b.action === "unlock") {
    const ld = await loadPays(kv), ps = ld.pays, p = ps.find((q) => q.id === b.id);
    if (!p) return json({ error: "没有这笔" }, 404);
    if (p.tx || !p.lock) { if (ld.changed) await savePays(kv, ps); return json({ ok: false }); } /* 已发的不能解；没锁的不用解 */
    await botPin(kv, p.id, { lock: p.lock, unlock: Date.now() }, true); // 解锁先钉、钉不上就报错：名单就算没写进，下次读名单也会按「解锁」补对
    delete p.lock;
    await savePays(kv, ps);
    return json({ ok: true });
  }
  if (!/^0x[0-9a-f]{64}$/.test(String(b.tx || ""))) return json({ error: "交易哈希不对" }, 400);
  const ld = await loadPays(kv), pays = ld.pays, x = pays.find((p) => p.id === b.id);
  if (!x) return json({ error: "没有这笔" }, 404);
  if (x.tx) { // 已经记过（名单上有，或者从机器人那一份补回来的）：只回 already，不再发第二条到账通知
    if (ld.changed) { await savePays(kv, pays); await kv.delete("wk:cache"); clearWkEdge(ctx); }
    if (ld.fromPin.has(x.id) && !(await kv.get(WK_NOTE + x.id))) await paidNotice(kv, x); // 上次写名单失败了：到账通知还没发过，补发
    return json({ ok: true, already: true });
  }
  x.tx = b.tx; x.paidAt = Date.now(); x.ail = Math.max(0, Math.round(Number(b.ail || 0) * 1e6) / 1e6);
  await savePays(kv, pays); // 先写名单（写不进机器人会再报）
  await botPin(kv, x.id, { lock: x.lock, tx: x.tx, paidAt: x.paidAt, ail: x.ail }); // 再钉
  await kv.delete("wk:cache"); clearWkEdge(ctx);
  await paidNotice(kv, x);
  return json({ ok: true });
}
async function paidNotice(kv, x) { // 「奖金到账」站内信：发完记一笔（wk:note），补报已发时不重发
  try { await pushInbox(kv, x.a, "sys", "✅ OTC 手续费周榜奖金到账\n" + x.cyc + " 这一周的奖金 " + (x.ail > 0 ? x.ail + " AiLGNS（用你分到的 " + x.amt + " DAI 在本站 OTC 买的）" : x.amt + " DAI") + " 已转到你的钱包。\n" + WK_SHARE, "#/scan/" + x.a); await kv.put(WK_NOTE + x.id, "1", { expirationTtl: 400 * 86400 }); } catch (e) { /* 通知失败不影响记账 */ }
}
