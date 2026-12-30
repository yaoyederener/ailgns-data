// 🔥 LGNS 销毁（#/power?tab=burn）。两样：
// ⓪ 自动抢（站长 2026-12-30：「对，做成到点自动发的那种。准确」）：提前在欧易里点一次确认，签好的先存在我们的节点里，11:59 一开场就发。后台和资金规矩在 lib/bondauto.js，页面公用的一半在 auto.js。
// ① 11:59 助手（2026-12-29）：到点前弹客户自己的钱包，手点确认。
// 官方规则（2026-12-29 从合约里读的）：每天北京时间 11:59 起放 200,000 LGNS 的名额（400 份），先到先得；一次最多销毁 500 LGNS，拿 1,000 算力；
//   官方算进去的质押要满 20,000 LGNS；销毁过的隔 4 周才能再来。这些条件页面不自己判断：按开抢那一刻在链上试跑一遍，官方合约说行才行。
// 12 月 29 日是 4 周新规则的第一天，第 7 秒抢完：第 4～6 秒到的出十几 gwei 也成了，第 8 秒以后到的 310 笔全没成。关键是准时，所以固定出 300 gwei，一次大约 0.1 DAI。
// 只用客户自己的钱包直接发给官方合约：不收押金、不碰私钥、不经过我们的合约、不收费。约场、弹钱包、等结果都在 flow.js。
(function () {
  "use strict";

  var A = window.AIL, F = A.flow("pw-pane-burn", paint), T = F.T;
  var LGNS = "0x4d1d808a081fdac440703b3765fc61f8028c06b8", LEDGER = "0x9e68f61e2615cc1d2c4a2d0026bfc1ebfdf68c1b";   // LGNS / 官方算力合约
  var BAL = "0x70a08231", ALLOW = "0xdd62ed3e", APPROVE = "0x095ea7b3", BURN = "0xffa6b88a";   // balanceOf / allowance / approve(address,uint256) / burnForPower(uint256)
  var EVT = "0x16b309670cfc6e855d1def7ee55e395827e8a8694f4c701ffe0adbc7b75121cc";   // 销毁成功的事件：数据 = 销毁了多少、拿到多少算力
  var TAG = "61696c67";   // 交易末尾的 "ailg"：合约不看它，只为了在链上数得出「这个助手帮人抢到了几成」
  var AMT = 500n * 10n ** 9n, PRICE = 300n * 10n ** 9n, GAS1 = 90000n, DAY = 86400000, OPEN = 14340000, NEAR = 1800000;   // 一份 500 LGNS；出价；授权用的 Gas；一天；北京时间 11:59 = UTC 3:59；开场前半小时以内才约
  // 自动抢的出价。12 月 30 日链上量的：准时到的，出 12 gwei 也成；可是开场那个区块装不下所有人，要是 1,758 个钱包全都准时到，得出到 1,600 gwei 才排得进前 400。
  // 一个名额只能抢这一次，所以多花不到 1 DAI 买个稳：写 3,000，欧易会自己放大到 3,600。
  var BID = 3000n * 10n ** 9n;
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

  // 按 t 那一刻在链上试跑「授权 500 → 销毁 500」。返回要发的交易；need = 还没授权。过不了就抛原因。auto = 自动抢：出价高，欧易还会把 Gas 放大到 1.5 倍、出价放大到 1.2 倍，钱包里要一直够这么多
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
      if (Number(r.r[2]) > Number(r.r[1])) throw { say: T("这个钱包有一笔交易还没上链，后面的都要排在它后面。等它上链了再点一次。") };
      if (/daily maximum/.test(why)) throw { say: T("今天的名额已经抢完了。"), sold: true };
      if (/stake below/.test(why)) throw { say: T("官方要求质押满 20,000 LGNS 才能销毁，这个钱包还不够。") };
      if (/interval not over/.test(why)) throw { say: T("这个钱包销毁过了，官方规定隔 4 周才能再来。") };
      if (bal < AMT) throw { say: T("钱包里要有 500 LGNS，现在是 {a}。").replace("{a}", n2(bal, 9)) };
      if (c.status !== "0x1") throw { say: T("链上试了一遍，官方合约现在不让这个钱包销毁。") + (why ? "（" + why.replace(/^execution reverted:\s*/, "").split(": 0x")[0].slice(0, 80) + "）" : "") };
      if (BigInt(r.r[0]) < fee) throw { say: T("钱包里的 DAI 不够付矿工费，先留 {a} DAI 再来。").replace("{a}", up(fee)) };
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
  function ready(a, t) { return plan(a, t).then(function (p) { if (p.need) throw { say: T("授权的额度不够 500 LGNS，请再点一次。") }; return p; }); }

  // 点一次按钮只做一件事，最多弹一次钱包：还没授权的，授权 500（授权好了请客户再点一次）；今天的名额还开着，现在就销毁；不然，约下一次 11:59
  function burn(me) {
    var ms, t, live, sold = false;
    F.say(me, T("正在看这个钱包够不够条件…"));
    return F.vip(me).then(function () { return U.free(me); }).then(function () { return F.ready(me); }).then(F.clock).then(function (n) {   // 创世域名才能用；约着自动抢的到此为止
      F.same(me);
      ms = n; t = next(ms); live = open(ms);
      if (!live) return plan(me.a, t);
      return plan(me.a, soon(ms)).catch(function (e) {
        if (e && e.kind === "bad") throw e;
        live = false; sold = !!(e && e.sold); return plan(me.a, t);   // 官方说今天的不行，才看下一次行不行
      });
    }).then(function (p) {
      // 离开场还有半小时以上的，现在没有事可做：不约，也不先授权，告诉客户哪天几点再来
      if (!live && t - ms > NEAR) throw { say: (sold ? T("今天的名额已经抢完了。") : "") + T("条件都够了。下一场是 {t}（北京时间），开场前半小时以内再来点一次。").replace("{t}", day(t)) + (p.need ? T("第一次要先授权，早来几分钟。") : ""), kind: "ok" };
      if (p.need) return approve(me);
      return (live ? F.send(me, p.tx, T("刚才读到今天还有名额。请在钱包里点确认：销毁 500 LGNS，拿不回来。名额要是先被别人抢完，这一笔会失败，只扣矿工费。")) : F.book(me, t, p, function (a, at) { return U.free(me, 3000).then(function () { return ready(a, at); }); })).then(function (r) {
        if (r.status !== "0x1") throw { say: T("没抢到，LGNS 没少，只扣了矿工费。再点一次，可以看看今天的名额还有没有。"), kind: "bad" };
        var w = power(r.logs, me.a);
        return w > 0n ? T("成了：销毁 500 LGNS，拿到 {a} 算力。").replace("{a}", (w / 10n ** 18n).toLocaleString("en-US")) : T("成了：500 LGNS 已经销毁，算力以官方页面为准。");
      });
    });
  }

  // ---------- 自动抢 ----------（公用的那一半在 auto.js）
  var U = A.auto(F, function () { paint(); }, "bb", "&k=burn", function () { return {
    title: T("LGNS 销毁 · 自动抢"), go: T("帮我自动抢"), off: T("取消自动抢"),
    okx: T("自动抢现在只支持手机上的欧易钱包，请在欧易里打开本站再点。别的钱包先用下面的 11:59 助手。"),
    full: T("现在约的人满了，晚点再来。下面的 11:59 助手照样能用。"),
    other: T("这个钱包正约着「销毁债券 · 自动领」。一个钱包同时只能约一样，先去「销毁债券」那一栏取消，再来。"),
    ok: T("约好了。现在可以关掉页面、锁屏，到点我们替你发。"),
    lost: T("要用当时约的那台手机才能取消。换了手机的，用这个钱包随便发一笔别的交易，预约就会作废（也可能提前发出去，扣 0.3 到 0.6 DAI 矿工费）。"), busy: T("马上开场，已经取消不了了。等一分钟再来看结果。"),
    gone: T("取消了，签好的那一笔已经擦掉，没花钱，LGNS 没动。钱包里要是还显示它在处理中，先在钱包里点它的「取消」，再发别的交易。"),
    path: T("节点就是钱包发交易走的那条路。现在走的路，一确认就发出去；换成我们的，才能先存着、到 11:59 再发。币和助记词都在你自己的钱包里，不受影响。"),
    back: T("回到这一页，点「帮我自动抢」"), again: T("页面关掉了也没事，重新打开，再点「帮我自动抢」就行。"),
    lead: '<p class="pwb-sd"><b>' + T("销毁掉的 500 LGNS 永远拿不回来，换来的是 1,000 算力。想清楚再约。") + '</b></p>' +
      '<p class="pwb-sd">' + T("提前点一次确认就行。到了 11:59，我们的节点替你发出去，人不用守着。") + '</p>',
    how: [["提前", "你在自己钱包里点一次确认，签好「销毁 500 LGNS」这一笔"], ["等着", "这一笔先存在我们的私人节点里，不发出去"], ["11:59", "一开场，节点马上替你发上链"]],
    why: T("平时一点确认，交易马上就发出去：没开场会失败，还白扣矿工费；开了场再点，等弹窗、等确认，又慢了几秒。先存在节点里，才能掐着点发。"),
    cost: T("不收押金、不要私钥、不收费，只付链上矿工费：抢到约 1.1 DAI，没抢到约 0.6 DAI。"),
    ask: T("安全吗？一定能抢到吗？"),
    safe: [T("你在钱包里确认的，是「销毁自己的 500 LGNS，算力记给自己」这一笔，改一个字就作废。我们只是先替你拿着，拿到的人谁也转不走你的币。"),
      T("只在约好的那一天 11:59 替你抢，别的日子绝不替你销毁。只有你自己又发了别的交易、得给它让路，才会提前发出去，那样必定失败，LGNS 不少，只扣矿工费。取消了的、过了那一场的，签好的那一笔都会擦掉。"),
      T("官方一天只有 400 份，先到先得，所以不保证抢到。开场前我们先试一遍，条件不够的不发，不花钱。发出去了还是可能被别人抢先，那一次会扣约 0.6 DAI 矿工费，LGNS 不少。"),
      T("矿工费为什么比手点的贵？开场那几秒，很多人出的价都高，出低了会被排到后面。多花几毛钱，位置稳得多。"),
      T("节点看得到你的钱包地址和发出去的交易，这些链上本来就是公开的；看不到助记词和私钥，动不了你的币。")],
    make: function (me, ms) {
      var t = next(ms), live = open(ms), t1 = performance.now();
      function late() { if (t - ms - (performance.now() - t1) < 60000) throw { say: T("离开场不到一分钟，来不及约了。用下面的 11:59 助手自己点，或者过一会儿再约下一场。") }; }
      late();
      return (live ? plan(me.a, soon(ms)).catch(function (e) { if (e && e.kind === "bad") throw e; }) : Promise.resolve()).then(function (p) {
        F.same(me);
        if (p) throw { say: T("今天的名额还没抢完，不用等明天：点下面 11:59 助手的按钮，现在就能销毁。"), kind: "ok" };
        return plan(me.a, t, true);
      }).then(function (p) {
        F.same(me); late();   // 试跑也要花几秒，弹钱包以前再看一眼
        if (p.need) return approve(me).then(function (s) { throw { say: "✅ " + s, kind: "ok" }; });
        return { to: LEDGER, call: BURN + pad(AMT), gas: p.gas, price: BID, until: t / 1000,
          say: T("请在钱包里点确认：{t} 销毁 500 LGNS，换 {a} 算力，矿工费约 {b} DAI。提示「可能失败」是因为还没到点，照样点确认。").replace("{t}", day(t)).replace("{a}", (p.pow / 10n ** 18n).toLocaleString("en-US")).replace("{b}", up(p.fee)) };
      });
    },
    held: function (m, st) {
      return '<div class="bh-clock on"><span>' + (st === "sent" ? T("已经发出去了，正在等链上结果") : T("已约好 {t} 这一场（北京时间），到点我们替你发").replace("{t}", day(m.until))) + '</span></div>' +
        (st === "sent" ? '' : '<p class="pwb-sd">' + T("抢到就销毁 500 LGNS，换 1,000 算力。可以关掉页面、锁屏，人不用守着。") + '</p>' +
        '<p class="pwb-subnote">' + T("钱包里一直留着 500 LGNS 和 {a} DAI 以上。开场以前，这个钱包先别发别的交易，也别把节点换回去：换了、发了，预约会作废，或者提前发出去（会失败，扣 0.3 到 0.6 DAI 矿工费）。").replace("{a}", up(BigInt(m.fee))) + '</p>');
    },
    result: function (m, st) {
      var why = { stake: T("官方算进去的质押不够 20,000 LGNS"), weeks: T("4 周内销毁过，官方还不让再来"), lgns: T("钱包里不够 500 LGNS，或者授权被改小了"), gas: T("钱包里的 DAI 不够付矿工费"), gap: T("钱包里还有一笔更早的交易没上链"), rule: T("官方合约那时候不让这个钱包销毁") }[m && m.why] || T("我们这边没发出去，技术人员会查原因");
      var res = st === "done" ? T("✅ {t} 那一场抢到了：销毁 500 LGNS，拿到 {a} 算力，矿工费 {b} DAI。") : st === "fail" && m.why === "gap" ? T("你发了别的交易，排在它前面的预约只能提前发出去，没到约好的那一场，没抢到。矿工费扣了 {b} DAI，LGNS 没少。") : st === "fail" ? T("{t} 那一场没抢到，名额先被别人抢完了。矿工费扣了 {b} DAI，LGNS 没少。") :
        st === "void" ? T("上次的预约作废了：约好以后这个钱包又发了别的交易。没花钱，LGNS 没动。") : st === "late" && m.why === "lost" ? T("{t} 那一场发出去了，但一直没上链。LGNS 动没动，以钱包记录为准。") : st === "late" ? T("{t} 那一场没发：{w}。没花钱，LGNS 没动。").replace("{w}", why) : "";
      return res && res.replace("{t}", day(m.until)).replace("{a}", (BigInt(m.got) / 10n ** 18n).toLocaleString("en-US")).replace("{b}", up(BigInt(m.paid)));
    }
  }; });

  function paint() {
    var box = document.getElementById("pw-pane-burn"), r = F.run, on = !!(r && r.on), p = on && r.plan, taken = U.taken();   // 约着自动抢的，手点的助手先灰着：两个都点会把约好的那笔挤掉
    if (!box || !A.isCurrent(F.page)) return;
    var opened = [].map.call(box.querySelectorAll("details[open]"), function (x) { return x.id; });
    var html = A.countdown("burn") + F.pass() + U.card(r, on) + '<section class="u2d-card pw-card bh" id="br-card"><div class="pw-sec-h"><b>' + T("LGNS 销毁 · 11:59 助手") + '</b><span class="bh-tag">' + T("试运行") + '</span></div>' +
      '<p class="pwb-sd">' + T("销毁掉的 500 LGNS 永远拿不回来，换来的是算力。想清楚再来。") + '</p>' +
      (p ? '<div class="bh-clock on"><span>' + T("已约 {t} 这一场（北京时间）").replace("{t}", new Date(r.t + 28800000).toISOString().slice(11, 16)) + '</span><b id="pw-pane-burn-cd">--:--</b></div>' +
        '<p class="pwb-sd">' + T("抢到就销毁 500 LGNS，拿 {a} 算力，矿工费约 {b} DAI。没抢到也会扣掉一部分矿工费，LGNS 不会少。").replace("{a}", (p.pow / 10n ** 18n).toLocaleString("en-US")).replace("{b}", up(p.fee)) + '</p>' +
        '<p class="pwb-subnote">' + T("这个页面别关、别切走，屏幕保持亮着，钱包别锁上。") + '</p>' +
        '<p class="pwb-subnote">' + T("钱包里显示发给官方算力合约 0x9e68…8c1b、金额是 0，就是对的；提示「可能失败」是因为还没到点，照样点确认。") + '</p>' :
        '<p class="pwb-sd">' + T("官方每天北京时间 11:59 放 400 份名额，先到先得，几秒钟就抢完。一份是销毁 500 LGNS，换 1,000 算力。") + '</p>' +
        '<p class="pwb-sd">' + T("到点前一点点，你的钱包会自动弹出来，马上点「确认」。不收押金、不要私钥、不收费，只付链上矿工费。") + '</p>') +
      '<div class="pwb-acts">' + (p && !r.ask ? '<button type="button" class="pwb-cta sec" id="br-off"' + (r.stop ? ' disabled' : '') + '>' + T("取消预约") + '</button>' :
        '<button type="button" class="pwb-cta" id="br-go"' + (on || taken || F.locked() ? ' disabled' : '') + '>' + (F.locked() ? T("有创世域名才能用") : taken ? T("已约自动抢，这个不用点") : T("看看我能不能抢，能就预约")) + '</button>') + '</div>' +
      F.note("burn") +
      '<details class="bh-why" id="br-d"><summary>' + T("要满足什么条件？") + '</summary>' +
        '<p>' + T("钱包里有 500 LGNS，官方算进去的质押满 20,000 LGNS，而且 4 周内没有销毁过。点按钮的时候会按官方合约当场核对，不够会告诉你差什么。") + '</p>' +
        '<p>' + T("4 周的规定是 12 月 29 日开始的，那一天第 7 秒抢完：第 4 到第 6 秒到的，矿工费只花几分钱也成了；第 8 秒以后到的 310 笔全没成。所以关键是准时。以后哪一天会不会更挤，我们也说不准。") + '</p>' +
        '<p>' + T("以前在「销毁拼车」存过押金的，连上当时那个钱包，页面最上面会出现「全额取回押金」。") + '</p></details></section>';
    if (box._h !== html || !box.firstChild) { box._h = html; box.innerHTML = html; A.countdown.run(); opened.forEach(function (id) { var e = document.getElementById(id); if (e) e.open = true; }); }   // 内容没变就不重画；正在看说明的不给他合上
  }

  function shown() { var b = document.getElementById("pw-pane-burn"); return !!b && !b.hidden; }
  A.burnHelperUI = {
    init: function (id) {
      var box = document.getElementById("pw-pane-burn");
      if (box && !box._br) { box._br = true; box.addEventListener("click", function (e) {
        if (e.target.closest("#br-go")) F.start("burn", burn);
        if (e.target.closest("#br-off") && F.run) { F.run.stop = true; paint(); }
        U.click(e);
      }); }
      F.init(id); if (shown()) U.peek();
    },
    setAccount: function (a) { F.setAccount(a); setTimeout(function () { if (shown()) U.peek(); }, 0); },   // 停在别的栏的时候不问，切过来再问
    refreshSilent: function () { if (shown() && !(F.run && F.run.on) && U.busy()) U.peek(); },   // 约着的，15 秒看一次结果
    onActivate: function () { F.onActivate(); U.peek(); }
  };
})();
