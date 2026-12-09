// 🏆 OTC 手续费周榜（站长 2026-11-15 定，试运行）
// 规则（四条都是站长选的）：
//   ① 每周一 0 点到周日 24 点（北京时间），按每个钱包在本站 OTC 吃单付的手续费排名（和原来贡献榜用同一份记录 or:fee:）；
//   ② 前 WK_TOP 名按手续费占比，分「周榜奖金钱包」里实际有的钱：有多少分多少，不承诺金额；钱由团队手动转进这个钱包；
//   ③ 结算后 WK_BURN_DAYS 天内：超过 50 DAI 的先销毁 1 枚创世名才发（2026-11-23 改：50 及以下不用烧）；过期算放弃，钱留在钱包里滚到下一周；还要上传宣传截图 / 视频并通过认证（2026-11-22 加：超过 WK_SAY_MIN DAI 的；2026-11-23 改：WK_SAY_ALL 那一周起所有人）；
//   ④ 发奖由机器人从这个专用钱包发（monita/weekly_prize.py），不碰别的钱包。站长 2026-11-15 定「发 AiLGNS」：每人分到的是一个 DAI 金额，
//      发的时候机器人用这笔 DAI 在本站 OTC 吃最便宜的卖单买成 AiLGNS，买到多少转多少（所以币价怎么动钱包都不会不够发）。
//      合约最小吃单额是 1 DAI，所以分到不足 WK_PAY_MIN 的不发，留在钱包里滚到下一周。
// 钱包必须设了 .ailgns 主名字才上榜；平台自己的钱包、官方做市钱包、合约不上榜。
import { feeBoard, showName, burnedCount, rpc, bjDay, weekStart, needBurn, payDue, burnCheck } from "./oracle.js";
import { EXCLUDE, OFFICIAL_MM } from "./cred.js";

export const WK_POOL = "0xf09b0cd8bd6ed6fa528284f53fc8e9df753b62de"; // 周榜奖金钱包地址（小写）。站长建好钱包后填；没填之前页面显示「准备中」，不结算、不发奖
export const WK_FROM = "2026-11-16"; // 第一周的周一（北京时间）
export const WK_PAY_MIN = 1; // 一个人分到不足 1 DAI：买不了币（合约最小吃单额），不发，留到下周
export const WK_TOP = 10, WK_BURN_DAYS = 3, WK_GAS = 2, WK_MIN = 1; // 前 10 名；3 天内烧 1 枚创世名；钱包留 2 DAI 当 Gas；可分的钱不到 1 DAI 这周不分
const H = 3600e3;
export const cents = (x) => Math.floor(x * 100 + 1e-6) / 100;
export const addDays = (day, n) => { const d = new Date(day + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const weekEnd = (cyc) => addDays(cyc, 6); // 这一周的周日
export const endAt = (cyc) => Date.parse(addDays(cyc, 7) + "T00:00:00Z") - 8 * H; // 这一周结束的时刻（下周一 0 点，北京时间）
/* 📣 站长 2026-11-22：「金额大于 100 DAI，也要销毁一枚创世域名，并上传宣传截图或视频，才能领奖」。
   烧 1 枚创世名：所有人都要（老规矩没变）；分到超过 WK_SAY_MIN 的，另外要上传宣传截图 / 视频（/api/oracle-proof 收凭证，凭证存 or:proof:<编号>）。
   站长当晚又定：「机器人最好自动发放，异常才手动发」→ 凭证像样就自动通过（x.ok.auto），机器人直接发；文件太小像空白的、或者客户传不上来的，才由团队在工单后台手动点「通过」。
   上传没有期限：名字按时烧了就不算放弃，不上传就一直不发，钱留在奖金钱包里（记在「已分出去、等领奖」里，不会再分一遍）。 */
export const WK_SAY_MIN = 100;
/* 📣 站长 2026-11-23：「OTC 周榜也要让他们上传截图和视频才能发奖，目的是宣传」→ 上榜领奖的不管分到多少都要上传（WK_SAY_ALL 那一周起）。
   同一天又定：超过 50 DAI 才销毁创世域名（oracle.js 的 needBurn / WK_BURN_MIN）→ 现在的规矩：
     · 50 DAI 及以下：不用烧名字，结算后 WK_BURN_DAYS 天内上传宣传截图 / 视频，过期算放弃（wkExpire）；
     · 超过 50 DAI：WK_BURN_DAYS 天内烧 1 枚创世名（过期算放弃，burnCheck）+ 上传（名字按时烧了，上传没有期限）。
   第一周（2026-11-16）还没领的几位也按这条：本来要烧名字，现在改成上传，截止时间不变，接口补发一条站内信。已经领走的不动。 */
export const WK_SAY_ALL = "2026-11-16";
export const wkNeedSay = (x) => Number(x.amt || 0) > WK_SAY_MIN || String(x.cyc || "") >= WK_SAY_ALL;
export const wkSayHas = (x) => !!(x && x.say && (x.say.dbx || x.say.inv || x.say.n > 0 || x.say.v));
export const wkState = (x) => (x.tx ? "paid" : x.forfeit ? "forfeit" : needBurn(x) && burnedCount(x) < 1 ? "wait" : wkNeedSay(x) && !x.ok ? (x.rej ? "bad" : wkSayHas(x) ? (x.ai && !x.ai.ok && !x.aiRv && !(x.say && x.say.v) ? "bad" : "review") : "say") : x.lock ? "sending" : "ready"); /* sending = 机器人已经锁住这一笔正在转；锁了没转成要人工看链上，绝不自动重发 */
// 不用烧名字的奖：过了截止时间还没提交、或人工审核退回未重交的 → 放弃，钱留在钱包里滚到下一周。返回有没有改动（改了由调用的人存回去）
export function wkExpire(pays, now = Date.now()) {
  let ch = false;
  for (const x of pays) if (!x.tx && !x.forfeit && !x.lock && !needBurn(x) && wkNeedSay(x) && !x.ok && (!wkSayHas(x) || !!x.rej || (x.ai && !x.ai.ok && !x.aiRv && !(x.say && x.say.v))) && now > payDue(x) + WK_GRACE) { x.forfeit = now; ch = true; }
  return ch;
}
export const WK_STUCK = 30 * 60e3; /* 锁了这么久还没记成已发 → 提醒站长 */
export const WK_GRACE = 120e3; /* 截止后再等 2 分钟才判放弃：截止前一刻在别的机房交的凭证要过一会儿才同步过来（KV 跨机房延迟） */

/* 🧷 钉子：不让「整份写回」盖掉别人刚记的改动（2026-11-30 工单 #575）。
   wk:pay 是整份中奖名单，好几个地方都是「读整份 → 改一行 → 写回整份」：机器人记锁 / 解锁 / 已发、上传领奖凭证、团队点通过、
   核对烧名字、到期放弃、每周结算加新的一周。KV 各机房之间有最多一分钟左右的延迟，在一个机房读到的可能是旧的一份，
   写回去就把另一个机房刚记上的改动盖掉了——那次 1314520.ailgns 的 8.95 DAI 已经转出，「已发」被同时的一次写入盖掉，网站一直显示「发放中」。
   现在每一笔的关键改动另外单独存一份，按「谁在写」分开（一方读到旧值写回，也抹不掉另一方的）：
     wk:bot:<编号>   机器人的：锁 / 解锁 / 已发 { lock, unlock, tx, paidAt, ail }。只有 lock / unlock / paid 接口写，整份写、不先读
     wk:ff:<编号>    放弃的时间（到期没上传 / 没烧名字），只写一次。⚠️ 人工把一笔「放弃」改回来（救回这笔奖）时，除了改 wk:pay，还要删掉 wk:ff:<编号>，不然读名单时又补回「放弃」
     wk:pin:<编号>   团队「通过 / 撤回通过」和上传凭证 { ok, okOff, say }：这两处都会写，先读再合并（丢了不涉及钱，最坏再审一次）
     wk:note:<编号>  「奖金到账」站内信发过了：补报已发时不再发第二条；写名单失败后补报，会把没发的补发
   每次读名单都把这几份补回去：盖掉的会自己长回来。结算出来的新一周，按 wk:res:<那一周> 补回丢掉的整行。
   发奖机器人（monita weekly_prize.py）那边也会把自己记着已发的再报一次：几道保险，钱都不会重发（已发的接口只回 already）。 */
export const WK_PIN = "wk:pin:", WK_BOT = "wk:bot:", WK_FF = "wk:ff:", WK_NOTE = "wk:note:";
const PIN_TTL = 400 * 86400, RES_BACK = 2; // 钉子留 400 天；最近 2 周的结算结果拿来补丢掉的行
const pinOpt = { expirationTtl: PIN_TTL };
export async function pinSet(kv, id, patch) { // wk:pin：通过 / 撤回 / 凭证，合并写（「撤回」也是记一个时间，按先后算）
  const p = (await kv.get(WK_PIN + id, "json")) || {};
  for (const k of Object.keys(patch)) if (patch[k] !== undefined && patch[k] !== null) p[k] = patch[k];
  await kv.put(WK_PIN + id, JSON.stringify(p), pinOpt);
  return p;
}
export async function botPin(kv, id, v, strict = false) { // wk:bot：机器人的锁 / 已发，整份写。锁 / 已发：钉不上不报错（名单里已经记了，只是少一道保险）；
  //   解锁要 strict：钉不上就报错——不然旧的「锁」还留在这里，下次读名单又把锁补回去，这笔就卡回「发放中」（2026-11-30 最后一遍复核）
  try { await kv.put(WK_BOT + id, JSON.stringify({ lock: Number(v.lock || 0), unlock: Number(v.unlock || 0), tx: v.tx || "", paidAt: Number(v.paidAt || 0), ail: Number(v.ail || 0) }), pinOpt); return true; } catch (e) { if (strict) throw e; return false; }
}
// 把钉子补到这一行上（不改钉子本身）；p = wk:pin，b = wk:bot，ff = wk:ff。返回有没有补
export function pinApply(x, p, b, ff) {
  if (!x) return false;
  let ch = false;
  if (b && b.tx && !x.tx) { x.tx = b.tx; if (b.paidAt) x.paidAt = b.paidAt; if (b.ail) x.ail = b.ail; ch = true; }
  if (x.tx) return ch; // 已发：别的都不用管了
  if (ff && !x.forfeit) { x.forfeit = Number(ff) || Date.now(); ch = true; }
  if (b) {
    const lk = Number(b.lock || 0), ul = Number(b.unlock || 0), xl = Number(x.lock || 0);
    if (lk > ul) { if (xl < lk) { x.lock = lk; ch = true; } } // 机器人最后一次是「锁」：名单上要有这把锁
    else if (ul && xl && xl <= ul) { delete x.lock; ch = true; } // 最后一次是「解锁」：比它早的锁不算了
  }
  if (p) {
    const ok = Number((p.ok && p.ok.at) || 0), off = Number(p.okOff || 0), xo = Number((x.ok && x.ok.at) || 0);
    if (ok > off) { if (xo < ok) { x.ok = p.ok; delete x.anom; ch = true; } } // 最后一次是「通过」
    else if (off && x.ok && xo <= off) { delete x.ok; ch = true; } // 最后一次是「撤回通过」
    const rj = Number((p.rej && p.rej.at) || 0), rjOff = Number(p.rejOff || 0), xr = Number((x.rej && x.rej.at) || 0);
    if (rj > rjOff) { if (xr < rj) { x.rej = p.rej; ch = true; } } // 最后一次是「退回重填」
    else if (rjOff && x.rej && xr <= rjOff) { delete x.rej; ch = true; } // 重交或通过后清除退回标记
    if (p.say && Number(p.say.at || 0) > Number((x.say && x.say.at) || 0)) { x.say = Object.assign({}, x.say || {}, p.say); ch = true; }
    if (p.ai && Number(p.ai.at || 0) >= Number((x.ai && x.ai.at) || 0)) { x.ai = p.ai; ch = true; }
    if (p.aiRv && !x.aiRv) { x.aiRv = 1; ch = true; }
    if (Array.isArray(p.anom) && !x.ok) { x.anom = p.anom; ch = true; }
    if (Number(p.tries || 0) > Number(x.tries || 0)) { x.tries = Number(p.tries); ch = true; }
    if (Array.isArray(p.lastH) && p.lastH.length) { x.lastH = p.lastH; }
  }
  return ch;
}
// 读中奖名单：补回被盖掉的行和改动。changed = 补了东西（要写回的调用者一并写回；只看不写的不用管）；fromPin = 「已发」是从钉子补回来的编号
export async function loadPays(kv, now = Date.now()) {
  const pays = (await kv.get("wk:pay", "json")) || [];
  let changed = false;
  try { // ① 最近几周结算出的人：名单上没有（新加的行被盖掉了）就按结算结果补回来
    const have = new Set(pays.map((x) => x.id)), cur = weekStart(bjDay(now));
    for (let i = 1; i <= RES_BACK; i++) {
      const cyc = addDays(cur, -7 * i);
      if (cyc < WK_FROM) break;
      const res = await kv.get("wk:res:" + cyc, "json");
      if (!res || !Array.isArray(res.top)) continue;
      for (const w of res.top) {
        const id = "wk:" + cyc + ":" + w.a;
        if (!(w.amt > 0) || have.has(id)) continue;
        pays.push({ id, kind: "week", cyc, day: weekEnd(cyc), at: res.at || now, a: w.a, name: w.name, fee: w.fee, amt: w.amt, heal: now });
        have.add(id); changed = true;
      }
    }
  } catch (e) { /* 读不到结算结果：这次先不补 */ }
  // ② 还没办完的：读各自的钉子补回去（办完的不用读；放弃只可能在截止以后，没到截止的不读 wk:ff）
  const live = pays.filter((x) => !x.tx && !x.forfeit), fromPin = new Set();
  const gj = (k) => kv.get(k, "json").catch(() => null);
  const got = await Promise.all(live.map((x) => Promise.all([gj(WK_PIN + x.id), gj(WK_BOT + x.id), now > payDue(x) ? kv.get(WK_FF + x.id).catch(() => null) : null])));
  live.forEach((x, i) => { if (pinApply(x, got[i][0], got[i][1], got[i][2])) { changed = true; if (x.tx) fromPin.add(x.id); } });
  return { pays, changed, fromPin };
}
export async function savePays(kv, pays) { await kv.put("wk:pay", JSON.stringify(pays.slice(-500))); }
// 核对烧名字（lib/oracle.js 的 burnCheck）+ 这一轮里被它判成「放弃」的钉上。noSave：名单由调用的人自己写回（同一次请求里同一个键只写一次，1 秒内写两次会被 KV 拒绝）
export async function wkBurnCheck(kv, origin, pays, now = Date.now(), noSave = false) {
  const before = new Set(pays.filter((x) => !x.tx && !x.forfeit).map((x) => x.id));
  const r = await burnCheck(kv, origin, pays, now, "wk:pay", noSave);
  await pinForfeits(kv, r.pays, before);
  return r;
}
// 这一轮新判成「放弃」的（before = 判之前还没办完的编号）：记一份，免得被旧名单盖回「等领奖」
export async function pinForfeits(kv, pays, before) {
  for (const x of pays) if (x.forfeit && !x.tx && before.has(x.id)) { try { await kv.put(WK_FF + x.id, String(x.forfeit), pinOpt); } catch (e) { /* 记不上：名单里已经记了 */ } }
}

// 纯算法：榜单 + 能分的钱 → 每人占比和金额（向下取到分，加起来不会超过能分的钱）
export function split(top, avail) {
  const sum = top.reduce((t, x) => t + x.fee, 0);
  return top.map((x) => { const share = sum > 0 ? x.fee / sum : 0; const amt = avail >= WK_MIN ? cents(avail * share) : 0; return { ...x, share, amt: amt >= WK_PAY_MIN ? amt : 0 }; });
}
export const owedOf = (pays) => cents(pays.filter((x) => !x.tx && !x.forfeit).reduce((t, x) => t + Number(x.amt || 0), 0)); // 已经分出去、还在等烧名字的钱：不能再分一遍
export const availOf = (bal, owed) => Math.max(0, cents(bal - WK_GAS - owed));

// 这一周的榜：按手续费从高到低，跳过自己人和没设主名字的，取前 WK_TOP 名（最多往下看 60 个）
export async function boardOf(kv, from, to) {
  const fb = await feeBoard(kv, from, to), top = [];
  let seen = 0;
  for (const x of fb) {
    if (EXCLUDE[x.a] || OFFICIAL_MM[x.a] || !(x.fee > 0)) continue;
    if (++seen > 60) break;
    const name = await showName(kv, x.a);
    if (name.indexOf("…") >= 0) continue;
    top.push({ a: x.a, name, fee: x.fee });
    if (top.length >= WK_TOP) break;
  }
  return { top, n: fb.length };
}
export async function poolBal() { // 钱包里的 DAI（Anubis 的 DAI 就是原生币）；读不到就抛错
  const b = await rpc("eth_getBalance", [WK_POOL, "latest"]);
  return Math.floor(Number(BigInt(b) / 10n ** 14n)) / 1e4;
}

// 结算刚结束的那一周：只算一次；读不到钱包余额就不算（宁可晚，不能多分）
export async function settleWeek(kv, now = Date.now()) {
  if (!WK_POOL) return null;
  const cyc = addDays(weekStart(bjDay(now)), -7);
  if (cyc < WK_FROM || now < endAt(cyc)) return null;
  if (await kv.get("wk:res:" + cyc)) return null;
  if (await kv.get("wk:lock:" + cyc)) return null; /* 别的请求正在算 */
  await kv.put("wk:lock:" + cyc, "1", { expirationTtl: 120 });
  const bal = await poolBal();
  const pays = (await loadPays(kv, now)).pays, owed = owedOf(pays), avail = availOf(bal, owed); // 补过钉子的名单：被盖掉的「已发」不会被当成还欠着
  const b = await boardOf(kv, cyc, weekEnd(cyc)), top = split(b.top, avail);
  const res = { cyc, to: weekEnd(cyc), at: now, bal, owed, avail, n: b.n, top };
  if (await kv.get("wk:res:" + cyc)) return null;
  await kv.put("wk:res:" + cyc, JSON.stringify(res));
  const have = new Set(pays.map((x) => x.id));
  for (const w of top) {
    const id = "wk:" + cyc + ":" + w.a;
    if (!(w.amt > 0) || have.has(id)) continue;
    pays.push({ id, kind: "week", cyc, day: weekEnd(cyc), at: now, a: w.a, name: w.name, fee: w.fee, amt: w.amt });
  }
  await savePays(kv, pays);
  return res;
}
