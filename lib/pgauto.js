// 「抢大 G」的后台：每天北京 08:00，在 Polygon 上销毁 500 LGNS 换 gLGNS（大 G）。客户提前签一次名，到点由我们的机器人替他抢（站长 2027-01-01：「沿用现在方案上线自动抢」）
// 资金上的规矩：
//   · 客户签的是一张授权字条（EIP-2612 Permit）：最多让「他自己的箱子」动 525 枚 LGNS，管 7 天。箱子是链上没有管理员的小合约（contracts/AilgnsGrab.sol），抢到的大 G 只会打给他本人
//   · 币一直在客户钱包里，抢到那一刻才划走 500 枚 + 矿工费（最多 25 枚）；没抢到一枚不动
//   · 这里只存字条，没有任何钥匙。用掉、取消、作废、到期的，字条当场擦掉
//   · 抢单机器人在另一台服务器上，每句话都用它自己的钥匙签名，这里只认签名；抢没抢到，由它从链上读了再告诉这里
// 先不公开：OPEN = false 的时候，只有站长自己的三个钱包能约
import { keccak256, recoverAddress } from "./evmsig.js";
import * as secp from "./vendor/secp256k1.js";
import { toHex } from "./signedtx.js";
import { gate, isAddr, isHash, low } from "./bondauto.js";
import { pushInbox } from "./inbox.js";
import { alertOwner } from "./alert.js";
import { checkAtomicRateLimits, normRateIp, sha256Hex } from "./sec.js";
import { BOSS, BOX, SHOOT } from "./pgbox.js";

export const OPEN = false, SEATS = 20, DAYS = 7, LOT = 525n * 10n ** 9n; // 一天最多 20 个人（一笔交易装得下）；一张字条管 7 场；500 枚 + 最多 25 枚矿工费
const OURS = ["0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6", "0x701876eb1b6cea82774f7041e092f7740624af81", "0xae5a079ad9b76703d5e3950f3375b4d5fdd5f2ab"]; // 站长自己的钱包，和机器人里的是同一份
// 内部名单（站长 2027-01-01：「我要给内部人使用」）：站长在页面上用工单后台那个口令加的钱包，存在库里，不写进代码（仓库是公开的）。和站长自己的钱包一样待遇：不查创世域名，官方池子不够付也照样替他抢，风险在页面上照实说
const crew = async (db) => (await peek(db, "team")).v || [], inner = async (db, a) => OURS.includes(a) || (await crew(db)).includes(a);
const LGNS = "0xeb51d9a39ad5eef215dc0bf39a8821ff804a0f01", MAKER = "4e59b44847b379578588920ca78fbf26c0b4956c", LINK = "#/bigg";
const DOMAIN = "4619b9f59598639705f9826cc5b80b752f3aca2b5ada904e12ab3d98963d6e0b", PERMIT = "6e71edae12b1b97f4d1f60370fef10105fa2faae0126114a169c64845d6126c9"; // LGNS 合约自己报的域；Permit 的类型哈希
const NODES = ["https://polygon-bor-rpc.publicnode.com", "https://polygon.drpc.org", "https://rpc-mainnet.matic.quiknode.pro"];
const DAY = 86400e3, MIN = 60e3, NEW = 30; // 一天最多替 30 个新钱包建箱子：建一个我们付约 0.3 POL，防有人拿别人的地址来刷

// ---------- 算地址、验字条 ----------
const toB = (h) => Uint8Array.from(h.match(/../g) || [], (x) => parseInt(x, 16)), kec = (h) => toHex(keccak256(toB(h)));
const w = (x) => (typeof x === "string" ? x.replace(/^0x/, "") : BigInt(x).toString(16)).padStart(64, "0");
/// 这个客户的箱子在哪。地址由箱子的代码和主人算出来，同一个地址上不可能是别的合约
export const boxOf = (a) => "0x" + kec("ff" + MAKER + "0".repeat(64) + kec(BOX + w(a) + w(SHOOT))).slice(24);
export const noteOf = (a, box, n, dl) => kec("1901" + DOMAIN + kec(PERMIT + w(a) + w(box) + w(LOT) + w(n) + w(dl)));
function signer(hash, sig) { // 这张字条是谁签的。有的钱包最后一位写 0 / 1，合约只认 27 / 28，这里统一
  const m = /^0x([0-9a-f]{128})(00|01|1b|1c)$/.exec(sig);
  if (!m) return {};
  const v = parseInt(m[2], 16) % 27;
  try {
    const s = secp.Signature.fromCompact(m[1]);
    if (s.hasHighS()) return {};
    const p = s.addRecoveryBit(v).recoverPublicKey(toB(hash)).toRawBytes(false);
    return { a: "0x" + toHex(keccak256(p.slice(1)).slice(12)), sig: "0x" + m[1] + (v ? "1c" : "1b") };
  } catch (e) { return {}; }
}

// ---------- 时间：开场是每天 UTC 0 点 = 北京 08:00；机器人 07:45 来取名单 ----------
/// 现在约，最早赶得上哪一场
export const first = (now) => { const t = (Math.floor(now / DAY) + 1) * DAY; return t - now <= 16 * MIN ? t + DAY : t; };
/// 字条写到什么时候（秒）：管 7 场，最后一场开场后再留 10 分钟
export const until = (now) => (first(now) + (DAYS - 1) * DAY) / 1000 + 600;
const shut = (now) => now % DAY >= DAY - 16 * MIN || now % DAY < 5 * MIN; // 名单已经写到链上了，这会儿取消不算数
const alive = (t, now) => now - t < (shut(now) ? 30 : 3) * MIN; // 机器人在不在。开抢前后那二十几分钟它忙着抢，顾不上来报到
const cut = (now) => (shut(now) ? Math.round(now / DAY) * DAY - 16 * MIN : now + DAY); // 这段时间里新约的是明天的，不能混进今天的名单
const md = (ms) => { const d = new Date(ms + 8 * 3600e3); return d.getUTCMonth() + 1 + " 月 " + d.getUTCDate() + " 日"; };

// ---------- 读 Polygon：三家一起问，用区块最新的那一家（字条的序号读旧了，签出来就是废的）。最新的一块都是一分钟以前的，说明它卡住了，不算数 ----------
async function chain(calls) {
  const q = JSON.stringify([["eth_getBlockByNumber", ["latest", false]], ...calls].map(([method, params], id) => ({ jsonrpc: "2.0", id, method, params })));
  const L = (await Promise.all(NODES.map((u) => fetch(u, { method: "POST", headers: { "content-type": "application/json" }, body: q, signal: AbortSignal.timeout(5000) }).then((r) => r.json()).then((j) => {
    const R = [null, ...calls].map((_, i) => (j.find((x) => x.id === i) || {}).result), b = R[0] || {};
    R[0] = b.number;
    return R.every((x) => /^0x/.test(x)) && Date.now() / 1000 - Number(b.timestamp) < 60 ? R : null;
  }).catch(() => null)))).filter(Boolean).sort((x, y) => Number(y[0]) - Number(x[0]));
  if (!L.length) throw new Error("chain");
  return L[0].slice(1);
}
/// 他给箱子的 LGNS 授权还剩不剩（字条交上链以后才有）。0 没有了 / 1 还有 / 2 没查到
const given = (a, box) => chain([["eth_call", [{ to: LGNS, data: "0xdd62ed3e" + w(a) + w(box) }, "latest"]]]).then(([x]) => (BigInt(x) > 0n ? 1 : 0), () => 2);
/// 今天这一场的结果，机器人从链上数清楚、报过来没有
const told = (runs, now) => (runs || []).some((r) => r.day >= Math.floor(now / DAY));
/// 这一单有没有可能刚刚已经烧了。结果没报来以前，07:44 以前约的都有可能：自己去链上看，看得出没烧才算没烧。
/// 箱子的 until() 不是 0 = 字条还在，没烧；LGNS 的序号没动过 = 字条从没交上去，也没烧。别的情况都当作「可能烧了」，绝不能说「币没动」
async function risky(db, r, now) {
  if (r.t >= Math.floor(now / DAY) * DAY - 16 * MIN || told((await peek(db, "runs")).v, now)) return false;
  return chain([["eth_call", [{ to: r.box, data: "0x9447fd0a" }, "latest"]], ["eth_call", [{ to: LGNS, data: "0x7ecebe00" + w(r.a) }, "latest"]]]).then(([u, n]) => !(BigInt(u) > 0n || Number(n) === r.n), () => true);
}
const look = (a, box) => chain([["eth_call", [{ to: LGNS, data: "0x70a08231" + w(a) }, "latest"]], ["eth_call", [{ to: LGNS, data: "0x7ecebe00" + w(a) }, "latest"]], ["eth_getCode", [box, "latest"]]]).then(([b, n, c]) => ({ bal: BigInt(b), n: BigInt(n), made: c.length > 2 }));

// ---------- 存单 ----------
// pg_tx.st：held 约着 / done 抢到了 / void 作废 / late 到期 / drop 客户取消。pg_box.st：want 等机器人建 / made 建好了
const ready = new WeakSet();
export async function open(env) {
  const db = env.CNH_DB;
  if (!db || !isAddr(BOSS)) return null;
  if (!ready.has(db)) {
    await db.batch([
      db.prepare("CREATE TABLE IF NOT EXISTS pg_tx (h TEXT PRIMARY KEY, a TEXT NOT NULL, box TEXT NOT NULL, no TEXT NOT NULL, dl INTEGER NOT NULL, sig TEXT NOT NULL, st TEXT NOT NULL, t INTEGER NOT NULL, t2 INTEGER NOT NULL, tries INTEGER NOT NULL DEFAULT 0, day INTEGER NOT NULL DEFAULT 0, why TEXT NOT NULL DEFAULT '', tx TEXT NOT NULL DEFAULT '', fee INTEGER NOT NULL DEFAULT 0, n INTEGER NOT NULL DEFAULT 0)"), // n = 签字条时 LGNS 的序号
      db.prepare("CREATE UNIQUE INDEX IF NOT EXISTS pg_one ON pg_tx (a) WHERE st='held'"), // 一个钱包同时只约一单
      db.prepare("CREATE UNIQUE INDEX IF NOT EXISTS pg_name ON pg_tx (no) WHERE st='held' AND no<>''"), // 一个创世域名同时只约一个钱包
      db.prepare("CREATE INDEX IF NOT EXISTS pg_who ON pg_tx (a, t)"),
      db.prepare("CREATE INDEX IF NOT EXISTS pg_in ON pg_tx (box, t)"),
      db.prepare("CREATE TABLE IF NOT EXISTS pg_box (a TEXT PRIMARY KEY, box TEXT NOT NULL, st TEXT NOT NULL, t INTEGER NOT NULL, got REAL NOT NULL DEFAULT 0)"),
      db.prepare("CREATE INDEX IF NOT EXISTS pg_at ON pg_box (box)"),
      db.prepare("CREATE TABLE IF NOT EXISTS pg_kv (k TEXT PRIMARY KEY, v TEXT NOT NULL, t INTEGER NOT NULL)"),
    ]);
    ready.add(db);
  }
  return db;
}
const all = async (db, s, ...a) => (await db.prepare(s).bind(...a).all()).results || [];
const run = async (db, s, ...a) => ((await db.prepare(s).bind(...a).run()).meta || {}).changes || 0;
const keep = (db, k, v) => run(db, "INSERT INTO pg_kv (k,v,t) VALUES (?,?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v, t=excluded.t", k, JSON.stringify(v), Date.now());
const peek = async (db, k) => { const r = (await all(db, "SELECT v, t FROM pg_kv WHERE k=?", k))[0]; return r ? { v: JSON.parse(r.v), t: r.t } : { v: null, t: 0 }; };

const old = (i, now) => !!i && now - i.t > 26 * 3600e3; // 池子够不够付的数，一天多没更新了：机器人查不到官方那边，先不收新的
const dry = (i) => !!i && i.ok === 0; // 机器人说官方池子不够付（或者算下来不划算）：客户的单先不抢，也先不收新的
/// 页面看的：还有几个名额、池子够不够付、机器人在不在、最近几场、这个钱包约到哪一步了。绝不给出字条
export async function status(db, a) {
  const [N, K, M, B] = (await db.batch([
    db.prepare("SELECT COUNT(*) AS n FROM pg_tx WHERE st='held'"),
    db.prepare("SELECT k, v, t FROM pg_kv WHERE k IN ('seen','info','runs','team')"),
    db.prepare("SELECT h, st, dl, t, t2, tries, day, why, tx, fee FROM pg_tx WHERE a=? AND st<>'drop' ORDER BY t DESC LIMIT 1").bind(a),
    db.prepare("SELECT box, got FROM pg_box WHERE a=?").bind(a),
  ])).map((r) => r.results || []), kv = (k) => K.find((x) => x.k === k), now = Date.now(), runs = kv("runs") ? JSON.parse(kv("runs").v) : [], m = M[0] || null, info = kv("info") ? JSON.parse(kv("info").v) : null, vip = OURS.includes(a) || (kv("team") ? JSON.parse(kv("team").v) : []).includes(a);
  if (m) { m.from = first(m.t); m.wait = m.st === "held" && m.t < Math.floor(now / DAY) * DAY - 16 * MIN && !told(runs, now) ? 1 : 0; } // from = 从哪一场开始替他抢；wait = 今天这一场的结果还在核对
  return { now, open: OPEN || vip, pub: OPEN, boss: OURS.includes(a), poor: vip && dry(info), on: !!kv("seen") && alive(kv("seen").t, now) && !old(info, now), n: N[0].n, max: SEATS, next: first(now), info, runs, mine: m, box: B[0] || null, hold: !vip && dry(info) };
}

// ---------- 客户来约 ----------
async function may(db, origin, a) { // 谁能约：主名字是创世域名，和「抢算力」同一条规矩；站长自己的钱包、内部名单里的不查
  if (await inner(db, a)) return { no: "", vip: 1 };
  if (!OPEN) return { e: "close" };
  const g = await gate(db, origin, a, true).catch(() => null), i = (await peek(db, "info")).v;
  return !g ? { e: "net" } : !g.no ? { e: "gate" } : old(i, Date.now()) ? { e: "off" } : dry(i) ? { e: "pool" } : { no: String(g.no) };
}
/// 第一步：能不能约、币够不够、箱子建好没有。没建好的排给机器人建（约半分钟），页面隔几秒再来问；建好了就把要签的数给它
export async function start(env, db, origin, a, ip) {
  const g = await may(db, origin, a), now = Date.now();
  if (g.e) return g;
  const c = (await all(db, "SELECT COUNT(*) AS n, SUM(a=?) AS me FROM pg_tx WHERE st='held'", a))[0];
  if (c.me) return { e: "mine" };
  if (c.n >= SEATS) return { e: "full" };
  const box = boxOf(a), x = await look(a, box).catch(() => null);
  if (!x) return { e: "net" };
  if (x.bal < LOT) return { e: "lgns", bal: String(x.bal) };
  if (x.made) return { ok: 1, box, n: String(x.n), amt: String(LOT), dl: until(now) };
  if (shut(now)) return { e: "fight" }; // 机器人正忙着抢，这二十分钟顾不上建箱子
  if (!alive((await peek(db, "seen")).t, now)) return { e: "off" };
  if (await run(db, "UPDATE pg_box SET st='want' WHERE a=? AND st='made' AND t<?", a, now - MIN) || (await all(db, "SELECT 1 FROM pg_box WHERE a=?", a)).length) return { wait: 1 }; // 说建好了、一分钟了链上还是没有：再建一次
  if (!g.vip && !(await checkAtomicRateLimits(env, env.TEAM_KV, null, [{ name: "pgbox", key: "pgbox:" + await sha256Hex(normRateIp(ip)), ttlMs: DAY, limit: 3 }])).allowed) return { e: "busy" }; // 先建箱子后签字，是怕有的钱包把「还没代码的地址」当成个人地址报警；所以要防有人拿别人的地址刷，一个网络一天最多 3 个
  return await run(db, "INSERT INTO pg_box (a,box,st,t) SELECT ?,?,'want',? WHERE (SELECT COUNT(*) FROM pg_box WHERE t>?)<? ON CONFLICT(a) DO NOTHING", a, box, now, Math.floor(now / DAY) * DAY, NEW)
    || (await all(db, "SELECT 1 FROM pg_box WHERE a=?", a)).length ? { wait: 1 } : { e: "busy" };
}
/// 第二步：签好的字条交上来。什么都重新核一遍，过了才存
export async function put(env, db, origin, b) {
  const now = Date.now(), a = low(b.a), g = await may(db, origin, a), dl = Number(b.dl), h = low(b.k);
  if (g.e) return g;
  if (!/^0x[0-9a-f]{64}$/.test(h)) return { e: "old" };
  if (dl !== until(now) && dl !== until(now) - DAY / 1000) return { e: "old" }; // 差一天的也收：可能是跨过 07:44 那一下才签完
  const box = boxOf(a), x = await look(a, box).catch(() => null);
  if (!x) return { e: "net" };
  if (!x.made) return { e: "box" };
  if (x.bal < LOT) return { e: "lgns", bal: String(x.bal) };
  const s = signer(noteOf(a, box, x.n, dl), low(b.sig));
  if (s.a !== a) return { e: "sign" };
  for (const r of g.no ? await all(db, "SELECT h, a, box, n, t FROM pg_tx WHERE st='held' AND no=? AND a<>?", g.no, a) : []) { // 域名转到这个钱包了：原来那边的预约作废（和「抢算力」同一条规矩）
    if (await risky(db, r, now) || shut(Date.now())) return { e: "twin" };
    await turn(env, db, r.h, "void", { why: "你的创世域名换到别的钱包里约了，一个创世域名同时只能约一个钱包" });
  }
  try {
    // 单号是网页在他点「约上」那一下随机生成的，断线重送用同一个：点一次最多存成一单，取消以后才迟到的那一份也存不进来（别的单号也一样：这次请求来了以后他取消过，就不再存）。
    // 不能拿字条当单号：同一天取消了再约，钱包签出来的字条一模一样
    if (await run(db, "INSERT INTO pg_tx (h,a,box,no,dl,sig,n,st,t,t2) SELECT ?,?,?,?,?,?,?,'held',?,? WHERE (SELECT COUNT(*) FROM pg_tx WHERE st='held')<? AND NOT EXISTS (SELECT 1 FROM pg_tx WHERE a=? AND st<>'held' AND t2>?)", h, a, box, g.no, dl, s.sig, Number(x.n), now, now, SEATS, a, now)) return { ok: 1 };
    return { e: (await all(db, "SELECT COUNT(*) AS n FROM pg_tx WHERE st='held'"))[0].n < SEATS ? "gone" : "full" };
  } catch (e) { // 撞上「一个钱包一单」「一个域名一个钱包」了；都不是，就是库一时忙，请他再点一次
    const L = await all(db, "SELECT a FROM pg_tx WHERE st='held' AND (a=? OR (no=? AND no<>''))", a, g.no);
    return { e: L.some((r) => r.a === a) ? "mine" : L.length ? "twin" : "net" };
  }
}
export const cancelText = (h, t) => "取消抢大 G 的预约\n\n单号 " + h + "\n时间 " + t;
export async function cancel(db, b) {
  const a = low(b.a), h = low(b.h), t = Number(b.t), now = Date.now();
  if (shut(now)) return { e: "shut" };
  if (!(Math.abs(now - t) < 10 * MIN) || recoverAddress(cancelText(h, t), String(b.sig)) !== a) return { e: "sign" };
  const r = (await all(db, "SELECT a, box, n, t FROM pg_tx WHERE h=? AND a=? AND st='held'", h, a))[0];
  if (!r) return { e: "gone" };
  if (await risky(db, r, now)) return { e: "wait" };
  if (shut(Date.now())) return { e: "shut" }; // 查的时候拖过了 07:44：名单可能已经被取走了，不能再说「取消了」
  return await run(db, "UPDATE pg_tx SET st='drop', sig='', t2=? WHERE h=? AND a=? AND st='held'", now, h, a) ? { ok: 1, left: await given(a, r.box) } : { e: "gone" }; // left = 字条早就交上链了，LGNS 那边的授权数字还在：它不会自己清零，只是过期以后箱子动不了。页面上照实说
}

// ---------- 内部名单 ----------
/// 口令在接口文件里先核对过。add = 加这些，del = 去掉这些，都不给就是看一眼。去掉的人不再替他抢，签过的字条到期自己作废
export async function team(db, b) {
  const was = await crew(db), L = (x) => (Array.isArray(x) ? x.slice(0, 60).map(low).filter(isAddr) : []), add = L(b.add), del = L(b.del);
  const now = [...new Set([...was, ...add])].filter((a) => !del.includes(a) && !OURS.includes(a));
  if (now.length > 50) return { e: "many" };
  if (add.length || del.length) await keep(db, "team", now);
  const R = now.length ? await all(db, "SELECT a, st FROM pg_tx WHERE a IN (" + now.map(() => "?").join(",") + ") ORDER BY t", ...now) : []; // 同一个人后面的盖前面的：留下最近那一单
  return { ok: 1, team: now.map((a) => ({ a, st: (R.filter((r) => r.a === a).pop() || {}).st || "" })) };
}

// ---------- 机器人来说话 ----------
const SAY = {
  done: (r, x) => "🎉 大 G 抢到了\n" + md(x.day * DAY) + " 08:00 那一场，销毁了 500 LGNS，矿工费 " + x.fee + " LGNS。大 G 分 600 天慢慢释放，机器人每天替你领一次，直接进你的钱包（Anubis 链的 gLGNS），不用你动手。",
  void: (r, x) => "抢大 G 的预约作废了\n" + x.why + "。你的 LGNS 一枚没动。还想抢，重新约一次。",
  late: (r) => "抢大 G 的预约到期了\n" + (r.tries ? "抢了 " + r.tries + " 场，没抢到" : "这几天没有替你开抢：官方池子不够付、算下来不划算，或者官方有变动") + "。你的 LGNS 一枚没动。还想抢，再约一次。",
};
const tell = (env, a, txt, id) => env.TEAM_KV ? pushInbox(env.TEAM_KV, a, "sys", txt, LINK, id).catch(() => {}) : null;
// 换状态 + 通知本人。同一次变化只有一个人能改成，不会重复通知。抢到了的，不管这一单先前是什么状态都照实记：币已经真的烧了
async function turn(env, db, h, st, x = {}) {
  const r = (await all(db, "SELECT * FROM pg_tx WHERE h=?", h))[0];
  if (r && await run(db, "UPDATE pg_tx SET st=?, sig='', t2=?, why=?, tx=?, fee=?, day=MAX(day,?) WHERE h=? AND " + (st === "done" ? "st<>'done'" : "st='held'"), st, Date.now(), x.why || "", x.tx || "", x.fee || 0, x.day || 0, h)) await tell(env, r.a, SAY[st](r, x), "pg" + st + h.slice(2, 18));
}
const line = (s) => String(s || "").slice(0, 120);
async function note(db, d) { // 池子够付几天、成本、大约拿回多少：页面上给客户看的。proof = 已经有一份真的领到过大 G 了
  if (typeof d.cover === "number") await keep(db, "info", { cover: d.cover, pool: d.pool, due: d.due, fall: d.fall, price: d.price, back: d.back, proof: d.proof ? 1 : 0, cost: d.cost || ((await peek(db, "info")).v || {}).cost || 0, ok: d.ok === 0 ? 0 : 1, t: Date.now() });
}
async function mark(db, day, x) { // 最近 10 场的记录，同一场的覆盖
  const L = ((await peek(db, "runs")).v || []).filter((r) => r.day !== day);
  await keep(db, "runs", [{ day, ...x }, ...L].sort((p, q) => q.day - p.day).slice(0, 10));
}
const DO = {
  async todo(env, db) { // 取名单、取要建的箱子。ask = 今天这一场还欠一个结果，数清楚了报过来
    const now = Date.now(), R = (await peek(db, "runs")).v, T = [...OURS, ...await crew(db)];
    for (const r of await all(db, "SELECT h, dl FROM pg_tx WHERE st='held' AND dl<?", Math.floor(now / 1000))) if (told(R, r.dl * 1000)) await turn(env, db, r.h, "late"); // 最后那一场的结果报来以前不说「到期了，币没动」
    const [A, B, C] = (await db.batch([
      db.prepare("SELECT h, a, dl, sig, n FROM pg_tx WHERE st='held' AND t<? ORDER BY t LIMIT ?").bind(cut(now), SEATS),
      db.prepare("SELECT a FROM pg_box WHERE st='want' ORDER BY t LIMIT 20"),
      db.prepare("SELECT COUNT(*) AS n FROM pg_tx WHERE st='held' AND t<?").bind(Math.floor(now / DAY) * DAY - 16 * MIN),
    ])).map((r) => r.results || []);
    return { book: A.map((r) => ({ ...r, amt: Number(LOT), vip: T.includes(r.a) ? 1 : 0 })).filter((r) => OPEN || r.vip), box: B.map((r) => r.a), ask: C[0].n && !told(R, now) ? 1 : 0 };
  },
  async owned(env, db) { return { own: await all(db, "SELECT DISTINCT a, box FROM pg_tx WHERE st='done'") }; }, // 抢到过的人：要替他们领 600 天。机器人自己的记录丢了，从这里找回来
  async made(env, db, d) { for (const a of (d.box || []).filter(isAddr)) await run(db, "UPDATE pg_box SET st='made', t=? WHERE a=? AND st='want'", Date.now(), a); },
  async miss(env, db, d) { for (const h of Object.keys(d.miss || {}).filter(isHash)) await turn(env, db, h, "void", { why: line(d.miss[h]) }); },
  async done(env, db, d) { // 那一场的结果，按箱子报。哪一单由这里对：这个箱子在 07:44 以前最后约的那一单
    const day = Math.floor(Number(d.key) / 100), W = Object.keys(d.won || {}).filter((x) => isAddr(x) && isHash(d.won[x])), M = (d.miss || []).filter(isAddr), fee = Number(d.fee) || 0;
    const of = async (x) => (await all(db, "SELECT h, a, dl FROM pg_tx WHERE box=? AND t<? ORDER BY t DESC LIMIT 1", x, day * DAY - 16 * MIN))[0];
    for (const x of W) {
      const r = await of(x); if (!r) continue;
      await run(db, "INSERT INTO pg_box (a,box,st,t) VALUES (?,?,'made',?) ON CONFLICT(a) DO NOTHING", r.a, x, Date.now()); // 箱子的那一行万一丢了，到账就没处记
      await turn(env, db, r.h, "done", { tx: d.won[x], fee, day });
    }
    for (const x of M) {
      const o = await of(x), r = o && await run(db, "UPDATE pg_tx SET tries=tries+1, day=? WHERE h=? AND st='held' AND day<?", day, o.h, day) && (await all(db, "SELECT a, tries, dl FROM pg_tx WHERE h=?", o.h))[0];
      if (r && r.tries === 1) await tell(env, r.a, "今天没抢到大 G\n你的 LGNS 一枚没动。" + (r.dl * 1000 > Date.now() + 10 * MIN ? "预约还在，机器人明天接着替你抢，一直到 " + md(r.dl * 1000) + "。" : "") + "技术人员会继续升级优化。", "pgmiss" + o.h.slice(2, 18));
    }
    await note(db, d);
    await mark(db, day, { n: W.length + M.length, won: W.length, fee }); // 放最后：记上这一笔，取消和到期才放行
  },
  async skip(env, db, d) { await note(db, d); await mark(db, Math.floor(Number(d.key) / 100), { n: 0, won: 0, why: line(d.why) }); }, // 那天没开抢。机器人看过链上确实没有名单才会说
  async claimed(env, db, d) { // 每个箱子一共领到多少。一次最多报 100 个
    for (const x of Object.keys(d.got || {}).filter(isAddr).slice(0, 100)) {
      const v = Number(d.got[x]) || 0, r = (await all(db, "SELECT a, got FROM pg_box WHERE box=?", x))[0];
      if (r && v > r.got) { await run(db, "UPDATE pg_box SET got=? WHERE a=?", v, r.a); if (!r.got) await tell(env, r.a, "💰 大 G 开始到账了\n机器人替你领到了第一笔 gLGNS，已经在你的钱包里（Anubis 链）。以后每天领一次，不用你动手。", "pgfirst" + x.slice(2, 18)); }
    }
  },
  async state(env, db, d) { await note(db, d); },
  async pol(env, db, d) { await alertOwner(env, env.TEAM_KV, "pgpol:" + Math.floor(Date.now() / DAY), DAY / 1000, "抢大 G 的机器人缺 POL，今天会抢不成。\n请往 " + line(d.at) + " 转 " + Number(d.need) + " 个 POL（Polygon 网络）。转完它自己接着跑，不用点别的。", LINK); },
  async bad(env, db, d) { await alertOwner(env, env.TEAM_KV, "pgbad:" + Math.floor(Date.now() / DAY), DAY / 1000, "抢大 G 的机器人出了问题：" + line(d.why) + "\n把这句话发给技术人员。", LINK); },
};
/// 认签名不认口令。同一句话不能重放：时间只许往前走
export async function bot(env, db, b) {
  const t = Number(b.t), s = String(b.d || "");
  if (!(Math.abs(Date.now() - t) < 5 * MIN) || s.length > 60000) return { e: "time" };
  if (recoverAddress("pg-bot\n" + t + "\n" + toHex(keccak256(new TextEncoder().encode(s))), String(b.sig)) !== BOSS) return { e: "sign" };
  const d = JSON.parse(s), f = Object.prototype.hasOwnProperty.call(DO, d.what) && DO[d.what];
  if (!f) return { e: "what" };
  if (!await run(db, "INSERT INTO pg_kv (k,v,t) VALUES ('seen',?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v, t=excluded.t WHERE CAST(pg_kv.v AS INTEGER)<CAST(excluded.v AS INTEGER)", String(t), Date.now())) return { e: "again" };
  return { ok: 1, ...(await f(env, db, d)) };
}
