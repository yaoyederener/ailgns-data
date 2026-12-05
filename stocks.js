// 📈 Anubis 链美股闪兑专区（#/stocks，站长 2026-12-05 定：方案 A 全上 + 0.3% 平台服务费）
// - 接入 Anubis 链上已公开部署的 15 只 Ondo 美股（AnubisOndoStockOFT）+ 黄金 PAXG + 比特币 WBTC（共 17 只）
// - 交易全程直连 RocketSwap 官方 UniversalRouter（0x8DF6...0257），1 笔原子交易完成：
//     买入：PERMIT2_TRANSFER_FROM(稳定币 → Router) → PAY_PORTION(0.3% 稳定币 → 收入钱包) → V2/V3 兑换 → 美股直达客户钱包
//     卖出：V2/V3 兑换(美股 → 稳定币留 Router) → PAY_PORTION(0.3% 稳定币 → 收入钱包) → SWEEP(剩余 99.7% 稳定币带滑点保护直达客户钱包)
// - 特点：零新合约部署风险、纯非托管、平台费买卖双向均以稳定币自动结算、实时链上精确报价 + 交易前节点模拟
(function () {
  "use strict";
  var A = window.AIL, W = A.wallet;

  var FEE_BPS = 30n; // 平台服务费：千分之三 = 0.3%
  var PAYEE = "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6"; // 本站收入钱包
  var UR = "0x8df61e2a082f8b0bce37c81577a86803495a0257"; // RocketSwap UniversalRouter
  var PERMIT2 = "0x6efe5f61af18fde03d0058f98d4f2bea060748a4"; // RocketSwap Permit2
  var V2_ROUTER = "0x3e412e02b6157fbe80b6c6697f3ce1142e629019"; // RocketSwap V2 Router02
  var V3_QUOTER = "0xf6e8378bac869885c6dc9d233ddc4e46392e44de"; // RocketSwap V3 QuoterV2
  var ADDR_SENDER = "0x0000000000000000000000000000000000000001";
  var ADDR_THIS = "0x0000000000000000000000000000000000000002";
  var CONTRACT_BAL = 1n << 255n;
  var MAX_U256 = (1n << 256n) - 1n;
  var MAX_U160 = (1n << 160n) - 1n;
  var MAX_U48 = (1n << 48n) - 1n;
  var GAS_KEEP = 50000000000000000n; // 用 DAI 付时预留 0.05 DAI 作 Gas

  var SEL = {
    balanceOf: "0x70a08231",
    allowance: "0xdd62ed3e",
    approve: "0x095ea7b3",
    p2Allow: "0x927da105", // Permit2.allowance(address,address,address)
    p2Approve: "0x87517c45", // Permit2.approve(address,address,uint160,uint48)
    getAmountsOut: "0xd06ca61f",
    quoteV3Single: "0xc6a5026a",
    execute: "0x3593564c"
  };

  var PAYS = {
    DAI:    { k: "DAI",    sym: "DAI",     tag: "DAI",     addr: "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14", d: 18, native: true, hops: 2 },
    USDT:   { k: "USDT",   sym: "USDT",    tag: "USDT 桥接", addr: "0xdfb6a28bc6dc51fed17c27c880f2c66cdd040a3e", d: 6,  native: false, hops: 1 },
    LZUSDT: { k: "LZUSDT", sym: "USDT·LZ", tag: "LZ-USDT", addr: "0xa0bd8b3d33718f623c5c1f1551b5b069f6a4f127", d: 6,  native: false, hops: 0 }
  };
  var PAY_KEYS = ["DAI", "USDT", "LZUSDT"];
  var DAI_ADDR = PAYS.DAI.addr, OLD_USDT = PAYS.USDT.addr, LZ_USDT = PAYS.LZUSDT.addr;

  // 全量 18 只 Anubis 链上 RWA 与主流币标的（15 只 Ondo 美股 + 比特币 WBTC + 以太坊 ETH + 黄金 PAXG）
  // base: "lz" = RocketSwap 池子计价币为 LZ-USDT；"dai" = 直连 DAI 深池（DAI 买卖仅 1 跳）
  var ASSETS = [
    { id: "nvda",  sym: "NVDAon",  short: "NVDA",  cn: "英伟达",   en: "NVIDIA",      cat: "hot",   rwa: "stock", bg: "#15803d", addr: "0xcc1b7bc3ddec73986c63e878c7c81e614d030a5d", d: 18, kind: "v2", pool: "0xbf8d0e1fae298696fa4f1b9be6e9dfb1c9edd4d7", fee: 0,    base: "lz" },
    { id: "tsla",  sym: "TSLAon",  short: "TSLA",  cn: "特斯拉",   en: "Tesla",       cat: "hot",   rwa: "stock", bg: "#dc2626", addr: "0x2700fdffbbc8be673e80b7faf8a302f5b5196c90", d: 18, kind: "v3", pool: "0x6f9eee6e7e7d8ea579f5fcbef013cd35e3f326c3", fee: 3000, base: "lz" },
    { id: "aapl",  sym: "AAPLon",  short: "AAPL",  cn: "苹果",     en: "Apple",       cat: "hot",   rwa: "stock", bg: "#334155", addr: "0xc6d0778718d40f31422e60f25299a04878e8d9c2", d: 18, kind: "v3", pool: "0x7cfc00299a3234b04a4ea869c8d082370b5c01b3", fee: 3000, base: "lz" },
    { id: "spcx",  sym: "SPCXon",  short: "SPCX",  cn: "SpaceX",   en: "SpaceX",      cat: "hot",   rwa: "stock", bg: "#1e3a8a", addr: "0x4ab3dab17a8607f874cd9987ee57fc972bee8d04", d: 18, kind: "v2", pool: "0x903eb7db5bb81d3f7d48f0e766fdfff71f46b8a8", fee: 0,    base: "lz" },
    { id: "googl", sym: "GOOGLon", short: "GOOG",  cn: "谷歌",     en: "Alphabet",    cat: "hot",   rwa: "stock", bg: "#2563eb", addr: "0xa37e25c021851f49a14f3490be2c410b8a2226f8", d: 18, kind: "v3", pool: "0x1f53510ecc2b657d4901ab21d76577633611e09b", fee: 3000, base: "lz" },
    { id: "msft",  sym: "MSFTon",  short: "MSFT",  cn: "微软",     en: "Microsoft",   cat: "hot",   rwa: "stock", bg: "#0284c7", addr: "0xc8fa84483eebf11f2a7f61acc0417e84e7043845", d: 18, kind: "v3", pool: "0x643b73ba42447eb94aabfb67d0b5a6e5176d8a6a", fee: 3000, base: "lz" },
    { id: "amd",   sym: "AMDon",   short: "AMD",   cn: "超威 AMD", en: "AMD",         cat: "hot",   rwa: "stock", bg: "#b91c1c", addr: "0x7c2ff3733683817b66834b29562a6af4a70ef7f9", d: 18, kind: "v3", pool: "0x9a31218eb4825da2f57f4cbf71b9521b421537bc", fee: 3000, base: "lz" },
    { id: "intc",  sym: "INTCon",  short: "INTC",  cn: "英特尔",   en: "Intel",       cat: "hot",   rwa: "stock", bg: "#1d4ed8", addr: "0x7c29ce7aaa51c3cc671805449a79078d926babc3", d: 18, kind: "v3", pool: "0x764d957d1b090d7cdbc811aec2243fc1f39dec90", fee: 3000, base: "lz" },
    { id: "crcl",  sym: "CRCLon",  short: "CRCL",  cn: "Circle",   en: "Circle",      cat: "stock", rwa: "stock", bg: "#0d9488", addr: "0xd578d5f983da24f27f5506fa5285ee54778ac8ff", d: 18, kind: "v3", pool: "0x6b042ce125f6028526898a617d59082c43c3ff66", fee: 3000, base: "lz" },
    { id: "mrna",  sym: "MRNAon",  short: "MRNA",  cn: "莫德纳",   en: "Moderna",     cat: "stock", rwa: "stock", bg: "#0369a1", addr: "0x551f93186cc1a123481b7bbc11d056a899d7b9e1", d: 18, kind: "v3", pool: "0x3c34d81402221f7e24732b9659593a1695b2cd60", fee: 3000, base: "lz" },
    { id: "mu",    sym: "MUon",    short: "MU",    cn: "美光",     en: "Micron",      cat: "stock", rwa: "stock", bg: "#4f46e5", addr: "0x567c7f4587532ff4645d46c2546e80ade6782b12", d: 18, kind: "v3", pool: "0xb61dc1ecdc03d7e403a1ccda9815f9229a37bb9c", fee: 3000, base: "lz" },
    { id: "gme",   sym: "GMEon",   short: "GME",   cn: "游戏驿站", en: "GameStop",    cat: "stock", rwa: "stock", bg: "#e11d48", addr: "0x033815b275eda321bccfa5487728cbc7f87beb20", d: 18, kind: "v3", pool: "0x734697b518208800d16c2ff98f3b39871ff33f70", fee: 3000, base: "lz" },
    { id: "nflx",  sym: "NFLXon",  short: "NFLX",  cn: "奈飞",     en: "Netflix",     cat: "stock", rwa: "stock", bg: "#991b1b", addr: "0xa77609896bb3d6d4db05d06c957cb0c611f58f31", d: 18, kind: "v3", pool: "0xf2c1ea59577176d3fccc19ea99da7dd07dd37159", fee: 3000, base: "lz" },
    { id: "sndk",  sym: "SNDKon",  short: "SNDK",  cn: "闪迪",     en: "SanDisk",     cat: "stock", rwa: "stock", bg: "#7c3aed", addr: "0x51dbea18a37b503c1207b6b6ceb678182f72a91e", d: 18, kind: "v3", pool: "0xb5b8d609cf6efbd69e351f0ab627b8174563e221", fee: 3000, base: "lz" },
    { id: "mstr",  sym: "MSTRon",  short: "MSTR",  cn: "微策略",   en: "Strategy",    cat: "stock", rwa: "stock", bg: "#c2410c", addr: "0x0dfd1c436ddcafe468eea8d67e47a5bb315f389c", d: 18, kind: "v3", pool: "0x60d0f4394c8e7d0f72016779885311bb36398a1d", fee: 3000, base: "lz" },
    { id: "wbtc",  sym: "WBTC",    short: "BTC",   cn: "比特币",   en: "Wrapped BTC", cat: "rwa",   rwa: "rwa",   bg: "#d97706", addr: "0x287a0e98fec5c41fbaf53b63882a602a24d21640", d: 8,  kind: "v2", pool: "0x32f8fc097059dfb864abaedccf14685a342090e4", fee: 0,    base: "lz" },
    { id: "eth",   sym: "ETH",     short: "ETH",   cn: "以太坊",   en: "Ethereum",    cat: "rwa",   rwa: "rwa",   bg: "#4f46e5", addr: "0xca326ae4fe47d07e7d20421170dadacd92ed694c", d: 18, kind: "v2", pool: "0xb300517edddc428ca9da0816310beb423c61371b", fee: 0,    base: "dai" },
    { id: "paxg",  sym: "PAXG",    short: "GOLD",  cn: "黄金",     en: "PAX Gold",    cat: "rwa",   rwa: "rwa",   bg: "#b45309", addr: "0x7a0b1fa85d1e89116256d5250d4c368d752c3e79", d: 18, kind: "v2", pool: "0x306c616022a76c72772b2cb5fe9293d26d62a7e5", fee: 0,    base: "lz" }
  ];
  var BY_ID = {};
  ASSETS.forEach(function (a) { BY_ID[a.id] = a; });

  // 页面状态
  var rid = 0, dir = "buy", selId = "nvda", payKey = "DAI", amtStr = "", slipPct = 1;
  var account = null, bal = {}, mkt = {}, daiRate = 1, mktAt = 0;
  var quote = null, quoteSeq = 0, quoteTimer = null, quoting = false;
  var busy = false, pickOpen = false, dtOpen = false, listCat = "all", listQ = "", lastDone = null;

  // ---------- 工具 ----------
  function g(id) { return document.getElementById(id); }
  function low(s) { return String(s || "").toLowerCase(); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function pad(h) { return String(h).replace(/^0x/i, "").toLowerCase().padStart(64, "0"); }
  function u256(v) { return BigInt(v).toString(16).padStart(64, "0"); }
  function toWei(str, dec) {
    var m = /^(\d{0,12})(?:\.(\d{0,18}))?$/.exec(String(str || "").trim());
    if (!m || (!m[1] && !m[2])) return null;
    return BigInt(m[1] || "0") * 10n ** BigInt(dec) + BigInt(((m[2] || "") + "0".repeat(dec)).slice(0, dec) || "0");
  }
  function fmtWei(v, dec, dg) {
    if (v == null) return "—";
    if (v <= 0n) return "0";
    var s = v.toString().padStart(dec + 1, "0"), i = s.slice(0, s.length - dec), frac = s.slice(s.length - dec);
    var d = dg != null ? dg : (BigInt(i) >= 100n ? 2 : BigInt(i) >= 1n ? 4 : 6);
    var f = frac.slice(0, d).replace(/0+$/, "");
    var iFmt = Number(i) >= 1000 ? Number(i).toLocaleString("en-US") : i;
    return iFmt + (f ? "." + f : "");
  }
  function fmtPx(p) {
    if (!p || !isFinite(p)) return "—";
    if (p >= 1000) return "$" + Math.round(p).toLocaleString("en-US");
    return "$" + Number(p).toFixed(2);
  }
  function fmtTvl(v) {
    if (!v || !isFinite(v)) return "—";
    if (v >= 1e6) return "$" + (v / 1e6).toFixed(2) + "M";
    if (v >= 1e4) return "$" + (v / 1e4).toFixed(1) + "万";
    return "$" + Math.round(v).toLocaleString("en-US");
  }
  function nice(e) {
    var m = (A.otcKit && A.otcKit.niceError) ? A.otcKit.niceError(e) : String((e && e.message) || e || "");
    if (/reject|denied|取消|拒绝|cancel/i.test(m)) return "你在钱包里取消了，这一步没有发出去，币没有动。";
    return m || "钱包没有响应，请刷新后重试。";
  }
  function say(t, bad) {
    var el = g("stk-say");
    if (el) { el.textContent = t || ""; el.className = "u2d-say" + (bad ? " bad" : t ? " on" : ""); }
  }
  function asset() { return BY_ID[selId] || ASSETS[0]; }
  function payTok() { return PAYS[payKey] || PAYS.DAI; }
  function alive() { return A.isCurrent(rid) && !!g("stk-root"); }

  // ---------- ABI 编码（UniversalRouter + V2/V3 报价）----------
  function encBytes(hexNo0x) {
    var len = hexNo0x.length / 2, padBytes = Math.ceil(len / 32) * 32;
    return u256(len) + hexNo0x.padEnd(padBytes * 2, "0");
  }
  function encAddrArr(arr) { return u256(arr.length) + arr.map(pad).join(""); }
  function encBytesArr(hexItems) {
    var n = hexItems.length, offs = [], body = "", cur = n * 32;
    for (var i = 0; i < n; i++) {
      offs.push(u256(cur));
      var blk = encBytes(hexItems[i]);
      body += blk; cur += blk.length / 2;
    }
    return u256(n) + offs.join("") + body;
  }
  function encV3Path(tIn, fee, tOut) {
    return tIn.replace(/^0x/i, "").toLowerCase() + Number(fee).toString(16).padStart(6, "0") + tOut.replace(/^0x/i, "").toLowerCase();
  }
  function encV2Swap(recipient, amtIn, minOut, path, payerIsUser) {
    return pad(recipient) + u256(amtIn) + u256(minOut) + u256(160) + u256(payerIsUser ? 1 : 0) + encAddrArr(path);
  }
  function encV3Swap(recipient, amtIn, minOut, pathHex, payerIsUser) {
    return pad(recipient) + u256(amtIn) + u256(minOut) + u256(160) + u256(payerIsUser ? 1 : 0) + encBytes(pathHex);
  }
  function buildExecute(cmdsHex, inputsHex) {
    var deadline = Math.floor(Date.now() / 1000) + 1200;
    var cmdsBlk = encBytes(cmdsHex), inBlk = encBytesArr(inputsHex);
    return SEL.execute + u256(96) + u256(96 + cmdsBlk.length / 2) + u256(deadline) + cmdsBlk + inBlk;
  }

  // V2 路由路径（同时兼容 LZ-USDT 计价池与 DAI 直连池如 ETH）
  function v2PathFor(isBuy, a, p) {
    var arr;
    if (a.base === "dai") {
      arr = p.k === "DAI" ? [DAI_ADDR, a.addr]
        : p.k === "USDT" ? [OLD_USDT, DAI_ADDR, a.addr]
        : [LZ_USDT, OLD_USDT, DAI_ADDR, a.addr];
    } else {
      arr = p.k === "DAI" ? [DAI_ADDR, OLD_USDT, LZ_USDT, a.addr]
        : p.k === "USDT" ? [OLD_USDT, LZ_USDT, a.addr]
        : [LZ_USDT, a.addr];
    }
    return isBuy ? arr : arr.slice().reverse();
  }

  // 构建买入 / 卖出原子交易 calldata（含 0.3% PAY_PORTION 稳定币入账收入钱包）
  function buildSwapCalldata(isBuy, a, p, amtIn, minOut) {
    var cmds = "", ins = [];
    if (isBuy) {
      // 1) PERMIT2_TRANSFER_FROM(payToken -> UniversalRouter, amtIn)
      cmds += "02";
      ins.push(pad(p.addr) + pad(ADDR_THIS) + u256(amtIn));
      // 2) PAY_PORTION(payToken -> PAYEE, 30 bps = 0.3%)
      cmds += "06";
      ins.push(pad(p.addr) + pad(PAYEE) + u256(FEE_BPS));
      // 3) 用剩余 99.7% (CONTRACT_BAL) 兑换成目标标的直发客户钱包
      if (a.kind === "v2") {
        cmds += "08";
        ins.push(encV2Swap(ADDR_SENDER, CONTRACT_BAL, minOut, v2PathFor(true, a, p), false));
      } else {
        if (p.k !== "LZUSDT") {
          var stPathB = p.k === "DAI" ? [DAI_ADDR, OLD_USDT, LZ_USDT] : [OLD_USDT, LZ_USDT];
          cmds += "08";
          ins.push(encV2Swap(ADDR_THIS, CONTRACT_BAL, 0n, stPathB, false));
        }
        cmds += "00";
        ins.push(encV3Swap(ADDR_SENDER, CONTRACT_BAL, minOut, encV3Path(LZ_USDT, a.fee, a.addr), false));
      }
    } else {
      // 1) 卖出标的换回目标稳定币，暂存 UniversalRouter（ADDRESS_THIS）
      if (a.kind === "v2") {
        cmds += "08";
        ins.push(encV2Swap(ADDR_THIS, amtIn, 0n, v2PathFor(false, a, p), true));
      } else {
        cmds += "00";
        ins.push(encV3Swap(ADDR_THIS, amtIn, 0n, encV3Path(a.addr, a.fee, LZ_USDT), true));
        if (p.k !== "LZUSDT") {
          var stPathS = p.k === "DAI" ? [LZ_USDT, OLD_USDT, DAI_ADDR] : [LZ_USDT, OLD_USDT];
          cmds += "08";
          ins.push(encV2Swap(ADDR_THIS, CONTRACT_BAL, 0n, stPathS, false));
        }
      }
      // 2) PAY_PORTION(payToken -> PAYEE, 30 bps = 0.3%)
      cmds += "06";
      ins.push(pad(p.addr) + pad(PAYEE) + u256(FEE_BPS));
      // 3) SWEEP(payToken -> 客户钱包, minOut 滑点保护)
      cmds += "04";
      ins.push(pad(p.addr) + pad(ADDR_SENDER) + u256(minOut));
    }
    return buildExecute(cmds, ins);
  }

  // ---------- 链上只读与实时报价 ----------
  function rpcCall(to, data) {
    return W.rpcOn("anubis", "eth_call", [{ to: to, data: data }, "latest"]);
  }
  function v2Quote(amtIn, path) {
    var data = SEL.getAmountsOut + u256(amtIn) + u256(64) + encAddrArr(path);
    return rpcCall(V2_ROUTER, data).then(function (hex) {
      if (!hex || hex.length < 130) return 0n;
      var n = Number(BigInt("0x" + hex.slice(66, 130)));
      if (n < path.length || hex.length < 130 + n * 64) return 0n;
      return BigInt("0x" + hex.slice(130 + (n - 1) * 64, 130 + n * 64));
    });
  }
  function v3QuoteSingle(tIn, tOut, amtIn, fee) {
    var data = SEL.quoteV3Single + pad(tIn) + pad(tOut) + u256(amtIn) + u256(fee) + u256(0);
    return rpcCall(V3_QUOTER, data).then(function (hex) {
      if (!hex || hex.length < 66) return 0n;
      return BigInt("0x" + hex.slice(2, 66));
    });
  }

  // 实时链上精确报价（完全按合约实际扣除 0.3% 后的真实到账计算）
  function quoteExact(isBuy, a, p, amtIn) {
    if (!amtIn || amtIn <= 0n) return Promise.resolve(null);
    if (isBuy) {
      var feeAmt = amtIn * FEE_BPS / 10000n;
      var netIn = amtIn - feeAmt;
      if (netIn <= 0n) return Promise.resolve(null);
      var prom;
      if (a.kind === "v2") {
        prom = v2Quote(netIn, v2PathFor(true, a, p));
      } else if (p.k === "LZUSDT") {
        prom = v3QuoteSingle(LZ_USDT, a.addr, netIn, a.fee);
      } else {
        var stPathB = p.k === "DAI" ? [DAI_ADDR, OLD_USDT, LZ_USDT] : [OLD_USDT, LZ_USDT];
        prom = v2Quote(netIn, stPathB).then(function (lzOut) {
          if (!lzOut || lzOut <= 0n) return 0n;
          return v3QuoteSingle(LZ_USDT, a.addr, lzOut, a.fee);
        });
      }
      return prom.then(function (outAmt) {
        if (!outAmt || outAmt <= 0n) return null;
        return { isBuy: true, a: a, p: p, amtIn: amtIn, feeAmt: feeAmt, outAmt: outAmt };
      });
    } else {
      var promS;
      if (a.kind === "v2") {
        promS = v2Quote(amtIn, v2PathFor(false, a, p));
      } else {
        promS = v3QuoteSingle(a.addr, LZ_USDT, amtIn, a.fee).then(function (lzOut) {
          if (!lzOut || lzOut <= 0n) return 0n;
          if (p.k === "LZUSDT") return lzOut;
          var stPathS = p.k === "DAI" ? [LZ_USDT, OLD_USDT, DAI_ADDR] : [LZ_USDT, OLD_USDT];
          return v2Quote(lzOut, stPathS);
        });
      }
      return promS.then(function (grossOut) {
        if (!grossOut || grossOut <= 0n) return null;
        var feeAmtS = grossOut * FEE_BPS / 10000n;
        var netOut = grossOut - feeAmtS;
        if (netOut <= 0n) return null;
        return { isBuy: false, a: a, p: p, amtIn: amtIn, feeAmt: feeAmtS, outAmt: netOut };
      });
    }
  }

  // 加载 17 只标的行情 + TVL：优先 /api/stocks（30 秒边缘缓存，秒开）；失败自动退回前端链上直读
  function loadMarkets(force) {
    if (!force && mktAt && Date.now() - mktAt < 30000 && Object.keys(mkt).length >= 10) return Promise.resolve();
    return fetch("/api/stocks").then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (j && j.ok && j.items && Object.keys(j.items).length > 0) {
        mkt = j.items;
        if (j.daiRate && j.daiRate > 0.9 && j.daiRate < 1.1) daiRate = j.daiRate;
        mktAt = Date.now();
        return;
      }
      return loadMarketsRpc();
    }, function () { return loadMarketsRpc(); });
  }
  function loadMarketsRpc() {
    // 兜底：分批读链上 100 LZ_USDT 报价与池子 USDT 储备（不堵塞手机浏览器）
    var i = 0;
    function batch() {
      var slice = ASSETS.slice(i, i + 4);
      if (!slice.length) { mktAt = Date.now(); return Promise.resolve(); }
      i += 4;
      return Promise.all(slice.map(function (a) {
        var isDai = a.base === "dai";
        var qTokAddr = isDai ? DAI_ADDR : LZ_USDT;
        var qAmt = isDai ? 100n * 10n ** 18n : 100n * 10n ** 6n;
        var qP = a.kind === "v2"
          ? v2Quote(qAmt, [qTokAddr, a.addr])
          : v3QuoteSingle(qTokAddr, a.addr, qAmt, a.fee);
        var uP = rpcCall(qTokAddr, SEL.balanceOf + pad(a.pool)).then(function (h) { return h && h.length > 2 ? Number(BigInt(h)) / (isDai ? 1e18 : 1e6) : 0; }, function () { return 0; });
        return Promise.all([qP.catch(function () { return 0n; }), uP]).then(function (res) {
          var qTok = Number(res[0]) / Math.pow(10, a.d);
          var px = qTok > 0 ? Math.round(((100 * 0.997) / qTok) * 100) / 100 : 0;
          mkt[a.id] = { px: px, tvl: Math.round(res[1] * 2), u: Math.round(res[1]) };
        });
      })).then(function () {
        if (alive()) { paintBoard(); paintSelectedMeta(); }
        return batch();
      });
    }
    return batch();
  }

  // 加载钱包余额（3 种稳定币 + 全部 17 只美股/RWA）
  function loadBalances() {
    if (!account) return Promise.resolve();
    var me = account;
    var pStable = Promise.all([
      W.rpcOn("anubis", "eth_getBalance", [me, "latest"]).then(function (x) { bal.DAI = BigInt(x || "0x0"); }),
      rpcCall(OLD_USDT, SEL.balanceOf + pad(me)).then(function (x) { bal.USDT = BigInt(x && x !== "0x" ? x : "0x0"); }),
      rpcCall(LZ_USDT, SEL.balanceOf + pad(me)).then(function (x) { bal.LZUSDT = BigInt(x && x !== "0x" ? x : "0x0"); })
    ]).catch(function () {});
    var curA = asset();
    var pCur = rpcCall(curA.addr, SEL.balanceOf + pad(me)).then(function (x) {
      bal[curA.id] = BigInt(x && x !== "0x" ? x : "0x0");
    }).catch(function () {});
    return Promise.all([pStable, pCur]).then(function () {
      if (alive() && !busy) { paintBal(); paintGo(); }
      // 其余 16 只持仓后台静默读完，有持仓的会在行情列表里高亮出来
      var rest = ASSETS.filter(function (a) { return a.id !== curA.id; }), idx = 0;
      (function next() {
        if (!alive() || account !== me) return;
        var grp = rest.slice(idx, idx + 4);
        if (!grp.length) { paintBoard(); return; }
        idx += 4;
        Promise.all(grp.map(function (a) {
          return rpcCall(a.addr, SEL.balanceOf + pad(me)).then(function (x) {
            bal[a.id] = BigInt(x && x !== "0x" ? x : "0x0");
          }, function () {});
        })).then(function () { if (alive() && account === me) { paintBoard(); next(); } });
      })();
    });
  }

  // ---------- 钱包连接与交易 ----------
  function connect() {
    var eth;
    return A.wallets.choose().then(function (p) {
      eth = p;
      return A.wallets.ask(eth, { method: "eth_requestAccounts" });
    }).then(function (a) {
      account = low(a[0]);
      return W.switchTo(eth, "anubis");
    }).then(function () { return account; });
  }
  function ready() {
    return Promise.resolve().then(function () {
      return account ? W.switchTo(W.get(), "anubis") : connect();
    });
  }
  function waitTx(hash) {
    var tries = 0;
    return new Promise(function (ok, fail) {
      (function poll() {
        W.rpcOn("anubis", "eth_getTransactionReceipt", [hash]).then(function (r) {
          if (r) return r.status === "0x1" ? ok(r) : fail(new Error("这笔交易在链上未通过（可能价格波动超过滑点），币没有动，只花了一点 Gas。"));
          if (++tries > 60) return fail(new Error("等了 2 分钟链上还没确认，请勿重复提交，稍后在中文账本里查看。"));
          setTimeout(poll, 1500);
        }, function () { setTimeout(poll, 2500); });
      })();
    });
  }
  function sendTx(tx, label) {
    say("请在钱包里确认「" + label + "」");
    return A.wallets.ask(W.get(), { method: "eth_sendTransaction", params: [tx] }).then(function (h) {
      say(label + "已提交，等链上确认…");
      return waitTx(h).then(function () { return h; });
    });
  }
  function watchAsset(a) {
    var eth = W.get();
    if (!eth) { say("请先连接钱包再添加到钱包显示", true); return; }
    A.wallets.ask(eth, {
      method: "wallet_watchAsset",
      params: { type: "ERC20", options: { address: a.addr, symbol: a.sym, decimals: a.d } }
    }).then(function () {
      say("已请求钱包显示 " + a.sym + "（若钱包没弹窗，可手动复制合约地址添加）");
    }, function () {
      say("当前钱包不支持自动添加，可点下方地址复制后手动添加代币。");
    });
  }

  // ---------- 渲染与交互 ----------
  function badgeHtml(a, sm) {
    return '<i class="stk-ico' + (sm ? " sm" : "") + '" style="background:' + a.bg + '" aria-hidden="true">' + esc(a.short.slice(0, 4)) + "</i>";
  }
  function payBadgeHtml(p) {
    var cls = p.k === "DAI" ? "dai" : "usdt";
    var ico = p.k === "DAI" ? '<img src="/icons/tokens/dai.png?v=1" alt="" width="34" height="34">' : '<span class="stk-usdt-g">₮</span>';
    return '<span class="u2d-cw"><i class="u2d-coin swp-c stk-pc-' + cls + '">' + ico + '</i><em class="u2d-ch ch-an" title="Anubis 链"></em></span>';
  }
  function routeLabels(isBuy, a, p) {
    var arr;
    if (a.base === "dai") {
      arr = p.k === "DAI" ? ["DAI", a.sym]
        : p.k === "USDT" ? ["桥接 USDT", "DAI", a.sym]
        : ["LZ-USDT", "桥接 USDT", "DAI", a.sym];
    } else {
      arr = p.k === "DAI" ? ["DAI", "桥接 USDT", "LZ-USDT", a.sym]
        : p.k === "USDT" ? ["桥接 USDT", "LZ-USDT", a.sym]
        : ["LZ-USDT", a.sym];
    }
    return isBuy ? arr : arr.slice().reverse();
  }
  function hopCount(a, p) {
    if (a.base === "dai") return p.k === "DAI" ? 1 : p.k === "USDT" ? 2 : 3;
    return p.hops + 1;
  }
  function dexFeeEstPct(a, p) {
    return (hopCount(a, p) * 0.3).toFixed(1);
  }
  function usableInBal() {
    var a = asset(), p = payTok();
    if (dir === "buy") {
      var b = bal[p.k];
      if (b == null) return null;
      return p.native ? (b > GAS_KEEP ? b - GAS_KEEP : 0n) : b;
    }
    return bal[a.id] != null ? bal[a.id] : null;
  }

  function scheduleQuote() {
    clearTimeout(quoteTimer);
    quote = null;
    var a = asset(), p = payTok();
    var dec = dir === "buy" ? p.d : a.d;
    var amt = toWei(amtStr, dec);
    if (!amt || amt <= 0n) {
      quoting = false;
      paintQuote();
      paintGo();
      return;
    }
    quoting = true;
    paintQuote();
    paintGo();
    var seq = ++quoteSeq;
    quoteTimer = setTimeout(function () {
      quoteExact(dir === "buy", a, p, amt).then(function (q) {
        if (seq !== quoteSeq || !alive()) return;
        quoting = false;
        quote = q;
        paintQuote();
        paintGo();
      }, function () {
        if (seq !== quoteSeq || !alive()) return;
        quoting = false;
        quote = null;
        paintQuote("链上报价读取超时，请稍后再试。");
        paintGo();
      });
    }, 180);
  }

  function paintBal() {
    var a = asset(), p = payTok();
    var b1 = g("stk-b1"), b2 = g("stk-b2");
    if (b1) b1.textContent = dir === "buy" ? (bal[p.k] != null ? fmtWei(bal[p.k], p.d) : "—") : (bal[a.id] != null ? fmtWei(bal[a.id], a.d) : "—");
    if (b2) b2.textContent = dir === "buy" ? (bal[a.id] != null ? fmtWei(bal[a.id], a.d) : "—") : (bal[p.k] != null ? fmtWei(bal[p.k], p.d) : "—");
    paintQbar();
  }
  function paintSelectedMeta() {
    var a = asset(), p = payTok(), m = mkt[a.id];
    var t1 = g("stk-t1"), t2 = g("stk-t2");
    var payBox = payBadgeHtml(p) + '<span><b>' + esc(p.sym) + '</b><small>Anubis 链</small></span>';
    var stockBtn = '<button type="button" class="u2d-tok u2d-tb stk-pickbtn" id="stk-pickbtn">' +
      badgeHtml(a, false) + '<span><b>' + esc(a.sym) + '</b><small>' + esc(a.cn) + (m && m.px ? " · " + fmtPx(m.px) : "") + '</small></span>' +
      '<svg class="u2d-car' + (pickOpen ? " on" : "") + '" width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 7.5l5 5 5-5"/></svg></button>';
    if (t1) t1.innerHTML = dir === "buy" ? '<div class="u2d-tok">' + payBox + "</div>" : stockBtn;
    if (t2) t2.innerHTML = dir === "buy" ? stockBtn : '<div class="u2d-tok">' + payBox + "</div>";
    var pb = g("stk-pickbtn");
    if (pb) pb.onclick = function (e) { e.stopPropagation(); if (busy) return; pickOpen = !pickOpen; paintPicker(); var c = pb.querySelector(".u2d-car"); if (c) c.classList.toggle("on", pickOpen); };
    // 同步结算币胶囊
    var pRow = g("stk-payrow");
    if (pRow) {
      pRow.innerHTML = '<span class="stk-plb">' + (dir === "buy" ? "支付币种" : "到账币种") + "</span>" +
        PAY_KEYS.map(function (k) {
          var pk = PAYS[k];
          return '<button type="button" data-pk="' + k + '"' + (k === payKey ? ' class="on"' : "") + (busy ? " disabled" : "") + ">" + esc(pk.tag) + "</button>";
        }).join("");
      [].forEach.call(pRow.querySelectorAll("button"), function (bt) {
        bt.onclick = function () {
          if (busy) return;
          payKey = bt.getAttribute("data-pk");
          paintSelectedMeta(); paintBal(); scheduleQuote();
        };
      });
    }
    paintPicker();
  }
  function paintPicker() {
    var el = g("stk-picker");
    if (!el) return;
    el.hidden = !pickOpen;
    if (!pickOpen) { el.innerHTML = ""; return; }
    el.innerHTML = '<div class="stk-pk-head"><input id="stk-pk-q" type="search" placeholder="搜股票代码或中文名（如 NVDA / 特斯拉 / 黄金）" value="' + esc(listQ) + '" autocomplete="off"><button type="button" class="stk-pk-x" id="stk-pk-x">收起</button></div>' +
      '<div class="stk-pk-grid" id="stk-pk-grid"></div>';
    var qIn = g("stk-pk-q");
    function drawPkList() {
      var kw = low((qIn ? qIn.value : listQ).trim());
      var grid = g("stk-pk-grid"); if (!grid) return;
      var list = ASSETS.filter(function (a) {
        if (!kw) return true;
        return low(a.sym + " " + a.short + " " + a.cn + " " + a.en).indexOf(kw) >= 0;
      });
      grid.innerHTML = list.map(function (a) {
        var m = mkt[a.id], hb = bal[a.id] && bal[a.id] > 0n ? fmtWei(bal[a.id], a.d, 4) : "";
        return '<button type="button" class="stk-pk-it' + (a.id === selId ? " on" : "") + '" data-aid="' + a.id + '">' +
          badgeHtml(a, true) +
          '<span class="stk-pk-t"><b>' + esc(a.sym) + '</b><small>' + esc(a.cn) + (hb ? " · 持 " + hb : "") + "</small></span>" +
          '<span class="stk-pk-p"><b>' + (m && m.px ? fmtPx(m.px) : "—") + '</b><small>池 ' + (m && m.tvl ? fmtTvl(m.tvl) : "—") + "</small></span>" +
          "</button>";
      }).join("") || '<p class="stk-empty">没找到匹配的美股标的</p>';
      [].forEach.call(grid.querySelectorAll("button[data-aid]"), function (bt) {
        bt.onclick = function () { selectAsset(bt.getAttribute("data-aid"), false); };
      });
    }
    drawPkList();
    if (qIn) qIn.oninput = function () { listQ = qIn.value; drawPkList(); };
    var cx = g("stk-pk-x"); if (cx) cx.onclick = function () { pickOpen = false; paintPicker(); };
  }
  function paintQbar() {
    var el = g("stk-qbar"); if (!el) return;
    var a = asset(), p = payTok(), u = usableInBal(), items;
    if (u != null && u > 0n) {
      var dec = dir === "buy" ? p.d : a.d, dg = dir === "buy" ? 2 : 5;
      items = [25n, 50n, 75n, 100n].map(function (pct) {
        return { lb: pct + "%", v: fmtWei(u * pct / 100n, dec, dg).replace(/,/g, "") };
      });
    } else if (dir === "buy") {
      items = [{ lb: "10", v: "10" }, { lb: "50", v: "50" }, { lb: "100", v: "100" }, { lb: "500", v: "500" }];
    } else {
      items = [{ lb: "0.1", v: "0.1" }, { lb: "0.5", v: "0.5" }, { lb: "1", v: "1" }, { lb: "5", v: "5" }];
    }
    var cur = String(amtStr || "").trim();
    el.innerHTML = items.map(function (it) {
      return '<button type="button" data-qv="' + it.v + '"' + (cur === it.v ? ' class="on"' : "") + (busy ? " disabled" : "") + ">" + it.lb + "</button>";
    }).join("");
    [].forEach.call(el.querySelectorAll("button"), function (bt) {
      bt.onclick = function () {
        if (busy) return;
        var inp = g("stk-amt"); if (!inp) return;
        amtStr = bt.getAttribute("data-qv");
        inp.value = amtStr;
        paintQbar();
        scheduleQuote();
      };
    });
  }
  function paintQuote(errMsg) {
    var outEl = g("stk-get"), dtEl = g("stk-dt");
    if (!outEl || !dtEl) return;
    var a = asset(), p = payTok(), m = mkt[a.id];
    var outDec = dir === "buy" ? a.d : p.d;
    if (quoting) {
      outEl.textContent = "报价中…";
      outEl.className = "u2d-num zero stk-sm";
    } else if (quote && quote.outAmt > 0n) {
      var outDg = dir === "buy" ? (Number(quote.outAmt) / Math.pow(10, outDec) >= 0.01 ? 4 : 6) : 2;
      outEl.textContent = fmtWei(quote.outAmt, outDec, outDg);
      outEl.className = "u2d-num";
    } else {
      outEl.textContent = "0";
      outEl.className = "u2d-num zero";
    }
    var warnHtml = "";
    if (errMsg) warnHtml += '<p class="u2d-warn">⚠️ ' + esc(errMsg) + "</p>";
    var sumLeft = "", rows = [];
    var hops = routeLabels(dir === "buy", a, p);
    if (quote && quote.outAmt > 0n) {
      var inNum = Number(quote.amtIn) / Math.pow(10, dir === "buy" ? p.d : a.d);
      var outNum = Number(quote.outAmt) / Math.pow(10, outDec);
      var effPx = dir === "buy" ? (inNum / outNum) : (outNum / inNum);
      var spot = m && m.px ? m.px : 0;
      var hc = hopCount(a, p);
      var impact = spot > 0 ? Math.max(0, (dir === "buy" ? (effPx / spot - 1) : (1 - effPx / spot)) * 100 - (0.3 + hc * 0.3)) : 0;
      if (impact > 5) warnHtml += '<p class="u2d-warn">⚠️ 金额较大，预计价格冲击约 ' + impact.toFixed(1) + '%（池子深度 ' + fmtTvl(m ? m.tvl : 0) + '），建议分批小额兑换。</p>';
      else if (impact > 2) warnHtml += '<p class="u2d-warn">⚠️ 本笔金额相对池子偏大，滑点/价格影响约 ' + impact.toFixed(1) + "%，请核对下方均价。</p>";
      var minOut = quote.outAmt * BigInt(10000 - Math.round(slipPct * 100)) / 10000n;
      sumLeft = "1 " + a.sym + " ≈ " + (effPx >= 1000 ? Math.round(effPx).toLocaleString("en-US") : effPx.toFixed(2)) + " " + p.sym + " · 平台费 0.3%";
      rows = [
        ["成交均价", "1 " + a.sym + " ≈ " + (effPx >= 1000 ? Math.round(effPx).toLocaleString("en-US") : effPx.toFixed(2)) + " " + p.sym],
        ["平台服务费", "0.3%（约 " + fmtWei(quote.feeAmt, p.d, 4) + " " + p.sym + "，已扣除）"],
        ["池子手续费", "约 " + dexFeeEstPct(a, p) + "%（RocketSwap " + hc + " 跳，已含在报价内）"],
        ["最少到手（滑点 " + slipPct + "%）", fmtWei(minOut, outDec, dir === "buy" ? 6 : 2) + " " + (dir === "buy" ? a.sym : p.sym)],
        ["兑换路线", hops.join(" → ")],
        ["标的合约", '<a href="#/scan/token/' + a.addr + '" class="mono">' + a.addr.slice(0, 8) + "…" + a.addr.slice(-6) + "</a>"]
      ];
    } else {
      var refStr = m && m.px ? ("1 " + a.sym + " ≈ " + fmtPx(m.px)) : (a.sym + " · " + a.cn);
      sumLeft = refStr + " · 平台费 0.3%";
      rows = [
        ["参考市价", m && m.px ? fmtPx(m.px) + "（Anubis 链上实时）" : "读取中…"],
        ["池子深度", m && m.tvl ? fmtTvl(m.tvl) + "（RocketSwap " + (a.kind === "v2" ? "V2" : "V3") + "）" : "读取中…"],
        ["平台服务费", "0.3%（买卖均按稳定币自动结算，页面报价已扣）"],
        ["兑换路线", hops.join(" → ") + (a.base === "dai" ? (p.k === "DAI" ? "（DAI 直连池，仅 1 跳 0.3% 池费）" : "（切用 DAI 直连可省池费）") : (p.k === "DAI" ? "（若手里有 LZ-USDT 可切直连省 0.6% 池费）" : ""))],
        ["标的合约", '<a href="#/scan/token/' + a.addr + '" class="mono">' + a.addr.slice(0, 8) + "…" + a.addr.slice(-6) + "</a>"]
      ];
    }
    var slipBar = '<div class="stk-slip"><span>滑点容差</span><div>' +
      [0.5, 1, 2, 3].map(function (v) {
        return '<button type="button" data-sl="' + v + '"' + (slipPct === v ? ' class="on"' : "") + ">" + v + "%</button>";
      }).join("") + "</div></div>";
    var dl = '<dl class="u2d-rows">' + rows.map(function (r) { return "<div><dt>" + r[0] + "</dt><dd>" + r[1] + "</dd></div>"; }).join("") + "</dl>";
    var watchBtn = '<div class="stk-act-row"><button type="button" class="stk-mini-btn" id="stk-watch">➕ 添加 ' + esc(a.sym) + ' 到钱包显示</button><a class="stk-mini-btn" href="#/scan/token/' + a.addr + '">📒 查看链上合约</a></div>';
    dtEl.innerHTML = warnHtml +
      '<details class="u2d-fold" id="stk-fold"' + (dtOpen ? " open" : "") + '>' +
      '<summary><span class="u2d-fsum">' + esc(sumLeft) + '</span><span class="u2d-fmore">详情</span></summary>' +
      '<div class="u2d-fbody">' + dl + slipBar + watchBtn + '<p class="u2d-fnote">全程直连 RocketSwap 官方合约，单笔原子成交，币仅在你钱包进出；首次需授权代币与路由。</p></div></details>';
    var fd = g("stk-fold"); if (fd) fd.ontoggle = function () { dtOpen = fd.open; };
    [].forEach.call(dtEl.querySelectorAll("button[data-sl]"), function (b) {
      b.onclick = function () { slipPct = Number(b.getAttribute("data-sl")); paintQuote(); };
    });
    var wb = g("stk-watch"); if (wb) wb.onclick = function () { watchAsset(a); };
  }
  function paintGo() {
    var go = g("stk-go"); if (!go) return;
    var a = asset(), p = payTok();
    var dec = dir === "buy" ? p.d : a.d;
    var amt = toWei(amtStr, dec);
    var u = usableInBal();
    var txt, off = false;
    if (busy) { txt = "处理中…"; off = true; }
    else if (!account) { txt = "连接钱包"; off = false; }
    else if (!amt || amt <= 0n) { txt = "输入" + (dir === "buy" ? "买入金额" : "卖出数量"); off = true; }
    else if (u != null && amt > u) { txt = (dir === "buy" ? p.sym : a.sym) + " 余额不足" + (dir === "buy" && p.native ? "（需留 0.05 DAI Gas）" : ""); off = true; }
    else if (quoting) { txt = "正在获取链上报价…"; off = true; }
    else if (!quote || quote.outAmt <= 0n) { txt = "当前数量暂无法报价"; off = true; }
    else { txt = dir === "buy" ? ("闪兑买入 " + a.sym + "（" + a.cn + "）") : ("卖出 " + a.sym + " 换 " + p.sym); off = false; }
    go.textContent = txt;
    go.className = "u2d-go" + (off ? " off" : "");
  }
  function paintDone() {
    var el = g("stk-done"); if (!el) return;
    if (!lastDone) { el.innerHTML = ""; return; }
    var d = lastDone;
    el.innerHTML = '<div class="stk-done">' +
      '<b>✅ 闪兑成交：' + esc(d.summary) + '</b>' +
      '<p>代币已实时转入你的 Anubis 钱包，可在中文账本查验明细。</p>' +
      '<div class="stk-done-ops">' +
      '<a class="stk-mini-btn pri" href="#/scan/tx/' + esc(d.hash) + '">📒 查看链上记录</a>' +
      (d.isBuy ? '<button type="button" class="stk-mini-btn" id="stk-done-w">➕ 添加 ' + esc(d.a.sym) + ' 到钱包显示</button>' : "") +
      '<button type="button" class="stk-mini-btn" id="stk-done-x">知道了</button>' +
      "</div></div>";
    var wbt = g("stk-done-w"); if (wbt) wbt.onclick = function () { watchAsset(d.a); };
    var xbt = g("stk-done-x"); if (xbt) xbt.onclick = function () { lastDone = null; paintDone(); };
  }
  function paintBoard() {
    var el = g("stk-board"); if (!el) return;
    var kw = low(listQ.trim());
    var list = ASSETS.filter(function (a) {
      if (listCat === "hot" && a.cat !== "hot") return false;
      if (listCat === "stock" && a.rwa !== "stock") return false;
      if (listCat === "rwa" && a.rwa !== "rwa") return false;
      if (listCat === "mine" && !(bal[a.id] && bal[a.id] > 0n)) return false;
      if (kw && low(a.sym + " " + a.short + " " + a.cn + " " + a.en).indexOf(kw) < 0) return false;
      return true;
    });
    var mineCnt = ASSETS.filter(function (a) { return bal[a.id] && bal[a.id] > 0n; }).length;
    var tabs = [
      ["all", "全部 18"],
      ["hot", "热门美股 8"],
      ["stock", "全部美股 15"],
      ["rwa", "BTC · ETH · 黄金"]
    ];
    if (mineCnt > 0) tabs.push(["mine", "我持有 " + mineCnt]);
    var tbar = g("stk-cats");
    if (tbar) {
      tbar.innerHTML = tabs.map(function (t) {
        return '<button type="button" data-cat="' + t[0] + '"' + (listCat === t[0] ? ' class="on"' : "") + ">" + t[1] + "</button>";
      }).join("");
      [].forEach.call(tbar.querySelectorAll("button"), function (b) {
        b.onclick = function () { listCat = b.getAttribute("data-cat"); paintBoard(); };
      });
    }
    el.innerHTML = list.map(function (a) {
      var m = mkt[a.id], h = bal[a.id], hasH = h != null && h > 0n;
      return '<div class="stk-row' + (a.id === selId ? " on" : "") + '" data-aid="' + a.id + '">' +
        '<div class="stk-rl">' + badgeHtml(a, true) +
        '<div class="stk-rn"><b>' + esc(a.sym) + ' <em>' + esc(a.cn) + '</em></b>' +
        '<small>' + esc(a.en) + " · 池 " + (m && m.tvl ? fmtTvl(m.tvl) : "—") + (hasH ? ' · <i class="stk-hold">持 ' + fmtWei(h, a.d, 4) + "</i>" : "") + "</small></div></div>" +
        '<div class="stk-rr"><div class="stk-rpx"><b>' + (m && m.px ? fmtPx(m.px) : "—") + '</b><small>' + (a.kind === "v2" ? "V2" : "V3") + "</small></div>" +
        '<div class="stk-rbs"><button type="button" class="stk-rb buy" data-go-buy="' + a.id + '">买</button>' +
        (hasH ? '<button type="button" class="stk-rb sell" data-go-sell="' + a.id + '">卖</button>' : "") +
        "</div></div></div>";
    }).join("") || '<p class="stk-empty">没有找到对应标的</p>';
    [].forEach.call(el.querySelectorAll(".stk-row"), function (row) {
      row.onclick = function (e) {
        var bSell = e.target.closest("[data-go-sell]");
        var bBuy = e.target.closest("[data-go-buy]");
        var id = row.getAttribute("data-aid");
        if (bSell) { dir = "sell"; selectAsset(id, true); }
        else if (bBuy) { dir = "buy"; selectAsset(id, true); }
        else selectAsset(id, true);
      };
    });
  }

  function selectAsset(id, scrollTop) {
    if (!BY_ID[id]) return;
    selId = id;
    pickOpen = false;
    quote = null;
    if (dir === "sell") { amtStr = ""; var inp = g("stk-amt"); if (inp) inp.value = ""; }
    paintMode();
    paintSelectedMeta();
    paintBal();
    paintBoard();
    scheduleQuote();
    if (account && bal[id] == null) {
      rpcCall(BY_ID[id].addr, SEL.balanceOf + pad(account)).then(function (x) {
        bal[id] = BigInt(x && x !== "0x" ? x : "0x0");
        if (alive()) { paintBal(); paintBoard(); }
      }, function () {});
    }
    if (scrollTop) {
      var hero = g("stk-root");
      if (hero && hero.scrollIntoView) hero.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }
  function paintMode() {
    var mEl = g("stk-mode"); if (!mEl) return;
    [].forEach.call(mEl.querySelectorAll("button[data-dir]"), function (b) {
      b.classList.toggle("on", b.getAttribute("data-dir") === dir);
      b.disabled = busy;
    });
  }
  function setBusy(on) {
    busy = on;
    var root = g("stk-root"); if (!root) return;
    var inp = g("stk-amt"); if (inp) inp.disabled = on;
    [].forEach.call(root.querySelectorAll("#stk-flip, #stk-max, #stk-mode button, #stk-qbar button, #stk-payrow button"), function (el) { el.disabled = on; });
    paintGo();
  }

  // ---------- 执行闪兑 ----------
  function onGo() {
    if (busy) return;
    if (!account) {
      connect().then(function () { say(""); return loadBalances(); }).then(function () { paintGo(); }, function (e) { say(nice(e), true); });
      return;
    }
    var a = asset(), p = payTok(), isBuy = dir === "buy";
    var inTok = isBuy ? p : a, outTok = isBuy ? a : p;
    var amt = toWei(amtStr, inTok.d);
    if (!amt || amt <= 0n) { var inp = g("stk-amt"); if (inp) inp.focus(); return; }
    var u = usableInBal();
    if (u != null && amt > u) { say(inTok.sym + " 余额不足", true); return; }
    if (amt >= MAX_U160) { say("输入数量过大", true); return; }

    setBusy(true); lastDone = null; paintDone();
    say("正在获取最新链上报价…");
    var liveQ = null, calldata = "";
    ready().then(function () {
      return quoteExact(isBuy, a, p, amt);
    }).then(function (q) {
      if (!q || q.outAmt <= 0n) throw new Error("当前池子暂无法报价，请减小金额或稍后再试。");
      liveQ = q;
      quote = q;
      if (alive()) paintQuote();
      var minOut = q.outAmt * BigInt(10000 - Math.round(slipPct * 100)) / 10000n;
      if (minOut <= 0n) minOut = 1n;
      calldata = buildSwapCalldata(isBuy, a, p, amt, minOut);
      // 1) 检查 ERC-20 对 Permit2 的授权
      say("正在检查代币授权状态…");
      return rpcCall(inTok.addr, SEL.allowance + pad(account) + pad(PERMIT2));
    }).then(function (alHex) {
      var al = BigInt(alHex && alHex !== "0x" ? alHex : "0x0");
      if (al >= amt) return;
      return sendTx({ from: account, to: inTok.addr, data: SEL.approve + pad(PERMIT2) + u256(MAX_U256) }, "授权 " + inTok.sym + "（首次一次性）");
    }).then(function () {
      // 2) 检查 Permit2 对 UniversalRouter 的授权
      return rpcCall(PERMIT2, SEL.p2Allow + pad(account) + pad(inTok.addr) + pad(UR));
    }).then(function (p2Hex) {
      var p2Amt = p2Hex && p2Hex.length >= 66 ? BigInt("0x" + p2Hex.slice(2, 66)) : 0n;
      var p2Exp = p2Hex && p2Hex.length >= 130 ? Number(BigInt("0x" + p2Hex.slice(66, 130))) : 0;
      var nowS = Math.floor(Date.now() / 1000);
      if (p2Amt >= amt && p2Exp > nowS + 300) return;
      return sendTx({ from: account, to: PERMIT2, data: SEL.p2Approve + pad(inTok.addr) + pad(UR) + u256(MAX_U160) + u256(MAX_U48) }, "授权闪兑路由（首次一次性）");
    }).then(function () {
      // 3) 链上模拟预演（过不了就不弹钱包，零浪费 Gas）
      say("正在链上安全预演…");
      return W.rpcOn("anubis", "eth_call", [{ from: account, to: UR, data: calldata }, "latest"]).catch(function () {
        throw new Error("链上预演未通过（可能价格刚波动超过滑点，或余额不足），已拦下未发交易，币没有动。请适当调大滑点或重新报价后再试。");
      });
    }).then(function () {
      // 4) 发起原子闪兑交易（含 0.3% 平台费自动稳定币结算）
      var lbl = isBuy ? ("买入 " + a.sym + "（付 " + fmtWei(amt, p.d, 2) + " " + p.sym + "）") : ("卖出 " + fmtWei(amt, a.d, 4) + " " + a.sym);
      return sendTx({ from: account, to: UR, data: calldata }, lbl);
    }).then(function (hash) {
      lastDone = {
        hash: hash,
        isBuy: isBuy,
        a: a,
        summary: fmtWei(amt, inTok.d, isBuy ? 2 : 4) + " " + inTok.sym + " → 约 " + fmtWei(liveQ.outAmt, outTok.d, isBuy ? 5 : 2) + " " + outTok.sym
      };
      amtStr = ""; quote = null;
      var inp = g("stk-amt"); if (inp) inp.value = "";
      say(""); setBusy(false);
      paintDone(); paintQuote();
      loadBalances(); loadMarkets(true).then(function () { if (alive()) { paintBoard(); paintSelectedMeta(); } });
    }, function (e) {
      setBusy(false);
      say(nice(e), true);
      loadBalances();
    });
  }

  // ---------- 入口 ----------
  function page(id, sub) {
    rid = id;
    var parts = location.hash.replace(/^#\/?/, "").split("/");
    var reqId = low(sub || parts[1] || "").replace(/on$/, "");
    if (reqId && BY_ID[reqId]) selId = reqId;
    pickOpen = false;
    quote = null;
    try { if (A.otcKit && A.otcKit.M && A.otcKit.M().chain !== "anubis") A.otcKit.useMarket("ailgns"); } catch (e) {}

    A.app.innerHTML =
      '<div class="u2d swp stk" id="stk-root">' +
      '<nav class="swp-jump" aria-label="闪兑通道切换">' +
      '<a href="#/otc/swap"><span>⚡ 币币闪兑</span><small>AiLGNS · LGNS · DAI</small></a>' +
      '<a href="#/stocks" class="on"><span>📈 美股闪兑</span><small>15 美股 + BTC/ETH/黄金 · 0.3%</small></a>' +
      "</nav>" +
      '<header class="u2d-hd u2d-hero stk-hero"><div class="u2d-htop"><div class="u2d-hleft">' +
      '<span class="u2d-hico"><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19h16"/><path d="M5 15l4.5-4.5 3.5 3 6-6.5"/><path d="M14.5 7H19v4.5"/></svg></span>' +
      '<div><h2>美股闪兑</h2><p class="u2d-hsub">Anubis 链 15 只美股 + BTC / ETH / 黄金 · 平台费 0.3%</p></div></div>' +
      '<span class="u2d-live"><i></i><em>RocketSwap 直连</em></span></div>' +
      '<div class="u2d-mode swp-mode" id="stk-mode">' +
      '<button type="button" data-dir="buy" class="on"><b>买入美股</b><small>DAI / USDT 1 步直买</small></button>' +
      '<button type="button" data-dir="sell"><b>卖出变现</b><small>美股秒换 DAI / USDT</small></button>' +
      "</div></header>" +
      '<div class="swp-body">' +
      '<div id="stk-done"></div>' +
      '<section class="u2d-card u2d-main">' +
      '<div class="stk-payrow" id="stk-payrow"></div>' +
      '<div class="u2d-box" id="stk-box1"><div class="u2d-bh"><span class="u2d-tag from"><i></i>你付出</span><span class="u2d-balr">余额 <b id="stk-b1">—</b><button type="button" class="u2d-max" id="stk-max">全部</button></span></div>' +
      '<div class="u2d-bm"><input id="stk-amt" class="u2d-num" inputmode="decimal" placeholder="0" autocomplete="off"><div id="stk-t1"></div></div>' +
      '<div class="u2d-qbar" id="stk-qbar"></div></div>' +
      '<div class="u2d-mid"><button type="button" class="u2d-flip" id="stk-flip" aria-label="买入和卖出对调" title="点一下，买入和卖出对调"><svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 4v12m0 0-3-3m3 3 3-3M13 16V4m0 0-3 3m3-3 3 3"/></svg></button></div>' +
      '<div class="u2d-box end"><div class="u2d-bh"><span class="u2d-tag to"><i></i>预计到账</span><span class="u2d-balr">余额 <b id="stk-b2">—</b></span></div>' +
      '<div class="u2d-bm"><output id="stk-get" class="u2d-num zero">0</output><div id="stk-t2"></div></div></div>' +
      '<div class="stk-picker" id="stk-picker" hidden></div>' +
      '<button type="button" id="stk-go" class="u2d-go"></button><p class="u2d-say" id="stk-say"></p>' +
      '<div class="u2d-dt" id="stk-dt"></div>' +
      "</section>" +
      '<section class="u2d-card stk-mkt-card">' +
      '<div class="stk-mkt-hd"><div><h3>全部链上美股与主流 RWA（18 只）</h3><small>点任意标的即可切换买入 / 卖出 · Anubis 链实时池价</small></div>' +
      '<button type="button" class="stk-ref" id="stk-ref">刷新行情</button></div>' +
      '<div class="stk-search"><input id="stk-q" type="search" placeholder="搜索代码或中文名，如 NVDA、特斯拉、以太坊、黄金…" value="' + esc(listQ) + '" autocomplete="off"></div>' +
      '<div class="stk-cats" id="stk-cats"></div>' +
      '<div class="stk-board" id="stk-board"></div>' +
      "</section>" +
      '<section class="u2d-card u2d-faq"><details><summary><span class="u2d-fqh"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l7 3v6c0 4.5-3 7.8-7 9-4-1.2-7-4.5-7-9V6l7-3z"/><path d="M9 12l2 2 4-4"/></svg>美股闪兑规则、费用与风险提示</span></summary>' +
      '<p class="note">① <b>资产来源</b>：全部 15 只美股代币为 Anubis 链上已公开部署的 LayerZero 跨链映射合约（AnubisOndoStockOFT，对应 Ondo 体系美股标的），另支持链上比特币 WBTC、以太坊 ETH（Bridged ETH，直连 DAI 深池）与黄金 PAXG。本站不发行代币、不托管客户资产、不代客开设证券账户。</p>' +
      '<p class="note">② <b>手续费透明</b>：本站每笔收取 <b>0.3%</b> 平台路由服务费（买入和卖出均以 DAI / USDT 自动结算，上方「预计到账」已扣除）；另含 RocketSwap 链上流动性池手续费（每跳 0.3%，按经过池子数量合计约 0.3%～0.9%，同样已算进报价内）。</p>' +
      '<p class="note">③ <b>钱包操作</b>：全程直连 RocketSwap 官方 UniversalRouter 合约，1 笔原子成交；首次使用某个币种时钱包需一次性完成代币授权与路由授权，之后每次闪兑只需确认 1 次。买到的美股代币若钱包里没默认显示，点「添加到钱包显示」即可。</p>' +
      '<p class="note">④ <b>风险与合规声明</b>：链上美股映射代币并非传统券商股票账户，不代表上市公司的股东投票权或股息分红承诺；美股休市期间、极端行情或大额交易可能出现明显溢价与滑点。本站仅提供开源非托管前端路由工具，请遵守所在地法律法规，受限司法辖区用户请勿使用，交易风险自担。</p>' +
      "</details></section>" +
      "</div></div>";

    var inp = g("stk-amt");
    inp.value = amtStr;
    inp.oninput = function () {
      amtStr = inp.value.replace(/[^\d.]/g, "");
      if (inp.value !== amtStr) inp.value = amtStr;
      paintQbar();
      scheduleQuote();
    };
    var box1 = g("stk-box1");
    if (box1) box1.onclick = function (e) {
      if (busy || e.target.closest("button, a, input")) return;
      inp.focus();
    };
    g("stk-max").onclick = function () {
      if (busy) return;
      if (!account) { say("请先连接钱包", true); return; }
      var u = usableInBal();
      if (u == null) { say("余额读取中，请稍候", true); return; }
      var a = asset(), p = payTok();
      amtStr = fmtWei(u, dir === "buy" ? p.d : a.d, dir === "buy" ? 4 : 6).replace(/,/g, "");
      inp.value = amtStr;
      paintQbar();
      scheduleQuote();
    };
    g("stk-flip").onclick = function () {
      if (busy) return;
      dir = dir === "buy" ? "sell" : "buy";
      amtStr = ""; inp.value = ""; quote = null;
      paintMode(); paintSelectedMeta(); paintBal(); paintQuote(); paintGo();
    };
    [].forEach.call(g("stk-mode").querySelectorAll("button[data-dir]"), function (b) {
      b.onclick = function () {
        if (busy) return;
        var nd = b.getAttribute("data-dir");
        if (nd === dir) return;
        dir = nd; amtStr = ""; inp.value = ""; quote = null;
        paintMode(); paintSelectedMeta(); paintBal(); paintQuote(); paintGo();
      };
    });
    g("stk-go").onclick = onGo;
    g("stk-ref").onclick = function () {
      var bt = g("stk-ref"); if (bt) bt.textContent = "刷新中…";
      loadMarkets(true).then(function () {
        if (!alive()) return;
        if (bt) bt.textContent = "刷新行情";
        paintBoard(); paintSelectedMeta(); paintQuote();
      });
    };
    var sq = g("stk-q");
    if (sq) sq.oninput = function () { listQ = sq.value; paintBoard(); };

    paintMode(); paintSelectedMeta(); paintBal(); paintQuote(); paintGo(); paintDone(); paintBoard();
    loadMarkets(false).then(function () {
      if (!alive()) return;
      paintBoard(); paintSelectedMeta();
      if (!amtStr) paintQuote();
    });
    if (A.otcKit && A.otcKit.silentAccount) {
      A.otcKit.silentAccount().then(function () {
        if (!alive()) return;
        var acc = A.otcKit.account && A.otcKit.account();
        if (acc) { account = low(acc); loadBalances(); paintGo(); }
      });
    }
  }

  A.pages.stocks = page;
})();
