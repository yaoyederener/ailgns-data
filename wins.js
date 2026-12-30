// 战绩条：「抢算力」那几栏最上面各有一条，写帮客户抢到几笔、一共多少、最近一场多少，连着的钱包自己抢到过的也写上
// 站长 2026-12-30：「在抢算力的下面，每个板块抢成功了，中了多少，都统计高亮告诉客户」。数字从链上来（/api/wins），一笔都没有的那一栏不显示
(function () {
  "use strict";
  var A = window.AIL; if (!A) return;
  function T(s) { try { return window.AIL_LANG_T ? window.AIL_LANG_T(s) : s; } catch (e) { return s; } }
  var KEY = "ail:wins", D = null, tab = "", me = "", mine = "", asked = 0, busy = false;   // D：上次拿到的；mine：D 里「你自己」那几个数是哪个钱包的
  var DAY = 86400000, BJ = 28800000;
  try { D = JSON.parse(localStorage.getItem(KEY)); } catch (e) {}   // 先画上次的，再悄悄换成新的，不让客户等
  function num(n) { return Math.floor(n).toLocaleString("en-US"); }
  function when(k, t) {   // 那一场是几点（北京时间）
    var d = t + BJ + (k === "burn" ? 11 * 3600000 + 59 * 60000 : 0), s = new Date(d).toISOString(), today = Math.floor((Date.now() + BJ) / DAY) === Math.floor(d / DAY);
    return (today ? T("今天") : s.slice(5, 10)) + " " + s.slice(11, 16);
  }
  function html() {
    var d = D && D[tab], bond = tab === "bond", unit = bond ? "LGNS" : T("算力");
    if (!d || !d.n) return "";
    return '<b>' + (bond ? T("已帮客户领到") : T("已帮客户抢到")) + '</b>' +
      '<div class="pwn-n"><strong>' + num(d.v) + '</strong><span>' + unit + '</span><span>' + T("共 {n} 笔").replace("{n}", '<strong>' + num(d.n) + '</strong>') + '</span></div>' +
      '<p>' + T("最近一场 {t}：{n} 笔，{v}").replace("{t}", when(tab, d.t)).replace("{n}", num(d.ln)).replace("{v}", num(d.lv) + " " + unit) + '</p>' +
      (d.mn && mine === me ? '<p class="me">' + T("你自己 {n} 笔，{v}").replace("{n}", num(d.mn)).replace("{v}", num(d.mv) + " " + unit) + '</p>' : '');
  }
  function paint() {
    var b = document.getElementById("pw-wins"), h = html();
    if (b && b._h !== h) { b._h = h; b.innerHTML = h; b.hidden = !h; }
  }
  function load() {
    var a = me; if (busy) return; busy = true; asked = Date.now();
    fetch("/api/wins" + (a ? "?a=" + a : ""), { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (!j || j.error) return; D = j; mine = a;
      var pub = {}; Object.keys(j).forEach(function (k) { pub[k] = Object.assign({}, j[k], { mn: 0, mv: 0 }); });
      try { localStorage.setItem(KEY, JSON.stringify(pub)); } catch (e) {}
    }).catch(function () {}).then(function () { busy = false; paint(); if (me !== a) load(); });
  }
  // 打开页面、换一栏、换钱包、每 15 秒都会来叫一次；一分钟最多问一次后台，换了钱包马上问
  A.wins = function (t, a) {
    var other = (a || "") !== me; tab = t; me = a || ""; paint();
    if (other || Date.now() - asked > 60000) load();
  };
})();
