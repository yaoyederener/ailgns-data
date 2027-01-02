// 涡轮销毁债券 · 闸门 B 真机预签验收脚本（2027-01-01 隐藏验收）
// 实测 4 件事：
//   1. B1：欧易（自定义 RPC）与 TP（原生 signEthTransaction）连续签 3 枪 + 3 张取消单，验证严格递增序号 [N, N+1, N+2] 与全网 4 节点 0 泄漏；
//   2. B2a/b：请求 250,000 gwei / 380,000 gwei（0 DAI 自转，服务端收到即核验并丢弃、绝不广播），验证钱包是否如实签出高价；
//   3. B2c：紧接着发一笔不指定 gasPrice 的 0 DAI 自转探针（同样绝不广播），实测钱包是否发生高价粘滞；
//   4. B3：一键仅广播 3 张 12 gwei 取消单安全销号，确认钱包链上序号推进到 N+3、彻底解卡，并引导换回官方节点。
(function () {
  "use strict";

  var K = (/[?&]k=([a-z0-9]{8,40})/i.exec(location.search) || /^#([a-z0-9]{8,40})$/i.exec(location.hash) || [])[1] || "";
  var API = "/api/tb-gateb/" + K;
  var NODE = location.origin + "/api/tb-gateb/" + K;
  var OFFICIAL = "https://rpc.anubispace.org";
  var PROBE_TO = "0x000000000000000000000000000000000000a119";
  var PROBE_DATA = "0x61696c67";
  var PROBE_RES = "0x746267622d686f6c64";

  var M_CN = "0x746267622d636e";
  var M_SH = "0x746267622d7368";
  var M_HI = "0x746267622d6869";
  var M_ST = "0x746267622d7374";

  var KEY = "ail_tbgb_v1";
  var box = document.getElementById("app");
  var eth = null, busy = "", say = "", sayCls = "";
  var S = load();

  function load() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function low(x) { return String(x || "").toLowerCase(); }
  function randHex(bytes) {
    var a = new Uint8Array(bytes);
    crypto.getRandomValues(a);
    return Array.prototype.map.call(a, function (x) { return x.toString(16).padStart(2, "0"); }).join("");
  }
  function lim(p, ms, why) {
    return Promise.race([p, wait(ms).then(function () { var e = new Error(why || "钱包长时间未响应"); e.late = 1; throw e; })]);
  }
  function post(o) { return fetch(API, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(o) }).then(function (r) { return r.json(); }); }
  function log(e, v) { return post({ act: "ev", addr: S.a || "", e: e, v: String(v || "") }).catch(function () {}); }
  function errMsg(e) { var m = e && (e.message || (e.data && e.data.message)) || String(e); return String(m).slice(0, 180); }
  function isCancel(e) { return !!e && (e.code === 4001 || /reject|denied|cancel|拒绝|取消/i.test(String(e.message || ""))); }

  function detectWallet() {
    var u = navigator.userAgent || "", w = window;
    if (/TokenPocket/i.test(u) || (eth && eth.isTokenPocket)) return "TP";
    if (w.okxwallet || /OKApp|OKEx/i.test(u) || (eth && (eth.isOkxWallet || eth.isOKExWallet))) return "欧易";
    if (/DeBox/i.test(u) || w.deboxWallet || (eth && eth.isDeBox)) return "DeBox";
    if (eth && eth.isMetaMask) return "MetaMask";
    return "其他";
  }
  function tpCan() {
    var h = window.webkit && window.webkit.messageHandlers;
    return !!(window.TPJSBrigeClient && window.TPJSBrigeClient.callMessage || h && h.signEthTransaction);
  }
  function tpSign(params) {
    return new Promise(function (res, rej) {
      var cb = "tbgb_tp_" + Date.now() + Math.floor(Math.random() * 10000);
      var x = JSON.stringify(params);
      var t = setTimeout(function () { end(); rej(new Error("TP 3 分钟未返回签名")); }, 180000);
      function end() { clearTimeout(t); window[cb] = function () {}; }
      window[cb] = function (r) { end(); res(typeof r === "string" ? r : JSON.stringify(r) || ""); };
      try {
        if (window.TPJSBrigeClient) window.TPJSBrigeClient.callMessage("signEthTransaction", x, cb);
        else window.webkit.messageHandlers.signEthTransaction.postMessage({ body: { params: x, callback: cb } });
      } catch (e) { end(); rej(e); }
    });
  }
  function provider() { return window.ethereum || window.okxwallet || window.deboxWallet || null; }
  function findProvider() {
    var n = 0;
    return new Promise(function (res) {
      (function go() {
        var p = provider();
        if ((p && p.request) || n++ > 15) res(p && p.request ? p : null);
        else setTimeout(go, 200);
      })();
    });
  }
  function ask(m, p) { return eth.request(p === undefined ? { method: m } : { method: m, params: p }); }
  function whichNode() {
    return lim(ask("eth_call", [{ to: PROBE_TO, data: PROBE_DATA }, "latest"]), 8000)
      .then(function (r) { return low(r) === PROBE_RES ? "gateb" : "other"; }, function () { return "unknown"; });
  }
  function toAnubis() {
    return lim(ask("eth_chainId"), 6000).then(function (c) {
      if (parseInt(c, 16) === 6714) return true;
      return ask("wallet_switchEthereumChain", [{ chainId: "0x1a3a" }]).catch(function (e) {
        if (isCancel(e)) throw e;
        return ask("wallet_addEthereumChain", [{ chainId: "0x1a3a", chainName: "Anubis", nativeCurrency: { name: "DAI", symbol: "DAI", decimals: 18 }, rpcUrls: [OFFICIAL], blockExplorerUrls: ["https://ailgns.dev"] }]);
      }).then(function () { return wait(600); });
    });
  }
  function ensureWallet() {
    return (eth ? Promise.resolve() : findProvider().then(function (p) { if (!p) throw new Error("未检测到钱包，请在手机欧易或 TP 钱包内置浏览器打开"); eth = p; }))
      .then(function () { return ask("eth_requestAccounts"); })
      .then(function (l) {
        var a = low(l && l[0]);
        if (!/^0x[0-9a-f]{40}$/.test(a)) throw new Error("未拿到钱包地址");
        if (S.a && S.a !== a) S = {};
        S.a = a;
        S.kind = detectWallet();
        S.tpMode = S.kind === "TP" && tpCan();
        return toAnubis();
      });
  }
  function refresh() {
    if (!S.a) return Promise.resolve();
    return fetch(API + "?addr=" + S.a + "&z=" + Math.random(), { cache: "no-store" })
      .then(function (r) { return r.json(); })
      .then(function (j) { S.view = j; save(); })
      .catch(function () {});
  }
  function run(name, fn) {
    if (busy) return;
    busy = name; say = ""; sayCls = ""; draw();
    Promise.resolve().then(fn).catch(function (e) {
      say = isCancel(e) ? "你在钱包里点了取消，想继续再点一次即可。" : errMsg(e);
      sayCls = "bad";
      log(name + "异常", errMsg(e));
    }).then(function () {
      busy = ""; save(); draw();
    });
  }

  // 解析 B1 / B2 实时状态
  function analyze() {
    var list = (S.view && S.view.list) || [];
    var st = (S.view && S.view.state) || { latest: -1, pending: -1, bal: "0" };
    var cancels = {}, shots = {}, highs = [], stickies = [];
    for (var i = list.length - 1; i >= 0; i--) {
      var r = list[i];
      if (S.since && r.t < S.since) continue;
      if (r.kind === "cancel" && r.st !== "drop") cancels[r.slot] = r;
      if (r.kind === "shot" && r.st !== "drop") shots[r.slot] = r;
      if (r.kind === "high" && r.st !== "drop") highs.push(r);
      if (r.kind === "sticky" && r.st !== "drop") stickies.push(r);
    }
    var baseN = S.baseN !== undefined ? S.baseN : (st.latest >= 0 ? st.latest : 0);
    var b1Rows = [cancels[1], shots[1], cancels[2], shots[2], cancels[3], shots[3]].filter(Boolean);
    var anyLeak = b1Rows.some(function (x) { return x.chain > 0 && x.st !== "sent"; });
    var all6 = !!(cancels[1] && shots[1] && cancels[2] && shots[2] && cancels[3] && shots[3]);
    var seqOk = all6 &&
      cancels[1].n === shots[1].n &&
      cancels[2].n === shots[2].n &&
      cancels[3].n === shots[3].n &&
      shots[2].n === shots[1].n + 1 &&
      shots[3].n === shots[2].n + 1;
    var zeroLeakVerified = all6 && b1Rows.every(function (x) { return x.chain === 0; });
    var b1Pass = seqOk && zeroLeakVerified && !anyLeak;
    var balDai = Number(BigInt(st.bal || "0") / 10n ** 15n) / 1000;
    return { st: st, balDai: balDai, baseN: baseN, cancels: cancels, shots: shots, highs: highs, stickies: stickies, all6: all6, seqOk: seqOk, anyLeak: anyLeak, zeroLeakVerified: zeroLeakVerified, b1Pass: b1Pass };
  }

  function connect() {
    run("连钱包", function () {
      return ensureWallet().then(function () {
        if (S.tpMode) { S.node = "tp"; return refresh(); }
        return whichNode().then(function (w) { S.node = w === "gateb" ? "ok" : "need"; return refresh(); });
      }).then(function () {
        var st = S.view && S.view.state;
        if (st && st.latest >= 0 && S.baseN === undefined) S.baseN = st.latest;
        return log("连接", S.kind + " tpMode=" + !!S.tpMode + " node=" + S.node + " latest=" + (st && st.latest) + " ua=" + (navigator.userAgent || "").slice(0, 140));
      });
    });
  }

  function checkNode() {
    run("检节点", function () {
      return ensureWallet().then(whichNode).then(function (w) {
        if (w === "gateb") {
          S.node = "ok";
          say = "✅ 已连上闸门 B 验收节点，可以开始 B1 测试。";
          sayCls = "ok";
          return refresh();
        }
        say = "还没切过来。确认保存后若仍提示未切，请把钱包从手机后台划掉重开，再进本页点「检测节点」。";
        sayCls = "bad";
      });
    });
  }

  // B1 / B2 通用签名执行器（自动区分 TP 原生只签名 与 欧易代理 RPC）
  function doSign(label, opts) {
    run(label, function () {
      return ensureWallet().then(function () {
        if (!S.tpMode) {
          return whichNode().then(function (w) {
            if (w !== "gateb") throw new Error("当前未连上闸门 B 验收节点，为保护资金已中止签名！请先确认节点已切换。");
          });
        }
      }).then(function () {
        say = "请在钱包弹窗中点「确认」（仅 0 DAI 自转）…"; sayCls = ""; draw();
        if (S.tpMode) {
          var tpParam = {
            from: S.a,
            to: S.a,
            value: "0",
            data: opts.data,
            gasLimit: String(opts.gas),
          };
          if (opts.gasPriceWei) tpParam.gasPrice = String(opts.gasPriceWei);
          if (opts.tpNonce !== undefined) tpParam.nonce = opts.tpNonce;
          return tpSign(tpParam).then(function (s) {
            var raw = (s.match(/[0-9a-f]{160,}/ig) || []).sort(function (x, y) { return y.length - x.length; })[0];
            if (!raw && /cancel|reject|denied|取消|拒绝/i.test(s)) throw { code: 4001, message: "cancel" };
            if (!raw) throw new Error("TP 未返回原始签名：" + s.slice(0, 140));
            return post({ act: "sig", addr: S.a, raw: "0x" + raw });
          }).then(function (j) {
            if (!j || !j.ok) throw new Error((j && j.error) || "服务端拒收");
            if (j.leaked) {
              say = "⚠️ 警报：TP 签完后居然自己发上链/内存池了（泄漏）！测试立刻停在 B1，禁止上 B2！";
              sayCls = "bad";
            } else {
              say = "✅ TP 收到（零泄漏）：序号=" + j.n + "，实签 tip=" + j.tipGwei + " gwei，gas=" + j.gas;
              sayCls = "ok";
            }
            return refresh();
          });
        }

        // 欧易 / 代理 RPC 模式
        var txObj = { from: S.a, to: S.a, value: "0x0", data: opts.data, gas: "0x" + opts.gas.toString(16) };
        if (opts.gasPriceWei) txObj.gasPrice = "0x" + BigInt(opts.gasPriceWei).toString(16);
        var expectReject = opts.expectReject;
        if (expectReject) {
          // 欧易收到 RPC 拒绝后有时停在「失败」提示页不回 Promise：并行轮询后台，一旦收到 tag 立即确认
          var settled = false, errObj = null;
          var sendP = lim(ask("eth_sendTransaction", [txObj]), 180000).then(function (h) {
            settled = true;
            return { okHash: h };
          }, function (e) {
            settled = true;
            errObj = e;
            return { rej: e };
          });
          var t0 = Date.now();
          return (function pollTag() {
            return Promise.race([sendP, wait(2500)]).then(function () {
              return refresh();
            }).then(function () {
              var list = (S.view && S.view.list) || [];
              var hit = list.find(function (x) { return x.tag === opts.tag; });
              if (hit) {
                say = "✅ 后端已精准拦截并记录（未广播、0 成本）：序号=" + hit.n + "，实签 tip=" + hit.tipGwei + " gwei / maxFee=" + hit.priceGwei + " gwei";
                sayCls = "ok";
                return;
              }
              if (settled) {
                if (errObj && isCancel(errObj)) throw errObj;
                if (Date.now() - t0 < 8000) return wait(1200).then(pollTag);
                throw new Error("后端未收到这一笔，请检查节点是否切对；钱包回执：" + errMsg(errObj || "未知"));
              }
              if (Date.now() - t0 > 180000) throw new Error("等待 3 分钟未收到签名");
              return pollTag();
            });
          })();
        }
        return lim(ask("eth_sendTransaction", [txObj]), 180000).then(function (h) {
          say = "✅ 已捕获主单：" + String(h).slice(0, 14) + "… 正在复核序号与零泄漏…";
          sayCls = "ok";
          return wait(opts.waitAfterMs || 2500).then(refresh);
        });
      });
    });
  }

  function signB1(kind, slot, targetNonce) {
    var tag = randHex(4);
    var slotHex = ("0" + slot).slice(-2);
    var isCn = kind === "cancel";
    doSign((isCn ? "取消单" : "模拟主单") + "#" + slot, {
      data: (isCn ? M_CN : M_SH) + slotHex + tag,
      gas: 25000,
      gasPriceWei: isCn ? "12000000000" : "20000000000",
      expectReject: isCn,
      tag: tag,
      tpNonce: targetNonce,
      waitAfterMs: isCn ? 1200 : 2500,
    });
  }

  function signHigh(gwei, gasLimit) {
    var tag = randHex(4);
    var gweiHex = gwei.toString(16).padStart(8, "0");
    doSign("高价探针 " + gwei + "g", {
      data: M_HI + gweiHex + tag,
      gas: gasLimit,
      gasPriceWei: (BigInt(gwei) * 10n ** 9n).toString(),
      expectReject: true,
      tag: tag,
    });
  }

  function signSticky() {
    var tag = randHex(4);
    doSign("粘滞探针", {
      data: M_ST + tag,
      gas: 25000,
      gasPriceWei: "", // 故意不传 gasPrice，看钱包自动填多少！
      expectReject: true,
      tag: tag,
    });
  }

  function recheckLeaks() {
    run("复核零泄漏", function () {
      say = "等待 6 秒复查全部 4 个官方节点…"; sayCls = ""; draw();
      return wait(6000).then(refresh).then(function () {
        var A = analyze();
        if (A.b1Pass) { say = "✅ B1 全部 6 笔核验过关：序号严格连号，全网 4 节点 0 泄漏！已解锁 B2 高价测试。"; sayCls = "ok"; }
        else if (A.anyLeak) { say = "❌ 检测到至少 1 笔泄漏到公网！该钱包模式不可用于零私钥预签。"; sayCls = "bad"; }
        else { say = "已刷新最新链上核验状态。"; sayCls = ""; }
      });
    });
  }

  function clearCancels() {
    run("取消单销号", function () {
      return post({ act: "clear", addr: S.a }).then(function (j) {
        if (!j || !j.ok) throw new Error((j && j.error) || "销号失败");
        var list = j.list || [];
        var okN = list.filter(function (x) { return x.ok; }).length;
        say = "✅ 已广播 " + okN + "/" + list.length + " 张 12 gwei 取消单，等待链上确认（约 4 秒）…";
        sayCls = "ok";
        draw();
        return wait(4500).then(refresh).then(function () {
          S.cleared = 1;
          var st = S.view && S.view.state;
          say = "✅ 销号完成！链上最新序号已推进至 " + (st ? st.latest : "?") + "，3 笔模拟主单已擦除。";
          sayCls = "ok";
        });
      });
    });
  }

  function restoreNode() {
    run("查回官方节点", function () {
      return ensureWallet().then(whichNode).then(function (w) {
        if (w !== "gateb") {
          S.restored = 1;
          say = "✅ 钱包已切回官方节点，本次真机验收全部圆满完成！";
          sayCls = "ok";
        } else {
          say = "钱包还连着闸门 B 节点，请先在钱包自定义网络把 Anubis RPC 改回 https://rpc.anubispace.org 再点一次。";
          sayCls = "bad";
        }
      });
    });
  }

  function resetAll() {
    run("重新开始", function () {
      return (S.a ? post({ act: "reset", addr: S.a }).catch(function () {}) : Promise.resolve()).then(function () {
        S = { since: Date.now() }; save(); say = ""; sayCls = "";
      });
    });
  }

  function copy(txt, b) {
    var done = function () { var old = b.textContent; b.textContent = "✅ 已复制"; setTimeout(function () { b.textContent = old; }, 1400); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(done, fallback);
    else fallback();
    function fallback() {
      var ta = document.createElement("textarea");
      ta.value = txt; ta.setAttribute("readonly", ""); ta.style.cssText = "position:fixed;opacity:0;top:0";
      document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); done(); } catch (e) {}
      document.body.removeChild(ta);
    }
  }

  function el(t, txt, cls) { var x = document.createElement(t); if (txt !== undefined) x.textContent = txt; if (cls) x.className = cls; return x; }
  function btn(txt, fn, cls, disabled) {
    var b = el("button", txt, cls);
    b.type = "button";
    b.disabled = !!(busy || disabled);
    b.onclick = function () { fn(b); };
    return b;
  }
  function card(num, title, state) {
    var d = el("section", undefined, "card " + (state || ""));
    var h = el("h2");
    h.appendChild(el("i", num));
    h.appendChild(el("span", title));
    d.appendChild(h);
    box.appendChild(d);
    return d;
  }

  function chainBadge(c, st) {
    if (st === "sent") return { t: "已销号上链", cls: "ok" };
    if (c === 0) return { t: "0 泄漏", cls: "ok" };
    if (c === 1) return { t: "⚠️ 池中泄漏", cls: "bad" };
    if (c === 2 || c === 3) return { t: "⚠️ 已上链泄漏", cls: "bad" };
    return { t: "查询中", cls: "wait" };
  }

  function draw() {
    box.textContent = "";
    if (!K) {
      var bad = card("!", "测试链接不完整", "now");
      bad.appendChild(el("p", "请使用完整隐藏验收链接打开。"));
      return;
    }

    var A = analyze();
    var connected = !!S.a;
    var nodeReady = connected && (S.tpMode || S.node === "ok");

    // 1. 连钱包
    var c1 = card("1", "连接钱包与环境识别", connected ? "" : "now");
    if (!connected) {
      c1.appendChild(el("p", "请在手机上的 欧易钱包 或 TP 钱包内置浏览器打开此页。", "dim"));
      c1.appendChild(btn(busy ? "正在连接…" : "连接钱包", connect));
    } else {
      c1.appendChild(el("p", "✅ " + S.kind + "（" + (S.tpMode ? "TP 原生只签名，免换节点" : "代理 RPC 模式") + "）· 尾号 " + S.a.slice(-4), "ok"));
      var g = el("div", undefined, "grid");
      var p1 = el("div", undefined, "pill"); p1.appendChild(el("span", "链上最新序号 / 排队")); p1.appendChild(el("b", A.st.latest + " / " + A.st.pending));
      var p2 = el("div", undefined, "pill"); p2.appendChild(el("span", "DAI 余额")); p2.appendChild(el("b", A.balDai.toFixed(3) + " DAI"));
      g.appendChild(p1); g.appendChild(p2); c1.appendChild(g);
    }

    // 2. 切换代理节点（仅欧易/非 TP 显示）
    if (!S.tpMode) {
      var c2 = card("2", "切换 Anubis 自定义测试节点", !connected ? "off" : nodeReady ? "" : "now");
      if (connected) {
        if (nodeReady) {
          c2.appendChild(el("p", "✅ 已连上闸门 B 隔离验收节点（不会影响正常转账）。", "ok"));
        } else {
          c2.appendChild(el("p", "把钱包里 Anubis（链 ID 6714）的 RPC 临时改为下面地址，测完第 5 步再改回官方："));
          c2.appendChild(el("code", NODE));
          c2.appendChild(btn("复制测试节点网址", function (b) { copy(NODE, b); }, "b2"));
          var ol = el("ol");
          ["欧易首页点左上角九宫格 → 自定义网络 → 点 Anubis", "把 RPC URL 粘贴为上面复制的地址 → 点确认", "切回本页点下方「我换好了，检测节点」（若没生效把欧易划掉重开）"].forEach(function (s) { ol.appendChild(el("li", s)); });
          c2.appendChild(ol);
          c2.appendChild(btn("我换好了，检测节点", checkNode));
        }
      }
    }

    // 3. 阶段 B1：连续 3 枪 + 3 张取消单
    var c3 = card("3", "阶段 B1：连续 3 连签 + 取消单（12~20 gwei）", !nodeReady ? "off" : A.b1Pass ? "" : "now");
    if (nodeReady) {
      c3.appendChild(el("p", "按顺序点 6 次确认，验证能否连续拿到严格递增序号 [N, N+1, N+2] 且全网 4 节点 0 泄漏：", "dim"));
      var n0 = A.shots[1] ? A.shots[1].n : (A.cancels[1] ? A.cancels[1].n : A.baseN);
      var plan = [
        { k: "cancel", slot: 1, n: n0, done: A.cancels[1], label: "① 签第 1 枪取消单（期望序号 " + n0 + "，12 gwei）" },
        { k: "shot", slot: 1, n: n0, done: A.shots[1], need: A.cancels[1], label: "② 签第 1 枪模拟主单（期望序号 " + n0 + "，20 gwei）" },
        { k: "cancel", slot: 2, n: n0 + 1, done: A.cancels[2], need: A.shots[1], label: "③ 签第 2 枪取消单（期望序号 " + (n0 + 1) + "，12 gwei）" },
        { k: "shot", slot: 2, n: n0 + 1, done: A.shots[2], need: A.cancels[2], label: "④ 签第 2 枪模拟主单（期望序号 " + (n0 + 1) + "，20 gwei）" },
        { k: "cancel", slot: 3, n: n0 + 2, done: A.cancels[3], need: A.shots[2], label: "⑤ 签第 3 枪取消单（期望序号 " + (n0 + 2) + "，12 gwei）" },
        { k: "shot", slot: 3, n: n0 + 2, done: A.shots[3], need: A.cancels[3], label: "⑥ 签第 3 枪模拟主单（期望序号 " + (n0 + 2) + "，20 gwei）" },
      ];
      var nextStep = plan.find(function (p) { return !p.done; });
      if (nextStep && !A.anyLeak) {
        c3.appendChild(btn(nextStep.label, function () { signB1(nextStep.k, nextStep.slot, nextStep.n); }));
      }
      if (A.all6) {
        c3.appendChild(btn("复查 6 秒全网 4 节点零泄漏", recheckLeaks, "b2"));
      }
      var tbl = el("table", undefined, "tbl");
      tbl.innerHTML = "<thead><tr><th>步骤</th><th>期望</th><th>实签序号</th><th>实签价</th><th>泄漏检测</th></tr></thead><tbody></tbody>";
      var tb = tbl.querySelector("tbody");
      plan.forEach(function (p) {
        var tr = el("tr");
        tr.appendChild(el("td", (p.k === "cancel" ? "取消#" : "主单#") + p.slot));
        tr.appendChild(el("td", String(p.n)));
        if (p.done) {
          var seqMatch = p.done.n === p.n;
          var tdN = el("td", p.done.n + (seqMatch ? " ✅" : " ❌"), seqMatch ? "ok" : "bad");
          tr.appendChild(tdN);
          tr.appendChild(el("td", p.done.tipGwei + "g"));
          var tdC = el("td");
          var cb = chainBadge(p.done.chain, p.done.st);
          tdC.appendChild(el("span", cb.t, "tag " + cb.cls));
          tr.appendChild(tdC);
        } else {
          tr.appendChild(el("td", "—", "dim"));
          tr.appendChild(el("td", "—", "dim"));
          tr.appendChild(el("td", "待签", "dim"));
        }
        tb.appendChild(tr);
      });
      c3.appendChild(tbl);
      if (A.b1Pass) c3.appendChild(el("p", "✅ B1 过关！3 连号严格递增且全网 0 泄漏，已解锁阶段 B2。", "ok"));
      else if (A.anyLeak) c3.appendChild(el("p", "❌ B1 失败：发现交易泄漏到公网，已锁死阶段 B2！", "bad"));
      else if (A.all6 && !A.seqOk) c3.appendChild(el("p", "❌ B1 序号未按 [N, N+1, N+2] 严格递增，请查看上表实签序号！", "bad"));
    }

    // 4. 阶段 B2：高价还原度 & 粘滞探针（严格要求 B1 通过才解锁）
    var b2Open = nodeReady && A.b1Pass;
    var c4 = card("4", "阶段 B2：高价还原度 & 粘滞实测（0 成本不广播）", !b2Open ? "off" : (A.highs.length >= 2 && A.stickies.length >= 1) ? "" : "now");
    if (b2Open) {
      c4.appendChild(el("p", "以下测试单后端收到即验签并立刻丢弃，绝不广播、不扣 1 分钱 Gas！仅用于确认钱包会不会偷偷改低 250k~380k gwei：", "dim"));
      var can250 = A.balDai >= 6.5;
      var can380 = A.balDai >= 10;
      var canFull = A.balDai >= 65;
      c4.appendChild(btn(can250 ? "测 A：250,000 gwei × 25,000 gas（需余额≥6.5 DAI，实花 0）" : "测 A：250,000 gwei（当前余额 " + A.balDai.toFixed(2) + " DAI 不足 6.5）", function () { signHigh(250000, 25000); }, "", !can250));
      c4.appendChild(btn(can380 ? "测 B：380,000 gwei × 25,000 gas（需余额≥10 DAI，实花 0）" : "测 B：380,000 gwei（当前余额 " + A.balDai.toFixed(2) + " DAI 不足 10）", function () { signHigh(380000, 25000); }, "", !can380));
      if (canFull) {
        c4.appendChild(btn("测 C（满配）：380,000 gwei × 165,000 gas（需余额≥65 DAI，实花 0）", function () { signHigh(380000, 165000); }, "b2"));
      }
      c4.appendChild(btn("测 D（防误伤）：紧接着发一笔默认 Gas 探针，测高价是否粘滞", signSticky, "b2"));
      if (A.highs.length || A.stickies.length) {
        var t2 = el("table", undefined, "tbl");
        t2.innerHTML = "<thead><tr><th>项目</th><th>请求价</th><th>钱包实签 tip / maxFee</th><th>类型/Gas</th><th>结论</th></tr></thead><tbody></tbody>";
        var tb2 = t2.querySelector("tbody");
        A.highs.concat(A.stickies).forEach(function (r) {
          var tr = el("tr");
          var isSt = r.kind === "sticky";
          tr.appendChild(el("td", isSt ? "粘滞探针" : "高价探针"));
          tr.appendChild(el("td", isSt ? "默认" : r.reqGwei.toLocaleString() + "g"));
          tr.appendChild(el("td", r.tipGwei.toLocaleString() + "g / " + r.priceGwei.toLocaleString() + "g"));
          tr.appendChild(el("td", (r.txtype || "?") + " / " + r.gasNum));
          var tdR = el("td");
          if (isSt) {
            var stuck = r.tipGwei >= 1000;
            tdR.appendChild(el("span", stuck ? "⚠️ 会粘住高价" : "✅ 自动回落低价", "tag " + (stuck ? "bad" : "ok")));
          } else {
            var ratio = r.reqGwei ? r.tipGwei / r.reqGwei : 0;
            tdR.appendChild(el("span", ratio >= 0.99 ? "✅ 100% 还原" : "❌ 被改低(" + Math.round(ratio * 100) + "%)", "tag " + (ratio >= 0.99 ? "ok" : "bad")));
          }
          tr.appendChild(tdR);
          tb2.appendChild(tr);
        });
        c4.appendChild(t2);
      }
    } else if (nodeReady) {
      c4.appendChild(el("p", "请先通过阶段 B1（6 笔严格连号 + 0 泄漏），安全闸门会自动解锁此处。", "dim"));
    }

    // 5. 阶段 B3：取消单销号 & 换回官方节点
    var hasHeld = !!(A.shots[1] || A.shots[2] || A.shots[3] || A.cancels[1]);
    var c5 = card("5", "阶段 B3：取消单安全销号 & 换回官方节点", hasHeld || S.cleared ? "now" : "off");
    if (connected) {
      c5.appendChild(el("p", "点下面按钮将丢弃全部 3 笔模拟主单，仅把 3 张 12 gwei 取消单发上链（总费 < 0.001 DAI），彻底释放钱包序号。", "dim"));
      c5.appendChild(btn(S.cleared ? "再次检查 / 补发取消单" : "用 3 张取消单安全销号（< 0.001 DAI）", clearCancels, hasHeld ? "" : "b2"));
      if (!S.tpMode) {
        c5.appendChild(el("p", "销号完成后，请把欧易 Anubis 的 RPC 改回官方地址："));
        c5.appendChild(el("code", OFFICIAL));
        c5.appendChild(btn("复制官方节点网址", function (b) { copy(OFFICIAL, b); }, "b2"));
        c5.appendChild(btn(S.restored ? "✅ 已切回官方节点" : "我改回去了，检测确认", restoreNode, "b2"));
      }
      c5.appendChild(btn("清空记录，从头再测", resetAll, "danger"));
    }

    if (say) {
      var sb = el("div", say, "say " + sayCls);
      var target = box.querySelector(".card.now") || box.lastChild;
      if (target) target.appendChild(sb);
    }
  }

  draw();
  if (S.a) refresh().then(draw);
})();
