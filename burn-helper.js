// 🔥 LGNS 销毁 · 自动抢（#/power?tab=burn。站长 2026-12-30：「对，做成到点自动发的那种。准确」）：提前在欧易里点一次确认，签好的先存在我们的节点里，11:59 一开场就发。后台和资金规矩在 lib/bondauto.js，页面公用的一半在 auto.js。
// 到点弹钱包、客户自己点的「11:59 助手」2026-12-30 下架（站长：「保留自动抢，下架助手抢，我们要把事情做到极致」）。它兼着的一件事留下了：当天的名额没抢完，按钮就变成「现在就销毁」，什么钱包都能用。
// 官方规则（2026-12-29 从合约里读的）：每天北京时间 11:59 起放 200,000 LGNS 的名额（400 份），先到先得；一次最多销毁 500 LGNS，拿 1,000 算力；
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
  // 自动抢的出价（站长 2026-12-31：「把 gas 改高点，提高成功率」）。12-31 那一场链上数的：照 3,000 / 3,600 出的 62 个全中，可是排在开场那一块的最后面（第 90～170 位，整块 173 笔），有 5 个被挤到第二块。
  // 前面有两大群人：出 5,000 的（两天都是 40 来个）、出 6,111 的。写 5,100，欧易放大成 6,120，刚好排到他们前面；抢到一个多花约 0.7 DAI。
  var BID = 5100n * 10n ** 9n;
  var last = {};   // 每个钱包的授权在第几个区块生效：比它旧的回答不要

  function pad(v) { return (typeof v === "string" ? v.replace(/^0x/, "") : v.toString(16)).padStart(64, "0"); }
  function n2(v, d) { var c = v / 10n ** BigInt(d - 2); return (c / 100n).toLocaleString("en-US") + "." + String(c % 100n).padStart(2, "0"); }   // 只舍不入
  function up(v) { return n2(v + 10n ** 16n - 1n, 18); }   // 矿工费往上取，不往少了说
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

  // 按 t 那一刻在链上试跑「授权 500 → 销毁 500」。返回要发的交易；need = 还没授权。过不了就抛原因（own = 这个钱包自己差的，哪一天来都一样）。auto = 自动抢：出价高，欧易还会把 Gas 放大到 1.5 倍、出价放大到 1.2 倍，钱包里要一直够这么多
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
      var c = res(r.r[5]), why = String((c.error && c.error.message) || ""), bal = BigInt(r.r[3]), need = BigInt(r.r[4]) < AMT, used = BigInt(c.gasUsed), gas = used * (auto ? 13n : 15n) / 10n, one = auto ? BID * 6n / 5n : PRICE, fee = (auto ? gas * 3n / 2n : gas) * one + (need ? (auto ? GAS1 * 3n / 2n * PRICE * 6n / 5n : GAS1 * PRICE) : 0n);
      if (Number(r.r[2]) > Number(r.r[1])) throw { say: T("这个钱包有一笔交易还没上链，后面的都要排在它后面。等它上链了再点一次。"), own: true };
      if (/daily maximum/.test(why)) throw { say: T("今天的名额已经抢完了。"), sold: true };
      if (/stake below/.test(why)) throw { say: T("官方要求质押满 20,000 LGNS 才能销毁，这个钱包还不够。"), own: true };
      if (/interval not over/.test(why)) throw { say: T("这个钱包销毁过了，官方规定隔 4 周才能再来。") };
      if (bal < AMT) throw { say: T("钱包里要有 500 LGNS，现在是 {a}。").replace("{a}", n2(bal, 9)), own: true };
      if (c.status !== "0x1") throw { say: T("链上试了一遍，官方合约现在不让这个钱包销毁。") + (why ? "（" + why.replace(/^execution reverted:\s*/, "").split(": 0x")[0].slice(0, 80) + "）" : "") };
      if (BigInt(r.r[0]) < fee) throw { say: T("钱包里的 DAI 不够付矿工费，先留 {a} DAI 再来。").replace("{a}", up(fee)), own: true };
      return { need: need, pow: power(c.logs, a), fee: used * one, gas: gas, tx: { to: LEDGER, data: BURN + pad(AMT) + TAG, gas: "0x" + gas.toString(16), gasPrice: "0x" + PRICE.toString(16) } };
    });
  }
  // 第一步：只授权这一次要用的 500 LGNS
  function approve(me) {
    return F.send(me, { to: LGNS, data: APPROVE + pad(LEDGER) + pad(AMT), gas: "0x" + GAS1.toString(16), gasPrice: "0x" + PRICE.toString(16) }, T("第一步：把 500 LGNS 授权给官方算力合约，只授权这一次要用的数量。请在钱包里点确认。")).then(function (r) {
      if (r.status !== "0x1") throw { say: T("授权没有成功，LGNS 没有动。请再点一次。"), kind: "bad" };
      last[me.a] = Number(r.blockNumber) || 0;
      return T("授权好了，LGNS 还没动。再点一次按钮，接着往下走。");
    });
  }

  // 今天的名额还没抢完、这个钱包也够条件的：告诉他现在就能销毁，不用约明天。只是看一眼，不弹钱包
  function today(me) {
    return F.clock().then(function (ms) {
      F.same(me); me.next = next(ms);
      return open(ms) ? plan(me.a, soon(ms)).catch(function (e) { if (e && (e.kind === "bad" || e.own)) throw e; }) : null;   // 今天的抢完了、这个钱包今天还没轮到的，才往下约下一场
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
    okx: T("自动抢现在只支持手机上的欧易钱包，请在欧易里打开本站再点。"),
    full: T("现在约的人满了，晚点再来。"), stop: T("自动抢暂时停了，技术人员在处理，晚点再来。"),
    today: today, now: burn, nowGo: T("现在就销毁"),
    need: [T("钱包里有 500 LGNS，官方算进去的质押满 20,000 LGNS，而且 4 周内没有销毁过。点按钮的时候会按官方合约当场核对，不够会告诉你差什么。"),
      T("一个创世域名同时只能约一个钱包：域名转到别的钱包再约，原来那边的预约就作废，没花钱，LGNS 没动。"),
      T("以前在「销毁拼车」存过押金的，连上当时那个钱包，页面最上面会出现「全额取回押金」。")],
    other: T("这个钱包正约着「销毁债券 · 自动领」。一个钱包同时只能约一样，先去「销毁债券」那一栏取消，再来。"),
    ok: T("约好了。现在可以关掉页面、锁屏，到点我们替你发。"),
    lost: T("要用当时约的那台手机才能取消。换了手机的，用这个钱包随便发一笔别的交易，预约就会作废（也可能提前发出去，扣 0.5 到 1 DAI 矿工费）。"), busy: T("马上开场，已经取消不了了。等一分钟再来看结果。"),
    gone: T("取消了，签好的那一笔已经擦掉，没花钱，LGNS 没动。还差一步，照上面写的，在欧易里也取消掉。"),
    jam: [T("还差一步：在欧易里也取消掉"), T("我们这边已经擦掉了，可欧易还当那一笔没完成。不取消它，你后面在 Anubis 上发的每一笔交易都会卡住，也约不了下一场。"),
      [T("回到欧易钱包首页，点「交易历史」"), T("找到最早那笔没完成的，点「取消交易」，再确认（矿工费约 0.1 DAI）"), T("等它完成，再回到这一页")],
      T("后面还排着别的交易的：最早那笔一取消，它们可能马上自动发出去。不想要的，先把它们取消，最后再取消最早那笔。一笔没完成的都没有，就不用管。")],
    path: T("节点就是钱包发交易走的那条路。现在走的路，一确认就发出去；换成我们的，才能先存着、到 11:59 再发。币和助记词都在你自己的钱包里，不受影响。"),
    back: T("回到这一页，点「帮我自动抢」"), again: T("页面关掉了也没事，重新打开，再点「帮我自动抢」就行。"),
    lead: '<p class="pwb-sd"><b>' + T("销毁掉的 500 LGNS 永远拿不回来，换来的是 1,000 算力。想清楚再约。") + '</b></p>' +
      '<p class="pwb-sd">' + T("官方每天北京时间 11:59 放 400 份，先到先得。提前点一次确认就行，到点我们的节点替你发出去，人不用守着。") + '</p>',
    how: [["提前", "你在自己钱包里点一次确认，签好「销毁 500 LGNS」这一笔"], ["等着", "这一笔先存在我们的私人节点里，不发出去"], ["11:59", "一开场，节点马上替你发上链"]],
    why: T("平时一点确认，交易马上就发出去：没开场会失败，还白扣矿工费；开了场再点，等弹窗、等确认，又慢了几秒。先存在节点里，才能掐着点发。"),
    cost: T("不收押金、不要私钥、不收费，只付链上矿工费：抢到约 1.8 DAI，没抢到约 1 DAI。") + "<br><b>" + T("确认以前看一眼：钱包里显示的矿工费不到 1 DAI，就是钱包自己填成了最低价，约不上。") + "</b>" + T("点开矿工费，选「自定义」，把 Gas 价格改成 5100 再确认。12 月 31 日那一场，照本站给的价出的 62 个人都抢到了，填成最低价的 38 个人只抢到 6 个。以后每一场不保证。"),
    ask: T("安全吗？一定能抢到吗？"),
    safe: [T("你在钱包里确认的，是「销毁自己的 500 LGNS，算力记给自己」这一笔，改一个字就作废。我们只是先替你拿着，拿到的人谁也转不走你的币。"),
      T("只在约好的那一天 11:59 替你抢，别的日子绝不替你销毁。只有你自己又发了别的交易、得给它让路，才会提前发出去，那样必定失败，LGNS 不少，只扣矿工费。取消了的、过了那一场的，签好的那一笔都会擦掉。"),
      T("官方一天只有 400 份，先到先得，所以不保证抢到。开场前我们先试一遍，条件不够的不发，不花钱。发出去了还是可能被别人抢先，那一次会扣约 1 DAI 矿工费，LGNS 不少。"),
      T("矿工费为什么要将近 2 DAI？开场那两秒，几百个人一起抢，谁出的价高谁排前面，出低了名额就没了。"),
      T("节点看得到你的钱包地址和发出去的交易，这些链上本来就是公开的；看不到助记词和私钥，动不了你的币。")],
    make: function (me, ms) {
      var t = next(ms), t1 = performance.now();
      function late() { if (t - ms - (performance.now() - t1) < 60000) throw { say: T("离开场不到一分钟，来不及约了。过几分钟再来，约下一场。") }; }
      late();
      return Promise.resolve(t === me.next ? null : today(me)).then(function () { return plan(me.a, t, true); }).then(function (p) {   // 换节点、检查的时候跨过了 11:59：再看一眼今天的还有没有
        F.same(me); late();   // 试跑也要花几秒，弹钱包以前再看一眼
        if (p.need) return approve(me).then(function (s) { throw { say: "✅ " + s, kind: "ok" }; });
        return { to: LEDGER, call: BURN + pad(AMT), gas: p.gas, price: BID, until: t / 1000,
          say: T("请在钱包里点确认：{t} 销毁 500 LGNS，换 {a} 算力，矿工费约 {b} DAI。提示「可能失败」是因为还没到点，照样点确认。显示的矿工费不到 1 DAI 的，先点开改成自定义，Gas 价格填 5100。").replace("{t}", day(t)).replace("{a}", (p.pow / 10n ** 18n).toLocaleString("en-US")).replace("{b}", up(p.fee)) };
      });
    },
    held: function (m, st) {
      return '<div class="bh-clock on"><span>' + (st === "sent" ? T("已经发出去了，正在等链上结果") : T("已约好 {t} 这一场（北京时间），到点我们替你发").replace("{t}", day(m.until))) + '</span></div>' +
        (st === "sent" ? '' : (m.low ? '<p class="pwb-sd"><b>' + T("这一笔的矿工费被钱包填成了最低价，多半抢不到。") + '</b>' + T("想提高机会：点下面的「取消自动抢」，照提示在欧易里也取消那一笔，再重新约，确认的时候把矿工费改成自定义，Gas 价格填 5100。不改也照样替你发。") + '</p>' : '') + '<p class="pwb-sd">' + T("抢到就销毁 500 LGNS，换 1,000 算力。可以关掉页面、锁屏，人不用守着。") + '</p>' +
        '<p class="pwb-subnote">' + T("钱包里一直留着 500 LGNS 和 {a} DAI 以上。开场以前，这个钱包先别发别的交易，也别把节点换回去：换了、发了，预约会作废，或者提前发出去（会失败，扣 0.5 到 1 DAI 矿工费）。").replace("{a}", up(BigInt(m.fee))) + '</p>');
    },
    result: function (m, st) {
      var why = { stake: T("官方算进去的质押不够 20,000 LGNS"), weeks: T("4 周内销毁过，官方还不让再来"), lgns: T("钱包里不够 500 LGNS，或者授权被改小了"), gas: T("钱包里的 DAI 不够付矿工费"), gap: T("钱包里还有一笔更早的交易没上链"), rule: T("官方合约那时候不让这个钱包销毁") }[m && m.why] || T("我们这边没发出去，技术人员会查原因");
      var res = st === "done" ? T("✅ {t} 那一场抢到了：销毁 500 LGNS，拿到 {a} 算力，矿工费 {b} DAI。") : st === "fail" && m.why === "gap" ? T("你发了别的交易，排在它前面的预约只能提前发出去，没到约好的那一场，没抢到。矿工费扣了 {b} DAI，LGNS 没少。") : st === "fail" ? T("{t} 那一场没抢到，LGNS 没少，扣了 {b} DAI 矿工费。技术人员会继续升级优化，下一场接着来！") :
        st === "void" ? T("上次的预约作废了：约好以后这个钱包又发了别的交易。没花钱，LGNS 没动。") : st === "late" && m.why === "lost" ? T("{t} 那一场发出去了，但一直没上链。LGNS 动没动，以钱包记录为准。") : st === "late" ? T("{t} 那一场没发：{w}。没花钱，LGNS 没动。").replace("{w}", why) : st === "drop" ? T("上次的预约作废了：你的创世域名换到别的钱包里约了。没花钱，LGNS 没动。") : "";
      return res && res.replace("{t}", day(m.until)).replace("{a}", '<b class="pw-big">' + (BigInt(m.got) / 10n ** 18n).toLocaleString("en-US") + '</b>').replace("{b}", up(BigInt(m.paid)));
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
