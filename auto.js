// 🤖 「提前确认一次，到点由我们的节点替你发」的公用部分（2026-12-30 从债券自动领里搬出来，LGNS 销毁的「自动抢」也用它）。
// 一步步：查资格 → 看钱包连的是不是我们的节点，不是就教他换 → 按到点那一刻试跑 → 请他确认一次 → 以后台真的收到为准。后台和资金规矩在 lib/bondauto.js。
(function () {
  "use strict";

  var A = window.AIL;
  var NODE = "https://ailgns.dev/api/rpc", OFFICIAL = "https://rpc.anubispace.org", AUTO = "61696c672d6175746f", SPARE = "61696c676e732d7370617265";   // AUTO = "ailg-auto"、SPARE = "ailgns-spare"，和 lib/bondauto.js 的 MARK、SPARE 是同一个
  var PROBE = { to: "0x000000000000000000000000000000000000a119", data: "0x61696c67" }, HERE = "0x61696c676e732d6175746f";   // 问钱包这一句，答 "ailgns-auto" 就是连着我们的节点

  function wait(ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); }
  function acct() { return String(A.otcKit.account() || "").toLowerCase(); }
  function okx() { return /OKApp|OKEx/i.test(navigator.userAgent || ""); }   // 只认手机上的欧易：真手机试过「先确认、晚点再发」的只有它
  // TP 钱包（站长 2027-01-01：「你增加tp钱包」）：官方工具包 tp-js-sdk 里有「只签名、不发出去」的接口（signEthTransaction），签好的由这一页交给后台，所以不用换节点。
  // 真手机还没见过它的脾气，所以约以前先拿取消单试它（tpSpare），不对就停下，最多花掉一张取消单的手续费
  function tp() { return /TokenPocket/i.test(navigator.userAgent || "") || !!(window.ethereum && window.ethereum.isTokenPocket); }
  function tpCan() { var h = window.webkit && window.webkit.messageHandlers; return !!(window.TPJSBrigeClient && window.TPJSBrigeClient.callMessage || h && h.signEthTransaction); }
  function tpCall(p) {   // 安卓走 TPJSBrigeClient，苹果走 messageHandlers，都照官方工具包的叫法。返回它答的原话；三分钟没答是空的
    return new Promise(function (ok, no) {
      var cb = "tp_callback_" + Date.now() + Math.floor(Math.random() * 100000), x = JSON.stringify(p), t = setTimeout(function () { end(""); }, 180000);
      function end(s) { clearTimeout(t); window[cb] = function () {}; ok(s); }   // 它过后再答，也得有人接着
      window[cb] = function (r) { end(typeof r === "string" ? r : JSON.stringify(r) || ""); };
      try { if (window.TPJSBrigeClient) window.TPJSBrigeClient.callMessage("signEthTransaction", x, cb); else window.webkit.messageHandlers.signEthTransaction.postMessage({ body: { params: x, callback: cb } }); } catch (e) { clearTimeout(t); no(e); }
    });
  }
  function hexOf(b) { return Array.prototype.map.call(b, function (x) { return x.toString(16).padStart(2, "0"); }).join(""); }
  function live(m) { return !!m && (m.st === "held" || m.st === "sent"); }   // 正约着，或者发出去了还没结果
  function svg(d) { return '<svg viewBox="0 0 24 24" aria-hidden="true">' + d + '</svg>'; }
  var DOT9 = svg([5, 12, 19].map(function (y) { return [5, 12, 19].map(function (x) { return '<circle cx="' + x + '" cy="' + y + '" r="2.1" fill="currentColor" stroke="none"/>'; }).join(""); }).join(""));

  // F = 这一栏的 A.flow；paint = 重画这一栏；id = 卡片、按钮和本机存东西的前缀；kind = 问后台哪一样；get() = 这一样东西自己的那部分（每次现取：切换语言以后，字才跟着变）：
  //   title / go / off / lead / cost 这些是写给客户的字；held(m, st, d) 约着的时候写什么，result(m, st) 有结果了写什么；
  //   make(me, ms) 按到点那一刻试跑，返回请钱包签的那一笔 { to, call, gas, price, until, say }
  //   下面几样可以没有：tp 也收 TP 钱包；who 哪些钱包能用，不写就是只有欧易；need / want 钱包签出来的 Gas 上限、出价（gwei）最少要多少，写进交易末尾，低了后台不收；fix(me, p, no) 低了没收的，记住这个钱包怎么改数、告诉客户再来一次怎么点；got(p, m) 收下了，也记一下；up(m, d) 约着的时候那张卡上多一个按钮 [按钮, 说明]，点了再约一笔新的换掉它；today(me) 约以前先看今天能不能直接办，能就写 me.now = true 再抛原因，按钮变成 nowGo，点了走 now(me)；spare 约以前先签一张取消单，弹钱包的时候说什么；gone(tk) 取消成了说什么（tk 见 lib/bondauto.js 的 cancel）；jam 取消以后钱包还卡着的（没有取消单的才会），教他怎么解开 [标题, 为什么, [一步步], 小字, 动手以前先看的一句]；hole(n) 缺了第 n 号的，也这样教；fee(me, p, sig) 取消单签成了 sig = [Gas 上限, gwei]，照它把 p 里给钱包的数调好，要客户自己填的返回 [价格, 上限]；stop 闹钟停着的时候说什么（写了它，这张卡就一直在）；need 要满足什么条件
  A.auto = function (F, paint, id, kind, get) {
    var T = F.T, U = {}, ls = "ail_" + id + "_", Q = null, asking = false, nth = 0, newest = 0, skew = 0;   // skew：后台的钟比手机快多少；Q：最近一次问后台的结果 { a 哪个钱包（没连是空的）, d 回答 }；nth / newest：先问的后到，不许盖掉新的

    function ask(a, g) {   // g：顺便查主名字是不是创世域名
      var n = ++nth;
      return Promise.race([fetch("/api/bond-auto?a=" + a + (g ? "&g=1" : "") + kind, { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }), wait(15000)]).then(function (d) {
        if (!d || !d.sum) return null;
        if (d.now) skew = d.now - Date.now();
        if (n > newest) { newest = n; Q = { a: a, d: d }; try { localStorage.setItem(ls + "on", d.on ? "1" : ""); } catch (e) {} }
        return d;
      }, function () { return null; });
    }
    // 取消了、没发成的那一笔，我们这边擦掉了，钱包却还当它没完成：它占着一个序号，后面发的每一笔都排在它后头、上不了链（2026-12-31 查到：取消过的 10 个钱包，6 个还卡着）
    // 链上的序号走过它，才算完：在钱包里取消掉，或者那个序号被别的交易用掉
    var J = null;   // { a 哪个钱包, h 哪一笔, n 第几号, on 还卡着, told 点按钮的时候提醒过了 }
    // 不是我们这边取消的、缺了一号的也会这样：约着的时候他从官方节点又发了别的，排在约好的那一笔后头，三个小时就被节点丢了；等约好的那一笔用掉以后，丢了的那一号就成了缺口（2027-01-02）
    // 节点说「前面有一笔没上链」的时候记下缺第几号，这张卡就教他补上，直到链上走过去
    function gap(a) { try { var g = JSON.parse(localStorage.getItem(ls + "gap")); return g && g.a === a && g.n >= 0 ? g : null; } catch (e) { return null; } }
    function lost(me) {
      return F.read(function () { return [["eth_getTransactionCount", [me.a, "latest"]], ["eth_getTransactionCount", [me.a, "pending"]]]; }, function (r) { return /^0x/.test(r[0]) && /^0x/.test(r[1]); }).then(function (x) {
        if (x) try { localStorage.setItem(ls + "gap", JSON.stringify({ a: me.a, n: Math.max(Number(x.r[0]), Number(x.r[1])) })); } catch (e) {}
        return x && snag(me.a);
      }).catch(function () {});
    }
    // 有取消单的，后台会替他把序号占掉，不用他动手；五分钟了还没成，才教他自己来
    function left(a) {
      var m = Q && Q.a === a && Q.d.mine, g = gap(a);
      if (!get().jam) return null;
      if (g && !tp() && !(m && (live(m) || m.n >= g.n))) return { h: "gap" + g.n, n: g.n, st: "gap", tk: "" };
      return m && m.n >= 0 && (m.st === "drop" || m.st === "late" || m.st === "void") ? m : null;
    }
    function old(a) { var m = left(a); return m && !tp() && (m.tk ? m.ago > 300000 : m.st !== "void") ? m : null; }   // 没有取消单的作废，是他自己的交易用了同一个序号，上了链就通，不用他再做什么
    function past(a, n) { return F.read(function (k) { return [["eth_getTransactionCount", [a, k]]]; }, function (r) { return /^0x/.test(r[0]); }).then(function (x) { return x ? Number(x.r[0]) > n : null; }); }   // 链上的序号走过 n 没有；没问到是空的
    function snag(a) {
      var m = left(a);
      if (!m) return Promise.resolve(J = null);
      return past(a, m.n).then(function (y) {
        if (y && m.st === "gap") try { localStorage.removeItem(ls + "gap"); } catch (e) {}
        if (y !== null && acct() === a) J = { a: a, h: m.h, n: m.n, on: !y, told: !!(J && J.h === m.h && J.told) };
      });
    }
    function stuck() { var m = old(acct()); return !!(m && J && J.a === acct() && J.h === m.h && J.on); }
    function peek() {   // 打开这一栏、换钱包、约着的时候，悄悄问一下后台
      var a = acct();
      if (asking) return;
      asking = true; ask(a).then(function () { asking = false; paint(); if (acct() !== a) return peek(); if (left(a)) snag(a).then(paint); });
    }
    function copy(b) {
      function done() { b.textContent = T("已复制"); }
      function old() { var i = document.createElement("textarea"); i.value = NODE; i.readOnly = true; i.style.cssText = "position:fixed;top:0;opacity:0"; document.body.appendChild(i); i.select(); try { if (document.execCommand("copy")) done(); } catch (e) {} i.remove(); }
      try { navigator.clipboard.writeText(NODE).then(done, old); } catch (e) { old(); }
    }
    function seen() { try { return localStorage.getItem(ls + "on") === "1"; } catch (e) { return false; } }   // 上次来的时候闹钟在响：先把卡片画出来，免得晚一秒冒出来把别的按钮挤走
    function keyOf(a, h) { try { var k = JSON.parse(localStorage.getItem(ls + a)) || {}; return h && k.h !== h && k.o && k.o.h === h ? k.o : k; } catch (e) { return {}; } }   // h：要哪一笔的。加价重约没约成的，老的那一笔还在，凭证存在 o 里
    function behind() { return T("没约上：这个钱包里有一笔更早的交易没上链（刚取消的那一笔也算）。在欧易钱包首页把网络切到 Anubis，点开 DAI，往下看它的「交易历史」，找到「确认中」里最早的那一笔，点「取消交易」，等它完成再回来约。没花钱。"); }
    // 节点为什么没收。钱包报的错、后台记的那一笔，都是同一句英文（lib/bondauto.js 的 take）
    function denied(m, o) {
      m = String(m || "");
      return tp() && /not on chain yet|nonce too low/.test(m) ? T("没约上：这个钱包还有一笔交易没上链。等它完成了再点一次。没花钱。") : /not on chain yet|nonce too low/.test(m) ? behind() :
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

    // 约以前先签一张取消单：给自己转 0 个 DAI，和预约同一个序号，只存在我们这里。以后他取消、中途发别的交易，就用它把预约作废：几乎不花钱，钱包也不会卡住
    // 节点存下了也照实回钱包「没发」，钱包才不会当它用掉了一个序号。所以不看钱包怎么说，只问后台收到没有。收到了，也就证明这个钱包发交易真的走我们的节点（有的只有读数走）
    // 每张带一个随手写的暗号，只认自己刚签的那一张：以前签的、别的手机签的，证明不了这一刻
    // kept：刚签好的那张 { a, n, tag, t }。第二次没弹出来、没点成的，十分钟内再点不用重签，刷新一下也还认得；关掉页面重开的要重签：换节点就得那样，路可能变了
    var last = null;
    function kept(v) {
      try { if (v) sessionStorage.setItem(ls + "tk", JSON.stringify(v)); last = JSON.parse(sessionStorage.getItem(ls + "tk")) || v || last; } catch (e) { last = v || last; }
      return last || {};
    }
    function nth1(me, p) { return me.up ? me.d.mine.n + 1 : p.n; }   // 这一回要签第几号
    function saved(me, p) { var k = kept(); return k.a === me.a && k.n === nth1(me, p) && Math.abs(Date.now() - k.t) < 600000 && !!me.d.tk && me.d.tk[2] === k.tag; }
    function spare(me, p, o) {
      var t0 = performance.now(), end = 0, bad = null, heard = false, shut, n = nth1(me, p), tag = hexOf(crypto.getRandomValues(new Uint8Array(4)));
      function next(w) { return Promise.race([shut, wait(3000)]).then(function () { me.ask = false; me.two = w; F.say(me, w); }); }
      if (!o.spare || saved(me, p)) return Promise.resolve();
      shut = Promise.resolve().then(function () { return F.ask(me, { to: me.a, value: "0x0", data: "0x" + SPARE + tag, gas: "0x7530", gasPrice: "0x4a817c800" }, o.spare); }).catch(function (e) { bad = e || {}; }).then(function () { end = performance.now(); });
      return (function look() {   // 有的钱包停在「失败」那一页，一直不回话：不干等它，隔三秒也问一次后台
        var at = 0;
        return Promise.race([end ? wait(800) : shut, wait(3000)]).then(function () { at = performance.now(); return ask(me.a); }).then(function (d) {
          F.same(me); heard = heard || !!d;
          if (d && d.tk && d.tk[2] === tag) { kept({ a: me.a, n: n, tag: tag, t: Date.now() }); me.sig = d.tk.slice(3); me.d.tk = d.tk; return next(T("取消单存好了。")); }   // sig：钱包把它签成了多少 [Gas 上限, 出价 gwei]，真约的那一笔多半也这样改
          var no = d && d.no && d.no[1] < performance.now() - t0 && d.no[0], w = no && denied(no, o);
          if (/cancel ticket/.test(no)) return next(T("取消单没存上，不碍事。"));   // 钱包自己改了数，我们没收。能回绝它，就说明发交易真的走我们的节点：照样往下约，只是没有取消单
          if (w) throw { say: w, kind: "bad" };
          if (bad && (bad.say || bad.code === 4001) && d && at >= end) throw bad;   // 他真的点了取消。要拿点完以后问到的说话：点以前问的还没有，不算
          if (!end && performance.now() - t0 > 180000) throw { say: T("等了 3 分钟，没等到钱包的回答，先停下了，没约上。刷新这一页，再点一次。"), kind: "bad" };
          if (!end || performance.now() - end < 7000) return look();
          if (!heard) throw { say: T("没连上后台，没约上，没花钱。请再点一次。"), kind: "bad" };
          me.node = true;
          throw { say: T("没约上：刚才那一笔没走我们的节点，所以先停下了。就算发出去了，也只是给自己转 0 个 DAI，LGNS 没动。钱包问过你「选择 RPC」的：要选 ailgns.dev 那一个，再点一次就行。没问过的：点左上角「×」关掉这一页，把欧易从手机后台划掉，重新打开，再进本站点一次。还不行，看看「自定义网络」里是不是有两个 Anubis，只留下改好网址的那一个。"), kind: "bad" };
        });
      })();
    }

    // ---------- 弹钱包以前停一下，用图讲清楚 ----------
    // 2027-01-02：一天三百多人来约，人人第 1 次确认都会看到「RPC 节点数据异常」。话写在网页上，钱包一弹就盖住了；钱包那一页又不会自己关，客户以为坏了，停在那儿一直重按「确认」，第 2 次就弹不出来。所以先讲清楚，他点了才弹
    // what："two" 讲会弹两次；"fee" 讲要自己填哪两个数。等着的时候换了钱包、切走了的，就到此为止
    function pause(me, what) {
      me.stage = what; me.yes = me.no = false; F.say(me, "");
      var e = document.getElementById(id + "-st"); if (e && e.scrollIntoView) e.scrollIntoView({ block: "start", behavior: "smooth" });
      return new Promise(function (ok, no) {
        (function look() {
          try { F.same(me); } catch (x) { no(x); return; }
          if (me.yes) ok(); else if (me.no) no({ say: T("没弹钱包，没花钱。想约了再点一次。") }); else setTimeout(look, 150);
        })();
      }).then(function () { me.stage = ""; F.say(me, T("正在检查…")); }, function (x) { me.stage = ""; throw x; });
    }
    function knows() { try { return localStorage.getItem(ls + "two") === "1"; } catch (e) { return false; } }   // 在这台手机上这样约成过一次的，不再讲
    // 两张图照客户录屏里欧易的样子画，只画要点的那几格
    function stage(me) {
      var f = me.fee, h = '<div class="bhs" id="' + id + '-st">';
      if (me.stage === "fee") return h + '<b class="bhs-h">' + T("第 2 次，先看一眼矿工费") + '</b><ol class="bhn">' +
        '<li><p>' + T("钱包弹出来，看「网络费用」那一行。是 {f} 上下，直接点「确认」").replace("{f}", '<strong>' + f[2] + '</strong>') + '</p><div class="bhw"><em class="bhw-n">' + T("钱包里长这样，这里点不动") + '</em><span class="bhw-k hit"><em>' + T("网络费用") + '</em><i>' + f[2] + ' DAI ›</i></span></div></li>' +
        '<li><p>' + T("差得远的（比如只有 0.00 几），点进去选「自定义」：「Gas 价格」要是 {x}，「Gas 上限」要是 {y}，不一样的才改").replace("{x}", '<strong>' + f[0] + '</strong>').replace("{y}", '<strong>' + f[1] + '</strong>') + '</p><div class="bhw"><span class="bhw-2"><span class="bhn-f"><em>' + T("Gas 价格") + '</em><code>' + f[0] + '</code></span><span class="bhn-f"><em>' + T("Gas 上限") + '</em><code>' + f[1] + '</code></span></span><span class="bhw-c"><i></i>' + T("保存为默认网络费用设置") + '</span></div>' +
          '<p class="pwb-subnote">' + T("怕记不住，先截个图。价格一共 {n} 位数，别多打一个 0。「保存为默认」别勾，不然以后每一笔都这么贵。").replace("{n}", String(f[0]).length) + '</p></li>' +
        '<li><p>' + T("改好点「确认」，回到前一页再点一次「确认」，这次才是真的约") + '</p></li></ol><p class="pwb-subnote">' + T("没改对的，这一单我们不收：没约上，也不扣钱。") + '</p></div>';
      return h + '<b class="bhs-h">' + T("钱包会弹两次，第 1 次报错是正常的") + '</b><p class="pwb-sd">' + T("钱包先问「选择 RPC」的，两次都改选下面这个，别用默认勾着的。没问的不用管。") + '</p><div class="bhw"><span class="bhw-r hit"><code>' + NODE + '</code><i class="on"></i></span></div><ol class="bhn">' +
        '<li><p>' + T("第 1 次：点「确认」。跳出「RPC 节点数据异常」，别再点「确认」，点「拒绝」关掉") + '</p><div class="bhw"><em class="bhw-n">' + T("钱包里长这样，这里点不动") + '</em><span class="bhw-t">' + svg('<circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/>') + T("RPC 节点数据异常，请稍后重试") + '</span><span class="bhw-b"><i class="hit">' + T("拒绝") + '</i><i class="ok">' + T("确认") + '</i></span></div>' +
          '<p class="pwb-subnote">' + T("这只是第 1 步存好了，还没约上，也没扣钱。钱包这一页不会自己关，你关掉它，才会弹第 2 次。") + '</p></li>' +
        '<li><p>' + T("第 2 次：再点「确认」，这次才是真的约") + '</p>' +
          '<p class="pwb-subnote">' + T("这次也报错，就是没约上，没扣钱，回到这个网页看写的原因。看到「约好了」才算数。") + '</p></li></ol>' +
        '<p class="pwb-subnote">' + T("第 1 次的矿工费不用改。第 2 次要是得改，弹钱包以前这里会先教你。") + '</p></div>';
    }

    // ---------- TP 钱包 ----------
    function post(b, i) {   // 交给后台。没答上来的再交两次：同一笔交几次都一样
      return Promise.race([fetch("/api/bond-auto", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }).then(function (r) { return r.json(); }), wait(25000)]).catch(function () {}).then(function (j) { return j || (i ? wait(1500).then(function () { return post(b, i - 1); }) : null); });
    }
    // 请 TP 签一笔，签好的交给后台，返回交易号。me.tn = 它签的是第几号；n = 上一张取消单的号，头一张是 -1
    function byTp(me, n) {
      function fee(v) { v = Number(v || 0) / 1e18; return v < 0.01 ? T("手续费不到 0.01 DAI") : T("手续费约 {b} DAI").replace("{b}", (Math.ceil(v * 100) / 100).toFixed(2)); }   // TP 也可能记着约的时候的高价：花了多少照实写
      function stop(s, log) { if (log !== undefined) post({ act: "put", a: me.a, log: log || "no answer" }, 0); throw { say: s + T("请用手机上的欧易钱包来约。"), kind: "bad" }; }
      return function (tx) {
        return tpCall({ from: me.a, to: tx.to, gasPrice: String(BigInt(tx.gasPrice)), gasLimit: String(BigInt(tx.gas)), data: tx.data, value: "0" }).then(function (s) {
          var raw = (s.match(/[0-9a-f]{160,}/ig) || []).sort(function (x, y) { return y.length - x.length; })[0];
          F.same(me);
          if (!raw && /cancel|reject|denied|取消|拒绝/i.test(s)) throw { code: 4001, message: "cancel" };
          if (!raw && /0x[0-9a-f]{64}/i.test(s)) stop(T("TP 没有把签好的交易交给我们，没约上。刚才那一笔就算发出去了，也只是给自己转 0 个 DAI，LGNS 没动。"), s);
          if (!raw) stop(T("这个版本的 TP 没有把签好的交易交回来，没约上，没花钱。"), s);
          F.say(me, T("签好了，正在核对…"));
          return post({ act: "put", a: me.a, raw: "0x" + raw, n: n }, 2);
        }).then(function (j) {
          F.same(me);
          if (!j) throw { say: T("没连上后台，不知道约上没有。刷新这一页就能看到。"), kind: "bad" };
          me.tn = j.n;
          if (j.out) stop(T("这个版本的 TP 签完就直接发出去了，没法先存着，所以停下了，没约上。刚才那一笔只是给自己转 0 个 DAI，{s}，LGNS 没动。").replace("{s}", fee(j.paid)), "sent");
          if (/counts unsent/.test(j.e)) {
            try { localStorage.removeItem(ls + "tp"); } catch (e) {}   // 以前试过行的，也不算数了：下回重新试两张
            stop(j.paid ? T("这个版本的 TP 把没发出去的也算一笔，约了以后钱包会卡住，所以停下了，没约上。刚才签的取消单已经替你用掉，钱包照常用，{s}。").replace("{s}", fee(j.paid)) + (j.gone ? T("原来约的那一单也一起取消了。") : "") : T("这个版本的 TP 把没发出去的也算一笔，约了以后钱包会卡住，所以停下了，没约上，没花钱。"), "counts");
          }
          if (/not the transaction/.test(j.e)) stop(T("TP 签回来的不是刚才请它签的那一笔，我们没收，没约上，没花钱。"), "other");
          if (/cancel ticket/.test(j.e)) throw { say: T("没约上，没花钱：取消单的矿工费被改过了。再点一次，矿工费不用改，直接确认就行。"), kind: "bad" };
          if (!j.h) throw new Error(j.e);   // 别的原因，和欧易的一样翻成大白话
          if (j.paid) me.tf = Number(j.paid);   // 这张取消单用掉要扣多少
          return j.h;
        });
      };
    }
    // 头一回签两张取消单：一看它会不会自己发出去；二看没发出去的，它算不算一号（算的话，以后每一笔都排在后头、上不了链）。都对了，记在这台手机上，以后一张就够。TP 升级了的重新试
    function tpSpare(me, p, o) {
      var k = kept(), good = false, have = k.a === me.a && k.n === p.n && Math.abs(Date.now() - k.t) < 600000 && me.d.tk && me.d.tk[2] === k.tag;
      try { good = localStorage.getItem(ls + "tp") === navigator.userAgent; } catch (e) {}
      function one(n, say) {
        var tag = "7470" + hexOf(crypto.getRandomValues(new Uint8Array(2)));   // "tp" 开头：数得出有几张是 TP 签的
        return F.ask(me, { to: me.a, value: "0x0", data: "0x" + SPARE + tag, gas: "0x7530", gasPrice: "0x4a817c800" }, say, byTp(me, n)).then(function () { me.ask = false; kept({ a: me.a, n: me.tn, tag: tag, t: Date.now() }); return me.tn; });
      }
      return Promise.resolve(have ? k.n : one(-1, good ? T("要在 TP 里确认两次。第 1 次是「取消单」：给自己转 0 个 DAI，矿工费不用改，只签名、不发出去，以后想取消就靠它。") :
        T("头一回用 TP 约，要确认三次，以后两次。前两次都是「取消单」：给自己转 0 个 DAI，矿工费不用改，只签名、不发出去，先试试这个 TP 行不行。等半分钟还没弹出来，就是这个版本的 TP 没有这个功能，用欧易钱包来约。"))).then(function (n) {
        return good || one(n, T("第 1 张好了。再确认一次：还是取消单，和刚才一样。")).then(function () { try { localStorage.setItem(ls + "tp", navigator.userAgent); } catch (e) {} });
      }).then(function () { F.same(me); me.two = T("取消单存好了。"); F.say(me, me.two); }, function (e) { var w = e && e.message && !e.code && denied(e.message, o); throw w ? { say: w, kind: "bad" } : e; });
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
          if (stuck() && !J.told) { J.told = true; throw { say: /^gap/.test(J.h) ? T("先照上面的三步做完，再点一次按钮。") : T("先照上面的三步，在欧易里把那一笔也取消掉，再点。DAI 那一页找不到没完成的，就再点一次。") }; }
          return o.today && o.today(me);
        }).then(function () {
          me.tp = !!o.tp && tp();
          if (!okx() && !me.tp) throw { say: o.okx };
          if (me.tp && !tpCan()) throw { say: T("这里的 TP 没有「只签名」的功能，约不了。请在手机上的欧易钱包里打开本站来约。") };
          if (!d.on || d.n >= d.max && !me.up) throw { say: !d.on && o.stop || o.full };   // 加价重约的，位子本来就是他的
          return F.ready(me);
        });
      }).then(function () { return me.tp || here(me); }).then(F.clock).then(function (ms) { F.same(me); return o.make(me, ms); }).then(function (x) {
        F.same(me); p = x;
        // 取消要用的口令先存好，存不下的不让约：约了却取消不了，更糟
        me.o = me.up ? keyOf(me.a, me.d.mine.h) : null; if (me.o) me.o = { h: me.d.mine.h, k: me.o.k };
        try { localStorage.setItem(ls + me.a, JSON.stringify({ h: "0x" + "0".repeat(64), k: key, o: me.o })); } catch (e) {}
        if (keyOf(me.a).k !== key) throw { say: T("没约：这台手机存不下取消用的凭证，约了就取消不了。先清一下欧易里的浏览器缓存，再点一次。没花钱。"), kind: "bad" };
        return me.tp || here(me);
      }).then(function () {
        if (me.tp) return tpSpare(me, p, o);
        return (o.spare && !saved(me, p) && !knows() ? pause(me, "two").then(function () { if (p.late) p.late(); return here(me); }) : Promise.resolve()).then(function () { return spare(me, p, o); }).then(function () {
          me.fee = o.fee && o.fee(me, p, me.sig);   // 看刚才那张签成了多少：照这个钱包的脾气把数调好；不听网页的，返回要他自己填的两个数
          return me.fee && pause(me, "fee").then(function () { if (p.late) p.late(); return here(me); });
        });
      }).then(function () {
        return crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
      }).then(function (b) {
        F.same(me);
        t0 = performance.now();
        return F.ask(me, { to: p.to, data: p.call + AUTO + p.until.toString(16).padStart(8, "0") + hexOf(new Uint8Array(b)).slice(0, 16) + (p.need ? p.need.toString(16).padStart(6, "0") + p.want.toString(16).padStart(6, "0") + (me.up ? "01" : "00") : ""), gas: "0x" + p.gas.toString(16), gasPrice: "0x" + p.price.toString(16) }, (me.two ? me.two + T("还要再确认一次，这次才是真的约。") : "") + p.say, me.tp && byTp(me, me.tn)).catch(function (e) {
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
            if (d && d.mine && d.mine.h === h) { me.h = h; if (o.got) o.got(p, d.mine); try { if (!me.tp) localStorage.setItem(ls + "two", "1"); } catch (e) {} return o.ok; }
            var w = why(me, p, d, t0, o);
            if (w) throw { say: w, kind: "bad" };
            if (i < 8) return wait(1500).then(function () { return look(i + 1); });
            me.tx = h;
            if (!heard) throw { say: T("没连上后台，不知道约上没有。刷新这一页就能看到。"), kind: "bad" };
            throw { say: T("没约上：钱包把这一笔直接发出去了，没有经过我们的节点。点链上记录看一眼，再检查一下节点换好没有。") + T("钱包问过你「选择 RPC」的，要选 ailgns.dev 那一个。"), kind: "bad" };
          });
        })(0);
      }).catch(function (e) {
        if (!e || me.up || me.tp || e.say !== behind()) throw e;
        return lost(me).then(function () { throw e; });   // 缺了一号的：记下是第几号，卡片上教他怎么补
      }).catch(function (e) {   // TP 里取消单签好了，后面那次点了取消：过十几分钟，后台替他用掉（lib/bondauto.js 的 tick），先说一声
        throw e && e.code === 4001 && me.tf && me.tf < 1e16 ? { say: T("你点了取消，没约上。签好的取消单，过一会儿会替你用掉，免得钱包卡住，手续费不到 0.01 DAI。想接着约，再点一次就行。") } : e;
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
        return (function look(i) {   // 有取消单的，等它真的上了链，才说「照常用」；十来秒还没上，就照实说还没清完
          return j.ok && j.tk ? wait(1500).then(function () { return Promise.race([past(me.a, m.n), wait(3000)]); }).then(function (y) { return y === true || i < (j.tk === 2 ? 6 : 1) && look(i + 1); }) : Promise.resolve(false);
        })(0).then(function (ok) { return ask(me.a).then(function () { return Promise.race([snag(me.a), wait(4000)]); }).then(function () { return ok; }); }).then(function (ok) {
          if (!j.ok) throw { say: "" };   // 已经有结果了，上面那张卡会写
          return typeof o.gone === "function" ? o.gone(ok ? 2 : j.tk ? 1 : 0, m) : o.gone;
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
          '<p class="pwb-subnote">' + T("别的格子原来有的不用动。欧易版本不同，叫法可能差一两个字。") + T("新版欧易会把两个网址都留着，每次发交易都问「选择 RPC」：选 ailgns.dev 那一个。") + '</p></li>' +
        '<li><p>' + (on ? T("回到这一页，点下面的「我换好了」") + '</p><p class="pwb-subnote">' + o.again : o.back) + '</p></li></ol>';
    }
    // 原理，三句话讲清楚（站长 2026-12-30：「把原理也告诉客户」）
    function how() {
      var o = get();
      return '<ol class="bhn-tl">' + o.how.map(function (x) { return '<li><b>' + T(x[0]) + '</b><span>' + T(x[1]) + '</span></li>'; }).join("") + '</ol><p class="pwb-subnote">' + o.why + '</p>';
    }

    // 这张卡：闹钟在响才出现；约着的、有结果的写在最上面
    U.card = function (r, on) {
      var o = get(), d = Q && Q.a === acct() ? Q.d : { on: !!o.stop || seen() }, m = d.mine, me = r && r.job === "auto" ? r : null, st = m && (m.st !== "drop" || m.why === "moved") && (U.now() - m.t2 < 86400000 || live(m)) ? m.st : "", body, btn;
      if (!(d.on || st || o.stop)) return "";
      var held = live(m), node = me && me.node, now = me && me.now;
      if (me && me.on && me.stage) {   // 正停在弹钱包以前那一步
        body = stage(me); btn = '<button type="button" class="pwb-cta" id="' + id + '-yes">' + (me.stage === "fee" ? T("记住了，弹钱包") : T("明白了，弹钱包")) + '</button><button type="button" class="pwb-cta sec" id="' + id + '-no">' + T("先不约") + '</button>';
        return '<section class="u2d-card pw-card bh" id="' + id + '-card"><div class="pw-sec-h"><b>' + o.title + '</b><span class="bh-tag">' + T("试运行") + '</span></div>' + body + '<div class="pwb-acts bhs-a">' + btn + '</div></section>';
      }
      if (held) {
        body = o.held(m, st, d);
        var up = st === "held" && o.up && d.on ? o.up(m, d) : null;   // 出价低了的：一个按钮换成新的
        if (up) body += '<div class="pw-say">' + up[1] + '</div>';
        btn = st === "held" ? (up ? '<button type="button" class="pwb-cta" id="' + id + '-up"' + (on ? ' disabled' : '') + '>' + up[0] + '</button>' : '') + '<button type="button" class="pwb-cta sec" id="' + id + '-off"' + (on ? ' disabled' : '') + '>' + o.off + '</button>' : '';
      } else {
        var res = o.result(m, st);
        if (res) res = '<div class="pw-say' + (st === "done" ? ' ok' : '') + '">' + res + '</div>';
        var jam = stuck() && (/^gap/.test(J.h) ? o.hole(J.n) : o.jam);
        if (jam) res += '<div class="pw-say"><b>' + jam[0] + '</b><p class="pwb-sd">' + jam[1] + '</p><p class="pwb-sd"><b>' + jam[4] + '</b></p><ol class="bhn">' + jam[2].map(function (x) { return '<li><p>' + x + '</p></li>'; }).join("") + '</ol><p class="pwb-subnote">' + jam[3] + '</p></div>';
        body = res + (node ? '<p class="pwb-sd"><b>' + T("第一次要换成我们的私人节点，只换这一次") + '</b></p>' +
            '<p class="pwb-sd">' + o.path + '</p>' + guide(1) +
            '<p class="pwb-subnote">' + T("换了以后，平常转账、交易照样用。哪天不想用了，或者 Anubis 连不上了，把网址改回 {u} 就行，币不会少。").replace("{u}", OFFICIAL) + '</p>' :
          (d.on ? '' : '<div class="pw-say">' + (o.stop || '') + '</div>') + o.lead + how() +
          '<p class="pwb-sd">' + (o.who || T("要有创世域名，而且设成主名字；一个创世域名同时只能约一个钱包。现在只支持手机上的欧易钱包。")) + ' <a class="pw-txa" href="#/names/mine">' + T("去设主名字") + ' →</a></p>' +
          '<p class="pwb-sd">' + o.cost + '</p>');
        btn = !d.on && !o.stop ? '' : '<button type="button" class="pwb-cta" id="' + id + (now ? '-now"' : '-go"') + (on || F.locked() ? ' disabled' : '') + '>' + (F.locked() ? T("有创世域名才能用") : now ? o.nowGo : node ? T("我换好了") : st ? T("再约一次") : o.go) + '</button>';
      }
      return '<section class="u2d-card pw-card bh" id="' + id + '-card"><div class="pw-sec-h"><b>' + o.title + '</b><span class="bh-tag">' + T("试运行") + '</span></div>' + body + (btn ? '<div class="pwb-acts">' + btn + '</div>' : '') + (me && me.h && !held ? '' : F.note("auto")) +   // 有结果了，「约好了」这句就收起来
        (o.need ? '<details class="bh-why" id="' + id + '-dn"><summary>' + T("要满足什么条件？") + '</summary>' + o.need.map(function (x) { return '<p>' + x + '</p>'; }).join("") + '</details>' : '') +
        ((held ? !node : node) || o.tp && tp() ? '' : '<details class="bh-why" id="' + id + '-dg"><summary>' + T("看图：怎么换成我们的私人节点") + '</summary>' + guide() + '</details>') +
        '<details class="bh-why" id="' + id + '-ds"><summary>' + o.ask + '</summary>' + o.safe.map(function (x) { return '<p>' + x + '</p>'; }).join("") + '</details></section>';
    };

    U.peek = peek;
    U.now = function () { return Date.now() + skew; };   // 现在几点，照后台的钟
    U.bid = function () { return Q && Q.d.bid || 0; };   // 后台说现在该出多少（gwei）
    U.mine = function () { return Q && Q.a === acct() ? Q.d.mine : null; };
    U.taken = function () { return !!(Q && Q.a === acct() && live(Q.d.mine)); };   // 正约着：旁边那个手点的助手先灰着，两个都点会把约好的那笔挤掉
    U.busy = function () { return !Q || Q.a !== acct() || U.taken() || !!Q.d.other || !!left(Q.a) && !(J && J.h === left(Q.a).h && !J.on); };   // 还没问过、换过钱包、正约着的（不管哪一样）、没成的那一笔还占着钱包的序号的：隔一阵再问一次后台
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
      if (F.run && hit("yes")) F.run.yes = true;
      if (F.run && hit("no")) F.run.no = true;
      if (hit("go")) { var was = !!(F.run && F.run.node); F.start("auto", function (me) { me.was = me.node = was; return go(me); }); }
      if (hit("now")) F.start("auto", get().now);
      if (hit("up")) { var wa = !!(F.run && F.run.node); F.start("auto", function (me) { me.was = me.node = wa; me.up = true; return go(me); }); }
      if (hit("off")) F.start("auto", cancel);
      if (hit("copy")) copy(hit("copy"));
    };
    return U;
  };
  // 没有自动版的助手（AiLGNS 的 0 点助手）开始以前也问一次：约着自动的，再发别的交易会把约好的那笔顶掉
  A.auto.tp = tp;
  A.auto.free = function (F, me) {
    return Promise.race([fetch("/api/bond-auto?a=" + me.a, { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }), wait(8000)]).catch(function () {}).then(function (d) {
      F.same(me);
      if (d && (live(d.mine) || d.other)) throw { say: F.T("这个钱包正约着「自动领」或「自动抢」，还没发。这时候再发别的交易，约好的那笔会作废，或者提前发出去。先去那一栏取消，或者等它发完再来。") };
    });
  };
})();
