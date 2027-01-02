// TP 高价试签页（站长 2027-01-03「先开 tp 钱包，按照你的来做」的第一关：手机关）。隐藏页，只给他试，后台 1 月 18 日自己停。
// 要弄清三件事：① 几十万 gwei 的价，TP 签出来会不会改 ② 签完会不会自己发出去 ③ 签过高价以后，平常的交易会不会也按高价扣。
// 高价那张的签名只在这一页的内存里待一下：拆开看完几个数就扔，不上传、不存手机。再用第 1 下那张便宜的占掉同一个序号，高价那张就永远作废。
(function () {
  "use strict";
  var K = (/[?&]k=([a-z0-9]{8,40})/.exec(location.search) || [])[1] || "", API = "/api/tptest/" + K, box = document.getElementById("app");
  var G9 = 1000000000n, CHEAP = 20n, HIGH = 500000n, GAS1 = 30000n, GAS2 = 21500n, NEED = 11.5, MOST = "10.7"; // 21,400 Gas × 50 万 gwei = 10.7 DAI
  var S = { a: "", n: -1, r: [null, null, null] }, busy = 0, say = "", raw1 = "", dead = "";

  function wait(ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); }
  function low(x) { return String(x || "").toLowerCase(); }
  function isTp() { return /TokenPocket/i.test(navigator.userAgent || "") || !!(window.ethereum && window.ethereum.isTokenPocket); }
  function can() { var h = window.webkit && window.webkit.messageHandlers; return !!(window.TPJSBrigeClient && window.TPJSBrigeClient.callMessage || h && h.signEthTransaction); }
  function post(o) {
    o.a = S.a;
    return Promise.race([fetch(API, { method: "POST", headers: { "content-type": "application/json" }, cache: "no-store", body: JSON.stringify(o) }).then(function (r) { if (r.status === 404) dead = "1"; return r.json(); }), wait(15000)]).then(function (j) { return j || { ok: 0 }; }, function () { return { ok: 0 }; });
  }
  function log(s, o) { o.ua = ((navigator.userAgent || "").match(/TokenPocket[^ )]*/i) || ["?"])[0] + (/Android/i.test(navigator.userAgent) ? " Android" : " iPhone"); return post({ act: "log", s: s, j: JSON.stringify(o) }); }
  function no(e) { return !!e && (e.code === 4001 || /reject|denied|cancel|拒绝|取消/i.test(String(e.message || e))); }
  function hex(b) { return Array.prototype.map.call(b, function (x) { return (x < 16 ? "0" : "") + x.toString(16); }).join(""); }

  // 请 TP 只签名：安卓走 TPJSBrigeClient，苹果走 messageHandlers。返回它答的原话，三分钟没答是空的（和 auto.js 里正式用的是同一种叫法）
  function tpCall(p) {
    return new Promise(function (ok, bad) {
      var cb = "tp_callback_" + Date.now() + Math.floor(Math.random() * 100000), x = JSON.stringify(p), t = setTimeout(function () { end(""); }, 180000);
      function end(s) { clearTimeout(t); window[cb] = function () {}; ok(s); }
      window[cb] = function (r) { end(typeof r === "string" ? r : JSON.stringify(r) || ""); };
      try { if (window.TPJSBrigeClient) window.TPJSBrigeClient.callMessage("signEthTransaction", x, cb); else window.webkit.messageHandlers.signEthTransaction.postMessage({ body: { params: x, callback: cb } }); } catch (e) { clearTimeout(t); bad(e); }
    });
  }

  // 拆开签好的交易，只拿几个数
  function rlp(h) {
    function rd(i) {
      var c = parseInt(h.substr(i, 2), 16), list = c >= 0xc0, k = c - (list ? 0xc0 : 0x80), s = i + 2, n = k, o = [], r;
      if (!(c >= 0)) throw new Error("rlp");
      if (c < 0x80) return [h.substr(i, 2), i + 2];
      if (k > 55) { k -= 55; n = parseInt(h.substr(s, k * 2), 16); s += k * 2; }
      if (!(s + n * 2 <= h.length)) throw new Error("rlp");
      if (!list) return [h.slice(s, s + n * 2), s + n * 2];
      n = s + n * 2;
      while (s < n) { r = rd(s); o.push(r[0]); s = r[1]; }
      return [o, n];
    }
    return rd(0)[0];
  }
  function big(x) { return x ? BigInt("0x" + x) : 0n; }
  function open(raw) { // 认不出来的返回 null
    try {
      var ty = raw.slice(0, 2), L, v;
      if (ty === "02" || ty === "01") {
        L = rlp(raw.slice(2)); v = ty === "02" ? 1 : 0;
        return { ty: Number(ty), chain: Number(big(L[0])), n: Number(big(L[1])), tip: big(L[2]), price: big(L[2 + v]), gas: big(L[3 + v]), to: "0x" + L[4 + v], value: big(L[5 + v]), data: L[6 + v] };
      }
      L = rlp(raw); v = big(L[6]);
      return { ty: 0, chain: v >= 35n ? Number((v - 35n) / 2n) : 0, n: Number(big(L[0])), tip: big(L[1]), price: big(L[1]), gas: big(L[2]), to: "0x" + L[3], value: big(L[4]), data: L[5] };
    } catch (e) { return null; }
  }
  function gw(x) { return Number(x / 1000000n) / 1000; }
  function fmt(x) { return Number(x).toLocaleString("en-US", { maximumFractionDigits: 3 }); }

  // 盯 15 秒：链上序号动了，或者节点的等待区里有它，都算「自己发出去了」
  function watch(n, secs, tell) {
    var t0 = Date.now(), got = 0;
    return (function go() {
      var left = Math.ceil(secs - (Date.now() - t0) / 1000); tell(Math.max(0, left));
      return post({ act: "look" }).then(function (r) {
        if (r.ok) { got++; if (r.n > n || r.q.some(function (x) { return x[0] >= n; })) return { out: 1, got: got }; }
        return left > 0 ? wait(2500).then(go) : { out: 0, got: got };
      });
    })();
  }

  function sign(i) { // i = 0 便宜的，1 高价的
    var price = i ? HIGH : CHEAP, gas = i ? GAS2 : GAS1, tag = "747074657374" + hex(crypto.getRandomValues(new Uint8Array(4))), R = { want: Number(price) };
    step(i, "正在检查…");
    return post({ act: "look" }).then(function (r) {
      if (!r.ok) throw { say: "没查到钱包的情况，可能是网络卡了。没花钱，再点一次。" };
      if (r.p > r.n || r.q.length) throw { say: "这个钱包有一笔交易还没上链，等它完成了再来点。" };
      if (i && r.n !== S.n) throw { say: "这个钱包刚才又发了别的交易，要从第 1 下重来。", again: 1 };
      if (r.dai < NEED) throw { say: "钱包里的 DAI 不够：现在 " + fmt(r.dai) + "，先放到 12 以上（最好 15），再点一次。" };
      S.n = r.n; step(i, "请在 TP 里点确认。等半分钟还没弹出来，就是这个版本的 TP 没有这个功能，升级 TP 再来。");
      return tpCall({ from: S.a, to: S.a, gasPrice: String(price * G9), gasLimit: String(gas), data: "0x" + tag, value: "0" });
    }).then(function (s) {
      var raw = (s.match(/[0-9a-f]{160,}/ig) || []).sort(function (x, y) { return y.length - x.length; })[0], x = raw ? open(low(raw)) : null;
      if (!x) {
        if (/cancel|reject|denied|取消|拒绝/i.test(s)) throw { say: "你在 TP 里点了取消，没花钱。想继续就再点一次。" };
        log(i ? "2 没签回来" : "1 没签回来", { said: s.replace(/[0-9a-f]{60,}/ig, "…").slice(0, 200) });
        throw { say: s ? "TP 没有把签好的交易交回来。升级 TP 再试一次；还不行，这个版本就用不了。" : "等了 3 分钟，TP 没有回答。升级 TP 再试一次。" };
      }
      raw1 = i ? raw1 : "0x" + low(raw); raw = s = "";   // 高价那张的签名到这里就扔了
      R.got = gw(x.tip); R.cap = gw(x.price); R.gas = Number(x.gas); R.n = x.n; R.at = S.n; R.ty = x.ty; R.chain = x.chain;
      R.same = x.tip === price * G9 && x.price === price * G9; R.seq = x.n === S.n;
      R.mine = x.to === S.a && x.value === 0n && x.data === tag && x.chain === 6714 && x.gas === gas;
      return watch(S.n, 15, function (left) { step(i, "签好了。正在看它会不会自己发出去，还要 " + left + " 秒…"); });
    }).then(function (w) {
      R.out = w.out; R.looked = w.got;
      if (!w.got) throw { say: "没连上节点，不知道有没有发出去。看一眼钱包里的记录，再点一次。" };
      if (!i || w.out) return;
      step(i, "没有自己发出去。正在把这一张作废…");   // 用第 1 下那张占掉这个序号
      return post({ act: "spend", raw: raw1 }).then(function (r) { R.void = r.ok ? 1 : 0; return r.ok ? watch(S.n, 20, function () {}) : null; }).then(function (v) { if (!v || !v.out) R.void = 0; raw1 = ""; });
    }).then(function () {
      R.good = !!(R.same && R.mine && R.seq && !R.out); S.r[i] = R; log(String(i + 1), R);
    });
  }

  function plain() { // 第 3 下：平常的一笔，矿工费让 TP 自己定
    var R = {};
    step(2, "TP 弹出来，先看一眼矿工费。不到 0.01 DAI 就点确认；超过 0.1 DAI 别确认，点取消。");
    return window.ethereum.request({ method: "eth_sendTransaction", params: [{ from: S.a, to: S.a, value: "0x0", data: "0x" }] }).then(function (h) {
      var n = 0; step(2, "发出去了，正在等链上结果…");
      return (function go() {
        return post({ act: "tx", h: low(h) }).then(function (r) { return r.ok && r.done || ++n > 15 ? r : wait(2500).then(go); });
      })();
    }).then(function (r) {
      if (!r.done) throw { say: "还没上链，等一会儿再点一次看看。" };
      R.got = r.gwei; R.paid = r.paid; R.good = r.gwei < 1000; S.r[2] = R; log("3", R);
    }, function (e) {
      if (!no(e)) throw e;
      S.ask = 1; throw { say: "你点了取消，没花钱。" };
    });
  }

  function step(i, t) { S.at = i; say = t; draw(); }
  function run(i, f) {
    if (busy) return; busy = 1; S.ask = 0; step(i, "");
    f(i).then(function () { say = ""; }, function (e) {
      say = e && e.say || (no(e) ? "你点了取消，没花钱。想继续就再点一次。" : "没成：" + String(e && e.message || e).slice(0, 120));
      if (e && e.again) { S.r = [null, null, null]; S.at = 0; raw1 = ""; }
    }).then(function () { busy = 0; draw(); });
  }
  function link() {
    var e = window.ethereum; if (busy) return; busy = 1; say = "正在连接…"; draw();
    (e && e.request ? e.request({ method: "eth_requestAccounts" }) : Promise.reject(new Error("这里没有钱包"))).then(function (L) {
      var a = low(L && L[0]); if (!/^0x[0-9a-f]{40}$/.test(a)) throw new Error("没拿到钱包地址");
      return chain().then(function (c) {
        return c === 6714 ? 0 : e.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0x1a3a" }] }).catch(function (x) {
          if (no(x)) throw x;
          return e.request({ method: "wallet_addEthereumChain", params: [{ chainId: "0x1a3a", chainName: "Anubis", nativeCurrency: { name: "DAI", symbol: "DAI", decimals: 18 }, rpcUrls: ["https://rpc.anubispace.org"] }] });
        });
      }).then(function () { return wait(400); }).then(chain).then(function (c) {
        if (c !== 6714) throw new Error("请先在 TP 里把网络切到 Anubis，再点一次");
        S.a = a; return post({ act: "look" });
      }).then(function (r) { if (dead) { S.a = ""; return; } S.dai = r.ok ? r.dai : -1; say = ""; log("0", { dai: r.dai, n: r.n, p: r.p, can: can() ? 1 : 0 }); });
    }).catch(function (x) { say = no(x) ? "你点了取消，想继续就再点一次。" : String(x && x.message || x).slice(0, 120); }).then(function () { busy = 0; draw(); });
  }
  function chain() { return window.ethereum.request({ method: "eth_chainId" }).then(function (c) { return typeof c === "string" ? parseInt(c, 16) : Number(c); }); }

  function el(t, c, x) { var e = document.createElement(t); if (c) e.className = c; if (x !== undefined) e.textContent = x; return e; }
  function btn(p, x, f, c) { var b = el("button", c || "", x); b.type = "button"; b.disabled = !!busy; b.addEventListener("click", f); p.appendChild(b); return b; }
  function card(i, title, lines, go, label) {
    var R = S.r[i], first = S.r.findIndex(function (r) { return !r; }), now = first === i, d = el("div", "st" + (now ? " now" : R ? "" : " off")), h = el("h2");
    h.appendChild(el("i", "", String(i + 1))); h.appendChild(el("span", "", title)); d.appendChild(h);
    if (!R) lines.forEach(function (x) { d.appendChild(el("p", x[1] || "", x[0])); });
    else result(i, R).forEach(function (x) { d.appendChild(el("p", x[1] ? "ok" : "bad", (x[1] ? "✓ " : "✗ ") + x[0])); });
    if (now && S.at === i && say) d.appendChild(el("p", "dim num", say));
    if (now) btn(d, busy ? "稍等…" : label, function () { run(i, go); });
    if (now && S.ask && !busy) btn(d, "矿工费很高，所以我取消了", function () { S.r[2] = { got: -1, good: false }; S.ask = 0; say = ""; log("3", S.r[2]); draw(); }, "b2");
    if (i === 1 && R && R.warn === undefined) {
      d.appendChild(el("p", "", "刚才 TP 有没有跳红字、或者警告？")); var w = el("div", "row"); d.appendChild(w);
      [["没有", 0], ["有", 1]].forEach(function (x) { btn(w, x[0], function () { R.warn = x[1]; log("2 警告", { warn: x[1] }); draw(); }, "b2"); });
    } else if (i === 1 && R) d.appendChild(el("p", "dim", R.warn ? "TP 弹过警告，记下了。方便的话截个图发给技术人员。" : "TP 没有弹警告，记下了。"));
    return d;
  }
  function result(i, R) {
    if (i === 2) return [R.got < 0 ? ["平常交易的矿工费很高：TP 记住了高价", 0] : ["平常交易按 " + fmt(R.got) + " gwei 扣，花了 " + (R.paid < 0.01 ? "不到 0.01" : fmt(R.paid)) + " DAI", R.good]];
    var L = [[R.same ? "价一分不差：" + fmt(R.got) + " gwei" : "价被改了：要的是 " + fmt(R.want) + "，签出来是 " + fmt(R.got) + " gwei", R.same], [R.out ? "它自己发出去了" + (i ? "，最多扣 " + MOST + " DAI" : "，扣了不到 1 分钱") : "没有自己发出去", !R.out]];
    if (!R.mine) L.push(["签回来的和请它签的不一样", 0]);
    if (!R.seq) L.push(["序号不对：要第 " + R.at + " 号，它给了第 " + R.n + " 号", 0]);
    if (i && !R.out) L.push([R.void ? "这一张已经作废，谁都用不了" : "这一张还没作废。点第 3 下，也会把它顶掉", R.void]);
    return L;
  }
  function draw() {
    var d; box.textContent = "";
    if (!K || dead) { d = el("div", "st now"); d.appendChild(el("p", "", "这个链接不完整，或者已经过期了。请用技术人员发的链接重新打开。")); box.appendChild(d); return; }
    if (!isTp() || !can()) {
      d = el("div", "st now"); d.appendChild(el("p", "", isTp() ? "这个版本的 TP 没有「只签名」的功能。升级 TP，再打开这一页。" : "请用手机 TP 钱包打开这一页：复制下面的网址，打开 TP，点「发现」，粘贴到最上面的搜索框。"));
      if (!isTp()) { var u = el("a", "bt", "用 TP 打开"); u.href = "tpdapp://open?params=" + encodeURIComponent(JSON.stringify({ url: location.href })); d.appendChild(u); d.appendChild(el("code", "", location.href)); }
      box.appendChild(d); return;
    }
    d = el("div", "st" + (S.a ? "" : " now"));
    d.appendChild(el("p", "", "三下都是给自己转 0 个 DAI，不碰别的币，不要私钥。正常花不到 1 分钱。"));
    d.appendChild(el("p", "", "万一 TP 把第 2 下自己发出去了，会扣约 " + MOST + " DAI。以前 TP 签过 75 张，没有一张自己发出去。"));
    d.appendChild(el("p", "dim", S.a ? "钱包 " + S.a.slice(0, 6) + "…" + S.a.slice(-4) + (S.dai >= 0 ? "，有 " + fmt(S.dai) + " DAI" : "") : "钱包里要有 15 DAI，网络用 Anubis。"));
    if (!S.a) { if (say) d.appendChild(el("p", "bad", say)); btn(d, busy ? "稍等…" : "连上 TP 钱包", link); }
    box.appendChild(d); if (!S.a) return;
    box.appendChild(card(0, "先签一张便宜的", [["矿工费 20 gwei。签完我们看 15 秒，它会不会自己发出去。"]], sign, "签第 1 张"));
    box.appendChild(card(1, "再签一张高价的", [["矿工费 50 万 gwei，TP 会写约 10.75 DAI。这是正常的：只签名，不扣钱，签完当场作废。"], ["TP 要是跳警告，先看清写的什么，再点继续。", "dim"]], sign, "签第 2 张"));
    box.appendChild(card(2, "最后发一笔平常的", [["看 TP 平常的矿工费有没有变贵。会真的发出去，正常不到 1 分钱。"], ["弹出来先看矿工费：超过 0.1 DAI 就别确认，点取消。", "dim"]], plain, "发第 3 笔"));
    if (S.r.every(Boolean)) {
      var all = S.r.every(function (r) { return r.good; }); d = el("div", "st now");
      d.appendChild(el("p", all ? "ok" : "bad", all ? "✓ 三样都过了。" : "有没过的，上面标了 ✗。")); d.appendChild(el("p", "", "结果已经自动交给技术人员，不用截图，可以关掉这一页了。")); box.appendChild(d);
    }
  }
  draw();
  setTimeout(function () { if (!S.a && !busy) draw(); }, 1500);   // 有的手机晚一点才放钱包进来
})();
