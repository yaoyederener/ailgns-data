// ⚡ 跨链桥页里的「秒到通道」（第三方 GaleBridge）。2026-11-20 上线；2026-12-18 升级：
//   · 新增目标链：Ethereum（USDT / DAI）与 TRON 波场（TRC20-USDT，配原生 Base58Check 校验与独立波场收款地址输入）；
//   · 本站服务费调整为 0.3%（与美股/多链闪兑统一），跨链前单独转一笔到本站收款钱包，页面明示「含本站 0.3%」；
//   · 页面直接调 GaleBridge 在 Anubis 上的合约：depositTokenWithNote(币, 数量, "目标链,收款人,目标币")，由它在目标链付款。客户的币进的是它的合约，本站不经手，没有新合约。
//   · 每次先问 /api/gale 做体检：它公开清单里的合约地址与本站登记一致、目标链的钱够、最近没有「存了没付」的单 —— 任何一条不对就不让发交易（宁可拦）。发之前再在节点上模拟一遍。
//   · 「预计到手」是按链上最近真实成交量出来的费率估的，不是 GaleBridge 的正式报价，页面上写「约」。
(function () {
  "use strict";
  var A = window.AIL, W = A.wallet;
  var FEE_BPS = 30n; // 本站服务费：千分之三 = 0.3%。改费率时页面那行合计、后台口径、客服知识、更新日志要一起改
  var PAYEE = "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6"; // 本站收款钱包
  var GALE = "0xd1a5c8492ed1773ca0f1a97abad71afb122a750a"; // GaleBridge 在 Anubis 上的合约（/api/gale 每次核对它有没有变）
  var DGALE = {
    "137": ["0xc615f91a31791f1bf4ac7f7fdc60525bf1804186", "0xa2c1ec79872d2c961cbd33ef750659e3b2439647"],
    "56": ["0xc615f91a31791f1bf4ac7f7fdc60525bf1804186", "0xa2c1ec79872d2c961cbd33ef750659e3b2439647"],
    "1": ["0xc615f91a31791f1bf4ac7f7fdc60525bf1804186", "0xa2c1ec79872d2c961cbd33ef750659e3b2439647"]
  }; // 它在 EVM 目标链上付款的合约（新版、旧版）
  var TRON_GALE = "TLF8TzMnFnk8qXhRa8kgaByfML1AWx3gV6";
  var TRON_USDT = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t";
  var TRON_ZERO = "0x0000000000000000000000000000000000000000";
  var SEL = { deposit: "0x5f377433", approve: "0x095ea7b3", allowance: "0xdd62ed3e", balanceOf: "0x70a08231", transfer: "0xa9059cbb" };
  var PAY = "0xae33cb06d7303f889d953bb09540983050163c1c4c98b330db432a911cfb63fd"; // 它付款时的事件（付款方, 币, 收款人；数量）
  var DEP = "0x1cbdf89ba7d7cd8303790e1d0c0dcbc95b421c3d27f4958e058ec003073df946"; // 存入时的事件（客户, 币；数量, "目标链,收款人,目标币"）
  var FALLBACK = { "DAI>DAI": 0.0041, "DAI>USDT": 0.0032, "USDT>USDT": 0.003, "USDT>DAI": 0.0034 }; // 链上历史实测比例费（不含每笔固定费）；读不到最近成交时用它
  var SRC = { // 能付出的币（都在 Anubis 上）
    DAI: { k: "DAI", sym: "DAI", addr: "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14", d: 18, native: true },
    USDT: { k: "USDT", sym: "USDT", addr: "0xdfb6a28bc6dc51fed17c27c880f2c66cdd040a3e", d: 6 }
  };
  var DST = { // 能到账的币
    PD: { k: "PD", c: "137", key: "polygon", chain: "Polygon", sym: "DAI", addr: "0x8f3cf7ad23cd3cadbd9735aff958023239c6a063", d: 18, scan: "https://polygonscan.com/tx/" },
    PU: { k: "PU", c: "137", key: "polygon", chain: "Polygon", sym: "USDT", addr: "0xc2132d05d31c914a87c6611c10748aeb04b58e8f", d: 6, scan: "https://polygonscan.com/tx/" },
    BU: { k: "BU", c: "56", key: "bsc", chain: "BSC", sym: "USDT", addr: "0x55d398326f99059ff775485246999027b3197955", d: 18, scan: "https://bscscan.com/tx/" },
    BD: { k: "BD", c: "56", key: "bsc", chain: "BSC", sym: "DAI", addr: "0x1af3f329e8be154074d8769d1ffa4ee058b1dbc3", d: 18, scan: "https://bscscan.com/tx/" },
    EU: { k: "EU", c: "1", key: "ethereum", chain: "Ethereum", sym: "USDT", addr: "0xdac17f958d2ee523a2206206994597c13d831ec7", d: 6, scan: "https://etherscan.io/tx/" },
    ED: { k: "ED", c: "1", key: "ethereum", chain: "Ethereum", sym: "DAI", addr: "0x6b175474e89094c44da98b954eedeac495271d0f", d: 18, scan: "https://etherscan.io/tx/" },
    TU: { k: "TU", c: "728126428", key: "tron", chain: "TRON", sym: "USDT", sub: "TRC20", addr: TRON_USDT, d: 6, nonEvm: true, scan: "https://tronscan.org/#/transaction/" }
  };
  var CHAIN_META = {
    "137": { key: "polygon", payWin: 5000 },
    "56": { key: "bsc", payWin: 5000 },
    "1": { key: "ethereum", payWin: 600 },
    "728126428": { key: "tron", nonEvm: true }
  };
  var GAS_KEEP = 50000000000000000n; // 付出 DAI 时在 Anubis 上留 0.05 DAI 当 Gas
  var src = "DAI", dst = "PU", amtStr = "", tronRecv = "", account = null, bal = {}, info = null, infoAt = 0, live = {}, busy = false, pick = null, host = null, rid = 0, hooked = false, pend = null, timer = null, qOpen = false, paidMem = "";

  // ---------- 纯 JS 同步 FIPS 180-4 SHA-256 + TRON Base58Check 校验（离线/全钱包 WebView 零依赖即时防输错） ----------
  var SHA_K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];
  function sha256(bytes) {
    var l = bytes.length, bl = ((l + 9 + 63) >> 6) << 6, m = new Uint8Array(bl), w = new Int32Array(64);
    m.set(bytes); m[l] = 0x80;
    var bitHi = Math.floor(l / 0x20000000), bitLo = (l << 3) >>> 0;
    m[bl - 8] = (bitHi >>> 24) & 255; m[bl - 7] = (bitHi >>> 16) & 255; m[bl - 6] = (bitHi >>> 8) & 255; m[bl - 5] = bitHi & 255;
    m[bl - 4] = (bitLo >>> 24) & 255; m[bl - 3] = (bitLo >>> 16) & 255; m[bl - 2] = (bitLo >>> 8) & 255; m[bl - 1] = bitLo & 255;
    var h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a, h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
    for (var o = 0; o < bl; o += 64) {
      var i;
      for (i = 0; i < 16; i++) w[i] = (m[o + i * 4] << 24) | (m[o + i * 4 + 1] << 16) | (m[o + i * 4 + 2] << 8) | m[o + i * 4 + 3];
      for (i = 16; i < 64; i++) {
        var s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
        var s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
      }
      var a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, gv = h6, h = h7;
      for (i = 0; i < 64; i++) {
        var S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
        var ch = (e & f) ^ (~e & gv);
        var t1 = (h + S1 + ch + SHA_K[i] + w[i]) | 0;
        var S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
        var maj = (a & b) ^ (a & c) ^ (b & c);
        var t2 = (S0 + maj) | 0;
        h = gv; gv = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0;
      h4 = (h4 + e) | 0; h5 = (h5 + f) | 0; h6 = (h6 + gv) | 0; h7 = (h7 + h) | 0;
    }
    var out = new Uint8Array(32), hs = [h0, h1, h2, h3, h4, h5, h6, h7];
    for (var k = 0; k < 8; k++) { out[k * 4] = (hs[k] >>> 24) & 255; out[k * 4 + 1] = (hs[k] >>> 16) & 255; out[k * 4 + 2] = (hs[k] >>> 8) & 255; out[k * 4 + 3] = hs[k] & 255; }
    return out;
  }
  var B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  var B58_MAP = (function () { var m = new Int8Array(128); for (var i = 0; i < 128; i++) m[i] = -1; for (var j = 0; j < B58.length; j++) m[B58.charCodeAt(j)] = j; return m; })();
  function tronCheck(raw, allowContract) {
    var s = String(raw || "").trim();
    if (!s) return { ok: false, empty: true, err: "" };
    if (/^0x/i.test(s)) return { ok: false, err: "这是 0x 开头地址，不能收波场 TRC20；请填 T 开头的 34 位波场地址。" };
    if (!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(s)) return { ok: false, err: "波场地址格式不对：应为 T 开头、共 34 位大小写字母和数字（不含 0/O/I/l）。" };
    var out = new Uint8Array(25);
    for (var i = 0; i < s.length; i++) {
      var code = s.charCodeAt(i), val = code < 128 ? B58_MAP[code] : -1;
      if (val < 0) return { ok: false, err: "波场地址含非法字符。" };
      var carry = val;
      for (var j = 24; j >= 0; j--) { carry += out[j] * 58; out[j] = carry & 255; carry >>>= 8; }
      if (carry !== 0) return { ok: false, err: "波场地址长度溢出，请核对是否粘贴错误。" };
    }
    if (out[0] !== 0x41) return { ok: false, err: "不是波场主网地址（前缀不对），请重新复制。" };
    var h = sha256(sha256(out.subarray(0, 21)));
    for (var c = 0; c < 4; c++) if (h[c] !== out[21 + c]) return { ok: false, err: "波场地址校验码不对（可能漏字、多字或大小写改错了），已拦截防转丢。" };
    var hex = "0x";
    for (var p = 1; p < 21; p++) hex += (out[p] < 16 ? "0" : "") + out[p].toString(16);
    if (!allowContract && (hex === TRON_ZERO || s === TRON_GALE || s === TRON_USDT)) {
      return { ok: false, err: "不能填合约地址或黑洞地址，请填你自己的波场钱包或交易所 TRC20 收款地址。" };
    }
    return { ok: true, addr: s, hex: hex };
  }

  function g(id) { return document.getElementById(id); }
  function low(s) { return String(s || "").toLowerCase(); }
  function word(h) { return ("0".repeat(64) + String(h).replace(/^0x/, "")).slice(-64); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function shortAddr(s) { s = String(s || ""); return s.length > 12 ? s.slice(0, 6) + "…" + s.slice(-4) : s; }
  function show(v, dec, dg) { // 链上的整数 → 给人看的数（往下取）
    var s = v.toString().padStart(dec + 1, "0"), i = s.slice(0, s.length - dec), f = s.slice(s.length - dec).slice(0, dg == null ? 6 : dg).replace(/0+$/, "");
    return i + (f ? "." + f : "");
  }
  function toWei(str, dec) { // 客户填的数 → 链上的整数；填得不对返回 null
    var m = /^(\d{0,12})(?:\.(\d{0,18}))?$/.exec(String(str || "").trim());
    if (!m || (!m[1] && !m[2])) return null;
    return BigInt(m[1] || "0") * 10n ** BigInt(dec) + BigInt(((m[2] || "") + "0".repeat(dec)).slice(0, dec) || "0");
  }
  function num2(x) { return (Math.floor(x * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function nice(e) { var m = (A.otcKit && A.otcKit.niceError) ? A.otcKit.niceError(e) : String((e && e.message) || e || ""); return /reject|denied|取消|拒绝|cancel/i.test(m) ? "你在钱包里取消了，这一步没有发出去。" : (m || "钱包没有响应，刷新后再试"); }
  function say(t, bad) { var el = g("gbx-say"); if (el) { el.textContent = t || ""; el.className = "u2d-say" + (bad ? " bad" : t ? " on" : ""); } }
  // 这一对币现在的数：限额和每笔固定费来自 GaleBridge 公开的清单（/api/gale），对面的钱、比例费、有没有晚付的单来自链上（loadLive）
  function pair() {
    var d = DST[dst], lv = live[d.c];
    if (!info || !info.ok || !info.lim || !info.lim[src] || !lv || !lv.ok) return null;
    if (info.chains && info.chains[d.c] === false) return null;
    if (!info.fix || info.fix[dst] == null) return null;
    return { pct: lv.pct[src + ">" + dst], fix: info.fix[dst], min: info.lim[src][0], max: info.lim[src][1], liq: lv.liq[dst], late: lv.late[dst] || 0 };
  }

  // ---------- 体检和费率 ----------
  function loadInfo(force) {
    if (!force && info && Date.now() - infoAt < 120000) return Promise.resolve(info);
    return fetch("/api/gale").then(function (r) { return r.json(); }).then(function (j) { info = j && typeof j === "object" ? j : { ok: false }; infoAt = Date.now(); return info; }, function () { info = { ok: false, why: "net" }; infoAt = Date.now(); return info; });
  }
  // 把 Anubis 上的存入和目标链上的付款配对：算每个「付出币 > 到账币」的比例费中位数，和「存了 3～25 分钟还没付」的单数（纯计算，方便单独测）
  function analyse(deps, pays, fix, nowBlock, ks) {
    var used = {}, samples = {}, late = {}, pct = {};
    ks.forEach(function (k) { samples[k] = { DAI: [], USDT: [] }; late[k] = 0; });
    pays.forEach(function (p) {
      var best = -1, gap = 1;
      deps.forEach(function (d, i) {
        if (used[i] || d.k !== p.k || d.recv !== p.to || !(d.amt >= p.amt)) return;
        var f = fix[p.k] || 0, expNet = d.amt - f;
        if (!(expNet > 0)) return;
        var x = Math.abs(expNet - p.amt) / d.amt;
        if (x < 0.03 && x < gap) { gap = x; best = i; }
      });
      if (best < 0) return;
      used[best] = 1;
      var d = deps[best], r = (d.amt - p.amt - (fix[p.k] || 0)) / d.amt;
      if (r > 0 && r < 0.02) samples[p.k][d.sym].push(r);
    });
    deps.forEach(function (d, i) { var age = nowBlock - d.b; if (!used[i] && age > 180 && age < 1500) late[d.k]++; }); // Anubis 约 1 秒一个块
    ks.forEach(function (k) { ["DAI", "USDT"].forEach(function (sy) {
      var a = samples[k][sy].sort(function (x, y) { return x - y; });
      pct[sy + ">" + k] = a.length >= 3 ? a[Math.floor(a.length / 2)] : FALLBACK[sy + ">" + DST[k].sym];
    }); });
    return { pct: pct, late: late };
  }
  function fetchAnubisDeps(c, ks) {
    var hx = function (n) { return "0x" + n.toString(16); };
    return W.rpcOn("anubis", "eth_blockNumber", []).then(function (t) {
      var top = parseInt(t, 16);
      return Promise.all([[top - 9999, top - 5000], [top - 4999, top]].map(function (r) {
        return W.rpcOn("anubis", "eth_getLogs", [{ address: GALE, topics: [DEP], fromBlock: hx(r[0]), toBlock: hx(r[1]) }]);
      })).then(function (a) {
        var deps = [];
        a[0].concat(a[1]).forEach(function (l) {
          var tok = "0x" + l.topics[2].slice(26), sy = Object.keys(SRC).filter(function (x) { return SRC[x].addr === tok; })[0]; if (!sy) return;
          var d = l.data.slice(2), n = parseInt(d.slice(128, 192), 16), memo = "";
          for (var i = 0; i < n && i < 200; i++) memo += String.fromCharCode(parseInt(d.slice(192 + i * 2, 194 + i * 2), 16));
          var m = memo.split(","); if (m.length !== 3 || m[0] !== c) return;
          var k = ks.filter(function (x) { return DST[x].nonEvm ? DST[x].addr === m[2] : DST[x].addr === low(m[2]); })[0]; if (!k) return;
          var recvKey = DST[k].nonEvm ? (tronCheck(m[1], true).hex || "") : low(m[1]);
          if (!recvKey) return;
          deps.push({ b: parseInt(l.blockNumber, 16), sym: sy, amt: Number(BigInt("0x" + d.slice(0, 64))) / Math.pow(10, SRC[sy].d), k: k, recv: recvKey });
        });
        return { top: top, deps: deps };
      });
    });
  }
  // 读链上的实时情况（只读这一条目标链）：它合约里的钱 + 最近约 1～2 小时的存入和付款。3 分钟内不重复读
  function loadLive(c, force) {
    var old = live[c]; if (!force && old && Date.now() - old.at < 180000) return Promise.resolve(old);
    var meta = CHAIN_META[c] || CHAIN_META["137"], ks = Object.keys(DST).filter(function (k) { return DST[k].c === c; });
    if (meta.nonEvm) {
      // 波场链：走本站 /api/gale?tron=liq 只读代理读波场金库深度 + 近 90 分钟打款（避开浏览器直连 TronGrid 遇 CORS/429）
      var tronP = fetch("/api/gale?tron=liq").then(function (r) { return r.json(); }).then(function (j) {
        if (!j || !j.ok || !(Number(j.usdt) >= 0)) throw new Error("bad tron liq");
        return j;
      });
      var anP = fetchAnubisDeps(c, ks).catch(function () { return { top: 0, deps: [] }; });
      return Promise.all([tronP, anP]).then(function (r) {
        var tj = r[0], ad = r[1];
        var an;
        if (tj.paysOk && !tj.truncated) {
          var pays = (Array.isArray(tj.pays) ? tj.pays : []).map(function (p) { return { k: "TU", to: low(p.to), amt: Number(p.amt) || 0 }; });
          an = analyse(ad.deps, pays, (info && info.fix) || {}, ad.top, ks);
        } else {
          an = analyse([], [], {}, 0, ks); // 波场付款日志读失败或截断时仅回退历史费率，绝不误判付款慢
        }
        live[c] = { ok: true, at: Date.now(), liq: { TU: Number(tj.usdt) || 0 }, pct: an.pct, late: an.late, top: Number(tj.top) || 0 };
        return live[c];
      }, function () { live[c] = { ok: false, at: Date.now() - 150000 }; return live[c]; });
    }
    var key = meta.key, payWin = meta.payWin || 5000;
    var hx = function (n) { return "0x" + Math.max(0, n).toString(16); };
    var liqP = Promise.all(ks.map(function (k) { return rd(key, DST[k].addr, SEL.balanceOf + word(DGALE[c][0])); }));
    var logP = Promise.all([
      fetchAnubisDeps(c, ks),
      W.rpcOn(key, "eth_blockNumber", []).then(function (t) { var top = parseInt(t, 16); return W.rpcOn(key, "eth_getLogs", [{ address: DGALE[c][0], topics: [PAY], fromBlock: hx(top - payWin), toBlock: hx(top) }]); })
    ]).then(function (res) {
      var pays = [];
      res[1].forEach(function (l) {
        var t = "0x" + l.topics[2].slice(26), k = ks.filter(function (x) { return DST[x].addr === t; })[0]; if (!k) return;
        pays.push({ k: k, to: "0x" + l.topics[3].slice(26), amt: Number(BigInt(l.data)) / Math.pow(10, DST[k].d) });
      });
      return analyse(res[0].deps, pays, (info && info.fix) || {}, res[0].top, ks);
    }).catch(function () { return analyse([], [], {}, 0, ks); });
    return Promise.all([liqP, logP]).then(function (r) {
      var liq = {}; ks.forEach(function (k, i) { liq[k] = Number(r[0][i]) / Math.pow(10, DST[k].d); });
      live[c] = { ok: true, at: Date.now(), liq: liq, pct: r[1].pct, late: r[1].late };
      return live[c];
    }, function () { live[c] = { ok: false, at: Date.now() - 150000 }; return live[c]; });
  }
  // 这一笔的数：付出多少、两边各收多少、预计到手多少
  function calc() {
    var s = SRC[src], d = DST[dst], p = pair(), amt = toWei(amtStr, s.d);
    if (!amt || amt <= 0n) return null;
    var a = Number(amt) / Math.pow(10, s.d), ours = amt * FEE_BPS / 10000n, oursN = Number(ours) / Math.pow(10, s.d);
    var galeN = p ? a * p.pct + p.fix : 0, outN = Math.max(0, a - galeN);
    return { s: s, d: d, p: p, amt: amt, a: a, ours: ours, oursN: oursN, galeN: galeN, outN: outN };
  }
  // 现在能不能跨：不能的话给一句原因（short 放按钮上，long 放卡片里）
  function check(c) {
    if (!info) return { wait: true, short: "正在检查秒到通道…" };
    if (!info.ok) return { short: "秒到通道暂时用不了", long: "现在没法确认 GaleBridge 的状态，为了你的币安全，先不让发交易。请走「本站通道」，或者过几分钟再来。" };
    var dObj = DST[dst];
    if (info.chains && info.chains[dObj.c] === false) return { short: dObj.chain + " 暂不可用", long: "当前未能核验通过 GaleBridge 的 " + dObj.chain + " 链合约或参数，已自动拦下防风险。请换其他目标链或稍后再试。" };
    var lv = live[dObj.c];
    if (!lv) return { wait: true, short: "正在读 " + dObj.chain + " 链上的情况…" };
    if (!lv.ok) return { short: "读不到 " + dObj.chain + " 链", long: "现在读不到 " + dObj.chain + " 链上 GaleBridge 的情况，没法确认它付不付得出，先不让发交易。过一会儿再点一次，或者换一个到账的币。", retry: true };
    if (!c) return { idle: true };
    var p = c.p; if (!p) return { short: "秒到通道暂时用不了", long: "这一对币现在查不到，换一个到账的币试试。" };
    if (c.a < p.min) return { short: "最少 " + p.min + " " + c.s.sym, long: "GaleBridge 一笔最少 " + p.min + " " + c.s.sym + "。" };
    if (c.a > p.max) return { short: "一笔最多 " + p.max.toLocaleString("en-US"), long: "GaleBridge 一笔最多 " + p.max.toLocaleString("en-US") + " " + c.s.sym + "，请分几笔。" };
    if (c.outN <= 0) return { short: "数量太小", long: "扣除目标链固定费（" + p.fix + " " + c.d.sym + "）后无可到账金额，请加大数量或换目标链。" };
    if (c.a > p.liq * 0.9) return { short: "对面的钱不够这一笔", long: "GaleBridge 在 " + c.d.chain + " 上的 " + c.d.sym + " 现在约有 " + Math.floor(p.liq).toLocaleString("en-US") + "，不够付这一笔。请把数量改小，或者换一个到账的币。" };
    if (p.late >= 3) return { short: "GaleBridge 现在付款慢", long: "链上看到最近有 " + p.late + " 笔存进去超过 3 分钟还没付到 " + c.d.chain + "，它可能在排队。先别跨，过几分钟再看，或者走「本站通道」。" };
    if (c.d.nonEvm) {
      var tv = tronCheck(tronRecv);
      if (tv.empty) return { needRecv: true, short: "请填波场收款地址", long: "" };
      if (!tv.ok) return { badRecv: true, short: "波场地址有误", long: tv.err };
    }
    if (account && bal[src] != null) {
      var paid = isFeePaid(c);
      var feeNeed = paid ? 0n : c.ours;
      var gasNeed = c.s.native ? (paid ? GAS_KEEP / 5n : GAS_KEEP) : 0n;
      var need = c.amt + feeNeed + gasNeed;
      if (bal[src] < need) {
        var totalStr = show(c.amt + feeNeed, c.s.d, 4);
        var feeLabel = paid ? "（服务费已付）" : "（含 0.3% 服务费）";
        var gasLabel = c.s.native ? (paid ? "，另外留 0.01 DAI 付 Gas" : "，另外留 0.05 DAI 付 Gas") : "";
        return { short: c.s.sym + " 余额不足", long: "这一笔要用 " + totalStr + " " + c.s.sym + feeLabel + gasLabel + "，钱包里不够。" };
      }
      if (!c.s.native && bal.DAI != null && bal.DAI < GAS_KEEP / 5n) return { short: "没有 DAI 付 Gas", long: "Anubis 上的 Gas 用 DAI 付，这个钱包里几乎没有 DAI。先转一点 DAI 进来。" };
    }
    return { ok: true };
  }

  // ---------- 画面 ----------
  var SVG_POL = '<svg class="u2d-csvg" width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#8247e5"/><path d="M15.8 9.2c-.3-.2-.7-.2-1 0l-2.3 1.3-1.6.9-2.3 1.3c-.3.2-.7.2-1 0l-1.8-1c-.3-.2-.5-.5-.5-.9V8.8c0-.4.2-.7.5-.9l1.8-1c.3-.2.7-.2 1 0l1.8 1c.3.2.5.5.5.9v1.3l1.6-.9V7.9c0-.4-.2-.7-.5-.9l-3.3-1.9c-.3-.2-.7-.2-1 0L4.3 7c-.3.2-.5.5-.5.9v3.8c0 .4.2.7.5.9l3.3 1.9c.3.2.7.2 1 0l2.3-1.3 1.6-.9 2.3-1.3c.3-.2.7-.2 1 0l1.8 1c.3.2.5.5.5.9v2c0 .4-.2.7-.5.9l-1.8 1c-.3.2-.7.2-1 0l-1.8-1c-.3-.2-.5-.5-.5-.9v-1.3l-1.6.9v1.3c0 .4.2.7.5.9l3.3 1.9c.3.2.7.2 1 0l3.3-1.9c.3-.2.5-.5.5-.9v-3.8c0-.4-.2-.7-.5-.9l-3.4-1.9z" fill="#fff"/></svg>';
  var SVG_BSC = '<svg class="u2d-csvg" width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#f0b90b"/><path d="M12 6.4l3.2 3.2-1.3 1.3-1.9-1.9-1.9 1.9-1.3-1.3L12 6.4zm0 11.2l-3.2-3.2 1.3-1.3 1.9 1.9 1.9-1.9 1.3 1.3-3.2 3.2zM6.4 12l1.3-1.3 1.3 1.3-1.3 1.3L6.4 12zm11.2 0l-1.3 1.3-1.3-1.3 1.3-1.3 1.3 1.3zM12 10.5l1.5 1.5-1.5 1.5-1.5-1.5 1.5-1.5z" fill="#fff"/></svg>';
  var SVG_ETH = '<svg class="u2d-csvg" width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#627eea"/><path d="M12 4.8l-4.5 7.4L12 14.9l4.5-2.7L12 4.8z" fill="#fff"/><path d="M12 16l-4.5-2.7L12 19.4l4.5-6.1L12 16z" fill="#dbe4ff"/></svg>';
  var SVG_TRX = '<svg class="u2d-csvg" width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#ef0027"/><path d="M6.4 7.1l11.5 2.1-6.5 9.1L6.4 7.1zm1.8 1.2l3.4 7.7 4.4-6.2-7.8-1.5z" fill="#fff"/></svg>';
  function chainSvg(key) { return key === "bsc" ? SVG_BSC : key === "ethereum" ? SVG_ETH : key === "tron" ? SVG_TRX : SVG_POL; }
  function tokIn(o, anubis) {
    var ch = anubis ? '<em class="u2d-ch ch-an" title="Anubis 链"></em>' : '<em class="u2d-ch ch-net" title="' + o.chain + ' 链">' + chainSvg(o.key) + "</em>";
    var sub = anubis ? "Anubis 链" : (o.sub ? o.chain + " · " + o.sub : o.chain + " 链");
    return '<span class="u2d-cw"><i class="u2d-coin ' + (o.sym === "USDT" ? "usdt" : "dai") + '"><img src="/icons/tokens/' + (o.sym === "USDT" ? "usdt" : "dai") + '.png?v=1" alt="" width="34" height="34">' + (o.sym === "USDT" ? "₮" : "◈") + "</i>" + ch + "</span><span><b>" + o.sym + "</b><small>" + sub + "</small></span>";
  }
  function tokBtn(side) { var o = side === "src" ? SRC[src] : DST[dst]; return '<button type="button" class="u2d-tok u2d-tb" data-side="' + side + '" aria-expanded="' + (pick === side ? "true" : "false") + '" aria-label="换一个币">' + tokIn(o, side === "src") + '<i class="u2d-car"></i></button>'; }
  function pickList(side) {
    var all = side === "src" ? SRC : DST, cur = side === "src" ? src : dst;
    return '<div class="u2d-pk' + (side === "dst" ? " gbx-pkdst" : "") + '"><p>' + (side === "src" ? "你要付出哪个币" : "你要到账哪个链 / 币") + "</p>" + Object.keys(all).filter(function (k) { return k !== cur; }).map(function (k) { return '<button type="button" class="u2d-tok" data-side="' + side + '" data-k="' + k + '">' + tokIn(all[k], side === "src") + "</button>"; }).join("") + "</div>";
  }
  function paintQbar() {
    var el = g("gbx-qbar"); if (!el) return;
    var s = SRC[src], sp = bal[src] || 0n; if (s.native) sp = sp > GAS_KEEP ? sp - GAS_KEEP : 0n;
    sp = sp * 10000n / (10000n + FEE_BPS);
    var items = sp > 0n
      ? [{ lb: "25%", v: show(sp * 25n / 100n, s.d, s.d === 6 ? 2 : 4) }, { lb: "50%", v: show(sp * 50n / 100n, s.d, s.d === 6 ? 2 : 4) }, { lb: "75%", v: show(sp * 75n / 100n, s.d, s.d === 6 ? 2 : 4) }, { lb: "100%", v: show(sp, s.d, s.d === 6 ? 2 : 4) }]
      : [{ lb: "50", v: "50" }, { lb: "100", v: "100" }, { lb: "500", v: "500" }, { lb: "1,000", v: "1000" }];
    var cur = String(amtStr || "").trim();
    el.innerHTML = items.map(function (it) { return '<button type="button" data-qv="' + it.v + '"' + (cur === it.v ? ' class="on"' : "") + (busy ? " disabled" : "") + ">" + it.lb + "</button>"; }).join("");
    [].forEach.call(el.querySelectorAll("button"), function (bt) { bt.onclick = function () { if (busy) return; var a = g("gbx-a"); if (!a) return; amtStr = bt.getAttribute("data-qv"); a.value = amtStr; paint(); }; });
  }
  function paintRecvSt() {
    var inp = g("gbx-recv"), st = g("gbx-recv-st");
    if (!inp || !st) return;
    var tv = tronCheck(tronRecv);
    inp.className = "gbx-rinput" + (tv.ok ? " ok" : !tv.empty ? " bad" : "");
    if (tv.empty) { st.className = "gbx-rst"; st.textContent = "请填写你自己的波场钱包或交易所 TRC20-USDT 充值地址（T 开头，34 位）"; }
    else if (tv.ok) { st.className = "gbx-rst ok"; st.textContent = "✓ 波场地址格式与校验码已通过，发币后直达该地址"; }
    else { st.className = "gbx-rst bad"; st.textContent = "⚠️ " + tv.err; }
  }
  function draw() {
    if (!host) return;
    var dObj = DST[dst];
    var recvHtml = dObj.nonEvm
      ? '<div class="gbx-recv"><div class="gbx-rh"><span>' + SVG_TRX + '<b>波场（TRC20）收款地址</b></span><button type="button" class="gbx-paste" id="gbx-paste">粘贴</button></div>' +
        '<input id="gbx-recv" class="gbx-rinput" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="请输入 T 开头的 34 位波场收款地址">' +
        '<p id="gbx-recv-st" class="gbx-rst"></p></div>'
      : "";
    host.innerHTML = '<div class="gbx"><section class="u2d-card u2d-main">' +
      '<div class="u2d-box"><div class="u2d-bh"><span class="u2d-tag from"><i></i>你付出</span><span class="u2d-balr">余额 <b id="gbx-b1">—</b><button type="button" class="u2d-max" id="gbx-max">全部</button></span></div>' +
      '<div class="u2d-bm"><input id="gbx-a" class="u2d-num" inputmode="decimal" autocomplete="off" placeholder="0">' + tokBtn("src") + '</div><div class="u2d-qbar" id="gbx-qbar"></div>' + (pick === "src" ? pickList("src") : "") + "</div>" +
      '<div class="u2d-mid"><i><svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 4v12m0 0-4.5-4.5M10 16l4.5-4.5"/></svg></i></div>' +
      '<div class="u2d-box end"><div class="u2d-bh"><span class="u2d-tag to"><i></i>预计到手</span><span>约 20 秒到</span></div>' +
      '<div class="u2d-bm"><output id="gbx-out" class="u2d-num zero">0</output>' + tokBtn("dst") + "</div>" + (pick === "dst" ? pickList("dst") : "") + "</div>" +
      recvHtml +
      '<button type="button" class="u2d-go" id="gbx-go"></button><p class="u2d-say" id="gbx-say"></p>' +
      '<div class="u2d-dt" id="gbx-q" hidden></div><div id="gbx-prog"></div>' +
      "</section>" +
      '<p class="gbx-note"><b>第三方 GaleBridge 服务</b>（非本站 / 非官方桥），支持 Polygon / BSC / Ethereum / TRON，实际到账以链上为准。</p>' +
      "</div>";
    var a = g("gbx-a"); a.value = amtStr; a.oninput = function () { amtStr = a.value.replace(/[^\d.]/g, ""); if (a.value !== amtStr) a.value = amtStr; paint(); };
    var rv = g("gbx-recv");
    if (rv) {
      rv.value = tronRecv;
      rv.oninput = function () { tronRecv = rv.value.replace(/\s+/g, ""); if (rv.value !== tronRecv) rv.value = tronRecv; paint(); };
    }
    var pb = g("gbx-paste");
    if (pb) {
      pb.onclick = function () {
        if (busy) return;
        if (navigator.clipboard && navigator.clipboard.readText) {
          navigator.clipboard.readText().then(function (txt) {
            if (!txt) return;
            tronRecv = String(txt).replace(/\s+/g, "");
            if (rv) rv.value = tronRecv;
            paint();
          }, function () { say("浏览器未开放剪贴板权限，请长按输入框直接粘贴", true); if (rv) rv.focus(); });
        } else { say("请长按输入框直接粘贴你的波场地址"); if (rv) rv.focus(); }
      };
    }
    g("gbx-max").onclick = function () {
      if (busy) return; if (bal[src] == null) return say("先连接钱包", true);
      var s = SRC[src], v = bal[src]; if (s.native) v = v > GAS_KEEP ? v - GAS_KEEP : 0n;
      v = v * 10000n / (10000n + FEE_BPS); // 留出 0.3% 服务费
      amtStr = show(v, s.d, s.d === 6 ? 2 : 4); a.value = amtStr; paint();
    };
    g("gbx-go").onclick = onGo;
    [].forEach.call(host.querySelectorAll(".u2d-tb"), function (b) { b.onclick = function () { if (busy) return; var sd = b.getAttribute("data-side"); pick = pick === sd ? null : sd; draw(); }; });
    [].forEach.call(host.querySelectorAll(".u2d-pk button"), function (b) { b.onclick = function () { if (busy) return; var k = b.getAttribute("data-k"); if (b.getAttribute("data-side") === "src") src = k; else dst = k; pick = null; draw(); }; });
    paint(); paintProg();
    loadLive(DST[dst].c).then(paint);
  }
  function paint() {
    var c = calc(), st = check(c), out = g("gbx-out"), q = g("gbx-q"), go = g("gbx-go"), b1 = g("gbx-b1");
    if (!out || !q || !go) return;
    if (b1) b1.textContent = bal[src] == null ? "—" : show(bal[src], SRC[src].d, SRC[src].d === 6 ? 2 : 4);
    paintQbar(); paintRecvSt();
    var okNum = c && c.p && info && info.ok;
    out.textContent = okNum ? num2(c.outN) : "0"; out.className = "u2d-num" + (okNum ? "" : " zero");
    var html = "";
    if (st.long) html += '<p class="u2d-warn">' + esc(st.long) + "</p>";
    if (okNum && c.d.key === "tron" && c.a < 500) {
      html += '<p class="gbx-tip">💡 波场链固定费 ' + c.p.fix + ' USDT（链上能量费），小额建议选 Polygon / BSC（固定费仅 0.1）；大额（≥ 500）走波场更划算。</p>';
    }
    if (okNum) {
      var paid = isFeePaid(c);
      var feeTxt = num2(c.galeN + (paid ? 0 : c.oursN)) + " " + c.s.sym;
      var tv = c.d.nonEvm ? tronCheck(tronRecv) : null;
      var recvTxt = c.d.nonEvm
        ? (tv && tv.ok ? esc(shortAddr(tv.addr)) + " · TRON (TRC20)" : "待填写波场收款地址")
        : ((account ? esc(A.short ? A.short(account) : shortAddr(account)) : "当前钱包") + " · " + c.d.chain);
      var feeTag = paid ? "本站 0.3% 已付，不重复收" : "含本站 0.3%";
      var feeSub = c.p.fix >= 1 ? feeTag + " · 目标链固定费 " + c.p.fix + " " + c.d.sym : feeTag;
      html += '<details class="u2d-fold" id="gbx-fold"' + (qOpen ? " open" : "") + '><summary><span class="u2d-fsum">约 20 秒 · 手续费约 ' + feeTxt + '</span><span class="u2d-fmore">详情</span></summary><div class="u2d-fbody"><dl class="u2d-rows">' +
        "<div><dt>手续费</dt><dd>约 " + feeTxt + '<small class="gbx-in">' + esc(feeSub) + "</small></dd></div>" +
        "<div><dt>到账地址</dt><dd>" + recvTxt + "</dd></div>" +
        "<div><dt>目标池深度</dt><dd>约 " + Math.floor(c.p.liq).toLocaleString("en-US") + " " + c.d.sym + "</dd></div>" +
        "<div><dt>钱包要确认</dt><dd>" + (paid ? "1 次（仅跨链，服务费已付）" : "2～3 次（授权、服务费、跨链）") + "</dd></div>" +
        "</dl></div></details>";
    }
    q.innerHTML = html; q.hidden = !html;
    var fd = g("gbx-fold"); if (fd) fd.ontoggle = function () { qOpen = fd.open; };
    go.textContent = busy ? "处理中…" : st.wait || st.retry || !info.ok || (info.chains && info.chains[DST[dst].c] === false) ? st.short : !account ? "连接钱包" : (!c ? "输入数量" : st.ok ? "开始秒到跨链，到账 " + c.d.sym : st.short); // 按钮上写明到账的是哪个币，点之前再看一眼
    go.className = "u2d-go" + (!busy && account && (!c || !st.ok) ? " off" : "");
  }
  function lock(on) {
    busy = on;
    if (host) [].forEach.call(host.querySelectorAll("#gbx-go, #gbx-max, #gbx-paste, #gbx-qbar button, .u2d-tb, .u2d-pk button"), function (b) { b.disabled = on; });
    var a = g("gbx-a"); if (a) a.readOnly = on;
    var rv = g("gbx-recv"); if (rv) rv.readOnly = on;
    paint();
  }

  // ---------- 钱包和读链 ----------
  function rd(chain, to, data) { return W.rpcOn(chain, "eth_call", [{ to: to, data: data }, "latest"]).then(function (x) { return BigInt(x && x !== "0x" ? x : "0x0"); }); }
  function loadBal() {
    if (!account) return Promise.resolve();
    return Promise.all([
      W.rpcOn("anubis", "eth_getBalance", [account, "latest"]).then(function (x) { bal.DAI = BigInt(x); }),
      rd("anubis", SRC.USDT.addr, SEL.balanceOf + word(account)).then(function (x) { bal.USDT = x; })
    ]).then(paint, function () { /* 读不到余额：先显示「—」，发交易前还会再查 */ });
  }
  function connect() {
    var eth;
    return A.wallets.choose().then(function (p) { eth = p; return A.wallets.ask(eth, { method: "eth_requestAccounts" }); }).then(function (a) { account = low(a[0]); return W.switchTo(eth, "anubis"); }).then(function () { return account; });
  }
  function ready() { return Promise.resolve().then(function () { return account ? W.switchTo(W.get(), "anubis") : connect(); }); }
  function wait(hash) {
    var tries = 0;
    return new Promise(function (ok, fail) {
      (function poll() {
        W.rpcOn("anubis", "eth_getTransactionReceipt", [hash]).then(function (r) {
          if (r) return r.status === "0x1" ? ok(r) : fail(new Error("这笔交易被链上拒绝了，币没有动（只花了一点 Gas）。"));
          if (++tries > 60) return fail(new Error("等了 2 分钟链上还没确认。别重复点：过一会儿刷新这一页再看。"));
          setTimeout(poll, 1500);
        }, function () { setTimeout(poll, 2500); });
      })();
    });
  }
  function sendTx(tx, label) {
    say("请在钱包里确认「" + label + "」");
    return A.wallets.ask(W.get(), { method: "eth_sendTransaction", params: [tx] }).then(function (h) { say(label + "已提交，等链上确认…"); return wait(h).then(function () { return h; }); });
  }
  function paidGet() {
    if (paidMem) return paidMem;
    try { return localStorage.getItem("gbx:paid") || ""; } catch (e) { return ""; }
  }
  function paidSet(k) {
    paidMem = k || "";
    try { if (k) localStorage.setItem("gbx:paid", k); else localStorage.removeItem("gbx:paid"); } catch (e) { /* 隐身/受限 WebView 靠内存变量兜底 */ }
  }
  // 服务费仅与付款钱包、付出币、数量和费率有关（单次有效）：改收款地址或换目标链重试都不重复收 0.3%
  function paidKey(c) { return account && c ? [account, c.s.addr, c.amt.toString(), FEE_BPS.toString()].join("|") : ""; }
  function isFeePaid(c) { return !!(c && c.ours > 0n && account && paidGet() === paidKey(c)); }
  function depositData(c, recv) {
    var rAddr = "";
    if (c.d.nonEvm) {
      var tv = tronCheck(recv);
      if (!tv.ok) throw new Error(tv.err || "波场收款地址校验未通过");
      rAddr = tv.addr;
    } else {
      rAddr = low(recv);
      if (!/^0x[0-9a-f]{40}$/.test(rAddr)) throw new Error("收款钱包地址格式不对");
    }
    var memo = c.d.c + "," + rAddr + "," + c.d.addr;
    if (!/^[0-9]+,[0-9A-Za-z]+,[0-9A-Za-z]+$/.test(memo)) throw new Error("跨链备注格式未通过安全检查");
    var hex = "";
    for (var i = 0; i < memo.length; i++) hex += ("0" + memo.charCodeAt(i).toString(16)).slice(-2);
    return SEL.deposit + word(c.s.addr) + word(c.amt.toString(16)) + word("60") + word(memo.length.toString(16)) + hex + "0".repeat((64 - hex.length % 64) % 64);
  }

  // ---------- 开始跨 ----------
  function onGo() {
    if (busy) return;
    if (!info || !info.ok) return void loadInfo(true).then(paint);
    if (info.chains && info.chains[DST[dst].c] === false) return void loadInfo(true).then(paint);
    if (!live[DST[dst].c] || !live[DST[dst].c].ok) return void loadLive(DST[dst].c, true).then(paint);
    if (!account) return void connect().then(function () { return loadBal(); }).then(paint, function (e) { say(nice(e), true); });
    var c0 = calc(); if (!c0) { say(""); var a = g("gbx-a"); if (a) a.focus(); return; }
    var st0 = check(c0);
    if (!st0.ok) {
      if (st0.needRecv || st0.badRecv) { var rv = g("gbx-recv"); if (rv) rv.focus(); }
      return;
    }
    var dst0 = dst, recv0 = DST[dst0].nonEvm ? tronRecv.trim() : account;
    lock(true); say("正在检查秒到通道…");
    var c, data, recv = recv0, startBlock = 0, hash = "";
    ready().then(function () { return Promise.all([loadInfo(true), loadLive(DST[dst0].c, true), loadBal()]); }).then(function () {
      if (dst !== dst0) throw new Error("目标链已切换，请重新点一次。");
      recv = DST[dst0].nonEvm ? tronRecv.trim() : account;
      if (recv !== recv0) throw new Error("收款地址已变化，请核对后重新点一次。");
      c = calc(); var st = check(c);
      if (!c || !st.ok) throw new Error(st.long || st.short || "现在不能跨，请稍后再试。");
      data = depositData(c, recv);
      return rd("anubis", c.s.addr, SEL.allowance + word(account) + word(GALE));
    }).then(function (allow) {
      if (allow >= c.amt) return;
      return sendTx({ from: account, to: c.s.addr, data: SEL.approve + word(GALE) + word(c.amt.toString(16)) }, "授权 " + c.s.sym + "（只授权这一笔的数量）");
    }).then(function () {
      // 发之前在节点上模拟一遍跨链那一笔：过不了就停在这，服务费还没收
      return W.rpcOn("anubis", "eth_call", [{ from: account, to: GALE, data: data }, "latest"]).catch(function () { throw new Error("模拟跨链这一笔没通过，为了安全没有发出去，服务费也没有收。请过几分钟再试，或者走「本站通道」。"); });
    }).then(function () {
      if (c.ours <= 0n) return;
      var key = paidKey(c);
      if (paidGet() === key) return;
      // DAI 也走合约转账：Anubis 上「直接转网络自带的 DAI」链上不认（估不出 Gas，钱包的确认按钮是灰的，2026-11-21 站长实测）
      var tx = { from: account, to: c.s.addr, data: SEL.transfer + word(PAYEE) + word(c.ours.toString(16)) };
      var feeLabel = "本站服务费 " + show(c.ours, c.s.d) + " " + c.s.sym;
      say("请在钱包里确认「" + feeLabel + "」");
      return A.wallets.ask(W.get(), { method: "eth_sendTransaction", params: [tx] }).then(function (fh) {
        paidSet(key); // 广播即落防重标记（含内存兜底），避免回执超时导致二次扣费
        say(feeLabel + "已提交，等链上确认…");
        return wait(fh).then(function () {
          try { fetch("/api/agg", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "record", type: "gale", tx: fh }) }).catch(function () {}); } catch (e) {}
        }, function (fe) {
          if (/被链上拒绝/.test(String((fe && fe.message) || fe || ""))) paidSet(""); // 仅当确认链上回滚才清标记，RPC 超时保留防重
          throw fe;
        });
      });
    }).then(function () {
      if (c.d.nonEvm) {
        return fetch("/api/gale?tron=top").then(function (r) { return r.json(); }).then(function (j) { startBlock = (j && j.ok && Number(j.top)) || 0; }, function () { startBlock = 0; });
      }
      return W.rpcOn(c.d.key, "eth_blockNumber", []).then(function (x) { startBlock = parseInt(x, 16); }, function () { startBlock = 0; });
    }).then(function () {
      var dstHint = c.d.nonEvm ? " → TRON (" + shortAddr(recv) + ")" : "";
      say("请在钱包里确认「跨链 " + show(c.amt, c.s.d) + " " + c.s.sym + dstHint + "」");
      return A.wallets.ask(W.get(), { method: "eth_sendTransaction", params: [{ from: account, to: GALE, data: data }] });
    }).then(function (h) {
      hash = h;
      pend = { h: h, k: c.d.k, a: account, recv: recv, out: c.outN, from: startBlock, t: Date.now() }; pendSave();
      say("跨链已提交，等 Anubis 确认…");
      paintProg();
      return wait(h);
    }).then(function () {
      paidSet(""); // 仅当跨链交易真正在链上确认成功后才清服务费防重标记
      say(""); amtStr = ""; var a = g("gbx-a"); if (a) a.value = "";
      lock(false); loadBal(); track();
    }, function (e) {
      var m = nice(e);
      if (hash) {
        var rejected = /被链上拒绝/.test(String((e && e.message) || e || ""));
        if (rejected) {
          m = "跨链这一笔在链上没成功，本金没有动。" + (paidGet() ? "刚才已付的服务费仍然有效，同一数量再点一次不会重复收。" : "");
          pend = null; pendSave(); paintProg();
        } else {
          // 仅 RPC 等回执超时：交易可能已上链，保留进度条与哈希，勿盲目清空
          m = "等 Anubis 回执超时，交易可能已上链。请先用下方哈希核对，切勿重复发送。";
        }
      } else if (/取消/.test(m) && paidGet()) {
        m = "你取消了跨链这一笔。服务费已经付过，同一数量再点一次不会重复收。";
      }
      lock(false); say(m, true); loadBal();
    });
  }

  // ---------- 到账进度 ----------
  function pendSave() { try { if (pend) localStorage.setItem("gbx:pend", JSON.stringify(pend)); else localStorage.removeItem("gbx:pend"); } catch (e) { /* 存不了：关页面回来就看不到进度条，不影响到账 */ } }
  function pendLoad() { try { var p = JSON.parse(localStorage.getItem("gbx:pend") || "null"); if (p && p.h && DST[p.k] && Date.now() - p.t < 6 * 3600e3) return p; } catch (e) { /* 忽略 */ } return null; }
  function paintProg() {
    var el = g("gbx-prog"); if (!el) return;
    if (!pend) { el.innerHTML = ""; return; }
    var d = DST[pend.k], sec = Math.floor((Date.now() - pend.t) / 1000), recv = pend.recv || pend.a;
    if (pend.done) {
      var where = d.nonEvm ? "在 TRON 链，已打到 " + esc(shortAddr(recv)) + "，请到对应钱包或交易所查收。" : "在 " + d.chain + " 链，到你的钱包里看余额。";
      el.innerHTML = '<div class="gbx-prog ok"><b>✅ 已到账 ' + esc(pend.got) + " " + d.sym + "</b><span>" + where + '</span><a href="' + d.scan + esc(pend.done) + '" target="_blank" rel="noopener">看这笔付款 ↗</a><button type="button" id="gbx-pok">知道了</button></div>';
      g("gbx-pok").onclick = function () { pend = null; pendSave(); paintProg(); };
      return;
    }
    el.innerHTML = '<div class="gbx-prog"><b>⏳ 正在跨到 ' + d.chain + "：预计到手约 " + num2(pend.out) + " " + d.sym + (d.nonEvm ? "（" + esc(shortAddr(recv)) + "）" : "") + "</b>" +
      (sec < 180 ? "<span>一般 20 秒左右到账，已等 " + sec + " 秒。可以关掉这一页，回来还能看到。</span>"
        : '<span class="bad">已经等了 ' + Math.floor(sec / 60) + " 分钟，比平时慢。币在 GaleBridge 的合约里，不会凭空消失；请拿下面这笔交易的哈希到 galebridge.net 查，或者找 GaleBridge 的客服。本站查不到它内部的订单。</span>") +
      "<code>" + esc(pend.h) + '</code><button type="button" id="gbx-pcp">复制交易哈希</button></div>';
    g("gbx-pcp").onclick = function () { try { navigator.clipboard.writeText(pend.h); say("已复制"); } catch (e) { /* 复制不了就让客户长按选中 */ } };
  }
  function track() {
    clearTimeout(timer);
    if (!pend || pend.done) return;
    var cur = pend, d = DST[cur.k];
    var go = function () {
      if (pend !== cur || cur.done) return;
      if (d.nonEvm) {
        var recv = cur.recv || "";
        if (!tronCheck(recv).ok) { paintProg(); return; }
        var minRaw = cur.out > 0 ? Math.max(1, Math.floor(cur.out * 0.5 * Math.pow(10, d.d))) : 0;
        fetch("/api/gale?tron=track&to=" + encodeURIComponent(recv) + "&from=" + (cur.from || 0) + "&since=" + (cur.t || 0) + (minRaw > 0 ? "&min=" + minRaw : ""))
          .then(function (r) { return r.json(); })
          .then(function (j) {
            if (pend !== cur || cur.done) return;
            if (j && j.ok && j.found && j.tx && j.raw) {
              cur.done = String(j.tx).replace(/^0x/i, ""); cur.got = show(BigInt(j.raw), d.d, 2); pendSave(); paintProg(); loadBal();
              return;
            }
            paintProg(); timer = setTimeout(go, Date.now() - cur.t < 120000 ? 4500 : 15000);
          }, function () { if (pend === cur && !cur.done) { paintProg(); timer = setTimeout(go, 8000); } });
        return;
      }
      var from = cur.from ? "0x" + cur.from.toString(16) : "latest";
      W.rpcOn(d.key, "eth_getLogs", [{ address: DGALE[d.c], topics: [PAY, null, "0x" + word(d.addr), "0x" + word(cur.a)], fromBlock: from, toBlock: "latest" }]).then(function (logs) {
        if (pend !== cur || cur.done) return;
        if (logs && logs.length) {
          var l = logs[logs.length - 1];
          cur.done = l.transactionHash; cur.got = show(BigInt(l.data), d.d, 2); pendSave(); paintProg(); loadBal();
          return;
        }
        paintProg(); timer = setTimeout(go, Date.now() - cur.t < 120000 ? 4000 : 15000);
      }, function () { if (pend === cur && !cur.done) { paintProg(); timer = setTimeout(go, 8000); } });
    };
    go();
  }

  // 从「本站通道」切过来：客户在那边选好的到账链、到账币、数量一起带过来。以前每次都从「Polygon 的 DAI」重新开始，
  // 客户选的明明是 USDT，切过来没留意就跨成了 DAI（站长 2026-12-25 转来的客户反馈；链上核过：选 USDT 的都付了 USDT，桥没付错）
  function preset(o) {
    if (busy || !o) return;
    var k = Object.keys(DST).filter(function (x) { return DST[x].key === o.net && DST[x].sym === o.sym; })[0]; if (!k) return;
    src = "DAI"; dst = k; pick = null; amtStr = String(o.amt || "");
  }
  function unmount() { clearTimeout(timer); timer = null; host = null; }
  function mountIn(el, id) {
    rid = id; host = el;
    if (!hooked) {
      hooked = true;
      try { A.wallets.onAccounts(function (a) { account = a && a[0] ? low(a[0]) : null; bal = {}; if (host) { paint(); loadBal(); } }); } catch (e) { /* 忽略 */ }
      window.addEventListener("hashchange", function () { try { if (location.hash.indexOf("#/usdt") !== 0) unmount(); } catch (e) { /* 忽略 */ } });
    }
    pend = pend || pendLoad();
    draw();
    loadInfo().then(paint);
    (account ? Promise.resolve() : A.wallets.silent().then(function (a) { if (a) account = low(a); }, function () { /* 没连过就等客户点 */ }))
      .then(function () { paint(); return loadBal(); }).then(function () { if (pend && (!account || pend.a === account)) track(); }, function () { /* 忽略 */ });
  }
  A.gale = { mount: mountIn, unmount: unmount, preset: preset, _tronCheck: tronCheck, _analyse: analyse };
  // 老网址 #/gale：转到跨链桥页并选好秒到通道
  A.pages.gale = function () {
    try { sessionStorage.setItem("u2d:mode", "fast"); } catch (e) { /* 存不了就落在本站通道，客户自己点一下 */ }
    location.replace("#/usdt");
  };
})();
