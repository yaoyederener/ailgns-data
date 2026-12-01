// 预览站签名测试页的脚本（内部用，只在 preview 分支）。本站安全规则不许网页里直接写脚本，所以单独放一个文件
(function () {
  var ANUBIS = "0x1a3a";
  var ADD = { chainId: ANUBIS, chainName: "Anubis Chain", nativeCurrency: { name: "gasDAI", symbol: "DAI", decimals: 18 }, rpcUrls: ["https://rpc.anubispace.org"], blockExplorerUrls: ["https://browser.anubispace.org"] };
  function $(id) { return document.getElementById(id); }
  var diag = [];
  function note(t) { diag.push(t); var b = $("info"); if (b) b.textContent = diag.join("\n"); }
  window.onerror = function (m, src, line) { note("⚠️ 页面出错：" + m + "（第 " + line + " 行）"); };
  window.addEventListener("unhandledrejection", function (e) { var r = e && e.reason; note("⚠️ 没接住的错误：" + String((r && r.message) || r)); });

  // 找钱包：和正式网站一样，先听钱包自己的通报（EIP-6963），再看 window.okxwallet / window.ethereum
  var found = [];
  function add(name, prov) { if (!prov || typeof prov.request !== "function") return; for (var i = 0; i < found.length; i++) if (found[i].p === prov) return; found.push({ name: name, p: prov }); }
  try {
    window.addEventListener("eip6963:announceProvider", function (e) { var d = e && e.detail; if (d && d.provider) add((d.info && d.info.name) || "钱包", d.provider); });
    window.dispatchEvent(new Event("eip6963:requestProvider"));
  } catch (x) {}
  function scan() { add("OKX Wallet", window.okxwallet); add("window.ethereum", window.ethereum); return found; }
  function pick() {
    scan();
    var i;
    for (i = 0; i < found.length; i++) if (/okx|欧易/i.test(found[i].name)) return found[i];
    return found[0] || null;
  }
  function ask(p, a) { return Promise.resolve().then(function () { return p.request(a); }); } // 个别钱包的 request 不回 Promise，包一层

  function utf8hex(s) {
    var b = unescape(encodeURIComponent(s)), h = "0x", i, c;
    for (i = 0; i < b.length; i++) { c = b.charCodeAt(i).toString(16); h += c.length < 2 ? "0" + c : c; }
    return h;
  }
  function errText(e) {
    var m = "";
    try { m = String((e && (e.message || e.reason)) || "") || (typeof e === "string" ? e : JSON.stringify(e)); } catch (x) { m = String(e); }
    return (e && e.code !== undefined ? "[" + e.code + "] " : "") + (m || "没有说明");
  }
  function within(p, ms, what) {
    return Promise.race([p, new Promise(function (_, fail) { setTimeout(function () { fail(new Error(what + "：钱包 " + Math.round(ms / 1000) + " 秒没有回应")); }, ms); })]);
  }
  function chainNow(p) {
    return within(ask(p, { method: "eth_chainId" }), 8000, "查网络号").then(function (id) { return String(id || "?"); }, function () { return "?"; });
  }
  function chainLabel(id) { return id + (parseInt(id, 16) === parseInt(ANUBIS, 16) ? "（是 Anubis）" : "（不是 Anubis）"); }

  function run(n, fn) {
    var btn = $("b" + n), res = $("r" + n), log = [];
    function say(t, cls) { log.push(t); res.className = "res" + (cls ? " " + cls : ""); res.textContent = log.join("\n"); }
    btn.onclick = function () {
      log = [];
      say("收到，正在找钱包…");
      var w = pick();
      if (!w) { say("这个浏览器里没有检测到钱包。请在欧易钱包 App 的「发现」里打开这一页。", "bad"); return; }
      btn.disabled = true;
      var p = w.p, acc = "";
      say("找到钱包：" + w.name + "。正在请它连接（钱包可能弹出「连接」确认）…");
      within(ask(p, { method: "eth_requestAccounts" }), 40000, "连接钱包").then(function (a) {
        acc = String((a && a[0]) || "");
        if (!acc) throw new Error("钱包没有给出地址");
        say("已连接：" + acc.slice(0, 6) + "…" + acc.slice(-4));
        return chainNow(p);
      }).then(function (id) {
        say("签名前钱包报的网络号：" + chainLabel(id));
        say("正在请钱包签名，请看钱包弹出来的是什么…");
        return fn(p, acc, say);
      }).then(function (sig) {
        var okSig = /^0x[0-9a-fA-F]{100,}$/.test(String(sig || ""));
        say(okSig ? "✅ 签名成功。刚才钱包弹没弹「网络正确，继续交易」？请记下来。" : "钱包返回的内容不像签名：" + String(sig).slice(0, 40), okSig ? "ok" : "bad");
      }).catch(function (e) {
        say("❌ 没签成：" + errText(e), "bad");
      }).then(function () { btn.disabled = false; });
    };
  }
  function loginText(acc) { return "AiLGNS 签名测试\n地址：" + acc.toLowerCase() + "\n时间：" + Date.now(); }

  // ① 直接 personal_sign（现在收件箱登录的做法）
  run(1, function (p, acc) {
    return ask(p, { method: "personal_sign", params: [utf8hex(loginText(acc)), acc] });
  });

  // ② 先 wallet_switchEthereumChain 到 Anubis（失败不算数），再 personal_sign
  run(2, function (p, acc, say) {
    say("先请钱包切到 Anubis…");
    return within(ask(p, { method: "wallet_switchEthereumChain", params: [{ chainId: ANUBIS }] }), 30000, "切换网络").catch(function (e) {
      if (e && (e.code === 4902 || /unrecognized|not added|unknown chain/i.test(e.message || ""))) {
        say("钱包说还没加过 Anubis，改成请它添加…");
        return within(ask(p, { method: "wallet_addEthereumChain", params: [ADD] }), 60000, "添加网络");
      }
      throw e;
    }).then(function () { say("切换网络：钱包答应了"); }, function (e) { say("切换网络没成（照样往下签）：" + errText(e)); }).then(function () {
      return chainNow(p);
    }).then(function (id) {
      say("切换后钱包报的网络号：" + chainLabel(id));
      return ask(p, { method: "personal_sign", params: [utf8hex(loginText(acc)), acc] });
    });
  });

  // ③ eth_signTypedData_v4，域里写明 chainId = 6714
  run(3, function (p, acc) {
    var data = {
      types: {
        EIP712Domain: [{ name: "name", type: "string" }, { name: "version", type: "string" }, { name: "chainId", type: "uint256" }],
        Login: [{ name: "wallet", type: "address" }, { name: "time", type: "uint256" }]
      },
      primaryType: "Login",
      domain: { name: "AiLGNS 收件箱", version: "1", chainId: parseInt(ANUBIS, 16) },
      message: { wallet: acc, time: Math.floor(Date.now() / 1000) }
    };
    return ask(p, { method: "eth_signTypedData_v4", params: [acc, JSON.stringify(data)] });
  });

  // 自检：页面一打开就写出来，不弹任何确认。钱包有的晚一两秒才出现，所以隔一会儿再看两次
  note("✓ 页面脚本已运行（版本 3）");
  var ua = navigator.userAgent || "";
  note("浏览器：" + (/OKApp|OKEx/i.test(ua) ? "欧易 App 里" : /TokenPocket/i.test(ua) ? "TP 钱包里" : /BitKeep|Bitget/i.test(ua) ? "Bitget 钱包里" : /MetaMask/i.test(ua) ? "MetaMask 里" : "普通浏览器（不在钱包里）"));
  function report(last) {
    scan();
    if (!found.length) { if (last) note("没有检测到钱包。请在欧易钱包 App 的「发现」里打开这一页。"); return; }
    var names = []; for (var i = 0; i < found.length; i++) names.push(found[i].name);
    var w = pick();
    chainNow(w.p).then(function (id) { note("检测到的钱包：" + names.join("、") + "\n刚打开时钱包报的网络号：" + chainLabel(id)); });
    return true;
  }
  var tries = 0, t = setInterval(function () { tries++; if (report(tries >= 4) || tries >= 4) clearInterval(t); }, 800);
})();
