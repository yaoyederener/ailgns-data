// 战绩：每个板块替客户抢到了几笔、一共多少（站长 2026-12-30：「在抢算力的下面，每个板块抢成功了，中了多少，都统计高亮告诉客户」）
// 只从链上数：官方合约每成一笔就留一条记录，那笔交易末尾带本站记号的才算。网页报上来的一概不认，所以虚报不了，也不会数两遍（一笔交易只记一行）。
// 谁来数：有人打开「抢算力」那几页时顺便数一次，一分钟最多一次；开场前后不数，不跟抢的事争线路。跟压单、放行（lib/bondauto.js）各走各的，这里出错不影响它
import { ask, DAY, FIX, HOUR, LEDGER, MARK } from "./bondauto.js";
import { RPCS } from "./teamlib.js";

const VAULT = "0x9d46cb414e76237d3b83e2a1630481038368f217", PAID = "0x889d364b5102aee044ff370e2e6a836584e5618a16dce4f5b191459cf3903e58"; // 官方发 LGNS 的金库；「给谁发了多少」那条记录：代币、钱包、从哪个债券池来
const EV = { // 官方算力合约的三种「成功」记录，拿到多少算力在第几格
  "0x41fd86243836b698405554ae311d223dec7e355200f05fd658fb3adffe567668": ["dai", 1],
  "0x16b309670cfc6e855d1def7ee55e395827e8a8694f4c701ffe0adbc7b75121cc": ["burn", 1],
  "0xe674fbadd2941d70a5e75f65c3c894b6392b4f59a7892672da2253a7be6a62aa": ["ailgns", 3],
};
const OURS = new RegExp("(61696c67|" + MARK + "[0-9a-f]{24}(?:[0-9a-f]{14})?)$"); // 手点的末尾是 "ailg"，自动的末尾是 "ailg-auto" + 到期时间 + 取消用的锁（2027-01-01 起销毁的再多 7 字节，见 bondauto.js 的 SHAPE）
const START = 22925694, STEP = 4999; // 从 12 月 29 日 22:00（头一个助手上线前几分钟）数起；节点一次最多给 5000 块
const LIM = 700, BACK = 20; // 一段最多核 700 笔，多了就只数到那一块，剩下的下一段接着数（DAI 一场有 1,800 多笔，一口气数不完会永远卡在那）；每次都往回多数 20 块，补上节点当时漏给的
const pad = (a) => "0x" + a.slice(2).padStart(64, "0"), hex = (n) => "0x" + n.toString(16), low = (x) => String(x || "").toLowerCase();
const all = async (db, s, ...a) => (await db.prepare(s).bind(...a).all()).results || [];
const word = (d, i) => Number(BigInt("0x" + (d.slice(2 + 64 * i, 66 + 64 * i) || "0")));

const ready = new WeakSet();
async function table(db) {
  if (ready.has(db)) return;
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS ba_win (h TEXT PRIMARY KEY, k TEXT NOT NULL, a TEXT NOT NULL, v REAL NOT NULL, t INTEGER NOT NULL)"), // 哪一笔、哪个板块、谁、拿到多少（LGNS 或算力）、什么时候
    db.prepare("CREATE INDEX IF NOT EXISTS ba_win_a ON ba_win (a)"), db.prepare("CREATE INDEX IF NOT EXISTS ba_win_k ON ba_win (k, t)"),
    db.prepare("INSERT INTO ba_kv (k,v,t) VALUES ('w:cur',?,0) ON CONFLICT(k) DO NOTHING").bind(String(START)),
  ]);
  ready.add(db);
}
// 问节点：每一项都答上来的才算，不然换下一个节点；都不行就返回 null，这次不数，进度不动。k：从第几个节点问起，几批一起问的时候错开
async function read(Q, good, k) {
  const t = JSON.stringify(Q.map(([method, params], id) => ({ jsonrpc: "2.0", id, method, params })));
  for (let i = 0; i < RPCS.length; i++) {
    const j = await ask(RPCS[((k || 0) + i) % RPCS.length], t, 8000).catch(() => null), o = new Array(Q.length).fill(null);
    if (Array.isArray(j)) for (const x of j) if (x && x.id >= 0 && x.id < Q.length && x.result !== undefined) o[x.id] = x.result;
    if (o.every((x) => x !== null) && (!good || good(o))) return o;
  }
  return null;
}
// 很多笔分成几批，三批一起问；有一批没答全，这一段就不算
async function lots(L, n, q) {
  const P = [], out = []; for (let i = 0; i < L.length; i += n) P.push(L.slice(i, i + n));
  for (let i = 0; i < P.length; i += 3) { const R = await Promise.all(P.slice(i, i + 3).map((x, j) => read(x.map(q), null, j))); if (R.some((x) => !x)) return null; R.forEach((x) => out.push(...x)); }
  return out;
}
/// 接着上次数到的那一块往下数。一段最多 5000 块（约 83 分钟）；数了 12 秒就不再开新的一段，剩下的下次再数
export async function count(db, ms) {
  const now = Date.now(), m = now % HOUR; await table(db);
  if (m > HOUR - 90e3 || m < 30e3) return 0; // 快整点了、刚整点：不数（11:59 也在里面）
  const c = (await all(db, "SELECT v, t FROM ba_kv WHERE k='w:cur'"))[0]; if (!c || now - c.t < 60e3) return 0;
  if (!((await db.prepare("UPDATE ba_kv SET t=? WHERE k='w:cur' AND t=?").bind(now, c.t).run()).meta || {}).changes) return 0; // 几个人同时来，只有一个数
  const cur = Number(c.v); let from = cur + 1 - BACK, n = 0;
  for (let go = true; go; go = Date.now() - now < (ms || 12e3)) { // 至少数一段
    const head = await read([["eth_blockNumber", []]]); if (!head) break;
    const top = parseInt(head[0], 16) - 5; let to = Math.min(top, from + STEP); if (to < from) break;
    const span = { fromBlock: hex(from), toBlock: hex(to) };
    const L = await read([["eth_blockNumber", []], ["eth_getLogs", [{ address: LEDGER, topics: [Object.keys(EV)], ...span }]], ["eth_getLogs", [{ address: VAULT, topics: [PAID, null, null, pad(FIX)], ...span }]]], (o) => parseInt(o[0], 16) >= to && Array.isArray(o[1]) && Array.isArray(o[2])); // 这个节点自己要先走到 to 那一块，不然它会少给、还不吭声
    if (!L) break;
    const W = new Map(); let last = 0, more = 0; // 交易 → 哪个板块、谁、拿到多少、第几块
    for (const l of L[1].concat(L[2]).map((x) => ({ ...x, b: parseInt(x.blockNumber, 16) })).sort((x, y) => x.b - y.b)) {
      if (more >= LIM && l.b > last) { to = l.b - 1; break; }
      const h = low(l.transactionHash), e = EV[low(l.topics[0])]; last = l.b; if (l.b > cur && !W.has(h)) more++; // 往回重数的那 20 块不占名额，不然人多的时候会原地打转
      if (e) W.set(h, { k: e[0], a: "0x" + low(l.topics[1]).slice(-40), v: word(l.data, e[1]) / 1e18, b: l.b });
      else { const w = W.get(h) || { k: "bond", a: "0x" + low(l.topics[2]).slice(-40), v: 0, b: l.b }; w.v += word(l.data, 0) / 1e9; W.set(h, w); } // 一次领几笔债券的，加在一起
    }
    const H = [...W.keys()], X = await lots(H, 250, (h) => ["eth_getTransactionByHash", [h]]); if (!X) break;
    const mine = H.filter((h, i) => OURS.test(low(X[i].input))), B = [...new Set(mine.map((h) => W.get(h).b))], T = await lots(B, 100, (b) => ["eth_getBlockByNumber", [hex(b), false]]); if (!T) break;
    const S = mine.map((h) => { const w = W.get(h); return db.prepare("INSERT INTO ba_win (h,k,a,v,t) VALUES (?,?,?,?,?) ON CONFLICT(h) DO NOTHING").bind(h, w.k, w.a, w.v, parseInt(T[B.indexOf(w.b)].timestamp, 16) * 1000); });
    for (let j = 0; j < S.length; j += 50) await db.batch(S.slice(j, j + 50));
    await db.prepare("UPDATE ba_kv SET v=? WHERE k='w:cur'").bind(String(to)).run(); // 先记战绩、再挪进度：中间断了，下次重数一遍，同一笔不会记两行
    n += mine.length; from = to + 1; if (to >= top) break;
  }
  return n;
}
// 一场从什么时候算起：债券是整点，两种销毁是当天，DAI 是 0 点和 12 点（北京时间）
const round = { bond: (t) => Math.floor(t / HOUR) * HOUR, dai: (t) => Math.floor((t + 8 * HOUR) / (12 * HOUR)) * 12 * HOUR - 8 * HOUR, burn: (t) => Math.floor((t + 8 * HOUR) / DAY) * DAY - 8 * HOUR };
round.ailgns = round.burn;
/// 给页面看的：{ 板块: { n 几笔, v 一共多少, t 最近成的那一场, ln 那一场几笔, lv 那一场多少 } }
export async function wins(db) {
  await table(db);
  const S = await all(db, "SELECT k, COUNT(*) AS n, SUM(v) AS v, MAX(t) AS t FROM ba_win GROUP BY k"), out = {};
  const R = await Promise.all(S.map((s) => all(db, "SELECT COUNT(*) AS n, SUM(v) AS v FROM ba_win WHERE k=? AND t>=?", s.k, round[s.k](s.t))));
  S.forEach((s, i) => { out[s.k] = { n: s.n, v: s.v, t: round[s.k](s.t), ln: R[i][0].n, lv: R[i][0].v }; });
  return out;
}
/// 某个钱包自己的：{ 板块: { mn 几笔, mv 多少 } }
export async function own(db, a) { // 表在上面 wins 里已经建好
  const o = {};
  for (const m of await all(db, "SELECT k, COUNT(*) AS n, SUM(v) AS v FROM ba_win WHERE a=? GROUP BY k", a)) o[m.k] = { mn: m.n, mv: m.v };
  return o;
}
