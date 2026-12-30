// 🔥 AiLGNS 销毁 · 0 点助手（#/power?tab=ailgns）
// 官方规则（2026-12-30 从合约里读的，按 0 点那一刻试跑核对过）：每天北京时间 0 点整放 300 个 AiLGNS 的额度，所有钱包一起抢，先到先得；一次最少 0.5 个，没有每人上限，不要求质押，也不用隔 4 周。
//   换到的算力 = 数量 × 官方均价（一小时更新一次）× 2.5，记上以后还要排队进池子，官方一天最多放 250,000。剩下的额度不够填的数量，整笔失败，不会只销毁一部分。
// 12 月 30 日那一场 11 分 8 秒抢完：第 0 秒有合约机器人拿走 30 个，剩下的 226 笔都是普通钱包发的，全成了。所以过了 0 点也别放弃，额度还有就能直接销毁。
// 只用客户自己的钱包直接发给官方合约：不收押金、不碰私钥、不经过我们的合约、不收费。约场、弹钱包、等结果都在 flow.js。
(function () {
  "use strict";

  var A = window.AIL, F = A.flow("pw-pane-ailgns", paint), T = F.T;
  var COIN = "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb", LEDGER = "0x9e68f61e2615cc1d2c4a2d0026bfc1ebfdf68c1b";   // AiLGNS / 官方算力合约
  var GATE = "0xec4f1d7bb9ba42acf8f629c9adcd7a7e95cf76aa", FEED = "0x732e959fed889626686f9fbe57233fe32b771963";   // 官方管每天额度的 / 官方均价
  var BAL = "0x70a08231", ALLOW = "0xdd62ed3e", APPROVE = "0x095ea7b3", BURN = "0x3b5ffbc0";   // balanceOf / allowance / approve(address,uint256) / 销毁(数量, 最少拿到多少算力, 最晚几点)
  var CAP = "0x445897ca", USED = "0x4e0cd0bb", QUEUE = "0x18805e76", PERDAY = "0xb2517e4e", FRESH = "0xa2e62045";   // 一天放几个 / 今天用掉几个 / 前面排着多少算力 / 一天放多少算力 / 更新均价
  var EVT = "0xe674fbadd2941d70a5e75f65c3c894b6392b4f59a7892672da2253a7be6a62aa";   // 销毁成功的事件：数据 = 销毁了几个、均价、倍数、拿到多少算力
  var TAG = "61696c67";   // 交易末尾的 "ailg"：合约不看它，只为了在链上数得出「这个助手帮人抢到了几成」
  var ONE = 10n ** 18n, MIN = ONE / 2n, PRICE = 300n * 10n ** 9n, GAS1 = 90000n, DAY = 86400000, BJ = 28800000, NEAR = 1800000, LAST = 1200;   // 一次最少半个；出价；授权用的 Gas；一天；北京时间快 8 小时；开场前半小时以内才约；开场 20 分钟以后还没上链的作废
  var last = {}, text = "", deal = null;   // 每个钱包的授权在第几个区块生效；框里填的数；「现在就能销毁」的那一份报价 { me 哪一次点出来的, amt 几个, p / d 报价那一刻本机的两个钟 }

  function pad(v) { return (typeof v === "string" ? v.replace(/^0x/, "") : v.toString(16)).padStart(64, "0"); }
  function big(x) { return /^0x[0-9a-f]{64}$/i.test(x) ? BigInt(x) : null; }
  function cut(v, d) { var s = (v % ONE).toString().padStart(18, "0").slice(0, d).replace(/0+$/, ""); return (v / ONE).toLocaleString("en-US") + (s ? "." + s : ""); }   // 只舍不入
  function up(v) { v += 10n ** 16n - 1n; return (v / ONE) + "." + (v % ONE).toString().padStart(18, "0").slice(0, 2); }   // 矿工费往上取，不往少了说
  function put(s, o) { return Object.keys(o).reduce(function (r, k) { return r.replace("{" + k + "}", function () { return o[k]; }); }, s); }
  // 框里的字 → 几个（18 位整数）；看不懂是 null。中文键盘的句号当小数点
  function parse(s) {
    var m = /^(\d{1,9})(?:\.(\d{0,18}))?$/.exec(String(s).trim().replace(/[。．]/g, ".").replace(/^\./, "0."));
    return m ? BigInt(m[1]) * ONE + BigInt((m[2] || "").padEnd(18, "0")) : null;
  }
  // 一笔交易的事件里，这个钱包销毁了几个、拿到多少算力
  function got(logs, a) {
    return (logs || []).reduce(function (o, l) {
      var t = l.topics || [];
      return String(l.address).toLowerCase() === LEDGER && String(t[0]).toLowerCase() === EVT && String(t[1]).slice(-40).toLowerCase() === a.slice(2) && /^0x[0-9a-f]{256}$/i.test(l.data || "") ? { amt: o.amt + BigInt(l.data.slice(0, 66)), pow: o.pow + BigInt("0x" + l.data.slice(194)) } : o;
    }, { amt: 0n, pow: 0n });
  }
  // 要排多久：先来先进，官方一天最多放那么多
  function wait(p) { return p.line === null || !p.day ? "" : put(T("前面排着 {q} 算力，官方一天最多放 {d}，最快也要 {k} 天后才轮到。"), { q: cut(p.line, 0), d: cut(p.day, 0), k: String((p.line + p.pow + p.day - 1n) / p.day) }); }

  // 按 t 那一刻在链上试跑「授权 amt → 销毁 amt」。返回要发的交易；need = 还没授权。过不了就抛原因。
  // far = 离开场还早：官方的均价一小时更新一次，隔两小时以上的不让用，所以先试跑一次更新
  function plan(a, t, amt, far) {
    var s = Math.ceil(t / 1000), end = pad(BigInt(s + LAST)), hex = /^0x[0-9a-f]{64}$/i, t0 = 0;
    var calls = (far ? [{ from: a, to: FEED, data: FRESH, gas: "0x7a120" }] : []).concat([{ from: a, to: COIN, data: APPROVE + pad(LEDGER) + pad(amt), gas: "0x30d40" }, { from: a, to: LEDGER, data: BURN + pad(amt) + pad(1n) + end + TAG, gas: "0x16e360" }]);
    function res(x) { var c = x && x[0] && x[0].calls && x[0].calls.length === calls.length && x[0].calls[calls.length - 1]; return c && c.gasUsed && /^0x[01]$/.test(c.status) ? c : null; }
    function ask(to, data, n) { return ["eth_call", [{ to: to, data: data }, n]]; }
    return F.read(function (n) {
      return [["eth_getBalance", [a, n]], ["eth_getTransactionCount", [a, "latest"]], ["eth_getTransactionCount", [a, "pending"]], ask(COIN, BAL + pad(a), n), ask(COIN, ALLOW + pad(a) + pad(LEDGER), n),
        ["eth_simulateV1", [{ blockStateCalls: [{ blockOverrides: { time: "0x" + s.toString(16) }, calls: calls }], validation: false }, n]], ask(GATE, CAP, n), ask(GATE, USED, n), ask(LEDGER, QUEUE, n), ask(LEDGER, PERDAY, n)];
    }, function (x) {
      t0 = t0 || performance.now();
      return !!x[0] && !!x[1] && !!x[2] && hex.test(x[3]) && hex.test(x[4]) && !!res(x[5]) && ([6, 7, 8, 9].every(function (i) { return hex.test(x[i]); }) || performance.now() - t0 > 3500);   // 本站自己的节点不会这种试跑，回答不全，自动略过。还剩多少额度、前面排着多少，先等 3 秒半看别的节点答不答得全；谁都没有（官方改了合约），就少说几句，不耽误
    }).then(function (r) {
      if (!r || r.n < (last[a] || 0)) throw { say: T("没读到这个钱包的情况，可能是网络卡了。请再点一次。"), kind: "bad" };
      var c = res(r.r[5]), why = String((c.error && c.error.message) || ""), bal = BigInt(r.r[3]), need = BigInt(r.r[4]) < amt, gas = BigInt(c.gasUsed) * 3n / 2n, fee = (gas + (need ? GAS1 : 0n)) * PRICE;
      var cap = big(r.r[6]), used = big(r.r[7]), pow = got(c.logs, a).pow;
      if (Number(r.r[2]) > Number(r.r[1])) throw { say: T("这个钱包有一笔交易还没上链，后面的都要排在它后面。等它上链了再点一次。") };
      if (bal < amt) throw { say: put(T("钱包里只有 {a} AiLGNS，不够 {b} 个。"), { a: cut(bal, 4), b: cut(amt, 18) }) };
      if (/daily maximum/.test(why)) throw { say: T("今天的额度已经抢完了。"), sold: true, cap: cap, left: cap !== null && used !== null && cap > used ? cap - used : 0n };
      if (/stale price/.test(why)) throw { say: T("官方的均价还没更新，现在谁都销毁不了。过几分钟再点一次。") };
      if (c.status !== "0x1" || pow === 0n) throw { say: T("链上试了一遍，官方合约现在不让这个钱包销毁。") + (why ? "（" + why.replace(/^execution reverted:\s*/, "").split(": 0x")[0].slice(0, 80) + "）" : "") };
      if (BigInt(r.r[0]) < fee) throw { say: put(T("钱包里的 DAI 不够付矿工费，先留 {a} DAI 再来。"), { a: up(fee) }) };
      // 拿到的算力比试跑的少 1% 以上，官方合约会整笔退回：均价一小时才动一次，平时每次变不到 0.1%
      return { need: need, amt: amt, pow: pow, line: big(r.r[8]), day: big(r.r[9]), fee: BigInt(c.gasUsed) * PRICE, tx: { to: LEDGER, data: BURN + pad(amt) + pad(pow * 99n / 100n) + end + TAG, gas: "0x" + gas.toString(16), gasPrice: "0x" + PRICE.toString(16) } };
    });
  }

  // 刚才那份报价还作数吗：紧接着它点的、数量没改过、没超过 2 分钟（手机睡着的时候有一个钟会停，所以看走得多的那个）
  function live() { return !!(deal && F.run === deal.me && !F.run.on && parse(text) === deal.amt && Math.max(performance.now() - deal.p, Date.now() - deal.d) < 120000); }

  // 点一次按钮只做一件事，最多弹一次钱包。今天的额度还够：先说清楚换多少、排多久，客户再点一次才销毁；不够：约下一个 0 点。还没授权的，中间多一次授权，只授权这一次要用的数量
  function burn(me, sure) {
    var amt = parse(text), ms, t, now = true, sold = "";
    if (amt === null || amt === 0n) throw { say: T("先填要销毁几个 AiLGNS，只写数字，比如 1.5。") };
    if (amt < MIN) throw { say: T("官方规定一次最少销毁 0.5 个 AiLGNS。") };
    sure = sure && deal && deal.me.a === me.a && deal.amt === amt ? deal : null;
    F.say(me, T("正在看这个钱包够不够条件…"));
    return F.vip(me).then(function () { return A.auto.free(F, me); }).then(function () { return F.ready(me); }).then(F.clock).then(function (n) {   // 创世域名才能用
      F.same(me);
      ms = n; t = (Math.floor((ms + BJ) / DAY) + 1) * DAY - BJ;   // 下一个北京时间 0 点
      function next() { now = false; return plan(me.a, t, amt, t - ms > NEAR).catch(function (e) { throw e && e.sold ? { say: put(T("官方一天一共只放 {a} 个 AiLGNS 的额度，填小一点。"), { a: e.cap ? cut(e.cap, 2) : "300" }) } : e; }); }
      if (t - ms < 90000) return next();   // 离 0 点不到一分半：现在发出去也赶不上今天的，直接约下一场
      return plan(me.a, ms + 60000, amt).catch(function (e) {   // 试跑用的时间不能比最新区块还早，往后放一分钟
        if (!e || !e.sold) throw e;
        if (e.left >= MIN && t - ms > NEAR) throw { say: put(T("今天的额度还剩 {a} 个，不够 {b} 个。填小一点，现在就能销毁。"), { a: cut(e.left, 2), b: cut(amt, 18) }) };
        sold = e.say; return next();
      });
    }).then(function (p) {
      F.same(me);
      if (now && !sure) {
        deal = { me: me, amt: amt, p: performance.now(), d: Date.now() };
        throw { say: put(T("现在就能销毁：{n} AiLGNS 换大约 {a} 算力。销毁了永远拿不回来。"), { n: cut(amt, 18), a: cut(p.pow, 0) }) + wait(p) + T("想清楚了，就点「确认销毁」。"), kind: "ok" };
      }
      // 离开场还有半小时以上的，现在没有事可做：不约，也不先授权，告诉客户哪天几点再来
      if (!now && t - ms > NEAR) throw { say: sold + put(T("条件都够了。下一场是 {t}（北京时间），开场前半小时以内再来点一次。"), { t: new Date(t + BJ).toISOString().slice(5, 16).replace("T", " ") }) + (p.need ? T("第一次要先授权，早来几分钟。") : ""), kind: "ok" };
      if (p.need) return F.send(me, { to: COIN, data: APPROVE + pad(LEDGER) + pad(amt), gas: "0x" + GAS1.toString(16), gasPrice: "0x" + PRICE.toString(16) }, put(T("第一步：把 {n} AiLGNS 授权给官方算力合约，只授权这一次要用的数量。请在钱包里点确认。"), { n: cut(amt, 18) })).then(function (r) {
        if (r.status !== "0x1") throw { say: T("授权没有成功，AiLGNS 没有动。请再点一次。"), kind: "bad" };
        last[me.a] = Number(r.blockNumber) || 0;
        if (now) deal = { me: me, amt: amt, p: sure.p, d: sure.d };   // 等授权的时间也算在那 2 分钟里，过了就要重新报价
        return T("授权好了，AiLGNS 还没动。再点一次按钮，接着往下走。");
      });
      return (now ? F.send(me, p.tx, put(T("请在钱包里点确认：销毁 {n} AiLGNS，拿不回来。额度要是先被别人抢完，这一笔会失败，只扣矿工费。"), { n: cut(amt, 18) })) : F.book(me, t, p, function (a, at) {
        return plan(a, at, amt).then(function (x) { if (x.need) throw { say: T("授权的额度不够了，请再点一次。") }; return x; });
      }, { ms: 20000, say: T("开场 20 秒了，钱包要是还开着，快点确认。额度要是没了，这一笔会失败，只扣矿工费，AiLGNS 不会少。") }).catch(function (e) {
        throw e && e.late ? { say: T("0 点到了，但是没赶上弹钱包，没花钱。额度可能还有，马上再点一次。") } : e;
      })).then(function (r) {
        if (r.status !== "0x1") throw { say: T("没抢到，AiLGNS 没少，只扣了矿工费。技术人员会继续升级优化。再点一次，可以看看今天的额度还有没有。"), kind: "bad" };
        var g = got(r.logs, me.a);
        return g.pow > 0n ? put(T("成了：销毁 {n} AiLGNS，拿到 {a} 算力，已经排上队，轮到了才开始产出。"), { n: cut(g.amt, 18), a: cut(g.pow, 2) }) : T("成了：AiLGNS 已经销毁，算力以官方页面为准。");
      });
    });
  }

  function el(id) { return document.getElementById(id); }
  function set(id, html) { var e = el(id); if (e && e._h !== html) { e._h = html; e.innerHTML = html; } }   // 内容没变就不重画
  // 架子只搭一次：填数量的框一直是同一个，重画别的地方不会打断客户打字，也不会合上正在看的说明。框和按钮放在说明前面，手机上不用往下翻就看得到
  function build(box) {
    box.innerHTML = A.countdown("zero") + '<div id="ab-pass"></div><section class="u2d-card pw-card bh" id="ab-card"><div class="pw-sec-h"><b>' + T("AiLGNS 销毁 · 0 点助手") + '</b><span class="bh-tag">' + T("试运行") + '</span></div>' +
      '<p class="pwb-sd">' + T("销毁掉的 AiLGNS 永远拿不回来，换来的是算力，还要排队。想清楚再来。") + '</p><div class="bh" id="ab-mid"></div>' +
      '<div class="pwb-qty"><div class="pw-sec-h"><b>' + T("要销毁几个 AiLGNS") + '</b><a class="pw-txa" href="#/otc">' + T("不够？去 OTC 买") + ' →</a></div>' +
        '<div class="u2d-box pw-inp-box"><input id="ab-amt" type="text" inputmode="decimal" autocomplete="off" aria-label="' + T("要销毁几个 AiLGNS") + '" placeholder="' + T("最少 0.5") + '" value="' + A.esc(text) + '"><span class="pw-unit">AiLGNS</span></div>' +
        '<div class="pw-pcts">' + ["0.5", "1", "2", "5"].map(function (v) { return '<button type="button" data-abq="' + v + '">' + v + '</button>'; }).join("") + '</div></div>' +
      '<div class="bh" id="ab-act"></div><div class="bh" id="ab-tip"></div><details class="bh-why"><summary>' + T("要满足什么条件？要等多久？") + '</summary>' +
        '<p>' + T("钱包里的 AiLGNS 够你填的数量就行。官方不要求质押，也不用隔 4 周，一天可以销毁好几次。算力按「官方均价 × 2.5」算，均价一小时更新一次。") + '</p>' +
        '<p>' + T("销毁以后，算力要排队进池子，先来先进，官方一天最多放 250,000。12 月 30 日早上看过：前面排着 212 万，一点都还没放出来过。") + '</p>' +
        '<p>' + T("12 月 29 日那场 6 个多小时抢完，12 月 30 日那场 11 分钟就抢完了，有机器人在第一秒就拿走 30 个。那 11 分钟里普通钱包发出去的 226 笔全成了。以后哪一天会不会更挤，我们也说不准。") + '</p></details></section>';
  }
  function paint() {
    var box = el("pw-pane-ailgns"), r = F.run, on = !!(r && r.on), p = on && r.plan;
    if (!box || !A.isCurrent(F.page)) return;
    if (!el("ab-card")) build(box);
    set("ab-pass", F.pass());
    set("ab-mid", p ? '<div class="bh-clock on"><span>' + T("已约 {t} 这一场（北京时间）").replace("{t}", "00:00") + '</span><b id="pw-pane-ailgns-cd">--:--</b></div>' +
        '<p class="pwb-sd">' + put(T("抢到就销毁 {n} AiLGNS，换大约 {a} 算力，矿工费约 {b} DAI。没抢到也会扣掉一部分矿工费，AiLGNS 不会少。"), { n: '<b>' + cut(p.amt, 18) + '</b>', a: cut(p.pow, 0), b: up(p.fee) }) + '</p>' +
        (wait(p) ? '<p class="pwb-sd">' + wait(p) + '</p>' : '') +
        '<p class="pwb-subnote">' + T("这个页面别关、别切走，屏幕保持亮着，钱包别锁上。") + '</p>' +
        '<p class="pwb-subnote">' + T("钱包里显示发给官方算力合约 0x9e68…8c1b、金额是 0，就是对的；提示「可能失败」是因为还没到点，照样点确认。") + '</p>' : "");
    set("ab-tip", p ? "" : '<p class="pwb-sd">' + T("官方每天北京时间 0 点放额度，一共 300 个 AiLGNS，所有钱包一起抢，先到先得。一次最少销毁 0.5 个。") + '</p>' +
        '<p class="pwb-sd">' + T("到点前一点点，你的钱包会自动弹出来，马上点「确认」。不收押金、不要私钥、不收费，只付链上矿工费。") + '</p>' +
        '<p class="pwb-sd">' + T("过了 0 点额度还没抢完的，点同一个按钮就能直接销毁。") + '</p>');
    var ok = live(), say = F.note("ailgns");
    set("ab-act", (ok ? say : '') + '<div class="pwb-acts">' + (p && !r.ask ? '<button type="button" class="pwb-cta sec" id="ab-off"' + (r.stop ? ' disabled' : '') + '>' + T("取消预约") + '</button>' :
      '<button type="button" class="pwb-cta" id="ab-go"' + (on || F.locked() ? ' disabled' : '') + '>' + (F.locked() ? T("有创世域名才能用") : ok ? put(T("确认销毁 {n} AiLGNS"), { n: cut(deal.amt, 18) }) : T("看看我能不能抢，能就预约")) + '</button>' +
      (ok ? '<button type="button" class="pwb-cta sec" id="ab-no">' + T("先不销毁") + '</button>' : '')) + '</div>' + (ok ? '' : say));   // 报价写在「确认销毁」上面，先看到再点
    if (ok && !deal.seen) { deal.seen = true; el("ab-go").scrollIntoView({ block: "center", behavior: "smooth" }); }
    box.querySelector(".pwb-qty").hidden = !!p;   // 约好以后数量写在上面了
    [].forEach.call(box.querySelectorAll("#ab-amt, [data-abq]"), function (e) { e.disabled = on; });   // 正在做的时候数量不能改
    [].forEach.call(box.querySelectorAll("[data-abq]"), function (e) { e.classList.toggle("on", e.getAttribute("data-abq") === text); });
  }
  // 数量改了：刚才那份报价作废，按钮变回「看看我能不能抢」
  function change(v) { text = v; if (deal && F.run === deal.me && !F.run.on) F.run = null; deal = null; paint(); }

  A.ailgnsBurnUI = {
    init: function (id) {
      var box = el("pw-pane-ailgns");
      if (box && !box._ab) {
        box._ab = true;
        box.addEventListener("input", function (e) { if (e.target.id === "ab-amt") change(e.target.value); });
        box.addEventListener("click", function (e) {
          var q = e.target.closest("[data-abq]"), sure = live();
          if (q) { el("ab-amt").value = q.getAttribute("data-abq"); change(el("ab-amt").value); }
          if (e.target.closest("#ab-go")) F.start("ailgns", function (me) { return burn(me, sure); });
          if (e.target.closest("#ab-no")) change(text);
          if (e.target.closest("#ab-off") && F.run) { F.run.stop = true; paint(); }
        });
      }
      F.init(id);
    },
    setAccount: F.setAccount,
    onActivate: function () { F.onActivate(); A.countdown.run(); }
  };
})();
