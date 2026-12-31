// 🛡 防转错（站长 2026-11-30：「为防止客户转错地址，全站隐藏一下别人的地址，只保留我们可控的地址。转错给我们，我们可以退，转给别人就拿不回来」）
//   起因：工单 #433，客户把 3,683 DAI 转进了做市机器人的地址（是我们的，退回去了）；要是转进的是别人的地址，就拿不回来了。
//   规矩：网站上能看到、能复制的「完整」钱包地址只留三种——
//     ① 我们自己的钱包：lib/addresses.js 里 k: "wallet" 的那些（团队、奖池、机器人、合伙人钱包；旧的 / 停用的不算）；
//     ② 代币合约（lib/addresses.js 的 TOKENS：AiLGNS / DAI / LGNS）：客户要用它添加代币、查行情；
//        ①② 在 build 时写进 core.js 开头的 window.AIL_OURS（和这个文件在同一个包里，不会出现「名单没下载下来」）；
//     ③ 客户自己现在连着的钱包。
//   其余地址（别的客户、第三方程序、交易所、DEX 池子、我们的托管合约——托管合约没有管理员，币转进去谁也取不出来）：
//     页面上只显示缩写 0x1234…abcd（悬停提示也一样），复制按钮不显示，硬要复制单个地址时拦下来并说明原因。点地址照样能进账本（链接里还是完整地址）。
//   不管的地方：
//     · 站长自己用的页面（工单后台、待办、通知、数据面板、全站订单、部署合约……）：退款、补偿、部署要用完整地址；
//     · 页面上特意标了 data-addrguard-skip 的块（K 线页的合约地址、发币页新币的合约地址），和钱包不弹框时页面里的确认框（#ask-tip）：
//       转赠、帮别人注册之前，客户要看清楚完整的收款地址再点确认（防地址投毒：坏人专门撞前 4 位、后 4 位）。这些块里的地址也能复制。
//   只拦「单独一个地址」的复制；导出团队名单这类一次复制好几行的不拦（粘到钱包的收款栏里也用不了）。
//   缩写用自己的写法、不登记到 A.shorts：不会让 scan.js 为这些地址多查一遍域名（以前这些地方显示完整地址，本来也不换名字）。
(function () {
  "use strict";
  var OURS = {}, oursSrc = null;
  function ours() {
    var l = window.AIL_OURS || [];
    if (l !== oursSrc) { oursSrc = l; OURS = {}; for (var i = 0; i < l.length; i++) OURS[String(l[i]).toLowerCase()] = 1; }
    return OURS;
  }
  var RT = {}; // 页面上特意放出来的地址（data-addrguard-skip 块里的）：允许复制，但别处照样缩写
  var ADMIN = /^#\/(feedback\/admin|lp2\/admin|videos\/admin|posters\/admin|rescue\/admin|rescue|partner|settle|notify|todo|ops|arb|orders|med|[a-z]+\/deploy)(\/|\?|$)/;
  function A() { return window.AIL || {}; }
  function admin() { return ADMIN.test(location.hash || ""); }
  // 客户自己连着的钱包：钱包模块（wallets.js）记下的、OTC 模块的、钱包浏览器自己报的，哪个有都算
  function mine(a) {
    try {
      var x = A(), w = x.wallets, k = x.otcKit, e = window.ethereum;
      if (w && w.account && w.account() === a) return true;
      if (k && k.account && String(k.account() || "").toLowerCase() === a) return true;
      if (e && typeof e.selectedAddress === "string" && e.selectedAddress.toLowerCase() === a) return true;
    } catch (er) { /* 读不到就当不是 */ }
    return false;
  }
  function ok(a) { a = String(a || "").toLowerCase(); return !!ours()[a] || mine(a) || admin(); }
  function short(a) { return a.slice(0, 6) + "…" + a.slice(-4); }
  // 完整地址：0x + 40 位十六进制，前后都不能紧挨着字母数字（交易哈希是 64 位，不会被当成地址）。不用「后行断言」，老苹果手机不认
  var RE = /(^|[^0-9a-zA-Z])(0x[0-9a-fA-F]{40})(?![0-9a-zA-Z])/g, ONE = /^\s*(0x[0-9a-fA-F]{40})\s*$/, ALL = /0x[0-9a-fA-F]{40}/g;
  function fix(s) {
    if (!s || s.length < 42 || s.indexOf("0x") < 0 || admin()) return s;
    return s.replace(RE, function (m, pre, a) { return ok(a) ? m : pre + short(a); });
  }
  var SKIP = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, INPUT: 1, SELECT: 1, OPTION: 1, NOSCRIPT: 1, TEMPLATE: 1 };
  function free(el) { return el.id === "ask-tip" || (el.hasAttribute && el.hasAttribute("data-addrguard-skip")); }
  // 特意放出来的块：把里面的地址记下来（允许复制），整块不改
  function harvest(el) {
    var s = el.textContent || "", m, i, at;
    ALL.lastIndex = 0; while ((m = ALL.exec(s))) RT[m[0].toLowerCase()] = 1;
    try { at = [el].concat(Array.prototype.slice.call(el.querySelectorAll("*"))); } catch (e) { at = [el]; }
    for (i = 0; i < at.length; i++) ["data-ca", "data-cp", "data-copy"].forEach(function (k) { var v = at[i].getAttribute && at[i].getAttribute(k); if (v && ONE.test(v)) RT[v.trim().toLowerCase()] = 1; });
  }
  function skipped(el) {
    for (; el && el.nodeType === 1; el = el.parentNode) {
      if (SKIP[el.tagName] || el.isContentEditable || (el.classList && el.classList.contains("dw"))) return true;
      if (free(el)) { harvest(el); return true; }
    }
    return false;
  }
  function text(t) {
    var s = t.nodeValue; if (!s || s.length < 42 || s.indexOf("0x") < 0) return;
    var r = fix(s); if (r !== s) t.nodeValue = r;
  }
  var ATTRS = ["title", "aria-label"], CP = ["data-cp", "data-ca", "data-copy", "data-a"], COPYW = /复制|複製|copy|복사|📋/i;
  function attrs(el) {
    var i, v, r, m;
    for (i = 0; i < ATTRS.length; i++) {
      v = el.getAttribute(ATTRS[i]);
      if (v && v.length >= 42 && v.indexOf("0x") > -1) { r = fix(v); if (r !== v) el.setAttribute(ATTRS[i], r); }
    }
    if (el.tagName === "BUTTON") btn(el);
  }
  // 复制按钮：要复制的是别人的单个地址 → 不显示（点了也复制不了，显示出来反而让人以为坏了）；后来变成能显示的（客户连上了自己的钱包）→ 放出来
  function btn(el) {
    if (admin()) return;
    var hide = false;
    for (var i = 0; i < CP.length && !hide; i++) {
      var v = el.getAttribute(CP[i]), m = v && ONE.exec(v);
      if (m && !ok(m[1]) && COPYW.test(el.textContent || "")) hide = true;
    }
    if (hide && !el.hasAttribute("data-addrguard")) { el.setAttribute("data-addrguard", el.style.display || "-"); el.style.display = "none"; }
    else if (!hide && el.hasAttribute("data-addrguard")) { var d = el.getAttribute("data-addrguard"); el.style.display = d === "-" ? "" : d; el.removeAttribute("data-addrguard"); }
  }
  var FILTER = { acceptNode: function (x) { if (x.nodeType !== 1) return 1; if (SKIP[x.tagName] || (x.classList && x.classList.contains("dw"))) return 2; if (free(x)) { harvest(x); return 2; } return 1; } }; // 2 = 整块跳过，1 = 要
  function walk(n) {
    if (!n || !n.isConnected) return;
    if (n.nodeType === 3) { if (!skipped(n.parentNode)) { text(n); if (n.parentNode && n.parentNode.tagName === "BUTTON") btn(n.parentNode); } return; }
    if (n.nodeType !== 1 || SKIP[n.tagName] || skipped(n)) return;
    attrs(n);
    var w = document.createTreeWalker(n, 5, FILTER, false), x; // 5 = 元素 + 文字
    while ((x = w.nextNode())) { if (x.nodeType === 3) text(x); else attrs(x); }
  }
  try {
    new MutationObserver(function (ms) {
      for (var i = 0; i < ms.length; i++) {
        var m = ms[i], t = m.target;
        if (t && !t.isConnected) continue;
        if (m.type === "characterData") { if (!skipped(t.parentNode)) { text(t); if (t.parentNode && t.parentNode.tagName === "BUTTON") btn(t.parentNode); } }
        else if (m.type === "attributes") { if (t.nodeType === 1 && !skipped(t)) attrs(t); }
        else { for (var j = 0; j < m.addedNodes.length; j++) walk(m.addedNodes[j]); if (t.tagName === "BUTTON" && !skipped(t)) btn(t); }
      }
    }).observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS.concat(CP) });
    if (document.body) walk(document.body); else document.addEventListener("DOMContentLoaded", function () { walk(document.body); });
  } catch (e) { /* 老浏览器没有 MutationObserver：只剩下面的复制拦截 */ }
  // 客户连上 / 换了钱包：被藏起来的复制按钮重新判断一次（wallets.js 拿到地址时调用）
  function refresh() { try { Array.prototype.forEach.call(document.querySelectorAll("button[data-addrguard]"), btn); } catch (e) { /* 忽略 */ } }

  // ---------- 复制拦截：复制的内容只是别人的一个地址 → 不让复制，提示原因 ----------
  var MSG = "为防转错，别人的钱包地址不能复制。";
  var tip = null, tipT = 0;
  function warn() {
    try {
      if (!tip) { tip = document.createElement("div"); tip.className = "addr-guard-tip"; tip.setAttribute("role", "status"); document.body.appendChild(tip); }
      tip.textContent = MSG; tip.classList.add("on"); clearTimeout(tipT);
      tipT = setTimeout(function () { tip.classList.remove("on"); }, 4200);
    } catch (e) { /* 提示不出来也照样拦 */ }
  }
  function blocked(t) {
    var m = !admin() && ONE.exec(String(t == null ? "" : t));
    if (!m) return false;
    var a = m[1].toLowerCase();
    return !ok(a) && !RT[a];
  }
  // 各处复制按钮都是「先用剪贴板接口，不行再用老办法（藏一个输入框选中后复制），再不行弹框让人长按」：刚拦下的那个地址，三条路都拦；别的内容照常
  var lastText = "", lastAt = 0;
  function same(t) { return Date.now() - lastAt < 2000 && !!t && String(t).trim().toLowerCase() === lastText; }
  function mark(t) { lastText = String(t).trim().toLowerCase(); lastAt = Date.now(); warn(); }
  function selectedText() {
    var t = "";
    try {
      var ae = document.activeElement, tas, i, x;
      if (ae && (ae.tagName === "TEXTAREA" || ae.tagName === "INPUT") && typeof ae.selectionStart === "number" && ae.selectionStart !== ae.selectionEnd) return ae.value.slice(ae.selectionStart, ae.selectionEnd);
      if (window.getSelection) t = String(window.getSelection());
      if (!t) { tas = document.getElementsByTagName("textarea"); for (i = 0; i < tas.length && !t; i++) { x = tas[i]; if (x.selectionStart !== x.selectionEnd) t = x.value.slice(x.selectionStart, x.selectionEnd); } } // 藏起来的复制用输入框：页面上没有别的选中时才看
    } catch (e) { /* 读不到选中的字就不管 */ }
    return t;
  }
  try {
    var C = navigator.clipboard;
    if (C && C.writeText) {
      var orig = C.writeText;
      C.writeText = function (t) { if (blocked(t)) { mark(t); return Promise.reject(new Error("ADDR_GUARD")); } return orig.call(C, t); };
    }
  } catch (e) { /* 改不了就只靠下面两道 */ }
  try {
    var ex = document.execCommand;
    document.execCommand = function (cmd) {
      if (String(cmd).toLowerCase() === "copy") { var s = selectedText(); if (same(s) || blocked(s)) { mark(s); return false; } }
      return ex.apply(document, arguments);
    };
  } catch (e) { /* 改不了就只靠 copy 事件 */ }
  try {
    var pr = window.prompt;
    window.prompt = function (msg, def) { if ((blocked(def) && COPYW.test(String(msg || ""))) || same(def)) { mark(def); return null; } return pr.apply(window, arguments); }; // 只拦「长按复制」这种弹框；让客户填地址的弹框不拦
  } catch (e) { /* 忽略 */ }
  document.addEventListener("copy", function (e) {
    var s = selectedText();
    if (blocked(s)) { e.preventDefault(); try { if (e.clipboardData) e.clipboardData.setData("text/plain", ""); } catch (x) { /* 忽略 */ } mark(s); }
  }, true);

  var X = window.AIL = window.AIL || {};
  X.addrOK = ok; // 这个地址能不能完整显示 / 复制
  X.addrShow = function (a) { return ok(a) ? a : short(a); };
  X.addrCopyBlocked = blocked; // 复制前问一句：true = 别人的单个地址，别复制
  X.addrGuardWarn = warn;
  X.addrGuardRefresh = refresh;
})();
