// ⏳ 高亮倒计时（站长 2026-12-30：「我喜欢用高亮的倒计时，制造紧迫感…你以后设计先用这个设计，滴答滴答倒计时多好」）
// 翻牌式：每秒翻一下；平时紫色，最后 5 分钟橙色，最后 1 分钟红色、每秒跳一下；到点写「开抢！」，几秒后接着数下一场。
// 只给真的到点的事用。哪一页要用，就在那一块最前面放 AIL.countdown("hour"、"burn"、"zero"、"eight" 或 "lp2", 发车毫秒)，数字自己会走；加新的一种，只要在 NEXT 里写下一次是几点。
(function () {
  "use strict";
  var A = window.AIL; if (!A) return;
  function T(s) { try { return window.AIL_LANG_T ? window.AIL_LANG_T(s) : s; } catch (e) { return s; } }
  var HOUR = 3600000, DAY = 24 * HOUR, BJ = 8 * HOUR, off = 0, got = 0, timer = null, busy = false;
  var NEXT = {
    hour: function (n) { return (Math.floor(n / HOUR) + 1) * HOUR; },                                                        // 每个整点
    burn: function (n) { var t = Math.floor((n + BJ) / DAY) * DAY - BJ + 11 * HOUR + 59 * 60000; return t > n ? t : t + DAY; },  // 每天北京时间 11:59
    zero: function (n) { return (Math.floor((n + BJ) / DAY) + 1) * DAY - BJ; },                                               // 每天北京时间 0 点
    eight: function (n) { return (Math.floor(n / DAY) + 1) * DAY; },                                                          // 每天北京时间 8 点（抢大 G）
    lp2: function (n, box) { return Number(box.getAttribute("data-at")); }                                                    // LP 拼车 V2：发车时间由那一页给
  };
  function two(n) { return (n < 10 ? "0" : "") + n; }
  // 按服务器的钟走，不信手机的钟：手机快慢几十秒的不少
  function sync() {
    if (busy || Date.now() - got < 600000) return; busy = true;
    var p = performance.now();
    fetch("/api/now?x=" + Math.random(), { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (j) {
      var w = performance.now() - p, n = Number(j && j.now);
      if (n > 1.7e12 && w < 2000) { off = n + w / 2 - Date.now(); got = Date.now(); }
    }).catch(function () {}).then(function () { busy = false; });
  }
  function tile(e, v) {   // 一张牌：上半张翻下来，下半张接着翻
    var o = e._v; if (o === v) return; e._v = v;
    e.innerHTML = '<i class="u"><u>' + v + '</u></i><i class="d"><u>' + (o === undefined ? v : o) + '</u></i>' + (o === undefined ? "" : '<i class="u f"><u>' + o + '</u></i><i class="d f"><u>' + v + '</u></i>');
  }
  function face(box, n) {
    var car = box.getAttribute("data-cd") === "lp2", at = NEXT[box.getAttribute("data-cd")], next = at(n, box), past = n - at(n - 6000, box), go = past >= 0, s = go ? 0 : Math.ceil((next - n) / 1000);
    var h = Math.floor(s / 3600), dd = car ? Math.floor(h / 24) : 0, txt = (dd ? two(dd) + two(h % 24) : h ? two(h) : "") + two(Math.floor(s / 60) % 60) + two(s % 60), st = go || s <= 60 ? "red" : s <= 300 ? "hot" : "", grid = box.lastChild;
    if (box._n !== txt.length) {
      box._n = txt.length; grid.innerHTML = (dd ? ["天", "时", "分", "秒"] : h ? ["时", "分", "秒"] : ["分", "秒"]).map(function (u) { return '<span class="tkc-p"><b><span></span><span></span></b><em>' + T(u) + '</em></span>'; }).join('<span class="tkc-c"></span>');
    }
    box.className = "tkc" + (h ? " long" : "") + (dd ? " xl" : "") + (st ? " " + st : "") + (st === "red" && !go ? " k" + s % 2 : "");
    box.firstChild.innerHTML = '<b>' + (go ? T(car ? "发车！" : "开抢！") : st === "red" ? T(car ? "马上发车" : "马上开抢") : T(car ? "离下一班发车" : "离下一场开抢")) + '</b><span>' + T("北京时间 {t}").replace("{t}", new Date((go ? n - past : next) + BJ).toISOString().slice(car ? 5 : 11, 16).replace("T", " ")) + '</span>';
    [].forEach.call(grid.querySelectorAll("b > span"), function (e, i) { tile(e, txt.charAt(i)); });
  }
  function run() {
    clearTimeout(timer); timer = null;
    var L = document.querySelectorAll(".tkc"), n = Date.now() + off;
    if (!L.length || document.hidden) return;
    [].forEach.call(L, function (x) { if (x.offsetParent) try { face(x, n); } catch (e) {} });
    sync(); timer = setTimeout(run, 1003 - n % 1000);   // 每到整秒跳一下
  }
  document.addEventListener("visibilitychange", function () { if (!document.hidden) run(); });
  A.countdown = function (kind, at) { setTimeout(run, 0); return '<div class="tkc" data-cd="' + kind + '"' + (at ? ' data-at="' + at + '"' : "") + ' role="timer"><div class="tkc-h"></div><div class="tkc-g"></div></div>'; };
  A.countdown.run = run;   // 刚重画过的，马上把数字填上，不闪一下空的
})();
