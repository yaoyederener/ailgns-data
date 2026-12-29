// 🛰 备用节点（#/rpc，站长 2026-11-25：「客户反应官方节点无法操作，把我们的节点公布给客户，让客户自己选择，引导客户自己添加」）
//   · 上面：官方节点和本站备用节点「从你这台手机连过去」通不通、多快、落后几块——每个人的网络不一样，所以在客户自己这边测，不走服务器
//   · 中间：备用节点地址一键复制 + 一键添加（钱包支持的话）+ 手动怎么填
//   · 最显眼：防骗提醒（骗子会冒充客服让人改节点；只认本页这个地址）
// 定位只是「备用」：官方节点卡的时候用，不承诺永远可用。节点只转发已经签好名的交易，碰不到私钥。只看不动钱。
(function () {
  "use strict";
  var A = window.AIL;
  var OURS = "https://rpc.ailgns.dev", CHAIN_HEX = "0x1a3a", CHAIN_ID = 6714, EXPLORER = "https://ailgns.dev/#/scan", EXPLORER_ORIGIN = "https://ailgns.dev";
  var PROBE_TO = "0x000000000000000000000000000000000000a119", PROBE_DATA = "0x61696c67", PROBE_RES = "0x61696c676e732d70726976";
  var NODES = [
    { k: "o1", name: "官方节点 1", url: "https://rpc.anubispace.org" },
    { k: "o2", name: "官方节点 2", url: "https://rpc2.anubispace.org" },
    { k: "o3", name: "官方节点 3", url: "https://rpc3.anubispace.org" },
    { k: "us", name: "本站备用节点", url: OURS, ours: 1 }
  ];
  var timer = 0, curId = 0, wState = "init", wAuto = false, gOpen = false, gTab = "", hookedVis = false;
  function T(s) { try { return window.AIL_LANG_T ? window.AIL_LANG_T(s) : s; } catch (e) { return s; } } // 拼进一句里的小词，自己先翻好
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }

  // 从客户这边问一次最新区块：8 秒没回算不通
  function ping(url) {
    var t0 = Date.now(), ac = window.AbortController ? new AbortController() : null, tm = ac && setTimeout(function () { ac.abort(); }, 8000);
    return fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_blockNumber", params: [] }), signal: ac ? ac.signal : undefined })
      .then(function (r) { return r.json(); })
      .then(function (j) { clearTimeout(tm); var n = j && typeof j.result === "string" ? parseInt(j.result, 16) : NaN; if (!(n > 0)) throw new Error("bad"); return { ok: true, ms: Date.now() - t0, block: n }; })
      .catch(function () { clearTimeout(tm); return { ok: false, ms: Date.now() - t0, block: 0 }; });
  }
  function draw(res) {
    var el = document.getElementById("rpcp-st"); if (!el) return;
    var top = 0; res.forEach(function (r) { if (r && r.ok && r.block > top) top = r.block; });
    el.innerHTML = NODES.map(function (n, i) {
      var r = res[i], st, cls;
      if (!r) { st = T("检测中…"); cls = "wait"; }
      else if (!r.ok) { st = "❌ " + T("连不上"); cls = "bad"; }
      else { var lag = top - r.block; st = (lag > 30 ? "⚠️ " + T("落后") + " " + lag + " " + T("块") : "✅ " + T("正常")) + " · " + (r.ms / 1000).toFixed(2) + " " + T("秒"); cls = lag > 30 ? "slow" : "ok"; }
      return '<div class="rpcp-row ' + cls + (n.ours ? " ours" : "") + '"><span>' + esc(T(n.name)) + "</span><b>" + st + "</b></div>";
    }).join("");
    var tip = document.getElementById("rpcp-tip"); if (!tip) return;
    if (res.some(function (r) { return !r; })) { tip.textContent = ""; return; }
    var offOk = res.slice(0, 3).some(function (r) { return r.ok; }), usOk = res[3].ok;
    tip.textContent = offOk ? (usOk ? "官方节点现在是通的，可以不用换；想换也行。" : "官方节点现在是通的，不用换。本站备用节点这会儿连不上。")
      : usOk ? "从你这边连官方节点连不上，可以先换成本站备用节点。" : "两边都连不上，多半是你的网络问题：换个网络（Wi-Fi / 流量互换）再试。";
  }
  function check() {
    var res = [null, null, null, null]; draw(res);
    NODES.forEach(function (n, i) { ping(n.url).then(function (r) { res[i] = r; draw(res); }); });
  }
  function copy(text, btn) {
    var done = function () { if (btn) { var o = btn.textContent; btn.textContent = "✅ 已复制"; setTimeout(function () { btn.textContent = o; }, 2000); } };
    var old = function () { try { var x = document.createElement("textarea"); x.value = text; x.setAttribute("readonly", ""); x.style.cssText = "position:fixed;left:-999px;top:0"; document.body.appendChild(x); x.select(); x.setSelectionRange(0, 999); var ok = document.execCommand("copy"); document.body.removeChild(x); if (ok) done(); else if (btn) btn.textContent = "请长按地址复制"; } catch (e) { if (btn) btn.textContent = "请长按地址复制"; } };
    try { navigator.clipboard.writeText(text).then(done, old); } catch (e) { old(); }
  }
  function getEth() {
    try {
      var c = A.wallets && A.wallets.current && A.wallets.current();
      if (c && c.request) return c;
      var ls = A.wallets && A.wallets.list && A.wallets.list();
      if (ls && ls[0] && ls[0].provider && ls[0].provider.request) return ls[0].provider;
    } catch (e) {}
    return window.ethereum || null;
  }
  function walletKind(eth) {
    var p = eth || window.ethereum || {};
    if (p.isAstraCore) return { id: "other", name: "AC 钱包" };
    if (p.isOkxWallet || p.isOKExWallet || window.okxwallet) return { id: "okx", name: "OKX 钱包" };
    if (p.isTokenPocket) return { id: "tp", name: "TokenPocket" };
    if (p.isBitKeep || p.isBitgetWallet || window.bitkeep) return { id: "bitget", name: "Bitget 钱包" };
    if (p.isImToken) return { id: "imtoken", name: "imToken" };
    if (p.isMetaMask) return { id: "mm", name: "MetaMask" };
    return { id: "other", name: T("当前钱包") };
  }
  function withTimeout(p, ms) {
    return new Promise(function (resolve, reject) {
      var done = false, tm = setTimeout(function () { if (!done) { done = true; reject(new Error("timeout")); } }, ms);
      Promise.resolve(p).then(function (v) { if (!done) { done = true; clearTimeout(tm); resolve(v); } },
        function (e) { if (!done) { done = true; clearTimeout(tm); reject(e); } });
    });
  }
  function detectWalletRpc(eth) {
    eth = eth || getEth();
    if (!eth || !eth.request) return Promise.resolve({ state: "none" });
    return withTimeout(eth.request({ method: "eth_chainId" }), 4000).then(function (cid) {
      var num = typeof cid === "string" ? parseInt(cid, 16) : Number(cid);
      if (num !== CHAIN_ID) return { state: "wrong_chain" };
      return withTimeout(eth.request({ method: "eth_call", params: [{ to: PROBE_TO, data: PROBE_DATA }, "latest"] }), 5000).then(function (res) {
        var x = String(res || "").toLowerCase(); return { state: x === PROBE_RES || x === "0x61696c676e732d6175746f" ? "priv" : "other", auto: x !== PROBE_RES };   // 后一个是「债券自动领」的节点 ailgns.dev/api/rpc，也是本站的
      });
    }).catch(function () { return { state: "unknown" }; });
  }
  var GTABS = [{ id: "mm", l: "MetaMask" }, { id: "okx", l: "OKX" }, { id: "tp", l: "TP" }, { id: "bitget", l: "Bitget" }, { id: "other", l: "其他钱包" }];
  function gSteps(id) {
    if (id === "mm") return [T("退回钱包首页 → 点右下角「⚙ 设置」→「网络」→ 点「Anubis」"), T("点「默认 RPC URL」→「添加 RPC URL」，粘贴 https://rpc.ailgns.dev 并保存"), T("选中刚添加的 rpc.ailgns.dev 后切回本页，本页会自动检测并变绿确认！")];
    if (id === "okx") return [T("回到欧易钱包首页 → 点左上角的九宫格 → 在「基础设置」里点「自定义网络」"), T("点「Anubis」那一行，把「RPC URL」换成 https://rpc.ailgns.dev，点「确认」"), T("切回本页，本页会自动检测并变绿确认！")];
    if (id === "tp") return [T("点底部「我的」→「节点设置」→ 选「Anubis」"), T("点「添加自定义节点」，粘贴 https://rpc.ailgns.dev 保存并勾选"), T("切回本页，本页会自动检测并变绿确认！")];
    if (id === "bitget") return [T("点「我的」→「网络设置」→ 找到「Anubis」→「RPC 节点」"), T("点「添加节点」，粘贴 https://rpc.ailgns.dev 保存并切换"), T("切回本页，本页会自动检测并变绿确认！")];
    return [T("打开钱包「设置 → 网络 / 节点管理 → Anubis」"), T("找到 RPC 地址或「添加自定义节点」，粘贴 https://rpc.ailgns.dev 保存并选中"), T("切回本页点下方「我改好了，立即检测」，确认变绿即生效！")];
  }
  function paintWalletUi() {
    var ws = document.getElementById("rpcp-wstat"), gd = document.getElementById("rpcp-guide"), btn = document.getElementById("rpcp-add");
    var isPriv = wState === "priv";
    if (ws) {
      if (wState === "priv") { ws.hidden = false; ws.className = "rpcp-wstat on"; ws.innerHTML = '<span>✅ ' + T(wAuto ? "实测：钱包已连本站的自动领节点，也是直连，不用再换" : "实测：钱包当前已连本站私人专线（rpc.ailgns.dev）") + '</span><button type="button" class="rpcp-wchk" id="rpcp-wchk">' + T("重测") + "</button>"; }
      else if (wState === "other") { ws.hidden = false; ws.className = "rpcp-wstat warn"; ws.innerHTML = '<span>🟡 ' + T("实测：钱包当前仍在用官方公共节点（未切到私人专线）") + '</span><button type="button" class="rpcp-wchk" id="rpcp-wchk">' + T("重测") + "</button>"; }
      else if (wState === "wrong_chain") { ws.hidden = false; ws.className = "rpcp-wstat"; ws.innerHTML = '<span>⚪ ' + T("钱包当前不在 Anubis 链") + '</span><button type="button" class="rpcp-wchk" id="rpcp-wchk">' + T("重测") + "</button>"; }
      else ws.hidden = true;
      var cb = document.getElementById("rpcp-wchk"); if (cb) cb.onclick = function () { refreshWallet(true); };
    }
    if (btn && !btn.disabled) btn.textContent = isPriv ? ("✅ " + T("已连本站私人节点")) : T("一键添加到钱包");
    if (gd) {
      if (!gOpen || isPriv) { gd.hidden = true; }
      else {
        var wk = walletKind(getEth()), tab = gTab || wk.id;
        gd.hidden = false;
        gd.innerHTML = '<b class="g-hd">⚠️ ' + T("实测钱包后台仍在用官方节点（未自动切换）") + "</b>" +
          "<p>" + esc(wk.name) + T(" 出于安全限制，不允许网页直接修改已有 Anubis 网络的节点地址（点击一键会被钱包静默跳过）。按下面 3 步手动改一次，10 秒永久生效：") + "</p>" +
          '<div class="rpcp-gtabs">' + GTABS.map(function (t) { return '<button type="button" data-rtab="' + t.id + '" class="' + (t.id === tab ? "on" : "") + '">' + esc(T(t.l)) + "</button>"; }).join("") + "</div>" +
          '<ol class="rpcp-gol">' + gSteps(tab).map(function (s) { return "<li>" + esc(s) + "</li>"; }).join("") + "</ol>" +
          '<div class="rpcp-gacts"><button type="button" class="g-cp" id="rpcp-gcp">📋 ' + T("复制节点地址") + '</button><button type="button" class="g-re" id="rpcp-gre">🔍 ' + T("我改好了，立即检测") + "</button></div>";
        gd.querySelectorAll("[data-rtab]").forEach(function (b) { b.onclick = function () { gTab = b.getAttribute("data-rtab") || "mm"; paintWalletUi(); }; });
        var bcp = document.getElementById("rpcp-gcp"); if (bcp) bcp.onclick = function () { copy(OURS, bcp); };
        var bre = document.getElementById("rpcp-gre"); if (bre) bre.onclick = function () { refreshWallet(true); };
      }
    }
  }
  function refreshWallet(showMsg) {
    var say = function (t) { var s = document.getElementById("rpcp-say"); if (s) s.textContent = t; };
    return detectWalletRpc(getEth()).then(function (r) {
      if (!A.isCurrent(curId)) return r;
      wState = r.state; wAuto = !!r.auto;
      if (r.state === "priv") { gOpen = false; if (showMsg) say("✅ " + T(wAuto ? "实测：钱包已连本站的自动领节点，也是直连，不用再换" : "实测已连上本站私人专线（rpc.ailgns.dev）！")); }
      else if (showMsg) say(r.state === "other" ? ("🟡 " + T("实测钱包后台目前仍在用官方节点，请确认已在钱包网络设置中保存并选中 https://rpc.ailgns.dev 后再点检测。")) : T("未检测到已切至 Anubis 链的钱包。"));
      paintWalletUi();
      return r;
    });
  }
  // 一键添加并实测：绝不虚报成功；钱包因安全限制跳过覆盖已有链时自动复制并展开对应钱包 3 步教程
  function addToWallet(btn) {
    var say = function (t) { var s = document.getElementById("rpcp-say"); if (s) s.textContent = t; };
    var eth = getEth();
    if (!eth || !eth.request) { copy(OURS, null); gOpen = true; paintWalletUi(); say(T("这个浏览器里没有钱包。已为你复制地址，请在钱包 App 里打开本页或按下方步骤手动填。")); return; }
    if (wState === "priv") { refreshWallet(true); return; }
    btn.disabled = true; say(T("正在请求钱包切换并实测验证…"));
    var req = function (payload) {
      var p = (A.wallets && A.wallets.ask) ? A.wallets.ask(eth, payload) : eth.request(payload);
      return withTimeout(p, 15000);
    };
    var pFull = [{ chainId: CHAIN_HEX, chainName: "Anubis", nativeCurrency: { name: "DAI", symbol: "DAI", decimals: 18 }, rpcUrls: [OURS], blockExplorerUrls: [EXPLORER_ORIGIN] }];
    var pMin  = [{ chainId: CHAIN_HEX, chainName: "Anubis", nativeCurrency: { name: "DAI", symbol: "DAI", decimals: 18 }, rpcUrls: [OURS] }];
    var canceled = false;
    req({ method: "wallet_addEthereumChain", params: pFull })
      .catch(function (e1) {
        if (e1 && e1.code === 4001) { canceled = true; throw e1; }
        return req({ method: "wallet_addEthereumChain", params: pMin }).catch(function (e2) {
          if (e2 && e2.code === 4001) { canceled = true; throw e2; }
          return null;
        });
      })
      .then(function () {
        var sw = wState === "wrong_chain" ? req({ method: "wallet_switchEthereumChain", params: [{ chainId: CHAIN_HEX }] }).catch(function () { return null; }) : Promise.resolve();
        return sw.then(function () { return new Promise(function (r) { setTimeout(r, 400); }); }).then(function () { return detectWalletRpc(eth); });
      })
      .then(function (probe) {
        if (!A.isCurrent(curId)) return;
        btn.disabled = false;
        wState = probe.state; wAuto = !!probe.auto;
        if (probe.state === "priv") {
          gOpen = false;
          say("✅ " + T("实测切换成功！你的钱包后台现在已直连本站私人专线（rpc.ailgns.dev）。"));
        } else {
          copy(OURS, null);
          gOpen = true;
          gTab = walletKind(eth).id;
          say("📋 " + T("已自动复制节点地址 https://rpc.ailgns.dev，请按下方 3 步手动切换（10 秒搞定）。"));
        }
        paintWalletUi();
      }, function () {
        if (!A.isCurrent(curId)) return;
        btn.disabled = false;
        if (canceled) say(T("你在钱包里点了取消。"));
        paintWalletUi();
      });
  }

  A.pages.rpc = function (id) {
    curId = id; wState = "init"; gOpen = false;
    clearInterval(timer);
    if (!hookedVis) {
      hookedVis = true;
      document.addEventListener("visibilitychange", function () { if (!document.hidden && A.isCurrent(curId)) refreshWallet(false); });
      window.addEventListener("focus", function () { if (A.isCurrent(curId)) refreshWallet(false); });
    }
    A.app.innerHTML = '<section class="card rpcp"><h2>🛰 备用节点</h2>' +
      '<p class="muted">钱包里点了没反应、交易一直发不出去，有时是钱包连的官方节点卡了。本站自己跑了一个 Anubis 节点，可以当备用。先看下面从你这边连过去通不通：</p>' +
      '<div id="rpcp-st" class="rpcp-st"></div><p id="rpcp-tip" class="rpcp-tip"></p>' +
      '<div id="rpcp-wstat" class="rpcp-wstat" hidden></div>' +
      '<button type="button" class="ghost rpcp-re" id="rpcp-re">重新检测</button>' +
      '<div class="rpcp-warn"><b>⚠️ 防骗，先看这个</b><p>备用节点只认本页这一个地址。客服和技术人员<b>不会私聊</b>让你改节点、「同步」「升级」钱包，更不会要助记词或私钥。有人私聊让你加别的节点地址，就是骗子。</p></div>' +
      '<h3 class="rpcp-h3">备用节点地址</h3>' +
      '<button type="button" class="rpcp-url" id="rpcp-url"><code>' + OURS + '</code><span id="rpcp-cp">复制</span></button>' +
      '<button type="button" class="rpcp-add" id="rpcp-add">一键添加到钱包</button><p class="muted rpcp-say" id="rpcp-say"></p>' +
      '<div id="rpcp-guide" class="rpcp-guide" hidden></div>' +
      '<h3 class="rpcp-h3">手动怎么填</h3>' +
      '<ol class="rpcp-ol"><li>打开钱包，进「网络」设置（有的钱包叫「自定义网络」或「节点设置」），找到 <b>Anubis</b> 网络。</li>' +
      '<li>选「添加节点」或「修改 RPC 地址」，把上面的地址粘贴进去。</li><li>其它几项照下面填（已经有的不用动），保存，然后选中这个节点。</li></ol>' +
      '<div class="rpcp-kv"><div><span>网络名称</span><b>Anubis</b></div><div><span>RPC 地址</span><b>' + OURS + '</b></div><div><span>链 ID</span><b>' + CHAIN_ID + '</b></div><div><span>货币符号</span><b>DAI</b></div><div><span>区块浏览器</span><b><a href="#/scan">' + EXPLORER + "</a></b></div></div>" +
      '<h3 class="rpcp-h3">要知道的几件事</h3>' +
      '<ul class="rpcp-ul"><li>节点只负责把你<b>已经签好名</b>的交易送上链，碰不到你的私钥和助记词，动不了你的钱。</li>' +
      '<li>这是备用：官方节点恢复后可以换回去；本站节点偶尔也会维护，连不上时换回官方节点就行。</li>' +
      '<li>换节点不影响你的资产，币都在链上，不在节点里。</li></ul></section>';
    var on = function (i, f) { var e = document.getElementById(i); if (e) e.onclick = f; };
    on("rpcp-re", function () { check(); refreshWallet(false); });
    on("rpcp-url", function () { copy(OURS, document.getElementById("rpcp-cp")); });
    on("rpcp-add", function () { addToWallet(document.getElementById("rpcp-add")); });
    check();
    refreshWallet(false);
    timer = setInterval(function () { if (!A.isCurrent(id)) { clearInterval(timer); return; } if (!document.hidden) check(); }, 30000);
  };
})();
