// 🎫 销毁债券（#/power?tab=bond）。三件事：
// ⓪ 自动领（站长 2026-12-30）：创世域名设成主名字的钱包，睡前在欧易里点一次确认，签好的交易压在我们那里，到整点、试跑能领到才发。后台和资金规矩在 lib/bondauto.js。
// ① 整点助手（2026-12-29）：官方固定价池每小时整点放 5 万枚 LGNS，先到先得。客户约一场，到点前一点点弹他自己的钱包，直接向官方合约领。不收押金、不碰私钥、不收费。
// ② 取回以前存的押金：点按钮的那一刻才去合约里读，读到多少取多少。押金在不能升级的合约里，只有本人能取；后台停了也能取。
// 以前「存押金 + 交私钥代抢」2026-12-29 停了：后台 functions/api/bond-claim.js 的 INTAKE_PAUSED 拒收，离线签名页换成了停用说明。原来的页面在 git 记录 20b15973。
(function () {
  "use strict";

  var A = window.AIL, F = A.flow("pw-pane-bond", paint), T = F.T;
  var POOL = "0xca8dea976aee6122a80ef06b34a8ecc8f124f0e7";
  var SEL = { avail: "0xa0821be3", withdraw: "0x2e1a7d4d" };   // availableBalance(address) 现在能取多少 / withdraw(uint256) 只会转回给本人
  var last = {};   // 每个钱包上一笔取款在第几个区块：比它旧的回答不要

  function fmtN(n, d) {
    var v = Number(n || 0);
    return isFinite(v) ? v.toLocaleString("en-US", { minimumFractionDigits: d || 0, maximumFractionDigits: d === undefined ? 2 : d }) : "—";
  }
  // 只舍不入：0.0000001 写成「不到 0.01」，不写成 0
  function dai(v) {
    if (v > 0n && v < 10n ** 16n) return T("不到 0.01");
    var c = v / 10n ** 16n;
    return (c / 100n).toLocaleString("en-US") + "." + String(c % 100n).padStart(2, "0");
  }

  // 这个钱包现在能取多少。有没有交易还没上链，另外问一次答出余额的那个节点（问不到就算了，不能因为它取不了钱）
  function look(a) {
    return F.read(function (n) {
      return [["eth_call", [{ to: POOL, data: SEL.avail + a.slice(2).padStart(64, "0") }, n]]];
    }, function (x) { return /^0x[0-9a-fA-F]{64}$/.test(x[0]); }).then(function (x) {
      if (!x || x.n < (last[a] || 0)) throw { say: T("没读到你的押金，可能是网络卡了。"), kind: "bad" };
      return F.one(x.k, [["eth_getTransactionCount", [a, "latest"]], ["eth_getTransactionCount", [a, "pending"]]]).then(function (q) {
        return { avail: BigInt(x.r[0]), queue: !!(q && q[0] && q[1]) && Number(q[1]) > Number(q[0]) };
      });
    });
  }

  // 切到 Anubis 链 → 现读这个钱包能取多少 → 马上请本人在钱包里确认，读到多少取多少 → 等上链
  function takeBack(me) {
    F.say(me, T("正在读取你的押金…"));
    return F.ready(me).then(function () { return look(me.a); }).then(function (r) {
      F.same(me);
      if (r.avail === 0n) throw { say: T("没有读到能取的押金。存过的话，换成当时存的那个钱包，或者过几分钟再点一次。") };   // 不下「没有押金」的结论：可能正锁在这一轮里，节点也可能都停在存钱以前
      if (r.queue) throw { say: T("这个钱包有一笔交易还没上链，后面的都要排在它后面。等它上链了再点一次。") };   // 多半就是上一次点的取款（刷新过页面、在别的页面点过也认得）
      me.amt = r.avail;
      // 平时用 6.9 万 gas，给到 15 万；20 gwei，一笔约 0.0014 DAI（链上最低收 12 gwei）
      return F.send(me, { to: POOL, data: SEL.withdraw + r.avail.toString(16).padStart(64, "0"), gas: "0x249f0", gasPrice: "0x4a817c800" }, T("请在钱包里点确认，把押金取回来。"));
    }).then(function (r) {
      last[me.a] = Math.max(last[me.a] || 0, Number(r.blockNumber) || 0);
      if (r.status !== "0x1") throw { say: T("这一笔在链上没有成功，没有动到押金。过一会儿再点一次。"), kind: "bad" };
      return T("取回了 {a} DAI，已经在你的钱包里。").replace("{a}", dai(me.amt)) + T("要是还有没取到的（比如正锁在这一轮里），过几分钟再点一次。");
    });
  }

  // ---------- 整点助手 ----------
  // 依据（12 月 29 日翻的链上 4 天）：每场都领光，一般 5 秒；第 3 秒到的 87% 领到，第 4 秒 66%，第 5 秒 30%，第 6 秒以后基本没有。
  // 出价 100 gwei 以上、第 3～5 秒到的 18 笔全部领到，所以固定出 300 gwei，成一次几分钱。涡轮池几乎每场第 0 秒就被机器人出高价领光，手点赶不上，不做。
  var FIX = "0x3f403751975e1eb06d95901f7ff246513444e71f", LGNS = "0x4d1d808a081fdac440703b3765fc61f8028c06b8";
  var ALL = "0xd1058e59", ONE = "0x379607f5", CNT = "0x1bae91a4", VIEW = "0x6f5244b1";   // claimAll() / claim(第几笔) / getUserDepositCount(address) / getClaimable(address, 第几笔)
  var TAG = "61696c67";   // 交易末尾的 "ailg"：合约不看它，只为了在链上数得出「这个助手帮人领到了几成」
  var XFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
  var PRICE = 300n * 10n ** 9n, HOUR = 3600000, hex = /^0x[0-9a-f]{64}$/i;
  // 一场总共 5 万枚，数量越大越容易装不下。链上 4 天量的，准时到的话，各种数量有几成装得下：
  var ODDS = [[0, 1], [20000, 0.98], [30000, 0.96], [35000, 0.92], [40000, 0.83], [45000, 0.58], [48000, 0.4], [50000, 0.16]], BIG = 40000n * 10n ** 9n;   // 4 万枚以内，总是越多越划算

  function pad(v) { return (typeof v === "string" ? v.replace(/^0x/, "") : v.toString(16)).padStart(64, "0"); }
  function lg(v) { return dai(v * 10n ** 9n); }   // LGNS 是 9 位小数，也只舍不入
  function up(v) { return dai((v + 10n ** 16n - 1n) / 10n ** 16n * 10n ** 16n); }   // 矿工费往上取，不往少了说
  // 一笔交易的事件里，有多少 LGNS 进了这个钱包
  function got(logs, a) {
    return (logs || []).reduce(function (n, l) {
      var t = l.topics || [];
      return String(l.address).toLowerCase() === LGNS && t[0] === XFER && t.length === 3 && t[2].slice(-40).toLowerCase() === a.slice(2) && /^0x[0-9a-f]{64}$/i.test(l.data || "") ? n + BigInt(l.data) : n;
    }, 0n);
  }
  function nextHour(ms) { return Math.ceil((ms + 10000) / HOUR) * HOUR; }   // 离整点不到 10 秒就约再下一场

  // 数量 × 装得下的机会；超过 5 万枚官方不让领，算 0
  function worth(v) {
    var x = Number(v) / 1e9;
    for (var i = 1; i < ODDS.length; i++) { var p = ODDS[i - 1], q = ODDS[i]; if (x <= q[0]) return x * (p[1] + (q[1] - p[1]) * (x - p[0]) / (q[0] - p[0])); }
    return 0;
  }

  // 按 t 那一刻在链上试跑：领什么、领多少、矿工费多少。先试「全部领取」；超过 4 万枚的，再把每一笔能领多少问清楚，在「全部」和单独一笔里挑最划算的
  function plan(a, t, lim) {   // lim：超过这么多的不选（自动领用）
    // 一次把 datas 里的都试一遍：答案要么是整份的，要么没有，不会缺几条
    function sim(datas, n) {
      return ["eth_simulateV1", [{ blockStateCalls: [{ blockOverrides: { time: "0x" + (t / 1000).toString(16) }, calls: datas.map(function (d) { return { from: a, to: FIX, data: d, gas: "0x5b8d80" }; }) }], validation: false }, n]];
    }
    function outs(x, k) { var c = x && x[0] && x[0].calls; return Array.isArray(c) && c.length === k && c.every(function (y) { return y && y.gasUsed && /^0x[01]$/.test(y.status); }) ? c : null; }   // 本站自己的节点不会这种试跑，答不了，自动略过
    function res(x, data) { var c = outs(x, 1)[0]; return { data: data, ok: c.status === "0x1", lg: got(c.logs, a), gas: BigInt(c.gasUsed), why: String((c.error && c.error.message) || "") }; }
    function full(x) { var c = outs(x, 1); return !!c && (c[0].status !== "0x1" || got(c[0].logs, a) > 0n); }
    function need(r) { if (!r) throw { say: T("没读到你能领多少，可能是网络卡了。没花钱，请再点一次。"), kind: "bad" }; return r; }
    function val(v) { return lim && v > lim ? 0 : worth(v); }
    var have, all;
    return F.read(function (n) {
      return [sim([ALL + TAG], n), ["eth_call", [{ to: FIX, data: CNT + pad(a) }, n]], ["eth_getBalance", [a, n]], ["eth_getTransactionCount", [a, "latest"]], ["eth_getTransactionCount", [a, "pending"]]];
    }, function (x) { return full(x[0]) && hex.test(x[1]) && !!x[2] && !!x[3] && !!x[4]; }).then(function (r) {
      need(r);
      if (Number(r.r[4]) > Number(r.r[3])) throw { say: T("这个钱包有一笔交易还没上链，后面的都要排在它后面。等它上链了再点一次。") };
      have = BigInt(r.r[2]); all = res(r.r[0], ALL + TAG);
      if (/nothing to claim/.test(all.why)) throw { say: T("这个钱包在固定价池里现在没有能领的 LGNS。涡轮池的债券不在这里领，原因看下面的说明。") };
      if (all.ok && all.lg <= BIG) return all;
      var k = Number(r.r[1]), D = [];
      for (var i = 0; i < k; i++) D.push(VIEW + pad(a) + pad(i));   // 领完的也还占着编号，每一笔都要问
      return F.read(function (n) { return [sim(D, n)]; }, function (x) { var c = outs(x[0], k); return !!c && c.every(function (y) { return y.status === "0x1" && hex.test(y.returnData); }); }, r.H).then(function (v) {
        var L = outs(need(v).r[0], k).map(function (y) { return BigInt(y.returnData); }), b = 0;
        L.forEach(function (x, i) { if (val(x) > val(L[b])) b = i; });
        if (all.ok && val(all.lg) && val(all.lg) >= val(L[b])) return all;
        if (lim && !val(L[b]) && L.some(function (x) { return worth(x) > 0; })) throw { say: T("你的每一笔都超过 4 万枚，一场里很难装下，自动领帮不上。先用下面的整点助手。") };
        if (!val(L[b])) throw { say: L.some(function (x) { return x > 0n; }) ? T("你的每一笔都超过了官方一场的总数 5 万枚，领不出来，请联系官方。") : T("链上试了一遍，这个钱包现在领不了。") };
        var one = ONE + pad(b) + TAG;
        return F.read(function (n) { return [sim([one], n)]; }, function (x) { return full(x[0]); }, r.H).then(function (v) { return res(need(v).r[0], one); });
      });
    }).then(function (p) {
      if (!p.ok) throw { say: T("链上试了一遍，这个钱包现在领不了。") };
      var gas = p.gas * 3n / 2n;
      if (!lim && have < gas * PRICE) throw { say: T("钱包里的 DAI 不够付矿工费，先留 {a} DAI 再来。").replace("{a}", up(gas * PRICE)) };
      return { have: have, gas: p.gas, lg: p.lg, fee: p.gas * PRICE, part: p !== all, tx: { to: FIX, data: p.data, gas: "0x" + gas.toString(16), gasPrice: "0x" + PRICE.toString(16) } };
    });
  }

  function hour(me) {
    var t;
    F.say(me, T("正在准备…"));
    return F.vip(me).then(function () {   // 创世域名才能用
      // 刚打开页面、还不知道他约没约自动领就点了：先等查到（最多 3 秒，查不到照样约）。两个都发，会把约好的那笔提前触发掉
      return Promise.race([Q && Q.a === me.a ? null : ask(me.a), wait(3000)]);
    }).then(function () {
      F.same(me);
      var m = Q && Q.a === me.a && Q.d.mine;
      if (m && (m.st === "held" || m.st === "sent")) throw { say: "" };   // 上面那张卡会写清楚，这个按钮也会变灰
      return F.ready(me);
    }).then(F.clock).then(function (ms) { F.same(me); t = nextHour(ms); return plan(me.a, t); }).then(function (p) { return F.book(me, t, p, plan); }).then(function (r) {
      if (r.status !== "0x1") throw { say: T("这一场没领到，债券没少，只扣了矿工费。可以接着约下一场。"), kind: "bad" };
      var n = got(r.logs, me.a);
      return n > 0n ? T("领到了 {a} LGNS，已经在你的钱包里。").replace("{a}", lg(n)) : T("链上成功了，领到多少以钱包里的为准。");
    });
  }

  // ---------- 自动领 ----------
  var NODE = "https://ailgns.dev/api/rpc", OFFICIAL = "https://rpc.anubispace.org", AUTO = "61696c672d6175746f";   // AUTO = "ailg-auto"，和 lib/bondauto.js 的 MARK 是同一个
  var PROBE = { to: "0x000000000000000000000000000000000000a119", data: "0x61696c67" }, HERE = "0x61696c676e732d6175746f";   // 问钱包这一句，答 "ailgns-auto" 就是连着我们的节点
  var Q = null, asking = false, nth = 0, newest = 0;   // 最近一次问后台的结果 { a 哪个钱包（没连是空的）, d 回答 }；nth / newest：先问的后到，不许盖掉新的

  function wait(ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); }
  function acct() { return String(A.otcKit.account() || "").toLowerCase(); }
  function okx() { return /OKApp|OKEx/i.test(navigator.userAgent || ""); }   // 只认手机上的欧易：真手机试过「先确认、晚点再发」的只有它
  function hm(ms) { return new Date(ms + 28800000).toISOString().slice(11, 16); }   // 北京时间
  function hexOf(b) { return Array.prototype.map.call(b, function (x) { return x.toString(16).padStart(2, "0"); }).join(""); }
  function ask(a, g) {   // g：顺便查主名字是不是创世域名
    var n = ++nth;
    return Promise.race([fetch("/api/bond-auto?a=" + a + (g ? "&g=1" : ""), { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }), wait(15000)]).then(function (d) {
      if (!d || !d.sum) return null;
      if (n > newest) { newest = n; Q = { a: a, d: d }; try { localStorage.setItem("ail_ba_on", d.on ? "1" : ""); } catch (e) {} }
      return d;
    }, function () { return null; });
  }
  function peek() {   // 打开这一栏、换钱包、约着的时候，悄悄问一下后台
    var a = acct();
    if (asking) return;
    asking = true; ask(a).then(function () { asking = false; paint(); if (acct() !== a) peek(); });
  }
  function copy(b) {
    function done() { b.textContent = T("已复制"); }
    function old() { var i = document.createElement("textarea"); i.value = NODE; i.readOnly = true; i.style.cssText = "position:fixed;top:0;opacity:0"; document.body.appendChild(i); i.select(); try { if (document.execCommand("copy")) done(); } catch (e) {} i.remove(); }
    try { navigator.clipboard.writeText(NODE).then(done, old); } catch (e) { old(); }
  }
  function seen() { try { return localStorage.getItem("ail_ba_on") === "1"; } catch (e) { return false; } }   // 上次来的时候闹钟在响：先把卡片画出来，免得晚一秒冒出来把别的按钮挤走
  function keyOf(a) { try { return JSON.parse(localStorage.getItem("ail_ba_" + a)) || {}; } catch (e) { return {}; } }

  function auto(me) {
    var now, p, gas, key = hexOf(crypto.getRandomValues(new Uint8Array(16)));
    F.say(me, T("正在检查…"));
    return ask(me.a, true).then(function (d) {
      F.same(me);
      if (!d || !d.gate || d.gate.err) throw { say: T("没查到，可能是网络卡了。没花钱，请再点一次。"), kind: "bad" };
      if (d.mine && (d.mine.st === "held" || d.mine.st === "sent")) throw { say: "" };   // 已经约着了：上面那张卡会写清楚
      if (!d.gate.no) throw { say: d.gate.name ? T("你的主名字「{n}」不是创世域名。把创世域名设成主名字，再点一次。").replace("{n}", d.gate.name) : T("这个钱包还没有设主名字。把创世域名设成主名字，再点一次。") };
      if (!okx()) throw { say: T("自动领现在只支持手机上的欧易钱包，请在欧易里打开本站再点。别的钱包先用下面的整点助手。") };
      if (!d.on || d.n >= d.max) throw { say: T("现在排队的满了，晚点再来。下面的整点助手照样能用。") };
      return F.ready(me);
    }).then(function () {
      return Promise.race([A.wallets.ask(A.wallet.get(), { method: "eth_call", params: [PROBE, "latest"] }), wait(8000)]).catch(function () { return "0x"; });
    }).then(function (x) {
      F.same(me);
      if (!x) throw { say: T("钱包没有回答，等几秒再点一次。"), kind: "bad" };
      if (String(x).toLowerCase() !== HERE) { var was = me.was; me.node = true; throw { say: was ? T("还没换过来。保存了吗？保存了就把这一页刷新一下，再点一次。") : "" }; }
      me.node = false;
      return F.clock();
    }).then(function (ms) { F.same(me); now = ms; return plan(me.a, nextHour(ms), BIG); }).then(function (x) {
      F.same(me); p = x; gas = p.gas * 13n / 10n;
      // 欧易会把矿工费上限放大到 1.5 倍、出价放大到 1.2 倍（12 月 29 日真手机量的），压着的时候钱包里要一直够这么多
      var need = gas * 3n / 2n * PRICE * 6n / 5n;
      if (p.have < need) throw { say: T("钱包里的 DAI 不够付矿工费，先留 {a} DAI 再来。").replace("{a}", up(need)) };
      return crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
    }).then(function (b) {
      F.same(me);
      var end = Math.floor(now / 1000) + 86400, data = p.tx.data.slice(0, -TAG.length) + AUTO + end.toString(16).padStart(8, "0") + hexOf(new Uint8Array(b)).slice(0, 16);
      return F.ask(me, { to: FIX, data: data, gas: "0x" + gas.toString(16), gasPrice: p.tx.gasPrice }, T("请在钱包里点确认：能领 {a} LGNS，矿工费约 {b} DAI。提示「可能失败」是因为还没到点，照样点确认。").replace("{a}", lg(p.lg)).replace("{b}", up(p.fee * 6n / 5n)));
    }).then(function (h) {
      h = h.toLowerCase();
      try { localStorage.setItem("ail_ba_" + me.a, JSON.stringify({ h: h, k: key })); } catch (e) {}
      F.say(me, T("正在核对有没有约上…"));
      var heard;   // 这一阵问到过后台没有
      return (function look(i) {   // 以后台真的收到为准，不看钱包怎么说
        return ask(me.a).then(function (d) {
          heard = heard || !!d;
          if (d && d.mine && d.mine.h === h) { me.h = h; return T("约好了。现在可以关掉页面、锁屏睡觉。"); }
          if (i < 8) return wait(1500).then(function () { return look(i + 1); });
          me.tx = h;
          if (!heard) throw { say: T("没连上后台，不知道约上没有。刷新这一页就能看到。"), kind: "bad" };
          throw { say: T("没约上：钱包把这一笔直接发出去了，没有经过我们的节点。点链上记录看一眼，再检查一下节点换好没有。"), kind: "bad" };
        });
      })(0);
    });
  }

  function cancel(me) {
    var m = Q && Q.a === me.a && Q.d.mine, k = keyOf(me.a);
    if (!m || k.h !== m.h) return Promise.reject({ say: T("要用当时约的那台手机才能取消。不管它也行，到期自动作废。") });
    F.say(me, T("正在取消…"));
    return fetch("/api/bond-auto", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ act: "cancel", h: k.h, k: k.k }) }).then(function (r) { return r.json(); }).then(function (j) {
      if (j.busy) throw { say: T("正好在开场，等半分钟再点。") };
      if (!j.ok && !("st" in j)) throw { say: T("没取消成，请再点一次。"), kind: "bad" };
      return ask(me.a).then(function () {
        if (!j.ok) throw { say: "" };   // 已经有结果了，上面那张卡会写
        return T("取消了，现在没花钱。要是钱包还把它当成处理中，你下次发交易时它会先发出去，可能扣几分钱矿工费。");
      });
    });
  }

  // 换节点的图文教程：菜单照欧易官方说明（okx.com/zh-hans/help/how-to-set-up-basic-wallet-settings，6.200 版）画的，只画要点的那几格
  function svg(d) { return '<svg viewBox="0 0 24 24" aria-hidden="true">' + d + '</svg>'; }
  var DOT9 = svg([5, 12, 19].map(function (y) { return [5, 12, 19].map(function (x) { return '<circle cx="' + x + '" cy="' + y + '" r="2.1" fill="currentColor" stroke="none"/>'; }).join(""); }).join(""));
  function guide(on) {   // on：已经点过「帮我自动领」，正停在换节点这一步
    function cell(n, d, hit) { return '<span class="bhn-ic' + (hit ? ' hit' : '') + '">' + svg(d) + '<em>' + T(n) + '</em></span>'; }
    function row(k, v, hit) { return '<span class="bhn-f' + (hit ? ' hit' : '') + '"><em>' + T(k) + '</em><code>' + v + '</code></span>'; }
    return '<ol class="bhn">' +
      '<li><p>' + T("点「复制网址」，这就是我们的节点") + '</p><div class="bh-url"><code>' + NODE + '</code><button type="button" class="pw-node-btn" id="ba-copy">' + T("复制网址") + '</button></div></li>' +
      '<li><p>' + T("回到欧易钱包首页，点左上角的九宫格") + '</p><div class="bhn-pic"><div class="bhn-top"><i class="hit">' + DOT9 + '</i><span class="bhn-sea"></span><i>' + svg('<circle cx="12" cy="12" r="8"/><path d="M4 12h16M12 4c5 5 5 11 0 16M12 4c-5 5-5 11 0 16"/>') + '</i><i>' + svg('<path d="M6 17V11a6 6 0 0 1 12 0v6l1.5 1.5h-15zM10.5 21h3"/>') + '</i></div></div></li>' +
      '<li><p>' + T("在「基础设置」里点「自定义网络」") + '</p><div class="bhn-pic"><b class="bhn-h">' + T("基础设置") + '</b><div class="bhn-g">' +
        cell("钱包管理", '<rect x="4" y="6" width="16" height="13" rx="2"/><path d="M4 11h5l1.5 2h3L15 11h5"/>') + cell("自定义网络", '<path d="M3 8h8M17 8h4M3 16h4M13 16h8"/><circle cx="14" cy="8" r="3"/><circle cx="10" cy="16" r="3"/>', 1) +
        cell("地址簿", '<rect x="5" y="4" width="14" height="16" rx="2"/><circle cx="12" cy="10" r="2.2"/><path d="M8.5 16c1-3 6-3 7 0"/>') + cell("偏好设置", '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><circle cx="12" cy="12" r="1.8"/>') + '</div></div></li>' +
      '<li><p>' + T("点「Anubis」那一行") + '</p><div class="bhn-pic"><b class="bhn-h mid">' + T("自定义网络") + '</b><span class="bhn-row hit"><u>A</u><span><b>Anubis</b><small>https://rpc…</small></span><i>›</i></span><span class="bhn-add">' + T("添加网络") + '</span></div>' +
        '<p class="pwb-subnote">' + T("列表里没有 Anubis，就点最下面的「添加网络」，再照下一张图把每一格填上。") + '</p></li>' +
      '<li><p>' + T("把「RPC URL」那一格删空，粘贴刚才复制的网址，点「确认」") + '</p><div class="bhn-pic">' + row("网络名称", "Anubis") + row("RPC URL", NODE, 1) + row("链 ID", "6714") + row("符号", "DAI") + '<span class="bhn-ok">' + T("确认") + '</span></div>' +
        '<p class="pwb-subnote">' + T("别的格子原来有的不用动。欧易版本不同，叫法可能差一两个字。") + '</p></li>' +
      '<li><p>' + (on ? T("回到这一页，点下面的「我换好了」") + '</p><p class="pwb-subnote">' + T("页面关掉了也没事，重新打开，再点「帮我自动领」就行。") : T("回到这一页，点「帮我自动领」")) + '</p></li></ol>';
  }
  // 原理，三句话讲清楚（站长 2026-12-30：「把原理也告诉客户」）
  function how() {
    return '<ol class="bhn-tl">' + [["睡前", "你在自己钱包里点一次确认，签好「领取」这一笔"], ["等着", "这一笔先存在我们的私人节点里，不发出去"], ["整点", "额度一刷新，节点马上替你发上链"]].map(function (x) { return '<li><b>' + T(x[0]) + '</b><span>' + T(x[1]) + '</span></li>'; }).join("") + '</ol>' +
      '<p class="pwb-subnote">' + T("平时一点确认，交易马上就发出去：没到整点会失败，还白扣矿工费；到了整点再点，等弹窗、等确认，又慢了几秒。先存在节点里，才能掐着点发。比的是谁先到，不用出高矿工费。") + '</p>';
  }

  // 自动领这张卡：闹钟在响才出现；约着的、有结果的写在最上面
  function autoCard(r, on) {
    var d = Q && Q.a === acct() ? Q.d : { on: seen() }, m = d.mine, me = r && r.job === "auto" ? r : null, st = m && (Date.now() - m.t2 < 86400000 || m.st === "held" || m.st === "sent") ? m.st : "", body, btn;
    if (!(d.on || st)) return "";
    var held = st === "held" || st === "sent";
    if (held) {
      var why = { full: T("人太多，没排上"), gas: T("钱包里的 DAI 不够付矿工费，请补一点"), none: T("现在没有能领的 LGNS"), gap: T("钱包里还有一笔更早的交易没上链") }[m.why] || T("节点没收");
      body = '<div class="bh-clock on"><span>' + (st === "sent" ? T("已经发出去了，正在等链上结果") : T("已约好，到 {t} 为止，每个整点都替你试，领到就停").replace("{t}", new Date(m.until + 28800000).toISOString().slice(5, 16).replace("T", " "))) + '</span>' + (st === "held" ? '<b>' + T("第 {n} 位").replace("{n}", d.pos || 1) + '</b>' : '') + '</div>' +
        (st === "held" && m.tries ? '<p class="pwb-sd">' + T("已经试了 {n} 场，上一场：{w}。接着等下一场，没发出去不花钱。").replace("{n}", m.tries).replace("{w}", why) + '</p>' : '') +
        '<p class="pwb-subnote">' + T("可以关掉页面、锁屏。这个钱包先别做别的交易：做了，预约会作废，或者提前发出去（可能扣几分钱矿工费），要重新约。") + '</p>';
      btn = st === "held" ? '<button type="button" class="pwb-cta sec" id="ba-off"' + (on ? ' disabled' : '') + '>' + T("取消自动领") + '</button>' : '';
    } else {
      var res = st === "done" ? T("✅ {t} 那一场领到 {a} LGNS，矿工费 {b} DAI。") : st === "fail" && m.why === "gap" ? T("你发了别的交易，排在它前面的预约只能先发出去，没领到。矿工费扣了 {b} DAI，债券没少。") : st === "fail" ? T("{t} 那一场没领到，被别人先领光了。矿工费扣了 {b} DAI，债券没少。") : st === "void" ? T("上次的预约作废了：约好以后这个钱包又发了别的交易。没花钱。") : st === "late" ? T("上次的预约到期了，24 小时里没排上。没花钱。") : "";
      if (res) res = '<div class="pw-say' + (st === "done" ? ' ok' : '') + '">' + res.replace("{t}", hm(m.hr || m.t2)).replace("{a}", lg(BigInt(m.got))).replace("{b}", up(BigInt(m.paid))) + '</div>';
      body = res + (me && me.node ? '<p class="pwb-sd"><b>' + T("第一次要换成我们的私人节点，只换这一次") + '</b></p>' +
          '<p class="pwb-sd">' + T("节点就是钱包发交易走的那条路。现在走的路，一确认就发出去；换成我们的，才能先存着、到整点再发。币和助记词都在你自己的钱包里，不受影响。") + '</p>' + guide(1) +
          '<p class="pwb-subnote">' + T("换了以后，平常转账、交易照样用。哪天不想用了，或者 Anubis 连不上了，把网址改回 {u} 就行，币不会少。").replace("{u}", OFFICIAL) + '</p>' :
        '<p class="pwb-sd">' + T("睡前点一次确认就行。到了整点我们替你发出去，LGNS 从官方合约直接到你钱包里。") + '</p>' + how() +
        '<p class="pwb-sd">' + T("要有创世域名，而且设成主名字；现在只支持手机上的欧易钱包。") + ' <a class="pw-txa" href="#/names/mine">' + T("去设主名字") + ' →</a></p>' +
        '<p class="pwb-sd">' + T("不收押金、不要私钥、不收费，只付链上矿工费，一次大约几分钱。") + '</p>');
      btn = '<button type="button" class="pwb-cta" id="ba-go"' + (on || F.locked() ? ' disabled' : '') + '>' + (F.locked() ? T("有创世域名才能用") : me && me.node ? T("我换好了") : st ? T("再约一次") : T("帮我自动领")) + '</button>';
    }
    return '<section class="u2d-card pw-card bh" id="ba-card"><div class="pw-sec-h"><b>' + T("销毁债券 · 自动领") + '</b><span class="bh-tag">' + T("试运行") + '</span></div>' + body + (btn ? '<div class="pwb-acts">' + btn + '</div>' : '') + (me && me.h && !held ? '' : F.note("auto")) +   // 有结果了，「约好了，可以睡觉」这句就收起来
      (held || me && me.node ? '' : '<details class="bh-why" id="ba-dg"><summary>' + T("看图：怎么换成我们的私人节点") + '</summary>' + guide() + '</details>') +
      '<details class="bh-why" id="ba-ds"><summary>' + T("安全吗？一定能领到吗？") + '</summary>' +
        '<p>' + T("你在钱包里确认的，是「替自己领债券」这一笔：收款人是你自己，改一个字就作废。我们只是先替你拿着，拿到的人谁也转不走你的币。") + '</p>' +
        '<p>' + T("节点看得到你的钱包地址和发出去的交易，这些链上本来就是公开的；看不到助记词和私钥，动不了你的币。") + '</p>' +
        '<p>' + T("官方每小时只放 5 万枚，先到先得，所以不保证哪一场能领到。到点我们先试一遍，能领到才发；没排上就接着等下一场，不花钱。发出去了还是可能被别人抢先，那一次会扣几分钱矿工费，债券不少。") + '</p></details></section>';
  }

  function paint() {
    var box = document.getElementById("pw-pane-bond"), sub = document.getElementById("pw-tab-bond-sub"), r = F.run, on = !!(r && r.on);
    if (sub) sub.textContent = T("每小时整点");
    if (!box || !A.isCurrent(F.page)) return;
    var q = Q && Q.a === acct() && Q.d.mine, taken = !!(q && (q.st === "held" || q.st === "sent"));   // 约着自动领的，整点助手先灰着：两个都点会把约好的那笔提前触发掉
    var h = on && r.job === "hour" ? r : null, p = h && h.plan, open = [].map.call(box.querySelectorAll("details[open]"), function (x) { return x.id; });
    var html = A.countdown("hour") + F.pass() + autoCard(r, on) + '<section class="u2d-card pw-card bh" id="bh-card"><div class="pw-sec-h"><b>' + T("销毁债券 · 整点助手") + '</b><span class="bh-tag">' + T("试运行") + '</span></div>' +
      (p ? '<div class="bh-clock on"><span>' + T("已约 {t} 这一场（北京时间）").replace("{t}", new Date(h.t + 28800000).toISOString().slice(11, 16)) + '</span><b id="pw-pane-bond-cd">--:--</b></div>' +
        '<p class="pwb-sd">' + T("这一场领 {a} LGNS，矿工费约 {b} DAI。没领到也会扣掉一部分矿工费，债券不会少。").replace("{a}", lg(p.lg)).replace("{b}", up(p.fee)) + '</p>' +
        (p.part ? '<p class="pwb-subnote">' + T("你的数量比较大，一场总共才 5 万枚，容易装不下，所以这一场先领其中一笔。") + '</p>' : '') +
        '<p class="pwb-subnote">' + T("这个页面别关、别切走，屏幕保持亮着，钱包别锁上。") + '</p>' +
        '<p class="pwb-subnote">' + T("钱包里显示发给官方债券合约 0x3f40…e71f、金额是 0，就是对的；提示「可能失败」是因为还没到点，照样点确认。") + '</p>' :
        '<p class="pwb-sd">' + T("官方固定价池每小时整点放 5 万枚 LGNS，先到先得，几秒钟就领光。") + '</p>' +
        '<p class="pwb-sd">' + T("提前几分钟来点预约。到点前一点点，你的钱包会自动弹出来，马上点「确认」，LGNS 就从官方合约直接到你钱包里。") + '</p>' +
        '<p class="pwb-sd">' + T("不收押金、不要私钥、不收费，只付链上矿工费。") + '</p>') +
      '<div class="pwb-acts">' + (p && !h.ask ? '<button type="button" class="pwb-cta sec" id="bh-off"' + (h.stop ? ' disabled' : '') + '>' + T("取消预约") + '</button>' :
        '<button type="button" class="pwb-cta" id="bh-go"' + (on || taken || F.locked() ? ' disabled' : '') + '>' + (F.locked() ? T("有创世域名才能用") : taken ? T("已约自动领，这个不用点") : T("预约下一个整点")) + '</button>') + '</div>' +
      F.note("hour") +
      '<details class="bh-why" id="bh-d"><summary>' + T("为什么要卡着整点？") + '</summary>' +
        '<p>' + T("我们翻了链上 4 天：第 3 秒到的，10 笔里 8～9 笔领到；第 4 秒 6～7 笔；第 5 秒 3 笔；第 6 秒以后基本没有。所以到点前 1.5 秒就把钱包弹出来，你一看到就点确认。") + '</p>' +
        '<p>' + T("涡轮池不一样：94 场里有 92 场，第 0 秒就被机器人出高价领光，手点赶不上。这个助手不做涡轮池，你也先别花这个矿工费。") + '</p></details></section>' +
      (h ? '' : '<section class="u2d-card pw-card" id="pwbc-paused"><div class="pw-sec-h"><b>' + T("以前存的押金") + '</b></div>' +
      '<p class="pwb-sd">' + T("现在不收押金，也不收授权码。存过的押金随时可以全额取回。") + '</p>' +
      '<p class="pwb-sd">' + T("存过押金的，连上当时那个钱包就能取回。") + '</p>' +
      (on && r.amt > 0n ? '<div class="pwb-bal-pill"><span>' + T("正在取回") + ' · ' + A.short(r.a) + '</span><b>' + dai(r.amt) + ' DAI</b></div>' : '') +
      '<div class="pwb-acts"><button type="button" class="pwb-cta" id="pwbc-wd-btn"' + (on ? ' disabled' : '') + '>' + T("全额取回押金") + '</button></div>' +
      F.note("back") +
      '<p class="pwb-subnote">' + T("排过队的不用另外操作：押金取走，排队的票就用不了了。") + '</p></section>');
    if (box._h !== html || !box.firstChild) { box._h = html; box.innerHTML = html; A.countdown.run(); open.forEach(function (id) { var e = document.getElementById(id); if (e) e.open = true; }); }   // 内容没变就不重画，免得正要点的按钮被换掉；正在看说明的不给他合上
  }

  A.bondClaimUI = {
    init: function (id) {
      var box = document.getElementById("pw-pane-bond");
      if (box && !box._bc) { box._bc = true; box.addEventListener("click", function (e) {
        if (e.target.closest("#pwbc-wd-btn")) F.start("back", takeBack);
        if (e.target.closest("#bh-go")) F.start("hour", hour);
        if (e.target.closest("#ba-go")) { var was = !!(F.run && F.run.node); F.start("auto", function (me) { me.was = me.node = was; return auto(me); }); }
        if (e.target.closest("#ba-off")) F.start("auto", cancel);
        if (e.target.closest("#ba-copy")) copy(e.target.closest("#ba-copy"));
        if (e.target.closest("#bh-off") && F.run) { F.run.stop = true; paint(); }
      }); }
      F.init(id); peek();
    },
    setAccount: function (a) { F.setAccount(a); setTimeout(peek, 0); },
    tick: function () {},
    refreshSilent: function () { var m = Q && Q.d.mine, b = document.getElementById("pw-pane-bond"); if (!b || b.hidden || (F.run && F.run.on)) return; if (!Q || Q.a !== acct() || (m && (m.st === "held" || m.st === "sent"))) peek(); },   // 约着的，15 秒看一次结果
    onActivate: function () { F.onActivate(); peek(); },
    renderAdminCard: function (container, adminKey) {
      if (!container || !adminKey) return;
      fetch("/api/bond-claim?admin=panel", { cache: "no-store", headers: { "x-key": adminKey } })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) {
          if (!d || !d.ok || !container) return;
          var p = d.pool || {}, qf = (d.queues && d.queues.fixed) || [], qb = (d.queues && d.queues.bond) || [];
          var hb = d.hb || null;
          var hbAge = hb && hb.ts ? Math.max(0, Math.round((Date.now() - Number(hb.ts)) / 1000)) : -1;
          var hbTxt = !hb ? "⏳ 待守护进程首次心跳" : (hbAge <= 300 ? ("🟢 24h 债券引擎在线（" + hbAge + "秒前 · " + (hb.dryRun ? "演练" : "实盘") + "）") : ("🔴 心跳超时 " + hbAge + " 秒"));
          container.innerHTML =
            '<section class="u2d-card pw-card" style="margin-top:14px">' +
              '<div class="pwb-adm-hd"><div><b>🎫 24h 销毁债券自动抢领池 · 监控总览</b><p class="muted">' + A.esc(hbTxt) + '</p></div>' +
              '<a class="pw-node-btn ghost" href="#/power?tab=bond">打开客户页 →</a></div>' +
              '<div class="pwb-adm-kpis" style="margin-top:10px">' +
                '<div class="u2d-card pw-card pwb-akpi"><span class="pwb-ak-l">⛽ 债券独立热中继余额</span><b class="pwb-ak-v">' + (p.relayerDai !== undefined ? fmtN(p.relayerDai, 2) + " DAI" : "—") + '</b><p class="pwb-ak-s mono">' + A.esc(p.relayer || "") + '</p></div>' +
                '<div class="u2d-card pw-card pwb-akpi"><span class="pwb-ak-l">💰 1.5% 平台可提收益</span><b class="pwb-ak-v ok-txt">' + (p.protocolFeeCreditDai !== undefined ? fmtN(p.protocolFeeCreditDai, 4) + " DAI" : "—") + '</b><p class="pwb-ak-s">客户托管押金：' + (p.totalUserBalancesDai !== undefined ? fmtN(p.totalUserBalancesDai, 2) + " DAI" : "—") + ' · ' + (p.invariantOk ? "✅ 守恒" : "—") + '</p></div>' +
              '</div>' +
              '<div class="pwb-adm-hstats" style="margin-top:10px">' +
                '<span>🌊 固定价排队：<b>' + qf.length + '/40 户</b></span>' +
                '<span>⚡ 涡轮债排队：<b>' + qb.length + '/40 户</b></span>' +
                '<span>主池：<a class="mono" href="#/scan/address/' + A.esc(d.poolAddr || "") + '">' + A.short(d.poolAddr || "") + '</a></span>' +
                '<span>7702 委托：<a class="mono" href="#/scan/address/' + A.esc(d.delegateAddr || "") + '">' + A.short(d.delegateAddr || "") + '</a></span>' +
              '</div>' +
            '</section>';
        }).catch(function () {});
    }
  };
})();
