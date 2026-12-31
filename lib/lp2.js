// LP 拼车 V2 · 规则和记账。只做计算：不读链、不碰数据库、不看钟。读链和落库在 functions/api/lp2.js，页面在 lp2.js。
//
// 三条铁律（对不上就抛错，这一步整个不写）：
//   ① 两边座位永远一样多：AiLGNS 端座位之和 = LGNS 端座位之和 = 押在官方池子里的 LP；
//   ② 分出去的永远不多于收到的，除不尽的零头归平台；
//   ③ 账是照着链上的回执一笔一笔记的，页面和客户报上来的数字一律不用。
//
// 记账单位全是整数：AiLGNS 记到小数点后 9 位、LGNS 后 6 位、LP 后 12 位，都小于 2^53；乘除走 BigInt，向下取整。
// 名词：票 dep = 排队等上车的一笔币；座位 pos = 已经上车的一份 LP；单 pay = 要付给别人的一笔钱；轮 rnd = 从官方领到的一次收益；s = "a"（AiLGNS 端）或 "b"（LGNS 端）。

export const AIL = "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb", LGNS = "0x4d1d808a081fdac440703b3765fc61f8028c06b8", DAI = "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14";
export const PAIR = "0xc5029d6e80d2fdce321b2b51010e9ce3b1edf1a2", ROUTER = "0x0527935979d10685b8571fa02a8dedbd6f3024e3", GAUGE = "0x5ddc8a13eabda89593beb885ab8b2afda26a3587", TURB = "0xe884a336550a4482ca6a17a3f93aa30ed4ed9bad"; // 官方的池子、路由、质押、涡轮
export const SEND = "0x5de6907df4af1e21fbae8b0031139c73c77227c1"; // 批量发币合约（contracts/AilgnsBatchTransferV2.sol）：同一个单号只付得出去一次，没有管理员，不存币
export const COIN = { a: AIL, b: LGNS };

export const UA = 1e9, UB = 1e6, UL = 1e12;                              // 1 个币 = 多少记账单位
export const WA = 10n ** 9n, WB = 10n ** 3n, WL = 10n ** 6n;             // 1 个记账单位 = 链上多少最小单位
export const PER = { a: WA, b: WB };
export const CUT = { back: 800, a: 5000, b: 4000 };                      // 万分之几：先扣 8% 涡轮成本，剩下的 AiLGNS 端 50%、LGNS 端 40%，其余是平台服务费。团队长的奖励从平台服务费里出，比例存在数据库里
export const CHIEFS = 108;                                               // 团队长一共几个席位（站长 2027-01-01 定），先到先得
export const LOCK = 30 * 86400;                                          // 本金锁 30 天（秒）
export const MIN = { a: 1e6, b: 1e7 }, MINCAR = 2e8, MINLP = 1.75e8, MINPUT = 7.5e7; // 最少收 0.001 AiLGNS / 10 LGNS（约 1 DAI）；一班最少加 0.2 AiLGNS；官方规定押不到 100 DAI 的不收、剩下不到 100 DAI 的强制全退：拆完至少留每边 0.175 AiLGNS（约 350 DAI），每边不到 0.075 AiLGNS 的先不去押
const times = (px) => (px > 0 && px < 700 ? 700 / px : px > 1000 ? 1000 / px : 1); // 官方那条线是按 DAI 算的：1 AiLGNS 跌到 700 DAI 以下，上面三个最低数跟着加；涨到 1,000 以上，后两个跟着减（一班最少加多少不减：刚加完就跌回来，也还够去押）
export const dayOf = (sec) => Math.floor((sec - 1790524800) / 86400) + 1; // 官方的第几天（北京时间 0 点换日，2026-09-28 是第 1 天）

const MAX = 9007199254740991n, WAIT = 1e6;                               // WAIT：新加的 LP 还没质押，不知道从哪天开始有收益
const bad = (m) => { throw new Error("LP2 " + m); };
const say = (m) => { throw Object.assign(new Error(m), { say: true }); }; // 给人看的话
const num = (n) => (n < 0n || n > MAX ? bad("数目超出范围") : Number(n));
const int = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : bad("不是合法的数目 " + n));
export const down = (wei, per) => num(BigInt(wei) / per);                // 链上数 → 记账单位，向下取整（记客户的钱、记得到的 LP）
export const up = (wei, per) => num((BigInt(wei) + per - 1n) / per);     // 向上取整（记花掉的币：账上不能比链上少扣）
export const wei = (u, per) => BigInt(int(u)) * per;
export const md = (a, b, c) => (c > 0 ? num(BigInt(int(a)) * BigInt(int(b)) / BigInt(int(c))) : bad("除数是 0"));                     // a×b÷c 向下
export const mu = (a, b, c) => (c > 0 ? num((BigInt(int(a)) * BigInt(int(b)) + BigInt(c) - 1n) / BigInt(int(c))) : bad("除数是 0")); // a×b÷c 向上
export const sum = (L, f) => L.reduce((n, x) => n + f(x), 0);
const same = (x) => x, side = (L, k) => L.filter((x) => x.s === k);

// ---------- 算钱 ----------
// 按权重分，向下取整：加起来不超过 total（分收益用，零头归平台）
export function floors(total, W) { const s = sum(W, int); return W.map((w) => (s > 0 ? md(total, w, s) : 0)); }
// 按权重分，加起来正好等于 total（分座位用）：零头一个一个补给除不尽的人，谁都最多多 1，不会超过他自己有的
export function exact(total, W) {
  const s = sum(W, int); if (!(s > 0)) return total === 0 ? W.map(() => 0) : bad("没有人可以分座位");
  const r = floors(total, W); let k = total - sum(r, same); for (let i = 0; i < W.length && k > 0; i++) if (BigInt(total) * BigInt(W[i]) % BigInt(s) !== 0n) { r[i]++; k--; }
  return k ? bad("座位的零头没分完") : r;
}
// 从排队的票里拿够 need：① 被动退回来的最先；② 自己社区的名额 quota；③ 剩下的先来先上。返回每张票拿走多少
export function take(deps, need, quota) {
  const got = deps.map(() => 0); let left = int(need);
  const grab = (i, lim) => { const n = Math.min(left, deps[i].q - got[i], lim); if (n > 0) { got[i] += n; left -= n; return n; } return 0; };
  deps.forEach((d, i) => { if (d.src === "bk") grab(i, left); });
  if (quota) deps.forEach((d, i) => { if (d.lead && quota[d.lead] > 0) quota[d.lead] -= grab(i, quota[d.lead]); });
  deps.forEach((d, i) => { grab(i, left); });
  return left === 0 ? got : bad("排队的币不够");
}
// 要下车的人排好队（先申请的先走），从里面拿 lp 份座位出来。lv = 1 等人接的也算，lv = 2 只算「不等了」的
function leave(pos, k, lp, lv) {
  const R = []; let left = lp;
  for (const p of side(pos, k).filter((x) => x.out >= lv && x.lp > 0).sort((x, y) => x.ot - y.ot || x.id - y.id)) { const n = Math.min(left, p.lp); if (n > 0) { R.push({ p, lp: n }); left -= n; } }
  return left === 0 ? R : bad("要下车的座位不够");
}
// 核对两边座位一样多，而且等于押着的 LP
export function level(pos, lp) { const A = sum(side(pos, "a"), (p) => int(p.lp)), B = sum(side(pos, "b"), (p) => int(p.lp)); if (A !== B || A !== lp) bad("两边座位对不上：" + A + " / " + B + " / " + lp); }

// 发车前先算好这一班怎么走。pool = { ra, rb, ls }：官方池子里的 AiLGNS、LGNS、LP 总量；room = 离总额上限还能加多少 AiLGNS
//   让座：有人要下车、又有人带同一种币排队，座位直接让给他，按官方池子当时的价付，下车的人一分不扣；
//   拆 LP：等不到人接、又选了「不等了」的，才去官方拆；
//   加池：剩下两边配得上的，一起加进去。（有人排队就不会轮到拆，所以拆和加不会在同一班）
export function planCar({ deps, pos, pool, room }) {
  const { ra, rb, ls } = pool; [ra, rb, ls].forEach((n) => { if (!(int(n) > 0)) bad("池子读数不对"); });
  const R = { a: ra, b: rb }, least = Math.ceil(MINCAR * Math.max(1, times(pool.px))), keep = mu(Math.ceil(MINLP * times(pool.px)), ls, ra); // 1 LP 值多少跟着池子变，所以按这一刻的池子折算
  const sw = {}, pay = {}, rest = {}, hur = {};
  for (const k of ["a", "b"]) {
    const q = sum(side(deps, k), (d) => d.q), want = sum(side(pos, k).filter((p) => p.out), (p) => p.lp);
    sw[k] = Math.min(want, md(q, ls, R[k])); pay[k] = mu(sw[k], R[k], ls); rest[k] = q - pay[k];
    const gone = new Map(leave(pos, k, sw[k], 1).map((x) => [x.p.id, x.lp]));
    hur[k] = sum(side(pos, k).filter((p) => p.out === 2), (p) => p.lp - (gone.get(p.id) || 0));
  }
  let x = Math.max(hur.a, hur.b), a = 0, b = 0, bx = 0; const lp = sum(side(pos, "a"), (p) => p.lp - (p.wet || 0)); // 只有真押在官方那里的才拆得了：加进了池子、还没去押的（wet）不算
  if (lp - x > 0 && lp - x < keep) { x = Math.max(0, lp - keep); if (x < keep / 5) x = 0; }             // 拆完只剩一点点，官方会强制全退：留够官方的最低数，这一班先拆大头
  if (x < 1e5) x = 0;                                                                                  // 让座让剩的一丁点（不到 0.1 DAI），不值得去官方拆一趟，等下次有人接
  if (!x) { a = Math.min(rest.a, md(rest.b, ra, rb), int(room)); if (a < least) a = 0; b = mu(a, rb, ra); bx = Math.min(rest.b, mu(b, 1003, 1000)); } // LGNS 多备 0.3%，池子的价动一点也加得进去
  return { pool, swA: sw.a, swB: sw.b, payA: pay.a, payB: pay.b, hurA: Math.min(hur.a, x), hurB: Math.min(hur.b, x), x, a, b, bx, ids: deps.map((d) => d.id) };
}

// 这一班开完了。used = { a, b, lp }：链上真用掉的两种币、真得到的 LP（只让座就全是 0）
// 返回要改的：票剩多少 dep、旧座位剩多少 cut、新座位 seat（nw = 里面新加的 LP，第二天才开始有收益）、下车的人该拿多少 out
export function doneCar({ deps, pos, lp }, plan, used, t) {
  const { ra, rb, ls } = plan.pool, R = { a: ra, b: rb }, ids = new Set(plan.ids), on = deps.filter((d) => ids.has(d.id)), S = { a: side(on, "a"), b: side(on, "b") };
  const old = { a: plan.swA, b: plan.swB }, need = { a: plan.payA + int(used.a), b: plan.payB + int(used.b) }, full = (k) => { const q = sum(S[k], (d) => d.q); return q > 0 ? need[k] / q : 0; };
  const k1 = full("a") >= full("b") ? "a" : "b", k2 = k1 === "a" ? "b" : "a", got = {}, quota = {};       // 更紧的那一边先定，另一边先给同一个社区的人
  got[k1] = take(S[k1], need[k1]); S[k1].forEach((d, i) => { if (d.lead && got[k1][i]) quota[d.lead] = (quota[d.lead] || 0) + md(got[k1][i], need[k2], need[k1]); });
  got[k2] = take(S[k2], need[k2], quota);
  const dep = [], cut = [], seat = [], out = [];
  for (const k of ["a", "b"]) {
    const o = exact(old[k], got[k]), w = exact(int(used.lp), got[k]), m = new Map();
    S[k].forEach((d, i) => {
      if (!got[k][i]) return; dep.push({ id: d.id, q: d.q - got[k][i], use: got[k][i] });
      const lock = d.src === "in" ? t + LOCK : d.lock || 0, key = d.u + lock, s = m.get(key) || { u: d.u, s: k, lock, lp: 0, nw: 0, n: 0 }; // 本金锁 30 天；复投进来的不锁；被动退回来的沿用原来的锁
      s.lp += o[i] + w[i]; s.nw += w[i]; s.n += got[k][i]; m.set(key, s);
    });
    seat.push(...[...m.values()].filter((s) => s.lp > 0));
    for (const { p, lp: n } of leave(pos, k, old[k], 1)) { cut.push({ id: p.id, lp: p.lp - n }); out.push({ u: p.u, s: k, n: md(n, R[k], ls) }); }
  }
  const now = new Map(cut.map((c) => [c.id, c.lp])); level(pos.map((p) => ({ s: p.s, lp: now.has(p.id) ? now.get(p.id) : p.lp })).concat(seat), lp + used.lp);
  if (sum(side(out, "a"), (o) => o.n) > plan.payA || sum(side(out, "b"), (o) => o.n) > plan.payB) bad("让座付多了");
  return { dep, cut, seat, out, lp: lp + used.lp };
}

// 官方拆 LP 拆完了。got = { a, b }：真到手的两种币（官方已经扣掉 5% 的 LP）
// 一份 LP 是两个人合的，拆的时候搭档也被带下来：两边正好都有人要走，各付各的 5%；对面没人走，搭档的币退回排队、下一班最先上，他被扣的那一半由要走的人补给他
// got.out / got.got：官方收走多少 LP、真拆了多少。搭档亏的 = 官方扣掉的那几成，按拆出来的币算（拿发车时的旧价去减，中间价格一动就会多扣或少补）
export function doneExit({ pos, lp }, plan, got) {
  const x = plan.x, lost = Math.max(0, int(got.out) - int(got.got)), G = { a: int(got.a), b: int(got.b) }, hur = { a: plan.hurA, b: plan.hurB };
  if (!(x > 0) || x !== Math.max(hur.a, hur.b) || x > lp) bad("拆的数量不对");
  const cut = [], out = [], back = [], comp = [], left = new Map(pos.map((p) => [p.id, p.lp]));
  for (const k of ["a", "b"]) {
    const alone = x - hur[k === "a" ? "b" : "a"], go = leave(pos, k, hur[k], 2), drag = x - hur[k];     // alone：我这边带着没想走的搭档一起拆的份数；drag：我这边被带下来的份数
    const mine = md(G[k], hur[k], x), loss = lost && alone > 0 && got.got > 0 ? md(md(G[k], alone, x), lost, got.got) : 0, give = Math.min(mine, loss);
    floors(mine - give, go.map((g) => g.lp)).forEach((n, i) => { const { p, lp: c } = go[i]; left.set(p.id, left.get(p.id) - c); out.push({ u: p.u, s: k, n }); });
    if (drag > 0) {
      const dry = (p) => left.get(p.id) - (p.wet || 0), all = side(pos, k).filter((p) => dry(p) > 0), stay = [], w = []; let need = drag;      // 先拆本来就在等人接的（gone：币直接发给他，不再排队），再拆别人；冻结的座位不到不得已不动
      for (const T of [all.filter((p) => p.out), all.filter((p) => !p.out && !p.hold), all.filter((p) => !p.out && p.hold)]) { const Q = T.map(dry), n = Math.min(need, sum(Q, same)); if (n > 0) { stay.push(...T); w.push(...exact(n, Q)); need -= n; } }
      if (need) bad("能拆的座位不够");
      floors(G[k] - mine, w).forEach((n, i) => { if (w[i] > 0) { left.set(stay[i].id, left.get(stay[i].id) - w[i]); back.push({ u: stay[i].u, s: k, n, lock: stay[i].lock, lp: w[i], gone: stay[i].out ? 1 : 0 }); } });
    }
    if (give > 0) comp.push({ k, give });
  }
  for (const { k, give } of comp) { const w = back.filter((b) => b.s !== k); floors(give, w.map((b) => b.lp)).forEach((n, i) => { w[i].comp = n; w[i].ck = k; }); }
  pos.forEach((p) => { if (left.get(p.id) !== p.lp) cut.push({ id: p.id, lp: int(left.get(p.id)) }); });
  level(pos.map((p) => ({ s: p.s, lp: left.get(p.id) })), lp - x);
  for (const k of ["a", "b"]) if (sum(side(out, k), (r) => r.n) + sum(side(back, k), (r) => r.n) + sum(back.filter((r) => r.ck === k), (r) => r.comp) > G[k]) bad("拆 LP 分多了");
  return { cut, out, back, lp: lp - x };
}

// 每个座位这一轮该算多少收益（单位 1e-12 AiLGNS）。官方每天凌晨给前一天发一次，合约里记着「每 1 LP 到第 d 天为止累计发了多少」= acc(d)；
// LP 从质押的第二天起算，所以座位里新加的 nw 从第 nwd 天才开始有；让座接来的是老 LP，当天就有。d0 = 上次领到第几天，d1 = 这次领到第几天
export function weights(pos, d0, d1, acc) {
  return pos.map((p) => num((BigInt(p.lp - p.nw) * (acc(d1) - acc(d0)) + BigInt(p.nw) * (acc(d1) - acc(Math.min(d1, Math.max(d0, p.nwd - 1))))) / 10n ** 18n));
}
// 一轮收益怎么分。gross = 领到的 AiLGNS；seats = [{ u, s, w, lead }]，lead 为空 = 上面没有团队长；rate = 团队长拿万分之几（从平台那份里出，一笔钱只奖励一位）
export function settle(gross, seats, rate) {
  if (!(int(rate) <= 10000 - CUT.a - CUT.b)) bad("团队长比例不对");
  const G = int(gross), back = md(G, CUT.back, 10000), net = G - back, bal = new Map(), led = new Map(), tot = { a: 0, b: 0 }, add = (m, k, n) => { if (n > 0) m.set(k, (m.get(k) || 0) + n); }; let paid = 0;
  for (const k of ["a", "b"]) {
    const L = side(seats, k).filter((s) => s.w > 0), W = sum(L, (s) => int(s.w)); if (!W) continue;
    const mine = md(net, CUT[k], 10000), lead = md(net, rate, 20000);                                   // 两端的本金一样多，团队长的奖励两端各算一半
    L.forEach((s) => { const n = md(mine, s.w, W); add(bal, s.u, n); tot[k] += n; if (s.lead) { const m = md(lead, s.w, W); add(led, s.lead, m); paid += m; } });
  }
  paid += tot.a + tot.b; if (paid > md(net, CUT.a + CUT.b + rate, 10000)) bad("分多了");
  return { bal: [...bal], led: [...led], a: tot.a, b: tot.b, own: G - paid };
}

// ---------- 从一张回执里认出发生了什么 ----------
// 只认官方合约（地址对得上）自己发出来的、写着专户名字的事件；币的进出只看 Transfer。tx = { h, to, ts, logs: [{ a, tp, d, i }] }，地址全小写
const X = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const EV = {
  [GAUGE + "0x693a32817c645380cf5c71b9503bd14fe41b7bba336e91dbd4adbcbb298ac7af"]: "claim",  // 领收益（进涡轮，不进钱包）
  [GAUGE + "0xfc084cbddaa92e3411a5c178da42c69bd94c947ba4829745e9bcb8f0da089d08"]: "stake",  // 质押 LP：数量、从第几天开始有收益
  [GAUGE + "0xb4d0c10ea3e31ca248d8e4a6b97d8eb511ddb73723e35dc7544997061e33a28e"]: "exit",   // 退出质押：退了多少、到手多少
  [TURB + "0xacaa259a17211f2c464e051f86e9a8b4fccdd520290cc654066eb91e6d23359a"]: "act",     // 开涡轮：锁多少（当场买回同样多，进钱包）
  [TURB + "0x637020ebb8ccbf14c8f25e1eedb5607bdfdea103007688b670c190a0dc5b29ce"]: "unl",     // 解锁：到手多少
  [ROUTER + "0x43c967b388d3a4ccad3f7ab80167852e322e5a3fde9893f530252281b2ae8b70"]: "add",   // 加池：用掉两种币、得到 LP
  [ROUTER + "0xd765e08eef31c0983ecca03ecd166297ac485ecd5dd69e291c848f0a020333c1"]: "rem",   // 拆池：LP、拿回两种币
  [SEND + "0xe6659b5a92a89562a7f091ee8d0d6c7c599b2897bf4caadbef5871a605f69ce7"]: "pay",     // 发出去一笔：币、单号、收款人、数量
};
const word = (d, i) => BigInt("0x" + (d.slice(2 + 64 * i, 66 + 64 * i) || "0")), who = (t) => "0x" + String(t).slice(-40).toLowerCase(), pad = (a) => "0x" + a.slice(2).padStart(64, "0");
export function facts(tx, V) {
  const me = pad(V), F = { in: [], a: 0n, b: 0n, l: 0n, claim: 0n, stake: 0n, day: 0, act: 0n, unl: 0n, exit: null, add: null, rem: null, pay: [], mine: false, odd: "" }, spent = { a: 0n, b: 0n }, adds = [];
  for (const l of tx.logs) {
    const s = l.a === AIL ? "a" : l.a === LGNS ? "b" : l.a === PAIR ? "l" : "";
    if (s && l.tp[0] === X && l.tp.length === 3) {
      const v = word(l.d, 0), from = l.tp[1] === me, to = l.tp[2] === me; if (from === to) continue;
      F[s] += to ? v : -v; if (from) { F.mine = true; if (s !== "l" && who(l.tp[2]) === ROUTER) spent[s] += v; } else if (s !== "l" && !/^dust/.test(tx.h)) F.in.push({ s, u: who(l.tp[1]), v, i: l.i }); // dust：接口那边把一堆零碎转账合成的一条，只进余额，不是谁的上车票
    }
    const k = EV[l.a + l.tp[0]]; if (!k || l.tp[1] !== me) continue;
    if (l.a === GAUGE && who(l.tp[2]) !== PAIR) { F.odd = "动了别的池子"; continue; }                       // 只管 AiLGNS/LGNS 这一个池子
    if (k === "claim") { F.claim += word(l.d, 0); continue; }
    if (k !== "add") F.mine = true;                                                                      // 加池：专户自己出了币的，上面转出去那条已经记成自己的了
    if (k === "stake") { F.stake += word(l.d, 0); F.day = Number(word(l.d, 1)); }
    if (k === "act") F.act += word(l.d, 0);
    if (k === "unl") F.unl += word(l.d, 0);
    if (k === "pay") F.pay.push({ s: who(l.tp[2]) === AIL ? "a" : who(l.tp[2]) === LGNS ? "b" : "", id: l.tp[3], to: who(l.d.slice(0, 66)), v: word(l.d, 1) });
    if (k === "exit") { if (F.exit) F.odd = "一笔交易里退了两次"; F.exit = { out: word(l.d, 0) + (F.exit ? F.exit.out : 0n), got: word(l.d, 1) + (F.exit ? F.exit.got : 0n) }; }
    if (k === "add" || k === "rem") {
      if (who(l.d.slice(0, 66)) !== AIL || who(l.d.slice(0, 130)) !== LGNS) continue;
      const n = [2, 3, 4].map((i) => word(l.d, i)); if (k === "add") adds.push({ a: n[0], b: n[1], lp: n[2] }); else { if (F.rem) F.odd = "一笔交易里拆了两次池子"; F.rem = { lp: n[0], a: n[1], b: n[2] }; }
    }
  }
  if (spent.a > 0n || spent.b > 0n) { F.add = adds.find((z) => z.a === spent.a && z.b === spent.b) || null; if (!F.add) F.odd = "专户的币转给了官方加池合约，和发车对不上"; } // 专户没出币 = 别人替我们加的池，不算发车，也不用停
  return F;
}

// ---------- 记账 ----------
// S = 整本活账：cfg 设置；n 账面合计 { qa, qb 排队的两种币, ba 客户余额, oa, ob 没付的单, lp 座位, dd 收益领到第几天, car 上一班什么时候 }；
//     w 链上累计（最小单位）{ ca, cb, cl 专户钱包里的 AiLGNS / LGNS / LP, cs 质押着的 LP, cc 领进涡轮的, cu 解锁出来的, cr 已经分给大家的, ex 平台该得的 }；
//     usr, dep, pos, pay, rnd 各表还有效的行；job 正在走的一班；odd 没料到的事（有一条就停下所有出钱的步骤，等人看过）；ids 各表用到第几号；
//     h, t 现在记的是哪笔交易、什么时间；W 这一步动过的行，由接口一次写进数据库
export const clean = (S) => { S.W = { usr: new Set(), dep: new Set(), pos: new Set(), pay: new Set(), rnd: new Set(), led: [] }; return S; };
const mark = (S, k, r) => { S.W[k].add(r); return r; };
const add = (S, k, r) => { r.id = ++S.ids[k]; S[k].push(r); return mark(S, k, r); };
const note = (S, u, k, s, n) => S.W.led.push({ u, k, s, n, x: S.h, t: S.t });
const odd = (S, m) => S.odd.push({ h: S.h, m });
export const person = (S, u) => { let r = S.usr.get(u); if (!r) { r = { u, bal: 0, mode: 1, hold: 0, dst: "", up: 0, lead: "", old: 0, t: S.t, got: 0, led: 0, ga: 0 }; S.usr.set(u, r); } return mark(S, "usr", r); };
const extra = (S) => sum(S.pos.filter((p) => p.s === "p"), (p) => p.lp);                                 // 多押进去的 LP（别人送的、手抖多押的）：归平台，座位记成 s = "p"，不影响客户怎么分
const firm = (S) => S.n.lp - sum(side(S.pos, "a"), (p) => (p.nwd === WAIT ? p.nw : 0));                    // 客户的座位里，真押在官方那里的
export const rides = (S, u) => S.pos.some((p) => p.u === u && !p.out && p.s !== "p") || S.dep.some((d) => d.u === u && d.src !== "?" && d.q >= MIN[d.s]); // 还在车上（没申请下车）或者还在排队（上车时配剩的零头不算）
const order = (S, u, s, n, why) => { if (!(int(n) > 0)) return; const r = S.usr.get(u); add(S, "pay", { u, dst: (r && r.dst) || u, s, n, why, h: "", t: S.t }); S.n["o" + s] += n; };
const queue = (S, x, u, s, q, src, lock) => { if (!(int(q) > 0)) return; add(S, "dep", { x, u, s, q, n: q, src, lock, t: S.t }); S.n["q" + s] += q; };
const drop = (S, d) => { S.n["q" + d.s] -= d.q; mark(S, "dep", d).q = 0; S.dep = S.dep.filter((x) => x.q > 0); };
const refund = (S, d) => { order(S, d.u, d.s, d.q, "back"); note(S, d.u, "back", d.s, d.q); drop(S, d); };
// 余额该发就发：选了「每天发到钱包」的，或者车上已经没有他的人
const flush = (S, u) => { const r = person(S, u); if (r.bal < MIN.a || r.hold || (r.mode && rides(S, u))) return; order(S, u, "a", r.bal, "w"); S.n.ba -= r.bal; r.bal = 0; };
const cutSeats = (S, cut) => { cut.forEach((c) => { const p = mark(S, "pos", S.pos.find((x) => x.id === c.id)); p.n = md(p.n, c.lp, p.lp); p.lp = c.lp; p.nw = Math.min(p.nw, c.lp); }); S.pos = S.pos.filter((p) => p.lp > 0); };
const each = (L) => { const m = new Map(); L.forEach((o) => { const k = o.u + o.s, z = m.get(k); if (z) z.n += o.n; else m.set(k, { u: o.u, s: o.s, n: o.n }); }); return [...m.values()]; }; // 同一个人有好几个座位：同一种币合成一笔，少发几单
const goOff = (S, L) => each(L).forEach((o) => { note(S, o.u, "off", o.s, o.n); order(S, o.u, o.s, o.n, "off"); });
// 这一班能动的票和座位：没认领的、冻结的人的都不动（谁冻结着，按安排这一班的那一刻算到走完：ice。半路上冻结、解冻，只管发不发钱）；还没生效的座位，点了下车也先不动。wet = 里面还没生效的那一块
const live = (S) => { const ice = S.job && S.job.ice, ok = (r) => { const p = S.usr.get(r.u); return !!p && !(ice ? ice.includes(r.u) : p.hold); }, today = dayOf(S.t); return { deps: S.dep.filter((d) => d.src !== "?" && ok(d)).map((d) => ({ ...d, lead: S.usr.get(d.u).lead })), pos: S.pos.map((p) => (ok(p) && p.nwd <= today ? p : { ...p, out: 0, hold: ok(p) ? 0 : 1, wet: p.nwd > today ? p.nw : 0 })), lp: S.n.lp }; };

// 一班最多收多少张票：座位加起来不超过 1 万（每天领收益要把每个人记成一行，太长数据库放不下）。两边各一半，被动退回来的最先，剩下的先来先上，多的等下一班
const SEATS = 10000, MOST = 12000;
export const full = (S) => S.pos.length >= SEATS;
// 有人等着下车的：平时的位子用完了，也接着收票，收到够把他们全接走为止；这样多出来的座位最多到 MOST，再多就只收「接走几个旧座位、才多几个新座位」的。
// 不管怎样，一班每边最多五千张：同一个人塞几万张小票、并起来只算一个座位，也不能一次全收。
// 排队的比平时能收的多，先收大的：免得前面几张都是零碎，凑不够一班，后面的永远上不来
const few = (S, L, P, big1) => { // big1：不管是不是退回来的，一律先收大的
  const n = Math.max(0, Math.ceil((SEATS - S.pos.length) / 2)), h = Math.max(n, Math.floor((MOST - S.pos.length) / 2));
  const by = (k) => {
    const D = side(L.deps, k), big = (x, y) => (D.length > n ? y.q - x.q : 0), T = big1 ? D.slice().sort(big) : D.filter((d) => d.src === "bk").concat(D.filter((d) => d.src !== "bk").sort(big));
    const O = side(L.pos, k).filter((p) => p.out).sort((x, y) => x.ot - y.ot || x.id - y.id), want = sum(O, (p) => p.lp), W = new Set(); let m = Math.min(n, T.length), q = 0, got = 0, off = 0, i = 0; // got：前几张票合起来能接走多少 LP；i：接完以后空出来几个旧座位；W：会多出来几个新座位（同一个钱包、锁到同一时刻的，上车时并成一个）
    T.forEach((d, j) => { if (got >= want || j >= SEATS / 2) return; q += d.q; got = md(q, P.ls, P["r" + k]); while (i < O.length && off + O[i].lp <= got) off += O[i++].lp; W.add(d.u + (d.src === "in" ? "" : ":" + (d.lock || 0))); if (W.size - i <= h) m = Math.max(m, j + 1); });
    return T.slice(0, m);
  };
  return { ...L, deps: by("a").concat(by("b")) };
};

// 不变的关系，每一步记完都核一遍
export function sane(S) {
  const { n, w } = S; Object.keys(n).forEach((k) => int(n[k])); level(S.pos, n.lp);
  if (w.cr > w.cu || w.cu > w.cc) bad("分的比解锁的多"); if (w.ca < 0n || w.cb < 0n || w.cl < 0n || w.cs < 0n) bad("链上累计成了负数");
  return S;
}
// 平台自己的币 = 专户钱包里的 − 客户的（排队 + 余额 + 没付的单）− 解锁了还没分的。负数 = 客户的钱不够付了
export const own = ({ n, w }) => ({ a: w.ca - BigInt(n.qa + n.ba + n.oa) * WA - (w.cu - w.cr), b: w.cb - BigInt(n.qb + n.ob) * WB });

// 来了一个人（或者又来了）。old = 他在 V1 的名单里；「头 30 天」从他真正上来的那一次算起
function arrive(S, u, old) { const r = person(S, u); if (!rides(S, u) && !r.got) { r.t = S.t; r.old = old ? 1 : 0; } if (!r.lead) r.up = 0; }
// 币先转、下车后点，对账慢了一步才看见、或者后来才认出是谁的：和点的时候就排着的一样，退给他。不然他自己的新票会把自己的老座位接回去，又锁 30 天
const late = (S, d, ts) => { if (S.pos.some((p) => p.u === d.u && p.s === d.s && p.out && p.ot >= ts)) refund(S, d); };
// 有人往专户转了币。自己钱包直接转来的才自动算他上车；从交易所、合约转来的先挂着（src = "?"），等站长认
function income(S, tx, d, x) {
  const q = down(d.v, PER[d.s]); if (q < MIN[d.s]) return;
  const sure = x.eoa[d.u] && (tx.to === COIN[d.s] || tx.to === d.u);                                     // tx.to 是他自己：智能钱包（7702）自己发的
  if (sure) { arrive(S, d.u, x.old[d.u]); note(S, d.u, "in", d.s, q); } // 上面还没有团队长的，每次来都重新查一遍官方上下级
  queue(S, tx.h + ":" + d.i, d.u, d.s, q, sure ? "in" : "?", 0);
  if (sure) late(S, S.dep[S.dep.length - 1], tx.ts);
}
// 领到一次收益：按每个座位赶上了哪几天，算好谁得多少，先冻结；等 24 小时后解锁到手再发。算出来的合计必须和官方给的一样，差一点都不分
function round(S, tx, c, x) {
  const d0 = S.n.dd, C = Number(c / 1000000n), top = Math.min(x.day, dayOf(tx.ts) - 1); let d1 = top, W = null, mine = 0;
  for (let d = top; d > d0 && !W; d--) { const L = weights(S.pos, d0, d, x.acc), by = (k) => sum(L.filter((_, i) => S.pos[i].s === k), same), e = by("p"); if (["a", "b"].every((k) => Math.abs(by(k) + e - C) < 1e5)) { W = L; d1 = d; mine = e; } }
  const young = (r) => r.old && S.t < r.t + LOCK, rate = S.cfg.leadOn ? S.cfg.lead : 0;                  // 从 V1 搬过来的老钱，头 30 天只算业绩、不算奖励
  const z = W && settle(md(down(c, WA), C - mine, C), S.pos.map((p, i) => { const r = S.usr.get(p.u); return { u: p.u, s: p.s, w: W[i], lead: rate && r && !young(r) ? r.lead : "" }; }), rate);
  add(S, "rnd", { h: tx.h, c: String(c), d0, d1, who: z ? JSON.stringify([z.bal, z.led]) : "", a: z ? z.a : 0, b: z ? z.b : 0, lp: S.n.lp, t: S.t, done: 0 });
  S.n.dd = Math.max(d0, d1); S.w.cc += c;
}
// 解锁到手：先领的先分
function credit(S) {
  for (const r of S.rnd) {
    const c = BigInt(r.c); if (!r.who || S.w.cr + c > S.w.cu) break;
    const [bal, led] = JSON.parse(r.who); mark(S, "rnd", r).done = S.t; S.w.cr += c; S.w.ex += c - BigInt(sum(bal, (z) => z[1]) + sum(led, (z) => z[1])) * WA;
    bal.forEach(([u, n]) => { const p = person(S, u); p.bal += n; p.got += n; S.n.ba += n; note(S, u, "w", "a", n); });
    led.forEach(([u, n]) => { const p = person(S, u); p.bal += n; p.led += n; S.n.ba += n; note(S, u, "l", "a", n); });
    bal.concat(led).forEach(([u]) => flush(S, u));
  }
  S.rnd = S.rnd.filter((r) => !r.done);
}
// 发车落账：票扣掉、座位换人、下车的人开单
function board(S, plan, used) {
  const R = doneCar(live(S), plan, used, S.t), today = dayOf(S.t);
  R.dep.forEach((c) => { const d = mark(S, "dep", S.dep.find((x) => x.id === c.id)); S.n["q" + d.s] -= c.use; d.q = c.q; if (d.src === "in" && d.s === "a") person(S, d.u).ga += c.use; });
  S.dep = S.dep.filter((d) => d.q > 0); cutSeats(S, R.cut);
  const at = new Map(S.pos.filter((y) => !y.out && y.nwd <= today).map((y) => [y.u + y.s + y.lock, y]));    // 同一个人、锁到同一时刻的，并回同一个座位：复投进来的（不锁），被动退回来又上车的（沿用原来的锁）。不然每来回一次多一行，座位很快就满了
  R.seat.forEach((s) => {
    const nwd = s.nw ? WAIT : 0, p = at.get(s.u + s.s + s.lock); note(S, s.u, "go", s.s, s.n);
    if (p) Object.assign(mark(S, "pos", p), { lp: p.lp + s.lp, n: p.n + s.n, nw: s.nw, nwd }); else add(S, "pos", { u: s.u, s: s.s, lp: s.lp, nw: s.nw, nwd, lock: s.lock, out: 0, ot: 0, n: s.n, t: S.t });
  });
  S.n.lp = R.lp; S.n.car = S.t; S.job = null; goOff(S, R.out);
}

// 链上单号 = 固定开头 + 第几张单。跟时间、金额、第几次发都没关系：同一张单重发一万次也是同一个号，合约只让它付一次
const TAG = "0x41694c474e532d4c5032"; // "AiLGNS-LP2"
export const oid = (id) => TAG + int(id).toString(16).padStart(66 - TAG.length, "0");

// 记一笔链上交易（专户自己的，或者别人转给专户的）。x = { eoa, old, day, acc }：谁是普通钱包、谁是 V1 老客户、官方发到第几天、每天累计发了多少
// 没料到的事不会让记账停下来：钱照链上的数记，再往 odd 里写一条，出钱的步骤全停，等人看过
export function book(S, tx, x) {
  const F = facts(tx, S.cfg.v), { w } = S; S.h = tx.h; S.t = tx.ts;
  w.ca += F.a; w.cb += F.b; w.cl += F.l; w.cs += F.stake; w.cu += F.unl; w.ex += F.act; if (F.odd) odd(S, F.odd);
  if (!F.mine) F.in.forEach((d) => income(S, tx, d, x));
  if (F.claim >= 1000000n) round(S, tx, F.claim, x); else w.cc += F.claim;                 // 小到不够一个记账单位的，记在涡轮账上就行，不分
  if (w.cu > w.cc) { const g = w.cu - w.cc; w.cc += g; w.cr += g; w.ex += g; }                            // 涡轮里多出来的（别人送的）归平台
  if (F.unl > 0n) credit(S);
  if (F.add) {
    const p = S.job && S.job.k === "car" && S.job.plan, used = { a: up(F.add.a, WA), b: up(F.add.b, WB), lp: down(F.add.lp, WL) };
    if (p && used.a <= p.a && used.b <= p.bx && used.lp > 0) board(S, p, used); else odd(S, "加了池子，和发车的计划对不上");
  }
  if (F.stake > 0n) {
    S.pos.forEach((p) => { if (p.nwd === WAIT) mark(S, "pos", p).nwd = F.day; }); const v = w.cs - wei(S.n.lp + extra(S), WL), e = v > 0n && !S.job ? down(v, WL) : 0;
    if (e) add(S, "pos", { u: S.cfg.own, s: "p", lp: e, nw: e, nwd: F.day, lock: 0, out: 0, ot: 0, n: 0, t: S.t });
  }
  if (F.exit) {
    const j = S.job, go = !!j && j.k === "out" && !j.out && (F.exit.out === wei(j.plan.x, WL) || (F.exit.out === w.cs && j.plan.x === firm(S))); w.cs -= F.exit.out; // 押着的客户全走了，平台那一小块跟着一起退的，也算对得上
    if (go) S.job = { ...S.job, out: String(F.exit.out), got: String(F.exit.got) }; else odd(S, "退了质押，和下车的计划对不上");
  }
  if (F.rem) {
    if (S.job && S.job.out && F.rem.lp === BigInt(S.job.got)) {
      const x = S.job.plan.x, X = wei(x, WL), all = BigInt(S.job.out), of = (v) => BigInt(v) * X / all; // 平台那一小块跟着一起退的：按份数分开，客户的归客户，剩下的归平台
      const R = doneExit(live(S), S.job.plan, { a: down(of(F.rem.a), WA), b: down(of(F.rem.b), WB), out: x, got: down(of(S.job.got), WL) }); cutSeats(S, R.cut);
      if (all > X) { w.ex += F.rem.a - of(F.rem.a); cutSeats(S, S.pos.filter((p) => p.s === "p").map((p) => ({ id: p.id, lp: 0 }))); }
       S.n.lp = R.lp; S.n.car = S.t; S.job = null; goOff(S, R.out.concat(R.back.filter((o) => o.gone)));
      const bk = R.back.filter((o) => !o.gone); bk.forEach((o, i) => { queue(S, "bk:" + tx.h + ":" + i, o.u, o.s, o.n, "bk", o.lock); }); each(bk).forEach((o) => { note(S, o.u, "bk", o.s, o.n); });
      each(R.back.filter((o) => o.comp).map((o) => ({ u: o.u, s: o.ck, n: o.comp }))).forEach((o) => { note(S, o.u, "comp", o.s, o.n); order(S, o.u, o.s, o.n, "comp"); });
    } else odd(S, "拆了 LP，和下车的计划对不上");
  }
  if (F.pay.length) {
    const M = new Map(S.pay.map((p) => [oid(p.id), p]));
    F.pay.forEach((e) => {                                                                                // 单号在链上只能用一次，看到就是付过了
      const r = M.get(e.id); if (!r) return odd(S, "付了一笔账上没有的单"); if (r.s !== e.s || wei(r.n, PER[r.s]) !== e.v) odd(S, "第 " + r.id + " 张单付的数量不对");
      Object.assign(mark(S, "pay", r), { h: tx.h, dst: e.to }); S.n["o" + r.s] -= r.n; M.delete(e.id); if (r.why !== "own") note(S, r.u, "pay", r.s, r.n);
    });
    S.pay = S.pay.filter((p) => !p.h);
  }
  return sane(S);
}

// ---------- 站长和客户的动作（不上链，只改账） ----------
const set = (S, t) => { S.h = ""; S.t = t; return S; };
export const calm = (t) => dayOf(t + 1800) === dayOf(t);                                                 // 离官方换日还有半小时以上。快换日时动座位，会丢一天收益
// 发车时间是定好的：t0 起每 step 秒一班。due = 这一班到点了还没开
export function sched(S, t) { const { t0, step } = S.cfg, k = Math.floor((t - t0) / step), last = k < 0 ? 0 : t0 + k * step; return { due: k >= 0 && S.n.car < last, next: k < 0 ? t0 : last + step }; }
// 加进池子、还没去官方押的 LP。light：太少了官方不收，先放着，等后面的班凑够了一起押（站长往专户转一点 LP 凑够也行，多的那点算平台的）；这时候照样发车、换人、拆，只是拆的时候不动它
const loose = (S) => wei(S.n.lp + extra(S), WL) - S.w.cs, heavy = (v, P) => v * wei(P.ra, WA) >= wei(Math.ceil(MINPUT * times(P.px)), WA) * wei(P.ls, WL), light = (S, P) => loose(S) > 0n && !heavy(loose(S), P);
const early = (S, P, today) => S.pos.some((p) => p.nwd > today && !(p.nwd === WAIT && light(S, P)));       // 上一班的 LP 还没生效
// 发车第一步：余额攒着复投的先变成票，再算好这一班怎么走、冻结。没有币要加、只是让座的，当场就办完
// c = { pool, room, pend, day }：池子读数、还能加多少、官方那边还有多少没领、官方发到第几天。昨天为止的收益都领完了才能动座位，不然会分错人
export function depart(S, c, t) {
  set(S, t); if (S.job) say("已经有一班在走了"); if (!sched(S, t).due) say("还没到发车时间"); if (c.pend > 0n || c.day !== dayOf(t) - 1) say("先把昨天的收益领了，再发车"); if (!calm(t)) say("快到半夜 12 点了，过了 1 点再发车");
  if (early(S, c.pool, dayOf(t))) say("上一班的 LP 还没生效，明天再发车"); if (S.dep.some((d) => d.src !== "?" && !S.usr.get(d.u).up)) say("还在核对新客户的官方上下级，过一分钟再点");
  S.n.dd = Math.max(S.n.dd, c.day);
  for (const r of S.usr.values()) if (r.mode && !r.hold && r.bal >= MIN.a && rides(S, r.u)) {
    const d = S.dep.find((y) => y.u === r.u && y.src === "re"); if (d) { mark(S, "dep", d).q += r.bal; d.n += r.bal; S.n.qa += r.bal; } else queue(S, "re:" + S.seq + ":" + r.u, r.u, "a", r.bal, "re", 0);
    S.n.ba -= r.bal; mark(S, "usr", r).bal = 0;
  }
  const see = (big1) => planCar({ ...few(S, live(S), c.pool, big1), pool: c.pool, room: c.room }); let plan = see(0);
  if (!plan.a) { const z = see(1); if (z.a || z.x < plan.x || z.swA + z.swB > plan.swA + plan.swB) plan = z; } // 位子只剩几个、又全给了零碎的退回票，凑不够一班，或者明明有大票够接、却要去官方拆：先收大的
  const ice = [...S.usr.values()].filter((r) => r.hold).map((r) => r.u); if (plan.a) S.job = { k: "car", plan, t, dl: t + 1200, ice };
  else { if (plan.swA || plan.swB) board(S, plan, { a: 0, b: 0, lp: 0 }); S.n.car = t; if (plan.x) S.job = { k: "out", plan, t, ice }; }
  return sane(S);
}
// 加池的交易带着截止时间，过了就再也上不了链：这一班作废，票都还在，重新算
export const stale = (S, t) => !!S.job && S.job.k === "car" && t > S.job.dl + 60;
export function cancel(S, t) { if (!stale(S, t)) say("这一班还没过期"); set(S, t).job = null; return sane(S); }
// 安排好要拆多少了，去官方退多少份。剩下的不够官方的最低数，点下去官方会把所有人都退掉，所以：客户全都要走、剩的只是平台那一小块，就一起退；
// 还有客户要留下（这几天币价大跌）：0 = 这一次不拆了，要走的人还排在最前，下一班按新的价重新算
const part = (S, P) => { const x = wei(S.job.plan.x, WL), v = S.w.cs - x; return v <= 0n || heavy(v, P) ? x : S.job.plan.x === firm(S) ? S.w.cs : 0n; };
export const thin = (S, P) => { const j = S.job; return !!j && j.k === "out" && !j.out && !part(S, P); };
export function undo(S, P) { if (!thin(S, P)) say("情况变了，再看一次"); S.job = null; return sane(S); }
// 平台自己的币：开一张单，和客户的一起发出去。只发说得清来路的（涡轮买回来的 + 该得的服务费）
export function sweep(S, t) {
  const o = own(S).a, m = o < S.w.ex ? o : S.w.ex, n = m > 0n ? down(m, WA) : 0, u = S.cfg.own; if (n < MIN.a || S.pay.some((p) => p.why === "own")) return false;
  set(S, t); S.w.ex -= wei(n, WA); add(S, "pay", { u, dst: u, s: "a", n, why: "own", h: "", t }); S.n.oa += n; sane(S); return true;
}
// 这张票已经算进正在走的那一班（加池）里了：不能退。别的票照样能退，哪怕这一班卡住了
export const aboard = (S, id) => !!S.job && S.job.k === "car" && S.job.plan.ids.includes(id);
// 客户签了名的动作：back 排队的退回来；mode 1 自动复投 / 0 每天发到钱包；out 0 不走了 / 1 等人接 / 2 不等了
export function ask(S, u, act, id, v, t) {
  const r = S.usr.get(u); set(S, t); if (!r) say("这个钱包还没有上过车"); if (r.hold) say("这个钱包暂时冻结了，请联系客服");
  if (act === "mode") { if (v !== 0 && v !== 1) say("选项不对"); mark(S, "usr", r).mode = v; flush(S, u); return sane(S); }
  if (act === "back") { const d = S.dep.find((x) => x.id === id && x.u === u && x.src !== "?"); if (!d) say("这一笔已经上车或者退过了"); if (aboard(S, id)) say("这一笔正在上车，几分钟后再看"); refund(S, d); flush(S, u); return sane(S); }
  if (S.job) say("正在发车，几分钟后再试");
  if (act !== "out") say("不认识的操作");
  const p = S.pos.find((x) => x.id === id && x.u === u); if (!p) say("没有找到这个座位"); if (![0, 1, 2].includes(v)) say("选项不对");
  if (v && p.lock > t) say("还没到能下车的时间"); if (!p.out) p.ot = t; mark(S, "pos", p).out = v;
  if (v && p.nwd > dayOf(t) && p.nw > 0 && p.nw < p.lp) { // 里面有一小块是刚复投进来、还没生效的：单独拆成一个座位，一样标上要下车，等它生效了再走。老的那一大块不用陪着等
    const n = md(p.n, p.nw, p.lp); add(S, "pos", { u, s: p.s, lp: p.nw, nw: p.nw, nwd: p.nwd, lock: p.lock, out: v, ot: p.ot, n, t: p.t }); Object.assign(p, { lp: p.lp - p.nw, n: p.n - n, nw: 0, nwd: 0 });
  }
  const all = !S.pos.some((y) => y.u === u && !y.out); // 要下车：他还排着的同一种币先退给他，不然下一班会拿他自己的票去接他自己的座位，白换一圈、又锁 30 天。座位全要下了：攒着复投的和零头也一起退，别又上了车
  S.dep.filter((d) => d.u === u && d.src !== "?" && ((v && d.s === p.s) || (all && (d.src === "re" || d.q < MIN[d.s])))).forEach((d) => refund(S, d));
  flush(S, u); return sane(S);
}
// 平台换了收款地址：还没发掉的那张平台的单，跟着发到新地址（单号没变，链上还是只能付一次）
export const moved = (S) => { S.pay.filter((p) => p.why === "own").forEach((p) => { mark(S, "pay", p).dst = S.cfg.own; }); return S; };
// 站长的动作：hold 冻结 / 解冻；dst 客户钱包被盗，换收款地址；take 认领挂着的转账（u 空 = 不是客户的，归平台）；leads 每个客户归哪位团队长（接口按官方上下级算好传进来）；again 团队长名单变了，所有人重新归一遍（归完之前不发车）；seen 没料到的事看过了
export function rule(S, act, q, t) {
  const r = q.u && S.usr.get(q.u); set(S, t); if (S.job && !["seen", "leads", "dst", "hold"].includes(act)) say("正在发车，几分钟后再试"); // 归哪位团队长、钱发到哪、冻不冻结，和这一班怎么走没关系：半路上也能改
  if (act === "hold") { if (!r) say("没有这个客户"); mark(S, "usr", r).hold = q.v ? 1 : 0; flush(S, q.u); }
  else if (act === "dst") { if (!r) say("没有这个客户"); if (q.v && q.v === S.cfg.v) say("收款地址不能填专户自己"); mark(S, "usr", r).dst = q.v; S.pay.filter((p) => p.u === q.u && p.why !== "own").forEach((p) => { mark(S, "pay", p).dst = q.v || p.u; }); }
  else if (act === "take") { const d = S.dep.find((x) => x.id === q.id && x.src === "?"); if (!d) say("这一笔已经处理过了"); if (q.u && q.u === S.cfg.v) say("不能认到专户自己名下"); if (q.u) { arrive(S, q.u, q.old); Object.assign(mark(S, "dep", d), { u: q.u, src: "in" }); note(S, q.u, "in", d.s, d.q); late(S, d, d.t); } else drop(S, d); }
  else if (act === "leads") for (const u in q.m) { if (S.usr.has(u)) Object.assign(mark(S, "usr", S.usr.get(u)), q.m[u] === null ? { lead: "" } : { lead: q.m[u], up: 1 }); } // null：原来那位已经没有席位了，新的一时又没查到：先不归任何人，奖励不能再发给没有席位的
  else if (act === "again") S.usr.forEach((x) => { mark(S, "usr", x).up = 0; });
  else if (act === "seen") S.odd = [];
  else say("不认识的操作");
  return sane(S);
}

// ---------- 站长下一步点什么 ----------
// C = 同一个区块上读到的链上现状：{ t 时间, n0 专户在这个区块的交易数, n1 现在的交易数, day 官方发到第几天, pend 还没领的收益, lp 质押着的 LP, wait 进了涡轮还没开的, locks 锁着的 [{ id, amt, at, done }], q 开涡轮要付的 DAI, dai 专户的 DAI, pool 池子读数, al 授权额度, impl 官方质押合约现在的版本, acc 每天累计发了多少 }
const E18 = 10n ** 18n, BIG = 1n << 200n, ALL = (1n << 256n) - 1n, z32 = (x) => (typeof x === "string" ? x.slice(2) : BigInt(x).toString(16)).padStart(64, "0"), call = (sel, ...L) => sel + L.map(z32).join(""), list = (L) => z32(L.length) + L.map(z32).join("");
const approve = (coin, spender, v) => ({ k: "allow", coin, spender, v, to: coin, data: call("0x095ea7b3", spender, v) });
const STAND = [["as", AIL, SEND], ["bs", LGNS, SEND], ["dt", DAI, TURB], ["lg", PAIR, GAUGE]];           // 长期授权，第一次用时点一遍。放客户排队的币的路由（ROUTER）只按这一班的数授权
// 官方三个合约还是看过的那个版本，而且都读得出来，才算数
export const tame = (S, C) => C.impl === S.cfg.impl && !C.dumb;
export function trouble(S, C) {
  if (C && !tame(S, C)) C = null;                                                                           // 不算数的时候：和官方比的那几条先不比，专户自己的账照样核，钱照样发
  const o = own(S), { n, w, job } = S, R = S.odd.map((x) => x.m + (x.h ? "（" + x.h + "）" : "")), kept = job && job.out ? BigInt(job.out) - BigInt(job.got) : 0n;
  if (o.a < 0n) R.push("专户里的 AiLGNS 不够付客户，差 " + Number(-o.a) / 1e18); if (o.b < 0n) R.push("专户里的 LGNS 不够付客户，差 " + Number(-o.b) / 1e9);
  if (w.cl + w.cs + kept < wei(n.lp, WL)) R.push("押着的 LP 比客户的座位少");
  S.rnd.filter((r) => !r.who).forEach((r) => R.push("第 " + r.id + " 次领取和官方发的数对不上"));
  if (C && C.pend === 0n && !(job && job.out) && C.day > n.dd && sum(weights(S.pos, n.dd, C.day, C.acc), same) > 1e6) R.push("官方发过第 " + C.day + " 天的收益，账上没有领取的记录"); // 漏看了一次领取，绝不能当没事
  if (C && C.lp !== w.cs) R.push("官方那边押着的 LP 和账上不一样"); if (C && C.wait + C.locks.reduce((s, l) => s + (l.done ? 0n : l.amt), 0n) < w.cc - w.cu) R.push("涡轮里的比账上少");
  return R;
}
export const payable = (S, skip, only) => { const L = S.pay.filter((p) => { const r = S.usr.get(p.u); return (!only || p.s === only) && !(r && r.hold && p.why !== "own") && !(skip && skip.has(p.id)); }), s = only || (L.some((p) => p.s === "a") ? "a" : "b"); return { s, n: L.length, L: L.filter((p) => p.s === s).slice(0, 100) }; };
export const batch = (s, L) => ({ k: "pay", s, L, to: SEND, data: call("0xc824bdee", COIN[s], 128, 128 + 32 * (L.length + 1), 128 + 64 * (L.length + 1)) + list(L.map((p) => oid(p.id))) + list(L.map((p) => p.dst)) + list(L.map((p) => wei(p.n, PER[s]))) });
export function todo(S, C) {
  const stop = trouble(S, C), { n, w, job } = S, today = dayOf(C.t), dl = C.t + 1200, sc = sched(S, C.t), P = C.pool; if (stop.length) return { k: "stop", why: stop }; if (C.n1 > C.n0) return { k: "wait" };
  const okay = tame(S, C), ready = C.day === today - 1 && C.pend === 0n && calm(C.t);         // 官方三个合约有一个换了新版本、或者读不出来：碰官方合约的步骤全停（授权、开涡轮、解锁也算），发钱照常
  for (const [k, coin, spender] of STAND) if (C.al[k] < BIG && (okay || spender === SEND)) return { ...approve(coin, spender, ALL), first: true };
  if (okay && job && job.k === "car") {
    const p = job.plan, a = wei(p.a, WA), b = wei(p.bx, WB); if (C.al.ar !== a) return approve(AIL, ROUTER, a); if (C.al.br !== b) return approve(LGNS, ROUTER, b); // 授权正好等于这一班的数：同一笔加池点两次，第二次扣不到币
    return { k: "add", a: p.a, b: p.b, to: ROUTER, data: call("0xe8e33700", AIL, LGNS, a, b, a * 99n / 100n, wei(p.b, WB) * 99n / 100n, S.cfg.v, job.dl) };
  }
  const v0 = loose(S), v = v0 > 0n && !heavy(v0, P) && w.cl > v0 ? w.cl : v0;                                // 还没去押的 LP。跌到官方不收的地步就先放着，别挡着发钱
  if (okay && !job && v > 0n && heavy(v, P)) return { k: "stake", v, to: GAUGE, data: call("0x47e7ef24", PAIR, v) };
  if (okay && job && job.out) { const v = BigInt(job.got), m = (r, per) => v * wei(r, per) * 99n / (wei(P.ls, WL) * 100n); if (C.al.lr !== v) return approve(PAIR, ROUTER, v); return { k: "rem", v, to: ROUTER, data: call("0x44483d53", AIL, LGNS, v, m(P.ra, WA), m(P.rb, WB), dl) }; }
  if (okay && job && ready) { const v = part(S, P); return v ? { k: "exit", x: down(v, WL), to: GAUGE, data: call("0xef693bed", PAIR, v) } : { k: "redo" }; }
  if (okay && C.pend > 0n && C.day > n.dd) return C.who === 1 ? { k: "who" } : { k: "claim", v: C.pend, to: GAUGE, data: call("0x1e83409a", PAIR) };
  const cost = C.q * 101n / 100n, need = okay && C.wait > 0n ? cost + 3n * E18 : 0n, short = need > C.dai ? need - C.dai : 0n;                                     // 专户要留 3 DAI 当矿工费
  if (okay && C.wait > 0n && !short) return { k: "act", v: C.wait, q: C.q, to: TURB, data: call("0xd96c5110", C.wait, cost, dl) };
  const due = C.locks.filter((l) => !l.done && l.at <= C.t).slice(0, 50); if (okay && due.length) return { k: "unl", v: due.reduce((s, l) => s + l.amt, 0n), short, to: TURB, data: "0xadaace55" + z32(32) + list(due.map((l) => BigInt(l.id))) };
  if (okay && !job && sc.due && ready && !early(S, P, today) && C.who !== 2) return C.who ? { k: "who" } : { k: "go", short };      // 上一班的 LP 今天还没生效：明天再发车，今天先把钱发了
  const q = payable(S); if (q.n) return { ...batch(q.s, q.L), more: q.n - q.L.length, short };
  return { k: "idle", short, okay, light: !job && light(S, P) ? 1 : 0, who: C.who || 0, next: sc.next, due: sc.due, lock: C.locks.filter((l) => !l.done).reduce((m, l) => Math.min(m, l.at), Infinity) };
}
