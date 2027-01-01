// 🤖 「提前确认一次，到点由我们的节点替你发」的公用部分（2026-12-30 从债券自动领里搬出来，LGNS 销毁的「自动抢」也用它）。
// 一步步：查资格 → 看钱包连的是不是我们的节点，不是就教他换 → 按到点那一刻试跑 → 请他确认一次 → 以后台真的收到为准。后台和资金规矩在 lib/bondauto.js。
(function () {
  "use strict";

  var A = window.AIL;
  var NODE = "https://ailgns.dev/api/rpc", OFFICIAL = "https://rpc.anubispace.org", AUTO = "61696c672d6175746f";   // AUTO = "ailg-auto"，和 lib/bondauto.js 的 MARK 是同一个
  var PROBE = { to: "0x000000000000000000000000000000000000a119", data: "0x61696c67" }, HERE = "0x61696c676e732d6175746f";   // 问钱包这一句，答 "ailgns-auto" 就是连着我们的节点

  function wait(ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); }
  function acct() { return String(A.otcKit.account() || "").toLowerCase(); }
  function okx() { return /OKApp|OKEx/i.test(navigator.userAgent || ""); }   // 只认手机上的欧易：真手机试过「先确认、晚点再发」的只有它
  function hexOf(b) { return Array.prototype.map.call(b, function (x) { return x.toString(16).padStart(2, "0"); }).join(""); }
  function live(m) { return !!m && (m.st === "held" || m.st === "sent"); }   // 正约着，或者发出去了还没结果
  function svg(d) { return '<svg viewBox="0 0 24 24" aria-hidden="true">' + d + '</svg>'; }
  var DOT9 = svg([5, 12, 19].map(function (y) { return [5, 12, 19].map(function (x) { return '<circle cx="' + x + '" cy="' + y + '" r="2.1" fill="currentColor" stroke="none"/>'; }).join(""); }).join(""));

  // F = 这一栏的 A.flow；paint = 重画这一栏；id = 卡片、按钮和本机存东西的前缀；kind = 问后台哪一样；get() = 这一样东西自己的那部分（每次现取：切换语言以后，字才跟着变）：
  //   title / go / off / lead / cost 这些是写给客户的字；held(m, st, d) 约着的时候写什么，result(m, st) 有结果了写什么；
  //   make(me, ms) 按到点那一刻试跑，返回请钱包签的那一笔 { to, call, gas, price, until, say }
  //   下面几样可以没有：need / want 钱包签出来的 Gas 上限、出价（gwei）最少要多少，写进交易末尾，低了后台不收；fix(me, p, no) 低了没收的，记住这个钱包怎么改数、告诉客户再来一次怎么点；got(p, m) 收下了，也记一下；up(m, d) 约着的时候那张卡上多一个按钮 [按钮, 说明]，点了再约一笔新的换掉它；today(me) 约以前先看今天能不能直接办，能就写 me.now = true 再抛原因，按钮变成 nowGo，点了走 now(me)；jam 取消以后钱包还卡着的，教他怎么解开 [标题, 为什么, [一步步], 小字]；stop 闹钟停着的时候说什么（写了它，这张卡就一直在）；need 要满足什么条件
  A.auto = function (F, paint, id, kind, get) {
    var T = F.T, U = {}, ls = "ail_" + id + "_", Q = null, asking = false, nth = 0, newest = 0;   // Q：最近一次问后台的结果 { a 哪个钱包（没连是空的）, d 回答 }；nth / newest：先问的后到，不许盖掉新的

    function ask(a, g) {   // g：顺便查主名字是不是创世域名
      var n = ++nth;
      return Promise.race([fetch("/api/bond-auto?a=" + a + (g ? "&g=1" : "") + kind, { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }), wait(15000)]).then(function (d) {
        if (!d || !d.sum) return null;
        if (n > newest) { newest = n; Q = { a: a, d: d }; try { localStorage.setItem(ls + "on", d.on ? "1" : ""); } catch (e) {} }
        return d;
      }, function () { return null; });
    }
    // 取消了、没发成的那一笔，我们这边擦掉了，钱包却还当它没完成：它占着一个序号，后面发的每一笔都排在它后头、上不了链（2026-12-31 查到：取消过的 10 个钱包，6 个还卡着）
    // 链上的序号走过它，才算完：在钱包里取消掉，或者那个序号被别的交易用掉
    var J = null;   // { a 哪个钱包, h 哪一笔, on 还卡着, told 点按钮的时候提醒过了 }
    function old(a) { var m = Q && Q.a === a && Q.d.mine; return get().jam && m && m.n >= 0 && (m.st === "drop" || m.st === "late") ? m : null; }
    function snag(a) {
      var m = old(a);
      if (!m) return Promise.resolve(J = null);
      return F.read(function (n) { return [["eth_getTransactionCount", [a, n]]]; }, function (r) { return /^0x/.test(r[0]); }).then(function (x) {
        if (x && acct() === a) J = { a: a, h: m.h, on: Number(x.r[0]) <= m.n, told: !!(J && J.h === m.h && J.told) };
      });
    }
    function stuck() { var m = old(acct()); return !!(m && J && J.a === acct() && J.h === m.h && J.on); }
    function peek() {   // 打开这一栏、换钱包、约着的时候，悄悄问一下后台
      var a = acct();
      if (asking) return;
      asking = true; ask(a).then(function () { asking = false; paint(); if (acct() !== a) return peek(); if (old(a)) snag(a).then(paint); });
    }
    function copy(b) {
      function done() { b.textContent = T("已复制"); }
      function old() { var i = document.createElement("textarea"); i.value = NODE; i.readOnly = true; i.style.cssText = "position:fixed;top:0;opacity:0"; document.body.appendChild(i); i.select(); try { if (document.execCommand("copy")) done(); } catch (e) {} i.remove(); }
      try { navigator.clipboard.writeText(NODE).then(done, old); } catch (e) { old(); }
    }
    function seen() { try { return localStorage.getItem(ls + "on") === "1"; } catch (e) { return false; } }   // 上次来的时候闹钟在响：先把卡片画出来，免得晚一秒冒出来把别的按钮挤走
    function keyOf(a, h) { try { var k = JSON.parse(localStorage.getItem(ls + a)) || {}; return h && k.h !== h && k.o && k.o.h === h ? k.o : k; } catch (e) { return {}; } }   // h：要哪一笔的。加价重约没约成的，老的那一笔还在，凭证存在 o 里
    // 节点为什么没收。钱包报的错、后台记的那一笔，都是同一句英文（lib/bondauto.js 的 take）
    function denied(m, o) {
      m = String(m || "");
      return /not on chain yet|nonce too low/.test(m) ? T("没约上：这个钱包里有一笔更早的交易没上链（刚取消的那一笔也算）。回到欧易钱包首页，点「交易历史」，找到它，点「取消交易」，等它完成再回来约。没花钱。") :
        /(fee|limit) is too low|not enough DAI/.test(m) ? T("没约上，没花钱：钱包自己改了矿工费。再点一次，照页面上写的填。") : /queue is full/.test(m) ? o.full : /has expired/.test(m) ? T("没约上：在钱包里确认得太晚，这一场赶不上了。没花钱，再点一次就是约下一场。") :
        /within 24 hours/.test(m) ? T("没约上：这个创世域名 24 小时内刚在别的钱包上领过。没花钱。") : /Genesis/.test(m) ? T("没约上：这个钱包的主名字不是创世域名了。没花钱。") : /nothing was sent/.test(m) ? T("没约上，没花钱。请再点一次。") : "";
    }

    // 钱包现在连的是不是我们的节点。开头问一次，弹钱包以前再问一次：中间改回去了的，一确认就会直接发出去，白扣矿工费
    function here(me) {
      return Promise.race([A.wallets.ask(A.wallet.get(), { method: "eth_call", params: [PROBE, "latest"] }), wait(8000)]).catch(function () { return "0x"; }).then(function (x) {
        F.same(me);
        if (!x) throw { say: T("钱包没有回答，等几秒再点一次。"), kind: "bad" };
        if (String(x).toLowerCase() !== HERE) { var was = me.was; me.node = true; throw { say: me.up ? T("钱包现在连的不是我们的节点，这样到点发不出去。照下面「看图」那几步换好，再点一次。") : was ? T("还没换过来。网址保存过了的，是欧易还记着老的连接：点左上角「×」关掉这一页，把欧易从手机后台划掉，重新打开，再进本站点一次。还不行，看看「自定义网络」里是不是有两个 Anubis，只留下改好网址的那一个。") : "" }; }
        me.node = false;
      });
    }

    // 就是刚才这一笔被拒的：为什么
    function why(me, p, d, t0, o) { var n = d && d.no; return n && n[1] < performance.now() - t0 ? o.fix && o.fix(me, p, n) || denied(n[0], o) : ""; }
    function go(me) {
      var o = get(), p, t0, key = hexOf(crypto.getRandomValues(new Uint8Array(16)));
      if (A.flow.waiting(me.a)) throw { say: T("这个钱包正约着手点的助手，到点会弹钱包。一个钱包同时只能约一样：先把那个取消，再来约这个。") };
      F.say(me, T("正在检查…"));
      return ask(me.a, true).then(function (d) {
        F.same(me); me.d = d;
        if (!d || !d.gate || d.gate.err) throw { say: T("没查到，可能是网络卡了。没花钱，请再点一次。"), kind: "bad" };
        if (me.up && !(d.mine && d.mine.st === "held" && o.up && o.up(d.mine, d))) me.up = false;   // 老的那一单已经有结果了：就当新约一笔。在别的页面上已经换成新价了的：不再换，免得把刚约好的放掉
        if (live(d.mine) && !me.up) throw { say: "" };   // 已经约着了：上面那张卡会写清楚
        if (d.other) throw { say: o.other };
        if (!d.gate.no) throw { say: d.gate.name ? T("你的主名字「{n}」不是创世域名。把创世域名设成主名字，再点一次。").replace("{n}", d.gate.name) : T("这个钱包还没有设主名字。把创世域名设成主名字，再点一次。") };
        if (d.gate.wait) throw { say: T("创世域名「{n}」刚在别的钱包上领过。一个创世域名 24 小时只给一个钱包自动领，这个钱包要等到 {t}（北京时间）。").replace("{n}", d.gate.name).replace("{t}", new Date(d.gate.wait + 28800000).toISOString().slice(5, 16).replace("T", " ")) };
        return snag(me.a).then(function () {
          F.same(me);
          if (stuck() && !J.told) { J.told = true; throw { say: T("先照上面的三步，在欧易里把那一笔也取消掉，再点。交易历史里找不到没完成的，就再点一次。") }; }
          return o.today && o.today(me);
        }).then(function () {
          if (!okx()) throw { say: o.okx };
          if (!d.on || d.n >= d.max && !me.up) throw { say: !d.on && o.stop || o.full };   // 加价重约的，位子本来就是他的
          return F.ready(me);
        });
      }).then(function () { return here(me); }).then(F.clock).then(function (ms) { F.same(me); return o.make(me, ms); }).then(function (x) {
        F.same(me); p = x;
        // 取消要用的口令先存好，存不下的不让约：约了却取消不了，更糟
        me.o = me.up ? keyOf(me.a, me.d.mine.h) : null; if (me.o) me.o = { h: me.d.mine.h, k: me.o.k };
        try { localStorage.setItem(ls + me.a, JSON.stringify({ h: "0x" + "0".repeat(64), k: key, o: me.o })); } catch (e) {}
        if (keyOf(me.a).k !== key) throw { say: T("没约：这台手机存不下取消用的凭证，约了就取消不了。先清一下欧易里的浏览器缓存，再点一次。没花钱。"), kind: "bad" };
        return here(me);
      }).then(function () {
        return crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
      }).then(function (b) {
        F.same(me);
        t0 = performance.now();
        return F.ask(me, { to: p.to, data: p.call + AUTO + p.until.toString(16).padStart(8, "0") + hexOf(new Uint8Array(b)).slice(0, 16) + (p.need ? p.need.toString(16).padStart(6, "0") + p.want.toString(16).padStart(6, "0") + (me.up ? "01" : "00") : ""), gas: "0x" + p.gas.toString(16), gasPrice: "0x" + p.price.toString(16) }, p.say).catch(function (e) {
          var w = denied(e && e.message, o);
          // 钱包不一定把节点的原话带回来：不是客户自己点的取消，就问一下后台刚才是不是拒过这一笔
          return (o.fix && (w || !(e && (e.say || e.code === 4001))) ? ask(me.a) : Promise.resolve()).then(function (d) { w = why(me, p, d, t0, o) || w; if (!w) throw e; throw { say: w, kind: "bad" }; });
        });
      }).then(function (h) {
        h = h.toLowerCase();
        try { localStorage.setItem(ls + me.a, JSON.stringify({ h: h, k: key, o: me.o })); } catch (e) {}
        F.say(me, T("正在核对有没有约上…"));
        var heard;   // 这一阵问到过后台没有
        return (function look(i) {   // 以后台真的收到为准，不看钱包怎么说
          if (acct() !== me.a) throw { say: "" };   // 换了钱包：不占着按钮，换回来卡片上自然看得到
          return ask(me.a).then(function (d) {
            heard = heard || !!d;
            if (d && d.mine && d.mine.h === h) { me.h = h; if (o.got) o.got(p, d.mine); return o.ok; }
            var w = why(me, p, d, t0, o);
            if (w) throw { say: w, kind: "bad" };
            if (i < 8) return wait(1500).then(function () { return look(i + 1); });
            me.tx = h;
            if (!heard) throw { say: T("没连上后台，不知道约上没有。刷新这一页就能看到。"), kind: "bad" };
            throw { say: T("没约上：钱包把这一笔直接发出去了，没有经过我们的节点。点链上记录看一眼，再检查一下节点换好没有。"), kind: "bad" };
          });
        })(0);
      });
    }

    function cancel(me) {
      var o = get(), m = Q && Q.a === me.a && Q.d.mine, k = keyOf(me.a, m && m.h);
      if (!m || !k.k) return Promise.reject({ say: o.lost });
      F.say(me, T("正在取消…"));
      return fetch("/api/bond-auto", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ act: "cancel", h: m.h, k: k.k }) }).then(function (r) { return r.json(); }).then(function (j) {
        if (j.busy) throw { say: o.busy };
        if (j.key) throw { say: o.lost };   // 口令对不上：不是这台手机约的
        if (!j.ok && !("st" in j)) throw { say: T("没取消成，请再点一次。"), kind: "bad" };
        return ask(me.a).then(function () { return Promise.race([snag(me.a), wait(4000)]); }).then(function () {
          if (!j.ok) throw { say: "" };   // 已经有结果了，上面那张卡会写
          return o.gone;
        });
      });
    }

    // 换节点的图文教程：菜单照欧易官方说明（okx.com/zh-hans/help/how-to-set-up-basic-wallet-settings，6.200 版）画的，只画要点的那几格
    function guide(on) {   // on：已经点过按钮，正停在换节点这一步
      var o = get();
      function cell(n, d, hit) { return '<span class="bhn-ic' + (hit ? ' hit' : '') + '">' + svg(d) + '<em>' + T(n) + '</em></span>'; }
      function row(k, v, hit) { return '<span class="bhn-f' + (hit ? ' hit' : '') + '"><em>' + T(k) + '</em><code>' + v + '</code></span>'; }
      return '<ol class="bhn">' +
        '<li><p>' + T("点「复制网址」，这就是我们的节点") + '</p><div class="bh-url"><code>' + NODE + '</code><button type="button" class="pw-node-btn" id="' + id + '-copy">' + T("复制网址") + '</button></div></li>' +
        '<li><p>' + T("回到欧易钱包首页，点左上角的九宫格") + '</p><div class="bhn-pic"><div class="bhn-top"><i class="hit">' + DOT9 + '</i><span class="bhn-sea"></span><i>' + svg('<circle cx="12" cy="12" r="8"/><path d="M4 12h16M12 4c5 5 5 11 0 16M12 4c-5 5-5 11 0 16"/>') + '</i><i>' + svg('<path d="M6 17V11a6 6 0 0 1 12 0v6l1.5 1.5h-15zM10.5 21h3"/>') + '</i></div></div></li>' +
        '<li><p>' + T("在「基础设置」里点「自定义网络」") + '</p><div class="bhn-pic"><b class="bhn-h">' + T("基础设置") + '</b><div class="bhn-g">' +
          cell("钱包管理", '<rect x="4" y="6" width="16" height="13" rx="2"/><path d="M4 11h5l1.5 2h3L15 11h5"/>') + cell("自定义网络", '<path d="M3 8h8M17 8h4M3 16h4M13 16h8"/><circle cx="14" cy="8" r="3"/><circle cx="10" cy="16" r="3"/>', 1) +
          cell("地址簿", '<rect x="5" y="4" width="14" height="16" rx="2"/><circle cx="12" cy="10" r="2.2"/><path d="M8.5 16c1-3 6-3 7 0"/>') + cell("偏好设置", '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><circle cx="12" cy="12" r="1.8"/>') + '</div></div></li>' +
        '<li><p>' + T("点「Anubis」那一行") + '</p><div class="bhn-pic"><b class="bhn-h mid">' + T("自定义网络") + '</b><span class="bhn-row hit"><u>A</u><span><b>Anubis</b><small>https://rpc…</small></span><i>›</i></span><span class="bhn-add">' + T("添加网络") + '</span></div>' +
          '<p class="pwb-subnote">' + T("列表里没有 Anubis，就点最下面的「添加网络」，再照下一张图把每一格填上。") + '</p></li>' +
        '<li><p>' + T("把「RPC URL」那一格删空，粘贴刚才复制的网址，点「确认」") + '</p><div class="bhn-pic">' + row("网络名称", "Anubis") + row("RPC URL", NODE, 1) + row("链 ID", "6714") + row("符号", "DAI") + '<span class="bhn-ok">' + T("确认") + '</span></div>' +
          '<p class="pwb-subnote">' + T("别的格子原来有的不用动。欧易版本不同，叫法可能差一两个字。") + '</p></li>' +
        '<li><p>' + (on ? T("回到这一页，点下面的「我换好了」") + '</p><p class="pwb-subnote">' + o.again : o.back) + '</p></li></ol>';
    }
    // 原理，三句话讲清楚（站长 2026-12-30：「把原理也告诉客户」）
    function how() {
      var o = get();
      return '<ol class="bhn-tl">' + o.how.map(function (x) { return '<li><b>' + T(x[0]) + '</b><span>' + T(x[1]) + '</span></li>'; }).join("") + '</ol><p class="pwb-subnote">' + o.why + '</p>';
    }

    // 这张卡：闹钟在响才出现；约着的、有结果的写在最上面
    U.card = function (r, on) {
      var o = get(), d = Q && Q.a === acct() ? Q.d : { on: !!o.stop || seen() }, m = d.mine, me = r && r.job === "auto" ? r : null, st = m && (m.st !== "drop" || m.why === "moved") && (Date.now() - m.t2 < 86400000 || live(m)) ? m.st : "", body, btn;
      if (!(d.on || st || o.stop)) return "";
      var held = live(m), node = me && me.node, now = me && me.now;
      if (held) {
        body = o.held(m, st, d);
        var up = st === "held" && o.up && d.on ? o.up(m, d) : null;   // 出价低了的：一个按钮换成新的
        if (up) body += '<div class="pw-say">' + up[1] + '</div>';
        btn = st === "held" ? (up ? '<button type="button" class="pwb-cta" id="' + id + '-up"' + (on ? ' disabled' : '') + '>' + up[0] + '</button>' : '') + '<button type="button" class="pwb-cta sec" id="' + id + '-off"' + (on ? ' disabled' : '') + '>' + o.off + '</button>' : '';
      } else {
        var res = o.result(m, st);
        if (res) res = '<div class="pw-say' + (st === "done" ? ' ok' : '') + '">' + res + '</div>';
        if (stuck()) res += '<div class="pw-say"><b>' + o.jam[0] + '</b><p class="pwb-sd">' + o.jam[1] + '</p><ol class="bhn">' + o.jam[2].map(function (x) { return '<li><p>' + x + '</p></li>'; }).join("") + '</ol><p class="pwb-subnote">' + o.jam[3] + '</p></div>';
        body = res + (node ? '<p class="pwb-sd"><b>' + T("第一次要换成我们的私人节点，只换这一次") + '</b></p>' +
            '<p class="pwb-sd">' + o.path + '</p>' + guide(1) +
            '<p class="pwb-subnote">' + T("换了以后，平常转账、交易照样用。哪天不想用了，或者 Anubis 连不上了，把网址改回 {u} 就行，币不会少。").replace("{u}", OFFICIAL) + '</p>' :
          (d.on ? '' : '<div class="pw-say">' + (o.stop || '') + '</div>') + o.lead + how() +
          '<p class="pwb-sd">' + T("要有创世域名，而且设成主名字；一个创世域名同时只能约一个钱包。现在只支持手机上的欧易钱包。") + ' <a class="pw-txa" href="#/names/mine">' + T("去设主名字") + ' →</a></p>' +
          '<p class="pwb-sd">' + o.cost + '</p>');
        btn = !d.on && !o.stop ? '' : '<button type="button" class="pwb-cta" id="' + id + (now ? '-now"' : '-go"') + (on || F.locked() ? ' disabled' : '') + '>' + (F.locked() ? T("有创世域名才能用") : now ? o.nowGo : node ? T("我换好了") : st ? T("再约一次") : o.go) + '</button>';
      }
      return '<section class="u2d-card pw-card bh" id="' + id + '-card"><div class="pw-sec-h"><b>' + o.title + '</b><span class="bh-tag">' + T("试运行") + '</span></div>' + body + (btn ? '<div class="pwb-acts">' + btn + '</div>' : '') + (me && me.h && !held ? '' : F.note("auto")) +   // 有结果了，「约好了」这句就收起来
        (o.need ? '<details class="bh-why" id="' + id + '-dn"><summary>' + T("要满足什么条件？") + '</summary>' + o.need.map(function (x) { return '<p>' + x + '</p>'; }).join("") + '</details>' : '') +
        ((held ? !node : node) ? '' : '<details class="bh-why" id="' + id + '-dg"><summary>' + T("看图：怎么换成我们的私人节点") + '</summary>' + guide() + '</details>') +
        '<details class="bh-why" id="' + id + '-ds"><summary>' + o.ask + '</summary>' + o.safe.map(function (x) { return '<p>' + x + '</p>'; }).join("") + '</details></section>';
    };

    U.peek = peek;
    U.bid = function () { return Q && Q.d.bid || 0; };   // 后台说现在该出多少（gwei）
    U.mine = function () { return Q && Q.a === acct() ? Q.d.mine : null; };
    U.taken = function () { return !!(Q && Q.a === acct() && live(Q.d.mine)); };   // 正约着：旁边那个手点的助手先灰着，两个都点会把约好的那笔挤掉
    U.busy = function () { return !Q || Q.a !== acct() || U.taken() || !!Q.d.other || !!old(Q.a) && !(J && J.h === Q.d.mine.h && !J.on); };   // 还没问过、换过钱包、正约着的（不管哪一样）、取消完钱包还卡着的：隔一阵再问一次后台
    // 手点的助手开始以前、弹钱包以前：当场问一次后台他约没约自动的，约着的到此为止。等满 ms 还没问到的照样往下走，不耽误他抢
    U.free = function (me, ms) {
      return Promise.race([ask(me.a), wait(ms || 8000)]).then(function () {
        F.same(me);
        var d = Q && Q.a === me.a ? Q.d : {};
        if (live(d.mine)) throw { say: "" };   // 上面那张卡会写清楚，按钮也会变灰
        if (d.other) throw { say: get().other };
      });
    };
    U.click = function (e) {
      function hit(x) { return e.target.closest("#" + id + "-" + x); }
      if (hit("go")) { var was = !!(F.run && F.run.node); F.start("auto", function (me) { me.was = me.node = was; return go(me); }); }
      if (hit("now")) F.start("auto", get().now);
      if (hit("up")) { var wa = !!(F.run && F.run.node); F.start("auto", function (me) { me.was = me.node = wa; me.up = true; return go(me); }); }
      if (hit("off")) F.start("auto", cancel);
      if (hit("copy")) copy(hit("copy"));
    };
    return U;
  };
  // 没有自动版的助手（AiLGNS 的 0 点助手）开始以前也问一次：约着自动的，再发别的交易会把约好的那笔顶掉
  A.auto.free = function (F, me) {
    return Promise.race([fetch("/api/bond-auto?a=" + me.a, { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }), wait(8000)]).catch(function () {}).then(function (d) {
      F.same(me);
      if (d && (live(d.mine) || d.other)) throw { say: F.T("这个钱包正约着「自动领」或「自动抢」，还没发。这时候再发别的交易，约好的那笔会作废，或者提前发出去。先去那一栏取消，或者等它发完再来。") };
    });
  };
})();
