// 🤝 撮合 LP v2（#/lpmatch）：三币分期拼车 · 满额统一发车 · 满 30 天默认自动续期 · 每 3 天统一结算与部分撤出
//   · 独立普通 EOA 专户地址（零自定义托管合约防漏洞），直连官方 HelixRouter / GaugeLPManager / Turbine
//   · 客户可出 AiLGNS / gLGNS / LGNS 任一单币参与对应期次拼车；扣除实际涡轮成本（默认 3.5%）后净收益严格 541 分账（AiLGNS 50% · 对手币 40% · 平台 10%）
(function () {
  "use strict";

  var A = window.AIL;
  var K = function () { return A.otcKit; };
  function T(s) { try { return window.AIL_LANG_T ? window.AIL_LANG_T(s) : s; } catch (e) { return s; } }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }

  var DAI          = "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14";
  var AILGNS       = "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb";
  var LGNS         = "0x4d1d808a081fdac440703b3765fc61f8028c06b8";
  var GLGNS        = "0xf140a92c156e76f5a1d3d6f96284b250330f8f4c";
  var PAIR_DAI     = "0x0a1cce65d995c6c5100e6f5ba3c388ef34cecaf0";
  var HELIX_ROUTER = "0x0527935979d10685b8571fa02a8dedbd6f3024e3";
  var GAUGE_MGR    = "0x5ddc8a13eabda89593beb885ab8b2afda26a3587";
  var GAUGE_REG    = "0x8b52b9e85f7ce788c2c141cc2eb98965c705abb0";
  var GAUGE_VOT    = "0x81a42a20f754dbecf7aee69685d844a880dea618";
  var GAUGE_HLT    = "0xb8bc3c6b90aadd9aff393ecb4297b7fd6876f510";
  var CLOCK        = "0x6c5352e15a8327c3f44898fe220100edc2989c58";
  var TURBINE      = "0xe884a336550a4482ca6a17a3f93aa30ed4ed9bad";

  var POOLS = [
    { id: "glgns", name: "AiLGNS / gLGNS", pair: "0xbfaae809c1803ec4ae73a506309b3036c48d65a8", tokAddr: GLGNS, tokSym: "gLGNS", tokDec: 18, tokDp: 6, ico: "icons/tokens/glgns.png?v=1" },
    { id: "lgns",  name: "AiLGNS / LGNS",  pair: "0xc5029d6e80d2fdce321b2b51010e9ce3b1edf1a2", tokAddr: LGNS,  tokSym: "LGNS",  tokDec: 9,  tokDp: 2, ico: "icons/tokens/lgns.png?v=1" }
  ];
  var POOL_MAP = { glgns: POOLS[0], lgns: POOLS[1] };

  var SEL = {
    bal: "0x70a08231", allow: "0xdd62ed3e", approve: "0x095ea7b3", transfer: "0xa9059cbb",
    batchTransferFrom: "0x4885b254",
    reserves: "0x0902f1ac", totalSupply: "0x18160ddd",
    addLp: "0xe8e33700", remLp: "0x44483d53",
    lpOf: "0x963fdeb3", pending: "0xb3204c26", totalActive: "0x5ce84e86",
    deposit: "0x47e7ef24", exit: "0xef693bed", claim: "0x1e83409a",
    statusOf: "0x97a5d5b5", weightOf: "0x8935ced5", hltLatest: "0x4a4aac1a", curEpoch: "0x76671808",
    turbClaimed: "0x9886c2a5", turbQuote: "0xed1bd76c", turbActivate: "0xd96c5110",
    turbLocksOf: "0xc3f9ab58", turbLockOf: "0x632a4861", turbUnlock: "0xadaace55"
  };

  var EPOCH_BUDGET_AIL = 2019.230769;
  var DRAFT_KEY = "lpmatch-draft-v2";
  var REFUND_DRAFT_KEY = "lpmatch-rfdraft-v1";
  var BATCH_RF_DRAFT_KEY = "lpmatch-brfdraft-v1";
  var SWR_KEY = "lpmatch-swr-v2";
  var KEY_CACHE = "lpmatch-akey";
  var CFG_GUARD_KEY = "lpmatch-cfg-guard-v1";
  var pendRfShowAll = false;
  var qListOpen = {}; // { [batchId]: visibleLimit }
  var cachedEpoch = { val: 0, at: 0 };

  var pageId = 0, account = null, hooked = false, busy = false;
  var tab = "match"; // match | mine | admin
  var selCoin = ""; // "ailgns" | "glgns" | "lgns"
  var selBatchId = "";
  var selSide = "tokB"; // "ail" | "tokB"
  var amtStr = "";
  var newPoolId = "lgns";
  var newCountdownDays = "2";
  var newProcessDays = "1";
  var estDays = 365;
  var cdTimer = null;
  var createOpen = false;
  var cfgEditOpen = false;
  var previewCustomer = false;
  var apiData = null;
  var poolInfo = null;
  var domainCheck = null;
  var userBals = { ailgns: 0n, glgns: 0n, lgns: 0n, dai: 0n };
  var vaultLocks = null;
  var showAdminTab = false;
  var adminKeyInput = "";
  var draft = {};
  try { draft = JSON.parse(localStorage.getItem(DRAFT_KEY) || "{}") || {}; } catch (e) { draft = {}; }
  var refundDraft = {};
  try { refundDraft = JSON.parse(localStorage.getItem(REFUND_DRAFT_KEY) || "{}") || {}; } catch (e) { refundDraft = {}; }
  var batchRfDrafts = [];
  try { batchRfDrafts = JSON.parse(localStorage.getItem(BATCH_RF_DRAFT_KEY) || "[]") || []; if (!Array.isArray(batchRfDrafts)) batchRfDrafts = []; } catch (e) { batchRfDrafts = []; }
  var modalState = null;
  var sayMsg = "", sayKind = "", sayTx = "";

  function syncAdminKey() {
    try {
      adminKeyInput = sessionStorage.getItem(KEY_CACHE) || localStorage.getItem("fbKey") || "";
    } catch (e) { adminKeyInput = ""; }
  }
  syncAdminKey();

  function saveDraft() { try { localStorage.setItem(DRAFT_KEY, JSON.stringify(draft)); } catch (e) {} }
  function saveRefundDraft() { try { localStorage.setItem(REFUND_DRAFT_KEY, JSON.stringify(refundDraft)); } catch (e) {} }
  function saveBatchRfDrafts() { try { localStorage.setItem(BATCH_RF_DRAFT_KEY, JSON.stringify(batchRfDrafts)); } catch (e) {} }
  function encodeBatchTransferFrom(tokenAddr, recipients, amountsWei) {
    var n = recipients.length;
    var offRec = 96;
    var offAmt = (4 + n) * 32;
    return SEL.batchTransferFrom +
      u(tokenAddr) +
      u(offRec) +
      u(offAmt) +
      u(n) + recipients.map(function (r) { return u(r); }).join("") +
      u(n) + amountsWei.map(function (w) { return u(BigInt(w)); }).join("");
  }
  function low(s) { return String(s || "").toLowerCase(); }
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
    v = Number(v) || 0;
    if (!isFinite(v) || v <= 0) return "0";
    dp = dp == null ? 2 : dp;
    if (v > 0 && v < Math.pow(10, -dp)) return "<" + Math.pow(10, -dp).toFixed(dp);
    return v.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: dp });
  }
  function fmtAilEst(v) {
    v = Number(v) || 0;
    if (!isFinite(v) || v <= 0) return "0";
    if (v >= 10) return fmtNum(v, 2);
    if (v >= 1) return fmtNum(v, 3);
    if (v >= 0.01) return fmtNum(v, 4);
    if (v >= 0.0001) return fmtNum(v, 5);
    return fmtNum(v, 6);
  }
  function fmtUsdEst(v) {
    v = Number(v) || 0;
    if (!isFinite(v) || v <= 0) return "$0";
    if (v < 0.01) return "<$0.01";
    return "$" + fmtNum(v, v >= 1000 ? 0 : 2);
  }
  function floorNum(v, dp) {
    v = Number(v) || 0;
    if (!isFinite(v) || v <= 0) return 0;
    var f = Math.pow(10, dp == null ? 2 : dp);
    return Math.floor(v * f + 1e-9) / f;
  }
  function fmtFloor(v, dp) {
    dp = dp == null ? 2 : dp;
    var fv = floorNum(v, dp);
    if (fv <= 0) return Number(v) > 0 ? ("<" + Math.pow(10, -dp).toFixed(dp)) : "0";
    return fv.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: dp });
  }
  function dispDp(sym, num) {
    if (sym === "LGNS") return num < 10 ? 2 : 0;
    if (sym === "gLGNS") return num < 0.01 ? 6 : 4;
    return num < 1 ? 4 : 2;
  }
  function capDpOf(sm) { return sm && sm.dec === 9 ? 2 : (sm && sm.sym === "gLGNS" ? 6 : 4); }
  function floorStr(w, dec, dp) {
    if (!w || w <= 0n) return "";
    var cut = pow10(Math.max(0, dec - dp)), q = w / cut, p = pow10(dp);
    var i = q / p, f = (q % p).toString().padStart(dp, "0").replace(/0+$/, "");
    return i.toString() + (f ? "." + f : "");
  }
  function fmtDay(ms) {
    if (!ms) return "—";
    var d = new Date(Number(ms) + 8 * 3600e3);
    return d.getUTCFullYear() + "-" + String(d.getUTCMonth() + 1).padStart(2, "0") + "-" + String(d.getUTCDate()).padStart(2, "0");
  }
  function fmtDateTime(ms) {
    if (!ms) return "—";
    var d = new Date(Number(ms) + 8 * 3600e3);
    return fmtDay(ms) + " " + String(d.getUTCHours()).padStart(2, "0") + ":" + String(d.getUTCMinutes()).padStart(2, "0");
  }
  function batchCloseAt(bt) {
    if (!bt) return 0;
    return Number(bt.closeAt) || ((Number(bt.createdAt) || Date.now()) + (Number(bt.countdownDays) || 2) * 86400e3);
  }
  function batchProcessDays(bt) {
    if (!bt) return 1;
    return (bt.processDays !== undefined && bt.processDays !== null && Number(bt.processDays) >= 0) ? Number(bt.processDays) : 1;
  }
  function batchLaunchAt(bt) {
    if (!bt) return 0;
    if (Number(bt.launchAt) > 0) return Number(bt.launchAt);
    return batchCloseAt(bt) + Math.round(batchProcessDays(bt) * 86400e3);
  }
  function isBatchExpired(bt) {
    if (!bt || bt.status !== "open") return false;
    var c = batchCloseAt(bt);
    return Boolean(bt.timeExpired || (c > 0 && Date.now() >= c));
  }
  function isBatchProcessing(bt) {
    if (!bt || bt.status !== "open") return false;
    var now = Date.now(), c = batchCloseAt(bt), l = batchLaunchAt(bt);
    return c > 0 && now >= c && l > c && now < l;
  }
  function pad2(n) { return String(Math.max(0, Math.floor(Number(n) || 0))).padStart(2, "0"); }
  function cdUnitLabels() {
    var lang = "";
    try { lang = String(window.AIL_LANG || document.documentElement.getAttribute("lang") || "zh").toLowerCase(); } catch (e) {}
    if (lang === "en") return ["DAYS", "HRS", "MIN", "SEC"];
    if (lang === "ko") return ["일", "시간", "분", "초"];
    if (lang === "hi") return ["दिन", "घंटे", "मिनट", "सेकंड"];
    if (lang === "hant") return ["天", "時", "分", "秒"];
    return ["天", "时", "分", "秒"];
  }
  function splitCountdown(msLeft) {
    if (!(msLeft > 0)) return { d: "00", h: "00", m: "00", s: "00", expired: true };
    var secTotal = Math.floor(msLeft / 1000);
    return {
      d: pad2(Math.floor(secTotal / 86400)),
      h: pad2(Math.floor((secTotal % 86400) / 3600)),
      m: pad2(Math.floor((secTotal % 3600) / 60)),
      s: pad2(secTotal % 60),
      expired: false
    };
  }
  function fmtCountdown(msLeft) {
    if (!(msLeft > 0)) return T("已截止");
    var s = Math.floor(msLeft / 1000);
    var d = Math.floor(s / 86400);
    var h = Math.floor((s % 86400) / 3600);
    var m = Math.floor((s % 3600) / 60);
    var sec = s % 60;
    var lang = "";
    try { lang = String(window.AIL_LANG || document.documentElement.getAttribute("lang") || "zh").toLowerCase(); } catch (e) {}
    var daySep = (lang.indexOf("zh") === 0 || lang === "hant" || lang === "") ? "天 " : "d ";
    return (d > 0 ? (d + daySep) : "") + pad2(h) + ":" + pad2(m) + ":" + pad2(sec);
  }
  function compactTokAmt(sym, num) {
    var v = Number(num) || 0;
    if (v <= 0) return "0 " + sym;
    if (sym === "LGNS") {
      if (v >= 10000) {
        var lang = "";
        try { lang = String(window.AIL_LANG || document.documentElement.getAttribute("lang") || "zh").toLowerCase(); } catch (e) {}
        if (lang.indexOf("zh") === 0 || lang === "hant" || lang === "") return (v / 10000).toFixed(2).replace(/\.?0+$/, "") + "万 LGNS";
        return (v / 1000).toFixed(1).replace(/\.0$/, "") + "k LGNS";
      }
      return fmtNum(v, 0) + " LGNS";
    }
    if (sym === "gLGNS") return fmtNum(v, 4) + " gLGNS";
    return fmtNum(v, 2) + " AiLGNS";
  }
  function tickCountdowns() {
    if (!A.isCurrent(pageId)) {
      if (cdTimer) { clearInterval(cdTimer); cdTimer = null; }
      return;
    }
    var root = document.getElementById("lm-root");
    if (!root) return;
    var els = root.querySelectorAll("[data-lm-cd]");
    var now = Date.now(), crossed = false;
    Array.prototype.forEach.call(els, function (el) {
      var target = Number(el.getAttribute("data-lm-cd")) || 0;
      if (!target) return;
      var left = target - now;
      if (left <= 0) {
        el.removeAttribute("data-nolang");
        el.textContent = T("已截止");
        el.classList.remove("urgent");
        el.classList.add("full");
        if (el.getAttribute("data-cd-hit") !== "1") {
          el.setAttribute("data-cd-hit", "1");
          crossed = true;
        }
      } else {
        el.setAttribute("data-nolang", "");
        el.textContent = fmtCountdown(left);
        el.classList.remove("full");
        if (left < 6 * 3600e3) el.classList.add("urgent");
        else el.classList.remove("urgent");
      }
    });
    var stages = root.querySelectorAll("[data-lm-stage]");
    Array.prototype.forEach.call(stages, function (st) {
      var target = Number(st.getAttribute("data-lm-stage")) || 0;
      if (!target) return;
      var totalMs = Math.max(3600e3, Number(st.getAttribute("data-lm-total")) || (3 * 86400e3));
      var left = target - now;
      var sp = splitCountdown(left);
      var elD = st.querySelector("[data-lm-d]");
      var elH = st.querySelector("[data-lm-h]");
      var elM = st.querySelector("[data-lm-m]");
      var elS = st.querySelector("[data-lm-s]");
      var secBox = st.querySelector("[data-lm-secbox]");
      var tbar = st.querySelector("[data-lm-tbar]");
      if (elD && elD.textContent !== sp.d) elD.textContent = sp.d;
      if (elH && elH.textContent !== sp.h) elH.textContent = sp.h;
      if (elM && elM.textContent !== sp.m) elM.textContent = sp.m;
      if (elS && elS.textContent !== sp.s) {
        elS.textContent = sp.s;
        if (secBox && left > 0) {
          secBox.classList.remove("pop");
          void secBox.offsetWidth;
          secBox.classList.add("pop");
        }
      }
      if (tbar) {
        var sc = left <= 0 ? 0 : Math.max(0.02, Math.min(1, left / totalMs));
        tbar.style.transform = "scaleX(" + sc.toFixed(4) + ")";
      }
      if (left <= 0) {
        st.classList.remove("urgent");
        st.classList.add("expired");
        if (st.getAttribute("data-cd-hit") !== "1") {
          st.setAttribute("data-cd-hit", "1");
          crossed = true;
        }
      } else {
        st.classList.remove("expired");
        if (left < 6 * 3600e3) st.classList.add("urgent");
        else st.classList.remove("urgent");
      }
    });
    if (crossed) paintAll();
  }
  function ensureCountdownTimer() {
    if (cdTimer) { clearInterval(cdTimer); cdTimer = null; }
    if (!A.isCurrent(pageId)) return;
    var root = document.getElementById("lm-root");
    if (root && root.querySelector("[data-lm-cd], [data-lm-stage]")) {
      cdTimer = setInterval(tickCountdowns, 1000);
    }
  }
  function isAdminRoute() { return /^#\/lpmatch\/admin\b/.test(location.hash); }
  function effectiveAdmin() { return isAdminRoute() && showAdminTab; }
  function batchLabel(bt) {
    if (!bt) return "";
    var p = POOL_MAP[bt.poolId];
    var pn = (p && p.name) || bt.poolName || "";
    if (bt.status === "open") return T("当前期") + (pn ? " · " + pn : "");
    var t = String(bt.title || "");
    if (/^第\s*\d+\s*期\s*·\s*/.test(t) && pn) return pn + (bt.launchedAt ? "（" + fmtDay(bt.launchedAt) + "）" : "");
    return t || pn || bt.id;
  }
  function utf8hex(t) {
    var b = new TextEncoder().encode(t), h = "0x";
    for (var i = 0; i < b.length; i++) h += b[i].toString(16).padStart(2, "0");
    return h;
  }
  function claimText(addr, amt, ts) { return "AiLGNS 撮合 LP · 申请领取收益\n钱包地址：" + low(addr) + "\n申请数量：" + String(amt || "") + " AiLGNS\n时间：" + ts; }
  function reinvestText(addr, amt, ts) { return "AiLGNS 撮合 LP · 收益复投拼车\n钱包地址：" + low(addr) + "\n复投数量：" + String(amt || "") + " AiLGNS\n时间：" + ts; }
  function exitText(addr, entryId, ts) { return "AiLGNS 撮合 LP · 申请到期撤出\n钱包地址：" + low(addr) + "\n份额编号：" + String(entryId || "") + "\n时间：" + ts; }
  function cancelExitText(addr, entryId, ts) { return "AiLGNS 撮合 LP · 取消撤出继续续期\n钱包地址：" + low(addr) + "\n份额编号：" + String(entryId || "") + "\n时间：" + ts; }
  function refundReqText(addr, entryId, ts) { return "AiLGNS 撮合 LP · 发车前申请原路退回\n钱包地址：" + low(addr) + "\n份额编号：" + String(entryId || "") + "\n时间：" + ts; }
  function cancelRefundText(addr, entryId, ts) { return "AiLGNS 撮合 LP · 取消退款继续拼车\n钱包地址：" + low(addr) + "\n份额编号：" + String(entryId || "") + "\n时间：" + ts; }
  function adminText(addr, action, ref, ts) { return "AiLGNS 撮合 LP · 管理确认\n操作钱包：" + low(addr) + "\n动作：" + String(action || "") + "\n单号：" + String(ref || "-") + "\n时间：" + ts; }

  function say(msg, kind, tx) {
    sayMsg = msg || ""; sayKind = kind || ""; sayTx = tx || "";
    var el = document.getElementById("lm-say");
    if (!el) return;
    if (!sayMsg) { el.hidden = true; el.innerHTML = ""; return; }
    el.hidden = false;
    el.className = "en-say" + (sayKind ? " " + sayKind : "");
    el.innerHTML = "<span>" + esc(sayMsg) + "</span>" +
      (sayTx ? ' <a class="en-txa" href="#/scan/' + esc(sayTx) + '">' + T("查看链上记录") + " →</a>" : "");
    if (kind === "bad" || kind === "ok") {
      try { var r = el.getBoundingClientRect(); if (r.top < 60 || r.bottom > window.innerHeight - 16) el.scrollIntoView({ behavior: "smooth", block: "center" }); } catch (e) {}
    }
  }

  // ---------- 1. 数据读取（含防 Cloudflare KV 边缘缓存回退保护） ----------
  function readCfgGuard() {
    try {
      var g = JSON.parse(localStorage.getItem(CFG_GUARD_KEY) || "null");
      if (g && g.cfg && g.savedAt && Date.now() - g.savedAt < 120000) return g;
    } catch (e) {}
    return null;
  }
  function saveCfgGuard(cfg, chain) {
    try { localStorage.setItem(CFG_GUARD_KEY, JSON.stringify({ cfg: cfg, chain: chain || null, savedAt: Date.now() })); } catch (e) {}
  }
  function applyGuardToApi(j) {
    var g = readCfgGuard();
    if (!g || !j || !j.cfg) return j;
    if ((Number(g.cfg.updatedAt) || 0) > (Number(j.cfg.updatedAt) || 0)) {
      j.cfg = Object.assign({}, j.cfg, g.cfg);
      j.open = Boolean(j.cfg.vault && !j.cfg.paused);
      if (g.chain) j.chain = g.chain;
    }
    return j;
  }

  function batchAprOf(bt, side) {
    var d = poolInfo && poolInfo.pools && bt && poolInfo.pools[bt.poolId];
    return d ? sideNetApr(d.apr, side || selSide) : (bt && bt.poolId === "glgns" ? 200 : 50);
  }
  function batchSideQuota(bt, side) {
    if (!bt) return { unlimited: true, expired: true, closeAt: 0, tgtAil: 0, remAil: 0, remTok: 0, remDai: 0, fillPct: 0, isFull: true, remTokW: 0n, sm: null };
    var sm = sideMeta(bt, side);
    var closeAt = batchCloseAt(bt);
    if (bt.unlimited !== false) {
      var exp = isBatchExpired(bt);
      var ailOnlyBlocked = Boolean(bt.ailOnly && side === "tokB");
      return {
        unlimited: true,
        expired: exp,
        ailOnlyBlocked: ailOnlyBlocked,
        closeAt: closeAt,
        tgtAil: 0,
        remAil: (exp || ailOnlyBlocked) ? 0 : Infinity,
        remTok: (exp || ailOnlyBlocked) ? 0 : Infinity,
        remDai: (exp || ailOnlyBlocked) ? 0 : Infinity,
        fillPct: side === "ail" ? (bt.ailFillPct || 0) : (bt.tokBFillPct || 0),
        isFull: exp || ailOnlyBlocked,
        remTokW: 0n,
        sm: sm
      };
    }
    var tgtAil = bt.targetAil > 0 ? bt.targetAil : (bt.ailTargetNum || 0);
    var remAil, remTok, remDai, fillPct, apiFull;
    if (side === "ail") {
      remAil = bt.ailRemainNum != null ? bt.ailRemainNum : Math.max(0, tgtAil - (bt.ailQueuedNum || 0));
      remTok = remAil;
      remDai = bt.ailRemainDai != null ? bt.ailRemainDai : Math.max(0, (bt.targetSideDai || 0) - (bt.ailQueuedDai || 0));
      fillPct = bt.ailFillPct || 0;
      apiFull = !!bt.ailFull;
    } else {
      remAil = bt.tokBRemainAilEq != null ? bt.tokBRemainAilEq : Math.max(0, tgtAil - (bt.tokBQueuedAilEq || 0));
      if (bt.tokBRemainNum != null) {
        remTok = bt.tokBRemainNum;
      } else {
        var pd = poolInfo && poolInfo.pools && poolInfo.pools[bt.poolId];
        var bPx = (sm && sm.px) || (pd && pd.bPx) || 0;
        var ailPx = (poolInfo && poolInfo.ailPx) || 900;
        var bTarget = (bt.tokBTargetNum > 0) ? bt.tokBTargetNum : (bPx > 0 ? (remAil * ailPx) / bPx : 0);
        remTok = Math.max(0, bTarget - (bt.tokBQueuedNum || 0));
      }
      remDai = bt.tokBRemainDai != null ? bt.tokBRemainDai : Math.max(0, (bt.targetSideDai || 0) - (bt.tokBQueuedDai || 0));
      fillPct = bt.tokBFillPct || 0;
      apiFull = !!bt.tokBFull;
    }
    var isFull = apiFull || (tgtAil > 0 && (remAil <= 0.0001 || remTok <= 0 || fillPct >= 100));
    if (isFull) { remAil = 0; remTok = 0; remDai = 0; fillPct = 100; }
    var cdp = capDpOf(sm);
    var remFloor = floorNum(remTok, cdp);
    var remTokW = remFloor > 0 ? parseDec(remFloor.toFixed(cdp), sm.dec) : 0n;
    return { unlimited: false, expired: false, closeAt: closeAt, tgtAil: tgtAil, remAil: remAil, remTok: remTok, remDai: remDai, fillPct: fillPct, isFull: isFull, remTokW: remTokW, sm: sm };
  }
  function priorityPoolOrder() {
    var p = apiData && apiData.cfg && apiData.cfg.matchPriority;
    return p === "apr_first" ? ["glgns", "lgns"] : ["lgns", "glgns"];
  }
  function poolPrioIdx(poolId) {
    var i = priorityPoolOrder().indexOf(poolId);
    return i >= 0 ? i : 9;
  }
  function openBatchesForCoin(coin) {
    var opens = openBatches();
    var side = coin === "ailgns" ? "ail" : "tokB";
    var list = coin === "ailgns" ? opens.slice() : opens.filter(function (b) { return b.poolId === coin; });
    list.sort(function (a, b) {
      var fa = batchSideQuota(a, side).isFull ? 1 : 0;
      var fb = batchSideQuota(b, side).isFull ? 1 : 0;
      if (fa !== fb) return fa - fb;
      var pd = poolPrioIdx(a.poolId) - poolPrioIdx(b.poolId);
      if (pd !== 0) return pd;
      return (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0);
    });
    return list;
  }
  function availBatchesForCoin(coin) {
    var side = coin === "ailgns" ? "ail" : "tokB";
    return openBatchesForCoin(coin).filter(function (b) { return !batchSideQuota(b, side).isFull; });
  }
  function pickCoin(coin, allowFull) {
    var avail = availBatchesForCoin(coin);
    var list = avail.length ? avail : (allowFull ? openBatchesForCoin(coin) : []);
    if (!list.length) return;
    selCoin = coin;
    selSide = coin === "ailgns" ? "ail" : "tokB";
    selBatchId = list[0].id;
  }
  function autoPickDefaultCoin() {
    var opens = openBatches();
    if (!opens.length) return;
    var cur = opens.find(function (b) { return b.id === selBatchId; });
    var curDraft = !!(cur && draft && draft.tx && draft.batchId === cur.id && draft.side === selSide && (!account || low(draft.by) === low(account)));
    if (selCoin && cur && (curDraft || !batchSideQuota(cur, selSide).isFull)) return;
    var baseOrder = ["ailgns"].concat(priorityPoolOrder());
    var cands = baseOrder.filter(function (c) { return availBatchesForCoin(c).length > 0; });
    if (!cands.length) {
      var anyC = baseOrder.filter(function (c) { return openBatchesForCoin(c).length > 0; });
      if (anyC.length) pickCoin(anyC[0], true);
      return;
    }
    var withBal = account ? cands.filter(function (c) { return (userBals[c] || 0n) > 0n; }) : [];
    var pool = withBal.length ? withBal : cands;
    pickCoin(pool[0]);
  }

  function loadApi() {
    var admRoute = isAdminRoute();
    var hdrs = {};
    if (admRoute) {
      syncAdminKey();
      if (adminKeyInput) hdrs["x-key"] = adminKeyInput;
    } else {
      adminKeyInput = "";
    }
    var qs = "?_t=" + Date.now() + (account ? "&a=" + account : "");
    return fetch("/api/lpmatch" + qs, { cache: "no-store", headers: hdrs })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (j && j.ok) {
          apiData = applyGuardToApi(j);
          if (admRoute) {
            if (apiData.isAdmin) {
              showAdminTab = true;
              tab = "admin";
            } else {
              showAdminTab = false;
              previewCustomer = false;
              if (modalState && (modalState.running || modalState.deploying)) return apiData;
              adminKeyInput = "";
              try { sessionStorage.removeItem(KEY_CACHE); localStorage.removeItem("fbKey"); } catch (e) {}
              if (A.isCurrent(pageId)) renderAdminLogin(pageId, "口令不对或已失效，请重新输入");
              return apiData;
            }
          } else {
            showAdminTab = false;
            previewCustomer = false;
            if (tab === "admin") tab = "match";
            try {
              sessionStorage.setItem(SWR_KEY, JSON.stringify({ at: Date.now(), a: account || "", api: apiData }));
            } catch (e) {}
          }
        }
        return apiData;
      }, function () { return apiData; });
  }

  function loadPools() {
    var hasEp = cachedEpoch.val > 0 && (Date.now() - cachedEpoch.at < 600000);
    var calls = [
      ["eth_call", [{ to: CLOCK, data: SEL.curEpoch }, "latest"]],
      ["eth_call", [{ to: PAIR_DAI, data: SEL.reserves }, "latest"]]
    ];
    POOLS.forEach(function (p) {
      calls.push(["eth_call", [{ to: p.pair, data: SEL.reserves }, "latest"]]);
      calls.push(["eth_call", [{ to: p.pair, data: SEL.totalSupply }, "latest"]]);
      calls.push(["eth_call", [{ to: GAUGE_REG, data: SEL.statusOf + u(p.pair) }, "latest"]]);
      calls.push(["eth_call", [{ to: GAUGE_HLT, data: SEL.hltLatest + u(p.pair) }, "latest"]]);
      calls.push(["eth_call", [{ to: GAUGE_MGR, data: SEL.totalActive + u(p.pair) }, "latest"]]);
      calls.push(["eth_call", [{ to: p.pair, data: SEL.bal + u(GAUGE_MGR) }, "latest"]]);
    });
    if (hasEp) {
      var ep0 = cachedEpoch.val;
      POOLS.forEach(function (p) {
        calls.push(["eth_call", [{ to: GAUGE_VOT, data: SEL.weightOf + u(ep0) + u(p.pair) }, "latest"]]);
        calls.push(["eth_call", [{ to: GAUGE_VOT, data: SEL.weightOf + u(Math.max(1, ep0 - 1)) + u(p.pair) }, "latest"]]);
      });
    }
    return A.rpcMany(calls).then(function (rs) {
      var epoch = Number(bi(rs[0]) || 11n);
      var rDai0 = bi(word(rs[1], 0)), rDai1 = bi(word(rs[1], 1));
      var ailPx = (rDai0 > 0n && rDai1 > 0n) ? (toNum(rDai1, 18) / toNum(rDai0, 18)) : 900;
      var wBase = 2 + POOLS.length * 6;
      var finish = function (ws) {
        cachedEpoch = { val: epoch, at: Date.now() };
        var map = {};
        POOLS.forEach(function (p, i) {
          var b = 2 + i * 6;
          var r0 = bi(word(rs[b], 0)), r1 = bi(word(rs[b], 1));
          var sup = bi(rs[b + 1]);
          var status = Number(bi(rs[b + 2]));
          var hlt = rs[b + 3] || "";
          var capBps = hlt.length >= 194 ? Number(bi(word(hlt, 2))) : 5000;
          var activeLp = bi(rs[b + 4]), gaugeLp = bi(rs[b + 5]);
          var wCur = Number(bi(ws[i * 2])), wPrev = Number(bi(ws[i * 2 + 1]));
          var weightBps = wCur > 0 ? wCur : wPrev;
          var aNum = toNum(r0, 18), bNum = toNum(r1, p.tokDec);
          var bPx = bNum > 0 ? (aNum * ailPx / bNum) : 0;
          var tvl = aNum * ailPx * 2;
          var stakedLp = activeLp > 0n ? activeLp : gaugeLp;
          var stakedTvl = sup > 0n ? tvl * Math.min(1, toNum(stakedLp, 18) / toNum(sup, 18)) : 0;
          var epochAil = (status === 1 && weightBps > 0 && capBps > 0) ? (EPOCH_BUDGET_AIL * (weightBps / 10000) * (capBps / 10000)) : 0;
          var apr = (epochAil > 0 && stakedTvl > 1000) ? ((epochAil * 52 * ailPx) / stakedTvl * 100) : 0;
          map[p.id] = { id: p.id, r0: r0, r1: r1, sup: sup, bPx: bPx, tvl: tvl, stakedTvl: stakedTvl, apr: apr, active: status === 1 };
        });
        poolInfo = { ailPx: ailPx, pools: map };
        try {
          sessionStorage.setItem(SWR_KEY + ":pool", JSON.stringify({
            at: Date.now(), ailPx: ailPx,
            pools: Object.keys(map).reduce(function (o, k) {
              o[k] = { id: map[k].id, bPx: map[k].bPx, tvl: map[k].tvl, stakedTvl: map[k].stakedTvl, apr: map[k].apr, active: map[k].active };
              return o;
            }, {})
          }));
        } catch (e) {}
        return poolInfo;
      };
      if (hasEp && epoch === cachedEpoch.val && rs.length >= wBase + POOLS.length * 2) {
        return finish(rs.slice(wBase));
      }
      var wCalls = [];
      POOLS.forEach(function (p) {
        wCalls.push(["eth_call", [{ to: GAUGE_VOT, data: SEL.weightOf + u(epoch) + u(p.pair) }, "latest"]]);
        wCalls.push(["eth_call", [{ to: GAUGE_VOT, data: SEL.weightOf + u(Math.max(1, epoch - 1)) + u(p.pair) }, "latest"]]);
      });
      return A.rpcMany(wCalls).then(finish);
    }, function () { return poolInfo; });
  }

  function loadUserBals() {
    if (!account) { userBals = { ailgns: 0n, glgns: 0n, lgns: 0n, dai: 0n }; return Promise.resolve(); }
    return A.rpcMany([
      ["eth_call", [{ to: AILGNS, data: SEL.bal + u(account) }, "latest"]],
      ["eth_call", [{ to: GLGNS,  data: SEL.bal + u(account) }, "latest"]],
      ["eth_call", [{ to: LGNS,   data: SEL.bal + u(account) }, "latest"]],
      ["eth_call", [{ to: DAI,    data: SEL.bal + u(account) }, "latest"]]
    ]).then(function (rs) {
      userBals = { ailgns: bi(rs[0]), glgns: bi(rs[1]), lgns: bi(rs[2]), dai: bi(rs[3]) };
    }, function () {});
  }

  function loadVaultTurbine() {
    var vault = apiData && apiData.cfg && apiData.cfg.vault;
    if (!vault || !showAdminTab) { vaultLocks = null; return Promise.resolve(); }
    return A.rpcMany([
      ["eth_call", [{ to: TURBINE, data: SEL.turbClaimed + u(vault) }, "latest"]],
      ["eth_call", [{ to: TURBINE, data: SEL.turbLocksOf + u(vault) }, "latest"]]
    ]).then(function (rs) {
      var waitAmt = bi(rs[0]);
      var hex = rs[1] || "", n = hex.length >= 130 ? Number(bi(word(hex, 1))) : 0, ids = [];
      for (var i = Math.max(0, n - 25); i < n; i++) ids.push(bi(word(hex, 2 + i)));
      var calls = ids.map(function (id) { return ["eth_call", [{ to: TURBINE, data: SEL.turbLockOf + u(id) }, "latest"]]; });
      if (waitAmt > 0n) calls.push(["eth_call", [{ to: TURBINE, data: SEL.turbQuote + u(waitAmt) }, "latest"]]);
      if (!calls.length) { vaultLocks = { waitAmt: waitAmt, readyIds: [], readyAmt: 0n, lockedAmt: 0n, lockedCount: 0, quote: null }; return; }
      return A.rpcMany(calls).then(function (lr) {
        var now = Math.floor(Date.now() / 1000), readyIds = [], readyAmt = 0n, lockedAmt = 0n, lockedCount = 0;
        for (var j = 0; j < ids.length; j++) {
          var h = lr[j] || ""; if (h.length < 258) continue;
          var amt = bi(word(h, 1)), at = Number(bi(word(h, 2))), done = bi(word(h, 3)) > 0n;
          if (done || amt <= 0n) continue;
          if (at <= now) { readyIds.push(ids[j]); readyAmt += amt; }
          else { lockedCount++; lockedAmt += amt; }
        }
        var q = null;
        if (waitAmt > 0n) {
          var qh = lr[ids.length] || "";
          if (qh.length >= 194) q = { buy: bi(word(qh, 0)), fee: bi(word(qh, 1)), total: bi(word(qh, 2)) };
        }
        vaultLocks = { waitAmt: waitAmt, readyIds: readyIds, readyAmt: readyAmt, lockedAmt: lockedAmt, lockedCount: lockedCount, quote: q };
      });
    }, function () { vaultLocks = null; });
  }

  function loadDomainVerify() {
    var cfg = apiData && apiData.cfg;
    if (!cfg || !cfg.vault || !A.verifyVaultDomain) { domainCheck = null; return Promise.resolve(); }
    return A.verifyVaultDomain(cfg.vault, cfg.vaultDomain || "").then(function (r) {
      domainCheck = r;
    }, function () {
      if (cfg.vaultDomain) domainCheck = { ok: false, mode: "rpc_err", vault: low(cfg.vault), domain: cfg.vaultDomain, reason: "链上域名核验节点超时，请稍后重试" };
    });
  }

  function refreshAll() {
    var curPid = pageId;
    var repaint = function () { if (A.isCurrent(curPid) && apiData) paintAll(); };
    // 非阻塞并发加载：API 一返回立即首屏渲染，不再苦等全部 5 轮 RPC 完成才出画面
    var pApi = loadApi().then(function () {
      if (!A.isCurrent(curPid) || !apiData) return;
      autoPickDefaultCoin();
      paintAll();
      // 涡轮与域名核验在后台静默补齐，绝不卡首屏
      loadVaultTurbine().then(repaint);
      loadDomainVerify().then(repaint);
    });
    var pPools = loadPools().then(repaint);
    var pBals = loadUserBals().then(function () {
      if (!A.isCurrent(curPid) || !apiData) return;
      autoPickDefaultCoin();
      paintAll();
    });
    return Promise.all([pApi, pPools, pBals]);
  }

  // ---------- 2. 辅助计算 ----------
  function batches() { return (apiData && apiData.batches) || []; }
  function openBatches() { return batches().filter(function (b) { return b.status === "open"; }); }
  function activeBatches() { return batches().filter(function (b) { return b.status === "active"; }); }
  function curBatch() { return openBatches().find(function (b) { return b.id === selBatchId; }) || openBatches()[0] || null; }
  function sideNetApr(officialApr, side) {
    var cfg = (apiData && apiData.cfg) || {};
    var bps = Number(cfg.recoupBps) || 350;
    var sideBps = side === "ail" ? (Number(cfg.ailSideBps) || 5000) : (Number(cfg.tokBSideBps) || 4000);
    return officialApr > 0 ? officialApr * (1 - bps / 10000) * (sideBps / 5000) : 0;
  }
  function sideMeta(bt, side) {
    var p = POOL_MAP[bt.poolId];
    if (side === "ail") return { addr: AILGNS, sym: "AiLGNS", dec: 18, dp: 4, balKey: "ailgns", px: (poolInfo && poolInfo.ailPx) || (apiData && apiData.chain && apiData.chain.ailPx) || 900 };
    return { addr: p.tokAddr, sym: p.tokSym, dec: p.tokDec, dp: p.tokDp, balKey: p.id, px: (poolInfo && poolInfo.pools[p.id] && poolInfo.pools[p.id].bPx) || (apiData && apiData.chain && (p.id === "lgns" ? apiData.chain.lgnsPx : apiData.chain.glgnsPx)) || 0 };
  }
  function compoundPct(netApr, days, settleDays) {
    if (!(netApr > 0 && days > 0)) return 0;
    var sd = Math.max(1, Number(settleDays) || 3);
    var r = (netApr / 100) * (sd / 365);
    return (Math.pow(1 + r, days / sd) - 1) * 100;
  }
  function highYieldGap() {
    var gApr = poolInfo && poolInfo.pools && poolInfo.pools.glgns ? sideNetApr(poolInfo.pools.glgns.apr, "tokB") : 0;
    var lApr = poolInfo && poolInfo.pools && poolInfo.pools.lgns ? sideNetApr(poolInfo.pools.lgns.apr, "tokB") : 0;
    return {
      show: Boolean(gApr > 0 && lApr > 0 && gApr > lApr * 1.2),
      gApr: gApr,
      lApr: lApr,
      mult: lApr > 0 ? (gApr / lApr) : 0,
      g30: (gApr * 30) / 365,
      hasOpenG: openBatchesForCoin("glgns").length > 0
    };
  }
  function estimateEntryYield(en, bt, now, horizonDays) {
    bt = bt || {};
    now = now || Date.now();
    var hDays = Number(horizonDays) || estDays || 365;
    var cfg = (apiData && apiData.cfg) || {};
    var pid = (bt && bt.poolId) || en.poolId || "lgns";
    var pd = poolInfo && poolInfo.pools && poolInfo.pools[pid];
    var ailPx = (poolInfo && poolInfo.ailPx) || (apiData && apiData.chain && apiData.chain.ailPx) || 0;
    var officialApr = pd ? pd.apr : 0;
    var netApr = sideNetApr(officialApr, en.side);
    var lockDays = Number(bt.lockDays) || Number(cfg.lockDays) || 30;
    var settleDays = Number(bt.settleEveryDays) || Number(cfg.settleEveryDays) || 3;
    var isLive = (en.status === "queued" || en.status === "active" || en.status === "exit_requested");

    var principalDai = 0, principalAilEq = 0;
    if ((en.status === "active" || en.status === "exit_requested") && pd && pd.sup > 0n && pd.r0 > 0n && bi(en.lpShares) > 0n && ailPx > 0) {
      principalAilEq = (toNum(bi(en.lpShares), 18) / toNum(pd.sup, 18)) * toNum(pd.r0, 18);
      principalDai = principalAilEq * ailPx;
    } else {
      var tokPx = en.side === "ail"
        ? ailPx
        : ((pd && pd.bPx) || (apiData && apiData.chain && (pid === "lgns" ? apiData.chain.lgnsPx : apiData.chain.glgnsPx)) || 0);
      var amt = Number(en.amtNum) || 0;
      principalDai = (tokPx > 0 && amt > 0) ? (amt * tokPx) : (Number(en.sideDaiAtJoin) || 0);
      principalAilEq = en.side === "ail" ? amt : (ailPx > 0 ? principalDai / ailPx : 0);
    }

    var ready = Boolean(ailPx > 0 && netApr > 0 && principalDai > 0);
    var dailyAil = ready ? (principalDai * (netApr / 100) / 365 / ailPx) : 0;
    var dailyDai = dailyAil * ailPx;
    var everySettleAil = dailyAil * settleDays;
    var everySettleDai = dailyDai * settleDays;
    var fullLockAil = dailyAil * lockDays;
    var fullLockDai = dailyDai * lockDays;
    var fullLockPct = netApr > 0 ? (netApr * lockDays) / 365 : 0;
    var yrSimpleAil = dailyAil * 365;
    var yrSimpleDai = yrSimpleAil * ailPx;
    var yrCompPct = compoundPct(netApr, 365, settleDays);
    var earnedAil = Number(en.earnedAil) || 0;
    var earnedDai = earnedAil * ailPx;

    var mode = "closed", remDays = 0, remainEstAil = 0, maturityAil = earnedAil, maturityDai = earnedDai;
    if (en.status === "queued") {
      mode = "queued";
      remDays = lockDays;
      remainEstAil = fullLockAil;
      maturityAil = fullLockAil;
      maturityDai = fullLockDai;
    } else if (en.status === "active" || en.status === "exit_requested") {
      if (bt.unlockAt > 0 && now < bt.unlockAt) {
        mode = "locking";
        remDays = Math.max(0, (bt.unlockAt - now) / 86400e3);
        remainEstAil = dailyAil * remDays;
        maturityAil = earnedAil + remainEstAil;
        maturityDai = maturityAil * ailPx;
      } else {
        mode = "renewing";
        remDays = 0;
        remainEstAil = fullLockAil;
        maturityAil = fullLockAil;
        maturityDai = fullLockDai;
      }
    }

    var hSimplePct = netApr > 0 ? (netApr * hDays) / 365 : 0;
    var hCompPct = compoundPct(netApr, hDays, settleDays);
    var hSimpleAil = 0, hSimpleDai = 0, hCompAil = 0, hCompDai = 0;
    if (hDays === lockDays && mode === "locking") {
      hSimpleAil = maturityAil;
      hSimpleDai = maturityDai;
      hCompAil = earnedAil + (principalAilEq * (compoundPct(netApr, remDays, settleDays) / 100));
      hCompDai = hCompAil * ailPx;
    } else {
      hSimpleAil = dailyAil * hDays;
      hSimpleDai = hSimpleAil * ailPx;
      hCompAil = principalAilEq * (hCompPct / 100);
      hCompDai = hCompAil * ailPx;
    }

    return {
      isLive: isLive,
      ready: ready,
      mode: mode,
      poolId: pid,
      poolName: (POOL_MAP[pid] && POOL_MAP[pid].name) || bt.poolName || "",
      ailPx: ailPx,
      officialApr: officialApr,
      netApr: netApr,
      lockDays: lockDays,
      settleDays: settleDays,
      remDays: remDays,
      principalDai: principalDai,
      principalAilEq: principalAilEq,
      dailyAil: dailyAil,
      everySettleAil: everySettleAil,
      everySettleDai: everySettleDai,
      fullLockAil: fullLockAil,
      fullLockDai: fullLockDai,
      fullLockPct: fullLockPct,
      yrSimpleAil: yrSimpleAil,
      yrSimpleDai: yrSimpleDai,
      yrCompPct: yrCompPct,
      hDays: hDays,
      hSimplePct: hSimplePct,
      hCompPct: hCompPct,
      hSimpleAil: hSimpleAil,
      hSimpleDai: hSimpleDai,
      hCompAil: hCompAil,
      hCompDai: hCompDai,
      earnedAil: earnedAil,
      earnedDai: earnedDai,
      remainEstAil: remainEstAil,
      maturityAil: maturityAil,
      maturityDai: maturityDai
    };
  }

  // ---------- 3. 通用链上与接口调用 ----------
  function ensureApprove(token, spender, need, label) {
    return A.rpc("eth_call", [{ to: token, data: SEL.allow + u(account) + u(spender) }, "latest"]).then(function (h) {
      if (bi(h) >= need) return;
      return K().send(token, SEL.approve + u(spender) + u(need), function (m) { say(m, ""); }, label).then(function () {
        var tries = 0;
        function waitSync() {
          return A.rpc("eth_call", [{ to: token, data: SEL.allow + u(account) + u(spender) }, "latest"]).then(function (h2) {
            if (bi(h2) >= need || ++tries >= 4) return;
            return new Promise(function (ok) { setTimeout(ok, 1000); }).then(waitSync);
          }, function () {});
        }
        return waitSync();
      });
    });
  }

  function signAdminPayload(action, ref, extra) {
    var body = Object.assign({ action: action, ref: ref || "-" }, extra || {});
    if (adminKeyInput) { body.key = adminKeyInput; return Promise.resolve(body); }
    var ts = Date.now();
    return K().ready().then(function () {
      account = low(K().account());
      say(T("请在钱包里签名确认本次管理操作（0 Gas，不花钱）…"), "");
      return A.wallets.ask(A.wallet.get(), { method: "personal_sign", params: [utf8hex(adminText(account, action, ref || "-", ts)), account] });
    }).then(function (sig) {
      body.adminAddr = account; body.ts = ts; body.sig = sig; return body;
    });
  }

  function postApi(body) {
    var hdrs = { "content-type": "application/json" };
    if (adminKeyInput) hdrs["x-key"] = adminKeyInput;
    return fetch("/api/lpmatch", { method: "POST", headers: hdrs, body: JSON.stringify(body) })
      .then(function (r) {
        return r.text().then(function (txt) {
          var j = null;
          try { j = JSON.parse(txt); } catch (e) {}
          if (!j || !j.ok) {
            throw new Error((j && j.error) || ("服务器返回异常（HTTP " + r.status + "），如链上交易已发出严禁重发，请点「一键核销」"));
          }
          return j;
        });
      });
  }

  // ---------- 4. 客户操作：三币任选拼车 / 领收益 / 到期申请或取消撤出 ----------
  function doJoin() {
    if (busy) return;
    var cfg = apiData && apiData.cfg, bt = curBatch();
    if (!cfg || !cfg.vault) { say(T("专户地址尚未绑定"), "bad"); return; }
    if (cfg.paused) { say(T("当前暂停新单接入"), "bad"); return; }
    if (!bt) { say(T("暂无开放拼车的期次"), "bad"); return; }

    var sm = sideMeta(bt, selSide);
    var q = batchSideQuota(bt, selSide);
    var isDraftResume = draft && draft.tx && draft.batchId === bt.id && draft.side === selSide && (!account || low(draft.by) === low(account));

    if (!isDraftResume) {
      if (q.expired || q.isFull) {
        say(q.ailOnlyBlocked
          ? ("🔥 " + T("本期仅开放单币 AiLGNS 通道，暂不接收") + " " + sm.sym + "，" + T("请切换 AiLGNS 参与拼车"))
          : q.expired
            ? ("⏰ " + T("本期拼车倒计时已截止，请等待专户统一发车或关注下一期"))
            : ("🚫 " + sm.sym + " " + T("已满额，不允许再转入该币种，请切换其它有额度的币种")), "bad");
        return;
      }
      var amtW = parseDec(amtStr, sm.dec);
      if (amtW <= 0n) { say(T("请输入你要投入的") + " " + sm.sym + " " + T("数量"), "bad"); return; }
      if (!q.unlimited && q.remTokW > 0n && amtW > q.remTokW) {
        say("🚫 " + T("超出本期最新剩余额度！当前最多还可转入") + " " + fmtFloor(q.remTok, dispDp(sm.sym, q.remTok)) + " " + sm.sym + "，" + T("已自动拦截防止多付款"), "bad");
        return;
      }
      var sideDai = sm.px > 0 ? toNum(amtW, sm.dec) * sm.px : 0;
      var minD = cfg.minEntryDai || 10;
      var effectiveMinDai = (!q.unlimited && q.remDai > 0) ? Math.min(minD, q.remDai) : minD;
      if (sideDai > 0 && sideDai < effectiveMinDai * 0.85) {
        say(T("单笔最低约") + " " + effectiveMinDai + " DAI " + T("等值（当前约") + " $" + fmtNum(sideDai, 2) + "）。", "bad");
        return;
      }
      if (account && amtW > (userBals[sm.balKey] || 0n)) {
        say(T("钱包里的") + " " + sm.sym + " " + T("余额不足。"), "bad");
        return;
      }
    }

    busy = true; paintBody();
    try { K().useMarket("ailgns"); } catch (e) {}
    K().ready().then(function () {
      account = low(K().account());
      if (draft.by && low(draft.by) !== account) { draft = {}; saveDraft(); }
      if (draft.tx && draft.batchId === bt.id && draft.side === selSide) return draft.tx;

      var amtW2 = parseDec(amtStr, sm.dec);
      return K().balance(sm.addr, account).then(function (bal) {
        if (BigInt(bal) < amtW2) throw new Error(T("钱包里的") + " " + sm.sym + " " + T("余额不足"));
        say(T("正在核验本期倒计时与官方专户…"), "");
        return Promise.all([
          loadApi(),
          A.verifyVaultDomain ? A.verifyVaultDomain(cfg.vault, cfg.vaultDomain || "") : Promise.resolve({ ok: true, mode: "addr_only", vault: low(cfg.vault), domain: "" })
        ]);
      }).then(function (arr) {
        var chk = arr[1];
        var freshBt = batches().find(function (x) { return x.id === bt.id; });
        if (!freshBt || freshBt.status !== "open") {
          throw new Error("🚫 " + T("本期已封车或已发车，已停止转账，请刷新选择新期次"));
        }
        if (isBatchExpired(freshBt)) {
          throw new Error("⏰ " + T("本期拼车倒计时已截止，已停止转账，请等待统一发车或关注下一期"));
        }
        var fq = batchSideQuota(freshBt, selSide);
        if (fq.ailOnlyBlocked) {
          throw new Error("🔥 " + T("本期仅开放单币 AiLGNS 通道，已自动拦截防止转入") + " " + sm.sym);
        }
        if (!fq.unlimited) {
          if (fq.isFull) {
            throw new Error("🚫 " + sm.sym + " " + T("已满额，不允许再转入该币种，请切换其它有额度的币种"));
          }
          var freshLimit = selSide === "ail" ? (fq.remAil + 1e-6) : (fq.remTok * 1.01);
          if (toNum(amtW2, sm.dec) > freshLimit) {
            throw new Error("🚫 " + T("超出本期最新剩余额度！当前最多还可转入") + " " + fmtFloor(fq.remTok, dispDp(sm.sym, fq.remTok)) + " " + sm.sym + "，" + T("已自动拦截防止多付款"));
          }
        }
        domainCheck = chk;
        if (!chk || !chk.ok || low(chk.vault) !== low(cfg.vault)) {
          throw new Error("🚫 " + T("安全拦截：") + ((chk && chk.reason) || T("官方域名与专户地址链上核验未通过，已停止转账")));
        }
        var dstLabel = chk.domain ? (chk.domain + " (" + cfg.vault + ")") : cfg.vault;
        say("✅ " + T("链上核验通过！请在钱包确认转入") + " " + amtStr + " " + sm.sym + " → " + dstLabel + "（" + T("请核对尾号") + " " + cfg.vault.slice(-4) + "）…", "");
        return K().send(sm.addr, SEL.transfer + u(cfg.vault) + u(amtW2), function (m) { say(m, ""); }, T("拼车转入") + " " + sm.sym);
      }).then(function (tx) {
        var txh = (tx && (tx.transactionHash || (typeof tx === "string" ? tx : ""))) || "";
        if (!/^0x[0-9a-fA-F]{64}$/.test(txh)) throw new Error(T("未获取到链上交易哈希，请到账本核对后重试"));
        draft = { by: account, batchId: bt.id, side: selSide, tx: txh };
        saveDraft();
        return txh;
      });
    }).then(function (txh) {
      say(T("转账已上链，正在核验回执并记入本期拼车…"), "");
      return postApi({ action: "join", a: account, batchId: bt.id, side: selSide, tx: txh }).then(function (res) {
        draft = {}; saveDraft(); amtStr = ""; busy = false;
        var estJoin = res && res.entry ? estimateEntryYield(res.entry, (res.batch || bt)) : null;
        var estMsg = (estJoin && estJoin.ready)
          ? (" · " + T("按实时净年化 " + estJoin.netApr.toFixed(1) + "%") + "，" + T("满 " + estJoin.lockDays + " 天预计可分约") + " +" + fmtAilEst(estJoin.maturityAil) + " AiLGNS（≈" + fmtUsdEst(estJoin.maturityDai) + "）")
          : "";
        tab = "mine";
        if (A.trackConv) A.trackConv("conv_lpmatch");
        say("🎉 " + T("已成功加入") + " " + (selCoin === "ailgns" ? T("LP 智能拼车！系统已自动为你优先配池，倒计时结束后统一发车并站内信通知你。") : (batchLabel(bt) + "！" + T("倒计时结束后专户将统一发车并站内信通知你。"))) + estMsg, "ok", txh);
        return refreshAll();
      });
    }).catch(function (e) {
      busy = false; say(K().niceError(e), "bad"); paintAll();
    });
  }

  function doSyncMyTransfers() {
    if (busy) return;
    if (!account) {
      try { K().useMarket("ailgns"); } catch (e) {}
      K().connect().then(function (a) { account = low(a); return doSyncMyTransfers(); }, function (e) { say(K().niceError(e), "bad"); });
      return;
    }
    busy = true;
    say("🔄 " + T("正在扫描链上向官方专户的转账记录…"), "");
    paintBody();
    postApi({ action: "sync_user", a: account }).then(function (res) {
      busy = false;
      var n = (res && Number(res.imported)) || 0;
      say(n > 0
        ? ("✅ " + T("已同步") + " " + n + " " + T("笔链上转账到你的份额"))
        : ("✅ " + T("链上记录已全部同步，暂无漏单")), "ok");
      return refreshAll();
    }).catch(function (e) {
      busy = false; say(K().niceError(e), "bad"); paintBody();
    });
  }

  function blockedInfoOf(addr) {
    var m = apiData && apiData.blacklistMap;
    return (m && addr) ? (m[low(addr)] || null) : null;
  }
  function myBlockedInfo() {
    return (apiData && apiData.myBlocked) || null;
  }

  function doRequestClaim(maxAmt) {
    if (myBlockedInfo()) { say("🛡️ " + T("防盗冻结保护中：已暂停向此钱包打款，真实失主请提交反馈工单核实。"), "bad"); return; }
    if (busy || !(maxAmt > 0)) return;
    var amtS = maxAmt.toFixed(6).replace(/\.?0+$/, "");
    busy = true; paintBody();
    try { K().useMarket("ailgns"); } catch (e) {}
    K().ready().then(function () {
      account = low(K().account());
      var ts = Date.now();
      say(T("请在钱包签名申请领取") + " " + amtS + " AiLGNS（0 Gas，不花钱）…", "");
      return A.wallets.ask(A.wallet.get(), { method: "personal_sign", params: [utf8hex(claimText(account, amtS, ts)), account] })
        .then(function (sig) { return postApi({ action: "request_claim", a: account, amt: amtS, ts: ts, sig: sig }); });
    }).then(function () {
      busy = false;
      say("✅ " + T("领取申请已提交（") + amtS + " AiLGNS），专户统一打款后会通知你。", "ok");
      return refreshAll();
    }).catch(function (e) {
      busy = false; say(K().niceError(e), "bad"); paintBody();
    });
  }

  function doReinvestClaim(maxAmt) {
    if (myBlockedInfo()) { say("🛡️ " + T("防盗冻结保护中：已暂停操作，真实失主请提交反馈工单核实。"), "bad"); return; }
    if (busy || !(maxAmt >= 0.001)) return;
    var amtS = maxAmt.toFixed(6).replace(/\.?0+$/, "");
    busy = true; paintBody();
    try { K().useMarket("ailgns"); } catch (e) {}
    K().ready().then(function () {
      account = low(K().account());
      var ts = Date.now();
      say(T("请在钱包签名 0 Gas 将") + " " + amtS + " AiLGNS " + T("复投进当前拼车期次（不花钱）…"), "");
      return A.wallets.ask(A.wallet.get(), { method: "personal_sign", params: [utf8hex(reinvestText(account, amtS, ts)), account] })
        .then(function (sig) { return postApi({ action: "reinvest_claim", a: account, amt: amtS, ts: ts, sig: sig }); });
    }).then(function () {
      busy = false;
      say("🔁 " + T("已 0 Gas 复投") + " " + amtS + " AiLGNS " + T("进当前拼车期次，复利滚雪球已启动！"), "ok");
      return refreshAll();
    }).catch(function (e) {
      busy = false; say(K().niceError(e), "bad"); paintBody();
    });
  }

  function doExitToggle(entryId, cancel) {
    if (myBlockedInfo()) { say("🛡️ " + T("防盗冻结保护中：已暂停撤出操作，真实失主请提交反馈工单核实。"), "bad"); return; }
    if (busy) return;
    busy = true; paintBody();
    try { K().useMarket("ailgns"); } catch (e) {}
    K().ready().then(function () {
      account = low(K().account());
      var ts = Date.now();
      say(cancel ? T("请在钱包签名取消撤出并继续自动续期（0 Gas）…") : T("请在钱包签名排入下次 3 天结算日统一撤出（0 Gas）…"), "");
      var txt = (cancel ? cancelExitText : exitText)(account, entryId, ts);
      return A.wallets.ask(A.wallet.get(), { method: "personal_sign", params: [utf8hex(txt), account] })
        .then(function (sig) { return postApi({ action: cancel ? "cancel_exit" : "request_exit", a: account, entryId: entryId, ts: ts, sig: sig }); });
    }).then(function () {
      busy = false;
      say(cancel ? "✅ " + T("已取消撤出，继续原地自动续期吃息（0 POL 损耗）。") : "✅ " + T("已排入下一次 3 天统一撤出日，届时拆池退回原单币。"), "ok");
      return refreshAll();
    }).catch(function (e) {
      busy = false; say(K().niceError(e), "bad"); paintBody();
    });
  }

  function doRefundToggle(entryId, cancel) {
    if (myBlockedInfo()) { say("🛡️ " + T("防盗冻结保护中：已暂停退款操作，防止资产落入黑客手中！"), "bad"); return; }
    if (busy || !entryId) return;
    busy = true; paintBody();
    try { K().useMarket("ailgns"); } catch (e) {}
    K().ready().then(function () {
      account = low(K().account());
      var ts = Date.now();
      say(cancel ? T("请在钱包签名撤销退款并恢复继续拼车（0 Gas，不花钱）…") : T("请在钱包签名申请发车前原路退回（0 Gas，不花钱）…"), "");
      var txt = (cancel ? cancelRefundText : refundReqText)(account, entryId, ts);
      return A.wallets.ask(A.wallet.get(), { method: "personal_sign", params: [utf8hex(txt), account] })
        .then(function (sig) { return postApi({ action: cancel ? "cancel_refund" : "request_refund", a: account, entryId: entryId, ts: ts, sig: sig }); });
    }).then(function () {
      busy = false;
      closeModal(false);
      say(cancel ? "✅ " + T("已撤销退款，该笔份额已恢复正常排队拼车！") : "✅ " + T("已登记发车前退回！该笔资金已锁定不参与发车，专户打款前随时可点「撤销退款」恢复拼车。"), "ok");
      return refreshAll();
    }).catch(function (e) {
      busy = false; closeModal(false); say(K().niceError(e), "bad"); paintBody();
    });
  }

  function closeModal(releaseLock) {
    var st = modalState;
    modalState = null;
    var el = document.getElementById("lm-modal");
    if (el) { el.classList.remove("lm-m-open"); el.hidden = true; el.innerHTML = ""; }
    if (releaseLock && st && st.kind === "admin_audit" && st.lockToken && st.entry && st.entry.id) {
      signAdminPayload("release_refund_lock", st.entry.id, { entryId: st.entry.id, lockToken: st.lockToken })
        .then(postApi)
        .catch(function () {});
    }
  }
  function setBatchLog(msg) {
    if (modalState && modalState.kind === "admin_batch_refund") modalState.runLog = msg;
    var el = document.getElementById("lm-br-log");
    if (el) el.textContent = msg;
    else if (modalState) paintModal();
  }

  function openCustRefundModal(entryId, cancel) {
    if (myBlockedInfo()) { say("🛡️ " + T("防盗冻结保护中：已暂停自助退款与撤销操作，真实失主请前往「反馈工单」联系人工核实。"), "bad"); return; }
    if (busy || !entryId) return;
    var myE = (apiData && apiData.myEntries) || [];
    var en = myE.find(function (x) { return x.id === entryId; });
    if (!en) return;
    if (cancel && en.refundLocked) {
      say("🔒 " + T("专户正在核验打款退币中，暂不可撤销退款，请稍候刷新查收。"), "bad");
      return;
    }
    modalState = { kind: cancel ? "cust_cancel" : "cust_refund", entry: en, confirmed: false };
    paintModal();
  }

  function openAdminCancelModal(en) {
    if (busy || !en) return;
    if (blockedInfoOf(en.user)) {
      say("🚨 " + T("该地址已在防盗黑名单中，已禁止直接操作退款状态！"), "bad");
      return;
    }
    modalState = { kind: "admin_cancel", entry: en, confirmed: false };
    paintModal();
  }

  function openAdminBlacklistModal(addr, defaultReason, defaultTicket, defaultKind) {
    if (busy) return;
    var a = low(addr || "");
    modalState = {
      kind: "admin_blacklist",
      addr: a,
      reason: defaultReason || T("钱包被盗，防盗冻结严禁原路退款给黑客"),
      ticketId: defaultTicket || "",
      blKind: defaultKind === "hacker" ? "hacker" : "stolen"
    };
    paintModal();
  }

  function doAddBlacklist(addr, reason, ticketId, kind) {
    if (busy) return;
    var a = low(String(addr || "").trim());
    if (!/^0x[0-9a-f]{40}$/.test(a)) { say(T("请填入正确的 0x 开头 42 位钱包地址"), "bad"); return; }
    var r = String(reason || "").trim() || T("钱包被盗，防盗冻结严禁原路退款给黑客");
    var tk = String(ticketId || "").trim().replace(/^#/, "");
    var kd = kind === "hacker" ? "hacker" : "stolen";
    busy = true;
    if (modalState) paintModal(); else paintBody();
    signAdminPayload("add_blacklist", a.slice(0, 12), { addr: a, reason: r, ticketId: tk, kind: kd })
      .then(postApi)
      .then(function (res) {
        busy = false;
        closeModal(false);
        var aff = (res && Number(res.affectedCount)) || 0;
        say("🛡️ " + T("已拉入防盗黑名单并全局冻结退款/打款：") + A.short(a) + (aff > 0 ? ("（" + T("已同步拦截") + " " + aff + " " + T("笔份额") + "）") : ""), "ok");
        return refreshAll();
      }).catch(function (e) {
        busy = false;
        say(K().niceError(e), "bad");
        if (modalState) paintModal(); else paintBody();
      });
  }

  function doRemoveBlacklist(addr) {
    if (busy) return;
    var a = low(String(addr || "").trim());
    if (!/^0x[0-9a-f]{40}$/.test(a)) return;
    busy = true; paintBody();
    signAdminPayload("remove_blacklist", a.slice(0, 12), { addr: a })
      .then(postApi)
      .then(function (res) {
        busy = false;
        say("🔓 " + T("已从动态黑名单移除：") + A.short(a) + (res && res.stillStatic ? ("（" + T("注：该地址仍受代码内置永久黑名单保护") + "）") : ""), "ok");
        return refreshAll();
      }).catch(function (e) {
        busy = false; say(K().niceError(e), "bad"); paintBody();
      });
  }

  function doAdminCancelRefund(en) {
    if (busy || !en) return;
    busy = true; paintModal();
    signAdminPayload("admin_cancel_refund", en.id, { entryId: en.id })
      .then(postApi)
      .then(function () {
        busy = false;
        closeModal(false);
        say("✅ " + T("已链上核验无退币并撤销退款，该份额已恢复排队拼车！"), "ok");
        return refreshAll();
      }).catch(function (e) {
        busy = false;
        closeModal(false);
        say(K().niceError(e), "bad");
        paintBody();
      });
  }

  function openAdminSafeRefundModal(it) {
    if (!it || !it.addr) return;
    modalState = {
      kind: "admin_safe_refund",
      addr: it.addr,
      safeRefundTo: it.safeRefundTo || "",
      safeRefundTicket: it.safeRefundTicket || "",
      safeRefundNote: it.safeRefundNote || ""
    };
    paintModal();
  }

  function doSetSafeRefund(addr, safeRefundTo, ticketId, note) {
    if (busy) return;
    var a = low(String(addr || "").trim());
    var to = low(String(safeRefundTo || "").trim());
    if (!/^0x[0-9a-f]{40}$/.test(a)) { say(T("原被盗钱包地址格式错误"), "bad"); return; }
    if (to && !/^0x[0-9a-f]{40}$/.test(to)) { say(T("请填入正确的 0x 开头 42 位安全新退款地址"), "bad"); return; }
    if (to && to === a) { say(T("安全新退款地址不能与原被盗地址相同"), "bad"); return; }
    var tk = String(ticketId || "").trim().replace(/^#/, "");
    var nt = String(note || "").trim();
    busy = true;
    if (modalState) paintModal(); else paintBody();
    signAdminPayload("set_safe_refund", a.slice(0, 12), { addr: a, safeRefundTo: to, safeRefundTicket: tk, safeRefundNote: nt })
      .then(postApi)
      .then(function () {
        busy = false;
        closeModal(false);
        say(to
          ? ("✅ " + T("已登记核实安全新退款地址：") + A.short(a) + " → " + A.short(to) + (tk ? ("（#" + tk + "）") : ""))
          : ("🔒 " + T("已清除改派退款地址，恢复冻结禁退")), "ok");
        return refreshAll();
      }).catch(function (e) {
        busy = false;
        say(K().niceError(e), "bad");
        if (modalState) paintModal(); else paintBody();
      });
  }

  function openAdminRefundAudit(en) {
    if (busy || !en) return;
    var blk = blockedInfoOf(en.user);
    var canSafeRedir = Boolean(blk && blk.kind === "stolen" && blk.safeRefundTo && /^0x[0-9a-f]{40}$/i.test(blk.safeRefundTo) && low(blk.safeRefundTo) !== low(en.user));
    if (blk && !canSafeRedir) {
      say("🚨 " + T("防盗黑名单硬拦截：该地址已冻结（") + blk.reason + T("），严禁向黑客原路退币！请核实失主工单并先登记安全新退款地址。"), "bad");
      return;
    }
    var cfg = apiData && apiData.cfg;
    if (!cfg || !cfg.vault) return;
    modalState = { kind: "admin_audit", entry: en, loading: true, err: "", res: null, lockToken: "", c1: false, c2: false, c3: false, manualTx: "" };
    paintModal();
    signAdminPayload("precheck_refund", en.id, { entryId: en.id })
      .then(postApi)
      .then(function (res) {
        if (!modalState || modalState.kind !== "admin_audit" || !modalState.entry || modalState.entry.id !== en.id) return;
        modalState.loading = false;
        modalState.res = res;
        modalState.lockToken = (res && res.lockToken) || "";
        paintModal();
      }).catch(function (e) {
        if (!modalState || modalState.kind !== "admin_audit") return;
        modalState.loading = false;
        modalState.err = K().niceError(e);
        paintModal();
      });
  }

  function doAdminBindRefundTx(en, txHash, lockToken) {
    if (busy || !en) return;
    var txh = String(txHash || "").trim();
    if (!/^0x[0-9a-fA-F]{64}$/.test(txh)) {
      say(T("请填入正确的 0x 开头 66 位退币交易哈希"), "bad");
      return;
    }
    busy = true; paintModal();
    signAdminPayload("refund_entry", en.id, { entryId: en.id, refundTx: txh, lockToken: lockToken || "" })
      .then(postApi)
      .then(function () {
        delete refundDraft[en.id];
        saveRefundDraft();
        busy = false;
        closeModal(false);
        say("↩️ " + T("已严格核验链上退币回执并写入永久防重账本！"), "ok", txh);
        return refreshAll();
      }).catch(function (e) {
        busy = false;
        say(K().niceError(e), "bad");
        paintModal();
      });
  }

  function doAdminSendRefund(audit, lockToken) {
    if (busy || !audit || !audit.entry || !audit.cap) return;
    var cfg = apiData && apiData.cfg;
    if (!cfg || !cfg.vault) return;
    var en = audit.entry;
    var destAddr = low(en.refundTo || en.user);
    var isRedir = Boolean(en.isRedirected && destAddr !== low(en.user));
    var origBlk = blockedInfoOf(en.user);
    if (origBlk && !isRedir) {
      say("🚨 " + T("防盗黑名单硬拦截：严禁向被盗/黑客地址发送退币！"), "bad");
      return;
    }
    if (blockedInfoOf(destAddr)) {
      say("🚨 " + T("防盗黑名单硬拦截：目标收款地址也在黑名单中，严禁发币！"), "bad");
      return;
    }
    var existingDraft = refundDraft[en.id];
    if (existingDraft && /^0x[0-9a-fA-F]{64}$/.test(existingDraft.tx || "")) {
      doAdminBindRefundTx(en, existingDraft.tx, lockToken);
      return;
    }
    var reqW = BigInt(en.amtWei || "0");
    var maxW = BigInt(audit.cap.maxRefundableWei || "0");
    if (reqW <= 0n || reqW > maxW) {
      say("🚫 " + T("安全拦截：退币数量超过链上实收可退上限，已阻止发币！"), "bad");
      return;
    }
    busy = true; paintModal();
    try { K().useMarket("ailgns"); } catch (e) {}
    K().ready().then(function () {
      account = low(K().account());
      if (account !== low(cfg.vault)) throw new Error(T("请先切换钱包为专户地址") + "（" + A.short(cfg.vault) + "）");
      say((isRedir ? T("正在改派退回至核实安全新地址") : T("正在原路退回")) + " " + en.amtNum + " " + en.tokenSym + " → " + A.short(destAddr) + "（" + T("尾号") + " " + destAddr.slice(-4) + "）…", "");
      return K().send(en.tokenAddr, SEL.transfer + u(destAddr) + u(reqW), function (m) { say(m, ""); }, isRedir ? T("改派退回至核实新地址") : T("原路退回拼车单币"));
    }).then(function (tx) {
      var txh = (tx && (tx.transactionHash || (typeof tx === "string" ? tx : ""))) || "";
      if (!/^0x[0-9a-fA-F]{64}$/.test(txh)) throw new Error(T("未获取到链上交易哈希，请到账本确认后用手动核销绑定，切勿重复发币！"));
      refundDraft[en.id] = { tx: txh, amt: en.amtNum, sym: en.tokenSym, user: destAddr, at: Date.now() };
      saveRefundDraft();
      return signAdminPayload("refund_entry", en.id, { entryId: en.id, refundTx: txh, lockToken: lockToken || "" })
        .then(postApi)
        .then(function () { return txh; });
    }).then(function (txh) {
      delete refundDraft[en.id];
      saveRefundDraft();
      busy = false;
      closeModal(false);
      say("↩️ " + (isRedir ? T("已安全退回至核实新地址并写入永久防重账本！") : T("已原路退回并写入永久防重账本！")), "ok", txh);
      return refreshAll();
    }).catch(function (e) {
      busy = false;
      say(K().niceError(e), "bad");
      paintModal();
    });
  }

  // ---------- 4.5 一键批量退款（全量链上核验 + 零托管批量合约部署 + 精确授权打包发送 + 断网防重草稿恢复） ----------
  function doDeployBatchSender() {
    if (busy) return;
    var cfg = apiData && apiData.cfg;
    var bytecode = apiData && apiData.batchTransferBytecode;
    if (!cfg || !cfg.vault) { say(T("请先绑定专户地址"), "bad"); return; }
    if (!bytecode || !/^0x[0-9a-fA-F]{100,}$/.test(bytecode)) { say(T("缺少批量合约字节码，请先刷新页面"), "bad"); return; }
    busy = true;
    if (modalState && modalState.kind === "admin_batch_refund") {
      modalState.deploying = true;
      modalState.runLog = "🚀 正在估算 Gas 并唤起钱包部署零托管批量发送合约（约 0.004 DAI Gas，仅首次需要）…";
      paintModal();
    } else {
      paintBody();
    }
    try { K().useMarket("ailgns"); } catch (e) {}
    K().ready().then(function () {
      account = low(K().account());
      var eth = A.wallet.get();
      return A.wallet.rpcOn("anubis", "eth_estimateGas", [{ from: account, data: bytecode }])
        .then(function (g) { return "0x" + (BigInt(g) * 13n / 10n).toString(16); }, function () { return "0x7a120"; })
        .then(function (gasHex) {
          if (modalState && modalState.kind === "admin_batch_refund") {
            modalState.runLog = "🔒 请在钱包确认部署零托管 AilgnsBatchTransfer 合约（无管理员、不存币，仅首次需要）…";
            paintModal();
          }
          return A.wallets.ask(eth, { method: "eth_sendTransaction", params: [{ from: account, data: bytecode, gas: gasHex }] });
        });
    }).then(function (txh) {
      if (modalState && modalState.kind === "admin_batch_refund") {
        modalState.runLog = "⏳ 部署交易已广播（" + String(txh).slice(0, 12) + "…），等待链上确认并核验字节码…";
        paintModal();
      }
      return A.wallet.waitOn("anubis", txh);
    }).then(function (rc) {
      var cAddr = low(rc && rc.contractAddress || "");
      if (!/^0x[0-9a-f]{40}$/.test(cAddr)) throw new Error("未获取到新合约地址，请到账本查部署交易后重试");
      return signAdminPayload("set_batch_sender", cAddr.slice(0, 12), { addr: cAddr })
        .then(postApi)
        .then(function (res) { return { addr: cAddr, res: res }; });
    }).then(function (r) {
      if (apiData && apiData.cfg) apiData.cfg.batchSender = r.addr;
      busy = false;
      if (modalState && modalState.kind === "admin_batch_refund") {
        modalState.deploying = false;
        modalState.mode = "pack";
        modalState.runLog = "✅ 零托管批量发送合约已部署并逐字节校验绑定：" + r.addr + "（现在可直接一键打包批量退款！）";
        paintModal();
      }
      say("⚡ " + T("零托管批量发送合约已部署并绑定：") + A.short(r.addr), "ok");
    }).catch(function (e) {
      busy = false;
      var msg = K().niceError(e);
      if (modalState && modalState.kind === "admin_batch_refund") {
        modalState.deploying = false;
        modalState.runLog = "❌ 部署未完成：" + msg;
        paintModal();
      }
      say(msg, "bad");
    });
  }

  function doSettleBatchDraft(draftIdx) {
    if (busy) return;
    var dr = batchRfDrafts[draftIdx];
    if (!dr || !/^0x[0-9a-fA-F]{64}$/.test(dr.refundTx || "") || !Array.isArray(dr.entryIds) || !dr.entryIds.length) return;
    busy = true;
    if (modalState) paintModal(); else paintBody();
    signAdminPayload("batch_refund_entries", dr.refundTx.slice(0, 12), {
      refundTx: dr.refundTx,
      entryIds: dr.entryIds,
      lockToken: dr.lockToken || ""
    }).then(postApi).then(function (res) {
      batchRfDrafts.splice(draftIdx, 1);
      saveBatchRfDrafts();
      busy = false;
      var n = (res && Number(res.settledCount)) || 0;
      var dup = (res && Number(res.alreadySettledCount)) || 0;
      say("✅ " + T("已核销历史已广播批量退币交易：新核销") + " " + n + " " + T("笔") + (dup ? ("（" + dup + " " + T("笔此前已核销") + "）") : "") + "！", "ok", dr.refundTx);
      return refreshAll().then(function () { if (modalState) paintModal(); });
    }).catch(function (e) {
      busy = false;
      say(K().niceError(e), "bad");
      if (modalState) paintModal(); else paintBody();
    });
  }

  function loadBatchVaultBalances() {
    var cfg = apiData && apiData.cfg;
    if (!cfg || !cfg.vault) return Promise.resolve(null);
    var v = cfg.vault;
    return Promise.all([
      K().read(AILGNS, SEL.bal + u(v)).then(bi).catch(function () { return 0n; }),
      K().read(LGNS, SEL.bal + u(v)).then(bi).catch(function () { return 0n; }),
      K().read(GLGNS, SEL.bal + u(v)).then(bi).catch(function () { return 0n; }),
      A.wallet.rpcOn("anubis", "eth_getBalance", [v, "latest"]).then(bi).catch(function () { return 0n; })
    ]).then(function (arr) {
      var out = {};
      out[low(AILGNS)] = { sym: "AiLGNS", dec: 18, wei: arr[0] };
      out[low(LGNS)]   = { sym: "LGNS",   dec: 9,  wei: arr[1] };
      out[low(GLGNS)]  = { sym: "gLGNS",  dec: 18, wei: arr[2] };
      out.gasDai = arr[3];
      return out;
    }).catch(function () { return null; });
  }

  function openAdminHoldModal(en) {
    if (busy || !en) return;
    var dh = en.disputeHold || null;
    modalState = {
      kind: "admin_hold",
      entry: en,
      category: (dh && dh.category) || (blockedInfoOf(en.user) ? "stolen_dispute" : "ticket_dispute"),
      ticketId: (dh && dh.ticketId) || "",
      reason: (dh && dh.reason) || ""
    };
    paintModal();
  }

  function doSetRefundHold(entryId, hold, category, reason, ticketId) {
    if (busy || !entryId) return;
    busy = true;
    if (modalState) paintModal(); else paintBody();
    signAdminPayload("set_refund_hold", entryId, {
      entryId: entryId,
      hold: !!hold,
      category: category || "other_hold",
      reason: String(reason || "").trim(),
      ticketId: String(ticketId || "").trim().replace(/^#/, "")
    }).then(postApi).then(function () {
      busy = false;
      closeModal(false);
      say(hold ? "⏸ 已移入「争议暂缓区」：该笔订单已锁死暂不退，不会进入批量退款！" : "✅ 已核实解除暂缓：该笔订单已恢复至正常待退清单。", "ok");
      return refreshAll();
    }).catch(function (e) {
      busy = false;
      say(K().niceError(e), "bad");
      if (modalState) paintModal(); else paintBody();
    });
  }

  function openAdminBatchRefundModal() {
    if (busy) return;
    var cfg = apiData && apiData.cfg;
    if (!cfg || !cfg.vault) { say(T("请先绑定专户地址"), "bad"); return; }
    var allE = (apiData && apiData.allEntries) || [];
    var allPend = allE.filter(function (e) { return e && e.status === "refund_requested"; });
    var heldCount = allPend.filter(function (e) { return !!e.disputeHold; }).length;
    var pend = allPend.filter(function (e) { return !e.disputeHold; });
    if (!pend.length) { say(heldCount ? ("当前全部 " + heldCount + " 笔待退单均已标为争议暂缓，无可直接批量退回订单") : T("当前没有待退回的拼车份额"), "ok"); return; }

    var items = pend.map(function (en, idx) {
      var blk = blockedInfoOf(en.user);
      var hasSafe = Boolean(blk && blk.kind === "stolen" && blk.safeRefundTo && /^0x[0-9a-f]{40}$/i.test(blk.safeRefundTo) && low(blk.safeRefundTo) !== low(en.user));
      return {
        idx: idx + 1,
        entry: en,
        id: en.id,
        batchId: en.batchId,
        user: low(en.user),
        dest: hasSafe ? low(blk.safeRefundTo) : low(en.user),
        isRedirected: hasSafe,
        redirectTicket: hasSafe ? (blk.safeRefundTicket || blk.ticketId || "") : "",
        tokenAddr: low(en.tokenAddr),
        tokenSym: en.tokenSym,
        tokenDec: Number(en.tokenDec) || 18,
        amtWei: String(en.amtWei || "0"),
        amtNum: en.amtNum,
        scanState: "pending", // pending | ok | blocked
        is7702: false,
        delegate7702: "",
        err: "",
        selected: false,
        runState: "idle", // idle | sending | done | fail
        runTx: "",
        runErr: ""
      };
    });

    var scanId = Date.now();
    modalState = {
      kind: "admin_batch_refund",
      scanId: scanId,
      heldCount: heldCount,
      phase: "scanning", // scanning | ready | running | done
      items: items,
      doneScan: 0,
      totalScan: items.length,
      mode: (cfg.batchSender && /^0x[0-9a-f]{40}$/i.test(cfg.batchSender)) ? "pack" : "pack",
      tokenFilter: "ALL",
      confirm1: false,
      confirm2: false,
      running: false,
      paused: false,
      deploying: false,
      runLog: "🔍 正在并发直连链上核验全部 " + items.length + " 笔待退单（实收、黑名单、改派新地址、EIP-7702 与专户流水）…",
      curBatchIdx: 0,
      totalBatches: 0,
      doneCount: 0,
      failCount: 0,
      vaultBals: null
    };
    paintModal();

    loadBatchVaultBalances().then(function (vb) {
      if (modalState && modalState.kind === "admin_batch_refund" && modalState.scanId === scanId) {
        modalState.vaultBals = vb;
        paintModal();
      }
    });

    // 极速批量核验：每 12 笔合为 1 次后端批量 RPC+KV 核验（2 并发波次，87 笔仅需 ~8 次请求 ≈ 6–10 秒）
    function runScanList(targetList) {
      var list = targetList || items;
      modalState.phase = "scanning";
      modalState.doneScan = 0;
      modalState.totalScan = list.length;
      list.forEach(function (x) { x.scanState = "pending"; x.err = ""; });
      paintModal();

      var byId = {};
      list.forEach(function (x) { byId[x.id] = x; });
      var chunks = [];
      for (var i = 0; i < list.length; i += 30) chunks.push(list.slice(i, i + 30));
      var cIdx = 0;

      function scanChunk(chunk, attempt) {
        attempt = attempt || 0;
        var ids = chunk.map(function (x) { return x.id; });
        return signAdminPayload("batch_precheck_refund", "S" + ids.length + "-" + ids[0].slice(-4), { entryIds: ids })
          .then(postApi)
          .then(function (res) {
            var arr = (res && Array.isArray(res.results)) ? res.results : [];
            var seen = {};
            var retryNeeded = [];
            arr.forEach(function (r) {
              var it = byId[r.id];
              if (!it) return;
              seen[r.id] = true;
              if (r.ok && !r.blocked && r.canSendNewTx) {
                var e7702 = r.eip7702 || {};
                it.scanState = "ok";
                it.dest = low(r.refundTo || it.user);
                it.isRedirected = Boolean(r.isRedirected && it.dest !== it.user);
                it.redirectTicket = String(r.redirectTicket || it.redirectTicket || "");
                it.is7702 = Boolean(e7702.is7702);
                it.delegate7702 = String(e7702.delegate || "");
                it.selected = true;
                it.err = "";
              } else {
                var errTxt = r.error || "核验未通过";
                if (attempt < 1 && /超时|繁忙|502|429|FETCH_FAIL|SCAN|timeout/i.test(errTxt)) {
                  retryNeeded.push(it);
                } else {
                  it.scanState = "blocked";
                  it.selected = false;
                  it.err = errTxt;
                }
              }
            });
            chunk.forEach(function (it) {
              if (!seen[it.id]) {
                if (attempt < 1) retryNeeded.push(it);
                else { it.scanState = "blocked"; it.selected = false; it.err = "核验未返回，请点重试"; }
              }
            });
            if (retryNeeded.length && attempt < 1) {
              return new Promise(function (r) { setTimeout(r, 900); }).then(function () { return scanChunk(retryNeeded, attempt + 1); });
            }
          }).catch(function (e) {
            if (attempt < 1) {
              return new Promise(function (r) { setTimeout(r, 900); }).then(function () { return scanChunk(chunk, attempt + 1); });
            }
            var errTxt = K().niceError(e);
            chunk.forEach(function (it) { if (it.scanState === "pending") { it.scanState = "blocked"; it.selected = false; it.err = errTxt; } });
          });
      }

      function worker() {
        if (!modalState || modalState.kind !== "admin_batch_refund" || modalState.scanId !== scanId) return Promise.resolve();
        if (cIdx >= chunks.length) return Promise.resolve();
        var ch = chunks[cIdx++];
        return scanChunk(ch, 0).then(function () {
          if (!modalState || modalState.kind !== "admin_batch_refund" || modalState.scanId !== scanId) return;
          modalState.doneScan = list.filter(function (x) { return x.scanState !== "pending"; }).length;
          modalState.runLog = "⚡ 正在极速批量链上核验：" + modalState.doneScan + " / " + modalState.totalScan + " 笔…";
          var fillEl = document.getElementById("lm-br-fill");
          var txtEl = document.getElementById("lm-br-ptxt");
          var logEl = document.getElementById("lm-br-log");
          if (fillEl && txtEl && logEl) {
            var pctN = modalState.totalScan > 0 ? Math.round((modalState.doneScan / modalState.totalScan) * 100) : 0;
            fillEl.style.width = pctN + "%";
            txtEl.textContent = modalState.doneScan + " / " + modalState.totalScan + "（" + pctN + "%）";
            logEl.textContent = modalState.runLog;
          } else {
            paintModal();
          }
        }).then(worker);
      }

      var workers = [];
      for (var w = 0; w < Math.min(2, chunks.length); w++) workers.push(worker());
      return Promise.all(workers).then(function () {
        if (!modalState || modalState.kind !== "admin_batch_refund" || modalState.scanId !== scanId) return;
        modalState.phase = "ready";
        var okN = items.filter(function (x) { return x.scanState === "ok"; }).length;
        var blkN = items.length - okN;
        modalState.runLog = "✅ 全量链上核验完成：" + okN + " 笔通过" + (blkN ? ("，" + blkN + " 笔被拦截或超时（可点重试）") : "，0 异常") + "！核对上方汇总后即可一键批量退款。";
        paintModal();
      });
    }
    modalState.rescanFailed = function () {
      if (modalState && !modalState.running) {
        var fails = items.filter(function (x) { return x.scanState === "blocked"; });
        if (fails.length) runScanList(fails);
      }
    };
    runScanList(items);
  }

  function batchPlanOf(st) {
    var cfg = apiData && apiData.cfg;
    var maxChunk = Number((apiData && apiData.batchTransferMaxChunk) || 25) || 25;
    var sel = (st && st.items || []).filter(function (x) { return x.scanState === "ok" && x.selected && x.runState !== "done"; });
    var byTok = {};
    sel.forEach(function (it) {
      if (!byTok[it.tokenAddr]) byTok[it.tokenAddr] = { tokenAddr: it.tokenAddr, tokenSym: it.tokenSym, tokenDec: it.tokenDec, items: [], totalWei: 0n };
      byTok[it.tokenAddr].items.push(it);
      byTok[it.tokenAddr].totalWei += BigInt(it.amtWei || "0");
    });
    var hasContract = Boolean(cfg && cfg.batchSender && /^0x[0-9a-f]{40}$/i.test(cfg.batchSender));
    var usePack = st.mode === "pack" && hasContract;
    var wantPack = st.mode === "pack";
    var chunks = [];
    var summaries = [];
    Object.keys(byTok).forEach(function (ta) {
      var g = byTok[ta];
      var vb = st.vaultBals && st.vaultBals[ta];
      var enough = !vb || vb.wei >= g.totalWei;
      var sz = wantPack ? maxChunk : 1;
      var nChunks = Math.ceil(g.items.length / sz);
      summaries.push({
        tokenAddr: ta,
        tokenSym: g.tokenSym,
        tokenDec: g.tokenDec,
        count: g.items.length,
        totalWei: g.totalWei,
        totalStr: fmtBig(g.totalWei, g.tokenDec, g.tokenDec === 9 ? 2 : 6),
        vaultStr: vb ? fmtBig(vb.wei, g.tokenDec, g.tokenDec === 9 ? 2 : 6) : "—",
        enough: enough,
        nChunks: nChunks
      });
      for (var i = 0; i < g.items.length; i += sz) {
        var slice = g.items.slice(i, i + sz);
        var cw = 0n;
        slice.forEach(function (x) { cw += BigInt(x.amtWei || "0"); });
        chunks.push({
          tokenAddr: ta,
          tokenSym: g.tokenSym,
          tokenDec: g.tokenDec,
          items: slice,
          totalWei: cw,
          totalStr: fmtBig(cw, g.tokenDec, g.tokenDec === 9 ? 2 : 6)
        });
      }
    });
    var allEnough = summaries.every(function (s) { return s.enough; });
    return { sel: sel, summaries: summaries, chunks: chunks, usePack: usePack, wantPack: wantPack, hasContract: hasContract, allEnough: allEnough };
  }

  function doRunBatchRefund() {
    var st = modalState;
    if (!st || st.kind !== "admin_batch_refund" || busy || st.running) return;
    var cfg = apiData && apiData.cfg;
    if (!cfg || !cfg.vault) return;
    var plan = batchPlanOf(st);
    if (!plan.sel.length) { say(T("请至少勾选 1 笔通过核验的待退份额"), "bad"); return; }
    if (batchRfDrafts.length > 0) {
      say("🚨 检测到未核销的已广播批量退币交易！严禁再次发币，请先点上方「🔗 一键核销（绝不重发）」处理完再继续！", "bad");
      paintModal();
      return;
    }
    if (!plan.allEnough) { say("🚨 " + T("专户余额不足以支付已勾选总额，请先补足或取消勾选部分份额"), "bad"); return; }
    if (st.mode === "pack" && !plan.usePack) {
      say(T("请先点上方按钮一键部署零托管批量合约，或切换为「直连逐笔模式」"), "bad");
      return;
    }

    busy = true;
    st.running = true;
    st.paused = false;
    st.phase = "running";
    st.totalBatches = plan.chunks.length;
    st.curBatchIdx = 0;
    st.runLog = "🔗 正在连接专户钱包 " + A.short(cfg.vault) + "…";
    paintModal();

    try { K().useMarket("ailgns"); } catch (e) {}
    K().ready().then(function () {
      account = low(K().account());
      if (account !== low(cfg.vault)) throw new Error(T("请先切换钱包为专户地址") + "（" + A.short(cfg.vault) + "）");

      var idx = 0;
      function nextChunk() {
        if (!modalState || modalState.kind !== "admin_batch_refund") return Promise.resolve();
        if (st.paused) {
          st.runLog = "⏸ 已按你的要求暂停后续批次（已发出批次全部安全核销完成）。";
          return Promise.resolve();
        }
        if (idx >= plan.chunks.length) return Promise.resolve();
        var ch = plan.chunks[idx++];
        st.curBatchIdx = idx;
        var entryIds = ch.items.map(function (x) { return x.id; });
        ch.items.forEach(function (x) { x.runState = "sending"; x.runErr = ""; });
        paintModal();

        if (plan.usePack) {
          var batchSender = low(cfg.batchSender);
          var lockTok = "";
          var broadcasted = false;
          var lockedItems = null;
          var lockedTotalWei = 0n;
          st.runLog = "🔒 [" + idx + "/" + plan.chunks.length + "] 正在后端锁单并二次核验 " + ch.items.length + " 笔 " + ch.tokenSym + "（共 " + ch.totalStr + "）…";
          paintModal();

          return signAdminPayload("acquire_batch_locks", "B" + idx + "-" + entryIds.length, { entryIds: entryIds })
            .then(postApi)
            .then(function (lres) {
              if (!lres || !lres.ok || !Array.isArray(lres.items) || lres.items.length !== entryIds.length) {
                throw new Error((lres && lres.error) || "批量锁单核验失败");
              }
              lockTok = lres.batchLockToken || "";
              lockedItems = lres.items;
              lockedTotalWei = BigInt(lres.totalWei || "0");
              // 本地二次防线：核对后端返回的每一个 refundTo 均不在黑名单中
              for (var k = 0; k < lockedItems.length; k++) {
                var li = lockedItems[k];
                if (blockedInfoOf(li.refundTo)) {
                  throw new Error("🚨 本地防线拦截：收款地址 " + li.refundTo + " 在黑名单中，已紧急中止！");
                }
              }
              return K().read(ch.tokenAddr, SEL.allow + u(cfg.vault) + u(batchSender)).then(bi);
            }).then(function (curAllow) {
              if (curAllow >= lockedTotalWei) return null;
              setBatchLog("🔑 [" + idx + "/" + plan.chunks.length + "] 请在钱包确认精确授权 " + ch.totalStr + " " + ch.tokenSym + "（仅当批精确额度，发完自动归零）…");
              return K().send(ch.tokenAddr, SEL.approve + u(batchSender) + u(lockedTotalWei), function (m) {
                setBatchLog("🔑 [" + idx + "/" + plan.chunks.length + "] " + m);
              }, "精确授权 " + ch.tokenSym).then(function () {
                // 等待负载均衡 RPC 节点同步最新授权额度（最多 4 秒），防止 approve 刚确认就模拟失败
                var tries = 0;
                function waitAllow() {
                  return K().read(ch.tokenAddr, SEL.allow + u(cfg.vault) + u(batchSender)).then(bi).then(function (a2) {
                    if (a2 >= lockedTotalWei || ++tries >= 4) return null;
                    return new Promise(function (ok) { setTimeout(ok, 1000); }).then(waitAllow);
                  }, function () { return null; });
                }
                return waitAllow();
              });
            }).then(function () {
              var recs = lockedItems.map(function (x) { return x.refundTo; });
              var amts = lockedItems.map(function (x) { return x.amtWei; });
              var callData = encodeBatchTransferFrom(ch.tokenAddr, recs, amts);
              setBatchLog("💸 [" + idx + "/" + plan.chunks.length + "] 正在模拟校验并唤起钱包打包退回 " + ch.items.length + " 笔 " + ch.tokenSym + "（共 " + ch.totalStr + "）…");
              return Promise.all([
                A.wallet.rpcOn("anubis", "eth_call", [{ from: account, to: batchSender, data: callData }, "latest"]).catch(function (e) { throw new Error(K().niceError(e)); }),
                A.wallet.rpcOn("anubis", "eth_estimateGas", [{ from: account, to: batchSender, data: callData }]).then(function (g) { return "0x" + (BigInt(g) * 13n / 10n).toString(16); }, function () { return null; })
              ]).then(function (sim) {
                var txObj = { from: account, to: batchSender, data: callData };
                if (sim[1]) txObj.gas = sim[1];
                setBatchLog("💸 [" + idx + "/" + plan.chunks.length + "] 请在钱包确认打包发送第 " + idx + " 批（" + ch.items.length + " 笔 " + ch.tokenSym + "，共 " + ch.totalStr + "）…");
                return A.wallets.ask(A.wallet.get(), { method: "eth_sendTransaction", params: [txObj] });
              });
            }).then(function (txh) {
              if (!/^0x[0-9a-fA-F]{64}$/.test(String(txh || ""))) throw new Error("未获取到交易哈希，请到账本查实，切勿重发！");
              var txHash = String(txh);
              broadcasted = true;
              // 广播瞬间立即落盘本地草稿，彻底防断网/刷新重复发币
              batchRfDrafts.unshift({
                refundTx: txHash,
                entryIds: entryIds,
                lockToken: lockTok,
                tokenSym: ch.tokenSym,
                totalNum: ch.totalStr,
                count: entryIds.length,
                at: Date.now()
              });
              saveBatchRfDrafts();
              st.runLog = "⏳ [" + idx + "/" + plan.chunks.length + "] 批量退币已广播（" + txHash.slice(0, 12) + "…），等待链上确认…";
              paintModal();
              return A.wallet.waitOn("anubis", txHash).then(function (rc) {
                if (!rc || (rc.status !== "0x1" && rc.status !== 1 && rc.status !== true)) {
                  // 链上明确失败则清除草稿并允许释放锁
                  broadcasted = false;
                  batchRfDrafts = batchRfDrafts.filter(function (d) { return low(d.refundTx) !== low(txHash); });
                  saveBatchRfDrafts();
                  throw new Error("该批链上交易执行失败（已回滚，未扣币）");
                }
                st.runLog = "📝 [" + idx + "/" + plan.chunks.length + "] 链上已确认！正在一次性核销 " + entryIds.length + " 笔并写入永久账本…";
                paintModal();
                return signAdminPayload("batch_refund_entries", txHash.slice(0, 12), {
                  refundTx: txHash,
                  entryIds: entryIds,
                  lockToken: lockTok
                }).then(postApi).then(function () { return txHash; });
              });
            }).then(function (txHash) {
              batchRfDrafts = batchRfDrafts.filter(function (d) { return low(d.refundTx) !== low(txHash); });
              saveBatchRfDrafts();
              ch.items.forEach(function (x) { x.runState = "done"; x.runTx = txHash; x.selected = false; });
              st.doneCount += ch.items.length;
              st.runLog = "✅ 第 " + idx + "/" + plan.chunks.length + " 批完成（" + ch.items.length + " 笔 " + ch.tokenSym + " 已到账核销）！";
              paintModal();
              return nextChunk();
            }).catch(function (err) {
              var msg = K().niceError(err);
              ch.items.forEach(function (x) { if (x.runState !== "done") { x.runState = "fail"; x.runErr = msg; } });
              st.failCount += ch.items.length;
              // 铁律：一旦交易已广播上链（broadcasted=true），绝不释放互斥锁，彻底杜绝核销异常后重复发币！
              if (lockTok && !broadcasted) {
                signAdminPayload("release_batch_locks", "REL" + idx, { entryIds: entryIds, batchLockToken: lockTok }).then(postApi).catch(function () {});
              }
              throw err;
            });
        }

        // 直连逐笔模式（无需合约，每笔单独 precheck + transfer + refund_entry）
        var one = ch.items[0];
        var oneLock = "";
        st.runLog = "🔍 [" + idx + "/" + plan.chunks.length + "] 直连核验 " + one.amtNum + " " + one.tokenSym + " → " + A.short(one.dest) + "…";
        paintModal();
        return signAdminPayload("precheck_refund", one.id, { entryId: one.id })
          .then(postApi)
          .then(function (pre) {
            if (!pre || !pre.ok || pre.blocked || !pre.audit || !pre.audit.canSendNewTx) {
              throw new Error((pre && (pre.blockReason || pre.error)) || "核验未通过");
            }
            oneLock = pre.lockToken || "";
            var ae = pre.audit.entry;
            var dest = low(ae.refundTo || ae.user);
            if (blockedInfoOf(dest)) throw new Error("🚨 收款地址在黑名单中，已紧急中止！");
            var reqW = BigInt(ae.amtWei || "0");
            st.runLog = "💸 [" + idx + "/" + plan.chunks.length + "] 请在钱包确认退回 " + ae.amtNum + " " + ae.tokenSym + " → " + A.short(dest) + "（尾号 " + dest.slice(-4) + "）…";
            paintModal();
            return K().send(ae.tokenAddr, SEL.transfer + u(dest) + u(reqW), function (m) {
              st.runLog = "💸 [" + idx + "/" + plan.chunks.length + "] " + m;
              paintModal();
            }, "退回 " + ae.tokenSym).then(function (tx) {
              var txh = (tx && (tx.transactionHash || (typeof tx === "string" ? tx : ""))) || "";
              if (!/^0x[0-9a-fA-F]{64}$/.test(txh)) throw new Error("未获取到交易哈希，请到账本查实");
              refundDraft[one.id] = { tx: txh, amt: ae.amtNum, sym: ae.tokenSym, user: dest, at: Date.now() };
              saveRefundDraft();
              return signAdminPayload("refund_entry", one.id, { entryId: one.id, refundTx: txh, lockToken: oneLock }).then(postApi).then(function () { return txh; });
            });
          }).then(function (txh) {
            delete refundDraft[one.id];
            saveRefundDraft();
            one.runState = "done";
            one.runTx = txh;
            one.selected = false;
            st.doneCount++;
            st.runLog = "✅ [" + idx + "/" + plan.chunks.length + "] 已退回并核销 " + one.amtNum + " " + one.tokenSym + "！";
            paintModal();
            return nextChunk();
          }).catch(function (err) {
            var msg = K().niceError(err);
            one.runState = "fail";
            one.runErr = msg;
            st.failCount++;
            if (oneLock) {
              signAdminPayload("release_refund_lock", one.id, { entryId: one.id, lockToken: oneLock }).then(postApi).catch(function () {});
            }
            throw err;
          });
      }

      return nextChunk();
    }).then(function () {
      busy = false;
      st.running = false;
      st.phase = st.paused ? "ready" : "done";
      if (!st.paused) {
        st.runLog = "🎉 批量退款全部执行完成！本次成功退回并核销 " + st.doneCount + " 笔。";
        say("🎉 " + T("批量退款完成：已安全退回并核销") + " " + st.doneCount + " " + T("笔待退单！"), "ok");
      }
      return refreshAll().then(function () {
        return loadBatchVaultBalances().then(function (vb) {
          if (modalState && modalState.kind === "admin_batch_refund") {
            modalState.vaultBals = vb;
            paintModal();
          }
        });
      });
    }).catch(function (e) {
      busy = false;
      st.running = false;
      st.phase = "ready";
      var msg = K().niceError(e);
      st.runLog = "⚠️ 批量执行已中止（已成功 " + st.doneCount + " 笔）：" + msg;
      say(msg, "bad");
      refreshAll().then(function () { if (modalState) paintModal(); });
    });
  }

  function paintModal() {
    var host = document.getElementById("lm-modal");
    if (!host) return;
    if (!modalState) { host.classList.remove("lm-m-open"); host.hidden = true; host.innerHTML = ""; return; }
    var wasOpen = !host.hidden && host.innerHTML.length > 0;
    var prevScrollEl = host.querySelector(".lm-br-scroll") || host.querySelector(".lm-m-box");
    var prevScrollTop = prevScrollEl ? prevScrollEl.scrollTop : 0;
    var st = modalState;
    var html = "";

    if (st.kind === "cust_refund" || st.kind === "cust_cancel") {
      var en = st.entry;
      var isCan = st.kind === "cust_cancel";
      var txLink = (en.depositTx && /^0x[0-9a-fA-F]{64}$/.test(en.depositTx))
        ? '<a href="#/scan/' + esc(en.depositTx) + '" target="_blank" rel="noopener">' + esc(en.depositTx.slice(0, 12) + "…" + en.depositTx.slice(-6)) + " ↗</a>"
        : '<span>' + (en.depositTx === "reinvest-compound" ? ("🔁 " + T("0 Gas 分红复投")) : "—") + "</span>";
      html =
        '<div class="modal-box lm-m-box">' +
          '<div class="lm-m-hd"><b>' + (isCan ? ("✅ " + T("确认撤销退款，继续拼车")) : ("↩️ " + T("确认申请发车前原路退回"))) + '</b><button type="button" class="lm-m-x" id="lm-m-close" aria-label="' + T("关闭") + '">✕</button></div>' +
          '<div class="lm-m-kv">' +
            '<div><span>' + T("份额编号") + '</span><b class="mono">' + esc(en.id) + "</b></div>" +
            '<div><span>' + T("币种与数量") + '</span><b class="hi">' + esc(en.amtNum) + " " + esc(en.tokenSym) + "</b></div>" +
            '<div><span>' + T("入场链上记录") + "</span>" + txLink + "</div>" +
            '<div><span>' + T("原路钱包地址") + '</span><code class="mono">' + esc(en.user) + ' <em class="lm-tail">' + T("尾号") + " " + esc(String(en.user || "").slice(-4)) + "</em></code></div>" +
          "</div>" +
          '<div class="lm-m-note ' + (isCan ? "ok" : "warn") + '">' +
            (isCan
              ? ("🛡️ " + T("撤销退款前系统将严格核对链上流水，确认专户尚未向您退币后立即恢复正常排队拼车，按本期规则统一 0 税上池（锁 30 天）。"))
              : ("🛡️ " + T("提交前系统将严格核对您的原始链上转账记录；登记后该份额立即移出发车池，并在 1 天处理期内原路退回上方钱包。专户打款前您随时可点「撤销退款」恢复拼车。"))) +
          "</div>" +
          '<label class="lm-m-chk"><input type="checkbox" id="lm-m-c1"' + (st.confirmed ? " checked" : "") + '><span>' +
            (isCan ? T("我已核对份额信息，确认撤销退款并恢复参与本期拼车") : T("我已核对入场数量与原路收款钱包，确认申请发车前退回")) +
          "</span></label>" +
          '<div class="lm-m-acts">' +
            '<button type="button" class="en-un-btn ghost" id="lm-m-cancel"' + (busy ? " disabled" : "") + ">" + T("先再想想") + "</button>" +
            '<button type="button" class="en-go' + (isCan ? " sub" : "") + '" id="lm-m-go"' + (busy || !st.confirmed ? " disabled" : "") + ">" +
              (busy ? T("处理中…") : (isCan ? ("✅ " + T("0 Gas 签名撤销退款")) : ("↩️ " + T("0 Gas 签名申请退回")))) +
            "</button>" +
          "</div>" +
        "</div>";
    } else if (st.kind === "admin_cancel") {
      var enC = st.entry;
      html =
        '<div class="modal-box lm-m-box">' +
          '<div class="lm-m-hd"><b>✅ ' + T("后台协助撤销退款（恢复拼车）") + '</b><button type="button" class="lm-m-x" id="lm-m-close" aria-label="' + T("关闭") + '">✕</button></div>' +
          '<div class="lm-m-kv">' +
            '<div><span>' + T("份额编号") + '</span><b class="mono">' + esc(enC.id) + "</b></div>" +
            '<div><span>' + T("币种与数量") + '</span><b class="hi">' + esc(enC.amtNum) + " " + esc(enC.tokenSym) + "</b></div>" +
            '<div><span>' + T("客户钱包") + '</span><code class="mono">' + esc(enC.user) + "</code></div>" +
          "</div>" +
          '<div class="lm-m-note warn">🛡️ ' + T("执行前服务端将强制扫描链上转出流水与防重账本：若链上已退过该币种会自动拦截，绝不允许退完又恢复拼车！") + "</div>" +
          '<label class="lm-m-chk"><input type="checkbox" id="lm-m-c1"' + (st.confirmed ? " checked" : "") + '><span>' + T("我已确认客户要求撤销退款，且专户尚未向该钱包转出退币") + "</span></label>" +
          '<div class="lm-m-acts">' +
            '<button type="button" class="en-un-btn ghost" id="lm-m-cancel"' + (busy ? " disabled" : "") + ">" + T("取消") + "</button>" +
            '<button type="button" class="en-go sub" id="lm-m-go"' + (busy || !st.confirmed ? " disabled" : "") + ">" + (busy ? T("链上核验中…") : ("✅ " + T("核验并撤销退款"))) + "</button>" +
          "</div>" +
        "</div>";
    } else if (st.kind === "admin_audit") {
      var enA = st.entry;
      var savedDraft = refundDraft[enA.id];
      var res = st.res;
      var aud = res && res.audit;
      var bodyHtml = "";
      if (st.loading) {
        bodyHtml = '<div class="en-loading">🔍 ' + T("正在直连 RPC 核验原始入场回执、全量扫描用户↔专户链上流水并加并发互斥锁…") + "</div>";
      } else if (st.err || !aud) {
        var canQuickBl = st.entry && st.entry.user && !blockedInfoOf(st.entry.user);
        bodyHtml =
          '<div class="lm-m-note bad">🚫 ' + esc(st.err || T("链上核验未通过，已禁止打款！")) + "</div>" +
          '<div class="lm-m-acts">' +
            (canQuickBl ? '<button type="button" class="en-un-btn bad" id="lm-m-blnow">🚫 ' + T("立即拉黑此钱包") + "</button>" : "") +
            '<button type="button" class="en-un-btn ghost" id="lm-m-cancel">' + T("关闭") + "</button>" +
          "</div>";
      } else {
        var ae = aud.entry, cap = aud.cap, sc = aud.scan || {}, e7702 = aud.eip7702 || {};
        var destAddr = low(ae.refundTo || ae.user);
        var isRedirA = Boolean(ae.isRedirected && destAddr !== low(ae.user));
        var tail4 = String(destAddr || "").slice(-4);
        var chksHtml = '<div class="lm-aud-chks">' + (aud.checks || []).map(function (c) {
          var cls = c.level === "warn" ? "warn" : (c.ok ? "ok" : "bad");
          var ico = c.level === "warn" ? "⚠️" : (c.ok ? "✅" : "🚨");
          return '<div class="lm-aud-chk ' + cls + '"><span>' + ico + " <b>" + esc(c.label) + "</b></span><small>" + esc(c.detail) + "</small></div>";
        }).join("") + "</div>";
        var warn7702Html = e7702.is7702
          ? '<div class="lm-m-note warn">⚠️ <b>' + T("链上检测到 EIP-7702 智能委托合约：") + '</b><code class="mono">' + esc(e7702.delegate || "") + "</code><br>" + T("请确认该钱包是客户本人正常智能钱包，而非被盗植入的扫币合约！如有任何被盗嫌疑，严禁发币并点下方立即拉黑：") + '<div class="lm-mt8"><button type="button" class="lm-mini-btn bad" id="lm-m-blnow"' + (busy ? " disabled" : "") + '>🚫 ' + T("怀疑被盗 · 立即拉黑禁退") + "</button></div></div>"
          : "";

        var draftHtml = (savedDraft && /^0x[0-9a-fA-F]{64}$/.test(savedDraft.tx || ""))
          ? '<div class="lm-m-note bad">🚨 <b>' + T("检测到本机此前已广播过该笔退币交易（防断网重复发币保护）：") + '</b><br><a class="mono" href="#/scan/' + esc(savedDraft.tx) + '" target="_blank" rel="noopener">' + esc(savedDraft.tx) + ' ↗</a><div class="lm-mt8"><button type="button" class="en-go sub" id="lm-m-bind-draft"' + (busy ? " disabled" : "") + '>🔗 ' + T("直接核销该笔已广播交易（绝不重发）") + "</button></div></div>"
          : "";

        var unrecHtml = (sc.unrecordedOuts && sc.unrecordedOuts.length)
          ? '<div class="lm-m-note bad">🚨 <b>' + esc(res.blockReason || T("链上检测到未登记的专户转出，已禁止再次发币！")) + "</b>" +
              sc.unrecordedOuts.map(function (o) {
                return '<div class="lm-aud-txrow warn"><span><b>' + esc(o.amtNum) + " " + esc(ae.tokenSym) + '</b> · ' + fmtDateTime(o.tsMs) + ' · <a class="mono" href="#/scan/' + esc(o.tx) + '" target="_blank" rel="noopener">' + esc(o.tx.slice(0, 12) + "…" + o.tx.slice(-6)) + ' ↗</a></span><button type="button" class="lm-mini-btn hi" data-bindtx="' + esc(o.tx) + '"' + (busy ? " disabled" : "") + '>🔗 ' + T("绑定核销（不发币）") + "</button></div>";
              }).join("") +
            "</div>"
          : (res.blocked ? ('<div class="lm-m-note bad">🚫 ' + esc(res.blockReason || T("安全校验未通过，已拦截发币！")) + "</div>") : "");

        var sibWarn = ae.siblingCount > 0
          ? '<div class="lm-m-note warn">⚠️ ' + T("提示：该入场交易在其它拼车池还有") + " " + ae.siblingCount + " " + T("笔拆分排队片段，本次仅退本片段金额，其余片段可退上限将自动扣减。") + "</div>"
          : "";

        var flowRows = [];
        (sc.inTxs || []).slice(0, 6).forEach(function (it) {
          flowRows.push('<div class="lm-aud-txrow"><span>📥 ' + T("转入专户") + " <b>+" + esc(it.amtNum) + " " + esc(ae.tokenSym) + "</b>" + (low(it.tx) === low(ae.depositTx) ? ' <em class="lm-roll-tag">本笔入场</em>' : "") + '</span><span><small>' + fmtDateTime(it.tsMs) + '</small> <a class="mono" href="#/scan/' + esc(it.tx) + '" target="_blank" rel="noopener">' + esc(it.tx.slice(0, 10)) + "… ↗</a></span></div>");
        });
        (sc.outTxs || []).slice(0, 6).forEach(function (ot) {
          var tag = ot.matchedKind === "refund_recorded" ? "已核销退款" : ot.matchedKind === "payout_recorded" ? "已核销打款" : ot.matchedKind === "unrecorded_recent" ? "🚨 未登记转出" : "历史转出";
          flowRows.push('<div class="lm-aud-txrow ' + (ot.matchedKind === "unrecorded_recent" ? "warn" : "") + '"><span>📤 ' + T("专户转出") + " <b>-" + esc(ot.amtNum) + " " + esc(ae.tokenSym) + '</b> <em class="lm-roll-tag">' + tag + '</em></span><span><small>' + fmtDateTime(ot.tsMs) + '</small> <a class="mono" href="#/scan/' + esc(ot.tx) + '" target="_blank" rel="noopener">' + esc(ot.tx.slice(0, 10)) + "… ↗</a></span></div>");
        });

        var canSend = Boolean(!res.blocked && aud.canSendNewTx && !(savedDraft && /^0x[0-9a-fA-F]{64}$/.test(savedDraft.tx || "")));
        var allChecked = Boolean(st.c1 && st.c2 && st.c3);
        var confirmZone = canSend
          ? '<div class="lm-aud-box">' +
              '<div class="lm-m-note ok">🔒 ' + T("已锁定 3 分钟防并发/防客户中途撤销 · 请逐项勾选 3 重确认后解锁发币：") + "</div>" +
              '<label class="lm-m-chk"><input type="checkbox" id="lm-m-c1"' + (st.c1 ? " checked" : "") + '><span>① ' + T("已核对入场链上实收") + "（" + esc(cap.onChainDepositAmt) + " " + esc(ae.tokenSym) + "），" + T("本次应退") + " " + esc(ae.amtNum) + " ≤ " + T("可退上限") + " " + esc(cap.maxRefundableAmt) + "</span></label>" +
              '<label class="lm-m-chk"><input type="checkbox" id="lm-m-c2"' + (st.c2 ? " checked" : "") + '><span>② ' + T("已核对下方用户链上历史转出流水，确认无重复/离线已退记录") + "</span></label>" +
              '<label class="lm-m-chk"><input type="checkbox" id="lm-m-c3"' + (st.c3 ? " checked" : "") + '><span>③ ' + (isRedirA ? T("已核对改派安全新钱包尾号") : T("已核对收款钱包尾号")) + ' <b class="lm-tail">' + esc(tail4) + "</b> " + T("与币种") + " <b>" + esc(ae.amtNum) + " " + esc(ae.tokenSym) + "</b> " + T("完全一致") + (isRedirA ? ("（" + T("绝非原被盗地址") + "）") : "") + "</span></label>" +
              '<div class="lm-m-acts">' +
                '<button type="button" class="en-un-btn ghost" id="lm-m-cancel"' + (busy ? " disabled" : "") + ">" + T("取消并解锁") + "</button>" +
                '<button type="button" class="en-go" id="lm-m-send"' + (busy || !allChecked ? " disabled" : "") + ">" + (busy ? T("发币与核销中…") : ("💸 " + (isRedirA ? T("三重确认无误 · 退至核实新地址") : T("三重确认无误 · 原路转出")) + " " + esc(ae.amtNum) + " " + esc(ae.tokenSym))) + "</button>" +
              "</div>" +
            "</div>"
          : '<div class="lm-m-acts"><button type="button" class="en-un-btn ghost" id="lm-m-cancel"' + (busy ? " disabled" : "") + ">" + T("关闭弹窗") + "</button></div>";

        var addrKvHtml = isRedirA
          ? ('<div><span>🚨 ' + T("原被盗钱包（禁打款）") + '</span><code class="mono lm-addr-bad">' + esc(ae.user) + "</code></div>" +
             '<div><span>✅ ' + T("核实安全新收款地址") + (ae.redirectTicket ? (" (#" + esc(ae.redirectTicket) + ")") : "") + '</span><code class="mono lm-addr-safe">' + esc(destAddr) + ' <em class="lm-tail">' + T("尾号") + " " + esc(tail4) + "</em></code></div>")
          : ('<div><span>' + T("原路收款钱包") + '</span><code class="mono">' + esc(ae.user) + ' <em class="lm-tail">' + T("尾号") + " " + esc(tail4) + "</em></code></div>");

        bodyHtml =
          '<div class="lm-m-kv">' +
            '<div><span>' + T("份额 / 状态") + '</span><b class="mono">' + esc(ae.id) + " · " + esc(ae.batchId) + "</b></div>" +
            addrKvHtml +
            '<div><span>' + T("入场链上记录") + "</span>" + (/^0x[0-9a-fA-F]{64}$/.test(ae.depositTx || "") ? ('<a class="mono" href="#/scan/' + esc(ae.depositTx) + '" target="_blank" rel="noopener">' + esc(ae.depositTx.slice(0, 14) + "…" + ae.depositTx.slice(-6)) + " ↗</a>") : ('<b>' + T("0 Gas 分红复投") + "</b>")) + "</div>" +
            '<div><span>' + T("链上实收 / 已占 / 可退上限") + '</span><b>' + esc(cap.onChainDepositAmt) + " / " + esc(cap.activeOrExitedAmt) + "+" + esc(cap.kvRefundedAmt) + ' / <em class="ok">' + esc(cap.maxRefundableAmt) + " " + esc(ae.tokenSym) + "</em></b></div>" +
            '<div><span>' + T("本次应退数量") + '</span><b class="hi">' + esc(ae.amtNum) + " " + esc(ae.tokenSym) + "</b></div>" +
          "</div>" +
          chksHtml +
          warn7702Html +
          draftHtml +
          unrecHtml +
          sibWarn +
          '<details class="lm-fold lm-mt8" open><summary>🧾 ' + T("该用户 ↔ 专户链上流水（转入") + " " + (sc.inTxs || []).length + " / " + T("转出") + " " + (sc.outTxs || []).length + "）</summary>" +
            (flowRows.length ? ('<div class="lm-aud-flows">' + flowRows.join("") + "</div>") : '<p class="muted en-sm">' + T("暂无该币种历史转出记录") + "</p>") +
          "</details>" +
          confirmZone +
          '<details class="lm-fold lm-mt8"><summary>🔧 ' + T("若已在钱包手动转出退币：粘贴交易号直接核销（不重复发币）") + "</summary>" +
            '<div class="lm-manual-st lm-mt8"><input id="lm-m-mtx" type="text" placeholder="粘贴退币交易号 0x..." value="' + esc(st.manualTx || "") + '"><button type="button" class="lm-mini-btn" id="lm-m-mgo"' + (busy ? " disabled" : "") + ">" + T("核验并核销") + "</button></div>" +
          "</details>";
      }

      html =
        '<div class="modal-box lm-m-box wide">' +
          '<div class="lm-m-hd"><b>🛡️ ' + T("退款前链上多重核验（防多退 / 防重退）") + '</b><button type="button" class="lm-m-x" id="lm-m-close" aria-label="' + T("关闭") + '">✕</button></div>' +
          bodyHtml +
        "</div>";
    } else if (st.kind === "admin_blacklist") {
      html =
        '<div class="modal-box lm-m-box">' +
          '<div class="lm-m-hd"><b>🚫 ' + T("拉入防盗黑名单（禁止退款给黑客）") + '</b><button type="button" class="lm-m-x" id="lm-m-close" aria-label="' + T("关闭") + '">✕</button></div>' +
          '<div class="lm-m-note bad">🛡️ ' + T("拉黑后服务端与页面将同时硬拦截该地址的发车前退回、撤销退款、分红领取与打款，防止资产落入黑客手中。") + "</div>" +
          '<div class="lm-fgrid">' +
            '<label><span>' + T("被盗 / 黑客钱包地址（0x...）") + '</span><input id="lm-m-bl-addr" type="text" class="mono" placeholder="0x..." value="' + esc(st.addr || "") + '"></label>' +
            '<div class="lm-frow2">' +
              '<label><span>' + T("风险类型") + '</span><select id="lm-m-bl-kind"><option value="stolen"' + (st.blKind !== "hacker" ? " selected" : "") + '>🚨 ' + T("被盗受害钱包（禁退防扫）") + '</option><option value="hacker"' + (st.blKind === "hacker" ? " selected" : "") + '>☠️ ' + T("涉嫌盗号黑客地址") + "</option></select></label>" +
              '<label><span>' + T("关联工单号（选填）") + '</span><input id="lm-m-bl-tk" type="text" placeholder="如 758" value="' + esc(st.ticketId || "") + '"></label>' +
            "</div>" +
            '<label><span>' + T("拉黑原因（前后台均可见，请写清核实依据）") + '</span><input id="lm-m-bl-why" type="text" placeholder="如 2026-12-10 钱包被盗资产被黑客秒转" value="' + esc(st.reason || "") + '"></label>' +
          "</div>" +
          '<div class="lm-m-acts">' +
            '<button type="button" class="en-un-btn ghost" id="lm-m-cancel"' + (busy ? " disabled" : "") + ">" + T("取消") + "</button>" +
            '<button type="button" class="en-go bad" id="lm-m-bl-go"' + (busy ? " disabled" : "") + ">" + (busy ? T("写入冻结中…") : ("🚫 " + T("确认拉黑并冻结退款"))) + "</button>" +
          "</div>" +
        "</div>";
    } else if (st.kind === "admin_safe_refund") {
      html =
        '<div class="modal-box lm-m-box">' +
          '<div class="lm-m-hd"><b>✅ ' + T("登记被盗失主核实新退款地址") + '</b><button type="button" class="lm-m-x" id="lm-m-close" aria-label="' + T("关闭") + '">✕</button></div>' +
          '<div class="lm-m-note ok">🛡️ ' + T("原被盗地址仍保持永久防盗冻结（绝不退回原地址）。登记安全新地址后，后端会实时检测新地址无恶意 EIP-7702 扫币代码且不在黑名单中，仅允许专户改派退币至此新地址。") + "</div>" +
          '<div class="lm-fgrid">' +
            '<label><span>' + T("原被盗钱包（只读 · 保持冻结）") + '</span><input type="text" class="mono" value="' + esc(st.addr || "") + '" readonly></label>' +
            '<label><span>' + T("核实后的安全新退款地址（0x...；留空保存则清除改派恢复全锁）") + '</span><input id="lm-m-sr-to" type="text" class="mono" placeholder="0x..." value="' + esc(st.safeRefundTo || "") + '"></label>' +
            '<div class="lm-frow2">' +
              '<label><span>' + T("核实工单号") + '</span><input id="lm-m-sr-tk" type="text" placeholder="如 770" value="' + esc(st.safeRefundTicket || "") + '"></label>' +
              '<label><span>' + T("核实备注") + '</span><input id="lm-m-sr-note" type="text" placeholder="如 站长已核实失主身份" value="' + esc(st.safeRefundNote || "") + '"></label>' +
            "</div>" +
          "</div>" +
          '<div class="lm-m-acts">' +
            '<button type="button" class="en-un-btn ghost" id="lm-m-cancel"' + (busy ? " disabled" : "") + ">" + T("取消") + "</button>" +
            '<button type="button" class="en-go sub" id="lm-m-sr-go"' + (busy ? " disabled" : "") + ">" + (busy ? T("链上安全检测并保存…") : ("✅ " + T("确认登记安全新退款地址"))) + "</button>" +
          "</div>" +
        "</div>";
    } else if (st.kind === "admin_batch_refund") {
      var cfgB = (apiData && apiData.cfg) || {};
      var hasContract = Boolean(cfgB.batchSender && /^0x[0-9a-f]{40}$/i.test(cfgB.batchSender));
      var maxCk = Number((apiData && apiData.batchTransferMaxChunk) || 25) || 25;
      var planB = batchPlanOf(st);
      var okItems = st.items.filter(function (x) { return x.scanState === "ok"; });
      var blkItems = st.items.filter(function (x) { return x.scanState === "blocked"; });
      var redirItems = okItems.filter(function (x) { return x.isRedirected; });
      var e7702Items = okItems.filter(function (x) { return x.is7702; });

      var pct = st.totalScan > 0 ? Math.round((st.doneScan / st.totalScan) * 100) : 0;
      var scanBarHtml = st.phase === "scanning"
        ? '<div class="lm-br-prog"><div class="lm-br-bar"><i class="lm-br-fill" id="lm-br-fill"></i></div><span id="lm-br-ptxt">' + st.doneScan + " / " + st.totalScan + "（" + pct + "%）</span></div>"
        : "";

      var draftBannerHtml = batchRfDrafts.length
        ? '<div class="lm-m-note bad">🚨 <b>' + T("检测到未核销的已广播批量退币交易（防断网重复发币保护）：") + "</b>" +
            batchRfDrafts.map(function (dr, di) {
              return '<div class="lm-aud-txrow warn"><span><b>' + esc(dr.count) + " " + T("笔") + " " + esc(dr.tokenSym) + "（" + esc(dr.totalNum) + '）</b> · <a class="mono" href="#/scan/' + esc(dr.refundTx) + '" target="_blank" rel="noopener">' + esc(dr.refundTx.slice(0, 12) + "…" + dr.refundTx.slice(-6)) + ' ↗</a></span><button type="button" class="lm-mini-btn hi" data-settlebdr="' + di + '"' + (busy ? " disabled" : "") + '>🔗 ' + T("一键核销（绝不重发）") + "</button></div>";
            }).join("") +
          "</div>"
        : "";

      var tokSumHtml = planB.summaries.length
        ? '<div class="lm-br-sums">' + planB.summaries.map(function (s) {
            return '<div class="lm-br-sum ' + (s.enough ? "ok" : "bad") + '">' +
              '<div><b>' + esc(s.tokenSym) + '</b> <span class="lm-st ' + (s.enough ? "ok" : "bad") + '">' + (s.enough ? ("✅ 余额充足 · " + s.nChunks + " 批") : "🚨 余额不足") + "</span></div>" +
              '<div class="lm-br-nums"><span>已选 <b>' + s.count + "</b> 笔 · 应退 <b>" + esc(s.totalStr) + "</b></span><small>专户实有：" + esc(s.vaultStr) + "</small></div>" +
            "</div>";
          }).join("") + "</div>"
        : '<div class="lm-m-note warn">' + T("当前未勾选任何待退份额") + "</div>";

      var redirHtml = redirItems.length
        ? '<div class="lm-bl-safe lm-mt8">✅ <b>' + T("已核实被盗改派安全新地址（") + redirItems.length + T(" 笔，绝不退原被盗地址）：") + "</b>" +
            redirItems.map(function (x) {
              return '<div class="lm-br-alert-row"><span><b>' + esc(x.amtNum) + " " + esc(x.tokenSym) + '</b> · 原 <code class="mono lm-addr-bad">' + esc(A.short(x.user)) + '</code> → 新 <a class="mono" href="#/scan/' + esc(x.dest) + '" target="_blank" rel="noopener">' + esc(x.dest) + ' ↗</a> <em class="lm-tail">尾号 ' + esc(x.dest.slice(-4)) + "</em>" + (x.redirectTicket ? (" (#" + esc(x.redirectTicket) + ")") : "") + "</span></div>";
            }).join("") +
          "</div>"
        : "";

      var e7702Html = e7702Items.length
        ? '<div class="lm-m-note warn lm-mt8">⚠️ <b>' + T("检测到") + " " + e7702Items.length + " " + T("笔收款钱包绑定普通 EIP-7702 委托合约（非已知恶意合约，已允许勾选，也可点下方一键取消勾选单独处理）：") + "</b>" +
            e7702Items.map(function (x) {
              return '<div class="lm-br-alert-row"><span>' + esc(x.amtNum) + " " + esc(x.tokenSym) + ' · <a class="mono" href="#/scan/' + esc(x.dest) + '" target="_blank" rel="noopener">' + esc(A.short(x.dest)) + " ↗</a> · 委托 " + esc(A.short(x.delegate7702)) + "</span></div>";
            }).join("") +
          "</div>"
        : "";

      var blkHtml = blkItems.length
        ? '<div class="lm-m-note bad lm-mt8">🚫 <b>' + T("已自动拦截或瞬时超时") + " " + blkItems.length + " " + T("笔份额（禁止勾选发出）：") + '</b> <button type="button" class="lm-mini-btn" id="lm-br-rescan"' + (st.running ? " disabled" : "") + ">🔄 重试这 " + blkItems.length + " 笔</button>" +
            blkItems.slice(0, 6).map(function (x) {
              return '<div class="lm-br-alert-row"><span>' + esc(x.id) + " · " + esc(x.amtNum) + " " + esc(x.tokenSym) + " · " + esc(x.err) + "</span></div>";
            }).join("") +
          "</div>"
        : "";

      var contractBoxHtml =
        '<div class="lm-br-mode lm-mt8">' +
          '<div class="lm-br-mtabs">' +
            '<button type="button" class="lm-mini-btn' + (st.mode === "pack" ? " hi" : "") + '" id="lm-br-mpack"' + (st.running ? " disabled" : "") + '>⚡ 打包模式（每 ' + maxCk + ' 笔合 1 笔 · 推荐）</button>' +
            '<button type="button" class="lm-mini-btn' + (st.mode === "direct" ? " hi" : "") + '" id="lm-br-mdirect"' + (st.running ? " disabled" : "") + '>🔁 直连逐笔模式（无需合约）</button>' +
          "</div>" +
          (st.mode === "pack"
            ? (hasContract
                ? '<div class="lm-br-cinfo ok">⚡ 零托管批量合约已就绪：<a class="mono" href="#/scan/' + esc(cfgB.batchSender) + '" target="_blank" rel="noopener">' + esc(cfgB.batchSender) + " ↗</a>（无管理员、不存币，发币前仅按当批精确额度 approve，发完自动归零）</div>"
                : '<div class="lm-br-cinfo warn"><span>🚀 <b>首次使用打包模式：</b>需先 1 键部署零托管 <code>AilgnsBatchTransfer</code> 合约（仅约 0.004 DAI Gas，无管理员不存币，部署一次永久复用；后端逐字节核验源码后自动绑定）。</span><button type="button" class="en-go sub lm-mt8" id="lm-br-deploy"' + (busy || st.deploying || st.running ? " disabled" : "") + ">" + (st.deploying ? "正在部署并核验字节码…" : "🚀 一键部署零托管批量发送合约") + "</button></div>")
            : '<div class="lm-br-cinfo">🔁 直连逐笔模式：不经过任何中间合约，按队列依次弹出钱包逐笔 <code>transfer</code> 并自动核销。</div>') +
        "</div>";

      var tokSyms = [];
      st.items.forEach(function (x) { if (tokSyms.indexOf(x.tokenSym) < 0) tokSyms.push(x.tokenSym); });
      var filterRowHtml =
        '<div class="lm-br-flt lm-mt8">' +
          '<div class="lm-rf-btns">' +
            '<button type="button" class="lm-mini-btn' + (st.tokenFilter === "ALL" ? " on" : "") + '" data-brflt="ALL">全部 (' + st.items.length + ")</button>" +
            tokSyms.map(function (sym) {
              var c = st.items.filter(function (x) { return x.tokenSym === sym; }).length;
              return '<button type="button" class="lm-mini-btn' + (st.tokenFilter === sym ? " on" : "") + '" data-brflt="' + esc(sym) + '">' + esc(sym) + " (" + c + ")</button>";
            }).join("") +
          "</div>" +
          '<div class="lm-rf-btns">' +
            '<button type="button" class="lm-mini-btn" id="lm-br-all"' + (st.running ? " disabled" : "") + ">全选通过</button>" +
            '<button type="button" class="lm-mini-btn" id="lm-br-none"' + (st.running ? " disabled" : "") + ">清空勾选</button>" +
            (e7702Items.length ? '<button type="button" class="lm-mini-btn" id="lm-br-no7702"' + (st.running ? " disabled" : "") + ">取消 7702</button>" : "") +
          "</div>" +
        "</div>";

      var shownItems = st.items.filter(function (x) { return st.tokenFilter === "ALL" || x.tokenSym === st.tokenFilter; });
      var listHtml =
        '<div class="lm-br-list lm-mt8">' +
          shownItems.map(function (x) {
            var badge = x.runState === "done"
              ? ('<span class="lm-st ok">🎉 已退清</span>')
              : x.runState === "sending"
                ? ('<span class="lm-st warn">⏳ 发送中</span>')
                : x.runState === "fail"
                  ? ('<span class="lm-st bad">❌ 失败</span>')
                  : x.scanState === "pending"
                    ? ('<span class="lm-st">核验中…</span>')
                    : x.scanState === "blocked"
                      ? ('<span class="lm-st bad">🚫 已拦截</span>')
                      : x.isRedirected
                        ? ('<span class="lm-st ok">🔄 改派新址</span>')
                        : x.is7702
                          ? ('<span class="lm-st warn">⚠️ 7702</span>')
                          : ('<span class="lm-st ok">✅ 通过</span>');
            var addrCell = x.isRedirected
              ? ('<code class="mono lm-addr-bad">' + esc(A.short(x.user)) + '</code> → <a class="mono lm-addr-safe" href="#/scan/' + esc(x.dest) + '" target="_blank" rel="noopener">' + esc(A.short(x.dest)) + '</a> <em class="lm-tail">' + esc(x.dest.slice(-4)) + "</em>")
              : ('<a class="mono" href="#/scan/' + esc(x.dest) + '" target="_blank" rel="noopener">' + esc(A.short(x.dest)) + '</a> <em class="lm-tail">' + esc(x.dest.slice(-4)) + "</em>");
            var dis = st.running || x.scanState !== "ok" || x.runState === "done";
            return '<label class="lm-br-row ' + (x.scanState === "blocked" ? "bad" : (x.isRedirected ? "redir" : (x.runState === "done" ? "done" : ""))) + '">' +
              '<input type="checkbox" data-brchk="' + esc(x.id) + '"' + (x.selected ? " checked" : "") + (dis ? " disabled" : "") + ">" +
              '<span class="lm-br-idx">#' + x.idx + "</span>" +
              '<span class="lm-br-amt"><b>' + esc(x.amtNum) + " " + esc(x.tokenSym) + "</b></span>" +
              '<span class="lm-br-dest">' + addrCell + (x.runTx ? (' · <a class="mono" href="#/scan/' + esc(x.runTx) + '" target="_blank" rel="noopener">查回执 ↗</a>') : "") + "</span>" +
              '<span class="lm-br-st">' + badge + "</span>" +
            "</label>";
          }).join("") +
        "</div>";

      var canGo = Boolean(
        st.phase !== "scanning" && !st.running && !busy &&
        batchRfDrafts.length === 0 &&
        planB.sel.length > 0 && planB.allEnough &&
        st.confirm1 && st.confirm2 &&
        (st.mode === "direct" || planB.usePack)
      );
      var c2Label = redirItems.length
        ? "② 我已核对被盗改派新地址准确无误，绝不向原被盗/黑客地址打款"
        : "② 已确认争议单已隔离跳过，绝不向黑名单/被盗/黑客地址打款";
      var footActsHtml = st.running
        ? '<div class="lm-br-foot"><div class="lm-m-acts">' +
            '<button type="button" class="en-un-btn ghost" id="lm-br-pause"' + (st.paused ? " disabled" : "") + ">" + (st.paused ? "⏸ 正在等当前批完成后暂停…" : "⏸ 暂停后续批次") + "</button>" +
            '<button type="button" class="en-go" disabled>⏳ 正在执行第 ' + st.curBatchIdx + " / " + st.totalBatches + " 批（已退清 " + st.doneCount + " 笔）…</button>" +
          "</div></div>"
        : '<div class="lm-br-foot"><div class="lm-aud-box">' +
            '<label class="lm-m-chk"><input type="checkbox" id="lm-br-c1"' + (st.confirm1 ? " checked" : "") + (st.phase === "scanning" ? " disabled" : "") + "><span>① 我已核对上方各币种应退总额与专户链上余额一致，所选条目均已通过 8 重链上核验</span></label>" +
            '<label class="lm-m-chk"><input type="checkbox" id="lm-br-c2"' + (st.confirm2 ? " checked" : "") + (st.phase === "scanning" ? " disabled" : "") + "><span>" + c2Label + "</span></label>" +
            '<div class="lm-m-acts">' +
              '<button type="button" class="en-un-btn ghost" id="lm-m-cancel"' + (busy ? " disabled" : "") + ">" + T("关闭") + "</button>" +
              '<button type="button" class="en-go" id="lm-br-go"' + (!canGo ? " disabled" : "") + ">" +
                (batchRfDrafts.length > 0
                  ? ("🚨 请先核销上方 " + batchRfDrafts.length + " 笔已广播交易（防重复发币已锁死）")
                  : (planB.wantPack && !planB.hasContract
                    ? ("🚀 请先点上方部署批量合约（部署后仅 " + planB.chunks.length + " 批打包交易）")
                    : ("💸 一键批量退回（已选 " + planB.sel.length + " 笔 · 共 " + planB.chunks.length + (planB.usePack ? " 批打包交易" : " 笔直连交易") + "）"))) +
              "</button>" +
            "</div>" +
          "</div></div>";

      html =
        '<div class="modal-box lm-m-box wide lm-br-modal">' +
          '<div class="lm-m-hd"><b>⚡ ' + T("一键批量退款工作台（链上全量核验 + 防重退）") + '</b><button type="button" class="lm-m-x" id="lm-m-close"' + (st.running || st.deploying ? " disabled" : "") + ' aria-label="' + T("关闭") + '">✕</button></div>' +
          '<div class="lm-br-scroll">' +
            '<div class="lm-m-note ' + (st.phase === "done" ? "ok" : "warn") + '" id="lm-br-log">' + esc(st.runLog) + "</div>" +
            (st.heldCount > 0 ? ('<div class="lm-m-note warn">⏸ <b>已自动隔离跳过 ' + st.heldCount + ' 笔「争议暂缓」订单</b>，绝不混入本次批量退款（核实完毕解除暂缓后再单独处理）。</div>') : "") +
            scanBarHtml +
            draftBannerHtml +
            (st.phase !== "scanning" ? (tokSumHtml + redirHtml + e7702Html + blkHtml + contractBoxHtml + filterRowHtml + listHtml) : "") +
          "</div>" +
          footActsHtml +
        "</div>";
    } else if (st.kind === "admin_hold") {
      var eh = st.entry;
      html =
        '<div class="modal-box lm-m-box">' +
          '<div class="lm-m-hd"><b>⏸ ' + T("标记为争议订单 · 暂缓不退") + '</b><button type="button" class="lm-m-x" id="lm-m-close" aria-label="' + T("关闭") + '">✕</button></div>' +
          '<div class="lm-m-kv">' +
            '<div><span>份额 / 金额</span><b class="mono">' + esc(eh.id) + " · " + esc(eh.amtNum) + " " + esc(eh.tokenSym) + "</b></div>" +
            '<div><span>客户钱包</span><code class="mono">' + esc(eh.user) + "</code></div>" +
          "</div>" +
          '<div class="lm-m-note warn">⏸ 标为争议暂缓后，该笔订单会立即移入上方「争议暂缓区」，<b>后端与前端双层锁死禁止单笔/批量退款</b>，直到你人工核实完点「解除暂缓」为止。</div>' +
          '<div class="lm-fgrid lm-mt8">' +
            '<label><span>争议分类</span><select id="lm-m-hd-cat">' +
              '<option value="stolen_dispute"' + (st.category === "stolen_dispute" ? " selected" : "") + ">🔴 被盗归属争议（多方主张 / 黑客冒领）</option>" +
              '<option value="eip7702_review"' + (st.category === "eip7702_review" ? " selected" : "") + ">🟠 EIP-7702 合约钱包待核实</option>" +
              '<option value="ticket_dispute"' + (st.category === "ticket_dispute" ? " selected" : "") + ">🟡 工单金额疑问 / 资产核对</option>" +
              '<option value="other_hold"' + (st.category === "other_hold" ? " selected" : "") + ">⏸ 其它人工暂缓原因</option>" +
            "</select></label>" +
            '<label><span>关联工单号（选填，如 770/779/780）</span><input id="lm-m-hd-tk" type="text" placeholder="选填" value="' + esc(st.ticketId || "") + '"></label>' +
            '<label><span>暂缓原因说明</span><input id="lm-m-hd-why" type="text" placeholder="如：被盗地址收到多方工单争议，核实真失主后再退" value="' + esc(st.reason || "") + '"></label>' +
          "</div>" +
          '<div class="lm-m-acts">' +
            '<button type="button" class="en-un-btn ghost" id="lm-m-cancel"' + (busy ? " disabled" : "") + ">" + T("取消") + "</button>" +
            '<button type="button" class="en-go sub" id="lm-m-hd-go"' + (busy ? " disabled" : "") + ">" + (busy ? "保存中…" : "⏸ 确认挂起 · 暂不退款") + "</button>" +
          "</div>" +
        "</div>";
    }

    if (wasOpen) host.classList.add("lm-m-open");
    else host.classList.remove("lm-m-open");
    host.hidden = false;
    host.innerHTML = html;
    if (!wasOpen) {
      setTimeout(function () { if (modalState && host && !host.hidden) host.classList.add("lm-m-open"); }, 360);
    }
    if (wasOpen && prevScrollTop > 0) {
      var nextScrollEl = host.querySelector(".lm-br-scroll") || host.querySelector(".lm-m-box");
      if (nextScrollEl) nextScrollEl.scrollTop = prevScrollTop;
    }

    // 绑定弹窗事件（严禁内联 onclick，严格符合 CSP）
    var closeFn = function () { if (!busy && !(st && (st.running || st.deploying))) closeModal(true); };
    var bx = document.getElementById("lm-m-close"); if (bx) bx.onclick = closeFn;
    var bc = document.getElementById("lm-m-cancel"); if (bc) bc.onclick = closeFn;
    // 资金退款/争议锁单弹窗严禁点背景遮罩误触闪退，只允许点右上角 ✕ 或「关闭」按钮退出
    var allowBackdropClose = (st.kind !== "admin_batch_refund" && st.kind !== "admin_audit" && st.kind !== "admin_hold");
    host.onclick = function (ev) { if (allowBackdropClose && ev.target === host) closeFn(); };

    if (st.kind === "cust_refund" || st.kind === "cust_cancel") {
      var c1 = document.getElementById("lm-m-c1");
      if (c1) c1.onchange = function () { st.confirmed = !!c1.checked; var g = document.getElementById("lm-m-go"); if (g) g.disabled = busy || !st.confirmed; };
      var go = document.getElementById("lm-m-go");
      if (go) go.onclick = function () { if (st.confirmed) doRefundToggle(st.entry.id, st.kind === "cust_cancel"); };
    } else if (st.kind === "admin_cancel") {
      var ac1 = document.getElementById("lm-m-c1");
      if (ac1) ac1.onchange = function () { st.confirmed = !!ac1.checked; var g = document.getElementById("lm-m-go"); if (g) g.disabled = busy || !st.confirmed; };
      var ago = document.getElementById("lm-m-go");
      if (ago) ago.onclick = function () { if (st.confirmed) doAdminCancelRefund(st.entry); };
    } else if (st.kind === "admin_audit") {
      var syncChecks = function () {
        var bSend = document.getElementById("lm-m-send");
        if (bSend) bSend.disabled = busy || !(st.c1 && st.c2 && st.c3);
      };
      var k1 = document.getElementById("lm-m-c1"); if (k1) k1.onchange = function () { st.c1 = !!k1.checked; syncChecks(); };
      var k2 = document.getElementById("lm-m-c2"); if (k2) k2.onchange = function () { st.c2 = !!k2.checked; syncChecks(); };
      var k3 = document.getElementById("lm-m-c3"); if (k3) k3.onchange = function () { st.c3 = !!k3.checked; syncChecks(); };
      var bs = document.getElementById("lm-m-send");
      if (bs && st.res && st.res.audit) bs.onclick = function () { if (st.c1 && st.c2 && st.c3) doAdminSendRefund(st.res.audit, st.lockToken); };
      var bd = document.getElementById("lm-m-bind-draft");
      if (bd) bd.onclick = function () {
        var dr = refundDraft[st.entry.id];
        if (dr && dr.tx) doAdminBindRefundTx(st.entry, dr.tx, st.lockToken);
      };
      Array.prototype.forEach.call(host.querySelectorAll("[data-bindtx]"), function (b) {
        b.onclick = function () { doAdminBindRefundTx(st.entry, b.getAttribute("data-bindtx"), st.lockToken); };
      });
      var mtx = document.getElementById("lm-m-mtx");
      if (mtx) mtx.oninput = function () { st.manualTx = mtx.value; };
      var mgo = document.getElementById("lm-m-mgo");
      if (mgo) mgo.onclick = function () { doAdminBindRefundTx(st.entry, (mtx ? mtx.value : st.manualTx), st.lockToken); };
      var bnow = document.getElementById("lm-m-blnow");
      if (bnow && st.entry) bnow.onclick = function () {
        var enB = st.entry;
        closeModal(true);
        openAdminBlacklistModal(enB.user, T("核验发现风险/疑似被盗，防盗冻结禁止原路退款"), "", "stolen");
      };
    } else if (st.kind === "admin_blacklist") {
      var bGo = document.getElementById("lm-m-bl-go");
      if (bGo) bGo.onclick = function () {
        var aEl = document.getElementById("lm-m-bl-addr");
        var kEl = document.getElementById("lm-m-bl-kind");
        var tEl = document.getElementById("lm-m-bl-tk");
        var wEl = document.getElementById("lm-m-bl-why");
        doAddBlacklist(aEl ? aEl.value : st.addr, wEl ? wEl.value : st.reason, tEl ? tEl.value : st.ticketId, kEl ? kEl.value : st.blKind);
      };
    } else if (st.kind === "admin_safe_refund") {
      var srGo = document.getElementById("lm-m-sr-go");
      if (srGo) srGo.onclick = function () {
        var toEl = document.getElementById("lm-m-sr-to");
        var tkEl = document.getElementById("lm-m-sr-tk");
        var ntEl = document.getElementById("lm-m-sr-note");
        doSetSafeRefund(st.addr, toEl ? toEl.value : "", tkEl ? tkEl.value : "", ntEl ? ntEl.value : "");
      };
    } else if (st.kind === "admin_batch_refund") {
      var fillEl = document.getElementById("lm-br-fill");
      if (fillEl && st.totalScan > 0) fillEl.style.width = Math.round((st.doneScan / st.totalScan) * 100) + "%";
      var bDep = document.getElementById("lm-br-deploy");
      if (bDep) bDep.onclick = doDeployBatchSender;
      var mP = document.getElementById("lm-br-mpack");
      if (mP) mP.onclick = function () { if (!st.running) { st.mode = "pack"; paintModal(); } };
      var mD = document.getElementById("lm-br-mdirect");
      if (mD) mD.onclick = function () { if (!st.running) { st.mode = "direct"; paintModal(); } };
      Array.prototype.forEach.call(host.querySelectorAll("[data-brflt]"), function (b) {
        b.onclick = function () { st.tokenFilter = b.getAttribute("data-brflt") || "ALL"; paintModal(); };
      });
      var bAll = document.getElementById("lm-br-all");
      if (bAll) bAll.onclick = function () {
        if (st.running) return;
        st.items.forEach(function (x) { if (x.scanState === "ok" && x.runState !== "done" && (st.tokenFilter === "ALL" || x.tokenSym === st.tokenFilter)) x.selected = true; });
        paintModal();
      };
      var bNone = document.getElementById("lm-br-none");
      if (bNone) bNone.onclick = function () {
        if (st.running) return;
        st.items.forEach(function (x) { if (st.tokenFilter === "ALL" || x.tokenSym === st.tokenFilter) x.selected = false; });
        paintModal();
      };
      var bNo77 = document.getElementById("lm-br-no7702");
      if (bNo77) bNo77.onclick = function () {
        if (st.running) return;
        st.items.forEach(function (x) { if (x.is7702) x.selected = false; });
        paintModal();
      };
      Array.prototype.forEach.call(host.querySelectorAll("[data-brchk]"), function (cb) {
        cb.onchange = function () {
          var id = cb.getAttribute("data-brchk");
          var it = st.items.find(function (x) { return x.id === id; });
          if (it && it.scanState === "ok" && it.runState !== "done") { it.selected = !!cb.checked; paintModal(); }
        };
      });
      var syncBatchGoBtn = function () {
        var bGo2 = document.getElementById("lm-br-go");
        if (!bGo2) return;
        var pNow = batchPlanOf(st);
        var okNow = Boolean(
          st.phase !== "scanning" && !st.running && !busy &&
          batchRfDrafts.length === 0 &&
          pNow.sel.length > 0 && pNow.allEnough &&
          st.confirm1 && st.confirm2 &&
          (st.mode === "direct" || pNow.usePack)
        );
        bGo2.disabled = !okNow;
      };
      var bc1 = document.getElementById("lm-br-c1");
      if (bc1) bc1.onchange = function () { st.confirm1 = !!bc1.checked; syncBatchGoBtn(); };
      var bc2 = document.getElementById("lm-br-c2");
      if (bc2) bc2.onchange = function () { st.confirm2 = !!bc2.checked; syncBatchGoBtn(); };
      var bGo = document.getElementById("lm-br-go");
      if (bGo) bGo.onclick = doRunBatchRefund;
      var bRescan = document.getElementById("lm-br-rescan");
      if (bRescan && st.rescanFailed) bRescan.onclick = st.rescanFailed;
      var bPause = document.getElementById("lm-br-pause");
      if (bPause) bPause.onclick = function () { st.paused = true; paintModal(); };
      Array.prototype.forEach.call(host.querySelectorAll("[data-settlebdr]"), function (b) {
        b.onclick = function () { doSettleBatchDraft(Number(b.getAttribute("data-settlebdr"))); };
      });
    } else if (st.kind === "admin_hold") {
      var hdGo = document.getElementById("lm-m-hd-go");
      if (hdGo) hdGo.onclick = function () {
        var cEl = document.getElementById("lm-m-hd-cat");
        var tEl = document.getElementById("lm-m-hd-tk");
        var wEl = document.getElementById("lm-m-hd-why");
        doSetRefundHold(st.entry.id, true, cEl ? cEl.value : "other_hold", wEl ? wEl.value : "", tEl ? tEl.value : "");
      };
    }
  }

  // ---------- 5. 专户工作台动作 ----------
  function doSaveConfig() {
    if (busy) return;
    var cur = (apiData && apiData.cfg) || {};
    var vEl = document.getElementById("lm-cfg-vault");
    var dmEl = document.getElementById("lm-cfg-domain");
    var rEl = document.getElementById("lm-cfg-recoup");
    var dEl = document.getElementById("lm-cfg-lock");
    var sEl = document.getElementById("lm-cfg-settle");
    var pEl = document.getElementById("lm-cfg-paused");
    var amEl = document.getElementById("lm-cfg-automatch");
    var prEl = document.getElementById("lm-cfg-prio");
    var kEl = document.getElementById("lm-cfg-key");
    var vault = vEl ? vEl.value.trim() : (cur.vault || "");
    var vDom = dmEl ? dmEl.value.trim() : (cur.vaultDomain || "");
    if (!/^0x[0-9a-fA-F]{40}$/.test(vault)) { say(T("请填入正确的 0x 开头 42 位普通钱包地址"), "bad"); return; }
    if (kEl && kEl.value.trim()) {
      adminKeyInput = kEl.value.trim();
      try { sessionStorage.setItem(KEY_CACHE, adminKeyInput); } catch (e) {}
    }
    busy = true; paintBody();
    signAdminPayload("set_config", vault.slice(0, 12), {
      vault: vault,
      vaultDomain: vDom,
      recoupBps: Math.round(Number(rEl ? rEl.value : ((cur.recoupBps || 350) / 100)) * 100),
      lockDays: Math.round(Number(dEl ? dEl.value : (cur.lockDays || 30))),
      settleEveryDays: Math.round(Number(sEl ? sEl.value : (cur.settleEveryDays || 3))),
      paused: pEl ? !!pEl.checked : !!cur.paused,
      autoMatchVault: amEl ? !!amEl.checked : (cur.autoMatchVault !== false),
      matchPriority: prEl ? prEl.value : (cur.matchPriority || "lgns_first")
    }).then(postApi).then(function (res) {
      busy = false; cfgEditOpen = false;
      if (res && res.cfg) {
        saveCfgGuard(res.cfg, res.chain);
        if (apiData) { apiData.cfg = Object.assign({}, apiData.cfg, res.cfg); if (res.chain) apiData.chain = res.chain; }
      }
      say("✅ " + (res && res.cfg && res.cfg.vaultDomain ? (T("专户与官方域名") + " " + res.cfg.vaultDomain + " " + T("已完成链上双核验并保存！")) : T("专户配置已保存并立即生效！")), "ok");
      paintAll();
      return Promise.all([loadVaultTurbine(), loadDomainVerify()]).then(function () { if (A.isCurrent(pageId)) paintAll(); });
    }).catch(function (e) {
      busy = false; say(K().niceError(e), "bad"); paintBody();
    });
  }

  function opCreateBatch() {
    if (busy) return;
    var daysVal = Number((document.getElementById("lm-nb-days") || {}).value || newCountdownDays || "2");
    var procVal = Number((document.getElementById("lm-nb-pdays") || {}).value || newProcessDays || "1");
    var lockD = Number((document.getElementById("lm-nb-lock") || {}).value || (apiData && apiData.cfg && apiData.cfg.lockDays) || "30");
    var setD = Number((document.getElementById("lm-nb-settle") || {}).value || (apiData && apiData.cfg && apiData.cfg.settleEveryDays) || "3");
    if (!(daysVal >= 0.1 && daysVal <= 30)) { say(T("倒计时天数需在 0.1 ~ 30 天之间（默认 2 天）"), "bad"); return; }
    if (!(procVal >= 0 && procVal <= 7)) { say(T("处理期天数需在 0 ~ 7 天之间（默认 1 天）"), "bad"); return; }
    busy = true; paintBody();
    signAdminPayload("create_batch", newPoolId, { poolId: newPoolId, unlimited: true, countdownDays: daysVal, processDays: procVal, lockDays: lockD, settleEveryDays: setD })
      .then(postApi)
      .then(function (res) {
        busy = false; createOpen = false;
        if (res && res.batch) selBatchId = res.batch.id;
        say("🎉 " + batchLabel(res && res.batch) + "（" + daysVal + " 天拼车 + " + procVal + " 天处理期 · 不限额度）" + T("已开放拼车！三币均可参与。"), "ok");
        return refreshAll();
      }).catch(function (e) {
        busy = false; say(K().niceError(e), "bad"); paintBody();
      });
  }

  function opSetBatchCountdown(batchId, opts) {
    if (busy || !batchId) return;
    busy = true; paintBody();
    var payload = Object.assign({ batchId: batchId }, opts || {});
    signAdminPayload("set_batch_countdown", batchId, payload)
      .then(postApi)
      .then(function (res) {
        busy = false;
        if (opts && opts.finishProcessNow) say("🚀 " + batchId + " 已结束倒计时，状态已切换为「发车中」（前台不再受理新退回申请）！", "ok");
        else if (opts && opts.ailOnly !== undefined && !opts.countdownDays && !opts.closeNow && !opts.addDays) say(opts.ailOnly ? ("🔥 " + batchId + " 已切换为「仅收 AiLGNS」模式（暂停对手币新单）！") : ("🔓 " + batchId + " 已恢复三币正常收单！"), "ok");
        else if (opts && opts.closeNow) say("🛠️ " + batchId + " 已提前截止收单并进入 1 天处理期（对账核验 & 受理发车前退款）！", "ok");
        else if (opts && opts.addDays) say("⏱ " + batchId + " 倒计时已顺延 +" + opts.addDays + " 天！", "ok");
        else say("⏱ " + batchId + " 已重设为 " + (res && res.batch && res.batch.countdownDays || opts.countdownDays || 2) + " 天拼车 + " + (res && res.batch && res.batch.processDays != null ? res.batch.processDays : 1) + " 天处理期！", "ok");
        return refreshAll();
      }).catch(function (e) {
        busy = false; say(K().niceError(e), "bad"); paintBody();
      });
  }

  function opManualLaunchTx(batchId, inputId) {
    if (busy) return;
    var tx = ((document.getElementById(inputId) || {}).value || "").trim();
    if (!/^0x[0-9a-fA-F]{64}$/.test(tx)) { say(T("请粘贴正确的 0x 开头 66 位官方质押交易号"), "bad"); return; }
    busy = true; paintBody();
    signAdminPayload("launch_batch", batchId, { batchId: batchId, stakeTx: tx })
      .then(postApi)
      .then(function (res) {
        busy = false;
        say("🚀 " + ((res && res.batch && res.batch.title) || batchId) + " " + T("手动质押交易已核验登记起息！"), "ok", tx);
        return refreshAll();
      }).catch(function (e) {
        busy = false; say(K().niceError(e), "bad"); paintBody();
      });
  }

  function opCloseEmptyBatch(batchId) {
    if (busy) return;
    busy = true; paintBody();
    signAdminPayload("close_empty_batch", batchId, { batchId: batchId })
      .then(postApi)
      .then(function () { busy = false; say("✅ " + T("空期次已关闭。"), "ok"); return refreshAll(); })
      .catch(function (e) { busy = false; say(K().niceError(e), "bad"); paintBody(); });
  }

  function opVaultFillSide(batchId, side, inputId) {
    if (busy) return;
    var val = Number((document.getElementById(inputId) || {}).value || "0");
    if (!(val > 0)) { say(T("请输入要计入本期的专户余额数量"), "bad"); return; }
    busy = true; paintBody();
    signAdminPayload("vault_fill_side", batchId, { batchId: batchId, side: side, amt: val })
      .then(postApi)
      .then(function () {
        busy = false;
        say("✅ " + T("已将专户余额计入本期拼车进度！"), "ok");
        return refreshAll();
      }).catch(function (e) {
        busy = false; say(K().niceError(e), "bad"); paintBody();
      });
  }

  function opVaultUnfill(entryId) {
    if (busy || !entryId) return;
    busy = true; paintBody();
    signAdminPayload("vault_unfill", entryId, { entryId: entryId })
      .then(postApi)
      .then(function () {
        busy = false;
        say("↩️ " + T("已撤回该笔专户虚拟计入，余额已释放！"), "ok");
        return refreshAll();
      }).catch(function (e) {
        busy = false; say(K().niceError(e), "bad"); paintBody();
      });
  }

  function opAutoMatchVault() {
    if (busy) return;
    busy = true; paintBody();
    signAdminPayload("auto_match_vault", "all", {})
      .then(postApi)
      .then(function (res) {
        busy = false;
        var sum = res && res.totalAllocatedAil ? fmtNum(res.totalAllocatedAil, 4) : "0";
        var allocs = (res && res.matchedBatches) || [];
        var det = allocs.length
          ? ("（" + allocs.map(function (al) { return (al.poolId === "lgns" ? "LGNS 池" : "gLGNS 池") + " 已配平 " + fmtNum(al.matchedAil, 2) + " AiLGNS"; }).join(" · ") + "）")
          : "（当前无待配资金）";
        say("⚡ " + T("已完成跨池智能撮合（共调配") + " " + sum + " AiLGNS）" + det, "ok");
        return refreshAll();
      }).catch(function (e) {
        busy = false; say(K().niceError(e), "bad"); paintBody();
      });
  }

  function opSyncVaultTxs() {
    if (busy) return;
    busy = true;
    say("🔄 " + T("正在从链上扫描官方专户转入记录并全量对账补录…"), "");
    paintBody();
    signAdminPayload("sync_vault_txs", "vault", { maxImport: 12, maxPages: 6 }).then(function (authBase) {
      var tot = 0, step = 0;
      function runStep(cursor) {
        step++;
        var payload = Object.assign({}, authBase, { maxImport: 12, maxPages: 6 });
        if (cursor) payload.cursor = cursor;
        return postApi(payload).then(function (res) {
          tot += (res && Number(res.imported)) || 0;
          if (res && !res.done && step < 15) {
            say("🔄 " + T("正在分段扫描链上记录…（已补录") + " " + tot + " " + T("笔）"), "");
            return runStep(res.nextCursor);
          }
          return res;
        });
      }
      return runStep(null).then(function (lastRes) {
        busy = false;
        say(tot > 0
          ? ("✅ " + T("全量链上对账完成！本次新补录") + " " + tot + " " + T("笔转账，总份额") + " " + ((lastRes && lastRes.totalEntries) || 0) + " " + T("笔"))
          : ("✅ " + T("全量链上对账完成，暂未发现漏单")), "ok");
        return refreshAll();
      });
    }).catch(function (e) {
      busy = false; say(K().niceError(e), "bad"); paintBody();
    });
  }

  function opRefundEntry(en) {
    openAdminRefundAudit(en);
  }

  // 一键整期统一发车：官方 HelixRouter.addLiquidity (0%税) → GaugeLPManager.deposit → 核验登记全期起息
  function opLaunchBatch(bt) {
    if (busy) return;
    var cfg = apiData && apiData.cfg, p = POOL_MAP[bt.poolId];
    if (!cfg || !cfg.vault || !p) return;
    busy = true; paintBody();
    try { K().useMarket("ailgns"); } catch (e) {}
    K().ready().then(function () {
      account = low(K().account());
      if (account !== low(cfg.vault)) throw new Error(T("请先切换钱包为专户地址") + "（" + A.short(cfg.vault) + "）再一键发车");
      var qAil = BigInt(bt.ailQueuedWei || "0"), qB = BigInt(bt.tokBQueuedWei || "0");
      if (qAil <= 0n || qB <= 0n) throw new Error(T("左右两端都需要有拼车资金才能发车"));

      return A.rpcMany([
        ["eth_call", [{ to: p.pair, data: SEL.reserves }, "latest"]],
        ["eth_call", [{ to: AILGNS, data: SEL.bal + u(account) }, "latest"]],
        ["eth_call", [{ to: p.tokAddr, data: SEL.bal + u(account) }, "latest"]],
        ["eth_call", [{ to: p.pair, data: SEL.bal + u(account) }, "latest"]]
      ]).then(function (rs) {
        var r0 = bi(word(rs[0], 0)), r1 = bi(word(rs[0], 1));
        var vAil = bi(rs[1]), vB = bi(rs[2]), lpBefore = bi(rs[3]);
        if (r0 <= 0n || r1 <= 0n) throw new Error(T("池子储备读取失败"));
        var useA = qAil < vAil ? qAil : vAil;
        var useB = qB < vB ? qB : vB;
        // 按当前池子真实比例取双边可配平最大值（留 0.2% 滑点余量，路由自动按精确比例扣币）
        var bNeedForA = (useA * r1) / r0;
        var ailSend, bSend;
        if (bNeedForA <= useB) {
          ailSend = useA;
          bSend = bNeedForA * 1003n / 1000n;
          if (bSend > useB) bSend = useB;
        } else {
          bSend = useB;
          ailSend = (useB * r0 / r1) * 1003n / 1000n;
          if (ailSend > useA) ailSend = useA;
        }
        if (ailSend <= 0n || bSend <= 0n) throw new Error(T("专户双边余额不足以配对"));
        var minA = ailSend * 96n / 100n, minB = bSend * 96n / 100n;
        var dl = BigInt(Math.floor(Date.now() / 1000) + 1200);

        return ensureApprove(AILGNS, HELIX_ROUTER, ailSend, T("授权 AiLGNS 给官方路由"))
          .then(function () { return ensureApprove(p.tokAddr, HELIX_ROUTER, bSend, T("授权") + " " + p.tokSym + " " + T("给官方路由")); })
          .then(function () {
            say(T("正在整期统一 0 税合成") + " " + p.name + " LP…", "");
            var data = SEL.addLp + u(AILGNS) + u(p.tokAddr) + u(ailSend) + u(bSend) + u(minA) + u(minB) + u(account) + u(dl);
            return K().send(HELIX_ROUTER, data, function (m) { say(m, ""); }, T("整期 0 税合成 LP"));
          })
          .then(function (ltx) {
            var addLpTx = (ltx && (ltx.transactionHash || (typeof ltx === "string" ? ltx : ""))) || "";
            return A.rpcMany([
              ["eth_call", [{ to: p.pair, data: SEL.bal + u(account) }, "latest"]],
              ["eth_call", [{ to: AILGNS, data: SEL.bal + u(account) }, "latest"]],
              ["eth_call", [{ to: p.tokAddr, data: SEL.bal + u(account) }, "latest"]]
            ]).then(function (rs2) {
              var lpAfter = bi(rs2[0]), lpGot = lpAfter > lpBefore ? lpAfter - lpBefore : lpAfter;
              var ailUsedWei = vAil > bi(rs2[1]) ? (vAil - bi(rs2[1])) : ailSend;
              var bUsedWei = vB > bi(rs2[2]) ? (vB - bi(rs2[2])) : bSend;
              var ailUsedNum = toNum(ailUsedWei, 18);
              var bUsedNum = toNum(bUsedWei, p.tokDec);
              if (lpGot <= 0n) throw new Error(T("未检测到新增 LP，请检查链上记录"));
              return ensureApprove(p.pair, GAUGE_MGR, lpGot, T("授权 LP 给官方 Gauge"))
                .then(function () {
                  say(T("正在一次性押入官方 Gauge 开始产息…"), "");
                  return K().send(GAUGE_MGR, SEL.deposit + u(p.pair) + u(lpGot), function (m) { say(m, ""); }, T("整期质押进官方 Gauge"));
                })
                .then(function (stx) {
                  var stakeTx = (stx && (stx.transactionHash || (typeof stx === "string" ? stx : ""))) || "";
                  return signAdminPayload("launch_batch", bt.id, {
                    batchId: bt.id,
                    addLpTx: addLpTx,
                    stakeTx: stakeTx,
                    ailUsed: ailUsedNum,
                    tokBUsed: bUsedNum,
                    ailUsedWei: ailUsedWei.toString(),
                    tokBUsedWei: bUsedWei.toString()
                  }).then(postApi).then(function (res) { return { stakeTx: stakeTx, res: res }; });
                });
            });
          });
      });
    }).then(function (r) {
      busy = false;
      var extra = r && r.res && r.res.rolloverCount > 0 ? (" " + T("多余未配满部分（") + r.res.rolloverCount + " " + T("笔）已自动顺延进下期队首！")) : "";
      say("🚀 " + bt.title + " " + T("已按配平额度") + " " + fmtNum((r && r.res && r.res.launchedAil) || 0, 4) + " AiLGNS " + T("发车起息！") + extra, "ok", r && r.stakeTx);
      return refreshAll();
    }).catch(function (e) {
      busy = false; say(K().niceError(e), "bad"); paintBody();
    });
  }

  // 每 3 天收息 3 步（智能按钮自动引导当前那 1 步）
  function opClaimGauge(pid) {
    if (busy) return;
    var cfg = apiData && apiData.cfg, p = POOL_MAP[pid];
    if (!cfg || !cfg.vault) return;
    busy = true; paintBody();
    try { K().useMarket("ailgns"); } catch (e) {}
    K().ready().then(function () {
      account = low(K().account());
      if (account !== low(cfg.vault)) throw new Error(T("请先切换钱包为专户地址") + "（" + A.short(cfg.vault) + "）");
      return K().send(GAUGE_MGR, SEL.claim + u(p.pair), function (m) { say(m, ""); }, T("领取") + " " + p.name + " " + T("排放"));
    }).then(function (tx) {
      var txh = (tx && (tx.transactionHash || (typeof tx === "string" ? tx : ""))) || "";
      busy = false;
      say("✅ " + p.name + " " + T("收益已领入涡轮，现在点下一步垫 DAI 激活涡轮！"), "ok", txh);
      return refreshAll();
    }).catch(function (e) {
      busy = false; say(K().niceError(e), "bad"); paintBody();
    });
  }

  function opActivateTurbine() {
    if (busy || !vaultLocks || !(vaultLocks.waitAmt > 0n) || !vaultLocks.quote) return;
    var cfg = apiData && apiData.cfg;
    if (!cfg || !cfg.vault) return;
    busy = true; paintBody();
    try { K().useMarket("ailgns"); } catch (e) {}
    K().ready().then(function () {
      account = low(K().account());
      if (account !== low(cfg.vault)) throw new Error(T("请先切换钱包为专户地址") + "（" + A.short(cfg.vault) + "）");
      var maxDai = vaultLocks.quote.total * 101n / 100n;
      var dl = BigInt(Math.floor(Date.now() / 1000) + 1800);
      return ensureApprove(DAI, TURBINE, maxDai, T("授权 DAI 激活官方涡轮"))
        .then(function () {
          say(T("正在激活官方涡轮（等量市价 AiLGNS 立即回专户，排放锁 24h）…"), "");
          return K().send(TURBINE, SEL.turbActivate + u(vaultLocks.waitAmt) + u(maxDai) + u(dl), function (m) { say(m, ""); }, T("激活官方涡轮"));
        });
    }).then(function (tx) {
      var txh = (tx && (tx.transactionHash || (typeof tx === "string" ? tx : ""))) || "";
      busy = false;
      say("✅ " + T("涡轮已激活！24h 后点一下「一键解锁并 541 分账」即可完成本轮 3 天结算。"), "ok", txh);
      return refreshAll();
    }).catch(function (e) {
      busy = false; say(K().niceError(e), "bad"); paintBody();
    });
  }

  function opUnlockAndSettle(poolScope) {
    if (busy || !vaultLocks || !vaultLocks.readyIds.length) return;
    var cfg = apiData && apiData.cfg;
    if (!cfg || !cfg.vault) return;
    busy = true; paintBody();
    try { K().useMarket("ailgns"); } catch (e) {}
    K().ready().then(function () {
      account = low(K().account());
      if (account !== low(cfg.vault)) throw new Error(T("请先切换钱包为专户地址") + "（" + A.short(cfg.vault) + "）");
      var ids = vaultLocks.readyIds;
      var data = SEL.turbUnlock + u(32) + u(ids.length) + ids.map(function (id) { return u(id); }).join("");
      say(T("正在解锁") + " " + ids.length + " " + T("笔到期涡轮并自动按 541 分账…"), "");
      return K().send(TURBINE, data, function (m) { say(m, ""); }, T("解锁涡轮并 541 分账"));
    }).then(function (tx) {
      var txh = (tx && (tx.transactionHash || (typeof tx === "string" ? tx : ""))) || "";
      return signAdminPayload("settle_unlock", txh.slice(0, 12), { unlockTx: txh, poolId: poolScope || "all" }).then(postApi).then(function (res) { return { txh: txh, round: res.round }; });
    }).then(function (r) {
      busy = false;
      say("🎉 " + T("本轮 541 分账完成！毛") + " " + fmtNum(r.round.grossAil, 4) + " → " + T("净分") + " " + fmtNum(r.round.netAil, 4) + " AiLGNS（AiLGNS 端 50% / 对方端 40% / 平台 10%）。", "ok", r.txh);
      return refreshAll();
    }).catch(function (e) {
      busy = false; say(K().niceError(e), "bad"); paintBody();
    });
  }

  function opManualSettleTx() {
    if (busy) return;
    var tx = ((document.getElementById("lm-settle-tx") || {}).value || "").trim();
    var sc = (document.getElementById("lm-settle-pool") || {}).value || "all";
    if (!/^0x[0-9a-fA-F]{64}$/.test(tx)) { say(T("请粘贴正确的 0x 开头 66 位交易哈希"), "bad"); return; }
    busy = true; paintBody();
    signAdminPayload("settle_unlock", tx.slice(0, 12), { unlockTx: tx, poolId: sc })
      .then(postApi)
      .then(function (res) {
        busy = false;
        say("🎉 " + T("核验分账完成！净分") + " " + fmtNum(res.round.netAil, 4) + " AiLGNS。", "ok", tx);
        return refreshAll();
      }).catch(function (e) {
        busy = false; say(K().niceError(e), "bad"); paintBody();
      });
  }

  // 满 30 天部分/全部统一撤出：只拆申请撤出的 LP 占比，不撤的人原地 0 POL 损耗续期
  function opProcessBatchExit(bt) {
    if (busy || !bt || !bt.exitPlan) return;
    var cfg = apiData && apiData.cfg, p = POOL_MAP[bt.poolId];
    if (!cfg || !cfg.vault || !p) return;
    busy = true; paintBody();
    try { K().useMarket("ailgns"); } catch (e) {}
    K().ready().then(function () {
      account = low(K().account());
      if (account !== low(cfg.vault)) throw new Error(T("请先切换钱包为专户地址") + "（" + A.short(cfg.vault) + "）");
      return A.rpcMany([
        ["eth_call", [{ to: GAUGE_MGR, data: SEL.lpOf + u(p.pair) + u(account) }, "latest"]],
        ["eth_call", [{ to: p.pair, data: SEL.bal + u(account) }, "latest"]]
      ]).then(function (rs) {
        var stakedLp = bi(rs[0]), lpBefore = bi(rs[1]);
        var reqLp = BigInt(bt.exitPlan.exitLp || "0");
        if (stakedLp <= 0n || reqLp <= 0n) throw new Error(T("链上没有可撤出的 LP"));
        var exitLp = reqLp > stakedLp ? stakedLp : reqLp;
        say(T("第 1/2 步：从官方 Gauge 撤出本轮申请份额（约") + " " + bt.exitPlan.exitPct + "% LP，不撤的人原地不动）…", "");
        return K().send(GAUGE_MGR, SEL.exit + u(p.pair) + u(exitLp), function (m) { say(m, ""); }, T("部分撤押官方 Gauge"))
          .then(function (etx) {
            var exitTx = (etx && (etx.transactionHash || (typeof etx === "string" ? etx : ""))) || "";
            return A.rpc("eth_call", [{ to: p.pair, data: SEL.bal + u(account) }, "latest"]).then(function (lpH) {
              var lpAfter = bi(lpH), lpGot = lpAfter > lpBefore ? lpAfter - lpBefore : lpAfter;
              if (lpGot <= 0n) throw new Error(T("未检测到撤回的 LP"));
              var dl = BigInt(Math.floor(Date.now() / 1000) + 1200);
              return ensureApprove(p.pair, HELIX_ROUTER, lpGot, T("授权 LP 给官方路由拆池"))
                .then(function () {
                  say(T("第 2/2 步：0 税拆回 AiLGNS + ") + p.tokSym + T(" 原单币并生成退币清单…"), "");
                  var remData = SEL.remLp + u(AILGNS) + u(p.tokAddr) + u(lpGot) + u(0n) + u(0n) + u(dl);
                  return K().send(HELIX_ROUTER, remData, function (m) { say(m, ""); }, T("官方 0 税拆池"));
                })
                .then(function (rtx) {
                  var removeTx = (rtx && (rtx.transactionHash || (typeof rtx === "string" ? rtx : ""))) || "";
                  return signAdminPayload("process_batch_exit", bt.id, { batchId: bt.id, exitTx: exitTx, removeTx: removeTx })
                    .then(postApi)
                    .then(function (res) { return { removeTx: removeTx, res: res }; });
                });
            });
          });
      });
    }).then(function (r) {
      busy = false;
      say("🔓 " + bt.title + " " + T("已完成撤池！拆回") + " " + fmtNum(r.res.ailOut, 4) + " AiLGNS + " + fmtNum(r.res.tokBOut, p.tokDp) + " " + p.tokSym + "，已自动生成 " + r.res.payoutsCreated + " 笔待打款单，点下方一键打回即可。", "ok", r.removeTx);
      return refreshAll();
    }).catch(function (e) {
      busy = false; say(K().niceError(e), "bad"); paintBody();
    });
  }

  function opPayPayout(py, keepInVault) {
    if (busy) return;
    if (!keepInVault && blockedInfoOf(py && py.to)) {
      say("🚨 " + T("防盗黑名单硬拦截：该收款地址已冻结，严禁向黑客打款！"), "bad");
      return;
    }
    var cfg = apiData && apiData.cfg;
    if (!cfg || !cfg.vault) return;
    busy = true; paintBody();
    if (keepInVault) {
      signAdminPayload("mark_paid", py.id, { payoutId: py.id, keepInVault: true })
        .then(postApi)
        .then(function () { busy = false; say("✅ " + T("已核销（原币保留在专户，可直接用于下期拼车）。"), "ok"); return refreshAll(); })
        .catch(function (e) { busy = false; say(K().niceError(e), "bad"); paintBody(); });
      return;
    }
    try { K().useMarket("ailgns"); } catch (e) {}
    K().ready().then(function () {
      account = low(K().account());
      if (account !== low(cfg.vault)) throw new Error(T("请先切换钱包为专户地址") + "（" + A.short(cfg.vault) + "）");
      var w = parseDec(String(py.amt), py.tokenDec || 18);
      say(T("正在打款") + " " + py.amt + " " + py.tokenSym + " → " + A.short(py.to) + "…", "");
      return K().send(py.tokenAddr || AILGNS, SEL.transfer + u(py.to) + u(w), function (m) { say(m, ""); }, T("发放") + " " + py.tokenSym);
    }).then(function (tx) {
      var txh = (tx && (tx.transactionHash || (typeof tx === "string" ? tx : ""))) || "";
      return signAdminPayload("mark_paid", py.id, { payoutId: py.id, payTx: txh }).then(postApi).then(function () { return txh; });
    }).then(function (txh) {
      busy = false; say("💸 " + T("打款已上链并自动核销！"), "ok", txh); return refreshAll();
    }).catch(function (e) {
      busy = false; say(K().niceError(e), "bad"); paintBody();
    });
  }

  // ---------- 6. 页面渲染 ----------
  function paintHero() {
    var walBox = document.getElementById("lm-wal");
    if (walBox) {
      walBox.innerHTML = account
        ? '<span class="mono en-addr">' + esc(A.short(account)) + '</span><button type="button" class="en-ref" id="lm-ref" aria-label="' + T("刷新数据") + '">↻</button>'
        : '<button type="button" class="en-conn" id="lm-conn">' + T("连接钱包") + "</button>";
    }

    var cfg = apiData && apiData.cfg, st = apiData && apiData.stats;
    var bestApr = 0;
    if (poolInfo) POOLS.forEach(function (p) { var a = sideNetApr(poolInfo.pools[p.id].apr, "ail"); if (a > bestApr) bestApr = a; });

    var btNow = curBatch();
    var opensAll = openBatches();
    var unifiedView = (selCoin === "ailgns" && opensAll.length > 1);
    var stageWrap = document.getElementById("lm-hero-stage");
    if (stageWrap) {
      if (!isAdminRoute() && btNow) {
        var cAt = batchCloseAt(btNow);
        var lAt = batchLaunchAt(btNow);
        var pDays = batchProcessDays(btNow);
        var exp = isBatchExpired(btNow);
        var inProc = isBatchProcessing(btNow);
        var stageTarget = inProc ? lAt : cAt;
        var totalMs = Math.max(3600e3, (inProc ? Math.max(0.1, pDays) : (Number(btNow.countdownDays) || 2)) * 86400e3);
        var leftMs = stageTarget - Date.now();
        var sp = splitCountdown(leftMs);
        var urg = !exp && leftMs > 0 && leftMs < 6 * 3600e3;
        var pctScale = (!inProc && exp) ? 0 : Math.max(0.03, Math.min(1, leftMs / totalMs));
        var units = cdUnitLabels();
        var pName = unifiedView ? T("全池自动撮合") : ((POOL_MAP[btNow.poolId] && POOL_MAP[btNow.poolId].name) || btNow.poolName || "");
        var qCnt = unifiedView
          ? opensAll.reduce(function (s, b) { return s + (Number(b.queuedCount) || 0); }, 0)
          : (Number(btNow.queuedCount) || 0);
        var mAil = unifiedView
          ? opensAll.reduce(function (s, b) { return s + (Number(b.matchableAilEq) || 0); }, 0)
          : (Number(btNow.matchableAilEq) || 0);
        var isLaunching = !inProc && exp;
        var allAilOnly = opensAll.length > 0 && opensAll.every(function (b) { return !!b.ailOnly; });
        var cdDaysNum = Math.round((Number(btNow.countdownDays) || 2) * 10) / 10;
        var stageCls = "lm-stage" + (inProc ? " proc" : isLaunching ? " launching" : exp ? " expired" : urg ? " urgent" : "");
        var liveTxt = inProc
          ? ("🛠️ " + T("1 天处理期中 · 对账核验 & 受理发车前退款"))
          : isLaunching
            ? ("🚀 " + T("发车中 · 退款已清，正在统一 0 税上池"))
            : urg
              ? ("🚨 " + (allAilOnly ? T("最后冲刺 · 本期仅收 AiLGNS") : T("最后冲刺 · 截止后进 1 天处理期")))
              : allAilOnly
                ? ("🔥 " + T("本期专收 AiLGNS") + " · " + cdDaysNum + " " + T("天拼车倒计时（50% 净收益 · 0 抽成）"))
                : ("🔥 " + cdDaysNum + " " + T("天拼车倒计时 · 截止后 1 天处理期"));
        var footLeft = inProc
          ? ('🚀 ' + T("预计") + ' <b data-nolang>' + fmtDateTime(lAt) + "</b> " + T("统一发车 · 误转或暂不参与可在「我的份额」0 Gas 申请退回"))
          : isLaunching
            ? ('🚀 ' + T("本轮发车前退款已处理完毕，专户正在统一 0 税加池发车起息"))
            : allAilOnly
              ? ('⚡ ' + T("对手池排队充裕，本期仅开放单币 AiLGNS 存入即配平 · 截止") + ' <b data-nolang>' + fmtDateTime(cAt) + "</b>")
              : ('⏰ <b data-nolang>' + fmtDateTime(cAt) + "</b> " + T("截止收单 → 1 天处理期（对账/可申请退款）→ 预计") + ' <b data-nolang>' + fmtDateTime(lAt) + "</b> " + T("发车"));
        var centerStageHtml = isLaunching
          ? ('<div class="lm-launch-hero"><b>🚀 ' + T("发车中") + '</b><small>' + T("本轮退款已处理完毕 · 专户正在统一 0 税上池起息") + "</small></div>")
          : ('<div class="lm-cd-tiles" aria-live="off">' +
              '<div class="lm-tile"><div class="lm-digit"><b data-lm-d data-nolang>' + sp.d + '</b><i></i></div><span data-nolang>' + units[0] + "</span></div>" +
              '<em class="lm-colon">:</em>' +
              '<div class="lm-tile"><div class="lm-digit"><b data-lm-h data-nolang>' + sp.h + '</b><i></i></div><span data-nolang>' + units[1] + "</span></div>" +
              '<em class="lm-colon">:</em>' +
              '<div class="lm-tile"><div class="lm-digit"><b data-lm-m data-nolang>' + sp.m + '</b><i></i></div><span data-nolang>' + units[2] + "</span></div>" +
              '<em class="lm-colon">:</em>' +
              '<div class="lm-tile"><div class="lm-digit sec" data-lm-secbox><b data-lm-s data-nolang>' + sp.s + '</b><i></i></div><span data-nolang>' + units[3] + "</span></div>" +
            "</div>" +
            '<div class="lm-tbar"><i data-lm-tbar style="transform:scaleX(' + pctScale.toFixed(4) + ')"></i></div>');
        stageWrap.hidden = false;
        stageWrap.innerHTML =
          '<div class="' + stageCls + '"' + (isLaunching ? "" : (' data-lm-stage="' + stageTarget + '" data-lm-total="' + totalMs + '"')) + ">" +
            '<div class="lm-st-top">' +
              '<span class="lm-st-live"><i class="lm-pulse"></i><b>' + liveTxt + "</b></span>" +
              '<span class="lm-st-pill">' + esc(pName) + " · " + (isLaunching ? T("发车中") : allAilOnly ? T("仅收 AiLGNS") : (cdDaysNum + "+" + pDays + " " + T("天"))) + "</span>" +
            "</div>" +
            centerStageHtml +
            '<div class="lm-st-foot">' +
              '<span>' + footLeft + "</span>" +
              '<span class="lm-st-heat">🔥 ' + (unifiedView ? (T("全场") + " ") : "") + qCnt + " " + T("笔已上车") + (mAil > 0 ? (" · " + T("已配平") + " <b>" + fmtNum(mAil, 2) + " AiLGNS</b>") : "") + "</span>" +
            "</div>" +
          "</div>";
      } else {
        stageWrap.hidden = true;
        stageWrap.innerHTML = "";
      }
    }

    var k1 = document.getElementById("lm-k-apr"), k2 = document.getElementById("lm-k-bt"), k3 = document.getElementById("lm-k-dist");
    if (k1) k1.textContent = bestApr > 0 ? (bestApr.toFixed(1) + "%") : "…";
    if (k2) {
      k2.removeAttribute("data-lm-cd");
      k2.removeAttribute("data-nolang");
      if (btNow) {
        var qCnt2 = unifiedView
          ? opensAll.reduce(function (s, b) { return s + (Number(b.queuedCount) || 0); }, 0)
          : (Number(btNow.queuedCount) || 0);
        var mAil2 = unifiedView
          ? opensAll.reduce(function (s, b) { return s + (Number(b.matchableAilEq) || 0); }, 0)
          : (Number(btNow.matchableAilEq) || 0);
        k2.className = "hi";
        k2.textContent = qCnt2 + " " + T("笔") + (mAil2 > 0 ? (" · " + fmtNum(mAil2, 1) + " AiLGNS") : "");
      } else {
        k2.className = "";
        k2.textContent = st ? (T("拼") + " " + st.openBatches + " · " + T("息") + " " + st.activeBatches) : "—";
      }
    }
    if (k3) k3.textContent = st ? (fmtNum(st.totalDistributedNetAil, 4) + " AiLGNS") : "—";
  }

  function paintTabs() {
    var bar = document.getElementById("lm-tabs"); if (!bar) return;
    if (isAdminRoute()) {
      bar.hidden = true;
      bar.innerHTML = "";
      return;
    }
    bar.hidden = false;
    var rfCnt = (apiData && apiData.mySummary && Number(apiData.mySummary.refundReqCount)) || 0;
    var mineLbl = "📋 " + T("我的份额") + (rfCnt > 0 ? (' <em class="lm-tab-rf">' + rfCnt + " " + T("待退") + "</em>") : "");
    var tabs = [
      ["match", "🤝 " + T("我要拼车")],
      ["mine",  mineLbl]
    ];
    bar.className = "en-tabs lm-tabs two";
    bar.innerHTML = tabs.map(function (it) {
      return '<button type="button" class="' + (tab === it[0] ? "on" : "") + '" data-lmtab="' + it[0] + '">' + it[1] + "</button>";
    }).join("");
  }

  function statusTag(st) {
    var map = {
      queued:           ["wait", "⏳ " + T("拼车中 · 待发车")],
      refund_requested: ["warn", "↩️ " + T("已申请退款 · 处理期退回")],
      active:           ["ok",   "🟢 " + T("生息中 · 自动续期")],
      exit_requested:   ["warn", "📤 " + T("已排下次结算日撤出")],
      exited:           ["dim",  "✅ " + T("已撤回原单币")],
      refunded:         ["dim",  "↩️ " + T("已原路退回")]
    };
    var x = map[st] || ["dim", st];
    return '<span class="lm-st ' + x[0] + '">' + x[1] + "</span>";
  }

  function progressBarHtml(bt) {
    var cAt = batchCloseAt(bt), lAt = batchLaunchAt(bt), leftMs = cAt - Date.now(), isExp = isBatchExpired(bt), inProc = isBatchProcessing(bt), isUrg = !isExp && leftMs > 0 && leftMs < 6 * 3600e3;
    var ailTxt = T("全池已拼") + " <b>" + fmtNum(bt.ailQueuedNum || 0, 4) + " AiLGNS</b>" + (bt.ailQueuedDai > 0 ? (" <small>(≈$" + fmtNum(bt.ailQueuedDai, 0) + ")</small>") : "");
    var bTxt = T("全池已拼") + " <b>" + fmtNum(bt.tokBQueuedNum || 0, bt.tokBDec === 9 ? 0 : 4) + " " + esc(bt.tokBSym) + "</b>" + (bt.tokBQueuedAilEq > 0 ? (" <small>(≈" + fmtNum(bt.tokBQueuedAilEq, 2) + " AiLGNS)</small>") : "");
    var ruleLine = inProc
      ? ('🛠️ 1 天处理期中 · 预计发车：<b>' + fmtDateTime(lAt) + '</b>（剩余 <span class="lm-cd-val urgent" data-lm-cd="' + lAt + '" data-nolang>' + fmtCountdown(lAt - Date.now()) + "</span>）")
      : isExp
        ? ('🚀 ' + T("发车中 · 正在统一 0 税上池起息"))
        : ('⏰ 收单截止：<b>' + fmtDateTime(cAt) + '</b>（<span class="lm-cd-val' + (isUrg ? " urgent" : "") + '" data-lm-cd="' + cAt + '" data-nolang>' + fmtCountdown(leftMs) + '</span>）· 预计发车：<b>' + fmtDateTime(lAt) + "</b>");
    return '<div class="lm-pb-wrap">' +
      '<div class="lm-pb-row"><div class="lm-pb-hd"><span><b>AiLGNS</b> ' + T("拼车进度") + '</span><span>' + ailTxt + "</span></div>" +
        '<div class="lm-pb"><i class="c" style="width:' + (bt.ailFillPct || 0) + '%"></i></div></div>' +
      '<div class="lm-pb-row"><div class="lm-pb-hd"><span><b>' + esc(bt.tokBSym) + "</b> " + T("拼车进度") + '</span><span>' + bTxt + "</span></div>" +
        '<div class="lm-pb"><i class="l" style="width:' + (bt.tokBFillPct || 0) + '%"></i></div></div>' +
      '<div class="lm-mc-rule">' + ruleLine + "</div>" +
    "</div>";
  }

  function compactProgressHtml(bt, activeSide) {
    var qa = batchSideQuota(bt, "ail"), qb = batchSideQuota(bt, "tokB");
    var p = POOL_MAP[bt.poolId];
    var isExp = qa.expired || qb.expired;
    var isLch = isExp && !isBatchProcessing(bt);
    var aMe = activeSide === "ail" && !isExp;
    var bMe = activeSide === "tokB" && !isExp;
    var aHtml =
      '<div class="lm-side-box' + (isExp ? " full" : aMe ? " me" : "") + '">' +
        '<div class="lm-sb-top">' +
          '<span><img src="icons/tokens/ailgns.png?v=1" alt=""><b>AiLGNS</b>' + (aMe ? ('<i class="lm-sb-me">' + T("当前") + "</i>") : "") + "</span>" +
          (isExp ? ('<em class="lm-sb-pct full">' + (isLch ? T("发车中") : T("已截止")) + "</em>") : ('<em class="lm-sb-pct">' + T("不限额") + "</em>")) +
        "</div>" +
        '<div class="lm-pb sm"><i class="c" style="width:' + (bt.ailFillPct || 0) + '%"></i></div>' +
        '<div class="lm-sb-bot">' +
          ('<span>' + T("全池已拼") + " <b>" + fmtNum(bt.ailQueuedNum || 0, 2) + " AiLGNS</b></span>") +
          "<small>≈ $" + fmtNum(bt.ailQueuedDai || 0, 0) + "</small>" +
        "</div>" +
      "</div>";
    var bHtml =
      '<div class="lm-side-box' + (isExp ? " full" : bMe ? " me" : "") + '">' +
        '<div class="lm-sb-top">' +
          '<span><img src="' + (p ? p.ico : "") + '" alt=""><b>' + esc(bt.tokBSym) + "</b>" + (bMe ? ('<i class="lm-sb-me">' + T("当前") + "</i>") : "") + "</span>" +
          (isExp ? ('<em class="lm-sb-pct full">' + (isLch ? T("发车中") : T("已截止")) + "</em>") : ('<em class="lm-sb-pct">' + T("不限额") + "</em>")) +
        "</div>" +
        '<div class="lm-pb sm"><i class="l" style="width:' + (bt.tokBFillPct || 0) + '%"></i></div>' +
        '<div class="lm-sb-bot">' +
          ("<span>" + T("全池已拼") + " <b>" + fmtNum(bt.tokBQueuedNum || 0, bt.tokBDec === 9 ? 0 : 4) + " " + esc(bt.tokBSym) + "</b></span>") +
          "<small>≈ " + fmtNum(bt.tokBQueuedAilEq || 0, 2) + " AiLGNS</small>" +
        "</div>" +
      "</div>";
    return '<div class="lm-pb2">' + aHtml + bHtml + "</div>";
  }

  function paintBody() {
    var body = document.getElementById("lm-body"); if (!body) return;
    if (isAdminRoute()) {
      tab = "admin";
      if (!showAdminTab) {
        body.innerHTML = '<div class="en-loading">' + T("正在验证后台权限并读取专户数据…") + "</div>";
        return;
      }
    } else if (tab === "admin") {
      tab = "match";
    }
    var cfg = (apiData && apiData.cfg) || { recoupBps: 350, lockDays: 30, settleEveryDays: 3, minEntryDai: 10, vault: "", paused: false };
    var recoupPct = (cfg.recoupBps / 100).toFixed(1).replace(/\.0$/, "") + "%";

    // ===== TAB 1: 客户三币任选拼车 =====
    if (tab === "match") {
      var opens = openBatches();
      var bt = curBatch();

      if (!opens.length || !bt) {
        var previewCards = POOLS.map(function (pl) {
          var d = poolInfo && poolInfo.pools[pl.id];
          var myApr = d ? sideNetApr(d.apr, "ail") : 0;
          return '<div class="en-pcard live">' +
            '<div class="en-ptop">' +
              '<span class="en-picos"><img src="icons/tokens/ailgns.png?v=1" alt=""><img src="' + pl.ico + '" alt=""></span>' +
              '<span class="en-pnm"><b>' + esc(pl.name) + '</b><em class="on">' + T("出 AiLGNS 或") + " " + pl.tokSym + " " + T("任一单币") + "</em></span>" +
              '<span class="en-papr"><b>' + (myApr > 0 ? myApr.toFixed(1) + "%" : "…") + "</b><small>" + T("单边净年化") + "</small></span>" +
            "</div></div>";
        }).join("");
        body.innerHTML =
          '<div class="en-sec-h"><b>' + T("支持 AiLGNS · gLGNS · LGNS 三币任选拼车") + '</b><span class="en-pill">541 ' + T("分账") + "</span></div>" +
          '<div class="en-pools">' + previewCards + "</div>" +
          '<div class="lm-empty-open">' +
            '<b>⏳ ' + T("当前暂无募集中的期次") + "</b>" +
            '<p class="muted">' + T("每期 3 天周期 = 2 天拼车倒计时（不限额度）+ 1 天处理期（对账核验 & 受理发车前退款），处理完毕按配平量统一发车上池（未配满自动顺延下期），最少锁 30 天（到期不撤自动续期不扣 5% POL），每 3 天结算一次分红。") + "</p>" +
            (effectiveAdmin() ? '<button type="button" class="en-go" id="lm-go-create">➕ ' + T("去工作台开第 1 期拼车 →") + "</button>" : "") +
          "</div>" +
          renderSettleList();
        return;
      }

      autoPickDefaultCoin();
      bt = curBatch();
      var p = POOL_MAP[bt.poolId], pd = poolInfo && poolInfo.pools[bt.poolId];
      var sm = sideMeta(bt, selSide);
      var curBal = userBals[sm.balKey] || 0n;
      var amtW = parseDec(amtStr, sm.dec);
      var sideDai = sm.px > 0 && amtW > 0n ? toNum(amtW, sm.dec) * sm.px : 0;
      var netApr = pd ? sideNetApr(pd.apr, selSide) : 0;
      var ailPx = (poolInfo && poolInfo.ailPx) || 900;
      var lockDaysNow = bt.lockDays || cfg.lockDays || 30;
      var settleDaysNow = bt.settleEveryDays || cfg.settleEveryDays || 3;
      var every3Dai = sideDai > 0 && netApr > 0 ? (sideDai * (netApr / 100) * settleDaysNow / 365) : 0;
      var every3Ail = ailPx > 0 ? every3Dai / ailPx : 0;
      var fullLockDai = sideDai > 0 && netApr > 0 ? (sideDai * (netApr / 100) * lockDaysNow / 365) : 0;
      var fullLockAil = ailPx > 0 ? fullLockDai / ailPx : 0;
      var fullLockPct = netApr > 0 ? (netApr * lockDaysNow) / 365 : 0;
      var hasDraft = !!(draft && draft.tx && draft.batchId === bt.id && draft.side === selSide && (!account || low(draft.by) === low(account)));

      // ① 直接按「你手里有什么币」三选一（AiLGNS · LGNS · gLGNS）
      var COINS = [
        { key: "ailgns", sym: "AiLGNS", ico: "icons/tokens/ailgns.png?v=1", dec: 18, dp: 3 },
        { key: "lgns",   sym: "LGNS",   ico: "icons/tokens/lgns.png?v=1",   dec: 9,  dp: 1 },
        { key: "glgns",  sym: "gLGNS",  ico: "icons/tokens/glgns.png?v=1",  dec: 18, dp: 4 }
      ];
      var prioFirst = priorityPoolOrder()[0];
      var coinMetaList = COINS.map(function (c) {
        var allList = openBatchesForCoin(c.key);
        var availList = availBatchesForCoin(c.key);
        var hasOpen = allList.length > 0;
        var isCoinFull = hasOpen && availList.length === 0;
        var bestB = availList[0] || allList[0] || null;
        var cSide = c.key === "ailgns" ? "ail" : "tokB";
        var aprs = allList.map(function (b) { return poolInfo && poolInfo.pools[b.poolId] ? sideNetApr(poolInfo.pools[b.poolId].apr, cSide) : 0; }).filter(function (v) { return v > 0; });
        var minApr = aprs.length ? Math.min.apply(null, aprs) : 0;
        var maxApr = aprs.length ? Math.max.apply(null, aprs) : 0;
        var apr = bestB ? (poolInfo && poolInfo.pools[bestB.poolId] ? sideNetApr(poolInfo.pools[bestB.poolId].apr, cSide) : 0) : 0;
        var queuedTokSum = 0;
        allList.forEach(function (b) {
          if (availList.length > 0 && isBatchExpired(b)) return;
          queuedTokSum += (c.key === "ailgns" ? (b.ailQueuedNum || 0) : (b.tokBQueuedNum || 0));
        });
        var isCoinAilOnlyClosed = (c.key !== "ailgns") && hasOpen && allList.every(function (b) { return !!b.ailOnly; }) && !allList.every(function (b) { return isBatchExpired(b); });
        var isCoinLaunching = isCoinFull && !isCoinAilOnlyClosed && allList.every(function (b) { return isBatchExpired(b) && !isBatchProcessing(b); });
        return { c: c, hasOpen: hasOpen, avail: availList.length > 0, isFull: isCoinFull, isAilOnlyClosed: isCoinAilOnlyClosed, isLaunching: isCoinLaunching, apr: apr, minApr: minApr, maxApr: maxApr, queuedTokSum: queuedTokSum };
      });
      var coinCardsHtml = '<div class="lm-coins">' + coinMetaList.map(function (cm) {
        var c = cm.c, active = selCoin === c.key;
        var aprLine = !cm.hasOpen
          ? ('<em class="lm-c-apr">' + T("暂未开期") + "</em>")
          : cm.isAilOnlyClosed
            ? ('<em class="lm-c-apr full">' + T("本轮暂满") + "</em>")
            : cm.isLaunching
              ? ('<em class="lm-c-apr lch">🚀 ' + T("发车中") + "</em>")
              : cm.isFull
                ? ('<em class="lm-c-apr full">' + T("已截止") + "</em>")
                : (c.key === "ailgns" && cm.minApr > 0 && cm.maxApr > cm.minApr + 0.5)
                  ? ('<em class="lm-c-apr">' + T("年化") + " " + cm.minApr.toFixed(0) + "%~" + cm.maxApr.toFixed(0) + "%</em>")
                  : ('<em class="lm-c-apr">' + (cm.apr > 0 ? (T("年化") + " " + cm.apr.toFixed(0) + "%") : T("开放拼车")) + "</em>");
        var remLine = !cm.hasOpen
          ? '<small class="lm-c-rem">—</small>'
          : cm.isAilOnlyClosed
            ? ('<small class="lm-c-rem">' + T("排队充裕 · 仅收 AiLGNS") + "</small>" + '<span class="lm-c-sub">' + T("全池") + " " + compactTokAmt(c.sym, cm.queuedTokSum) + "</span>")
            : cm.isLaunching
              ? ('<small class="lm-c-rem">' + T("正在上池") + "</small>")
              : cm.isFull
                ? ('<small class="lm-c-rem">' + T("等待发车") + "</small>")
            : ('<small class="lm-c-rem">' + (c.key === "ailgns" ? ("🔥 " + T("拿 50% · 0 抽成")) : (c.key === prioFirst ? ("🔥 " + T("优先配对 · 占 40%")) : T("占 40% · 不限额"))) + "</small>" +
               '<span class="lm-c-sub">' + T("全池") + " " + compactTokAmt(c.sym, cm.queuedTokSum) + "</span>");
        return '<button type="button" class="lm-coin' + (active ? " on" : "") + (!cm.hasOpen ? " off" : cm.isFull ? " full" : "") + '" data-lmcoin="' + c.key + '"' + (!cm.avail ? " disabled" : "") + ">" +
          '<div class="lm-c-top"><img src="' + c.ico + '" alt=""><b>' + c.sym + "</b></div>" +
          aprLine + remLine +
        "</button>";
      }).join("") + "</div>";

      // 存入 AiLGNS 无需手选池子，由系统自动跨池智能撮合（优先 LGNS，余量配 gLGNS）
      var orderedOpens = opens.slice().sort(function (a, b) {
        return (poolPrioIdx(a.poolId) - poolPrioIdx(b.poolId)) || ((Number(a.createdAt) || 0) - (Number(b.createdAt) || 0));
      });
      var isDualAilView = (selCoin === "ailgns" && orderedOpens.length > 1);

      // 当前期精简卡片：存入 AiLGNS 时展示全池智能撮合视图；选中 LGNS / gLGNS 时展示对应单池进度
      var q = batchSideQuota(bt, selSide);
      var isAilOnlyBlk = !!q.ailOnlyBlocked;
      var isExp = q.expired || q.isFull;
      var inProcNow = isBatchProcessing(bt);
      var closeAt = batchCloseAt(bt);
      var launchAtNow = batchLaunchAt(bt);
      var leftMs = (inProcNow ? launchAtNow : closeAt) - Date.now();
      var isUrgent = !isExp && leftMs > 0 && leftMs < 6 * 3600e3;
      var maxCoinTxt = (!q.unlimited && isFinite(q.remTok)) ? fmtFloor(q.remTok, dispDp(sm.sym, q.remTok)) : "";
      var maxCapStr = (!q.unlimited && isFinite(q.remTok)) ? floorNum(q.remTok, capDpOf(sm)).toFixed(capDpOf(sm)).replace(/\.?0+$/, "") : "";
      var isLaunchingNow = q.expired && !inProcNow;
      var btAilOnlyAll = orderedOpens.length > 0 && orderedOpens.every(function (b) { return !!b.ailOnly; });
      var cdDaysB = Math.round((Number(bt.countdownDays) || 2) * 10) / 10;
      var mcTagCls = "lm-mc-tag" + (isLaunchingNow ? " lch" : isExp ? " full" : isUrgent ? " urgent" : "");
      var mcTagTxt = isDualAilView
        ? (inProcNow ? ("🛠️ " + T("1 天处理期 · 受理退款")) : isLaunchingNow ? ("🚀 " + T("发车中 · 正在上池")) : btAilOnlyAll ? ("🔥 " + T("本期专收 AiLGNS · 存入即配平")) : (prioFirst === "apr_first" ? ("⚡ " + T("优先高息 gLGNS · 自动补 LGNS")) : ("⚡ " + T("优先配 LGNS · 自动补 gLGNS"))))
        : (isAilOnlyBlk ? ("🔥 " + T("本轮暂满 · 仅收 AiLGNS")) : inProcNow ? ("🛠️ " + T("1 天处理期 · 受理退款")) : isLaunchingNow ? ("🚀 " + T("发车中 · 正在上池")) : isUrgent ? ("🔥 " + T("即将截止")) : ("⏳ " + cdDaysB + " " + T("天拼车 + 1 天处理期")));
      var mcCdCls = "lm-mc-cd" + (isLaunchingNow ? " lch" : q.expired ? " full" : isUrgent ? " urgent" : "");
      var mcCdTarget = inProcNow ? launchAtNow : closeAt;
      var mcCdHtml = isLaunchingNow
        ? ('<b class="' + mcCdCls + '">🚀 ' + T("发车中") + "</b>")
        : ('<b class="' + mcCdCls + '">' + (inProcNow ? "🛠️ " : q.expired ? "⏰ " : "🔥 ") + '<span data-lm-cd="' + mcCdTarget + '"' + (q.expired && !inProcNow ? "" : " data-nolang") + ">" + fmtCountdown(leftMs) + "</span></b>");
      var matchCardHtml = "";
      if (isDualAilView) {
        var totalAilPooled = orderedOpens.reduce(function (s, b) { return s + (Number(b.ailQueuedNum) || 0); }, 0);
        var totalMatchedAil = orderedOpens.reduce(function (s, b) { return s + (Number(b.matchableAilEq) || 0); }, 0);
        var totalMatchedDai = orderedOpens.reduce(function (s, b) { return s + (Number(b.matchableTotalDai) || 0); }, 0);
        var dualBoxesHtml = '<div class="lm-pb2">' + orderedOpens.slice(0, 2).map(function (ob, idx) {
          var op = POOL_MAP[ob.poolId];
          var oApr = batchAprOf(ob, "ail");
          var oExp = isBatchExpired(ob);
          var oPct = (ob.tokBQueuedAilEq || 0) > 0 ? Math.min(100, Math.round(((ob.matchableAilEq || 0) / ob.tokBQueuedAilEq) * 100)) : 0;
          var oPoolName = ob.poolId === "lgns" ? T("LGNS 池") : T("gLGNS 池");
          var oRole = idx === 0 ? ("🔥 " + T("优先") + " · " + oPoolName) : ("💎 " + T("自动") + " · " + oPoolName);
          return '<div class="lm-side-box' + (oExp ? " full" : (idx === 0 ? " me" : "")) + '">' +
            '<div class="lm-sb-top">' +
              '<span><img src="' + (op ? op.ico : "") + '" alt=""><b>' + oRole + "</b></span>" +
              '<em class="lm-sb-pct">' + (oApr > 0 ? (T("年化") + " " + oApr.toFixed(0) + "%") : T("不限额")) + "</em>" +
            "</div>" +
            '<div class="lm-pb sm"><i class="' + (idx === 0 ? "l" : "c") + '" style="width:' + oPct + '%"></i></div>' +
            '<div class="lm-sb-bot">' +
              '<span>' + T("已配平") + " <b>" + fmtNum(ob.matchableAilEq || 0, 2) + " AiLGNS</b></span>" +
              "<small>" + T("共拼") + " " + compactTokAmt(ob.tokBSym, ob.tokBQueuedNum || 0) + "</small>" +
            "</div>" +
          "</div>";
        }).join("") + "</div>";
        var dualMsgHtml = totalMatchedAil > 0
          ? ("⚡ " + T("全场共拼") + " <b>" + fmtNum(totalAilPooled, 2) + " AiLGNS</b>，" + T("当前已自动配平") + " <b>" + fmtNum(totalMatchedAil, 2) + " AiLGNS</b>（≈$" + fmtNum(totalMatchedDai, 0) + "）· " + T("存入 AiLGNS 无需手选池子，系统自动优先配对热门池并补齐高息池，余量按先到先得自动滚下期。"))
          : ("⏳ " + T("存入 AiLGNS 无需手选池子，系统按优先顺序自动配对 LGNS / gLGNS 池，倒计时结束统一发车。"));
        matchCardHtml =
          '<div class="lm-mcard">' +
            '<div class="lm-mc-hd">' +
              '<div class="lm-mc-hl"><b>' + T("AiLGNS 智能自动配池") + '</b><span class="' + mcTagCls + '">' + mcTagTxt + "</span></div>" +
              mcCdHtml +
            "</div>" +
            dualBoxesHtml +
            '<div class="lm-mc-bal">' + dualMsgHtml + "</div>" +
            '<div class="lm-mc-rule">' + cdDaysB + " " + T("天拼车 + 1 天处理期（发车前可申请退款）") + " · " + T("541 分账（AiLGNS 50% · 对手币 40% · 平台 10%）") + " · " + T("锁") + " " + bt.lockDays + " " + T("天自动续期") + "</div>" +
          "</div>";
      } else {
        var balMsgHtml = bt.matchableAilEq > 0
          ? ('⚡ ' + T("当前已配平") + " <b>" + fmtNum(bt.matchableAilEq, 2) + " AiLGNS</b>（≈$" + fmtNum(bt.matchableTotalDai || 0, 0) + "）· " + T("拼车倒计时截止后进入 1 天处理期（对账 & 可申请退款），随后按配平量统一发车，余量自动滚下期。"))
          : ('⏳ ' + T("拼车倒计时截止后进入 1 天处理期（可申请退款），随后统一发车；未配满余量自动顺延下期队首。"));
        matchCardHtml =
          '<div class="lm-mcard">' +
            '<div class="lm-mc-hd">' +
              '<div class="lm-mc-hl"><b>' + esc(p ? p.name : bt.poolName) + '</b><span class="' + mcTagCls + '">' + mcTagTxt + "</span></div>" +
              mcCdHtml +
            "</div>" +
            compactProgressHtml(bt, selSide) +
            '<div class="lm-mc-bal">' + balMsgHtml + "</div>" +
            '<div class="lm-mc-rule">' + cdDaysB + " " + T("天拼车 + 1 天处理期（发车前可申请退款）") + " · " + T("541 分账（AiLGNS 50% · 对手币 40% · 平台 10%）") + " · " + T("锁") + " " + bt.lockDays + " " + T("天自动续期") + "</div>" +
          "</div>";
      }

      // 最低起投换算成客户手里这种币的数量
      var minDai = cfg.minEntryDai || 10;
      var minEffDai = (!q.unlimited && q.remDai > 0) ? Math.min(minDai, q.remDai) : minDai;
      var minCoinNum = sm.px > 0 ? (minEffDai / sm.px) * 1.02 : 0;
      var minCoinTxt = minCoinNum > 0 ? fmtNum(minCoinNum, sm.dec === 9 ? 2 : 4) : "";
      var phTxt = isAilOnlyBlk
        ? T("本轮仅开放 AiLGNS，请切回 AiLGNS")
        : isExp
          ? T("本期倒计时已截止，暂不可转入")
          : minCoinTxt
            ? (T("最低") + " " + minCoinTxt + " " + sm.sym + "（" + T("不限上限") + "）")
            : T("请输入投入数量");

      var balNum = toNum(curBal, sm.dec);
      var lowBalTip = !isExp && account && minCoinNum > 0 && balNum < minCoinNum
        ? '<div class="lm-lowbal">💡 ' + T("钱包当前有") + " <b>" + fmtBig(curBal, sm.dec, sm.dp) + " " + sm.sym + "</b>，" + T("起投约需") + " <b>" + minCoinTxt + " " + sm.sym + '</b>；' + T("可点上面切换其它有币的币种，或") + ' <a href="#/otc">' + T("去 OTC 买币 →") + "</a></div>"
        : "";

      var isOverQuota = !isExp && !q.unlimited && amtW > 0n && q.remTokW > 0n && amtW > q.remTokW;
      var overTipHtml = isOverQuota
        ? '<div class="lm-over"><span>⚠️ ' + T("输入数量超出本期剩余额度！当前最多还可转入") + " <b>" + maxCoinTxt + " " + sm.sym + "</b>" + (selSide === "tokB" ? " (≈ " + fmtFloor(q.remAil, 2) + " AiLGNS)" : "") + "，" + T("请勿多付款。") + '</span><button type="button" class="lm-mini-btn" id="lm-cap-fill" data-cap="' + esc(maxCapStr) + '">' + T("一键改为上限") + "</button></div>"
        : "";

      var amtAilEq = amtW > 0n ? (selSide === "ail" ? toNum(amtW, 18) : (ailPx > 0 && sideDai > 0 ? sideDai / ailPx : 0)) : 0;
      var yrDai = sideDai > 0 && netApr > 0 ? (sideDai * (netApr / 100)) : 0;
      var yrAil = ailPx > 0 ? yrDai / ailPx : 0;
      var yrCompPct = compoundPct(netApr, 365, settleDaysNow);
      var calcHtml = !isExp && !isOverQuota && amtW > 0n && sideDai > 0
        ? '<div class="en-plan"><div class="en-pl-sum lm-est3">' +
            '<div><span>' + T("本次投入估值") + '</span><b>' + fmtNum(amtAilEq, 4) + " AiLGNS <small>(≈" + fmtUsdEst(sideDai) + ")</small></b></div>" +
            '<div><span>' + T("满 " + lockDaysNow + " 天预计分红") + '</span><b class="ok">+' + fmtAilEst(fullLockAil) + " AiLGNS <small>(≈" + fmtUsdEst(fullLockDai) + " · " + T("每 " + settleDaysNow + " 天") + " +" + fmtAilEst(every3Ail) + ")</small></b></div>" +
            '<div class="hi-box"><span>' + T("续期 1 年预计分红") + '</span><b class="ok">+' + fmtAilEst(yrAil) + " AiLGNS <small>(≈" + fmtUsdEst(yrDai) + " · +" + netApr.toFixed(1) + "%)</small></b>" +
              (yrCompPct > netApr + 0.5 ? ('<em class="lm-calc-apy">🔁 ' + T("滚投复利约") + " +" + yrCompPct.toFixed(1) + "%</em>") : "") +
            "</div>" +
          '</div>' +
          '<div class="lm-pl-note">📈 ' + T("按当前实时净年化 " + netApr.toFixed(1) + "% 测算") + "（" + T("满 " + lockDaysNow + " 天不撤自动续期免扣 5% POL") + " · " + T("已扣") + " " + recoupPct + " " + T("涡轮") + " · " + (selSide === "ail" ? T("541 占 50% · 0 平台抽成") : T("541 占 40%")) + "），" + T("实际随官方池子实时收益浮动。") + "</div></div>"
        : "";
      var gap1 = highYieldGap();
      var boostTip1 = (selCoin === "lgns" && !isAilOnlyBlk && gap1.show)
        ? '<div class="lm-boost-tip">' +
            '<div class="lm-bt-txt">🔥 <b>' + T("想赚") + " " + gap1.mult.toFixed(1) + " " + T("倍高息？") + "</b> " + T("当前 AiLGNS / gLGNS 池净年化") + " <b>" + gap1.gApr.toFixed(1) + "%</b>（" + T("满 30 天预计") + " +" + gap1.g30.toFixed(1) + "% · " + T("1 年预计") + " +" + gap1.gApr.toFixed(0) + "%），" + T("站内换 gLGNS 仅 1% 费，约 2 天赚回换币费。") + "</div>" +
            '<div class="lm-bt-acts"><a class="lm-mini-btn hi" href="#/otc/glgns">⚡ ' + T("去换 gLGNS →") + "</a>" + (gap1.hasOpenG ? '<button type="button" class="lm-mini-btn" data-lmcoin="glgns">' + T("切到 gLGNS 拼车") + "</button>" : "") + "</div>" +
          "</div>"
        : "";

      var domBad = !!(domainCheck && !domainCheck.ok);
      var domName = (domainCheck && domainCheck.ok && domainCheck.domain) || "";
      var altCoinsHtml = coinMetaList.filter(function (cm) { return cm.avail && cm.c.key !== selCoin; }).map(function (cm) {
        return '<button type="button" class="lm-mini-btn" data-lmcoin="' + cm.c.key + '">' + esc(cm.c.sym) + "（" + T("不限额度") + "）</button>";
      }).join("");
      var fullLockHtml = '<div class="lm-full-lock">' +
        '<b>' + (isAilOnlyBlk ? ('🔥 ' + T("本期对手币排队充裕，当前仅开放单币 AiLGNS 极速拼车（享 50% 净收益 · 0 平台抽成）。")) : inProcNow ? ('🛠️ ' + T("本期已截止收单，正处于 1 天处理期（对账 & 受理发车前退款）。")) : ('🚀 ' + T("本期发车中，正在统一 0 税上池起息。"))) + "</b>" +
        (altCoinsHtml
          ? '<div class="lm-alt-row"><span>' + T("当前可投币种：") + "</span>" + altCoinsHtml + "</div>"
          : '<small>' + (inProcNow ? (T("预计") + " " + fmtDateTime(launchAtNow) + " " + T("统一发车；已转入的客户如需发车前退回，可前往「我的份额」0 Gas 申请退回。")) : T("本轮退款已处理完毕，已暂停转入与退回申请；专户发车上池后即开始计息，余量将顺延下期。")) + "</small>") +
        '<div class="lm-alt-row lm-mt8"><button type="button" class="lm-mini-btn" data-lmgomine="1">📋 ' + (inProcNow ? T("去我的份额查看 / 申请退回") : T("去我的份额查看进度")) + "</button></div>" +
      "</div>";
      var verifyHtml = cfg.vault
        ? (isExp && !hasDraft
            ? fullLockHtml
            : domBad
            ? '<div class="lm-verify bad">' +
                '<b>🚫 ' + T("链上域名与专户地址核验不一致，已自动拦截转账") + "</b>" +
                '<small>' + esc(domainCheck.reason || T("请联系站长核实后再操作")) + "</small>" +
              "</div>"
            : '<details class="lm-vfold ' + (domName ? "ok" : "addr") + '">' +
                '<summary class="lm-vf-sum">' +
                  '<span>' + (domName ? ('✅ <b data-nolang>' + esc(domName) + "</b> · " + T("链上核验通过")) : ('🛡️ <b>' + T("官方唯一收款专户") + "</b>")) + '</span>' +
                  '<em>' + T("核验") + ' ▾</em>' +
                '</summary>' +
                '<div class="lm-vf-body">' +
                  '<p class="lm-vf-warn">⚠️ ' + T("请直接点下方蓝色按钮发起拼车，切勿手动复制地址转账，否则系统可能无法自动记录份额。") + '</p>' +
                  '<div class="lm-vf-row">' +
                    '<code class="mono">' + esc(cfg.vault) + '</code>' +
                    '<a href="#/scan/' + esc(cfg.vault) + '">' + T("账本核验") + ' ›</a>' +
                  '</div>' +
                '</div>' +
              '</details>')
        : "";

      var open = Boolean(cfg.vault && !cfg.paused && !domBad);
      var canSubmit = Boolean(open && (hasDraft || (!isExp && !isOverQuota)));
      var btnTxt = domBad
        ? "🚫 " + T("域名与地址核验未通过，禁止转账")
        : !open
        ? "⏸ " + T("当前暂停新单接入")
        : hasDraft
          ? "👉 " + T("完成拼车登记")
          : isExp
            ? (isAilOnlyBlk ? ("🔥 " + T("本轮暂满 · 仅开放 AiLGNS")) : inProcNow ? ("🛠️ " + T("1 天处理期中 · 暂不收新单")) : ("🚀 " + T("发车中 · 暂不收新单")))
            : isOverQuota
              ? ("🚫 " + T("超出剩余额度（最多") + " " + maxCoinTxt + " " + sm.sym + "）")
          : !account
            ? "🔗 " + T("连接钱包参与拼车")
            : amtW > 0n
              ? "✅ " + T("确认转入") + " " + esc(amtStr) + " " + sm.sym
              : T("请输入投入数量");

      var myRfCnt1 = (apiData && apiData.mySummary && Number(apiData.mySummary.refundReqCount)) || 0;
      var myRfTip1 = myRfCnt1 > 0
        ? '<div class="lm-rf-tip"><span>↩️ ' + T("你有") + " <b>" + myRfCnt1 + "</b> " + T("笔份额正在待退款队列中 · 改变主意想继续拼车？") + '</span><button type="button" class="lm-mini-btn hi" data-lmgomine="1">✅ ' + T("去撤销退款") + " →</button></div>"
        : "";

      body.innerHTML =
        myRfTip1 +
        '<div class="lm-sec"><b>' + T("选币种") + '</b><span class="muted">' + T("单币参与") + "</span></div>" +
        coinCardsHtml +
        matchCardHtml +
        boostTip1 +
        '<div class="lm-sec lm-mt14"><b>' + T("投入数量") + '</b><span class="muted">' + (isLaunchingNow ? T("发车中") : isExp ? T("已截止") : T("不限额度")) + (account ? (" · " + T("余额") + " " + fmtBig(curBal, sm.dec, sm.dp)) : "") + "</span></div>" +
        '<div class="u2d-box en-inp' + (isExp ? " disabled" : "") + '">' +
          '<input id="lm-amt" type="text" inputmode="decimal" autocomplete="off" placeholder="' + esc(phTxt) + '" value="' + esc(isExp ? "" : amtStr) + '"' + (isExp ? " disabled" : "") + ">" +
          '<span class="en-unit">' + sm.sym + "</span>" +
        "</div>" +
        '<div class="en-pcts">' +
          '<button type="button" data-lmpct="25"' + (isExp ? " disabled" : "") + ">25%</button>" +
          '<button type="button" data-lmpct="50"' + (isExp ? " disabled" : "") + ">50%</button>" +
          '<button type="button" data-lmpct="75"' + (isExp ? " disabled" : "") + ">75%</button>" +
          '<button type="button" data-lmpct="100"' + (isExp ? " disabled" : "") + ">" + T("全部") + "</button>" +
        "</div>" +
        overTipHtml +
        lowBalTip +
        calcHtml +
        verifyHtml +
        '<button type="button" class="en-go" id="lm-join"' + (busy || !canSubmit ? " disabled" : "") + ">" + btnTxt + "</button>" +
        renderSettleList();
      return;
    }

    // ===== TAB 2: 我的份额 & 收益 =====
    if (tab === "mine") {
      if (!account) {
        body.innerHTML = '<div class="en-empty"><p>' + T("连接钱包查看你的拼车份额、每 3 天分红与到期续期/撤出") + '</p><button type="button" class="en-go" id="lm-conn2">' + T("连接钱包查看") + "</button></div>";
        return;
      }
      var sm2 = (apiData && apiData.mySummary) || { earnedAil: 0, paidAil: 0, reqLockedAil: 0, claimableAil: 0 };
      var myE = (apiData && apiData.myEntries) || [];
      var myPay = (apiData && apiData.myPayouts) || [];
      var bMap = {}; batches().forEach(function (b) { bMap[b.id] = b; });
      var now = Date.now();

      var estList = myE.map(function (en) {
        return { en: en, bt: bMap[en.batchId] || {}, est: estimateEntryYield(en, bMap[en.batchId], now, estDays) };
      });
      var liveCount = 0, hasLiveLgns = false, totPrincipalDai = 0, totPrincipalAil = 0;
      var totHorizonAil = 0, totHorizonDai = 0, totCompAil = 0, totCompDai = 0;
      var totSettleAil = 0, totSettleDai = 0, weightedAprSum = 0, anyReady = false;
      var settleSet = [];
      estList.forEach(function (item) {
        var es = item.est;
        if (!es.isLive) return;
        liveCount++;
        if (es.poolId === "lgns") hasLiveLgns = true;
        totPrincipalDai += es.principalDai;
        totPrincipalAil += es.principalAilEq;
        if (es.ready) {
          anyReady = true;
          totHorizonAil += es.hSimpleAil;
          totHorizonDai += es.hSimpleDai;
          totCompAil += es.hCompAil;
          totCompDai += es.hCompDai;
          totSettleAil += es.everySettleAil;
          totSettleDai += es.everySettleDai;
          weightedAprSum += es.principalDai * es.netApr;
        }
        if (settleSet.indexOf(es.settleDays) < 0) settleSet.push(es.settleDays);
      });
      var weightedApr = totPrincipalDai > 0 ? (weightedAprSum / totPrincipalDai) : 0;
      var totHorizonPct = totPrincipalDai > 0 ? (totHorizonDai / totPrincipalDai * 100) : 0;
      var totCompPct = totPrincipalDai > 0 ? (totCompDai / totPrincipalDai * 100) : 0;
      var settleD = settleSet.length === 1 ? settleSet[0] : (cfg.settleEveryDays || 3);
      var hTitle = estDays === 30
        ? T("满 30 天预计到期总分红")
        : estDays === 90
          ? T("续期 90 天预计总分红")
          : estDays === 180
            ? T("续期 180 天预计总分红")
            : T("续期 1 年预计总分红");
      var hTabsHtml = '<div class="lm-h-tabs">' +
        [[30, "30 天"], [90, "90 天"], [180, "180 天"], [365, "1 年"]].map(function (it) {
          return '<button type="button" class="lm-h-tab' + (estDays === it[0] ? " on" : "") + '" data-lmhd="' + it[0] + '">' + T(it[1]) + "</button>";
        }).join("") +
      "</div>";

      var estHeroHtml = liveCount > 0
        ? '<div class="lm-est-hero">' +
            '<div class="lm-est-top">' +
              '<span class="lm-est-live"><i class="lm-est-dot"></i><b>📈 ' + hTitle + "</b></span>" +
              '<span class="lm-est-apr">' + (anyReady ? T("实时净年化 " + weightedApr.toFixed(1) + "%") : T("实时测算中…")) + "</span>" +
            "</div>" +
            hTabsHtml +
            '<div class="lm-est-main">' +
              (anyReady
                ? ('<b class="lm-est-val">+' + fmtAilEst(totHorizonAil) + ' AiLGNS</b><span class="lm-est-usd">≈ ' + fmtUsdEst(totHorizonDai) + "</span>" +
                   (totHorizonPct > 0 ? ('<em class="lm-est-pct">+' + totHorizonPct.toFixed(1) + "%</em>") : ""))
                : ('<b class="lm-est-val">' + T("读取官方实时年化中…") + "</b>")) +
            "</div>" +
            '<div class="lm-est-sub three">' +
              '<div><span>' + T("在投本金估值") + "</span><b>" + fmtUsdEst(totPrincipalDai) + " <small>≈ " + fmtAilEst(totPrincipalAil) + " AiLGNS</small></b></div>" +
              '<div><span>' + T("每 " + settleD + " 天预计领分红") + '</span><b class="ok">' +
                (anyReady ? ("+" + fmtAilEst(totSettleAil) + " AiLGNS <small>≈ " + fmtUsdEst(totSettleDai) + "</small>") : "…") +
              "</b></div>" +
              '<div><span>' + T("同周期滚投复利参考") + '</span><b class="hi">' +
                (anyReady ? ("+" + fmtAilEst(totCompAil) + " AiLGNS <small>≈ " + fmtUsdEst(totCompDai) + " (+" + totCompPct.toFixed(1) + "%)</small>") : "…") +
              "</b></div>" +
            "</div>" +
            '<div class="lm-est-note">⚡ ' + T("满 30 天不撤自动续期免扣 5% POL，拿满 90 天～1 年吃长息更划算；") + T("已扣") + " " + recoupPct + " " + T("涡轮") + " · " + T("541 分账（AiLGNS 50% · 对手币 40%）") + "，" + T("实际以每 " + (cfg.settleEveryDays || 3) + " 天链上结算为准。") + "</div>" +
          "</div>"
        : "";

      var gap2 = highYieldGap();
      var boostTip2 = (hasLiveLgns && gap2.show)
        ? '<div class="lm-boost-tip sm">' +
            '<div class="lm-bt-txt">🔥 <b>' + T("想要") + " " + gap2.mult.toFixed(1) + " " + T("倍更高年化？") + "</b> " + T("AiLGNS / gLGNS 池当前净年化") + " <b>" + gap2.gApr.toFixed(1) + "%</b>（" + T("1 年预计") + " +" + gap2.gApr.toFixed(0) + "%），" + T("站内换 gLGNS 仅 1% 费。") + "</div>" +
            '<div class="lm-bt-acts"><a class="lm-mini-btn hi" href="#/otc/glgns">⚡ ' + T("去换 gLGNS →") + "</a>" + (gap2.hasOpenG ? '<button type="button" class="lm-mini-btn" data-lmgo="glgns">' + T("去拼高息池") + "</button>" : "") + "</div>" +
          "</div>"
        : "";

      var myBlk = myBlockedInfo();
      var myBlkBanner = myBlk
        ? '<div class="lm-blk-banner">' +
            '<div class="lm-blkb-hd"><b>🛡️ ' + T("防盗冻结保护已启动（已暂停向此钱包退款与打款）") + '</b><span class="lm-st bad">🔒 ' + T("资产安全冻结在专户") + "</span></div>" +
            '<p class="lm-blkb-why">' + T("冻结原因：") + esc(myBlk.reason || T("该钱包已被报失或列入防盗黑名单")) + "</p>" +
            '<p class="lm-blkb-tip">' + T("为防止黑客通过自动扫币或盗用私钥套走资金，系统已冻结该钱包的一切自助退款、撤销、分红领取与撤出操作；您的拼车资金目前安全保存在官方专户中。若您是真实失主，请点下方提交工单联系人工核实处理。") + "</p>" +
            '<div class="lm-act-row"><a class="lm-mini-btn hi" href="#/feedback">📮 ' + T("我是真实失主 · 提交工单人工核实 →") + "</a></div>" +
          "</div>"
        : "";
      var canReinvest = !myBlk && openBatches().some(function (b) { return !isBatchExpired(b); }) && sm2.claimableAil >= 0.001;
      var sumHtml =
        '<div class="lm-sum-grid">' +
          '<div><span>' + T("累计 541 分红") + '</span><b>' + fmtNum(sm2.earnedAil, 6) + " AiLGNS</b></div>" +
          '<div><span>' + T("已打款到钱包") + '</span><b>' + fmtNum(sm2.paidAil, 6) + " AiLGNS</b></div>" +
          '<div><span>' + T("可领取") + '</span><b class="ok">' + fmtNum(sm2.claimableAil, 6) + " AiLGNS</b>" + (sm2.reqLockedAil > 0 ? "<small>" + T("待打款") + " " + fmtNum(sm2.reqLockedAil, 4) + "</small>" : "") + "</div>" +
        "</div>" +
        (sm2.claimableAil > 0
          ? (myBlk
              ? '<p class="lm-m-note bad lm-mt8">🔒 ' + T("防盗冻结保护中：暂不可自助领取或复投分红，真实失主请提交工单核实。") + "</p>"
              : '<div class="lm-claim-acts">' +
                  (canReinvest ? '<button type="button" class="en-go sub" id="lm-reinvest-me"' + (busy ? " disabled" : "") + '>🔁 ' + T("0 Gas 一键复投拼车") + "（" + fmtNum(sm2.claimableAil, 4) + " AiLGNS）</button>" : "") +
                  '<button type="button" class="en-go' + (canReinvest ? " ghost-btn" : " sub") + '" id="lm-claim-me"' + (busy ? " disabled" : "") + '>💸 ' + T("申请领取到钱包") + "（" + fmtNum(sm2.claimableAil, 4) + " AiLGNS）</button>" +
                "</div>")
          : '<p class="muted en-sm">' + T("每 3 天统一结算后，你的 541 分红会自动累加到这里，可 0 Gas 签名提现或一键复投拼车滚雪球。") + "</p>");

      var posHtml = estList.length ? estList.map(function (item) {
        var en = item.en, bt = item.bt, es = item.est;
        var unlocked = bt.unlockAt > 0 && now >= bt.unlockAt;
        var posEstHtml = "";
        if (es.isLive) {
          var peTitle = es.hDays === 30
            ? (es.mode === "queued" ? ("📈 " + T("满 30 天预计到期分红")) : es.mode === "locking" ? ("📈 " + T("满 30 天预计总分红")) : ("📈 " + T("续期每 30 天预计分红")))
            : es.hDays === 90
              ? ("📈 " + T("续期 90 天预计分红"))
              : es.hDays === 180
                ? ("📈 " + T("续期 180 天预计分红"))
                : ("📈 " + T("续期 1 年预计分红"));
          var peSub = "";
          if (es.hDays === es.lockDays && es.mode === "locking" && es.earnedAil > 0 && es.ready) {
            peSub = '<small class="lm-pe-sub">' + T("已结") + " +" + fmtAilEst(es.earnedAil) + " + " + T("剩余 " + Math.ceil(es.remDays) + " 天预计") + " +" + fmtAilEst(es.remainEstAil) + " AiLGNS</small>";
          } else if (es.ready && es.hCompPct > es.hSimplePct + 0.5) {
            peSub = '<small class="lm-pe-sub">🔁 ' + T("若每 " + es.settleDays + " 天分红滚投复利：预计") + " +" + fmtAilEst(es.hCompAil) + " AiLGNS（≈" + fmtUsdEst(es.hCompDai) + " · +" + es.hCompPct.toFixed(1) + "%）</small>";
          } else if (es.mode === "queued") {
            peSub = '<small class="lm-pe-sub">' + T("发车起息后按官方实时年化动态结算，随池子 TVL 浮动") + "</small>";
          }
          var crossRow = es.hDays === es.lockDays
            ? ('<div><span>' + T("续期 1 年预计") + '</span><b class="ok">' + (es.ready ? ("+" + fmtAilEst(es.yrSimpleAil) + " AiLGNS <small>≈ " + fmtUsdEst(es.yrSimpleDai) + "</small>") : "…") + "</b></div>")
            : ('<div><span>' + T("满 " + es.lockDays + " 天预计") + '</span><b class="ok">' + (es.ready ? ("+" + fmtAilEst(es.maturityAil) + " AiLGNS <small>≈ " + fmtUsdEst(es.maturityDai) + "</small>") : "…") + "</b></div>");
          posEstHtml =
            '<div class="lm-pos-est">' +
              '<div class="lm-pe-main">' +
                '<span>' + peTitle + "</span>" +
                (es.ready
                  ? '<div class="lm-pe-val"><b>+' + fmtAilEst(es.hSimpleAil) + ' AiLGNS</b><span class="lm-pe-usd">≈ ' + fmtUsdEst(es.hSimpleDai) + '</span><em class="lm-est-pct">+' + es.hSimplePct.toFixed(1) + "%</em></div>"
                  : '<div class="lm-pe-val"><b class="muted">' + T("实时测算中…") + "</b></div>") +
                peSub +
              "</div>" +
              '<div class="lm-pe-meta">' +
                crossRow +
                '<div><span>' + T("每 " + es.settleDays + " 天预计分红") + '</span><b class="ok">' + (es.ready ? ("+" + fmtAilEst(es.everySettleAil) + " AiLGNS <small>≈ " + fmtUsdEst(es.everySettleDai) + "</small>") : "…") + "</b></div>" +
                '<div><span>' + T("官方实时净年化") + '</span><b class="hi">' + (es.ready ? (es.netApr.toFixed(1) + "%") : "…") + " <small>" + esc(es.poolName) + "</small></b></div>" +
              "</div>" +
            "</div>";
        }
        var unlockCell = bt.unlockAt
          ? fmtDay(bt.unlockAt) + (unlocked ? (" (" + T("已到期") + ")") : (" (" + T("还剩 " + Math.ceil(es.remDays) + " 天") + ")"))
          : T("待倒计时发车起算");
        var nextSettleCell = (bt.nextSettleAt && bt.status === "active")
          ? fmtDay(bt.nextSettleAt)
          : (en.status === "queued" ? T("发车后每 " + es.settleDays + " 天") : "—");
        var srcTxHtml = en.depositTx === "reinvest-compound"
          ? ('<span>🔁 ' + T("分红复投") + "</span>")
          : (en.depositTx && en.depositTx !== "vault-balance" ? '<a href="#/scan/' + esc(en.depositTx) + '">' + T("入场转账") + "</a>" : '<span>' + T("专户直投") + "</span>");
        return '<div class="en-pos">' +
          '<div class="en-pos-h"><b>' + esc(batchLabel(bt)) + ' · ' + T("出") + " " + esc(en.tokenSym) + (en.status === "queued" && en.side === "ail" ? (' <span class="lm-roll-tag">⚡ ' + T("自动配池") + "</span>") : "") + (en.rolledFrom ? (' <span class="lm-roll-tag">⏭️ ' + T("上期顺延队首") + "</span>") : "") + (en.directTransfer ? (' <span class="lm-roll-tag">⚡ ' + T("链上自动同步") + "</span>") : "") + '</b>' + statusTag(en.status) + "</div>" +
          posEstHtml +
          '<div class="en-pos-g">' +
            '<div><span>' + T("投入单币") + '</span><b>' + esc(en.amtNum) + " " + esc(en.tokenSym) + "</b>" + (es.principalDai > 0 ? ('<small class="lm-pos-usd">≈ ' + fmtUsdEst(es.principalDai) + "</small>") : "") + "</div>" +
            '<div><span>' + T("已累计分红") + '</span><b class="hi">' + fmtNum(en.earnedAil, 6) + " AiLGNS</b>" + (es.earnedDai > 0 ? ('<small class="lm-pos-usd">≈ ' + fmtUsdEst(es.earnedDai) + "</small>") : "") + "</div>" +
            '<div><span>' + T("满 " + es.lockDays + " 天解锁日") + '</span><b>' + unlockCell + "</b></div>" +
            '<div><span>' + T("下次结算日") + '</span><b>' + nextSettleCell + "</b></div>" +
          "</div>" +
          '<div class="lm-txs">' +
            srcTxHtml +
            (bt.stakeTx ? ' · <a href="#/scan/' + esc(bt.stakeTx) + '">' + T("整期上池") + "</a>" : "") +
            (en.returnTx && en.returnTx !== "vault-retained" ? ' · <a href="#/scan/' + esc(en.returnTx) + '">' + T("退回单币") + (en.returnAmt ? " (" + esc(en.returnAmt) + " " + esc(en.tokenSym) + ")" : "") + "</a>" : "") +
          "</div>" +
          (en.status === "queued" && (!bt.status || bt.status === "open") && en.depositTx !== "vault-balance"
            ? (myBlk
                ? '<div class="lm-renew-bar bad"><span>🔒 ' + T("防盗冻结保护中：已锁定暂停原路退回，防止黑客套走") + '</span><span class="lm-st bad">🛡️ ' + T("已保护") + "</span></div>"
                : (bt && bt.id && isBatchExpired(bt) && !isBatchProcessing(bt))
                  ? '<div class="lm-renew-bar"><span>🚀 ' + T("本期发车中 · 正在统一 0 税上池起息（暂不再受理退回申请）") + '</span><span class="lm-st ok">🚀 ' + T("发车中") + "</span></div>"
                  : '<div class="lm-renew-bar soft"><span>↩️ ' + T("误转或暂不参与？发车前可 0 Gas 申请退回（1 天处理期原路退回）") + '</span><button type="button" class="lm-mini-btn" data-reqrefund="' + esc(en.id) + '"' + (busy ? " disabled" : "") + '>↩️ ' + T("申请退回") + "</button></div>")
            : "") +
          (en.status === "refund_requested"
            ? (myBlk
                ? '<div class="lm-renew-bar bad"><span>🛡️ ' + T("防盗黑名单已拦截：专户已禁止向此被盗钱包退币，资金安全保留在官方专户") + '</span><span class="lm-st bad">🔒 ' + T("防盗冻结") + "</span></div>"
                : '<div class="lm-renew-bar warn"><span>↩️ ' + (en.refundLocked ? T("专户正在核验打款退币中，暂不可撤销") : T("已锁定不参与发车，专户打款前随时可点「撤销退款」恢复拼车")) + (en.refundToggleCount > 0 ? (' <small>(' + T("已切换") + " " + en.refundToggleCount + '/5)</small>') : "") + '</span>' + ((!bt.status || bt.status === "open") ? (en.refundLocked ? '<span class="lm-st warn">🔒 ' + T("核验打款中") + "</span>" : '<button type="button" class="lm-mini-btn hi" data-canrefund="' + esc(en.id) + '"' + (busy ? " disabled" : "") + '>✅ ' + T("撤销退款，恢复拼车") + "</button>") : "") + "</div>")
            : "") +
          (en.status === "active" && unlocked
            ? (myBlk
                ? '<div class="lm-renew-bar bad"><span>🔒 ' + T("防盗冻结保护中：暂不可自助撤出，真实失主请提交工单核实") + '</span><span class="lm-st bad">🛡️ ' + T("已保护") + "</span></div>"
                : '<div class="lm-renew-bar"><span>🟢 ' + T("已满锁定期，默认自动续期继续吃息（0 POL 损耗）") + '</span><button type="button" class="lm-mini-btn" data-reqexit="' + esc(en.id) + '"' + (busy ? " disabled" : "") + '>📤 ' + T("我要撤出") + "</button></div>")
            : "") +
          (en.status === "exit_requested"
            ? (myBlk
                ? '<div class="lm-renew-bar bad"><span>🔒 ' + T("防盗冻结保护中：已暂停原路打款，真实失主请提交工单核实") + '</span><span class="lm-st bad">🛡️ ' + T("已保护") + "</span></div>"
                : '<div class="lm-renew-bar warn"><span>📤 ' + T("已排入下次 3 天统一日拆池退回原单币") + '</span><button type="button" class="lm-mini-btn" data-canexit="' + esc(en.id) + '"' + (busy ? " disabled" : "") + '>↩️ ' + T("取消，继续续期") + "</button></div>")
            : "") +
        "</div>";
      }).join("") : '<div class="en-empty"><p>' + T("你还没有拼车份额，切回「🤝 我要拼车」选 AiLGNS / gLGNS / LGNS 任一单币即可加入。") + '</p><p class="muted lm-mt8">' + T("如果你已直接转账到官方专户，点下方按钮立即自动入账显示：") + '</p><button type="button" class="lm-mini-btn lm-mt8" id="lm-sync-me2"' + (busy ? " disabled" : "") + '>🔄 ' + (busy ? T("同步中…") : T("链上同步我的转账")) + "</button></div>";

      var payHtml = myPay.length
        ? '<div class="en-sec-h en-mt"><b>🧾 ' + T("我的到账记录") + "</b></div>" + myPay.map(function (py) {
            var pIco = py.kind === "reinvest" ? "🔁 " : py.kind === "reward" ? "💰 " : "🔓 ";
            return '<div class="lm-pay-row"><span>' + pIco + fmtDateTime(py.reqAt) + ' · <b>' + esc(py.amt) + " " + esc(py.tokenSym) + '</b></span>' +
              (py.status === "paid"
                ? (py.kind === "reinvest"
                    ? '<span class="ok">✅ ' + T("已复投进拼车") + "</span>"
                    : (py.payTx && py.payTx !== "vault-retained" ? '<a class="ok" href="#/scan/' + esc(py.payTx) + '">✅ ' + T("已打款 · 查链上") + "</a>" : '<span class="ok">✅ ' + T("已核销") + "</span>"))
                : '<span class="warn">⏳ ' + T("待打款") + "</span>") +
            "</div>";
          }).join("")
        : "";

      var myPendingRf = myE.filter(function (e) { return e && e.status === "refund_requested"; });
      var myRfBanner = (myPendingRf.length && !myBlk)
        ? '<div class="lm-rf-banner">' +
            '<div class="lm-rfb-hd"><b>↩️ ' + T("你有") + " " + myPendingRf.length + " " + T("笔份额正在待退款中") + '</b><span>' + T("专户打款前随时可 0 Gas 一键撤销退款") + "</span></div>" +
            myPendingRf.map(function (e) {
              var bti = bMap[e.batchId] || {};
              var canCan = (!bti.status || bti.status === "open") && !e.refundLocked;
              return '<div class="lm-rfb-row">' +
                '<span><b>' + esc(e.amtNum) + " " + esc(e.tokenSym) + '</b> <small class="mono">(' + esc(e.id) + ")</small></span>" +
                (canCan
                  ? '<button type="button" class="lm-mini-btn hi" data-canrefund="' + esc(e.id) + '"' + (busy ? " disabled" : "") + '>✅ ' + T("撤销退款，恢复拼车") + "</button>"
                  : '<span class="lm-st warn">' + (e.refundLocked ? ("🔒 " + T("专户打款核验中")) : T("已发车 · 待退回")) + "</span>") +
              "</div>";
            }).join("") +
          "</div>"
        : "";

      body.innerHTML =
        myBlkBanner +
        estHeroHtml +
        myRfBanner +
        '<div class="en-sec-h"><b>💰 ' + T("我的 541 分红收益") + "</b></div>" + sumHtml +
        '<div class="en-sec-h en-mt"><b>📋 ' + T("我的拼车份额（") + myE.length + '）</b><button type="button" class="lm-mini-btn" id="lm-sync-me"' + (busy ? " disabled" : "") + '>🔄 ' + (busy ? T("同步中…") : T("链上同步我的转账")) + "</button></div>" + boostTip2 + posHtml + payHtml;
      return;
    }

    // ===== TAB 3: 极简专户工作台（5 张清爽卡片） =====
    var vc = apiData && apiData.chain && apiData.chain.vault;
    var allE = (apiData && apiData.allEntries) || [];
    var allPay = (apiData && apiData.allPayouts) || [];
    var blList = (apiData && apiData.blacklist) || [];
    var pendPay = allPay.filter(function (x) { return x.status === "requested"; });
    var pa = (apiData && apiData.stats && apiData.stats.platformAcct) || { earned: 0, paid: 0, recouped: 0 };
    var needBind = !cfg.vault;
    var showForm = needBind || cfgEditOpen;

    // 1) 专户钱包卡片
    var detectedDom = (domainCheck && domainCheck.domain) || (vc && vc.primaryDomain) || cfg.vaultDomain || "";
    var bindFormHtml =
      '<div class="lm-fgrid">' +
        '<label><span>' + T("撮合专户普通地址（0x...）") + '</span>' +
          '<div class="lm-inrow"><input id="lm-cfg-vault" type="text" placeholder="0x..." value="' + esc(cfg.vault || "") + '">' +
          '<button type="button" class="lm-mini-btn" id="lm-fill-wal">📌 ' + T("填当前钱包") + "</button></div>" +
        "</label>" +
        '<label><span>' + T("官方专属域名（.ailgns，选填 · 绑后客户转账前强制「域名+地址」链上双核验）") + ' <a href="#/names" style="color:#6d28d9;text-decoration:underline">' + T("去注册域名 →") + "</a></span>" +
          '<div class="lm-inrow"><input id="lm-cfg-domain" type="text" placeholder="如 撮合池.ailgns 或 lpmatch.ailgns" value="' + esc(cfg.vaultDomain || "") + '">' +
          '<button type="button" class="lm-mini-btn" id="lm-det-dom">🔍 ' + T("自动检测") + "</button></div>" +
        "</label>" +
        '<details class="lm-fold"><summary>⚙️ ' + T("高级规则（默认 3.5% 涡轮成本 · 锁 30 天 · 每 3 天结息）") + "</summary>" +
          '<div class="lm-fgrid lm-adv">' +
            '<div class="lm-frow3">' +
              '<label><span>' + T("涡轮成本 %") + '</span><input id="lm-cfg-recoup" type="text" inputmode="decimal" value="' + esc((cfg.recoupBps / 100).toFixed(2).replace(/0+$/, "").replace(/\.$/, "")) + '"></label>' +
              '<label><span>' + T("最少锁(天)") + '</span><input id="lm-cfg-lock" type="text" inputmode="numeric" value="' + esc(cfg.lockDays || 30) + '"></label>' +
              '<label><span>' + T("几日一结") + '</span><input id="lm-cfg-settle" type="text" inputmode="numeric" value="' + esc(cfg.settleEveryDays || 3) + '"></label>' +
            "</div>" +
            '<label><span>' + T("自动撮合优先顺序") + '</span><select id="lm-cfg-prio"><option value="lgns_first"' + (cfg.matchPriority !== "apr_first" ? " selected" : "") + '>优先配对 LGNS → 余量配 gLGNS（当前热门）</option><option value="apr_first"' + (cfg.matchPriority === "apr_first" ? " selected" : "") + '>优先配对高息 gLGNS → 余量配 LGNS</option></select></label>' +
            '<label class="lm-chk"><input id="lm-cfg-automatch" type="checkbox"' + (cfg.autoMatchVault !== false ? " checked" : "") + '><span>' + T("自动用专户空闲 AiLGNS 匹配新客户单") + "</span></label>" +
            '<label class="lm-chk"><input id="lm-cfg-paused" type="checkbox"' + (cfg.paused ? " checked" : "") + '><span>' + T("暂停新单接入") + "</span></label>" +
            (!adminKeyInput ? '<label><span>' + T("管理口令（选填）") + '</span><input id="lm-cfg-key" type="password" placeholder="' + T("选填") + '" value=""></label>' : "") +
          "</div>" +
        "</details>" +
        '<div class="lm-act-row">' +
          '<button type="button" class="en-go" id="lm-cfg-save"' + (busy ? " disabled" : "") + '>✅ ' + (needBind ? T("一键绑定专户地址") : T("保存修改")) + "</button>" +
          (!needBind ? '<button type="button" class="en-un-btn ghost" id="lm-cfg-cancel">' + T("取消") + "</button>" : "") +
        "</div>" +
      "</div>";

    var vaultCard = needBind
      ? '<div class="lm-adm-sec lm-step-hi"><div class="en-sec-h"><b>① ' + T("先绑定普通专户地址") + '</b><span class="en-pill">' + T("零合约风险") + "</span></div>" + bindFormHtml + "</div>"
      : '<div class="lm-adm-sec">' +
          '<div class="lm-vhead">' +
            '<div class="lm-vh-l"><b>✅ ' + T("专户已绑定") + '</b>' + (detectedDom ? '<em class="lm-dom-tag" data-nolang>🌐 ' + esc(detectedDom) + "</em>" : "") + (cfg.paused ? '<em class="lm-st warn">' + T("已暂停") + "</em>" : "") + "</div>" +
            '<div class="lm-vh-r"><button type="button" class="lm-mini-btn bad" id="lm-jump-bl">🛡️ ' + T("防盗黑名单") + " (" + blList.length + ')</button><button type="button" class="lm-mini-btn" id="lm-op-syncv"' + (busy ? " disabled" : "") + '>🔄 ' + T("链上对账补录") + '</button><a class="lm-mini-btn" href="#/lpmatch">👁️ ' + T("前台客户页") + ' ↗</a><button type="button" class="lm-mini-btn" data-ail-cp="' + esc(cfg.vault) + '"><span>📋 ' + T("复制地址") + '</span></button><button type="button" class="lm-mini-btn" id="lm-cfg-tog">⚙️ ' + (cfgEditOpen ? T("收起") : T("修改")) + "</button></div>" +
          "</div>" +
          '<div class="lm-vb-addr"><a class="mono" href="#/scan/' + esc(cfg.vault) + '">' + esc(cfg.vault) + "</a></div>" +
          (vc ? '<div class="lm-vgrid">' +
            '<div><span>' + T("专户 AiLGNS") + '</span><b class="' + (vc.ailBal > 0 ? "ok" : "warn") + '">' + fmtNum(vc.ailBal, 4) + "</b></div>" +
            '<div><span>' + T("专户 DAI (Gas)") + '</span><b>' + fmtNum(vc.daiBal, 2) + "</b></div>" +
            '<div><span>' + T("专户 gLGNS") + '</span><b>' + fmtNum(vc.glgnsBal, 4) + "</b></div>" +
            '<div><span>' + T("专户 LGNS") + '</span><b>' + fmtNum(vc.lgnsBal, 2) + "</b></div>" +
          "</div>" : "") +
          (showForm ? '<div class="lm-mt8">' + bindFormHtml + "</div>" : "") +
        "</div>";

    // 2) 期次管理（开一期 · 2 天拼车倒计时 + 1 天处理期 = 3 天一期 · 不限参与额度）
    var opens2 = openBatches().slice().sort(function (a, b) {
      return (poolPrioIdx(a.poolId) - poolPrioIdx(b.poolId)) || ((Number(a.createdAt) || 0) - (Number(b.createdAt) || 0));
    });
    var allPendRefunds = allE.filter(function (e) { return e && e.status === "refund_requested"; });
    var disputeHolds = allPendRefunds.filter(function (e) { return !!e.disputeHold; });
    var pendRefunds = allPendRefunds.filter(function (e) { return !e.disputeHold; });
    var disputeCatOrder = { stolen_dispute: 0, eip7702_review: 1, ticket_dispute: 2, other_hold: 3 };
    disputeHolds.sort(function (a, b) {
      var ka = (a.disputeHold && a.disputeHold.category) || "other_hold";
      var kb = (b.disputeHold && b.disputeHold.category) || "other_hold";
      var ca = disputeCatOrder[ka] != null ? disputeCatOrder[ka] : 9;
      var cb = disputeCatOrder[kb] != null ? disputeCatOrder[kb] : 9;
      return ca - cb;
    });
    var disputeHoldCard = disputeHolds.length
      ? '<div class="en-pos lm-hold-card lm-mt8">' +
          '<div class="en-pos-h"><b>⏸ ' + T("争议暂缓区（先不退，核实后再退）") + '</b><div class="lm-rf-btns"><span class="lm-st bad">🔒 ' + disputeHolds.length + " 笔已隔离锁死</span></div></div>" +
          '<div class="en-pos-sub">以下订单已分类挂起，<b>绝不会进入一键批量退款</b>，且后端同步拦截单笔打款；人工核实完毕后点「✅ 核实解除」即可恢复可退。</div>' +
          disputeHolds.map(function (e) {
            var dh = e.disputeHold || {};
            var blkH = blockedInfoOf(e.user);
            var hasSafeH = Boolean(blkH && blkH.kind === "stolen" && blkH.safeRefundTo && /^0x[0-9a-f]{40}$/i.test(blkH.safeRefundTo));
            var depLinkH = (e.depositTx && /^0x[0-9a-fA-F]{64}$/.test(e.depositTx))
              ? (' · <a href="#/scan/' + esc(e.depositTx) + '" target="_blank" rel="noopener">查入场 ↗</a>') : "";
            return '<div class="lm-pay-row held lm-mt8">' +
              '<div class="lm-bl-row-info">' +
                '<div><span class="lm-hd-tag ' + esc(dh.category || "other_hold") + '">' + esc(dh.label || "⏸ 人工争议暂缓") + '</span>' + (dh.ticketId ? (' <span class="lm-bl-src">工单 #' + esc(dh.ticketId) + "</span>") : "") + ' <b>' + esc(e.amtNum) + " " + esc(e.tokenSym) + '</b> · <a class="mono" href="#/scan/' + esc(e.user) + '" target="_blank" rel="noopener">' + esc(A.short(e.user)) + ' ↗</a> <small class="muted">(' + esc(e.batchId) + " · " + esc(e.id) + ")" + depLinkH + "</small></div>" +
                '<small class="lm-hd-why">' + esc(dh.reason || "等待人工核实") + "</small>" +
                (hasSafeH ? ('<div class="lm-bl-safe">📌 当前备选登记新址（工单 #' + esc(blkH.safeRefundTicket || "") + '，核实前暂不放款）：<a class="mono" href="#/scan/' + esc(blkH.safeRefundTo) + '" target="_blank" rel="noopener">' + esc(blkH.safeRefundTo) + ' ↗</a> <em class="lm-tail">尾号 ' + esc(blkH.safeRefundTo.slice(-4)) + "</em></div>") : "") +
              "</div>" +
              '<div class="lm-rf-btns">' +
                '<span class="lm-st bad">🔒 暂缓禁退</span>' +
                '<button type="button" class="lm-mini-btn" data-ophold="' + esc(e.id) + '"' + (busy ? " disabled" : "") + ">✏️ 改备注</button>" +
                '<button type="button" class="lm-mini-btn hi" data-opunhold="' + esc(e.id) + '"' + (busy ? " disabled" : "") + ">✅ 核实解除</button>" +
              "</div>" +
            "</div>";
          }).join("") +
        "</div>"
      : "";
    var pendBlkList = pendRefunds.filter(function (e) { return !!blockedInfoOf(e.user); });
    var pendNormList = pendRefunds.filter(function (e) { return !blockedInfoOf(e.user); });
    var pendSorted = pendBlkList.concat(pendNormList);
    var pendVisLimit = pendRfShowAll ? pendSorted.length : Math.max(12, pendBlkList.length + 10);
    var pendVis = pendSorted.slice(0, pendVisLimit);
    var blkRfCnt = pendBlkList.length;
    var batchDraftTopHtml = batchRfDrafts.length
      ? '<div class="lm-m-note bad lm-mt8">🚨 <b>' + T("检测到未核销的已广播批量退币交易（防断网重复发币保护）：") + "</b>" +
          batchRfDrafts.map(function (dr, di) {
            return '<div class="lm-aud-txrow warn"><span><b>' + esc(dr.count) + " 笔 " + esc(dr.tokenSym) + "（" + esc(dr.totalNum) + '）</b> · <a class="mono" href="#/scan/' + esc(dr.refundTx) + '" target="_blank" rel="noopener">' + esc(dr.refundTx.slice(0, 12) + "…" + dr.refundTx.slice(-6)) + ' ↗</a></span><button type="button" class="lm-mini-btn hi" data-settlebdr="' + di + '"' + (busy ? " disabled" : "") + '>🔗 ' + T("一键核销（绝不重发）") + "</button></div>";
          }).join("") +
        "</div>"
      : "";
    var pendRefundCard = (pendRefunds.length || batchRfDrafts.length)
      ? '<div class="en-pos lm-mt8">' +
          '<div class="en-pos-h"><b>↩️ ' + T("无争议待退回清单（可直接批量退）") + '</b><div class="lm-rf-btns">' +
            (blkRfCnt > 0 ? ('<span class="lm-st bad">🛡️ ' + T("已拦截") + " " + blkRfCnt + " " + T("笔被盗地址") + "</span>") : "") +
            '<span class="lm-st ok">' + pendRefunds.length + " " + T("笔可退") + "</span>" +
            (pendRefunds.length ? ('<button type="button" class="lm-mini-btn hi" id="lm-op-batchrf"' + (busy ? " disabled" : "") + '>⚡ ' + T("一键批量核验并退款") + "（" + pendRefunds.length + " 笔）</button>") : "") +
          "</div></div>" +
          '<div class="en-pos-sub">' + T("仅包含无争议订单（争议暂缓区订单已自动隔离不混入）。点右上角「⚡ 一键批量核验并退款」可按币种打包退回，每行也可随时点「⏸ 标争议」移入暂缓区。") + "</div>" +
          batchDraftTopHtml +
          pendVis.map(function (e) {
            var depLink = (e.depositTx && /^0x[0-9a-fA-F]{64}$/.test(e.depositTx))
              ? (' · <a href="#/scan/' + esc(e.depositTx) + '" target="_blank" rel="noopener">' + T("查入场") + " ↗</a>")
              : "";
            var btOf = batches().find(function (x) { return x.id === e.batchId; });
            var canAdmCan = !btOf || btOf.status === "open";
            var blk = blockedInfoOf(e.user);
            if (blk) {
              var hasSafe = Boolean(blk.kind === "stolen" && blk.safeRefundTo && /^0x[0-9a-f]{40}$/i.test(blk.safeRefundTo));
              return '<div class="lm-pay-row blocked lm-mt8">' +
                '<div class="lm-bl-row-info">' +
                  '<div><span class="lm-bl-tag">🚨 ' + T("被盗黑名单 · 原地址禁退") + '</span> <b>' + esc(e.amtNum) + " " + esc(e.tokenSym) + '</b> · <a class="mono" href="#/scan/' + esc(e.user) + '" target="_blank" rel="noopener">' + esc(A.short(e.user)) + ' ↗</a> <small class="muted">(' + esc(e.batchId) + (e.refundReqAt ? " · " + fmtDateTime(e.refundReqAt) : "") + ")" + depLink + "</small></div>" +
                  '<small class="lm-bl-why">' + esc(blk.reason) + "</small>" +
                  (hasSafe
                    ? '<div class="lm-bl-safe">✅ <b>' + T("已核实安全新退款地址") + (blk.safeRefundTicket ? ("（工单 #" + esc(blk.safeRefundTicket) + "）") : "") + '：</b><a class="mono" href="#/scan/' + esc(blk.safeRefundTo) + '" target="_blank" rel="noopener">' + esc(blk.safeRefundTo) + ' ↗</a> <em class="lm-tail">' + T("尾号") + " " + esc(blk.safeRefundTo.slice(-4)) + "</em></div>"
                    : "") +
                "</div>" +
                '<div class="lm-rf-btns">' +
                  (hasSafe
                    ? ('<button type="button" class="lm-mini-btn" data-ail-cp="' + esc(blk.safeRefundTo) + '"><span>📋 ' + T("复制新地址") + '</span></button><button type="button" class="lm-mini-btn hi" data-oprefund="' + esc(e.id) + '"' + (busy ? " disabled" : "") + '>🛡️ ' + T("核验并退至核实新地址") + "</button>")
                    : ('<span class="lm-st bad">🔒 ' + T("防盗冻结禁退") + '</span>' + (blk.kind === "stolen" ? ('<button type="button" class="lm-mini-btn" data-opsafe="' + esc(e.user) + '"' + (busy ? " disabled" : "") + '>✅ ' + T("登记新退款地址") + "</button>") : ""))) +
                "</div>" +
              "</div>";
            }
            return '<div class="lm-pay-row lm-mt8">' +
              '<span><b>' + esc(e.amtNum) + " " + esc(e.tokenSym) + '</b> · <a class="mono" href="#/scan/' + esc(e.user) + '" target="_blank" rel="noopener">' + esc(A.short(e.user)) + '</a> <small class="muted">(' + esc(e.batchId) + (e.refundReqAt ? " · " + fmtDateTime(e.refundReqAt) : "") + ")" + depLink + "</small></span>" +
              '<div class="lm-rf-btns">' +
                '<button type="button" class="lm-mini-btn" data-ophold="' + esc(e.id) + '"' + (busy ? " disabled" : "") + '>⏸ ' + T("标争议") + "</button>" +
                '<button type="button" class="lm-mini-btn bad" data-opbl="' + esc(e.user) + '"' + (busy ? " disabled" : "") + '>🚫 ' + T("拉黑") + "</button>" +
                (canAdmCan ? ('<button type="button" class="lm-mini-btn" data-opcanrefund="' + esc(e.id) + '"' + (busy ? " disabled" : "") + '>✅ ' + T("撤销退款") + "</button>") : "") +
                '<button type="button" class="lm-mini-btn hi" data-oprefund="' + esc(e.id) + '"' + (busy ? " disabled" : "") + '>🛡️ ' + T("链上核验并退回") + "</button>" +
              "</div>" +
            "</div>";
          }).join("") +
          (pendSorted.length > pendVisLimit
            ? ('<div class="lm-mt8"><button type="button" class="lm-mini-btn" id="lm-rf-more">📋 展开其余 ' + (pendSorted.length - pendVisLimit) + " 笔待退明细（共 " + pendSorted.length + " 笔）</button></div>")
            : (pendRfShowAll && pendSorted.length > 12 ? '<div class="lm-mt8"><button type="button" class="lm-mini-btn" id="lm-rf-more">收起待退列表</button></div>' : "")) +
        "</div>"
      : "";
    var showCreate = createOpen || (!needBind && opens2.length === 0);
    var nbDaysNum = Math.max(0.1, Number(newCountdownDays) || 2);
    var nbProcNum = Math.max(0, Number(newProcessDays));
    if (!isFinite(nbProcNum)) nbProcNum = 1;
    var estCloseMs = Date.now() + Math.round(nbDaysNum * 86400e3);
    var estLaunchMs = estCloseMs + Math.round(nbProcNum * 86400e3);
    var createForm = showCreate
      ? '<div class="lm-adv">' +
          '<div class="lm-sides">' +
            '<button type="button" class="lm-side' + (newPoolId === "lgns" ? " on" : "") + '" data-newpool="lgns"><b>AiLGNS / LGNS</b><small>' + T("🔥 优先热门") + "</small></button>" +
            '<button type="button" class="lm-side' + (newPoolId === "glgns" ? " on" : "") + '" data-newpool="glgns"><b>AiLGNS / gLGNS</b><small>' + T("高年化次优先") + "</small></button>" +
          "</div>" +
          '<div class="lm-fgrid lm-mt8">' +
            '<label><span>' + T("拼车倒计时（天 · 默认 2 天收单 + 1 天处理期 = 3 天一期）") + '</span>' +
              '<div class="lm-presets">' +
                ["1", "2", "3", "5"].map(function (v) { return '<button type="button" class="lm-mini-btn' + (String(newCountdownDays) === v ? " on" : "") + '" data-newdays="' + v + '">' + v + " 天</button>"; }).join("") +
              '</div><input id="lm-nb-days" type="text" inputmode="decimal" value="' + esc(newCountdownDays) + '">' +
              '<small class="muted">预计 <b>' + fmtDateTime(estCloseMs) + "</b> 截止收单 → <b>" + nbProcNum + " 天处理期</b>（对账 & 退回）→ 预计 <b>" + fmtDateTime(estLaunchMs) + "</b> 统一发车。</small>" +
            "</label>" +
            '<div class="lm-frow2">' +
              '<label><span>' + T("发车前处理期（天 · 受理退款）") + '</span><input id="lm-nb-pdays" type="text" inputmode="decimal" value="' + esc(newProcessDays) + '"></label>' +
              '<label><span>' + T("最少锁定期（天）") + '</span><input id="lm-nb-lock" type="text" inputmode="numeric" value="' + esc(cfg.lockDays || 30) + '"></label>' +
            "</div>" +
            '<label><span>' + T("每几天结息（天）") + '</span><input id="lm-nb-settle" type="text" inputmode="numeric" value="' + esc(cfg.settleEveryDays || 3) + '"></label>' +
            '<button type="button" class="en-go" id="lm-nb-go"' + (busy || needBind ? " disabled" : "") + '>🚀 ' + T("创建新期（2 天拼车 + 1 天处理期）") + "</button>" +
          "</div>" +
        "</div>"
      : "";

    var openBatchCards = opens2.map(function (bt) {
      var qEntries = allE.filter(function (e) { return e.batchId === bt.id && e.status === "queued"; });
      var freeAil = vc ? Math.max(0, vc.ailBal - allE.filter(function (e) { return (e.status === "queued" || e.status === "refund_requested") && e.side === "ail"; }).reduce(function (s, e) { return s + (Number(e.amtNum) || 0); }, 0)) : 0;
      var deficitAil = Math.max(0, (bt.tokBQueuedAilEq || 0) - (bt.ailQueuedNum || 0));
      var suggestAil = deficitAil > 0.0001 ? Math.min(freeAil, deficitAil) : freeAil;
      var fillBar = (freeAil > 0.0001)
        ? '<div class="lm-topup lm-mt8">' +
            '<input id="lm-vfill-' + esc(bt.id) + '" type="text" inputmode="decimal" value="' + esc(suggestAil > 0 ? suggestAil.toFixed(4).replace(/\.?0+$/, "") : "") + '" placeholder="专户余 ' + fmtNum(freeAil, 4) + ' AiLGNS">' +
            '<button type="button" class="lm-mini-btn" data-vfill="' + esc(bt.id) + '">🏦 ' + T("用专户 AiLGNS 计入左端") + "</button>" +
          "</div>"
        : "";
      var qLim = Number(qListOpen[bt.id]) || 0;
      var qListHtml = qEntries.length
        ? '<div class="lm-mt8">' +
            '<button type="button" class="lm-mini-btn" data-qtoggle="' + esc(bt.id) + '">📋 ' + (qLim > 0 ? T("收起本期已拼名单") : (T("展开查看本期已拼名单（") + qEntries.length + T(" 笔）"))) + "</button>" +
            (qLim > 0
              ? (qEntries.slice(0, qLim).map(function (e) {
                  var blkQ = blockedInfoOf(e.user);
                  return '<div class="lm-pay-row' + (blkQ ? " blocked" : "") + ' lm-mt8"><span>' + (blkQ ? '<span class="lm-bl-tag">🚨 ' + T("被盗黑名单") + "</span> " : "") + '<b>' + esc(e.amtNum) + " " + esc(e.tokenSym) + '</b> · <a class="mono" href="#/scan/' + esc(e.user) + '" target="_blank" rel="noopener">' + esc(A.short(e.user)) + '</a>' + (e.rolledFrom ? (' <em class="lm-roll-tag">⏭️ ' + T("顺延") + "</em>") : "") + '</span>' +
                    (e.depositTx !== "vault-balance"
                      ? (blkQ
                          ? '<span class="lm-st bad">🔒 ' + T("已冻结") + "</span>"
                          : '<div class="lm-rf-btns"><button type="button" class="lm-mini-btn bad" data-opbl="' + esc(e.user) + '">🚫 ' + T("拉黑") + '</button><button type="button" class="lm-mini-btn" data-oprefund="' + esc(e.id) + '">🛡️ ' + T("核验退回") + "</button></div>")
                      : '<button type="button" class="lm-mini-btn" data-vunfill="' + esc(e.id) + '">↩️ ' + T("撤回余额") + "</button>") +
                  "</div>";
                }).join("") +
                (qEntries.length > qLim
                  ? ('<div class="lm-mt8"><button type="button" class="lm-mini-btn" data-qmore="' + esc(bt.id) + '">加载更多（已显示 ' + qLim + " / " + qEntries.length + " 笔）</button></div>")
                  : ""))
              : "") +
          "</div>"
        : "";

      var bDec = bt.tokBDec || 18;
      var isExpB = isBatchExpired(bt), inProcB = isBatchProcessing(bt), closeAtB = batchCloseAt(bt), launchAtB = batchLaunchAt(bt), leftB = closeAtB - Date.now();
      var refundWarnB = (bt.refundReqCount || 0) > 0
        ? '<div class="lm-launch-prev warn">↩️ 本期有 <b>' + bt.refundReqCount + "</b> 笔发车前退款申请待打款（发车会自动跳过这些份额，建议先在上方清单原路退清）。</div>"
        : "";
      var matchPreview = bt.readyToLaunch
        ? (bt.excessSide
            ? ('<div class="lm-launch-prev warn">⚡ <b>有多少配多少：</b>当前可配平 <b>' + fmtNum(bt.matchableAilEq, 4) + " AiLGNS + " + fmtNum(bt.matchableTokBNum, bDec === 9 ? 0 : 4) + " " + esc(bt.tokBSym) + "</b>（合 ≈$" + fmtNum(bt.matchableTotalDai, 0) + "）；多余的 <b>" + fmtNum(bt.excessAmt, bt.excessSide === "ail" ? 4 : (bDec === 9 ? 0 : 4)) + " " + (bt.excessSide === "ail" ? "AiLGNS" : esc(bt.tokBSym)) + "</b> 将按先到先得自动滚入下期队首。</div>")
            : ('<div class="lm-launch-prev ok">✅ <b>双边已配平：</b>将用 <b>' + fmtNum(bt.matchableAilEq, 4) + " AiLGNS + " + fmtNum(bt.matchableTokBNum, bDec === 9 ? 0 : 4) + " " + esc(bt.tokBSym) + "</b>（合 ≈$" + fmtNum(bt.matchableTotalDai, 0) + "）全额发车。</div>"))
        : "";
      var launchBtnTxt = bt.readyToLaunch
        ? (inProcB
            ? ("🚀 处理期中 · 按 " + fmtNum(bt.matchableAilEq, 2) + " AiLGNS 提前/统一发车")
            : isExpB
              ? ("🚀 发车中 · 按 " + fmtNum(bt.matchableAilEq, 2) + " AiLGNS 统一发车")
              : bt.excessSide
                ? ("🚀 有多少配多少 · 按 " + fmtNum(bt.matchableAilEq, 2) + " AiLGNS 提前发车（多余滚下期）")
                : ("🚀 双边已配平 · 按 " + fmtNum(bt.matchableAilEq, 2) + " AiLGNS 一键发车"))
        : ("🚀 " + T("双边各满 $55 后即可一键发车"));
      var cdOpsBar =
        '<div class="lm-cd-ops lm-mt8">' +
          '<button type="button" class="lm-mini-btn" data-opcd="' + esc(bt.id) + '" data-days="3"' + (busy ? " disabled" : "") + ">⏱ 重设 3 天</button>" +
          '<button type="button" class="lm-mini-btn" data-opcd="' + esc(bt.id) + '" data-add="1"' + (busy ? " disabled" : "") + ">⏱ +1 天</button>" +
          '<button type="button" class="lm-mini-btn' + (bt.ailOnly ? " hi" : "") + '" data-opcd="' + esc(bt.id) + '" data-ailonly="' + (bt.ailOnly ? "0" : "1") + '"' + (busy ? " disabled" : "") + ">" + (bt.ailOnly ? "🔓 恢复收对手币" : "🔒 仅收 AiLGNS") + "</button>" +
          (!isExpB ? ('<button type="button" class="lm-mini-btn" data-opcd="' + esc(bt.id) + '" data-close="1"' + (busy ? " disabled" : "") + ">🛠️ 立即进处理期</button>") : "") +
          (inProcB ? ('<button type="button" class="lm-mini-btn hi" data-opcd="' + esc(bt.id) + '" data-endproc="1"' + (busy ? " disabled" : "") + ">🚀 结束倒计时→发车中</button>") : "") +
        "</div>";
      var headStatus = (bt.ailOnly ? '<span class="lm-st ok">🔥 仅收 AiLGNS</span> ' : "") + (inProcB
        ? ('<span class="lm-st warn">🛠️ 处理期剩余 <b data-lm-cd="' + launchAtB + '" data-nolang>' + fmtCountdown(launchAtB - Date.now()) + "</b></span>")
        : isExpB
          ? '<span class="lm-st ok">🚀 发车中 · 请发车</span>'
          : ('<span class="lm-st ok">⏳ 收单剩余 <b data-lm-cd="' + closeAtB + '" data-nolang>' + fmtCountdown(leftB) + "</b></span>"));

      return '<div class="en-pos">' +
        '<div class="en-pos-h"><b>🚗 ' + esc(batchLabel(bt)) + "</b>" + headStatus + "</div>" +
        progressBarHtml(bt) +
        cdOpsBar +
        fillBar +
        refundWarnB +
        matchPreview +
        qListHtml +
        '<div class="lm-act-row lm-mt8">' +
          '<button type="button" class="en-go" data-oplaunch="' + esc(bt.id) + '"' + (busy || !bt.readyToLaunch ? " disabled" : "") + ">" + launchBtnTxt + "</button>" +
          (!qEntries.length && !(bt.refundReqCount > 0) ? '<button type="button" class="lm-mini-btn" data-opclose="' + esc(bt.id) + '">关闭空期</button>' : "") +
        "</div>" +
        (bt.readyToLaunch
          ? '<details class="lm-fold lm-mt8"><summary>🔧 ' + T("若已在官方页手动加池并质押：点此贴质押交易号登记起息") + "</summary>" +
              '<div class="lm-manual-st lm-mt8"><input id="lm-ml-' + esc(bt.id) + '" type="text" placeholder="粘贴官方 Gauge 质押交易号 0x..."><button type="button" class="lm-mini-btn" data-opml="' + esc(bt.id) + '">' + T("核验起息") + "</button></div>" +
            "</details>"
          : "") +
      "</div>";
    }).join("");

    var batchMgmtCard =
      '<div class="lm-adm-sec">' +
        '<div class="en-sec-h"><b>🚗 ' + T("期次管理（2 天倒计时 + 1 天处理期 · 3 天一期）") + '</b><div class="lm-vh-r"><button type="button" class="lm-mini-btn" id="lm-auto-match"' + (busy ? " disabled" : "") + ">⚡ 一键跨池自动撮合</button><button type=\"button\" class=\"lm-mini-btn\" id=\"lm-tog-create\">" + (showCreate ? "收起" : "➕ 开新一期") + "</button></div></div>" +
        disputeHoldCard + pendRefundCard + createForm + openBatchCards +
      "</div>";

    // 3) 每 3 天统一操作日（收息 541 分红 + 顺手处理本轮到期撤出）
    var pendTotal = vc ? ((vc.pendGlgns || 0) + (vc.pendLgns || 0)) : 0;
    var smartBtn = "";
    if (!vc) {
      smartBtn = '<p class="muted en-sm">' + T("绑定专户后自动检测收益与涡轮状态。") + "</p>";
    } else if (vaultLocks && vaultLocks.readyIds.length) {
      smartBtn = '<button type="button" class="en-go sub" id="lm-op-unlock"' + (busy ? " disabled" : "") + '>🎉 ' + T("一键解锁") + " " + fmtBig(vaultLocks.readyAmt, 18, 5) + " AiLGNS " + T("并自动 541 分账") + "</button>";
    } else if (vaultLocks && vaultLocks.waitAmt > 0n && vaultLocks.quote) {
      smartBtn = '<button type="button" class="en-go" id="lm-op-act"' + (busy ? " disabled" : "") + '>🌀 ' + T("一键垫付") + " " + fmtBig(vaultLocks.quote.total, 18, 2) + " DAI " + T("激活涡轮") + "</button>";
    } else if (vc.pendGlgns > 0 || vc.pendLgns > 0) {
      smartBtn = '<div class="lm-act-row">' +
        (vc.pendGlgns > 0 ? '<button type="button" class="en-un-btn" data-opclaim="glgns"' + (busy ? " disabled" : "") + '>🌾 ' + T("领取 gLGNS 池收益") + " (" + fmtNum(vc.pendGlgns, 4) + ")</button>" : "") +
        (vc.pendLgns > 0 ? '<button type="button" class="en-un-btn" data-opclaim="lgns"' + (busy ? " disabled" : "") + '>🌾 ' + T("领取 LGNS 池收益") + " (" + fmtNum(vc.pendLgns, 4) + ")</button>" : "") +
      "</div>";
    } else if (vaultLocks && vaultLocks.lockedCount > 0) {
      smartBtn = '<p class="muted en-sm">⏳ ' + T("涡轮锁仓中") + "（" + fmtBig(vaultLocks.lockedAmt, 18, 5) + " AiLGNS），" + T("满 24h 后自动出现「一键 541 分账」按钮。") + "</p>";
    } else {
      smartBtn = '<p class="muted en-sm">' + T("发车生息后，每 3 天来点这里 1 次即可完成收割、涡轮与 541 分账。") + "</p>";
    }

    var exitBatches = activeBatches().filter(function (b) { return b.exitReqCount > 0 && b.exitPlan; });
    var exitSection = exitBatches.length
      ? '<div class="lm-mt8">' + exitBatches.map(function (bt) {
          return '<div class="en-pos">' +
            '<div class="en-pos-h"><b>🔓 ' + esc(batchLabel(bt)) + " · " + T("本轮到期撤出") + '</b><span class="lm-st warn">' + bt.exitReqCount + " " + T("人申请") + "</span></div>" +
            '<div class="en-pos-sub">' + T("本次仅撤出池子的") + " <b>" + bt.exitPlan.exitPct + "% LP</b>，" + (bt.exitPlan.fullExit ? T("本期全员撤清") : T("其余份额继续留池生息（0 POL 损耗）")) + "</div>" +
            '<button type="button" class="en-un-btn" data-opbexit="' + esc(bt.id) + '"' + (busy ? " disabled" : "") + '>🔓 ' + T("一键只撤这") + " " + bt.exitPlan.exitPct + "% LP " + T("并 0 税拆回双币") + "</button>" +
          "</div>";
        }).join("") + "</div>"
      : "";

    var actSummary = activeBatches().length
      ? '<div class="lm-mt8">' + activeBatches().map(function (b) {
          var due = b.nextSettleAt && Date.now() >= b.nextSettleAt;
          return '<div class="lm-pay-row"><span>🟢 <b>' + esc(batchLabel(b)) + '</b> · ' + b.activeCount + " 份生息中</span><span class=\"" + (due ? "warn" : "muted") + '">' + (due ? "⏰ 已到 3 天结算日" : "下次结算 " + fmtDay(b.nextSettleAt)) + "</span></div>";
        }).join("") + "</div>"
      : "";

    var harvCard =
      '<div class="lm-adm-sec">' +
        '<div class="en-sec-h"><b>🌾 ' + T("每 3 天统一日（收息 541 分红 + 到期撤出）") + '</b><span class="muted">' + T("平台已分") + " " + fmtNum(pa.earned, 4) + " AiLGNS</span></div>" +
        (vc ? '<div class="lm-sum-grid">' +
          '<div><span>' + T("池子待领") + '</span><b>' + fmtNum(pendTotal, 5) + " AiLGNS</b></div>" +
          '<div><span>' + T("涡轮待激活") + '</span><b>' + fmtNum(vc.turbClaimed, 4) + " AiLGNS</b></div>" +
          '<div><span>' + T("到期可分账") + '</span><b class="ok">' + (vaultLocks ? fmtBig(vaultLocks.readyAmt, 18, 5) : "0") + " AiLGNS</b></div>" +
        "</div>" : "") +
        smartBtn + exitSection + actSummary +
        '<details class="lm-fold lm-mt8"><summary>🔧 ' + T("高级：手动粘贴解锁交易号补录分账") + "</summary>" +
          '<div class="lm-manual-st">' +
            '<input id="lm-settle-tx" type="text" placeholder="' + T("粘贴解锁交易号 0x...") + '">' +
            '<select id="lm-settle-pool"><option value="all">' + T("全部活跃池") + '</option><option value="glgns">AiLGNS/gLGNS</option><option value="lgns">AiLGNS/LGNS</option></select>' +
            '<button type="button" class="en-un-btn ghost" id="lm-settle-go"' + (busy ? " disabled" : "") + ">" + T("核验分账") + "</button>" +
          "</div>" +
        "</details>" +
      "</div>";

    // 4) 待打款队列（分红 + 撤回原单币）
    var payCard =
      '<div class="lm-adm-sec">' +
        '<div class="en-sec-h"><b>💸 ' + T("待打款队列（分红 + 撤回原单币）") + '</b><span class="muted">' + pendPay.length + " " + T("笔") + "</span></div>" +
        (pendPay.length ? pendPay.map(function (py) {
          var isSelfVault = low(py.to) === low(cfg.vault);
          var blkP = !isSelfVault ? blockedInfoOf(py.to) : null;
          return '<div class="en-pos' + (blkP ? " blocked" : "") + '">' +
            '<div class="en-pos-h"><b>' + (py.kind === "reward" ? "💰 分红" : "🔓 退回本金") + " · " + esc(py.amt) + " " + esc(py.tokenSym) + '</b><a class="mono" href="#/scan/' + esc(py.to) + '" target="_blank" rel="noopener">' + esc(A.short(py.to)) + "</a></div>" +
            (blkP ? ('<div class="lm-m-note bad lm-mt8">🚨 <b>' + T("被盗黑名单 · 严禁打款给黑客：") + "</b>" + esc(blkP.reason) + "</div>") : "") +
            (py.note ? '<div class="en-pos-sub">' + esc(py.note) + "</div>" : "") +
            '<div class="lm-act-row">' +
              (isSelfVault
                ? '<button type="button" class="en-un-btn" data-opkeep="' + esc(py.id) + '"' + (busy ? " disabled" : "") + '>✅ ' + T("已在专户，直接核销（可进下期）") + "</button>"
                : blkP
                  ? '<span class="lm-st bad">🔒 ' + T("防盗已冻结 · 禁止打款") + "</span>"
                  : '<button type="button" class="en-un-btn" data-oppay="' + esc(py.id) + '"' + (busy ? " disabled" : "") + '>💸 ' + T("一键打款") + " " + esc(py.amt) + " " + esc(py.tokenSym) + '</button><button type="button" class="lm-mini-btn bad" data-opbl="' + esc(py.to) + '"' + (busy ? " disabled" : "") + '>🚫 ' + T("拉黑") + "</button>") +
            "</div>" +
          "</div>";
        }).join("") : '<p class="muted en-sm">✅ ' + T("暂无待打款单。") + "</p>") +
      "</div>";

    // 5) 🛡️ 被盗地址防盗黑名单（防止向被盗钱包或黑客退款/打款）
    var blCard =
      '<div class="lm-adm-sec lm-bl-card" id="lm-bl-card">' +
        '<div class="en-sec-h"><b>🛡️ ' + T("被盗地址黑名单（防退款给黑客）") + '</b><span class="lm-st bad">' + blList.length + " " + T("个已冻结") + "</span></div>" +
        '<p class="muted en-sm">' + T("凡被盗/私钥泄露/植入恶意 EIP-7702 扫币合约的钱包，拉入后前后端将双重硬拦截：禁止发车前原路退款、禁止客户撤销/领取/撤出、禁止打款分红与本金，防止资产秒落黑客手中。") + "</p>" +
        '<div class="lm-fgrid lm-mt8">' +
          '<label><span>' + T("新增拉黑钱包地址（0x...）") + '</span><input id="lm-bl-addr" type="text" class="mono" placeholder="0x..."></label>' +
          '<div class="lm-frow2">' +
            '<label><span>' + T("类型") + '</span><select id="lm-bl-kind"><option value="stolen">🚨 ' + T("被盗受害钱包（禁退防扫）") + '</option><option value="hacker">☠️ ' + T("涉嫌盗号黑客地址") + "</option></select></label>" +
            '<label><span>' + T("工单号（选填）") + '</span><input id="lm-bl-ticket" type="text" placeholder="如 758"></label>' +
          "</div>" +
          '<label><span>' + T("拉黑原因") + '</span><input id="lm-bl-reason" type="text" placeholder="' + T("如：钱包被盗，资产被黑客秒转，防盗冻结禁止退款") + '"></label>' +
          '<div class="lm-act-row"><button type="button" class="en-go bad" id="lm-bl-add"' + (busy ? " disabled" : "") + '>🚫 ' + T("立即拉黑并冻结退款") + "</button></div>" +
        "</div>" +
        '<div class="lm-bl-list lm-mt8">' +
          (blList.length ? blList.map(function (it) {
            var kTag = it.kind === "hacker" ? ("☠️ " + T("黑客地址")) : ("🚨 " + T("被盗钱包"));
            var sTag = it.source === "static" ? ("🔒 " + T("代码内置永久")) : it.source === "both" ? ("🔒 " + T("永久+动态")) : ("⚡ " + T("动态拉黑"));
            var hitHtml = (it.pendRefundCount > 0 || it.pendPayoutCount > 0)
              ? '<div class="lm-bl-hit">🛡️ ' + T("正在拦住") + " " + (it.pendRefundCount > 0 ? (it.pendRefundCount + " " + T("笔待退") + (it.pendRefundSummary ? ("（" + esc(it.pendRefundSummary) + "）") : "")) : "") + (it.pendPayoutCount > 0 ? (" · " + it.pendPayoutCount + " " + T("笔待打款")) : "") + "</div>"
              : (it.liveEntryCount > 0 ? ('<div class="lm-bl-hit soft">🔒 ' + T("名下有") + " " + it.liveEntryCount + " " + T("笔在途份额已保护") + "</div>") : "");
            var safeHtml = (it.kind === "stolen" && it.safeRefundTo)
              ? '<div class="lm-bl-safe">✅ <b>' + T("已核实改派安全新退款地址") + (it.safeRefundTicket ? ("（工单 #" + esc(it.safeRefundTicket) + "）") : "") + '：</b><a class="mono" href="#/scan/' + esc(it.safeRefundTo) + '" target="_blank" rel="noopener">' + esc(it.safeRefundTo) + ' ↗</a> <button type="button" class="lm-mini-btn" data-ail-cp="' + esc(it.safeRefundTo) + '"><span>📋 ' + T("复制新地址") + "</span></button></div>"
              : "";
            return '<div class="lm-bl-item">' +
              '<div class="lm-bl-top">' +
                '<div class="lm-bl-l"><span class="lm-bl-tag' + (it.kind === "hacker" ? " hk" : "") + '">' + kTag + '</span><span class="lm-bl-src">' + sTag + "</span>" + (it.ticketId ? ('<span class="lm-bl-src">#' + esc(it.ticketId) + "</span>") : "") + (it.safeRefundTicket ? ('<span class="lm-bl-src ok">✅ #' + esc(it.safeRefundTicket) + " " + T("已登新地址") + "</span>") : "") + "</div>" +
                '<div class="lm-rf-btns">' +
                  (it.kind === "stolen" ? ('<button type="button" class="lm-mini-btn hi" data-opsafe="' + esc(it.addr) + '"' + (busy ? " disabled" : "") + '>✏️ ' + (it.safeRefundTo ? T("改新地址") : T("登新退款地址")) + "</button>") : "") +
                  '<button type="button" class="lm-mini-btn" data-ail-cp="' + esc(it.addr) + '"><span>📋 ' + T("复制") + "</span></button>" +
                  ((it.source === "dynamic" || it.source === "both") ? ('<button type="button" class="lm-mini-btn" data-opunbl="' + esc(it.addr) + '"' + (busy ? " disabled" : "") + '>🔓 ' + T("解除动态") + "</button>") : "") +
                "</div>" +
              "</div>" +
              '<div class="lm-bl-addr"><a class="mono" href="#/scan/' + esc(it.addr) + '" target="_blank" rel="noopener">' + esc(it.addr) + " ↗</a></div>" +
              hitHtml +
              safeHtml +
              '<div class="lm-bl-why">' + esc(it.reason || "") + "</div>" +
            "</div>";
          }).join("") : '<p class="muted en-sm">' + T("暂无黑名单地址。") + "</p>") +
        "</div>" +
      "</div>";

    body.innerHTML = vaultCard + batchMgmtCard + harvCard + payCard + blCard;
  }

  function renderSettleList() {
    var list = (apiData && apiData.settles) || [];
    if (!list.length) return "";
    var rows = list.slice(0, 12).map(function (st) {
      return '<div class="lm-st-row">' +
        '<div><b>' + fmtDateTime(st.at) + '</b><small>' + (st.poolId === "glgns" ? "AiLGNS/gLGNS" : st.poolId === "lgns" ? "AiLGNS/LGNS" : T("全部活跃池")) + " · " + (st.entryCount || st.posCount || 0) + " " + T("份") + "</small></div>" +
        '<div class="lm-st-r"><b>' + T("净分") + " " + fmtNum(st.netAil, 4) + ' AiLGNS</b><small>' + T("毛") + " " + fmtNum(st.grossAil, 4) + " · " + T("扣涡轮") + " " + (st.recoupBps / 100).toFixed(1) + '% · <a href="#/scan/' + esc(st.unlockTx) + '">' + T("查链上") + "</a></small></div>" +
      "</div>";
    }).join("");
    return '<div class="lm-settles"><div class="en-sec-h"><b>📢 ' + T("历期 541 分账公示") + "</b></div>" + rows + "</div>";
  }

  function paintAll() { paintHero(); paintTabs(); paintBody(); wire(); ensureCountdownTimer(); }

  function wire() {
    var root = document.getElementById("lm-root"); if (!root) return;
    var doConn = function () {
      try { K().useMarket("ailgns"); } catch (e) {}
      K().connect().then(function (a) { account = low(a); return refreshAll(); }, function (e) { say(K().niceError(e), "bad"); });
    };
    var c1 = document.getElementById("lm-conn"), c2 = document.getElementById("lm-conn2"), rf = document.getElementById("lm-ref");
    if (c1) c1.onclick = doConn;
    if (c2) c2.onclick = doConn;
    if (rf) rf.onclick = function () { refreshAll(); };

    Array.prototype.forEach.call(root.querySelectorAll("[data-lmtab]"), function (b) {
      b.onclick = function () { tab = b.getAttribute("data-lmtab"); say("", ""); paintAll(); };
    });
    Array.prototype.forEach.call(root.querySelectorAll("[data-lmcoin]"), function (b) {
      b.onclick = function () { if (b.disabled) return; pickCoin(b.getAttribute("data-lmcoin")); amtStr = ""; say("", ""); paintAll(); };
    });
    Array.prototype.forEach.call(root.querySelectorAll("[data-lmbt]"), function (b) {
      b.onclick = function () { if (b.disabled) return; selBatchId = b.getAttribute("data-lmbt"); amtStr = ""; say("", ""); paintAll(); };
    });

    var inp = document.getElementById("lm-amt");
    if (inp) inp.oninput = function () { amtStr = inp.value; paintBody(); wire(); var n = document.getElementById("lm-amt"); if (n) { n.focus(); try { n.setSelectionRange(n.value.length, n.value.length); } catch (e) {} } };
    var capBtn = document.getElementById("lm-cap-fill");
    if (capBtn) capBtn.onclick = function () { amtStr = capBtn.getAttribute("data-cap") || ""; paintBody(); wire(); };

    Array.prototype.forEach.call(root.querySelectorAll("[data-lmpct]"), function (b) {
      b.onclick = function () {
        var bt = curBatch(); if (!bt) return;
        var q = batchSideQuota(bt, selSide);
        if (q.isFull) return;
        var sm = q.sm, bal = userBals[sm.balKey] || 0n, cdp = capDpOf(sm);
        if (bal <= 0n) return;
        var k = b.getAttribute("data-lmpct");
        var pctW = (k === "100" || k === "fill") ? bal : (bal * BigInt(Number(k)) / 100n);
        if (!q.unlimited && q.remTokW > 0n && pctW > q.remTokW) pctW = q.remTokW;
        if (pctW > 0n) {
          amtStr = floorStr(pctW, sm.dec, cdp);
          paintBody(); wire();
        }
      };
    });

    var jb = document.getElementById("lm-join");
    if (jb) jb.onclick = function () { if (!account) doConn(); else doJoin(); };
    var gc = document.getElementById("lm-go-create");
    if (gc) gc.onclick = function () { if (!effectiveAdmin()) return; tab = "admin"; createOpen = true; paintAll(); };
    var cm = document.getElementById("lm-claim-me");
    if (cm) cm.onclick = function () { doRequestClaim((apiData && apiData.mySummary && apiData.mySummary.claimableAil) || 0); };
    var rm = document.getElementById("lm-reinvest-me");
    if (rm) rm.onclick = function () { doReinvestClaim((apiData && apiData.mySummary && apiData.mySummary.claimableAil) || 0); };
    var smBtn1 = document.getElementById("lm-sync-me"); if (smBtn1) smBtn1.onclick = doSyncMyTransfers;
    var smBtn2 = document.getElementById("lm-sync-me2"); if (smBtn2) smBtn2.onclick = doSyncMyTransfers;
    Array.prototype.forEach.call(root.querySelectorAll("[data-lmhd]"), function (b) {
      b.onclick = function () { estDays = Number(b.getAttribute("data-lmhd")) || 365; paintBody(); wire(); };
    });
    Array.prototype.forEach.call(root.querySelectorAll("[data-lmgo]"), function (b) {
      b.onclick = function () { tab = "match"; pickCoin(b.getAttribute("data-lmgo")); amtStr = ""; paintAll(); };
    });

    Array.prototype.forEach.call(root.querySelectorAll("[data-reqexit]"), function (b) {
      b.onclick = function () { doExitToggle(b.getAttribute("data-reqexit"), false); };
    });
    Array.prototype.forEach.call(root.querySelectorAll("[data-canexit]"), function (b) {
      b.onclick = function () { doExitToggle(b.getAttribute("data-canexit"), true); };
    });
    Array.prototype.forEach.call(root.querySelectorAll("[data-reqrefund]"), function (b) {
      b.onclick = function () { openCustRefundModal(b.getAttribute("data-reqrefund"), false); };
    });
    Array.prototype.forEach.call(root.querySelectorAll("[data-canrefund]"), function (b) {
      b.onclick = function () { openCustRefundModal(b.getAttribute("data-canrefund"), true); };
    });
    Array.prototype.forEach.call(root.querySelectorAll("[data-lmgomine]"), function (b) {
      b.onclick = function () { tab = "mine"; say("", ""); paintAll(); };
    });

    // 工作台按钮
    var cs = document.getElementById("lm-cfg-save"); if (cs) cs.onclick = doSaveConfig;
    var ct = document.getElementById("lm-cfg-tog"); if (ct) ct.onclick = function () { cfgEditOpen = !cfgEditOpen; paintBody(); wire(); };
    var cc = document.getElementById("lm-cfg-cancel"); if (cc) cc.onclick = function () { cfgEditOpen = false; paintBody(); wire(); };
    var fw = document.getElementById("lm-fill-wal");
    if (fw) fw.onclick = function () {
      var fill = function (a) { var el = document.getElementById("lm-cfg-vault"); if (el && a) el.value = a; };
      if (account) fill(account);
      else { try { K().useMarket("ailgns"); } catch (e) {} K().connect().then(function (a) { account = low(a); fill(account); paintHero(); wire(); }, function (e) { say(K().niceError(e), "bad"); }); }
    };
    var dd = document.getElementById("lm-det-dom");
    if (dd) dd.onclick = function () {
      var v = ((document.getElementById("lm-cfg-vault") || {}).value || (apiData && apiData.cfg && apiData.cfg.vault) || "").trim();
      if (!/^0x[0-9a-fA-F]{40}$/.test(v)) { say(T("请先填入正确的 0x 专户地址"), "bad"); return; }
      say(T("正在链上读取该专户的主域名…"), "");
      (A.verifyVaultDomain ? A.verifyVaultDomain(v, "") : Promise.resolve(null)).then(function (r) {
        if (r && r.domain) {
          var el = document.getElementById("lm-cfg-domain");
          if (el) el.value = r.domain;
          say(r.ok ? ("✅ " + T("检测到专户链上主域名：") + r.domain + "（" + T("点击「保存修改」即可永久锁定双核验") + "）") : ("⚠️ " + (r.reason || "")), r.ok ? "ok" : "bad");
        } else {
          say(T("该专户暂未设置 .ailgns 主域名；用专户钱包到「域名」页注册并设为「主名字」后再点此自动检测。"), "bad");
        }
      });
    };
    var tc = document.getElementById("lm-tog-create"); if (tc) tc.onclick = function () { createOpen = !createOpen; paintBody(); wire(); };
    Array.prototype.forEach.call(root.querySelectorAll("[data-newpool]"), function (b) {
      b.onclick = function () { newPoolId = b.getAttribute("data-newpool"); paintBody(); wire(); };
    });
    Array.prototype.forEach.call(root.querySelectorAll("[data-newdays]"), function (b) {
      b.onclick = function () { newCountdownDays = b.getAttribute("data-newdays"); var el = document.getElementById("lm-nb-days"); if (el) el.value = newCountdownDays; paintBody(); wire(); };
    });
    var nbInp = document.getElementById("lm-nb-days");
    if (nbInp) nbInp.oninput = function () { newCountdownDays = nbInp.value; paintBody(); wire(); var n = document.getElementById("lm-nb-days"); if (n) { n.focus(); try { n.setSelectionRange(n.value.length, n.value.length); } catch (e) {} } };
    var nbpInp = document.getElementById("lm-nb-pdays");
    if (nbpInp) nbpInp.oninput = function () { newProcessDays = nbpInp.value; paintBody(); wire(); var n = document.getElementById("lm-nb-pdays"); if (n) { n.focus(); try { n.setSelectionRange(n.value.length, n.value.length); } catch (e) {} } };
    var nb = document.getElementById("lm-nb-go"); if (nb) nb.onclick = opCreateBatch;
    Array.prototype.forEach.call(root.querySelectorAll("[data-opcd]"), function (b) {
      b.onclick = function () {
        var id = b.getAttribute("data-opcd");
        var daysAttr = b.getAttribute("data-days");
        var addAttr = b.getAttribute("data-add");
        var closeAttr = b.getAttribute("data-close");
        var endProcAttr = b.getAttribute("data-endproc");
        var ailOnlyAttr = b.getAttribute("data-ailonly");
        opSetBatchCountdown(id, endProcAttr ? { finishProcessNow: true } : ailOnlyAttr !== null ? { ailOnly: ailOnlyAttr === "1" } : closeAttr ? { closeNow: true } : addAttr ? { addDays: Number(addAttr) } : { countdownDays: Number(daysAttr) });
      };
    });

    var allB = batches(), allE = (apiData && apiData.allEntries) || [], allPay = (apiData && apiData.allPayouts) || [];
    Array.prototype.forEach.call(root.querySelectorAll("[data-vfill]"), function (b) {
      b.onclick = function () { var id = b.getAttribute("data-vfill"); opVaultFillSide(id, "ail", "lm-vfill-" + id); };
    });
    Array.prototype.forEach.call(root.querySelectorAll("[data-vunfill]"), function (b) {
      b.onclick = function () { opVaultUnfill(b.getAttribute("data-vunfill")); };
    });
    var amBtn = document.getElementById("lm-auto-match"); if (amBtn) amBtn.onclick = opAutoMatchVault;
    var svBtn = document.getElementById("lm-op-syncv"); if (svBtn) svBtn.onclick = opSyncVaultTxs;
    Array.prototype.forEach.call(root.querySelectorAll("[data-oplaunch]"), function (b) {
      b.onclick = function () { var bt = allB.find(function (x) { return x.id === b.getAttribute("data-oplaunch"); }); if (bt) opLaunchBatch(bt); };
    });
    Array.prototype.forEach.call(root.querySelectorAll("[data-opml]"), function (b) {
      b.onclick = function () { var id = b.getAttribute("data-opml"); opManualLaunchTx(id, "lm-ml-" + id); };
    });
    Array.prototype.forEach.call(root.querySelectorAll("[data-opclose]"), function (b) {
      b.onclick = function () { opCloseEmptyBatch(b.getAttribute("data-opclose")); };
    });
    var bBatchRf = document.getElementById("lm-op-batchrf");
    if (bBatchRf) bBatchRf.onclick = openAdminBatchRefundModal;
    var bRfMore = document.getElementById("lm-rf-more");
    if (bRfMore) bRfMore.onclick = function () { pendRfShowAll = !pendRfShowAll; paintBody(); };
    Array.prototype.forEach.call(root.querySelectorAll("[data-qtoggle]"), function (b) {
      b.onclick = function () {
        var bid = b.getAttribute("data-qtoggle");
        qListOpen[bid] = qListOpen[bid] ? 0 : 30;
        paintBody();
      };
    });
    Array.prototype.forEach.call(root.querySelectorAll("[data-qmore]"), function (b) {
      b.onclick = function () {
        var bid = b.getAttribute("data-qmore");
        qListOpen[bid] = (Number(qListOpen[bid]) || 30) + 50;
        paintBody();
      };
    });
    Array.prototype.forEach.call(root.querySelectorAll("[data-settlebdr]"), function (b) {
      b.onclick = function () { doSettleBatchDraft(Number(b.getAttribute("data-settlebdr"))); };
    });
    Array.prototype.forEach.call(root.querySelectorAll("[data-oprefund]"), function (b) {
      b.onclick = function () { var en = allE.find(function (x) { return x.id === b.getAttribute("data-oprefund"); }); if (en) opRefundEntry(en); };
    });
    Array.prototype.forEach.call(root.querySelectorAll("[data-ophold]"), function (b) {
      b.onclick = function () { var en = allE.find(function (x) { return x.id === b.getAttribute("data-ophold"); }); if (en) openAdminHoldModal(en); };
    });
    Array.prototype.forEach.call(root.querySelectorAll("[data-opunhold]"), function (b) {
      b.onclick = function () {
        var id = b.getAttribute("data-opunhold");
        if (id) doSetRefundHold(id, false);
      };
    });
    Array.prototype.forEach.call(root.querySelectorAll("[data-opcanrefund]"), function (b) {
      b.onclick = function () { var en = allE.find(function (x) { return x.id === b.getAttribute("data-opcanrefund"); }); if (en) openAdminCancelModal(en); };
    });
    Array.prototype.forEach.call(root.querySelectorAll("[data-opclaim]"), function (b) {
      b.onclick = function () { opClaimGauge(b.getAttribute("data-opclaim")); };
    });
    var oa = document.getElementById("lm-op-act"); if (oa) oa.onclick = opActivateTurbine;
    var ou = document.getElementById("lm-op-unlock"); if (ou) ou.onclick = function () { opUnlockAndSettle("all"); };
    var sg = document.getElementById("lm-settle-go"); if (sg) sg.onclick = opManualSettleTx;

    Array.prototype.forEach.call(root.querySelectorAll("[data-opbexit]"), function (b) {
      b.onclick = function () { var bt = allB.find(function (x) { return x.id === b.getAttribute("data-opbexit"); }); if (bt) opProcessBatchExit(bt); };
    });
    Array.prototype.forEach.call(root.querySelectorAll("[data-oppay]"), function (b) {
      b.onclick = function () { var py = allPay.find(function (x) { return x.id === b.getAttribute("data-oppay"); }); if (py) opPayPayout(py, false); };
    });
    Array.prototype.forEach.call(root.querySelectorAll("[data-opkeep]"), function (b) {
      b.onclick = function () { var py = allPay.find(function (x) { return x.id === b.getAttribute("data-opkeep"); }); if (py) opPayPayout(py, true); };
    });
    var jBl = document.getElementById("lm-jump-bl");
    if (jBl) jBl.onclick = function () { var c = document.getElementById("lm-bl-card"); if (c && c.scrollIntoView) c.scrollIntoView({ behavior: "smooth", block: "start" }); };
    var blAdd = document.getElementById("lm-bl-add");
    if (blAdd) blAdd.onclick = function () {
      var aEl = document.getElementById("lm-bl-addr");
      var kEl = document.getElementById("lm-bl-kind");
      var tEl = document.getElementById("lm-bl-ticket");
      var rEl = document.getElementById("lm-bl-reason");
      doAddBlacklist(aEl ? aEl.value : "", rEl ? rEl.value : "", tEl ? tEl.value : "", kEl ? kEl.value : "stolen");
    };
    Array.prototype.forEach.call(root.querySelectorAll("[data-opbl]"), function (b) {
      b.onclick = function () { openAdminBlacklistModal(b.getAttribute("data-opbl"), "", "", "stolen"); };
    });
    Array.prototype.forEach.call(root.querySelectorAll("[data-opunbl]"), function (b) {
      b.onclick = function () { doRemoveBlacklist(b.getAttribute("data-opunbl")); };
    });
    Array.prototype.forEach.call(root.querySelectorAll("[data-opsafe]"), function (b) {
      b.onclick = function () {
        var a = low(b.getAttribute("data-opsafe") || "");
        var it = ((apiData && apiData.blacklist) || []).find(function (x) { return low(x.addr) === a; }) || blockedInfoOf(a) || { addr: a };
        openAdminSafeRefundModal(it);
      };
    });
  }

  function renderAdminLogin(id, msg) {
    A.app.innerHTML =
      '<section class="card ptn-login">' +
        '<h2>🛠 ' + T("LP 拼车 · 专户工作台") + "</h2>" +
        '<p class="muted">' + T("和工单后台同一个口令。") + "</p>" +
        (msg ? '<p class="nm-bad">' + esc(msg) + "</p>" : "") +
        '<input id="lm-adm-k" type="password" placeholder="' + T("口令") + '" autocomplete="current-password">' +
        '<button type="button" class="nm-go" id="lm-adm-go">' + T("进入") + "</button>" +
      "</section>";
    var go = document.getElementById("lm-adm-go"), inp = document.getElementById("lm-adm-k");
    if (go && inp) {
      go.onclick = function () {
        var v = inp.value.trim(); if (!v) return;
        try { localStorage.setItem("fbKey", v); sessionStorage.setItem(KEY_CACHE, v); } catch (e) {}
        adminKeyInput = v;
        renderPage(id);
      };
      inp.onkeydown = function (e) { if (e.key === "Enter") go.click(); };
    }
  }

  function renderPage(id) {
    pageId = id;
    var admRoute = isAdminRoute();
    if (admRoute) {
      syncAdminKey();
      if (!adminKeyInput) {
        showAdminTab = false;
        previewCustomer = false;
        renderAdminLogin(id);
        return;
      }
      tab = "admin";
      showAdminTab = Boolean(apiData && apiData.isAdmin);
    } else {
      adminKeyInput = "";
      showAdminTab = false;
      previewCustomer = false;
      if (tab === "admin") tab = "match";
    }
    try { if (K() && K().M && K().M().chain !== "anubis") K().useMarket("ailgns"); } catch (e) {}
    if (!hooked && A.wallets && A.wallets.onAccounts) {
      hooked = true;
      try {
        A.wallets.onAccounts(function (a) {
          if (location.hash.indexOf("#/lpmatch") === 0) {
            var na = a && a[0] ? low(a[0]) : "";
            if (na !== account) {
              account = na || null;
              if (A.isCurrent(pageId) && !(modalState && (modalState.kind === "admin_batch_refund" || modalState.running || modalState.deploying))) refreshAll();
            }
          }
        });
      } catch (e) {}
    }

    var navHtml = admRoute && A.adNav ? A.adNav("lpmatch") : "";
    var heroHead = admRoute
      ? '<div><h2>' + T("LP 拼车 · 专户工作台") + ' <em class="en-pill">' + T("后台管理") + '</em></h2><p class="en-hsub">' + T("专户配置 · 期次发车 · 结息发奖") + "</p></div>"
      : '<div><h2>' + T("LP 拼车") + ' <em class="en-pill">' + T("541 分账") + '</em></h2><p class="en-hsub">' + T("AiLGNS 拿 50%（0 抽成）· 对手币 40% · 平台 10% · 锁 30 天") + "</p></div>";
    var faqHtml = admRoute ? "" : (
        '<section class="card en-faq">' +
          '<details class="lm-fold"><summary class="lm-faq-sum"><b>❓ ' + T("规则与常见问题（5 条）") + '</b><span class="muted">›</span></summary>' +
            '<ol class="en-pl-ol lm-mt8">' +
              '<li><b>' + T("每期拼车节奏是怎么安排的？") + '</b><small>' + T("每期固定 3 天周期 = 2 天拼车倒计时（AiLGNS / gLGNS / LGNS 三币不限额参与）+ 1 天统一处理期（截止收单，专户对账核验并集中办理发车前退款）。处理期结束后按已配平量统一 0 税加池发车；未配满余量按先到先得自动顺延下期队首（0 损耗、无需重转）。") + "</small></li>" +
              '<li><b>' + T("误转或临时不想拼了，发车前可以退款或撤销退款吗？") + '</b><small>' + T("可以！无论是 2 天拼车期内还是截止后的 1 天处理期内，只要尚未发车上池，随时可在「我的份额」点「申请退回」（0 Gas 签名、不花钱），系统立即锁定不参与发车，经链上逐笔核验后原路退回钱包；若改变主意想继续拼车，在专户打款前随时可点「撤销退款，恢复拼车」一键重回队列。发车上池后则进入 30 天锁定期。") + "</small></li>" +
              '<li><b>' + T("收益怎么算？多久结一次？") + '</b><small>' + T("平台自有 DAI 垫付官方涡轮，每 3 天统一收割解锁一次；先扣实际涡轮与周转成本（默认 3.5%），余下净收益 50% 给 AiLGNS 端（0 平台抽成）、40% 给 gLGNS/LGNS 端、10% 给平台。") + "</small></li>" +
              '<li><b>' + T("满 30 天不想撤怎么办？") + '</b><small>' + T("满 30 天后默认自动续期继续吃息，完全不用操作、也不用被扣官方 5% POL；想撤出时点一下「我要撤出」，排入下一次 3 天结算日只撤申请撤出的那部分。") + "</small></li>" +
              '<li><b>' + T("撤回是单币吗？数量会变吗？") + '</b><small>' + T("撤回仍退回你当初投入的同一种单币（0 卖税）。因官方撤押扣 5% POL 及期间币价波动，退回的单币数量可能略多或略少于投入时，按实际拆池所得占比分配。") + "</small></li>" +
            "</ol>" +
          "</details>" +
          '<div class="lm-foot-adm"><a class="en-next-lk" href="#/earn">💧 ' + T("自建双币 LP → 流动性助手") + "</a></div>" +
        "</section>"
    );

    A.app.innerHTML =
      '<div class="u2d en lm" id="lm-root">' +
        navHtml +
        '<section class="en-hero">' +
          '<div class="en-htop">' +
            '<div class="en-hl">' +
              '<span class="en-hico lm-hico"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 7m-4 0a4 4 0 1 0 8 0a4 4 0 1 0 -8 0"/><path d="M3 21v-2a4 4 0 0 1 4 -4h4a4 4 0 0 1 4 4v2"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/><path d="M21 21v-2a4 4 0 0 0 -3 -3.85"/></svg></span>' +
              heroHead +
            "</div>" +
            '<div class="en-wal" id="lm-wal"></div>' +
          "</div>" +
          '<div id="lm-hero-stage" hidden></div>' +
          '<div class="lm-stats">' +
            '<div><span>' + T("最高年化") + '</span><b class="hi" id="lm-k-apr">…</b></div>' +
            '<div><span>' + T("本期已上车") + '</span><b id="lm-k-bt">—</b></div>' +
            '<div><span>' + T("累计分红") + '</span><b class="ok" id="lm-k-dist">—</b></div>' +
          "</div>" +
        "</section>" +
        '<section class="card en-card">' +
          '<div class="en-tabs lm-tabs two" id="lm-tabs"' + (admRoute ? " hidden" : "") + "></div>" +
          '<div class="en-say" id="lm-say" hidden></div>' +
          '<div id="lm-body"><div class="en-loading">' + T(admRoute ? "正在读取专户工作台数据…" : "正在读取拼车期次与实时年化…") + "</div></div>" +
        "</section>" +
        faqHtml +
        '<div class="modal" id="lm-modal" hidden></div>' +
      "</div>";

    // 0ms 秒开缓存（仅前台客户页使用 sessionStorage SWR 快照，同时后台立刻静默刷新最新链上数据）
    if (!admRoute) {
      try {
        var swrP = JSON.parse(sessionStorage.getItem(SWR_KEY + ":pool") || "null");
        if (swrP && swrP.at && (Date.now() - swrP.at < 300000) && swrP.pools && !poolInfo) {
          poolInfo = swrP;
        }
        var swrA = JSON.parse(sessionStorage.getItem(SWR_KEY) || "null");
        if (swrA && swrA.at && (Date.now() - swrA.at < 300000) && swrA.api && swrA.api.ok) {
          apiData = applyGuardToApi(swrA.api);
          autoPickDefaultCoin();
          paintAll();
        }
      } catch (e) {}
    }

    // 钱包检测最多等 220ms 就不阻塞首屏请求；若稍后检测到已连接钱包再自动补刷个人数据
    var started = false;
    var kick = function () {
      if (started || !A.isCurrent(id)) return;
      started = true;
      refreshAll();
    };
    var sa = K() && K().silentAccount ? K().silentAccount() : Promise.resolve();
    var fastT = setTimeout(kick, 220);
    sa.then(function () {
      clearTimeout(fastT);
      var na = low(K().account() || "") || null;
      var changed = na !== account;
      account = na;
      if (!started) kick();
      else if (changed && A.isCurrent(id)) refreshAll();
    }, function () {
      clearTimeout(fastT);
      kick();
    });
  }

  A.pages.lpmatch = renderPage;
})();
