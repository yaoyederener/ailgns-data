// 🧮 算力与 LP 收益计算器（#/calc · 放在「更多 → 会员」栏目下）
// 极简模式（3步直出结果 + 复投 vs 不复投双条对比 + 零追加自复投/1:1配对双口径）
// + 折叠专业模式（完整保留左螺旋 / 右螺旋LP / 跨产品复投六方案逐日推演、SVG曲线与 VIP 1825天 CSV 导出）。
(function () {
  "use strict";

  var A = window.AIL;
  var DAYS = 1825;
  var MAX_DAYS = 3650;
  var PAGE_SIZE = 30;
  var MAX_BATCH_DAY = 50000;
  var STORAGE_KEY = "ailgns-calc-state-v2";
  var LEGACY_STORAGE_KEY = "ailgns-calc-state-v1";
  var HAS_BI = typeof BigInt === "function";
  var MAX_LP_BI = HAS_BI ? BigInt("1000000000000000") : null;

  var DEFAULTS = {
    // 极简模式默认：投入 10,000 DAI · 右螺旋 LP · 零追加纯自复投 · 复投 100 天 · 观察 1 年
    budget: 10000,
    budgetRaw: "10000",
    mode: "right",      // right | left | dual
    lpMatch: "pure",    // pure (零追加自复投) | match (1:1 配对 LGNS 加速)
    simpleStop: 100,    // 0 | 100 | 180 | 365 (或自定义)
    obsDay: 365,        // 180 | 365 | 730
    // 底层链上参数 & 专业模式状态
    p1: { principal: 10000, multiplier: 2.5, period: 357.8431, feeRate: 0.03, reinvestFeeRate: 0.035 },
    p2: { principalAilgns: 10000, dailyRate: 0.005, feeRate: 0.03, reinvestFeeRate: 0.035 },
    stopDay: 100,
    queryDay: 365,
    rangeStart: 1,
    rangeEnd: 1825,
    tab: "compare",
    chartMetric: "pocketed",
    page: 0,
    proOpen: false,
    advOpen: false
  };

  var TABS = [
    { id: "compare", label: "六方案对比", short: "六方案对比", tag: "推荐" },
    { id: "p1", label: "左螺旋复投", short: "左螺旋复投" },
    { id: "p1NoReinvest", label: "左螺旋不复投", short: "左不复投" },
    { id: "p2", label: "右螺旋LP复投", short: "右LP复投" },
    { id: "p2NoReinvest", label: "右螺旋LP不复投", short: "右LP不复投" },
    { id: "crossA", label: "全部复投右螺旋", short: "全投右螺旋" },
    { id: "crossB", label: "全部复投左螺旋", short: "全投左螺旋" }
  ];

  var SCHEMES = [
    { key: "p1Only", tab: "p1", name: "左螺旋自复投", color: "#7027d9", dash: "" },
    { key: "p1NoReinvest", tab: "p1NoReinvest", name: "左螺旋不复投", color: "#a78bfa", dash: "5,4" },
    { key: "p2Only", tab: "p2", name: "右螺旋LP自复投", color: "#059669", dash: "" },
    { key: "p2NoReinvest", tab: "p2NoReinvest", name: "右螺旋LP不复投", color: "#34d399", dash: "5,4" },
    { key: "crossA", tab: "crossA", name: "全部复投右螺旋", color: "#2563eb", dash: "" },
    { key: "crossB", tab: "crossB", name: "全部复投左螺旋", color: "#d97706", dash: "" }
  ];

  function T(s) {
    try { return window.AIL_LANG_T ? window.AIL_LANG_T(s) : s; } catch (e) { return s; }
  }
  function clamp(v, lo, hi, fb) {
    if (v && typeof v === "object" && typeof v.n === "bigint" && typeof v.d === "bigint") {
      v = ratToNum(v.n, v.d);
    }
    var n = Number(v);
    if (!isFinite(n)) return fb;
    if (n < lo) return lo;
    if (n > hi) return hi;
    return n;
  }
  function fmt2(v) {
    var n = Number(v);
    if (!isFinite(n)) n = 0;
    return n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function fmt0(v) {
    var n = Math.round(Number(v) || 0);
    return n.toLocaleString("en-US");
  }
  function fmtSigned0(v) {
    var n = Math.round(Number(v) || 0);
    return (n >= 0 ? "+" : "-") + Math.abs(n).toLocaleString("en-US");
  }
  function fmtCompact(v) {
    var n = Number(v) || 0, a = Math.abs(n);
    var nonZh = window.AIL_LANG && window.AIL_LANG !== "zh" && window.AIL_LANG !== "hant";
    if (nonZh) {
      if (a >= 1e9) return (n / 1e9).toFixed(2) + "B";
      if (a >= 1e6) return (n / 1e6).toFixed(2) + "M";
      if (a >= 1e3) return (n / 1e3).toFixed(1) + "K";
      return n.toFixed(0);
    }
    if (a >= 1e8) return (n / 1e8).toFixed(2) + "亿";
    if (a >= 1e4) return (n / 1e4).toFixed(1) + "万";
    if (a >= 1e3) return (n / 1e3).toFixed(1) + "k";
    return n.toFixed(0);
  }
  function fmtPctInput(rate) {
    return String(Math.round(rate * 1000000) / 10000);
  }
  function obsLabel(d) {
    if (d === 180) return "半年";
    if (d === 365) return "1年";
    if (d === 730) return "2年";
    return d + "天";
  }
  function sanitizeP1(p) {
    p = p || {};
    return {
      principal: clamp(p.principal, 0, 1e9, DEFAULTS.p1.principal),
      multiplier: clamp(p.multiplier, 0.1, 100, DEFAULTS.p1.multiplier),
      period: clamp(p.period, 1, 36500, DEFAULTS.p1.period),
      feeRate: clamp(p.feeRate, 0, 0.9, DEFAULTS.p1.feeRate),
      reinvestFeeRate: clamp(p.reinvestFeeRate, 0, 0.9, DEFAULTS.p1.reinvestFeeRate)
    };
  }
  function sanitizeP2(p) {
    p = p || {};
    return {
      principalAilgns: clamp(p.principalAilgns, 0, 1e9, DEFAULTS.p2.principalAilgns),
      dailyRate: clamp(p.dailyRate, 0, 0.5, DEFAULTS.p2.dailyRate),
      feeRate: clamp(p.feeRate, 0, 0.9, DEFAULTS.p2.feeRate),
      reinvestFeeRate: clamp(p.reinvestFeeRate, 0, 0.9, DEFAULTS.p2.reinvestFeeRate)
    };
  }

  // ---------- 核心数学推演引擎（完整保留原 6 方案 + 新增零追加纯自复投分支） ----------
  function simP1NoReinvest(p1, days) {
    var p = sanitizeP1(p1), n = days || DAYS;
    var rate = 1 / p.period, bal = p.principal * p.multiplier;
    var cumRel = 0, cumFee = 0, cumNet = 0, rows = [];
    for (var d = 1; d <= n; d++) {
      var open = bal, rel = bal * rate, fee = rel * p.feeRate, net = rel - fee;
      bal = bal - rel;
      cumRel += rel; cumFee += fee; cumNet += net;
      rows.push({
        day: d, openBalance: open, release: rel, fee: fee, grossNet: net, net: net,
        reinvestFee: 0, newReinvest: 0, newBatches: 0, pendingAfter: 0,
        cumulativeBatches: 0, cumReinvestLgns: 0, closeBalance: bal, balance: bal,
        cumRelease: cumRel, cumFee: cumFee, cumNet: cumNet, cumPocketed: cumNet
      });
    }
    return rows;
  }

  function simP2NoReinvest(p2, days) {
    var p = sanitizeP2(p2), n = days || DAYS;
    var rawPrin = p2 && (typeof p2.principalAilgns === "string" || (p2.principalAilgns && typeof p2.principalAilgns === "object")) ? p2.principalAilgns : p.principalAilgns;
    var lpR = HAS_BI ? ratClamp(rawPrin, 0, 1e9, DEFAULTS.p2.principalAilgns) : null;
    var initLp = HAS_BI ? ratToNum(lpR.n * BigInt(2), lpR.d) : (p.principalAilgns * 2);
    var cumRel = 0, cumFee = 0, cumNet = 0, rows = [];
    var rateR = HAS_BI ? ratClamp(p2 && typeof p2.dailyRate === "string" ? p2.dailyRate : p.dailyRate, 0, 0.5, DEFAULTS.p2.dailyRate) : null;
    var omfR = HAS_BI ? ratOneMinus(ratClamp(p2 && typeof p2.feeRate === "string" ? p2.feeRate : p.feeRate, 0, 0.9, DEFAULTS.p2.feeRate)) : null;
    var dailyNetN = HAS_BI ? (lpR.n * BigInt(2) * rateR.n * omfR.n) : null;
    var dailyNetD = HAS_BI ? (lpR.d * rateR.d * omfR.d) : null;
    var lpValRat = HAS_BI ? { n: lpR.n * BigInt(2), d: lpR.d } : null;
    var zeroRat = HAS_BI ? { n: BigInt(0), d: BigInt(1) } : null;
    var dayNetRat = HAS_BI ? { n: dailyNetN, d: dailyNetD } : null;
    var cumPocketN = HAS_BI ? BigInt(0) : null;
    for (var d = 1; d <= n; d++) {
      var rel = d === 1 ? 0 : initLp * p.dailyRate;
      var fee = rel * p.feeRate, net = rel - fee;
      if (HAS_BI && d >= 2) cumPocketN = cumPocketN + dailyNetN;
      cumRel += rel; cumFee += fee;
      cumNet = HAS_BI ? ratToNum(cumPocketN, dailyNetD) : (cumNet + net);
      rows.push({
        day: d, openBalance: initLp, release: rel, fee: fee, grossNet: net, net: net,
        reinvestFee: 0, newReinvest: 0, newBatches: 0, pendingAfter: 0,
        cumulativeBatches: 0, cumReinvestLgns: 0, closeBalance: initLp, balance: initLp,
        cumRelease: cumRel, cumFee: cumFee, cumNet: cumNet, cumPocketed: cumNet,
        cumPocketRat: HAS_BI ? { n: cumPocketN, d: dailyNetD } : null,
        balanceRat: lpValRat,
        netRat: HAS_BI ? (d === 1 ? zeroRat : dayNetRat) : null
      });
    }
    return rows;
  }

  function simP1Reinvest(p1, stopDay, days) {
    var p = sanitizeP1(p1), n = days || DAYS;
    var rate = 1 / p.period, thresh = 100 / (1 - p.reinvestFeeRate), feePer = thresh - 100;
    var batches = p.principal > 0 ? [p.principal * p.multiplier] : [];
    var pending = 0, totalBatches = 0, cumRel = 0, cumPocket = 0, rows = [];
    for (var d = 1; d <= n; d++) {
      var rel = 0, nextB = [];
      for (var i = 0; i < batches.length; i++) {
        var b = batches[i], r = b * rate;
        rel += r;
        var rem = b - r;
        if (rem > 1e-9) nextB.push(rem);
      }
      batches = nextB;
      var fee = rel * p.feeRate, gross = rel - fee;
      pending += gross;
      var newRe = 0, newB = 0, reFee = 0, guard = 0;
      if (d < stopDay && thresh > 0) {
        while (pending >= thresh && guard < MAX_BATCH_DAY) {
          pending -= thresh;
          batches.push(100 * p.multiplier);
          newRe += 100; reFee += feePer; newB += 1; totalBatches += 1; guard += 1;
        }
      }
      var net = gross - reFee, bal = 0;
      for (var j = 0; j < batches.length; j++) bal += batches[j];
      cumRel += rel;
      cumPocket += net - newRe;
      rows.push({
        day: d, release: rel, fee: fee, grossNet: gross, net: net,
        reinvestFee: reFee, newReinvest: newRe, newBatches: newB,
        pendingAfter: pending, cumulativeBatches: totalBatches,
        cumReinvestLgns: 0, balance: bal, cumRelease: cumRel, cumPocketed: cumPocket
      });
    }
    return { rows: rows, totalBatches: totalBatches };
  }

  // 右螺旋 LP · 1:1 配对 LGNS 加速复投（每次复投 100 AiLGNS 额外配对 100 LGNS，LP 总值 +200）
  function simP2Reinvest(p2, stopDay, days) {
    var p = sanitizeP2(p2), n = days || DAYS;
    var thresh = 100 / (1 - p.reinvestFeeRate), feePer = thresh - 100;
    var curAil = p.principalAilgns, cumLgns = 0, pending = 0, totalBatches = 0;
    var cumRel = 0, cumPocket = 0, rows = [];
    for (var d = 1; d <= n; d++) {
      var rel = d === 1 ? 0 : curAil * 2 * p.dailyRate;
      var fee = rel * p.feeRate, gross = rel - fee;
      pending += gross;
      var newRe = 0, newB = 0, reFee = 0, guard = 0;
      if (d < stopDay && thresh > 0) {
        while (pending >= thresh && guard < MAX_BATCH_DAY) {
          pending -= thresh;
          curAil += 100; cumLgns += 100;
          newRe += 100; reFee += feePer; newB += 1; totalBatches += 1; guard += 1;
        }
      }
      var net = gross - reFee;
      cumRel += rel;
      cumPocket += net - newRe;
      rows.push({
        day: d, release: rel, fee: fee, grossNet: gross, net: net,
        reinvestFee: reFee, newReinvest: newRe, newBatches: newB,
        pendingAfter: pending, cumulativeBatches: totalBatches,
        cumReinvestLgns: cumLgns, balance: curAil * 2, cumRelease: cumRel, cumPocketed: cumPocket
      });
    }
    return { rows: rows, totalBatches: totalBatches };
  }

  // 精确十进制 BigInt 有理数工具（零正则线性规范化、无 Number 回退舍入、精确 BigInt 上限与 >2^53 任意位汇总）
  var THOUSANDS_RE = /^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d*)?(?:[eE][+-]?\d+)?$/;
  function cleanBudgetStr(v) {
    var s = String(v == null ? "" : v).trim();
    return THOUSANDS_RE.test(s) ? s.replace(/,/g, "") : s;
  }
  function trimRightZeros(s) {
    var i = s.length;
    while (i > 0 && s.charCodeAt(i - 1) === 48) i--;
    return i === s.length ? s : s.slice(0, i);
  }
  // 严格线性解析并去除冗余前导零/小数尾零；有效位数或小数位超 36 显式拒绝返回 null（绝不走 Number 近似）
  function canonicalizeDecStr(raw) {
    if (typeof raw !== "string") return null;
    var s = raw.trim();
    if (!s || s.length > 100000) return null;
    var i = 0, len = s.length, sign = "";
    var c0 = s.charCodeAt(0);
    if (c0 === 43 || c0 === 45) { sign = c0 === 45 ? "-" : ""; i = 1; }
    var intStart = i;
    while (i < len && s.charCodeAt(i) >= 48 && s.charCodeAt(i) <= 57) i++;
    var intRaw = s.slice(intStart, i);
    var fracRaw = "";
    if (i < len && s.charCodeAt(i) === 46) {
      i++;
      var fracStart = i;
      while (i < len && s.charCodeAt(i) >= 48 && s.charCodeAt(i) <= 57) i++;
      fracRaw = s.slice(fracStart, i);
    }
    if (!intRaw && !fracRaw) return null;
    var expSign = 1, expRaw = "";
    if (i < len && (s.charCodeAt(i) === 101 || s.charCodeAt(i) === 69)) {
      i++;
      if (i < len && (s.charCodeAt(i) === 43 || s.charCodeAt(i) === 45)) {
        if (s.charCodeAt(i) === 45) expSign = -1;
        i++;
      }
      var expStart = i;
      while (i < len && s.charCodeAt(i) >= 48 && s.charCodeAt(i) <= 57) i++;
      expRaw = s.slice(expStart, i);
      if (!expRaw) return null;
    }
    if (i !== len) return null;
    var k = 0;
    while (k < intRaw.length && intRaw.charCodeAt(k) === 48) k++;
    var intPart = intRaw.slice(k);
    var fracPart = trimRightZeros(fracRaw);
    if (!intPart && !fracPart) return "0";
    if (intPart.length > 36 || fracPart.length > 36) return null;
    var sigLen = intPart.length;
    if (sigLen > 0) sigLen += fracPart.length;
    else {
      var nz = 0;
      while (nz < fracPart.length && fracPart.charCodeAt(nz) === 48) nz++;
      sigLen = fracPart.length - nz;
    }
    if (sigLen > 36) return null;
    var ek = 0;
    while (ek < expRaw.length && expRaw.charCodeAt(ek) === 48) ek++;
    var expClean = expRaw.slice(ek);
    var out = sign + (intPart || "0") + (fracPart ? "." + fracPart : "");
    if (expClean) {
      if (expClean.length > 7) return expSign > 0 ? (sign ? "-1e1000000" : "1e1000000") : "0";
      out += "e" + (expSign < 0 ? "-" : "") + expClean;
    }
    return out;
  }
  function biGcd(a, b) {
    a = a < BigInt(0) ? -a : a;
    b = b < BigInt(0) ? -b : b;
    while (b !== BigInt(0)) { var t = a % b; a = b; b = t; }
    return a === BigInt(0) ? BigInt(1) : a;
  }
  function biPow10(k) {
    var e = Math.floor(Number(k));
    if (!isFinite(e) || e <= 0) return BigInt(1);
    if (e > 100) e = 100;
    return BigInt("1" + "0".repeat(e));
  }
  function toRat(val) {
    if (val && typeof val === "object" && typeof val.n === "bigint" && typeof val.d === "bigint") {
      return val.d > BigInt(0) ? val : { n: BigInt(0), d: BigInt(1) };
    }
    var s;
    if (typeof val === "string") {
      s = canonicalizeDecStr(val);
      if (s === null) return { n: BigInt(0), d: BigInt(1) };
    } else {
      var n = Number(val);
      if (!isFinite(n) || n === 0) return { n: BigInt(0), d: BigInt(1) };
      s = n.toString();
    }
    if (s === "1e1000000") return { n: biPow10(36), d: BigInt(1) };
    if (s === "-1e1000000") return { n: -biPow10(36), d: BigInt(1) };
    var sign = BigInt(1);
    if (s.charAt(0) === "-") { sign = BigInt(-1); s = s.slice(1); }
    else if (s.charAt(0) === "+") { s = s.slice(1); }
    var eIdx = s.indexOf("e"); if (eIdx < 0) eIdx = s.indexOf("E");
    var exp = 0;
    if (eIdx >= 0) {
      exp = parseInt(s.slice(eIdx + 1), 10);
      s = s.slice(0, eIdx);
    }
    var dot = s.indexOf(".");
    var intPart = (dot >= 0 ? s.slice(0, dot) : s).replace(/^0+/, "");
    var fracPart = trimRightZeros(dot >= 0 ? s.slice(dot + 1) : "");
    if (!intPart && !fracPart) return { n: BigInt(0), d: BigInt(1) };
    var mag, rawSig;
    if (intPart.length > 0) {
      mag = (intPart.length - 1) + exp;
      rawSig = intPart + fracPart;
    } else {
      var nz = 0;
      while (nz < fracPart.length && fracPart.charAt(nz) === "0") nz++;
      mag = -(nz + 1) + exp;
      rawSig = fracPart.slice(nz);
    }
    if (!isFinite(mag) || mag < -36) return { n: BigInt(0), d: BigInt(1) };
    if (mag > 36) return { n: sign * biPow10(36), d: BigInt(1) };
    var sig = trimRightZeros(rawSig.slice(0, 36));
    if (!sig) return { n: BigInt(0), d: BigInt(1) };
    var shift = mag - (sig.length - 1);
    var num = sign * BigInt(sig), den = BigInt(1);
    if (shift > 0) num = num * biPow10(shift);
    else if (shift < 0) den = biPow10(-shift);
    var g = biGcd(num, den);
    return { n: num / g, d: den / g };
  }
  function ratCmp(a, b) {
    var lhs = a.n * b.d, rhs = b.n * a.d;
    return lhs < rhs ? -1 : (lhs > rhs ? 1 : 0);
  }
  function ratClamp(val, lo, hi, fb) {
    var loR = toRat(lo), hiR = toRat(hi);
    if (val === "" || val == null) return toRat(fb);
    if (typeof val === "number") {
      if (!isFinite(val)) return toRat(fb);
      if (val <= lo) return loR;
      if (val >= hi) return hiR;
      return toRat(val);
    }
    if (typeof val === "string") {
      var cs = canonicalizeDecStr(val);
      if (cs === null) return toRat(fb);
      if (cs === "-1e1000000") return loR;
      if (cs === "1e1000000") return hiR;
      val = cs;
    } else if (!(val && typeof val === "object" && typeof val.n === "bigint" && typeof val.d === "bigint")) {
      return toRat(fb);
    }
    var r = toRat(val);
    if (ratCmp(r, loR) < 0) return loR;
    if (ratCmp(r, hiR) > 0) return hiR;
    return r;
  }
  function normBudgetRaw(v, fb) {
    var fbStr = String(fb != null ? fb : DEFAULTS.budget);
    if (v === "" || v == null) return fbStr;
    var cs = canonicalizeDecStr(cleanBudgetStr(v));
    if (cs === null) return fbStr;
    if (cs === "-1e1000000") return "0";
    if (cs === "1e1000000") return "1000000000";
    if (HAS_BI) {
      var r = toRat(cs);
      if (ratCmp(r, toRat(0)) < 0) return "0";
      if (ratCmp(r, toRat(1e9)) > 0) return "1000000000";
      return cs;
    }
    return String(clamp(cs, 0, 1e9, Number(fbStr)));
  }
  function ratHalf(r) {
    var d = r.d * BigInt(2);
    var g = biGcd(r.n, d);
    return { n: r.n / g, d: d / g };
  }
  function ratOneMinus(r) {
    var num = r.d - r.n;
    if (num <= BigInt(0)) return { n: BigInt(0), d: BigInt(1) };
    var g = biGcd(num, r.d);
    return { n: num / g, d: r.d / g };
  }
  function ratToNum(num, den) {
    if (num === BigInt(0) || den === BigInt(0)) return 0;
    var neg = (num < BigInt(0)) !== (den < BigInt(0));
    var a = num < BigInt(0) ? -num : num;
    var b = den < BigInt(0) ? -den : den;
    var whole = a / b;
    var rem = a % b;
    var res = Number(whole) + Number((rem * BigInt(1000000000000)) / b) / 1e12;
    return neg ? -res : res;
  }

  function ratAdd(a, b) {
    var num = a.n * b.d + b.n * a.d;
    var den = a.d * b.d;
    var g = biGcd(num, den);
    return { n: num / g, d: den / g };
  }
  function ratSub(a, b) {
    var num = a.n * b.d - b.n * a.d;
    var den = a.d * b.d;
    var g = biGcd(num, den);
    return { n: num / g, d: den / g };
  }
  function ratFmtDec(r, digits) {
    var d = digits || 0;
    var neg = r.n < BigInt(0);
    var a = neg ? -r.n : r.n;
    var b = r.d;
    if (b <= BigInt(0)) return d > 0 ? "0." + "0".repeat(d) : "0";
    var scale = d > 0 ? biPow10(d) : BigInt(1);
    var scaled = a * scale;
    var q = scaled / b;
    var rem = scaled % b;
    if (rem * BigInt(2) >= b) q = q + BigInt(1);
    var s = q.toString();
    var intStr, fracStr = "";
    if (d > 0) {
      if (s.length <= d) s = "0".repeat(d - s.length + 1) + s;
      intStr = s.slice(0, s.length - d);
      fracStr = "." + s.slice(s.length - d);
    } else {
      intStr = s;
    }
    var grouped = intStr.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    return (neg && q > BigInt(0) ? "-" : "") + grouped + fracStr;
  }
  function ratFmtSigned0(r) {
    var s = ratFmtDec(r, 0);
    return s.charAt(0) === "-" ? s : ("+" + s);
  }
  function fmtR0(r, fb) { return (HAS_BI && r) ? ratFmtDec(r, 0) : fmt0(fb); }
  function fmtR2(r, fb) { return (HAS_BI && r) ? ratFmtDec(r, 2) : fmt2(fb); }
  function fmtRSigned0(r, fb) { return (HAS_BI && r) ? ratFmtSigned0(r) : fmtSigned0(fb); }

  // 左螺旋算力精确 BigInt 推演（复投/不复投统一；线性合并批次，精确 BigInt 算力上限 1e15 + >2^53 无损汇总）
  function simP1Exact(p1In, stopDay, days) {
    if (!HAS_BI) return { rows: [], totalBatches: 0, cappedAtDay: null, unsupported: true };
    var p1 = sanitizeP1(p1In), n = days || DAYS;
    var rate = 1 / p1.period;
    var totalBatches = 0, cumRel = 0, cumPocket = 0, cappedAtDay = null, rows = [];
    var prinRaw = p1In && (typeof p1In.principal === "string" || (p1In.principal && typeof p1In.principal === "object")) ? p1In.principal : p1.principal;
    var prinR = ratClamp(prinRaw, 0, 1e9, DEFAULTS.p1.principal);
    var mulR = ratClamp(p1In && typeof p1In.multiplier === "string" ? p1In.multiplier : p1.multiplier, 0.1, 100, DEFAULTS.p1.multiplier);
    var P = ratClamp(p1In && typeof p1In.period === "string" ? p1In.period : p1.period, 1, 36500, DEFAULTS.p1.period);
    var Q = P.n, Pm1 = P.n > P.d ? (P.n - P.d) : BigInt(0), C = P.d;
    var omfR = ratOneMinus(ratClamp(p1In && typeof p1In.feeRate === "string" ? p1In.feeRate : p1.feeRate, 0, 0.9, DEFAULTS.p1.feeRate));
    var omrR = ratOneMinus(ratClamp(p1In && typeof p1In.reinvestFeeRate === "string" ? p1In.reinvestFeeRate : p1.reinvestFeeRate, 0, 0.9, DEFAULTS.p1.reinvestFeeRate));
    var b0N = prinR.n * mulR.n, b0D = prinR.d * mulR.d, mulScale = prinR.d;
    var d1 = b0D * omfR.d;
    var dOmr = omrR.n > BigInt(0) ? omrR.n : BigInt(1);
    var baseDen = d1 * dOmr;
    var unitCoeff = BigInt(100) * omrR.d * d1;
    var reFeeCoeff = BigInt(100) * (omrR.d - omrR.n) * d1;
    var addBatchCoeff = BigInt(100) * mulR.n * mulScale;
    var maxBCoeff = MAX_LP_BI * b0D;
    var qBits = Q.toString(2).length;
    var MICRO = BigInt(1000000), zeroLgnsRat = { n: BigInt(0), d: BigInt(1) };

    var bN = b0N, denPow = BigInt(1), pendN = BigInt(0), cumPocketN = BigInt(0);
    var exactBits = 0, postMode = false, p1BalF = 0, postDen = BigInt(1), postDenMicro = BigInt(1), postExactN = BigInt(0);
    for (var d = 1; d <= n; d++) {
      var rel, fee, gross, net, bal, newRe = 0, reFee = 0, newB = 0;
      var rowPocketRat, rowBalRat, rowNetRat;
      if (d < stopDay || (!postMode && exactBits + qBits <= 8500)) {
        var nextDenPow = denPow * Q;
        exactBits += qBits;
        var relN = bN * C;
        var nextBN = bN * Pm1;
        var grossN = relN * omfR.n;
        var dayGrossN = grossN * dOmr;
        var pktDen = baseDen * nextDenPow;
        var unit = unitCoeff * nextDenPow;
        var bCommit = BigInt(0);
        rel = ratToNum(relN, b0D * nextDenPow);
        gross = ratToNum(grossN, d1 * nextDenPow);
        fee = rel - gross;
        if (d < stopDay) {
          var candPend = pendN * Q + dayGrossN;
          if (omrR.n > BigInt(0) && candPend >= unit) {
            var bBI = candPend / unit;
            var addPerN = addBatchCoeff * nextDenPow;
            var maxBN = maxBCoeff * nextDenPow;
            if (nextBN + bBI * addPerN > maxBN) {
              bBI = maxBN > nextBN ? (maxBN - nextBN) / addPerN : BigInt(0);
              if (!cappedAtDay) cappedAtDay = d;
            }
            var bNum = Number(bBI);
            if (bBI > BigInt(0) && isFinite(bNum)) {
              pendN = candPend - bBI * unit;
              nextBN = nextBN + bBI * addPerN;
              bCommit = bBI;
              newRe = bNum * 100;
              reFee = ratToNum(bBI * BigInt(100) * (omrR.d - omrR.n), omrR.n);
              newB = bNum;
              totalBatches += bNum;
            } else {
              pendN = candPend;
            }
          } else {
            pendN = candPend;
          }
        }
        cumPocketN = cumPocketN * Q + dayGrossN - bCommit * unit;
        cumPocket = ratToNum(cumPocketN, pktDen);
        rowPocketRat = { n: cumPocketN, d: pktDen };
        rowNetRat = { n: dayGrossN - bCommit * reFeeCoeff * nextDenPow, d: pktDen };
        bN = nextBN;
        denPow = nextDenPow;
        rowBalRat = { n: bN, d: b0D * denPow };
        bal = ratToNum(bN, b0D * denPow);
      } else {
        if (!postMode) {
          p1BalF = ratToNum(bN, b0D * denPow);
          postDen = baseDen * denPow;
          postDenMicro = postDen * MICRO;
          postExactN = cumPocketN * MICRO;
          postMode = true;
        }
        rel = p1BalF * rate;
        p1BalF = Math.max(0, p1BalF - rel);
        fee = rel * p1.feeRate;
        gross = rel - fee;
        bal = p1BalF;
        var p1Micro = BigInt(Math.round(gross * 1000000));
        postExactN = postExactN + p1Micro * postDen;
        rowPocketRat = { n: postExactN, d: postDenMicro };
        rowBalRat = { n: BigInt(Math.round(p1BalF * 1000000)), d: MICRO };
        rowNetRat = { n: p1Micro, d: MICRO };
        cumPocket = ratToNum(postExactN, postDenMicro);
      }
      net = gross - reFee;
      if (isFinite(cumRel + rel)) cumRel += rel;
      rows.push({
        day: d, release: rel, fee: fee, grossNet: gross, net: net,
        reinvestFee: reFee, newReinvest: newRe, newBatches: newB,
        pendingAfter: d < stopDay ? ratToNum(pendN, baseDen * denPow) : 0,
        cumulativeBatches: totalBatches, cumReinvestLgns: 0, cumReinvestLgnsRat: zeroLgnsRat,
        balance: bal, cumRelease: cumRel, cumPocketed: cumPocket,
        cumPocketRat: rowPocketRat, balanceRat: rowBalRat, netRat: rowNetRat
      });
    }
    return { rows: rows, totalBatches: totalBatches, cappedAtDay: cappedAtDay };
  }

  // 右螺旋 LP 精确 BigInt 推演（isMatch=false 零追加每批+100 LP；isMatch=true 1:1 配对 LGNS 每批+200 LP；部分填满上限 1e15；无 BigInt 禁用）
  function simP2Exact(initLp, p2, stopDay, days, isMatch) {
    if (!HAS_BI) return { rows: [], totalBatches: 0, cappedAtDay: null, unsupported: true };
    var p = sanitizeP2(p2), n = days || DAYS;
    var totalBatches = 0, cumRel = 0, cumPocket = 0, cappedAtDay = null, rows = [];
    var lpR = ratClamp(initLp, 0, 1e9, 0);
    var rateR = ratClamp(p2 && typeof p2.dailyRate === "string" ? p2.dailyRate : p.dailyRate, 0, 0.5, DEFAULTS.p2.dailyRate);
    var omfR = ratOneMinus(ratClamp(p2 && typeof p2.feeRate === "string" ? p2.feeRate : p.feeRate, 0, 0.9, DEFAULTS.p2.feeRate));
    var omrR = ratOneMinus(ratClamp(p2 && typeof p2.reinvestFeeRate === "string" ? p2.reinvestFeeRate : p.reinvestFeeRate, 0, 0.9, DEFAULTS.p2.reinvestFeeRate));
    var lpN = lpR.n, lpD = lpR.d;
    var lpStepBI = isMatch ? BigInt(200) : BigInt(100);
    var stepLpN = lpStepBI * lpD;
    var maxLpN = MAX_LP_BI * lpD;
    var dGross = lpD * rateR.d * omfR.d;
    var dOmr = omrR.n > BigInt(0) ? omrR.n : BigInt(1);
    var pendDen = dGross * dOmr;
    var unit = BigInt(100) * omrR.d * dGross;
    var reFeeUnit = BigInt(100) * (omrR.d - omrR.n) * dGross;
    var pendN = BigInt(0), cumPocketN = BigInt(0), cumLgnsBI = BigInt(0);
    for (var d = 1; d <= n; d++) {
      var relN = d === 1 ? BigInt(0) : lpN * rateR.n;
      var relD = lpD * rateR.d;
      var grossN = relN * omfR.n;
      var rel = ratToNum(relN, relD);
      var gross = ratToNum(grossN, dGross);
      var fee = rel - gross;
      var newRe = 0, newB = 0, reFee = 0, bCommit = BigInt(0);
      if (d < stopDay) {
        var candPend = pendN + grossN * dOmr;
        if (omrR.n > BigInt(0) && candPend >= unit) {
          var bBI = candPend / unit;
          if (lpN + bBI * stepLpN > maxLpN) {
            bBI = maxLpN > lpN ? (maxLpN - lpN) / stepLpN : BigInt(0);
            if (!cappedAtDay) cappedAtDay = d;
          }
          var bNum = Number(bBI);
          if (bBI > BigInt(0) && isFinite(bNum)) {
            pendN = candPend - bBI * unit;
            lpN = lpN + bBI * stepLpN;
            if (isMatch) cumLgnsBI = cumLgnsBI + bBI * BigInt(100);
            bCommit = bBI;
            newRe = bNum * 100;
            reFee = ratToNum(bBI * BigInt(100) * (omrR.d - omrR.n), omrR.n);
            newB = bNum;
            totalBatches += bNum;
          } else {
            pendN = candPend;
          }
        } else {
          pendN = candPend;
        }
      }
      cumPocketN = cumPocketN + grossN * dOmr - bCommit * unit;
      cumPocket = ratToNum(cumPocketN, pendDen);
      var netN = grossN * dOmr - bCommit * reFeeUnit;
      var net = gross - reFee;
      if (isFinite(cumRel + rel)) cumRel += rel;
      rows.push({
        day: d, release: rel, fee: fee, grossNet: gross, net: net,
        reinvestFee: reFee, newReinvest: newRe, newBatches: newB,
        pendingAfter: d < stopDay ? ratToNum(pendN, pendDen) : 0, cumulativeBatches: totalBatches,
        cumReinvestLgns: Number(cumLgnsBI), cumReinvestLgnsRat: { n: cumLgnsBI, d: BigInt(1) },
        balance: ratToNum(lpN, lpD), cumRelease: cumRel, cumPocketed: cumPocket,
        cumPocketRat: { n: cumPocketN, d: pendDen },
        balanceRat: { n: lpN, d: lpD },
        netRat: { n: netN, d: pendDen }
      });
    }
    return { rows: rows, totalBatches: totalBatches, cappedAtDay: cappedAtDay };
  }
  function simP2PureReinvest(initLp, p2, stopDay, days) {
    return simP2Exact(initLp, p2, stopDay, days, false);
  }

  // 双螺旋组合精确 BigInt 推演（isMatch=false 零追加每批+100 LP；isMatch=true 1:1 配对 LGNS 每批+200 LP；停投后 0-GCD 常数分母无损推进）
  function simCrossAExact(p1In, initLp, p2In, stopDay, days, isMatch) {
    if (!HAS_BI) return { rows: [], p2Batches: 0, cappedAtDay: null, unsupported: true };
    var p1 = sanitizeP1(p1In), p2 = sanitizeP2(p2In), n = days || DAYS;
    var rate = 1 / p1.period, reFeeRate = p2.reinvestFeeRate;
    var p2Batches = 0, cumRel = 0, cumPocket = 0, cappedAtDay = null, rows = [];
    var P = ratClamp(p1In && typeof p1In.period === "string" ? p1In.period : p1.period, 1, 36500, DEFAULTS.p1.period);
    var Q = P.n, Pm1 = P.n > P.d ? (P.n - P.d) : BigInt(0), C = P.d;
    var p1PrinR = ratClamp(p1In && (typeof p1In.principal === "string" || (p1In.principal && typeof p1In.principal === "object")) ? p1In.principal : p1.principal, 0, 1e9, DEFAULTS.p1.principal);
    var mulR = ratClamp(p1In && typeof p1In.multiplier === "string" ? p1In.multiplier : p1.multiplier, 0.1, 100, DEFAULTS.p1.multiplier);
    var b0N = p1PrinR.n * mulR.n, b0D = p1PrinR.d * mulR.d;
    var initLpR = ratClamp(initLp, 0, 1e9, 0);
    var lpStepBI = isMatch ? BigInt(200) : BigInt(100);
    var stepLpN = lpStepBI * initLpR.d;
    var maxLpN = MAX_LP_BI * initLpR.d;
    var rateR = ratClamp(p2In && typeof p2In.dailyRate === "string" ? p2In.dailyRate : p2.dailyRate, 0, 0.5, DEFAULTS.p2.dailyRate);
    var omf1R = ratOneMinus(ratClamp(p1In && typeof p1In.feeRate === "string" ? p1In.feeRate : p1.feeRate, 0, 0.9, DEFAULTS.p1.feeRate));
    var omf2R = ratOneMinus(ratClamp(p2In && typeof p2In.feeRate === "string" ? p2In.feeRate : p2.feeRate, 0, 0.9, DEFAULTS.p2.feeRate));
    var omrR = ratOneMinus(ratClamp(p2In && typeof p2In.reinvestFeeRate === "string" ? p2In.reinvestFeeRate : reFeeRate, 0, 0.9, DEFAULTS.p2.reinvestFeeRate));
    var d1 = b0D * omf1R.d;
    var d2 = initLpR.d * rateR.d * omf2R.d;
    var d3 = omrR.n > BigInt(0) ? omrR.n : BigInt(1);
    var baseDen = d1 * d2 * d3;
    var mul1 = d2 * d3, mul2 = d1 * d3;
    var unitCoeff = BigInt(100) * omrR.d * d1 * d2;
    var reFeeCoeff = BigInt(100) * (omrR.d - omrR.n) * d1 * d2;
    var qBits = Q.toString(2).length;

    var bN = b0N, denPow = BigInt(1), pendN = BigInt(0), cumPocketN = BigInt(0), lpN = initLpR.n, cumLgnsBI = BigInt(0);
    var exactBits = 0, postMode = false, p1BalF = 0, lpF = 0;
    var postDen = BigInt(1), postDenMicro = BigInt(1), postExactN = BigInt(0), postP2StepN = BigInt(0), postP2DailyN = BigInt(0);
    var MICRO = BigInt(1000000), d2Micro = d2 * MICRO;
    for (var d = 1; d <= n; d++) {
      var p1Rel, p1Fee, p1Gross, p2Out, p2Fee, p2Gross, p1Bal, lpNum;
      var newRe = 0, reFee = 0, newB = 0;
      var rowPocketRat, rowP1BalRat, rowP2BalRat, rowNetRat;
      if (d < stopDay || (!postMode && exactBits + qBits <= 8500)) {
        var nextDenPow = denPow * Q;
        exactBits += qBits;
        var relN = bN * C;
        var nextBN = bN * Pm1;
        var g1N = relN * omf1R.n;
        var p2OutN = d === 1 ? BigInt(0) : lpN * rateR.n;
        var g2N = p2OutN * omf2R.n;
        var dayGrossN = g1N * mul1 + g2N * mul2 * nextDenPow;
        var pktDen = baseDen * nextDenPow;
        var unit = unitCoeff * nextDenPow;
        var bCommit = BigInt(0);
        p1Rel = ratToNum(relN, b0D * nextDenPow);
        p1Gross = ratToNum(g1N, d1 * nextDenPow);
        p1Fee = p1Rel - p1Gross;
        p2Out = ratToNum(p2OutN, initLpR.d * rateR.d);
        p2Gross = ratToNum(g2N, d2);
        p2Fee = p2Out - p2Gross;
        if (d < stopDay) {
          var candPend = pendN * Q + dayGrossN;
          if (omrR.n > BigInt(0) && candPend >= unit) {
            var bBI = candPend / unit;
            if (lpN + bBI * stepLpN > maxLpN) {
              bBI = maxLpN > lpN ? (maxLpN - lpN) / stepLpN : BigInt(0);
              if (!cappedAtDay) cappedAtDay = d;
            }
            var bNum = Number(bBI);
            if (bBI > BigInt(0) && isFinite(bNum)) {
              pendN = candPend - bBI * unit;
              lpN = lpN + bBI * stepLpN;
              if (isMatch) cumLgnsBI = cumLgnsBI + bBI * BigInt(100);
              bCommit = bBI;
              newRe = bNum * 100;
              reFee = ratToNum(bBI * BigInt(100) * (omrR.d - omrR.n), omrR.n);
              newB = bNum;
              p2Batches += bNum;
            } else {
              pendN = candPend;
            }
          } else {
            pendN = candPend;
          }
        }
        cumPocketN = cumPocketN * Q + dayGrossN - bCommit * unit;
        cumPocket = ratToNum(cumPocketN, pktDen);
        rowPocketRat = { n: cumPocketN, d: pktDen };
        rowNetRat = { n: dayGrossN - bCommit * reFeeCoeff * nextDenPow, d: pktDen };
        bN = nextBN;
        denPow = nextDenPow;
        rowP1BalRat = { n: bN, d: b0D * denPow };
        rowP2BalRat = { n: lpN, d: initLpR.d };
        p1Bal = ratToNum(bN, b0D * denPow);
        lpNum = ratToNum(lpN, initLpR.d);
      } else {
        if (!postMode) {
          p1BalF = ratToNum(bN, b0D * denPow);
          lpF = ratToNum(lpN, initLpR.d);
          postDen = baseDen * denPow;
          postDenMicro = postDen * MICRO;
          postExactN = cumPocketN * MICRO;
          postP2DailyN = lpN * rateR.n * omf2R.n;
          postP2StepN = postP2DailyN * (d1 * d3 * denPow) * MICRO;
          postMode = true;
        }
        p1Rel = p1BalF * rate;
        p1BalF = Math.max(0, p1BalF - p1Rel);
        p1Fee = p1Rel * p1.feeRate;
        p1Gross = p1Rel - p1Fee;
        var p2OutPostN = d === 1 ? BigInt(0) : lpN * rateR.n;
        p2Out = ratToNum(p2OutPostN, initLpR.d * rateR.d);
        var p2GrossPostN = d === 1 ? BigInt(0) : postP2DailyN;
        p2Gross = ratToNum(p2GrossPostN, d2);
        p2Fee = p2Out - p2Gross;
        p1Bal = p1BalF;
        lpNum = lpF;
        var p1Micro = BigInt(Math.round(p1Gross * 1000000));
        postExactN = postExactN + (d === 1 ? BigInt(0) : postP2StepN) + p1Micro * postDen;
        rowPocketRat = { n: postExactN, d: postDenMicro };
        rowP1BalRat = { n: BigInt(Math.round(p1BalF * 1000000)), d: MICRO };
        rowP2BalRat = { n: lpN, d: initLpR.d };
        rowNetRat = { n: p2GrossPostN * MICRO + p1Micro * d2, d: d2Micro };
        cumPocket = ratToNum(postExactN, postDenMicro);
      }
      var gross = p1Gross + p2Gross, net = gross - reFee;
      if (isFinite(cumRel + p1Rel + p2Out)) cumRel += p1Rel + p2Out;
      rows.push({
        day: d, release: p1Rel + p2Out, fee: p1Fee + p2Fee, reinvestFee: reFee,
        grossNet: gross, net: net, newReinvest: newRe, newBatches: newB,
        p1Balance: p1Bal, p2LpBalance: lpNum, balance: p1Bal + lpNum,
        cumReinvestLgns: Number(cumLgnsBI), cumReinvestLgnsRat: { n: cumLgnsBI, d: BigInt(1) },
        cumRelease: cumRel, cumPocketed: cumPocket,
        cumPocketRat: rowPocketRat, p1BalRat: rowP1BalRat, p2LpBalRat: rowP2BalRat, netRat: rowNetRat
      });
    }
    return { rows: rows, p2Batches: p2Batches, cappedAtDay: cappedAtDay };
  }
  function simCrossAPure(p1In, initLp, p2In, stopDay, days) {
    return simCrossAExact(p1In, initLp, p2In, stopDay, days, false);
  }

  function simCross(mode, p1In, p2In, stopDay, days) {
    var p1 = sanitizeP1(p1In), p2 = sanitizeP2(p2In), n = days || DAYS;
    var rate = 1 / p1.period, thresh = 100 / (1 - p1.reinvestFeeRate), feePer = thresh - 100;
    var batches = p1.principal > 0 ? [p1.principal * p1.multiplier] : [];
    var initAil = p2.principalAilgns, addedAil = 0;
    var pend1 = 0, pend2 = 0, p1Batches = 0, p2Batches = 0;
    var cumTurbo = 0, cumReFee = 0, cumRel = 0, cumPocket = 0, rows = [];
    for (var d = 1; d <= n; d++) {
      var p1Rel = 0, nextB = [];
      for (var i = 0; i < batches.length; i++) {
        var b = batches[i], r = b * rate;
        p1Rel += r;
        var rem = b - r;
        if (rem > 1e-9) nextB.push(rem);
      }
      batches = nextB;
      var p1Fee = p1Rel * p1.feeRate, p1Gross = p1Rel - p1Fee;
      var totalAil = initAil + addedAil;
      var p2Out = d === 1 ? 0 : totalAil * 2 * p2.dailyRate;
      var p2LpBal = totalAil * 2, p2InitBal = initAil * 2, p2ReLgns = addedAil;
      var p2Fee = p2Out * p2.feeRate, p2Gross = p2Out - p2Fee;

      var p1ReOut = 0, p2ReOut = 0, p1ReIn = 0, p2ReIn = 0;
      var p1ReFee = 0, p2ReFee = 0, p1NewB = 0, p2NewB = 0, guard = 0;
      pend1 += p1Gross;
      pend2 += p2Gross;

      if (d < stopDay && thresh > 0) {
        if (mode === "A") {
          while (pend1 >= thresh && guard < MAX_BATCH_DAY) {
            pend1 -= thresh; addedAil += 100; p2Batches += 1;
            p1ReOut += 100; p2ReIn += 100; p1ReFee += feePer; p2NewB += 1; guard += 1;
          }
          while (pend2 >= thresh && guard < MAX_BATCH_DAY) {
            pend2 -= thresh; addedAil += 100; p2Batches += 1;
            p2ReOut += 100; p2ReIn += 100; p2ReFee += feePer; p2NewB += 1; guard += 1;
          }
        } else {
          while (pend2 >= thresh && guard < MAX_BATCH_DAY) {
            pend2 -= thresh; batches.push(100 * p1.multiplier); p1Batches += 1;
            p2ReOut += 100; p1ReIn += 100; p2ReFee += feePer; p1NewB += 1; guard += 1;
          }
          while (pend1 >= thresh && guard < MAX_BATCH_DAY) {
            pend1 -= thresh; batches.push(100 * p1.multiplier); p1Batches += 1;
            p1ReOut += 100; p1ReIn += 100; p1ReFee += feePer; p1NewB += 1; guard += 1;
          }
        }
      }
      var p1Net = p1Gross - p1ReFee, p2Net = p2Gross - p2ReFee;
      var p1Bal = 0;
      for (var j = 0; j < batches.length; j++) p1Bal += batches[j];
      cumTurbo += p1Fee + p2Fee;
      cumReFee += p1ReFee + p2ReFee;
      cumRel += p1Rel + p2Out;
      cumPocket += (p1Net - p1ReOut) + (p2Net - p2ReOut);

      rows.push({
        day: d,
        p1Release: p1Rel, p1Fee: p1Fee, p1Net: p1Net,
        p1ReinvestOut: p1ReOut, p1ReinvestIn: p1ReIn, p1ReinvestFee: p1ReFee, p1NewBatches: p1NewB, p1Balance: p1Bal,
        p2Output: p2Out, p2Fee: p2Fee, p2Net: p2Net,
        p2ReinvestOut: p2ReOut, p2ReinvestIn: p2ReIn, p2ReinvestFee: p2ReFee, p2NewBatches: p2NewB,
        p2LpBalance: p2LpBal, p2InitialLpBalance: p2InitBal, p2ReinvestLgnsBalance: p2ReLgns,
        cumReinvestLgns: addedAil,
        cumTurboFee: cumTurbo, cumReinvestFee: cumReFee, totalRemaining: p1Bal + p2LpBal,
        release: p1Rel + p2Out, fee: p1Fee + p2Fee, reinvestFee: p1ReFee + p2ReFee,
        grossNet: p1Gross + p2Gross, net: p1Net + p2Net, newReinvest: p1ReOut + p2ReOut,
        newBatches: p1NewB + p2NewB, balance: p1Bal + p2LpBal,
        cumRelease: cumRel, cumPocketed: cumPocket
      });
    }
    return { rows: rows, p1Batches: p1Batches, p2Batches: p2Batches };
  }

  function sumRange(rows, startDay, endDay) {
    var rel = 0, fee = 0, net = 0, reFee = 0, rePrin = 0, gross = 0, endBal = 0, endRow = null;
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (r.day >= startDay && r.day <= endDay) {
        rel += r.release; fee += r.fee; net += r.net;
        reFee += r.reinvestFee; rePrin += r.newReinvest; gross += r.grossNet;
      }
      if (r.day === endDay) { endBal = r.balance; endRow = r; }
    }
    return {
      totalRelease: rel, totalFee: fee, totalNet: net, totalReinvestFee: reFee,
      totalReinvestPrincipal: rePrin, totalNetAfterReinvest: net - rePrin,
      rangeGrossNet: gross, endBalance: endBal, endRow: endRow
    };
  }

  function findPaybackDay(rows, principal, maxDay, includeExtraLgns) {
    var pRat = HAS_BI ? toRat(principal) : null;
    var pNum = pRat ? ratToNum(pRat.n, pRat.d) : Number(principal);
    if (pRat ? pRat.n <= BigInt(0) : !(pNum > 0)) return 0;
    for (var i = 0; i < rows.length; i++) {
      if (maxDay && rows[i].day > maxDay) break;
      var extra = includeExtraLgns ? (rows[i].cumReinvestLgns || 0) : 0;
      if (HAS_BI && rows[i].cumPocketRat) {
        var extraR = includeExtraLgns ? rows[i].cumReinvestLgnsRat : null;
        if (extraR && extraR.n > BigInt(0)) {
          var costN = pRat.n * extraR.d + extraR.n * pRat.d;
          var costD = pRat.d * extraR.d;
          if (rows[i].cumPocketRat.n * costD >= costN * rows[i].cumPocketRat.d) return rows[i].day;
          continue;
        }
        if (extra === 0) {
          if (rows[i].cumPocketRat.n * pRat.d >= pRat.n * rows[i].cumPocketRat.d) return rows[i].day;
          continue;
        }
      }
      var cost = pNum + extra;
      if (rows[i].cumPocketed >= cost) return rows[i].day;
    }
    return null;
  }

  // 极简模式统一测算（全部左/右/双螺旋 × 纯自复投/1:1配对/不复投统一走精确 BigInt 引擎；无 BigInt 环境统一禁用并向上透传）
  function runSimpleBranch(budgetRaw, mode, lpMatch, stopDay, p1Base, p2Base, totalDays) {
    if (!HAS_BI) return { rows: [], cappedAtDay: null, unsupported: true };
    var budgetRat = ratClamp(budgetRaw, 0, 1e9, DEFAULTS.budget);
    var halfRat = ratHalf(budgetRat);
    var p1 = sanitizeP1(p1Base), p2 = sanitizeP2(p2Base);
    var sd = stopDay <= 0 ? 0 : stopDay;
    var isMatch = lpMatch === "match";
    var res;
    if (mode === "left") {
      res = simP1Exact(Object.assign({}, p1Base || p1, { principal: budgetRat }), sd, totalDays);
    } else if (mode === "right") {
      if (sd <= 0) {
        return { rows: simP2NoReinvest(Object.assign({}, p2Base || p2, { principalAilgns: halfRat }), totalDays), cappedAtDay: null, unsupported: false };
      }
      res = simP2Exact(budgetRat, p2Base || p2, sd, totalDays, isMatch);
    } else {
      res = simCrossAExact(Object.assign({}, p1Base || p1, { principal: halfRat }), halfRat, p2Base || p2, sd, totalDays, sd > 0 && isMatch);
    }
    return { rows: res.rows || [], cappedAtDay: res.cappedAtDay || null, unsupported: !!res.unsupported };
  }

  function simSimple(st) {
    var budgetRaw = st.budgetRaw != null ? st.budgetRaw : st.budget;
    var mode = st.mode || "right";
    var lpMatch = mode === "left" ? "pure" : (st.lpMatch || "pure");
    var stopDay = Math.round(clamp(st.simpleStop, 0, MAX_DAYS, DEFAULTS.simpleStop));
    var obsDay = Math.round(clamp(st.obsDay, 30, MAX_DAYS, DEFAULTS.obsDay));
    var totalDays = Math.max(DAYS, obsDay, stopDay + 30);
    if (!HAS_BI) {
      return { unsupported: true, budget: clamp(budgetRaw, 0, 1e9, DEFAULTS.budget), mode: mode, lpMatch: lpMatch, stopDay: stopDay, obsDay: obsDay };
    }
    var budgetRat = ratClamp(budgetRaw, 0, 1e9, DEFAULTS.budget);
    var budget = ratToNum(budgetRat.n, budgetRat.d);

    function pack(sd) {
      var br = runSimpleBranch(budgetRaw, mode, lpMatch, sd, st.p1, st.p2, totalDays);
      if (br.unsupported || !br.rows || !br.rows.length) return { unsupported: true };
      var rows = br.rows;
      var endR = rows[obsDay - 1] || rows[rows.length - 1];
      var extraLgns = endR ? (endR.cumReinvestLgns || 0) : 0;
      var realCost = budget + extraLgns;
      var pocketed = endR ? endR.cumPocketed : 0;
      var endBal = endR ? endR.balance : 0;
      var totalVal = pocketed + endBal;
      var netProfit = totalVal - realCost;
      var dailyIdx = sd > 0 ? Math.min(rows.length - 1, Math.max(mode === "left" ? 0 : 1, sd - 1)) : (mode === "left" ? 0 : 1);
      var dayR = rows[dailyIdx] || null;
      var dailyNet = dayR ? dayR.net : 0;
      var payback = findPaybackDay(rows, budgetRat, totalDays, true);

      // 精确 BigInt 有理数汇总（全部玩法在 > 2^53 时均 0 损失精确到分位）
      var pocketedRat = endR.cumPocketRat || null;
      var endBalanceRat = endR.balanceRat || ((endR.p1BalRat && endR.p2LpBalRat) ? ratAdd(endR.p1BalRat, endR.p2LpBalRat) : null);
      var dailyNetRat = (dayR && dayR.netRat) ? dayR.netRat : null;
      var extraLgnsRat = endR.cumReinvestLgnsRat || { n: BigInt(0), d: BigInt(1) };
      var realCostRat = extraLgnsRat.n > BigInt(0) ? ratAdd(budgetRat, extraLgnsRat) : budgetRat;
      var totalValueRat = (pocketedRat && endBalanceRat) ? ratAdd(pocketedRat, endBalanceRat) : null;
      var netProfitRat = (totalValueRat && realCostRat) ? ratSub(totalValueRat, realCostRat) : null;

      return {
        stopDay: sd,
        budget: budget,
        extraLgns: extraLgns,
        extraLgnsRat: extraLgnsRat,
        extraLgnsStr: fmtR0(extraLgnsRat, extraLgns),
        realCost: realCost,
        realCostRat: realCostRat,
        realCostStr: fmtR0(realCostRat, realCost),
        pocketed: pocketed,
        endBalance: endBal,
        totalValue: totalVal,
        netProfit: netProfit,
        dailyNet: dailyNet,
        pocketedRat: pocketedRat,
        endBalanceRat: endBalanceRat,
        totalValueRat: totalValueRat,
        netProfitRat: netProfitRat,
        dailyNetRat: dailyNetRat,
        pocketedStr: fmtR0(pocketedRat, pocketed),
        pocketedStr2: fmtR2(pocketedRat, pocketed),
        endBalanceStr: fmtR0(endBalanceRat, endBal),
        totalValueStr: fmtR0(totalValueRat, totalVal),
        totalValueStr2: fmtR2(totalValueRat, totalVal),
        netProfitStr: fmtR0(netProfitRat, netProfit),
        netProfitStr2: fmtR2(netProfitRat, netProfit),
        dailyNetStr2: fmtR2(dailyNetRat, dailyNet),
        paybackDay: payback,
        cappedAtDay: br.cappedAtDay,
        rows: rows
      };
    }

    var cur = pack(stopDay);
    var base = stopDay === 0 ? cur : pack(0);
    var ref100 = stopDay === 100 ? cur : pack(100);
    if (cur.unsupported || base.unsupported || ref100.unsupported) {
      return { unsupported: true, budget: budget, mode: mode, lpMatch: lpMatch, stopDay: stopDay, obsDay: obsDay };
    }
    return { budget: budget, budgetStr: fmtR0(budgetRat, budget), mode: mode, lpMatch: lpMatch, stopDay: stopDay, obsDay: obsDay, cur: cur, base: base, ref100: ref100 };
  }

  function compareAll(p1In, p2In, stopDay, queryDay) {
    var p1 = sanitizeP1(p1In), p2 = sanitizeP2(p2In);
    var totalDays = Math.max(queryDay, DAYS);
    var sP1 = simP1Reinvest(p1, stopDay, totalDays);
    var sP2 = simP2Reinvest(p2, stopDay, totalDays);
    var sCA = simCross("A", p1, p2, stopDay, totalDays);
    var sCB = simCross("B", p1, p2, stopDay, totalDays);
    var sP1No = simP1NoReinvest(p1, totalDays);
    var sP2No = simP2NoReinvest(p2, totalDays);

    function packSingle(rows, initPrin, isP2, hasReinvest) {
      var full = sumRange(rows, 1, queryDay);
      var after = sumRange(rows, stopDay, queryDay);
      var reToStop = hasReinvest ? sumRange(rows, 1, stopDay).totalReinvestPrincipal : 0;
      var endR = full.endRow;
      var endBal = endR ? endR.balance : 0;
      return {
        rows: rows,
        initPrincipal: initPrin,
        totalRelease: full.totalRelease,
        totalFee: full.totalFee,
        totalReinvestFee: full.totalReinvestFee,
        totalReinvestPrincipal: reToStop,
        totalNetAfterReinvest: after.rangeGrossNet,
        pocketedTotal: full.totalNetAfterReinvest,
        endBalance: endBal,
        p1EndBalance: isP2 ? 0 : endBal,
        p2EndBalance: isP2 ? endBal : 0,
        p2ReinvestLgnsTotal: isP2 && hasReinvest && endR ? endR.cumReinvestLgns : 0,
        paybackDay: findPaybackDay(rows, initPrin, queryDay, false),
        totalValue: full.totalNetAfterReinvest + endBal
      };
    }

    function packCross(rows) {
      var initPrin = p1.principal + p2.principalAilgns * 2;
      var full = sumRange(rows, 1, queryDay);
      var after = sumRange(rows, stopDay, queryDay);
      var reToStop = sumRange(rows, 1, stopDay).totalReinvestPrincipal;
      var endR = full.endRow;
      var p1End = endR ? endR.p1Balance : 0;
      var p2End = endR ? endR.p2LpBalance : 0;
      var p2Lgns = endR ? endR.p2ReinvestLgnsBalance : 0;
      return {
        rows: rows,
        initPrincipal: initPrin,
        totalRelease: full.totalRelease,
        totalFee: full.totalFee,
        totalReinvestFee: full.totalReinvestFee,
        totalReinvestPrincipal: reToStop,
        totalNetAfterReinvest: after.rangeGrossNet,
        pocketedTotal: full.totalNetAfterReinvest,
        endBalance: p1End + p2End,
        p1EndBalance: p1End,
        p2EndBalance: p2End,
        p2ReinvestLgnsTotal: p2Lgns,
        paybackDay: findPaybackDay(rows, initPrin, queryDay, false),
        totalValue: full.totalNetAfterReinvest + p1End + p2End
      };
    }

    return {
      p1Only: packSingle(sP1.rows, p1.principal, false, true),
      p1NoReinvest: packSingle(sP1No, p1.principal, false, false),
      p2Only: packSingle(sP2.rows, p2.principalAilgns * 2, true, true),
      p2NoReinvest: packSingle(sP2No, p2.principalAilgns * 2, true, false),
      crossA: packCross(sCA.rows),
      crossB: packCross(sCB.rows),
      batches: {
        p1: sP1.totalBatches,
        p2: sP2.totalBatches,
        crossA: sCA.p1Batches + sCA.p2Batches,
        crossB: sCB.p1Batches + sCB.p2Batches
      }
    };
  }

  // 导出引擎给测试脚本验证 100% 数值一致
  A.calcEngine = {
    simP1NoReinvest: simP1NoReinvest,
    simP2NoReinvest: simP2NoReinvest,
    simP1Reinvest: simP1Reinvest,
    simP2Reinvest: simP2Reinvest,
    simP1Exact: simP1Exact,
    simP2Exact: simP2Exact,
    simP2PureReinvest: simP2PureReinvest,
    simCrossAExact: simCrossAExact,
    simCrossAPure: simCrossAPure,
    simCross: simCross,
    simSimple: simSimple,
    sumRange: sumRange,
    compareAll: compareAll
  };

  // ---------- 纯 SVG 曲线图（无外部依赖，100% 过 CSP） ----------
  function sampleIndices(maxDay, maxPts) {
    var out = [], step = Math.max(1, Math.floor(maxDay / maxPts));
    for (var d = 1; d <= maxDay; d += step) out.push(d);
    if (out[out.length - 1] !== maxDay) out.push(maxDay);
    return out;
  }

  function renderCompareChart(cmp, stopDay, queryDay, metric, hiddenKeys) {
    var W = 680, H = 240, PL = 56, PR = 16, PT = 18, PB = 30;
    var cw = W - PL - PR, ch = H - PT - PB;
    var days = sampleIndices(queryDay, 90);
    var maxY = 1;

    function valOf(row) {
      if (!row) return 0;
      if (metric === "release") return row.cumRelease;
      if (metric === "balance") return row.balance;
      return row.cumPocketed;
    }

    var series = SCHEMES.map(function (sc) {
      var rows = cmp[sc.key].rows;
      var pts = [];
      for (var i = 0; i < days.length; i++) {
        var d = days[i], r = rows[d - 1];
        var v = valOf(r);
        if (!hiddenKeys[sc.key] && v > maxY) maxY = v;
        pts.push([d, v]);
      }
      return { sc: sc, pts: pts, last: pts.length ? pts[pts.length - 1][1] : 0 };
    });
    maxY = maxY * 1.08;

    function sx(d) { return PL + (queryDay > 1 ? (d - 1) / (queryDay - 1) : 0) * cw; }
    function sy(v) { return PT + ch - Math.max(0, Math.min(1, v / maxY)) * ch; }

    var grid = "";
    for (var g = 0; g <= 4; g++) {
      var gv = maxY * g / 4, gy = sy(gv);
      grid += '<line x1="' + PL + '" y1="' + gy.toFixed(1) + '" x2="' + (W - PR) + '" y2="' + gy.toFixed(1) + '" stroke="var(--line)" stroke-dasharray="' + (g ? "3,3" : "") + '"/>';
      grid += '<text x="' + (PL - 8) + '" y="' + (gy + 4).toFixed(1) + '" text-anchor="end" fill="var(--muted)" font-size="11">' + fmtCompact(gv) + "</text>";
    }

    var xTicks = [1, Math.round(queryDay * 0.25), Math.round(queryDay * 0.5), Math.round(queryDay * 0.75), queryDay];
    var xHtml = "";
    xTicks.forEach(function (d) {
      var x = sx(d);
      xHtml += '<text x="' + x.toFixed(1) + '" y="' + (H - 8) + '" text-anchor="middle" fill="var(--muted)" font-size="11">D' + d + "</text>";
    });

    var stopLine = "";
    if (stopDay >= 1 && stopDay <= queryDay) {
      var stx = sx(stopDay);
      stopLine = '<line x1="' + stx.toFixed(1) + '" y1="' + PT + '" x2="' + stx.toFixed(1) + '" y2="' + (PT + ch) + '" stroke="#7027d9" stroke-opacity=".55" stroke-dasharray="4,3" stroke-width="1.4"/>' +
        '<text x="' + Math.min(W - PR - 2, Math.max(PL + 4, stx + 4)).toFixed(1) + '" y="' + (PT + 11) + '" fill="#7027d9" font-size="10.5" font-weight="700">停投 D' + stopDay + "</text>";
    }

    var lines = "";
    series.forEach(function (s) {
      if (hiddenKeys[s.sc.key]) return;
      var dAttr = s.pts.map(function (pt, idx) {
        return (idx === 0 ? "M" : "L") + sx(pt[0]).toFixed(1) + "," + sy(pt[1]).toFixed(1);
      }).join(" ");
      var lastPt = s.pts[s.pts.length - 1];
      lines += '<path d="' + dAttr + '" fill="none" stroke="' + s.sc.color + '" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"' + (s.sc.dash ? ' stroke-dasharray="' + s.sc.dash + '"' : "") + "/>";
      if (lastPt) lines += '<circle cx="' + sx(lastPt[0]).toFixed(1) + '" cy="' + sy(lastPt[1]).toFixed(1) + '" r="3.4" fill="' + s.sc.color + '" stroke="#fff" stroke-width="1.3"/>';
    });

    var legend = series.map(function (s) {
      var off = !!hiddenKeys[s.sc.key];
      return '<button type="button" class="ca-leg' + (off ? " off" : "") + '" data-leg="' + s.sc.key + '">' +
        '<i style="background:' + s.sc.color + '"></i><span>' + s.sc.name + '</span><b class="num">' + fmtCompact(s.last) + "</b></button>";
    }).join("");

    return '<div class="ca-chart-box">' +
      '<div class="ca-chart-top"><b>📈 六方案收益走势对比（D1 – D' + queryDay + '）</b>' +
      '<div class="ca-m-sw">' +
      '<button type="button" class="ca-ms' + (metric === "pocketed" ? " on" : "") + '" data-cm="pocketed">累计实际落袋</button>' +
      '<button type="button" class="ca-ms' + (metric === "balance" ? " on" : "") + '" data-cm="balance">剩余算力/LP价值</button>' +
      '<button type="button" class="ca-ms' + (metric === "release" ? " on" : "") + '" data-cm="release">累计总释放</button>' +
      "</div></div>" +
      '<svg class="ca-svg" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="六方案收益对比曲线">' +
      grid + xHtml + stopLine + lines + "</svg>" +
      '<div class="ca-legs">' + legend + "</div>" +
      '<div class="ca-chart-tip muted">点击下方方案标签可单独隐藏 / 显示对应曲线</div></div>';
  }

  function renderSingleChart(rows, stopDay, endDay, paybackDay, hasReinvest, balanceLabel) {
    var W = 680, H = 210, PL = 56, PR = 16, PT = 18, PB = 28;
    var cw = W - PL - PR, ch = H - PT - PB;
    var maxDay = Math.min(endDay, rows.length);
    var days = sampleIndices(maxDay, 90);
    var maxY = 1, pPts = [], bPts = [];
    for (var i = 0; i < days.length; i++) {
      var d = days[i], r = rows[d - 1];
      var pv = Math.max(0, r ? r.cumPocketed : 0);
      var bv = Math.max(0, r ? r.balance : 0);
      if (pv > maxY) maxY = pv;
      if (bv > maxY) maxY = bv;
      pPts.push([d, pv]); bPts.push([d, bv]);
    }
    maxY = maxY * 1.1;
    function sx(d) { return PL + (maxDay > 1 ? (d - 1) / (maxDay - 1) : 0) * cw; }
    function sy(v) { return PT + ch - Math.max(0, Math.min(1, v / maxY)) * ch; }

    var grid = "";
    for (var g = 0; g <= 4; g++) {
      var gv = maxY * g / 4, gy = sy(gv);
      grid += '<line x1="' + PL + '" y1="' + gy.toFixed(1) + '" x2="' + (W - PR) + '" y2="' + gy.toFixed(1) + '" stroke="var(--line)" stroke-dasharray="' + (g ? "3,3" : "") + '"/>';
      grid += '<text x="' + (PL - 8) + '" y="' + (gy + 4).toFixed(1) + '" text-anchor="end" fill="var(--muted)" font-size="11">' + fmtCompact(gv) + "</text>";
    }
    var xHtml = "";
    [1, Math.round(maxDay * 0.25), Math.round(maxDay * 0.5), Math.round(maxDay * 0.75), maxDay].forEach(function (d) {
      xHtml += '<text x="' + sx(d).toFixed(1) + '" y="' + (H - 8) + '" text-anchor="middle" fill="var(--muted)" font-size="11">D' + d + "</text>";
    });

    var pPath = pPts.map(function (pt, idx) { return (idx === 0 ? "M" : "L") + sx(pt[0]).toFixed(1) + "," + sy(pt[1]).toFixed(1); }).join(" ");
    var pArea = pPath + " L" + sx(maxDay).toFixed(1) + "," + (PT + ch) + " L" + PL + "," + (PT + ch) + " Z";
    var bPath = bPts.map(function (pt, idx) { return (idx === 0 ? "M" : "L") + sx(pt[0]).toFixed(1) + "," + sy(pt[1]).toFixed(1); }).join(" ");

    var marks = "";
    if (hasReinvest && stopDay >= 1 && stopDay <= maxDay) {
      var stx = sx(stopDay);
      marks += '<line x1="' + stx.toFixed(1) + '" y1="' + PT + '" x2="' + stx.toFixed(1) + '" y2="' + (PT + ch) + '" stroke="#7027d9" stroke-opacity=".5" stroke-dasharray="4,3" stroke-width="1.3"/>' +
        '<text x="' + Math.min(W - PR - 36, Math.max(PL + 4, stx + 4)).toFixed(1) + '" y="' + (PT + 11) + '" fill="#7027d9" font-size="10.5" font-weight="700">停投 D' + stopDay + "</text>";
    }
    if (paybackDay && paybackDay >= 1 && paybackDay <= maxDay) {
      var pr = rows[paybackDay - 1], px = sx(paybackDay), py = sy(pr ? pr.cumPocketed : 0);
      marks += '<circle cx="' + px.toFixed(1) + '" cy="' + py.toFixed(1) + '" r="4.5" fill="#16a34a" stroke="#fff" stroke-width="1.6"/>' +
        '<text x="' + Math.min(W - PR - 60, Math.max(PL + 4, px + 6)).toFixed(1) + '" y="' + Math.max(PT + 24, py - 6).toFixed(1) + '" fill="#15803d" font-size="10.5" font-weight="700">回本 D' + paybackDay + "</text>";
    }

    return '<div class="ca-chart-box">' +
      '<div class="ca-chart-top"><b>📈 资金落袋与剩余资产曲线（D1 – D' + maxDay + '）</b>' +
      '<div class="ca-sleg"><span><i style="background:#7027d9"></i>累计实际落袋</span><span><i style="background:#059669"></i>' + balanceLabel + "</span></div></div>" +
      '<svg class="ca-svg" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="收益与资产走势图">' +
      '<defs><linearGradient id="caArea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7027d9" stop-opacity=".22"/><stop offset="1" stop-color="#7027d9" stop-opacity=".01"/></linearGradient></defs>' +
      grid + xHtml +
      '<path d="' + pArea + '" fill="url(#caArea)"/>' +
      '<path d="' + bPath + '" fill="none" stroke="#059669" stroke-width="2" stroke-dasharray="5,3"/>' +
      '<path d="' + pPath + '" fill="none" stroke="#7027d9" stroke-width="2.4" stroke-linecap="round"/>' +
      marks + "</svg></div>";
  }

  // ---------- 工具：复制文本 & VIP 导出 CSV ----------
  function copyStr(txt, btn) {
    function ok() {
      if (!btn) return;
      var old = btn.textContent;
      btn.textContent = T("已复制 ✓");
      setTimeout(function () { btn.textContent = old; }, 1600);
    }
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(txt).then(ok, fallback);
    } else fallback();
    function fallback() {
      var ta = document.createElement("textarea");
      ta.value = txt; ta.style.cssText = "position:fixed;top:-1000px;opacity:0";
      document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); ok(); } catch (e) {}
      ta.remove();
    }
  }

  function downloadCsv(filename, headers, rows) {
    var lines = [headers.join(",")];
    for (var i = 0; i < rows.length; i++) {
      lines.push(rows[i].map(function (c) {
        var s = String(c == null ? "" : c);
        return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      }).join(","));
    }
    var blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function showVipModal() {
    var box = document.createElement("div");
    box.className = "modal";
    box.innerHTML = '<div class="modal-box"><div class="card-head"><h2>👑 VIP 会员专属功能</h2><button type="button" class="ghost" data-close style="padding:4px 12px">关闭</button></div>' +
      '<p class="muted" style="margin:6px 0 14px;line-height:1.65">导出 1,825 天完整逐日 CSV 报表与六方案对比表为 <b>VIP 会员权益</b>。<br>在本站 OTC <b>单笔成交满 50 DAI 即免费赠送初级 VIP</b>，也可 20 美元永久开通，同步解锁团队业绩、涡轮明细与结构图。</p>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap"><a class="btn" href="#/member" data-close>前往会员中心开通 / 查询 →</a><a class="ghost" href="#/otc" data-close style="padding:10px 16px">去 OTC 交易领会员</a></div></div>';
    box.addEventListener("click", function (e) {
      if (e.target === box || (e.target.closest && e.target.closest("[data-close]"))) box.remove();
    });
    document.body.appendChild(box);
  }

  function loadState() {
    var st = {
      budget: DEFAULTS.budget,
      budgetRaw: DEFAULTS.budgetRaw,
      mode: DEFAULTS.mode,
      lpMatch: DEFAULTS.lpMatch,
      simpleStop: DEFAULTS.simpleStop,
      obsDay: DEFAULTS.obsDay,
      p1: Object.assign({}, DEFAULTS.p1),
      p2: Object.assign({}, DEFAULTS.p2),
      stopDay: DEFAULTS.stopDay,
      queryDay: DEFAULTS.queryDay,
      rangeStart: DEFAULTS.rangeStart,
      rangeEnd: DEFAULTS.rangeEnd,
      tab: DEFAULTS.tab,
      chartMetric: DEFAULTS.chartMetric,
      page: 0,
      proOpen: false,
      advOpen: false,
      hiddenLegs: {}
    };
    try {
      var raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      if (!raw) {
        var old = JSON.parse(localStorage.getItem(LEGACY_STORAGE_KEY) || "null");
        if (old && typeof old === "object") {
          if (old.p1) st.p1 = sanitizeP1(old.p1);
          if (old.p2) st.p2 = sanitizeP2(old.p2);
          if (old.stopDay) st.stopDay = Math.round(clamp(old.stopDay, 1, MAX_DAYS, DEFAULTS.stopDay));
          if (old.queryDay) st.queryDay = Math.round(clamp(old.queryDay, 1, MAX_DAYS, DEFAULTS.queryDay));
          if (old.tab && TABS.some(function (x) { return x.id === old.tab; })) st.tab = old.tab;
          if (old.p2 && old.p2.principalAilgns > 0) st.budget = clamp(old.p2.principalAilgns * 2, 0, 1e9, DEFAULTS.budget);
          else if (old.p1 && old.p1.principal > 0) st.budget = clamp(old.p1.principal, 0, 1e9, DEFAULTS.budget);
          st.budgetRaw = String(st.budget);
        }
      } else if (typeof raw === "object") {
        if (raw.budgetRaw != null) {
          st.budgetRaw = normBudgetRaw(raw.budgetRaw, DEFAULTS.budget);
          st.budget = clamp(st.budgetRaw, 0, 1e9, DEFAULTS.budget);
        } else if (raw.budget != null) {
          st.budget = clamp(raw.budget, 0, 1e9, DEFAULTS.budget);
          st.budgetRaw = String(st.budget);
        }
        if (raw.mode === "right" || raw.mode === "left" || raw.mode === "dual") st.mode = raw.mode;
        if (raw.lpMatch === "pure" || raw.lpMatch === "match") st.lpMatch = raw.lpMatch;
        if (raw.simpleStop != null) st.simpleStop = Math.round(clamp(raw.simpleStop, 0, MAX_DAYS, DEFAULTS.simpleStop));
        if (raw.obsDay != null) st.obsDay = Math.round(clamp(raw.obsDay, 30, MAX_DAYS, DEFAULTS.obsDay));
        if (raw.p1) st.p1 = sanitizeP1(raw.p1);
        if (raw.p2) st.p2 = sanitizeP2(raw.p2);
        if (raw.stopDay) st.stopDay = Math.round(clamp(raw.stopDay, 1, MAX_DAYS, DEFAULTS.stopDay));
        if (raw.queryDay) st.queryDay = Math.round(clamp(raw.queryDay, 1, MAX_DAYS, DEFAULTS.queryDay));
        if (raw.tab && TABS.some(function (x) { return x.id === raw.tab; })) st.tab = raw.tab;
      }
      // 统一左右费率口径，确保界面单组费率与三套玩法完全一致
      st.p1.feeRate = st.p2.feeRate;
      st.p1.reinvestFeeRate = st.p2.reinvestFeeRate;
    } catch (e) {}
    return st;
  }

  function saveState(st) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        budget: st.budget, budgetRaw: st.budgetRaw != null ? st.budgetRaw : String(st.budget),
        mode: st.mode, lpMatch: st.lpMatch,
        simpleStop: st.simpleStop, obsDay: st.obsDay,
        p1: st.p1, p2: st.p2, stopDay: st.stopDay, queryDay: st.queryDay, tab: st.tab
      }));
    } catch (e) {}
  }

  // ---------- 页面主渲染 ----------
  function renderCalc(id) {
    var app = A.app;
    var st = loadState();
    var isVip = !!(A.isMember && A.isMember());

    app.innerHTML =
      '<div class="ca-wrap">' +
        // 顶部超紧凑标题栏（44px，集成手机端会员菜单展开、内联问客服与恢复默认）
        '<header class="ca-topbar">' +
          '<div class="ca-topbar-l">' +
            '<h1>收益计算器</h1>' +
            '<span class="ca-pill-sub">3秒算清复投差</span>' +
          '</div>' +
          '<div class="ca-topbar-r">' +
            '<button type="button" class="ca-tbtn ca-mnav-btn" id="ca-mnav-toggle" aria-expanded="false">会员工具 ▼</button>' +
            '<button type="button" class="ca-tbtn ca-cs-btn" id="ca-cs-btn">💬 客服</button>' +
            '<button type="button" class="ca-tbtn ca-reset" id="ca-reset">↺ 重置</button>' +
          '</div>' +
        '</header>' +

        // 主体双栏区：桌面左输入右结论一屏全显，手机极简垂直流
        '<div class="ca-main">' +
          // 左栏：3 步极简输入卡
          '<section class="card ca-panel ca-in-panel">' +
            // ① 投入金额
            '<div class="ca-step">' +
              '<div class="ca-step-hd">' +
                '<label class="ca-step-t" for="ca-budget"><span class="ca-snum">1</span>投入多少 DAI</label>' +
                '<span class="ca-step-note" id="ca-budget-hint">双边总投入</span>' +
              '</div>' +
              '<div class="ca-amt-row">' +
                '<div class="ca-amt-box">' +
                  '<input id="ca-budget" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="' + normBudgetRaw(st.budgetRaw != null ? st.budgetRaw : st.budget, DEFAULTS.budget) + '" aria-label="投入多少 DAI">' +
                  '<em>DAI</em>' +
                '</div>' +
                '<div class="ca-amt-chips" id="ca-budget-chips">' +
                  '<button type="button" data-b="1000">1千</button>' +
                  '<button type="button" data-b="5000">5千</button>' +
                  '<button type="button" data-b="10000">1万</button>' +
                  '<button type="button" data-b="50000">5万</button>' +
                '</div>' +
              '</div>' +
            '</div>' +

            // ② 选择玩法（3张大白话卡片）
            '<div class="ca-step">' +
              '<div class="ca-step-hd">' +
                '<span class="ca-step-t"><span class="ca-snum">2</span>选择玩法</span>' +
                '<span class="ca-step-note" id="ca-mode-hint">本金不衰减 · 复投雪球最大</span>' +
              '</div>' +
              '<div class="ca-modes" id="ca-modes" role="radiogroup" aria-label="选择玩法">' +
                '<button type="button" class="ca-mcard" data-mode="right">' +
                  '<span class="ca-mchk" aria-hidden="true">✓</span>' +
                  '<b>右螺旋 LP</b>' +
                  '<small>本金不衰减</small>' +
                '</button>' +
                '<button type="button" class="ca-mcard" data-mode="left">' +
                  '<span class="ca-mchk" aria-hidden="true">✓</span>' +
                  '<b>左螺旋算力</b>' +
                  '<small>单币直投</small>' +
                '</button>' +
                '<button type="button" class="ca-mcard" data-mode="dual">' +
                  '<span class="ca-mchk" aria-hidden="true">✓</span>' +
                  '<b>双螺旋组合</b>' +
                  '<small>左产出滚右LP</small>' +
                '</button>' +
              '</div>' +
              '<div class="ca-subseg" id="ca-match-seg">' +
                '<button type="button" data-match="pure">零追加自复投</button>' +
                '<button type="button" data-match="match">1:1 配对 LGNS 加速</button>' +
              '</div>' +
            '</div>' +

            // ③ 复投节奏
            '<div class="ca-step">' +
              '<div class="ca-step-hd">' +
                '<span class="ca-step-t"><span class="ca-snum">3</span>复投节奏</span>' +
                '<span class="ca-step-note" id="ca-rhythm-hint">前 100 天复投，第 100 天起每天提现</span>' +
              '</div>' +
              '<div class="ca-rhythm" id="ca-rhythm">' +
                '<button type="button" data-sd="0"><span>不复投</span></button>' +
                '<button type="button" data-sd="100"><span>复投100天</span><i class="ca-rec-dot">推荐</i></button>' +
                '<button type="button" data-sd="180"><span>复投180天</span></button>' +
                '<button type="button" data-sd="365"><span>复投1年</span></button>' +
              '</div>' +
            '</div>' +
          '</section>' +

          // 右栏：实时结论 + 复投 vs 不复投双条对比卡
          '<section class="card ca-panel ca-res-panel" id="ca-simple-res" aria-live="polite"></section>' +
        '</div>' +

        // 底部实操直达条（主按钮去涡轮助手 + 次入口单币拼车 / 一键配对 LP）
        '<section class="card ca-bridge-v2">' +
          '<div class="ca-bridge-copy">' +
            '<b>算好方案，一键链上实操</b>' +
            '<span>100% 非托管直连官方合约，资产留在您自己钱包</span>' +
          '</div>' +
          '<div class="ca-bridge-btns">' +
            '<a class="btn ca-cta-main" href="#/turbine">⚡ 去涡轮助手复投 →</a>' +
            '<a class="ghost ca-cta-sec" href="#/lpmatch">🤝 单币 LP 拼车</a>' +
            '<a class="ghost ca-cta-sec" href="#/earn">💧 一键配对 LP</a>' +
          '</div>' +
        '</section>' +

        // 折叠 1：自定义链上参数（默认收起，绝不干扰新手首屏；两行网格永不与右侧按钮重叠）
        '<section class="card ca-drawer">' +
          '<button type="button" class="ca-drawer-hd" id="ca-adv-toggle" aria-expanded="false">' +
            '<b class="ca-drawer-t">⚙️ 自定义链上参数</b>' +
            '<span class="ca-drawer-r" id="ca-adv-arrow">展开修改 ▼</span>' +
            '<small class="ca-drawer-sub" id="ca-adv-sum"></small>' +
          '</button>' +
          '<div class="ca-drawer-body" id="ca-adv-body" hidden>' +
            '<div class="ca-adv-grid">' +
              '<label class="ca-f"><span>左螺旋算力倍数</span><div class="ca-inw"><input id="ca-p1-mul" type="number" inputmode="decimal" min="0.1" step="0.1" value="' + st.p1.multiplier + '"><em>倍</em></div></label>' +
              '<label class="ca-f"><span>左螺旋释放周期</span><div class="ca-inw"><input id="ca-p1-per" type="number" inputmode="decimal" min="1" step="0.0001" value="' + st.p1.period + '"><em>天</em></div></label>' +
              '<label class="ca-f"><span>右螺旋 LP 日产出率</span><div class="ca-inw"><input id="ca-p2-rate" type="number" inputmode="decimal" min="0" max="50" step="0.05" value="' + fmtPctInput(st.p2.dailyRate) + '"><em>%/天</em></div></label>' +
              '<label class="ca-f"><span>涡轮手续费率</span><div class="ca-inw"><input id="ca-fee-rate" type="number" inputmode="decimal" min="0" max="90" step="0.1" value="' + fmtPctInput(st.p2.feeRate) + '"><em>%</em></div></label>' +
              '<label class="ca-f"><span>复投二次手续费率</span><div class="ca-inw"><input id="ca-refee-rate" type="number" inputmode="decimal" min="0" max="90" step="0.1" value="' + fmtPctInput(st.p2.reinvestFeeRate) + '"><em>%</em></div></label>' +
              '<label class="ca-f"><span>自定义复投停止日</span><div class="ca-inw"><input id="ca-custom-stop" type="number" inputmode="numeric" min="0" max="' + MAX_DAYS + '" value="' + st.simpleStop + '"><em>天(0不复投)</em></div></label>' +
            '</div>' +
          '</div>' +
        '</section>' +

        // 折叠 2：老手专业模式（第一行标题+展开按钮，第二行副说明，绝不重叠）
        '<section class="card ca-drawer ca-pro-drawer">' +
          '<button type="button" class="ca-drawer-hd" id="ca-pro-toggle" aria-expanded="false">' +
            '<b class="ca-drawer-t">📊 专业模式</b>' +
            '<span class="ca-drawer-r ca-pro-pill" id="ca-pro-arrow">展开专业版 ▼</span>' +
            '<small class="ca-drawer-sub">六方案全表 · 5年走势图 · 1,825天明细（' + (isVip ? "✓ VIP 已解锁 CSV 导出" : "1825天 CSV 导出为 VIP 权益") + '）</small>' +
          '</button>' +
          '<div class="ca-pro-body" id="ca-pro-body" hidden>' +
            '<div class="ca-pro-prin">' +
              '<div class="ca-pro-pbox p1">' +
                '<div class="ca-ptitle"><i class="ca-dot p1"></i><b>左螺旋独立本金</b><span id="ca-p1-init"></span></div>' +
                '<div class="ca-inw"><input id="ca-p1-prin" type="number" inputmode="decimal" min="0" step="100" value="' + st.p1.principal + '"><em>DAI</em></div>' +
              '</div>' +
              '<div class="ca-pro-pbox p2">' +
                '<div class="ca-ptitle"><i class="ca-dot p2"></i><b>右螺旋投入 AiLGNS</b><span id="ca-p2-tot"></span></div>' +
                '<div class="ca-inw"><input id="ca-p2-prin" type="number" inputmode="decimal" min="0" step="100" value="' + st.p2.principalAilgns + '"><em>1:1配对LGNS</em></div>' +
              '</div>' +
            '</div>' +
            '<div class="ca-tabs" id="ca-tabs" role="tablist">' +
              TABS.map(function (t) {
                return '<button type="button" role="tab" class="ca-tab' + (t.id === st.tab ? " on" : "") + '" data-tab="' + t.id + '">' +
                  '<span>' + t.label + '</span>' + (t.tag ? '<em>' + t.tag + '</em>' : "") + '</button>';
              }).join("") +
            '</div>' +
            '<div class="ca-stopbar" id="ca-stopbar">' +
              '<div class="ca-stop-l">' +
                '<label for="ca-stop">复投停止日</label>' +
                '<div class="ca-inw sm"><input id="ca-stop" type="number" inputmode="numeric" min="1" max="' + MAX_DAYS + '" value="' + st.stopDay + '"><em>天起停投</em></div>' +
                '<div class="ca-chips" id="ca-stop-chips">' +
                  '<button type="button" data-stop="30">30天</button>' +
                  '<button type="button" data-stop="100">100天</button>' +
                  '<button type="button" data-stop="180">180天</button>' +
                  '<button type="button" data-stop="365">1年</button>' +
                  '<button type="button" data-stop="1825">全程复投</button>' +
                '</div>' +
              '</div>' +
              '<div class="ca-stop-meta" id="ca-stop-meta"></div>' +
            '</div>' +
            '<div id="ca-stage"></div>' +
          '</div>' +
        '</section>' +
      '</div>';

    var $ = function (s) { return document.getElementById(s); };
    var budgetEl = $("ca-budget");
    var p1Mul = $("ca-p1-mul"), p1Per = $("ca-p1-per"), p2Rate = $("ca-p2-rate");
    var feeRateEl = $("ca-fee-rate"), reFeeRateEl = $("ca-refee-rate"), customStopEl = $("ca-custom-stop");
    var p1Prin = $("ca-p1-prin"), p2Prin = $("ca-p2-prin"), stopEl = $("ca-stop");
    var simpleResEl = $("ca-simple-res"), stage = $("ca-stage");

    function updateSimpleControls() {
      // 金额快捷按钮（精确有理数匹配，避免 10000.00000001 误亮 1万）
      var curBudR = HAS_BI ? ratClamp(st.budgetRaw != null ? st.budgetRaw : st.budget, 0, 1e9, DEFAULTS.budget) : null;
      document.querySelectorAll("#ca-budget-chips button").forEach(function (b) {
        var matched = HAS_BI
          ? ratCmp(curBudR, toRat(b.getAttribute("data-b"))) === 0
          : Number(b.getAttribute("data-b")) === st.budget;
        b.classList.toggle("on", matched);
      });
      // 玩法卡片选中态
      document.querySelectorAll("#ca-modes .ca-mcard").forEach(function (b) {
        var on = b.getAttribute("data-mode") === st.mode;
        b.classList.toggle("on", on);
        b.setAttribute("aria-checked", on ? "true" : "false");
      });
      // 零追加 / 1:1配对子开关（仅右螺旋与双螺旋显示）
      var seg = $("ca-match-seg");
      if (seg) {
        seg.hidden = st.mode === "left";
        seg.querySelectorAll("button").forEach(function (b) {
          b.classList.toggle("on", b.getAttribute("data-match") === st.lpMatch);
        });
      }
      // 复投节奏按钮
      document.querySelectorAll("#ca-rhythm button").forEach(function (b) {
        b.classList.toggle("on", Number(b.getAttribute("data-sd")) === st.simpleStop);
      });
      // 观察周期按钮
      document.querySelectorAll("#ca-obs-chips button").forEach(function (b) {
        b.classList.toggle("on", Number(b.getAttribute("data-obs")) === st.obsDay);
      });
      // 提示副标题
      var bHint = $("ca-budget-hint");
      if (bHint) {
        bHint.textContent = st.mode === "left" ? T("单币算力本金") : (st.mode === "right" ? T("双边 LP 总投入") : T("左右各半投入"));
      }
      var mHint = $("ca-mode-hint");
      if (mHint) {
        mHint.textContent = st.mode === "right"
          ? (st.lpMatch === "pure" ? T("收益自配对，不额外加钱") : T("每复投100配对100 LGNS"))
          : (st.mode === "left" ? T("2.5倍算力 · 每日递减释放") : T("50%左螺旋 + 50%右LP · 收益滚右LP"));
      }
      var rHint = $("ca-rhythm-hint");
      if (rHint) {
        rHint.textContent = st.simpleStop <= 0
          ? T("每日产出直接提现，不复投")
          : T("第 " + st.simpleStop + " 天起停止复投，每天领取");
      }
      // 折叠链上参数摘要
      var advSum = $("ca-adv-sum");
      if (advSum) {
        advSum.textContent = "左 " + st.p1.multiplier + "×/" + Math.round(st.p1.period) + "天 · 右 " + fmtPctInput(st.p2.dailyRate) + "%/天 · 费 " + fmtPctInput(st.p2.feeRate) + "%/" + fmtPctInput(st.p2.reinvestFeeRate) + "%";
      }
    }

    function renderSimpleResult() {
      if (!simpleResEl) return;
      var res = simSimple(st);
      if (res.unsupported) {
        simpleResEl.innerHTML = '<div class="ca-gain-box soft"><div class="ca-gain-copy"><b>当前浏览器版本过旧</b><span>不支持高精度复投推演，请升级浏览器或在系统浏览器中打开。</span></div></div>';
        return;
      }
      var cur = res.cur, base = res.base, ref100 = res.ref100;
      var isNoRe = res.stopDay <= 0;
      var isMatch = res.mode !== "left" && res.lpMatch === "match";
      var obsTxt = obsLabel(res.obsDay);

      // 主大数字：停投后首日净领（不复投时展示次日起/首日净领）
      var heroLbl = isNoRe
        ? (res.mode === "left" ? "首日预计净领（逐日递减）" : "次日起每日净领")
        : (res.mode === "left" ? "停投后首日净领（第" + res.stopDay + "天起）" : "停投后每日净领（第" + res.stopDay + "天起）");

      // 对比对象：正在复投时对比「不复投」；选了不复投时对比「若复投100天」
      var cmpTopLabel = isNoRe ? "若复投 100 天" : ("复投 " + res.stopDay + " 天");
      var cmpTopVal = isNoRe ? ref100.dailyNet : cur.dailyNet;
      var cmpTopStr = isNoRe ? ref100.dailyNetStr2 : cur.dailyNetStr2;
      var cmpBotLabel = isNoRe ? "当前不复投" : "不复投";
      var cmpBotVal = base.dailyNet;
      var cmpBotStr = base.dailyNetStr2;
      var maxBar = Math.max(cmpTopVal, cmpBotVal, 0.01);
      var topPct = Math.max(4, Math.min(100, (cmpTopVal / maxBar) * 100));
      var botPct = Math.max(4, Math.min(100, (cmpBotVal / maxBar) * 100));
      var dailyBoostPct = cmpBotVal > 0 ? Math.round(((cmpTopVal - cmpBotVal) / cmpBotVal) * 100) : 0;

      // 综合净收益差（优先使用精确 BigInt 有理数差值，>2^53 仍 0 损失）
      var targetCmp = isNoRe ? ref100 : cur;
      var profitDiff = targetCmp.netProfit - base.netProfit;
      var pocketDiff = targetCmp.pocketed - base.pocketed;
      var balDiff = targetCmp.endBalance - base.endBalance;
      var profitDiffRat = (HAS_BI && targetCmp.netProfitRat && base.netProfitRat) ? ratSub(targetCmp.netProfitRat, base.netProfitRat) : null;
      var pocketDiffRat = (HAS_BI && targetCmp.pocketedRat && base.pocketedRat) ? ratSub(targetCmp.pocketedRat, base.pocketedRat) : null;
      var balDiffRat = (HAS_BI && targetCmp.endBalanceRat && base.endBalanceRat) ? ratSub(targetCmp.endBalanceRat, base.endBalanceRat) : null;
      var profitPos = profitDiffRat ? profitDiffRat.n >= BigInt(0) : profitDiff >= 0;
      var balPos = balDiffRat ? balDiffRat.n > BigInt(0) : balDiff > 0;
      var profitPct = base.netProfit > 0 ? Math.round((profitDiff / base.netProfit) * 100) : 0;
      var balPosStr = balDiffRat ? (balDiffRat.n > BigInt(0) ? ratFmtDec(balDiffRat, 0) : "0") : fmt0(Math.max(0, balDiff));

      // 回本文案（精简短句 + nowrap 防手机端“天”单字孤行）
      var pbMain = cur.paybackDay ? ("第 " + cur.paybackDay + " 天") : "需更长周期";
      var pbSub = "";
      if (isNoRe) {
        if (ref100.paybackDay && cur.paybackDay) {
          var waitD = ref100.paybackDay - cur.paybackDay;
          pbSub = waitD > 0 ? ("复投100天晚" + waitD + "天") : "复投100天更快";
        } else {
          pbSub = "落袋覆盖本金";
        }
      } else if (cur.paybackDay && base.paybackDay) {
        var diffD = cur.paybackDay - base.paybackDay;
        if (diffD > 0) pbSub = "较不复投晚" + diffD + "天";
        else if (diffD < 0) pbSub = "较不复投快" + Math.abs(diffD) + "天";
        else pbSub = "与不复投同天";
      } else if (cur.paybackDay) {
        pbSub = isMatch ? "含配对LGNS成本" : "落袋覆盖本金";
      } else {
        pbSub = "可缩短复投期";
      }

      // 留存资产文案（统一以 DAI 估值口径展示，消除 LP/DAI 单位混淆）
      var balName = res.mode === "left" ? "留存算力余额" : (res.mode === "right" ? "留存 LP 折合" : "留存算力+LP");
      var balSub = "";
      if (res.mode === "right") {
        balSub = balPos && !isNoRe ? ("多 +" + balPosStr + " DAI") : "折合 DAI · 不衰减";
      } else if (res.mode === "left") {
        balSub = balPos && !isNoRe ? ("多 +" + balPosStr + " 算力") : "剩余待释算力";
      } else {
        balSub = balPos && !isNoRe ? ("多 +" + balPosStr + " DAI") : "左算力 + 右LP";
      }

      // 净落袋副文
      var pockSub = "";
      if (res.stopDay >= res.obsDay && !isNoRe) {
        pockSub = "全程滚雪球 · 第" + res.stopDay + "天起领";
      } else if (cur.realCost > 0) {
        pockSub = (cur.pocketed / cur.realCost).toFixed(2) + "× " + (isMatch ? "总成本" : "本金");
      } else {
        pockSub = "已扣手续费";
      }

      // 翡翠绿收益差焦点条
      var gainHtml = "";
      if (res.budget <= 0) {
        gainHtml = '<div class="ca-gain-box soft"><b>请输入投入金额开始测算</b><span>输入任意 DAI 金额即可实时对比复投效果</span></div>';
      } else if (isNoRe) {
        gainHtml =
          '<div class="ca-gain-box nudge">' +
            '<div class="ca-gain-copy">' +
              '<b>💡 若先复投 100 天，' + obsTxt + '净赚多 ' + fmtRSigned0(profitDiffRat, profitDiff) + ' DAI</b>' +
              '<span>每日净领从 ' + base.dailyNetStr2 + ' 涨到 ' + ref100.dailyNetStr2 + ' DAI（+' + dailyBoostPct + '%），手里还多出 ' + balPosStr + ' 生息资产</span>' +
            '</div>' +
            '<button type="button" class="ca-try-btn" id="ca-try-100">试试复投100天 →</button>' +
          '</div>';
      } else {
        var breakTxt = "";
        if (isMatch && cur.extraLgns > 0) {
          breakTxt = '<span>已扣配对 LGNS ' + cur.extraLgnsStr + ' DAI</span><span>总成本 ' + cur.realCostStr + ' DAI</span><span class="ca-fee-note">· 没 LGNS 可走单币拼车</span>';
        } else if (res.stopDay >= res.obsDay) {
          breakTxt = '<span>' + obsTxt + '内收益全部滚入资产（留存 ' + cur.endBalanceStr + ' DAI）</span>';
        } else {
          breakTxt = '<span>净落袋 ' + fmtRSigned0(pocketDiffRat, pocketDiff) + ' DAI</span><span>＋ 留存资产 ' + fmtRSigned0(balDiffRat, balDiff) + ' DAI</span><span class="ca-fee-note">· 已扣相关费用</span>';
        }
        var gainTitle = (profitPos
          ? (obsTxt + "比不复投多赚 " + fmtR0(profitDiffRat, profitDiff) + " DAI" + (profitPct > 0 ? "（+" + profitPct + "%）" : ""))
          : (obsTxt + "复投期仍在滚雪球，留存资产多 +" + balPosStr + " DAI"));
        gainHtml =
          '<div class="ca-gain-box">' +
            '<div class="ca-gain-copy">' +
              '<b>' + gainTitle + '</b>' +
              '<div class="ca-breakdown">' + breakTxt + '</div>' +
            '</div>' +
            (res.stopDay >= res.obsDay && res.obsDay < 730
              ? '<button type="button" class="ca-try-btn" id="ca-try-2y">看2年领现 →</button>'
              : (isMatch ? '<a class="ca-try-btn" href="#/lpmatch">单币拼车 →</a>' : "")) +
          '</div>';
      }

      simpleResEl.innerHTML =
        '<div class="ca-verdict">' +
          '<div class="ca-verdict-top">' +
            '<span class="ca-vlbl">' + heroLbl + '</span>' +
            '<span class="ca-vfee">已扣 ' + fmtPctInput(st.p2.feeRate) + '% 涡轮' + (isNoRe ? "" : ' + ' + fmtPctInput(st.p2.reinvestFeeRate) + '% 复投费') + '</span>' +
          '</div>' +
          '<div class="ca-vnum-row">' +
            '<strong class="ca-vnum num">' + cur.dailyNetStr2 + '</strong>' +
            '<span class="ca-vunit">DAI / 天</span>' +
            (!isNoRe && dailyBoostPct > 0 ? '<span class="ca-vdelta">日领 +' + dailyBoostPct + '%</span>' : "") +
          '</div>' +
        '</div>' +

        // 零起点同尺度双柱对比（复投 vs 不复投）
        '<div class="ca-bars" aria-label="复投对比">' +
          '<div class="ca-barrow hi">' +
            '<span class="ca-bar-lbl">' + cmpTopLabel + '</span>' +
            '<div class="ca-bar-track"><i class="ca-bar-fill" style="width:' + topPct.toFixed(1) + '%"></i></div>' +
            '<b class="ca-bar-val num">' + cmpTopStr + '</b>' +
          '</div>' +
          '<div class="ca-barrow base">' +
            '<span class="ca-bar-lbl">' + cmpBotLabel + '</span>' +
            '<div class="ca-bar-track"><i class="ca-bar-fill" style="width:' + botPct.toFixed(1) + '%"></i></div>' +
            '<b class="ca-bar-val num">' + cmpBotStr + '</b>' +
          '</div>' +
        '</div>' +

        // 观察周期快切条 + 三项核心指标
        '<div class="ca-obs-inline">' +
          '<span class="ca-obs-lbl">观察周期</span>' +
          '<div class="ca-obs-chips" id="ca-obs-chips">' +
            '<button type="button" data-obs="180"' + (res.obsDay === 180 ? ' class="on"' : '') + '>半年</button>' +
            '<button type="button" data-obs="365"' + (res.obsDay === 365 ? ' class="on"' : '') + '>1年</button>' +
            '<button type="button" data-obs="730"' + (res.obsDay === 730 ? ' class="on"' : '') + '>2年</button>' +
          '</div>' +
        '</div>' +

        // 三项核心指标
        '<div class="ca-kstrip">' +
          '<div class="ca-kcell">' +
            '<span>预计回本</span>' +
            '<b class="num">' + pbMain + '</b>' +
            '<small>' + pbSub + '</small>' +
          '</div>' +
          '<div class="ca-kcell">' +
            '<span>' + obsTxt + '净落袋</span>' +
            '<b class="num">' + cur.pocketedStr + '</b>' +
            '<small>' + pockSub + '</small>' +
          '</div>' +
          '<div class="ca-kcell">' +
            '<span>' + balName + '</span>' +
            '<b class="num">' + cur.endBalanceStr + '</b>' +
            '<small>' + balSub + '</small>' +
          '</div>' +
        '</div>' +

        gainHtml +

        '<div class="ca-res-foot">' +
          '<p class="ca-disc-mini">静态参数数学推演，实际随全网算力、LP 深度与币价变化，不构成收益承诺。</p>' +
          '<button type="button" class="ca-copy-mini" id="ca-copy-simple">📋 复制摘要</button>' +
        '</div>';

      // 绑定动态结果卡内按钮
      document.querySelectorAll("#ca-obs-chips button").forEach(function (b) {
        b.onclick = function () {
          st.obsDay = Number(b.getAttribute("data-obs"));
          saveState(st); renderAll();
        };
      });
      var try100 = $("ca-try-100");
      if (try100) try100.onclick = function () {
        st.simpleStop = 100;
        if (customStopEl) customStopEl.value = 100;
        saveState(st); renderAll();
      };
      var try2y = $("ca-try-2y");
      if (try2y) try2y.onclick = function () {
        st.obsDay = 730;
        saveState(st); renderAll();
      };
      var cpSimple = $("ca-copy-simple");
      if (cpSimple) cpSimple.onclick = function () {
        var modeName = res.mode === "right" ? "右螺旋 LP" : (res.mode === "left" ? "左螺旋算力" : "双螺旋组合");
        var subName = res.mode === "left" ? "单币算力" : (res.lpMatch === "pure" ? "零追加自复投" : "1:1配对LGNS");
        var lines = [
          "【AiLGNS 收益测算摘要】",
          "投入：" + (res.budgetStr || fmt0(res.budget)) + " DAI｜玩法：" + modeName + "（" + subName + "）",
          "节奏：" + (isNoRe ? "不复投（每天提现）" : "复投 " + res.stopDay + " 天后每天提现") + "｜观察期：" + obsTxt,
          "• 停投后每日净领：" + cur.dailyNetStr2 + " DAI/天" + (!isNoRe && dailyBoostPct > 0 ? "（比不复投 +" + dailyBoostPct + "%）" : ""),
          "• 预计回本：" + pbMain,
          "• " + obsTxt + "净落袋：" + cur.pocketedStr + " DAI｜" + balName + "：" + cur.endBalanceStr + " DAI",
          isMatch && cur.extraLgns > 0 ? ("• 中途累计配对 LGNS：" + cur.extraLgnsStr + " DAI（真实总成本 " + cur.realCostStr + " DAI）") : ("• 对比不复投：" + obsTxt + "综合净赚多 " + fmtRSigned0(profitDiffRat, profitDiff) + " DAI"),
          "仅作链上参数数学推演参考，直达工具：https://ailgns.dev/#/calc"
        ];
        copyStr(lines.join("\n"), cpSimple);
      };
    }

    function updateProHints() {
      var p1 = st.p1, p2 = st.p2;
      if ($("ca-p1-init")) $("ca-p1-init").textContent = "初始算力 " + fmt0(p1.principal * p1.multiplier);
      if ($("ca-p2-tot")) $("ca-p2-tot").textContent = "初始 LP 总值 " + fmt0(p2.principalAilgns * 2);
    }

    function renderProStage(restoreId) {
      if (!st.proOpen || !A.isCurrent(id)) return;
      updateProHints();

      var tab = st.tab;
      var stopBar = $("ca-stopbar");
      var hideStop = tab === "p1NoReinvest" || tab === "p2NoReinvest";
      if (stopBar) stopBar.hidden = hideStop;

      document.querySelectorAll("#ca-stop-chips button").forEach(function (b) {
        b.classList.toggle("on", Number(b.getAttribute("data-stop")) === st.stopDay);
      });

      var cmp = compareAll(st.p1, st.p2, st.stopDay, Math.max(st.queryDay, DAYS));

      var metaEl = $("ca-stop-meta");
      if (metaEl) {
        if (tab === "p1") metaEl.innerHTML = '1825 天累计新开复投：<b>' + fmt0(cmp.batches.p1) + ' 批</b>';
        else if (tab === "p2") metaEl.innerHTML = '1825 天累计复投：<b>' + fmt0(cmp.batches.p2) + ' 次</b>';
        else if (tab === "crossA") metaEl.innerHTML = '1825 天两产品累计复投：<b>' + fmt0(cmp.batches.crossA) + ' 次</b>';
        else if (tab === "crossB") metaEl.innerHTML = '1825 天两产品累计复投：<b>' + fmt0(cmp.batches.crossB) + ' 次</b>';
        else metaEl.textContent = "左复投 " + fmt0(cmp.batches.p1) + " 批 · 右LP " + fmt0(cmp.batches.p2) + " 次 · 跨投右 " + fmt0(cmp.batches.crossA) + " 次";
      }

      if (tab === "compare") {
        renderCompareStage(cmp);
      } else {
        renderSingleStage(cmp, tab);
      }
      if (restoreId) {
        var rEl = $(restoreId);
        if (rEl && document.activeElement !== rEl) {
          try { rEl.focus(); } catch (e) {}
        }
      }
    }

    function renderCompareStage(cmp) {
      var qDay = st.queryDay, sDay = st.stopDay, invalid = qDay < sDay;
      var cols = SCHEMES;
      var bestPocket = null, bestVal = null, bestFast = null;
      if (!invalid) {
        cols.forEach(function (sc) {
          var d = cmp[sc.key];
          if (!bestPocket || d.pocketedTotal > cmp[bestPocket.key].pocketedTotal) bestPocket = sc;
          if (!bestVal || d.totalValue > cmp[bestVal.key].totalValue) bestVal = sc;
          if (d.paybackDay && (!bestFast || d.paybackDay < cmp[bestFast.key].paybackDay)) bestFast = sc;
        });
      }

      var qBar = '<div class="ca-qbar-in">' +
        '<div class="ca-qrow">' +
          '<div class="ca-qfield"><label for="ca-qday">查询日（≥ 复投停止日）</label>' +
          '<div class="ca-inw sm"><input id="ca-qday" type="number" inputmode="numeric" min="1" max="' + MAX_DAYS + '" value="' + qDay + '"><em>天</em></div></div>' +
          '<div class="ca-chips" id="ca-q-chips">' +
            '<button type="button" data-q="180"' + (qDay === 180 ? ' class="on"' : "") + '>半年(180)</button>' +
            '<button type="button" data-q="365"' + (qDay === 365 ? ' class="on"' : "") + '>1年(365)</button>' +
            '<button type="button" data-q="730"' + (qDay === 730 ? ' class="on"' : "") + '>2年(730)</button>' +
            '<button type="button" data-q="1095"' + (qDay === 1095 ? ' class="on"' : "") + '>3年(1095)</button>' +
            '<button type="button" data-q="1825"' + (qDay === 1825 ? ' class="on"' : "") + '>5年(1825)</button>' +
          '</div>' +
          '<div class="ca-qacts">' +
            '<button type="button" class="ghost ca-sbtn" id="ca-copy-cmp">📋 复制对比摘要</button>' +
            '<button type="button" class="ghost ca-sbtn" id="ca-csv-cmp">📥 导出对比 CSV' + (isVip ? "" : ' <span class="vip-mini">VIP</span>') + '</button>' +
          '</div>' +
        '</div>' +
      '</div>';

      if (invalid) {
        stage.innerHTML = qBar + '<p class="ca-warn">⚠️ 查询日（第 ' + qDay + ' 天）必须大于或等于复投停止日（第 ' + sDay + ' 天），请调大查询日或调小停止日。</p>';
        bindCompareEvents(cmp);
        return;
      }

      var winners = '<div class="ca-wins">' +
        '<div class="ca-win w1"><span class="ca-wtag">🏆 实际落袋最高</span><b>' + bestPocket.name + '</b><div class="ca-wval num">' + fmt2(cmp[bestPocket.key].pocketedTotal) + '</div><small>投入 ' + fmt0(cmp[bestPocket.key].initPrincipal) + ' · 落袋 ' + (cmp[bestPocket.key].initPrincipal > 0 ? (cmp[bestPocket.key].pocketedTotal / cmp[bestPocket.key].initPrincipal).toFixed(2) + "×" : "—") + '</small></div>' +
        '<div class="ca-win w2"><span class="ca-wtag">💎 综合总价值最高（落袋+余额）</span><b>' + bestVal.name + '</b><div class="ca-wval num">' + fmt2(cmp[bestVal.key].totalValue) + '</div><small>落袋 ' + fmt0(cmp[bestVal.key].pocketedTotal) + ' + 剩余资产 ' + fmt0(cmp[bestVal.key].endBalance) + '</small></div>' +
        '<div class="ca-win w3"><span class="ca-wtag">⚡ 预计回本最快</span><b>' + (bestFast ? bestFast.name : "当前区间未回本") + '</b><div class="ca-wval num">' + (bestFast ? "第 " + cmp[bestFast.key].paybackDay + " 天" : "—") + '</div><small>' + (bestFast ? "累计落袋现金覆盖本金 " + fmt0(cmp[bestFast.key].initPrincipal) : "可适当调大查询日查看") + '</small></div>' +
      '</div>';

      function maxOf(fn) {
        var m = -Infinity;
        cols.forEach(function (sc) { var v = fn(cmp[sc.key], sc.key); if (typeof v === "number" && v > m) m = v; });
        return m;
      }

      var rowsDef = [
        { label: "初始投入本金（参考基准）", fmt: function (d) { return fmt2(d.initPrincipal); }, sub: true },
        { label: "全程实际落袋总实得（第1天至查询日）", hi: "max", val: function (d) { return d.pocketedTotal; }, fmt: function (d) { return fmt2(d.pocketedTotal); }, emph: true },
        { label: "预计回本天数（累计落袋 ≥ 本金）", hi: "min", val: function (d) { return d.paybackDay || null; }, fmt: function (d) { return d.paybackDay ? "第 " + d.paybackDay + " 天" : "未回本"; } },
        { label: "总释放/产出（第1天至查询日，两产品之和）", hi: "max", val: function (d) { return d.totalRelease; }, fmt: function (d) { return fmt2(d.totalRelease); } },
        { label: "总涡轮手续费（第1天至查询日）", fmt: function (d) { return fmt2(d.totalFee); } },
        { label: "总卖出手续费（第1天至查询日）", fmt: function (d) { return fmt2(d.totalReinvestFee); } },
        { label: "总手续费（涡轮 + 卖出）", fmt: function (d) { return fmt2(d.totalFee + d.totalReinvestFee); } },
        { label: "第1天至复投停止日累计复投本金总额", fmt: function (d, k) { return (k === "p1NoReinvest" || k === "p2NoReinvest") ? "—" : fmt2(d.totalReinvestPrincipal); } },
        { label: "查询日 LGNS(DAI) 累计复投总量", fmt: function (d, k) { return (k === "p2Only" || k === "crossA" || k === "crossB") ? fmt2(d.p2ReinvestLgnsTotal) : "—"; } },
        { label: "复投停止日后至查询日总实得（释放−涡轮费）", hi: "max", val: function (d, k) { return k === "p1NoReinvest" ? null : d.totalNetAfterReinvest; }, fmt: function (d, k) { return k === "p1NoReinvest" ? "—" : fmt2(d.totalNetAfterReinvest); } },
        { label: "查询日左螺旋算力余额", fmt: function (d) { return fmt2(d.p1EndBalance); } },
        { label: "查询日右螺旋 LP 总价值", fmt: function (d) { return fmt2(d.p2EndBalance); } }
      ];

      var tbody = rowsDef.map(function (rd) {
        var best = null;
        if (rd.hi === "max") best = maxOf(rd.val);
        if (rd.hi === "min") {
          var mn = Infinity;
          cols.forEach(function (sc) { var v = rd.val(cmp[sc.key], sc.key); if (typeof v === "number" && v > 0 && v < mn) mn = v; });
          best = isFinite(mn) ? mn : null;
        }
        return '<tr' + (rd.emph ? ' class="ca-tr-emph"' : rd.sub ? ' class="ca-tr-sub"' : "") + '><td>' + rd.label + "</td>" +
          cols.map(function (sc) {
            var d = cmp[sc.key], txt = rd.fmt(d, sc.key), isBest = false;
            if (rd.val && best !== null) {
              var v = rd.val(d, sc.key);
              if (typeof v === "number" && Math.abs(v - best) < 1e-6 && v > 0) isBest = true;
            }
            return '<td class="num' + (isBest ? " ca-best" : "") + '">' + txt + "</td>";
          }).join("") + "</tr>";
      }).join("");

      var tableCard = '<div class="ca-tcard-in">' +
        '<div class="card-head"><h2>📊 六方案精确对比表（停投 D' + sDay + ' · 查询 D' + qDay + '）</h2><span class="muted">点列标题可直达该方案逐日明细</span></div>' +
        '<div class="ca-scroll"><table class="ca-tbl ca-cmp-tbl"><thead><tr><th>对比指标</th>' +
        cols.map(function (sc) {
          return '<th><button type="button" class="ca-thbtn" data-jump-tab="' + sc.tab + '"><i style="background:' + sc.color + '"></i>' + sc.name + "</button></th>";
        }).join("") +
        '</tr></thead><tbody>' + tbody + '</tbody></table></div>' +
        '<details class="ca-exp"><summary>📖 查看六方案口径与计算规则说明</summary>' +
        '<ul>' +
          '<li><b>左螺旋自复投 / 不复投</b>：投入本金 × 算力倍数生成初始算力，每日按 1 ÷ 释放周期递减释放并扣涡轮费；复投模式下待复投余额每满 100 ÷ (1 − 复投二次费率) 自动开 1 批（+100 × 算力倍数），第「复投停止日」起不再新增复投。</li>' +
          '<li><b>右螺旋 LP 自复投 / 不复投</b>：投入 AiLGNS 自动 1:1 配对等值 LGNS(DAI)，LP 总价值永不衰减、永不到期；第 1 天产出为 0，第 2 天起每日按 LP 总价值 × 日产出率固定产出；每次复投 100 AiLGNS 自动配对 100 LGNS（LP 总价值 +200）。</li>' +
          '<li><b>全部复投右螺旋 / 全部复投左螺旋</b>：同时持有左右两产品，前者将左螺旋实得与右螺旋实得全部复投进右螺旋 LP；后者将右螺旋实得与左螺旋实得全部复投进左螺旋算力。</li>' +
          '<li><b>复投停止日后至查询日总实得</b>：统计第「停止日」（含）到第「查询日」（含）区间内释放扣除涡轮手续费后的总额；左螺旋不复投无停止日概念故显示「—」。</li>' +
          '<li><b>回本口径差异说明</b>：专业模式六方案表沿用初始投入本金作为回本基准；上方极简模式的「1:1 配对 LGNS 加速」口径会同步将中途累计配对的 LGNS 计入真实总成本核算回本天数。</li>' +
        '</ul></details></div>';

      stage.innerHTML = qBar + winners +
        '<div class="ca-ccard-in">' + renderCompareChart(cmp, sDay, qDay, st.chartMetric, st.hiddenLegs) + "</div>" +
        tableCard;

      bindCompareEvents(cmp);
    }

    function bindCompareEvents(cmp) {
      var qIn = $("ca-qday"), qTimer = null;
      if (qIn) {
        qIn.oninput = function () {
          if (qIn.value === "") return;
          clearTimeout(qTimer);
          qTimer = setTimeout(function () {
            st.queryDay = Math.round(clamp(qIn.value, 1, MAX_DAYS, st.queryDay));
            saveState(st);
            renderProStage("ca-qday");
          }, 320);
        };
        qIn.onchange = function () {
          clearTimeout(qTimer);
          st.queryDay = Math.round(clamp(qIn.value, 1, MAX_DAYS, DEFAULTS.queryDay));
          saveState(st);
          renderProStage();
        };
      }
      document.querySelectorAll("#ca-q-chips button").forEach(function (b) {
        b.onclick = function () {
          st.queryDay = Number(b.getAttribute("data-q"));
          saveState(st);
          renderProStage();
        };
      });
      document.querySelectorAll("[data-cm]").forEach(function (b) {
        b.onclick = function () { st.chartMetric = b.getAttribute("data-cm"); renderProStage(); };
      });
      document.querySelectorAll("[data-leg]").forEach(function (b) {
        b.onclick = function () {
          var k = b.getAttribute("data-leg");
          st.hiddenLegs[k] = !st.hiddenLegs[k];
          renderProStage();
        };
      });
      document.querySelectorAll("[data-jump-tab]").forEach(function (b) {
        b.onclick = function () {
          st.tab = b.getAttribute("data-jump-tab"); st.page = 0;
          syncTabUi(); saveState(st); renderProStage();
        };
      });
      var cpBtn = $("ca-copy-cmp");
      if (cpBtn) cpBtn.onclick = function () {
        var lines = [
          "【AiLGNS 算力与 LP 六方案推演对比】",
          "参数：左螺旋 " + fmt0(st.p1.principal) + " × " + st.p1.multiplier + "倍（周期 " + st.p1.period + " 天）｜右螺旋LP " + fmt0(st.p2.principalAilgns) + "+配对" + fmt0(st.p2.principalAilgns) + "（日产 " + fmtPctInput(st.p2.dailyRate) + "%）",
          "复投停止日：第 " + st.stopDay + " 天｜查询日：第 " + st.queryDay + " 天",
          ""
        ];
        SCHEMES.forEach(function (sc) {
          var d = cmp[sc.key];
          lines.push("• " + sc.name + "（本金 " + fmt0(d.initPrincipal) + "）：落袋 " + fmt2(d.pocketedTotal) + "｜剩余资产 " + fmt2(d.endBalance) + "｜" + (d.paybackDay ? "第" + d.paybackDay + "天回本" : "未回本"));
        });
        lines.push("", "工具直达：https://ailgns.dev/#/calc");
        copyStr(lines.join("\n"), cpBtn);
      };
      var csvBtn = $("ca-csv-cmp");
      if (csvBtn) csvBtn.onclick = function () {
        if (!(A.isMember && A.isMember())) { showVipModal(); return; }
        var hdr = ["对比指标"].concat(SCHEMES.map(function (s) { return s.name; }));
        var dataRows = [
          ["初始投入本金"].concat(SCHEMES.map(function (s) { return cmp[s.key].initPrincipal.toFixed(2); })),
          ["全程实际落袋总实得"].concat(SCHEMES.map(function (s) { return cmp[s.key].pocketedTotal.toFixed(2); })),
          ["预计回本天数"].concat(SCHEMES.map(function (s) { return cmp[s.key].paybackDay || "未回本"; })),
          ["总释放/产出"].concat(SCHEMES.map(function (s) { return cmp[s.key].totalRelease.toFixed(2); })),
          ["总涡轮手续费"].concat(SCHEMES.map(function (s) { return cmp[s.key].totalFee.toFixed(2); })),
          ["总卖出手续费"].concat(SCHEMES.map(function (s) { return cmp[s.key].totalReinvestFee.toFixed(2); })),
          ["总手续费(涡轮+卖出)"].concat(SCHEMES.map(function (s) { return (cmp[s.key].totalFee + cmp[s.key].totalReinvestFee).toFixed(2); })),
          ["停止日前累计复投本金"].concat(SCHEMES.map(function (s) { return (s.key === "p1NoReinvest" || s.key === "p2NoReinvest") ? "-" : cmp[s.key].totalReinvestPrincipal.toFixed(2); })),
          ["查询日LGNS(DAI)累计复投总量"].concat(SCHEMES.map(function (s) { return (s.key === "p2Only" || s.key === "crossA" || s.key === "crossB") ? cmp[s.key].p2ReinvestLgnsTotal.toFixed(2) : "-"; })),
          ["停止日后至查询日总实得"].concat(SCHEMES.map(function (s) { return s.key === "p1NoReinvest" ? "-" : cmp[s.key].totalNetAfterReinvest.toFixed(2); })),
          ["查询日左螺旋算力余额"].concat(SCHEMES.map(function (s) { return cmp[s.key].p1EndBalance.toFixed(2); })),
          ["查询日右螺旋LP总价值"].concat(SCHEMES.map(function (s) { return cmp[s.key].p2EndBalance.toFixed(2); }))
        ];
        downloadCsv("ailgns-6schemes-D" + st.stopDay + "-D" + st.queryDay + ".csv", hdr, dataRows);
      };
    }

    function renderSingleStage(cmp, tab) {
      var map = {
        p1: { key: "p1Only", title: "左螺旋 复投每日明细", kind: "re", relLabel: "当日释放算力", balLabel: "当日算力余额", isP2: false, hasRe: true },
        p1NoReinvest: { key: "p1NoReinvest", title: "左螺旋 不复投每日明细（单批次递减释放）", kind: "no", relLabel: "当日释放算力", openLabel: "期初算力余额", closeLabel: "期末算力余额", balLabel: "期末算力余额", hasRe: false },
        p2: { key: "p2Only", title: "右螺旋 LP 复投每日明细", kind: "re", relLabel: "当日产出", balLabel: "当日LP总价值余额", isP2: true, hasRe: true },
        p2NoReinvest: { key: "p2NoReinvest", title: "右螺旋 LP 不复投每日明细（本金不衰减）", kind: "no", relLabel: "当日产出", openLabel: "LP总价值", closeLabel: "LP总价值", balLabel: "LP总价值", hasRe: false },
        crossA: { key: "crossA", title: "全部复投右螺旋 每日明细（左右实得全部复投右螺旋 LP）", kind: "cross", balLabel: "总剩余资产", hasRe: true },
        crossB: { key: "crossB", title: "全部复投左螺旋 每日明细（左右实得全部复投左螺旋算力）", kind: "cross", balLabel: "总剩余资产", hasRe: true }
      };
      var cfg = map[tab], pack = cmp[cfg.key], rows = pack.rows.slice(0, DAYS);
      var rStart = Math.round(clamp(st.rangeStart, 1, DAYS, 1));
      var rEnd = Math.round(clamp(st.rangeEnd, rStart, DAYS, DAYS));
      var sum = sumRange(rows, rStart, rEnd);
      var payback = findPaybackDay(rows, pack.initPrincipal, DAYS, false);
      var roiMultiple = pack.initPrincipal > 0 ? sum.totalNetAfterReinvest / pack.initPrincipal : 0;

      var sumCard = '<div class="ca-sumcard-in">' +
        '<div class="ca-sum-head">' +
          '<h2>📐 区间汇总计算器</h2>' +
          '<div class="ca-qacts">' +
            '<button type="button" class="ghost ca-sbtn" id="ca-copy-one">📋 复制结论</button>' +
            '<button type="button" class="ghost ca-sbtn" id="ca-csv-one">📥 导出 1825 天 CSV' + (isVip ? "" : ' <span class="vip-mini">VIP</span>') + '</button>' +
          '</div>' +
        '</div>' +
        '<div class="ca-rrow">' +
          '<div class="ca-qfield"><label for="ca-rs">起始天数</label><div class="ca-inw xs"><input id="ca-rs" type="number" inputmode="numeric" min="1" max="' + DAYS + '" value="' + rStart + '"><em>天</em></div></div>' +
          '<div class="ca-qfield"><label for="ca-re">结束天数</label><div class="ca-inw xs"><input id="ca-re" type="number" inputmode="numeric" min="1" max="' + DAYS + '" value="' + rEnd + '"><em>天</em></div></div>' +
          '<div class="ca-chips" id="ca-r-chips">' +
            '<button type="button" data-r="1,30">前30天</button>' +
            '<button type="button" data-r="1,90">前90天</button>' +
            '<button type="button" data-r="1,365">首年</button>' +
            (cfg.hasRe ? '<button type="button" data-r="' + Math.min(st.stopDay, DAYS) + ',' + DAYS + '">停投后</button>' : "") +
            '<button type="button" data-r="1,1825">5年全程</button>' +
          '</div>' +
        '</div>' +
        '<div class="ca-kpis4">' +
          '<div class="ca-kpi hero"><span>区间实际落袋总实得</span><b class="num">' + fmt2(sum.totalNetAfterReinvest) + '</b><small>投入本金 ' + fmt0(pack.initPrincipal) + (pack.initPrincipal > 0 ? " · 落袋 " + roiMultiple.toFixed(2) + "×" : "") + '</small></div>' +
          '<div class="ca-kpi"><span>预计回本天数</span><b class="num">' + (payback ? "第 " + payback + " 天" : "5年内未回本") + '</b><small>' + (payback ? "累计落袋现金覆盖本金" : "可调小复投停止日或提高参数") + '</small></div>' +
          '<div class="ca-kpi"><span>区间总释放 / 产出</span><b class="num">' + fmt2(sum.totalRelease) + '</b><small>含再复投实得 ' + fmt2(sum.totalNet) + '</small></div>' +
          '<div class="ca-kpi"><span>结束天剩余资产</span><b class="num">' + fmt2(sum.endBalance) + '</b><small>' + cfg.balLabel + '（D' + rEnd + '）</small></div>' +
        '</div>' +
        '<div class="ca-subkpis">' +
          '<div><span>区间总涡轮手续费</span><b class="num">' + fmt2(sum.totalFee) + '</b></div>' +
          '<div><span>区间总卖出手续费</span><b class="num">' + fmt2(sum.totalReinvestFee) + '</b></div>' +
          '<div><span>区间总手续费（合计）</span><b class="num">' + fmt2(sum.totalFee + sum.totalReinvestFee) + '</b></div>' +
          '<div><span>区间内复投本金总额</span><b class="num">' + fmt2(sum.totalReinvestPrincipal) + '</b></div>' +
        '</div>' +
      '</div>';

      var chartCard = '<div class="ca-ccard-in">' +
        renderSingleChart(rows, st.stopDay, DAYS, payback, cfg.hasRe, cfg.balLabel) +
      '</div>';

      var totalPages = Math.ceil(rows.length / PAGE_SIZE);
      if (st.page >= totalPages) st.page = totalPages - 1;
      if (st.page < 0) st.page = 0;
      var slice = rows.slice(st.page * PAGE_SIZE, (st.page + 1) * PAGE_SIZE);
      var fromD = st.page * PAGE_SIZE + 1, toD = Math.min((st.page + 1) * PAGE_SIZE, rows.length);

      var thead = "", tbody = "", note = "";
      if (cfg.kind === "re") {
        thead = '<tr><th>天数</th><th>' + cfg.relLabel + '</th><th>涡轮手续费</th><th>复投二次费</th><th>当日实得</th><th>新增复投</th>' +
          (cfg.isP2 ? "" : '<th>新开批次</th>') +
          '<th>待复投余额</th><th>' + (cfg.isP2 ? "累计复投次数" : "累计批次") + '</th>' +
          (cfg.isP2 ? '<th>LGNS(DAI)累计复投</th>' : "") +
          '<th>' + cfg.balLabel + '</th></tr>';
        tbody = slice.map(function (h) {
          return '<tr' + (h.newBatches > 0 ? ' class="ca-hirow"' : "") + '>' +
            '<td>第' + h.day + '天' + (h.newBatches > 0 ? '<i class="ca-retag">+' + h.newBatches + '</i>' : "") + '</td>' +
            '<td class="num">' + fmt2(h.release) + '</td>' +
            '<td class="num">' + fmt2(h.fee) + '</td>' +
            '<td class="num">' + fmt2(h.reinvestFee) + '</td>' +
            '<td class="num">' + fmt2(h.net) + '</td>' +
            '<td class="num">' + fmt2(h.newReinvest) + '</td>' +
            (cfg.isP2 ? "" : '<td class="num">' + fmt0(h.newBatches) + '</td>') +
            '<td class="num">' + fmt2(h.pendingAfter) + '</td>' +
            '<td class="num">' + fmt0(h.cumulativeBatches) + '</td>' +
            (cfg.isP2 ? '<td class="num">' + fmt2(h.cumReinvestLgns) + '</td>' : "") +
            '<td class="num">' + fmt2(h.balance) + '</td></tr>';
        }).join("");
        if (cfg.isP2) note = '右螺旋 LP 本金（含初始投入和全部复投新增）永不衰减、永不到期，不设「批次」概念，复投按次数累计；「LGNS(DAI) 累计复投」统计历史累计复投进入的 LGNS(DAI) 那一半（每次复投 100 AiLGNS 自动配对 100 LGNS）。';
      } else if (cfg.kind === "no") {
        thead = '<tr><th>天数</th><th>' + cfg.openLabel + '</th><th>' + cfg.relLabel + '</th><th>涡轮手续费</th><th>当日实得</th><th>' + cfg.closeLabel + '</th><th>累计总释放</th><th>累计手续费</th><th>累计总实得</th></tr>';
        tbody = slice.map(function (c) {
          return '<tr><td>第' + c.day + '天</td>' +
            '<td class="num">' + fmt2(c.openBalance) + '</td>' +
            '<td class="num">' + fmt2(c.release) + '</td>' +
            '<td class="num">' + fmt2(c.fee) + '</td>' +
            '<td class="num">' + fmt2(c.net) + '</td>' +
            '<td class="num">' + fmt2(c.closeBalance) + '</td>' +
            '<td class="num">' + fmt2(c.cumRelease) + '</td>' +
            '<td class="num">' + fmt2(c.cumFee) + '</td>' +
            '<td class="num">' + fmt2(c.cumNet) + '</td></tr>';
        }).join("");
      } else {
        thead = '<tr><th>天数</th><th>左螺旋日释放</th><th>右螺旋日产出</th><th>当日涡轮费</th><th>当日卖出费</th><th>累计涡轮费</th><th>累计卖出费</th><th>左螺旋余额</th><th>右螺旋LP总值</th><th>复投LGNS总数</th><th>总剩余</th></tr>';
        tbody = slice.map(function (o) {
          return '<tr' + (o.newBatches > 0 ? ' class="ca-hirow"' : "") + '>' +
            '<td>第' + o.day + '天' + (o.newBatches > 0 ? '<i class="ca-retag">+' + o.newBatches + '</i>' : "") + '</td>' +
            '<td class="num">' + fmt2(o.p1Release) + '</td>' +
            '<td class="num">' + fmt2(o.p2Output) + '</td>' +
            '<td class="num">' + fmt2(o.p1Fee + o.p2Fee) + '</td>' +
            '<td class="num">' + fmt2(o.p1ReinvestFee + o.p2ReinvestFee) + '</td>' +
            '<td class="num">' + fmt2(o.cumTurboFee) + '</td>' +
            '<td class="num">' + fmt2(o.cumReinvestFee) + '</td>' +
            '<td class="num">' + fmt2(o.p1Balance) + '</td>' +
            '<td class="num">' + fmt2(o.p2LpBalance) + '</td>' +
            '<td class="num">' + fmt2(o.p2ReinvestLgnsBalance) + '</td>' +
            '<td class="num">' + fmt2(o.totalRemaining) + '</td></tr>';
        }).join("");
        note = 'LP 总价值（右螺旋）= 初始 LP 总价值（AiLGNS + LGNS 两币之和，不衰减）+ 历史累计复投进入的总价值；「复投 LGNS 总数」为 LP 总价值中 LGNS 那一半的子集展示，不是另一笔独立资金。';
      }

      var tableCard = '<div class="ca-tcard-in">' +
        '<div class="ca-thead">' +
          '<div><h2>📋 ' + cfg.title + '</h2><span class="muted">第 ' + fromD + '–' + toD + ' 天，共 ' + rows.length + ' 天</span></div>' +
          '<div class="ca-pager">' +
            '<div class="ca-jump"><span>跳到</span><input id="ca-jday" type="number" inputmode="numeric" min="1" max="' + rows.length + '" placeholder="天数"><button type="button" class="ghost" id="ca-jgo">跳转</button></div>' +
            '<button type="button" class="ghost" id="ca-prev"' + (st.page === 0 ? " disabled" : "") + '>上一页</button>' +
            '<button type="button" class="ghost" id="ca-next"' + (st.page >= totalPages - 1 ? " disabled" : "") + '>下一页</button>' +
          '</div>' +
        '</div>' +
        '<div class="ca-chips ca-jchips" id="ca-jchips">' +
          '<button type="button" data-jd="1">第1天</button>' +
          (cfg.hasRe ? '<button type="button" data-jd="' + Math.min(st.stopDay, DAYS) + '">停投日(D' + Math.min(st.stopDay, DAYS) + ')</button>' : "") +
          (payback ? '<button type="button" data-jd="' + payback + '">回本日(D' + payback + ')</button>' : "") +
          '<button type="button" data-jd="365">第1年</button>' +
          '<button type="button" data-jd="1095">第3年</button>' +
          '<button type="button" data-jd="1825">第5年</button>' +
        '</div>' +
        '<div class="ca-scroll"><table class="ca-tbl"><thead>' + thead + '</thead><tbody>' + tbody + '</tbody></table></div>' +
        (note ? '<p class="ca-tnote">' + note + '</p>' : "") +
      '</div>';

      stage.innerHTML = sumCard + chartCard + tableCard;

      var rsEl = $("ca-rs"), reEl = $("ca-re"), rTimer = null;
      if (rsEl) {
        rsEl.oninput = function () {
          if (rsEl.value === "") return;
          clearTimeout(rTimer);
          rTimer = setTimeout(function () {
            st.rangeStart = Math.round(clamp(rsEl.value, 1, DAYS, 1));
            if (st.rangeEnd < st.rangeStart) st.rangeEnd = st.rangeStart;
            renderProStage("ca-rs");
          }, 320);
        };
        rsEl.onchange = function () {
          clearTimeout(rTimer);
          st.rangeStart = Math.round(clamp(rsEl.value, 1, DAYS, 1));
          if (st.rangeEnd < st.rangeStart) st.rangeEnd = st.rangeStart;
          renderProStage();
        };
      }
      if (reEl) {
        reEl.oninput = function () {
          if (reEl.value === "") return;
          clearTimeout(rTimer);
          rTimer = setTimeout(function () {
            st.rangeEnd = Math.round(clamp(reEl.value, st.rangeStart, DAYS, DAYS));
            renderProStage("ca-re");
          }, 320);
        };
        reEl.onchange = function () {
          clearTimeout(rTimer);
          st.rangeEnd = Math.round(clamp(reEl.value, st.rangeStart, DAYS, DAYS));
          renderProStage();
        };
      }
      document.querySelectorAll("#ca-r-chips button").forEach(function (b) {
        b.onclick = function () {
          var p = b.getAttribute("data-r").split(",");
          st.rangeStart = Number(p[0]); st.rangeEnd = Number(p[1]);
          renderProStage();
        };
      });
      var prev = $("ca-prev"), next = $("ca-next");
      if (prev) prev.onclick = function () { st.page = Math.max(0, st.page - 1); renderProStage(); };
      if (next) next.onclick = function () { st.page = Math.min(totalPages - 1, st.page + 1); renderProStage(); };
      function jumpTo(d) {
        var dd = Math.round(clamp(d, 1, rows.length, 1));
        st.page = Math.floor((dd - 1) / PAGE_SIZE);
        renderProStage();
      }
      var jgo = $("ca-jgo"), jin = $("ca-jday");
      if (jgo && jin) {
        jgo.onclick = function () { if (jin.value) jumpTo(jin.value); };
        jin.onkeydown = function (e) { if (e.key === "Enter" && jin.value) jumpTo(jin.value); };
      }
      document.querySelectorAll("#ca-jchips button").forEach(function (b) {
        b.onclick = function () { jumpTo(Number(b.getAttribute("data-jd"))); };
      });
      var cpOne = $("ca-copy-one");
      if (cpOne) cpOne.onclick = function () {
        var txt = "【" + cfg.title + "】\n" +
          "区间：第 " + rStart + " 天 ~ 第 " + rEnd + " 天" + (cfg.hasRe ? "（复投停止日：第 " + st.stopDay + " 天）" : "") + "\n" +
          "投入本金：" + fmt2(pack.initPrincipal) + "\n" +
          "区间实际落袋总实得：" + fmt2(sum.totalNetAfterReinvest) + "\n" +
          "区间总释放/产出：" + fmt2(sum.totalRelease) + "｜总手续费：" + fmt2(sum.totalFee + sum.totalReinvestFee) + "\n" +
          "结束天剩余资产：" + fmt2(sum.endBalance) + "｜预计回本：" + (payback ? "第 " + payback + " 天" : "5年内未回本") + "\n" +
          "工具直达：https://ailgns.dev/#/calc";
        copyStr(txt, cpOne);
      };
      var csvOne = $("ca-csv-one");
      if (csvOne) csvOne.onclick = function () {
        if (!(A.isMember && A.isMember())) { showVipModal(); return; }
        var hdr, out;
        if (cfg.kind === "re") {
          hdr = cfg.isP2
            ? ["天数", cfg.relLabel, "涡轮手续费", "复投二次手续费", "当日实得", "新增复投", "待复投余额", "累计复投次数", "LGNS(DAI)累计复投总量", cfg.balLabel]
            : ["天数", cfg.relLabel, "涡轮手续费", "复投二次手续费", "当日实得", "新增复投", "新开批次", "待复投余额", "累计批次", cfg.balLabel];
          out = rows.map(function (h) {
            return cfg.isP2
              ? [h.day, h.release.toFixed(4), h.fee.toFixed(4), h.reinvestFee.toFixed(4), h.net.toFixed(4), h.newReinvest.toFixed(2), h.pendingAfter.toFixed(4), h.cumulativeBatches, h.cumReinvestLgns.toFixed(2), h.balance.toFixed(4)]
              : [h.day, h.release.toFixed(4), h.fee.toFixed(4), h.reinvestFee.toFixed(4), h.net.toFixed(4), h.newReinvest.toFixed(2), h.newBatches, h.pendingAfter.toFixed(4), h.cumulativeBatches, h.balance.toFixed(4)];
          });
        } else if (cfg.kind === "no") {
          hdr = ["天数", cfg.openLabel, cfg.relLabel, "涡轮手续费", "当日实得", cfg.closeLabel, "累计总释放", "累计手续费", "累计总实得"];
          out = rows.map(function (c) {
            return [c.day, c.openBalance.toFixed(4), c.release.toFixed(4), c.fee.toFixed(4), c.net.toFixed(4), c.closeBalance.toFixed(4), c.cumRelease.toFixed(4), c.cumFee.toFixed(4), c.cumNet.toFixed(4)];
          });
        } else {
          hdr = ["天数", "左螺旋日释放", "右螺旋日产出", "当日涡轮费", "当日卖出费", "累计涡轮费", "累计卖出费", "左螺旋余额", "右螺旋LP总值", "复投LGNS总数", "总剩余"];
          out = rows.map(function (o) {
            return [o.day, o.p1Release.toFixed(4), o.p2Output.toFixed(4), (o.p1Fee + o.p2Fee).toFixed(4), (o.p1ReinvestFee + o.p2ReinvestFee).toFixed(4), o.cumTurboFee.toFixed(4), o.cumReinvestFee.toFixed(4), o.p1Balance.toFixed(4), o.p2LpBalance.toFixed(4), o.p2ReinvestLgnsBalance.toFixed(2), o.totalRemaining.toFixed(4)];
          });
        }
        downloadCsv("ailgns-calc-" + tab + "-1825d.csv", hdr, out);
      };
    }

    function syncTabUi() {
      document.querySelectorAll("#ca-tabs .ca-tab").forEach(function (b) {
        b.classList.toggle("on", b.getAttribute("data-tab") === st.tab);
      });
    }

    function renderAll() {
      if (!A.isCurrent(id)) return;
      updateSimpleControls();
      renderSimpleResult();
      if (st.proOpen) renderProStage();
    }

    function syncInputsFromState() {
      if (budgetEl) budgetEl.value = st.budgetRaw != null ? st.budgetRaw : String(st.budget);
      if (p1Mul) p1Mul.value = st.p1.multiplier;
      if (p1Per) p1Per.value = st.p1.period;
      if (p2Rate) p2Rate.value = fmtPctInput(st.p2.dailyRate);
      if (feeRateEl) feeRateEl.value = fmtPctInput(st.p2.feeRate);
      if (reFeeRateEl) reFeeRateEl.value = fmtPctInput(st.p2.reinvestFeeRate);
      if (customStopEl) customStopEl.value = st.simpleStop;
      if (p1Prin) p1Prin.value = st.p1.principal;
      if (p2Prin) p2Prin.value = st.p2.principalAilgns;
      if (stopEl) stopEl.value = st.stopDay;
    }

    // ---------- 绑定极简输入事件（120ms 防抖，保留原始十进制字符串精度，绝不丢焦点） ----------
    var bTimer = null;
    if (budgetEl) {
      budgetEl.addEventListener("input", function () {
        var clean = cleanBudgetStr(budgetEl.value);
        if (clean === "" || canonicalizeDecStr(clean) === null) return;
        clearTimeout(bTimer);
        bTimer = setTimeout(function () {
          st.budgetRaw = normBudgetRaw(clean, st.budgetRaw);
          st.budget = clamp(st.budgetRaw, 0, 1e9, st.budget);
          saveState(st); renderAll();
        }, 120);
      });
      budgetEl.addEventListener("change", function () {
        clearTimeout(bTimer);
        st.budgetRaw = normBudgetRaw(budgetEl.value, DEFAULTS.budget);
        st.budget = clamp(st.budgetRaw, 0, 1e9, DEFAULTS.budget);
        budgetEl.value = st.budgetRaw;
        saveState(st); renderAll();
      });
    }
    document.querySelectorAll("#ca-budget-chips button").forEach(function (b) {
      b.onclick = function () {
        st.budgetRaw = b.getAttribute("data-b");
        st.budget = Number(st.budgetRaw);
        if (budgetEl) budgetEl.value = st.budgetRaw;
        saveState(st); renderAll();
      };
    });
    document.querySelectorAll("#ca-modes .ca-mcard").forEach(function (b) {
      b.onclick = function () {
        st.mode = b.getAttribute("data-mode");
        saveState(st); renderAll();
      };
    });
    document.querySelectorAll("#ca-match-seg button").forEach(function (b) {
      b.onclick = function () {
        st.lpMatch = b.getAttribute("data-match");
        saveState(st); renderAll();
      };
    });
    document.querySelectorAll("#ca-rhythm button").forEach(function (b) {
      b.onclick = function () {
        var sd = Number(b.getAttribute("data-sd"));
        st.simpleStop = sd;
        if (customStopEl) customStopEl.value = sd;
        // 选复投 1 年时，若当前观察周期不足 2 年，自动切 2 年以便看到停投后领现效果
        if (sd >= 365 && st.obsDay < 730) st.obsDay = 730;
        saveState(st); renderAll();
      };
    });
    document.querySelectorAll("#ca-obs-chips button").forEach(function (b) {
      b.onclick = function () {
        st.obsDay = Number(b.getAttribute("data-obs"));
        saveState(st); renderAll();
      };
    });

    // ---------- 折叠 1：自定义链上参数 ----------
    var advBtn = $("ca-adv-toggle"), advBody = $("ca-adv-body"), advArrow = $("ca-adv-arrow");
    if (advBtn && advBody) {
      advBtn.onclick = function () {
        st.advOpen = !st.advOpen;
        advBody.hidden = !st.advOpen;
        advBtn.setAttribute("aria-expanded", st.advOpen ? "true" : "false");
        if (advArrow) advArrow.textContent = st.advOpen ? T("收起参数 ▲") : T("展开修改 ▼");
      };
    }
    var advTimer = null;
    function readAdvInputs() {
      var fee = clamp(Number(feeRateEl.value) / 100, 0, 0.9, DEFAULTS.p2.feeRate);
      var reFee = clamp(Number(reFeeRateEl.value) / 100, 0, 0.9, DEFAULTS.p2.reinvestFeeRate);
      st.p1 = sanitizeP1({
        principal: st.p1.principal,
        multiplier: p1Mul.value,
        period: p1Per.value,
        feeRate: fee,
        reinvestFeeRate: reFee
      });
      st.p2 = sanitizeP2({
        principalAilgns: st.p2.principalAilgns,
        dailyRate: Number(p2Rate.value) / 100,
        feeRate: fee,
        reinvestFeeRate: reFee
      });
      if (customStopEl && customStopEl.value !== "") {
        st.simpleStop = Math.round(clamp(customStopEl.value, 0, MAX_DAYS, st.simpleStop));
      }
      saveState(st);
    }
    [p1Mul, p1Per, p2Rate, feeRateEl, reFeeRateEl, customStopEl].forEach(function (el) {
      if (!el) return;
      el.addEventListener("input", function () {
        if (el.value === "") return;
        clearTimeout(advTimer);
        advTimer = setTimeout(function () { readAdvInputs(); renderAll(); }, 150);
      });
      el.addEventListener("change", function () {
        clearTimeout(advTimer);
        readAdvInputs(); syncInputsFromState(); renderAll();
      });
    });

    // ---------- 折叠 2：专业模式 ----------
    var proBtn = $("ca-pro-toggle"), proBody = $("ca-pro-body"), proArrow = $("ca-pro-arrow");
    if (proBtn && proBody) {
      proBtn.onclick = function () {
        st.proOpen = !st.proOpen;
        proBody.hidden = !st.proOpen;
        proBtn.setAttribute("aria-expanded", st.proOpen ? "true" : "false");
        if (proArrow) proArrow.textContent = st.proOpen ? T("收起专业版 ▲") : T("展开专业版 ▼");
        if (st.proOpen) renderProStage();
      };
    }
    var proTimer = null;
    function readProInputs() {
      st.p1 = sanitizeP1(Object.assign({}, st.p1, { principal: p1Prin.value }));
      st.p2 = sanitizeP2(Object.assign({}, st.p2, { principalAilgns: p2Prin.value }));
      st.stopDay = Math.round(clamp(stopEl.value, 1, MAX_DAYS, DEFAULTS.stopDay));
      saveState(st);
    }
    [p1Prin, p2Prin, stopEl].forEach(function (el) {
      if (!el) return;
      el.addEventListener("input", function () {
        if (el.value === "") return;
        clearTimeout(proTimer);
        proTimer = setTimeout(function () { readProInputs(); renderProStage(); }, 150);
      });
      el.addEventListener("change", function () {
        clearTimeout(proTimer);
        readProInputs(); syncInputsFromState(); renderProStage();
      });
    });
    document.querySelectorAll("#ca-tabs .ca-tab").forEach(function (b) {
      b.onclick = function () {
        st.tab = b.getAttribute("data-tab"); st.page = 0;
        syncTabUi(); saveState(st); renderProStage();
      };
    });
    document.querySelectorAll("#ca-stop-chips button").forEach(function (b) {
      b.onclick = function () {
        st.stopDay = Number(b.getAttribute("data-stop"));
        if (stopEl) stopEl.value = st.stopDay;
        saveState(st); renderProStage();
      };
    });

    // 顶部：手机端展开/收起会员九宫格 + 内联打开客服 + 恢复默认
    var mnavBtn = $("ca-mnav-toggle");
    if (mnavBtn) mnavBtn.onclick = function () {
      var open = document.body.classList.toggle("ca-subnav-open");
      mnavBtn.setAttribute("aria-expanded", open ? "true" : "false");
      mnavBtn.textContent = open ? T("收起菜单 ▲") : T("会员工具 ▼");
    };
    var csBtn = $("ca-cs-btn");
    if (csBtn) csBtn.onclick = function () {
      if (A.chatOpen) A.chatOpen("算力挖矿收益计算器在哪用？");
    };
    var resetBtn = $("ca-reset");
    if (resetBtn) resetBtn.onclick = function () {
      st.budget = DEFAULTS.budget;
      st.budgetRaw = DEFAULTS.budgetRaw;
      st.mode = DEFAULTS.mode;
      st.lpMatch = DEFAULTS.lpMatch;
      st.simpleStop = DEFAULTS.simpleStop;
      st.obsDay = DEFAULTS.obsDay;
      st.p1 = Object.assign({}, DEFAULTS.p1);
      st.p2 = Object.assign({}, DEFAULTS.p2);
      st.stopDay = DEFAULTS.stopDay;
      st.queryDay = DEFAULTS.queryDay;
      st.rangeStart = 1; st.rangeEnd = DAYS; st.page = 0; st.hiddenLegs = {};
      syncInputsFromState(); saveState(st); renderAll();
    };

    renderAll();
  }

  A.pages.calc = function (id) {
    renderCalc(id);
  };
})();
