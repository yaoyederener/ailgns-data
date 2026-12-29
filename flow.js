// 「点一下 → 一步步做完 → 说结果」的公用部分（2026-12-29）。用它的：取押金。
// 规矩：① 一次只做一件，没出结果以前不接第二件（交易发出去一分钟还没结果的，放开）；② 从头到尾只认点按钮时的那个钱包、那一页，离开过、换了钱包就停下，不发交易；
//      ③ 数字都是点了以后现读的，读到就用，页面上平时不挂；④ 每次问节点都有时限，只要还有一个好节点就能往下走。
(function () {
  "use strict";

  var A = window.AIL;

  function K() { return A.otcKit; }
  function T(s) { try { return window.AIL_LANG_T ? window.AIL_LANG_T(s) : s; } catch (e) { return s; } }
  function acct() { return String(K().account() || "").toLowerCase(); }
  function wait(ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); }
  function nice(e) { try { return K().niceError(e); } catch (x) { return String((e && e.message) || e); } }
  function gone() { return { say: T("刚才离开过这一页，或者页面自己更新了，这次没有发出去。请再点一次。") }; }

  // 只问第 k 个节点（0～4，没回答也不换别的），最多等 8 秒；没问到就是 null
  function one(k, q) {
    return Promise.race([A.rpcMany(q, k + 5), wait(8000)]).then(function (r) { return r || null; }, function () { return null; });
  }

  // 5 个节点各到了第几个区块（每个最多等 8 秒），去掉重复的，从新到旧排好
  function heads() {
    return Promise.all([0, 1, 2, 3, 4].map(function (k) { return one(k, [["eth_blockNumber", []]]); })).then(function (L) {
      return L.map(function (r) { return Number(r && r[0]) || 0; }).filter(function (n, i, N) { return n > 0 && N.indexOf(n) === i; }).sort(function (x, y) { return y - x; });
    });
  }
  // 读链：指名问「第 N 个区块的时候是多少」，N 是刚问到的最新的那个。停住的节点没有这个区块，只会报错，旧数混不进来；同一个区块的答案只有一个，5 个节点都问，谁先答全都行。
  // 慢一两秒的节点，隔 1 秒再问就跟上了，所以先问满 4 秒；还是谁都答不全，才退到下一个区块（总比取不了好）。
  // ask(区块) = 问哪几条，ok(各条答案) = 算不算答全了。返回 {n 第几个区块, k 哪个节点答的, r 各条答案, H 同一件事接着读的时候传回来，就不用再问一遍到第几个区块了}；没读到是 null
  function read(ask, ok, H) {
    return (H ? Promise.resolve(H) : heads()).then(function (N) {
      return (function at(i) {
        if (i === N.length) return null;
        return new Promise(function (yes) {
          var done = false, left = 5, t0 = performance.now();
          [0, 1, 2, 3, 4].forEach(function (k) {
            (function go() {
              one(k, ask("0x" + N[i].toString(16))).then(function (r) {
                if (done) return;
                if (r && ok(r)) { done = true; yes({ n: N[i], k: k, r: r, H: N }); } else if (performance.now() - t0 < 4000) setTimeout(go, 1000); else if (!--left) yes(null);
              });
            })();
          });
        }).then(function (g) { return g || at(i + 1); });
      })(0);
    });
  }

  // 等这笔上链：5 个节点各问各的，2 秒一次，谁先查到都算；回执缺了成没成、第几个区块、事件的，当没查到。问满 10 分钟就不问了
  function receipt(h) {
    return new Promise(function (ok) {
      var done = false, t0 = performance.now();
      [0, 1, 2, 3, 4].forEach(function (k) {
        (function ask() {
          one(k, [["eth_getTransactionReceipt", [h]]]).then(function (L) {
            var r = L && L[0];
            if (done) return;
            if (r && /^0x[01]$/.test(r.status) && Number(r.blockNumber) > 0 && Array.isArray(r.logs)) { done = true; ok(r); } else if (performance.now() - t0 < 600000) setTimeout(ask, 2000);
          });
        })();
      });
    });
  }

  // 一个小标签一份。pane = 那一块的 id，paint = 怎么画。F.run = 最近点的那一次：
  // job 做什么，on 还没有结果，a 哪个钱包，msg / kind / tx 说给客户的话，ask 已经请过钱包
  A.flow = function (pane, paint) {
    var F = { run: null, page: 0, T: T, one: one, read: read }, no = 0;

    // 钱包变了：还没请钱包确认的那一次作废，换回来也不接着做；已经有结果的，上一个钱包的收起来；没有结果的留着，上面写着是哪个钱包
    F.tidy = function () {
      var r = F.run;
      if (r && r.on && !r.ask && acct() !== r.a) r.other = true;
      if (r && !r.on && r.a !== acct()) F.run = null;
      paint();
    };
    F.setAccount = function (a) {
      var r = F.run;
      if (r && r.on && !r.ask && a !== r.a) r.other = true;   // 换走的那一刻就记下
      setTimeout(F.tidy, 0);   // 等 otc.js 也换好账户再画
    };
    // 从旁边那一栏切回来：说明离开过，还没请钱包确认的那一次作废
    F.onActivate = function () { var r = F.run; if (r && r.on && !r.ask) r.away = true; F.tidy(); };
    F.init = function (id) { F.page = id; F.tidy(); };
    F.say = function (me, m) { me.msg = m; paint(); };

    // 往下走以前都先看一眼：离开过、换过钱包（哪怕又换回来了），就停在这里
    F.same = function (me) {
      var b = document.getElementById(pane);
      if (!me.on) throw { say: me.msg };   // 等太久已经放开的那一次，不再往下做
      if (acct() !== me.a || me.other) throw { say: T("钱包换过了，或者断开了，这次没有发出去。请再点一次。"), a: acct() };
      if (me.page !== F.page || !A.isCurrent(F.page) || !b || b.hidden || me.away) throw gone();
    };

    // 点了按钮。没连钱包先连：连点了几下的，谁先连上算谁的，开始做了以后别的都不算（no = 做过几次）。fn(me) 一步步做，返回要告诉客户的结果；抛 {say, kind, a} = 没做成的原因
    F.start = function (job, fn) {
      if (F.run && F.run.on) return;
      var my = no, page = F.page;
      if (!acct()) {
        K().useMarket("ailgns");
        K().connect().then(function () {
          if (my !== no || !acct()) return;
          if (page !== F.page || !A.isCurrent(page)) throw gone();
          F.start(job, fn);
        }).catch(function (e) {
          if (my !== no) return;
          var s = e && e.say;
          F.run = { job: job, a: acct(), msg: s || nice(e), kind: s ? "" : "bad" }; paint();
        });
        return;
      }
      no++;
      var me = F.run = { job: job, on: true, a: acct(), page: page, msg: "", kind: "", tx: "", ask: false };
      new Promise(function (ok) { ok(fn(me)); }).then(function (m) { me.kind = "ok"; me.msg = "✅ " + m; }, function (e) {
        if (e && e.say !== undefined) { me.msg = e.say; me.kind = e.kind || ""; if (e.a !== undefined) me.a = e.a; }
        else { me.msg = nice(e); me.kind = "bad"; }
      }).then(function () { me.on = false; paint(); });
    };

    // 切到 Anubis 链
    F.ready = function (me) {
      return Promise.resolve().then(function () { F.same(me); K().useMarket("ailgns"); return K().ready(); }).then(function () { F.same(me); });   // 先看人还在不在这一页：人在别的市场的话，不能把那边的市场换掉
    };

    // 请本人在钱包里确认 → 等上链 → 回执。tx 里 gas 和 gasPrice 都要写好：缺一样的话，有的钱包会报错，wallets.js 会隔一会儿自己补上再弹一次，那时人可能已经离开了
    F.send = function (me, tx, say) {
      F.same(me);
      tx.chainId = "0x1a3a"; tx.from = me.a;   // 写明 Anubis 链（6714）：钱包要是在别的链上，会拒绝，不会发到别处去
      me.ask = true; F.say(me, say);
      return A.wallets.ask(A.wallet.get(), { method: "eth_sendTransaction", params: [tx] }).then(function (h) {
        if (!/^0x[0-9a-f]{64}$/i.test(String(h))) throw { say: T("钱包没有给出交易号，不知道发出去没有。先到钱包记录里看一眼，再决定要不要重来。"), kind: "bad" };
        var open = true;
        me.tx = String(h);
        F.say(me, T("已经发出去了，等链上确认，一般几秒钟。关掉或者刷新这一页都没关系。"));
        // 一分钟还没结果就把按钮放开：在钱包里点过「加速 / 取消」的话，这个交易号永远查不到。结果晚来了照样会写上
        setTimeout(function () { if (open && me.on) { me.on = false; F.say(me, T("一分钟了还没等到结果。在钱包里点过「加速」或「取消」的，以钱包记录为准。要重来的话再点一次按钮。")); } }, 60000);
        return receipt(me.tx).then(function (r) { open = false; return r; });
      });
    };

    // 这件事说到哪了：哪个钱包、什么话、链上记录
    F.note = function (job) {
      var r = F.run;
      if (!r || r.job !== job) return "";
      return (r.msg ? '<div class="pw-say' + (r.kind ? ' ' + r.kind : '') + '">' + (r.a ? A.short(r.a) + ' · ' : '') + '<span>' + A.esc(r.msg) + '</span>' +
        (r.tx ? ' <a class="pw-txa" href="#/scan/tx/' + A.esc(r.tx) + '">' + T("查看链上记录") + ' →</a>' : '') + '</div>' : '') +
        (r.on && r.ask && !r.tx ? '<p class="pwb-subnote">' + T("钱包没弹出来？先打开钱包看看有没有等你确认的；没有的话，刷新这一页再点一次。") + '</p>' : '');
    };
    return F;
  };
})();
