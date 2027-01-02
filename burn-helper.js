// 🔥 LGNS 销毁 · 自动抢（#/power?tab=burn。站长 2026-12-30：「对，做成到点自动发的那种。准确」）：提前在欧易里确认好（先签一张取消单，再签销毁那一笔，2027-01-01），都先存在我们的节点里，11:59 一开场就发。后台和资金规矩在 lib/bondauto.js，页面公用的一半在 auto.js。
// 到点弹钱包、客户自己点的「11:59 助手」2026-12-30 下架（站长：「保留自动抢，下架助手抢，我们要把事情做到极致」）。它兼着的一件事留下了：当天的名额没抢完，按钮就变成「现在就销毁」，什么钱包都能用。
// 官方规则（2026-12-29 从合约里读的）：每天北京时间 11:59 起放 200,000 LGNS 的名额（400 份），先到先得；一次最多销毁 500 LGNS，拿 500 算力（北京时间 2027-01-02 23:15 官方把倍数从 2 改成 1，以前是 1,000；倍数在算力合约的 0x3498100a 里读）；
//   官方算进去的质押要满 20,000 LGNS；销毁过的隔 4 周才能再来。这些条件页面不自己判断：按开抢那一刻在链上试跑一遍，官方合约说行才行。
// 12 月 29 日是 4 周新规则的第一天，第 7 秒抢完；30 日第 4 秒抢完。每天用掉 400 个钱包、一锁 4 周，1 月初起当天的名额多半会剩下，全天都能销毁。
// 只用客户自己的钱包直接发给官方合约：不收押金、不碰私钥、不经过我们的合约、不收费。请钱包确认、等结果都在 flow.js。
(function () {
  "use strict";

  var A = window.AIL, F = A.flow("pw-pane-burn", paint), T = F.T;
  var LGNS = "0x4d1d808a081fdac440703b3765fc61f8028c06b8", LEDGER = "0x9e68f61e2615cc1d2c4a2d0026bfc1ebfdf68c1b";   // LGNS / 官方算力合约
  var BAL = "0x70a08231", ALLOW = "0xdd62ed3e", APPROVE = "0x095ea7b3", BURN = "0xffa6b88a";   // balanceOf / allowance / approve(address,uint256) / burnForPower(uint256)
  var EVT = "0x16b309670cfc6e855d1def7ee55e395827e8a8694f4c701ffe0adbc7b75121cc";   // 销毁成功的事件：数据 = 销毁了多少、拿到多少算力
  var TAG = "61696c67";   // 「现在就销毁」那一笔末尾的 "ailg"：合约不看它，只为了在链上数得出有几笔是从本站销毁的
  var AMT = 500n * 10n ** 9n, PRICE = 300n * 10n ** 9n, GAS1 = 90000n, DAY = 86400000, OPEN = 14340000;   // 一份 500 LGNS；授权和「现在就销毁」的出价；授权用的 Gas；一天；北京时间 11:59 = UTC 3:59
  var G9 = 10n ** 9n, BID = 22200;   // 自动抢的出价（gwei，钱包最后签出来的数）由后台给：lib/bondauto.js 的 BID，改价只改那一处。这里的只在后台还没答上来的时候用来写字
  // 一笔要用多少 Gas（2026-12-31、01-01 两场链上数的）：抢到 29.5 万，名额没了 16.7 万，还没开场就放出去 7.4 万
  var WIN = 295, LOSE = 167, EARLY = 74;
  var last = {};   // 每个钱包的授权在第几个区块生效：比它旧的回答不要

  function pad(v) { return (typeof v === "string" ? v.replace(/^0x/, "") : v.toString(16)).padStart(64, "0"); }
  function n2(v, d) { var c = v / 10n ** BigInt(d - 2); return (c / 100n).toLocaleString("en-US") + "." + String(c % 100n).padStart(2, "0"); }   // 只舍不入
  function up(v) { return n2(v + 10n ** 16n - 1n, 18); }   // 矿工费往上取，不往少了说
  function bid() { return U.bid() || BID; }
  function dai(k, gw) { return String(Math.ceil(k * gw / 1e5) / 10); }   // k 千 Gas、出价 gw，约多少 DAI，往上取一位小数
  function keep(gw, more) { return String(Math.ceil((349 * gw / 1e6 + 0.1 + (more || 0)) * 2) / 2); }   // 出满这个价，钱包里要留多少 DAI：用得最多的钱包 30.3 万 × 1.15；more 另外还要先花掉的
  function spoil(gw) { return dai(open(U.now()) ? LOSE : EARLY, gw); }   // 约着的那一单提前放出去，扣多少：今天的开过了、抢完了的，用得多
  function undo(m) { return String(Math.ceil((gwOf(m) || bid()) * 0.00252) / 100); }   // 钱包自己的「取消交易」：2.1 万 Gas × 约的价 × 1.2，往上取两位小数
  function tiny(v) { return BigInt(v || 0) < 10n ** 16n; }   // 不到 0.01 DAI
  function cost(m) { return !BigInt(m.paid || 0) ? T("没花钱") : tiny(m.paid) ? T("手续费不到 0.01 DAI") : T("取消单扣了约 {b} DAI 手续费"); }   // 这一单没发成，一共花了多少
  function slip(m) { return tiny(m.tk) ? T("手续费不到 0.01 DAI") : T("手续费约 {b} DAI").replace("{b}", up(BigInt(m.tk))); }   // 用掉这一单的取消单要花多少：平常不到一分钱，钱包记着高价的会贵一点
  // 手动填过价的、照我们的价原样签的钱包：有的会一直记着这个高价，以后发平常的交易也照扣
  function dear() {
    return hab().p >= 1.1 ? "" : '<p class="pwb-subnote">' + T("以后发别的交易，确认以前看一眼矿工费：平常一笔不到 0.01 DAI。有的钱包会一直记着这一单的高价，贵了就点开矿工费，别用「自定义」，改回推荐的那一档。") + '</p>';
  }
  function gwOf(m) { return m && Number(m.gas) ? Math.round(Number(BigInt(m.fee) / BigInt(m.gas)) / 1e9) : 0; }   // 约着的那一单出价多少

  // ---------- 钱包会自己改矿工费 ----------
  // 我们给它两个数：Gas 上限、Gas 价格。欧易多半放大以后才签（上限 1.5 倍、价格 1.2 倍），有的原样签，有的不听我们的、自己填网络最低价（12-31 那场 100 个里 38 个）。
  // 放大的先除掉，签出来正好是要的数：上限不多压客户的 DAI，同样的余额能出更高的价。习惯记在这台手机上：g 上限放大几倍；p 价格放大几倍，0 = 它自己填最低价，要客户手动改；l = 连上限也改低了
  var HAB = "ail_bb_fee", told = {}, hands = "";   // told：要手动填的数、出不满价，跟哪个钱包说过了；hands：刚提醒过哪个钱包「不用自己改」
  function hab() {
    var h = null, m = U.mine(), v = gwOf(m);
    try { h = JSON.parse(localStorage.getItem(HAB)); } catch (e) {}
    if (h && h.g >= 1 && h.g < 3 && (h.p === 0 || h.p >= 0.9 && h.p < 3)) return h;
    if (A.auto.tp()) return { g: 1, p: 1 };   // TP 只签名：我们给什么它签什么
    if (v && v < 100 || v === 3000 || v === 5100) return Number(m.gas) < 450000 ? { g: 1, p: 0 } : { g: 1.5, p: 1 };   // 没记过的，看他以前那一单（网页那时候给 3,000、5,100）是怎么签的
    return { g: 1.5, p: 1.2 };
  }
  function learn(q, gas, gw) {   // q = 我们给的 { gas, gw }；后面两个 = 钱包签出来的
    var h = hab(), g = gas / q.gas, p = gw / q.gw, hand = p > 0.5 && p < h.p - 0.02 && Math.abs(p - 1) > 0.01, n = { g: g > 1.05 ? Math.round(g * 100) / 100 : 1, p: Math.round(p * 100) / 100 };
    if (!(g > 0 && p >= 0)) return h;
    if (hand && !h.q && g >= 0.96) n = { g: h.g, p: h.p, q: 1 };   // 比平时低、又不是原样签的：多半是他自己动手改低的，不当成钱包的习惯，先请他别改；再来一回就教他手动填
    else if (!h.p || hand || p < 0.5 || p >= 3 || g < 0.96) n.p = 0;   // 价格改低了的、这一回是他自己动手填的（授权那一笔就填过的也算）：下回还请他手动填
    if (g < 0.96 || h.l && n.g === 1) n.l = 1;   // 0.96：我们要的最低上限是给出去的 0.957 倍，比它低的后台不收
    try { localStorage.setItem(HAB, JSON.stringify(n)); } catch (e) {}
    return n;
  }
  function typed(x, lim) {   // 教他手动填。两个数一次说全，都写在「再确认」前面：原来第二个数写在后面，客户看到「再确认」就点了（2027-01-02，同一个人连错三次）
    return T("这个钱包会自己改矿工费，要手动填一下。要是先弹出「取消单」，那一次不用填，直接确认。真的约的那一次：点开矿工费（也叫网络费），选「自定义」，Gas 价格填 {x}，Gas 上限（Gas Limit）填 {y}，两个都填好再确认。").replace("{x}", x).replace("{y}", lim);
  }
  // 一笔交易的事件里，这个钱包拿到多少算力
  function power(logs, a) {
    return (logs || []).reduce(function (n, l) {
      var t = l.topics || [];
      return String(l.address).toLowerCase() === LEDGER && String(t[0]).toLowerCase() === EVT && String(t[1]).slice(-40).toLowerCase() === a.slice(2) && /^0x[0-9a-f]{128}$/i.test(l.data || "") ? n + BigInt("0x" + l.data.slice(66)) : n;
    }, 0n);
  }

  // 下一次 11:59（正好 11:59:00 算已经开了）；那一天写成「12-31 11:59」
  function next(ms) { return Math.floor((ms + DAY - OPEN) / DAY) * DAY + OPEN; }
  function day(t) { return new Date(t + 28800000).toISOString().slice(5, 16).replace("T", " "); }
  function open(ms) { return ms % DAY >= OPEN && ms % DAY < 16 * 3600000; }   // 官方从 11:59 开到北京时间 24:00
  function soon(ms) { return Math.min(ms + 60000, ms - ms % DAY + 57599000); }   // 看今天还行不行，用哪一刻试跑：不能比最新区块还早，往后放一分钟；最晚到 23:59:59，再晚就成了明天

  // 按 t 那一刻在链上试跑「授权 500 → 销毁 500」。返回要发的交易；need = 还没授权。过不了就抛原因（own = 这个钱包自己差的，哪一天来都一样）。auto = 自动抢：{ out 签以前先要花掉的 DAI }，再算出价多少、给钱包哪两个数
  function plan(a, t, auto) {
    var hex = /^0x[0-9a-f]{64}$/i, calls = [{ from: a, to: LGNS, data: APPROVE + pad(LEDGER) + pad(AMT), gas: "0x30d40" }, { from: a, to: LEDGER, data: BURN + pad(AMT) + TAG, gas: "0x16e360" }];
    function res(x) { var c = x && x[0] && x[0].calls && x[0].calls[1]; return c && c.gasUsed && /^0x[01]$/.test(c.status) ? c : null; }
    return F.read(function (n) {
      return [["eth_getBalance", [a, n]], ["eth_getTransactionCount", [a, "latest"]], ["eth_getTransactionCount", [a, "pending"]], ["eth_call", [{ to: LGNS, data: BAL + pad(a) }, n]], ["eth_call", [{ to: LGNS, data: ALLOW + pad(a) + pad(LEDGER) }, n]],
        ["eth_simulateV1", [{ blockStateCalls: [{ blockOverrides: { time: "0x" + Math.ceil(t / 1000).toString(16) }, calls: calls }], validation: false }, n]]];
    }, function (x) {
      return !!x[0] && !!x[1] && !!x[2] && hex.test(x[3]) && hex.test(x[4]) && !!res(x[5]);   // 本站自己的节点不会这种试跑，回答不全，自动略过
    }).then(function (r) {
      if (!r || r.n < (last[a] || 0)) throw { say: T("没读到这个钱包的情况，可能是网络卡了。请再点一次。"), kind: "bad" };
      var c = res(r.r[5]), why = String((c.error && c.error.message) || ""), bal = BigInt(r.r[3]), need = BigInt(r.r[4]) < AMT, used = BigInt(c.gasUsed), gas = used * 15n / 10n, one = PRICE, fee = gas * one + (need ? GAS1 * PRICE : 0n), dai0 = BigInt(r.r[0]), x = null;
      if (auto) {
        // 上限至少签成试跑用量的 1.15 倍：2026-12-31 拿 24 个真钱包量过，最少要 1.048～1.070 倍（跑到一半要多垫一点，完了再退），少了会烧光矿工费还失败。DAI 有多的就留到 1.3 倍：只是押得多，用多少扣多少
        // DAI 不够出满价的，按他有的出，最低出到一半；零头去掉，好手动填
        var h = hab(), B = BigInt(bid()), lim = used * 115n / 100n, out = auto.out + (need ? GAS1 * 3n / 2n * PRICE * 6n / 5n : 0n) + 5n * 10n ** 16n, can = dai0 > out ? (dai0 - out) / lim / G9 : 0n, gw = can < B ? can / 100n * 100n : B, want = B * lim * G9 + out;
        if (gw === B) { lim = (dai0 - out) / (B * G9); if (lim > used * 13n / 10n) lim = used * 13n / 10n; }
        x = { h: h, gw: Number(gw), full: gw === B, want: want, lim: Number(lim), gas: BigInt(Math.ceil(Number(lim) / h.g)), price: BigInt(Math.floor(Number(gw) / (h.p || 1))) * G9, need: Number(used * 110n / 100n), low: Number(gw * 97n / 100n) };
        fee = B / 2n * (used * 115n / 100n) * G9 + out;
      }
      if (Number(r.r[2]) > Number(r.r[1])) throw { say: T("这个钱包有一笔交易还没上链，后面的都要排在它后面。等它上链了再点一次。"), own: true };
      if (/daily maximum/.test(why)) throw { say: T("今天的名额已经抢完了。"), sold: true };
      if (/stake below/.test(why)) throw { say: T("官方要求质押满 20,000 LGNS 才能销毁，这个钱包还不够。"), own: true };
      if (/interval not over/.test(why)) throw { say: T("这个钱包销毁过了，官方规定隔 4 周才能再来。") };
      if (bal < AMT) throw { say: T("钱包里要有 500 LGNS，现在是 {a}。").replace("{a}", n2(bal, 9)), own: true };
      if (c.status !== "0x1") throw { say: T("链上试了一遍，官方合约现在不让这个钱包销毁。") + (why ? "（" + why.replace(/^execution reverted:\s*/, "").split(": 0x")[0].slice(0, 80) + "）" : "") };
      if (x && dai0 < fee) throw { say: T("钱包里的 DAI 太少，出不起价。至少留 {a} DAI，留到 {b} DAI 才能出满价。").replace("{a}", up(fee)).replace("{b}", up(x.want)), own: true };
      if (dai0 < fee) throw { say: T("钱包里的 DAI 不够付矿工费，先留 {a} DAI 再来。").replace("{a}", up(fee)), own: true };
      return { n: Number(r.r[1]), need: need, pow: power(c.logs, a), fee: used * (x ? BigInt(x.gw) * G9 : one), x: x, gas: gas, tx: { to: LEDGER, data: BURN + pad(AMT) + TAG, gas: "0x" + gas.toString(16), gasPrice: "0x" + PRICE.toString(16) } };
    });
  }
  // 第一步：只授权这一次要用的 500 LGNS
  function approve(me) {
    return F.send(me, { to: LGNS, data: APPROVE + pad(LEDGER) + pad(AMT), gas: "0x" + GAS1.toString(16), gasPrice: "0x" + PRICE.toString(16) }, T("第一步：把 500 LGNS 授权给官方算力合约，只授权这一次要用的数量。请在钱包里点确认。")).then(function (r) {
      if (r.status !== "0x1") throw { say: T("授权没有成功，LGNS 没有动。请再点一次。"), kind: "bad" };
      last[me.a] = Number(r.blockNumber) || 0;
      // 顺便看这个钱包是怎么改矿工费的：约的那一笔就能一次签对。TP 不算：授权是它自己发的，约的那一笔只签名，改不改是两回事
      return Promise.race([new Promise(function (ok) { setTimeout(ok, 3000); }), F.read(function () { return [["eth_getTransactionByHash", [me.tx]]]; }, function (x) { return !!(x[0] && x[0].gas && x[0].gasPrice); }).then(function (x) { if (x && !A.auto.tp()) learn({ gas: Number(GAS1), gw: Number(PRICE / G9) }, Number(x.r[0].gas), Number(x.r[0].gasPrice) / 1e9); }, function () {})]);   // 3 秒没读到就算了
    }).then(function () { return T("授权好了，LGNS 还没动。再点一次按钮，接着往下走。"); });
  }

  // 今天的名额还没抢完、这个钱包也够条件的：告诉他现在就能销毁，不用约明天。只是看一眼，不弹钱包
  function today(me) {
    return F.clock().then(function (ms) {
      F.same(me); me.next = next(ms);
      return open(ms) && !me.up ? plan(me.a, soon(ms)).catch(function (e) { if (e && (e.kind === "bad" || e.own)) throw e; }) : null;   // 今天的抢完了、这个钱包今天还没轮到的，才往下约下一场
    }).then(function (p) {
      F.same(me);
      if (!p) return;
      me.now = true;
      throw { say: T("今天的名额还没抢完，不用等明天：现在就能销毁 500 LGNS（永远拿不回来），换 {a} 算力，矿工费约 {b} DAI。想好了，点「现在就销毁」。").replace("{a}", (p.pow / 10n ** 18n).toLocaleString("en-US")).replace("{b}", up(p.fee)), kind: "ok" };
    });
  }
  // 现在就销毁：最多弹一次钱包。还没授权的，这一次只授权 500，授权好了请客户再点一次
  function burn(me) {
    me.now = true;   // 授权完、网络卡了的，按钮还是「现在就销毁」；名额没了、条件不够的才换回去
    F.say(me, T("正在看这个钱包够不够条件…"));
    return F.vip(me).then(function () { return U.free(me); }).then(function () { return F.ready(me); }).then(F.clock).then(function (ms) {
      F.same(me);
      if (!open(ms)) { me.now = false; throw { say: T("这一场没赶上，没有弹钱包，没花钱。请再约一场。") }; }
      return plan(me.a, soon(ms)).catch(function (e) { if (!(e && e.kind === "bad")) me.now = false; throw e; });
    }).then(function (p) {
      if (p.need) return approve(me);
      return F.send(me, p.tx, T("刚才读到今天还有名额。请在钱包里点确认：销毁 500 LGNS，拿不回来。名额要是先被别人抢完，这一笔会失败，只扣矿工费。")).then(function (r) {
        me.now = false;
        if (r.status !== "0x1") throw { say: T("没抢到，LGNS 没少，只扣了矿工费。技术人员会继续升级优化。再点一次，可以看看今天的名额还有没有。"), kind: "bad" };
        var w = power(r.logs, me.a);
        return w > 0n ? T("成了：销毁 500 LGNS，拿到 {a} 算力。").replace("{a}", (w / 10n ** 18n).toLocaleString("en-US")) : T("成了：500 LGNS 已经销毁，算力以官方页面为准。");
      });
    });
  }

  // ---------- 自动抢 ----------（公用的那一半在 auto.js）
  var U = A.auto(F, function () { paint(); }, "bb", "&k=burn", function () { return {
    title: T("LGNS 销毁 · 自动抢"), go: T("帮我自动抢"), off: T("取消自动抢"),
    tp: 1, who: T("要有创世域名，而且设成主名字；一个创世域名同时只能约一个钱包。手机上的欧易钱包、TP 钱包能用，TP 是刚加的，还在试。"),
    okx: T("自动抢现在只支持手机上的欧易钱包和 TP 钱包，请在这两个钱包里打开本站再点。"),
    full: T("现在约的人满了，晚点再来。"), stop: T("自动抢暂时停了，技术人员在处理，晚点再来。"),
    today: today, now: burn, nowGo: T("现在就销毁"),
    need: [T("钱包里有 500 LGNS，官方算进去的质押满 20,000 LGNS，而且 4 周内没有销毁过。点按钮的时候会按官方合约当场核对，不够会告诉你差什么。"),
      T("一个创世域名同时只能约一个钱包：域名转到别的钱包再约，原来那边的预约就作废，没花钱，LGNS 没动。"),
      T("以前在「销毁拼车」存过押金的，连上当时那个钱包，页面最上面会出现「全额取回押金」。")],
    other: T("这个钱包正约着「销毁债券 · 自动领」。一个钱包同时只能约一样，先去「销毁债券」那一栏取消，再来。"),
    ok: T("约好了。现在可以关掉页面、锁屏，到点我们替你发。"),
    lost: U && U.mine() && U.mine().tk ? T("要用当时约的那台手机才能取消。换了手机的，11:58 以前用这个钱包给自己转 0 个 DAI 就行：一发别的交易，预约就作废，{s}，LGNS 不动。11:58 以后就停不下来了。").replace("{s}", slip(U.mine())) : T("要用当时约的那台手机才能取消。换了手机的，用这个钱包随便发一笔别的交易：第一次会拦下来提醒你，再发一次就放行，预约作废（也可能提前发出去，扣 {a} 到 {b} DAI 矿工费）。").replace("{a}", dai(EARLY, bid())).replace("{b}", dai(LOSE, bid())), busy: T("马上开场，已经取消不了了。等一分钟再来看结果。"),
    gone: function (tk, m) {
      return tk === 2 ? T("取消了，签好的那一笔已经擦掉，{s}，LGNS 没动。这个钱包照常用，想抢再约一次就行。").replace("{s}", slip(m)) :
        tk === 1 ? T("取消了，签好的那一笔已经擦掉，{s}，LGNS 没动。钱包那边还要一两分钟才清完，这会儿先别发别的交易。").replace("{s}", slip(m)) : T("取消了，签好的那一笔已经擦掉，没花钱，LGNS 没动。还差一步，照上面写的，在欧易里也取消掉。");
    },
    spare: T("要在钱包里确认两次。第 1 次是「取消单」：给自己转 0 个 DAI，矿工费不用改，只存在我们这里，不发出去，以后想取消就靠它。点「确认」以后，钱包说「RPC 节点数据异常」是正常的：点「拒绝」关掉钱包那一页，第 2 次就会弹出来。"),
    jam: [T("还差一步：在欧易里也取消掉"), T("我们这边已经擦掉了，可欧易还当那一笔没完成。不取消它，你后面在 Anubis 上发的每一笔交易都会卡住，也约不了下一场。"),
      [T("在欧易钱包首页把网络切到 Anubis，点开 DAI 这个币（看到两个 DAI 的，两个都点开找找）"), T("往下看它的「交易历史」，找到「确认中」里最早的那一笔（多半写着「合约交互」），点「取消交易」，再确认（矿工费约 {f} DAI）").replace("{f}", undo(U && U.mine())), T("等它完成，再回到这一页")],
      T("给自己转 0 个 DAI 多半解不开：它会排在那一笔后面，一直「确认中」。弹「网络异常」，就点「刷新」再试。一笔没完成的都没有，就不用管。"),
      T("动手以前，先看「确认中」里还排着哪些：不想要的（比如重复转的），先把它们取消。最早那一笔一取消，它们可能马上自动发出去。")],
    hole: function (n) {
      return [T("还差一步：把前面那一笔补上"), T("这个钱包的第 {n} 号交易，链上一直没有。补上以前，你后面在 Anubis 上发的每一笔都会卡在「确认中」，也约不了。币没丢。").replace("{n}", n),
        [T("在欧易钱包首页把网络切到 Anubis，点开 DAI（看到两个 DAI 的，两个都点开找找），往下看它的「交易历史」，找到「确认中」里最早的那一笔，点「取消交易」，再确认"),
          T("没有这一笔，或者点了没用：给自己的地址转 0.001 DAI，把确认页上「自定义 Nonce」那一格改成 {n}，再点「确认」。没有这一格、改不了的就别点，点右上角「工单」告诉我们").replace("{n}", '<strong>' + n + '</strong>'), T("等它完成，再回到这一页")],
        T("弹「网络异常」，就点「刷新」再试。"), T("动手以前，先看「确认中」里还排着哪些：不想要的（比如重复转的），先把它们取消。前面这一笔一补上，它们可能马上自动发出去。")];
    },
    path: T("节点就是钱包发交易走的那条路。现在走的路，一确认就发出去；换成我们的，才能先存着、到 11:59 再发。币和助记词都在你自己的钱包里，不受影响。"),
    back: T("回到这一页，点「帮我自动抢」"), again: T("页面关掉了也没事，重新打开，再点「帮我自动抢」就行。"),
    lead: '<p class="pwb-sd"><b>' + T("销毁掉的 500 LGNS 永远拿不回来，换来的是 500 算力（官方 1 月 2 日晚上减半，以前是 1,000）。想清楚再约。") + '</b></p>' +
      '<p class="pwb-sd">' + T("官方每天北京时间 11:59 放 400 份，先到先得。提前在钱包里确认好，到点我们的节点替你发出去，人不用守着。") + '</p>',
    how: [["提前", A.auto.tp() ? "你在 TP 里确认两次，头一回要三次。前面的是取消单，最后一次才是「销毁 500 LGNS」。都只签名，不发出去" : "你在自己钱包里确认两次。第 1 次是取消单，钱包会报错，这是正常的，点「拒绝」关掉钱包那一页；第 2 次才是「销毁 500 LGNS」"], ["等着", "两样都先存在我们的私人节点里，不发出去"], ["11:59", "一开场，节点马上替你发上链"]],
    why: T("平时一点确认，交易马上就发出去：没开场会失败，还白扣矿工费；开了场再点，等弹窗、等确认，又慢了几秒。先存在节点里，才能掐着点发。"),
    cost: T("不收押金、不要私钥、不收费，只付链上矿工费：抢到约 {a} DAI，没抢到约 {b} DAI。").replace("{a}", dai(WIN, bid())).replace("{b}", dai(LOSE, bid())) + "<br><b>" + T("钱包里最好留 {c} DAI 以上，才出得满价。").replace("{c}", keep(bid())) + "</b>" + T("1 月 1 日那一场，名额 2 秒就没了，出价低的大多没抢到，所以现在出价提高了。DAI 不够的，按你有的出，排得靠后，容易抢不到。每一场都不保证。"),
    ask: T("安全吗？一定能抢到吗？"),
    safe: [T("你在钱包里确认的，是「销毁自己的 500 LGNS，算力记给自己」这一笔，改一个字就作废。我们只是先替你拿着，拿到的人谁也转不走你的币。"),
      T("为什么要确认两次？第 1 次签的是取消单：给自己转 0 个 DAI。你想取消，或者中途发了别的交易，我们就用它把预约作废，手续费平常不到 0.01 DAI（钱包还记着上次高价的，约 0.5 DAI），钱包也不会卡住。没有它，只能把销毁那一笔提前发出去，白扣几个 DAI。"),
      T("只在约好的那一天 11:59 替你抢，别的日子绝不替你销毁。取消了的、作废了的、过了那一场的，签好的那一笔都会擦掉。以前约的、没有取消单的那些，中途发别的交易还是会提前发出去，那样必定失败，LGNS 不少，只扣矿工费。"),
      T("官方一天只有 400 份，先到先得，所以不保证抢到。开场前我们先试一遍，条件不够的不发，不花钱。发出去了还是可能被别人抢先，那一次会扣约 {b} DAI 矿工费，LGNS 不少。").replace("{b}", dai(LOSE, bid())),
      T("矿工费为什么要这么多？开场那两秒，几百个人一起抢，谁出的价高谁排前面，出低了名额就没了。别人涨价，我们也会跟着调，以你确认那一刻页面上写的为准。"),
      T("节点看得到你的钱包地址和发出去的交易，这些链上本来就是公开的；看不到助记词和私钥，动不了你的币。")],
    make: function (me, ms) {
      var t = next(ms), t1 = performance.now();
      function late() { if (t - ms - (performance.now() - t1) < 60000) throw { say: T("离开场不到一分钟，来不及约了。过几分钟再来，约下一场。") }; }
      late();
      var was = me.up ? me.d.mine : null, old = gwOf(was);   // 加价重约：老的那一单，和它的出价。作废要先扣一笔：今天开着的时候最多用 17.2 万 Gas，没开的时候最多 8.2 万，各多留一点
      return Promise.resolve(t === me.next ? null : today(me)).then(function () { return plan(me.a, t, { out: was ? was.tk ? BigInt(was.tk) : BigInt((open(U.now()) ? 175 : 85) * old) * 10n ** 12n : 0n }); }).then(function (p) {   // 换节点、检查的时候跨过了 11:59：再看一眼今天的还有没有
        var x = p.x, tell = "";
        F.same(me); late();   // 试跑也要花几秒，弹钱包以前再看一眼
        if (was && x.gw < old * 1.1) throw { say: T("钱包里的 DAI 不够出更高的价，留到 {b} DAI 再来换。原来那一单还在，没花钱。").replace("{b}", up(x.want)) };
        if (p.need) return approve(me).then(function (s) { throw { say: "✅ " + s, kind: "ok" }; });
        // 出不满价的、要手动改矿工费的：先说清楚，让他再点一次才弹钱包。同一件事只说一遍
        if (!x.full) tell = T("钱包里的 DAI 只够出价 {x}，现在的满价是 {y}，排得靠后，容易抢不到。留到 {b} DAI 再约，就能出满。").replace("{x}", x.gw).replace("{y}", bid()).replace("{b}", up(x.want));
        var hand = me.tp && !x.h.p;   // 欧易的不在这里说：签完取消单，弹第 2 次以前，照它签出来的样子再说（fee）
        if (hand) tell += typed(x.gw, x.lim);
        if (tell && told[me.a] !== x.gw + "/" + x.h.p) { told[me.a] = x.gw + "/" + x.h.p; throw { say: tell + (hand ? T("记住这两个数，再点一次按钮。") : T("就按现在这个价的，再点一次按钮。")) }; }
        return { to: LEDGER, call: BURN + pad(AMT), gas: x.gas, price: x.price, until: t / 1000, n: p.n, need: x.need, want: x.low, x: x, late: late,
          say: T("请在钱包里点确认：{t} 销毁 500 LGNS，换 {a} 算力，抢到扣约 {b} DAI 矿工费。提示「可能失败」是因为还没到点，照样点确认。").replace("{t}", day(t)).replace("{a}", (p.pow / 10n ** 18n).toLocaleString("en-US")).replace("{b}", up(p.fee)) + (hand ? typed(x.gw, x.lim) : "") };
      });
    },
    // 取消单刚签完，看钱包把它签成了多少（网页给的是 3 万 Gas、20 gwei），真约的那一笔照着把数调好，不再靠猜。2027-01-02 数了 425 个钱包的取消单：
    // 签成 20、24 的是听网页的，价格、上限各放大几倍，照样除掉就对。别的价说不准：自己填最低价 12 的，存着以前的高价的，第 1 次就自己动手填了 22200、第 2 次忘了填的（二十几个没约上的都是这样）。上限它们都照网页给的签
    // 说不准的，弹第 2 次以前停一下，告诉他「网络费用」那一行该是多少、不是的话改成哪两个数。sig 没有的（取消单是刚才存好的，这回没再弹），照记着的习惯
    fee: function (me, p, sig) {
      var x = p.x, k = sig && sig[1] ? sig[1] / 20 : 0;
      if (k) {
        x.h = { g: sig[0] > 31500 && sig[0] < 90000 ? Math.round(sig[0] / 300) / 100 : 1, p: k >= 0.9 && k < 3 && sig[0] >= 28800 ? Math.round(k * 100) / 100 : 0 };   // 上限也改低了的，一样要他看一眼
        try { localStorage.setItem(HAB, JSON.stringify(x.h)); } catch (e) {}
      }
      p.gas = BigInt(Math.ceil(x.lim / (x.h.p ? x.h.g : 1))); p.price = BigInt(Math.floor(x.gw / (x.h.p || 1))) * G9;
      p.say += x.h.p ? T("矿工费不用改。") : T("「网络费用」不是 {f} 左右的，先照刚才说的改好。").replace("{f}", n2(BigInt(x.gw) * G9 * BigInt(x.lim), 18));
      return x.h.p ? null : [x.gw, x.lim, n2(BigInt(x.gw) * G9 * BigInt(x.lim), 18)];
    },
    // 钱包签出来的数比我们要的低，没收：记住这个钱包怎么改，告诉他再点一次会怎样。n = [原因, 过了多久, 它签的 Gas 上限, 出价]
    fix: function (me, p, n) {
      if (/fee is too high/.test(n[0])) return T("没约上，没花钱：矿工费填得太高了，一笔最多收 17 DAI。Gas 价格填 {x} 就够，再点一次按钮。").replace("{x}", p.x.gw);
      if (!/(fee|limit) is too low|not enough DAI/.test(n[0]) || !n[2]) return "";
      var x = p.x, h;
      // 听网页的钱包，这回上限却和给它的一模一样、价又不一样：是他自己点进去填了价，上限就没跟着放大。先请他别改；再来一回还这样，就照他手填的来
      if (!me.tp && x.h.p && x.h.g > 1.05 && n[2] === Number(p.gas) && n[3] !== Number(p.price / G9) && hands !== me.a) { hands = me.a; return T("没约上，没花钱：矿工费自己改过，Gas 上限就不够了。再点一次按钮，这回不用改，直接确认就行。"); }
      h = learn({ gas: Number(p.gas), gw: Number(p.price / G9) }, n[2], n[3]);
      told[me.a] = x.gw + "/" + h.p;   // 下一次点，不用再停下来说一遍
      if (h.q) return T("没约上，没花钱：出价改低了，抢不到的我们不收。再点一次按钮，钱包弹出来以后，矿工费不用改，直接确认就行。");
      return T("没约上，没花钱：钱包自己改了矿工费。") + (h.p ? T("已经照它的习惯重新算好了，再点一次按钮就行。") : me.tp ? typed(x.gw, x.lim) + T("记住这两个数，再点一次按钮。") : T("再点一次按钮，弹钱包以前会告诉你该是多少。"));
    },
    got: function (p, m) { learn({ gas: Number(p.gas), gw: Number(p.price / G9) }, Number(m.gas), gwOf(m)); },
    // 约着的那一单出价比现在低得多：给一个按钮换成新价。离开场不到 3 分钟的不给（后台也不收）
    up: function (m) {
      var g = gwOf(m), z;
      if (!g || g >= bid() * 0.75 || m.until - U.now() < 180000) return null;
      z = spoil(g);
      if (m.tk) return [T("加价重约"), T("你这一单出价 {x}，现在的满价是 {y}，出价低的多半抢不到。DAI 够了的话，点「加价重约」，在钱包里再确认一遍，就换成新价，原来那一单作废（{z}），LGNS 不少。新的一单：抢到约 {a} DAI，没抢到约 {b} DAI，钱包里最好有 {c} DAI。不换也行，到点照样替你发。")
        .replace("{x}", g).replace("{y}", bid()).replace("{z}", slip(m)).replace("{a}", dai(WIN, bid())).replace("{b}", dai(LOSE, bid())).replace("{c}", keep(bid(), Math.ceil(Number(m.tk) / 1e16) / 100))];
      return [T("加价重约"), T("你这一单出价 {x}，现在的满价是 {y}，出价低的多半抢不到。点「加价重约」，在钱包里再确认一次，就换成新价。原来那一单会提前作废，扣约 {z} DAI 矿工费，LGNS 不少。新的一单：抢到约 {a} DAI，没抢到约 {b} DAI，钱包里最好有 {c} DAI。不换也行，到点照样替你发。")
        .replace("{x}", g).replace("{y}", bid()).replace("{z}", z).replace("{a}", dai(WIN, bid())).replace("{b}", dai(LOSE, bid())).replace("{c}", keep(bid(), Number(z)))];
    },
    held: function (m, st) {
      return '<div class="bh-clock on"><span>' + (st === "sent" ? T("已经发出去了，正在等链上结果") : T("已约好 {t} 这一场（北京时间），到点我们替你发").replace("{t}", day(m.until))) + '</span></div>' +
        (st === "sent" ? '' : '<p class="pwb-sd">' + T("抢到就销毁 500 LGNS，换 500 算力（官方 1 月 2 日晚上减半，以前是 1,000）。不想抢了，可以取消。页面关掉、锁屏都行，人不用守着。") + '</p>' +
        '<p class="pwb-subnote">' + (A.auto.tp() ? T("钱包里一直留着 500 LGNS 和 {a} DAI 以上。11:58 以前在 TP 里发了别的交易，这一单就作废（不扣钱，LGNS 不少），还想抢就再约一次。11:58 以后再发，就停不下来了。") : m.tk ? T("钱包里一直留着 500 LGNS 和 {a} DAI 以上，节点也先别换回去。11:58 以前发了别的交易，这一单就作废（{s}，LGNS 不少），还想抢就再约一次。11:58 以后再发，就停不下来了。").replace("{s}", slip(m)) : T("钱包里一直留着 500 LGNS 和 {a} DAI 以上。开场以前，这个钱包先别发别的交易，也别把节点换回去：发了别的，我们会先拦一次提醒你，再发一次就放行，预约作废，还要扣约 {b} DAI 矿工费。")).replace("{a}", up(BigInt(m.fee))).replace("{b}", spoil(gwOf(m))) + '</p>' + dear());
    },
    result: function (m, st) {
      var why = { stake: T("官方算进去的质押不够 20,000 LGNS"), weeks: T("4 周内销毁过，官方还不让再来"), lgns: T("钱包里不够 500 LGNS，或者授权被改小了"), gas: T("钱包里的 DAI 不够付矿工费"), gap: T("钱包里还有一笔更早的交易没上链"), rule: T("官方合约那时候不让这个钱包销毁") }[m && m.why] || T("我们这边没发出去，技术人员会查原因");
      var res = st === "fail" && m.why === "up" ? T("原来出价低的那一单已经提前作废，扣了 {b} DAI 矿工费，LGNS 没少。新的还没约上，再点一次按钮。") : st === "done" ? T("✅ {t} 那一场抢到了：销毁 500 LGNS，拿到 {a} 算力，矿工费 {b} DAI。") : st === "fail" && m.why === "gap" ? T("你发了别的交易，排在它前面的预约只能提前发出去，没到约好的那一场，没抢到。矿工费扣了 {b} DAI，LGNS 没少。") : st === "fail" ? T("{t} 那一场没抢到，LGNS 没少，扣了 {b} DAI 矿工费。技术人员会继续升级优化，下一场接着来！") :
        st === "void" && m.why === "up" ? T("原来那一单已经作废，{s}，LGNS 没少。新的还没约上，再点一次按钮。") :
        st === "void" ? T("上次的预约作废了：约好以后这个钱包又发了别的交易。{s}，LGNS 没动。") : st === "late" && m.why === "lost" ? T("{t} 那一场发出去了，但一直没上链。LGNS 动没动，以钱包记录为准。") : st === "late" ? T("{t} 那一场没发：{w}。{s}，LGNS 没动。").replace("{w}", why) : st === "drop" ? T("上次的预约作废了：你的创世域名换到别的钱包里约了。{s}，LGNS 没动。") : "";
      return res && res.replace("{s}", cost(m)).replace("{t}", day(m.until)).replace("{a}", '<b class="pw-big">' + (BigInt(m.got) / 10n ** 18n).toLocaleString("en-US") + '</b>').replace("{b}", up(BigInt(m.paid))) + dear();
    }
  }; });

  function paint() {
    var box = document.getElementById("pw-pane-burn"), r = F.run;
    if (!box || !A.isCurrent(F.page)) return;
    var opened = [].map.call(box.querySelectorAll("details[open]"), function (x) { return x.id; });
    var html = A.countdown("burn") + F.pass() + U.card(r, !!(r && r.on));
    if (box._h !== html || !box.firstChild) { box._h = html; box.innerHTML = html; A.countdown.run(); opened.forEach(function (id) { var e = document.getElementById(id); if (e) e.open = true; }); }   // 内容没变就不重画；正在看说明的不给他合上
  }

  function shown() { var b = document.getElementById("pw-pane-burn"); return !!b && !b.hidden; }
  A.burnHelperUI = {
    init: function (id) {
      var box = document.getElementById("pw-pane-burn");
      if (box && !box._br) { box._br = true; box.addEventListener("click", U.click); }
      F.init(id); if (shown()) U.peek();
    },
    setAccount: function (a) { F.setAccount(a); setTimeout(function () { if (shown()) U.peek(); }, 0); },   // 停在别的栏的时候不问，切过来再问
    refreshSilent: function () { if (shown() && !(F.run && F.run.on) && U.busy()) U.peek(); },   // 约着的，15 秒看一次结果
    onActivate: function () { F.onActivate(); U.peek(); }
  };
})();
