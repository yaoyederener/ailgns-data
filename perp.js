// ⚡ 极简永续合约（#/perp · 底层非托管直连 Hyperliquid + Relay 一键 BSC/Polygon USDT 直充）
// - 零托管、零 KYC：客户资产全在自己 Hyperliquid 链上账户，本站不触碰任何资金
// - 操作最方便：一键用 BSC/Polygon USDT 直充保证金（无需 Arbitrum ETH），签一次 0 Gas 名开启免密下单，开仓/平仓/止盈止损全免弹窗毫秒成交
// - Builder 分润：自动随收款钱包净值激活（≥ 100 USDC 自动附加 0.1% Builder Fee，双边 0.2%）
(function () {
  "use strict";

  var A = window.AIL, W = A.wallet, WS = A.wallets;
  var RELAY_PAUSED = true; // 2027-01-01：Relay 发生安全被盗事件，已全局暂停 Relay 跨链充提，仅保留 Arbitrum 官方桥
  var HL_EX = "https://api.hyperliquid.xyz/exchange";
  var ARB_USDC = "0xaf88d065e77c8cc2239327c5edb3a432268e5831";
  var HL_BRIDGE2 = "0x2df1c51e09aecf9cacb7bc98cb1742757f163df7";
  var ANUBIS_DAI = "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14";
  var ANUBIS_AILGNS = "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb";
  var ANUBIS_LGNS = "0x4d1d808a081fdac440703b3765fc61f8028c06b8";
  var OTC_AILGNS = "0x4e730be6d46be71223ded5a32dc45799f6d4bc15";
  var OTC_LGNS = "0xb6a7a3be9a17ad241665ab9bddbd9a573d488818";
  var OTC_ROUTER = "0x6ec474047a6c12d0cab53855a990c1c8b3996c20";
  var SWEPT_TOPIC = "0x2dd220c0a634108812dcd2bfb91b386e16d5da52969e771d2a9bb90eb2995257";
  var GALE_ANUBIS = "0xd1a5c8492ed1773ca0f1a97abad71afb122a750a";
  var GALE_DEST = "0xc615f91a31791f1bf4ac7f7fdc60525bf1804186";
  var GALE_PAY_TOPIC = "0xae33cb06d7303f889d953bb09540983050163c1c4c98b330db432a911cfb63fd";
  var POLY_USDC = "0x3c499c542cef5e3811e1192ce70d8cc03d5c3359";
  var BSC_USDT = "0x55d398326f99059ff775485246999027b3197955";
  var SEL_BAL = "0x70a08231";
  var SEL_XFER = "0xa9059cbb";
  var SEL_ALLOW = "0xdd62ed3e";
  var SEL_APPROVE = "0x095ea7b3";
  var SEL_GALE_DEP = "0x5f377433";
  var SEL_SWEEP = "0x934a9456";
  var ANUBIS_GAS_KEEP = 50000000000000000n; // Anubis 链留 0.05 DAI 当 Gas
  var OTC_MIN_DAI = 1000000000000000000n;
  var ANUBIS_MIN_DAI = 15; // 扣 GaleBridge + Relay 中继与开户费后确保顺利入账
  var OTC_TRAPS = { ailgns: { 4609: 1 }, lgns: {} };
  var ANUBIS_OPTS = [
    { k: "dai",    sym: "DAI",    label: "Anubis · DAI",    badge: "1步",    addr: ANUBIS_DAI,    dec: 18, native: true,  quicks: ["20", "50", "100"] },
    { k: "ailgns", sym: "AiLGNS", label: "Anubis · AiLGNS", badge: "OTC直充", addr: ANUBIS_AILGNS, dec: 18, otc: OTC_AILGNS, quicks: ["0.05", "0.1", "0.5"] },
    { k: "lgns",   sym: "LGNS",   label: "Anubis · LGNS",   badge: "0卖税",   addr: ANUBIS_LGNS,   dec: 9,  otc: OTC_LGNS,   quicks: ["300", "500", "1000"] }
  ];

  var DEP_OPTS = [
    { k: "bsc_usdt",   chain: "bsc",      chainId: 56,    token: "USDT", label: "BSC · USDT",      badge: "推荐", addr: "0x55d398326f99059ff775485246999027b3197955", dec: 18, gas: "BNB", min: 5,  quicks: ["20", "50", "100"] },
    { k: "poly_usdt",  chain: "polygon",  chainId: 137,   token: "USDT", label: "Polygon · USDT",  badge: "",     addr: "0xc2132d05d31c914a87c6611c10748aeb04b58e8f", dec: 6,  gas: "POL", min: 5,  quicks: ["20", "50", "100"] },
    { k: "poly_lgns",  chain: "polygon",  chainId: 137,   token: "LGNS", label: "Polygon · LGNS",  badge: "直充", addr: "0xeb51d9a39ad5eef215dc0bf39a8821ff804a0f01", dec: 9,  gas: "POL", min: 25, quicks: ["50", "100", "300"] },
    { k: "arb_usdc",   chain: "arbitrum", chainId: 42161, token: "USDC", label: "Arbitrum · USDC", badge: "",     addr: "0xaf88d065e77c8cc2239327c5edb3a432268e5831", dec: 6,  gas: "ETH", min: 5,  quicks: ["20", "50", "100"] },
    { k: "base_usdc",  chain: "base",     chainId: 8453,  token: "USDC", label: "Base · USDC",     badge: "",     addr: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913", dec: 6,  gas: "ETH", min: 5,  quicks: ["20", "50", "100"] }
  ];
  var COIN_CN = {
    BTC: "比特币", ETH: "以太坊", SOL: "索拉纳", HYPE: "Hyperliquid", BNB: "币安币",
    XRP: "瑞波币", DOGE: "狗狗币", SUI: "Sui", PAXG: "现货黄金", AVAX: "雪崩",
    LINK: "预言机", AAVE: "Aave", ADA: "艾达币", ARB: "Arbitrum", OP: "Optimism",
    UNI: "Uniswap", LTC: "莱特币", TRX: "波场", kPEPE: "佩佩蛙", WIF: "帽子狗", TRUMP: "特朗普"
  };
  var QUICK_COINS = ["BTC", "ETH", "SOL", "HYPE", "BNB", "XRP", "DOGE", "PAXG"];
  var IVS = [["1m", "1分"], ["5m", "5分"], ["15m", "15分"], ["1h", "1时"], ["4h", "4时"], ["1d", "1日"]];
  var LOCAL_ICONS = {};
  "btc,eth,sol,hype,bnb,xrp,doge,sui,paxg,avax,link,aave,ada,arb,op,uni,ltc,trx,pepe,shib,bonk,floki,wif,trump,ena,near,apt,ton,ondo,zec,strk,xmr,bch,hbar,tao,crv,jup,inj,fet,wld,xlm,dot,atom,fil,ldo,pendle,tia,sei,kas,algo,zro,zk,ape,fartcoin,pump,wlfi,pengu,etc,morpho,mkr,stx,render,pyth,ens,dydx,meme,jto,lit,xpl,mon,vvv,met,pol,gmx,aero,virtual,brett,degen,toshi,cake,dai,ailgns,lgns,usdt,usdc,wbtc,weth".split(",").forEach(function (k) { LOCAL_ICONS[k] = 1; });
  var ICO_BG = ["#7c3aed", "#2563eb", "#059669", "#d97706", "#db2777", "#0891b2", "#4f46e5", "#ea580c"];
  function coinBase(sym) {
    var s = String(sym || "").trim();
    if (/^k[A-Z0-9]{2,}$/.test(s)) s = s.slice(1);
    if (s.toUpperCase() === "MATIC") return "POL";
    return s;
  }
  function coinColor(sym) {
    var s = coinBase(sym), h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return ICO_BG[h % ICO_BG.length];
  }
  function coinIconUrl(sym) {
    var b = coinBase(sym), lo = b.toLowerCase();
    if (LOCAL_ICONS[lo]) return "/icons/tokens/" + lo + ".png?v=3";
    return "https://app.hyperliquid.xyz/coins/" + encodeURIComponent(b) + ".svg";
  }
  function coinIconHtml(sym, sz) {
    var b = coinBase(sym);
    return '<span class="pp-ico' + (sz ? " " + sz : "") + '" aria-hidden="true">' +
      '<i class="pp-ico-fb" style="background:' + coinColor(sym) + '">' + A.esc(b.slice(0, 3)) + '</i>' +
      '<img class="pp-ico-img" src="' + A.esc(coinIconUrl(sym)) + '" alt="" loading="lazy">' +
    '</span>';
  }
  function bindCoinImgs(root) {
    if (!root) return;
    root.querySelectorAll("img.pp-ico-img").forEach(function (img) {
      if (img._b) return;
      img._b = 1;
      img.addEventListener("error", function () { img.style.display = "none"; });
    });
  }

  // ---------- 全局页面状态 ----------
  var S = {
    rid: 0,
    coin: "BTC",
    iv: "15m",
    side: "long",       // long | short
    otype: "market",    // market | limit
    lev: 10,
    isCross: true,
    marginStr: "",
    limitStr: "",
    tpslOn: false,
    tpStr: "",
    slStr: "",
    tab: "pos",         // pos | ord | fill
    bookOpen: false,
    markets: [],
    byName: {},
    builder: { addr: "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6", feeTenthsBps: 100, feeRate: "0.1%", equity: 0, active: false },
    candles: [],
    book: { bids: [], asks: [] },
    acct: "",
    user: null,
    levSet: {},
    busy: false,
    timers: []
  };

  // ---------- 格式化工具 ----------
  function pxDec(px) {
    px = Number(px) || 0;
    if (px >= 10000) return 1;
    if (px >= 100) return 2;
    if (px >= 1) return 3;
    if (px >= 0.01) return 5;
    return 6;
  }
  function fPx(v) {
    var n = Number(v);
    if (!(n > 0)) return "—";
    var d = pxDec(n);
    return n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  }
  function fUsd(v, d) {
    var n = Number(v) || 0;
    return n.toLocaleString("en-US", { minimumFractionDigits: d === undefined ? 2 : d, maximumFractionDigits: d === undefined ? 2 : d });
  }
  function fVol(v) {
    v = Number(v) || 0;
    if (v >= 1e9) return "$" + (v / 1e9).toFixed(2) + "B";
    if (v >= 1e6) return "$" + (v / 1e6).toFixed(1) + "M";
    if (v >= 1e3) return "$" + (v / 1e3).toFixed(1) + "K";
    return "$" + v.toFixed(0);
  }
  function fNum(v, d) {
    var n = Number(v);
    if (!isFinite(n)) return "0";
    return n.toFixed(d).replace(/\.?0+$/, "");
  }
  function fTime(ms) {
    if (!ms) return "—";
    var d = new Date(ms + 8 * 3600e3), p = function (x) { return String(x).padStart(2, "0"); };
    return p(d.getUTCMonth() + 1) + "-" + p(d.getUTCDate()) + " " + p(d.getUTCHours()) + ":" + p(d.getUTCMinutes());
  }
  function pad64(v) { return BigInt(v).toString(16).padStart(64, "0"); }
  function padAddr(a) { return String(a || "").toLowerCase().replace(/^0x/, "").padStart(64, "0"); }
  function toUnits(str, dec) {
    str = String(str || "").trim().replace(/[．。]/g, ".");
    if (!/^\d+(\.\d+)?$/.test(str)) return null;
    var p = str.split("."), frac = (p[1] || "").slice(0, dec).padEnd(dec, "0");
    var v = BigInt(p[0]) * 10n ** BigInt(dec) + BigInt(frac);
    return v > 0n ? v : null;
  }
  function fromUnits(wei, dec, showD) {
    var f = Math.pow(10, showD || 2);
    var n = Number(BigInt(wei)) / Math.pow(10, dec);
    return Math.floor(n * f) / f;
  }
  function curMkt() { return S.byName[S.coin] || S.markets[0] || { i: 0, n: "BTC", sz: 5, lev: 40, px: 0, mid: 0, chg: 0, vol: 0, oi: 0, fund: 0 }; }

  // ---------- 本地 Agent 密钥管理（仅存客户本机 localStorage，永不上传）----------
  function agentKey(acct) { return "ail:hl:ag:v1:" + String(acct || "").toLowerCase(); }
  function loadAgent(acct) {
    try {
      var j = JSON.parse(localStorage.getItem(agentKey(acct)) || "null");
      if (j && j.priv && j.addr && /^0x[0-9a-f]{64}$/i.test(j.priv) && /^0x[0-9a-f]{40}$/i.test(j.addr)) return j;
    } catch (e) {}
    return null;
  }
  function saveAgent(acct, ag) {
    try { localStorage.setItem(agentKey(acct), JSON.stringify({ priv: ag.priv, addr: ag.addr.toLowerCase(), at: Date.now() })); } catch (e) {}
  }
  function isAgentLive() {
    if (!S.acct || !S.user) return false;
    var ag = loadAgent(S.acct);
    if (!ag) return false;
    var list = S.user.agents || [], now = Date.now();
    for (var i = 0; i < list.length; i++) {
      var x = list[i];
      if (x && String(x.address || "").toLowerCase() === ag.addr.toLowerCase() && (!x.validUntil || Number(x.validUntil) > now + 60000)) {
        return true;
      }
    }
    return false;
  }
  function needBuilderApprove() {
    if (!S.builder || !S.builder.active || !S.user) return false;
    return (Number(S.user.maxBuilderFee) || 0) < (Number(S.builder.feeTenthsBps) || 100);
  }
  function canUseBuilder() {
    return !!(S.builder && S.builder.active && S.user && (Number(S.user.maxBuilderFee) || 0) >= (Number(S.builder.feeTenthsBps) || 100));
  }

  // ---------- 接口通信 ----------
  function readJson(r, fallback) {
    return r.text().then(function (txt) {
      try { return JSON.parse(txt); } catch (e) {
        throw new Error((fallback || "接口暂时繁忙") + "（HTTP " + r.status + "），请稍后重试");
      }
    });
  }
  function apiGet(qs) {
    return fetch("/api/perp?" + qs, { cache: "no-store" }).then(function (r) { return readJson(r, "行情读取失败"); }).then(function (j) {
      if (!j || !j.ok) throw new Error((j && j.error) || "行情读取失败，请稍后重试");
      return j;
    });
  }
  function apiPost(qs, body) {
    return fetch("/api/perp?" + qs, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    }).then(function (r) { return readJson(r, "服务暂时繁忙"); }).then(function (j) {
      if (!j || !j.ok) throw new Error((j && j.error) || "请求失败，请稍后重试");
      return j;
    });
  }
  function hlExchange(payload) {
    return fetch(HL_EX, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    }).then(function (r) { return readJson(r, "交易所接口暂时繁忙"); }).then(function (j) {
      if (!j || j.status !== "ok") {
        var msg = (j && typeof j.response === "string" && j.response) || "交易未通过，请稍后重试";
        throw new Error(niceHlErr(msg));
      }
      var res = j.response && j.response.data && j.response.data.statuses;
      if (Array.isArray(res)) {
        for (var i = 0; i < res.length; i++) {
          if (res[i] && res[i].error) throw new Error(niceHlErr(res[i].error));
        }
      }
      return j;
    });
  }
  function niceHlErr(msg) {
    var s = String(msg || "");
    if (/Must deposit before/i.test(s)) return "请先充值保证金（至少 5 USDC）后再开启交易";
    if (/Insufficient margin/i.test(s)) return "可用保证金不足，请降低投入金额或先充值";
    if (/Order must have minimum value/i.test(s)) return "开仓总价值不能低于 10 USDC，请调高保证金或杠杆";
    if (/could not immediately match/i.test(s)) return "当前盘口波动较快未立即撮合，请再点一次";
    if (/User or API Wallet .* does not exist/i.test(s)) return "免密交易授权已失效，请重新点击「开启免密交易」签名一次";
    if (/Price must be divisible by tick size/i.test(s)) return "价格精度不符合盘口最小步长，请微调价格后再试";
    if (/Reduce only order would increase/i.test(s)) return "该仓位已平掉，请刷新页面查看最新持仓";
    if (/User rejected|denied|cancel/i.test(s)) return "你已取消钱包签名";
    return s;
  }

  // ---------- 钱包连接与 EIP-712 签名 ----------
  function getProvider() {
    var p = WS.current && WS.current();
    return p ? Promise.resolve(p) : WS.choose();
  }
  function connectWallet() {
    return getProvider().then(function (eth) {
      return WS.ask(eth, { method: "eth_requestAccounts" }).then(function (accs) {
        if (!accs || !accs[0]) throw new Error("未获取到钱包地址，请在钱包内授权连接");
        S.acct = String(accs[0]).toLowerCase();
        return { eth: eth, acct: S.acct };
      });
    });
  }
  function readyWallet() {
    if (S.acct) {
      return getProvider().then(function (eth) { return { eth: eth, acct: S.acct }; });
    }
    return connectWallet();
  }
  function signTyped(eth, acct, buildFn) {
    return WS.ask(eth, { method: "eth_chainId" }).catch(function () { return "0xa4b1"; }).then(function (cidHex) {
      var cid = parseInt(cidHex, 16) || 42161;
      var td = buildFn(cid);
      var req = function (chainIdNum, dataObj) {
        return WS.ask(eth, { method: "eth_signTypedData_v4", params: [acct, JSON.stringify(dataObj)] }).then(function (sigHex) {
          return { chainIdHex: "0x" + Number(chainIdNum).toString(16), sig: window.AIL_HL.splitSig(sigHex) };
        });
      };
      return req(cid, td).catch(function (e) {
        var m = String((e && e.message) || e || "");
        if (/reject|denied|cancel|4001/i.test(m)) throw e;
        // 个别钱包在自定义链上不支持 EIP-712：自动切到 Arbitrum 再签一次
        return W.switchTo(eth, "arbitrum").then(function () { return req(42161, buildFn(42161)); });
      });
    });
  }

  // ---------- 一键开启免密下单（ApproveAgent + 可选 ApproveBuilderFee）----------
  function enableTrading(say) {
    if (!window.AIL_HL) return Promise.reject(new Error("签名模块未就绪，请刷新重试"));
    return connectWallet().then(function (r) {
      var eth = r.eth, acct = r.acct;
      var p = Promise.resolve();
      if (!isAgentLive()) {
        p = p.then(function () {
          say("请在钱包里签名授权免密交易（0 Gas，不动资金，不能提现）…");
          var ag = loadAgent(acct) || window.AIL_HL.generateAgent();
          saveAgent(acct, ag);
          var nonce = Date.now();
          return signTyped(eth, acct, function (cid) {
            return window.AIL_HL.buildApproveAgentTypedData(cid, ag.addr, "AiLGNS", nonce);
          }).then(function (res) {
            return hlExchange({
              action: {
                type: "approveAgent",
                signatureChainId: res.chainIdHex,
                hyperliquidChain: "Mainnet",
                agentAddress: ag.addr.toLowerCase(),
                agentName: "AiLGNS",
                nonce: nonce
              },
              nonce: nonce,
              signature: res.sig
            });
          });
        });
      }
      if (needBuilderApprove()) {
        p = p.then(function () {
          say("请在钱包里确认平台 " + (S.builder.feeRate || "0.1%") + " 服务费率（0 Gas，仅成交时按协议结算）…");
          var nonce2 = Date.now() + 5;
          return signTyped(eth, acct, function (cid) {
            return window.AIL_HL.buildApproveBuilderTypedData(cid, S.builder.addr, S.builder.feeRate, nonce2);
          }).then(function (res2) {
            return hlExchange({
              action: {
                type: "approveBuilderFee",
                signatureChainId: res2.chainIdHex,
                hyperliquidChain: "Mainnet",
                maxFeeRate: S.builder.feeRate,
                builder: S.builder.addr.toLowerCase(),
                nonce: nonce2
              },
              nonce: nonce2,
              signature: res2.sig
            });
          });
        });
      }
      return p.then(function () {
        say("✅ 免密下单已开启！以后开仓、平仓全部 0 弹窗、0 Gas 秒成交");
        return refreshUser(true);
      });
    });
  }

  // ---------- 执行开单 / 平仓 / 撤单 / 止盈止损 ----------
  function sendL1(action) {
    var ag = loadAgent(S.acct);
    if (!ag) return Promise.reject(new Error("免密交易授权未找到，请重新点「开启免密交易」"));
    var nonce = Date.now();
    var sig = window.AIL_HL.signL1Action(ag.priv, action, nonce);
    return hlExchange({ action: action, nonce: nonce, signature: sig });
  }
  function ensureLeverage(mkt) {
    var key = mkt.n + ":" + S.lev + ":" + (S.isCross ? 1 : 0);
    if (S.levSet[key]) return Promise.resolve();
    return sendL1({ type: "updateLeverage", asset: mkt.i, isCross: !!S.isCross, leverage: Number(S.lev) }).then(function () {
      S.levSet[key] = 1;
    });
  }
  function placeOrder(say) {
    var mkt = curMkt(), H = window.AIL_HL;
    var margin = parseFloat(S.marginStr || "0");
    if (!(margin > 0)) return Promise.reject(new Error("请输入投入保证金金额（USDC）"));
    var refPx = S.otype === "limit" ? parseFloat(S.limitStr || "0") : mkt.px;
    if (!(refPx > 0)) return Promise.reject(new Error("请输入有效的限价单价格"));
    var notional = margin * S.lev;
    if (notional < 10.2) return Promise.reject(new Error("开仓总价值需 ≥ 10.5 USDC（当前约 " + fUsd(notional, 2) + " USDC），请调高保证金或杠杆"));
    var isBuy = S.side === "long";
    var szStr = H.fmtSz(notional / refPx, mkt.sz);
    if (!(parseFloat(szStr) > 0)) return Promise.reject(new Error("下单数量过小，请增大保证金"));
    var pxStr = S.otype === "market" ? H.fmtPx(mkt.px * (isBuy ? 1.03 : 0.97), mkt.sz) : H.fmtPx(refPx, mkt.sz);

    var orders = [{
      a: mkt.i,
      b: isBuy,
      p: pxStr,
      s: szStr,
      r: false,
      t: { limit: { tif: S.otype === "market" ? "Ioc" : "Gtc" } }
    }];
    var grouping = "na";
    if (S.tpslOn) {
      var tp = parseFloat(S.tpStr || "0"), sl = parseFloat(S.slStr || "0");
      if (tp > 0) {
        if ((isBuy && tp <= refPx) || (!isBuy && tp >= refPx)) return Promise.reject(new Error(isBuy ? "买涨止盈价要高于开仓价" : "买跌止盈价要低于开仓价"));
        orders.push({
          a: mkt.i, b: !isBuy,
          p: H.fmtPx(tp * (isBuy ? 0.96 : 1.04), mkt.sz),
          s: szStr, r: true,
          t: { trigger: { isMarket: true, triggerPx: H.fmtPx(tp, mkt.sz), tpsl: "tp" } }
        });
        grouping = "normalTpsl";
      }
      if (sl > 0) {
        if ((isBuy && sl >= refPx) || (!isBuy && sl <= refPx)) return Promise.reject(new Error(isBuy ? "买涨止损价要低于开仓价" : "买跌止损价要高于开仓价"));
        orders.push({
          a: mkt.i, b: !isBuy,
          p: H.fmtPx(sl * (isBuy ? 0.96 : 1.04), mkt.sz),
          s: szStr, r: true,
          t: { trigger: { isMarket: true, triggerPx: H.fmtPx(sl, mkt.sz), tpsl: "sl" } }
        });
        grouping = "normalTpsl";
      }
    }
    var action = { type: "order", orders: orders, grouping: grouping };
    if (canUseBuilder()) action.builder = { b: S.builder.addr.toLowerCase(), f: S.builder.feeTenthsBps };

    say("正在同步 " + S.lev + "x 杠杆并发送订单…");
    return ensureLeverage(mkt).then(function () {
      return sendL1(action);
    }).then(function (j) {
      var st0 = j.response && j.response.data && j.response.data.statuses && j.response.data.statuses[0];
      if (st0 && st0.filled) {
        say("✅ 已秒成交 " + st0.filled.totalSz + " " + mkt.n + " @ $" + fPx(st0.filled.avgPx));
      } else {
        say("✅ 委托已挂出（" + szStr + " " + mkt.n + " @ $" + pxStr + "）");
      }
      S.marginStr = "";
      var mi = document.getElementById("pp-margin"); if (mi) mi.value = "";
      return refreshUser(true);
    });
  }
  function closePosition(pos, say) {
    var mkt = S.byName[pos.coin], H = window.AIL_HL;
    if (!mkt) return Promise.reject(new Error("暂未加载该币种盘口"));
    var isLong = pos.szi > 0;
    var isBuy = !isLong;
    var szStr = H.fmtSz(Math.abs(pos.szi), mkt.sz);
    var pxStr = H.fmtPx(mkt.px * (isBuy ? 1.04 : 0.96), mkt.sz);
    var action = {
      type: "order",
      orders: [{ a: mkt.i, b: isBuy, p: pxStr, s: szStr, r: true, t: { limit: { tif: "Ioc" } } }],
      grouping: "na"
    };
    if (canUseBuilder()) action.builder = { b: S.builder.addr.toLowerCase(), f: S.builder.feeTenthsBps };
    say("正在市价平仓 " + pos.coin + "…");
    return sendL1(action).then(function () {
      say("✅ " + pos.coin + " 已市价平仓，USDC 收益已实时入账");
      return refreshUser(true);
    });
  }
  function cancelOrder(ord, say) {
    var mkt = S.byName[ord.coin];
    if (!mkt) return Promise.reject(new Error("未找到该币种"));
    say("正在撤销委托 #" + ord.oid + "…");
    return sendL1({ type: "cancel", cancels: [{ a: mkt.i, o: Number(ord.oid) }] }).then(function () {
      say("✅ 委托已撤销");
      return refreshUser(true);
    });
  }

  // ---------- Canvas 实时 K 线绘制 ----------
  var kState = { hover: -1, cv: null };
  function drawChart() {
    var wrap = document.getElementById("pp-kwrap"), cv = document.getElementById("pp-kcv");
    if (!wrap || !cv) return;
    kState.cv = cv;
    var r = wrap.getBoundingClientRect();
    if (!(r.width > 40)) return;
    var dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(r.width * dpr);
    cv.height = Math.round(r.height * dpr);
    cv.style.width = r.width + "px";
    cv.style.height = r.height + "px";
    var ctx = cv.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    var dark = !!(window.AIL_NIGHT_ON && window.AIL_NIGHT_ON());
    var UP = "#0ecb81", DN = "#f6465d";
    var GRID = dark ? "rgba(255,255,255,.07)" : "#efe9fb";
    var AX = dark ? "#9ca3af" : "#7b6ea8";
    var MA7 = "#f59e0b", MA25 = "#8b5cf6";

    var W0 = r.width, H0 = r.height, AXW = 68, AXH = 20, TOP = 11, plotW = W0 - AXW;
    var pH = Math.floor((H0 - AXH) * 0.76), vTop = pH + 6, vH = H0 - AXH - vTop;
    ctx.clearRect(0, 0, W0, H0);
    var data = S.candles;
    if (!data || !data.length) {
      ctx.fillStyle = AX; ctx.font = "13px system-ui"; ctx.textAlign = "center";
      ctx.fillText("K 线加载中…", W0 / 2, H0 / 2);
      return;
    }
    var maxN = Math.max(24, Math.min(90, Math.floor(plotW / 7)));
    var vis = data.slice(-maxN), cw = plotW / vis.length;
    var hi = -Infinity, lo = Infinity, vmax = 0, i;
    for (i = 0; i < vis.length; i++) {
      if (vis[i][2] > hi) hi = vis[i][2];
      if (vis[i][3] < lo) lo = vis[i][3];
      if (vis[i][5] > vmax) vmax = vis[i][5];
    }
    var pad = Math.max((hi - lo) * 0.09, hi * 0.0005);
    hi += pad; lo -= pad;
    var yOf = function (p) { return TOP + (pH - TOP) * (1 - (p - lo) / (hi - lo)); };
    var xOf = function (k) { return k * cw + cw / 2; };

    ctx.font = "11px system-ui"; ctx.textAlign = "left"; ctx.textBaseline = "middle";
    for (var g = 0; g <= 4; g++) {
      var yy = Math.round(TOP + (pH - TOP) * g / 4) + 0.5, pv = hi - (hi - lo) * g / 4;
      ctx.strokeStyle = GRID; ctx.beginPath(); ctx.moveTo(0, yy); ctx.lineTo(plotW, yy); ctx.stroke();
      ctx.fillStyle = AX; ctx.fillText(fPx(pv), plotW + 6, yy);
    }
    // 成交量
    for (i = 0; i < vis.length; i++) {
      var c = vis[i], up = c[4] >= c[1], vh = vmax ? c[5] / vmax * vH : 0;
      ctx.fillStyle = up ? "rgba(14,203,129,.35)" : "rgba(246,70,93,.35)";
      ctx.fillRect(xOf(i) - cw * 0.34, vTop + vH - vh, Math.max(1, cw * 0.68), vh);
    }
    // 时间轴
    var step = Math.max(1, Math.ceil(68 / cw));
    ctx.textAlign = "center"; ctx.fillStyle = AX;
    for (i = 0; i < vis.length; i += step) {
      var tx = xOf(i);
      if (tx < 22 || tx > plotW - 18) continue;
      var dt = new Date(vis[i][0] * 1000 + 8 * 3600e3), p2 = function (x) { return String(x).padStart(2, "0"); };
      var lbl = S.iv === "1d" ? p2(dt.getUTCMonth() + 1) + "-" + p2(dt.getUTCDate()) : p2(dt.getUTCHours()) + ":" + p2(dt.getUTCMinutes());
      ctx.fillText(lbl, tx, H0 - AXH / 2);
    }
    // 蜡烛
    for (i = 0; i < vis.length; i++) {
      var k = vis[i], isUp = k[4] >= k[1], col = isUp ? UP : DN, cx = Math.round(xOf(i)) + 0.5, bw = Math.max(1.5, cw * 0.62);
      ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(cx, yOf(k[2])); ctx.lineTo(cx, yOf(k[3])); ctx.stroke();
      var top = yOf(Math.max(k[1], k[4])), bh = Math.max(1.5, Math.abs(yOf(k[1]) - yOf(k[4])));
      ctx.fillRect(cx - bw / 2, top, bw, bh);
    }
    // MA7 / MA25
    var startIdx = data.length - vis.length;
    [[7, MA7], [25, MA25]].forEach(function (mm) {
      ctx.strokeStyle = mm[1]; ctx.lineWidth = 1.2; ctx.beginPath();
      var pen = false;
      for (var j = 0; j < vis.length; j++) {
        var idx = startIdx + j;
        if (idx < mm[0] - 1) continue;
        var sum = 0; for (var q = idx - mm[0] + 1; q <= idx; q++) sum += data[q][4];
        var my = yOf(sum / mm[0]);
        if (!pen) { ctx.moveTo(xOf(j), my); pen = true; } else ctx.lineTo(xOf(j), my);
      }
      ctx.stroke();
    });
    // 实时最新价线
    var last = vis[vis.length - 1], lp = curMkt().px || last[4], lup = lp >= last[1];
    if (lp > lo && lp < hi) {
      var ly = yOf(lp);
      ctx.setLineDash([3, 3]); ctx.strokeStyle = lup ? UP : DN;
      ctx.beginPath(); ctx.moveTo(0, ly); ctx.lineTo(plotW, ly); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = lup ? UP : DN; ctx.fillRect(plotW, ly - 9, AXW, 18);
      ctx.fillStyle = "#fff"; ctx.textAlign = "left"; ctx.fillText(fPx(lp), plotW + 5, ly);
    }
    // 悬停十字光标与 OHLC 图例
    var hv = kState.hover >= 0 && kState.hover < vis.length ? vis[kState.hover] : null;
    var show = hv || last;
    if (hv) {
      var hx = Math.round(xOf(kState.hover)) + 0.5;
      ctx.setLineDash([3, 3]); ctx.strokeStyle = "#a78bfa";
      ctx.beginPath(); ctx.moveTo(hx, 0); ctx.lineTo(hx, vTop + vH); ctx.stroke();
      ctx.setLineDash([]);
    }
    var leg = document.getElementById("pp-kleg");
    if (leg) {
      var cChg = show[1] ? (show[4] - show[1]) / show[1] * 100 : 0;
      var cc = show[4] >= show[1] ? UP : DN;
      leg.innerHTML = '<span>开盘 <b style="color:' + cc + '">' + fPx(show[1]) + '</b></span>' +
        '<span>最高 <b style="color:' + cc + '">' + fPx(show[2]) + '</b></span>' +
        '<span>最低 <b style="color:' + cc + '">' + fPx(show[3]) + '</b></span>' +
        '<span>收盘 <b style="color:' + cc + '">' + fPx(show[4]) + '</b></span>' +
        '<span>涨跌 <b style="color:' + cc + '">' + (cChg >= 0 ? "+" : "") + cChg.toFixed(2) + '%</b></span>';
    }
  }

  // ---------- 局部高频刷新（不重建输入框，防止手机键盘失焦）----------
  function paintHeader() {
    var m = curMkt();
    var el = document.getElementById("pp-mhead");
    if (!el) return;
    var up = m.chg >= 0;
    var fundPct = (m.fund * 100).toFixed(4);
    el.innerHTML =
      '<div class="pp-mh-l">' +
        '<button type="button" class="pp-coin-btn" id="pp-open-pick">' +
          coinIconHtml(m.n, "") +
          '<div><b>' + A.esc(m.n) + '-USD</b><small>' + A.esc(COIN_CN[m.n] || "永续合约") + ' · 最高 ' + m.lev + 'x ▾</small></div>' +
        '</button>' +
        '<div class="pp-pxbox"><strong class="' + (up ? "up" : "down") + '">$' + fPx(m.px) + '</strong>' +
          '<span class="pp-chg ' + (up ? "up" : "down") + '">' + (up ? "+" : "") + m.chg.toFixed(2) + '%</span></div>' +
      '</div>' +
      '<div class="pp-mh-r">' +
        '<div><span>24h 成交额</span><b>' + fVol(m.vol) + '</b></div>' +
        '<div><span>未平仓量</span><b>' + fVol(m.oi) + '</b></div>' +
        '<div><span>1h 资金费率</span><b class="' + (m.fund >= 0 ? "up" : "down") + '">' + (m.fund >= 0 ? "+" : "") + fundPct + '%</b></div>' +
      '</div>';
    bindCoinImgs(el);
    var pb = document.getElementById("pp-open-pick");
    if (pb) pb.onclick = openCoinPicker;

    document.querySelectorAll("#pp-qcoins button[data-c]").forEach(function (b) {
      b.classList.toggle("on", b.getAttribute("data-c") === S.coin);
    });
  }

  function paintBook() {
    var el = document.getElementById("pp-book");
    if (!el) return;
    var asks = (S.book.asks || []).slice(0, 5), bids = (S.book.bids || []).slice(0, 5);
    if (!asks.length && !bids.length) { el.innerHTML = '<p class="muted" style="margin:6px 0">盘口读取中…</p>'; return; }
    var maxSz = 0;
    asks.concat(bids).forEach(function (x) { if (x[1] > maxSz) maxSz = x[1]; });
    function row(x, cls) {
      var w = maxSz ? Math.min(100, Math.round(x[1] / maxSz * 100)) : 0;
      return '<div class="pp-brow ' + cls + '" data-px="' + x[0] + '"><i style="width:' + w + '%"></i><span>$' + fPx(x[0]) + '</span><b>' + fNum(x[1], 4) + '</b></div>';
    }
    el.innerHTML = '<div class="pp-bcols"><div class="pp-bside"><div class="pp-bhd"><span>买盘价格</span><span>数量</span></div>' + bids.map(function (x) { return row(x, "bid"); }).join("") + '</div>' +
      '<div class="pp-bside"><div class="pp-bhd"><span>卖盘价格</span><span>数量</span></div>' + asks.map(function (x) { return row(x, "ask"); }).join("") + '</div></div>';
    el.querySelectorAll("[data-px]").forEach(function (d) {
      d.onclick = function () {
        S.otype = "limit"; S.limitStr = String(d.getAttribute("data-px"));
        paintOrderCard();
      };
    });
  }

  function paintAccountBar() {
    var el = document.getElementById("pp-acctbar");
    if (!el) return;
    if (!S.acct) {
      el.innerHTML = '<div class="pp-ab-l"><b>连接钱包即可开单</b><small>0 托管 · 0 KYC · 支持 Anubis (DAI / AiLGNS / LGNS) 及多链一键直充</small></div>' +
        '<div class="pp-ab-acts"><button type="button" class="ghost pp-btn-sm" id="pp-dep-pre">💰 充值</button><button type="button" class="pp-btn-pri" id="pp-conn-top">连接钱包</button></div>';
      document.getElementById("pp-dep-pre").onclick = openDepositModal;
      document.getElementById("pp-conn-top").onclick = function () {
        connectWallet().then(function () { refreshUser(true); }, function (e) { setStatus(niceHlErr(e && e.message), true); });
      };
      return;
    }
    var eq = S.user ? S.user.equity : 0, wd = S.user ? S.user.withdrawable : 0, used = S.user ? S.user.marginUsed : 0;
    var agOk = isAgentLive() && !needBuilderApprove();
    el.innerHTML =
      '<div class="pp-ab-nums">' +
        '<div><span>可用保证金</span><b>$' + fUsd(wd, 2) + ' <small>USDC</small></b></div>' +
        '<div><span>合约总权益</span><b>$' + fUsd(eq, 2) + '</b></div>' +
        '<div><span>已用保证金</span><b>$' + fUsd(used, 2) + '</b></div>' +
      '</div>' +
      '<div class="pp-ab-acts">' +
        '<span class="pp-chip ' + (agOk ? "ok" : "") + '">' + (agOk ? "⚡ 免密秒下单已就绪" : A.short(S.acct)) + '</span>' +
        '<button type="button" class="pp-btn-pri" id="pp-dep-btn">💰 充值</button>' +
        '<button type="button" class="ghost pp-btn-sm" id="pp-wd-btn">📤 提现</button>' +
      '</div>';
    document.getElementById("pp-dep-btn").onclick = openDepositModal;
    document.getElementById("pp-wd-btn").onclick = openWithdrawModal;
  }

  function paintCalc() {
    var m = curMkt();
    var margin = parseFloat(S.marginStr || "0") || 0;
    var refPx = S.otype === "limit" ? (parseFloat(S.limitStr || "0") || m.px) : m.px;
    var notional = margin * S.lev;
    var qty = refPx > 0 ? notional / refPx : 0;
    var isBuy = S.side === "long";
    // 粗略估算强平价（维持保证金率按 1/(2*maxLev) 近似，实际以 Hyperliquid 引擎为准）
    var mmr = Math.max(0.005, 0.5 / Math.max(2, m.lev));
    var liq = 0;
    if (refPx > 0 && S.lev > 0) {
      liq = isBuy ? refPx * (1 - 1 / S.lev + mmr) : refPx * (1 + 1 / S.lev - mmr);
      if (liq < 0) liq = 0;
    }
    var bPct = (Number(S.builder && S.builder.feeTenthsBps) || 100) / 1000;
    var feePct = 0.045 + (canUseBuilder() ? bPct : 0);
    var estFee = notional * feePct / 100;

    var box = document.getElementById("pp-calc");
    if (box) {
      box.innerHTML =
        '<div><span>开仓价值</span><b>' + (notional > 0 ? '$' + fUsd(notional, 2) + '（约 ' + fNum(qty, m.sz) + ' ' + m.n + '）' : '—') + '</b></div>' +
        '<div><span>参考强平价</span><b class="' + (liq > 0 ? "down" : "") + '">' + (notional > 0 && liq > 0 ? '$' + fPx(liq) : '—') + '</b></div>' +
        '<div><span>预估手续费</span><b>' + (notional > 0 ? '约 $' + fUsd(estFee, 3) : '最低开仓 10.5 USDC') + '</b></div>';
    }
    var go = document.getElementById("pp-go");
    if (!go) return;
    if (S.busy) { go.disabled = true; return; }
    go.disabled = false;
    if (!S.acct) {
      go.className = "pp-go pri";
      go.textContent = "连接钱包开始交易";
    } else if (!S.user || S.user.equity < 1) {
      go.className = "pp-go pri";
      go.textContent = "💰 先充值保证金（Anubis / 多链秒到）";
    } else if (!isAgentLive() || needBuilderApprove()) {
      go.className = "pp-go pri";
      go.textContent = "🔑 签名开启免密交易（0 Gas，不动资金）";
    } else {
      go.className = "pp-go " + (isBuy ? "long" : "short");
      go.textContent = (isBuy ? "📈 " : "📉 ") + (S.otype === "market" ? "市价" : "限价") + (isBuy ? "买涨（做多）" : "买跌（做空）") + " " + m.n + " · " + S.lev + "x";
    }
  }

  function paintOrderCard() {
    var m = curMkt();
    if (S.lev > m.lev) S.lev = m.lev;
    var levs = [2, 5, 10, 20, 40].filter(function (x) { return x <= m.lev; });
    if (levs.indexOf(m.lev) < 0 && m.lev > 1) levs.push(m.lev);
    if (levs.indexOf(S.lev) < 0) S.lev = levs[Math.min(2, levs.length - 1)] || 5;

    var card = document.getElementById("pp-ocard");
    if (!card) return;
    var wd = S.user ? S.user.withdrawable : 0;
    card.innerHTML =
      '<div class="pp-sides">' +
        '<button type="button" data-side="long" class="pp-sbtn long' + (S.side === "long" ? " on" : "") + '">📈 买涨（做多）</button>' +
        '<button type="button" data-side="short" class="pp-sbtn short' + (S.side === "short" ? " on" : "") + '">📉 买跌（做空）</button>' +
      '</div>' +
      '<div class="pp-otrow">' +
        '<div class="pp-otabs">' +
          '<button type="button" data-ot="market" class="' + (S.otype === "market" ? "on" : "") + '">⚡ 市价秒开</button>' +
          '<button type="button" data-ot="limit" class="' + (S.otype === "limit" ? "on" : "") + '">🎯 限价挂单</button>' +
        '</div>' +
        '<button type="button" class="pp-mtag" id="pp-mode">' + (S.isCross ? "全仓" : "逐仓") + ' ⇄</button>' +
      '</div>' +
      (S.otype === "limit" ? '<div class="pp-fld"><label>限价单价格（USD）</label><div class="pp-inp-w"><input id="pp-limit" inputmode="decimal" placeholder="当前 $' + fPx(m.px) + '" value="' + A.esc(S.limitStr) + '"><button type="button" class="ghost" id="pp-fill-px">现价</button></div></div>' : '') +
      '<div class="pp-fld"><div class="pp-fl-top"><label>杠杆倍数</label><b class="pp-lev-v">' + S.lev + 'x</b></div>' +
        '<div class="pp-levs">' + levs.map(function (lv) {
          return '<button type="button" data-lv="' + lv + '"' + (lv === S.lev ? ' class="on"' : '') + '>' + lv + 'x</button>';
        }).join("") + '</div></div>' +
      '<div class="pp-fld"><div class="pp-fl-top"><label>投入保证金（USDC）</label><span class="muted">可用 $' + fUsd(wd, 2) + '</span></div>' +
        '<div class="pp-inp-w"><input id="pp-margin" inputmode="decimal" placeholder="例如 20" value="' + A.esc(S.marginStr) + '"><span class="pp-unit">USDC</span></div>' +
        '<div class="pp-pcts"><button type="button" data-pct="25">25%</button><button type="button" data-pct="50">50%</button><button type="button" data-pct="75">75%</button><button type="button" data-pct="95">最大</button></div></div>' +
      '<div class="pp-tpsl-hd"><label class="pp-chk"><input type="checkbox" id="pp-tpsl-on"' + (S.tpslOn ? " checked" : "") + '><span>附带止盈 / 止损（自动触发平仓）</span></label></div>' +
      (S.tpslOn ? (
        '<div class="pp-tpsl-box">' +
          '<div class="pp-tp-row"><div><small>止盈价（赚了自动卖）</small><input id="pp-tp" inputmode="decimal" placeholder="可选" value="' + A.esc(S.tpStr) + '"></div>' +
          '<div><small>止损价（亏了自动止血）</small><input id="pp-sl" inputmode="decimal" placeholder="可选" value="' + A.esc(S.slStr) + '"></div></div>' +
          '<div class="pp-tp-quick"><button type="button" data-tpq="10,5">稳健 +10% / −5%</button><button type="button" data-tpq="25,10">波段 +25% / −10%</button><button type="button" data-tpq="50,20">大波动 +50% / −20%</button></div>' +
        '</div>'
      ) : '') +
      '<div class="pp-calc" id="pp-calc"></div>' +
      '<button type="button" class="pp-go" id="pp-go"></button>' +
      '<p class="note pp-st" id="pp-st"></p>';

    card.querySelectorAll("[data-side]").forEach(function (b) {
      b.onclick = function () { S.side = b.getAttribute("data-side"); paintOrderCard(); };
    });
    card.querySelectorAll("[data-ot]").forEach(function (b) {
      b.onclick = function () { S.otype = b.getAttribute("data-ot"); if (S.otype === "limit" && !S.limitStr && m.px) S.limitStr = window.AIL_HL ? window.AIL_HL.fmtPx(m.px, m.sz) : String(m.px); paintOrderCard(); };
    });
    document.getElementById("pp-mode").onclick = function () { S.isCross = !S.isCross; paintOrderCard(); };
    card.querySelectorAll("[data-lv]").forEach(function (b) {
      b.onclick = function () { S.lev = Number(b.getAttribute("data-lv")) || 10; paintOrderCard(); };
    });
    var mi = document.getElementById("pp-margin");
    mi.oninput = function () { S.marginStr = mi.value; paintCalc(); };
    var li = document.getElementById("pp-limit");
    if (li) {
      li.oninput = function () { S.limitStr = li.value; paintCalc(); };
      var fp = document.getElementById("pp-fill-px");
      if (fp) fp.onclick = function () { S.limitStr = window.AIL_HL ? window.AIL_HL.fmtPx(m.px, m.sz) : String(m.px); li.value = S.limitStr; paintCalc(); };
    }
    card.querySelectorAll("[data-pct]").forEach(function (b) {
      b.onclick = function () {
        var pct = Number(b.getAttribute("data-pct")) || 25;
        var avail = S.user ? S.user.withdrawable : 0;
        if (!(avail > 0)) { openDepositModal(); return; }
        S.marginStr = (Math.floor(avail * pct) / 100).toFixed(2);
        mi.value = S.marginStr;
        paintCalc();
      };
    });
    document.getElementById("pp-tpsl-on").onchange = function () { S.tpslOn = this.checked; paintOrderCard(); };
    var tpi = document.getElementById("pp-tp"), sli = document.getElementById("pp-sl");
    if (tpi) tpi.oninput = function () { S.tpStr = tpi.value; };
    if (sli) sli.oninput = function () { S.slStr = sli.value; };
    card.querySelectorAll("[data-tpq]").forEach(function (b) {
      b.onclick = function () {
        var ps = b.getAttribute("data-tpq").split(","), tpRoe = Number(ps[0]) / 100, slRoe = Number(ps[1]) / 100;
        var base = S.otype === "limit" ? (parseFloat(S.limitStr) || m.px) : m.px;
        var dTp = tpRoe / Math.max(1, S.lev), dSl = slRoe / Math.max(1, S.lev);
        var isBuy = S.side === "long";
        S.tpStr = window.AIL_HL.fmtPx(base * (isBuy ? 1 + dTp : 1 - dTp), m.sz);
        S.slStr = window.AIL_HL.fmtPx(base * (isBuy ? 1 - dSl : 1 + dSl), m.sz);
        if (tpi) tpi.value = S.tpStr;
        if (sli) sli.value = S.slStr;
      };
    });

    document.getElementById("pp-go").onclick = function () {
      if (S.busy) return;
      if (!S.acct) {
        connectWallet().then(function () { refreshUser(true); }, function (e) { setStatus(niceHlErr(e && e.message), true); });
        return;
      }
      if (!S.user || S.user.equity < 1) { openDepositModal(); return; }
      S.busy = true; paintCalc();
      var act = (!isAgentLive() || needBuilderApprove()) ? enableTrading(setStatus) : placeOrder(setStatus);
      act.then(function () { S.busy = false; paintOrderCard(); }, function (e) {
        S.busy = false;
        setStatus(niceHlErr((e && e.message) || e), true);
        paintCalc();
      });
    };
    paintCalc();
  }

  function setStatus(txt, bad) {
    var el = document.getElementById("pp-st");
    if (!el) return;
    el.className = "note pp-st" + (bad ? " down" : "");
    el.textContent = txt || "";
  }

  function paintBottomTabs() {
    var box = document.getElementById("pp-btabs");
    if (!box) return;
    var posN = S.user && S.user.positions ? S.user.positions.length : 0;
    var ordN = S.user && S.user.openOrders ? S.user.openOrders.length : 0;
    var fillN = S.user && S.user.fills ? S.user.fills.length : 0;

    var head = '<div class="pp-th">' +
      '<button type="button" data-pt="pos" class="' + (S.tab === "pos" ? "on" : "") + '">当前持仓 (' + posN + ')</button>' +
      '<button type="button" data-pt="ord" class="' + (S.tab === "ord" ? "on" : "") + '">当前委托 (' + ordN + ')</button>' +
      '<button type="button" data-pt="fill" class="' + (S.tab === "fill" ? "on" : "") + '">最近成交 (' + fillN + ')</button>' +
      '<button type="button" class="ghost pp-ref" id="pp-uref">刷新</button></div>';

    var body = "";
    if (!S.acct) {
      body = '<p class="muted pp-empty">连接钱包后查看你的持仓、委托和成交记录</p>';
    } else if (S.tab === "pos") {
      var list = (S.user && S.user.positions) || [];
      if (!list.length) body = '<p class="muted pp-empty">暂无持仓 — 在上方选好方向、杠杆和金额即可一键开仓</p>';
      else body = '<div class="pp-plist">' + list.map(function (p, idx) {
        var isLong = p.szi > 0, up = p.upnl >= 0, mk = S.byName[p.coin];
        return '<div class="pp-pitem">' +
          '<div class="pp-pi-top"><div class="pp-pi-t">' + coinIconHtml(p.coin, "md") + '<b class="pp-pcoin" data-jump="' + A.esc(p.coin) + '">' + A.esc(p.coin) + '-USD</b>' +
            '<span class="pp-tag ' + (isLong ? "long" : "short") + '">' + (isLong ? "做多" : "做空") + ' ' + p.lev + 'x</span>' +
            '<span class="pp-tag mut">' + (p.levType === "isolated" ? "逐仓" : "全仓") + '</span></div>' +
            '<div class="pp-pi-pnl ' + (up ? "up" : "down") + '"><b>' + (up ? "+" : "−") + '$' + fUsd(Math.abs(p.upnl), 2) + '</b><small>' + (up ? "+" : "") + p.roe.toFixed(1) + '%</small></div></div>' +
          '<div class="pp-pi-grid">' +
            '<div><span>持仓数量</span><b>' + fNum(Math.abs(p.szi), mk ? mk.sz : 4) + ' ' + A.esc(p.coin) + '</b></div>' +
            '<div><span>开仓均价</span><b>$' + fPx(p.entryPx) + '</b></div>' +
            '<div><span>当前市价</span><b>$' + fPx(mk ? mk.px : 0) + '</b></div>' +
            '<div><span>预估强平价</span><b class="down">' + (p.liqPx > 0 ? '$' + fPx(p.liqPx) : "—") + '</b></div>' +
            '<div><span>占用保证金</span><b>$' + fUsd(p.margin, 2) + '</b></div>' +
            '<div><span>仓位价值</span><b>$' + fUsd(p.posVal, 2) + '</b></div>' +
          '</div>' +
          '<div class="pp-pi-acts">' +
            '<button type="button" class="pp-btn-close" data-close-pos="' + idx + '">⚡ 一键市价平仓</button>' +
            '<button type="button" class="ghost pp-btn-sm" data-tpsl-pos="' + idx + '">🎯 设止盈止损</button>' +
          '</div></div>';
      }).join("") + '</div>';
    } else if (S.tab === "ord") {
      var olist = (S.user && S.user.openOrders) || [];
      if (!olist.length) body = '<p class="muted pp-empty">暂无挂单委托</p>';
      else body = '<div class="pp-olist">' + olist.map(function (o, idx) {
        var isB = o.side === "B";
        return '<div class="pp-orow">' +
          '<div class="pp-orow-l">' + coinIconHtml(o.coin, "md") + '<div><b>' + A.esc(o.coin) + '</b> <span class="pp-tag ' + (isB ? "long" : "short") + '">' + (isB ? "买" : "卖") + '</span>' +
          (o.isTrigger ? ' <span class="pp-tag mut">触发价 $' + fPx(o.triggerPx) + '</span>' : ' <span class="pp-tag mut">限价 $' + fPx(o.px) + '</span>') +
          (o.reduceOnly ? ' <span class="pp-tag mut">只减仓</span>' : '') +
          '<small class="muted">数量 ' + fNum(o.sz, 5) + ' · ' + fTime(o.ts) + '</small></div></div>' +
          '<button type="button" class="ghost pp-btn-sm" data-cancel-ord="' + idx + '">撤单</button></div>';
      }).join("") + '</div>';
    } else {
      var flist = (S.user && S.user.fills) || [];
      if (!flist.length) body = '<p class="muted pp-empty">暂无成交记录</p>';
      else body = '<div class="pp-olist">' + flist.map(function (f) {
        var isB = f.side === "B", hasPnl = Math.abs(f.pnl) > 0.0001;
        return '<div class="pp-orow">' +
          '<div class="pp-orow-l">' + coinIconHtml(f.coin, "md") + '<div><b>' + A.esc(f.coin) + '</b> <span class="pp-tag ' + (isB ? "long" : "short") + '">' + (isB ? "买入" : "卖出") + '</span> ' +
          '<span>$' + fPx(f.px) + ' × ' + fNum(f.sz, 5) + '</span>' +
          '<small class="muted">' + fTime(f.ts) + ' · 手续费 $' + fUsd(f.fee, 3) + '</small></div></div>' +
          (hasPnl ? '<b class="' + (f.pnl >= 0 ? "up" : "down") + '">' + (f.pnl >= 0 ? "+" : "−") + '$' + fUsd(Math.abs(f.pnl), 2) + '</b>' : '<span class="muted">开仓</span>') +
          '</div>';
      }).join("") + '</div>';
    }

    box.innerHTML = head + body;
    bindCoinImgs(box);
    box.querySelectorAll("[data-pt]").forEach(function (b) {
      b.onclick = function () { S.tab = b.getAttribute("data-pt"); paintBottomTabs(); };
    });
    var rf = document.getElementById("pp-uref");
    if (rf) rf.onclick = function () { refreshUser(true); };
    box.querySelectorAll("[data-jump]").forEach(function (el) {
      el.onclick = function () { switchCoin(el.getAttribute("data-jump")); };
    });
    box.querySelectorAll("[data-close-pos]").forEach(function (b) {
      b.onclick = function () {
        var pos = S.user && S.user.positions[Number(b.getAttribute("data-close-pos"))];
        if (!pos) return;
        b.disabled = true;
        var run = (!isAgentLive() || needBuilderApprove()) ? enableTrading(setStatus).then(function () { return closePosition(pos, setStatus); }) : closePosition(pos, setStatus);
        run.catch(function (e) { setStatus(niceHlErr(e && e.message), true); b.disabled = false; });
      };
    });
    box.querySelectorAll("[data-tpsl-pos]").forEach(function (b) {
      b.onclick = function () {
        var pos = S.user && S.user.positions[Number(b.getAttribute("data-tpsl-pos"))];
        if (pos) openPosTpslModal(pos);
      };
    });
    box.querySelectorAll("[data-cancel-ord]").forEach(function (b) {
      b.onclick = function () {
        var ord = S.user && S.user.openOrders[Number(b.getAttribute("data-cancel-ord"))];
        if (!ord) return;
        b.disabled = true;
        var run = !isAgentLive() ? enableTrading(setStatus).then(function () { return cancelOrder(ord, setStatus); }) : cancelOrder(ord, setStatus);
        run.catch(function (e) { setStatus(niceHlErr(e && e.message), true); b.disabled = false; });
      };
    });
  }

  // ---------- 弹窗工具 ----------
  function showModal(html) {
    var m = document.getElementById("pp-modal");
    if (!m) { m = document.createElement("div"); m.id = "pp-modal"; m.className = "modal"; document.body.appendChild(m); }
    m.hidden = false;
    m.innerHTML = '<div class="modal-box pp-mbox">' + html + '</div>';
    m.onclick = function (e) { if (e.target === m || e.target.closest("[data-close]")) m.hidden = true; };
    return m;
  }

  // ---------- 币种搜索弹窗（支持 235+ 合约币种）----------
  function openCoinPicker() {
    var mode = "hot", kw = "";
    var m = showModal(
      '<div class="card-head"><h2>选择永续合约币种</h2><button type="button" class="ghost" data-close style="padding:4px 12px">关闭</button></div>' +
      '<input id="pp-pk-q" class="pp-pk-q" placeholder="搜索币种代码，如 BTC、ETH、SOL、DOGE、PEPE…">' +
      '<div class="pp-pk-tabs"><button type="button" data-pm="hot" class="on">热门</button><button type="button" data-pm="vol">高成交</button><button type="button" data-pm="up">涨幅榜</button><button type="button" data-pm="all">全部 (' + S.markets.length + ')</button></div>' +
      '<div class="pp-pk-list" id="pp-pk-list"></div>'
    );
    function drawList() {
      var list = S.markets.slice();
      if (kw) {
        var u = kw.toUpperCase();
        list = list.filter(function (x) { return x.n.toUpperCase().indexOf(u) >= 0 || (COIN_CN[x.n] && COIN_CN[x.n].indexOf(kw) >= 0); });
      } else if (mode === "hot") {
        list = list.slice(0, 26);
      } else if (mode === "vol") {
        list.sort(function (a, b) { return b.vol - a.vol; });
        list = list.slice(0, 40);
      } else if (mode === "up") {
        list.sort(function (a, b) { return b.chg - a.chg; });
        list = list.slice(0, 40);
      }
      var el = document.getElementById("pp-pk-list");
      if (!el) return;
      el.innerHTML = list.map(function (x) {
        var up = x.chg >= 0;
        return '<button type="button" class="pp-pk-row' + (x.n === S.coin ? " on" : "") + '" data-pick="' + A.esc(x.n) + '">' +
          '<div class="pp-pk-l">' + coinIconHtml(x.n, "sm") + '<div><b>' + A.esc(x.n) + '-USD</b><small>' + A.esc(COIN_CN[x.n] || "") + ' · ' + x.lev + 'x · 量 ' + fVol(x.vol) + '</small></div></div>' +
          '<div class="pp-pk-r"><b>$' + fPx(x.px) + '</b><span class="' + (up ? "up" : "down") + '">' + (up ? "+" : "") + x.chg.toFixed(2) + '%</span></div></button>';
      }).join("") || '<p class="muted" style="text-align:center;padding:18px 0">没有找到匹配的币种</p>';
      bindCoinImgs(el);
      el.querySelectorAll("[data-pick]").forEach(function (b) {
        b.onclick = function () { m.hidden = true; switchCoin(b.getAttribute("data-pick")); };
      });
    }
    var qi = document.getElementById("pp-pk-q");
    qi.oninput = function () { kw = qi.value.trim(); drawList(); };
    m.querySelectorAll("[data-pm]").forEach(function (b) {
      b.onclick = function () {
        mode = b.getAttribute("data-pm");
        m.querySelectorAll("[data-pm]").forEach(function (x) { x.classList.toggle("on", x === b); });
        drawList();
      };
    });
    drawList();
  }

  // ---------- 持仓单独设止盈/止损弹窗 ----------
  function openPosTpslModal(pos) {
    var mkt = S.byName[pos.coin];
    var isLong = pos.szi > 0;
    var m = showModal(
      '<div class="card-head"><h2>设置止盈 / 止损 · ' + A.esc(pos.coin) + '</h2><button type="button" class="ghost" data-close style="padding:4px 12px">关闭</button></div>' +
      '<p class="note" style="margin:0">当前方向：<b>' + (isLong ? "做多" : "做空") + '</b> · 开仓价 <b>$' + fPx(pos.entryPx) + '</b> · 现价 <b>$' + fPx(mkt ? mkt.px : 0) + '</b></p>' +
      '<div class="pp-fld"><label>止盈触发价（USD，赚到自动市价平仓）</label><input id="pp-mt-tp" inputmode="decimal" placeholder="' + (isLong ? "高于开仓价" : "低于开仓价") + '"></div>' +
      '<div class="pp-fld"><label>止损触发价（USD，跌破自动市价止损）</label><input id="pp-mt-sl" inputmode="decimal" placeholder="' + (isLong ? "低于开仓价" : "高于开仓价") + '"></div>' +
      '<button type="button" class="pp-go pri" id="pp-mt-go">确认提交（0 Gas）</button><p class="note" id="pp-mt-st"></p>'
    );
    document.getElementById("pp-mt-go").onclick = function () {
      var btn = this, st = document.getElementById("pp-mt-st");
      function sayM(t, bad) { st.className = "note" + (bad ? " down" : ""); st.textContent = t; }
      var tp = parseFloat(document.getElementById("pp-mt-tp").value || "0");
      var sl = parseFloat(document.getElementById("pp-mt-sl").value || "0");
      if (!(tp > 0) && !(sl > 0)) { sayM("请至少填写止盈价或止损价中的一个", true); return; }
      if (!mkt) { sayM("币种行情未加载", true); return; }
      var H = window.AIL_HL, orders = [], szStr = H.fmtSz(Math.abs(pos.szi), mkt.sz);
      if (tp > 0) {
        orders.push({ a: mkt.i, b: !isLong, p: H.fmtPx(tp * (isLong ? 0.96 : 1.04), mkt.sz), s: szStr, r: true, t: { trigger: { isMarket: true, triggerPx: H.fmtPx(tp, mkt.sz), tpsl: "tp" } } });
      }
      if (sl > 0) {
        orders.push({ a: mkt.i, b: !isLong, p: H.fmtPx(sl * (isLong ? 0.96 : 1.04), mkt.sz), s: szStr, r: true, t: { trigger: { isMarket: true, triggerPx: H.fmtPx(sl, mkt.sz), tpsl: "sl" } } });
      }
      btn.disabled = true;
      var run = !isAgentLive() ? enableTrading(sayM) : Promise.resolve();
      run.then(function () {
        sayM("正在提交止盈止损…");
        return sendL1({ type: "order", orders: orders, grouping: "positionTpsl" });
      }).then(function () {
        sayM("✅ 止盈止损已生效，可在「当前委托」查看或随时撤销");
        refreshUser(true);
        setTimeout(function () { m.hidden = true; }, 1100);
      }, function (e) {
        sayM(niceHlErr(e && e.message), true);
        btn.disabled = false;
      });
    };
  }

  // ---------- Anubis 链 OTC 卖单 + GaleBridge 跨链直充辅助工具 ----------
  function ceilDiv(a, b) { return (a + b - 1n) / b; }
  function weiToStr(v, dec, dg) {
    var s = BigInt(v || 0n).toString().padStart(dec + 1, "0");
    var i = s.slice(0, s.length - dec), f = s.slice(s.length - dec).slice(0, dg == null ? 4 : dg).replace(/0+$/, "");
    return i + (f ? "." + f : "");
  }
  function otcParseOrders(j) {
    var out = [], seen = {};
    var raw = (j && j.orders) || "0x", from = Number((j && j.from) || 0);
    if (raw && raw !== "0x" && raw.length > 130) {
      var w = [];
      for (var p = 2; p < raw.length; p += 64) w.push(raw.slice(p, p + 64));
      var n = w.length > 1 ? Number(BigInt("0x" + w[1])) : 0;
      for (var i = 0; i < n; i++) {
        var o = w.slice(2 + i * 7, 9 + i * 7);
        if (o.length < 7) continue;
        var id = from + i;
        seen[id] = 1;
        out.push({
          id: id, maker: ("0x" + o[0].slice(24)).toLowerCase(),
          sellAilgns: BigInt("0x" + o[1]) === 1n, open: BigInt("0x" + o[2]) === 1n,
          expiry: Number(BigInt("0x" + o[3])), giveTotal: BigInt("0x" + o[4]),
          wantTotal: BigInt("0x" + o[5]), giveLeft: BigInt("0x" + o[6])
        });
      }
    }
    var old = (j && Array.isArray(j.old)) ? j.old : [];
    for (var k = 0; k < old.length; k++) {
      var x = old[k], oo = x && x.o;
      if (!oo || oo.length < 7 || seen[x.id]) continue;
      out.push({
        id: Number(x.id), maker: ("0x" + oo[0].slice(24)).toLowerCase(),
        sellAilgns: BigInt("0x" + oo[1]) === 1n, open: BigInt("0x" + oo[2]) === 1n,
        expiry: Number(BigInt("0x" + oo[3])), giveTotal: BigInt("0x" + oo[4]),
        wantTotal: BigInt("0x" + oo[5]), giveLeft: BigInt("0x" + oo[6])
      });
    }
    return out;
  }
  function otcBuyPrice(o, dec) {
    if (!o || o.wantTotal <= 0n) return 0;
    return (Number(o.giveTotal) / 1e18) / (Number(o.wantTotal) / Math.pow(10, dec));
  }
  function otcBuyPool(bookJson, dec, acct, mkKey) {
    var now = Date.now() / 1000, me = String(acct || "").toLowerCase(), traps = OTC_TRAPS[mkKey] || {};
    var list = otcParseOrders(bookJson).filter(function (o) {
      return o.open && !o.sellAilgns && o.expiry > now && o.giveLeft >= OTC_MIN_DAI && o.wantTotal > 0n && o.maker !== me && !traps[o.id];
    });
    list.sort(function (a, b) { return otcBuyPrice(b, dec) - otcBuyPrice(a, dec); });
    // 工单 #661 防坑单保护：排除出价 ≤ 买单资金中位价一半的异常低价单
    var mid = 0;
    if (list.length >= 2) {
      var tot = 0n, acc = 0n, i;
      for (i = 0; i < list.length; i++) tot += list[i].giveLeft;
      for (i = 0; i < list.length; i++) { acc += list[i].giveLeft; if (acc * 2n >= tot) { mid = otcBuyPrice(list[i], dec); break; } }
    } else if (list.length === 1) {
      mid = otcBuyPrice(list[0], dec);
    }
    return list.filter(function (o) { return !(mid > 0) || otcBuyPrice(o, dec) > mid * 0.5; }).slice(0, 40);
  }
  function otcPlanSell(pool, budgetTok, dec) {
    var steps = [], dai = 0n, tok = 0n;
    for (var i = 0; i < pool.length && tok < budgetTok; i++) {
      var o = pool[i], amount = o.giveLeft, pay = ceilDiv(amount * o.wantTotal, o.giveTotal);
      if (tok + pay > budgetTok) {
        amount = (budgetTok - tok) * o.giveTotal / o.wantTotal;
        if (amount <= 0n || amount < OTC_MIN_DAI) break;
        pay = ceilDiv(amount * o.wantTotal, o.giveTotal);
        if (tok + pay > budgetTok) { amount -= 1n; if (amount <= 0n) break; pay = ceilDiv(amount * o.wantTotal, o.giveTotal); }
      }
      steps.push({ o: o, amount: amount, pay: pay });
      dai += amount; tok += pay;
    }
    var netDai = steps.reduce(function (t, s) { return t + s.amount - s.amount / 100n; }, 0n);
    var avg = tok > 0n ? (Number(dai) / 1e18) / (Number(tok) / Math.pow(10, dec)) : 0;
    return { steps: steps, grossDai: dai, netDai: netDai, tok: tok, avg: avg };
  }
  function buildSweepSellData(otcAddr, plan, pool, dec) {
    var ids = plan.steps.map(function (x) { return x.o.id; });
    var amts = plan.steps.map(function (x) { return x.amount; });
    var n0 = ids.length, maxPay = plan.steps.reduce(function (t, x) { return t + x.pay; }, 0n);
    if (pool && pool.length && n0 < 40) {
      try {
        var used = {}, last = plan.steps[n0 - 1], worst = null;
        plan.steps.forEach(function (x) { used[x.o.id] = 1; var qx = otcBuyPrice(x.o, dec); worst = worst === null ? qx : Math.min(worst, qx); });
        if (last && last.amount < last.o.giveLeft) { ids.push(last.o.id); amts.push(last.o.giveLeft - last.amount); }
        pool.forEach(function (o) {
          if (used[o.id] || ids.length >= 40 || !(worst > 0)) return;
          if (1 - otcBuyPrice(o, dec) / worst <= 0.005) { ids.push(o.id); amts.push(o.giveLeft); }
        });
      } catch (e) { ids.length = amts.length = n0; }
    }
    var arr = function (a) { return pad64(a.length) + a.map(pad64).join(""); };
    var data = SEL_SWEEP + padAddr(otcAddr) + pad64(0) + pad64(6 * 32) + pad64((7 + ids.length) * 32) + pad64(maxPay) + pad64(0) + arr(ids) + arr(amts);
    return { data: data, maxPay: maxPay };
  }
  function buildGaleDepositData(daiWei, destChainId, depositAddr, destTokenAddr) {
    var memo = String(destChainId) + "," + String(depositAddr).toLowerCase() + "," + String(destTokenAddr).toLowerCase();
    var hex = "";
    for (var i = 0; i < memo.length; i++) hex += ("0" + memo.charCodeAt(i).toString(16)).slice(-2);
    return SEL_GALE_DEP + padAddr(ANUBIS_DAI) + pad64(daiWei) + pad64(96) + pad64(memo.length) + hex + "0".repeat((64 - hex.length % 64) % 64);
  }
  function ensureErc20Approve(eth, acct, chainKey, tokenAddr, spender, needWei, sym, sayFn) {
    return W.rpcOn(chainKey, "eth_call", [{ to: tokenAddr, data: SEL_ALLOW + padAddr(acct) + padAddr(spender) }, "latest"]).then(function (h) {
      var cur = BigInt(h && h !== "0x" ? h : "0x0");
      if (cur >= needWei) return;
      sayFn("请在钱包确认授权 " + sym + "（仅授权本次数量）…");
      var data = SEL_APPROVE + padAddr(spender) + pad64(needWei);
      return WS.ask(eth, { method: "eth_sendTransaction", params: [{ from: acct, to: tokenAddr, data: data }] }).then(function (txh) {
        sayFn("授权已提交，等待链上确认…");
        return W.waitOn(chainKey, txh);
      });
    });
  }
  function anubisStep1Key(acct) { return "ail:perp:an1:" + String(acct || "").toLowerCase(); }
  function anubisPendKey(acct) { return "ail:perp:anp:" + String(acct || "").toLowerCase(); }
  function loadLsJson(k, maxAgeMs) {
    try {
      var j = JSON.parse(localStorage.getItem(k) || "null");
      if (j && j.t && Date.now() - j.t < maxAgeMs) return j;
    } catch (e) {}
    return null;
  }
  function saveLsJson(k, v) {
    try { if (v) localStorage.setItem(k, JSON.stringify(v)); else localStorage.removeItem(k); } catch (e) {}
  }

  // ---------- 💰 一键充值弹窗（2027-01-01 Relay 暂停期间默认 Arbitrum 0 费官方桥）----------
  function openDepositModal() {
    var mode = RELAY_PAUSED ? "arb" : "anubis", anKey = "dai", pickKey = "bsc_usdt", balNum = null, curQuote = null, quoteTimer = 0;
    var anBal = {}, anBooks = {}, galeInfo = null, galeLiq = { polyUsdc: 0, bscUsdt: 0, ok: false }, anPollTimer = 0;
    function getOpt() { return DEP_OPTS.filter(function (x) { return x.k === pickKey; })[0] || DEP_OPTS[0]; }
    function getAnOpt() { return ANUBIS_OPTS.filter(function (x) { return x.k === anKey; })[0] || ANUBIS_OPTS[0]; }

    var depTabsHtml = RELAY_PAUSED
      ? ('<button type="button" data-dm="arb" class="on">💎 Arb 0 费桥</button>' +
         '<button type="button" data-dm="anubis">🔥 Anubis 直充（暂停）</button>' +
         '<button type="button" data-dm="relay">⚡ 多链直充（暂停）</button>')
      : ('<button type="button" data-dm="anubis" class="on">🔥 Anubis 链直充</button>' +
         '<button type="button" data-dm="relay">⚡ 多链一键充</button>' +
         '<button type="button" data-dm="arb">💎 Arb 0 费桥</button>');

    var m = showModal(
      '<div class="card-head"><h2>💰 充值保证金（秒进合约账户）</h2><button type="button" class="ghost" data-close style="padding:4px 12px">关闭</button></div>' +
      '<div class="pp-dtabs pp-dtabs-3">' + depTabsHtml + '</div>' +
      '<div id="pp-dbody"></div>'
    );
    var origClose = m.onclick;
    m.onclick = function (e) {
      if (e.target === m || e.target.closest("[data-close]")) { clearTimeout(anPollTimer); }
      if (origClose) origClose(e);
    };

    function pickBridgeRoute(daiNum) {
      var fix = (galeInfo && galeInfo.fix) || {};
      if (galeLiq.polyUsdc * 0.9 >= daiNum) {
        return { chain: "polygon", chainId: 137, token: "USDC", addr: POLY_USDC, dec: 6, fix: Number(fix.PC || 0.1), label: "Polygon USDC", relayEst: 1.23 };
      }
      if (galeLiq.bscUsdt * 0.9 >= daiNum) {
        return { chain: "bsc", chainId: 56, token: "USDT", addr: BSC_USDT, dec: 18, fix: Number(fix.BU || 0.1), label: "BSC USDT", relayEst: 1.28 };
      }
      return null;
    }

    function drawBody() {
      clearTimeout(anPollTimer);
      var body = document.getElementById("pp-dbody");
      if (!body) return;

      if (RELAY_PAUSED && (mode === "anubis" || mode === "relay")) {
        var origAcct = S.acct || "";
        var step1Key = origAcct ? anubisStep1Key(origAcct) : "";
        var pendKey = origAcct ? anubisPendKey(origAcct) : "";
        var step1P = (mode === "anubis" && step1Key) ? loadLsJson(step1Key, 7 * 86400e3) : null;
        var pendP = (mode === "anubis" && pendKey) ? loadLsJson(pendKey, 7 * 86400e3) : null;
        body.innerHTML =
          '<div class="pp-an-card bad" style="gap:8px">' +
            '<b>🛡️ 该跨链充值通道已紧急暂停（保护资金安全）</b>' +
            '<span>第三方跨链协议 Relay 于 2027-01-01 发生安全事件并全链停机，本站已第一时间熔断所有经 Relay 的跨链充值（含 Anubis 链直充与多链一键充），避免资金滞留或误卖币。</span>' +
            '<span>✅ 你的钱包、已有合约仓位、开平仓下单，以及「💎 Arb 0 费桥」均直连 Hyperliquid 官方，100% 正常安全。</span>' +
            '<button type="button" class="pp-go pri" id="pp-sw-arb" style="margin-top:4px">💎 改用 Arbitrum 官方桥（0 手续费直充）</button>' +
          '</div>' +
          '<div id="pp-an-resume"></div>' +
          '<div id="pp-an-prog"></div>';
        var swBtn = document.getElementById("pp-sw-arb");
        if (swBtn) {
          swBtn.onclick = function () {
            mode = "arb";
            m.querySelectorAll("[data-dm]").forEach(function (x) { x.classList.toggle("on", x.getAttribute("data-dm") === "arb"); });
            drawBody();
          };
        }
        var resElP = document.getElementById("pp-an-resume");
        if (step1P && resElP) {
          var rawDaiWei = String(step1P.daiWei || "").trim();
          var s1Dai = /^\d+$/.test(rawDaiWei) ? (Number(BigInt(rawDaiWei)) / 1e18) : 0;
          resElP.innerHTML =
            '<div class="pp-an-card ok"><b>ℹ️ 上一步卖出的 ' + (s1Dai > 0 ? (fUsd(s1Dai, 2) + ' ') : '') + 'DAI 仍在你的 Anubis 钱包中安全未动</b>' +
            '<span>因 Relay 暂停，暂不自动跨链，请直接在你的 Anubis 钱包查看 DAI 余额。</span>' +
            '<button type="button" class="ghost pp-btn-sm" id="pp-an-drop">我知道了</button></div>';
          var dBtn = document.getElementById("pp-an-drop");
          if (dBtn) dBtn.onclick = function () { saveLsJson(step1Key, null); resElP.innerHTML = ""; };
        }
        var progElP = document.getElementById("pp-an-prog");
        if (pendP && progElP) {
          var origReqId = String(pendP.requestId || "");
          var depCleared = false;
          var showOldDep = function (p, errNote) {
            if (!p || !progElP) { if (progElP) progElP.innerHTML = ""; return; }
            var idTag = origReqId ? ('（单号：' + A.esc(origReqId.slice(0, 12)) + '…）') : '';
            var stTxt = p.relayDone === "success"
              ? "🎉 历史订单已完成入账 Hyperliquid 合约账户。"
              : p.relayDone === "refund"
                ? "⚠️ 历史订单已触发退回至同地址 " + A.esc(p.bridgeChain === "bsc" ? "BSC" : "Polygon") + " 钱包（" + A.esc(p.bridgeToken || "") + "），请切换钱包核对余额。"
                : p.relayDone === "failure"
                  ? "⚠️ 历史订单执行失败" + idTag + "，请核对源链与目标链钱包余额；若未到账或未退回，请保留单号提交工单核查。"
                  : errNote
                    ? "⚠️ 暂无法读取 Relay 状态" + idTag + "，请核对钱包余额或稍后再试。"
                    : "⏳ 检测到暂停前提交的在途订单" + idTag + "，正在只读查询状态…";
            progElP.innerHTML =
              '<div class="pp-an-card"><b>📋 暂停前在途充值单状态</b><span>' + stTxt + '</span>' +
              '<button type="button" class="ghost pp-btn-sm" id="pp-an-pclr">清除记录</button></div>';
            var clr = document.getElementById("pp-an-pclr");
            if (clr) clr.onclick = function () { depCleared = true; saveLsJson(pendKey, null); showOldDep(null); };
          };
          showOldDep(pendP, false);
          if (!pendP.relayDone && origReqId) {
            apiGet("a=relay-status&id=" + encodeURIComponent(origReqId)).then(function (st) {
              if (depCleared || S.acct !== origAcct) return;
              var cur = loadLsJson(pendKey, 7 * 86400e3);
              if (!cur || String(cur.requestId || "") !== origReqId || cur.relayDone) return;
              if (st && (st.status === "success" || st.status === "refund" || st.status === "failure")) {
                cur.relayDone = st.status;
                saveLsJson(pendKey, cur);
                if (!m.hidden && mode === "anubis") showOldDep(cur, false);
                if (st.status === "success") refreshUser(true);
              } else if (!m.hidden && mode === "anubis") {
                showOldDep(cur, true);
              }
            }, function () {
              if (!depCleared && S.acct === origAcct && !m.hidden && mode === "anubis") {
                var cur = loadLsJson(pendKey, 7 * 86400e3);
                if (cur && String(cur.requestId || "") === origReqId) showOldDep(cur, true);
              }
            });
          }
        }
        return;
      }

      if (mode === "anubis") {
        var ao = getAnOpt();
        var step1 = S.acct ? loadLsJson(anubisStep1Key(S.acct), 2 * 3600e3) : null;
        var pend = S.acct ? loadLsJson(anubisPendKey(S.acct), 6 * 3600e3) : null;
        body.innerHTML =
          '<div class="pp-dchains pp-dchains-3">' + ANUBIS_OPTS.map(function (o) {
            return '<button type="button" data-ak="' + o.k + '" class="' + (o.k === anKey ? "on" : "") + '"><img class="pp-dico" src="/icons/tokens/' + o.k + '.png?v=3" alt="" width="20" height="20"><span>' + A.esc(o.sym) + '</span>' + (o.badge ? '<em>' + o.badge + '</em>' : '') + '</button>';
          }).join("") + '</div>' +
          '<div id="pp-an-resume"></div>' +
          '<div class="pp-fld"><div class="pp-fl-top"><label>充值数量（Anubis 链 ' + ao.sym + '）</label><span class="muted" id="pp-an-bal">余额读取中…</span></div>' +
            '<div class="pp-inp-w"><input id="pp-an-amt" inputmode="decimal" placeholder="' + (ao.k === "dai" ? "最低 15 DAI（建议 ≥ 20）" : "输入要卖出的 " + ao.sym + " 数量") + '"><span class="pp-unit">' + ao.sym + '</span></div>' +
            '<div class="pp-pcts">' + ao.quicks.map(function (v) { return '<button type="button" data-aq="' + v + '">' + v + '</button>'; }).join("") + '<button type="button" data-aq="max">最大</button></div></div>' +
          '<div class="pp-dquote" id="pp-an-quote">正在检查 Anubis 跨链与 OTC 买单深度…</div>' +
          '<p class="note" style="margin:0">' + (ao.k === "dai"
            ? '🔥 免切链、无需 POL / BNB：仅需 Anubis 链上签 1 次（留 0.05 DAI 当 Gas），通过 GaleBridge → Relay 专属地址约 30～45 秒直入你的 Hyperliquid 合约账户（含本站服务费 0.3%；若异常自动原路退回你同地址的 Polygon / BSC 钱包）。'
            : '🔥 全程留在 Anubis 链、0 卖税：① 调本站 OTC 批量扫单合约按最优买单卖成 DAI（1% OTC 费，避开 DEX 高卖税）；② 自动走 GaleBridge → Relay 直入你的 Hyperliquid 合约账户（含本站 0.3%，全程约 40～50 秒）。') + '</p>' +
          '<button type="button" class="pp-go pri" id="pp-an-go">' + (ao.k === "dai" ? "确认 Anubis DAI 一键直充" : "确认 OTC 卖出并直充合约账户") + '</button>' +
          '<p class="note" id="pp-an-st"></p>' +
          '<div id="pp-an-prog"></div>';

        body.querySelectorAll("[data-ak]").forEach(function (b) {
          b.onclick = function () { anKey = b.getAttribute("data-ak"); drawBody(); };
        });

        var inp = document.getElementById("pp-an-amt");
        var balEl = document.getElementById("pp-an-bal");
        var qEl = document.getElementById("pp-an-quote");
        var stEl = document.getElementById("pp-an-st");
        var goBtn = document.getElementById("pp-an-go");
        var progEl = document.getElementById("pp-an-prog");
        var resEl = document.getElementById("pp-an-resume");

        function sayAn(t, bad) { if (stEl) { stEl.className = "note" + (bad ? " down" : ""); stEl.textContent = t; } }

        function paintAnBal() {
          if (!balEl) return;
          if (!S.acct) { balEl.textContent = "连接钱包后显示余额"; return; }
          var v = anBal[ao.k];
          if (v === undefined) { balEl.textContent = "余额读取中…"; return; }
          balEl.textContent = "余额：" + weiToStr(v, ao.dec, ao.k === "ailgns" ? 4 : 2) + " " + ao.sym;
        }

        function calcAnQuote() {
          if (!qEl) return null;
          if (!galeInfo) { qEl.textContent = "⏳ 正在检查 GaleBridge 通道与池子深度…"; return null; }
          if (!galeInfo.ok) { qEl.innerHTML = '<span class="down">秒到跨链通道暂时不可用，请稍后再试或切换「多链一键充」</span>'; return null; }
          if (!galeLiq.ok) { qEl.innerHTML = '<span class="down">暂未读到目标链流动池余额，请稍后再试</span>'; return null; }

          var rawStr = String((inp && inp.value) || "").trim();
          var amtWei = toUnits(rawStr, ao.dec);
          if (!amtWei || amtWei <= 0n) {
            if (ao.k !== "dai" && anBooks[ao.k]) {
              var p0 = otcBuyPool(anBooks[ao.k], ao.dec, S.acct, ao.k);
              var depthDai = p0.reduce(function (t, x) { return t + Number(x.giveLeft) / 1e18; }, 0);
              var bestPx = p0[0] ? otcBuyPrice(p0[0], ao.dec) : 0;
              qEl.innerHTML = '当前 OTC 实时买单深度约 <b>' + fUsd(depthDai, 0) + ' DAI</b>' + (bestPx > 0 ? '（最优买价 <b>' + fPx(bestPx) + ' DAI</b>）' : '') + ' · 输入数量查看实到估算';
            } else {
              qEl.innerHTML = '通道正常（Polygon USDC 池 <b>' + fUsd(galeLiq.polyUsdc, 0) + '</b> · BSC USDT 池 <b>' + fUsd(galeLiq.bscUsdt, 0) + '</b>）· 输入数量查看实到估算';
            }
            return null;
          }

          var daiWei = amtWei, daiNum = Number(amtWei) / 1e18, otcPlan = null, otcPool = null;
          if (ao.k !== "dai") {
            if (!anBooks[ao.k]) { qEl.textContent = "⏳ 正在读取 OTC 实时买单盘口…"; return null; }
            otcPool = otcBuyPool(anBooks[ao.k], ao.dec, S.acct, ao.k);
            if (!otcPool.length) { qEl.innerHTML = '<span class="down">当前 OTC 暂无可吃买单，请稍后再试</span>'; return null; }
            otcPlan = otcPlanSell(otcPool, amtWei, ao.dec);
            if (!otcPlan.steps.length || otcPlan.netDai <= 0n) {
              qEl.innerHTML = '<span class="down">数量过小，不足 OTC 最小成交额（1 DAI）</span>';
              return null;
            }
            if (otcPlan.tok < amtWei * 99n / 100n) {
              qEl.innerHTML = '<span class="down">超出当前 OTC 买单深度，最多可立即卖出约 ' + weiToStr(otcPlan.tok, ao.dec, ao.k === "ailgns" ? 4 : 2) + ' ' + ao.sym + '（约 ' + weiToStr(otcPlan.netDai, 18, 2) + ' DAI）</span>';
              return null;
            }
            daiWei = otcPlan.netDai;
            daiNum = Number(daiWei) / 1e18;
          }

          var gLim = (galeInfo.lim && galeInfo.lim.DAI) || [10, 50000];
          var minD = Math.max(ANUBIS_MIN_DAI, Number(gLim[0]) || 10);
          var maxD = Number(gLim[1]) || 50000;
          if (daiNum < minD) {
            qEl.innerHTML = '<span class="down">折合需至少 <b>' + minD + ' DAI</b>（当前约 ' + fUsd(daiNum, 2) + ' DAI），扣除跨链费后才够合约开仓</span>';
            return null;
          }
          if (daiNum > maxD) {
            qEl.innerHTML = '<span class="down">单笔跨链上限 ' + fUsd(maxD, 0) + ' DAI，请分批充值</span>';
            return null;
          }
          var route = pickBridgeRoute(daiNum);
          if (!route) {
            qEl.innerHTML = '<span class="down">GaleBridge 目标池当前余额不足此笔金额，请调小数量</span>';
            return null;
          }
          var galeFee = daiNum * 0.0033 + route.fix;
          var afterGale = Math.max(0, daiNum - galeFee);
          var siteFee = afterGale * 0.003;
          var estOut = Math.max(0, afterGale - route.relayEst - siteFee);
          if (estOut < 5) {
            qEl.innerHTML = '<span class="down">扣费后预计不足 5 USDC，建议单笔 ≥ 20 DAI</span>';
            return null;
          }

          if (ao.k === "dai") {
            qEl.innerHTML =
              '<div><span>预计实到合约账户</span> <b>≈ ' + fUsd(estOut, 2) + ' USDC</b> · <span>路径</span>：Anubis → ' + route.label + ' → Hyperliquid</div>' +
              '<small class="muted">含 GaleBridge 约 $' + fUsd(galeFee, 2) + ' · Relay 约 $' + fUsd(route.relayEst, 2) + ' · 本站 0.3%（约 $' + fUsd(siteFee, 3) + '）· 约 30～45 秒</small>';
          } else {
            qEl.innerHTML =
              '<div><span>① OTC 卖出得</span> <b>≈ ' + fUsd(daiNum, 2) + ' DAI</b>（均价 ' + fPx(otcPlan.avg) + ' · 含 1% OTC 费）</div>' +
              '<div><span>② 跨链实到合约账户</span> <b>≈ ' + fUsd(estOut, 2) + ' USDC</b>（' + route.label + ' · 含本站 0.3%）</div>';
          }
          return { amtWei: amtWei, daiWei: daiWei, daiNum: daiNum, route: route, afterGale: afterGale, estOut: estOut, otcPlan: otcPlan, otcPool: otcPool };
        }

        function paintAnProg(p) {
          if (!progEl) return;
          if (!p) { progEl.innerHTML = ""; return; }
          var sec = Math.floor((Date.now() - p.t) / 1000);
          if (p.relayDone === "success") {
            progEl.innerHTML =
              '<div class="pp-an-card ok"><b>🎉 充值已到账 Hyperliquid 合约账户！</b>' +
              '<span>预计到账 ≈ ' + fUsd(p.outEst, 2) + ' USDC，可直接开始做多 / 做空。</span>' +
              '<button type="button" class="ghost pp-btn-sm" id="pp-an-pclr">知道了</button></div>';
            var clr = document.getElementById("pp-an-pclr");
            if (clr) clr.onclick = function () { saveLsJson(anubisPendKey(S.acct), null); paintAnProg(null); };
            return;
          }
          if (p.relayDone === "refund" || p.relayDone === "failure") {
            progEl.innerHTML =
              '<div class="pp-an-card bad"><b>⚠️ 跨链入账未完成，资金已自动退回</b>' +
              '<span>Relay 已将中转资金原路退回至你同地址的 <b>' + A.esc(p.bridgeChain === "bsc" ? "BSC" : "Polygon") + '</b> 钱包（' + A.esc(p.bridgeToken) + '），请切换查看钱包余额。</span>' +
              '<button type="button" class="ghost pp-btn-sm" id="pp-an-pclr">清除记录</button></div>';
            var clr2 = document.getElementById("pp-an-pclr");
            if (clr2) clr2.onclick = function () { saveLsJson(anubisPendKey(S.acct), null); paintAnProg(null); };
            return;
          }
          var s1 = p.galeTx ? "✅ 第 1/2 步：GaleBridge 已到账 " + A.esc(p.bridgeToken) + "（" + A.esc(p.galeGot || "") + "）" : "⏳ 第 1/2 步：等待 GaleBridge 跨链至 " + A.esc(p.bridgeChain === "bsc" ? "BSC" : "Polygon") + "（约 20 秒）…";
          var s2 = p.galeTx ? "⏳ 第 2/2 步：Relay 正在自动入账 Hyperliquid 合约账户（约 10 秒）…" : "⏸ 第 2/2 步：到账后自动触发 Relay 入账 Hyperliquid";
          progEl.innerHTML =
            '<div class="pp-an-card"><b>⏳ 正在自动充值至 Hyperliquid（已等 ' + sec + ' 秒）</b>' +
            '<span>' + s1 + '</span><span>' + s2 + '</span>' +
            '<small class="muted">可安心关闭弹窗，稍后回来自动续查进度</small></div>';
        }

        function trackAnPend(p) {
          clearTimeout(anPollTimer);
          if (!p || !S.acct || p.relayDone) return;
          paintAnProg(p);
          function tick() {
            if (m.hidden || !S.acct) return;
            var cur = loadLsJson(anubisPendKey(S.acct), 6 * 3600e3);
            if (!cur || cur.h !== p.h || cur.relayDone) return;
            var p1 = cur.galeTx ? Promise.resolve(null) : W.rpcOn(cur.bridgeChain, "eth_getLogs", [{
              address: GALE_DEST,
              topics: [GALE_PAY_TOPIC, null, "0x" + padAddr(cur.bridgeTokenAddr), "0x" + padAddr(cur.depositAddress)],
              fromBlock: cur.startBlock ? "0x" + Number(cur.startBlock).toString(16) : "latest",
              toBlock: "latest"
            }]).then(function (logs) {
              if (logs && logs.length) {
                var lg = logs[logs.length - 1];
                cur.galeTx = lg.transactionHash;
                cur.galeGot = weiToStr(BigInt(lg.data || "0x0"), cur.bridgeDec || 6, 2);
                saveLsJson(anubisPendKey(S.acct), cur);
              }
            }, function () {});
            var p2 = cur.requestId ? apiGet("a=relay-status&id=" + encodeURIComponent(cur.requestId)).then(function (st) {
              if (st && (st.status === "success" || st.status === "refund" || st.status === "failure")) {
                cur.relayDone = st.status;
                saveLsJson(anubisPendKey(S.acct), cur);
                if (st.status === "success") refreshUser(true);
              }
            }, function () {}) : Promise.resolve();
            Promise.all([p1, p2]).then(function () {
              paintAnProg(cur);
              if (!cur.relayDone) anPollTimer = setTimeout(tick, Date.now() - cur.t < 180000 ? 3500 : 12000);
            });
          }
          anPollTimer = setTimeout(tick, 2500);
        }

        // 执行 Anubis DAI → GaleBridge → Relay 专属地址 → Hyperliquid（供 DAI 1步直充 & AiLGNS/LGNS 第2步共用）
        function execAnubisDaiBridge(eth, acct, daiWei) {
          var daiNum = Number(daiWei) / 1e18;
          sayAn("正在复核跨链深度与专属收款通道…");
          return Promise.all([
            fetch("/api/gale").then(function (r) { return r.json(); }),
            W.rpcOn("anubis", "eth_getBalance", [acct, "latest"]).then(function (h) { return BigInt(h || "0x0"); }),
            W.rpcOn("polygon", "eth_call", [{ to: POLY_USDC, data: SEL_BAL + padAddr(GALE_DEST) }, "latest"]).then(function (h) { return Number(BigInt(h || "0x0")) / 1e6; }),
            W.rpcOn("bsc", "eth_call", [{ to: BSC_USDT, data: SEL_BAL + padAddr(GALE_DEST) }, "latest"]).then(function (h) { return Number(BigInt(h || "0x0")) / 1e18; })
          ]).then(function (arr) {
            galeInfo = arr[0];
            var curDaiBal = arr[1];
            galeLiq = { polyUsdc: arr[2], bscUsdt: arr[3], ok: true };
            if (!galeInfo || !galeInfo.ok) throw new Error("GaleBridge 秒到通道暂时不可用，请稍后再试");
            if (curDaiBal < daiWei + ANUBIS_GAS_KEEP) throw new Error("Anubis 链 DAI 余额不足（需额外留 0.05 DAI 付 Gas）");
            var route = pickBridgeRoute(daiNum);
            if (!route) throw new Error("目标链流动池深度不足，请调小数量");
            var estBridgeOut = Math.max(10, daiNum * (1 - 0.0033) - route.fix);
            sayAn("正在向 Relay 申请绑定你账户的专属中转地址…");
            return apiPost("a=relay-dep-addr", {
              recipient: acct,
              bridgeChain: route.chain,
              bridgeToken: route.token,
              amount: estBridgeOut.toFixed(2)
            }).then(function (rq) {
              var depData = buildGaleDepositData(daiWei, route.chainId, rq.depositAddress, route.addr);
              return ensureErc20Approve(eth, acct, "anubis", ANUBIS_DAI, GALE_ANUBIS, daiWei, "DAI", sayAn).then(function () {
                sayAn("正在链上模拟校验跨链交易…");
                return W.rpcOn("anubis", "eth_call", [{ from: acct, to: GALE_ANUBIS, data: depData }, "latest"]).catch(function () {
                  throw new Error("跨链预模拟未通过，为了安全未发出交易，请稍后再试");
                });
              }).then(function () {
                return W.rpcOn(route.chain, "eth_blockNumber", []).then(function (h) { return parseInt(h, 16); }, function () { return 0; });
              }).then(function (startBlk) {
                sayAn("请在钱包确认发起跨链（预计实到 ≈ " + fUsd(rq.outFormatted, 2) + " USDC）…");
                return WS.ask(eth, { method: "eth_sendTransaction", params: [{ from: acct, to: GALE_ANUBIS, data: depData }] }).then(function (txh) {
                  sayAn("跨链交易已广播，等待 Anubis 链确认…");
                  return W.waitOn("anubis", txh).then(function () {
                    saveLsJson(anubisStep1Key(acct), null);
                    var pRec = {
                      h: txh,
                      requestId: rq.requestId,
                      depositAddress: rq.depositAddress,
                      bridgeChain: route.chain,
                      bridgeToken: route.token,
                      bridgeTokenAddr: route.addr,
                      bridgeDec: route.dec,
                      startBlock: startBlk,
                      outEst: Number(rq.outFormatted || 0),
                      t: Date.now()
                    };
                    saveLsJson(anubisPendKey(acct), pRec);
                    sayAn("✅ Anubis 链已确认！正在全自动跨链入账 Hyperliquid（约 30～45 秒）…");
                    if (resEl) resEl.innerHTML = "";
                    trackAnPend(pRec);
                  });
                });
              });
            });
          });
        }

        // 若有未完成的 Step 1（已卖成 DAI 尚未跨链），展示一键续充条
        if (step1 && resEl) {
          var step1DaiNum = Number(BigInt(step1.daiWei || "0")) / 1e18;
          resEl.innerHTML =
            '<div class="pp-an-card ok"><b>✅ 上一步已卖出 ' + A.esc(step1.sym || "") + '，到账 ' + fUsd(step1DaiNum, 2) + ' DAI</b>' +
            '<div class="pp-an-racts"><button type="button" class="pri pp-btn-sm" id="pp-an-cont">继续第 2 步直充合约</button>' +
            '<button type="button" class="ghost pp-btn-sm" id="pp-an-drop">留着 DAI 不充</button></div></div>';
          document.getElementById("pp-an-drop").onclick = function () { saveLsJson(anubisStep1Key(S.acct), null); resEl.innerHTML = ""; };
          document.getElementById("pp-an-cont").onclick = function () {
            var cb = this; cb.disabled = true; goBtn.disabled = true;
            readyWallet().then(function (r) {
              return W.switchTo(r.eth, "anubis").then(function () {
                return execAnubisDaiBridge(r.eth, r.acct, BigInt(step1.daiWei));
              });
            }).catch(function (e) { sayAn(niceHlErr(e && e.message), true); cb.disabled = false; goBtn.disabled = false; });
          };
        }
        if (pend) trackAnPend(pend);

        // 并行加载：余额 + /api/gale + Polygon USDC & BSC USDT 流动池 + OTC 盘口
        function initAnubisData() {
          var tasks = [];
          if (!galeInfo) {
            tasks.push(fetch("/api/gale").then(function (r) { return r.json(); }).then(function (j) { galeInfo = j; }, function () { galeInfo = { ok: false }; }));
          }
          if (!galeLiq.ok) {
            tasks.push(Promise.all([
              W.rpcOn("polygon", "eth_call", [{ to: POLY_USDC, data: SEL_BAL + padAddr(GALE_DEST) }, "latest"]).then(function (h) { return Number(BigInt(h || "0x0")) / 1e6; }),
              W.rpcOn("bsc", "eth_call", [{ to: BSC_USDT, data: SEL_BAL + padAddr(GALE_DEST) }, "latest"]).then(function (h) { return Number(BigInt(h || "0x0")) / 1e18; })
            ]).then(function (r) { galeLiq = { polyUsdc: r[0], bscUsdt: r[1], ok: true }; }, function () { galeLiq.ok = false; }));
          }
          if (ao.k !== "dai" && !anBooks[ao.k]) {
            tasks.push(fetch("/api/book?m=" + ao.k).then(function (r) { return r.json(); }).then(function (j) { anBooks[ao.k] = j; }, function () {}));
          }
          if (S.acct) {
            tasks.push(Promise.all([
              W.rpcOn("anubis", "eth_getBalance", [S.acct, "latest"]).then(function (h) { anBal.dai = BigInt(h || "0x0"); }),
              W.rpcOn("anubis", "eth_call", [{ to: ANUBIS_AILGNS, data: SEL_BAL + padAddr(S.acct) }, "latest"]).then(function (h) { anBal.ailgns = BigInt(h || "0x0"); }),
              W.rpcOn("anubis", "eth_call", [{ to: ANUBIS_LGNS, data: SEL_BAL + padAddr(S.acct) }, "latest"]).then(function (h) { anBal.lgns = BigInt(h || "0x0"); })
            ]).catch(function () {}));
          }
          Promise.all(tasks).then(function () { paintAnBal(); calcAnQuote(); });
        }
        paintAnBal();
        initAnubisData();

        inp.oninput = function () {
          var v = inp.value.replace(/[^\d.]/g, "");
          if (inp.value !== v) inp.value = v;
          calcAnQuote();
        };
        body.querySelectorAll("[data-aq]").forEach(function (b) {
          b.onclick = function () {
            var v = b.getAttribute("data-aq");
            if (v === "max") {
              if (!S.acct || anBal[ao.k] === undefined) { sayAn("请先连接钱包读取余额", true); return; }
              var bv = anBal[ao.k];
              if (ao.native) bv = bv > ANUBIS_GAS_KEEP ? bv - ANUBIS_GAS_KEEP : 0n;
              if (bv <= 0n) { sayAn("Anubis 链 " + ao.sym + " 可用余额不足", true); return; }
              inp.value = weiToStr(bv, ao.dec, ao.k === "ailgns" ? 4 : 2);
            } else {
              inp.value = v;
            }
            calcAnQuote();
          };
        });

        goBtn.onclick = function () {
          var q = calcAnQuote();
          if (!q) { sayAn("请先输入满足最低限额的充值数量", true); return; }
          goBtn.disabled = true;
          readyWallet().then(function (r) {
            sayAn("正在切换钱包到 Anubis 网络…");
            return W.switchTo(r.eth, "anubis").then(function () {
              if (ao.k === "dai") {
                return execAnubisDaiBridge(r.eth, r.acct, q.daiWei);
              }
              // AiLGNS / LGNS 第 1 步：实时拉最新 OTC 买单 → 批量扫单卖出换 DAI
              sayAn("第 1/2 步：正在拉取最新 OTC 买单盘口…");
              return Promise.all([
                fetch("/api/book?m=" + ao.k + "&fresh=1").then(function (x) { return x.json(); }),
                W.rpcOn("anubis", "eth_getBalance", [r.acct, "latest"]).then(function (h) { return BigInt(h || "0x0"); }),
                W.rpcOn("anubis", "eth_call", [{ to: ao.addr, data: SEL_BAL + padAddr(r.acct) }, "latest"]).then(function (h) { return BigInt(h || "0x0"); })
              ]).then(function (res) {
                var bk = res[0], daiGasBal = res[1], tokBal = res[2];
                anBooks[ao.k] = bk;
                if (daiGasBal < ANUBIS_GAS_KEEP) throw new Error("Anubis 链需要至少 0.05 DAI 付 Gas，请先留一点 DAI");
                if (tokBal < q.amtWei) throw new Error("钱包内 " + ao.sym + " 余额不足");
                var pool = otcBuyPool(bk, ao.dec, r.acct, ao.k);
                var plan = otcPlanSell(pool, q.amtWei, ao.dec);
                if (!plan.steps.length || Number(plan.netDai) / 1e18 < ANUBIS_MIN_DAI) {
                  throw new Error("当前 OTC 买单可卖出金额不足 " + ANUBIS_MIN_DAI + " DAI，请稍后再试");
                }
                var sw = buildSweepSellData(ao.otc, plan, pool, ao.dec);
                return ensureErc20Approve(r.eth, r.acct, "anubis", ao.addr, OTC_ROUTER, sw.maxPay, ao.sym, sayAn).then(function () {
                  sayAn("第 1/2 步：正在校验 OTC 扫单交易…");
                  return W.rpcOn("anubis", "eth_call", [{ from: r.acct, to: OTC_ROUTER, data: sw.data }, "latest"]).catch(function () {
                    throw new Error("OTC 盘口刚有变动，请重新点击确认获取最新买单");
                  });
                }).then(function () {
                  sayAn("第 1/2 步：请在钱包确认 OTC 卖出 " + weiToStr(sw.maxPay, ao.dec, ao.k === "ailgns" ? 4 : 2) + " " + ao.sym + "（约得 " + weiToStr(plan.netDai, 18, 2) + " DAI）…");
                  return WS.ask(r.eth, { method: "eth_sendTransaction", params: [{ from: r.acct, to: OTC_ROUTER, data: sw.data }] });
                }).then(function (txh) {
                  sayAn("第 1/2 步已广播，等待 Anubis 链确认…");
                  return W.waitOn("anubis", txh);
                }).then(function (rc) {
                  var lg = (rc && rc.logs || []).filter(function (l) {
                    return String(l.address || "").toLowerCase() === OTC_ROUTER && l.topics && l.topics[0] === SWEPT_TOPIC;
                  })[0];
                  var gotDaiWei = lg ? BigInt("0x" + lg.data.slice(2 + 3 * 64, 2 + 4 * 64)) : plan.netDai;
                  if (gotDaiWei <= 0n) throw new Error("未读到 OTC 卖出到账金额，请先查看钱包 DAI 余额");
                  saveLsJson(anubisStep1Key(r.acct), { daiWei: gotDaiWei.toString(), sym: ao.sym, tx: rc.transactionHash, t: Date.now() });
                  sayAn("✅ 第 1/2 步成功！已得 " + weiToStr(gotDaiWei, 18, 2) + " DAI，正在衔接第 2/2 步跨链直充…");
                  return execAnubisDaiBridge(r.eth, r.acct, gotDaiWei);
                });
              });
            });
          }).then(function () {
            goBtn.disabled = false;
          }, function (e) {
            sayAn(niceHlErr(e && e.message), true);
            goBtn.disabled = false;
          });
        };
      } else if (mode === "relay") {
        var opt = getOpt();
        var minA = opt.min || 5;
        body.innerHTML =
          '<div class="pp-dchains">' + DEP_OPTS.map(function (o) {
            var ico = '<span class="pp-dico-w"><img class="pp-dico" src="/icons/tokens/' + o.token.toLowerCase() + '.png?v=3" alt="" width="20" height="20"><img class="pp-dch" src="/icons/tokens/chain-' + o.chain + '.png?v=3" alt="" width="11" height="11"></span>';
            return '<button type="button" data-dk="' + o.k + '" class="' + (o.k === pickKey ? "on" : "") + '">' + ico + '<span>' + A.esc(o.label) + '</span>' + (o.badge ? '<em>' + o.badge + '</em>' : '') + '</button>';
          }).join("") + '</div>' +
          '<div class="pp-fld"><div class="pp-fl-top"><label>充值数量（' + opt.token + '）</label><span class="muted" id="pp-dbal">余额读取中…</span></div>' +
            '<div class="pp-inp-w"><input id="pp-damt" inputmode="decimal" placeholder="最低 ' + minA + ' ' + opt.token + '"><span class="pp-unit">' + opt.token + '</span></div>' +
            '<div class="pp-pcts">' + (opt.quicks || ["20", "50", "100"]).map(function (v) { return '<button type="button" data-da="' + v + '">' + v + '</button>'; }).join("") + '<button type="button" data-da="max">最大</button></div></div>' +
          '<div class="pp-dquote" id="pp-dquote">输入数量后自动获取 Relay 秒到报价（无需 Arbitrum ETH，含本站 0.3%）</div>' +
          '<p class="note" style="margin:0">⚡ 仅需本链一点 <b>' + opt.gas + '</b> 付 Gas，10～30 秒自动到账 Hyperliquid 合约账户（统一含本站服务费 0.3%；首次开户协议会扣 1 USDC 激活费）。</p>' +
          '<button type="button" class="pp-go pri" id="pp-dgo">确认一键充值</button><p class="note" id="pp-dst"></p>';

        body.querySelectorAll("[data-dk]").forEach(function (b) {
          b.onclick = function () { pickKey = b.getAttribute("data-dk"); balNum = null; curQuote = null; drawBody(); };
        });
        var inp = document.getElementById("pp-damt"), qEl = document.getElementById("pp-dquote"), stEl = document.getElementById("pp-dst"), balEl = document.getElementById("pp-dbal");
        function sayD(t, bad) { stEl.className = "note" + (bad ? " down" : ""); stEl.textContent = t; }
        function loadBal() {
          if (!S.acct) { balEl.textContent = "连接钱包后显示余额"; return; }
          W.rpcOn(opt.chain, "eth_call", [{ to: opt.addr, data: SEL_BAL + padAddr(S.acct) }, "latest"]).then(function (h) {
            balNum = fromUnits(BigInt(h || "0x0"), opt.dec, 2);
            balEl.textContent = "余额：" + fUsd(balNum, 2) + " " + opt.token;
          }, function () { balEl.textContent = "余额读取失败"; });
        }
        loadBal();
        function fetchQuote() {
          curQuote = null;
          var amt = parseFloat(inp.value || "0");
          if (!(amt >= minA)) { qEl.innerHTML = amt > 0 ? '<span class="down">单笔最少充值 ' + minA + ' ' + opt.token + '</span>' : '输入数量后自动获取 Relay 秒到报价（无需 Arbitrum ETH，含本站 0.3%）'; return; }
          if (!S.acct) { qEl.textContent = "点击下方按钮连接钱包后自动报价"; return; }
          qEl.textContent = "⏳ 正在获取实时直充报价…";
          apiPost("a=relay-quote", { user: S.acct, chain: opt.chain, token: opt.token, amount: String(amt) }).then(function (q) {
            curQuote = q;
            qEl.innerHTML = '预计实到合约账户 <b>' + fUsd(q.outFormatted, 2) + ' USDC</b> · 耗时约 <b>' + Math.max(5, q.timeSec) + ' 秒</b> · 跨链/服务费约 $' + fUsd(q.feeUsd, 2) + '（含本站 0.3%）';
          }, function (e) {
            qEl.innerHTML = '<span class="down">' + A.esc((e && e.message) || "报价获取失败") + '</span>';
          });
        }
        inp.oninput = function () { clearTimeout(quoteTimer); quoteTimer = setTimeout(fetchQuote, 420); };
        body.querySelectorAll("[data-da]").forEach(function (b) {
          b.onclick = function () {
            var v = b.getAttribute("data-da");
            if (v === "max") { if (balNum && balNum >= minA) inp.value = String(balNum); else { sayD("当前链 " + opt.token + " 余额不足 " + minA, true); return; } }
            else inp.value = v;
            fetchQuote();
          };
        });
        document.getElementById("pp-dgo").onclick = function () {
          var btn = this;
          btn.disabled = true;
          readyWallet().then(function (r) {
            var amt = parseFloat(inp.value || "0");
            if (!(amt >= minA)) throw new Error("请输入至少 " + minA + " " + opt.token);
            sayD("正在获取最新直充交易数据…");
            return apiPost("a=relay-quote", { user: r.acct, chain: opt.chain, token: opt.token, amount: String(amt) }).then(function (q) {
              curQuote = q;
              sayD("正在切换钱包到 " + opt.label.split("·")[0].trim() + " 网络…");
              return W.switchTo(r.eth, opt.chain).then(function () {
                return q.steps.reduce(function (pr, step, idx) {
                  return pr.then(function () {
                    sayD(step.id === "approve" ? "第 1/" + q.steps.length + " 步：请在钱包确认授权 " + opt.token + "…" : "第 " + (idx + 1) + "/" + q.steps.length + " 步：请在钱包确认发起直充…");
                    var tx = { from: r.acct, to: step.to, data: step.data, value: "0x" + BigInt(step.value || "0").toString(16) };
                    return WS.ask(r.eth, { method: "eth_sendTransaction", params: [tx] }).then(function (txh) {
                      sayD("交易已广播，等待链上确认…");
                      return W.waitOn(opt.chain, txh);
                    });
                  });
                }, Promise.resolve()).then(function () { return q; });
              });
            });
          }).then(function (q) {
            sayD("✅ 源链已确认！正在自动到账 Hyperliquid 合约账户（通常 10～30 秒）…");
            var tries = 0;
            function poll() {
              if (m.hidden || tries++ > 30) { refreshUser(true); return; }
              apiGet("a=relay-status&id=" + encodeURIComponent(q.requestId)).then(function (st) {
                if (st.status === "success") {
                  sayD("🎉 充值已到账 Hyperliquid 合约账户！可以开始开单了");
                  refreshUser(true);
                  setTimeout(function () { m.hidden = true; }, 1600);
                } else if (st.status === "failure" || st.status === "refund") {
                  sayD("跨链未完成已自动原路退回，请查看钱包余额", true);
                  btn.disabled = false;
                } else {
                  setTimeout(poll, 2500);
                }
              }, function () { setTimeout(poll, 3000); });
            }
            if (q.requestId) setTimeout(poll, 2500);
            else refreshUser(true);
          }, function (e) {
            sayD(niceHlErr(e && e.message), true);
            btn.disabled = false;
          });
        };
      } else {
        // Arbitrum 0 费官方桥直充
        body.innerHTML =
          '<div class="pp-fld"><div class="pp-fl-top"><label>充值金额（Arbitrum 原生 USDC）</label><span class="muted" id="pp-abal">余额读取中…</span></div>' +
            '<div class="pp-inp-w"><input id="pp-aamt" inputmode="decimal" placeholder="最低 5 USDC（0 手续费）"><span class="pp-unit">USDC</span></div>' +
            '<div class="pp-pcts"><button type="button" data-aa="10">10</button><button type="button" data-aa="50">50</button><button type="button" data-aa="100">100</button><button type="button" data-aa="max">最大</button></div></div>' +
          '<p class="note down" style="margin:0">⚠️ 官方桥硬规则：单笔必须 <b>≥ 5 USDC</b>（低于 5 USDC 不会入账！），需钱包里有少量 Arbitrum ETH 付 Gas，约 1 分钟 0 手续费到账。</p>' +
          '<button type="button" class="pp-go pri" id="pp-ago">确认 0 费直充（Arbitrum 官方桥）</button><p class="note" id="pp-ast"></p>';

        var aInp = document.getElementById("pp-aamt"), aSt = document.getElementById("pp-ast"), aBal = document.getElementById("pp-abal"), arbBal = null;
        function sayA(t, bad) { aSt.className = "note" + (bad ? " down" : ""); aSt.textContent = t; }
        if (S.acct) {
          W.rpcOn("arbitrum", "eth_call", [{ to: ARB_USDC, data: SEL_BAL + padAddr(S.acct) }, "latest"]).then(function (h) {
            arbBal = fromUnits(BigInt(h || "0x0"), 6, 2);
            aBal.textContent = "余额：" + fUsd(arbBal, 2) + " USDC";
          }, function () { aBal.textContent = "余额读取失败"; });
        } else aBal.textContent = "连接钱包后显示余额";
        body.querySelectorAll("[data-aa]").forEach(function (b) {
          b.onclick = function () {
            var v = b.getAttribute("data-aa");
            if (v === "max") { if (arbBal && arbBal >= 5) aInp.value = String(arbBal); else sayA("Arbitrum USDC 余额不足 5", true); }
            else aInp.value = v;
          };
        });
        document.getElementById("pp-ago").onclick = function () {
          var btn = this;
          btn.disabled = true;
          readyWallet().then(function (r) {
            var amt = parseFloat(aInp.value || "0");
            if (!(amt >= 5)) throw new Error("官方桥最低充值 5 USDC（低于 5 USDC 不会入账）");
            var u = toUnits(String(amt), 6);
            if (!u || u < 5000000n) throw new Error("最低 5 USDC");
            sayA("正在切换钱包到 Arbitrum 网络…");
            return W.switchTo(r.eth, "arbitrum").then(function () {
              sayA("请在钱包确认转入 Hyperliquid 官方桥（0 手续费）…");
              var data = SEL_XFER + padAddr(HL_BRIDGE2) + pad64(u);
              return WS.ask(r.eth, { method: "eth_sendTransaction", params: [{ from: r.acct, to: ARB_USDC, data: data }] });
            }).then(function (txh) {
              sayA("交易已广播，等待 Arbitrum 确认…");
              return W.waitOn("arbitrum", txh);
            });
          }).then(function () {
            sayA("✅ 已转入官方桥！约 30～60 秒自动到账 Hyperliquid 合约账户");
            setTimeout(function () { refreshUser(true); }, 8000);
            setTimeout(function () { refreshUser(true); }, 25000);
          }, function (e) {
            sayA(niceHlErr(e && e.message), true);
            btn.disabled = false;
          });
        };
      }
    }

    m.querySelectorAll("[data-dm]").forEach(function (b) {
      b.onclick = function () {
        mode = b.getAttribute("data-dm");
        m.querySelectorAll("[data-dm]").forEach(function (x) { x.classList.toggle("on", x === b); });
        drawBody();
      };
    });
    drawBody();
  }

  // ---------- 📤 提现弹窗（🔥 直提 Anubis DAI 约 25 秒 · ⚡ BSC/Polygon USDT 约 5 秒 · 💎 Arbitrum 官方 USDC，全程 0 Gas）----------
  var RELAY_AUTH_CHAINS = { 1: 1, 137: 1, 56: 1, 42161: 1, 8453: 1 };
  function anubisWdPendKey(acct) { return "ail:perp:anwd:" + String(acct || "").toLowerCase(); }
  function normSigHex(sigHex) {
    var h = String(sigHex || "").trim().replace(/^0x/i, "");
    if (!/^[0-9a-f]{130}$/i.test(h)) throw new Error("钱包返回签名格式异常，请重试");
    var v = parseInt(h.slice(128, 130), 16);
    if (v < 27) v += 27;
    return "0x" + h.slice(0, 128).toLowerCase() + (v < 16 ? "0" : "") + v.toString(16);
  }
  function buildRelayAuthTypedData(authSign, chainIdNum) {
    var dom = authSign.domain || {};
    var pt = String(authSign.primaryType || "NonceMapping");
    var t = {
      EIP712Domain: [
        { name: "name", type: "string" },
        { name: "version", type: "string" },
        { name: "chainId", type: "uint256" },
        { name: "verifyingContract", type: "address" }
      ]
    };
    t[pt] = (authSign.types && authSign.types[pt]) || [];
    var msg = Object.assign({}, authSign.value || {});
    if (msg.nonce !== undefined && msg.nonce !== null) msg.nonce = String(msg.nonce);
    return {
      domain: {
        name: String(dom.name || "RelayNonceMapping"),
        version: String(dom.version || "2"),
        chainId: Number(chainIdNum || dom.chainId || 1),
        verifyingContract: String(dom.verifyingContract || "0x0000000000000000000000000000000000000000")
      },
      types: t,
      primaryType: pt,
      message: msg
    };
  }
  function openWithdrawModal() {
    var wd = S.user ? S.user.withdrawable : 0;
    var mode = RELAY_PAUSED ? "arb" : "anubis", fastKey = "poly_usdt", galeInfo = null, galeAnDai = null, wdTimer = 0, qTimer = 0;
    var FAST_WD_OPTS = [
      { k: "poly_usdt", chain: "polygon", label: "Polygon · USDT", token: "USDT", badge: "约 5 秒" },
      { k: "bsc_usdt",  chain: "bsc",     label: "BSC · USDT",     token: "USDT", badge: "约 5 秒" }
    ];
    var wdTabsHtml = RELAY_PAUSED
      ? ('<button type="button" data-wm="arb" class="on">💎 Arb 官方桥</button>' +
         '<button type="button" data-wm="anubis">🔥 提 Anubis（暂停）</button>' +
         '<button type="button" data-wm="fast">⚡ 提 BSC/Pol（暂停）</button>')
      : ('<button type="button" data-wm="anubis" class="on">🔥 提 Anubis DAI</button>' +
         '<button type="button" data-wm="fast">⚡ 提 BSC / Pol</button>' +
         '<button type="button" data-wm="arb">💎 Arb 官方桥</button>');
    var m = showModal(
      '<div class="card-head"><h2>📤 提现 USDC 回钱包</h2><button type="button" class="ghost" data-close style="padding:4px 12px">关闭</button></div>' +
      '<div class="pp-dtabs pp-dtabs-3">' + wdTabsHtml + '</div>' +
      '<div id="pp-wbody"></div>'
    );
    var origClose = m.onclick;
    m.onclick = function (e) {
      if (e.target === m || e.target.closest("[data-close]")) { clearTimeout(wdTimer); clearTimeout(qTimer); }
      if (origClose) origClose(e);
    };

    // 共用 0 Gas Relay 快提执行器（签 1 次 RelayNonceMapping + 签 1 次 Hyperliquid SendAsset）
    function execRelayWithdraw(target, amtStr, sayFn, onSubmitted) {
      return readyWallet().then(function (r) {
        sayFn("正在获取实时快提报价与安全校验…");
        var blkP = target === "anubis_dai"
          ? W.rpcOn("anubis", "eth_blockNumber", []).then(function (h) { return parseInt(h, 16); }, function () { return 0; })
          : Promise.resolve(0);
        return Promise.all([
          apiPost("a=relay-wd-quote", { user: r.acct, target: target, amount: amtStr }),
          blkP
        ]).then(function (pair) {
          var q = pair[0], startBlk = pair[1];
          // 智能选择签名链：已在 Polygon/BSC/Arbitrum/Base/Ethereum 直接免切链签；若在 Anubis 等非 Relay 链则自动切到 Polygon（或以太坊）
          sayFn("第 1/2 步：请在钱包确认授权快提订单（0 Gas，不扣币）…");
          return WS.ask(r.eth, { method: "eth_chainId" }).catch(function () { return "0x0"; }).then(function (cidHex) {
            var curCid = parseInt(cidHex, 16) || 0;
            if (RELAY_AUTH_CHAINS[curCid]) return curCid;
            return W.switchTo(r.eth, "polygon").catch(function () {
              return W.switchTo(r.eth, "ethereum");
            }).catch(function () { return null; }).then(function () {
              return WS.ask(r.eth, { method: "eth_chainId" }).catch(function () { return "0x0"; }).then(function (h2) {
                var c2 = parseInt(h2, 16) || 0;
                if (!RELAY_AUTH_CHAINS[c2]) throw new Error("请先在钱包里切到 Polygon 或以太坊主网后再签（0 Gas，切完点按钮继续）");
                return c2;
              });
            });
          }).then(function (useCid) {
            var td1 = buildRelayAuthTypedData(q.authSign, useCid);
            return WS.ask(r.eth, { method: "eth_signTypedData_v4", params: [r.acct, JSON.stringify(td1)] }).then(function (sigHex1) {
              sayFn("正在提交快提授权…");
              var body1 = Object.assign({}, q.authBody, { signatureChainId: useCid });
              return apiPost("a=relay-auth", { signature: normSigHex(sigHex1), body: body1 });
            });
          }).then(function () {
            sayFn("第 2/2 步：请在钱包签名确认发出 " + q.inFormatted + " USDC（0 Gas）…");
            return signTyped(r.eth, r.acct, function (cid) {
              return window.AIL_HL.buildSendAssetTypedData(cid, q.sendParams, q.sendTypes, q.sendPrimary);
            });
          }).then(function (res2) {
            sayFn("正在提交至 Hyperliquid 主网…");
            var act = Object.assign({}, q.sendParams, { type: "sendAsset", signatureChainId: res2.chainIdHex });
            return hlExchange({ action: act, nonce: q.sendNonce, signature: res2.sig }).then(function () {
              return { q: q, acct: r.acct, startBlk: startBlk };
            });
          });
        });
      }).then(function (done) {
        refreshUser(true);
        onSubmitted(done);
      });
    }

    function drawWBody() {
      clearTimeout(wdTimer);
      clearTimeout(qTimer);
      var body = document.getElementById("pp-wbody");
      if (!body) return;

      if (RELAY_PAUSED && (mode === "anubis" || mode === "fast")) {
        var wdOrigAcct = S.acct || "";
        var wdPendKey = wdOrigAcct ? anubisWdPendKey(wdOrigAcct) : "";
        var pendW = (mode === "anubis" && wdPendKey) ? loadLsJson(wdPendKey, 7 * 86400e3) : null;
        body.innerHTML =
          '<div class="pp-an-card bad" style="gap:8px">' +
            '<b>🛡️ 该快速提现通道已紧急暂停（保护资金安全）</b>' +
            '<span>第三方跨链协议 Relay 于 2027-01-01 发生安全事件并全链停机，本站已第一时间熔断所有经 Relay 的快速提现通道（提 Anubis DAI / 提 BSC·Polygon USDT）。</span>' +
            '<span>✅ 请改用「💎 Arb 官方桥」0 Gas 提现 USDC 回 Arbitrum 钱包（Hyperliquid 原生直提，不经过 Relay，100% 正常安全）。</span>' +
            '<button type="button" class="pp-go pri" id="pp-wsw-arb" style="margin-top:4px">💎 改用 Arbitrum 官方桥提现（0 Gas）</button>' +
          '</div>' +
          '<div id="pp-wprog"></div>';
        var swW = document.getElementById("pp-wsw-arb");
        if (swW) {
          swW.onclick = function () {
            mode = "arb";
            m.querySelectorAll("[data-wm]").forEach(function (x) { x.classList.toggle("on", x.getAttribute("data-wm") === "arb"); });
            drawWBody();
          };
        }
        var wProg = document.getElementById("pp-wprog");
        if (pendW && wProg) {
          var wdReqId = String(pendW.requestId || "");
          var wdCleared = false;
          var showOldWd = function (p, errNote) {
            if (!p || !wProg) { if (wProg) wProg.innerHTML = ""; return; }
            var idTag = wdReqId ? ('（单号：' + A.esc(wdReqId.slice(0, 12)) + '…）') : '';
            var stTxt = p.anubisTx
              ? "🎉 历史提现已到账 Anubis 钱包（" + A.esc(p.gotDai || fUsd(p.estDai, 2)) + " DAI）。"
              : p.relayDone === "success"
                ? "✅ Relay 跨链步已完成" + idTag + "，请前往 Anubis 钱包核对 DAI 到账余额；若长时间未入账请保留单号提交工单。"
                : p.relayDone === "refund"
                  ? "⚠️ 历史快提已触发退回，请核对 Hyperliquid 合约账户或同地址 Polygon 钱包余额。"
                  : p.relayDone === "failure"
                    ? "⚠️ 历史快提执行失败" + idTag + "，请核对合约与钱包余额；若未退回请保留单号提交工单核查。"
                    : errNote
                      ? "⚠️ 暂无法读取 Relay 状态" + idTag + "，请核对钱包余额或稍后再试。"
                      : "⏳ 检测到暂停前提交的在途提现单" + idTag + "，正在只读查询状态…";
            wProg.innerHTML =
              '<div class="pp-an-card"><b>📋 暂停前在途提现单状态</b><span>' + stTxt + '</span>' +
              '<button type="button" class="ghost pp-btn-sm" id="pp-wd-clr">清除记录</button></div>';
            var clrW = document.getElementById("pp-wd-clr");
            if (clrW) clrW.onclick = function () { wdCleared = true; saveLsJson(wdPendKey, null); showOldWd(null); };
          };
          showOldWd(pendW, false);
          if (!pendW.anubisTx && !pendW.relayDone && wdReqId) {
            apiGet("a=relay-status&id=" + encodeURIComponent(wdReqId)).then(function (st) {
              if (wdCleared || S.acct !== wdOrigAcct) return;
              var cur = loadLsJson(wdPendKey, 7 * 86400e3);
              if (!cur || String(cur.requestId || "") !== wdReqId || cur.anubisTx || cur.relayDone) return;
              if (st && (st.status === "success" || st.status === "refund" || st.status === "failure")) {
                cur.relayDone = st.status;
                saveLsJson(wdPendKey, cur);
                if (!m.hidden && mode === "anubis") showOldWd(cur, false);
              } else if (!m.hidden && mode === "anubis") {
                showOldWd(cur, true);
              }
            }, function () {
              if (!wdCleared && S.acct === wdOrigAcct && !m.hidden && mode === "anubis") {
                var cur = loadLsJson(wdPendKey, 7 * 86400e3);
                if (cur && String(cur.requestId || "") === wdReqId) showOldWd(cur, true);
              }
            });
          }
        }
        return;
      }

      if (mode === "anubis") {
        var pend = S.acct ? loadLsJson(anubisWdPendKey(S.acct), 6 * 3600e3) : null;
        body.innerHTML =
          '<div class="pp-fld"><div class="pp-fl-top"><label>提现金额（自动转为 Anubis 链 DAI）</label><span class="muted">可提 $' + fUsd(wd, 2) + '</span></div>' +
            '<div class="pp-inp-w"><img class="pp-dico" src="/icons/tokens/dai.png?v=3" alt="" width="20" height="20"><input id="pp-wamt" inputmode="decimal" placeholder="最低 10.5 USDC（推荐 ≥ 20）"><span class="pp-unit">USDC</span></div>' +
            '<div class="pp-pcts"><button type="button" data-wq="20">20</button><button type="button" data-wq="50">50</button><button type="button" data-wq="100">100</button><button type="button" data-wq="max">最大</button></div></div>' +
          '<div class="pp-dquote" id="pp-wquote">正在检查 Anubis 链 DAI 池子深度…</div>' +
          '<p class="note" style="margin:0">🔥 全程 0 Gas、无需 POL / Arbitrum ETH：签名 2 次后通过 Relay → GaleBridge 约 25～45 秒自动转为 Anubis 链 DAI 到达你的同地址钱包（统一含本站 0.3%，比 Arbitrum 官方提现更便宜更快）。</p>' +
          '<button type="button" class="pp-go pri" id="pp-wgo">确认 0 Gas 提现到 Anubis DAI</button>' +
          '<p class="note" id="pp-wst"></p>' +
          '<div id="pp-wprog"></div>';

        var inp = document.getElementById("pp-wamt"), qEl = document.getElementById("pp-wquote"), st = document.getElementById("pp-wst"), progEl = document.getElementById("pp-wprog");
        function sayW(t, bad) { if (st) { st.className = "note" + (bad ? " down" : ""); st.textContent = t; } }

        function paintAnQuote() {
          if (!qEl) return;
          if (!galeInfo) { qEl.textContent = "⏳ 正在检查 Anubis 链 DAI 池子深度…"; return; }
          if (!galeInfo.ok || galeAnDai === null) { qEl.innerHTML = '<span class="down">Anubis 快提通道暂时不可用，请切换「提 BSC / Pol」或「Arb 官方桥」</span>'; return; }
          var amt = parseFloat(inp.value || "0");
          if (!(amt > 0)) {
            qEl.innerHTML = '通道正常（Anubis DAI 池深 <b>' + fUsd(galeAnDai, 0) + ' DAI</b>）· 输入金额查看预计实到';
            return;
          }
          if (amt < 10.5) { qEl.innerHTML = '<span class="down">提现到 Anubis DAI 单笔最低 10.5 USDC（GaleBridge 门槛 10 DAI）</span>'; return; }
          if (amt > 50000) { qEl.innerHTML = '<span class="down">单笔上限 50,000 USDC，请分批提现</span>'; return; }
          if (amt > galeAnDai * 0.9) { qEl.innerHTML = '<span class="down">Anubis DAI 池子当前余额不足此笔金额，请调小金额</span>'; return; }
          var relayCost = 0.06 + amt * 0.003;
          var bridgeIn = Math.max(0, amt - relayCost - 0.04);
          var galeFee = bridgeIn * 0.0033 + 0.1;
          var estDai = Math.max(0, bridgeIn - galeFee);
          qEl.innerHTML =
            '<div><span>预计实到 Anubis 钱包</span> <b>≈ ' + fUsd(estDai, 2) + ' DAI</b> · <span>约 25～45 秒</span></div>' +
            '<small class="muted">含 Relay 约 $0.06 · GaleBridge 约 $' + fUsd(galeFee, 2) + ' · 本站 0.3%（约 $' + fUsd(amt * 0.003, 3) + '）· 0 Gas</small>';
        }

        function paintWdProg(p) {
          if (!progEl) return;
          if (!p) { progEl.innerHTML = ""; return; }
          var sec = Math.floor((Date.now() - p.t) / 1000);
          if (p.anubisTx) {
            progEl.innerHTML =
              '<div class="pp-an-card ok"><b>🎉 提现已到账 Anubis 链钱包！</b>' +
              '<span>实到 ' + A.esc(p.gotDai || fUsd(p.estDai, 2)) + ' DAI，请直接在 Anubis 钱包查看余额。</span>' +
              '<button type="button" class="ghost pp-btn-sm" id="pp-wd-clr">知道了</button></div>';
            var c1 = document.getElementById("pp-wd-clr");
            if (c1) c1.onclick = function () { saveLsJson(anubisWdPendKey(S.acct), null); paintWdProg(null); };
            return;
          }
          if (p.relayDone === "failure" || p.relayDone === "refund") {
            progEl.innerHTML =
              '<div class="pp-an-card bad"><b>⚠️ 快提未完成，资金已自动退回</b>' +
              '<span>Relay 已自动退回你的合约或同地址 Polygon 钱包，资产安全无损。</span>' +
              '<button type="button" class="ghost pp-btn-sm" id="pp-wd-clr">清除记录</button></div>';
            var c2 = document.getElementById("pp-wd-clr");
            if (c2) c2.onclick = function () { saveLsJson(anubisWdPendKey(S.acct), null); paintWdProg(null); };
            return;
          }
          var s1 = p.relayDone === "success" ? "✅ 第 1/2 步：Relay 已送达 Polygon GaleBridge" : "⏳ 第 1/2 步：等待 Relay 路由至 Polygon（约 5 秒）…";
          var s2 = p.relayDone === "success" ? "⏳ 第 2/2 步：等待 GaleBridge 打款 Anubis DAI（约 20 秒）…" : "⏸ 第 2/2 步：送达后自动触发 GaleBridge 打款 Anubis DAI";
          progEl.innerHTML =
            '<div class="pp-an-card"><b>⏳ 正在自动提现至 Anubis DAI（已等 ' + sec + ' 秒）</b>' +
            '<span>' + s1 + '</span><span>' + s2 + '</span>' +
            '<small class="muted">可安心关闭弹窗，稍后回来自动续查进度</small></div>';
        }

        function trackWdPend(p) {
          clearTimeout(wdTimer);
          if (!p || !S.acct || p.anubisTx || p.relayDone === "failure" || p.relayDone === "refund") return;
          paintWdProg(p);
          function tick() {
            if (m.hidden || !S.acct) return;
            var cur = loadLsJson(anubisWdPendKey(S.acct), 6 * 3600e3);
            if (!cur || cur.requestId !== p.requestId || cur.anubisTx) return;
            var p1 = (cur.relayDone === "success" || !cur.requestId) ? Promise.resolve() : apiGet("a=relay-status&id=" + encodeURIComponent(cur.requestId)).then(function (st) {
              if (st && (st.status === "success" || st.status === "refund" || st.status === "failure")) {
                cur.relayDone = st.status;
                saveLsJson(anubisWdPendKey(S.acct), cur);
              }
            }, function () {});
            var p2 = W.rpcOn("anubis", "eth_getLogs", [{
              address: GALE_ANUBIS,
              topics: [GALE_PAY_TOPIC, null, "0x" + padAddr(ANUBIS_DAI), "0x" + padAddr(S.acct)],
              fromBlock: cur.startBlock ? "0x" + Number(cur.startBlock).toString(16) : "latest",
              toBlock: "latest"
            }]).then(function (logs) {
              if (logs && logs.length) {
                var lg = logs[logs.length - 1];
                cur.anubisTx = lg.transactionHash;
                cur.gotDai = weiToStr(BigInt(lg.data || "0x0"), 18, 2);
                saveLsJson(anubisWdPendKey(S.acct), cur);
              }
            }, function () {});
            Promise.all([p1, p2]).then(function () {
              paintWdProg(cur);
              if (!cur.anubisTx && cur.relayDone !== "failure" && cur.relayDone !== "refund") {
                wdTimer = setTimeout(tick, Date.now() - cur.t < 180000 ? 3500 : 12000);
              }
            });
          }
          wdTimer = setTimeout(tick, 2500);
        }

        if (pend) trackWdPend(pend);
        Promise.all([
          galeInfo ? Promise.resolve(galeInfo) : fetch("/api/gale").then(function (r) { return r.json(); }).catch(function () { return { ok: false }; }),
          galeAnDai !== null ? Promise.resolve(galeAnDai) : W.rpcOn("anubis", "eth_getBalance", [GALE_ANUBIS, "latest"]).then(function (h) { return Number(BigInt(h || "0x0")) / 1e18; }, function () { return null; })
        ]).then(function (r) { galeInfo = r[0]; galeAnDai = r[1]; paintAnQuote(); });

        inp.oninput = function () {
          var v = inp.value.replace(/[^\d.]/g, "");
          if (inp.value !== v) inp.value = v;
          paintAnQuote();
        };
        body.querySelectorAll("[data-wq]").forEach(function (b) {
          b.onclick = function () {
            var v = b.getAttribute("data-wq");
            if (v === "max") { if (wd >= 10.5) inp.value = (Math.floor(wd * 100) / 100).toFixed(2); else { sayW("可提余额不足 10.5 USDC", true); return; } }
            else inp.value = v;
            paintAnQuote();
          };
        });
        document.getElementById("pp-wgo").onclick = function () {
          var btn = this, amt = parseFloat(inp.value || "0");
          if (!(amt >= 10.5)) { sayW("提现到 Anubis DAI 最低 10.5 USDC", true); return; }
          if (amt > wd + 0.001) { sayW("超出当前可提余额 $" + fUsd(wd, 2), true); return; }
          if (!galeInfo || !galeInfo.ok || galeAnDai === null || amt > galeAnDai * 0.9) {
            sayW("Anubis DAI 池子状态异常或深度不足，请稍后再试", true); return;
          }
          var amtStr = (Math.floor(amt * 100) / 100).toFixed(2).replace(/\.?0+$/, "");
          btn.disabled = true;
          execRelayWithdraw("anubis_dai", amtStr, sayW, function (done) {
            var estDai = Math.max(0, (done.q.bridgeUsdc || amt) * (1 - 0.0033) - 0.1);
            var pRec = { requestId: done.q.requestId, startBlock: done.startBlk, estDai: estDai, t: Date.now() };
            saveLsJson(anubisWdPendKey(done.acct), pRec);
            sayW("✅ 已提交！正在自动跨链转为 Anubis 链 DAI（约 25～45 秒）…");
            trackWdPend(pRec);
            btn.disabled = false;
          }).catch(function (e) {
            sayW(niceHlErr(e && e.message), true);
            btn.disabled = false;
          });
        };
      } else if (mode === "fast") {
        var fo = FAST_WD_OPTS.filter(function (x) { return x.k === fastKey; })[0] || FAST_WD_OPTS[0];
        body.innerHTML =
          '<div class="pp-dchains">' + FAST_WD_OPTS.map(function (o) {
            var ico = '<span class="pp-dico-w"><img class="pp-dico" src="/icons/tokens/usdt.png?v=3" alt="" width="20" height="20"><img class="pp-dch" src="/icons/tokens/chain-' + o.chain + '.png?v=3" alt="" width="11" height="11"></span>';
            return '<button type="button" data-fk="' + o.k + '" class="' + (o.k === fastKey ? "on" : "") + '">' + ico + '<span>' + A.esc(o.label) + '</span><em>' + o.badge + '</em></button>';
          }).join("") + '</div>' +
          '<div class="pp-fld"><div class="pp-fl-top"><label>提现金额（到账 ' + fo.label + '）</label><span class="muted">可提 $' + fUsd(wd, 2) + '</span></div>' +
            '<div class="pp-inp-w"><input id="pp-wamt" inputmode="decimal" placeholder="最低 2 USDC（0 Gas）"><span class="pp-unit">USDC</span></div>' +
            '<div class="pp-pcts"><button type="button" data-wq="20">20</button><button type="button" data-wq="50">50</button><button type="button" data-wq="100">100</button><button type="button" data-wq="max">最大</button></div></div>' +
          '<div class="pp-dquote" id="pp-wquote">输入金额后自动获取 Relay 秒到提现报价（含本站 0.3% + 约 $0.05 中继费）</div>' +
          '<p class="note" style="margin:0">⚡ 0 Gas 签名 2 次，约 5 秒直达你同地址的 ' + fo.label + ' 钱包（统一含本站 0.3% 服务费）。</p>' +
          '<button type="button" class="pp-go pri" id="pp-wgo">确认 0 Gas 秒提 ' + fo.label + '</button>' +
          '<p class="note" id="pp-wst"></p>';

        body.querySelectorAll("[data-fk]").forEach(function (b) {
          b.onclick = function () { fastKey = b.getAttribute("data-fk"); drawWBody(); };
        });
        var inp = document.getElementById("pp-wamt"), qEl = document.getElementById("pp-wquote"), st = document.getElementById("pp-wst");
        function sayW(t, bad) { if (st) { st.className = "note" + (bad ? " down" : ""); st.textContent = t; } }
        function fetchFastQ() {
          var amt = parseFloat(inp.value || "0");
          if (!(amt >= 2)) { qEl.textContent = amt > 0 ? "最低提现 2 USDC" : "输入金额后自动获取 Relay 秒到提现报价（含本站 0.3% + 约 $0.05 中继费）"; return; }
          if (!S.acct) return;
          qEl.textContent = "⏳ 正在获取实时快提报价…";
          apiPost("a=relay-wd-quote", { user: S.acct, target: fastKey, amount: String(amt) }).then(function (q) {
            qEl.innerHTML = '<div><span>预计实到</span> <b>' + fUsd(q.outFormatted, 2) + ' USDT</b>（' + fo.label + '）· <span>约 ' + Math.max(3, q.timeSec) + ' 秒</span></div>' +
              '<small class="muted">含 Relay 约 $' + fUsd(q.relayerFeeUsd, 3) + ' · 本站 0.3%（约 $' + fUsd(q.appFeeUsd, 3) + '）· 0 Gas</small>';
          }, function (e) { qEl.innerHTML = '<span class="down">' + A.esc((e && e.message) || "报价获取失败") + '</span>'; });
        }
        inp.oninput = function () { clearTimeout(qTimer); qTimer = setTimeout(fetchFastQ, 420); };
        body.querySelectorAll("[data-wq]").forEach(function (b) {
          b.onclick = function () {
            var v = b.getAttribute("data-wq");
            if (v === "max") { if (wd >= 2) inp.value = (Math.floor(wd * 100) / 100).toFixed(2); else { sayW("可提现余额不足 2 USDC", true); return; } }
            else inp.value = v;
            fetchFastQ();
          };
        });
        document.getElementById("pp-wgo").onclick = function () {
          var btn = this, amt = parseFloat(inp.value || "0");
          if (!(amt >= 2)) { sayW("最低提现 2 USDC", true); return; }
          if (amt > wd + 0.001) { sayW("超出当前可提余额 $" + fUsd(wd, 2), true); return; }
          var amtStr = (Math.floor(amt * 100) / 100).toFixed(2).replace(/\.?0+$/, "");
          btn.disabled = true;
          execRelayWithdraw(fastKey, amtStr, sayW, function (done) {
            sayW("✅ 已提交！约 5 秒自动到账你的 " + fo.label + " 钱包…");
            var tries = 0;
            function poll() {
              if (m.hidden || tries++ > 25) { refreshUser(true); return; }
              apiGet("a=relay-status&id=" + encodeURIComponent(done.q.requestId)).then(function (r) {
                if (r.status === "success") {
                  sayW("🎉 已到账 " + fUsd(done.q.outFormatted, 2) + " USDT（" + fo.label + "）！");
                  refreshUser(true);
                  setTimeout(function () { m.hidden = true; }, 1800);
                } else if (r.status === "failure" || r.status === "refund") {
                  sayW("快提未完成已自动退回，请查看余额", true); btn.disabled = false;
                } else { wdTimer = setTimeout(poll, 2000); }
              }, function () { wdTimer = setTimeout(poll, 2500); });
            }
            if (done.q.requestId) wdTimer = setTimeout(poll, 2000);
          }).catch(function (e) {
            sayW(niceHlErr(e && e.message), true);
            btn.disabled = false;
          });
        };
      } else {
        body.innerHTML =
          '<div class="pp-fld"><div class="pp-fl-top"><label>提现金额（Arbitrum 官方 USDC）</label><span class="muted">可提 $' + fUsd(wd, 2) + '</span></div>' +
            '<div class="pp-inp-w"><img class="pp-dico" src="/icons/tokens/usdc.png?v=3" alt="" width="20" height="20"><input id="pp-wamt" inputmode="decimal" placeholder="最低 2 USDC"><button type="button" class="ghost" id="pp-wmax">最大</button></div></div>' +
          '<p class="note" style="margin:0">提现将原路回到你的钱包地址（Arbitrum 链 USDC）。Hyperliquid 官方固定收 1 USDC 跨链费，0 Gas 签名 1 次，约 3～4 分钟到账。</p>' +
          '<button type="button" class="pp-go pri" id="pp-wgo">签名确认提现（0 Gas）</button><p class="note" id="pp-wst"></p>';
        var inp = document.getElementById("pp-wamt"), st = document.getElementById("pp-wst");
        function sayW(t, bad) { st.className = "note" + (bad ? " down" : ""); st.textContent = t; }
        document.getElementById("pp-wmax").onclick = function () { if (wd >= 2) inp.value = (Math.floor(wd * 100) / 100).toFixed(2); else sayW("可提现余额不足 2 USDC", true); };
        document.getElementById("pp-wgo").onclick = function () {
          var btn = this, amt = parseFloat(inp.value || "0");
          if (!(amt >= 2)) { sayW("最低提现 2 USDC（扣除 1 USDC 跨链费）", true); return; }
          if (amt > wd + 0.001) { sayW("超出当前可提余额 $" + fUsd(wd, 2), true); return; }
          var amtStr = (Math.floor(amt * 100) / 100).toFixed(2).replace(/\.?0+$/, "");
          btn.disabled = true;
          connectWallet().then(function (r) {
            sayW("请在钱包里签名确认提现（0 Gas）…");
            var time = Date.now();
            return signTyped(r.eth, r.acct, function (cid) {
              return window.AIL_HL.buildWithdrawTypedData(cid, r.acct, amtStr, time);
            }).then(function (res) {
              return hlExchange({
                action: {
                  type: "withdraw3",
                  signatureChainId: res.chainIdHex,
                  hyperliquidChain: "Mainnet",
                  destination: r.acct,
                  amount: amtStr,
                  time: time
                },
                nonce: time,
                signature: res.sig
              });
            });
          }).then(function () {
            sayW("✅ 提现已提交！约 3～4 分钟自动到达你的 Arbitrum 钱包（实到约 " + fUsd(amt - 1, 2) + " USDC）");
            refreshUser(true);
            setTimeout(function () { m.hidden = true; }, 2200);
          }, function (e) {
            sayW(niceHlErr(e && e.message), true);
            btn.disabled = false;
          });
        };
      }
    }

    m.querySelectorAll("[data-wm]").forEach(function (b) {
      b.onclick = function () {
        mode = b.getAttribute("data-wm");
        m.querySelectorAll("[data-wm]").forEach(function (x) { x.classList.toggle("on", x === b); });
        drawWBody();
      };
    });
    drawWBody();
  }

  // ---------- 数据轮询与切币 ----------
  function loadMarkets(rid) {
    return apiGet("a=markets").then(function (d) {
      if (rid !== S.rid) return;
      S.markets = d.markets || [];
      S.byName = {};
      S.markets.forEach(function (m) { S.byName[m.n] = m; });
      if (d.builder) S.builder = d.builder;
      if (!S.byName[S.coin] && S.markets.length) S.coin = S.markets[0].n;
      paintHeader();
      paintCalc();
      if (S.user && S.user.positions && S.user.positions.length) paintBottomTabs();
    }).catch(function () {});
  }
  function loadCandles(rid) {
    var wantC = S.coin, wantI = S.iv;
    return apiGet("a=candles&coin=" + encodeURIComponent(wantC) + "&iv=" + wantI + "&n=140").then(function (d) {
      if (rid !== S.rid || S.coin !== wantC || S.iv !== wantI) return;
      S.candles = d.c || [];
      drawChart();
    }).catch(function () {});
  }
  function loadBook(rid) {
    var wantC = S.coin;
    return apiGet("a=book&coin=" + encodeURIComponent(wantC)).then(function (d) {
      if (rid !== S.rid || S.coin !== wantC) return;
      S.book = { bids: d.bids || [], asks: d.asks || [] };
      paintBook();
    }).catch(function () {});
  }
  function refreshUser(force) {
    if (!S.acct) { S.user = null; paintAccountBar(); paintCalc(); paintBottomTabs(); return Promise.resolve(); }
    var rid = S.rid, who = S.acct;
    return apiGet("a=user&u=" + encodeURIComponent(who)).then(function (d) {
      if (rid !== S.rid || S.acct !== who) return;
      S.user = d;
      if (d.builderActive !== undefined) S.builder.active = !!d.builderActive;
      paintAccountBar();
      paintOrderCard();
      paintBottomTabs();
    }).catch(function () { if (force) setStatus("账户数据刷新失败，请稍后再试", true); });
  }
  function switchCoin(coin) {
    if (!coin || coin === S.coin) return;
    S.coin = coin; S.candles = []; S.book = { bids: [], asks: [] }; S.limitStr = "";
    paintHeader(); paintOrderCard(); drawChart();
    loadCandles(S.rid); loadBook(S.rid);
  }
  function clearTimers() {
    S.timers.forEach(clearInterval);
    S.timers = [];
  }

  // ---------- 页面主渲染 ----------
  function renderPerp(id) {
    clearTimers();
    S.rid = id;
    var subCoin = (location.hash.replace(/^#\/?/, "").split("/")[1] || "").toUpperCase();
    if (/^[A-Z0-9_-]{2,12}$/.test(subCoin)) S.coin = subCoin;

    var relayNoticeHtml = RELAY_PAUSED
      ? '<div class="pp-an-card bad" style="margin-top:10px;padding:10px 12px;font-size:13px;line-height:1.55">' +
          '<b>🛡️ 安全公告：第三方跨链通道 Relay 发生安全事件，本站已第一时间暂停经 Relay 的跨链充值（Anubis 直充 / 多链直充）与快提通道。</b>' +
          '<span>你的已有合约仓位、开平仓下单及「💎 Arbitrum 官方桥」0 费直充/官方提现均直连 Hyperliquid 官方，100% 正常安全（此前本站仅授权单笔精确额度，无无限授权残留，也可去 <a href="#/revoke">授权检测</a> 自查）。</span>' +
        '</div>'
      : '';

    A.app.innerHTML =
      '<section class="pp-hero">' +
        '<div class="pp-htop"><div><h1>⚡ 永续合约 <span class="pp-badge">非托管 · 0 KYC</span></h1>' +
        '<p class="muted">' + (RELAY_PAUSED ? '直连 Hyperliquid 全网第一链上深度 · Arbitrum 官方桥 0 费直充 · 0 Gas 毫秒开平仓' : '直连 Hyperliquid 全网第一链上深度 · 支持 Anubis (DAI / AiLGNS / LGNS) 及多链一键直充 · 0 Gas 毫秒开平仓') + '</p></div>' +
        '<div class="pp-qcoins" id="pp-qcoins">' +
          QUICK_COINS.map(function (c) { return '<button type="button" data-c="' + c + '"' + (c === S.coin ? ' class="on"' : '') + '>' + coinIconHtml(c, "xs") + '<span>' + c + '</span></button>'; }).join("") +
          '<button type="button" id="pp-more-c">更多 ▾</button>' +
        '</div></div>' +
        '<div class="pp-acctbar" id="pp-acctbar"></div>' +
        relayNoticeHtml +
      '</section>' +
      '<section class="card pp-mcard"><div class="pp-mhead" id="pp-mhead"><span class="muted">⏳ 行情加载中…</span></div></section>' +
      '<div class="pp-grid">' +
        '<div class="pp-main">' +
          '<section class="card pp-kcard">' +
            '<div class="pp-ktop"><div class="pp-kivs">' +
              IVS.map(function (x) { return '<button type="button" data-iv="' + x[0] + '"' + (x[0] === S.iv ? ' class="on"' : '') + '>' + x[1] + '</button>'; }).join("") +
            '</div><div class="pp-kleg" id="pp-kleg"></div></div>' +
            '<div class="pp-kwrap" id="pp-kwrap"><canvas id="pp-kcv"></canvas></div>' +
          '</section>' +
          '<section class="card pp-bcard">' +
            '<div class="card-head"><h3>实时盘口深度（点价格自动填入限价）</h3><button type="button" class="ghost pp-btn-sm" id="pp-btog">' + (S.bookOpen ? "收起" : "展开") + '</button></div>' +
            '<div id="pp-book"' + (S.bookOpen ? '' : ' hidden') + '></div>' +
          '</section>' +
        '</div>' +
        '<aside class="pp-side">' +
          '<section class="card pp-ocard" id="pp-ocard"></section>' +
        '</aside>' +
      '</div>' +
      '<section class="card pp-tcard" id="pp-btabs"></section>' +
      '<section class="card pp-how">' +
        '<h3>📘 三步上手（全程资产在自己链上账户，本站不托管）</h3>' +
        '<ul class="pp-steps">' +
          (RELAY_PAUSED
            ? '<li>① 充保证金：点上方「💰 充值」，通过「💎 Arbitrum 官方桥」使用 Arbitrum 原生 USDC 0 手续费直充（硬规则最低 5 USDC，约 1 分钟到账；第三方 Relay 跨链直充因安全事件已临时暂停）。</li>' +
              '<li>② 签一次名开启免密下单：0 Gas、不碰资金、不能提现；开启后买涨/买跌/止盈止损/一键平仓全部 0 弹窗毫秒成交。</li>' +
              '<li>③ 随时 0 Gas 提现：点「📤 提现」，通过「💎 Arbitrum 官方桥」0 Gas 签名提现 USDC 回 Arbitrum 钱包（Hyperliquid 官方固定收 1 USDC 跨链费，约 3～4 分钟到账；Relay 快提已临时暂停）。</li>'
            : '<li>① 充保证金：点上方「💰 充值」，支持直接用 Anubis 链 DAI / AiLGNS / LGNS 全自动直充（免切链、无需 POL/BNB；AiLGNS/LGNS 先走 OTC 0 卖税变 DAI 再自动跨链），也支持 Polygon LGNS、BSC/Polygon USDT 一键直充（统一含本站 0.3%），或 Arbitrum USDC 0 费官方桥（最低 5 USDC）。</li>' +
              '<li>② 签一次名开启免密下单：0 Gas、不碰资金、不能提现；开启后买涨/买跌/止盈止损/一键平仓全部 0 弹窗毫秒成交。</li>' +
              '<li>③ 随时 0 Gas 提现：点「📤 提现」支持直接 0 Gas 提现并自动转为 Anubis 链 DAI（约 25～45 秒，最低 10.5 USDC）或秒提 BSC/Polygon USDT（约 5 秒，统一含本站 0.3%），也支持 Arbitrum 官方直提 USDC（1 USDC 费，3～4 分钟）。</li>') +
        '</ul>' +
        '<p class="note" style="margin:8px 0 0">⚠️ 风险提示：杠杆永续合约波动极大，可能触发强平损失全部保证金；撮合与清算由 Hyperliquid 链上协议独立执行，本站仅提供非托管前端界面，受限司法辖区用户请勿使用。</p>' +
      '</section>';

    // 绑定顶栏币种切换、周期切换、盘口折叠、K线十字交互
    bindCoinImgs(document.getElementById("pp-qcoins"));
    document.querySelectorAll("#pp-qcoins button[data-c]").forEach(function (b) {
      b.onclick = function () { switchCoin(b.getAttribute("data-c")); };
    });
    document.getElementById("pp-more-c").onclick = openCoinPicker;
    document.querySelectorAll(".pp-kivs button[data-iv]").forEach(function (b) {
      b.onclick = function () {
        S.iv = b.getAttribute("data-iv");
        document.querySelectorAll(".pp-kivs button[data-iv]").forEach(function (x) { x.classList.toggle("on", x === b); });
        loadCandles(id);
      };
    });
    var btog = document.getElementById("pp-btog"), bBox = document.getElementById("pp-book");
    btog.onclick = function () {
      S.bookOpen = !S.bookOpen;
      bBox.hidden = !S.bookOpen;
      btog.textContent = S.bookOpen ? "收起" : "展开";
      if (S.bookOpen) loadBook(id);
    };
    var cv = document.getElementById("pp-kcv");
    function setHoverX(clientX) {
      var r = cv.getBoundingClientRect(), plotW = r.width - 68;
      var maxN = Math.max(24, Math.min(90, Math.floor(plotW / 7))), visN = Math.min(S.candles.length, maxN);
      if (!visN) return;
      var idx = Math.floor((clientX - r.left) / (plotW / visN));
      kState.hover = idx >= 0 && idx < visN ? idx : -1;
      drawChart();
    }
    cv.addEventListener("mousemove", function (e) { setHoverX(e.clientX); });
    cv.addEventListener("mouseleave", function () { kState.hover = -1; drawChart(); });
    cv.addEventListener("touchstart", function (e) { if (e.touches && e.touches[0]) setHoverX(e.touches[0].clientX); }, { passive: true });
    cv.addEventListener("touchmove", function (e) { if (e.touches && e.touches[0]) setHoverX(e.touches[0].clientX); }, { passive: true });
    cv.addEventListener("touchend", function () { setTimeout(function () { kState.hover = -1; drawChart(); }, 1500); });
    var kw = document.getElementById("pp-kwrap");
    if (window.ResizeObserver && kw) {
      var ro = new ResizeObserver(function () { if (A.isCurrent(id)) drawChart(); else ro.disconnect(); });
      ro.observe(kw);
    }

    // 桌面端默认展开 5 档盘口
    if (window.innerWidth >= 900 && !S.bookOpen) {
      S.bookOpen = true; bBox.hidden = false; btog.textContent = "收起";
    }

    paintAccountBar();
    paintOrderCard();
    paintBottomTabs();
    loadMarkets(id).then(function () {
      loadCandles(id);
      if (S.bookOpen) loadBook(id);
    });

    // 静默读取已连接钱包
    WS.silent().then(function (a) {
      if (id !== S.rid) return;
      if (a) { S.acct = a; refreshUser(false); }
    });

    // 轻量定时刷新（页面切走自动停）
    S.timers.push(setInterval(function () {
      if (!A.isCurrent(id)) { clearTimers(); return; }
      if (document.hidden) return;
      loadMarkets(id);
      if (S.bookOpen) loadBook(id);
    }, 5000));
    S.timers.push(setInterval(function () {
      if (!A.isCurrent(id)) { clearTimers(); return; }
      if (document.hidden) return;
      loadCandles(id);
      if (S.acct) refreshUser(false);
    }, 12000));
  }

  WS.onAccounts(function (accs) {
    if (!S.rid || !A.isCurrent(S.rid)) return;
    S.acct = accs && accs[0] ? String(accs[0]).toLowerCase() : "";
    S.levSet = {};
    refreshUser(false);
  });

  A.pages.perp = renderPerp;
})();
