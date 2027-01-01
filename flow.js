// 「点一下 → 一步步做完 → 说结果」的公用部分（2026-12-29）。用它的：取押金、债券的自动领、LGNS 销毁的自动抢、AiLGNS 的 0 点助手。后面还有「创世域名专属」那道门（2026-12-30）。
// 规矩：① 一次只做一件，没出结果以前不接第二件（交易发出去一分钟还没结果的，放开）；② 从头到尾只认点按钮时的那个钱包、那一页，离开过、换了钱包就停下，不发交易；
//      ③ 数字都是点了以后现读的，读到就用，页面上平时不挂；④ 每次问节点都有时限，只要还有一个好节点就能往下走。
//      ⑤ 约着场的，中间离开过、又回来了的接着等；到点那一刻人在这一页、页面在前台、还是那个钱包，才弹一次钱包。不自动重试、不自动续约。
(function () {
  "use strict";

  var A = window.AIL;

  function K() { return A.otcKit; }
  function T(s) { try { return window.AIL_LANG_T ? window.AIL_LANG_T(s) : s; } catch (e) { return s; } }
  function acct() { return String(K().account() || "").toLowerCase(); }
  function wait(ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); }
  function nice(e) { try { return K().niceError(e); } catch (x) { return String((e && e.message) || e); } }
  function gone() { return { say: T("刚才离开过这一页，或者页面自己更新了，这次没有发出去。请再点一次。"), gone: true }; }

  // 只问第 k 个节点（0～4，没回答也不换别的），最多等 8 秒；没问到就是 null
  function one(k, q) {
    return Promise.race([A.rpcMany(q, k + 5), wait(8000)]).then(function (r) { return r || null; }, function () { return null; });
  }

  // 钱包是不是正停在别的链上（只问，不弹窗）。刚切过来的等它一下，最多 2 秒；一直不回话的不拦
  function astray(w) {
    var end = performance.now() + 2000, off = false;
    return (function again() {
      return Promise.race([A.wallets.ask(w, { method: "eth_chainId" }), wait(Math.max(0, end - performance.now()))]).catch(function () {}).then(function (c) {
        if (Number(c) === 6714) return false;
        if (Number(c)) off = true;
        return off && performance.now() < end ? wait(200).then(again) : off;
      });
    })();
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

  // 对时：问我们服务器 3 次现在几点，用来回最快的那次；来回超过 1.2 秒的、等回答的时候手机睡过的不要（误差最多是来回的一半）
  var ck = null;
  function sync() {
    var best = null;
    function ask() {
      var p = performance.now(), d = Date.now();
      return Promise.race([fetch("/api/now?x=" + Math.random(), { cache: "no-store" }).then(function (r) { return r.json(); }), wait(3000)]).then(function (j) {
        var q = performance.now(), n = Number(j && j.now);
        if (n > 1.7e12 && q - p < 1200 && Math.abs(Date.now() - d - (q - p)) < 300 && (!best || q - p < best.w)) best = { w: q - p, s: n + (q - p) / 2, p: q, d: Date.now() };
      }).catch(function () {});
    }
    return ask().then(ask).then(ask).then(function () {
      if (!best) throw { say: T("没对上服务器的时间，可能是网络卡了。没花钱，请再点一次。"), kind: "bad" };
      ck = best;
    });
  }
  function now() { return ck.s + performance.now() - ck.p; }
  function jumped() { return Math.abs((Date.now() - ck.d) - (performance.now() - ck.p)) > 500; }   // 手机睡过、改过时间：本机的两个钟对不上
  var syncing = false;
  function resync() { if (!syncing) { syncing = true; sync().catch(function () { return wait(1000); }).then(function () { syncing = false; }); } }   // 没对上就隔 1 秒再对，不耽误别的
  function left(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    return String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
  }

  // ---------- 创世域名专属（站长 2026-12-30：「我需要持有创世域名才可以用这两个功能，我要给创世域名赋能」）----------
  // 和「自动领」同一条规矩：创世域名在这个钱包里，而且设成了主名字。后台查（/api/bond-auto?who=1），这里只记最近一次的回答。取回押金不归它管，谁存的谁都能取
  var vip = { a: "", g: null, q: null }, good = {}, panes = [], all = [];   // a 哪个钱包；g 后台的回答 { name 主名字, no 创世编号 }，没查到是 { err }；q 正在查的那一次。good = 查到有的那几个钱包，换来换去不用重查
  function has(a) { return good[a] || (vip.a === a ? vip.g : null); }
  function draw() { panes.forEach(function (f) { f(); }); }
  function who(a) {
    if (vip.a === a && vip.q) return vip.q;   // 正在查的，等它就行
    var v = vip = { a: a, g: vip.a === a ? vip.g : null, q: null };
    v.q = Promise.race([fetch("/api/bond-auto?who=1&a=" + a, { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }), wait(12000)]).catch(function () {}).then(function (j) {
      v.q = null; v.g = j && j.gate && !j.gate.err ? j.gate : { err: 1 }; if (v.g.no) good[a] = v.g;
      draw(); return v.g;
    });
    draw(); return v.q;
  }
  function look() { var a = acct(); if (a && !good[a]) who(a); }   // 查到有的不再查；没有的，每次回到这一页都重查：可能刚设好主名字
  var shown = "";   // 金色那一条上次是给哪个钱包画的
  setInterval(function () { var a = acct(); if (document.querySelector(".gvp") && (a !== shown || a && !has(a) && !(vip.a === a && vip.q))) { draw(); look(); } }, 1000);   // 有的钱包是悄悄连上的，没人来通知，自己看一眼。别处先重画过、还没去查的，也算
  document.addEventListener("visibilitychange", function () { if (!document.hidden && document.querySelector(".gvp")) look(); });
  document.addEventListener("click", function (e) { if (e.target.closest && e.target.closest("[data-gvp]")) look(); });

  // 一个小标签一份。pane = 那一块的 id，paint = 怎么画。F.run = 最近点的那一次：
  // job 做什么，on 还没有结果，a 哪个钱包，msg / kind / tx 说给客户的话，ask 已经请过钱包，t 约的是哪一刻，stop 客户点了取消
  A.flow = function (pane, paint) {
    var F = { run: null, page: 0, T: T, one: one, read: read }, no = 0;
    panes.push(paint); all.push(F);

    // 往下做以前：没有创世域名的到此为止。已经查到有的直接放行，别的当场再查一次
    F.vip = function (me) {
      return Promise.resolve(good[me.a] || who(me.a)).then(function (g) {
        F.same(me);
        if (g.err) throw { say: T("没查到你有没有创世域名，可能是网络卡了。没花钱，请再点一次。"), kind: "bad" };
        if (!g.no) throw { say: T("这个功能只给创世域名用。怎么得到，看这一页上面金色的那一条。") };
      });
    };
    F.locked = function () { var g = has(acct()); return !!(g && !g.no && !g.err); };   // 查清楚了，确实没有
    // 页面上面金色的那一条：有的写编号和名字，没有的告诉他去哪买、去哪设
    F.pass = function () {
      var a = shown = acct(), g = a ? has(a) : null, ok = !!(g && g.no), say;
      say = !a ? T("创世域名设成主名字，就能用这些助手。") : !g ? T("正在看这个钱包有没有创世域名…") : g.err ? T("没查到这个钱包有没有创世域名，可能是网络卡了。") : ok ? T("已开通，这一页的助手都能用。") :
        g.name ? T("你的主名字「{n}」不是创世域名。换成创世域名才能用。").replace("{n}", function () { return A.esc(g.name); }) : T("这个钱包还没有设主名字。把创世域名设成主名字，就能用。");
      return '<section class="gvp' + (ok ? ' on' : '') + '"><i><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2l2.6 5.5 6 .8-4.4 4.2 1.1 6-5.3-2.9-5.3 2.9 1.1-6L3.4 9.5l6-.8z"/></svg></i>' +
        '<div><b>' + (ok ? T("创世 #{n}").replace("{n}", g.no) + '</b><em>' + A.esc(g.name) + '</em>' : T("创世域名专属") + '</b>') + '<p>' + say + '</p></div>' +
        (ok || (a && !g) ? '' : '<div class="gvp-a">' + (g && g.err ? '<button type="button" data-gvp="1">' + T("再查一次") + '</button>' :
          '<a class="go" href="#/names/otc">' + T("去买创世域名") + '</a><a href="#/names/mine">' + T("我有，去设主名字") + '</a>') + '</div>' +
          (g && g.err ? '' : '<p class="gvp-s">' + T("有了它才能用助手，不保证每一场都抢得到。") + (a ? ' <button type="button" data-gvp="1">' + T("设好了，再查一次") + '</button>' : '') + '</p>')) + '</section>';
    };

    // 钱包变了：还没请钱包确认的那一次作废，换回来也不接着做；已经有结果的，上一个钱包的收起来；没有结果的留着，上面写着是哪个钱包；「钱包换过了」这一句也留着，点下一次才换掉
    F.tidy = function () {
      var r = F.run;
      if (r && r.on && !r.ask && acct() !== r.a) r.other = true;
      if (r && !r.on && !r.other && r.a !== acct()) F.run = null;
      paint(); look();
    };
    F.setAccount = function (a) {
      var r = F.run;
      if (r && r.on && !r.ask && a !== r.a) r.other = true;   // 换走的那一刻就记下
      setTimeout(F.tidy, 0);   // 等 otc.js 也换好账户再画
    };
    // 从旁边那一栏切回来：说明离开过，还没请钱包确认的那一次作废（约着场的除外：到点那一刻人在这一页就行，见 until）
    F.onActivate = function () { var r = F.run; if (r && r.on && !r.ask && !r.t) r.away = true; F.tidy(); };
    F.init = function (id) { if (F.run && F.run.on && F.run.t && !F.run.ask) F.run.page = id; F.page = id; F.tidy(); };   // 约着的时候页面自己重画了一遍（网站在网络不好时会这样），接着算在新的这一页上
    F.say = function (me, m) { me.msg = m; paint(); };

    // 往下走以前都先看一眼：离开过、换过钱包（哪怕又换回来了），就停在这里
    F.same = function (me) {
      var b = document.getElementById(pane);
      if (!me.on) throw { say: me.msg };   // 等太久已经放开的那一次，不再往下做
      if (me.stop) throw { say: T("已取消预约，没有弹钱包，没花钱。") };
      if (acct() !== me.a || me.other) { me.other = true; throw { say: T("钱包换过了，或者断开了，这次没有发出去。请再点一次。"), a: "" }; }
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

    // how：不请钱包发，换一种请法（TP 只签名，auto.js），拿回来的也得是交易号
    // 请本人在钱包里确认，拿回交易号。tx 里 gas 和 gasPrice 都要写好：缺一样的话，有的钱包会报错，wallets.js 会隔一会儿自己补上再弹一次，那时人可能已经离开了
    F.ask = function (me, tx, say, how) {
      var w = A.wallet.get();
      F.same(me);
      return astray(w).then(function (off) {   // 有的钱包不理交易里写的链编号，停在别的链上就会发到别的链去，白付那边的矿工费：弹之前先看一眼
        F.same(me);
        if (off) throw { say: T("钱包现在停在别的链上，没有请钱包确认，没花钱。请再点一次。"), kind: "bad" };
        tx.chainId = "0x1a3a"; tx.from = me.a;   // 写明 Anubis 链（6714）
        me.ask = true; F.say(me, say);
        return how ? how(tx) : A.wallets.ask(w, { method: "eth_sendTransaction", params: [tx] });
      }).then(function (h) {
        if (!/^0x[0-9a-f]{64}$/i.test(String(h))) throw { say: T("钱包没有给出交易号，不知道发出去没有。先到钱包记录里看一眼，再决定要不要重来。"), kind: "bad" };
        return String(h);
      });
    };
    // 上面那一步 → 等上链 → 回执
    F.send = function (me, tx, say) {
      return F.ask(me, tx, say).then(function (h) {
        var open = true;
        me.tx = h;
        F.say(me, T("已经发出去了，等链上确认，一般几秒钟。关掉或者刷新这一页都没关系。"));
        // 一分钟还没结果就把按钮放开：在钱包里点过「加速 / 取消」的话，这个交易号永远查不到。结果晚来了照样会写上
        setTimeout(function () { if (open && me.on) { me.on = false; F.say(me, T("一分钟了还没等到结果。在钱包里点过「加速」或「取消」的，以钱包记录为准。要重来的话再点一次按钮。")); } }, 60000);
        return receipt(me.tx).then(function (r) { open = false; return r; });
      });
    };

    // 人在别的页面时换钱包，power.js 不会转告，所以再直接听 wallets.js 的：换走过就作废，换回来也算
    A.wallets.onAccounts(function (a) { var r = F.run; if (r && r.on && !r.ask && String((a && a[0]) || "").toLowerCase() !== r.a) r.other = true; });

    // 等到 t 那一刻，而且人在（停在这一页、这一栏，页面在前台），才往下走。人不在就接着等；换了钱包、点了取消的马上停；过了开场 1 秒的不管什么原因都算没赶上。本机的两个钟对不上就重新对时，对上了才放行
    function until(me, t) {
      return new Promise(function (ok, no) {
        (function tick() {
          var here = !document.hidden, ms;
          if (me.ask) return;   // 钱包已经弹了，不用再看着
          try { F.same(me); } catch (e) { if (!e.gone) { no(e); return; } here = false; }
          if (now() > me.t + 1000) { no({ late: true, say: here ? T("这一场没赶上，没有弹钱包，没花钱。请再约一场。") : T("到点的时候页面没在前台（锁屏或切走了），没有弹钱包，没花钱。请再约一场。") }); return; }
          if (window.AIL_WALLET) window.AIL_WALLET.t = Date.now();   // 约着的时候，别让「自动换新版」把页面刷掉
          ms = t - now();
          if (jumped()) resync(); else if (ms <= 0 && here) { ok(); return; }
          setTimeout(tick, ms > 0 ? Math.min(ms, 200) : 200);
        })();
      });
    }

    F.clock = function () { return sync().then(now); };   // 服务器现在几点

    // 约一场：t = 开场那一刻；p = 点按钮的时候按那一刻试跑好的 {tx, …}；plan(a, t) = 再试跑一次，过不了就抛原因。
    // 开场前 25 秒起，人在就从头再核一遍（切链、对时、试跑），核对成了才在开场前 1.5 秒弹钱包；只弹这一次
    // slow = 钱包弹出来以后迟迟没点的，开场几毫秒后提醒什么话；不写就按「几秒钟抢完」的说
    F.book = function (me, t, p, plan, slow) {
      F.same(me);
      var lock = null, clock = setInterval(function () {
        if (F.run !== me || !me.on) {   // 这一场有结果了，或者一分钟没结果放开了：倒计时收掉，不再管屏幕亮不亮
          clearInterval(clock); if (lock) lock.then(function (l) { return l.release(); }).catch(function () {});
          return;
        }
        var el = document.getElementById(pane + "-cd"); if (el) el.textContent = jumped() ? "--:--" : left(t - now());
      }, 200);
      function again() {
        return until(me, t - 25000).then(function () { return F.ready(me); }).then(sync).then(function () { F.same(me); return plan(me.a, t); }).then(function (x) { F.same(me); me.plan = x; F.say(me, ""); }).catch(function (e) {
          if (e && (e.kind === "bad" || e.gone)) return wait(1000).then(again);   // 网络卡了没读到、核对到一半人离开了的，隔 1 秒从头再来；一直不成的，过了开场由下面那个 until 收掉
          throw e;
        });
      }
      try { lock = navigator.wakeLock.request("screen"); lock.catch(function () {}); } catch (e) {}   // 能让屏幕别熄就别熄；手机不支持就算了
      me.t = t; me.plan = p; F.say(me, "");
      return Promise.race([until(me, Infinity), (now() < t - 25000 ? again() : Promise.resolve()).then(function () { return until(me, t - 1500); }).then(function () {   // 离开场不到 25 秒才约的，刚核对过，不用再核一遍
        slow = slow || { ms: 7000, say: T("已经过了好几秒，这一场多半来不及了。钱包要是还开着，点「拒绝」就行，不花钱。") };
        setTimeout(function () { if (me.on && !me.tx) F.say(me, slow.say); }, t + slow.ms - now());
        return F.send(me, me.plan.tx, T("钱包弹出来了，马上点「确认」！"));
      })]);   // 前面那个 until 一直看着：点了取消、换了钱包、错过了开场的，哪怕正卡在等客户同意切链，也马上停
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
  // 这个钱包是不是正等着哪个手点的助手到点弹钱包（不管在哪一栏约的）
  A.flow.waiting = function (a) { return all.some(function (f) { var r = f.run; return !!(r && r.on && r.t && !r.ask && r.a === a); }); };
})();
