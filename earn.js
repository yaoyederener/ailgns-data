// 💧 流动性助手（#/earn，站长 2026-12-07：「官方出了 LP 质押协议有分红，很多人手上只有一种币，不会添加 LP、质押、撤池子、领奖励；做成单币一键整合操作，客户一步步按下去即可」）
//   · 全程 100% 非托管、直连官方合约（HelixRouter 0x05279359… 加/拆流动性 0 税；GaugeLPManager 0x5ddc8a13… 质押/撤出/领排放；LFEO 0xa4e36220… 领返还）
//   · 单币智能配平：支持单币 DAI / AiLGNS / LGNS / gLGNS / USDT / A（或已有双币直接合成、已有未质押 LP 直接质押）
//     - 卖 AiLGNS / LGNS 自动优先走本站 OTC 扫买单（仅 1% 手续费，直接避开 DEX 12%~50% 高卖税）
//     - 买 LGNS 自动比价本站 OTC vs DEX（谁到手多走谁，通常 OTC 多拿 20%~40%）
//     - 买卖 gLGNS 自动比价本站 OTC / GlgnsInstantMM（2 秒秒成，1% 费）vs DEX
//     - 买 AiLGNS / USDT / A 走 RocketSwap V2 0% 买税直连
//   · 自动按真实兑换比例求解最优拆分比 f = 1 / (1 + pSell * pPool / pBuy)，尽量不留未配对余币；每步完成后现读最新余额再执行下一步，支持断点续跑
(function () {
  "use strict";

  var A = window.AIL;
  var K = function () { return A.otcKit; };
  function T(s) { try { return window.AIL_LANG_T ? window.AIL_LANG_T(s) : s; } catch (e) { return s; } }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }

  // 合约地址（全部已登记在 lib/addresses.js 且链上实测通过）
  var DAI          = "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14";
  var AILGNS       = "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb";
  var LGNS         = "0x4d1d808a081fdac440703b3765fc61f8028c06b8";
  var GLGNS        = "0xf140a92c156e76f5a1d3d6f96284b250330f8f4c";
  var USDT         = "0xdfb6a28bc6dc51fed17c27c880f2c66cdd040a3e";
  var ATOK         = "0xa921267c56b3a57696d6fd7949c9fad0a8e0c177";

  var HELIX_ROUTER = "0x0527935979d10685b8571fa02a8dedbd6f3024e3"; // 官方 HelixRouter（加/拆流动性 0 税）
  var V2_ROUTER    = "0x3e412e02b6157fbe80b6c6697f3ce1142e629019"; // RocketSwap V2 Router02（买币 0 买税，仅 0.3% AMM 费）
  var GLGNS_MM     = "0x7f2bcee23a684600da73b668cfaa7c0efe01a25b"; // 本站 gLGNS 原子秒成做市合约（1% 费）
  var GAUGE_MGR    = "0x5ddc8a13eabda89593beb885ab8b2afda26a3587"; // 官方 GaugeLPManager（质押/撤出/领排放）
  var GAUGE_REG    = "0x8b52b9e85f7ce788c2c141cc2eb98965c705abb0"; // 官方 GaugeRegistry（statusOf）
  var GAUGE_VOT    = "0x81a42a20f754dbecf7aee69685d844a880dea618"; // 官方 GaugeVoter（weightOf）
  var GAUGE_HLT    = "0xb8bc3c6b90aadd9aff393ecb4297b7fd6876f510"; // 官方 GaugeHealth（latest -> capBps）
  var GAUGE_DIST   = "0xdb752f219a79c8d9d6f6674e5ea295c2c5431d1f"; // 官方每日排放分发合约（latestDay）
  var CLOCK        = "0x6c5352e15a8327c3f44898fe220100edc2989c58"; // 官方 Clock（currentEpoch）
  var LFEO         = "0xa4e362201f74a9ea4f227b941026ce6c9397c196"; // 官方 LFEO 返还仓位合约
  var CLOCK_START  = 1790524800;
  var TOPIC_DIST   = "0x9ab1f227ac68ed053b161511ab619ab07a2cfba0b4918c5eccc252150aa1da3c";
  var DAY_CACHE_K  = "ailgns-gauge-day-v1";

  var TOKENS = {
    dai:    { k: "dai",    sym: "DAI",    addr: DAI,    dec: 18, dp: 2, ico: "icons/tokens/dai.png?v=1",    otc: "" },
    ailgns: { k: "ailgns", sym: "AiLGNS", addr: AILGNS, dec: 18, dp: 4, ico: "icons/tokens/ailgns.png?v=1", otc: "ailgns" },
    lgns:   { k: "lgns",   sym: "LGNS",   addr: LGNS,   dec: 9,  dp: 2, ico: "icons/tokens/lgns.png?v=1",   otc: "lgns" },
    glgns:  { k: "glgns",  sym: "gLGNS",  addr: GLGNS,  dec: 18, dp: 6, ico: "icons/tokens/glgns.png?v=1",  otc: "glgns" },
    usdt:   { k: "usdt",   sym: "USDT",   addr: USDT,   dec: 6,  dp: 2, ico: "icons/tokens/usdt.png?v=1",   otc: "" },
    a:      { k: "a",      sym: "A",      addr: ATOK,   dec: 18, dp: 2, ico: "icons/tokens/a.png?v=1",      otc: "" }
  };

  // 官方 5 个流动性池（链上实测全部 token0 = AiLGNS，token1 = 对应配对币）
  var POOLS = [
    { id: "glgns", name: "AiLGNS / gLGNS", pair: "0xbfaae809c1803ec4ae73a506309b3036c48d65a8", tkA: "ailgns", tkB: "glgns", kind: "卫星池", hot: 1 },
    { id: "lgns",  name: "AiLGNS / LGNS",  pair: "0xc5029d6e80d2fdce321b2b51010e9ce3b1edf1a2", tkA: "ailgns", tkB: "lgns",  kind: "卫星池", hot: 1 },
    { id: "dai",   name: "AiLGNS / DAI",   pair: "0x0a1cce65d995c6c5100e6f5ba3c388ef34cecaf0", tkA: "ailgns", tkB: "dai",   kind: "主池",   hot: 0 },
    { id: "a",     name: "AiLGNS / A",     pair: "0x39ba6313f3c59cac5611b8cf308d084551e9d60f", tkA: "ailgns", tkB: "a",     kind: "卫星池", hot: 0 },
    { id: "usdt",  name: "AiLGNS / USDT",  pair: "0x8a36a456e95cd55ea8cbd79ccc798fd1f716db68", tkA: "ailgns", tkB: "usdt",  kind: "卫星池", hot: 0 }
  ];
  var POOL_MAP = {}; POOLS.forEach(function (p) { POOL_MAP[p.id] = p; });

  var SEL = {
    bal: "0x70a08231", allow: "0xdd62ed3e", approve: "0x095ea7b3",
    reserves: "0x0902f1ac", totalSupply: "0x18160ddd",
    getAmountsOut: "0xd06ca61f", swapV2Fee: "0x5c11d795",
    addLp: "0xe8e33700", remLp: "0x44483d53",
    gmmBuy: "0xfe7767ee", gmmSell: "0xb265d0a3",
    lpOf: "0x963fdeb3", pending: "0xb3204c26", totalActive: "0x5ce84e86",
    deposit: "0x47e7ef24", exit: "0xef693bed", claim: "0x1e83409a",
    statusOf: "0x97a5d5b5", weightOf: "0x8935ced5", hltLatest: "0x4a4aac1a",
    curEpoch: "0x76671808", distDay: "0x80bc7175",
    lfeoList: "0x50ddc4c8", lfeoClaimable: "0x513bed12", lfeoClaim: "0x379607f5"
  };

  // 官方每周 DAO Gauge 基础排放预算（链上回执 0xbf8353f4 核验：2019.2308 × weight × capBps = 804.06 + 205.46 AiLGNS/周，年化 ×52 周 / 在押 TVL）
  var EPOCH_BUDGET_AIL = 2019.230769;
  var MIN_STAKE_DAI = 100;
  var GAS_KEEP_DAI = 250000000000000000n; // 留 0.25 DAI 付多步 Gas
  var LFEO_MAX = 20;

  var pageId = 0, account = null, hooked = false, busy = false;
  var tab = "zap"; // zap | claim | exit
  var selPoolId = "glgns"; // 默认选中年化最高的 AiLGNS / gLGNS
  var payMode = "dai"; // dai | ailgns | lgns | glgns | usdt | a | dual
  var amtStr = "", amtAStr = "", amtBStr = "";
  var exitPoolId = "glgns", exitPct = 100;
  var poolData = null; // { epoch, ailPx, tokPx:{}, pools:{ id: {...} } }
  var userData = null; // { bals:{}, lpBal:{}, staked:{}, pending:{}, lfeo:[] }
  var quoteSeq = 0, curPlan = null, planLoading = false;
  var runSteps = null, sayMsg = "", sayKind = "", sayTx = "";

  function u(v) {
    if (typeof v === "string" && /^0x[0-9a-fA-F]+$/.test(v)) return v.slice(2).toLowerCase().padStart(64, "0");
    return BigInt(v || 0).toString(16).padStart(64, "0");
  }
  function bi(h) { try { return h && h.length >= 3 ? BigInt(h) : 0n; } catch (e) { return 0n; } }
  function word(h, i) { return "0x" + String(h || "").slice(2 + i * 64, 66 + i * 64); }
  function pow10(d) { return 10n ** BigInt(d); }
  function toNum(w, dec) { return Number(w || 0n) / Math.pow(10, dec); }
  function parseDec(str, dec) {
    str = String(str || "").replace(/,/g, "").trim();
    if (!str || !/^\d+(\.\d*)?$/.test(str)) return 0n;
    var p = str.split("."), whole = p[0] || "0", frac = (p[1] || "").slice(0, dec).padEnd(dec, "0");
    try { return BigInt(whole) * pow10(dec) + BigInt(frac || "0"); } catch (e) { return 0n; }
  }
  function fmtBig(w, dec, dp) {
    if (!w || w <= 0n) return "0";
    dp = dp == null ? 4 : dp;
    var v = Number(w) / Math.pow(10, dec);
    if (!isFinite(v)) return "0";
    if (v > 0 && v < Math.pow(10, -dp)) return "<" + Math.pow(10, -dp).toFixed(dp);
    return v.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: dp });
  }
  function fmtNum(v, dp) {
    if (!(v > 0) || !isFinite(v)) return "0";
    dp = dp == null ? 2 : dp;
    return v.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: dp });
  }
  function fmtTvl(v) {
    if (!(v > 0) || !isFinite(v)) return "0";
    var lg = window.AIL_LANG || "zh";
    if (lg === "zh" || lg === "hant") {
      if (v >= 1e8) return (v / 1e8).toFixed(2) + " " + T("亿 DAI");
      return fmtNum(v / 10000, 1) + " " + T("万 DAI");
    }
    if (v >= 1e6) return "$" + (v / 1e6).toFixed(2) + "M";
    if (v >= 1e3) return "$" + (v / 1e3).toFixed(1) + "K";
    return "$" + fmtNum(v, 0);
  }
  function floorStr(w, dec, dp) {
    if (!w || w <= 0n) return "";
    var cut = pow10(Math.max(0, dec - dp)), q = w / cut, p = pow10(dp);
    var i = q / p, f = (q % p).toString().padStart(dp, "0").replace(/0+$/, "");
    return i.toString() + (f ? "." + f : "");
  }
  function read(to, data) { return A.bcall ? A.bcall(to, data) : A.rpc("eth_call", [{ to: to, data: data }, "latest"]); }
  function say(msg, kind, tx) {
    sayMsg = msg || ""; sayKind = kind || ""; sayTx = tx || "";
    var el = document.getElementById("en-say");
    if (!el) return;
    if (!sayMsg) { el.hidden = true; el.innerHTML = ""; return; }
    el.hidden = false;
    el.className = "en-say" + (sayKind ? " " + sayKind : "");
    el.innerHTML = "<span>" + esc(sayMsg) + "</span>" +
      (sayTx ? ' <a class="en-txa" href="#/scan/tx/' + esc(sayTx) + '">' + T("查看链上记录") + " →</a>" : "");
  }
  function paintRunSteps() {
    var el = document.getElementById("en-prog");
    if (!el) return;
    if (!runSteps || !runSteps.length) { el.hidden = true; el.innerHTML = ""; return; }
    el.hidden = false;
    el.innerHTML = runSteps.map(function (st, idx) {
      var ic = st.st === "done" ? "✓" : st.st === "err" ? "!" : st.st === "now" ? "…" : String(idx + 1);
      return '<div class="en-ps ' + st.st + '"><i>' + ic + '</i><div><b>' + esc(st.title) + '</b>' + (st.sub ? '<small>' + esc(st.sub) + '</small>' : '') + '</div></div>';
    }).join("");
  }

  // ---------- 1. 读链：5 池实时 TVL / 链上实发年化 / 状态 ----------
  function readDayCache() {
    try {
      var c = JSON.parse(localStorage.getItem(DAY_CACHE_K) || "null");
      if (c && c.day > 0 && c.map && typeof c.map === "object") return c;
    } catch (e) {}
    return null;
  }
  function parseDistLogs(logs, out) {
    if (!Array.isArray(logs)) return;
    for (var i = 0; i < logs.length; i++) {
      var lg = logs[i];
      if (!lg || !lg.topics || lg.topics.length < 2 || !lg.data || lg.data.length < 130) continue;
      var pr = ("0x" + String(lg.topics[1]).slice(-40)).toLowerCase();
      var netLp = toNum(bi(word(lg.data, 1)), 18);
      if (!(netLp > 0)) netLp = toNum(bi(word(lg.data, 0)), 18);
      if (netLp > 0) out[pr] = netLp;
    }
  }
  function loadRealDailyEmit(day, headNum, headTs) {
    var stale = readDayCache();
    if (!(day > 0 && headNum > 0 && headTs > 0)) return Promise.resolve(stale ? stale.map : null);
    if (stale && stale.day === day && Object.keys(stale.map).length >= 2) return Promise.resolve(stale.map);
    var dayTopic = "0x" + u(day);
    var estFrom = Math.max(1, headNum - Math.max(0, headTs - (CLOCK_START + day * 86400)) - 300);
    var estTo = Math.min(headNum, estFrom + 4500);
    var queryWin = function (f, t, tp) {
      return ["eth_getLogs", [{ address: GAUGE_MGR, fromBlock: "0x" + f.toString(16), toBlock: "0x" + t.toString(16), topics: [TOPIC_DIST, null, tp] }]];
    };
    return A.rpcMany([queryWin(estFrom, estTo, dayTopic)]).then(function (r1) {
      var out = {};
      parseDistLogs(r1 && r1[0], out);
      if (Object.keys(out).length > 0) {
        try { localStorage.setItem(DAY_CACHE_K, JSON.stringify({ day: day, at: Date.now(), map: out })); } catch (e) {}
        return out;
      }
      var extra = [];
      if (estTo < headNum) extra.push(queryWin(estTo + 1, Math.min(headNum, estTo + 4500), dayTopic));
      if (estFrom > 1) extra.push(queryWin(Math.max(1, estFrom - 4500), estFrom - 1, dayTopic));
      if (day > 1) {
        var pf = Math.max(1, headNum - Math.max(0, headTs - (CLOCK_START + (day - 1) * 86400)) - 300);
        extra.push(queryWin(pf, Math.min(headNum, pf + 4500), "0x" + u(day - 1)));
      }
      if (!extra.length) return stale ? stale.map : null;
      return A.rpcMany(extra).then(function (r2) {
        if (Array.isArray(r2)) r2.forEach(function (ls) { parseDistLogs(ls, out); });
        if (Object.keys(out).length > 0) {
          try { localStorage.setItem(DAY_CACHE_K, JSON.stringify({ day: day, at: Date.now(), map: out })); } catch (e) {}
          return out;
        }
        return stale ? stale.map : null;
      }, function () { return stale ? stale.map : null; });
    }, function () { return stale ? stale.map : null; });
  }
  function loadPools() {
    var calls = [
      ["eth_call", [{ to: CLOCK, data: SEL.curEpoch }, "latest"]],
      ["eth_call", [{ to: GAUGE_DIST, data: SEL.distDay }, "latest"]],
      ["eth_getBlockByNumber", ["latest", false]]
    ];
    POOLS.forEach(function (p) {
      calls.push(["eth_call", [{ to: p.pair, data: SEL.reserves }, "latest"]]);
      calls.push(["eth_call", [{ to: p.pair, data: SEL.totalSupply }, "latest"]]);
      calls.push(["eth_call", [{ to: GAUGE_REG, data: SEL.statusOf + u(p.pair) }, "latest"]]);
      calls.push(["eth_call", [{ to: GAUGE_HLT, data: SEL.hltLatest + u(p.pair) }, "latest"]]);
      calls.push(["eth_call", [{ to: GAUGE_MGR, data: SEL.totalActive + u(p.pair) }, "latest"]]);
      calls.push(["eth_call", [{ to: p.pair, data: SEL.bal + u(GAUGE_MGR) }, "latest"]]);
    });
    return A.rpcMany(calls).then(function (rs) {
      var epoch = Number(bi(rs[0]) || 11n);
      var distDay = Number(bi(rs[1]) || 0n);
      var headBlk = rs[2] || {};
      var headNum = headBlk.number ? Number(bi(headBlk.number)) : 0;
      var headTs = headBlk.timestamp ? Number(bi(headBlk.timestamp)) : 0;
      // 读当前 epoch 投票权重（若当期尚未定稿，并行回退上一期）+ 链上最新每日真实发奖量
      var wCalls = [];
      POOLS.forEach(function (p) {
        wCalls.push(["eth_call", [{ to: GAUGE_VOT, data: SEL.weightOf + u(epoch) + u(p.pair) }, "latest"]]);
        wCalls.push(["eth_call", [{ to: GAUGE_VOT, data: SEL.weightOf + u(Math.max(1, epoch - 1)) + u(p.pair) }, "latest"]]);
      });
      return Promise.all([A.rpcMany(wCalls), loadRealDailyEmit(distDay, headNum, headTs)]).then(function (arr) {
        var ws = arr[0], dailyMap = arr[1];
        // 先用 AiLGNS/DAI 主池算出 AiLGNS 的 DAI 实时价格
        var daiIdx = 3 + 2 * 6; // POOLS[2] = dai
        var rDaiPool = rs[daiIdx];
        var rAil0 = bi(word(rDaiPool, 0)), rDai0 = bi(word(rDaiPool, 1));
        var ailPx = (rAil0 > 0n && rDai0 > 0n) ? (toNum(rDai0, 18) / toNum(rAil0, 18)) : 910;
        var tokPx = { dai: 1, ailgns: ailPx, usdt: 1 };
        var map = {};
        POOLS.forEach(function (p, i) {
          var base = 3 + i * 6;
          var r0 = bi(word(rs[base], 0)), r1 = bi(word(rs[base], 1));
          var sup = bi(rs[base + 1]);
          var status = Number(bi(rs[base + 2])); // 1 = 生效中, 0 = 待处理
          var hlt = rs[base + 3] || "";
          var score = hlt.length >= 130 ? Number(bi(word(hlt, 1))) : 0;
          var capBps = hlt.length >= 194 ? Number(bi(word(hlt, 2))) : 5000;
          var activeLp = bi(rs[base + 4]);
          var gaugeLp = bi(rs[base + 5]);
          var wCur = Number(bi(ws[i * 2])), wPrev = Number(bi(ws[i * 2 + 1]));
          var weightBps = wCur > 0 ? wCur : wPrev;
          var tkB = TOKENS[p.tkB];
          var aNum = toNum(r0, 18), bNum = toNum(r1, tkB.dec);
          var bPx = bNum > 0 ? (aNum * ailPx / bNum) : 0;
          if (p.tkB !== "dai" && p.tkB !== "usdt" && bPx > 0) tokPx[p.tkB] = bPx;
          // USDT 池实测可能偏斜，用双边实价相加更准
          var tvl = p.tkB === "usdt" ? (aNum * ailPx + bNum * 1) : (aNum * ailPx * 2);
          var stakedLpRef = activeLp > 0n ? activeLp : gaugeLp;
          var stakedRatio = sup > 0n ? Math.min(1, toNum(stakedLpRef, 18) / toNum(sup, 18)) : 0;
          var stakedTvl = tvl * stakedRatio;
          var lpPx = sup > 0n ? (tvl / toNum(sup, 18)) : 0;
          var realDaily = dailyMap ? Number(dailyMap[p.pair.toLowerCase()] || 0) : 0;
          var dailyAil = (status === 1 && realDaily > 0)
            ? realDaily
            : ((status === 1 && weightBps > 0 && capBps > 0) ? (EPOCH_BUDGET_AIL * (weightBps / 10000) * (capBps / 10000) / 7) : 0);
          var epochAil = dailyAil * 7;
          var apr = (dailyAil > 0 && stakedTvl > 1000) ? ((dailyAil * 365 * ailPx) / stakedTvl * 100) : 0;
          var apy = apr > 0 ? ((Math.pow(1 + (apr / 100) * (3 / 365), 365 / 3) - 1) * 100) : 0;
          map[p.id] = {
            id: p.id, r0: r0, r1: r1, sup: sup, status: status, active: status === 1,
            score: score, capBps: capBps, weightBps: weightBps,
            activeLp: activeLp, gaugeLp: gaugeLp, tvl: tvl, stakedTvl: stakedTvl, lpPx: lpPx,
            bPx: bPx, epochAil: epochAil, dailyAil: dailyAil, apr: apr, apy: apy
          };
        });
        poolData = { epoch: epoch, distDay: distDay, ailPx: ailPx, tokPx: tokPx, pools: map };
        if (A.isCurrent(pageId)) { paintAll(); scheduleQuote(); }
        return poolData;
      });
    }, function () { return poolData; });
  }

  // ---------- 2. 读链：用户余额、在押 LP、钱包未押 LP、待领排放、LFEO ----------
  function loadUser() {
    if (!account) { userData = null; if (A.isCurrent(pageId)) paintAll(); return Promise.resolve(null); }
    var a = account, calls = [];
    var tKeys = ["dai", "ailgns", "lgns", "glgns", "usdt", "a"];
    tKeys.forEach(function (k) { calls.push(["eth_call", [{ to: TOKENS[k].addr, data: SEL.bal + u(a) }, "latest"]]); });
    POOLS.forEach(function (p) {
      calls.push(["eth_call", [{ to: p.pair, data: SEL.bal + u(a) }, "latest"]]);
      calls.push(["eth_call", [{ to: GAUGE_MGR, data: SEL.lpOf + u(p.pair) + u(a) }, "latest"]]);
      calls.push(["eth_call", [{ to: GAUGE_MGR, data: SEL.pending + u(p.pair) + u(a) }, "latest"]]);
    });
    calls.push(["eth_call", [{ to: LFEO, data: SEL.lfeoList + u(a) }, "latest"]]);
    return A.rpcMany(calls).then(function (rs) {
      var bals = {}, lpBal = {}, staked = {}, pending = {};
      tKeys.forEach(function (k, i) { bals[k] = bi(rs[i]); });
      POOLS.forEach(function (p, i) {
        var b = tKeys.length + i * 3;
        lpBal[p.id] = bi(rs[b]);
        staked[p.id] = bi(rs[b + 1]);
        pending[p.id] = bi(rs[b + 2]);
      });
      var lfeoHex = rs[tKeys.length + POOLS.length * 3] || "", lfeoIds = [];
      if (lfeoHex && lfeoHex.length >= 130) {
        var ln = Number(bi(word(lfeoHex, 1)));
        for (var li = 0; li < Math.min(ln, LFEO_MAX); li++) lfeoIds.push(Number(bi(word(lfeoHex, 2 + li))));
      }
      var lfeoP = lfeoIds.length
        ? A.rpcMany(lfeoIds.map(function (lid) { return ["eth_call", [{ to: LFEO, data: SEL.lfeoClaimable + u(lid) }, "latest"]]; }))
          .then(function (lr) {
            return lfeoIds.map(function (lid, idx) { return { id: lid, amt: bi(lr[idx]) }; }).filter(function (x) { return x.amt > 0n; });
          }, function () { return []; })
        : Promise.resolve([]);
      return lfeoP.then(function (lfeos) {
        userData = { bals: bals, lpBal: lpBal, staked: staked, pending: pending, lfeo: lfeos };
        // 如果当前撤池子选中的池没质押，自动切到有质押的池
        if (!(staked[exitPoolId] > 0n)) {
          var hit = POOLS.filter(function (p) { return staked[p.id] > 0n; })[0];
          if (hit) exitPoolId = hit.id;
        }
        if (A.isCurrent(pageId)) { paintAll(); scheduleQuote(); }
        return userData;
      });
    }, function () { return userData; });
  }

  // ---------- 3. V2 实时报价 + 本站 OTC / GlgnsInstantMM 智能最优比价 ----------
  function v2Quote(tokIn, tokOut, amtIn) {
    if (amtIn <= 0n || tokIn.toLowerCase() === tokOut.toLowerCase()) return Promise.resolve(amtIn);
    var data = SEL.getAmountsOut + u(amtIn) + u(64) + u(2) + u(tokIn) + u(tokOut);
    return read(V2_ROUTER, data).then(function (h) {
      if (!h || h.length < 2 + 64 * 4) return 0n;
      return bi(word(h, 3));
    }, function () { return 0n; });
  }

  // 智能报价：把 fromKey 换成 toKey（必经 DAI 或直兑），返回最优通道 + 预计到手 + 省钱说明
  function bestSwapQuote(fromKey, toKey, amtIn) {
    if (fromKey === toKey || amtIn <= 0n) {
      return Promise.resolve({ fromKey: fromKey, toKey: toKey, amtIn: amtIn, out: amtIn, via: "keep", label: T("无需兑换") });
    }
    var tkF = TOKENS[fromKey], tkT = TOKENS[toKey];
    // 买币：DAI -> token
    if (fromKey === "dai") {
      var dexP = v2Quote(DAI, tkT.addr, amtIn);
      var otcP = tkT.otc ? K().otcQuote(tkT.otc, true, amtIn).catch(function () { return null; }) : Promise.resolve(null);
      return Promise.all([dexP, otcP]).then(function (r) {
        var dexOut = r[0] || 0n, otcQ = r[1];
        // OTC 覆盖 ≥92% 金额且到手比 DEX 更多 → 走本站 OTC（例如买 LGNS 通常多拿 20%~45%！）
        if (otcQ && otcQ.out > 0n && otcQ.pay * 100n >= amtIn * 92n && otcQ.out > dexOut) {
          var pctMore = dexOut > 0n ? Number((otcQ.out - dexOut) * 1000n / dexOut) / 10 : 0;
          return {
            fromKey: fromKey, toKey: toKey, amtIn: otcQ.pay, out: otcQ.out, via: "otc", otcQ: otcQ,
            label: T("本站 OTC 扫单（含 1% 费）"),
            saveTxt: pctMore >= 1 ? (T("比 DEX 多拿") + " +" + pctMore.toFixed(1) + "% " + tkT.sym) : ""
          };
        }
        // gLGNS 若走 GlgnsInstantMM（1% 费）vs DEX（0.3% 费）：为客户利益优先对比，若客户用 DEX 更省且 0 买税则走 V2；保留 gmm 选项
        if (dexOut > 0n) {
          return {
            fromKey: fromKey, toKey: toKey, amtIn: amtIn, out: dexOut, via: "v2",
            label: T("官方池直买（0% 买税 · 0.3% 池费）"), saveTxt: ""
          };
        }
        if (toKey === "glgns") {
          return { fromKey: fromKey, toKey: toKey, amtIn: amtIn, out: 0n, via: "none", err: T("池子深度暂时读取失败") };
        }
        return { fromKey: fromKey, toKey: toKey, amtIn: amtIn, out: 0n, via: "none", err: T("暂无可用兑换路径") };
      });
    }
    // 卖币：token -> DAI（严防 DEX 12%~50% 高卖税！AiLGNS / LGNS 强制优先本站 OTC 1% 费；gLGNS 走 GlgnsInstantMM 1% 秒卖或 OTC）
    if (toKey === "dai") {
      if (fromKey === "ailgns" || fromKey === "lgns") {
        return K().otcQuote(fromKey, false, amtIn).then(function (otcQ) {
          if (otcQ && otcQ.out > 0n && otcQ.pay * 100n >= amtIn * 90n) {
            return {
              fromKey: fromKey, toKey: "dai", amtIn: otcQ.pay, out: otcQ.out, via: "otc", otcQ: otcQ,
              label: T("本站 OTC 扫单换 DAI（仅 1% 费 · 避开 DEX 高卖税）"),
              saveTxt: fromKey === "lgns" ? T("省去 DEX ~50% 卖出税") : T("避开 DEX 卖出税")
            };
          }
          return {
            fromKey: fromKey, toKey: "dai", amtIn: amtIn, out: 0n, via: "none",
            err: T("当前 OTC 买盘可吃深度不足本次数量（为保护你免被 DEX 高卖税割肉，已暂停自动卖出）。可调小金额，或先去 OTC 卖成 DAI 再单币 DAI 上车。")
          };
        }, function () {
          return { fromKey: fromKey, toKey: "dai", amtIn: amtIn, out: 0n, via: "none", err: T("OTC 盘口读取失败，请点刷新重试") };
        });
      }
      if (fromKey === "glgns") {
        return Promise.all([v2Quote(GLGNS, DAI, amtIn * 98n / 100n), K().otcQuote("glgns", false, amtIn).catch(function () { return null; })]).then(function (r) {
          var v2Dai = r[0] || 0n, gmmNet = v2Dai * 99n / 100n, otcQ = r[1];
          if (otcQ && otcQ.out > gmmNet && otcQ.pay * 100n >= amtIn * 92n) {
            return { fromKey: "glgns", toKey: "dai", amtIn: otcQ.pay, out: otcQ.out, via: "otc", otcQ: otcQ, label: T("本站 OTC 扫单换 DAI（1% 费）"), saveTxt: "" };
          }
          if (gmmNet >= 10n ** 18n) {
            return { fromKey: "glgns", toKey: "dai", amtIn: amtIn, out: gmmNet, via: "gmm", label: T("本站 gLGNS 秒卖合约（2 秒秒成 · 1% 费）"), saveTxt: "" };
          }
          return { fromKey: "glgns", toKey: "dai", amtIn: amtIn, out: 0n, via: "none", err: T("单笔 gLGNS 换 DAI 需至少约 1 DAI 等值") };
        });
      }
      // USDT / A -> DAI：直接 V2 池 0 税换
      return v2Quote(tkF.addr, DAI, amtIn).then(function (out) {
        return out > 0n
          ? { fromKey: fromKey, toKey: "dai", amtIn: amtIn, out: out, via: "v2", label: T("官方池直兑 DAI（0.3% 池费）"), saveTxt: "" }
          : { fromKey: fromKey, toKey: "dai", amtIn: amtIn, out: 0n, via: "none", err: T("暂无法读取池子深度") };
      });
    }
    return Promise.resolve({ fromKey: fromKey, toKey: toKey, amtIn: amtIn, out: 0n, via: "none", err: T("不支持该兑换组合") });
  }

  // 计算完整「单币/双币 → 合成 LP → 质押」执行计划（含精确防留尘配比公式！）
  var quoteTimer = 0;
  function scheduleQuote() {
    clearTimeout(quoteTimer);
    quoteTimer = setTimeout(computePlan, 220);
  }

  function computePlan() {
    if (tab !== "zap" || !poolData) { curPlan = null; paintPlan(); return; }
    var p = POOL_MAP[selPoolId], pd = poolData.pools[selPoolId];
    if (!p || !pd || pd.r0 <= 0n || pd.r1 <= 0n) { curPlan = null; paintPlan(); return; }
    var tkA = TOKENS[p.tkA], tkB = TOKENS[p.tkB];

    // 模式 A：已有双币直接合
    if (payMode === "dual") {
      var aW = parseDec(amtAStr, tkA.dec), bW = parseDec(amtBStr, tkB.dec);
      if (aW <= 0n || bW <= 0n) { curPlan = null; paintPlan(); return; }
      var estDai = toNum(aW, 18) * poolData.ailPx * 2;
      var estLp = pd.sup > 0n ? (aW * pd.sup / pd.r0) : 0n;
      curPlan = {
        mode: "dual", poolId: p.id, legs: [],
        estA: aW, estB: bW, estLp: estLp, estDai: estDai,
        steps: [
          { title: T("合成") + " " + p.name + " LP", sub: fmtBig(aW, tkA.dec, tkA.dp) + " " + tkA.sym + " + " + fmtBig(bW, tkB.dec, tkB.dp) + " " + tkB.sym + T("（官方 0 税）") },
          { title: T("质押 LP 进官方 Gauge 池生息"), sub: pd.active ? (T("预计年化约") + " " + pd.apr.toFixed(1) + "% · " + T("次日开始产排放")) : T("官方当前待处理，开启后自动生息") }
        ]
      };
      paintPlan();
      return;
    }

    // 模式 B：单币一键上车
    var tkIn = TOKENS[payMode];
    var inWei = parseDec(amtStr, tkIn.dec);
    if (inWei <= 0n) { curPlan = null; paintPlan(); return; }

    var seq = ++quoteSeq;
    planLoading = true;
    paintPlan();

    // 情况 1：单币 DAI（若池子是 AiLGNS/DAI，只需买一半 AiLGNS；若池子是 AiLGNS/gLGNS 或 AiLGNS/LGNS 等，拆成两半分别买 A 和 B！）
    if (payMode === "dai") {
      if (p.tkB === "dai") {
        var halfD = inWei / 2n;
        bestSwapQuote("dai", "ailgns", halfD).then(function (qA) {
          if (seq !== quoteSeq) return;
          planLoading = false;
          if (qA.err || qA.out <= 0n) { curPlan = { err: qA.err || T("报价失败") }; paintPlan(); return; }
          var estLp = pd.sup > 0n ? (qA.out * pd.sup / pd.r0) : 0n;
          curPlan = {
            mode: "single", payKey: "dai", inWei: inWei, poolId: p.id, legs: [qA],
            estA: qA.out, estB: inWei - halfD, estLp: estLp, estDai: toNum(inWei, 18),
            saves: qA.saveTxt ? [qA.saveTxt] : [],
            steps: [
              { title: T("用一半 DAI 买入 AiLGNS"), sub: fmtBig(halfD, 18, 2) + " DAI → ≈" + fmtBig(qA.out, 18, 4) + " AiLGNS · " + qA.label },
              { title: T("合成 AiLGNS / DAI LP（0 税）"), sub: T("按池子实时比例自动配平剩余 DAI") },
              { title: T("质押 LP 进官方 Gauge 池"), sub: pd.active ? (T("年化约") + " " + pd.apr.toFixed(1) + "%") : T("该池目前为待处理状态") }
            ]
          };
          paintPlan();
        });
        return;
      }
      // DAI -> AiLGNS + tokenB（先按 50/50 试报一次，若买 LGNS 有大幅 OTC 折价，自动调整 DAI 拆分比让双边价值精确 1:1！）
      var half1 = inWei / 2n;
      Promise.all([bestSwapQuote("dai", "ailgns", half1), bestSwapQuote("dai", p.tkB, inWei - half1)]).then(function (qs) {
        if (seq !== quoteSeq) return;
        var qA0 = qs[0], qB0 = qs[1];
        if (qA0.err || qB0.err || qA0.out <= 0n || qB0.out <= 0n) {
          planLoading = false; curPlan = { err: qA0.err || qB0.err || T("暂无法获取实时报价") }; paintPlan(); return;
        }
        // 按实际报价单位价值反解最优 DAI 分配：让 outA / outB == r0 / r1！
        var valA = toNum(qA0.out, tkA.dec) / toNum(pd.r0, tkA.dec);
        var valB = toNum(qB0.out, tkB.dec) / toNum(pd.r1, tkB.dec);
        var fracA = (valA > 0 && valB > 0) ? (valB / (valA + valB)) : 0.5;
        fracA = Math.max(0.35, Math.min(0.68, fracA));
        var dA = (inWei * BigInt(Math.round(fracA * 1000))) / 1000n, dB = inWei - dA;
        var needRe = Math.abs(fracA - 0.5) >= 0.03;
        var finP = needRe ? Promise.all([bestSwapQuote("dai", "ailgns", dA), bestSwapQuote("dai", p.tkB, dB)]) : Promise.resolve(qs);
        return finP.then(function (fqs) {
          if (seq !== quoteSeq) return;
          planLoading = false;
          var qA = fqs[0], qB = fqs[1];
          if (qA.err || qB.err || qA.out <= 0n || qB.out <= 0n) { curPlan = { err: qA.err || qB.err || T("报价失败") }; paintPlan(); return; }
          var lpA = pd.sup > 0n ? (qA.out * pd.sup / pd.r0) : 0n;
          var lpB = pd.sup > 0n ? (qB.out * pd.sup / pd.r1) : 0n;
          var estLp = lpA < lpB ? lpA : lpB;
          var saves = [];
          if (qA.saveTxt) saves.push(qA.saveTxt);
          if (qB.saveTxt) saves.push(qB.saveTxt);
          curPlan = {
            mode: "single", payKey: "dai", inWei: inWei, poolId: p.id, legs: [qA, qB],
            estA: qA.out, estB: qB.out, estLp: estLp, estDai: toNum(estLp, 18) * pd.lpPx,
            saves: saves,
            steps: [
              { title: T("买入") + " AiLGNS（" + Math.round(fracA * 100) + "% DAI）", sub: fmtBig(qA.amtIn, 18, 2) + " DAI → ≈" + fmtBig(qA.out, 18, 4) + " AiLGNS · " + qA.label },
              { title: T("买入") + " " + tkB.sym + "（" + Math.round((1 - fracA) * 100) + "% DAI）", sub: fmtBig(qB.amtIn, 18, 2) + " DAI → ≈" + fmtBig(qB.out, tkB.dec, tkB.dp) + " " + tkB.sym + " · " + qB.label },
              { title: T("合成") + " " + p.name + " LP " + T("（0 税）"), sub: T("自动按链上实时余额与池子比例配平合成") },
              { title: T("质押 LP 进官方 Gauge 池生息"), sub: pd.active ? (T("预计年化约") + " " + pd.apr.toFixed(1) + "% · " + T("次日开始产排放")) : T("官方当前待处理") }
            ]
          };
          paintPlan();
        });
      });
      return;
    }

    // 情况 2：单币 AiLGNS 或 单币 tokenB（把精确比例卖成 DAI，再把换到的 DAI 买成另一半币！）
    var keepKey = (payMode === p.tkA) ? p.tkA : (payMode === p.tkB ? p.tkB : "");
    var needKey = keepKey === p.tkA ? p.tkB : p.tkA;
      // 如果客户拿的是池子外的第 3 种币（例如拿 LGNS 进 AiLGNS/gLGNS），先全部换 DAI 再按精确比例两步买 A+B
    if (!keepKey) {
      bestSwapQuote(payMode, "dai", inWei).then(function (qSell) {
        if (seq !== quoteSeq) return;
        if (qSell.err || qSell.out <= 0n) { planLoading = false; curPlan = { err: qSell.err || T("暂无法换为 DAI") }; paintPlan(); return; }
        var dHalf = qSell.out / 2n;
        var b0P = p.tkB === "dai"
          ? Promise.resolve({ fromKey: "dai", toKey: "dai", amtIn: qSell.out - dHalf, out: qSell.out - dHalf, via: "keep" })
          : bestSwapQuote("dai", p.tkB, qSell.out - dHalf);
        return Promise.all([bestSwapQuote("dai", "ailgns", dHalf), b0P]).then(function (qs) {
          if (seq !== quoteSeq) return;
          var qA0 = qs[0], qB0 = qs[1];
          if (qA0.err || qB0.err || qA0.out <= 0n || qB0.out <= 0n) { planLoading = false; curPlan = { err: qA0.err || qB0.err || T("报价失败") }; paintPlan(); return; }
          var fracA = 0.5;
          if (p.tkB !== "dai") {
            var valA = toNum(qA0.out, tkA.dec) / toNum(pd.r0, tkA.dec);
            var valB = toNum(qB0.out, tkB.dec) / toNum(pd.r1, tkB.dec);
            if (valA > 0 && valB > 0) fracA = Math.max(0.35, Math.min(0.68, valB / (valA + valB)));
          }
          var dA = (qSell.out * BigInt(Math.round(fracA * 1000))) / 1000n, dB = qSell.out - dA;
          var needRe = p.tkB !== "dai" && Math.abs(fracA - 0.5) >= 0.03;
          var finP = needRe ? Promise.all([bestSwapQuote("dai", "ailgns", dA), bestSwapQuote("dai", p.tkB, dB)]) : Promise.resolve(qs);
          return finP.then(function (fqs) {
            if (seq !== quoteSeq) return;
            planLoading = false;
            var qA = fqs[0], qB = fqs[1];
            if (qA.err || qB.err || qA.out <= 0n || qB.out <= 0n) { curPlan = { err: qA.err || qB.err || T("报价失败") }; paintPlan(); return; }
            var lpA = pd.sup > 0n ? (qA.out * pd.sup / pd.r0) : 0n, lpB = pd.sup > 0n ? (qB.out * pd.sup / pd.r1) : 0n;
            var estLp = lpA < lpB ? lpA : lpB;
            var legs = p.tkB === "dai" ? [qSell, qA] : [qSell, qA, qB];
            var saves = [qSell.saveTxt, qA.saveTxt, qB.saveTxt].filter(Boolean);
            var steps = [
              { title: T("将") + " " + tkIn.sym + " " + T("换成 DAI"), sub: fmtBig(qSell.amtIn, tkIn.dec, tkIn.dp) + " " + tkIn.sym + " → ≈" + fmtBig(qSell.out, 18, 2) + " DAI · " + qSell.label },
              { title: T("用换到的 DAI 配齐") + " " + p.name, sub: "≈" + fmtBig(qA.out, 18, 4) + " AiLGNS + " + fmtBig(qB.out, tkB.dec, tkB.dp) + " " + tkB.sym },
              { title: T("合成") + " " + p.name + " LP " + T("（0 税）"), sub: T("自动按链上最新余额配平") },
              { title: T("质押 LP 进官方 Gauge 池生息"), sub: pd.active ? (T("预计年化约") + " " + pd.apr.toFixed(1) + "%") : T("官方当前待处理") }
            ];
            curPlan = { mode: "single", payKey: payMode, inWei: inWei, poolId: p.id, fracA: fracA, legs: legs, estA: qA.out, estB: qB.out, estLp: estLp, estDai: toNum(estLp, 18) * pd.lpPx, saves: saves, steps: steps };
            paintPlan();
          });
        });
      });
      return;
    }

    // 池内单币（如拿 AiLGNS 进 AiLGNS/gLGNS，或拿 LGNS 进 AiLGNS/LGNS，或拿 gLGNS 进 AiLGNS/gLGNS）：
    // 先试报 50% 卖成 DAI + 买另一半，再用精确线性公式反解最优卖出比例 f = 1 / (1 + pSell * pPool / pBuy)！
    var sell0 = inWei / 2n;
    bestSwapQuote(keepKey, "dai", sell0).then(function (qS0) {
      if (seq !== quoteSeq) return;
      if (qS0.err || qS0.out <= 0n) { planLoading = false; curPlan = { err: qS0.err || T("暂无法卖出配平") }; paintPlan(); return; }
      var buy0P = needKey === "dai"
        ? Promise.resolve({ fromKey: "dai", toKey: "dai", amtIn: qS0.out, out: qS0.out, via: "keep", label: "" })
        : bestSwapQuote("dai", needKey, qS0.out);
      return buy0P.then(function (qB0) {
        if (seq !== quoteSeq) return;
        if (qB0.err || qB0.out <= 0n) { planLoading = false; curPlan = { err: qB0.err || T("暂无法买入另一半币") }; paintPlan(); return; }
        // 精确比例校验：keepSide = (inWei - sell0) / rKeep，gotSide = qB0.out / rNeed
        var rKeep = keepKey === p.tkA ? pd.r0 : pd.r1, dKeep = TOKENS[keepKey].dec;
        var rNeed = needKey === p.tkA ? pd.r0 : pd.r1, dNeed = TOKENS[needKey].dec;
        var kRatio = toNum(inWei - sell0, dKeep) / toNum(rKeep, dKeep);
        var nRatio = toNum(qB0.out, dNeed) / toNum(rNeed, dNeed);
        var fracSell = (kRatio > 0 && nRatio > 0) ? (kRatio / (kRatio + nRatio)) : 0.5;
        fracSell = Math.max(0.36, Math.min(0.70, fracSell));
        var sell1 = (inWei * BigInt(Math.round(fracSell * 1000))) / 1000n;
        var recalc = Math.abs(fracSell - 0.5) >= 0.03;
        var finP = recalc
          ? bestSwapQuote(keepKey, "dai", sell1).then(function (qS1) {
              if (qS1.err || qS1.out <= 0n) return [qS1, null];
              return (needKey === "dai" ? Promise.resolve({ fromKey: "dai", toKey: "dai", amtIn: qS1.out, out: qS1.out, via: "keep", label: "" }) : bestSwapQuote("dai", needKey, qS1.out))
                .then(function (qB1) { return [qS1, qB1]; });
            })
          : Promise.resolve([qS0, qB0]);
        return finP.then(function (pairQ) {
          if (seq !== quoteSeq) return;
          planLoading = false;
          var qS = pairQ[0], qB = pairQ[1];
          if (!qS || qS.err || !qB || qB.err || qB.out <= 0n) { curPlan = { err: (qS && qS.err) || (qB && qB.err) || T("报价失败") }; paintPlan(); return; }
          var keepLeft = inWei > qS.amtIn ? (inWei - qS.amtIn) : 0n;
          var estA = keepKey === p.tkA ? keepLeft : qB.out;
          var estB = keepKey === p.tkB ? keepLeft : qB.out;
          var lpA = pd.sup > 0n ? (estA * pd.sup / pd.r0) : 0n, lpB = pd.sup > 0n ? (estB * pd.sup / pd.r1) : 0n;
          var estLp = lpA < lpB ? lpA : lpB;
          var legs = needKey === "dai" ? [qS] : [qS, qB];
          var saves = [qS.saveTxt, qB.saveTxt].filter(Boolean);
          var tkNeed = TOKENS[needKey];
          var steps = [
            { title: T("将约") + " " + Math.round(fracSell * 100) + "% " + tkIn.sym + " " + T("换成 DAI"), sub: fmtBig(qS.amtIn, tkIn.dec, tkIn.dp) + " " + tkIn.sym + " → ≈" + fmtBig(qS.out, 18, 2) + " DAI · " + qS.label }
          ];
          if (needKey !== "dai") {
            steps.push({ title: T("用换到的 DAI 买入") + " " + tkNeed.sym, sub: "≈" + fmtBig(qB.amtIn, 18, 2) + " DAI → ≈" + fmtBig(qB.out, tkNeed.dec, tkNeed.dp) + " " + tkNeed.sym + " · " + qB.label });
          }
          steps.push({ title: T("合成") + " " + p.name + " LP " + T("（0 税）"), sub: T("与保留的") + " " + fmtBig(keepLeft, tkIn.dec, tkIn.dp) + " " + tkIn.sym + " " + T("自动配平合成") });
          steps.push({ title: T("质押 LP 进官方 Gauge 池生息"), sub: pd.active ? (T("预计年化约") + " " + pd.apr.toFixed(1) + "% · " + T("次日开始产排放")) : T("官方当前待处理") });
          curPlan = {
            mode: "single", payKey: payMode, inWei: inWei, poolId: p.id, legs: legs,
            estA: estA, estB: estB, estLp: estLp, estDai: toNum(estLp, 18) * pd.lpPx,
            saves: saves, steps: steps
          };
          paintPlan();
        });
      });
    });
  }

  // ---------- 4. 执行工具：精确授权 + V2 兑换 + GlgnsInstantMM + OTC 扫单 + Helix 加/拆 LP + Gauge 质押/撤出/领奖 ----------
  function ensureApprove(tokenAddr, spender, needAmt, label) {
    return read(tokenAddr, SEL.allow + u(account) + u(spender)).then(bi).then(function (al) {
      if (al >= needAmt) return;
      return K().send(tokenAddr, SEL.approve + u(spender) + u(needAmt), function (m) { say(m, ""); }, label);
    });
  }

  function execV2Swap(fromKey, toKey, amtIn, slipBps, label) {
    var tkF = TOKENS[fromKey], tkT = TOKENS[toKey];
    return v2Quote(tkF.addr, tkT.addr, amtIn).then(function (estOut) {
      if (estOut <= 0n) throw new Error(T("池子实时报价异常，已取消本次兑换，你的币没有动"));
      var minOut = estOut * BigInt(10000 - (slipBps || 200)) / 10000n;
      var dl = BigInt(Math.floor(Date.now() / 1000) + 1200);
      return ensureApprove(tkF.addr, V2_ROUTER, amtIn, T("授权本次") + " " + tkF.sym + " " + T("兑换额度")).then(function () {
        var data = SEL.swapV2Fee + u(amtIn) + u(minOut) + u(160) + u(account) + u(dl) + u(2) + u(tkF.addr) + u(tkT.addr);
        return K().send(V2_ROUTER, data, function (m) { say(m, ""); }, label);
      });
    });
  }

  function execGmmSwap(isBuy, amtIn, label) {
    var tokIn = isBuy ? DAI : GLGNS, tokOut = isBuy ? GLGNS : DAI;
    return v2Quote(tokIn, tokOut, isBuy ? (amtIn * 99n / 100n) : (amtIn * 98n / 100n)).then(function (rawOut) {
      var estOut = isBuy ? rawOut : (rawOut * 99n / 100n);
      if (estOut <= 0n) throw new Error(T("gLGNS 实时报价异常，已取消"));
      var minOut = estOut * 98n / 100n;
      var dl = BigInt(Math.floor(Date.now() / 1000) + 900);
      return ensureApprove(tokIn, GLGNS_MM, amtIn, T("授权本次") + " " + (isBuy ? "DAI" : "gLGNS") + " " + T("秒成交额度")).then(function () {
        var data = (isBuy ? SEL.gmmBuy : SEL.gmmSell) + u(amtIn) + u(minOut) + u(dl);
        return K().send(GLGNS_MM, data, function (m) { say(m, ""); }, label);
      });
    });
  }

  function execLeg(leg, stepIdx) {
    if (!leg || leg.via === "keep") return Promise.resolve();
    var tkF = TOKENS[leg.fromKey], tkT = TOKENS[leg.toKey];
    var lbl = T("兑换") + " " + tkF.sym + " → " + tkT.sym;
    if (leg.via === "otc") {
      // 发交易前现读一次最新 OTC 盘口重排，防盘口撤换或深度骤降
      return K().otcQuote(leg.otcQ.mk, leg.otcQ.isBuy, leg.amtIn).then(function (fresh) {
        if (!fresh || !fresh.p || !fresh.p.steps.length || fresh.out <= 0n || fresh.pay * 100n < leg.amtIn * 85n) {
          throw new Error(T("OTC 盘口刚变动，本步未发起，你的币没有动。请点刷新后重试。"));
        }
        return K().otcFire(fresh.mk, fresh.isBuy, fresh.p, function (m) { say(m, ""); }, lbl, fresh.pool);
      });
    }
    if (leg.via === "gmm") {
      return execGmmSwap(leg.fromKey === "dai", leg.amtIn, lbl);
    }
    return execV2Swap(leg.fromKey, leg.toKey, leg.amtIn, 200, lbl);
  }

  // 合成 LP（发前永远现读钱包最新双币余额 + 池子最新储备，确保 100% 精确比例不回滚！）
  function execAddLiquidity(p, capA, capB) {
    var tkA = TOKENS[p.tkA], tkB = TOKENS[p.tkB];
    return A.rpcMany([
      ["eth_call", [{ to: tkA.addr, data: SEL.bal + u(account) }, "latest"]],
      ["eth_call", [{ to: tkB.addr, data: SEL.bal + u(account) }, "latest"]],
      ["eth_call", [{ to: p.pair, data: SEL.reserves }, "latest"]]
    ]).then(function (rs) {
      var balA = bi(rs[0]), balB = bi(rs[1]), r0 = bi(word(rs[2], 0)), r1 = bi(word(rs[2], 1));
      if (p.tkB === "dai") balB = balB > GAS_KEEP_DAI ? (balB - GAS_KEEP_DAI) : 0n;
      if (capA && capA > 0n && balA > capA) balA = capA;
      if (capB && capB > 0n && balB > capB) balB = capB;
      if (balA <= 0n || balB <= 0n || r0 <= 0n || r1 <= 0n) {
        throw new Error(T("合成 LP 时检测到其中一种币余额为 0，已自动停止，请刷新查看钱包余额。"));
      }
      var useA, useB;
      if (balA * r1 <= balB * r0) { useA = balA; useB = (balA * r1) / r0; }
      else { useB = balB; useA = (balB * r0) / r1; }
      if (useA <= 0n || useB <= 0n) throw new Error(T("配平后数量过小，无法合成 LP"));
      var minA = useA * 97n / 100n, minB = useB * 97n / 100n;
      var dl = BigInt(Math.floor(Date.now() / 1000) + 1200);
      return ensureApprove(tkA.addr, HELIX_ROUTER, useA, T("授权") + " " + tkA.sym + " " + T("用于合成 LP"))
        .then(function () { return ensureApprove(tkB.addr, HELIX_ROUTER, useB, T("授权") + " " + tkB.sym + " " + T("用于合成 LP")); })
        .then(function () {
          var data = SEL.addLp + u(tkA.addr) + u(tkB.addr) + u(useA) + u(useB) + u(minA) + u(minB) + u(account) + u(dl);
          return K().send(HELIX_ROUTER, data, function (m) { say(m, ""); }, T("合成") + " " + p.name + " LP");
        });
    });
  }

  // 把钱包里全部未质押 LP 一键质押进官方 GaugeLPManager
  function execStakeWalletLp(p) {
    return read(p.pair, SEL.bal + u(account)).then(bi).then(function (lpW) {
      if (lpW <= 0n) throw new Error(T("钱包里未检测到可质押的") + " " + p.name + " LP");
      return ensureApprove(p.pair, GAUGE_MGR, lpW, T("授权") + " " + p.name + " LP " + T("给官方质押合约"))
        .then(function () {
          var data = SEL.deposit + u(p.pair) + u(lpW);
          return K().send(GAUGE_MGR, data, function (m) { say(m, ""); }, T("质押") + " " + p.name + " LP " + T("进官方池生息"));
        });
    });
  }

  // 主流程：一键上车（按步骤自动衔接！）
  function doZapStart() {
    if (busy) return;
    if (!curPlan || curPlan.err) { say((curPlan && curPlan.err) || T("请先输入投入数量"), "bad"); return; }
    var p = POOL_MAP[curPlan.poolId], plan = curPlan;
    busy = true;
    runSteps = plan.steps.map(function (s) { return { title: s.title, sub: s.sub, st: "wait" }; });
    paintRunSteps();
    paintAll();
    try { K().useMarket("ailgns"); } catch (e) {}

    var stepIdx = 0;
    function mark(idx, st) { if (runSteps && runSteps[idx]) { runSteps[idx].st = st; paintRunSteps(); } }

    K().ready().then(function () {
      var curA = String(K().account() || "").toLowerCase();
      if (curA && curA !== account) account = curA;

      if (plan.mode === "dual") {
        mark(0, "now");
        return execAddLiquidity(p, plan.estA, plan.estB).then(function () {
          mark(0, "done"); mark(1, "now");
          return execStakeWalletLp(p);
        }).then(function (tx) { mark(1, "done"); return tx; });
      }

      // 单币模式：先快照目标池双币 + DAI 初始余额，严格限制只使用本次投入预算、绝不误动钱包原本闲置的其它余额！
      var tkA = TOKENS[p.tkA], tkB = TOKENS[p.tkB];
      var daiBefore = 0n, balABefore = 0n, balBBefore = 0n, daiGained = 0n, daiLeg1Spent = 0n;
      var chain = A.rpcMany([
        ["eth_call", [{ to: DAI, data: SEL.bal + u(account) }, "latest"]],
        ["eth_call", [{ to: tkA.addr, data: SEL.bal + u(account) }, "latest"]],
        ["eth_call", [{ to: tkB.addr, data: SEL.bal + u(account) }, "latest"]]
      ]).then(function (rs) {
        daiBefore = bi(rs[0]); balABefore = bi(rs[1]); balBBefore = bi(rs[2]);
      });

      plan.legs.forEach(function (leg, li) {
        chain = chain.then(function () {
          var myIdx = stepIdx++;
          mark(myIdx, "now");
          var runP;
          if (li >= 1 && plan.legs[0].toKey === "dai" && leg.fromKey === "dai") {
            runP = read(DAI, SEL.bal + u(account)).then(bi).then(function (bNow) {
              if (li === 1) daiGained = bNow > daiBefore ? (bNow - daiBefore) : leg.amtIn;
              var safeMax = bNow > GAS_KEEP_DAI ? (bNow - GAS_KEEP_DAI) : 0n;
              var spend;
              if (plan.legs.length === 3) {
                if (li === 1) {
                  var fA = plan.fracA || 0.5;
                  spend = (daiGained * BigInt(Math.round(fA * 1000))) / 1000n;
                  daiLeg1Spent = spend;
                } else {
                  spend = daiGained > daiLeg1Spent ? (daiGained - daiLeg1Spent) : 0n;
                }
              } else {
                spend = daiGained;
              }
              if (spend > safeMax) spend = safeMax;
              if (spend <= 0n) throw new Error(T("未检测到兑换到账的 DAI，请刷新后查看余额"));
              var dynLeg = Object.assign({}, leg, { amtIn: spend });
              return execLeg(dynLeg, myIdx);
            });
          } else {
            runP = execLeg(leg, myIdx);
          }
          return runP.then(function () { mark(myIdx, "done"); });
        });
      });

      // 合成 LP（只取本次新增/预留的额度，绝不误动用户钱包原有闲置余额）+ 质押
      return chain.then(function () {
        var addIdx = stepIdx++;
        mark(addIdx, "now");
        return A.rpcMany([
          ["eth_call", [{ to: tkA.addr, data: SEL.bal + u(account) }, "latest"]],
          ["eth_call", [{ to: tkB.addr, data: SEL.bal + u(account) }, "latest"]]
        ]).then(function (rs) {
          var nowA = bi(rs[0]), nowB = bi(rs[1]);
          var gainA = nowA > balABefore ? (nowA - balABefore) : 0n;
          var gainB = nowB > balBBefore ? (nowB - balBBefore) : 0n;
          var keepCap = function (k) {
            if (plan.payKey !== k) return 0n;
            var sold = (plan.legs[0] && plan.legs[0].fromKey === k) ? plan.legs[0].amtIn : 0n;
            return plan.inWei > sold ? (plan.inWei - sold) : 0n;
          };
          var capA = plan.payKey === p.tkA ? keepCap(p.tkA) : (gainA > 0n ? gainA : plan.estA);
          var capB = plan.payKey === p.tkB ? keepCap(p.tkB) : (gainB > 0n ? gainB : plan.estB);
          return execAddLiquidity(p, capA, capB);
        }).then(function () {
          mark(addIdx, "done");
          var stkIdx = stepIdx++;
          mark(stkIdx, "now");
          return execStakeWalletLp(p).then(function (tx) { mark(stkIdx, "done"); return tx; });
        });
      });
    }).then(function (tx) {
      busy = false; amtStr = ""; amtAStr = ""; amtBStr = ""; curPlan = null;
      var txh = tx && (tx.transactionHash || (typeof tx === "string" ? tx : ""));
      say("🎉 " + T("全部完成！") + " " + p.name + " LP " + T("已合成并质押进官方 Gauge 池，次日起开始每日产出 AiLGNS 排放！"), "ok", txh);
      loadPools(); loadUser();
    }).catch(function (e) {
      busy = false;
      if (runSteps) runSteps.forEach(function (s) { if (s.st === "now") s.st = "err"; });
      paintRunSteps();
      say("⚠️ " + K().niceError(e) + " " + T("（已完成步骤的币已在你钱包里，随时可从断点接着继续，不会重复扣币）"), "bad");
      loadPools(); loadUser();
    });
  }

  // 一键质押钱包里现成的 LP（断点续跑 & 老用户福利！）
  function doStakeOnly(poolId) {
    if (busy) return;
    var p = POOL_MAP[poolId]; if (!p) return;
    busy = true; runSteps = null; paintRunSteps(); paintAll();
    try { K().useMarket("ailgns"); } catch (e) {}
    K().ready().then(function () {
      var curA = String(K().account() || "").toLowerCase();
      if (curA && curA !== account) account = curA;
      return execStakeWalletLp(p);
    }).then(function (tx) {
      busy = false;
      var txh = tx && (tx.transactionHash || (typeof tx === "string" ? tx : ""));
      say("🎉 " + p.name + " LP " + T("质押成功！次日起开始产出每日排放，随时可在「领收益」页一键领取。"), "ok", txh);
      loadPools(); loadUser();
    }).catch(function (e) {
      busy = false; say(K().niceError(e), "bad"); paintAll();
    });
  }

  // 一键领取全部 LP 池排放 → 涡轮
  function doClaimAllGauge() {
    if (busy || !userData) return;
    var list = POOLS.filter(function (p) { return userData.pending[p.id] > 0n; });
    if (!list.length) { say(T("当前没有可领的 LP 池排放"), ""); return; }
    busy = true; runSteps = null; paintRunSteps(); paintAll();
    try { K().useMarket("ailgns"); } catch (e) {}
    K().ready().then(function () {
      var curA = String(K().account() || "").toLowerCase();
      if (curA && curA !== account) account = curA;
      var ch = Promise.resolve(), lastTx = null;
      list.forEach(function (p, i) {
        ch = ch.then(function () {
          var lbl = list.length > 1 ? (T("领取第") + " " + (i + 1) + "/" + list.length + " " + T("个池排放：") + p.name) : (T("领取") + " " + p.name + " " + T("排放到涡轮"));
          return K().send(GAUGE_MGR, SEL.claim + u(p.pair), function (m) { say(m, ""); }, lbl).then(function (tx) { lastTx = tx; });
        });
      });
      return ch.then(function () { return lastTx; });
    }).then(function (tx) {
      busy = false;
      var txh = tx && (tx.transactionHash || (typeof tx === "string" ? tx : ""));
      say("✅ " + T("LP 池排放已全部领进涡轮！现在点下方「去涡轮助手激活」即可把排放变成钱包里的 AiLGNS。"), "ok", txh);
      loadUser();
    }).catch(function (e) {
      busy = false; say(K().niceError(e), "bad"); paintAll();
    });
  }

  // 一键领取全部 LFEO 返还 → 钱包
  function doClaimAllLfeo() {
    if (busy || !userData || !userData.lfeo.length) return;
    var list = userData.lfeo.slice();
    busy = true; runSteps = null; paintRunSteps(); paintAll();
    try { K().useMarket("ailgns"); } catch (e) {}
    K().ready().then(function () {
      var ch = Promise.resolve(), lastTx = null;
      list.forEach(function (g, i) {
        ch = ch.then(function () {
          var lbl = list.length > 1 ? (T("领取第") + " " + (i + 1) + "/" + list.length + " " + T("笔 LFEO 仓位 #") + g.id) : (T("领取 LFEO 仓位 #") + g.id + " " + T("到钱包"));
          return K().send(LFEO, SEL.lfeoClaim + u(g.id), function (m) { say(m, ""); }, lbl).then(function (tx) { lastTx = tx; });
        });
      });
      return ch.then(function () { return lastTx; });
    }).then(function (tx) {
      busy = false;
      var txh = tx && (tx.transactionHash || (typeof tx === "string" ? tx : ""));
      say("✅ " + T("LFEO 仓位奖励已全部直接领到你的钱包！"), "ok", txh);
      loadUser();
    }).catch(function (e) {
      busy = false; say(K().niceError(e), "bad"); paintAll();
    });
  }

  // 撤池子第 1 步：从 GaugeLPManager 撤出 LP 到钱包（95% 回钱包 + 5% 留 POL/LFEO）
  function doExitGauge() {
    if (busy || !userData) return;
    var p = POOL_MAP[exitPoolId], st = userData.staked[exitPoolId] || 0n;
    if (st <= 0n) { say(T("该池当前没有在押的 LP"), "bad"); return; }
    var amt = exitPct >= 100 ? st : (st * BigInt(exitPct) / 100n);
    if (amt <= 0n) return;
    busy = true; runSteps = null; paintRunSteps(); paintAll();
    try { K().useMarket("ailgns"); } catch (e) {}
    K().ready().then(function () {
      var curA = String(K().account() || "").toLowerCase();
      if (curA && curA !== account) account = curA;
      return K().send(GAUGE_MGR, SEL.exit + u(p.pair) + u(amt), function (m) { say(m, ""); }, T("撤出") + " " + p.name + " " + T("质押 LP 到钱包"));
    }).then(function (tx) {
      busy = false;
      var txh = tx && (tx.transactionHash || (typeof tx === "string" ? tx : ""));
      say("✅ " + T("已撤出质押（95% LP 已回到你钱包、5% 留存 POL 并自动结清未领排放）！现在直接点下方「一键拆回两种原币」即可 0 税拿回双币。"), "ok", txh);
      loadPools(); loadUser();
    }).catch(function (e) {
      busy = false; say(K().niceError(e), "bad"); paintAll();
    });
  }

  // 撤池子第 2 步：一键调用 HelixRouter.0x44483d53 无损拆回两种原币（0% 税！）
  function doBurnLp(poolId) {
    if (busy || !userData) return;
    var p = POOL_MAP[poolId], tkA = TOKENS[p.tkA], tkB = TOKENS[p.tkB];
    busy = true; runSteps = null; paintRunSteps(); paintAll();
    try { K().useMarket("ailgns"); } catch (e) {}
    K().ready().then(function () {
      var curA = String(K().account() || "").toLowerCase();
      if (curA && curA !== account) account = curA;
      return A.rpcMany([
        ["eth_call", [{ to: p.pair, data: SEL.bal + u(account) }, "latest"]],
        ["eth_call", [{ to: p.pair, data: SEL.reserves }, "latest"]],
        ["eth_call", [{ to: p.pair, data: SEL.totalSupply }, "latest"]]
      ]).then(function (rs) {
        var lpW = bi(rs[0]), r0 = bi(word(rs[1], 0)), r1 = bi(word(rs[1], 1)), sup = bi(rs[2]);
        if (lpW <= 0n || sup <= 0n) throw new Error(T("钱包里没有可拆的") + " " + p.name + " LP");
        var outA = lpW * r0 / sup, outB = lpW * r1 / sup;
        var minA = outA * 98n / 100n, minB = outB * 98n / 100n;
        var dl = BigInt(Math.floor(Date.now() / 1000) + 1200);
        return ensureApprove(p.pair, HELIX_ROUTER, lpW, T("授权") + " " + p.name + " LP " + T("给官方路由拆池")).then(function () {
          var data = SEL.remLp + u(tkA.addr) + u(tkB.addr) + u(lpW) + u(minA) + u(minB) + u(dl);
          return K().send(HELIX_ROUTER, data, function (m) { say(m, ""); }, T("拆回") + " " + tkA.sym + " + " + tkB.sym).then(function (tx) {
            return { tx: tx, outA: outA, outB: outB };
          });
        });
      });
    }).then(function (res) {
      busy = false;
      var txh = res.tx && (res.tx.transactionHash || (typeof res.tx === "string" ? res.tx : ""));
      say("🎉 " + T("拆池成功（0 税）！约") + " " + fmtBig(res.outA, tkA.dec, tkA.dp) + " " + tkA.sym + " + " + fmtBig(res.outB, tkB.dec, tkB.dp) + " " + tkB.sym + " " + T("已直达你钱包，可继续持有或去 OTC 0 卖税变现 DAI。"), "ok", txh);
      loadPools(); loadUser();
    }).catch(function (e) {
      busy = false; say(K().niceError(e), "bad"); paintAll();
    });
  }

  // ---------- 5. 页面渲染 ----------
  function paintHero() {
    var kStaked = document.getElementById("en-k-staked");
    var kPend = document.getElementById("en-k-pend");
    var kLfeo = document.getElementById("en-k-lfeo");
    var kApr = document.getElementById("en-k-apr");
    var walBox = document.getElementById("en-wal");
    var unstakedBanner = document.getElementById("en-unstaked");

    var totStakedDai = 0, totPend = 0n, totLfeo = 0n, maxApr = 0;
    if (poolData) {
      POOLS.forEach(function (p) {
        var pd = poolData.pools[p.id];
        if (pd && pd.apy > maxApr) maxApr = pd.apy;
        if (userData && pd) {
          totStakedDai += toNum(userData.staked[p.id], 18) * pd.lpPx;
          totPend += userData.pending[p.id] || 0n;
        }
      });
      if (userData) userData.lfeo.forEach(function (x) { totLfeo += x.amt; });
    }
    if (kStaked) kStaked.textContent = account ? ("$" + fmtNum(totStakedDai, 2)) : "—";
    if (kPend) kPend.textContent = account ? (fmtBig(totPend, 18, 4) + " AiLGNS") : "—";
    if (kLfeo) kLfeo.textContent = account ? (fmtBig(totLfeo, 18, 4) + " AiLGNS") : "—";
    if (kApr) kApr.textContent = maxApr > 0 ? (maxApr.toFixed(0) + "%") : "…";

    if (walBox) {
      walBox.innerHTML = account
        ? '<span class="mono en-addr">' + esc(A.short(account)) + '</span><button type="button" class="en-ref" id="en-ref" aria-label="' + T("刷新数据") + '">↻</button>'
        : '<button type="button" class="en-conn" id="en-conn">' + T("连接钱包") + '</button>';
    }

    if (unstakedBanner) {
      var unstaked = userData ? POOLS.filter(function (p) { return userData.lpBal[p.id] > 10n ** 10n; }) : [];
      if (!unstaked.length) {
        unstakedBanner.hidden = true;
      } else {
        unstakedBanner.hidden = false;
        unstakedBanner.innerHTML = unstaked.map(function (p) {
          var pd = poolData && poolData.pools[p.id];
          var val = pd ? ("（≈" + fmtNum(toNum(userData.lpBal[p.id], 18) * pd.lpPx, 2) + " DAI）") : "";
          return '<div class="en-un-row">' +
            '<div><b>💡 ' + T("钱包里有未质押的") + ' ' + esc(p.name) + ' LP</b><small>' + T("单放钱包没有每日排放收益") + val + '</small></div>' +
            '<div class="en-un-acts">' +
              '<button type="button" class="en-un-btn" data-stake="' + p.id + '"' + (busy ? " disabled" : "") + '>⚡ ' + T("一键质押") + '</button>' +
              '<button type="button" class="en-un-btn ghost" data-burn="' + p.id + '"' + (busy ? " disabled" : "") + '>🔓 ' + T("拆双币") + '</button>' +
            '</div></div>';
        }).join("");
      }
    }
  }

  function paintPools() {
    var box = document.getElementById("en-pools");
    if (!box) return;
    if (!poolData) {
      box.innerHTML = '<div class="en-loading">' + T("正在读取官方 5 个流动性池实时年化与深度…") + '</div>';
      return;
    }
    box.innerHTML = POOLS.map(function (p) {
      var pd = poolData.pools[p.id], on = p.id === selPoolId;
      var stLp = userData ? userData.staked[p.id] : 0n;
      var stVal = stLp > 0n ? (toNum(stLp, 18) * pd.lpPx) : 0;
      var pend = userData ? userData.pending[p.id] : 0n;
      var tkB = TOKENS[p.tkB];
      return '<button type="button" class="en-pcard' + (on ? " on" : "") + (pd.active ? " live" : "") + '" data-pool="' + p.id + '">' +
        '<div class="en-ptop">' +
          '<span class="en-picos"><img src="' + TOKENS.ailgns.ico + '" alt=""><img src="' + tkB.ico + '" alt=""></span>' +
          '<div class="en-pnm"><b>' + esc(p.name) + '</b><em class="' + (pd.active ? "on" : "") + '">' + (pd.active ? ("🔥 " + T("生效中")) : T("待处理")) + '</em></div>' +
          '<div class="en-papr">' + (pd.apy > 0 ? ('<b>' + pd.apy.toFixed(0) + '%</b><small>' + T("复利年化") + '</small>') : ('<b class="dim">—</b><small>' + T("暂未开排放") + '</small>')) + '</div>' +
        '</div>' +
        '<div class="en-pmeta">' +
          '<span>TVL ' + fmtTvl(pd.tvl) + '</span>' +
          (stVal > 0 ? '<span class="hi">' + T("我在押") + ' $' + fmtNum(stVal, 1) + '</span>' : '') +
          (pend > 0n ? '<span class="ok">+' + fmtBig(pend, 18, 4) + ' ' + T("待领") + '</span>' : '') +
        '</div>' +
      '</button>';
    }).join("");
  }

  function paintPlan() {
    var box = document.getElementById("en-plan");
    var btn = document.getElementById("en-go");
    var warn = document.getElementById("en-warn");
    if (!box) return;
    var p = POOL_MAP[selPoolId], pd = poolData && poolData.pools[selPoolId];
    if (warn) {
      var msgs = [];
      if (pd && !pd.active) msgs.push("💡 " + T("提示：当前选中的") + " " + p.name + " " + T("在官方处于「待处理」状态，暂不产出 DAO 排放；想赚高年化建议选上方标着 🔥 生效中的 AiLGNS/gLGNS 或 AiLGNS/LGNS。"));
      if (curPlan && !curPlan.err && curPlan.estDai > 0 && curPlan.estDai < MIN_STAKE_DAI) {
        msgs.push("⚠️ " + T("官方 Gauge 质押最低门槛为 100 DAI 等值 LP（当前约") + " " + fmtNum(curPlan.estDai, 1) + " DAI" + T("），建议投入 ≥105 DAI 避免质押被拒。"));
      }
      if (msgs.length) { warn.hidden = false; warn.innerHTML = msgs.map(function (m) { return "<p>" + esc(m) + "</p>"; }).join(""); }
      else { warn.hidden = true; warn.innerHTML = ""; }
    }

    if (planLoading) {
      box.innerHTML = '<div class="en-pl-wait">' + T("正在全网比价（本站 OTC vs DEX）并计算最优配比…") + '</div>';
      if (btn) { btn.disabled = true; btn.textContent = T("正在计算最优路线…"); }
      return;
    }
    if (!curPlan) {
      box.innerHTML = '<div class="en-pl-wait">' + T("填好投入数量后，自动为你算好最优省税路线与预计年化收益") + '</div>';
      if (btn) { btn.disabled = busy; btn.textContent = "🚀 " + T("输入数量开始一键上车"); }
      return;
    }
    if (curPlan.err) {
      box.innerHTML = '<div class="en-pl-err">⚠️ ' + esc(curPlan.err) + '</div>';
      if (btn) { btn.disabled = true; btn.textContent = T("请调整数量或换币种"); }
      return;
    }
    var dailyEst = (pd && pd.apr > 0 && curPlan.estDai > 0) ? (curPlan.estDai * (pd.apr / 100) / 365) : 0;
    var savesHtml = (curPlan.saves && curPlan.saves.length)
      ? '<div class="en-saves">' + curPlan.saves.map(function (s) { return '<span>💚 ' + esc(s) + '</span>'; }).join("") + '</div>'
      : '';
    box.innerHTML =
      savesHtml +
      '<div class="en-pl-sum">' +
        '<div><span>' + T("预计合成价值") + '</span><b>≈ ' + fmtNum(curPlan.estDai, 2) + ' DAI</b></div>' +
        '<div><span>' + T("预计日收益") + '</span><b class="ok">' + (dailyEst > 0 ? ("≈ $" + fmtNum(dailyEst, 2) + T("/天")) : T("待开启")) + '</b></div>' +
      '</div>' +
      '<ol class="en-pl-ol">' + curPlan.steps.map(function (s) {
        return '<li><b>' + esc(s.title) + '</b><small>' + esc(s.sub) + '</small></li>';
      }).join("") + '</ol>';
    if (btn) {
      btn.disabled = busy;
      btn.textContent = busy
        ? ("⏳ " + T("正在按步骤执行，请在钱包确认…"))
        : ("🚀 " + T("一键上车（共") + " " + curPlan.steps.length + " " + T("步，自动衔接）"));
    }
  }

  function paintBody() {
    var body = document.getElementById("en-body");
    if (!body) return;
    var p = POOL_MAP[selPoolId], pd = poolData && poolData.pools[selPoolId];
    var tkA = TOKENS[p.tkA], tkB = TOKENS[p.tkB];

    if (tab === "zap") {
      // 可选单币列表：DAI + AiLGNS + 目标池配对币 + (LGNS / gLGNS) + 双币模式
      var payOpts = ["dai", "ailgns"];
      if (payOpts.indexOf(p.tkB) < 0) payOpts.push(p.tkB);
      if (payOpts.indexOf("lgns") < 0) payOpts.push("lgns");
      if (payOpts.indexOf("glgns") < 0) payOpts.push("glgns");
      if (payMode !== "dual" && payOpts.indexOf(payMode) < 0) payMode = "dai";

      var curTk = payMode === "dual" ? null : TOKENS[payMode];
      var curBal = (userData && curTk) ? userData.bals[curTk.k] : 0n;

      var payPills = payOpts.map(function (k) {
        var tk = TOKENS[k], b = userData ? userData.bals[k] : 0n;
        var hasB = b > 0n;
        return '<button type="button" class="en-pay' + (payMode === k ? " on" : "") + (hasB ? " has" : "") + '" data-pay="' + k + '">' +
          '<img src="' + tk.ico + '" alt=""><span><b>' + tk.sym + '</b>' + (userData ? '<small>' + fmtBig(b, tk.dec, Math.min(tk.dp, 4)) + '</small>' : '') + '</span></button>';
      }).join("") +
        '<button type="button" class="en-pay' + (payMode === "dual" ? " on" : "") + '" data-pay="dual">' +
          '<span><b>' + T("已有双币") + '</b><small>' + T("直接合成") + '</small></span></button>';

      var inpHtml = "";
      if (payMode === "dual") {
        var bA = userData ? userData.bals[tkA.k] : 0n, bB = userData ? userData.bals[tkB.k] : 0n;
        inpHtml =
          '<div class="en-dual">' +
            '<div class="en-drow"><label><span>' + tkA.sym + '</span><small>' + T("余额") + ' ' + fmtBig(bA, tkA.dec, tkA.dp) + '</small></label>' +
              '<div class="u2d-box en-inp"><input id="en-amt-a" type="text" inputmode="decimal" autocomplete="off" placeholder="0.0" value="' + esc(amtAStr) + '"><button type="button" class="en-max" data-dmax="a">' + T("最大") + '</button></div></div>' +
            '<div class="en-drow"><label><span>' + tkB.sym + '</span><small>' + T("余额") + ' ' + fmtBig(bB, tkB.dec, tkB.dp) + '</small></label>' +
              '<div class="u2d-box en-inp"><input id="en-amt-b" type="text" inputmode="decimal" autocomplete="off" placeholder="0.0" value="' + esc(amtBStr) + '"><button type="button" class="en-max" data-dmax="b">' + T("最大") + '</button></div></div>' +
          '</div>';
      } else {
        inpHtml =
          '<div class="en-sec-h"><b>' + T("② 填投入数量") + '</b><span class="muted">' + T("钱包余额：") + (userData ? (fmtBig(curBal, curTk.dec, curTk.dp) + " " + curTk.sym) : T("连钱包可见")) + '</span></div>' +
          '<div class="u2d-box en-inp">' +
            '<input id="en-amt" type="text" inputmode="decimal" autocomplete="off" placeholder="' + T("输入投入的") + ' ' + curTk.sym + ' ' + T("数量（建议 ≥105 DAI 等值）") + '" value="' + esc(amtStr) + '">' +
            '<span class="en-unit">' + curTk.sym + '</span>' +
          '</div>' +
          '<div class="en-pcts">' +
            '<button type="button" data-pct="25">25%</button>' +
            '<button type="button" data-pct="50">50%</button>' +
            '<button type="button" data-pct="75">75%</button>' +
            '<button type="button" data-pct="100">' + (payMode === "dai" ? T("留 Gas 全投") : T("全部投入")) + '</button>' +
          '</div>';
      }

      body.innerHTML =
        '<div class="en-sec-h"><b>' + T("① 选你手里有的币（单币自动配平）") + '</b><span class="en-pill">' + T("目标：") + esc(p.name) + '</span></div>' +
        '<div class="en-pays">' + payPills + '</div>' +
        inpHtml +
        '<div class="en-warn" id="en-warn" hidden></div>' +
        '<div class="en-plan" id="en-plan"></div>' +
        '<button type="button" class="en-go" id="en-go">🚀 ' + T("输入数量开始一键上车") + '</button>';
      paintPlan();
      return;
    }

    if (tab === "claim") {
      if (!account) {
        body.innerHTML = '<div class="en-empty"><p>' + T("连接钱包后自动扫描全部 5 个官方池的在押 LP、待领排放与 LFEO 返还") + '</p><button type="button" class="en-go" id="en-conn2">' + T("连接钱包查看我的收益") + '</button></div>';
        return;
      }
      var totPend = 0n, rows = "";
      POOLS.forEach(function (pl) {
        var pdd = poolData && poolData.pools[pl.id];
        var st = userData ? userData.staked[pl.id] : 0n;
        var pe = userData ? userData.pending[pl.id] : 0n;
        totPend += pe;
        if (st <= 0n && pe <= 0n) return;
        var val = pdd ? (toNum(st, 18) * pdd.lpPx) : 0;
        var aPart = (pdd && pdd.sup > 0n) ? (st * pdd.r0 / pdd.sup) : 0n;
        var bPart = (pdd && pdd.sup > 0n) ? (st * pdd.r1 / pdd.sup) : 0n;
        var tB = TOKENS[pl.tkB];
        rows += '<div class="en-pos">' +
          '<div class="en-pos-h"><b>' + esc(pl.name) + '</b><span class="' + (pdd && pdd.active ? "ok" : "dim") + '">' + (pdd && pdd.apr > 0 ? (T("年化") + " " + pdd.apr.toFixed(1) + "%") : T("待处理")) + '</span></div>' +
          '<div class="en-pos-g">' +
            '<div><span>' + T("已质押 LP") + '</span><b>' + fmtBig(st, 18, 6) + ' <small>(≈$' + fmtNum(val, 2) + ')</small></b></div>' +
            '<div><span>' + T("待领排放") + '</span><b class="hi">' + fmtBig(pe, 18, 6) + ' AiLGNS</b></div>' +
          '</div>' +
          '<div class="en-pos-sub">' + T("含原币约：") + fmtBig(aPart, 18, 4) + ' AiLGNS + ' + fmtBig(bPart, tB.dec, tB.dp) + ' ' + tB.sym + '</div>' +
        '</div>';
      });
      if (!rows) rows = '<div class="en-empty"><p>' + T("你当前在官方 5 个池里还没有质押 LP。切回「🚀 单币一键上车」即可一键参与 300% 高年化挖矿！") + '</p></div>';

      var lfeos = userData ? userData.lfeo : [], lfeoTot = 0n;
      lfeos.forEach(function (x) { lfeoTot += x.amt; });

      body.innerHTML =
        '<div class="en-sec-h"><b>🎁 ' + T("我的 LP 质押与待领排放") + '</b></div>' +
        rows +
        (totPend > 0n
          ? '<button type="button" class="en-go" id="en-claim-g"' + (busy ? " disabled" : "") + '>🌀 ' + T("一键领取全部 LP 排放（共") + ' ' + fmtBig(totPend, 18, 5) + ' AiLGNS → ' + T("涡轮）") + '</button>'
          : '') +
        '<div class="en-lfeo">' +
          '<div class="en-sec-h"><b>💎 ' + T("LFEO 返还仓位奖励（直达钱包）") + '</b><span class="muted">' + lfeos.length + ' ' + T("个可领仓位") + '</span></div>' +
          (lfeoTot > 0n
            ? '<button type="button" class="en-go sub" id="en-claim-l"' + (busy ? " disabled" : "") + '>💎 ' + T("一键领取全部 LFEO 奖励（") + fmtBig(lfeoTot, 18, 5) + ' AiLGNS）</button>'
            : '<p class="muted en-sm">' + T("暂无可领的 LFEO 仓位奖励（撤出质押留存 POL 达标后才会生成 LFEO 返还仓位）。") + '</p>') +
        '</div>' +
        '<div class="en-next-row"><a class="en-next-lk" href="#/turbine">🌀 ' + T("领完排放？去涡轮助手一键激活 →") + '</a></div>' +
        '<p class="muted en-sm" style="margin-top:10px">' + T("注：官方右螺旋 veAiLGNS 治理分红目前在官方侧栏仍标「即将开放」，待官方正式放开后本页第一时间同步接入。") + '</p>';
      return;
    }

    // Tab 3: 撤池子 & 拆双币
    if (!account) {
      body.innerHTML = '<div class="en-empty"><p>' + T("连接钱包后一键撤出质押并 0 税拆回两种原币") + '</p><button type="button" class="en-go" id="en-conn2">' + T("连接钱包管理我的仓位") + '</button></div>';
      return;
    }
    var stakedPools = POOLS.filter(function (pl) { return userData && userData.staked[pl.id] > 0n; });
    var walletLpPools = POOLS.filter(function (pl) { return userData && userData.lpBal[pl.id] > 10n ** 10n; });

    var step1Html = "";
    if (!stakedPools.length) {
      step1Html = '<p class="muted en-sm">' + T("当前官方 Gauge 合约里没有在押 LP。") + '</p>';
    } else {
      var ep = POOL_MAP[exitPoolId] || stakedPools[0], epd = poolData && poolData.pools[ep.id];
      exitPoolId = ep.id;
      var stW = userData.staked[ep.id], outW = exitPct >= 100 ? stW : (stW * BigInt(exitPct) / 100n);
      var back95 = outW * 95n / 100n, pol5 = outW - back95;
      var backDai = epd ? (toNum(back95, 18) * epd.lpPx) : 0;
      var polDai = epd ? (toNum(pol5, 18) * epd.lpPx) : 0;
      step1Html =
        '<div class="en-epools">' + stakedPools.map(function (pl) {
          return '<button type="button" class="en-ep' + (pl.id === ep.id ? " on" : "") + '" data-epool="' + pl.id + '">' + esc(pl.name) + ' (' + fmtBig(userData.staked[pl.id], 18, 4) + ')</button>';
        }).join("") + '</div>' +
        '<div class="en-pcts">' + [25, 50, 75, 100].map(function (pc) {
          return '<button type="button" class="' + (exitPct === pc ? "on" : "") + '" data-epct="' + pc + '">' + (pc === 100 ? T("全部撤出") : pc + "%") + '</button>';
        }).join("") + '</div>' +
        '<div class="en-ex-box">' +
          '<div><span>' + T("退回钱包 LP（95%）") + '</span><b>' + fmtBig(back95, 18, 6) + ' LP (≈$' + fmtNum(backDai, 2) + ')</b></div>' +
          '<div><span>' + T("官方留存 POL（5%）") + '</span><b>' + fmtBig(pol5, 18, 6) + ' LP (≈$' + fmtNum(polDai, 2) + ')</b></div>' +
          '<p class="muted">' + T("官方规则：撤出时 5% LP 永久留存进 POL 金库（满足右螺旋推广者 ≥500 DAI 且留存 ≥25 DAI 自动得 LFEO 返还仓位），同时自动结清该池未领排放。") + '</p>' +
        '</div>' +
        '<button type="button" class="en-go" id="en-exit-go"' + (busy ? " disabled" : "") + '>📤 ' + T("第 1 步：撤出") + ' ' + exitPct + '% ' + T("质押 LP 到钱包") + '</button>';
    }

    var step2Html = "";
    if (!walletLpPools.length) {
      step2Html = '<p class="muted en-sm">' + T("钱包里暂时没有待拆的 LP（完成上面第 1 步撤押后，退回钱包的 95% LP 会自动出现在这里，一键 0 税拆成两种原币）。") + '</p>';
    } else {
      step2Html = walletLpPools.map(function (pl) {
        var pdd = poolData && poolData.pools[pl.id], lpW = userData.lpBal[pl.id], tB = TOKENS[pl.tkB];
        var aOut = (pdd && pdd.sup > 0n) ? (lpW * pdd.r0 / pdd.sup) : 0n;
        var bOut = (pdd && pdd.sup > 0n) ? (lpW * pdd.r1 / pdd.sup) : 0n;
        return '<div class="en-burn-card">' +
          '<div><b>' + esc(pl.name) + ' LP：' + fmtBig(lpW, 18, 6) + '</b><small>' + T("可 0 税拆出约：") + fmtBig(aOut, 18, 4) + ' AiLGNS + ' + fmtBig(bOut, tB.dec, tB.dp) + ' ' + tB.sym + '</small></div>' +
          '<button type="button" class="en-go sub" data-burn="' + pl.id + '"' + (busy ? " disabled" : "") + '>🔓 ' + T("一键 0 税拆回") + ' AiLGNS + ' + tB.sym + '</button>' +
        '</div>';
      }).join("");
    }

    body.innerHTML =
      '<div class="en-sec-h"><b>📤 ' + T("第 1 步：从官方质押撤出 LP") + '</b></div>' +
      step1Html +
      '<div class="en-sec-h en-mt"><b>🔓 ' + T("第 2 步：钱包 LP 一键无损拆回两种原币（0% 税）") + '</b></div>' +
      step2Html +
      '<div class="en-next-row"><a class="en-next-lk" href="#/otc/sell">⚡ ' + T("拆完想变现？去 OTC 0 卖税换成 DAI →") + '</a></div>';
  }

  function paintTabs() {
    var root = document.getElementById("en-root"); if (!root) return;
    Array.prototype.forEach.call(root.querySelectorAll("[data-etab]"), function (b) {
      b.classList.toggle("on", b.getAttribute("data-etab") === tab);
    });
  }

  function paintAll() {
    paintHero();
    paintPools();
    paintTabs();
    paintBody();
    paintRunSteps();
  }

  // ---------- 6. 事件绑定 ----------
  function bindEvents() {
    var root = document.getElementById("en-root");
    if (!root) return;
    root.addEventListener("input", function (e) {
      var id = e.target && e.target.id;
      if (id === "en-amt") { amtStr = e.target.value; scheduleQuote(); return; }
      if (id === "en-amt-a" || id === "en-amt-b") {
        var p = POOL_MAP[selPoolId], pd = poolData && poolData.pools[selPoolId];
        var tkA = TOKENS[p.tkA], tkB = TOKENS[p.tkB];
        if (id === "en-amt-a") {
          amtAStr = e.target.value;
          if (pd && pd.r0 > 0n && pd.r1 > 0n) {
            var aW = parseDec(amtAStr, tkA.dec);
            amtBStr = aW > 0n ? floorStr(aW * pd.r1 / pd.r0, tkB.dec, tkB.dp) : "";
            var ib = document.getElementById("en-amt-b"); if (ib) ib.value = amtBStr;
          }
        } else {
          amtBStr = e.target.value;
          if (pd && pd.r0 > 0n && pd.r1 > 0n) {
            var bW = parseDec(amtBStr, tkB.dec);
            amtAStr = bW > 0n ? floorStr(bW * pd.r0 / pd.r1, tkA.dec, tkA.dp) : "";
            var ia = document.getElementById("en-amt-a"); if (ia) ia.value = amtAStr;
          }
        }
        scheduleQuote();
      }
    });

    root.addEventListener("click", function (e) {
      if (e.target.closest("#en-conn") || e.target.closest("#en-conn2")) {
        K().connect().then(function (a) {
          account = String(a || K().account() || "").toLowerCase() || null;
          if (account) { try { localStorage.setItem("earn:last", account); } catch (x) {} }
          loadUser();
        }).catch(function (err) { say(K().niceError(err), "bad"); });
        return;
      }
      if (e.target.closest("#en-ref")) { loadPools(); loadUser(); return; }

      var pb = e.target.closest("[data-pool]");
      if (pb && !busy) {
        selPoolId = pb.getAttribute("data-pool");
        runSteps = null; say("");
        paintPools(); paintBody(); scheduleQuote();
        return;
      }
      var tb = e.target.closest("[data-etab]");
      if (tb && !busy) {
        tab = tb.getAttribute("data-etab");
        runSteps = null; say("");
        paintTabs(); paintBody(); if (tab === "zap") scheduleQuote();
        return;
      }
      var payB = e.target.closest("[data-pay]");
      if (payB && !busy) {
        payMode = payB.getAttribute("data-pay");
        amtStr = ""; amtAStr = ""; amtBStr = ""; curPlan = null; runSteps = null; say("");
        paintBody(); scheduleQuote();
        return;
      }
      var pctB = e.target.closest("[data-pct]");
      if (pctB && !busy) {
        var tk = TOKENS[payMode];
        if (!account || !userData) { say(T("请先连接钱包再使用快捷比例"), "bad"); return; }
        var b = userData.bals[tk.k] || 0n;
        var usable = payMode === "dai" ? (b > GAS_KEEP_DAI ? b - GAS_KEEP_DAI : 0n) : b;
        if (usable <= 0n) { say(T("钱包里的") + " " + tk.sym + " " + T("余额不足（DAI 需留 0.25 作 Gas）"), "bad"); return; }
        var pc = BigInt(Number(pctB.getAttribute("data-pct")));
        var v = pc >= 100n ? usable : (usable * pc / 100n);
        amtStr = floorStr(v, tk.dec, Math.min(tk.dp, 6));
        var inp = document.getElementById("en-amt"); if (inp) inp.value = amtStr;
        scheduleQuote();
        return;
      }
      var dm = e.target.closest("[data-dmax]");
      if (dm && !busy) {
        if (!account || !userData) { say(T("请先连接钱包"), "bad"); return; }
        var p = POOL_MAP[selPoolId], pd = poolData && poolData.pools[selPoolId];
        var tkA = TOKENS[p.tkA], tkB = TOKENS[p.tkB], side = dm.getAttribute("data-dmax");
        var bA = userData.bals[tkA.k] || 0n, bB = userData.bals[tkB.k] || 0n;
        if (p.tkB === "dai") bB = bB > GAS_KEEP_DAI ? bB - GAS_KEEP_DAI : 0n;
        if (side === "a") {
          amtAStr = floorStr(bA, tkA.dec, tkA.dp);
          if (pd && pd.r0 > 0n) amtBStr = floorStr(bA * pd.r1 / pd.r0, tkB.dec, tkB.dp);
        } else {
          amtBStr = floorStr(bB, tkB.dec, tkB.dp);
          if (pd && pd.r1 > 0n) amtAStr = floorStr(bB * pd.r0 / pd.r1, tkA.dec, tkA.dp);
        }
        var ia2 = document.getElementById("en-amt-a"), ib2 = document.getElementById("en-amt-b");
        if (ia2) ia2.value = amtAStr; if (ib2) ib2.value = amtBStr;
        scheduleQuote();
        return;
      }
      if (e.target.closest("#en-go")) { doZapStart(); return; }
      var sb = e.target.closest("[data-stake]");
      if (sb) { doStakeOnly(sb.getAttribute("data-stake")); return; }
      if (e.target.closest("#en-claim-g")) { doClaimAllGauge(); return; }
      if (e.target.closest("#en-claim-l")) { doClaimAllLfeo(); return; }
      var epb = e.target.closest("[data-epool]");
      if (epb && !busy) { exitPoolId = epb.getAttribute("data-epool"); paintBody(); return; }
      var epc = e.target.closest("[data-epct]");
      if (epc && !busy) { exitPct = Number(epc.getAttribute("data-epct")) || 100; paintBody(); return; }
      if (e.target.closest("#en-exit-go")) { doExitGauge(); return; }
      var brn = e.target.closest("[data-burn]");
      if (brn) { doBurnLp(brn.getAttribute("data-burn")); return; }
    });
  }

  // ---------- 7. 页面入口 A.pages.earn ----------
  A.pages.earn = function (id) {
    pageId = id;
    busy = false; runSteps = null; sayMsg = ""; sayKind = ""; sayTx = ""; curPlan = null;
    try { K().useMarket("ailgns"); } catch (e) {}

    account = String((K() && K().account && K().account()) || "").toLowerCase() || null;
    var known = !!account;
    if (!account) {
      try {
        var g = localStorage.getItem("earn:last") || localStorage.getItem("tbn:last") || localStorage.getItem("pw:last") || "";
        if (/^0x[0-9a-f]{40}$/.test(g)) account = g;
      } catch (e) {}
    }
    if (!hooked) {
      hooked = true;
      try {
        A.wallets.onAccounts(function (a) {
          if (location.hash.indexOf("#/earn") === 0) {
            account = a && a[0] ? String(a[0]).toLowerCase() : null;
            loadUser();
          }
        });
      } catch (e) {}
    }

    A.app.innerHTML = '<div class="u2d en" id="en-root">' +
      '<header class="en-hero">' +
        '<div class="en-htop">' +
          '<div class="en-hl">' +
            '<span class="en-hico"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.5c3.3 3.9 5.5 6.8 5.5 10a5.5 5.5 0 0 1-11 0c0-3.2 2.2-6.1 5.5-10z"/><path d="M9.5 14a2.5 2.5 0 0 0 2.5 2.5"/></svg></span>' +
            '<div><h2>' + T("流动性助手") + '</h2><p class="en-hsub">' + T("单币一键合成 LP · 自动质押生息 · 领排放 · 0 税拆双币") + '</p></div>' +
          '</div>' +
          '<div class="en-wal" id="en-wal"></div>' +
        '</div>' +
        '<div class="en-kpis">' +
          '<div><span>' + T("我的在押 LP") + '</span><b id="en-k-staked">—</b></div>' +
          '<div><span>' + T("待领 LP 排放") + '</span><b class="hi" id="en-k-pend">—</b></div>' +
          '<div><span>' + T("待领 LFEO") + '</span><b id="en-k-lfeo">—</b></div>' +
          '<div><span>' + T("最高生效年化") + '</span><b class="ok" id="en-k-apr">…</b></div>' +
        '</div>' +
      '</header>' +

      '<a class="en-lm-cta" href="#/lpmatch">' +
        '<div><b>🤝 ' + T("LP 拼车 · 541 分账") + '</b><small>' + T("AiLGNS 拿 50%（0 平台抽成）· 对手单币 40%，单币直接拼车免换另一半") + '</small></div>' +
        '<em>' + T("去拼车") + ' →</em>' +
      '</a>' +

      '<div class="en-unstaked" id="en-unstaked" hidden></div>' +

      '<section class="u2d-card en-card">' +
        '<div class="en-sec-h"><b>🔥 ' + T("选一个官方流动性池") + '</b><span class="muted">' + T("点选切换 · 实时链上数据") + '</span></div>' +
        '<div class="en-pools" id="en-pools"></div>' +
      '</section>' +

      '<div class="en-tabs" role="tablist">' +
        '<button type="button" data-etab="zap" class="on">🚀 ' + T("单币一键上车") + '</button>' +
        '<button type="button" data-etab="claim">🎁 ' + T("领收益") + '</button>' +
        '<button type="button" data-etab="exit">📤 ' + T("撤池子") + '</button>' +
      '</div>' +

      '<section class="u2d-card en-card">' +
        '<div id="en-body"></div>' +
        '<div class="en-prog" id="en-prog" hidden></div>' +
        '<div class="en-say" id="en-say" hidden></div>' +
      '</section>' +

      '<section class="u2d-card u2d-faq en-faq">' +
        '<details>' +
          '<summary><span class="u2d-fqh"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l7 3v6c0 4.5-3 7.8-7 9-4-1.2-7-4.5-7-9V6l7-3z"/><path d="M9 12l2 2 4-4"/></svg>' + T("新手必看：单币上车、5% POL 与 0 税拆池说明") + '</span></summary>' +
          '<p class="note">' + T("① 单币上车是怎么省钱的？官方页面必须自己配齐两种币，小白如果去 DEX 卖 AiLGNS 或 LGNS 换另一半会被扣 12%～50% 高卖税！本助手自动优先走本站 OTC（仅 1% 手续费）配平，并自动比价谁到手多走谁，全程 100% 非托管、资产永远留在你钱包和官方合约里。") + '</p>' +
          '<p class="note">' + T("② 什么时候开始产收益？官方 Gauge 最低质押门槛为 100 DAI 等值 LP（合成后必须完成质押才产收益，单放钱包不生息），质押后次日开始产出每日 AiLGNS 排放，领完进入涡轮并在「涡轮助手」一键激活。") + '</p>' +
          '<p class="note">' + T("③ 撤池子怎么扣费？怎么拆回原币？从官方 Gauge 撤押时，官方合约会将 95% LP 退回你钱包、5% 永久留存进 POL 金库（满足右螺旋推广者 ≥500 DAI 且留存 ≥25 DAI 会自动开出 LFEO 返还仓位持续回血）；退回钱包的 95% LP 可在本页「撤池子」第 2 步直接调用官方 HelixRouter 0 税无损拆回两种原币！") + '</p>' +
          '<p class="note">' + T("④ 风险提示：年化排放随全网投票权重、池子 TVL 与币价实时波动，不构成收益承诺；提供流动性存在无常损失，请量力参与。") + '</p>' +
        '</details>' +
      '</section>' +
    '</div>';

    bindEvents();
    paintAll();
    loadPools();
    if (account) loadUser();

    if (!known) {
      Promise.resolve().then(function () { return K().silentAccount(); }).then(function () {
        if (!A.isCurrent(pageId)) return;
        var real = String(K().account() || "").toLowerCase() || null;
        if (real && real !== account) { account = real; loadUser(); }
      }, function () {});
    }
  };
})();
