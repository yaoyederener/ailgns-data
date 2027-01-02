// 钱包自动识别：EIP-6963 标准钱包 + 老式注入钱包；多个钱包时让用户选，手机上没有钱包时给出"在钱包 App 里打开"
(function () {
  "use strict";

  var A = window.AIL;
  var KEY = "ailgns-wallet-v1";
  var announced = [];
  var current = null;
  var listeners = [];

  // EIP-6963：钱包主动报上名字和图标
  window.addEventListener("eip6963:announceProvider", function (e) {
    var d = e.detail;
    if (!d || !d.provider || !d.info) return;
    if (announced.some(function (w) { return w.info.uuid === d.info.uuid; })) return;
    announced.push(d);
  });
  window.dispatchEvent(new Event("eip6963:requestProvider"));

  // 老式注入：按各家钱包的特征识别
  function legacy() {
    var out = [], eth = window.ethereum;
    function add(id, name, p) { if (p && typeof p.request === "function") out.push({ id: id, name: name, provider: p }); }
    add("okx", "OKX Wallet", window.okxwallet);
    add("bitget", "Bitget Wallet", window.bitkeep && window.bitkeep.ethereum);
    add("trust", "Trust Wallet", window.trustwallet && (window.trustwallet.ethereum || window.trustwallet));
    add("coinbase", "Coinbase Wallet", window.coinbaseWalletExtension);
    var injected = eth && eth.providers && eth.providers.length ? eth.providers : eth ? [eth] : [];
    injected.forEach(function (p) {
      // AC 钱包（AstraCore Wallet，工单 #555）：它的 DApp 浏览器注入的对象带 isAstraCore，有时为了兼容还带 isMetaMask，所以先认它
      var name = p.isAstraCore ? "AC 钱包" : p.isOkxWallet || p.isOKExWallet ? "OKX Wallet" : p.isBitKeep || p.isBitgetWallet ? "Bitget Wallet" : p.isTokenPocket ? "TokenPocket" :
        p.isImToken ? "imToken" : p.isTrust || p.isTrustWallet ? "Trust Wallet" : p.isRabby ? "Rabby" : p.isCoinbaseWallet ? "Coinbase Wallet" :
        p.isMetaMask ? "MetaMask" : "浏览器钱包";
      add(name.toLowerCase().replace(/\s/g, ""), name, p);
    });
    return out;
  }

  // 合并去重：同一个钱包对象只出现一次，优先用 EIP-6963 的名字和图标
  function list() {
    var all = announced.map(function (d) { return { id: d.info.rdns || d.info.uuid, name: d.info.name, icon: d.info.icon, provider: d.provider }; });
    legacy().forEach(function (w) {
      var dup = all.some(function (x) { return x.provider === w.provider || x.name === w.name; });
      if (!dup) all.push(w);
    });
    return all;
  }

  function saved() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function save(id) { try { localStorage.setItem(KEY, id); } catch (e) { /* 隐私模式不保存 */ } }
  // 钱包弹窗出来时，在屏幕顶部（钱包弹窗一般在下半屏）说明这一步在做什么、为什么放心；钱包一回应就收起
  // 只写事实（连接只读地址、授权对象是开源无管理员的合约、可随时取消），不说「绝对零风险」
  function safeText(a) {
    var m = a && a.method, d = (a && a.params && a.params[0] && a.params[0].data) || "";
    if (m === "eth_requestAccounts" || m === "wallet_requestPermissions") return "🔒 连接 / 登录只是让本站看到你的钱包地址（DeBox 还有昵称头像），<b>不会转走任何币，也不花一分钱</b>。";
    if (/"primaryType":"Permit"/.test((a && a.params && a.params[1]) || "")) return "🔒 这是一张<b>授权字条</b>：签名不花钱，签的时候不动你的币。签了以后，最多能动多少、给谁用、到什么时候，钱包里都写着，看清楚再点确认。";   // 2027-01-01：抢大 G。授权不是「确认身份」，不能说「不会动你的币」
    if (m === "personal_sign" || /^eth_signTypedData/.test(m || "")) return "🔒 这只是签名确认身份，<b>不是转账，不会动你的币</b>，也不花 Gas。";
    if (m !== "eth_sendTransaction") return "";
    /* 站长 2026-12-01：钱包（欧易等）在 Anubis 这种「网站帮你加进去的网络」上发交易时，会先弹「此交易……请确认使用的网络是否正确」，客户被吓到不敢点。
       这是钱包自己的提醒，网站去不掉；在这里先打招呼，并教他核对两样东西（网址、链 ID），对不上就取消 */
    var net = '<span class="ws-net">📱 钱包要是先弹「请确认使用的网络是否正确」：这是钱包对 Anubis 网络的常规提醒。网址是 <b>ailgns.dev</b>、网络是 <b>Anubis（链 ID 6714）</b>，点「网络正确，继续交易」就行；对不上就取消。</span>';
    if (/^0x095ea7b3/i.test(d)) return "🔒 <b>授权说明</b>：授权给的是本站托管合约 <span class=\"mono\">" + ("0x" + d.slice(34, 38) + "…" + d.slice(70, 74)) + "</span>。合约代码开源、<b>无管理员、无后门、谁都改不了</b>，只会在<b>你本人</b>下单或成交时转你的币，任何人（包括我们）都动不了。授权只需一次，不放心可随时在钱包里取消。" + net;
    return "🔒 这笔交易由你本人发起，金额以钱包里显示的为准；托管合约开源、无管理员、无后门，币只按合约规则走。" + net;
  }
  /* 站长 2026-11-27：「头顶提示总是存在，需要刷新才消失」。原来只在「钱包回话」时才收起；有的钱包把弹窗关掉后根本不回话（既不算同意也不算拒绝），
     提示就一直挂在页面顶上。现在多三条收起的路：① 最多挂 25 秒；② 客户点一下提示本身；③ 客户又在页面上点了别的东西、或者换了页面——
     能点到页面，说明钱包弹窗已经不在了。每次显示有自己的编号，旧的定时器不会误收新的提示。 */
  var safeSeq = 0, safeTimer = 0, safeAt = 0;
  function safeShow(t) {
    var el = document.getElementById("safe-tip");
    clearTimeout(safeTimer);
    if (!t) return el && el.remove();
    if (!el) { el = document.createElement("div"); el.id = "safe-tip"; el.className = "safe-tip"; document.body.appendChild(el); }
    el.innerHTML = t;
    var my = ++safeSeq; safeAt = Date.now();
    safeTimer = setTimeout(function () { if (my === safeSeq) safeShow(""); }, 25000);
  }
  try {
    document.addEventListener("pointerdown", function (e) {
      var el = document.getElementById("safe-tip"); if (!el) return;
      if (el.contains(e.target)) return safeShow(""); // 点提示本身：马上收起
      if (Date.now() - safeAt > 1500) safeShow(""); // 提示出来 1.5 秒以后还能点到页面：钱包弹窗已经不在了（1.5 秒内的点击多半就是点「连接」的那一下）
    }, true);
    window.addEventListener("hashchange", function () { if (document.getElementById("safe-tip")) safeShow(""); });
  } catch (e) { /* 监听加不上不影响连接钱包 */ }
  // 弹钱包时顺便显示说明。不改钱包对象本身（OKX 钱包内部会回调自己的 request，改了会无限循环）
  /* 钱包锁着或没选账户时会回一个空名单，以前被当成地址「undefined」拿去读链直接报错（2026-11-13 错误日志）：不是正常地址就当没连上 */
  var ADDR_OK = /^0x[0-9a-f]{40}$/i;
  // 钱包正在弹窗 / 刚用过钱包：记在 window.AIL_WALLET（n = 还没回话的请求数，t = 最近一次的时间）。
  // app.js 的自动换新版靠它判断「客户是不是正在钱包里确认」——这种时候绝不能刷新页面。只记要客户动手的请求，查账户 / 查链号这种不记
  var WS = window.AIL_WALLET = window.AIL_WALLET || { n: 0, t: 0 };
  var WS_SKIP = /^(eth_accounts|eth_chainId|net_version|wallet_getCapabilities|wallet_getCallsStatus)$/;
  /* 欧易（OKX）弹「此交易存在风险……请确认 AiLGNS 使用的网络是否正确」（站长 2026-12-27：点每日签到就弹，要全站去掉）。
     钱包停在 Anubis 这种自己加的网络上、网站又没说过自己用哪条链时，欧易拿不准就弹。所以签名 / 发交易前，网站先明确要一次 Anubis（欧易没有公开说明，这是按现象推的；11-30 站长的欧易上这样签不弹，但那次直接签也没弹）。
     只对欧易做，而且只在钱包已经停在 Anubis 时做：不会改客户的网络，也不多弹窗。拒绝、报错、不回话都照样往下走，绝不挡签名和交易；两次不回话就不再问。
     全站的签名和交易都从 ask() 过；新页面别直接 eth.request，tools/build.py 会提醒 */
  function isOkx(p) { try { return !!(p && (p.isOkxWallet || p.isOKExWallet || p === window.okxwallet)) || /OKApp|OKEx/i.test(navigator.userAgent || ""); } catch (e) { return false; } }
  var NET_ASK = /^(personal_sign|eth_signTypedData(_v[34])?|eth_sendTransaction)$/, netAt = 0, netMute = 0;
  function sayNet(eth) {
    if (!isOkx(eth) || netMute > 1 || Date.now() - netAt < 5000) return null;
    var LATE = {}, quiet = function (m, ms) {
      return Promise.race([Promise.resolve().then(function () { return eth.request(m); }), new Promise(function (ok) { setTimeout(function () { ok(LATE); }, ms); })]).catch(function () { return null; });
    };
    return quiet({ method: "eth_chainId" }, 2500).then(function (id) {
      if (Number(id) !== 6714) return null;
      return quiet({ method: "wallet_switchEthereumChain", params: [{ chainId: "0x1a3a" }] }, 4000).then(function (r) { if (r === LATE) netMute++; else netAt = Date.now(); });
    });
  }
  function ask(eth, a) {
    if (a && WS_SKIP.test(a.method || "")) return ask0(eth, a);
    WS.n++; WS.t = Date.now();
    var fin = function () { WS.n = Math.max(0, WS.n - 1); WS.t = Date.now(); }, p;
    try { var net = a && NET_ASK.test(a.method || "") ? sayNet(eth) : null; p = net ? net.then(function () { return ask0(eth, a); }) : ask0(eth, a); } catch (e) { fin(); throw e; }
    return p.then(function (v) { fin(); return v; }, function (e) { fin(); throw e; });
  }
  function ask0(eth, a) {
    var t = safeText(a);
    if (t) safeShow(t);
    // 个别安卓钱包发交易时不自己估 Gas，直接回「"gas" is missing」（2026-11-15 错误日志，预言家上链预测）：
    // 只在钱包这么报错、而且我们确实没填 gas 时，先估一下（多留三成）带上 gas 再发一次；估不出来就按原来的错误报
    var send = function () {
      return Promise.resolve().then(function () { return eth.request(a); }).catch(function (e) {
        var tx = a && a.method === "eth_sendTransaction" && a.params && a.params[0], m = "";
        try { m = String((e && e.message) || "") + " " + (typeof e === "string" ? e : JSON.stringify(e)); } catch (e2) {}
        if (!tx) throw e;
        var copy = function () { var o = {}; Object.keys(tx).forEach(function (k) { o[k] = tx[k]; }); return o; };
        if (!tx.gas && /gas\\?"? is missing|missing gas/i.test(m)) {
          return Promise.resolve().then(function () { return eth.request({ method: "eth_estimateGas", params: [tx] }); }).then(function (g) {
            var n = parseInt(g, 16); if (!(n > 0)) throw e;
            var tx2 = copy(); tx2.gas = "0x" + Math.ceil(n * 1.3).toString(16);
            return eth.request({ method: "eth_sendTransaction", params: [tx2] });
          }, function () { throw e; });
        }
        // 2026-11-16 错误日志（苹果、安卓共 8 次，卡牌市场和盘口）：钱包把 Gas 小费填成 0，链要求至少 12 Gwei，
        // 交易被拒「transaction gas price below minimum: gas tip cap 0, minimum needed 12000000000」。
        // 只在钱包这么报错、而且我们没指定过 Gas 价时，把小费填够再发一次（链的基础费是 0，多出的上限用不到，不会多花钱）
        if (!tx.gasPrice && !tx.maxPriorityFeePerGas && /gas price below minimum|gas tip cap|tip cap .* minimum|max priority fee per gas (too low|below)/i.test(m)) {
          var need = 0; try { var mm = m.match(/minimum needed (\d+)/i); if (mm) need = Number(mm[1]); } catch (e3) {}
          return Promise.resolve().then(function () { return eth.request({ method: "eth_maxPriorityFeePerGas", params: [] }); }).catch(function () { return "0x0"; }).then(function (h) {
            var tip = Math.max(need, parseInt(h, 16) || 0, 12e9);
            var tx2 = copy(); tx2.maxPriorityFeePerGas = "0x" + Math.ceil(tip).toString(16); tx2.maxFeePerGas = "0x" + Math.ceil(tip * 2).toString(16);
            return eth.request({ method: "eth_sendTransaction", params: [tx2] });
          });
        }
        throw e;
      });
    };
    return send().then(function (r) { if (t) safeShow(""); if (a && a.method === "eth_requestAccounts" && !(r && ADDR_OK.test(String(r[0])))) throw new Error("钱包没有给出地址。请先在钱包里解锁、选好账户，再回来点一次。"); try { noteInbox(a, r, eth); } catch (e) {} return r; }, function (e) { if (t) safeShow(""); throw e; });
  }
  // 🔔 钱包一返回交易哈希就告诉收件箱（每笔操作即时通知，2026-11-11）；拿到地址也顺手记一下，铃铛好亮未读数。出错不影响交易本身
  // 🛡 客户现在连着的钱包地址（防转错 addrguard.js：自己的地址完整显示、能复制）。各页面不管走哪条路问到地址，都在这里记一下
  var acct = "";
  function setAcct(x) {
    x = ADDR_OK.test(String(x || "")) ? String(x).toLowerCase() : "";
    if (x === acct) return;
    acct = x;
    try { if (window.AIL && window.AIL.addrGuardRefresh) window.AIL.addrGuardRefresh(); } catch (e) { /* 忽略 */ }
  }
  // 钱包里换了账户，网站要跟着换（站长 2026-12-25：会员几乎人人有好几个账户，切了账户网站还是老账户、老数据）。
  // 以前只靠钱包自己报「换了」：有的钱包不报，有的页面没接。现在两条路都走 tell()：钱包报的、本站回头问出来的（recheck）。
  // 先让各页改掉自己记着的地址（listeners），再把「自己不会重画」的那几页重画一次。told = 各页现在知道的账户
  var told = "", hooked = [], REDRAW = /^(names|genesis|lp|stocks|rank|bonus|lucky|airdrop|topics)$/;
  function tell(a) {
    a = Array.isArray(a) ? a : a ? [a] : [];
    var x = ADDR_OK.test(String(a[0] || "")) ? String(a[0]).toLowerCase() : "", same = x === told;
    told = x; silentP = null; silentAt = 0;
    setAcct(x);
    listeners.forEach(function (fn) { try { fn(x ? a : []); } catch (e) { setTimeout(function () { throw e; }, 0); } }); // 一页出错不连累别的页，错误照样进日志
    if (x && !same) redraw(0);
  }
  function redraw(n) {
    if (!REDRAW.test(location.hash.replace(/^#\/?/, "").split(/[\/?]/)[0])) return;
    var ae = document.activeElement;
    if ((ae && /INPUT|TEXTAREA|SELECT/.test(ae.tagName) && ae.value) || busyNow()) { if (n < 40) setTimeout(function () { redraw(n + 1); }, 1500); return; } // 正在打字、有交易在等钱包确认：等空了再画
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  }
  function busyNow() { return WS.n > 0 && Date.now() - WS.t < 120000; }
  // 当前这个钱包自己说的账户：和各页记着的不一样，就通知各页（别的钱包答的只记地址，不通知，免得地址和钱包对不上）
  function heard(x) {
    setAcct(x);
    if (!acct || acct === told) return;
    if (!told) { told = acct; return; }
    var y = acct; setTimeout(function () { if (acct === y && told !== y) tell([y]); }, 0);
  }
  // 有的钱包（多见于手机钱包自带的浏览器）换了账户不通知网页：回到本页、切换页面时各问一次，页面开着时每 4 秒问一次「现在是哪个账户」。
  // 只问，不弹窗。没连过钱包、页面在后台、正在等客户确认交易时都不问；钱包回空的（锁屏）不当成换账户；连着 3 次问不到就停，等客户回到本页再问
  var asking = 0, askBad = 0;
  function recheck(e) {
    if (e) askBad = 0;
    if (!current || !acct || document.hidden || busyNow() || askBad > 2 || (asking && Date.now() - asking < 60000)) return;
    var p = current.provider; asking = Date.now();
    Promise.resolve().then(function () { return p.request({ method: "eth_accounts" }); }).then(function (a) {
      asking = 0;
      if (!a || !ADDR_OK.test(String(a[0]))) { askBad++; return; }
      askBad = 0;
      if (current && current.provider === p) heard(a[0]);
    }, function () { asking = 0; askBad++; });
  }
  setInterval(recheck, 4000);
  ["focus", "pageshow", "hashchange"].forEach(function (k) { window.addEventListener(k, recheck); });
  document.addEventListener("visibilitychange", recheck);
  // 「换钱包」：已经授权过的钱包再连一次，只会原样给回老账户，客户点了像没反应。先请钱包把「选账户」弹出来；不支持的钱包照旧连一次
  function reselect() {
    var ws = list(); // 装了好几个钱包的（电脑上常见）先选哪个钱包；没选就还用原来的
    return (ws.length > 1 ? picker(ws).then(use) : choose()).then(function (p) {
      var plain = function () { return ask(p, { method: "eth_requestAccounts" }); };
      return new Promise(function (ok, no) {
        var t = setTimeout(function () { plain().then(ok, no); }, 20000); // 个别钱包不认识这个请求又不回话：20 秒后照旧连一次
        ask(p, { method: "wallet_requestPermissions", params: [{ eth_accounts: {} }] }).then(function () { clearTimeout(t); plain().then(ok, no); }, function (e) {
          clearTimeout(t);
          if (e && (e.code === 4001 || /reject|denied|cancel/i.test(String(e.message || "")))) return no(e); // 客户自己点了取消
          plain().then(ok, no);
        });
      });
    });
  }
  function noteInbox(a, r, eth) {
    if (a && (a.method === "eth_requestAccounts" || a.method === "eth_accounts") && r && r[0]) { if (current && eth === current.provider) heard(r[0]); else setAcct(r[0]); }
    var ib = window.AIL && window.AIL.inbox; if (!ib || !a) return;
    if (a.method === "eth_sendTransaction" && ib.tx) ib.tx(r, a.params && a.params[0] && a.params[0].from);
    else if ((a.method === "eth_requestAccounts" || a.method === "eth_accounts") && r && r[0] && ib.acct) ib.acct(r[0]);
  }
  function use(w) {
    if (current && current.provider === w.provider) return w.provider;
    current = w;
    save(w.id);
    if (w.provider.on && hooked.indexOf(w.provider) < 0) { // 同一个钱包只接一次；换到别的钱包以后，老钱包报的不再理
      hooked.push(w.provider);
      w.provider.on("accountsChanged", function (a) { if (!current || current.provider === w.provider) tell(a); });
    }
    return w.provider;
  }

  // 等 EIP-6963 钱包报到（一般几十毫秒内）
  function settle() { return new Promise(function (ok) { setTimeout(ok, 120); }); }

  // 静默询问单个本地钱包是否已授权本站（绝不弹窗，800ms 超时防插件卡死）
  function peek(w) {
    return Promise.race([
      Promise.resolve().then(function () { return w.provider.request({ method: "eth_accounts" }); }).then(function (a) {
        return a && ADDR_OK.test(String(a[0])) ? { w: w, a: String(a[0]).toLowerCase() } : null;
      }, function () { return null; }),
      new Promise(function (ok) { setTimeout(function () { ok(null); }, 800); })
    ]);
  }
  // 从全部本地钱包里按优先级自动识别已授权钱包（上次记住的 > 浏览器默认注入 > 其它本地插件）
  function findAuto(ws) {
    if (!ws || !ws.length) return Promise.resolve(null);
    var id = saved(), ordered = ws.slice();
    ordered.sort(function (a, b) {
      var sa = a.id === id ? 0 : a.provider === window.ethereum ? 1 : 2;
      var sb = b.id === id ? 0 : b.provider === window.ethereum ? 1 : 2;
      return sa - sb;
    });
    return Promise.all(ordered.map(peek)).then(function (res) {
      for (var i = 0; i < res.length; i++) if (res[i]) return res[i];
      return null;
    });
  }

  // 自动识别本地钱包：当前已连 > 上次记住的 > 唯一本地钱包 > 自动探测已授权的本地钱包 > 浏览器当前默认本地钱包（换钱包点已连地址走 reselect）
  function choose() {
    if (current) return Promise.resolve(current.provider);
    return settle().then(function () {
      var ws = list(), id = saved();
      var hit = ws.filter(function (w) { return w.id === id; })[0];
      if (hit) return use(hit);
      if (ws.length === 1) return use(ws[0]);
      if (ws.length > 1) {
        return findAuto(ws).then(function (found) {
          if (found) return use(found.w);
          var def = ws.filter(function (w) { return w.provider === window.ethereum; })[0] || ws[0];
          return use(def);
        });
      }
      noWallet();
      throw new Error("没有检测到钱包，请按提示在钱包 App 里打开本站");
    });
  }

  // 不弹窗：自动探测所有本地钱包，已授权过本站的直接拿到地址（1.5 秒内并发/连点复用同一请求，防止快速切页轰炸钱包 WebView IPC）
  var silentP = null, silentAt = 0;
  function silent() {
    if (silentP && Date.now() - silentAt < 1500) return silentP;
    silentAt = Date.now();
    silentP = (current ? Promise.resolve() : settle()).then(function () {
      var ws = current ? [current] : list();
      if (!ws.length) { silentP = null; return null; }
      return findAuto(ws).then(function (found) {
        if (!found) { silentP = null; return null; }
        use(found.w);
        heard(found.a);
        return found.a;
      }, function () { silentP = null; return null; });
    });
    return silentP;
  }

  // 钱包图标：钱包自己报的图标（EIP-6963）优先，否则用本站存的官方图标，都没有就用首字母
  var LOGOS = { "OKX Wallet": "okx", "Bitget Wallet": "bitget", "TokenPocket": "tokenpocket", "MetaMask": "metamask", "Trust Wallet": "trust", "imToken": "imtoken", "AC 钱包": "astracore" };
  function logoHtml(name, icon) {
    var letter = '<span class="wicon">' + A.esc(String(name).slice(0, 1)) + "</span>";
    var src = icon || (LOGOS[name] ? "icons/wallets/" + LOGOS[name] + ".png?v=1" : "");
    if (!src) return letter;
    // 图片加载失败就换成首字母（onerror 里只能用单引号，别的写法会把属性截断）
    return '<img class="wlogo" src="' + A.esc(src) + '" alt="" data-l="' + A.esc(String(name).slice(0, 1)) + '" onerror="this.replaceWith(Object.assign(document.createElement(\'span\'),{className:\'wicon\',textContent:this.dataset.l}))">';
  }
  function iconHtml(w) { return logoHtml(w.name, w.icon); }

  function sheet(html) {
    var m = document.createElement("div");
    m.className = "modal";
    m.innerHTML = '<div class="modal-box">' + html + "</div>";
    document.body.appendChild(m);
    function close() { m.remove(); }
    m.addEventListener("click", function (e) { if (e.target === m || e.target.closest("[data-close]")) close(); });
    return { el: m, close: close };
  }

  function picker(ws) {
    return new Promise(function (ok, fail) {
      var s = sheet('<div class="card-head"><h2>选择钱包</h2><button class="ghost" data-close style="padding:4px 12px">关闭</button></div>' +
        '<p class="note" style="margin:-6px 0 0">检测到 ' + ws.length + " 个钱包，选一个继续（会记住你的选择）</p>" +
        '<div class="wlist">' + ws.map(function (w, i) { return '<button class="wbtn" data-i="' + i + '">' + iconHtml(w) + "<span>" + A.esc(w.name) + "</span></button>"; }).join("") + "</div>");
      s.el.addEventListener("click", function (e) {
        var b = e.target.closest("[data-i]");
        if (b) { s.close(); ok(ws[Number(b.getAttribute("data-i"))]); }
        else if (e.target === s.el || e.target.closest("[data-close]")) fail(new Error("没有选择钱包"));
      });
    });
  }

  // 是不是从手机桌面图标打开的（添加到主屏幕）
  function standalone() { return !!((window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || navigator.standalone); }

  // 没有钱包：手机给"在钱包 App 里打开"，电脑给安装链接
  function noWallet() {
    var url = location.href, bare = url.replace(/^https?:\/\//, "");
    var mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    var apps = [
      ["OKX Wallet", "okx://wallet/dapp/url?dappUrl=" + encodeURIComponent(url)],
      ["Bitget Wallet", "bitkeep://bkconnect?action=dapp&url=" + encodeURIComponent(url)],
      ["TokenPocket", "tpdapp://open?params=" + encodeURIComponent(JSON.stringify({ url: url }))],
      ["MetaMask", "https://metamask.app.link/dapp/" + bare],
      ["Trust Wallet", "https://link.trustwallet.com/open_url?coin_id=60&url=" + encodeURIComponent(url)],
      ["imToken", "imtokenv2://navigate/DappView?url=" + encodeURIComponent(url)],
      // AC 钱包（工单 #555，2026-11-29）：安装包里只登记了 WalletConnect（astracore://wc）和活动页两种跳转，没有「带着网址打开 DApp」的入口，
      //   所以不给跳转链接：点了复制网址，并写明三步（打开 AC 钱包 → 进它的浏览器 → 粘贴打开）
      ["AC 钱包", ""]
    ];
    var installs = [["MetaMask", "https://metamask.io/download/"], ["OKX Wallet", "https://www.okx.com/web3"], ["Bitget Wallet", "https://web3.bitget.com/"]];
    var s = sheet('<div class="card-head"><h2>' + (mobile ? "到钱包 App 里操作" : "没有检测到钱包") + '</h2><button class="ghost" data-close style="padding:4px 12px">关闭</button></div>' +
      '<p class="note" style="margin:-6px 0 0">' + (mobile ? "这里连不了钱包（桌面图标和普通浏览器都一样）。点你手机上装的钱包，会自动跳过去并打开<b>当前这一页</b>，在那里连接、确认就行：" : "请先安装一个浏览器钱包插件，装好后刷新本页：") + "</p>" +
      '<div class="wlist">' + (mobile ? apps : installs).map(function (a) {
        if (!a[1]) return '<button type="button" class="wbtn" id="w-ac">' + logoHtml(a[0]) + "<span>" + a[0] + "</span></button>";
        return '<a class="wbtn" href="' + a[1] + '"' + (mobile ? "" : ' target="_blank" rel="noopener"') + '>' + logoHtml(a[0]) + "<span>" + a[0] + "</span></a>";
      }).join("") + "</div>" +
      '<p class="note w-ach" id="w-ach" hidden></p>' +
      '<div class="copy"><span class="mono">' + A.esc(url) + '</span><button class="ghost" id="w-copy">复制网址</button></div>' +
      '<p class="note" style="margin:0">没有反应的话：复制网址，打开钱包 App 的「发现 / DApp 浏览器」粘贴打开。</p>');
    var acb = s.el.querySelector("#w-ac");
    if (acb) acb.onclick = function () {
      var h = s.el.querySelector("#w-ach");
      (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(function () {
        h.textContent = "✅ 网址已复制。AC 钱包不能从这里直接跳进网页：① 打开 AC 钱包 App ② 进它的「浏览器」 ③ 在顶部地址栏粘贴打开，就能连钱包交易。打开后可以在 AC 钱包里收藏本站，下次直接从那里进。";
      }, function () {
        h.textContent = "AC 钱包不能从这里直接跳进网页：先点下面的「复制网址」，再 ① 打开 AC 钱包 App ② 进它的「浏览器」 ③ 在顶部地址栏粘贴打开。";
      }).then(function () { h.hidden = false; });
    };
    s.el.querySelector("#w-copy").onclick = function () {
      var b = this;
      (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(function () { b.textContent = "已复制"; }, function () { b.textContent = "请手动复制"; });
    };
  }

  A.wallets = {
    list: list,
    choose: choose,
    ask: ask,
    sayNet: function (eth) { return Promise.resolve(sayNet(eth)); }, // 没法走 ask() 的地方（斗地主牌桌）签名 / 发交易前先调一下
    openIn: noWallet, // 弹出「在钱包 App 里打开」
    standalone: standalone,
    silent: silent,
    current: function () { return current && current.provider; },
    name: function () { return current && current.name; },
    forget: function () { current = null; silentP = null; silentAt = 0; try { localStorage.removeItem(KEY); } catch (e) { /* 忽略 */ } },
    onAccounts: function (fn) { listeners.push(fn); },
    reselect: reselect, // 弹出钱包的「选账户」（换钱包用）
    account: function () { return acct; } // 现在连着的地址（小写；没连就是空）
  };

  // ---------- 添加到手机桌面：精准识别全机型与宿主 + 可视化选栏 + 一屏清晰图解 ----------
  var UA = navigator.userAgent || "";
  function ver(re) { var m = UA.match(re); return m ? parseInt(m[1], 10) : 0; }
  var isIPad = /iPad/i.test(UA) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  var isIOS = /iPhone|iPad|iPod/i.test(UA) || isIPad;
  var isHarmonyNext = /OpenHarmony|ArkWeb/i.test(UA);
  var isAndroid = /Android/i.test(UA);
  var isMobile = isIOS || isAndroid || isHarmonyNext || (/Mobile|Phone|Tablet/i.test(UA) && !/Windows NT|Macintosh/i.test(UA));
  var walletUA = /OKApp|OKEx|TokenPocket|BitKeep|Bitget|imToken|MetaMaskMobile|Trust\/|TrustWallet|AstraCore|CoinbaseWallet|Rainbow/i.test(UA);
  var ENV = {
    ios: isIOS,
    ipad: isIPad,
    iosVer: Math.max(ver(/OS (\d+)_/), /CriOS|FxiOS|EdgiOS/.test(UA) ? 0 : ver(/Version\/(\d+)/)), // iOS 26 起 Safari 系统版本冻结在 18，真实版本在 Version/26
    android: isAndroid,
    harmonyNext: isHarmonyNext, // 纯血鸿蒙 5/6（UA 不带 Android，以前会被误判为电脑）
    harmonyOld: !isHarmonyNext && /HarmonyOS|HMSCore/i.test(UA),
    mobile: isMobile,
    debox: /DeBox/i.test(UA),
    wechat: /MicroMessenger/i.test(UA),
    qq: /\bQQ\/[\d.]/i.test(UA), // QQ App 内置浏览器（安卓 QQ/微信 UA 同时带 MQQBrowser，必须先判 QQ/微信）
    baidu: /baiduboxapp/i.test(UA),
    social: /DingTalk|Weibo|AlipayClient|Lark|Feishu|BytedanceWebview|aweme|NewsArticle|Toutiao|xhs|discover|Telegram/i.test(UA),
    walletUA: walletUA,
    honor: /HONORBrowser|HihonorBrowser|MagicBrowser/i.test(UA) || (/HONOR/i.test(UA) && /HuaweiBrowser/i.test(UA)),
    huawei: !/HONORBrowser|HihonorBrowser|MagicBrowser/i.test(UA) && (/HuaweiBrowser|ArkWeb|OpenHarmony/i.test(UA)),
    xiaomi: /MiuiBrowser|XiaoMi|Mint\//i.test(UA),
    vivo: /VivoBrowser/i.test(UA),
    oppo: /HeyTapBrowser|OppoBrowser|ColorOSBrowser/i.test(UA),
    samsung: /SamsungBrowser/i.test(UA),
    qqBrowser: /MQQBrowser/i.test(UA) && !/\bQQ\/[\d.]/i.test(UA) && !/MicroMessenger/i.test(UA),
    quark: /Quark/i.test(UA),
    uc: /UCBrowser/i.test(UA) && !/Quark/i.test(UA),
    edge: /EdgA|EdgiOS/i.test(UA),
    firefox: /Firefox|FxiOS/i.test(UA),
    iosChrome: /CriOS/i.test(UA),
    iosEdge: /EdgiOS/i.test(UA),
    iosFirefox: /FxiOS/i.test(UA),
    iosOther: isIOS && /UCBrowser|MQQBrowser|Quark|baiduboxapp|SogouMobileBrowser|Alook|Opera|OPiOS|DuckDuckGo/i.test(UA)
  };
  ENV.inApp = ENV.wechat || ENV.qq || ENV.debox || ENV.baidu || ENV.social;
  ENV.androidWv = isAndroid && /; wv\)/i.test(UA) && !ENV.inApp && !walletUA;
  ENV.iosWv = isIOS && !/Safari\//i.test(UA) && !ENV.iosChrome && !ENV.iosEdge && !ENV.iosFirefox && !ENV.iosOther && !ENV.inApp && !walletUA;
  ENV.chrome = (isAndroid || isHarmonyNext) && /Chrome\//.test(UA) && !(ENV.huawei || ENV.honor || ENV.xiaomi || ENV.vivo || ENV.oppo || ENV.samsung || ENV.qqBrowser || ENV.uc || ENV.quark || ENV.edge || ENV.firefox || ENV.inApp || ENV.androidWv || walletUA);

  // 手机品牌与高熵机型补充（解决安卓 Chrome 110+ 把 UA 冻结成 "Android 10; K" 导致误报老版本）
  var MODEL0 = (UA.match(/Android [\d.]+; (?:[a-z]{2}-[a-z]{2}; )?([^;)]+?)(?: Build|\))/i) || [])[1] || "";
  var MODEL = MODEL0 === "K" ? "" : MODEL0;
  var HI_MODEL = "", HI_VER = 0;
  if (navigator.userAgentData && navigator.userAgentData.getHighEntropyValues) {
    navigator.userAgentData.getHighEntropyValues(["model", "platformVersion"]).then(function (d) {
      if (d && d.model) HI_MODEL = String(d.model).trim();
      if (d && d.platformVersion) HI_VER = parseInt(String(d.platformVersion).split(".")[0], 10) || 0;
      var el = document.querySelector(".wz-dev[data-auto='1']");
      if (el) el.textContent = "✓ 已识别：" + deviceLine();
    }).catch(function () {});
  }
  function modelStr() { return HI_MODEL || MODEL; }
  function brand() {
    if (ENV.ios) return ENV.ipad ? "iPad" : "iPhone";
    var m = modelStr() + " " + UA;
    if (/HONOR|Hihonor/i.test(m)) return "荣耀";
    if (/HUAWEI|HarmonyOS|OpenHarmony|ArkWeb|Huawei/i.test(m)) return "华为";
    if (/Xiaomi|Redmi|POCO|MiuiBrowser|\b(MI|M\d{4}|2\d{3}[A-Z0-9]{5,})\b/i.test(m)) return "小米";
    if (/vivo|\bV\d{4}|iQOO/i.test(m)) return "vivo";
    if (/OPPO|realme|OnePlus|HeyTap|\b(CPH|PJ|PH|PG|PE|RMX)/i.test(m)) return "OPPO";
    if (/\bSM-|Samsung/i.test(m)) return "三星";
    if (/Pixel/i.test(m)) return "Google";
    return ENV.mobile ? "安卓手机" : "";
  }
  function walletBrand() {
    var ws = list();
    if (ws.length) return ws[0].name;
    if (/AstraCore/i.test(UA)) return "AC 钱包";
    if (/OKApp|OKEx/i.test(UA)) return "OKX 钱包";
    if (/TokenPocket/i.test(UA)) return "TokenPocket";
    if (/BitKeep|Bitget/i.test(UA)) return "Bitget 钱包";
    if (/imToken/i.test(UA)) return "imToken";
    if (/MetaMaskMobile/i.test(UA)) return "MetaMask";
    if (/Trust/i.test(UA)) return "Trust Wallet";
    return "钱包 App";
  }
  var installPrompt = null; // Chrome / Edge / 三星等浏览器的原生一键安装事件
  // 注册 Service Worker：浏览器才会触发一键安装，同时负责离线壳页缓存（sw.js）
  if ("serviceWorker" in navigator) window.addEventListener("load", function () { navigator.serviceWorker.register("/sw.js").catch(function () { /* 不支持也不影响使用 */ }); });
  window.addEventListener("beforeinstallprompt", function (e) { e.preventDefault(); installPrompt = e; });

  // 教程示意图：用真实手机浏览器工具栏结构画出来，红框标出要点的地方
  var I = {
    share: '<svg viewBox="0 0 24 24"><path d="M12 3v12M7.5 7.5 12 3l4.5 4.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M8 10H6a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7a2 2 0 0 0-2-2h-2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    plus: '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="4" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 8.5v7M8.5 12h7" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    dots: "···", kebab: "⋮", menu: "≡", grid: "∷"
  };
  function bar(items, pos) { // 浏览器工具栏：[文字, 是否标红]；pos="top" 表示顶部栏
    return '<div class="mk-bar' + (pos === "top" ? " top" : "") + '">' + items.map(function (x) { return '<span class="' + (x[1] ? "hl" : "") + '">' + x[0] + "</span>"; }).join("") + "</div>";
  }
  function menu(items, title) { // 弹出菜单：[图标, 文字, 是否标红]
    return '<div class="mk-menu">' + (title ? '<div class="mk-title">' + title + "</div>" : "") + items.map(function (x) {
      return '<div class="mk-item' + (x[2] ? " hl" : "") + '"><i>' + x[0] + "</i><span>" + x[1] + "</span></div>";
    }).join("") + "</div>";
  }
  var ICON = '<img src="/favicon.png?v=hx3" alt="">';
  var DIALOG = '<div class="mk-dlg"><div class="mk-dlg-h"><span>取消</span><b>添加到主屏幕</b><span class="hl">添加</span></div><div class="mk-dlg-b">' + ICON + "<div><b>AiLGNS</b><small>https://ailgns.dev</small></div></div>" +
    '<div class="mk-dlg-t"><span>作为网页 App 打开</span><i class="mk-switch"></i></div></div>';
  var ADROID_DLG = '<div class="mk-dlg"><div class="mk-dlg-b">' + ICON + "<div><b>AiLGNS</b><small>ailgns.dev</small></div></div>" + '<div class="mk-dlg-h"><span>取消</span><span class="hl">安装 / 添加</span></div></div>';
  var HOME = '<div class="mk-home"><i></i><i></i><i></i><span>' + ICON + "<small>AiLGNS</small></span><i></i><i></i><i></i><i></i></div>";
  function wxSheet(items) { // 微信 / QQ / DeBox 底部一排圆形图标
    return '<div class="mk-wx">' + items.map(function (x) { return '<span class="' + (x[2] ? "hl" : "") + '"><i>' + x[0] + "</i><small>" + x[1] + "</small></span>"; }).join("") + "</div>";
  }
  var SHARE_SHEET = '<div class="mk-sheet"><div class="mk-apps"><i></i><i></i><i></i><i></i></div>' + menu([["⎘", "拷贝"], ["☆", "添加到个人收藏"], [I.plus, "添加到主屏幕", 1]]) + "</div>";
  var COPY_BOX = '<div class="app-copy"><span class="mono">https://ailgns.dev/#/app</span><button type="button" data-copy>📋 复制网址</button></div>';
  var PERM_ANDROID = "点了添加但桌面没图标：去手机<b>「设置 → 应用 → 应用管理 → 找到当前浏览器 → 权限」</b>，打开<b>「桌面快捷方式」</b>（或「创建桌面快捷方式」）为「允许」，再回来添加一次。";

  // 每套教程：保持 name / dev / note 单行格式供 tools/gen-sitemap.js 自动抽取给 AI 客服
  var GUIDES = {
    safari26: {
      name: "iPhone · Safari（iOS 26 新版紧凑栏）", dev: "iPhone", note: "iOS 26 默认把 Safari 底部收成了紧凑浮条，分享藏在<b>右下角「···」</b>里（如果底部中间直接能看到分享图标，点上方切换到「经典底栏」）。",
      safariBar: 1,
      steps: [
        ["点屏幕底部浮条<b>右边的「···」</b>。<br><small>如果界面左侧有「≡」且右边没有「···」，点「≡」效果相同。</small>", bar([["‹"], ["ailgns.dev"], [I.dots, 1]])],
        ["在弹出的菜单里点<b>「分享」</b>（方框加向上箭头）。", menu([[I.share, "分享", 1], ["☆", "添加到个人收藏"], ["⌕", "在页面上查找"]])],
        ["分享面板出来后<b>往上滑</b>，点<b>「更多」/「查看更多」</b>，再点<b>「添加到主屏幕」</b>。<br><small>直接看到「添加到主屏幕」的直接点它。</small>", '<div class="mk-sheet"><div class="mk-apps"><i></i><i></i><i></i><i></i></div>' + menu([["⎘", "拷贝"], ["⋯", "查看更多", 1], [I.plus, "添加到主屏幕", 1]]) + "</div>"],
        ["确认<b>「作为网页 App 打开」</b>开关是绿色的，点右上角<b>「添加」</b>，回到桌面就能看到 AiLGNS 图标。", DIALOG]
      ],
      alt: { title: "还是找不到「添加到主屏幕」？", steps: ["分享面板拉到最底，点「编辑操作」，把「添加到主屏幕」勾选加上，再回去点。", "如果在「设置 → App → Safari 浏览器」里改成过「底部/顶部标签页」，请点上方切到「经典底栏」教程。"] }
    },
    safari: {
      name: "iPhone · Safari（iOS 15~18 经典底栏）", dev: "iPhone", note: "请确认是在 iPhone 自带的 <b>Safari</b>（蓝色指南针图标）里打开；如果底部没有分享图标、只有右下角「···」，请点上方切到「iOS 26 新版紧凑栏」。",
      safariBar: 1,
      steps: [
        ["点屏幕<b>底部中间的「分享」按钮</b>（方框加向上箭头）。", bar([["‹"], ["›"], [I.share, 1], ["📖"], ["⧉"]])],
        ["分享面板弹出后<b>往上滑</b>，找到并点<b>「添加到主屏幕」</b>。", SHARE_SHEET],
        ["保持<b>「作为网页 App 打开」</b>开启，点右上角<b>「添加」</b>。", DIALOG],
        ["回到桌面即可看到 <b>AiLGNS</b> 图标，以后直接点它全屏打开。", HOME]
      ],
      alt: { title: "底部没有「分享」按钮 / 列表里找不到「添加到主屏幕」？", steps: ["底部只有网址浮条 + 右下角「···」：这是 iOS 26 新布局，点上方切到「iOS 26 新版紧凑栏」照做。", "分享面板拉到最底下点「编辑操作」，把「添加到主屏幕」勾出来即可。", "若顶部没有地址栏/底部是别的 App 工具栏，说明不在 Safari 里，请复制网址到 Safari 打开。"] }
    },
    ipad: {
      name: "iPad · Safari", dev: "iPad", note: "iPad 的 Safari 分享按钮不在底部，而在<b>顶部地址栏右侧</b>（方框加向上箭头）。",
      steps: [
        ["点屏幕<b>右上角地址栏旁的「分享」按钮</b>（方框加向上箭头）。", bar([["‹"], ["›"], ["ailgns.dev"], [I.share, 1], ["＋"]], "top")],
        ["在弹出的菜单里往下滑，点<b>「添加到主屏幕」</b>。", SHARE_SHEET],
        ["保持<b>「作为网页 App 打开」</b>开启，点<b>「添加」</b>，回到主屏幕即可看到 AiLGNS 图标。", DIALOG]
      ],
      alt: { title: "没看到「添加到主屏幕」？", steps: ["点分享菜单最底下的「编辑操作」，把「添加到主屏幕」添加进列表。", "确认用的是 iPad 自带 Safari，不是微信/DeBox 内置窗口。"] }
    },
    ioschrome: {
      name: "iPhone · Chrome / Edge / Firefox", dev: "iPhone", note: "iOS 16.4 以上系统的 Chrome / Edge / Firefox 也能直接添加到主屏幕；老系统请换自带 Safari。",
      steps: [
        ["点<b>地址栏右侧的「分享」图标</b>（方框加向上箭头；Edge/Firefox 可点底部「≡ / ···」→「分享」）。", bar([["ailgns.dev"], [I.share, 1], ["⋯"]], "top")],
        ["往上滑找到并点<b>「添加到主屏幕」</b>。", menu([["⎘", "复制"], [I.plus, "添加到主屏幕", 1], ["☆", "添加书签"]])],
        ["点右上角<b>「添加」</b>，桌面即出现 AiLGNS 图标。", DIALOG]
      ],
      alt: { title: "菜单里没有「添加到主屏幕」？", steps: ["系统低于 iOS 16.4 或当前浏览器精简了该入口：复制网址 https://ailgns.dev/#/app，打开 iPhone 自带 Safari 粘贴打开，按 Safari 步骤添加。"] }
    },
    iosother: {
      name: "iPhone · 夸克 / UC / 百度等浏览器", dev: "iPhone", note: "苹果系统限制第三方国产浏览器（夸克、UC、QQ浏览器、百度等）把网页加到桌面，请换 iPhone 自带 <b>Safari</b> 打开。",
      steps: [
        ["先点下面按钮复制本页网址。", COPY_BOX],
        ["回到桌面打开 <b>Safari</b>（蓝色指南针图标），点地址栏粘贴并访问。", bar([["🧭 Safari"], ["粘贴并前往", 1]])],
        ["在 Safari 里打开后，本页会自动切换成 Safari 专属步骤，3 步完成安装。", HOME]
      ]
    },
    harmony: {
      name: "华为 · 鸿蒙 5 / 6（纯血鸿蒙浏览器）", dev: "华为", note: "纯血鸿蒙（HarmonyOS 5 / 6）自带浏览器在网页里可直接<b>「添加至桌面」</b>，无需装任何安装包。",
      steps: [
        ["点屏幕底部<b>右下角的「∷」</b>（四个点，部分版本是「···」或「≡」）。", bar([["‹"], ["›"], ["⌂"], ["⧉"], [I.grid, 1]])],
        ["在弹出面板里点<b>「添加至桌面」</b>。<br><small>如果第一屏没看到，往左滑一页或点「工具箱 / 添加至 → 桌面」。</small>", menu([["☆", "添加至书签"], [I.plus, "添加至桌面", 1], ["🧰", "工具箱"], ["⚙", "设置"]], "菜单")],
        ["名称保留 AiLGNS，点<b>「添加」</b>或<b>「✔」</b>，回到桌面即可看到图标（右下角带小标志属正常）。", ADROID_DLG]
      ],
      alt: { title: "面板里找不到「添加至桌面」？", steps: ["先点「添加至书签」收藏当前页面。", "回到浏览器首页，点「我的 → 书签/收藏」，<b>长按</b> AiLGNS 这条 → 选「添加至桌面」。"] },
      perm: "鸿蒙 5 / 6 桌面没出现图标：去手机<b>「设置 → 应用和元服务 → 浏览器 → 权限」</b>，允许<b>「创建桌面快捷方式」</b>（或桌面右滑到最后一屏查看），再重新添加。"
    },
    huawei: {
      name: "华为 · 鸿蒙 3 / 4 自带浏览器", dev: "华为", note: "华为老版鸿蒙 / EMUI 浏览器在右下角<b>「∷」</b>菜单的<b>「添加至 → 桌面」</b>里。",
      steps: [
        ["点屏幕<b>右下角的「∷」</b>（四个点菜单）。", bar([["‹"], ["›"], ["⌂"], ["⧉"], [I.grid, 1]])],
        ["点<b>「添加至」</b>（或直接看到<b>「添加至桌面」</b>），选择<b>「桌面」</b>。", menu([["☆", "添加至书签"], [I.plus, "添加至 → 桌面", 1], ["⤓", "下载"], ["⚙", "设置"]], "菜单")],
        ["点<b>「✔ / 确定」</b>，回到桌面即可看到 AiLGNS 图标。", ADROID_DLG]
      ],
      alt: { title: "菜单里没有「添加至」？", steps: ["先点「添加至书签」收藏本页。", "点底部「我的 → 书签收藏」，<b>长按</b> AiLGNS → 选「添加至桌面」。"] },
      perm: "华为桌面没出现图标：去<b>「设置 → 应用和服务 → 应用管理 → 浏览器 → 权限」</b>，把<b>「创建桌面快捷方式」</b>设为「允许」，再加一次。"
    },
    honor: {
      name: "荣耀 · MagicOS 自带浏览器", dev: "荣耀", note: "荣耀 MagicOS（7 / 8 / 9）自带浏览器与华为不同：入口在底部菜单的<b>「添加书签 / 工具箱 → 添加到桌面」</b>。",
      steps: [
        ["点屏幕底部<b>「≡」</b>（部分版本在右下角「···」或「∷」）。", bar([["‹"], ["›"], [I.menu, 1], ["⧉"], ["⌂"]])],
        ["点<b>「添加到桌面」</b>；没直接看到就点<b>「工具箱」</b>或<b>「添加书签」</b>再选<b>「桌面 / 手机桌面」</b>。", menu([["☆", "添加书签"], [I.plus, "添加到桌面", 1], ["🧰", "工具箱"], ["⚙", "设置"]], "菜单")],
        ["点<b>「添加 / 确定」</b>，回到桌面即可看到 AiLGNS 图标。", ADROID_DLG]
      ],
      alt: { title: "荣耀浏览器里找不到入口？", steps: ["先「添加书签」，再打开书签列表<b>长按</b> AiLGNS → 「添加到桌面」。", "荣耀手机也支持用 Chrome / Edge 打开本页一键安装。"] },
      perm: "荣耀桌面没出现图标：去<b>「设置 → 应用 → 权限管理 → 权限 → 创建桌面快捷方式 → 浏览器」</b>设为「允许」，再重新添加。"
    },
    xiaomi: {
      name: "小米 / Redmi · HyperOS / MIUI 浏览器", dev: "小米", note: "小米澎湃 OS（HyperOS）与 MIUI 自带浏览器入口在底部<b>「≡ → 工具箱 → 添加快捷方式」</b>（部分新版在「添加书签 → 手机桌面」）。",
      steps: [
        ["点屏幕最下面的<b>「≡」菜单</b>。", bar([["‹"], ["›"], [I.menu, 1], ["⧉"], ["⌂"]])],
        ["点<b>「工具箱」</b>（如果第一排直接有「发送到桌面 / 添加快捷方式」，直接点它）。", menu([["☆", "添加书签"], ["🧰", "工具箱", 1], ["⤓", "下载"], ["⚙", "设置"]], "菜单")],
        ["点<b>「添加快捷方式」</b>（或「发送到桌面」），选<b>「手机桌面」</b>点确定。", menu([["🖥", "电脑版"], [I.plus, "添加快捷方式 → 手机桌面", 1], ["🔍", "页内查找"]], "工具箱")],
        ["回到桌面即可看到 AiLGNS 图标。", HOME]
      ],
      alt: { title: "工具箱里没找到「添加快捷方式」？", steps: ["点「≡」→「添加书签」，在弹窗里勾选「手机桌面」再点确定。", "或者复制网址到手机里的 <b>Chrome / Edge</b> 打开，可一键直接安装。"] },
      perm: "小米 / 澎湃 OS 桌面没图标（极常见，默认关着）：去<b>「设置 → 应用设置 → 权限管理 → 权限 → 桌面快捷方式 → 浏览器」</b>改为<b>「始终允许」</b>（老版 MIUI：设置 → 应用设置 → 授权管理 → 应用权限管理 → 浏览器 → 桌面快捷方式），然后回来再加一次！"
    },
    vivo: {
      name: "vivo / iQOO · OriginOS 自带浏览器", dev: "vivo", note: "vivo / iQOO 自带浏览器是在底部<b>「≡ → 添加书签」</b>里勾选<b>「手机桌面」</b>（部分 OriginOS 新版在「工具箱 → 添加到桌面」）。",
      steps: [
        ["点屏幕最下面的<b>「≡」菜单</b>。", bar([["‹"], ["›"], [I.menu, 1], ["⧉"], ["⌂"]])],
        ["点<b>「添加书签」</b>（若菜单或「工具箱」里直接有「添加到桌面」，可直接点）。", menu([[I.plus, "添加书签", 1], ["🧰", "工具箱"], ["⤓", "下载"], ["⚙", "设置"]], "菜单")],
        ["在弹窗里勾选 / 选择<b>「添加到手机桌面」</b>，点<b>「完成 / 确定」</b>。", menu([["☆", "书签"], ["🏠", "添加到手机桌面", 1]], "添加至")],
        ["回到桌面即可看到 AiLGNS 图标。", HOME]
      ],
      alt: { title: "添加书签弹窗里没有「手机桌面」？", steps: ["先保存书签，再点底部「书签/收藏」，<b>长按</b> AiLGNS 这条 → 选「添加到桌面」。", "也可以复制网址到 Chrome 打开一键安装。"] },
      perm: "vivo / OriginOS 桌面没图标（默认常关闭）：去<b>「设置 → 应用与权限 → 权限管理 → 权限 → 桌面快捷方式 → 浏览器」</b>设为<b>「允许」</b>（或打开 <b>i 管家 → 应用管理 → 权限管理 → 桌面快捷方式</b>），再加一次！"
    },
    oppo: {
      name: "OPPO / 一加 / realme · ColorOS 浏览器", dev: "OPPO", note: "OPPO / 一加 / 真我自带浏览器是在<b>「≡ → 添加书签 / 添加到」</b>里选<b>「桌面书签 / 手机桌面」</b>。",
      steps: [
        ["点屏幕最下面的<b>「≡」菜单</b>。", bar([["‹"], ["›"], [I.menu, 1], ["⧉"], ["⌂"]])],
        ["点<b>「添加书签」</b>（部分新版在「工具箱 → 发送到桌面」）。", menu([[I.plus, "添加书签", 1], ["🧰", "工具箱"], ["⤓", "下载"], ["⚙", "设置"]], "菜单")],
        ["选择<b>「桌面书签」</b>（或「添加到桌面」），点<b>「确定」</b>。", menu([["☆", "书签"], ["🏠", "桌面书签 / 添加到桌面", 1]], "添加到")],
        ["回到桌面即可看到 AiLGNS 图标。", HOME]
      ],
      alt: { title: "没有「桌面书签」选项？", steps: ["先添加为书签，再进书签列表<b>长按</b> AiLGNS → 选「添加到桌面」。", "OPPO / 一加也支持复制网址到 <b>Chrome</b> 一键安装。"] },
      perm: "OPPO / ColorOS 桌面没图标：去<b>「设置 → 应用 → 应用管理 → 浏览器 → 权限 → 桌面快捷方式」</b>改为<b>「始终允许」</b>（部分机型在「设置 → 权限与隐私 → 权限管理 → 桌面快捷方式」），再加一次！"
    },
    samsung: {
      name: "三星 · Samsung Internet 浏览器", dev: "三星", note: "三星自带浏览器支持一键安装，也可以通过右下角<b>「≡ → 添加页面到 → 主屏幕」</b>添加。",
      steps: [
        ["点屏幕<b>右下角的「≡」</b>。", bar([["‹"], ["›"], ["⌂"], ["⧉"], [I.menu, 1]])],
        ["点<b>「添加页面到」</b>。", menu([["☆", "添加到书签"], [I.plus, "添加页面到", 1], ["⤓", "下载"], ["⚙", "设置"]])],
        ["选<b>「主屏幕」</b>再点<b>「添加」</b>，回到桌面即可看到 AiLGNS 图标。", menu([["☆", "书签"], ["🏠", "主屏幕", 1], ["▦", "快速访问"]], "添加页面到")]
      ],
      perm: PERM_ANDROID
    },
    chrome: {
      name: "安卓 · Chrome 浏览器（最推荐）", dev: "安卓", note: "Chrome 对网页 App 支持最完整：优先点上方「一键安装」，或右上角<b>「⋮ → 添加到主屏幕 → 安装」</b>。",
      steps: [
        ["点右上角的<b>三个点「⋮」</b>。", bar([["⌂"], ["ailgns.dev"], ["⧉"], [I.kebab, 1]], "top")],
        ["点<b>「添加到主屏幕」</b>（部分版本直接显示<b>「安装应用」</b>）。", menu([["↻", "刷新"], ["☆", "添加书签"], [I.plus, "添加到主屏幕 / 安装应用", 1], ["⚙", "设置"]])],
        ["如果弹窗问「安装」还是「创建快捷方式」，请选<b>「安装」</b>（全屏无地址栏，体验最像原生 App）。", ADROID_DLG],
        ["等待 2 秒，手机桌面就会出现 AiLGNS 图标。", HOME]
      ],
      perm: PERM_ANDROID
    },
    edge: {
      name: "安卓 · Edge 浏览器", dev: "安卓", note: "Edge 支持一键安装，或底部菜单<b>「≡ / ··· → 添加到手机」</b>。",
      steps: [
        ["点屏幕最下面的<b>「≡」或「···」</b>。", bar([["‹"], ["⌂"], [I.dots, 1], ["⧉"], ["☆"]])],
        ["点<b>「添加到手机」</b>（或<b>「安装应用」</b>）。", menu([["☆", "添加到收藏夹"], [I.plus, "添加到手机 / 安装应用", 1], ["⤓", "下载"]])],
        ["点<b>「安装 / 添加」</b>，桌面即出现 AiLGNS 图标。", ADROID_DLG]
      ],
      perm: PERM_ANDROID
    },
    quark: {
      name: "安卓 · 夸克浏览器", dev: "安卓", note: "夸克浏览器入口藏在底部右下角<b>「≡ → 工具箱 → 添加到桌面」</b>（苹果手机夸克不支持，请换 Safari）。",
      steps: [
        ["点屏幕<b>右下角的「≡」菜单</b>。", bar([["‹"], ["›"], ["⌂"], ["⧉"], [I.menu, 1]])],
        ["点<b>「工具箱」</b>（部分版本在第一页直接可见「添加到桌面」）。", menu([["☆", "收藏"], ["🧰", "工具箱", 1], ["⤓", "下载"], ["⚙", "设置"]], "菜单")],
        ["点<b>「添加到桌面 / 发送到桌面」</b>，再点<b>「添加」</b>即可。", menu([[I.plus, "添加到桌面", 1], ["🖥", "电脑版"], ["🔍", "页内查找"]], "工具箱")]
      ],
      alt: { title: "夸克里没找到「添加到桌面」？", steps: ["先点「收藏 / 添加书签」，在收藏夹里<b>长按</b> AiLGNS 选「发送到桌面」。", "或者复制网址到手机自带浏览器 / Chrome 打开安装。"] },
      perm: PERM_ANDROID
    },
    uc: {
      name: "安卓 · UC 浏览器", dev: "安卓", note: "UC 浏览器在底部菜单<b>「≡ → 工具箱 / 添加到桌面」</b>。",
      steps: [
        ["点屏幕最下面的<b>「≡」菜单</b>。", bar([["‹"], ["›"], [I.menu, 1], ["⧉"], ["⌂"]])],
        ["点<b>「添加到桌面」</b>（没看到就点「工具箱」或「收藏 → 发送到桌面」）。", menu([["☆", "收藏"], [I.plus, "添加到桌面", 1], ["🧰", "工具箱"], ["⚙", "设置"]], "菜单")],
        ["点<b>「添加」</b>，回到桌面即可看到 AiLGNS 图标。", ADROID_DLG]
      ],
      perm: PERM_ANDROID
    },
    qqb: {
      name: "安卓 · QQ 浏览器", dev: "安卓", note: "QQ 浏览器入口在<b>「≡ → 工具箱 → 添加快捷方式 → 手机桌面」</b>。",
      steps: [
        ["点屏幕最下面的<b>「≡」菜单</b>。", bar([["‹"], ["›"], [I.menu, 1], ["⧉"], ["⌂"]])],
        ["点<b>「工具箱」</b>。", menu([["☆", "收藏"], ["🧰", "工具箱", 1], ["⤓", "下载"], ["⚙", "设置"]], "菜单")],
        ["点<b>「添加快捷方式」</b>→ 选<b>「手机桌面」</b>→ 确定。", menu([["🖥", "电脑版"], [I.plus, "添加快捷方式 → 手机桌面", 1], ["🔍", "页内查找"]], "工具箱")]
      ],
      alt: { title: "工具箱里没有？", steps: ["点「≡」→「添加书签」，保存后点提示里的<b>「编辑」</b>→<b>「发送到桌面」</b>。"] },
      perm: PERM_ANDROID
    },
    firefox: {
      name: "安卓 · Firefox 浏览器", dev: "安卓", note: "Firefox 点右下角或右上角<b>「⋮ → 安装 / 添加到主屏幕」</b>。",
      steps: [
        ["点地址栏旁的<b>「⋮」菜单</b>。", bar([["ailgns.dev"], ["⧉"], [I.kebab, 1]])],
        ["点<b>「安装」</b>或<b>「添加到主屏幕」</b>。", menu([["☆", "书签"], [I.plus, "安装 / 添加到主屏幕", 1], ["⚙", "设置"]])],
        ["点<b>「添加」</b>，回到桌面即可看到 AiLGNS 图标。", ADROID_DLG]
      ],
      perm: PERM_ANDROID
    },
    androidother: {
      name: "安卓 · 其他浏览器", dev: "安卓", note: "所有安卓浏览器套路相同：点菜单找<b>「添加到桌面 / 安装应用」</b>；找不到就复制网址去手机自带浏览器或 Chrome 打开。",
      steps: [
        ["点屏幕底部或右上角的菜单图标（<b>「≡」「⋮」「···」「∷」</b>之一）。", bar([["‹"], ["›"], [I.menu, 1], ["⧉"], ["⌂"]])],
        ["找<b>「添加到桌面」「发送到桌面」「添加到主屏幕」「安装应用」</b>之一点进去（常藏在「工具箱」或「添加书签」里）。", menu([["☆", "收藏 / 书签"], [I.plus, "添加到桌面 / 安装应用", 1], ["🧰", "工具箱"], ["⚙", "设置"]], "菜单")],
        ["点<b>「添加 / 安装」</b>；如果这个浏览器精简了该功能，复制下方网址到手机自带浏览器或 Chrome 打开。", COPY_BOX]
      ],
      perm: PERM_ANDROID
    },
    debox: {
      name: "DeBox 群 / 朋友圈里", dev: "App内", note: "你现在是在 <b>DeBox 内置窗口</b>里打开的，DeBox 里不能直接装到手机桌面，请先跳到手机自带浏览器（2 秒搞定）。",
      steps: [
        ["点屏幕<b>右上角的「···」</b>（或者直接点下面「复制网址」按钮）。", bar([["✕"], ["AiLGNS"], [I.dots, 1]], "top")],
        ["点<b>「在浏览器打开」/「在 Safari 中打开」</b>（没看到就点下面复制网址）。" + COPY_BOX, wxSheet([["🌐", "浏览器打开", 1], ["⎘", "复制链接", 1], ["➤", "转发"]])],
        ["苹果用 <b>Safari</b>、安卓用<b>手机自带浏览器或 Chrome</b> 打开后，本页会自动识别你的机型并弹出安装步骤。", HOME]
      ]
    },
    wechat: {
      name: "iPhone 微信 / QQ 里", dev: "App内", note: "微信、QQ 内置浏览器<b>不能放到桌面</b>，请先点右上角跳到 iPhone 自带的 <b>Safari</b> 打开。",
      steps: [
        ["点屏幕<b>右上角的「···」</b>（看右上角红色箭头）。", bar([["✕"], ["AiLGNS"], [I.dots, 1]], "top")],
        ["底部弹出一排图标，往左滑找到并点<b>「在Safari中打开」</b>（蓝色指南针）。", wxSheet([["➤", "发送给朋友"], ["◎", "朋友圈"], ["☆", "收藏"], ["🧭", "在Safari中打开", 1]])],
        ["跳到 Safari 后，本页会自动切换成 iPhone 专属步骤，照点 3 下即可装好。", HOME]
      ],
      alt: { title: "找不到「在Safari中打开」？", steps: ["点「···」→「复制链接」（或直接复制 https://ailgns.dev/#/app）。", "回到桌面打开 <b>Safari</b>，粘贴访问即可。"] }
    },
    wechatAndroid: {
      name: "安卓 / 鸿蒙 微信 / QQ 里", dev: "App内", note: "微信、QQ 内置浏览器<b>不能放到桌面</b>，请先点右上角跳到手机浏览器打开。",
      steps: [
        ["点屏幕<b>右上角的「···」</b>（看右上角红色箭头）。", bar([["✕"], ["AiLGNS"], [I.dots, 1]], "top")],
        ["底部弹出一排图标，往左滑点<b>「在浏览器打开」</b>（选手机自带浏览器或 Chrome）。", wxSheet([["➤", "发送给朋友"], ["◎", "朋友圈"], ["☆", "收藏"], ["🌐", "在浏览器打开", 1]])],
        ["跳到浏览器后，本页会自动识别你的手机品牌，照着步骤 10 秒装好。", HOME]
      ],
      alt: { title: "找不到「在浏览器打开」？", steps: ["点「···」→「复制链接」（或复制 https://ailgns.dev/#/app）。", "打开手机自带浏览器或 Chrome 粘贴访问即可。"] }
    },
    baidu: {
      name: "百度 App 内", dev: "App内", note: "你现在在 <b>百度 App</b> 里打开了网页，百度 App 不支持装到手机桌面，请换手机自带浏览器（iPhone 用 Safari）打开。",
      steps: [
        ["点下面按钮复制本页网址。", COPY_BOX],
        ["回到桌面打开手机自带浏览器（iPhone 用 <b>Safari</b>，安卓用华为/小米/OPPO/vivo 浏览器或 <b>Chrome</b>），粘贴打开。", bar([["🧭 自带浏览器"], ["粘贴并前往", 1]])],
        ["打开后页面会自动识别你的真实机型，照步骤添加即可。", HOME]
      ]
    },
    inapp: {
      name: "其他 App 内置浏览器里", dev: "App内", note: "你现在是在某个 App 内置窗口（如抖音、小红书、钉钉、支付宝、Telegram 等）里打开的，内置窗口无法装到桌面，请换系统浏览器打开。",
      steps: [
        ["点右上角「···」选<b>「在浏览器中打开」</b>，或直接点下面复制网址。", COPY_BOX],
        ["苹果打开 <b>Safari</b>、安卓打开<b>手机自带浏览器或 Chrome</b>，粘贴网址进入。", bar([["🌐 系统浏览器"], ["粘贴并前往", 1]])],
        ["进入后会自动识别你的机型，照步骤几秒完成安装。", HOME]
      ]
    },
    wallet: {
      name: "钱包 App 里（OKX / TP / Bitget / AC 等）", dev: "App内", note: "你现在在<b>钱包内置浏览器</b>里，钱包不支持把网页装到桌面；先复制到系统浏览器装好桌面图标，以后点桌面图标可一键跳回钱包交易。",
      steps: [
        ["点下面按钮复制本页网址。", COPY_BOX],
        ["回到手机桌面，打开浏览器（苹果用 <b>Safari</b>，安卓用自带浏览器或 <b>Chrome</b>），粘贴访问。", bar([["🌐 系统浏览器"], ["粘贴并前往", 1]])],
        ["装好桌面图标后，平时点图标看网址、看行情、进交流群；要交易时点图标里的钱包头像即可一键跳回钱包！", HOME]
      ]
    },
    desktop: {
      name: "电脑（Windows / Mac）", dev: "电脑", note: "电脑 Chrome / Edge 可直接点地址栏右侧「安装」图标装成桌面 App；手机用户扫码直接自动识别机型。",
      steps: [
        ["手机安装：用手机相机或浏览器扫下方二维码打开，自动匹配你的手机机型。", '<img class="app-qr" alt="二维码" src="https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=' + encodeURIComponent("https://ailgns.dev/#/app") + '">']
      ]
    }
  };

  // 分组快速切换（手机浏览器 / 微信·DeBox·钱包内 / 电脑）
  var PICK_TABS = [
    { id: "phone", label: "📱 手机浏览器", keys: ["safari", "safari26", "ipad", "ioschrome", "harmony", "huawei", "honor", "xiaomi", "vivo", "oppo", "samsung", "chrome", "edge", "quark", "uc", "qqb", "firefox", "androidother", "iosother"] },
    { id: "inapp", label: "💬 DeBox / 微信 / 钱包内", keys: ["debox", "wechat", "wechatAndroid", "wallet", "baidu", "inapp"] },
    { id: "pc", label: "💻 电脑", keys: ["desktop"] }
  ];
  var SHORT_NAME = {
    safari: "iPhone 经典底栏", safari26: "iPhone iOS 26", ipad: "iPad Safari", ioschrome: "iPhone Chrome", iosother: "iPhone 其他浏览器",
    harmony: "华为鸿蒙 5/6", huawei: "华为鸿蒙 3/4", honor: "荣耀", xiaomi: "小米 / 红米", vivo: "vivo / iQOO", oppo: "OPPO / 一加",
    samsung: "三星", chrome: "Chrome", edge: "Edge", quark: "夸克", uc: "UC", qqb: "QQ浏览器", firefox: "Firefox", androidother: "其他安卓",
    debox: "DeBox 内", wechat: "iPhone 微信/QQ", wechatAndroid: "安卓 微信/QQ", wallet: "钱包 App 内", baidu: "百度 App", inapp: "其他 App 内", desktop: "电脑桌面"
  };

  // 精准自动识别：钱包 > 微信/QQ/DeBox/百度/其他 App 内置 WebView > iPhone/iPad > 鸿蒙/荣耀/国产各厂/Chrome
  function detect() {
    if (!ENV.mobile) return "desktop";
    if (list().length || ENV.walletUA) return "wallet";
    if (ENV.debox) return "debox";
    if (ENV.wechat || ENV.qq) return ENV.ios ? "wechat" : "wechatAndroid";
    if (ENV.baidu) return "baidu";
    if (ENV.social || ENV.androidWv || ENV.iosWv) return "inapp";
    if (ENV.ios) {
      if (ENV.ipad && !ENV.iosChrome && !ENV.iosEdge && !ENV.iosFirefox && !ENV.iosOther) return "ipad";
      if (ENV.iosChrome || ENV.iosEdge || ENV.iosFirefox) return "ioschrome";
      if (ENV.iosOther) return "iosother";
      return ENV.iosVer >= 26 ? "safari26" : "safari";
    }
    if (ENV.harmonyNext) return "harmony";
    if (ENV.honor) return "honor";
    if (ENV.huawei) return "huawei";
    if (ENV.xiaomi) return "xiaomi";
    if (ENV.vivo) return "vivo";
    if (ENV.oppo) return "oppo";
    if (ENV.samsung) return "samsung";
    if (ENV.quark) return "quark";
    if (ENV.uc) return "uc";
    if (ENV.qqBrowser) return "qqb";
    if (ENV.edge) return "edge";
    if (ENV.firefox) return "firefox";
    if (ENV.chrome) return "chrome";
    return "androidother";
  }

  // 「已识别：华为 · 鸿蒙 NEXT · 华为浏览器」这一行
  function deviceLine() {
    var b = brand(), parts = [], ms = modelStr();
    if (!ENV.mobile) return (/Macintosh/.test(UA) ? "Mac" : /Windows/.test(UA) ? "Windows" : "电脑") + " · " + (/Edg\//.test(UA) ? "Edge" : /Chrome|Chromium/.test(UA) ? "Chrome" : /Safari/.test(UA) ? "Safari" : /Firefox/.test(UA) ? "Firefox" : "浏览器");
    if (b) parts.push(b + (ms && b !== "安卓手机" && !ENV.ios ? " " + ms : ""));
    if (ENV.ios && ENV.iosVer && !ENV.inApp && !ENV.iosWv) parts.push((ENV.ipad ? "iPadOS " : "iOS ") + ENV.iosVer);
    else if (ENV.harmonyNext) parts.push("纯血鸿蒙");
    else if (ENV.harmonyOld) parts.push("鸿蒙");
    else if (ENV.android) {
      var av = MODEL0 === "K" ? (HI_VER >= 11 || (HI_VER && HI_MODEL) ? HI_VER : 0) : (HI_VER || ver(/Android (\d+)/));
      if (av) parts.push("安卓 " + av);
    }
    var br = (list().length || ENV.walletUA) ? walletBrand() :
      ENV.debox ? "DeBox 内置窗口" : ENV.wechat ? "微信" : ENV.qq ? "QQ" : ENV.baidu ? "百度 App" : ENV.social ? "App 内置窗口" :
      ENV.androidWv || ENV.iosWv ? "App 内置浏览器" :
      ENV.iosChrome ? "Chrome" : ENV.iosEdge ? "Edge" : ENV.iosFirefox ? "Firefox" : ENV.ios ? (ENV.iosOther ? "第三方浏览器" : "Safari") :
      ENV.honor ? "荣耀浏览器" : ENV.huawei ? "华为浏览器" : ENV.xiaomi ? "小米浏览器" : ENV.vivo ? "vivo 浏览器" : ENV.oppo ? "OPPO 浏览器" : ENV.samsung ? "三星浏览器" :
      ENV.quark ? "夸克" : ENV.uc ? "UC" : ENV.qqBrowser ? "QQ浏览器" : ENV.edge ? "Edge" : ENV.firefox ? "Firefox" : ENV.chrome ? "Chrome" : "浏览器";
    parts.push(br);
    return parts.join(" · ");
  }

  // 英文系统手机自动在中文按钮名后附上英文对照
  var ZH = /^zh/i.test(navigator.language || "zh");
  var EN = { "分享": "Share", "更多": "More", "查看更多": "View More", "添加到主屏幕": "Add to Home Screen", "添加": "Add", "取消": "Cancel", "拷贝": "Copy", "复制": "Copy",
    "添加到个人收藏": "Add to Favorites", "在页面上查找": "Find on Page", "作为网页 App 打开": "Open as Web App", "编辑操作": "Edit Actions", "添加书签": "Add Bookmark",
    "添加到主屏幕 / 安装应用": "Add to Home screen / Install app", "安装应用": "Install app", "安装": "Install", "安装 / 添加": "Install / Add", "刷新": "Refresh", "设置": "Settings",
    "添加页面到": "Add page to", "主屏幕": "Home screen", "添加到手机": "Add to phone", "添加到手机 / 安装应用": "Add to phone / Install app", "添加到收藏夹": "Add to favorites", "下载": "Downloads", "书签": "Bookmarks",
    "在浏览器打开": "Open in Browser", "在Safari中打开": "Open in Safari", "发送给朋友": "Send to Chat", "朋友圈": "Moments", "收藏": "Favorite", "复制链接": "Copy Link", "快速访问": "Quick access" };
  function en(html) {
    if (ZH) return html;
    return html.replace(/「([^」<]+)」/g, function (m, t) { return EN[t] ? "「" + EN[t] + "」<small>(" + t + ")</small>" : m; })
      .replace(/(<span>)([^<]+)(<\/span>)/g, function (m, a, t, b) { return EN[t] ? a + EN[t] + b : m; })
      .replace(/(<b>)([^<]+)(<\/b>)/g, function (m, a, t, b) { return EN[t] ? a + EN[t] + b : m; });
  }

  function copyInstallUrl(btn, url) {
    url = url || "https://ailgns.dev/#/app";
    var ok = function () { var t0 = btn.textContent; btn.textContent = "✅ 已复制"; setTimeout(function () { btn.textContent = t0; }, 2200); };
    var fb = function () {
      var ta = document.createElement("textarea"); ta.value = url; ta.style.cssText = "position:fixed;opacity:0;top:0;left:0";
      document.body.appendChild(ta); ta.focus(); ta.select();
      var copied = false; try { copied = document.execCommand && document.execCommand("copy"); } catch (e) {}
      ta.remove();
      if (copied) ok(); else btn.textContent = "请长按左侧网址复制";
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(ok, fb);
    else fb();
  }

  // 电脑端详细说明（可嵌套在向导里，也供电脑直接访问）
  function pcGuideHtml() {
    var isSafari = /Safari/.test(UA) && !/Chrome|Chromium|Edg/.test(UA), isEdge = /Edg\//.test(UA), isChrome = /Chrome|Chromium/.test(UA) && !isEdge, mac = /Macintosh/.test(UA);
    var h = "";
    if (installPrompt) h += '<button type="button" class="nm-go wz-one" id="app-pc-install">⚡ 一键安装到电脑桌面</button><p class="g-note" style="text-align:center">点击弹出确认框后点「安装」，桌面 / 启动台 / 开始菜单都会出现 AiLGNS 图标。</p>';
    else if (isChrome || isEdge) h += '<ol class="wz-list"><li><div class="g-num">1</div><div class="g-txt">看浏览器<b>地址栏最右侧</b>：有一个电脑带向下箭头 ⬇ 的「安装」小图标，点它 → <b>「安装」</b>。</div></li><li><div class="g-num">2</div><div class="g-txt">没看到的话：点右上角 <b>⋮ 菜单</b> →「投放、保存和分享」/「应用」→ <b>「安装 AiLGNS…」</b>。</div></li><li><div class="g-num">3</div><div class="g-txt">装好后桌面' + (mac ? "和启动台" : "和开始菜单") + '会出现 AiLGNS 图标，随时一键直达。</div></li></ol>';
    else if (isSafari && mac) h += '<ol class="wz-list"><li><div class="g-num">1</div><div class="g-txt">点 Mac 顶部菜单栏<b>「文件」</b>→<b>「添加到程序坞…」</b>。</div></li><li><div class="g-num">2</div><div class="g-txt">名称保留 AiLGNS，点<b>「添加」</b>（需 macOS 14 以上；老系统建议用 Chrome 打开）。</div></li></ol>';
    else h += '<p class="g-note">当前电脑浏览器不支持安装桌面 App。建议用 <b>Chrome</b> 或 <b>Edge</b> 打开 <span class="mono">ailgns.dev/#/app</span>，地址栏右侧一键安装。</p>';
    h += '<div class="wz-pcqr"><img class="app-qr" alt="手机扫码安装二维码" src="https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=' + encodeURIComponent("https://ailgns.dev/#/app") + '"><div><b>📱 给手机装？直接微信 / 相机扫码</b><p class="g-note">手机打开 <span class="mono">ailgns.dev/#/app</span> 自动匹配苹果 / 华为鸿蒙 / 荣耀 / 小米 / vivo / OPPO / 三星等全部机型。</p>' + COPY_BOX + '</div></div>';
    return h;
  }

  // 全屏/弹窗通用教程组件：一屏展示完整步骤 + 顶部快速切换机型 + Safari 底栏所见即所得切换
  function wizard(box, startKey, onPick, opts) {
    var cur = GUIDES[startKey] ? startKey : detect();
    var userPicked = !!(opts && opts.manual);
    var activeTab = "phone";
    function tabOf(key) {
      for (var t = 0; t < PICK_TABS.length; t++) if (PICK_TABS[t].keys.indexOf(key) >= 0) return PICK_TABS[t].id;
      return "phone";
    }
    activeTab = tabOf(cur);
    var showSwitch = !!(opts && opts.showSwitch);
    var showAlt = false;

    function draw() {
      var det = detect(), g = GUIDES[cur], auto = cur === det;
      var canOne = !!(installPrompt && cur !== "wechat" && cur !== "wechatAndroid" && cur !== "debox" && cur !== "wallet" && cur !== "baidu" && cur !== "inapp" && cur !== "desktop");
      var h = '<div class="wz">';
      // 1. 自动识别条 + 展开/收起机型切换
      h += '<div class="wz-top">' +
        '<span class="wz-dev" data-auto="' + (auto ? "1" : "0") + '">' + (auto ? "✓ 已识别：" + deviceLine() : "📘 当前查看：" + g.name) + '</span>' +
        '<button type="button" class="ghost wz-pick" aria-expanded="' + (showSwitch ? "true" : "false") + '">' + (showSwitch ? "收起机型列表" : "不是这个？切换机型 ▾") + '</button>' +
      '</div>';

      // 2. 全机型快速切换面板（按「手机浏览器 / App内 / 电脑」分组）
      if (showSwitch) {
        h += '<div class="wz-sw">';
        h += '<div class="wz-stabs">' + PICK_TABS.map(function (tb) {
          return '<button type="button" data-stab="' + tb.id + '" class="' + (tb.id === activeTab ? "on" : "") + '">' + tb.label + '</button>';
        }).join("") + '</div>';
        var grp = PICK_TABS.filter(function (tb) { return tb.id === activeTab; })[0] || PICK_TABS[0];
        h += '<div class="g-tabs wz-pills">' + grp.keys.map(function (x) {
          return '<button type="button" data-g="' + x + '" class="' + (x === cur ? "on" : "") + '">' + (SHORT_NAME[x] || GUIDES[x].name) + (x === det ? " · 推荐" : "") + '</button>';
        }).join("") + '</div></div>';
      }

      // 3. 原生一键安装（所有触发 beforeinstallprompt 的安卓/桌面浏览器一律置顶！）
      if (canOne) {
        h += '<button type="button" class="nm-go wz-one">⚡ 一键直接安装到桌面（推荐）</button>' +
          '<p class="g-note" style="text-align:center;margin-top:0">点上面按钮弹出确认点「安装」即可；如无反应，直接按下面图文步骤做：</p>';
      }

      // 4. iPhone Safari 所见即所得「看底部栏选样式」切换器（解决 iOS 26 紧凑栏 vs 经典底栏 JS 无法探测的痛点）
      if (g.safariBar) {
        h += '<div class="wz-sbar"><p class="wz-sbar-t">👀 先看一眼你手机 Safari 底部长什么样？（点一下立即切换对应步骤）</p><div class="wz-sbar-g">' +
          '<button type="button" class="wz-sb' + (cur === "safari" ? " on" : "") + '" data-g="safari"><b>底部中间有「分享」图标</b><span class="wz-sb-m">‹ &nbsp; › &nbsp; <em>↑</em> &nbsp; 📖 &nbsp; ⧉</span><small>iOS 15~18 / 经典底栏</small></button>' +
          '<button type="button" class="wz-sb' + (cur === "safari26" ? " on" : "") + '" data-g="safari26"><b>底部只有浮条 + 右边「···」</b><span class="wz-sb-m">‹ &nbsp; ailgns.dev &nbsp; <em>···</em></span><small>iOS 26 新版紧凑栏</small></button>' +
        '</div></div>';
      }

      // 5. 开头核心说明 + 英文系统提醒
      if (g.note) h += '<p class="wz-note">' + en(g.note) + '</p>';
      if (!ZH) h += '<p class="g-note">🌐 你的手机是英文系统，按钮名已附上英文对照。</p>';

      // 6. 完整图文步骤一屏展示（电脑端用专用引导 + 二维码）
      if (cur === "desktop") {
        h += pcGuideHtml();
      } else {
        h += '<ol class="wz-list">' + g.steps.map(function (st, idx) {
          return '<li class="wz-card"><div class="g-num">' + (idx + 1) + '</div><div class="g-txt">' + en(st[0]) + '</div><div class="g-pic">' + en(st[1]) + '</div></li>';
        }).join("") + '</ol>';
      }

      // 7. 桌面快捷方式权限提醒（安卓/鸿蒙必显） + 备用路线折叠区
      if (g.perm) {
        h += '<div class="wz-perm"><b>🔒 点了添加，但桌面没出现图标？</b><p>' + g.perm + '</p></div>';
      }
      if (g.alt) {
        h += '<div class="wz-help"><button type="button" class="wz-alt-btn">' + (showAlt ? "▾ 收起备用方法" : "❓ 没找到这个按钮？点这里看备用路线") + '</button>' +
          (showAlt ? '<div class="wz-altbox"><b>' + g.alt.title + '</b><ol>' + g.alt.steps.map(function (s) { return "<li>" + en(s) + "</li>"; }).join("") + '</ol></div>' : "") + '</div>';
      }

      // 8. 底部操作条：已装好反馈 / 万能兜底复制网址
      if (cur !== "desktop") {
        h += '<div class="wz-foot"><button type="button" class="paybtn wz-done">✅ 我已经加到桌面了</button></div>';
      }
      h += '</div>';
      box.innerHTML = h;

      // 微信 / QQ / DeBox 内置浏览器右上角红箭头提示
      var arrow = document.getElementById("wx-arrow");
      if ((cur === "wechat" || cur === "wechatAndroid" || cur === "debox") && ENV.inApp) {
        if (!arrow) { arrow = document.createElement("div"); arrow.id = "wx-arrow"; arrow.innerHTML = "<b>↗</b><span>点这里「···」</span>"; document.body.appendChild(arrow); }
      } else if (arrow) arrow.remove();

      var q = function (s) { return box.querySelector(s); };
      q(".wz-pick").onclick = function () { showSwitch = !showSwitch; draw(); };
      box.querySelectorAll("[data-stab]").forEach(function (b) {
        b.onclick = function () { activeTab = b.getAttribute("data-stab"); draw(); };
      });
      box.querySelectorAll("[data-g]").forEach(function (b) {
        b.onclick = function () {
          var next = b.getAttribute("data-g");
          if (!GUIDES[next]) return;
          cur = next; userPicked = true; activeTab = tabOf(next); showAlt = false;
          if (onPick) onPick(next);
          draw();
        };
      });
      if (q(".wz-alt-btn")) q(".wz-alt-btn").onclick = function () { showAlt = !showAlt; draw(); };
      if (q(".wz-one")) q(".wz-one").onclick = function () {
        if (!installPrompt) return;
        installPrompt.prompt();
        installPrompt.userChoice.then(function (c) {
          if (c && c.outcome === "accepted") {
            A.track && A.track("gd");
            box.innerHTML = '<div class="app-done">🎉 安装成功！回到桌面找到 <b>AiLGNS</b> 图标就能直接打开。</div>';
          }
        });
      };
      if (q(".wz-done")) q(".wz-done").onclick = function () {
        A.track && A.track("gd");
        box.innerHTML = '<div class="app-done">🎉 太棒了！现在回到手机桌面，找到 <b>AiLGNS</b> 图标点开就行。<br><small>桌面上没看到图标？</small> <button type="button" class="link wz-redo">重新看步骤与权限设置</button></div>';
        box.querySelector(".wz-redo").onclick = function () { showAlt = true; draw(); };
      };
      box.querySelectorAll("[data-copy]").forEach(function (cp) {
        cp.onclick = function () { copyInstallUrl(cp, "https://ailgns.dev/#/app"); };
      });
    }

    draw();
    // 延迟 450ms 再检一次：应对部分钱包 App 晚注入 window.ethereum 的情况
    if (!userPicked) {
      setTimeout(function () {
        if (userPicked || !document.contains(box)) return;
        var d2 = detect();
        if (d2 !== cur) { cur = d2; activeTab = tabOf(d2); draw(); }
      }, 450);
    }
  }

  // 弹窗版（页脚等地方的「添加到桌面」入口）
  function installGuide() {
    var s = sheet('<div class="card-head"><h2>添加到手机桌面</h2><button class="ghost" data-close style="padding:4px 12px">关闭</button></div><div id="g-body"></div>');
    s.el.classList.add("guide-modal");
    var body = s.el.querySelector("#g-body");
    wizard(body, detect(), null, { showSwitch: false });
  }

  // 顶部横幅：认出手机和浏览器后，一句话 + 「开始」按钮进向导；关掉后 3 天内不再出现
  (function installBanner() {
    var el = document.getElementById("a2hs"), off = 0;
    try { off = Number(localStorage.getItem("ailgns-a2hs-off")) || 0; } catch (e) { /* 忽略 */ }
    if (!el || standalone() || Date.now() - off < 3 * 86400000) return;
    if (location.hash.indexOf("#/app") === 0) return; // 下载 App 页本身就是教程
    // 电脑：引导装成桌面 App（Chrome / Edge 一键安装；Safari 文件 → 添加到程序坞）
    if (!ENV.mobile) {
      function drawPc() {
        el.innerHTML = '<div class="a2hs"><div class="a2hs-head"><img src="/favicon.png?v=hx3" alt="" width="44" height="44"><div class="a2hs-t"><b>把 AiLGNS 装到电脑桌面</b><span>🛡 失联保险：网站被封时，只有 App 和交流群能找到我们' + (installPrompt ? " · 可以一键安装" : "") + "</span></div>" +
          '<button id="a2hs-go">' + (installPrompt ? "一键安装" : "怎么装") + '</button><button class="a2hs-x" id="a2hs-x" aria-label="关闭">×</button></div></div>';
        document.getElementById("a2hs-x").onclick = function () { el.innerHTML = ""; try { localStorage.setItem("ailgns-a2hs-off", String(Date.now())); } catch (e) { /* 忽略 */ } };
        document.getElementById("a2hs-go").onclick = function () {
          if (installPrompt) { installPrompt.prompt(); installPrompt.userChoice.then(function (c) { if (c && c.outcome === "accepted") el.innerHTML = ""; }); }
          else location.hash = "#/app";
        };
      }
      drawPc();
      window.addEventListener("beforeinstallprompt", drawPc);
      return;
    }
    function draw() {
      var k = detect(), g = GUIDES[k];
      el.innerHTML = '<div class="a2hs"><div class="a2hs-head"><img src="/favicon.png?v=hx3" alt="" width="44" height="44"><div class="a2hs-t"><b>把 AiLGNS 放到手机桌面</b><span>' +
        (installPrompt ? "已识别：" + deviceLine() + "，可以一键安装" : "已识别：" + deviceLine() + "，" + g.steps.length + " 步搞定") + "</span></div>" +
        '<button id="a2hs-go">' + (installPrompt ? "一键安装" : "开始") + '</button><button class="a2hs-x" id="a2hs-x" aria-label="关闭">×</button></div></div>';
      document.getElementById("a2hs-x").onclick = function () { el.innerHTML = ""; try { localStorage.setItem("ailgns-a2hs-off", String(Date.now())); } catch (e) { /* 忽略 */ } };
      document.getElementById("a2hs-go").onclick = function () {
        if (installPrompt) { installPrompt.prompt(); installPrompt.userChoice.then(function (c) { if (c && c.outcome === "accepted") el.innerHTML = ""; }); }
        else location.hash = "#/app";
      };
    }
    var drawn = false;
    window.addEventListener("beforeinstallprompt", function () { if (drawn) draw(); });
    setTimeout(function () {
      if (list().length || ENV.walletUA) return; // 钱包 App 里不打扰
      drawn = true;
      draw();
    }, 1200);
  })();
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("[data-a2hs]");
    if (a) { e.preventDefault(); installGuide(); }
  });
  A.installGuide = installGuide;

  // ---------- 页面：下载 App（#/app 与 #/app/<机型> 专属直达链接）----------
  function resolveGuideKey(raw) {
    if (!raw) return "";
    if (GUIDES[raw]) return raw;
    var lo = String(raw).toLowerCase(), keys = Object.keys(GUIDES);
    for (var i = 0; i < keys.length; i++) if (keys[i].toLowerCase() === lo) return keys[i];
    return "";
  }
  A.pages.app = function () {
    var want = resolveGuideKey((location.hash.split("/")[2] || "").split("?")[0]), isManual = !!want, k = isManual ? want : detect();
    var shareKeys = ["safari", "safari26", "ipad", "harmony", "huawei", "honor", "xiaomi", "vivo", "oppo", "samsung", "chrome", "quark", "debox", "wechat", "wechatAndroid", "wallet"];
    var html = '<section class="app-hero"><img src="/favicon.png?v=hx3" alt="" width="88" height="88">' +
      '<div><h1>AiLGNS App · 永久入口</h1><p>🛡 失联保险：网站被封、被墙时，只有这个桌面 App 和交流群能找到我们。全机型适配，装一次图标永远在</p>' +
      '<div class="app-feats"><span>📲 桌面一点就开</span><span>🔎 自动换可用网址</span><span>🖥️ 全屏像原生 App</span><span>⚡ 免下载自动更新</span></div></div></section>';
    html += '<section class="card"><div class="card-head"><h2>' + (ENV.mobile ? "安装到手机桌面" : "安装到桌面 / 手机扫码") + '</h2><span class="muted">不下载安装包 · 不要敏感权限</span></div>' +
      (standalone() ? '<div class="app-done">✅ 你已经是从桌面图标打开的，AiLGNS App 已经装好啦！</div>' : '<div id="app-wz"></div>') + "</section>";
    html += '<section class="card"><div class="card-head"><h2>发给朋友 / 客户（全机型直达）</h2></div><p class="g-note" style="margin:0 0 8px">直接发 <span class="mono">https://ailgns.dev/#/app</span>，打开会自动识别对方的手机和浏览器；知道对方机型也可以直接点下面切换或复制专属链接：</p>' +
      '<div class="g-tabs">' + shareKeys.map(function (x) { return '<a href="#/app/' + x + '">' + (SHORT_NAME[x] || GUIDES[x].name) + "</a>"; }).join("") + '</div>' +
      '<div class="app-copy" style="margin-top:10px"><span class="mono" id="app-share-url">https://ailgns.dev/#/app' + (isManual ? "/" + k : "") + '</span><button type="button" id="app-share-cp">📋 复制当前教程链接</button></div></section>';
    html += '<section class="card"><div class="card-head"><h2>装好后怎么连钱包交易</h2></div><p class="g-note" style="margin:0">从桌面图标打开后，点下面的钱包图标（OKX、Bitget、TokenPocket、MetaMask、imToken、AC 钱包等），就能跳到钱包里交易。</p></section>';
    html += '<section class="card"><div class="card-head"><h2>常见问题</h2></div><dl class="app-faq">' +
      "<dt>为什么要装桌面 App？</dt><dd>网址随时可能被屏蔽。装了以后，点图标就能看到可用的备用网址和交流群二维码，主站打不开也不失联。</dd>" +
      "<dt>安全吗？会要私钥吗？</dt><dd>100% 是官方站点 ailgns.dev 本身，不下载 APK/IPA 安装包、不读通讯录/相册权限，更绝不会要私钥或助记词。</dd>" +
      "<dt>点了添加，但手机桌面上没有图标？</dt><dd>小米（澎湃 OS）、vivo（OriginOS）、OPPO（ColorOS）、华为鸿蒙、荣耀常默认关闭浏览器的「桌面快捷方式」权限：到手机「设置 → 应用权限管理 → 桌面快捷方式 → 找到当前浏览器 → 允许」，回来重新添加即可（上方对应机型教程里已写出精确路径）。</dd>" +
      "<dt>在 DeBox / 微信 / 钱包里为什么装不了？</dt><dd>所有聊天和钱包 App 的内置浏览器都不允许创建手机桌面图标。先点右上角「···」选「在浏览器打开」，或复制网址到 Safari（苹果）/ 手机自带浏览器 / Chrome（安卓）打开即可 10 秒装好。</dd>" +
      "<dt>怎么卸载 / 需要手动更新吗？</dt><dd>卸载和普通 App 一样（长按图标删除/移除）；不用手动更新，每次点开都是最新版。</dd></dl></section>";
    A.app.innerHTML = html;
    var box = document.getElementById("app-wz");
    var shareSpan = document.getElementById("app-share-url");
    if (box) {
      wizard(box, k, function (picked) {
        if (shareSpan) shareSpan.textContent = "https://ailgns.dev/#/app/" + picked;
      }, { manual: isManual, showSwitch: !ENV.mobile });
    }
    var scp = document.getElementById("app-share-cp");
    if (scp) scp.onclick = function () { copyInstallUrl(scp, shareSpan ? shareSpan.textContent : "https://ailgns.dev/#/app"); };
  };
  window.addEventListener("beforeinstallprompt", function () { if (location.hash.indexOf("#/app") === 0) setTimeout(A.pages.app, 0); });
})();

