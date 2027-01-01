// 试验页脚本（站长 2026-12-29「先做实验页」）：查一个钱包能不能「现在点确认、晚点再发出去」。
// 顺序：连钱包 → 试「只签名」→（不行再）把 Anubis 的节点换成试验节点 → 发一笔 0 DAI 给自己 → 看压没压住 → 放出去 → 节点换回去。
// 每一步的结果自动记在 /api/hold/<链接口令>，不用截图。只在这一页用，不进主站的包。
(function () {
  "use strict";
  var K = (/[?&]k=([a-z0-9]{8,40})/.exec(location.search) || /^#([a-z0-9]{8,40})$/.exec(location.hash) || [])[1] || "";
  var API = "/api/hold/" + K, NODE = location.origin + "/api/hold/" + K, OFFICIAL = "https://rpc.anubispace.org", PRIV = "https://rpc.ailgns.dev";
  var MARK = "0x61696c676e732d74657374", PT = "0x000000000000000000000000000000000000a119", PD = "0x61696c67", HOLD = "0x61696c676e732d686f6c64", PRIVRES = "0x61696c676e732d70726976";
  var KEY = "ail_autotest", box = document.getElementById("app"), eth = null, busy = "", say = "", poll = 0, skip = null, noWal = false;
  var S = load();
  function load() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function low(x) { return String(x || "").toLowerCase(); }
  function lim(p, ms, why) { return Promise.race([p, wait(ms).then(function () { var e = new Error(why || "没有反应"); e.late = 1; throw e; })]); }
  function post(o) { return fetch(API, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(o) }).then(function (r) { return r.json(); }); }
  function log(e, v, net) { return post({ act: "ev", addr: S.a || "", e: e, v: v, net: net ? 1 : 0 }).catch(function () {}); }
  function err(e) { var m = e && (e.message || (e.data && e.data.message)) || String(e); return (e && e.code !== undefined ? e.code + " " : "") + String(m).slice(0, 160); }
  function no(e) { return !!e && (e.code === 4001 || /reject|denied|cancel|拒绝|取消/i.test(String(e.message || ""))); }
  function kind() {
    var u = navigator.userAgent, w = window;
    if (/DeBox/i.test(u) || w.deboxWallet || (eth && eth.isDeBox)) return "DeBox";
    if (w.okxwallet || /OKApp|OKEx/i.test(u) || (eth && (eth.isOkxWallet || eth.isOKExWallet))) return "欧易";
    if (/TokenPocket/i.test(u) || (eth && eth.isTokenPocket)) return "TP";
    if (/BitKeep|Bitget/i.test(u) || w.bitkeep) return "Bitget";
    if (/imToken/i.test(u)) return "imToken";
    if (eth && eth.isMetaMask) return "MetaMask";
    return "其他";
  }
  function provider() { return window.ethereum || window.okxwallet || window.deboxWallet || null; }
  function find() { // 有的钱包晚一点才放进来，最多等 3 秒
    var n = 0;
    return new Promise(function (res) { (function go() { var p = provider(); if (p && p.request || n++ > 15) res(p && p.request ? p : null); else setTimeout(go, 200); })(); });
  }
  function ask(m, p) { return eth.request(p === undefined ? { method: m } : { method: m, params: p }); }
  // 钱包现在连的是哪个节点：hold 试验节点 / priv 本站私人节点 / other 别的 / unknown 没问到
  function which() { return lim(ask("eth_call", [{ to: PT, data: PD }, "latest"]), 8000).then(function (r) { r = low(r); return r === HOLD ? "hold" : r === PRIVRES ? "priv" : "other"; }, function () { return "unknown"; }); }
  function chain() { return lim(ask("eth_chainId"), 6000).then(function (c) { return typeof c === "string" ? parseInt(c, 16) : Number(c); }, function () { return 0; }); }
  function toAnubis(url) {
    return chain().then(function (c) {
      if (c === 6714) return true;
      return ask("wallet_switchEthereumChain", [{ chainId: "0x1a3a" }]).catch(function (e) {
        if (no(e)) throw e;
        return ask("wallet_addEthereumChain", [net(url || OFFICIAL)]);
      }).then(function () { return wait(500); }).then(chain).then(function (x) { if (x !== 6714) throw new Error("请先在钱包里切到 Anubis 网络，再点一次"); return true; });
    });
  }
  function net(url, bare) { var o = { chainId: "0x1a3a", chainName: "Anubis", nativeCurrency: { name: "DAI", symbol: "DAI", decimals: 18 }, rpcUrls: [url] }; if (!bare) o.blockExplorerUrls = ["https://ailgns.dev"]; return o; }
  function tx(nonce) { var o = { from: S.a, to: S.a, value: "0x0", data: MARK, gas: "0x9c40", gasPrice: "0x4a817c800" }; if (nonce !== undefined) { o.nonce = nonce; o.chainId = "0x1a3a"; } return o; } // 20 gwei，最多 0.0008 DAI

  // ---------- 每一步 ----------
  function run(name, f) {
    if (busy) return; busy = name; say = ""; draw();
    Promise.resolve().then(f).catch(function (e) { say = no(e) ? "你在钱包里点了取消，想继续就再点一次。" : "没成：" + err(e).replace(/^-?\d+ /, ""); log(name + "没成", err(e)); }).then(function () { busy = ""; save(); draw(); });
  }
  function start() {
    run("连钱包", function () {
      return find().then(function (p) {
        if (!p) throw new Error("这里没有钱包。请在 TP、欧易或 DeBox 钱包自带的浏览器里打开这个网址");
        eth = p; return ask("eth_requestAccounts");
      }).then(function (l) {
        var a = low(l && l[0]); if (!/^0x[0-9a-f]{40}$/.test(a)) throw new Error("没拿到钱包地址");
        if (S.a && S.a !== a) S = {}; S.a = a; S.kind = kind(); S.t0 = S.t0 || Date.now(); return toAnubis();
      }).then(which).then(function (w) {
        if (!S.prev) S.prev = w === "priv" ? "priv" : "official";
        save(); return log("开始", S.kind + " · 原来的节点 " + w + " · " + navigator.userAgent, 1);
      }).then(signOnly);
    });
  }
  // TP 自己的接口（官方工具包 tp-js-sdk 里有 signEthTransaction：只签名、不发，签好的交给网页。2021 年以后说明书不写了，行不行要真机试）
  function tpCall(name, params, ms) {
    return new Promise(function (res, rej) {
      var cb = "tp_callback_" + Date.now() + Math.floor(Math.random() * 100000), h = window.webkit && window.webkit.messageHandlers, t, x = params ? JSON.stringify(params) : "";
      function end() { clearTimeout(t); try { delete window[cb]; } catch (e) { window[cb] = undefined; } }
      window[cb] = function (r) { end(); try { res(typeof r === "string" ? JSON.parse(r.replace(/[\r\n]/g, "")) : r); } catch (e) { rej(new Error("看不懂 TP 的回答 " + String(r).slice(0, 120))); } };
      t = setTimeout(function () { end(); var e = new Error("TP 没有回答"); e.late = 1; rej(e); }, ms);
      try {
        if (window.TPJSBrigeClient) window.TPJSBrigeClient.callMessage(name, x, cb);
        else if (h && h[name]) h[name].postMessage({ body: { params: x, callback: cb } });
        else throw new Error("这个版本的 TP 没有「" + name + "」");
      } catch (e) { end(); rej(e); }
    });
  }
  function tpSign() {
    var h = window.webkit && window.webkit.messageHandlers;
    return log("TP 接口", window.TPJSBrigeClient ? "安卓" : h && h.signEthTransaction ? "苹果，有只签名" : h && h.getNodeUrl ? "苹果，没有只签名" : "没看到").then(function () {
      return tpCall("getNodeUrl", { blockChainId: { ns: "ethereum", chainId: "6714" } }, 4000).then(function (r) { return log("TP 说现在的节点", JSON.stringify(r)); }, function (e) { return log("TP 说现在的节点", "没问到 " + err(e)); });
    }).then(function () {
      say = "正在试「只签名」。TP 弹出来，请点确认：给自己转 0 个 DAI。"; draw();
      return tpCall("signEthTransaction", { from: S.a, to: S.a, gasPrice: "20000000000", gasLimit: "40000", data: MARK, value: "0" }, 120000);
    }).then(function (r) {
      var raw = r && r.data, t; raw = String(raw && (raw.rawTransaction || raw.raw || raw.signedTransaction) || raw || "");
      if (raw && raw.slice(0, 2) !== "0x" && /^[0-9a-f]+$/i.test(raw)) raw = "0x" + raw;
      t = JSON.stringify(r).slice(0, 500);
      if (!r || r.result === false || !raw) { S.sign = /cancel|reject|denied|取消|拒绝/i.test(t) ? "cancel" : "no"; return log("TP 只签名", (S.sign === "cancel" ? "点了取消 " : "没给签好的内容 ") + t); }
      if (/^0x[0-9a-fA-F]{64}$/.test(raw)) { S.sign = "sent"; S.h1 = low(raw); S.t1 = Date.now(); return log("TP 只签名", "给回来的是交易号，可能直接发出去了 " + raw); }
      return post({ act: "sig", addr: S.a, raw: raw }).then(function (j) {
        if (j && j.ok) { S.sign = "ok"; S.h1 = j.h; S.node = "skip"; S.t1 = Date.now(); look(1); return log("TP 只签名", "支持 " + j.h); }
        S.sign = "no"; return log("TP 只签名", "签了，但用不了：" + (j && (j.error || j.msg) || "") + " " + t);
      });
    }).catch(function (e) { S.sign = no(e) ? "cancel" : "no"; return log("TP 只签名", (e && e.late ? "没反应 " : "不行 ") + err(e)); }).then(function () { if (S.sign === "sent") S.h1 = ""; say = ""; save(); });
  }
  // 只签名：钱包肯把签好的交易交给网页、自己不发，就连节点都不用换
  function signOnly() {
    if (S.sign) return;
    if (S.kind === "欧易") { S.sign = "no"; if (!S.node) S.node = "hand"; return log("只签名", "欧易跳过（它只会给文字签名）"); }
    if (S.kind === "TP") return tpSign();
    say = "正在试「只签名」。钱包要是弹出来，请点确认。"; draw();
    return lim(ask("eth_getTransactionCount", [S.a, "latest"]), 10000).then(function (n) {
      var out = new Promise(function (_, no2) { setTimeout(function () { if (busy && !S.sign) { skip = function () { var e = new Error("钱包没有弹出来"); e.late = 1; no2(e); }; draw(); } }, 6000); });
      return Promise.race([lim(ask("eth_signTransaction", [tx(n)]), 120000), out]);
    }).then(function (r) {
      var raw = typeof r === "string" ? r : r && (r.raw || r.rawTransaction || r.signedTransaction) || "";
      if (/^0x[0-9a-fA-F]{64}$/.test(raw)) { S.sign = "sent"; return log("只签名", "钱包直接发出去了 " + raw); }
      return post({ act: "sig", addr: S.a, raw: raw }).then(function (j) {
        if (j && j.ok) { S.sign = "ok"; S.h1 = j.h; S.node = "skip"; S.t1 = Date.now(); look(1); return log("只签名", "支持"); }
        S.sign = "no"; return log("只签名", "给回来的内容用不了 " + String(raw).slice(0, 80));
      });
    }).catch(function (e) { S.sign = no(e) ? "cancel" : "no"; return log("只签名", (no(e) ? "点了取消 " : e && e.late ? "钱包没反应 " : "不支持 ") + err(e)); }).then(function () { say = ""; skip = null; save(); });
  }
  function again() { S.sign = ""; run("再试只签名", function () { return need().then(signOnly); }); }
  function need() { return eth ? Promise.resolve() : find().then(function (p) { if (!p) throw new Error("没有钱包"); eth = p; return ask("eth_requestAccounts"); }).then(function (l) { var a = low(l && l[0]); if (a !== S.a) throw new Error("钱包现在是另一个地址，请切回开始时的那个（尾号 " + S.a.slice(-4) + "）"); }); }
  function change() {
    run("换节点", function () {
      return need().then(function () { return lim(ask("wallet_addEthereumChain", [net(NODE)]), 60000).catch(function (e) { if (no(e) || e.late) throw e; return lim(ask("wallet_addEthereumChain", [net(NODE, 1)]), 60000); }); })
        .then(function () { return log("一键换节点", "钱包没报错"); }, function (e) { if (no(e)) throw e; return log("一键换节点", "报错 " + err(e)); })
        .then(function () { return wait(800); }).then(function () { return toAnubis(NODE); }).then(which).then(function (w) {
          S.node = w === "hold" ? "ok" : "hand"; S.auto = w === "hold" ? 1 : 0; return log("换节点结果", w === "hold" ? "自动换好了" : "没自动换，要手动（现在是 " + w + "）");
        });
    });
  }
  function checked() {
    run("查节点", function () {
      return need().then(which).then(function (w) {
        if (w === "hold") { S.node = "ok"; return log("换节点结果", S.auto ? "好了" : "手动换好了"); }
        if (w === "unknown") S.mute = (S.mute || 0) + 1; // 只有钱包答不上来时才让人跳过这一步；答得上来就说明真没换
        say = w === "unknown" ? "钱包没有回答，等几秒再点一次。" : "还没换过来，钱包现在连的是" + (w === "priv" ? "我们平常用的节点" : "官方的节点") + "。改完点了「确认」吗？点过了，多半是钱包还记着老的连接：关掉这一页，把钱包从手机后台划掉，重新打开，再进来点「我改好了」。"; return log("还没换过来", w);
      });
    });
  }
  function cant() { S.node = "cant"; save(); log("换节点结果", "这个钱包改不了"); draw(); }
  function sendOne(second) {
    run(second ? "再发一笔" : "发一笔", function () {
      return need().then(function () { return toAnubis(NODE); }).then(function () { say = "请在钱包里点确认。"; draw(); return lim(ask("eth_sendTransaction", [tx()]), 180000, "钱包 3 分钟没有回话").catch(function (e) { if (!e.late) throw e; return latest(second); }); }).then(function (h) { // 钱包给回来的交易号
        h = low(typeof h === "string" ? h : h && (h.hash || h.transactionHash)); say = ""; if (!/^0x[0-9a-f]{64}$/.test(h)) throw new Error("钱包没有给回交易号");
        if (second) S.h2 = h; else { S.h1 = h; S.t1 = Date.now(); }
        save(); log(second ? "钱包确认了第二笔" : "钱包确认了", h, 1); look(1);
      });
    });
  }
  // 钱包点了确认却一直不回话：看看节点那边是不是已经收到了
  function latest(second) { return fetch(API + "?addr=" + S.a + "&z=" + Math.random(), { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (j) { var x = (j.list || []).filter(function (y) { return y.st === "held" && y.src === "rpc" && y.h !== S.h1; })[0]; if (!x) throw new Error("钱包一直没有回话"); log("钱包没回话，节点已收到", x.h); return x.h; }); }
  // 看这笔在哪：节点收没收到、链上有没有
  function look(quick) {
    clearTimeout(poll); if (!S.a || !(S.h1 || S.h2)) return;
    var h = S.h2 || S.h1, n = 0;
    (function go() {
      fetch(API + "?addr=" + S.a + "&h=" + h + "&z=" + Math.random(), { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (j) {
        S.v = { list: j.list || [], other: j.other || null, t: Date.now() };
        var x = row(S.h1), tell = x.got + "/" + x.chain + "/" + x.st;
        if (S.told !== tell && x.chain >= 0) { S.told = tell; log("看到", (x.got ? "节点收到了，" : "节点没收到，") + "链上 " + ["没有", "在排队", "已成功", "失败"][x.chain] + (x.st ? "，状态 " + x.st : "")); }
        save(); if (!busy) draw();
      }).catch(function () {}).then(function () { n++; if (S.done) return; poll = setTimeout(go, quick && n < 20 ? 3000 : 15000); });
    })();
  }
  function row(h) { // 一笔交易现在的样子
    var v = S.v || {}, x = (v.list || []).filter(function (y) { return y.h === h; })[0], o = v.other && v.other.h === h ? v.other : null;
    return { got: !!x, st: x ? x.st : "", chain: x ? x.chain : o ? o.chain : -1, n: x ? x.n : null };
  }
  function seen(w) { S.seen = w; save(); log("钱包里显示", w + "（确认后 " + Math.round((Date.now() - (S.t1 || Date.now())) / 60000) + " 分钟）"); draw(); }
  function release() {
    run("放出去", function () {
      return post({ act: "go", addr: S.a }).then(function (j) {
        var l = (j && j.list) || [], bad = l.filter(function (x) { return !x.ok; });
        log("点了放出去", l.length + " 笔" + (bad.length ? "，没成 " + bad[0].error : ""));
        if (!l.length) { say = "没有压着的交易了。"; S.rel = 1; return; }
        if (bad.length) { say = "官方节点没收下：" + bad[0].error; return; }
        S.rel = 1; S.told = ""; look(1);
      });
    });
  }
  function back() {
    run("换回节点", function () {
      var u = S.prev === "priv" ? PRIV : OFFICIAL;
      return need().then(function () { return lim(ask("wallet_addEthereumChain", [net(u)]), 60000).catch(function (e) { if (no(e)) throw e; }); }).then(function () { return wait(800); }).then(which).then(function (w) {
        S.back = w === "hold" ? "hand" : w === "unknown" ? "" : "ok"; if (S.back === "ok") S.done = 1; if (!S.back) say = "钱包没有回答，等几秒再点一次。"; return log("换回节点", w === "hold" ? "没自动换回，要手动" : w);
      });
    });
  }
  function reset() { S = {}; save(); say = ""; clearTimeout(poll); draw(); window.scrollTo(0, 0); }
  function copy(t, b) {
    var ok = function () { b.textContent = "已复制"; setTimeout(function () { b.textContent = "复制地址"; }, 1500); };
    function old() { var i = document.createElement("textarea"); i.value = t; i.setAttribute("readonly", ""); i.style.cssText = "position:fixed;left:0;top:0;opacity:0"; document.body.appendChild(i); i.select(); i.setSelectionRange(0, 999); var y = false; try { y = document.execCommand("copy"); } catch (e) {} document.body.removeChild(i); if (y) ok(); else b.textContent = "复制不了，长按上面的网址"; }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(ok, old); else old();
  }

  // ---------- 画出来 ----------
  function el(t, txt, cls) { var x = document.createElement(t); if (txt !== undefined) x.textContent = txt; if (cls) x.className = cls; return x; }
  function btn(txt, f, cls, free) { var b = el("button", txt, cls); b.type = "button"; b.disabled = !!busy && !free; b.onclick = function () { f(b); }; return b; }
  function card(n, title, state) { var d = el("section", undefined, "st " + (state || "")), h = el("h2"); h.appendChild(el("i", n)); h.appendChild(el("span", title)); d.appendChild(h); box.appendChild(d); return d; }
  function steps(d, url) {
    var k = S.kind, l = k === "欧易" ? ["先点下面的「复制地址」", "回到欧易钱包首页，点左上角的九宫格图标，点「自定义网络」", "点 Anubis 那一条，把 RPC 网址换成刚复制的这个，点「确认」", "回到这一页，点「我改好了」"] :
      k === "TP" ? ["先点下面的「复制地址」", "回到 TP 首页「资产」，点左上角网络旁边的小圆点，点「添加自定义节点」。没有的话：底部「我的」→「使用设置」→「节点设置」→ 选 Anubis", "名称随便写，网址粘贴刚复制的这个，点「确定添加」，再在它前面打勾", "回到这一页，点「我改好了」"] :
      ["打开钱包的「设置」，找「网络」或「节点」，选 Anubis", "把节点网址（RPC）改成下面这个，保存", "关掉这一页，把钱包从手机后台划掉，重新打开再进来"];
    var o = el("ol"); l.forEach(function (x) { o.appendChild(el("li", x)); }); d.appendChild(o); d.appendChild(el("code", url)); d.appendChild(btn("复制地址", function (b) { copy(url, b); }, "b2"));
  }
  function draw() {
    box.textContent = ""; var d, r1 = row(S.h1), r2 = row(S.h2), done1 = !!S.sign, held = r1.st === "held";
    if (!K) { d = card("!", "这个网址不完整", "now"); d.appendChild(el("p", "请用技术人员给你的完整链接打开。")); return; }
    // 1 连钱包 + 只签名
    d = card("1", "连上钱包", done1 ? "" : "now");
    if (!done1) { d.appendChild(el("p", "请在 TP（或者欧易、DeBox）钱包自带的浏览器里打开这一页，再点开始。", "dim")); d.appendChild(btn(busy ? "请看钱包…" : "开始", start));
      if (skip) d.appendChild(btn("钱包没弹出来，跳过这一步", function () { var f = skip; skip = null; f(); }, "b2", 1));
      if (noWal && !busy) d.appendChild(btn("用欧易钱包打开", function () { location.href = "okx://wallet/dapp/url?dappUrl=" + encodeURIComponent(location.href); }, "b2")); }
    else {
      d.appendChild(el("p", "✅ " + S.kind + "，地址尾号 " + S.a.slice(-4), "ok"));
      d.appendChild(el("p", S.sign === "ok" ? "✅ 这个钱包能只签名，不用换节点，跳过第 2、3 步。" : S.sign === "sent" ? "「只签名」不行：钱包直接发出去了。" : S.sign === "cancel" ? "刚才点了取消，「只签名」没试成。" : "「只签名」这个钱包不支持，往下走。", S.sign === "ok" ? "ok" : "dim"));
      if (S.sign === "cancel" && !S.node) d.appendChild(btn("再试一次只签名", again, "b2"));
    }
    if (say) { var w = el("p", say, "bad"); if (/^(正在|请在钱包)/.test(say)) w.className = "dim"; }
    // 2 换节点
    var ready = S.node === "ok" || S.node === "skip";
    if (S.sign !== "ok") {
      d = card("2", "把节点换成试验节点", !done1 ? "off" : ready ? "" : "now");
      if (done1) {
        if (S.node === "ok") d.appendChild(el("p", "✅ 换好了" + (S.auto ? "（钱包自动换的）" : ""), "ok"));
        else if (S.node === "cant") { d.appendChild(el("p", "❌ 这个钱包改不了节点，试验到这里就结束了，结果已经记下。", "bad")); d.appendChild(btn("我找到了，再试试", function () { S.node = "hand"; save(); draw(); }, "b2")); }
        else if (S.node === "hand") { d.appendChild(el("p", S.kind === "欧易" ? "欧易不让网页帮忙换，要自己改一次：" : "钱包没有自动换，手动改一下：")); steps(d, NODE); d.appendChild(btn("我改好了，查一下", checked)); if (S.mute) d.appendChild(btn("我确定改好了，直接往下试", function () { S.node = "ok"; S.force = 1; save(); log("换节点结果", "查不到，但站长说改好了"); draw(); }, "b2")); d.appendChild(el("p", "进去只能删、不能改？那就删掉 Anubis，再点下面这个，钱包会重新加上。币不会少，自己加过的代币可能要重新添加才显示。", "dim")); d.appendChild(btn("我删掉了，重新加", change, "b2")); d.appendChild(btn("还是不行，这个钱包改不了", cant, "b2")); }
        else { d.appendChild(el("p", "点下面的按钮，钱包弹出来就点同意。试完会提醒你换回去。", "dim")); d.appendChild(btn("帮我换", change)); }
      }
      d = card("3", "发一笔 0 DAI 给自己", !ready ? "off" : S.h1 ? "" : "now");
      if (ready) { if (S.h1) d.appendChild(el("p", "✅ 钱包已经确认", "ok")); else d.appendChild(btn("发一笔", function () { sendOne(0); })); }
    }
    // 4 压没压住
    var go4 = !!S.h1 && ready;
    d = card("4", "看压没压住", !go4 ? "off" : S.rel ? "" : "now");
    if (go4) {
      if (S.rel) d.appendChild(el("p", "✅ 压住过，已经放出去了", "ok"));
      else if (held && r1.chain === 0) d.appendChild(el("p", "✅ 压住了！交易在我们这里，链上还没有。", "ok"));
      else if (held && r1.chain > 0) d.appendChild(el("p", "❌ 我们收到了，可钱包自己也发了一份，链上已经有了。", "bad"));
      else if (r1.st === "drop") d.appendChild(el("p", "第一笔被第二笔顶掉了。", "dim"));
      else if (!r1.got && r1.chain > 0) d.appendChild(el("p", "❌ 没压住：钱包没走我们的节点，自己直接发上链了。", "bad"));
      else if (!r1.got && r1.chain === 0 && Date.now() - (S.t1 || 0) > 60000) d.appendChild(el("p", "节点和链上都没看到这笔，钱包可能没发出来。", "bad"));
      else d.appendChild(el("p", "正在查，最多等 1 分钟…", "dim"));
      if ((held || r1.st === "drop") && !S.rel) {
        if (S.sign !== "ok") {
          d.appendChild(el("p", S.seen ? "钱包里显示：" + S.seen + "。过一会儿变了可以再点。" : "现在去钱包的交易记录里看一眼，这笔写着什么？再回来点一下："));
          var rw = el("div", undefined, "row"); ["处理中", "失败", "看不到"].forEach(function (x) { rw.appendChild(btn(x, function () { seen(x); }, S.seen === x ? "" : "b2")); }); d.appendChild(rw);
          if (!S.h2) d.appendChild(btn("再发一笔，看会不会卡住", function () { sendOne(1); }, "b2"));
          else if (r2.got) d.appendChild(el("p", r1.st === "drop" ? "第二笔用了同一个序号，把第一笔顶掉了。" : "✅ 第二笔排在第一笔后面，也压住了。", r1.st === "drop" ? "dim" : "ok"));
          else d.appendChild(el("p", r2.chain > 0 ? "第二笔没压住，直接上链了。" : "正在查第二笔…", "dim"));
        }
        d.appendChild(el("p", "想多压一会儿：先别往下点，隔几个小时再打开这一页。", "dim"));
      }
    }
    // 5 收尾
    var canGo = go4 && (held || r1.st === "drop"), rel = !!S.rel;
    d = card("5", "收尾", canGo || rel || (go4 && r1.chain > 0) ? "now" : "off");
    if (canGo && !rel) d.appendChild(btn("把压着的放出去", release));
    if (rel) { var f = r1.st === "drop" ? r2 : r1; d.appendChild(el("p", f.chain === 2 ? "✅ 放出去了，已经上链。" : f.chain === 3 ? "放出去了，链上显示失败。" : "放出去了，等上链…", f.chain === 2 ? "ok" : "dim")); }
    if ((rel || (go4 && r1.chain > 0 && !held)) && S.sign !== "ok") {
      if (S.back === "ok") d.appendChild(el("p", "✅ 节点已经换回去了。", "ok"));
      else if (S.back === "hand") { d.appendChild(el("p", "最后一步，自己改回去：")); steps(d, S.prev === "priv" ? PRIV : OFFICIAL); d.appendChild(btn("我改好了，查一下", back)); }
      else d.appendChild(btn("把节点换回去", back));
    }
    if (S.back === "ok" || (S.sign === "ok" && rel && r1.chain === 2)) { S.done = 1; d.appendChild(el("p", "试完了，结果已经自动记下，不用截图。", "ok")); }
    if (S.a) d.appendChild(btn("从头再试", reset, "b2"));
    if (w) { var c = box.querySelector(".now") || box.lastChild; c.appendChild(w); }
  }
  draw();
  if (!S.sign) find().then(function (p) { noWal = !p; if (noWal && !busy) draw(); });
  if (S.a && S.h1 && !S.done) look(1);
})();
