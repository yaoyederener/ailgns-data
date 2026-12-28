// 💵 #/usdt「USDT 跨链桥」一键通道（站长 2026-11-19：客户 USDT 提到 Polygon 换 DAI 损耗太高，是刚需；试运行，放 ☰ 更多 → 交易）
// 双向（站长同日要求）：
//   充进来 dir=in ：① Polygon 上 USDT 换成 DAI  → ② DAI 过桥到 Anubis
//   提出去 dir=out：Anubis 的 DAI 过桥到 Polygon / Ethereum，到账就是 DAI（站长 2026-12-28 去掉了「直接到 USDT」，见下面 from / to 的说明）
// 每一步都由客户自己的钱包签名，本站不经手客户的币、没有新合约。
// 换币：/api/u2d 向聚合器（KyberSwap，不通就换 ParaSwap）要最划算的路线。服务费现在不收（functions/api/u2d.js 的 FEE_BPS = 0，2026-11-19 站长定：钱包自带兑换同价不收费，我们收了反而贵）；报价区的文字跟着接口返回的费率变，页头和说明里的「不收服务费」是写死的，改回收费时要一起改。
// 过桥：Anubis 官方跨链桥（app.anubisbridge.com），两个方向都是同一个函数 bridge(币编号, 目标链, 收款人, 数量)，不收手续费（2026-11-19 核对官方桥订单记录：两个方向都是发多少到多少）。
//   Polygon → Anubis：要先授权 DAI 给桥；Anubis → Polygon：DAI 是 Anubis 的原生币，链上实测不用授权（模拟不带授权能过，真实交易也都没有授权这一步）。
//   合约本身不拦 10 DAI 以下的数量，但官方页面规定最少 10 DAI，低于这个数可能没人处理，所以本页一律拦在 10 DAI。
// 授权只授权这一笔的数量（用的是第三方合约，不给无限额度）。Polygon 上 Gas 用 POL，Anubis 上 Gas 用 DAI。
(function () {
  "use strict";
  var A = window.AIL, W = A.wallet;
  var USDT = "0xc2132d05d31c914a87c6611c10748aeb04b58e8f", PDAI = "0x8f3cf7ad23cd3cadbd9735aff958023239c6a063";
  var BRIDGE = "0x8932fe7726c1ee743f662f485c3e5a5d1d595f71"; // Anubis 官方跨链桥（各链同一地址）
  var DAI_ID = "a5e92f3efb6826155f1f728e162af9d7cda33a574a1153b58f03ea01cc37e568"; // 桥里 DAI 的编号（两条链相同）
  var CHAIN_ID = { anubis: 6714, polygon: 137, bsc: 56, ethereum: 1 }, FEE = 0, BMIN = 10, SLIP = 50; // 官方桥不收费；最少 10 DAI；价格保护 0.5%。哪天官方开始收费，改 FEE 这一个数，页面文字会跟着变
  var GAS_KEEP = 50000000000000000n; // 提出去时在 Anubis 上留 0.05 DAI 当 Gas，「全部」不会把它也跨走
  var POL_MIN = 20000000000000000n; // Polygon 上少于 0.02 POL 就付不了 Gas
  // 🆕 2026-11-20 加 BSC；2026-12-18 加 Ethereum（官方桥双向支持 Ethereum ⇄ Anubis 的 DAI，以太坊主网 USDT 需先清零非零旧授权再重新授权）。
  // net = 客户的币现在在哪条链；每条链各自的 USDT / DAI 地址、小数位、付 Gas 的币、官方桥大概多久到。
  // BSC 只能充进来：官方桥没有「DAI 从 Anubis 回 BSC」这条路（canOut: false）。BSC 上 DAI 的池子浅，一次最多换 2 万（服务器也拦），大额让客户走 Polygon 或 Ethereum
  var ETH_USDT = "0xdac17f958d2ee523a2206206994597c13d831ec7"; // 以太坊主网老版 USDT：旧授权非零时直接 approve 新额度会回滚，必须先 approve(0) 再 approve(amount)
  var NETS = {
    polygon: { key: "polygon", name: "Polygon", usdt: USDT, dai: PDAI, ud: 6, gas: "POL", gasMin: POL_MIN, eta: 2 * 60, canOut: true },
    bsc: { key: "bsc", name: "BSC", usdt: "0x55d398326f99059ff775485246999027b3197955", dai: "0x1af3f329e8be154074d8769d1ffa4ee058b1dbc3", ud: 18, gas: "BNB", gasMin: 500000000000000n, eta: 4 * 60, canOut: false, cap: 20000 },
    ethereum: { key: "ethereum", name: "Ethereum", usdt: ETH_USDT, dai: "0x6b175474e89094c44da98b954eedeac495271d0f", ud: 6, gas: "ETH", gasMin: 1500000000000000n, eta: 15 * 60, canOut: true }
  };
  var net = "polygon";
  function N() { return NETS[net]; }
  var ROUTERS = ["0x6131b5fae19ea4f9d964eac0408e4408b66337b5", "0x6a000f20005980200259b80c5102003040001068"]; // KyberSwap、ParaSwap（备用）的路由合约
  var SEL = { balanceOf: "0x70a08231", allowance: "0xdd62ed3e", approve: "0x095ea7b3", bridge: "0x8d3ccf9f" /* bridge(bytes32,uint32,bytes32,uint256) */ };
  var mode = "std"; // 标题下选的通道：std = 本站通道（官方桥，0 手续费），fast = 秒到通道（第三方 GaleBridge，收费）
  var account = null, bal = null, q = null, busy = false, rid = 0, qTimer = null, qSeq = 0, watch = null, dir = "in", sdir = "in"; // dir = 过桥那一步的方向，sdir = 换币那一步的方向；都由下面的 from / to 推出来（sync()），别处不要直接改
  // 🆕 2026-11-20 两张卡合成一张（站长：主流都是一张卡——上面付出、下面到账、一个按钮）。
  // from / to = 付出的币、到账的币：U = 这条链的 USDT，D = 这条链的 DAI，A = Anubis 的 DAI。走哪几步由这一对决定：
  //   U→A 换币 + 过桥（点一次自动走完）；U⇄D 只换币；D⇄A 只过桥。
  //   没有 A→U（站长 2026-12-28 去掉）：官方桥只能先到 DAI，等 2 小时 10 分再回来点一次才换成 USDT，客户选了 USDT 先收到 DAI，看不懂。想直接收 USDT 走秒到通道
  // 换币、过桥两段链上逻辑（doSwap / doBridge）和合成前一样，只是由一个按钮按顺序带着走；每一笔仍然要客户在钱包里确认
  var from = "U", to = "A", inCoin = "U", amtStr = "", way = null; // inCoin = 往里充时付出的是哪个币（点 ⇅ 转出去又转回来，还给他原来那个）；amtStr =「你付出」框里填的数；way = 两步的那一趟走到第几步 { k: "UA" | "AU", now: 1 | 2 }，AU 只剩 12-28 以前已经发出去、还差第 2 步的
  function route() { var k = from + to; return k === "UA" ? ["swap", "bridge"] : (k === "UD" || k === "DU") ? ["swap"] : ["bridge"]; }
  function has(s) { return route().indexOf(s) >= 0; }
  function sync() { if (!N().canOut && from === "A") { from = "U"; to = "A"; } if (from === "A") to = "D"; else if (from === to) to = "A"; if (to === "A") inCoin = from; sdir = from === "U" ? "in" : "out"; dir = from === "A" ? "out" : "in"; }
  function C(k) { var c = N(); return k === "U" ? { cls: "usdt", ch: "₮", sym: "USDT", chain: c.name, bk: "usdt", d: c.ud } : k === "D" ? { cls: "dai", ch: "◈", sym: "DAI", chain: c.name, bk: "pdai", d: 18 } : { cls: "dai an", ch: "◈", sym: "DAI", chain: "Anubis", bk: "adai", d: 18 }; }
  // 换币这一步两个方向各自的：付出币、换出币、小数位
  function P() { var c = N(); return sdir === "in" ? { src: c.usdt, sd: c.ud, sn: "USDT", dd: 18, dn: "DAI", sb: "usdt", db: "pdai" } : { src: c.dai, sd: 18, sn: "DAI", dd: c.ud, dn: "USDT", sb: "pdai", db: "usdt" }; }
  // 过桥这一步两个方向各自的：从哪条链到哪条链、余额记在哪
  function B() { var c = N(); return dir === "in" ? { from: c.key, to: "anubis", fn: c.name, tn: "Anubis", fb: "pdai", tb: "adai" } : { from: "anubis", to: c.key, fn: "Anubis", tn: c.name, fb: "adai", tb: "pdai" }; }
  function decOf(k) { return k === "usdt" ? N().ud : 18; } // 余额里的 usdt / pdai / pol 都是「当前选的那条链」上的（名字沿用 Polygon 时代的）
  // 官方桥过一次要多久（秒）。2026-11-19 从官方桥订单记录量的：Polygon → Anubis 29 笔全是约 2 分钟；Anubis → Polygon 72 笔全是约 130 分钟
  // （官方桥设定：Anubis 发出的要等 7200 个区块确认，约 2 小时；别的链只等 64 个区块）。这是官方桥的规则，本站改不了也加急不了
  var EXPECT = { in: 2 * 60, out: 130 * 60 };
  function expOf(d, nk) { return d === "in" ? (NETS[nk] || NETS.polygon).eta : EXPECT.out; } // BSC → Anubis 官方桥同样等 64 个区块，按 4 分钟估（还没有真实记录量过）
  function dur(sec) { sec = Math.max(0, Math.round(sec)); if (sec < 90) return sec < 45 ? "不到 1 分钟" : "约 1 分钟"; var m = Math.round(sec / 60); return m < 60 ? "约 " + m + " 分钟" : "约 " + Math.floor(m / 60) + " 小时" + (m % 60 ? " " + (m % 60) + " 分钟" : ""); }

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function g(id) { return document.getElementById(id); }
  function u256(v) { return BigInt(v).toString(16).padStart(64, "0"); }
  function aw(a) { return String(a).toLowerCase().replace("0x", "").padStart(64, "0"); }
  function units(s, d) { s = String(s || "").trim().replace(/,/g, ""); if (!/^\d*(\.\d*)?$/.test(s) || s === "" || s === ".") return 0n; var p = s.split("."); return BigInt(p[0] || "0") * 10n ** BigInt(d) + BigInt((p[1] || "").slice(0, d).padEnd(d, "0") || "0"); }
  function n(wei, d) { return Number(wei) / Math.pow(10, d); }
  function f(v, dg) { return isFinite(v) ? Number(v).toLocaleString("en-US", { minimumFractionDigits: dg === undefined ? 2 : dg, maximumFractionDigits: dg === undefined ? 2 : dg }) : "—"; }
  function plain(wei, d, dg) { var v = n(wei, d), p = Math.pow(10, dg); return String(Math.floor(v * p) / p); } // 往下取，免得填出来比余额多
  // 授权不够：客户在钱包里把授权数量改小了（工单 #558：1998.2655 被改成 1998，页面只回一句英文「exceeds allowance」，来回授权 3 次、半小时没跨出去）
  var LOW_ALLOW = "钱包里授权的数量比这一步要用的少（可能在钱包里把数量改小了），所以做不了，币没有动。请再点一次，钱包弹出授权时直接确认，不要改数量";
  function nice(e) { var m = (A.otcKit && A.otcKit.niceError) ? A.otcKit.niceError(e) : String((e && e.message) || e || ""); return /reject|denied|取消|拒绝|cancel/i.test(m) ? "你在钱包里取消了，币没有动。想继续再点一次就行" : /allowance/i.test(m) ? LOW_ALLOW : (m || "钱包没有响应，刷新后再试"); }
  function rd(chain, to, data) { return W.rpcOn(chain, "eth_call", [{ to: to, data: data }, "latest"]).then(function (h) { return BigInt(h && h !== "0x" ? h : 0); }); }
  function balOf(k) { return bal ? f(n(bal[k], decOf(k))) : "—"; }

  // ---------- 余额 ----------
  function loadBal() {
    if (!account) { bal = null; return Promise.resolve(); }
    var a = account, c = N(), nk = net;
    return Promise.all([
      rd(c.key, c.usdt, SEL.balanceOf + aw(a)), rd(c.key, c.dai, SEL.balanceOf + aw(a)),
      W.rpcOn(c.key, "eth_getBalance", [a, "latest"]).then(BigInt), W.rpcOn("anubis", "eth_getBalance", [a, "latest"]).then(BigInt)
    ]).then(function (r) { if (a === account && nk === net) bal = { usdt: r[0], pdai: r[1], pol: r[2], adai: r[3] }; });
  }
  // 余额写进每个兑换框右上角（Uniswap 式：钱在哪条链、有多少，就写在那个框里）
  function setBal() { [["u2d-b1", balOf(C(from).bk)], ["u2d-b2", balOf(C(to).bk)]].forEach(function (x) { var e = g(x[0]); if (e) e.textContent = x[1]; }); }
  function paintBal() {
    var el = g("u2d-bal"); if (!el) return;
    setBal(); if (hisFor !== (account || "")) loadHis();
    if (!account || !bal) { el.innerHTML = ""; return; } // 没连钱包 / 余额还在读：这里不占地方（主按钮会写「连接钱包」，框右上角的余额先是「—」）
    var c = N(), low = bal.pol < c.gasMin, pol = f(n(bal.pol, 18), low ? 4 : 2), tip = gasTip();
    el.innerHTML = !low ? "" : dir === "in"
      ? '<p class="u2d-warn">⚠️ 这个钱包在 ' + c.name + " 上只有 " + pol + " 个 " + c.gas + "，付不了 Gas。" + tip + "，再回来操作。</p>"
      : '<p class="u2d-warn">⚠️ 先别急着跨：这个钱包在 ' + c.name + " 上只有 " + pol + " 个 " + c.gas + "。DAI 到了以后，在 " + c.name + " 上转账、换币都要用 " + c.gas + " 付 Gas。" + tip + "。</p>";
  }

  function gasTip() { var c = N(); return "请先从交易所提一点 " + c.gas + "（" + (c.key === "bsc" || c.key === "ethereum" ? "0.005 个就够" : "1 个就够") + "）到这个钱包（选 " + c.name + " 网络）"; }
  // ---------- 钱包 ----------
  function connect(chain) {
    var eth;
    return A.wallets.choose().then(function (p) { eth = p; return A.wallets.ask(eth, { method: "eth_requestAccounts" }); }).then(function (a) { account = String(a[0]).toLowerCase(); return W.switchTo(eth, chain); }).then(function () { return account; });
  }
  function ready(chain) { return Promise.resolve().then(function () { return account ? W.switchTo(W.get(), chain) : connect(chain); }); }
  function say(k, t, bad) { var el = g("u2d-say"); if (el) { el.textContent = t || ""; el.className = "u2d-say" + (bad ? " bad" : t ? " on" : ""); } } // 合成一张卡以后只有一处提示；第一个参数留着是为了少改调用的地方
  function lock(on) { busy = on; [].forEach.call(document.querySelectorAll("#u2d-go, #u2d-flip, #u2d-max1, #u2d-qbar button, #u2d-std .u2d-tb, #u2d-std .u2d-pk button, #u2d-net button"), function (b) { b.disabled = on; }); var a = g("u2d-a1"); if (a) a.readOnly = on; if (!on) paintBtn(); }
  function wait(chain, hash) {
    var tries = 0;
    return new Promise(function (ok, fail) {
      (function poll() {
        W.rpcOn(chain, "eth_getTransactionReceipt", [hash]).then(function (r) {
          if (r) return r.status === "0x1" ? ok(r) : fail(new Error("这笔交易被链上拒绝了，币没有动（只花了一点 Gas）"));
          if (++tries > 120) return fail(new Error("等了 4 分钟链上还没确认。别重复点：过一会儿刷新这一页，余额变了就是成功了"));
          setTimeout(poll, 2000);
        }, function () { setTimeout(poll, 3000); });
      })();
    });
  }
  // 先在节点上模拟一次，会失败的直接说原因，不让钱包弹一个确认不了的窗口；Gas 由本站节点估好（多留 30%）
  function send(chain, to, data, k, label) {
    var eth = W.get();
    say(k, "正在检查这一步能不能成功…");
    return Promise.all([
      W.rpcOn(chain, "eth_call", [{ from: account, to: to, data: data }, "latest"]).catch(function (e) { throw new Error("这一步现在做不成：" + nice(e)); }),
      W.rpcOn(chain, "eth_estimateGas", [{ from: account, to: to, data: data }]).then(function (x) { return "0x" + (BigInt(x) * 13n / 10n).toString(16); }, function () { return null; })
    ]).then(function (res) {
      var tx = { from: account, to: to, data: data }; if (res[1]) tx.gas = res[1];
      say(k, "请在钱包里确认「" + label + "」");
      return A.wallets.ask(eth, { method: "eth_sendTransaction", params: [tx] });
    }).then(function (hash) { say(k, label + "已提交，等链上确认（一般十几秒）…"); return wait(chain, hash); });
  }
  // 第三方合约：只授权这一笔要用的数量，不给无限额度（只在 Polygon 上用）
  //   授权上链后从回执里的 Approval 记录读实际授权了多少（不再另外读 allowance：节点可能慢一拍），比这一笔要用的少就停下来说清楚，
  //   不再接着去模拟下一步、再要一遍授权（2026-11-30，#558）
  var APPROVAL = "0x8c5be1e5ebec7d5bd14f71427d1e84f3dd0314c0f7b2291e5b200ac8c7c3b925";
  function allow(token, spender, amount, k, name) {
    var ck = N().key;
    var needZero = ck === "ethereum" && String(token).toLowerCase() === ETH_USDT;
    return rd(ck, token, SEL.allowance + aw(account) + aw(spender)).then(function (a) {
      if (a >= amount) return;
      var resetP = (needZero && a > 0n) ? send(ck, token, SEL.approve + aw(spender) + u256(0n), k, "重置旧 " + name + " 授权（以太坊主网规范）") : Promise.resolve();
      return resetP.then(function () {
        return send(ck, token, SEL.approve + aw(spender) + u256(amount), k, "授权 " + name + "（只授权这一笔的数量）");
      }).then(function (r) {
        var lg = ((r && r.logs) || []).filter(function (l) { return l && l.topics && String(l.topics[0]).toLowerCase() === APPROVAL && String(l.address).toLowerCase() === String(token).toLowerCase(); })[0], got = null;
        try { if (lg && lg.data && lg.data !== "0x") got = BigInt(lg.data.slice(0, 66)); } catch (e) { got = null; } // 读不出来就照旧往下走（下一步模拟时会说原因）
        if (got !== null && got < amount) throw new Error(LOW_ALLOW);
      });
    });
  }

  // ---------- 报价 ----------
  function getQuote(amt) { var d = sdir, nk = net; return fetch("/api/u2d?amt=" + amt + "&dir=" + d + (nk === "polygon" ? "" : "&chain=" + nk)).then(function (r) { return r.json(); }).then(function (j) { if (!j || j.error || !j.ok) throw new Error((j && j.error) || "现在拿不到报价，稍后再试"); if ((j.dir || "in") !== d || (j.chain || "polygon") !== nk) throw new Error("报价方向不对，请重新填一次数量"); return { dir: d, net: nk, amt: amt, out: BigInt(j.out), fee: BigInt(j.fee || 0), feeBps: Number(j.feeBps) || 0, sum: j.sum, via: j.via, at: Date.now() }; }); }
  function amtIn() { return units(amtStr, C(from).d); }
  var FEE_WEI = BigInt(Math.round(FEE * 1e6)) * 10n ** 12n, dtOpen = false, qLoading = false;
  function wayStepsHtml(k, now) {
    if (k !== "UA" && k !== "AU") return "";
    var brSub = k === "UA" ? (net === "bsc" ? "官方桥 · 约 4 分钟" : net === "ethereum" ? "官方桥 · 约 15 分钟" : "官方桥 · 约 2 分钟") : "官方桥 · 约 2 小时 10 分";
    var steps = k === "UA" ? [{ t: "换币", s: "聚合器最优价" }, { t: "过桥", s: brSub }] : [{ t: "过桥", s: brSub }, { t: "换币", s: "聚合器最优价" }];
    return '<ol class="u2d-way">' + steps.map(function (x, i) { var cl = now > i + 1 ? "ok" : now === i + 1 ? "now" : ""; return '<li class="' + cl + '"><i>' + (cl === "ok" ? "✓" : i + 1) + '</i><span><b>' + x.t + "</b><small>" + x.s + "</small></span></li>"; }).join('<li class="ar"></li>') + "</ol>";
  }
  // 「你到账」那个数 + 按钮下方一条极简折叠「详情」栏（默认收起，减少文字干扰；点开看步骤图、汇率明细和说明）
  function paintInfo(err) {
    var el = g("u2d-q"), wEl = g("u2d-way"), o = g("u2d-out"), cf = C(from), ct = C(to), sw = has("swap"), br = has("bridge"); if (!el) return;
    if (err !== undefined) qLoading = false;
    var amt = amtIn(), okq = sw && !err && !!q && q.dir === sdir && q.net === net && q.amt === amt.toString();
    var outWei = !sw ? (n(amt, 18) >= BMIN ? amt - FEE_WEI : 0n) : !okq ? 0n : (from === "U" && to === "A") ? (q.out > FEE_WEI ? q.out - FEE_WEI : 0n) : q.out;
    if (o) { o.textContent = outWei > 0n ? f(n(outWei, ct.d)) : "0"; o.className = "u2d-num" + (outWei > 0n ? "" : " zero"); }
    paintBtn();
    var k = way ? way.k : from + to, now = way ? way.now : 0, twoStep = k === "UA" || k === "AU";
    var wHtml = wayStepsHtml(k, now);
    if (wEl) wEl.innerHTML = now > 0 ? wHtml : ""; // 正在走两步中途时直接把步骤条露在外面，平时收进「详情」
    var warn = "", rows = [], etaTxt = !br ? "约十几秒" : dir === "out" ? "约2小时10分" : net === "bsc" ? "约4分钟" : net === "ethereum" ? "约15分钟" : "约2分钟";
    if (err) warn = '<p class="u2d-warn">' + esc(err) + "</p>";
    else if (br && !sw && amt > 0n && n(amt, 18) < BMIN) warn = '<p class="u2d-warn">官方桥最少跨 ' + BMIN + " DAI。</p>";
    var sumLeft = qLoading ? "正在找最优价…" : "";
    var note = "";
    if (!err && amt > 0n && (!sw || okq) && !(br && !sw && n(amt, 18) < BMIN)) {
      if (sw) {
        var p = P(), inU = n(q.amt, p.sd), out = n(q.out, p.dd), fee = n(q.fee, p.dd), pct = q.feeBps / 100, gap = (1 - (out + fee) / inU) * 100, min = out * (1 - SLIP / 10000);
        rows.push(["兑换比例", "1 " + p.sn + " ≈ " + f(out / inU, 4) + " " + p.dn]);
        rows.push(["手续费", q.feeBps ? pct + "%" : '<b class="free">0</b>']);
        rows.push(["最少到手", f(min) + " " + p.dn]);
        if (gap > 1) warn += '<p class="u2d-warn">⚠️ 市价差超 1%，建议分批或稍后再换。</p>';
        if (from === "U" && to === "A" && out < BMIN) warn += '<p class="u2d-warn">换出不足 ' + BMIN + " DAI（官方桥最低 " + BMIN + " DAI），请加大数量。</p>";
        sumLeft = (q.feeBps ? pct + "%" : '<b class="free">0手续费</b>') + " · " + etaTxt + (k === "AU" ? " · 分2步" : "");
      } else {
        rows.push(["手续费", FEE ? FEE + " DAI" : '<b class="free">0</b>']);
        sumLeft = (FEE ? FEE + " DAI" : '<b class="free">0手续费</b>') + " · " + etaTxt;
      }
      rows.push(["预计到账", !br ? "十几秒" : dir === "out" ? dur(EXPECT.out) : net === "bsc" ? "几分钟" : dur(expOf("in", net))]);
      rows.push(["到账地址", "当前钱包 · " + ct.chain + " 链"]);
    } else if (!sumLeft) {
      sumLeft = (FEE ? FEE + " DAI" : '<b class="free">0手续费</b>') + " · " + etaTxt + (k === "AU" ? " · 分2步" : twoStep ? " · 换币→过桥" : "");
    }
    note = (br && dir === "out") ? "官方桥提出需等 7200 区块确认（约 2 小时 10 分钟），无法加急，等待期间币不会丢。"
      : sw ? "0 平台手续费，成交滑点超 0.5% 自动取消" + (br ? "，官方桥最低 " + BMIN + " DAI。" : "。")
      : "官方桥 0 手续费，最低 " + BMIN + " DAI，直达当前钱包。";
    var body = (now === 0 ? wHtml : "") +
      (rows.length ? '<dl class="u2d-rows">' + rows.map(function (r) { return "<div><dt>" + r[0] + "</dt><dd>" + r[1] + "</dd></div>"; }).join("") + "</dl>" : "") +
      '<p class="u2d-fnote">' + note + "</p>";
    var fastBtn = (br && dir === "out") ? '<button type="button" class="u2d-qfast" id="u2d-qfast">⚡ 想直接收 USDT？走秒到通道（约 20 秒，收费）→</button>' : ""; // 这边往外跨只到 DAI，要 USDT 的从这里过去，那边已经替他选好 USDT
    el.innerHTML = warn + '<details class="u2d-fold" id="u2d-fold"' + (dtOpen ? " open" : "") + '><summary><span class="u2d-fsum">' + sumLeft + '</span><span class="u2d-fmore">详情</span></summary><div class="u2d-fbody">' + body + "</div></details>" + fastBtn;
    var fd = g("u2d-fold"); if (fd) fd.ontoggle = function () { dtOpen = fd.open; };
    var fb = g("u2d-qfast"); if (fb) fb.onclick = function () { if (busy) return; goFast("USDT"); };
    dtVis();
  }
  // 明细那一块（步骤条 + 明细行）两样都没有的时候整块收起来，不留一个空框
  function dtVis() { var d = g("u2d-dt"), w = g("u2d-way"), e = g("u2d-q"); if (d) d.hidden = !(w && w.innerHTML) && !(e && e.innerHTML); }
  // 主按钮按状态换字（主流兑换页的做法）：没连钱包 →「连接钱包」；没填数 →「输入数量」；余额不够 →「XX 余额不足」；都好了才是「开始跨链」
  function btnState() {
    if (!account) return { t: "连接钱包", act: "conn" };
    var amt = amtIn(), cf = C(from);
    if (amt === 0n) return { t: "输入数量", dim: 1, act: "focus" };
    if (bal && bal[cf.bk] < amt) return { t: cf.sym + " 余额不足", dim: 1, act: "go" }; // 点了照样走 go()，由它说清楚差多少
    return { t: goLabel(), act: "go" };
  }
  function paintBtn() { var b = g("u2d-go"); if (!b || busy) return; var st = btnState(); b.textContent = st.t; b.className = "u2d-go" + (st.dim ? " dim" : ""); }
  function onAmt() {
    clearTimeout(qTimer); var seq = ++qSeq, a = g("u2d-a1"); if (a) amtStr = a.value;
    var amt = amtIn(), cf = C(from), one = 10n ** BigInt(cf.d);
    if (!has("swap")) { q = null; qLoading = false; return paintInfo(); }
    if (amt < one) { q = null; qLoading = false; return amt > 0n ? paintInfo("最少换 1 " + cf.sym) : paintInfo(); }
    qLoading = true; paintInfo();
    qTimer = setTimeout(function () { getQuote(amt.toString()).then(function (x) { if (seq !== qSeq) return; q = x; qLoading = false; paintInfo(); }, function (e) { if (seq !== qSeq) return; q = null; qLoading = false; paintInfo(String((e && e.message) || e)); }); }, 450);
  }

  // ---------- 换币（在客户选的那条链上）。成功后返回这一笔实际到手多少 ----------
  // 换完读余额，一直读到看见多出来的数（节点偶尔慢一两个区块）；读了 6 次还没变就返回 0，由调用的地方让客户自己再点
  function settle(k, before) {
    var tries = 0;
    function later() { return ++tries >= 6 ? 0n : new Promise(function (r) { setTimeout(r, 1500); }).then(again); }
    function again() { return loadBal().then(function () { return bal && bal[k] > before ? bal[k] - before : later(); }, later); }
    return again();
  }
  function doSwap(amt, needBridge) {
    var d0 = sdir, p = P(), c = N(), nk0 = net, before = 0n;
    if (c.cap && n(amt, p.sd) > c.cap) return Promise.reject(new Error(c.name + " 上一次最多换 " + c.cap / 10000 + " 万（池子浅，再多会亏很多）。大额请在上面选 Polygon 或 Ethereum"));
    return ready(c.key).then(function () { return loadBal(); }).then(function () {
      paintBal();
      if (!bal) throw new Error("没读到余额，刷新后再试");
      if (bal[p.sb] < amt) throw new Error(c.name + " 上的 " + p.sn + " 不够：你有 " + balOf(p.sb) + "，要换 " + f(n(amt, p.sd)));
      if (bal.pol < c.gasMin) throw new Error("钱包里的 " + c.gas + " 不够付 Gas，" + gasTip());
      before = bal[p.db]; say("s", "正在拿最新报价…");
      return getQuote(amt.toString());
    }).then(function (x) {
      if (sdir !== d0 || net !== nk0) throw new Error("方向或者链已经换了，请重新点一次");
      q = x; paintInfo();
      if (needBridge && n(x.out, 18) < BMIN) throw new Error("换出来不到 " + BMIN + " DAI，过不了桥（官方桥最少跨 " + BMIN + " DAI）。请把数量加大一点");
      return fetch("/api/u2d", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sum: x.sum, via: x.via, dir: d0, chain: nk0, sender: account, slip: SLIP }) }).then(function (r) { return r.json(); });
    }).then(function (j) {
      if (!j || j.error || !j.ok) throw new Error((j && j.error) || "拿不到换币数据，稍后再试");
      // 本机再核一遍：只认登记的两个聚合器路由合约（KyberSwap、ParaSwap），方向要对，交易里必须写着你自己的地址
      if (ROUTERS.indexOf(String(j.to).toLowerCase()) < 0 || (j.dir || "in") !== d0 || (j.chain || "polygon") !== nk0 || net !== nk0 || String(j.data).toLowerCase().indexOf(account.slice(2)) < 0) throw new Error("换币数据没通过安全检查，已拦下，你的币没有动");
      return allow(p.src, j.to, amt, "s", p.sn).then(function () { return send(c.key, j.to, j.data, "s", p.sn + " 换成 " + p.dn); });
    }).then(function () { return settle(p.db, before); });
  }

  // ---------- 过桥（往里充在客户那条链上发，往外提在 Anubis 上发）。then = "swap" 表示到了以后还要接着换成 USDT（12-28 起不再有新的，只剩以前发出去的）----------
  function doBridge(amt, then) {
    var d0 = dir, b = B(), c = N(), nk0 = net, start = 0n, txHash = "";
    if (n(amt, 18) < BMIN) return Promise.reject(new Error("官方桥最少跨 " + BMIN + " DAI"));
    if (d0 === "out" && !c.canOut) return Promise.reject(new Error("官方桥不支持把 DAI 跨回 " + c.name + "，往外提请在上面选 Polygon 或 Ethereum"));
    return ready(b.from).then(function () { return loadBal(); }).then(function () {
      paintBal();
      if (!bal) throw new Error("没读到余额，刷新后再试");
      if (d0 === "in") {
        if (bal.pdai < amt) throw new Error(c.name + " 上的 DAI 不够：你有 " + balOf("pdai") + "，要跨 " + f(n(amt, 18)));
        if (bal.pol < c.gasMin / 2n) throw new Error("钱包里的 " + c.gas + " 不够付 Gas，" + gasTip());
      } else if (bal.adai < amt + GAS_KEEP / 5n) throw new Error("Anubis 上的 DAI 不够：你有 " + balOf("adai") + "，要跨 " + f(n(amt, 18)) + "，还要留一点点当 Gas。点「全部」会自动留好");
      start = bal[b.tb];
      // 客户那条链上的 DAI 是普通代币，要先授权给桥；Anubis 的 DAI 是原生币，实测不用授权
      return d0 === "in" ? allow(c.dai, BRIDGE, amt, "b", "DAI 给官方跨链桥") : null;
    }).then(function () {
      if (dir !== d0 || net !== nk0) throw new Error("方向或者链已经换了，请重新点一次");
      return send(b.from, BRIDGE, SEL.bridge + DAI_ID + u256(CHAIN_ID[b.to]) + aw(account) + u256(amt), "b", "DAI 跨到 " + b.tn);
    }).then(function (rc) { txHash = rc && rc.transactionHash; return loadBal(); }).then(function () {
      track({ a: account, dir: d0, net: nk0, amt: amt.toString(), start: start.toString(), t0: Date.now(), tx: txHash || "", then: then || "" });
      setTimeout(function () { loadHis(true); }, 10000);
    });
  }
  function bridged(d, nk) { return "✅ 已交给官方跨链桥，正在跨（官方桥到账" + dur(expOf(d, nk)) + "）。进度看页面上方的进度条，可以关掉这一页，回来还在。"; }

  // ---------- 那一个按钮：按 from / to 这一对，把该走的步骤按顺序走完 ----------
  function go() {
    if (busy) return;
    var k = from + to, r = route(), cf = C(from), amt = amtIn(), c = N(), stage = 1, got1 = 0n, second = way && way.now === 2 ? way.k : "";
    if (amt === 0n) return say("s", "先填要付出多少 " + cf.sym, true);
    if (r[0] === "swap" && amt < 10n ** BigInt(cf.d)) return say("s", "最少换 1 " + cf.sym, true);
    if (r[0] === "bridge" && n(amt, 18) < BMIN) return say("s", "官方桥最少跨 " + BMIN + " DAI", true);
    lock(true); say("s", "正在连接钱包…");
    if (r.length === 2) { way = { k: k, now: 1 }; paintWay(); }
    var job;
    if (k === "UA") job = doSwap(amt, true).then(function (got) {
      // 第 1 步换好了：界面切成「这条链的 DAI → Anubis」并填上到手的数。后面过桥万一没成，客户再点一次按钮就是接着跨，不会重复换币
      got1 = got; stage = 2;
      from = "D"; to = "A"; amtStr = got > 0n ? plain(got, 18, 4) : ""; q = null; way = { k: "UA", now: 2 };
      render(); lock(true);
      if (got === 0n) throw new Error("余额还没刷新出来。等几秒点「全部」，再点下面的按钮跨到 Anubis");
      say("s", "✅ 第 1 步换好了，到手 " + f(n(got, 18)) + " DAI。接着第 2 步：跨到 Anubis…");
      return doBridge(got, "");
    }).then(function () { var nk = net; from = "U"; to = "A"; amtStr = ""; way = null; render(); say("s", bridged("in", nk)); });
    else if (r[0] === "swap") job = doSwap(amt, false).then(function (got) {
      var ct = C(to), gotTxt = got > 0n ? "，到手 " + f(n(got, ct.d)) + " " + ct.sym : "";
      if (second === "AU") pendClear(); // 两步都走完了：上面那条「到账了，接着换成 USDT」的进度收起来
      amtStr = ""; q = null; way = null; render();
      say("s", (second === "AU" ? "🎉 换好了" : "✅ 换好了") + gotTxt + "，就在你这个钱包里（" + c.name + " 链）。" + (second === "AU" ? "两步都走完了。" : ""));
    });
    else job = doBridge(amt, "").then(function () { var d0 = dir, nk = net; if (second === "UA") { from = "U"; to = "A"; } amtStr = ""; way = null; render(); say("s", bridged(d0, nk)); });
    job.catch(function (e) {
      if (stage === 2) say("s", "第 1 步已经换好，" + (got1 > 0n ? f(n(got1, 18)) + " " : "") + "DAI 在你钱包里（" + c.name + " 链），没有丢。第 2 步还没做：" + nice(e), true);
      else { if (r.length === 2) { way = null; paintWay(); } say("s", "没成功：" + nice(e), true); }
    }).then(function () { lock(false); });
  }

  // ---------- 到账进度条 ----------
  // 过桥那一笔记在本机（按钱包地址），关掉页面再回来还能接着看；每 20 秒查一次：先问官方桥这一笔的状态，再看目标链余额有没有变多，哪个先说到了都算到
  var PKEY = "u2d:pend:";
  function pend() { try { var p = JSON.parse(localStorage.getItem(PKEY + account) || "null"); return p && p.a === account && Date.now() - p.t0 < 3 * 86400e3 ? p : null; } catch (e) { return null; } }
  function pendSave(p) { try { if (p) localStorage.setItem(PKEY + p.a, JSON.stringify(p)); } catch (e) { /* 存不上只是关掉页面后看不到进度，不影响到账 */ } }
  function pendClear() { try { localStorage.removeItem(PKEY + account); } catch (e) { /* 忽略 */ } var el = g("u2d-prog"); if (el) el.innerHTML = ""; clearInterval(watch); }
  function paintProg(p) {
    var el = g("u2d-prog"); if (!el) return; if (!p) { el.innerHTML = ""; return; }
    var isIn = p.dir === "in", pn = NETS[p.net] || NETS.polygon, to = isIn ? "Anubis" : pn.name, exp = expOf(p.dir, p.net), el2 = (Date.now() - p.t0) / 1000, amt = f(n(BigInt(p.amt), 18) - FEE);
    var done = !!p.done, late = !done && el2 > exp * 1.3 + 300, pct = done ? 100 : Math.max(4, Math.min(96, el2 / exp * 100));
    var head = done ? "🎉 到账了：" + amt + " DAI 已经在 " + to + " 链上" : "正在跨链：" + amt + " DAI → " + to + " 链";
    var sub2 = done ? "这一趟用了" + dur((p.done - p.t0) / 1000) + "。" + (isIn ? "现在可以去买 AiLGNS 或注册域名了。" : p.then === "" ? "DAI 已经在你这个钱包里了。" : "接着在下面点按钮，把 DAI 换成 USDT。")
      : late ? "已经过了" + dur(el2) + "，比平时（" + dur(exp) + "）慢。币不会丢，官方桥还在处理。"
      : "已经过了" + dur(el2) + " · 预计还要" + dur(exp - el2);
    el.innerHTML = '<div class="u2d-prog' + (done ? " done" : late ? " late" : "") + '"><div class="u2d-pt"><b>' + head + "</b><span>" + sub2 + '</span></div>' +
      '<div class="u2d-bar"><i style="width:' + pct.toFixed(1) + '%"></i></div>' +
      '<ol class="u2d-stg"><li class="ok">交易已上链</li><li class="' + (done ? "ok" : "now") + '">官方桥确认中</li><li class="' + (done ? "ok" : "") + '">到账</li></ol>' +
      (done ? "" : '<p class="note">' + (isIn ? "这个方向官方桥一般" + dur(exp) + "到账。" : "这个方向官方桥要等 2 小时 10 分钟左右，是它的安全规则（下面有详细说明），不是卡住了。") + "可以关掉这一页去做别的，回来还能看到进度。" + (late ? "一直不到，就到官方桥 app.anubisbridge.com 的 History 里看这一笔，或者提工单把钱包地址和交易哈希发给我们。" : "") + "</p>") +
      '<button type="button" class="u2d-px" id="u2d-px">' + (done ? "知道了" : "不看这条进度了") + "</button></div>";
    var x = g("u2d-px"); if (x) x.onclick = pendClear;
  }
  function arrived(p, nowBal) {
    if (p.done) return; p.done = Date.now(); pendSave(p); clearInterval(watch); paintProg(p);
    loadBal().then(function () { paintBal(); if (p.dir === "out" && p.then !== "" && !busy && !amtStr && net === (p.net || "polygon") && bal) { var v = BigInt(p.amt); if (bal.pdai < v) v = bal.pdai; if (v > 0n) { from = "D"; to = "U"; q = null; amtStr = plain(v, 18, 4); way = { k: "AU", now: 2 }; render(); } } }, function () { /* 余额下次再读 */ });
  }
  function checkProg() {
    var p = pend(); if (!p || p.done) return clearInterval(watch);
    paintProg(p);
    var a = p.a, st = BigInt(p.start || 0);
    (p.tx ? fetch("/api/u2d?order=" + p.tx + "&a=" + a).then(function (r) { return r.json(); }).catch(function () { return null; }) : Promise.resolve(null)).then(function (j) {
      if (a !== account) return;
      if (j && j.ok && j.found && (j.status === "completed" || j.receivedTs)) return arrived(p);
      return (p.dir === "in" ? W.rpcOn("anubis", "eth_getBalance", [a, "latest"]).then(BigInt) : rd((NETS[p.net] || NETS.polygon).key, (NETS[p.net] || NETS.polygon).dai, SEL.balanceOf + aw(a))).then(function (now) { if (a === account && now > st) arrived(p); });
    }).catch(function () { /* 这一轮没查到，等下一轮 */ });
  }
  function track(p) { if (p) pendSave(p); clearInterval(watch); var cur = pend(); paintProg(cur); if (cur && !cur.done) { watch = setInterval(function () { if (!g("u2d-prog")) return clearInterval(watch); checkProg(); }, 20000); checkProg(); } }

  // ---------- 我的跨链记录（站长 2026-11-20：自己跨了一笔，页面上找不到记录，问「钱到哪了、什么时候到」）----------
  // 直接读官方桥上这个钱包的订单（/api/u2d?orders=），不靠浏览器里存的那一条：换手机、换浏览器、在官方桥页面跨的，都查得到。
  // 上面那条进度条（u2d-prog）是刚跨完这一笔的即时反馈，还管「到了以后接着换成 USDT」；这里是完整的记录
  var his = null, hisAt = 0, hisFor = "", hisBusy = false, hisTimer = null, hisOpen = false, HSHOW = 3;
  var HEXP = { out: 130 * 60, polygon: 120, bsc: 240, ethereum: 15 * 60 }, HNAME = { anubis: "Anubis", polygon: "Polygon", bsc: "BSC", ethereum: "Ethereum" }; // 官方桥大概多久到（秒）：从 Anubis 出去约 2 小时 10 分钟；进 Anubis Polygon/BSC 几分钟、Ethereum 约 15 分钟
  function hm(ts) { var d = new Date(ts * 1000), p2 = function (x) { return (x < 10 ? "0" : "") + x; }; return (new Date().toDateString() === d.toDateString() ? "" : (d.getMonth() + 1) + "-" + d.getDate() + " ") + p2(d.getHours()) + ":" + p2(d.getMinutes()); }
  function paintHis(msg) {
    var el = g("u2d-his"); if (!el) return;
    var head = '<div class="u2d-hh"><b><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>我的跨链记录</b>' + (account ? '<button type="button" class="u2d-hr" id="u2d-hr">' + (hisBusy ? "查询中…" : "查询进度") + "</button>" : "") + "</div>";
    if (!account) { el.innerHTML = head + '<p class="muted">连钱包后显示最近跨链记录与进度。</p>'; return; }
    var L = hisFor === account && his ? his : null, body;
    if (msg) body = '<p class="u2d-warn">' + esc(msg) + "</p>";
    else if (!L) body = '<p class="muted">正在查…</p>';
    else if (!L.length) body = '<p class="muted">这个钱包最近没有跨链记录。</p>';
    else body = L.map(function (o, i) {
      var now = Date.now() / 1000, exp = o.from === "anubis" ? HEXP.out : (HEXP[o.from] || 120), done = o.st === "completed" || o.recvTs > 0, bad = !done && !!(o.fail || /fail|refund|cancel/i.test(o.st));
      var el2 = Math.max(0, now - o.sendTs), late = !done && !bad && el2 > exp * 1.3 + 300, pct = done ? 100 : Math.max(4, Math.min(96, el2 / exp * 100));
      var amt = o.amt ? f(n(BigInt(o.amt), o.dec)) + " " + esc(o.sym) : (esc(o.sym) || "跨链");
      var t = done ? "✅ 已到账" + (o.recvTs ? " · " + hm(o.recvTs) + " · 用了" + dur(o.recvTs - o.sendTs) : "")
        : bad ? "⚠️ 官方桥显示这笔没成功" + (o.fail ? "：" + esc(o.fail) : "") + "。请到官方桥 app.anubisbridge.com 的 History 里看，或者提工单给我们"
        : late ? "⏳ 已经过了" + dur(el2) + "，比平时（" + dur(exp) + "）慢。币不会丢，官方桥还在处理"
        : "⏳ 正在跨 · 预计 " + hm(o.sendTs + exp) + " 到（还要" + dur(exp - el2) + "）";
      return { old: i >= HSHOW && (done || bad), h: '<div class="u2d-ho' + (done ? " done" : bad ? " bad" : "") + '"><div class="u2d-ht"><b>' + amt + "</b><span>" + (HNAME[o.from] || "其它链") + " → " + (HNAME[o.to] || "其它链") + " · " + hm(o.sendTs) + ' 发出</span></div><p>' + t + "</p>" + (done || bad ? "" : '<div class="u2d-bar"><i style="width:' + pct.toFixed(1) + '%"></i></div>') + "</div>" };
    });
    // 站长 2026-11-20：只显示前几笔，多的折叠。前 3 笔 + 所有还没到的直接显示；更早的收进「更早的 N 笔」，点开才看（点开后刷新也保持开着）
    if (L && L.length && !msg) { var olds = body.filter(function (r) { return r.old; }); body = body.filter(function (r) { return !r.old; }).map(function (r) { return r.h; }).join("") + (olds.length ? '<details class="u2d-hm" id="u2d-hm"' + (hisOpen ? " open" : "") + "><summary>更早的 " + olds.length + " 笔</summary>" + olds.map(function (r) { return r.h; }).join("") + "</details>" : ""); }
    el.innerHTML = head + body;
    var b = g("u2d-hr"); if (b) b.onclick = function () { loadHis(true); };
    var hmEl = g("u2d-hm"); if (hmEl) hmEl.ontoggle = function () { hisOpen = hmEl.open; };
  }
  function loadHis(force) {
    clearTimeout(hisTimer);
    if (!account) { hisFor = ""; return paintHis(); }
    if (hisFor !== account) { his = null; hisFor = account; hisAt = 0; }
    if (hisBusy) return paintHis();
    if (!force && his && Date.now() - hisAt < 20000) { paintHis(); return hisNext(); } // 20 秒内查过：直接用刚才的，不再问一遍
    var a = account; hisBusy = true; paintHis();
    fetch("/api/u2d?orders=" + a).then(function (r) { return r.json(); }).then(function (j) {
      hisBusy = false; if (a !== account) return;
      if (!j || !j.ok) return paintHis(his ? "" : (j && j.error) || "记录暂时查不到，过一会儿再点「查询进度」"); // 以前查到过的先留着显示
      his = j.list || []; hisAt = Date.now(); paintHis(); hisNext();
    }, function () { hisBusy = false; if (a === account) paintHis(his ? "" : "网络不好，过一会儿再点「查询进度」"); });
  }
  // 有还没到的：页面开着就每分钟自己再查一次（切到后台不查），到了自动变成「已到账」
  function hisNext() { clearTimeout(hisTimer); if (his && his.some(function (o) { return o.st !== "completed" && !o.recvTs; })) hisTimer = setTimeout(function () { if (!g("u2d-his")) return; if (document.hidden) return hisNext(); loadHis(true); }, 60000); }

  // ---------- 页面 ----------
  var hooked = false;
  var SVG_POL = '<svg class="u2d-csvg" width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#8247e5"/><path d="M15.8 9.2c-.3-.2-.7-.2-1 0l-2.3 1.3-1.6.9-2.3 1.3c-.3.2-.7.2-1 0l-1.8-1c-.3-.2-.5-.5-.5-.9V8.8c0-.4.2-.7.5-.9l1.8-1c.3-.2.7-.2 1 0l1.8 1c.3.2.5.5.5.9v1.3l1.6-.9V7.9c0-.4-.2-.7-.5-.9l-3.3-1.9c-.3-.2-.7-.2-1 0L4.3 7c-.3.2-.5.5-.5.9v3.8c0 .4.2.7.5.9l3.3 1.9c.3.2.7.2 1 0l2.3-1.3 1.6-.9 2.3-1.3c.3-.2.7-.2 1 0l1.8 1c.3.2.5.5.5.9v2c0 .4-.2.7-.5.9l-1.8 1c-.3.2-.7.2-1 0l-1.8-1c-.3-.2-.5-.5-.5-.9v-1.3l-1.6.9v1.3c0 .4.2.7.5.9l3.3 1.9c.3.2.7.2 1 0l3.3-1.9c.3-.2.5-.5.5-.9v-3.8c0-.4-.2-.7-.5-.9l-3.4-1.9z" fill="#fff"/></svg>';
  var SVG_BSC = '<svg class="u2d-csvg" width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#f0b90b"/><path d="M12 6.4l3.2 3.2-1.3 1.3-1.9-1.9-1.9 1.9-1.3-1.3L12 6.4zm0 11.2l-3.2-3.2 1.3-1.3 1.9 1.9 1.9-1.9 1.3 1.3-3.2 3.2zM6.4 12l1.3-1.3 1.3 1.3-1.3 1.3L6.4 12zm11.2 0l-1.3 1.3-1.3-1.3 1.3-1.3 1.3 1.3zM12 10.5l1.5 1.5-1.5 1.5-1.5-1.5 1.5-1.5z" fill="#fff"/></svg>';
  var SVG_ETH = '<svg class="u2d-csvg" width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#627eea"/><path d="M12 4.8l-4.5 7.4L12 14.9l4.5-2.7L12 4.8z" fill="#fff"/><path d="M12 16l-4.5-2.7L12 19.4l4.5-6.1L12 16z" fill="#dbe4ff"/></svg>';
  function netSvg(k) { return k === "bsc" ? SVG_BSC : k === "ethereum" ? SVG_ETH : SVG_POL; }
  function spendable() { if (!bal) return 0n; var cf = C(from), v = bal[cf.bk] || 0n; if (from === "A") v = v > GAS_KEEP ? v - GAS_KEEP : 0n; return v; }
  function paintQbar() {
    var el = g("u2d-qbar"); if (!el) return;
    var cf = C(from), sp = spendable(), hasBal = sp > 0n;
    var items = hasBal
      ? [{ lb: "25%", v: plain(sp * 25n / 100n, cf.d, cf.d === 6 ? 2 : 4) }, { lb: "50%", v: plain(sp * 50n / 100n, cf.d, cf.d === 6 ? 2 : 4) }, { lb: "75%", v: plain(sp * 75n / 100n, cf.d, cf.d === 6 ? 2 : 4) }, { lb: "100%", v: plain(sp, cf.d, cf.d === 6 ? 2 : 4) }]
      : [{ lb: "50", v: "50" }, { lb: "100", v: "100" }, { lb: "500", v: "500" }, { lb: "1,000", v: "1000" }];
    var cur = String(amtStr || "").trim();
    el.innerHTML = items.map(function (it) { return '<button type="button" data-qv="' + it.v + '"' + (cur === it.v ? ' class="on"' : "") + (busy ? " disabled" : "") + ">" + it.lb + "</button>"; }).join("");
    [].forEach.call(el.querySelectorAll("button"), function (bt) { bt.onclick = function () { if (busy) return; var a1 = g("u2d-a1"); if (!a1) return; a1.value = bt.getAttribute("data-qv"); onAmt(); paintQbar(); }; });
  }
  function paintAll() { paintBal(); paintInfo(); paintQbar(); }
  // 两步状态变更时刷新步骤条与折叠明细
  function paintWay() { paintInfo(); }
  // 币的图标用官方标志：icons/tokens/usdt.png、dai.png，图片万一没加载出来，后面还垫着原来的色块和符号。
  // 每个币的右下角压一个对应链的小标志（Anubis / Polygon / BSC），和钱包里显示「哪条链上的币」一个画法
  function tokIn(k) { var c = C(k), badge = k === "A" ? '<em class="u2d-ch ch-an" title="Anubis 链"></em>' : '<em class="u2d-ch ch-net" title="' + c.chain + ' 链">' + netSvg(net) + "</em>"; return '<span class="u2d-cw"><i class="u2d-coin ' + c.cls + '"><img src="/icons/tokens/' + (c.sym === "USDT" ? "usdt" : "dai") + '.png?v=1" alt="" width="34" height="34">' + c.ch + "</i>" + badge + "</span><span><b>" + c.sym + "</b><small>" + c.chain + " 链</small></span>"; }
  // 框右边那个币是个按钮：点一下，能换的币贴着它正下方弹出来（主流兑换页的「选币」）
  function tokBtn(side, k) { return !coins(side).length ? '<span class="u2d-tok">' + tokIn(k) + "</span>" : '<div class="u2d-pw"><button type="button" class="u2d-tok u2d-tb" data-side="' + side + '" aria-expanded="false" aria-label="换一个币">' + tokIn(k) + '<i class="u2d-car"></i></button></div>'; }
  // 选币的小单子：站长 2026-12-28 要它「就在那个下面」——以前排在整个框的最底下、靠左，点的是右上角，单子却跑到左下角。
  // 本站通道、秒到通道（gale.js）共用：开着没开着只看页面上有没有，重画页面自然就收起；点别处、按 Esc 也收起
  function dropClose() { [].forEach.call(document.querySelectorAll(".u2d-pw .u2d-pk"), function (x) { x.previousElementSibling.setAttribute("aria-expanded", "false"); x.remove(); }); }
  A.tokDrop = function (btn, html, choose) {
    var open = btn.getAttribute("aria-expanded") === "true"; btn.blur(); dropClose(); if (open) return;
    btn.setAttribute("aria-expanded", "true"); btn.insertAdjacentHTML("afterend", html);
    var list = btn.nextElementSibling, low = list.getBoundingClientRect().bottom - window.innerHeight + 16;
    [].forEach.call(list.querySelectorAll("button"), function (x) { x.onclick = function () { choose(x.getAttribute("data-k")); }; });
    if (low > 0) window.scrollBy({ top: low, behavior: "smooth" }); // 下面不够高：往上推一点，让单子整个露出来
  };
  try {
    document.addEventListener("pointerdown", function (e) { if (!(e.target.closest && e.target.closest(".u2d-pw"))) dropClose(); }, true);
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") dropClose(); });
  } catch (e) { /* 监听加不上：再点一下按钮照样能收起 */ }
  function coins(side) { // 这个框还能换成哪几个币；一个都没有 = 按钮上不画箭头、不给点
    if (side === "to" && from === "A") return []; // 从 Anubis 往外跨，到账只有 DAI
    var cur = side === "from" ? from : to;
    var other = side === "from" ? to : from;
    var ok = ["U", "D", "A"].filter(function (k) { return k !== cur && !(side === "from" && k === "A" && !N().canOut); });
    // 站长 2026-11-20：对面那个框已经选着的币不再列出来（看着像重复；要对调点中间的 ⇅）。只有去掉以后一个都不剩时才留着它（选它 = 两边对调）
    var ks = ok.filter(function (k) { return k !== other; });
    return ks.length ? ks : ok;
  }
  function pickList(side) {
    return '<div class="u2d-pk" role="group" aria-label="' + (side === "from" ? "你要付出哪个币" : "你要到账哪个币") + '">' + coins(side).map(function (k) { return '<button type="button" class="u2d-tok" data-k="' + k + '">' + tokIn(k) + "</button>"; }).join("") + "</div>";
  }
  function choose(side, k) {
    if (busy) return; var of = from, ot = to;
    if (side === "from") { from = k; if (to === k) to = of; } else { to = k; if (from === k) from = ot; }
    if (!N().canOut && from === "A") from = to === "U" ? "D" : "U"; // 这条链不能往外提：付出的币只能是这条链上的
    way = null; q = null; qSeq++; clearTimeout(qTimer); render();
  }
  function goLabel() {
    var k = from + to, two = way && way.now === 2;
    return k === "UA" ? "开始跨链" : k === "UD" ? "换成 DAI" : k === "DU" ? (two ? "第 2 步：换成 USDT" : "换成 USDT") : (two ? "第 2 步：" : "") + "跨到 " + C(to).chain;
  }
  function card() {
    var canFlip = N().canOut || to !== "A"; // 对调以后付出的币不能是 Anubis 的 DAI（这条链不能往外提）
    var netBar = '<div class="u2d-net" id="u2d-net"><span>你的币在哪条链</span><div class="u2d-netg">' + Object.keys(NETS).map(function (k) { return '<button type="button" data-net="' + k + '"' + (k === net ? ' class="on"' : "") + ">" + netSvg(k) + "<span>" + NETS[k].name + "</span></button>"; }).join("") + "</div></div>";
    return '<section class="u2d-card u2d-main">' + netBar +
      '<div class="u2d-box"><div class="u2d-bh"><span class="u2d-tag from"><i></i>你付出</span><span class="u2d-balr">余额 <b id="u2d-b1">—</b><button type="button" class="u2d-max" id="u2d-max1">全部</button></span></div>' +
      '<div class="u2d-bm"><input id="u2d-a1" class="u2d-num" inputmode="decimal" autocomplete="off" placeholder="0">' + tokBtn("from", from) + '</div><div class="u2d-qbar" id="u2d-qbar"></div></div>' +
      (canFlip ? '<div class="u2d-mid"><button type="button" class="u2d-flip" id="u2d-flip" aria-label="付出和到账对调" title="点一下，付出和到账对调"><svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 4v12m0 0-3-3m3 3 3-3M13 16V4m0 0-3 3m3-3 3 3"/></svg></button></div>' : '<div class="u2d-mid"><i><svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 4v12m0 0-4.5-4.5M10 16l4.5-4.5"/></svg></i><span class="u2d-one">往外提请选 Polygon / ETH</span></div>') +
      '<div class="u2d-box end"><div class="u2d-bh"><span class="u2d-tag to"><i></i>你到账</span><span class="u2d-balr">余额 <b id="u2d-b2">—</b></span></div>' +
      '<div class="u2d-bm"><output id="u2d-out" class="u2d-num zero">0</output>' + tokBtn("to", to) + "</div></div>" +
      '<button type="button" class="u2d-go" id="u2d-go">' + goLabel() + '</button><p class="u2d-say" id="u2d-say"></p>' +
      '<div class="u2d-dt" id="u2d-dt" hidden><div id="u2d-way"></div><div id="u2d-q"></div></div>' +
      (has("swap") && N().cap ? '<p class="note">' + N().name + " 池子较浅，单笔限 " + N().cap / 10000 + " 万，大额请选 Polygon 或 Ethereum。</p>" : "") + "</section>";
  }
  function render() {
    sync();
    A.app.innerHTML =
      // 版式参照旗舰 Web3 跨链桥：顶部深邃紫蓝渐变 Hero + 内嵌双通道玻璃槽，下方重叠悬浮纯白玻璃兑换主卡；确认按钮紧跟到账框，明细与说明收在下方
      '<div class="u2d">' +
      '<header class="u2d-hd u2d-hero"><div class="u2d-htop"><div class="u2d-hleft"><span class="u2d-hico"><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 16c2.8-5.2 15.2-5.2 18 0"/><path d="M2 16h20"/><path d="M7 16v3.5M12 12.2V19.5M17 16v3.5"/><circle cx="6.5" cy="7" r="2.2"/><circle cx="17.5" cy="7" r="2.2"/><path d="M9 7h6"/></svg></span><div><h2>USDT 跨链桥</h2><p class="u2d-hsub" id="u2d-hsub">Polygon · BSC · Ethereum ⇄ Anubis</p></div></div><span class="u2d-live" id="u2d-hbadge"><i></i><em>官方桥直连</em></span></div>' +
      // 2026-11-20 站长：秒到跨链「合并到跨链桥里面，并标注第三方跨链桥收费，我们的是0手续费」→ 标题下两个通道二选一。两个通道的内容都留在页面里，只是藏起一个（原来那一套的定时刷新照常跑，不会找不到元素）
      '<div class="u2d-mode" id="u2d-mode">' +
      '<button type="button" data-mode="std"><b>本站通道</b><em class="free">0手续费</em><small>进2～15分 · 出约2小时10分</small></button>' +
      '<button type="button" data-mode="fast"><b>⚡ 秒到通道</b><em class="paid">第三方收费</em><small>约 20 秒 · GaleBridge</small></button>' +
      '</div></header>' +
      '<div id="u2d-fast" hidden></div><div id="u2d-std">' +
      '<div id="u2d-bal"></div><div id="u2d-prog"></div>' + card() + '<section class="u2d-card u2d-his" id="u2d-his"></section>' +
      '<section class="u2d-card u2d-faq"><details><summary><span class="u2d-fqh"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l7 3v6c0 4.5-3 7.8-7 9-4-1.2-7-4.5-7-9V6l7-3z"/><path d="M9 12l2 2 4-4"/></svg>合约与安全说明</span></summary>' +
      '<p class="note">① 换币走 <b>KyberSwap / ParaSwap 聚合器</b>自动比价；过桥直连 <b>Anubis 官方跨链桥</b>，无本站合约、不经手资金。</p>' +
      '<p class="note">② 本站 0 手续费，官方桥也不收费，仅付链上 Gas；按笔精准授权并提前模拟防失败。</p>' +
      '<p class="note">③ 首次使用建议先小额（如 20 USDT）测试到账后再放大。</p></details></section></div></div>';
    Array.prototype.forEach.call(g("u2d-mode").querySelectorAll("button"), function (b) { b.onclick = function () { if (busy) return; if (b.getAttribute("data-mode") === "fast") return goFast(); mode = "std"; paintMode(); }; });
    paintMode();
    var a1 = g("u2d-a1"); a1.value = amtStr; a1.oninput = function () { onAmt(); paintQbar(); };
    g("u2d-max1").onclick = function () {
      if (!bal) return say("s", "先连接钱包", true);
      var cf = C(from), v = bal[cf.bk]; if (from === "A") v = v > GAS_KEEP ? v - GAS_KEEP : 0n; // 往外提：在 Anubis 上留一点 DAI 当 Gas
      a1.value = plain(v, cf.d, cf.d === 6 ? 2 : 4); onAmt(); paintQbar();
    };
    g("u2d-go").onclick = function () {
      if (busy) return; var st = btnState();
      if (st.act === "conn") return void connect(N().key).then(function () { track(); return loadBal(); }).then(paintAll, function (e) { say("s", nice(e), true); });
      if (st.act === "focus") { say("s", ""); return a1.focus(); }
      go();
    };
    if (g("u2d-flip")) g("u2d-flip").onclick = function () { if (busy) return; if (from === "A") { from = inCoin; to = "A"; } else { var t = from; from = to; to = t; } way = null; q = null; qSeq++; clearTimeout(qTimer); render(); };
    [].forEach.call(document.querySelectorAll("#u2d-std .u2d-tb"), function (b) { b.onclick = function () { if (busy) return; var s = b.getAttribute("data-side"); A.tokDrop(b, pickList(s), function (k) { choose(s, k); }); }; }); // 只管本站通道这张卡里的按钮：秒到通道那张卡（gale.js）用同一套样式，按钮它自己管
    [].forEach.call(document.querySelectorAll("#u2d-net button"), function (bt) { bt.onclick = function () { setNet(bt.getAttribute("data-net")); }; });
    paintAll(); track(); loadHis();
    if (amtStr && has("swap") && !q) onAmt();
  }
  // 换一条链：余额、报价都是那条链上的，清掉重读；这条链不能往外提的话，付出的币拨回这条链上的（sync() 里管）
  // 去秒到通道：这边已经选好「从 Anubis 提出去」的，把到账的链、到账的币、数量一起带过去（秒到通道只能从 Anubis 往外走，反方向的不带）。sym = 点的是「想直接收 USDT」，那边就选好 USDT
  function goFast(sym) {
    try { if (mode !== "fast" && from === "A" && A.gale && A.gale.preset) A.gale.preset({ net: net, sym: sym || C(to).sym, amt: amtStr }); } catch (e) { /* 带不过去就按默认的来 */ }
    mode = "fast"; paintMode();
  }
  // 两个通道切换：只换显示，不重画页面。秒到通道的内容由 gale.js 画（嵌第三方 GaleBridge 的组件）
  function paintMode() {
    var m = g("u2d-mode"), st = g("u2d-std"), fa = g("u2d-fast");
    if (!m || !st || !fa) return;
    if (mode === "fast" && !(A.gale && A.gale.mount)) mode = "std";
    Array.prototype.forEach.call(m.querySelectorAll("button"), function (b) { b.className = b.getAttribute("data-mode") === mode ? "on" : ""; });
    var hb = g("u2d-hbadge"); if (hb) { hb.className = "u2d-live" + (mode === "fast" ? " fast" : ""); var em = hb.querySelector("em"); if (em) em.textContent = mode === "fast" ? "极速通道" : "官方桥直连"; }
    var hs = g("u2d-hsub"); if (hs) hs.textContent = mode === "fast" ? "Anubis → Polygon · BSC · Ethereum · TRON" : "Polygon · BSC · Ethereum ⇄ Anubis";
    st.hidden = mode === "fast"; fa.hidden = mode !== "fast";
    try {
      if (mode === "fast") { if (!g("gbx-a")) A.gale.mount(fa, rid); }
      else if (A.gale) { A.gale.unmount(); fa.innerHTML = ""; }
    } catch (e) { mode = "std"; st.hidden = false; fa.hidden = true; }
  }
  function setNet(k) {
    if (busy || !NETS[k] || k === net) return;
    net = k; way = null;
    q = null; qSeq++; clearTimeout(qTimer); bal = null; render();
    if (account) loadBal().then(paintAll, function () { /* 余额读不到：框里先显示「—」 */ });
  }
  A.pages.usdt = function (id) {
    try { if (sessionStorage.getItem("u2d:mode") === "fast") { mode = "fast"; sessionStorage.removeItem("u2d:mode"); } } catch (e) { /* 忽略 */ }
    if (mode === "fast" && g("gbx-a") && g("u2d-std")) { rid = id; return; } // 秒到通道开着时页面被要求重画（切回前台之类）：不动，免得把客户正在跨的那一笔的小窗毁掉
    rid = id; q = null; sync();
    if (!hooked) { hooked = true; A.wallets.onAccounts(function (a) { account = a && a[0] ? String(a[0]).toLowerCase() : null; bal = null; if (location.hash.indexOf("#/usdt") === 0 && g("u2d-bal")) { paintBal(); track(); loadBal().then(paintAll, function () { /* 读不到就等客户再点 */ }); } }); }
    render();
    // 钱包以前连过本站：不弹窗直接显示余额
    (account ? Promise.resolve() : A.wallets.silent().then(function (a) { if (a) account = String(a).toLowerCase(); }, function () { /* 没连过就等客户点 */ }))
      .then(function () { paintBal(); track(); return loadBal(); }).then(function () { if (A.isCurrent(id)) paintAll(); }, function () { if (A.isCurrent(id)) paintBal(); });
  };
})();
