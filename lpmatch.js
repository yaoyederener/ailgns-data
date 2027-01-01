// 🤝 撮合 LP v2（#/lpmatch）：三币分期拼车 · 满额统一发车 · 满 30 天默认自动续期 · 每 3 天统一结算与部分撤出
//   · 独立普通 EOA 专户地址（零自定义托管合约防漏洞），直连官方 HelixRouter / GaugeLPManager / Turbine
//   · 客户可出 AiLGNS / gLGNS / LGNS 任一单币参与对应期次拼车；扣除实际涡轮与周转成本（默认 6%）后净收益严格 541 分账（AiLGNS 50% · 对手币 40% · 平台 10%）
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
  var GAUGE_DIST   = "0xdb752f219a79c8d9d6f6674e5ea295c2c5431d1f";
  var CLOCK        = "0x6c5352e15a8327c3f44898fe220100edc2989c58";
  var TURBINE      = "0xe884a336550a4482ca6a17a3f93aa30ed4ed9bad";
  var CLOCK_START  = 1790524800;
  var TOPIC_DIST   = "0x9ab1f227ac68ed053b161511ab619ab07a2cfba0b4918c5eccc252150aa1da3c";
  var DAY_CACHE_K  = "ailgns-gauge-day-v1";

  var POOLS = [
    { id: "glgns", name: "AiLGNS / gLGNS", pair: "0xbfaae809c1803ec4ae73a506309b3036c48d65a8", tokAddr: GLGNS, tokSym: "gLGNS", tokDec: 18, tokDp: 6, ico: "icons/tokens/glgns.png?v=1" },
    { id: "lgns",  name: "AiLGNS / LGNS",  pair: "0xc5029d6e80d2fdce321b2b51010e9ce3b1edf1a2", tokAddr: LGNS,  tokSym: "LGNS",  tokDec: 9,  tokDp: 2, ico: "icons/tokens/lgns.png?v=1" }
  ];
  var POOL_MAP = { glgns: POOLS[0], lgns: POOLS[1] };

  var SEL = {
    bal: "0x70a08231", allow: "0xdd62ed3e", approve: "0x095ea7b3", transfer: "0xa9059cbb",
    batchTransferFrom: "0x4885b254",
    batchTransferWithIds: "0xc824bdee",
    reserves: "0x0902f1ac", totalSupply: "0x18160ddd",
    addLp: "0xe8e33700", remLp: "0x44483d53",
    lpOf: "0x963fdeb3", pending: "0xb3204c26", totalActive: "0x5ce84e86",
    deposit: "0x47e7ef24", exit: "0xef693bed", claim: "0x1e83409a",
    statusOf: "0x97a5d5b5", weightOf: "0x8935ced5", hltLatest: "0x4a4aac1a", curEpoch: "0x76671808", distDay: "0x80bc7175",
    turbClaimed: "0x9886c2a5", turbQuote: "0xed1bd76c", turbActivate: "0xd96c5110",
    turbLocksOf: "0xc3f9ab58", turbLockOf: "0x632a4861", turbUnlock: "0xadaace55"
  };

  var EPOCH_BUDGET_AIL = 2019.230769;
  var DRAFT_KEY = "lpmatch-draft-v2";
  var REFUND_DRAFT_KEY = "lpmatch-rfdraft-v1";
  var BATCH_RF_DRAFT_KEY = "lpmatch-brfdraft-v1";
  var BATCH_PAY_DRAFT_KEY = "lpmatch-bpaydraft-v1";
  var SWR_KEY = "lpmatch-swr-v2";
  var SWR_PUB_KEY = "lpmatch-swr-pub-v3";
  var SWR_POOL_KEY = "lpmatch-swr-pool-v3";
  var EPOCH_CACHE_K = "ailgns-gauge-epoch-v1";
  var KEY_CACHE = "lpmatch-akey";
  var CFG_GUARD_KEY = "lpmatch-cfg-guard-v1";
  var CLAIM_TX_CACHE_KEY = "lpmatch-claim-txs-v1";
  var ACT_TX_CACHE_KEY = "lpmatch-act-txs-v1";
  var pendRfShowAll = false;
  var resyncPreview = null; // { unlockTx, summary }
  var qListOpen = {}; // { [batchId]: visibleLimit }

  function loadTxCache(key) {
    try {
      var arr = JSON.parse(localStorage.getItem(key) || "[]");
      return Array.isArray(arr) ? arr.filter(function (x) { return /^0x[0-9a-fA-F]{64}$/.test(String(x || "")); }).slice(-40) : [];
    } catch (e) { return []; }
  }
  function pushTxCache(key, hash) {
    var h = low(hash || "");
    if (!/^0x[0-9a-f]{64}$/.test(h)) return;
    var arr = loadTxCache(key);
    if (arr.indexOf(h) < 0) arr.push(h);
    try { localStorage.setItem(key, JSON.stringify(arr.slice(-40))); } catch (e) {}
  }
  var cachedEpoch = { val: 0, at: 0 };
  try {
    var ep0s = JSON.parse(localStorage.getItem(EPOCH_CACHE_K) || "null");
    if (ep0s && ep0s.val > 0 && ep0s.at && (Date.now() - ep0s.at < 600000)) cachedEpoch = ep0s;
  } catch (e) {}

  var pageId = 0, account = null, hooked = false, busy = false;
  var apiReqSeq = 0, apiDoneSeq = 0;
  var apiAuthPid = 0, apiAuthAcct = "";
  var personalLoaded = false, personalLoadedAcct = "", personalSyncFailed = false;
  var srvClockOff = 0, srvClockAt = 0, srvClockTryAt = 0, srvClockBusy = false;
  var cdVisHooked = false;
  var otcSavedAll = null, otcSavedAt = 0, otcSavedInFlight = null;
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
  var cdCrossedKeys = {};
  var admFoldOpen = {};
  var createOpen = false;
  var cfgEditOpen = false;
  var previewCustomer = false;
  var apiData = null;
  var poolInfo = null;
  var domainCheck = null;
  var userBals = { ailgns: 0n, glgns: 0n, lgns: 0n, dai: 0n };
  var vaultLocks = null;
  var vaultLocksSeq = 0;
  var vaultLocksFailedVault = "";
  var showAdminTab = false;
  var adminKeyInput = "";
  var draft = {};
  try { draft = JSON.parse(localStorage.getItem(DRAFT_KEY) || "{}") || {}; } catch (e) { draft = {}; }
  var refundDraft = {};
  try { refundDraft = JSON.parse(localStorage.getItem(REFUND_DRAFT_KEY) || "{}") || {}; } catch (e) { refundDraft = {}; }
  var batchRfDrafts = [];
  try { batchRfDrafts = JSON.parse(localStorage.getItem(BATCH_RF_DRAFT_KEY) || "[]") || []; if (!Array.isArray(batchRfDrafts)) batchRfDrafts = []; } catch (e) { batchRfDrafts = []; }
  var batchPayDrafts = [];
  try { batchPayDrafts = JSON.parse(localStorage.getItem(BATCH_PAY_DRAFT_KEY) || "[]") || []; if (!Array.isArray(batchPayDrafts)) batchPayDrafts = []; } catch (e) { batchPayDrafts = []; }
  var modalState = null;
  var arResumeCursor = "";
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
  function saveBatchPayDrafts() { try { localStorage.setItem(BATCH_PAY_DRAFT_KEY, JSON.stringify(batchPayDrafts)); } catch (e) {} }
  function isWalletUserReject(err) {
    if (!err) return false;
    var codes = [
      err.code,
      err.cause && err.cause.code,
      err.info && err.info.error && err.info.error.code,
      err.data && err.data.code
    ];
    for (var i = 0; i < codes.length; i++) {
      if (codes[i] === 4001 || codes[i] === "ACTION_REJECTED") return true;
    }
    return false;
  }
  function allActivePayDrafts() {
    var out = [];
    var seen = {};
    var add = function (d, src) {
      if (!d || !Array.isArray(d.payoutIds) || !d.payoutIds.length) return;
      var k = d.payTx ? ("tx:" + low(d.payTx)) : (d.lockToken ? ("lk:" + d.lockToken) : ("ids:" + d.payoutIds.join(",")));
      if (seen[k]) return;
      seen[k] = true;
      out.push({
        payTx: d.payTx || "",
        payoutIds: d.payoutIds.slice(),
        lockToken: d.lockToken || "",
        tokenAddr: d.tokenAddr || "",
        tokenSym: d.tokenSym || "AiLGNS",
        totalNum: d.totalNum || "",
        count: d.count || d.payoutIds.length,
        state: d.payTx ? "broadcasted" : (d.state || "broadcasting"),
        at: d.at || 0,
        src: src
      });
    };
    (batchPayDrafts || []).forEach(function (d) { add(d, "local"); });
    ((apiData && apiData.pendingPayBroadcasts) || []).forEach(function (d) { add(d, "server"); });
    return out;
  }
  function isSettlementFullyConfirmed(res, targetIds, expectedTx) {
    if (!res || res.ok !== true) return false;
    if (res.partialSync) return false;
    if (Array.isArray(res.conflicts) && res.conflicts.length > 0) return false;
    if (res.hasConflicts) return false;
    if (res.reconciliationRequired === true) return false;
    if (Array.isArray(res.reconcileConflicts) && res.reconcileConflicts.length > 0) return false;
    if (Array.isArray(res.reconcileWarnings) && res.reconcileWarnings.length > 0) return false;
    if (res.shortfallMicro && String(res.shortfallMicro) !== "0") return false;
    if (expectedTx && res.payTx && low(res.payTx) !== low(expectedTx)) return false;
    var okSet = {};
    (res.settledIds || []).forEach(function (id) { okSet[id] = true; });
    (res.alreadySettledSameTx || []).forEach(function (id) { okSet[id] = true; });
    if (res.payout && res.payout.id && low(res.payout.payTx || expectedTx) === low(expectedTx)) okSet[res.payout.id] = true;
    for (var i = 0; i < targetIds.length; i++) {
      if (!okSet[targetIds[i]]) return false;
    }
    return true;
  }
  function renderPayDraftBoxHtml(drafts) {
    if (!drafts || !drafts.length) return "";
    return '<div class="lm-m-note bad lm-mt8">🚨 <b>检测到未核销的已广播/待核实发币交易（防断网重发保护 · 跨设备同步）：</b>' +
      drafts.map(function (dr, di) {
        if (dr.payTx && /^0x[0-9a-fA-F]{64}$/.test(dr.payTx)) {
          return '<div class="lm-aud-txrow warn"><span><b>' + esc(dr.count) + " 笔 " + esc(dr.tokenSym) + (dr.totalNum ? ("（" + esc(dr.totalNum) + "）") : "") + '</b> · <a class="mono" href="#/scan/' + esc(dr.payTx) + '" target="_blank" rel="noopener">' + esc(dr.payTx.slice(0, 12) + "…" + dr.payTx.slice(-6)) + ' ↗</a></span><span class="lm-rf-btns"><button type="button" class="lm-mini-btn hi" data-settlebp="' + di + '"' + (busy ? " disabled" : "") + '>🔗 一键核销（绝不重发）</button><button type="button" class="lm-mini-btn" data-unlockbp="' + di + '"' + (busy ? " disabled" : "") + '>🔍 链上查核解锁</button></span></div>' +
            '<div class="lm-aud-txrow" style="padding-top:4px"><span class="muted" style="font-size:11.5px">若在钱包加速/替换了该笔交易，粘贴新交易哈希核销：</span><span class="lm-rf-btns"><input type="text" class="mono" style="width:165px;padding:4px 6px;font-size:12px" data-bptxin="' + di + '" placeholder="新 0x 替换哈希（选填）"><button type="button" class="lm-mini-btn" data-settlebp="' + di + '"' + (busy ? " disabled" : "") + '>用新哈希核销</button></span></div>';
        }
        return '<div class="lm-aud-txrow warn"><span><b>⏳ ' + esc(dr.count) + " 笔 " + esc(dr.tokenSym) + (dr.totalNum ? ("（" + esc(dr.totalNum) + "）") : "") + ' 广播结果未明</b>（切勿重发！若账本已发贴哈希核销，未发等 30 秒后点链上查核解锁）</span><span class="lm-rf-btns"><input type="text" class="mono" style="width:155px;padding:4px 6px;font-size:12px" data-bptxin="' + di + '" placeholder="贴 0x 交易哈希"><button type="button" class="lm-mini-btn hi" data-settlebp="' + di + '"' + (busy ? " disabled" : "") + '>🔗 核销</button><button type="button" class="lm-mini-btn" data-unlockbp="' + di + '"' + (busy ? " disabled" : "") + '>🔍 链上查核未发解锁</button></span></div>';
      }).join("") +
    "</div>";
  }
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
  function encodeBatchTransferWithIds(tokenAddr, orderIds, recipients, amountsWei) {
    var n = recipients.length;
    var offIds = 128;
    var offRec = (5 + n) * 32;
    var offAmt = (6 + 2 * n) * 32;
    return SEL.batchTransferWithIds +
      u(tokenAddr) +
      u(offIds) +
      u(offRec) +
      u(offAmt) +
      u(n) + orderIds.map(function (oid) { return u(oid); }).join("") +
      u(n) + recipients.map(function (r) { return u(r); }).join("") +
      u(n) + amountsWei.map(function (w) { return u(BigInt(w)); }).join("");
  }
  function activeSenderOf(cfg) {
    if (cfg && cfg.batchSenderV2 && /^0x[0-9a-f]{40}$/i.test(cfg.batchSenderV2)) {
      return { addr: low(cfg.batchSenderV2), isV2: true };
    }
    if (cfg && cfg.batchSender && /^0x[0-9a-f]{40}$/i.test(cfg.batchSender)) {
      return { addr: low(cfg.batchSender), isV2: false };
    }
    return { addr: "", isV2: false };
  }
  function allActiveRfDrafts() {
    var out = [];
    var seen = {};
    var add = function (d, src) {
      if (!d || !Array.isArray(d.entryIds) || !d.entryIds.length) return;
      var k = d.refundTx ? ("tx:" + low(d.refundTx)) : (d.lockToken ? ("lk:" + d.lockToken) : ("ids:" + d.entryIds.join(",")));
      if (seen[k]) return;
      seen[k] = true;
      out.push({
        refundTx: d.refundTx || "",
        entryIds: d.entryIds.slice(),
        lockToken: d.lockToken || "",
        tokenAddr: d.tokenAddr || "",
        tokenSym: d.tokenSym || "TOKEN",
        totalNum: d.totalNum || "",
        count: d.count || d.entryIds.length,
        state: d.refundTx ? "broadcasted" : (d.state || "broadcasting"),
        at: d.at || 0,
        src: src
      });
    };
    (batchRfDrafts || []).forEach(function (d) { add(d, "local"); });
    ((apiData && apiData.pendingRfBroadcasts) || []).forEach(function (d) { add(d, "server"); });
    return out;
  }
  function isRefundSettlementFullyConfirmed(res, targetIds, expectedTx) {
    if (!res || res.ok !== true) return false;
    if (res.partialSync || res.hasConflicts) return false;
    if (Array.isArray(res.conflicts) && res.conflicts.length > 0) return false;
    if (Number(res.alreadySettledOther) > 0) return false;
    if (expectedTx && res.refundTx && low(res.refundTx) !== low(expectedTx)) return false;
    var okSet = {};
    (res.settledIds || []).forEach(function (id) { okSet[id] = true; });
    (res.alreadySettledSameTx || []).forEach(function (id) { okSet[id] = true; });
    if (res.entry && res.entry.id && low(res.entry.returnTx || expectedTx) === low(expectedTx)) okSet[res.entry.id] = true;
    for (var i = 0; i < targetIds.length; i++) {
      if (!okSet[targetIds[i]]) return false;
    }
    return true;
  }
  function renderRfDraftBoxHtml(drafts) {
    if (!drafts || !drafts.length) return "";
    return '<div class="lm-m-note bad lm-mt8">🚨 <b>' + T("检测到未核销的已广播/待核实退币交易（防断网重复退币保护 · 跨设备同步）：") + "</b>" +
      drafts.map(function (dr, di) {
        if (dr.refundTx && /^0x[0-9a-fA-F]{64}$/.test(dr.refundTx)) {
          return '<div class="lm-aud-txrow warn"><span><b>' + esc(dr.count) + " " + T("笔") + " " + esc(dr.tokenSym) + (dr.totalNum ? ("（" + esc(dr.totalNum) + "）") : "") + '</b> · <a class="mono" href="#/scan/' + esc(dr.refundTx) + '" target="_blank" rel="noopener">' + esc(dr.refundTx.slice(0, 12) + "…" + dr.refundTx.slice(-6)) + ' ↗</a></span><span class="lm-rf-btns"><button type="button" class="lm-mini-btn hi" data-settlebdr="' + di + '"' + (busy ? " disabled" : "") + '>🔗 ' + T("一键核销（绝不重发）") + '</button><button type="button" class="lm-mini-btn" data-unlockbdr="' + di + '"' + (busy ? " disabled" : "") + '>🔍 链上查核解锁</button></span></div>' +
            '<div class="lm-aud-txrow" style="padding-top:4px"><span class="muted" style="font-size:11.5px">若钱包加速替换了退币交易，可贴新哈希核销：</span><span class="lm-rf-btns"><input type="text" class="mono" style="width:165px;padding:4px 6px;font-size:12px" data-bdrtxin="' + di + '" placeholder="新 0x 哈希（选填）"><button type="button" class="lm-mini-btn" data-settlebdr="' + di + '"' + (busy ? " disabled" : "") + '>用新哈希核销</button></span></div>';
        }
        return '<div class="lm-aud-txrow warn"><span><b>⏳ ' + esc(dr.count) + " 笔 " + esc(dr.tokenSym) + (dr.totalNum ? ("（" + esc(dr.totalNum) + "）") : "") + ' 退币广播结果未明</b>（切勿重发！已发贴哈希核销，未发点链上查核解锁）</span><span class="lm-rf-btns"><input type="text" class="mono" style="width:155px;padding:4px 6px;font-size:12px" data-bdrtxin="' + di + '" placeholder="贴 0x 交易哈希"><button type="button" class="lm-mini-btn hi" data-settlebdr="' + di + '"' + (busy ? " disabled" : "") + '>🔗 核销</button><button type="button" class="lm-mini-btn" data-unlockbdr="' + di + '"' + (busy ? " disabled" : "") + '>🔍 链上查核未发解锁</button></span></div>';
      }).join("") +
    "</div>";
  }
  function low(s) { return String(s || "").toLowerCase(); }
  function u(v) {
    if (typeof v === "string" && /^0x[0-9a-fA-F]+$/.test(v)) return v.slice(2).toLowerCase().padStart(64, "0");
    return BigInt(v || 0).toString(16).padStart(64, "0");
  }
  function bi(h) { try { return h && h.length >= 3 ? BigInt(h) : 0n; } catch (e) { return 0n; } }
  function strictUint256(h) { return (typeof h === "string" && /^0x[0-9a-fA-F]{64}$/.test(h)) ? BigInt(h) : null; }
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
  function fmtAilPer(v) { v = Number(v) || 0; return fmtNum(v, v >= 10 ? 3 : v >= 1 ? 4 : v >= 0.001 ? 5 : 6); }
  function vRng(v, f) { return Array.isArray(v) ? f(v[0]) + " ~ " + f(v[1]) : f(v); }
  function vHead(t, s) { return '<div class="lm-v3-h"><b class="lm-v3-h-t">' + t + "</b>" + (s ? '<span class="lm-v3-note">' + s + "</span>" : "") + "</div>"; }
  function vCell(k, v, s, cls) { return '<div class="lm-v3-cell"><span class="lm-v3-note">' + k + '</span><b class="lm-v3-cell-v ' + (cls || "") + '">' + v + "</b>" + (s ? '<span class="lm-v3-note">' + s + "</span>" : "") + "</div>"; }
  function yieldCard(o) {
    var top = function (v) { return Array.isArray(v) ? v[1] : v; }, more = top(o.yc) - top(o.yr);
    var usd = function (v) { return "≈ " + vRng(v, function (x) { return fmtUsdEst(x * o.px); }); };
    var big = function (k, v, f) { return '<div class="lm-v3-cell"><span class="lm-v3-note">' + k + '</span><b class="lm-v3-big" data-nolang>+' + vRng(v, f) + '</b><span class="lm-v3-note">AiLGNS ' + usd(v) + "</span></div>"; };
    var row = function (k, v, pct, cls) {
      return '<div class="lm-v3-yr-r ' + cls + '"><span>' + k + '</span><span class="lm-v3-bar"><i class="lm-v3-bar-i" style="width:' + pct.toFixed(1) + '%"></i></span>' +
        '<b class="lm-v3-yr-v" data-nolang>+' + vRng(v, fmtAilEst) + (Array.isArray(v) ? "" : " <small>" + usd(v) + "</small>") + "</b></div>";
    };
    return '<section class="lm-v3-calc' + (Array.isArray(o.per) ? " rg" : "") + '">' + (o.head || "") +
      '<div class="lm-v3-y2">' + big(T("每 " + o.settle + " 天约分一次"), o.per, fmtAilPer) + big(o.k2, o.full, fmtAilEst) + "</div>" +
      '<div class="lm-v3-yr"><b class="lm-v3-yr-h">' + o.hd + "</b>" +
        row(T("分红每次领走"), o.yr, more > 0 && top(o.yc) > 0 ? top(o.yr) / top(o.yc) * 100 : 100, "") +
        row(T("分红每次再投"), o.yc, 100, "hi") +
        '<p class="lm-v3-note">' + (more > 0 && !Array.isArray(o.yc) ? T("再投多出来的") + ' <b data-nolang>' + fmtAilEst(more) + "</b> AiLGNS，" + T("是分红又生出来的分红。") : "") + T("再投要等下一班车，实际会略少。") + "</p>" +
      "</div>" + (o.why || "") + "</section>";
  }
  function yieldWhy(o) {
    var P = function (v) { return vRng(v, function (x) { return x.toFixed(x < 100 ? 1 : 0) + "%"; }); };
    var n = Math.max(1, Math.round(o.lock / o.settle)), k = o.lock / 365;
    var p = P(Array.isArray(o.apr) ? [o.apr[0] * k, o.apr[1] * k] : o.apr * k);
    var li = function (a, b) { return '<li><b class="lm-v3-why-k">' + a + "</b><span>" + b + "</span></li>"; };
    return '<ol class="lm-v3-why">' +
      li(T("钱从哪来"), T("官方池子的实时产出，先扣除涡轮成本") + "，" + (o.side === "ail" ? T("AiLGNS 这边分 50%，0 抽成") : esc(o.sym) + " " + T("这边分 40%")) + "，" + T("再按投入多少分到每个人。")) +
      li(T(o.lock + " 天怎么算"), "+" + vRng(o.per, fmtAilPer) + " × " + n + " " + T("次") + " = +" + vRng(o.full, fmtAilEst) + " AiLGNS，" + T("约是本金的") + " " + p + "。") +
      li(T("1 年怎么算"), T("分红都领走，约") + " " + P(o.apr) + "；" + T("每次都再投，约") + " " + P(o.apy) + "，" + T("因为分红也在生分红。")) +
      li(T("满 " + o.lock + " 天以后"), T("不撤就自动续期，接着每 " + o.settle + " 天分一次；要撤出时，官方会扣 5% 的 LP。")) +
    "</ol>";
  }
  function yieldStrip(es) {
    if (!es.isLive) return "";
    if (!es.ready) return '<p class="lm-v3-note">' + T("实时测算中…") + "</p>";
    var n = Math.max(1, Math.round(es.lockDays / es.settleDays)), yc = es.principalAilEq * es.yrCompPct / 100;
    var usd = function (v) { return "AiLGNS ≈ " + fmtUsdEst(v * es.ailPx); };
    return '<div class="lm-v3-cells tint">' +
      vCell(T("每 " + es.settleDays + " 天约分一次"), "+" + fmtAilPer(es.everySettleAil), usd(es.everySettleAil), "ok") +
      vCell(es.mode === "renewing" ? T("每 " + es.lockDays + " 天约分") : T("满 " + es.lockDays + " 天约到手"), "+" + fmtAilEst(es.maturityAil),
        es.mode === "locking" && es.earnedAil > 0 ? T("已分") + " " + fmtAilEst(es.earnedAil) + "，" + T("剩 " + Math.ceil(es.remDays) + " 天约") + " " + fmtAilEst(es.remainEstAil) : T("共 " + n + " 次") + " · " + usd(es.maturityAil), "ok") +
      vCell(T("1 年 · 分红每次领走"), "+" + fmtAilEst(es.yrSimpleAil), usd(es.yrSimpleAil)) +
      vCell(T("1 年 · 分红每次再投"), "+" + fmtAilEst(yc), usd(yc), "ok") + "</div>";
  }
  function queueCard(en, bt) {
    if (en.status !== "queued" || !bt.id || (isBatchExpired(bt) && !isBatchProcessing(bt))) return "";
    var q = en.queueInfo, ail = en.side === "ail", proc = isBatchProcessing(bt), at = proc ? batchLaunchAt(bt) : batchCloseAt(bt);
    var cd = '<span class="lm-v3-note">' + (proc ? T("距发车") : T("距收单截止")) + ' <b data-lm-cd="' + at + '" data-nolang>' + fmtCountdown(at - Date.now()) + "</b></span>";
    if (!q) return '<div class="lm-v3-q"><div class="lm-v3-q-h"><span>' + T("排队位置正在更新，点右上角 ↻ 可刷新") + "</span>" + cd + "</div></div>";
    var lead = q.aheadUsers
      ? "<span>" + T("前面还有") + ' <b class="lm-v3-q-n" data-nolang>' + q.aheadUsers + "</b> " + T("人") + "（" + q.aheadOrders + " " + T("笔") + " · " + T("约") + " " + compactTokAmt(en.tokenSym, q.aheadNum) + "）" + T("排队") + "</span>"
      : '<b class="lm-v3-q-1">' + (q.selfAhead ? T("前面只有你自己更早的 " + q.selfAhead + " 笔") : "🎯 " + (q.st === "wait" ? T("排在队首 · 对手币一到先配你") : T("排在队首 · 本轮最先发车"))) + "</b>";
    var tag = q.st === "full" ? ["ok", "✅ " + T("预计本轮全额发车")]
      : q.st === "part" ? ["warn", "⚡ " + T("预计本轮部分发车，余量顺延队首")]
      : ["", "⏳ " + T("排队等待对手币配平") + " · " + T("轮到你还差约") + " " + fmtAilEst(q.gapAil) + " AiLGNS" + (ail ? " " + T("等值的对手币") : "")];
    var pc = function (x) { return (Math.max(0, Math.min(1, Number(x) || 0)) * 100).toFixed(2) + "%"; };
    return '<div class="lm-v3-q"><div class="lm-v3-q-h">' + lead + '<span class="lm-v3-note">' + T("共") + ' <b data-nolang>' + q.users + "</b> " + T("人") + "</span></div>" +
      '<div class="lm-v3-q-bar" role="img" aria-label="' + T("排在第 " + q.pos + " 笔") + '"><i class="lm-v3-q-go" style="width:' + pc(q.pctLine) + '"></i><i class="lm-v3-q-me" style="left:min(' + pc(q.pctAhead) + ",calc(100% - 12px));width:" + pc(q.pctMine) + '"></i></div>' +
      '<div class="lm-v3-q-key"><span>' + T("你的位置") + '</span><span class="go">' + T("本轮能发车的范围") + "</span></div>" +
      '<div class="lm-v3-q-h"><span class="lm-v3-tag ' + tag[0] + '">' + tag[1] + "</span>" + cd + "</div>" +
      '<p class="lm-v3-note">' + (ail ? T("AiLGNS 不分池，全站排一条队。") : "") + T("位置按现在的队伍估算，有人加入或退出会变。") + "</p></div>";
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
    return Boolean(bt.timeExpired || (c > 0 && srvNow() >= c));
  }
  function isBatchProcessing(bt) {
    if (!bt || bt.status !== "open") return false;
    var now = srvNow(), c = batchCloseAt(bt), l = batchLaunchAt(bt);
    return c > 0 && now >= c && l > c && now < l;
  }
  function pad2(n) { return String(Math.max(0, Math.floor(Number(n) || 0))).padStart(2, "0"); }
  function curLangCode() {
    try { return String(window.AIL_LANG || document.documentElement.getAttribute("lang") || "zh").toLowerCase(); } catch (e) { return "zh"; }
  }
  function srvNow() { return Date.now() + srvClockOff; }
  function syncSrvClock() {
    var nowLocal = Date.now();
    if (srvClockBusy) return;
    if (srvClockAt && nowLocal - srvClockAt < 600000) return;
    if (srvClockTryAt && nowLocal - srvClockTryAt < 60000) return;
    srvClockBusy = true;
    srvClockTryAt = nowLocal;
    var ctrl = typeof AbortController === "function" ? new AbortController() : null;
    var to = ctrl ? setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, 4000) : null;
    var clearTo = function () { if (to) { clearTimeout(to); to = null; } };
    var t0 = typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();
    fetch("/api/now?x=" + Math.random(), ctrl ? { cache: "no-store", signal: ctrl.signal } : { cache: "no-store" })
      .then(function (r) { return r && r.ok ? r.json() : null; })
      .then(function (j) {
        clearTo();
        var t1 = typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();
        var rtt = t1 - t0, n = Number(j && j.now);
        if (n > 1.7e12 && rtt >= 0 && rtt < 2000) {
          srvClockOff = Math.round(n + rtt / 2 - Date.now());
          srvClockAt = Date.now();
        }
      })
      .catch(function () { clearTo(); })
      .then(function () { srvClockBusy = false; });
  }
  function cdUnitLabels() {
    var lang = curLangCode();
    if (lang === "en") return ["DAYS", "HRS", "MIN", "SEC"];
    if (lang === "ko") return ["일", "시간", "분", "초"];
    if (lang === "hi") return ["दिन", "घंटे", "मिनट", "सेकंड"];
    if (lang === "hant") return ["天", "時", "分", "秒"];
    return ["天", "时", "分", "秒"];
  }
  function flipTile(el, v) {
    var o = el._v;
    if (o === v) return;
    el._v = v;
    el.innerHTML =
      '<i class="u"><u>' + v + '</u></i>' +
      '<i class="d"><u>' + (o === undefined ? v : o) + '</u></i>' +
      (o === undefined ? "" : '<i class="u f"><u>' + o + '</u></i><i class="d f"><u>' + v + '</u></i>');
  }
  function renderHeroSkeletonHtml() {
    var units = cdUnitLabels();
    var pair = function (u) {
      return '<span class="tkc-p"><b data-nolang><span class="lm-sk-tile"></span><span class="lm-sk-tile"></span></b><em data-nolang>' + u + "</em></span>";
    };
    return (
      '<div class="lm-v3-stage lm-v3-skel" aria-busy="true">' +
        '<div class="lm-sk-pill"></div>' +
        '<div class="tkc xl lm-v3-flip lm-v3-flip-sk" aria-hidden="true">' +
          '<div class="tkc-g">' + units.map(pair).join('<span class="tkc-c"></span>') + "</div>" +
        "</div>" +
        '<div class="lm-v3-track"><i class="lm-v3-track-i lm-sk-bar"></i></div>' +
        '<div class="lm-sk-steps"><span></span><span></span><span></span></div>' +
      "</div>"
    );
  }
  function renderBodySkeletonHtml() {
    return (
      '<div class="lm-skel-body" aria-busy="true">' +
        '<div class="lm-v3-h lm-sk-hd"><span class="lm-sk-t1"></span><span class="lm-sk-t2"></span></div>' +
        '<div class="lm-sk-row"><div class="lm-sk-card"></div><div class="lm-sk-card"></div><div class="lm-sk-card"></div></div>' +
        '<div class="lm-sk-box"></div>' +
        '<p class="lm-sk-hint">' + T("正在同步实时拼车期次与年化…") + "</p>" +
      "</div>"
    );
  }
  function updateFlipStage(st, now) {
    if (!st) return false;
    var target = Number(st.getAttribute("data-lm-stage")) || 0;
    if (!target) return false;
    var totalMs = Math.max(3600e3, Number(st.getAttribute("data-lm-total")) || (3 * 86400e3));
    var inProc = st.getAttribute("data-lm-proc") === "1";
    var left = target - now;
    var sec = left > 0 ? Math.ceil(left / 1000) : 0;
    var d = Math.floor(sec / 86400);
    var h = Math.floor((sec % 86400) / 3600);
    var m = Math.floor((sec % 3600) / 60);
    var s = sec % 60;
    var showDays = d > 0;
    var txt = (showDays ? pad2(d) : "") + pad2(h) + pad2(m) + pad2(s);
    var units = cdUnitLabels();
    var lang = curLangCode();
    var flip = st.querySelector(".lm-v3-flip");
    var grid = flip ? flip.querySelector(".tkc-g") : null;
    if (flip && grid) {
      var gridKey = (showDays ? "4:" : "3:") + lang;
      if (flip._gKey !== gridKey) {
        flip._gKey = gridKey;
        var uList = showDays ? units : units.slice(1);
        grid.innerHTML = uList.map(function (u) {
          return '<span class="tkc-p"><b data-nolang><span></span><span></span></b><em data-nolang>' + u + "</em></span>";
        }).join('<span class="tkc-c" aria-hidden="true"></span>');
      }
      var urgency = (left > 0 && sec <= 60) ? "red" : (inProc || (left > 0 && left < 6 * 3600e3)) ? "hot" : "";
      flip.className = "tkc lm-v3-flip " + (showDays ? "xl" : "long") +
        (urgency ? " " + urgency : "") +
        (urgency === "red" ? " k" + (sec % 2) : "") +
        (left <= 0 ? " done" : "");
      var spans = grid.querySelectorAll("b > span");
      for (var i = 0; i < spans.length; i++) flipTile(spans[i], txt.charAt(i));
    }
    var tbar = st.querySelector("[data-lm-tbar]");
    if (tbar) {
      var sc = left <= 0 ? 0 : Math.max(0.02, Math.min(1, left / totalMs));
      tbar.style.transform = "scaleX(" + sc.toFixed(4) + ")";
    }
    if (left <= 0) {
      st.classList.remove("urgent");
      st.classList.add("expired");
      if (st.getAttribute("data-cd-armed") === "1" && !cdCrossedKeys["st:" + target]) {
        cdCrossedKeys["st:" + target] = 1;
        st.setAttribute("data-cd-hit", "1");
        return true;
      }
    } else {
      st.setAttribute("data-cd-armed", "1");
      st.classList.remove("expired");
      if (!inProc && left < 6 * 3600e3) st.classList.add("urgent");
      else st.classList.remove("urgent");
    }
    return false;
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
    var lang = curLangCode();
    var daySep = (lang.indexOf("zh") === 0 || lang === "hant" || lang === "") ? "天 " : "d ";
    return (d > 0 ? (d + daySep) : "") + pad2(h) + ":" + pad2(m) + ":" + pad2(sec);
  }
  function compactTokAmt(sym, num) {
    var v = Number(num) || 0;
    if (v <= 0) return "0 " + sym;
    if (sym === "LGNS") {
      if (v >= 10000) {
        var lang = curLangCode();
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
      if (cdTimer) { clearTimeout(cdTimer); cdTimer = null; }
      return;
    }
    if (document.hidden) {
      if (cdTimer) { clearTimeout(cdTimer); cdTimer = null; }
      return;
    }
    var root = document.getElementById("lm-root");
    if (!root) return;
    var els = root.querySelectorAll("[data-lm-cd]");
    var now = srvNow(), crossed = false;
    Array.prototype.forEach.call(els, function (el) {
      var target = Number(el.getAttribute("data-lm-cd")) || 0;
      if (!target) return;
      var left = target - now;
      if (left <= 0) {
        el.removeAttribute("data-nolang");
        el.textContent = el.getAttribute("data-cd-done") || T("已截止");
        el.classList.remove("urgent");
        el.classList.add("full");
        if (el.getAttribute("data-cd-armed") === "1" && !cdCrossedKeys["cd:" + target]) {
          cdCrossedKeys["cd:" + target] = 1;
          el.setAttribute("data-cd-hit", "1");
          crossed = true;
        }
      } else {
        el.setAttribute("data-cd-armed", "1");
        el.setAttribute("data-nolang", "");
        el.textContent = fmtCountdown(left);
        el.classList.remove("full");
        if (left < 6 * 3600e3) el.classList.add("urgent");
        else el.classList.remove("urgent");
      }
    });
    var stages = root.querySelectorAll("[data-lm-stage]");
    Array.prototype.forEach.call(stages, function (st) {
      if (updateFlipStage(st, now)) crossed = true;
    });
    if (crossed) {
      paintAll();
      return;
    }
    syncSrvClock();
    if (els.length || stages.length) {
      cdTimer = setTimeout(tickCountdowns, 1003 - (srvNow() % 1000));
    } else {
      cdTimer = null;
    }
  }
  function ensureCountdownTimer() {
    if (cdTimer) { clearTimeout(cdTimer); cdTimer = null; }
    if (!A.isCurrent(pageId)) return;
    if (!cdVisHooked) {
      cdVisHooked = true;
      document.addEventListener("visibilitychange", function () {
        if (!document.hidden && A.isCurrent(pageId)) ensureCountdownTimer();
      });
    }
    var root = document.getElementById("lm-root");
    if (root && root.querySelector("[data-lm-cd], [data-lm-stage]")) {
      tickCountdowns();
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
  function autoReinvestText(addr, enabled, ts) {
    var modeLabel = enabled
      ? "开启自动复投（每次分账满 0.005 AiLGNS 自动 0 Gas 复投拼车）"
      : "关闭自动复投（改为手动领取到钱包）";
    return "AiLGNS 撮合 LP · 设置自动复投偏好\n钱包地址：" + low(addr) + "\n模式：" + modeLabel + "\n时间：" + ts;
  }
  function exitText(addr, entryId, ts) { return "AiLGNS 撮合 LP · 申请到期撤出\n钱包地址：" + low(addr) + "\n份额编号：" + String(entryId || "") + "\n时间：" + ts; }
  function cancelExitText(addr, entryId, ts) { return "AiLGNS 撮合 LP · 取消撤出继续续期\n钱包地址：" + low(addr) + "\n份额编号：" + String(entryId || "") + "\n时间：" + ts; }
  function refundReqText(addr, entryId, ts) { return "AiLGNS 撮合 LP · 发车前申请原路退回\n钱包地址：" + low(addr) + "\n份额编号：" + String(entryId || "") + "\n时间：" + ts; }
  function cancelRefundText(addr, entryId, ts) { return "AiLGNS 撮合 LP · 取消退款继续拼车\n钱包地址：" + low(addr) + "\n份额编号：" + String(entryId || "") + "\n时间：" + ts; }
  function waiver7702Text(addr, delegate, ts) { return "AiLGNS 撮合 LP · EIP-7702 委托自担风险确认\n钱包地址：" + low(addr) + "\n委托合约：" + low(delegate) + "\n声明：本人确认该 EIP-7702 委托为本人知情授权，自愿向该地址收款并自行承担由此产生的一切链上风险\n时间：" + ts; }
  function canonicalizeAdminVal(v) {
    if (v === undefined) return undefined;
    if (v === null || typeof v === "boolean") return v;
    if (typeof v === "number") return isFinite(v) ? v : String(v);
    if (typeof v === "bigint") return String(v);
    if (typeof v === "string") {
      var t = v.trim();
      if (/^0x[0-9a-fA-F]{40}$/.test(t) || /^0x[0-9a-fA-F]{64}$/.test(t)) return t.toLowerCase();
      return v;
    }
    if (Array.isArray(v)) {
      return v.map(function (item) {
        var c = canonicalizeAdminVal(item);
        return c === undefined ? null : c;
      });
    }
    if (typeof v === "object") {
      var out = {};
      var ks = Object.keys(v).sort();
      for (var i = 0; i < ks.length; i++) {
        var c2 = canonicalizeAdminVal(v[ks[i]]);
        if (c2 !== undefined) out[ks[i]] = c2;
      }
      return out;
    }
    return String(v);
  }
  function adminParamsCanonical(action, payload) {
    var act = String(action || "").trim();
    var b = (payload && typeof payload === "object" && !Array.isArray(payload)) ? payload : {};
    var strip = { key: 1, sig: 1, ts: 1, adminAddr: 1, ref: 1, action: 1 };
    var norm = { action: act };
    var ks = Object.keys(b).sort();
    for (var i = 0; i < ks.length; i++) {
      var k = ks[i];
      if (strip[k]) continue;
      var c = canonicalizeAdminVal(b[k]);
      if (c !== undefined) norm[k] = c;
    }
    var keys = Object.keys(norm).sort();
    var ordered = {};
    for (var t = 0; t < keys.length; t++) ordered[keys[t]] = norm[keys[t]];
    return JSON.stringify(ordered);
  }
  function sha256HexClient(str) {
    var enc = new TextEncoder().encode(String(str || ""));
    return crypto.subtle.digest("SHA-256", enc).then(function (buf) {
      var bytes = new Uint8Array(buf);
      var out = "";
      for (var i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, "0");
      return out;
    });
  }
  function adminText(addr, action, ref, ts, paramsHash) {
    var txt = "AiLGNS 撮合 LP · 管理确认\n操作钱包：" + low(addr) + "\n动作：" + String(action || "") + "\n单号：" + String(ref || "-") + "\n时间：" + ts;
    if (paramsHash) txt += "\n参数摘要：" + low(paramsHash);
    return txt;
  }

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
    return d ? sideNetApr(d.apr, side || selSide) : (bt && bt.poolId === "glgns" ? 188 : 175);
  }
  function batchApyOf(bt, side) {
    var d = poolInfo && poolInfo.pools && bt && poolInfo.pools[bt.poolId];
    var sd = (bt && Number(bt.settleEveryDays)) || ((apiData && apiData.cfg && Number(apiData.cfg.settleEveryDays)) || 3);
    return d ? sideNetApy(d.apr, side || selSide, sd) : (bt && bt.poolId === "glgns" ? 548 : 467);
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

  function biDec(v) {
    if (typeof v === "bigint") return v;
    var s = String(v == null ? "" : v).trim();
    if (!s) return 0n;
    try { return BigInt(s); } catch (e) { return 0n; }
  }
  function hydratePoolInfo(raw) {
    if (!raw || !raw.pools || typeof raw.pools !== "object") return null;
    var map = {};
    POOLS.forEach(function (p) {
      var s = raw.pools[p.id];
      if (!s) return;
      map[p.id] = {
        id: p.id,
        r0: biDec(s.r0),
        r1: biDec(s.r1),
        sup: biDec(s.sup),
        bPx: Number(s.bPx) || 0,
        tvl: Number(s.tvl) || 0,
        stakedTvl: Number(s.stakedTvl) || 0,
        dailyAil: Number(s.dailyAil) || 0,
        apr: Number(s.apr) || 0,
        active: !!s.active,
        realEmit: !!s.realEmit
      };
    });
    if (!map.glgns && !map.lgns) return null;
    return {
      at: Number(raw.at) || 0,
      ailPx: Number(raw.ailPx) || 900,
      distDay: Number(raw.distDay) || 0,
      pools: map
    };
  }
  function serializePoolInfo(pi) {
    if (!pi || !pi.pools) return null;
    var out = {};
    Object.keys(pi.pools).forEach(function (k) {
      var m = pi.pools[k];
      if (!m) return;
      out[k] = {
        id: m.id,
        r0: String(m.r0 || 0n),
        r1: String(m.r1 || 0n),
        sup: String(m.sup || 0n),
        bPx: m.bPx, tvl: m.tvl, stakedTvl: m.stakedTvl,
        dailyAil: m.dailyAil, apr: m.apr, active: m.active, realEmit: m.realEmit
      };
    });
    return { at: pi.at || Date.now(), ailPx: pi.ailPx, distDay: pi.distDay, pools: out };
  }
  function savePoolSwr(pi) {
    var ser = serializePoolInfo(pi);
    if (!ser) return;
    try { localStorage.setItem(SWR_POOL_KEY, JSON.stringify(ser)); } catch (e) {}
    try { sessionStorage.setItem(SWR_KEY + ":pool2", JSON.stringify(ser)); } catch (e) {}
  }
  function savePublicSwr(api, reqAcct) {
    // 严格仅从匿名公开响应写入跨会话 localStorage，并投影剔除 thanksBoard.me 等一切个人化字段
    if (reqAcct || !api || !api.ok || api.isAdmin) return;
    try {
      var tb = api.thanksBoard && typeof api.thanksBoard === "object"
        ? {
            totalAil: api.thanksBoard.totalAil,
            activeAil: api.thanksBoard.activeAil,
            contributorCount: api.thanksBoard.contributorCount,
            top: Array.isArray(api.thanksBoard.top) ? api.thanksBoard.top : [],
            me: null
          }
        : null;
      var pub = {
        ok: true, v: api.v, open: api.open, noKv: api.noKv,
        cfg: api.cfg, chain: api.chain, poolInfo: api.poolInfo || null,
        matchSummary: api.matchSummary, quota: api.quota,
        batches: api.batches, stats: api.stats, settles: api.settles,
        thanksBoard: tb, isAdmin: false,
        myBlocked: null, myEntries: [], myEip7702: null, mySummary: null, myPayouts: []
      };
      localStorage.setItem(SWR_PUB_KEY, JSON.stringify({ at: Date.now(), api: pub }));
    } catch (e) {}
  }
  function hasFreshServerPools(api) {
    var pi = api && api.poolInfo;
    if (!pi || !pi.pools || !pi.pools.glgns || !pi.pools.lgns) return false;
    var at = Number(pi.at) || 0;
    if (!(at > 0)) return false;
    var age = Date.now() - at;
    // 兼容设备本地时钟偏差（允许快 10 分钟内、慢 5 分钟内），按两池有效 TVL 判断完整性（兼容合法 0 APR）
    return age > -600000 && age < 300000 && Number(pi.pools.glgns.tvl) > 0 && Number(pi.pools.lgns.tvl) > 0;
  }
  function stripPersonalFields(api) {
    if (!api || typeof api !== "object") return;
    api.myBlocked = null;
    api.myEntries = [];
    api.myEip7702 = null;
    api.myAutoReinvest = null;
    api.mySummary = null;
    api.myPayouts = [];
    if (api.thanksBoard && typeof api.thanksBoard === "object") api.thanksBoard.me = null;
  }
  function invalidateApiInFlight() {
    apiReqSeq++;
    apiDoneSeq = apiReqSeq;
    apiAuthPid = 0;
    apiAuthAcct = "";
    personalLoaded = false;
    personalLoadedAcct = "";
    personalSyncFailed = false;
  }
  function loadPublicFast(reqPid) {
    var ctrl = typeof AbortController === "function" ? new AbortController() : null;
    var to = ctrl ? setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, 12000) : null;
    var clearTo = function () { if (to) { clearTimeout(to); to = null; } };
    var fOpts = ctrl ? { signal: ctrl.signal } : {};
    return fetch("/api/lpmatch", fOpts)
      .then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      })
      .then(function (j) {
        clearTo();
        if (!j || !j.ok || j.isAdmin) return null;
        savePublicSwr(j, "");
        if (j.poolInfo) {
          var hp = hydratePoolInfo(j.poolInfo);
          if (hp && (!poolInfo || !poolInfo.at || (hp.at > 0 && hp.at >= poolInfo.at))) {
            poolInfo = hp;
            savePoolSwr(hp);
          }
        }
        if (!A.isCurrent(reqPid) || isAdminRoute() || (apiData && apiData.isAdmin)) return j;
        // 仅当本页尚未收到当前账户的权威 loadApi 回包时，立即用边缘缓存公共数据秒绘页面（绝不覆盖权威个人回包）
        var curA = account || "";
        if (apiAuthPid === reqPid && apiAuthAcct === curA) return j;
        var nextApi = applyGuardToApi(j);
        // 若此前同账户已命中 sessionStorage 个人缓存，保留其个人字段等待 L2 权威同步刷新，避免界面闪烁
        if (apiData && curA && personalLoaded && personalLoadedAcct === curA) {
          nextApi.myBlocked = apiData.myBlocked;
          nextApi.myEntries = apiData.myEntries;
          nextApi.myEip7702 = apiData.myEip7702;
          nextApi.myAutoReinvest = apiData.myAutoReinvest;
          nextApi.mySummary = apiData.mySummary;
          nextApi.myPayouts = apiData.myPayouts;
          if (nextApi.thanksBoard && apiData.thanksBoard) nextApi.thanksBoard.me = apiData.thanksBoard.me;
          personalSyncFailed = false;
        } else {
          personalLoaded = !curA;
          personalLoadedAcct = "";
          // 仅匿名态清空失败标记；已连钱包且个人数据尚未就绪时，绝不覆盖 L2 已置位的 personalSyncFailed，确保重试按钮不丢失
          if (!curA) personalSyncFailed = false;
        }
        apiData = nextApi;
        showAdminTab = false;
        previewCustomer = false;
        if (tab === "admin") tab = "match";
        autoPickDefaultCoin();
        paintAll();
        return j;
      })
      .catch(function () {
        clearTo();
        return null;
      });
  }

  function paintLoadError(errMsg) {
    var body = document.getElementById("lm-body");
    if (!body || apiData) return;
    var adm = isAdminRoute();
    var altHtml = (adm && location.hostname === "ailgns.dev")
      ? ' <a class="en-un-btn ghost" href="https://ailgnsotc.com/#/lpmatch/admin" rel="noopener">🚀 ' + T("切直连备用入口") + " (ailgnsotc.com)</a>"
      : "";
    body.innerHTML =
      '<div class="en-loading" style="padding:28px 16px;text-align:center">' +
        '<div style="font-size:15px;font-weight:700;color:#b45309;margin-bottom:8px">⚠️ ' + T(adm ? "专户工作台数据暂时拉取失败" : "拼车数据暂时拉取失败") + "</div>" +
        '<div class="muted" style="font-size:13px;margin-bottom:14px">' + T("网络或节点短暂繁忙，链上资产与账本不受影响。") + (errMsg ? " (" + esc(errMsg) + ")" : "") + "</div>" +
        '<div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap">' +
          '<button type="button" class="en-go" id="lm-retry-load">🔄 ' + T("立即重新加载") + "</button>" +
          altHtml +
        "</div>" +
      "</div>";
    var btn = document.getElementById("lm-retry-load");
    if (btn) {
      btn.onclick = function () {
        body.innerHTML = adm ? ('<div class="en-loading">' + T("正在读取专户工作台数据…") + "</div>") : renderBodySkeletonHtml();
        refreshAll({ initial: true, fresh: true });
      };
    }
  }

  function loadApi(opts) {
    var allowPub = !!(opts && opts.allowPublicCache);
    var forceFresh = !!(opts && opts.fresh);
    var requireSuccess = !!(opts && opts.requireSuccess);
    var maxRetries = requireSuccess ? 1 : 2;
    var reqPid = pageId;
    var reqAcct = account || "";
    var reqAdm = isAdminRoute();
    var reqSeq = ++apiReqSeq;
    var hdrs = {};
    if (reqAdm) {
      syncAdminKey();
      if (adminKeyInput) hdrs["x-key"] = adminKeyInput;
    } else {
      adminKeyInput = "";
    }
    var usePub = allowPub && !forceFresh && !requireSuccess && !reqAdm && !reqAcct && !hdrs["x-key"];
    var qs = usePub ? "" : ("?_t=" + Date.now() + (reqAcct ? "&a=" + encodeURIComponent(reqAcct) : "") + (forceFresh ? "&fresh=1" : ""));
    var reqOpts = usePub ? { headers: hdrs } : { cache: "no-store", headers: hdrs };

    function fetchOnce(attempt) {
      var ctrl = typeof AbortController === "function" ? new AbortController() : null;
      var to = ctrl ? setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, 28000) : null;
      var clearTo = function () { if (to) { clearTimeout(to); to = null; } };
      var fOpts = ctrl ? Object.assign({}, reqOpts, { signal: ctrl.signal }) : reqOpts;
      var url = "/api/lpmatch" + (attempt > 0 && !usePub ? (qs + "&r=" + attempt) : qs);
      return fetch(url, fOpts)
        .then(function (r) {
          if (!r.ok) throw new Error("HTTP " + r.status);
          return r.json();
        })
        .then(function (j) {
          clearTo();
          // R1-1/R3-1 防乱序覆盖：校验请求发出时的页面/账户/路由与单调序号仍有效，过期或异账户回包直接丢弃（严格模式下强制 reject 阻断转账）
          if (!A.isCurrent(reqPid) || isAdminRoute() !== reqAdm || (account || "") !== reqAcct || reqSeq < apiDoneSeq) {
            if (requireSuccess) throw new Error(T("页面状态或钱包账户已变化，已停止转账，请重试"));
            return apiData;
          }
          apiDoneSeq = reqSeq;
          if (!j || !j.ok) throw new Error((j && j.error) || "BAD_DATA");
          var freshObj = applyGuardToApi(j);
          apiData = freshObj;
          if (freshObj.poolInfo) {
            var hp = hydratePoolInfo(freshObj.poolInfo);
            if (hp && (!poolInfo || !poolInfo.at || (hp.at > 0 && hp.at >= poolInfo.at))) {
              poolInfo = hp;
              savePoolSwr(hp);
            }
          }
          if (reqAdm) {
            if (freshObj.isAdmin) {
              showAdminTab = true;
              tab = "admin";
              apiAuthPid = reqPid;
              apiAuthAcct = reqAcct;
              personalLoaded = true;
              personalLoadedAcct = reqAcct;
              personalSyncFailed = false;
            } else {
              showAdminTab = false;
              previewCustomer = false;
              if (modalState && (modalState.running || modalState.deploying)) return freshObj;
              adminKeyInput = "";
              try { sessionStorage.removeItem(KEY_CACHE); localStorage.removeItem("fbKey"); } catch (e) {}
              if (A.isCurrent(reqPid)) renderAdminLogin(reqPid, "口令不对或已失效，请重新输入");
              return freshObj;
            }
          } else {
            showAdminTab = false;
            previewCustomer = false;
            apiAuthPid = reqPid;
            apiAuthAcct = reqAcct;
            personalLoaded = true;
            personalLoadedAcct = reqAcct;
            personalSyncFailed = false;
            if (tab === "admin") tab = "match";
            savePublicSwr(freshObj, reqAcct);
            try {
              sessionStorage.setItem(SWR_KEY, JSON.stringify({ at: Date.now(), a: reqAcct, api: freshObj }));
            } catch (e) {}
          }
          return freshObj;
        })
        .catch(function (err) {
          clearTo();
          if (!A.isCurrent(reqPid) || isAdminRoute() !== reqAdm || (account || "") !== reqAcct || reqSeq < apiDoneSeq) {
            if (requireSuccess) throw new Error(T("页面状态或钱包账户已变化，已停止转账，请重试"));
            return apiData;
          }
          if (attempt < maxRetries) {
            if (!apiData) {
              var bEl = document.getElementById("lm-body");
              if (bEl) bEl.innerHTML = '<div class="en-loading">' + T(reqAdm ? "正在读取专户工作台数据…" : "正在读取拼车期次与实时年化…") + "（" + T("节点繁忙，自动重试") + " " + (attempt + 1) + "/" + maxRetries + "…）</div>";
            }
            var waitMs = attempt === 0 ? (1500 + Math.floor(Math.random() * 600)) : (3000 + Math.floor(Math.random() * 900));
            return new Promise(function (resolve, reject) {
              setTimeout(function () {
                if (!A.isCurrent(reqPid) || isAdminRoute() !== reqAdm || (account || "") !== reqAcct || reqSeq < apiDoneSeq) {
                  if (requireSuccess) return reject(new Error(T("页面状态或钱包账户已变化，已停止转账，请重试")));
                  return resolve(apiData);
                }
                fetchOnce(attempt + 1).then(resolve, reject);
              }, waitMs);
            });
          }
          var em = err && err.name === "AbortError" ? T("请求超时") : String((err && err.message) || T("网络异常")).slice(0, 60);
          if (requireSuccess) {
            throw new Error("🚫 " + T("核验最新拼车期次与额度失败，已停止转账，请稍后重试") + " (" + em + ")");
          }
          if (!apiData) {
            paintLoadError(em);
          } else if (!reqAdm && reqAcct && !personalLoaded) {
            personalSyncFailed = true;
            if (tab === "mine") paintBody();
          }
          return apiData;
        });
    }
    return fetchOnce(0);
  }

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
    var hasEp = cachedEpoch.val > 0 && (Date.now() - cachedEpoch.at < 600000);
    var calls = [
      ["eth_call", [{ to: CLOCK, data: SEL.curEpoch }, "latest"]],
      ["eth_call", [{ to: PAIR_DAI, data: SEL.reserves }, "latest"]],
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
      var distDay = Number(bi(rs[2]) || 0n);
      var headBlk = rs[3] || {};
      var headNum = headBlk.number ? Number(bi(headBlk.number)) : 0;
      var headTs = headBlk.timestamp ? Number(bi(headBlk.timestamp)) : 0;
      var wBase = 4 + POOLS.length * 6;
      var finish = function (ws, dailyMap) {
        cachedEpoch = { val: epoch, at: Date.now() };
        try { localStorage.setItem(EPOCH_CACHE_K, JSON.stringify(cachedEpoch)); } catch (e) {}
        var map = {};
        POOLS.forEach(function (p, i) {
          var b = 4 + i * 6;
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
          var realDaily = dailyMap ? Number(dailyMap[p.pair.toLowerCase()] || 0) : 0;
          var dailyAil = (status === 1 && realDaily > 0)
            ? realDaily
            : ((status === 1 && weightBps > 0 && capBps > 0) ? (EPOCH_BUDGET_AIL * (weightBps / 10000) * (capBps / 10000) / 7) : 0);
          var apr = (dailyAil > 0 && stakedTvl > 1000) ? ((dailyAil * 365 * ailPx) / stakedTvl * 100) : 0;
          map[p.id] = { id: p.id, r0: r0, r1: r1, sup: sup, bPx: bPx, tvl: tvl, stakedTvl: stakedTvl, dailyAil: dailyAil, apr: apr, active: status === 1, realEmit: realDaily > 0 };
        });
        poolInfo = { at: Date.now(), ailPx: ailPx, distDay: distDay, pools: map };
        savePoolSwr(poolInfo);
        return poolInfo;
      };
      var pDaily = loadRealDailyEmit(distDay, headNum, headTs);
      if (hasEp && epoch === cachedEpoch.val && rs.length >= wBase + POOLS.length * 2) {
        return pDaily.then(function (dm) { return finish(rs.slice(wBase), dm); });
      }
      var wCalls = [];
      POOLS.forEach(function (p) {
        wCalls.push(["eth_call", [{ to: GAUGE_VOT, data: SEL.weightOf + u(epoch) + u(p.pair) }, "latest"]]);
        wCalls.push(["eth_call", [{ to: GAUGE_VOT, data: SEL.weightOf + u(Math.max(1, epoch - 1)) + u(p.pair) }, "latest"]]);
      });
      return Promise.all([A.rpcMany(wCalls), pDaily]).then(function (arr) { return finish(arr[0], arr[1]); });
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
    var mySeq = ++vaultLocksSeq;
    if (!vault || !showAdminTab) { vaultLocks = null; vaultLocksFailedVault = ""; return Promise.resolve(); }
    var targetVault = low(vault);
    var isStale = function () {
      var curV = apiData && apiData.cfg && apiData.cfg.vault;
      return mySeq !== vaultLocksSeq || low(curV || "") !== targetVault;
    };
    // EIP-1898 规范区块哈希快照：先获取单一 latest 区块头并校验 number/hash/timestamp，全轮全部 eth_call 强制绑定 { blockHash, requireCanonical: true }，发布前复核该高度规范哈希未发生重组
    return A.rpcMany([["eth_getBlockByNumber", ["latest", false]]]).then(function (br) {
      if (isStale()) return;
      var blkObj = Array.isArray(br) ? br[0] : null;
      var blockNumHex = blkObj && typeof blkObj === "object" ? blkObj.number : "";
      var blockHash = blkObj && typeof blkObj === "object" ? blkObj.hash : "";
      var tsHex = blkObj && typeof blkObj === "object" ? blkObj.timestamp : "";
      if (typeof blockNumHex !== "string" || !/^0x[0-9a-fA-F]+$/.test(blockNumHex)) throw new Error("BAD_BLOCK_NUM");
      if (typeof blockHash !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(blockHash)) throw new Error("BAD_BLOCK_HASH");
      if (typeof tsHex !== "string" || !/^0x[0-9a-fA-F]+$/.test(tsHex)) throw new Error("BAD_BLOCK_TS");
      var blockHashNorm = blockHash.toLowerCase();
      var snapTsBig = BigInt(tsHex);
      if (snapTsBig <= 0n || snapTsBig > 8640000000000n) throw new Error("BAD_BLOCK_TS");
      var snapTs = Number(snapTsBig);
      var callTag = { blockHash: blockHashNorm, requireCanonical: true };
      return A.rpcMany([
        ["eth_call", [{ to: TURBINE, data: SEL.turbClaimed + u(vault) }, callTag]],
        ["eth_call", [{ to: TURBINE, data: SEL.turbLocksOf + u(vault) }, callTag]]
      ]).then(function (rs) {
        if (isStale()) return;
        if (!Array.isArray(rs) || rs.length < 2) throw new Error("RPC_SHORT");
        var wHex = rs[0], hex = rs[1];
        if (typeof wHex !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(wHex)) throw new Error("BAD_WAIT");
        if (typeof hex !== "string" || !/^0x[0-9a-fA-F]{128,}$/.test(hex)) throw new Error("BAD_LOCKS_HDR");
        var waitAmt = bi(wHex);
        var arrOff = bi(word(hex, 0));
        var nBig = bi(word(hex, 1));
        if (arrOff !== 32n || nBig > 10000n) throw new Error("BAD_LOCKS_ABI");
        var n = Number(nBig);
        var expectedExactLen = 2 + (2 + n) * 64;
        if (!Number.isSafeInteger(n) || hex.length !== expectedExactLen) throw new Error("BAD_LOCKS_LEN");
        var ids = [], seenIds = new Set();
        for (var i = 0; i < n; i++) {
          var lid = bi(word(hex, 2 + i));
          var lidKey = lid.toString();
          if (seenIds.has(lidKey)) throw new Error("DUPLICATE_LOCK_ID");
          seenIds.add(lidKey);
          ids.push(lid);
        }
        // 不跨快照缓存已领取状态（防链重组/旧块漏计）；每批 20 条全量在同一 blockHash 快照下核验全部锁仓 ID
        var CHUNK = 20, lockRaw = new Array(ids.length);
        var fetchLockChunks = function (startIdx) {
          if (isStale()) return Promise.resolve(false);
          if (startIdx >= ids.length) return Promise.resolve(true);
          var slice = ids.slice(startIdx, startIdx + CHUNK);
          var cBatch = slice.map(function (id) { return ["eth_call", [{ to: TURBINE, data: SEL.turbLockOf + u(id) }, callTag]]; });
          return A.rpcMany(cBatch).then(function (part) {
            if (isStale()) return false;
            if (!Array.isArray(part) || part.length !== slice.length) throw new Error("LOCK_BATCH_MISMATCH");
            for (var k = 0; k < slice.length; k++) {
              var item = part[k];
              if (typeof item !== "string" || !/^0x[0-9a-fA-F]{256}$/.test(item)) throw new Error("LOCK_ITEM_INVALID");
              lockRaw[startIdx + k] = item;
            }
            return fetchLockChunks(startIdx + CHUNK);
          });
        };
        var parseQuoteSafe = function (rawHex) {
          if (typeof rawHex !== "string" || !/^0x[0-9a-fA-F]{192}$/.test(rawHex)) return null;
          return { buy: bi(word(rawHex, 0)), fee: bi(word(rawHex, 1)), total: bi(word(rawHex, 2)) };
        };
        var withTimeout = function (p, ms) {
          return new Promise(function (resolve) {
            var done = false;
            var t = setTimeout(function () { if (!done) { done = true; resolve(null); } }, ms);
            Promise.resolve(p).then(function (v) { if (!done) { done = true; clearTimeout(t); resolve(v); } }, function () { if (!done) { done = true; clearTimeout(t); resolve(null); } });
          });
        };
        var pWaitQ = waitAmt > 0n
          ? withTimeout(A.rpcMany([["eth_call", [{ to: TURBINE, data: SEL.turbQuote + u(waitAmt) }, callTag]]]).then(function (qr) {
              return parseQuoteSafe(qr && qr[0]);
            }).catch(function () { return null; }), 5000)
          : Promise.resolve(null);
        var pUnitQ = withTimeout(A.rpcMany([["eth_call", [{ to: TURBINE, data: SEL.turbQuote + u(10n ** 18n) }, callTag]]]).then(function (ur) {
          return parseQuoteSafe(ur && ur[0]);
        }).catch(function () { return null; }), 4000);
        return Promise.all([fetchLockChunks(0), pWaitQ, pUnitQ]).then(function (allRes) {
          if (allRes[0] !== true || isStale()) return;
          // 发布快照前复核同一区块高度的规范区块哈希未因重组发生变化
          return A.rpcMany([["eth_getBlockByNumber", [blockNumHex, false]]]).then(function (vr) {
            if (isStale()) return;
            var vBlk = Array.isArray(vr) ? vr[0] : null;
            var vHash = vBlk && typeof vBlk === "object" && typeof vBlk.hash === "string" ? vBlk.hash.toLowerCase() : "";
            if (vHash !== blockHashNorm) throw new Error("BLOCK_REORG_DETECTED");
            var readyIds = [], readyAmt = 0n, lockedAmt = 0n, lockedCount = 0, nextUnlockAt = 0;
            for (var j = 0; j < ids.length; j++) {
              var h = lockRaw[j];
              if (typeof h !== "string" || h.length !== 258) throw new Error("LOCK_SLOT_MISSING");
              var ownerWord = word(h, 0).replace(/^0x/, "").toLowerCase();
              if (!/^0{24}[0-9a-f]{40}$/.test(ownerWord) || ("0x" + ownerWord.slice(24)) !== targetVault) throw new Error("LOCK_OWNER_MISMATCH");
              var amt = bi(word(h, 1));
              var atBig = bi(word(h, 2));
              if (atBig > 8640000000000n) throw new Error("BAD_LOCK_AT");
              var at = Number(atBig);
              var doneRaw = bi(word(h, 3));
              if (doneRaw !== 0n && doneRaw !== 1n) throw new Error("BAD_LOCK_DONE");
              if (doneRaw === 1n) continue;
              if (amt <= 0n) continue;
              if (at <= snapTs) { readyIds.push(ids[j]); readyAmt += amt; }
              else {
                lockedCount++;
                lockedAmt += amt;
                var atMs = at * 1000;
                if (!nextUnlockAt || atMs < nextUnlockAt) nextUnlockAt = atMs;
              }
            }
            vaultLocksFailedVault = "";
            vaultLocks = { ok: true, vault: targetVault, blockNum: blockNumHex, blockHash: blockHashNorm, snapTs: snapTs, totalLocks: n, waitAmt: waitAmt, readyIds: readyIds, readyAmt: readyAmt, lockedAmt: lockedAmt, lockedCount: lockedCount, nextUnlockAt: nextUnlockAt, quote: allRes[1], unitQuote: allRes[2] };
          });
        });
      });
    }).catch(function () {
      if (!isStale()) {
        vaultLocks = null;
        vaultLocksFailedVault = targetVault;
      }
    });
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

  function loadOtcSaved() {
    var now = Date.now();
    if (otcSavedAll && (now - otcSavedAt) < 300000) return Promise.resolve(otcSavedAll);
    if (otcSavedInFlight) return otcSavedInFlight;
    otcSavedInFlight = fetch("/api/saved")
      .then(function (r) { return r && r.ok ? r.json() : null; })
      .then(function (j) {
        otcSavedInFlight = null;
        var a = j && j.all;
        var dai = Number(a && a.dai), n = Number(a && a.n), vol = Number(a && a.vol);
        if (isFinite(dai) && dai > 0) {
          otcSavedAll = { dai: dai, n: isFinite(n) && n > 0 ? Math.round(n) : 0, vol: isFinite(vol) && vol > 0 ? vol : 0 };
          otcSavedAt = Date.now();
        }
        return otcSavedAll;
      }, function () { otcSavedInFlight = null; return otcSavedAll; });
    return otcSavedInFlight;
  }

  function refreshAll(opts) {
    var curPid = pageId;
    var initial = !!(opts && opts.initial);
    var admRoute = isAdminRoute();
    var repaint = function () { if (A.isCurrent(curPid) && apiData) paintAll(); };
    // 非阻塞并发加载：首屏允许匿名公开走边缘短缓存；写操作或手动刷新带 fresh=1 穿透后端短快照确保立即可见，连钱包/切号走 fresh=false 共享快照
    var wantFresh = (opts && typeof opts.fresh === "boolean") ? opts.fresh : !initial;
    var pApi = loadApi({ allowPublicCache: initial && !admRoute && !account, fresh: wantFresh }).then(function (resApi) {
      if (!A.isCurrent(curPid)) return;
      if (!resApi) {
        return loadPools().then(repaint);
      }
      autoPickDefaultCoin();
      paintAll();
      // 涡轮、域名核验与全站 OTC 累计省费在后台静默补齐，绝不卡首屏
      loadVaultTurbine().then(repaint);
      loadDomainVerify().then(repaint);
      loadOtcSaved().then(repaint);
      if (!initial || admRoute || !hasFreshServerPools(resApi)) {
        return loadPools().then(repaint);
      }
    }, function () {
      if (A.isCurrent(curPid)) return loadPools().then(repaint);
    });
    var pBals = loadUserBals().then(function () {
      if (!A.isCurrent(curPid) || !apiData) return;
      autoPickDefaultCoin();
      paintAll();
    });
    return Promise.all([pApi, pBals]);
  }

  // ---------- 2. 辅助计算 ----------
  function batches() { return (apiData && apiData.batches) || []; }
  function openBatches() { return batches().filter(function (b) { return b.status === "open"; }); }
  function activeBatches() { return batches().filter(function (b) { return b.status === "active"; }); }
  function curBatch() { return openBatches().find(function (b) { return b.id === selBatchId; }) || openBatches()[0] || null; }
  function sideNetApr(officialApr, side) {
    var cfg = (apiData && apiData.cfg) || {};
    var bps = Number(cfg.recoupBps) || 600;
    var sideBps = side === "ail" ? (Number(cfg.ailSideBps) || 5000) : (Number(cfg.tokBSideBps) || 4000);
    return officialApr > 0 ? officialApr * (1 - bps / 10000) * (sideBps / 5000) : 0;
  }
  function sideNetApy(officialApr, side, settleDays) {
    var net = sideNetApr(officialApr, side);
    var cfg = (apiData && apiData.cfg) || {};
    var sd = Math.max(1, Number(settleDays) || Number(cfg.settleEveryDays) || 3);
    return net > 0 ? compoundPct(net, 365, sd) : 0;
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
  function batchRemainAilNeed(ob) {
    if (!ob) return 0;
    var allocs = apiData && apiData.matchSummary && !apiData.matchSummary.balanceCheckFailed && Array.isArray(apiData.matchSummary.allocations)
      ? apiData.matchSummary.allocations
      : [];
    var al = null;
    for (var i = 0; i < allocs.length; i++) {
      if (allocs[i] && allocs[i].batchId === ob.id) { al = allocs[i]; break; }
    }
    var need = al
      ? Math.max(0, (Number(al.demandAil) || 0) - (Number(al.allocatedAil) || 0))
      : Math.max(0, (Number(ob.tokBQueuedAilEq) || 0) - (Number(ob.matchableAilEq) || 0));
    var qb = batchSideQuota(ob, "ail");
    if (qb.isFull) return 0;
    if (!qb.unlimited && isFinite(qb.remAil)) need = Math.min(need, Math.max(0, qb.remAil));
    return need > 1e-6 ? need : 0;
  }
  function planAilYield(amtAil, sideDai, availList, ailPx, lockDef, settleDef) {
    var list = Array.isArray(availList) ? availList.slice() : [];
    var rows = list.map(function (ob) {
      var pd = poolInfo && poolInfo.pools && poolInfo.pools[ob.poolId];
      var apr = pd ? sideNetApr(pd.apr, "ail") : 0;
      return {
        bt: ob,
        poolId: ob.poolId,
        poolName: (POOL_MAP[ob.poolId] && POOL_MAP[ob.poolId].name) || ob.poolName || ob.poolId,
        apr: apr,
        needAil: batchRemainAilNeed(ob),
        lockDays: Number(ob.lockDays) || lockDef || 30,
        settleDays: Number(ob.settleEveryDays) || settleDef || 3
      };
    });
    var ready = Boolean(poolInfo && poolInfo.pools && amtAil > 0 && sideDai > 0 && ailPx > 0 && rows.length > 0 && rows.some(function (r) { return r.apr > 0; }));
    var posRows = rows.filter(function (r) { return r.apr > 0; });
    var boundRows = posRows.length ? posRows : rows;
    var aprs = boundRows.map(function (r) { return r.apr; });
    var minApr = aprs.length ? Math.min.apply(null, aprs) : 0;
    var maxApr = aprs.length ? Math.max.apply(null, aprs) : 0;
    var minRow = boundRows.slice().sort(function (a, b) { return a.apr - b.apr; })[0] || rows[0] || null;
    var maxRow = boundRows.slice().sort(function (a, b) { return b.apr - a.apr; })[0] || rows[0] || null;

    var parts = [];
    var left = amtAil > 0 ? amtAil : 0;
    for (var i = 0; i < rows.length; i++) {
      if (left <= 1e-6) break;
      var r = rows[i];
      if (r.needAil > 1e-6) {
        var take = Math.min(left, r.needAil);
        if (take > 1e-6) {
          parts.push({
            bt: r.bt, poolId: r.poolId, poolName: r.poolName,
            apr: r.apr, amtAil: take, needAil: r.needAil,
            lockDays: r.lockDays, settleDays: r.settleDays
          });
          left = Math.max(0, left - take);
        }
      }
    }
    var unmatchedAil = left > 1e-6 ? left : 0;
    var isRange = (rows.length > 1 && parts.length === 0 && maxApr > minApr + 0.5);
    var mode = isRange ? "range" : (unmatchedAil > 1e-6 && parts.length > 0 ? "partial" : (parts.length > 1 ? "split" : "single"));

    var every3Dai = 0, fullLockDai = 0, yrDai = 0, yrCompDai = 0;
    var minEvery3Dai = 0, maxEvery3Dai = 0, minFullLockDai = 0, maxFullLockDai = 0, minYrDai = 0, maxYrDai = 0;
    var effNetApr = 0, effCompPct = 0;
    var effLockDays = lockDef || 30, effSettleDays = settleDef || 3;

    if (ready) {
      if (mode === "range") {
        var lLock = (minRow && minRow.lockDays) || effLockDays;
        var lSettle = (minRow && minRow.settleDays) || effSettleDays;
        var hLock = (maxRow && maxRow.lockDays) || effLockDays;
        var hSettle = (maxRow && maxRow.settleDays) || effSettleDays;
        minEvery3Dai = sideDai * (minApr / 100) * lSettle / 365;
        maxEvery3Dai = sideDai * (maxApr / 100) * hSettle / 365;
        minFullLockDai = sideDai * (minApr / 100) * lLock / 365;
        maxFullLockDai = sideDai * (maxApr / 100) * hLock / 365;
        minYrDai = sideDai * (minApr / 100);
        maxYrDai = sideDai * (maxApr / 100);
        effNetApr = minApr;
      } else {
        var calcItems = parts.slice();
        if (unmatchedAil > 1e-6 && minRow) {
          calcItems.push({
            bt: minRow.bt, poolId: minRow.poolId, poolName: minRow.poolName,
            apr: minRow.apr, amtAil: unmatchedAil, needAil: 0,
            lockDays: minRow.lockDays, settleDays: minRow.settleDays
          });
        } else if (!calcItems.length && rows[0]) {
          calcItems.push({
            bt: rows[0].bt, poolId: rows[0].poolId, poolName: rows[0].poolName,
            apr: rows[0].apr, amtAil: amtAil, needAil: rows[0].needAil,
            lockDays: rows[0].lockDays, settleDays: rows[0].settleDays
          });
        }
        if (calcItems.length === 1) {
          effLockDays = calcItems[0].lockDays;
          effSettleDays = calcItems[0].settleDays;
        }
        var sumAil = calcItems.reduce(function (s, it) { return s + it.amtAil; }, 0);
        for (var j = 0; j < calcItems.length; j++) {
          var it = calcItems[j];
          var share = sumAil > 0 ? (it.amtAil / sumAil) : 0;
          var pDai = sideDai * share;
          every3Dai += pDai * (it.apr / 100) * it.settleDays / 365;
          fullLockDai += pDai * (it.apr / 100) * it.lockDays / 365;
          yrDai += pDai * (it.apr / 100);
          yrCompDai += pDai * (compoundPct(it.apr, 365, it.settleDays) / 100);
        }
        effNetApr = sideDai > 0 ? (yrDai / sideDai) * 100 : 0;
        effCompPct = sideDai > 0 ? (yrCompDai / sideDai) * 100 : 0;
      }
    }

    return {
      ready: ready,
      mode: mode,
      rows: rows,
      parts: parts,
      unmatchedAil: unmatchedAil,
      minApr: minApr,
      maxApr: maxApr,
      minRow: minRow,
      maxRow: maxRow,
      effNetApr: effNetApr,
      effCompPct: effCompPct,
      effLockDays: effLockDays,
      effSettleDays: effSettleDays,
      every3Dai: every3Dai,
      every3Ail: ailPx > 0 ? every3Dai / ailPx : 0,
      fullLockDai: fullLockDai,
      fullLockAil: ailPx > 0 ? fullLockDai / ailPx : 0,
      yrDai: yrDai,
      yrAil: ailPx > 0 ? yrDai / ailPx : 0,
      minEvery3Ail: ailPx > 0 ? minEvery3Dai / ailPx : 0,
      maxEvery3Ail: ailPx > 0 ? maxEvery3Dai / ailPx : 0,
      minFullLockAil: ailPx > 0 ? minFullLockDai / ailPx : 0,
      maxFullLockAil: ailPx > 0 ? maxFullLockDai / ailPx : 0,
      minYrAil: ailPx > 0 ? minYrDai / ailPx : 0,
      maxYrAil: ailPx > 0 ? maxYrDai / ailPx : 0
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
    var ts = Date.now();
    var body = Object.assign({ action: action, ref: ref || "-" }, extra || {});
    if (!body.opId) {
      var rnd = Math.random().toString(36).slice(2, 10);
      body.opId = "OP-" + ts.toString(36) + "-" + rnd;
    }
    if (adminKeyInput) { body.key = adminKeyInput; return Promise.resolve(body); }
    return K().ready().then(function () {
      account = low(K().account());
      return sha256HexClient(adminParamsCanonical(action, body));
    }).then(function (fullHash) {
      var paramsHash = fullHash.slice(0, 32);
      say(T("请在钱包里签名确认本次管理操作（0 Gas，不花钱）…"), "");
      return A.wallets.ask(A.wallet.get(), { method: "personal_sign", params: [utf8hex(adminText(account, action, ref || "-", ts, paramsHash)), account] });
    }).then(function (sig) {
      body.adminAddr = account; body.ts = ts; body.sig = sig; return body;
    });
  }

  var CUST_ZERO_GAS_ACTIONS = { sync_user: 1, request_claim: 1, reinvest_claim: 1, request_exit: 1, cancel_exit: 1, request_refund: 1, cancel_refund: 1, confirm_7702_waiver: 1 };
  function postApi(body) {
    var hdrs = { "content-type": "application/json" };
    if (adminKeyInput) hdrs["x-key"] = adminKeyInput;
    var act = body && typeof body.action === "string" ? body.action : "";
    return fetch("/api/lpmatch", { method: "POST", headers: hdrs, body: JSON.stringify(body) })
      .then(function (r) {
        return r.text().then(function (txt) {
          var j = null;
          try { j = JSON.parse(txt); } catch (e) {}
          if (!j || !j.ok) {
            var fallbackMsg;
            if (CUST_ZERO_GAS_ACTIONS[act]) {
              fallbackMsg = T("链上核验或网络暂时繁忙") + "（HTTP " + r.status + "），" + T("请先点「刷新状态」确认结果，如未生效请 3 秒后再点一次");
            } else if (act === "join") {
              fallbackMsg = T("服务器暂时繁忙") + "（HTTP " + r.status + "），" + T("如链上转账已发出请勿重复转币，请稍后刷新或点「刷新状态」核验入账");
            } else if (act === "acquire_payout_locks" || act === "acquire_batch_locks") {
              fallbackMsg = "锁单没等到服务器回话（HTTP " + r.status + "）。这一步还没有发币，请等 3 分钟再点一次，或少勾一些";
            } else {
              fallbackMsg = "服务器返回异常（HTTP " + r.status + "），如链上交易已发出严禁重发，请点「一键核销」";
            }
            var err = new Error((j && j.error) || fallbackMsg);
            if (j && j.code) err.code = j.code;
            if (j) err.data = j;
            err.httpStatus = r.status;
            throw err;
          }
          return j;
        });
      });
  }

  // ---------- 付款授权（六个付款的地方都走这里） ----------
  // V2 防重合约：每个币只授权一次，以后发多少批都不用再点。这份授权只有专户自己用得上：合约没有管理员、不存币，只从「发起交易的那个钱包」里拿币；
  // 同一张单在链上永远只能付一次（ORDER_ALREADY_PAID），迟到的旧交易也付不出第二遍。要收回就是 approve(0)，核验解锁时仍会这样做。
  // 旧 V1 合约没有订单防重：仍然正好授权这一批的数，发完归零。
  var ALLOW_ALL = (1n << 256n) - 1n;
  // 长期授权只给这一份合约（链上代码逐字核对过：没有管理员、不存币、只动发起人自己的币）。地址写死在页面里，不听服务器的：
  // 服务器给的地址万一被人换掉，或者以后换了新合约，就退回老办法——每批只授权正好的数、发完归零
  var PAY_V2_KNOWN = "0x5de6907df4af1e21fbae8b0031139c73c77227c1";
  function standsAllow(spender, isV2) { return !!isV2 && low(spender || "") === PAY_V2_KNOWN; }
  function ensurePayAllow(tokAddr, tokSym, spender, isV2, needWei, needStr, log) {
    var vault = low(apiData.cfg.vault), stands = standsAllow(spender, isV2);
    var fits = function (a) { return stands ? a >= needWei : a === needWei; };
    var readA = function () { return K().read(tokAddr, SEL.allow + u(vault) + u(spender)).then(strictUint256); };
    return readA().then(function (cur) {
      if (cur === null) throw new Error("链上读取批量合约授权额度返回异常，已中止防误授权，请 3 秒后重试！");
      if (fits(cur)) return null;
      log(stands
        ? ("🔑 第一次用 " + tokSym + " 付款，请在钱包点一次授权（只有这一次，以后不用再点）…")
        : ("🔑 请在钱包确认精确授权 " + needStr + " " + tokSym + "（严格等于当批总额，发完自动复核归零）…"));
      return K().send(tokAddr, SEL.approve + u(spender) + u(stands ? ALLOW_ALL : needWei), function (m) { log("🔑 " + m); }, (stands ? "授权 " : "精确授权 ") + tokSym).then(function () {
        var tries = 0;
        function wait() {
          return readA().then(function (a2) {
            if (a2 !== null && fits(a2)) return a2;
            if (++tries >= 8) throw new Error("⏳ 授权尚未在链上生效，已中止发送，请稍后重试！");
            return new Promise(function (ok) { setTimeout(ok, 1000); }).then(wait);
          });
        }
        return wait();
      });
    });
  }
  // 整批锁单：服务器点名某几单有问题（badIds）时只跳过它们、其余重新锁，一单有问题不拖住同一批的其他单。
  // 跳过 = 这次不付，单子原样留着，原因写在那一行。已付过、链上有疑点、全局性的问题服务器不点名，照旧整批停下。
  function lockBatch(act, idKey, ref, list, onSkip, left) {
    var pl = {};
    pl[idKey] = list.map(function (x) { return x.id; });
    return signAdminPayload(act, ref + "-" + list.length, pl).then(postApi).catch(function (err) {
      var bad = (err && err.data && Array.isArray(err.data.badIds)) ? err.data.badIds.map(String) : [];
      var out = list.filter(function (x) { return bad.indexOf(String(x.id)) >= 0; });
      var rest = list.filter(function (x) { return bad.indexOf(String(x.id)) < 0; });
      if (!out.length || left <= 0) throw err;
      onSkip(out, rest, K().niceError(err));
      if (!rest.length) { var none = new Error("这一批全部跳过"); none.allSkipped = true; throw none; }
      return lockBatch(act, idKey, ref, rest, onSkip, left - 1);
    });
  }
  function chunkOf(g, list) {
    var w = 0n;
    list.forEach(function (x) { w += BigInt(x.amtWei || "0"); });
    return { tokenAddr: g.tokenAddr, tokenSym: g.tokenSym, tokenDec: g.tokenDec, items: list, totalWei: w, totalStr: fmtBig(w, g.tokenDec, g.tokenDec === 9 ? 2 : 6) };
  }
  function skipNote(st) { var q = st.skipTail || []; return st.skipCount ? ("；跳过 " + st.skipCount + " 笔没发（尾号 " + q.slice(0, 5).join("、") + (q.length > 5 ? " 等" : "") + "），原因写在列表那一行") : ""; }

  // Fable B1 + Astra B6：若 V2 广播锁解锁因专户残留授权被 409 ALLOWANCE_NONZERO 拦截，自动引导专户钱包 approve(0) 归零并确认后重调解锁！
  function zeroV2AllowanceForUnlock(errData) {
    var cfg = apiData && apiData.cfg;
    var v2Addr = low((errData && errData.contractAddr) || (cfg && cfg.batchSenderV2) || "");
    var tokAddr = low((errData && errData.tokenAddr) || "");
    var tokSym = (errData && errData.tokenSym) || "代币";
    if (!cfg || !cfg.vault || !/^0x[0-9a-f]{40}$/.test(v2Addr) || !/^0x[0-9a-f]{40}$/.test(tokAddr)) {
      return Promise.reject(new Error("缺少 V2 合约或代币地址，请刷新后手动归零授权"));
    }
    say("🔑 检测到专户对 V2 合约仍有残留 " + tokSym + " 授权，正在唤起钱包 approve(0) 归零以彻底切断在途交易…", "");
    try { K().useMarket("ailgns"); } catch (e) {}
    return K().ready().then(function () {
      account = low(K().account());
      if (account !== low(cfg.vault)) throw new Error(T("请先切换钱包为专户地址") + "（" + A.short(cfg.vault) + "）");
      return K().send(tokAddr, SEL.approve + u(v2Addr) + u(0n), function (m) {
        say("🔑 归零 V2 残留授权：" + m, "");
      }, "归零 V2 授权 " + tokSym);
    }).then(function () {
      var tries = 0;
      function waitZero() {
        return K().read(tokAddr, SEL.allow + u(cfg.vault) + u(v2Addr)).then(strictUint256).then(function (a2) {
          if (a2 === 0n) return true;
          if (++tries >= 8) throw new Error("⏳ 归零授权尚未在链上生效，请稍后重试解锁！");
          return new Promise(function (ok) { setTimeout(ok, 1000); }).then(waitZero);
        });
      }
      return waitZero();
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
      var prevAccJ = account;
      account = low(K().account());
      if (account !== prevAccJ) invalidateApiInFlight();
      if (draft.by && low(draft.by) !== account) { draft = {}; saveDraft(); }
      if (draft.tx && draft.batchId === bt.id && draft.side === selSide) return draft.tx;

      var joinAcct = account;
      var amtW2 = parseDec(amtStr, sm.dec);
      return K().balance(sm.addr, joinAcct).then(function (bal) {
        if (BigInt(bal) < amtW2) throw new Error(T("钱包里的") + " " + sm.sym + " " + T("余额不足"));
        say(T("正在核验本期倒计时与官方专户…"), "");
        return Promise.all([
          loadApi({ fresh: true, requireSuccess: true }),
          A.verifyVaultDomain ? A.verifyVaultDomain(cfg.vault, cfg.vaultDomain || "") : Promise.resolve({ ok: true, mode: "addr_only", vault: low(cfg.vault), domain: "" })
        ]);
      }).then(function (arr) {
        var freshApi = arr[0], chk = arr[1];
        if (!freshApi || !freshApi.ok || freshApi.noKv || !freshApi.cfg || !/^0x[0-9a-fA-F]{40}$/.test(String(freshApi.cfg.vault || ""))) {
          throw new Error("🚫 " + T("核验最新拼车期次与额度失败，已停止转账，请稍后重试"));
        }
        if (low(K().account() || "") !== joinAcct || (account || "") !== joinAcct) {
          throw new Error("🚫 " + T("钱包账户已切换，已停止转账，请重新确认"));
        }
        if (freshApi.cfg.paused) {
          throw new Error("🚫 " + T("当前暂停新单接入"));
        }
        if (low(freshApi.cfg.vault) !== low(cfg.vault)) {
          throw new Error("🚫 " + T("官方专户配置已更新，已停止转账，请刷新页面后重试"));
        }
        if (freshApi.myBlocked) {
          throw new Error("🚫 " + T("当前钱包处于安全风控拦截名单，已停止转账，请联系客服核验"));
        }
        var freshBt = (freshApi.batches || []).find(function (x) { return x.id === bt.id; });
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
        var estMsg = "";
        if (res && res.entry) {
          var isAilJoin = (res.entry.side === "ail" || selSide === "ail");
          var availAilB = isAilJoin ? availBatchesForCoin("ailgns") : [];
          if (isAilJoin && availAilB.length > 1) {
            var ailPxJ = (poolInfo && poolInfo.ailPx) || (apiData && apiData.chain && apiData.chain.ailPx) || 0;
            var joinAmtAil = Number(res.entry.amtNum) || 0;
            var joinDai = ailPxJ > 0 ? joinAmtAil * ailPxJ : (Number(res.entry.sideDaiAtJoin) || 0);
            var jPlan = planAilYield(
              joinAmtAil,
              joinDai,
              availAilB,
              ailPxJ,
              (res.batch && res.batch.lockDays) || bt.lockDays || cfg.lockDays || 30,
              (res.batch && res.batch.settleEveryDays) || bt.settleEveryDays || cfg.settleEveryDays || 3
            );
            if (jPlan.ready) {
              if (jPlan.mode === "range") {
                estMsg = " · " + T("按双池实时净年化 " + jPlan.minApr.toFixed(1) + "%~" + jPlan.maxApr.toFixed(1) + "% 区间测算，满 " + jPlan.effLockDays + " 天预计可分约") + " +" + fmtAilEst(jPlan.minFullLockAil) + "~+" + fmtAilEst(jPlan.maxFullLockAil) + " AiLGNS";
              } else {
                estMsg = " · " + T("按当前缺口预计净年化 " + jPlan.effNetApr.toFixed(1) + "%") + "，" + T("满 " + jPlan.effLockDays + " 天预计可分约") + " +" + fmtAilEst(jPlan.fullLockAil) + " AiLGNS（≈" + fmtUsdEst(jPlan.fullLockDai) + "）";
              }
            }
          } else {
            var estJoin = estimateEntryYield(res.entry, (res.batch || bt));
            if (estJoin && estJoin.ready) {
              estMsg = " · " + T("按实时净年化 " + estJoin.netApr.toFixed(1) + "%") + "，" + T("满 " + estJoin.lockDays + " 天预计可分约") + " +" + fmtAilEst(estJoin.maturityAil) + " AiLGNS（≈" + fmtUsdEst(estJoin.maturityDai) + "）";
            }
          }
        }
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

  function doToggleAutoReinvest(nextEnabled) {
    if (myBlockedInfo()) { say("🛡️ " + T("防盗冻结保护中：已暂停操作，真实失主请提交反馈工单核实。"), "bad"); return; }
    if (busy) return;
    var en = !!nextEnabled;
    busy = true; paintBody();
    try { K().useMarket("ailgns"); } catch (e) {}
    K().ready().then(function () {
      account = low(K().account());
      var ts = Date.now();
      say(en
        ? T("请在钱包签名恢复默认自动复投（0 Gas，不花钱）…")
        : T("请在钱包签名关闭自动复投并改为手动领取（0 Gas，不花钱）…"), "");
      return A.wallets.ask(A.wallet.get(), { method: "personal_sign", params: [utf8hex(autoReinvestText(account, en, ts)), account] })
        .then(function (sig) { return postApi({ action: "set_auto_reinvest", a: account, enabled: en, ts: ts, sig: sig }); });
    }).then(function (res) {
      if (!res || res.ok !== true) throw new Error((res && res.error) || T("设置未生效，请重试"));
      busy = false;
      say(en
        ? ("🔁 " + T("已恢复自动复投：每次 541 分账满 0.005 AiLGNS 将自动 0 Gas 复投进拼车排队！"))
        : ("⏸️ " + T("已关闭自动复投：后续 541 分红将保留在你的可领取余额里，随时可手动领到钱包或手动复投。")), "ok");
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
    if (modalState && (modalState.kind === "admin_batch_refund" || modalState.kind === "admin_batch_pay")) modalState.runLog = msg;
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

  function doSet7702Policy(delegate, mode, note, onDone) {
    if (busy) return;
    var del = low(String(delegate || "").trim());
    if (!/^0x[0-9a-f]{40}$/.test(del)) { say(T("请填入正确的 0x 开头 42 位 7702 委托合约地址"), "bad"); return; }
    var m = mode === "safe" ? "safe" : mode === "bad" ? "bad" : "clear";
    var nt = String(note || "").trim();
    busy = true;
    if (modalState) paintModal(); else paintBody();
    signAdminPayload("set_7702_policy", m + "-" + del.slice(0, 10), { delegate: del, mode: m, note: nt })
      .then(postApi)
      .then(function (res) {
        busy = false;
        if (apiData && res && res.policy7702) apiData.policy7702 = res.policy7702;
        var msg = m === "safe"
          ? ("✅ " + T("已信任该 EIP-7702 委托合约并加入安全白名单：") + A.short(del) + "（" + T("后续同款钱包将自动放行") + "）")
          : m === "bad"
            ? ("☠️ " + T("已永久拉黑该恶意 EIP-7702 扫币合约：") + A.short(del) + "（" + ((res && res.propagationNote) || T("同款钱包将全面硬拦截")) + "）")
            : ("🔓 " + T("已移除该 EIP-7702 动态策略：") + A.short(del));
        say(msg, "ok");
        if (typeof onDone === "function") {
          onDone(res);
          return refreshAll();
        }
        return refreshAll();
      }).catch(function (e) {
        busy = false;
        say(K().niceError(e), "bad");
        if (modalState) paintModal(); else paintBody();
      });
  }

  function openUser7702WaiverModal(info) {
    if (!info || !/^0x[0-9a-f]{40}$/i.test(info.delegate || "")) return;
    modalState = {
      kind: "user_7702_waiver",
      delegate: low(info.delegate),
      checked: false
    };
    paintModal();
  }

  function doConfirm7702Waiver(delegate) {
    if (busy) return;
    var del = low(String(delegate || "").trim());
    if (!/^0x[0-9a-f]{40}$/.test(del)) return;
    busy = true; paintModal();
    try { K().useMarket("ailgns"); } catch (e) {}
    K().ready().then(function () {
      account = low(K().account());
      var ts = Date.now();
      say(T("请在钱包里 0 Gas 签名确认 EIP-7702 委托自担风险声明（不花钱）…"), "");
      return A.wallets.ask(A.wallet.get(), { method: "personal_sign", params: [utf8hex(waiver7702Text(account, del, ts)), account] })
        .then(function (sig) { return postApi({ action: "confirm_7702_waiver", a: account, delegate: del, ts: ts, sig: sig }); });
    }).then(function (res) {
      busy = false;
      closeModal(false);
      say(res && res.alreadySafe
        ? ("✅ " + T("该 7702 委托合约已在安全白名单中，无需额外确认！"))
        : ("✅ " + T("已提交本人自担风险确认声明，后台核验将优先参考放行。")), "ok");
      return refreshAll();
    }).catch(function (e) {
      busy = false;
      say(K().niceError(e), "bad");
      if (modalState) paintModal(); else paintBody();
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

  function openAdminRefundAudit(en, opts) {
    if (busy || !en) return;
    var blk = blockedInfoOf(en.user);
    var canSafeRedir = Boolean(blk && blk.kind === "stolen" && blk.safeRefundTo && /^0x[0-9a-f]{40}$/i.test(blk.safeRefundTo) && low(blk.safeRefundTo) !== low(en.user));
    if (blk && !canSafeRedir) {
      say("🚨 " + T("防盗黑名单硬拦截：该地址已冻结（") + blk.reason + T("），严禁向黑客原路退币！请核实失主工单并先登记安全新退款地址。"), "bad");
      return;
    }
    var cfg = apiData && apiData.cfg;
    if (!cfg || !cfg.vault) return;
    var allowDel = (opts && opts.allowUnknown7702 && /^0x[0-9a-f]{40}$/i.test(opts.allowDelegate || "")) ? low(opts.allowDelegate) : "";
    var auditReqId = Date.now() + "-" + Math.random().toString(36).slice(2, 8);
    modalState = {
      kind: "admin_audit", reqId: auditReqId, entry: en, loading: true, err: "", errCode: "", errDelegate: "", errCustomerWaiver: null,
      allowUnknown7702Delegate: allowDel, res: null, lockToken: "", c1: false, c2: false, c3: false, c4: false, manualTx: ""
    };
    paintModal();
    var prePayload = { entryId: en.id };
    if (allowDel) { prePayload.allowUnknown7702 = true; prePayload.allowDelegate = allowDel; }
    signAdminPayload("precheck_refund", en.id, prePayload)
      .then(postApi)
      .then(function (res) {
        if (!modalState || modalState.kind !== "admin_audit" || modalState.reqId !== auditReqId || !modalState.entry || modalState.entry.id !== en.id) return;
        modalState.loading = false;
        modalState.res = res;
        modalState.lockToken = (res && res.lockToken) || "";
        modalState.orderId = (res && res.orderId) || "";
        modalState.channel = (res && res.channel) || "";
        modalState.contractAddr = (res && (res.contractAddr || res.batchSenderV2)) || "";
        modalState.batchSenderV2 = (res && res.batchSenderV2) || "";
        modalState.allowUnknown7702Delegate = low((res && res.allowUnknown7702Delegate) || "");
        paintModal();
      }).catch(function (e) {
        if (!modalState || modalState.kind !== "admin_audit" || modalState.reqId !== auditReqId || !modalState.entry || modalState.entry.id !== en.id) return;
        modalState.loading = false;
        modalState.err = K().niceError(e);
        modalState.errCode = (e && e.code) || "";
        modalState.errDelegate = low((e && e.data && e.data.eip7702 && e.data.eip7702.delegate) || "");
        modalState.errCustomerWaiver = (e && e.data && e.data.customerWaiver) || null;
        paintModal();
      });
  }

  function doAdminBindRefundTx(en, txHash, lockToken, allowDelegateOpt) {
    if (busy || !en) return;
    var txh = String(txHash || "").trim();
    if (!/^0x[0-9a-fA-F]{64}$/.test(txh)) {
      say(T("请填入正确的 0x 开头 66 位退币交易哈希"), "bad");
      return;
    }
    var allowDel = (allowDelegateOpt && /^0x[0-9a-f]{40}$/i.test(allowDelegateOpt)) ? low(allowDelegateOpt) : "";
    var rfPayload = { entryId: en.id, refundTx: txh, lockToken: lockToken || "" };
    if (allowDel) { rfPayload.allowUnknown7702 = true; rfPayload.allowDelegate = allowDel; }
    busy = true; paintModal();
    signAdminPayload("refund_entry", en.id, rfPayload)
      .then(postApi)
      .then(function (res) {
        if (!res || res.ok !== true || res.partialSync) {
          throw new Error((res && res.error) || "单笔退币核销未完全确认，已保留草稿！");
        }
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

  function doAdminSendRefund(audit, lockToken, orderIdOpt, serverChannelOpt, serverContractOpt, allowDelegateOpt) {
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
    var allowDelSend = (allowDelegateOpt && /^0x[0-9a-f]{40}$/i.test(allowDelegateOpt)) ? low(allowDelegateOpt) : "";
    var existingDraft = refundDraft[en.id];
    if (existingDraft && /^0x[0-9a-fA-F]{64}$/.test(existingDraft.tx || "")) {
      doAdminBindRefundTx(en, existingDraft.tx, lockToken, allowDelSend);
      return;
    }
    var reqW = BigInt(en.amtWei || "0");
    var maxW = BigInt(audit.cap.maxRefundableWei || "0");
    if (reqW <= 0n || reqW > maxW) {
      say("🚫 " + T("安全拦截：退币数量超过链上实收可退上限，已阻止发币！"), "bad");
      return;
    }
    // Astra B7：前后端双向严格比对 V2 通道，禁止缺少 orderId 或合约地址不一致时静默降级为直转！
    var v2Addr = (cfg.batchSenderV2 && /^0x[0-9a-f]{40}$/i.test(cfg.batchSenderV2)) ? low(cfg.batchSenderV2) : "";
    var srvCh = String(serverChannelOpt || "").toLowerCase();
    var srvContract = (serverContractOpt && /^0x[0-9a-f]{40}$/i.test(serverContractOpt)) ? low(serverContractOpt) : "";
    var oid = (orderIdOpt && /^0x[0-9a-f]{64}$/i.test(orderIdOpt)) ? low(orderIdOpt) : "";
    var serverRequiresV2 = srvCh === "v2" || Boolean(srvContract);
    if (serverRequiresV2 || v2Addr) {
      if (!v2Addr || !srvContract || v2Addr !== srvContract || (srvCh && srvCh !== "v2") || !oid) {
        say("🚨 V2 防重通道前后端校验不一致（或缺少订单防重 ID），已紧急中止发送（绝不降级直转），请刷新页面后重试！", "bad");
        return;
      }
    }
    var useV2 = Boolean(v2Addr && srvContract && v2Addr === srvContract && oid);
    var broadcastingEntered = false;
    var broadcasted = false;
    busy = true; paintModal();
    try { K().useMarket("ailgns"); } catch (e) {}
    K().ready().then(function () {
      account = low(K().account());
      if (account !== low(cfg.vault)) throw new Error(T("请先切换钱包为专户地址") + "（" + A.short(cfg.vault) + "）");
      var prepAllowP = Promise.resolve();
      if (useV2) {
        prepAllowP = ensurePayAllow(en.tokenAddr, en.tokenSym, v2Addr, true, reqW, en.amtNum, function (m) { say(m, ""); });
      }
      return prepAllowP.then(function () {
        var callData = useV2
          ? encodeBatchTransferWithIds(en.tokenAddr, [oid], [destAddr], [String(reqW)])
          : (SEL.transfer + u(destAddr) + u(reqW));
        var toTarget = useV2 ? v2Addr : en.tokenAddr;
        return Promise.all([
          A.wallet.rpcOn("anubis", "eth_call", [{ from: account, to: toTarget, data: callData }, "latest"]).catch(function (e) { throw new Error(K().niceError(e)); }),
          A.wallet.rpcOn("anubis", "eth_estimateGas", [{ from: account, to: toTarget, data: callData }]).then(function (g) { return "0x" + (BigInt(g) * 13n / 10n).toString(16); }, function () { return null; })
        ]).then(function (sim) {
          var bcPrePl = {
            entryIds: [en.id],
            lockToken: lockToken || "",
            phase: "broadcasting"
          };
          if (allowDelSend) bcPrePl.allowDelegate = allowDelSend;
          return signAdminPayload("mark_refund_broadcast", "RF1-" + en.id, bcPrePl).then(postApi).then(function (mbRes) {
            if (!mbRes || !mbRes.ok) throw new Error((mbRes && mbRes.error) || "持久化退币广播保护态失败，已中止发币！");
            var ok7702Bc = allowDelSend
              ? (mbRes.verified7702State === "clean" || (mbRes.verified7702State === "override_match" && low(mbRes.verifiedUnknown7702Delegate) === allowDelSend))
              : (mbRes.verified7702State === "clean");
            if (!ok7702Bc) throw new Error("🚨 广播前链上 EIP-7702 委托复核未通过或结果缺失，已紧急中止发币！");
            broadcastingEntered = true;
            batchRfDrafts = batchRfDrafts.filter(function (d) { return d.lockToken !== (lockToken || ""); });
            batchRfDrafts.unshift({
              refundTx: "",
              entryIds: [en.id],
              lockToken: lockToken || "",
              tokenAddr: low(en.tokenAddr),
              tokenSym: en.tokenSym,
              totalNum: String(en.amtNum || ""),
              count: 1,
              state: "broadcasting",
              at: Date.now()
            });
            saveBatchRfDrafts();
            var txObj = { from: account, to: toTarget, data: callData };
            if (sim[1]) txObj.gas = sim[1];
            say((isRedir ? T("正在改派退回至核实安全新地址") : T("正在原路退回")) + " " + en.amtNum + " " + en.tokenSym + " → " + A.short(destAddr) + (useV2 ? "（V2 订单防重通道）" : "") + "…", "");
            return A.wallets.ask(A.wallet.get(), { method: "eth_sendTransaction", params: [txObj] });
          });
        });
      });
    }).then(function (txh) {
      var txHash = String(txh || "");
      if (!/^0x[0-9a-fA-F]{64}$/.test(txHash)) throw new Error(T("未获取到链上交易哈希，但钱包可能已广播！已锁死保护请到账本查实后核销，切勿重复发币！"));
      broadcasted = true;
      refundDraft[en.id] = { tx: txHash, amt: en.amtNum, sym: en.tokenSym, user: destAddr, at: Date.now() };
      saveRefundDraft();
      batchRfDrafts = batchRfDrafts.filter(function (d) { return d.lockToken !== (lockToken || "") && low(d.refundTx) !== low(txHash); });
      batchRfDrafts.unshift({
        refundTx: txHash,
        entryIds: [en.id],
        lockToken: lockToken || "",
        tokenAddr: low(en.tokenAddr),
        tokenSym: en.tokenSym,
        totalNum: String(en.amtNum || ""),
        count: 1,
        state: "broadcasted",
        at: Date.now()
      });
      saveBatchRfDrafts();
      return signAdminPayload("mark_refund_broadcast", txHash.slice(0, 12), {
        entryIds: [en.id],
        lockToken: lockToken || "",
        phase: "broadcasted",
        refundTx: txHash
      }).then(postApi).catch(function () { return null; }).then(function () {
        return A.wallet.waitOn("anubis", txHash);
      }).then(function (rc) {
        var isOk = Boolean(rc && (rc.status === "0x1" || rc.status === 1 || rc.status === true));
        var isRevert = Boolean(rc && (rc.status === "0x0" || rc.status === 0 || rc.status === false));
        if (isRevert) {
          return signAdminPayload("release_refund_locks", "RREV-" + en.id, { entryIds: [en.id], lockToken: lockToken || "" }).then(postApi).then(function (rr) {
            if (rr && rr.ok && rr.released > 0) {
              delete refundDraft[en.id];
              saveRefundDraft();
              batchRfDrafts = batchRfDrafts.filter(function (d) { return low(d.refundTx) !== low(txHash) && d.lockToken !== (lockToken || ""); });
              saveBatchRfDrafts();
            }
            throw new Error("该笔退币在链上执行失败（已回滚，未扣币）");
          });
        }
        if (!isOk) {
          throw new Error("⏳ 等待退币回执超时，交易可能仍在打包或已上链！已保留草稿与锁保护，请点「一键核销（绝不重发）」！");
        }
        var rfCommitPl = { entryId: en.id, refundTx: txHash, lockToken: lockToken || "" };
        if (allowDelSend) { rfCommitPl.allowUnknown7702 = true; rfCommitPl.allowDelegate = allowDelSend; }
        return signAdminPayload("refund_entry", en.id, rfCommitPl)
          .then(postApi)
          .then(function (res) {
            if (!res || res.ok !== true || res.partialSync) throw new Error((res && res.error) || "单笔退币核销未完全确认，已保留草稿！");
            return txHash;
          });
      });
    }).then(function (txh) {
      delete refundDraft[en.id];
      saveRefundDraft();
      batchRfDrafts = batchRfDrafts.filter(function (d) { return low(d.refundTx) !== low(txh) && d.lockToken !== (lockToken || ""); });
      saveBatchRfDrafts();
      busy = false;
      closeModal(false);
      say("↩️ " + (isRedir ? T("已安全退回至核实新地址并写入永久防重账本！") : T("已原路退回并写入永久防重账本！")), "ok", txh);
      return refreshAll();
    }).catch(function (e) {
      if (lockToken && !broadcasted && (!broadcastingEntered || isWalletUserReject(e))) {
        signAdminPayload("release_refund_locks", "RREJ-" + en.id, {
          entryIds: [en.id],
          lockToken: lockToken,
          userRejected: isWalletUserReject(e)
        }).then(postApi).then(function (rr) {
          if (rr && rr.ok && rr.released > 0) {
            batchRfDrafts = batchRfDrafts.filter(function (d) { return d.lockToken !== lockToken; });
            saveBatchRfDrafts();
          }
        }).catch(function () {});
      }
      busy = false;
      say(K().niceError(e), "bad");
      paintModal();
    });
  }

  // ---------- 4.5 一键部署零托管订单防重合约 V2（优先 V2 AilgnsBatchTransferV2，自动逐字节校验绑定） ----------
  function doDeployBatchSender() {
    if (busy) return;
    var cfg = apiData && apiData.cfg;
    var hasV2Code = Boolean(apiData && apiData.batchTransferV2Bytecode && /^0x[0-9a-fA-F]{100,}$/.test(apiData.batchTransferV2Bytecode));
    var bytecode = hasV2Code ? apiData.batchTransferV2Bytecode : (apiData && apiData.batchTransferBytecode);
    var setAct = hasV2Code ? "set_batch_sender_v2" : "set_batch_sender";
    var verLabel = hasV2Code ? "AilgnsBatchTransferV2（链上订单级永久防重）" : "AilgnsBatchTransfer";
    if (!cfg || !cfg.vault) { say(T("请先绑定专户地址"), "bad"); return; }
    if (!bytecode || !/^0x[0-9a-fA-F]{100,}$/.test(bytecode)) { say(T("缺少批量合约字节码，请先刷新页面"), "bad"); return; }
    busy = true;
    if (modalState && (modalState.kind === "admin_batch_refund" || modalState.kind === "admin_batch_pay")) {
      modalState.deploying = true;
      modalState.runLog = "🚀 正在估算 Gas 并唤起钱包部署零托管 " + verLabel + "（约 0.005 DAI Gas，仅首次需要）…";
      paintModal();
    } else {
      say("🚀 正在唤起钱包部署零托管 " + verLabel + "（仅首次需要，约几分钱 Gas）…", "");
      paintBody();
    }
    try { K().useMarket("ailgns"); } catch (e) {}
    K().ready().then(function () {
      account = low(K().account());
      var eth = A.wallet.get();
      return A.wallet.rpcOn("anubis", "eth_estimateGas", [{ from: account, data: bytecode }])
        .then(function (g) { return "0x" + (BigInt(g) * 13n / 10n).toString(16); }, function () { return "0x100000"; })
        .then(function (gasHex) {
          if (modalState && (modalState.kind === "admin_batch_refund" || modalState.kind === "admin_batch_pay")) {
            modalState.runLog = "🔒 请在钱包确认部署零托管 " + verLabel + "（无管理员、不存币，部署一次全站永久复用）…";
            paintModal();
          }
          return A.wallets.ask(eth, { method: "eth_sendTransaction", params: [{ from: account, data: bytecode, gas: gasHex }] });
        });
    }).then(function (txh) {
      if (modalState && (modalState.kind === "admin_batch_refund" || modalState.kind === "admin_batch_pay")) {
        modalState.runLog = "⏳ 部署交易已广播（" + String(txh).slice(0, 12) + "…），等待链上确认并逐字节核验…";
        paintModal();
      }
      return A.wallet.waitOn("anubis", txh);
    }).then(function (rc) {
      var cAddr = low(rc && rc.contractAddress || "");
      if (!/^0x[0-9a-f]{40}$/.test(cAddr)) throw new Error("未获取到新合约地址，请到账本查部署交易后重试");
      return signAdminPayload(setAct, cAddr.slice(0, 12), { addr: cAddr })
        .then(postApi)
        .then(function (res) { return { addr: cAddr, res: res }; });
    }).then(function (r) {
      if (apiData && apiData.cfg) {
        if (hasV2Code) apiData.cfg.batchSenderV2 = r.addr;
        else apiData.cfg.batchSender = r.addr;
      }
      busy = false;
      if (modalState && (modalState.kind === "admin_batch_refund" || modalState.kind === "admin_batch_pay")) {
        modalState.deploying = false;
        if (modalState.kind === "admin_batch_refund") modalState.mode = "pack";
        modalState.runLog = "✅ " + verLabel + " 已部署并逐字节校验绑定：" + r.addr + "（单笔与批量全自动链上防重，绝不双付！）";
        paintModal();
      } else {
        paintBody();
      }
      say("🛡️ " + verLabel + " 已部署并绑定：" + A.short(r.addr), "ok");
      return refreshAll();
    }).catch(function (e) {
      busy = false;
      var msg = K().niceError(e);
      if (modalState && (modalState.kind === "admin_batch_refund" || modalState.kind === "admin_batch_pay")) {
        modalState.deploying = false;
        modalState.runLog = "❌ 部署未完成：" + msg;
        paintModal();
      } else {
        paintBody();
      }
      say(msg, "bad");
    });
  }

  function doSettleBatchDraft(draftIdx, manualTxOverride) {
    if (busy) return;
    var drafts = allActiveRfDrafts();
    var dr = drafts[draftIdx];
    if (!dr || !Array.isArray(dr.entryIds) || !dr.entryIds.length) return;
    var txToUse = String(manualTxOverride || dr.refundTx || "").trim();
    if (!/^0x[0-9a-fA-F]{64}$/.test(txToUse)) {
      say("请先到专户中文账本查实退币交易哈希并粘贴完整 0x 交易号后再核销！", "bad");
      return;
    }
    busy = true;
    if (modalState) paintModal(); else paintBody();
    signAdminPayload("batch_refund_entries", txToUse.slice(0, 12), {
      refundTx: txToUse,
      entryIds: dr.entryIds,
      lockToken: dr.lockToken || ""
    }).then(postApi).then(function (res) {
      if (!isRefundSettlementFullyConfirmed(res, dr.entryIds, txToUse)) {
        throw new Error((res && res.error) || "部分份额未确认由该笔交易核销或存在冲突，已保留草稿请核查链上账本！");
      }
      batchRfDrafts = batchRfDrafts.filter(function (x) {
        return !(low(x.refundTx) === low(txToUse) || (dr.refundTx && low(x.refundTx) === low(dr.refundTx)) || (dr.lockToken && x.lockToken === dr.lockToken));
      });
      saveBatchRfDrafts();
      busy = false;
      var n = (res && Number(res.settledCount)) || 0;
      var dup = (res && Number(res.alreadySettledCount)) || 0;
      say("✅ " + T("已核销历史已广播批量退币交易：新核销") + " " + n + " " + T("笔") + (dup ? ("（" + dup + " " + T("笔此前已核销") + "）") : "") + "！", "ok", txToUse);
      return refreshAll().then(function () { if (modalState) paintModal(); });
    }).catch(function (e) {
      busy = false;
      say(K().niceError(e), "bad");
      if (modalState) paintModal(); else paintBody();
    });
  }

  // 服务器查完说「这批一把锁都没有」（ok 但放了 0 把）：锁是到点自己过期的，没发过币，草稿可以清掉。刚登记不到 3 分钟的先等等，免得读到旧数
  function noLockLeft(res, d) {
    if (!res || !res.ok || res.released !== 0) return false;
    if (d.payTx || d.refundTx) return false;
    if (Date.now() - (Number(d.at) || 0) < 180000) throw new Error("这批暂时没查到锁，请等 3 分钟再点一次");
    return true;
  }
  function doAuditUnlockRfDraft(draftIdx) {
    if (busy) return;
    var drafts = allActiveRfDrafts();
    var dr = drafts[draftIdx];
    if (!dr || !dr.lockToken || !Array.isArray(dr.entryIds) || !dr.entryIds.length) {
      say("缺少退币锁凭证，无法执行链上查核解锁，请核对账本后贴哈希核销。", "bad");
      return;
    }
    busy = true;
    if (modalState) paintModal(); else paintBody();
    say("🔍 正在链上核验 V2 订单状态与回执，确认未执行/已回滚后才解锁…", "");
    function runUnlockRf() {
      return signAdminPayload("release_refund_locks", "RAUD-" + dr.lockToken.slice(-6), {
        entryIds: dr.entryIds,
        batchLockToken: dr.lockToken,
        forceAudit: true
      }).then(postApi);
    }
    runUnlockRf().catch(function (e) {
      if (e && e.code === "ALLOWANCE_NONZERO" && e.data) {
        return zeroV2AllowanceForUnlock(e.data).then(runUnlockRf);
      }
      throw e;
    }).then(function (res) {
      if (!res || !res.ok || (!(res.released > 0) && !noLockLeft(res, dr))) {
        throw new Error((res && res.error) || "链上未证实未执行或回滚，已拒绝解锁，请核对账本后核销！");
      }
      batchRfDrafts = batchRfDrafts.filter(function (x) {
        return !(x.lockToken === dr.lockToken || (dr.refundTx && low(x.refundTx) === low(dr.refundTx)));
      });
      saveBatchRfDrafts();
      busy = false;
      say("✅ 链上已证实未扣币/未执行，退款锁已安全解除！", "ok");
      return refreshAll().then(function () { if (modalState) paintModal(); });
    }).catch(function (e) {
      busy = false;
      say(K().niceError(e), "bad");
      if (modalState) paintModal(); else paintBody();
    });
  }

  function doReconcilePreparedReinvest(payoutId, rejectIfUnapplied) {
    if (busy || !payoutId) return;
    busy = true; paintBody();
    signAdminPayload("reconcile_reinvest_prepared", payoutId, { payoutId: payoutId, rejectIfUnapplied: !!rejectIfUnapplied })
      .then(postApi)
      .then(function (res) {
        busy = false;
        say("✅ 准备态复投单 " + payoutId + " 已修复为 " + ((res && res.state) || "完成") + "！", "ok");
        return refreshAll();
      }).catch(function (e) {
        busy = false; say(K().niceError(e), "bad"); paintBody();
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

    // 稳态批量核验：每 10 笔串行核验（避免多请求并行触发区块浏览器 429 限流，并隔离超老单与新单）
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
      for (var i = 0; i < list.length; i += 10) chunks.push(list.slice(i, i + 10));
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
                it.safe7702 = Boolean(e7702.safe7702);
                it.safeLabel7702 = String(e7702.safeLabel || "");
                it.delegate7702 = String(e7702.delegate || "");
                it.errCode = "";
                it.errDelegate = "";
                it.customerWaiver = null;
                it.selected = true;
                it.err = "";
              } else {
                var errTxt = r.error || "核验未通过";
                if (attempt < 1 && /超时|繁忙|502|503|429|FETCH_FAIL|SCAN|timeout/i.test(errTxt)) {
                  retryNeeded.push(it);
                } else {
                  it.scanState = "blocked";
                  it.selected = false;
                  it.err = errTxt;
                  it.errCode = String(r.code || "");
                  it.errDelegate = low((r.eip7702 && r.eip7702.delegate) || "");
                  it.customerWaiver = r.customerWaiver || null;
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
              return new Promise(function (r) { setTimeout(r, 1200); }).then(function () { return scanChunk(retryNeeded, attempt + 1); });
            }
          }).catch(function (e) {
            if (attempt < 1) {
              return new Promise(function (r) { setTimeout(r, 1200); }).then(function () { return scanChunk(chunk, attempt + 1); });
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
          modalState.runLog = "⚡ 正在链上批量核验：" + modalState.doneScan + " / " + modalState.totalScan + " 笔…";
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

      return worker().then(function () {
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
    var senderInfo = activeSenderOf(cfg);
    var hasContract = Boolean(senderInfo.addr);
    var useV2 = senderInfo.isV2;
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
        chunks.push(chunkOf(g, g.items.slice(i, i + sz)));
      }
    });
    var allEnough = summaries.every(function (s) { return s.enough; });
    return { sel: sel, summaries: summaries, chunks: chunks, usePack: usePack, wantPack: wantPack, hasContract: hasContract, useV2: useV2, senderAddr: senderInfo.addr, allEnough: allEnough };
  }

  function doRunBatchRefund() {
    var st = modalState;
    if (!st || st.kind !== "admin_batch_refund" || busy || st.running) return;
    var cfg = apiData && apiData.cfg;
    if (!cfg || !cfg.vault) return;
    var plan = batchPlanOf(st);
    if (!plan.sel.length) { say(T("请至少勾选 1 笔通过核验的待退份额"), "bad"); return; }
    if (allActiveRfDrafts().length > 0) {
      say("🚨 检测到未核销的已广播/待核实退币交易！严禁再次发币，请先点上方「🔗 一键核销（绝不重发）」或「🔍 链上查核解锁」处理完再继续！", "bad");
      paintModal();
      return;
    }
    if (!plan.allEnough) { say("🚨 " + T("专户余额不足以支付已勾选总额，请先补足或取消勾选部分份额"), "bad"); return; }
    if (st.mode === "pack" && !plan.usePack) {
      say(T("请先点上方按钮一键部署零托管 V2 防重批量合约，或切换为「直连逐笔模式」"), "bad");
      return;
    }

    var approvedRfSender = plan.senderAddr;
    var approvedRfIsV2 = plan.useV2;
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
      st.skipCount = 0; st.skipTail = [];
      function allowFirst() {
        var p = Promise.resolve();
        if (plan.usePack && standsAllow(approvedRfSender, approvedRfIsV2)) plan.summaries.forEach(function (s) { p = p.then(function () { return ensurePayAllow(s.tokenAddr, s.tokenSym, approvedRfSender, true, s.totalWei, s.totalStr, setBatchLog); }); });
        return p;
      }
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
        var planById = {};
        ch.items.forEach(function (x) { planById[x.id] = x; });
        ch.items.forEach(function (x) { x.runState = "sending"; x.runErr = ""; });
        paintModal();

        if (plan.usePack) {
          var batchSender = approvedRfSender;
          var useV2Now = approvedRfIsV2;
          var lockTok = "";
          var broadcastingEntered = false;
          var broadcasted = false;
          var lockedItems = null;
          var lockedTotalWei = 0n;
          st.runLog = "🔒 [" + idx + "/" + plan.chunks.length + "] 正在后端加逐笔权威退款锁并二次核验 " + ch.items.length + " 笔 " + ch.tokenSym + "（共 " + ch.totalStr + "）…";
          paintModal();

          return lockBatch("acquire_batch_locks", "entryIds", "B" + idx, ch.items, function (out, rest, why) {
            out.forEach(function (x) { x.runState = "fail"; x.runErr = "已跳过，没退：" + why; x.selected = false; });
            st.skipCount = (st.skipCount || 0) + out.length;
            st.skipTail = (st.skipTail || []).concat(out.map(function (x) { return low(x.dest || x.user).slice(-4); }));
            ch = chunkOf(ch, rest);
            entryIds = rest.map(function (x) { return x.id; });
            setBatchLog("⏭️ 跳过 " + out.length + " 笔有问题的，其余 " + rest.length + " 笔重新锁单…");
          }, ch.items.length)
            .then(function (lres) {
              if (!lres || !lres.ok || !lres.batchLockToken || !Array.isArray(lres.items) || lres.items.length !== entryIds.length) {
                throw new Error((lres && lres.error) || "批量锁单核验失败");
              }
              lockTok = String(lres.batchLockToken);
              lockedItems = lres.items;
              lockedTotalWei = BigInt(lres.totalWei || "0");
              if (activeSenderOf(apiData && apiData.cfg).addr !== batchSender) {
                throw new Error("🚨 批量合约地址发生变化，已中止退币，请刷新页面核对！");
              }
              // Astra B7：前后端双向校验通道与合约地址（防旧页与服务端配置错位）
              var srvChRf = String(lres.channel || "").toLowerCase();
              var srvAddrRf = low(lres.contractAddr || lres.batchSenderV2 || "");
              if ((useV2Now && (srvChRf !== "v2" || srvAddrRf !== batchSender)) || (!useV2Now && (srvChRf === "v2" || (lres.batchSenderV2 && /^0x[0-9a-f]{40}$/i.test(lres.batchSenderV2))))) {
                throw new Error("🚨 前后端通道版本或批量合约地址不一致（请刷新页面同步最新 V2 合约配置），已中止退币！");
              }
              if (srvAddrRf && srvAddrRf !== batchSender) {
                throw new Error("🚨 服务端锁单合约地址与本地计划不符，已中止退币，请刷新核对！");
              }
              // 本地二次防线：核对后端返回的每一个 refundTo 均不在黑名单中，且 V2 下均携带合法 32 字节 orderId；
              // 逐笔收款人、金额、合计还要和屏幕上核验过的计划一模一样（长期授权不再卡总额，这一道由页面自己把住）
              var seenRf = {}, sumRf = 0n;
              if (low(lres.tokenAddr || "") !== low(ch.tokenAddr)) throw new Error("🚨 计划一致性校验失败：后端返回币种与前端计划不符，已中止退币！");
              for (var k = 0; k < lockedItems.length; k++) {
                var li = lockedItems[k];
                var pl0 = planById[li.entryId];
                if (!pl0 || seenRf[li.entryId] || entryIds.indexOf(li.entryId) < 0 || low(li.refundTo) !== low(pl0.dest || pl0.user) || BigInt(li.amtWei || "0") !== BigInt(pl0.amtWei || "0")) {
                  throw new Error("🚨 计划一致性校验失败：份额 " + li.entryId + " 的收款人或金额与核验时不一致，已中止退币，请重新核验！");
                }
                seenRf[li.entryId] = true;
                sumRf += BigInt(li.amtWei || "0");
                if (blockedInfoOf(li.refundTo)) {
                  throw new Error("🚨 本地防线拦截：收款地址 " + li.refundTo + " 在黑名单中，已紧急中止！");
                }
                if (useV2Now && !/^0x[0-9a-fA-F]{64}$/.test(String(li.orderId || ""))) {
                  throw new Error("🚨 缺少合法 V2 订单防重 ID，已中止退币！");
                }
              }
              if (sumRf !== lockedTotalWei || sumRf !== ch.totalWei) throw new Error("🚨 计划一致性校验失败：逐笔金额合计与批次总额不符，已中止退币！");
              return ensurePayAllow(ch.tokenAddr, ch.tokenSym, batchSender, useV2Now, lockedTotalWei, ch.totalStr, function (m) { setBatchLog("[" + idx + "/" + plan.chunks.length + "] " + m); });
            }).then(function () {
              var recs = lockedItems.map(function (x) { return low(x.refundTo); });
              var amts = lockedItems.map(function (x) { return String(x.amtWei); });
              var callData = useV2Now
                ? encodeBatchTransferWithIds(ch.tokenAddr, lockedItems.map(function (x) { return x.orderId; }), recs, amts)
                : encodeBatchTransferFrom(ch.tokenAddr, recs, amts);
              setBatchLog("💸 [" + idx + "/" + plan.chunks.length + "] 正在模拟校验并持久化退款广播意图" + (useV2Now ? "（V2 链上订单防重）" : "") + "…");
              return Promise.all([
                A.wallet.rpcOn("anubis", "eth_call", [{ from: account, to: batchSender, data: callData }, "latest"]).catch(function (e) { throw new Error(K().niceError(e)); }),
                A.wallet.rpcOn("anubis", "eth_estimateGas", [{ from: account, to: batchSender, data: callData }]).then(function (g) { return "0x" + (BigInt(g) * 13n / 10n).toString(16); }, function () { return null; })
              ]).then(function (sim) {
                // 和打款一样：草稿先记再登记，确认锁放掉了才删
                batchRfDrafts = batchRfDrafts.filter(function (d) { return d.lockToken !== lockTok; });
                batchRfDrafts.unshift({
                  refundTx: "",
                  entryIds: entryIds,
                  lockToken: lockTok,
                  tokenAddr: low(ch.tokenAddr),
                  tokenSym: ch.tokenSym,
                  totalNum: ch.totalStr,
                  count: entryIds.length,
                  state: "broadcasting",
                  at: Date.now()
                });
                saveBatchRfDrafts();
                return signAdminPayload("mark_refund_broadcast", "RB" + idx + "-" + entryIds.length, {
                  entryIds: entryIds,
                  batchLockToken: lockTok,
                  phase: "broadcasting"
                }).then(postApi).then(function (mbRes) {
                  if (!mbRes || !mbRes.ok) throw new Error((mbRes && mbRes.error) || "持久化退款广播意图失败，已中止退币");
                  broadcastingEntered = true;
                  var txObj = { from: account, to: batchSender, data: callData };
                  if (sim[1]) txObj.gas = sim[1];
                  setBatchLog("💸 [" + idx + "/" + plan.chunks.length + "] 请在钱包确认打包退回第 " + idx + " 批（" + ch.items.length + " 笔 " + ch.tokenSym + "，共 " + ch.totalStr + (useV2Now ? " · V2 订单防重" : "") + "）…");
                  return A.wallets.ask(A.wallet.get(), { method: "eth_sendTransaction", params: [txObj] });
                });
              });
            }).then(function (txh) {
              if (!/^0x[0-9a-fA-F]{64}$/.test(String(txh || ""))) {
                throw new Error("未获取到合法交易哈希，但钱包可能已广播！已锁定保护禁止重发，请到账本查实后核销！");
              }
              var txHash = String(txh);
              broadcasted = true;
              batchRfDrafts = batchRfDrafts.filter(function (d) { return d.lockToken !== lockTok && low(d.refundTx) !== low(txHash); });
              batchRfDrafts.unshift({
                refundTx: txHash,
                entryIds: entryIds,
                lockToken: lockTok,
                tokenAddr: low(ch.tokenAddr),
                tokenSym: ch.tokenSym,
                totalNum: ch.totalStr,
                count: entryIds.length,
                state: "broadcasted",
                at: Date.now()
              });
              saveBatchRfDrafts();
              setBatchLog("⏳ [" + idx + "/" + plan.chunks.length + "] 批量退币已广播（" + txHash.slice(0, 12) + "…），正在登记服务端防丢锁并等待链上确认…");
              return signAdminPayload("mark_refund_broadcast", txHash.slice(0, 12), {
                entryIds: entryIds,
                batchLockToken: lockTok,
                phase: "broadcasted",
                refundTx: txHash
              }).then(postApi).catch(function () { return null; }).then(function () {
                return A.wallet.waitOn("anubis", txHash);
              }).then(function (rc) {
                var isOk = Boolean(rc && (rc.status === "0x1" || rc.status === 1 || rc.status === true));
                var isExplicitRevert = Boolean(rc && (rc.status === "0x0" || rc.status === 0 || rc.status === false));
                if (isExplicitRevert) {
                  return signAdminPayload("release_refund_locks", "RREV" + idx, {
                    entryIds: entryIds,
                    batchLockToken: lockTok
                  }).then(postApi).then(function (relRes) {
                    if (relRes && relRes.ok && relRes.released > 0) {
                      batchRfDrafts = batchRfDrafts.filter(function (d) { return low(d.refundTx) !== low(txHash) && d.lockToken !== lockTok; });
                      saveBatchRfDrafts();
                    }
                    throw new Error("该批链上退币执行失败（链上已证实回滚，未扣币）");
                  });
                }
                if (!isOk) {
                  throw new Error("⏳ 等待退币回执超时，交易可能仍在打包或已上链！已永久锁死防重发，请点「🔗 一键核销（绝不重发）」或「🔍 链上查核解锁」！");
                }
                // 旧 V1 合约才要复核「授权已归零」；V2 是长期授权，同一张单链上只能付一次，不看这个
                return (standsAllow(batchSender, useV2Now) ? Promise.resolve(0n) : K().read(ch.tokenAddr, SEL.allow + u(cfg.vault) + u(batchSender)).then(strictUint256).catch(function () { return null; })).then(function (remRfAllow) {
                  if (remRfAllow !== 0n) st.paused = true;
                  setBatchLog("📝 [" + idx + "/" + plan.chunks.length + "] 链上已确认" + (standsAllow(batchSender, useV2Now) ? "" : (remRfAllow === 0n ? "（精确授权已核实归零 ✅）" : "（⚠️ 残留授权非 0 或读取异常，已自动暂停后续批次）")) + "！正在一次性核销 " + entryIds.length + " 笔并写入永久账本…");
                  return signAdminPayload("batch_refund_entries", txHash.slice(0, 12), {
                    refundTx: txHash,
                    entryIds: entryIds,
                    lockToken: lockTok
                  }).then(postApi).then(function (sres) {
                    if (!isRefundSettlementFullyConfirmed(sres, entryIds, txHash)) {
                      throw new Error((sres && sres.error) || "部分退币份额核销未确认或存在冲突，已保留草稿请核查链上账本！");
                    }
                    return txHash;
                  });
                });
              });
            }).then(function (txHash) {
              batchRfDrafts = batchRfDrafts.filter(function (d) { return low(d.refundTx) !== low(txHash) && d.lockToken !== lockTok; });
              saveBatchRfDrafts();
              ch.items.forEach(function (x) { x.runState = "done"; x.runTx = txHash; x.selected = false; });
              st.doneCount += ch.items.length;
              st.runLog = "✅ 第 " + idx + "/" + plan.chunks.length + " 批完成（" + ch.items.length + " 笔 " + ch.tokenSym + " 已到账核销）！";
              paintModal();
              return nextChunk();
            }).catch(function (err) {
              if (err && err.allSkipped) return nextChunk();
              var msg = K().niceError(err);
              ch.items.forEach(function (x) { if (x.runState !== "done") { x.runState = "fail"; x.runErr = msg; } });
              st.failCount += ch.items.length;
              if (lockTok && !broadcasted) {
                if (!broadcastingEntered) {
                  signAdminPayload("release_refund_locks", "REL" + idx, { entryIds: entryIds, batchLockToken: lockTok }).then(postApi).then(function (rr) {
                    if (rr && rr.ok) { batchRfDrafts = batchRfDrafts.filter(function (d) { return d.lockToken !== lockTok; }); saveBatchRfDrafts(); if (modalState) paintModal(); }
                  }).catch(function () {});
                } else if (isWalletUserReject(err)) {
                  signAdminPayload("release_refund_locks", "REJ" + idx, { entryIds: entryIds, batchLockToken: lockTok, userRejected: true }).then(postApi).then(function (rr) {
                    if (rr && rr.ok && rr.released > 0) {
                      batchRfDrafts = batchRfDrafts.filter(function (d) { return d.lockToken !== lockTok; });
                      saveBatchRfDrafts();
                    }
                  }).catch(function () {});
                }
              }
              throw err;
            });
        }

        // 直连逐笔模式（已接入 K_RF_STATE 广播状态机，若已部署 V2 则优先走 V2 订单防重）
        var one = ch.items[0];
        var oneLock = "";
        var oneBcEntered = false;
        var oneBroadcasted = false;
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
            // Astra R7 B12-FE + R8 W8：直连逐笔分支与批量分支共用严格双向通道校验，要求本地与服务端的 channel / V2 合约地址完全一致！
            var srvCh1 = String(pre.channel || "").toLowerCase();
            var srvContract1 = low(pre.contractAddr || pre.batchSenderV2 || "");
            var oneV2 = activeSenderOf(apiData && apiData.cfg);
            if (srvCh1 === "v2") {
              if (!/^0x[0-9a-f]{40}$/.test(srvContract1) || !/^0x[0-9a-fA-F]{64}$/.test(String(pre.orderId || ""))) {
                throw new Error("🚨 服务端已锁定 V2 防重通道，但合约地址或订单号缺失，已中止发送（严禁退回普通转账）！");
              }
              if (!oneV2.isV2 || !oneV2.addr || low(oneV2.addr) !== srvContract1) {
                throw new Error("🚨 本地配置与服务端锁定 V2 合约地址不一致（请先刷新页面同步最新 V2 配置后再重新锁单）！");
              }
            } else {
              if (/^0x[0-9a-f]{40}$/.test(srvContract1) && srvCh1 !== "v1") {
                throw new Error("🚨 服务端返回通道与合约地址不一致，请刷新页面后重试！");
              }
              if (oneV2.isV2 && oneV2.addr) {
                throw new Error("🚨 服务端锁定通道（" + (srvCh1 || "direct") + "）与本地 V2 合约不一致，请刷新页面后重试！");
              }
            }
            var useOneV2 = Boolean(srvCh1 === "v2" && oneV2.isV2 && /^0x[0-9a-f]{40}$/.test(srvContract1) && low(oneV2.addr) === srvContract1);
            var targetV2One = useOneV2 ? srvContract1 : "";
            var prepAllowP = useOneV2
              ? ensurePayAllow(ae.tokenAddr, ae.tokenSym, targetV2One, true, reqW, ae.amtNum, setBatchLog)
              : Promise.resolve();
            return prepAllowP.then(function () {
              var toTgt = useOneV2 ? targetV2One : ae.tokenAddr;
              var callD = useOneV2
                ? encodeBatchTransferWithIds(ae.tokenAddr, [pre.orderId], [dest], [String(reqW)])
                : (SEL.transfer + u(dest) + u(reqW));
              return signAdminPayload("mark_refund_broadcast", "RD1-" + one.id, {
                entryIds: [one.id],
                lockToken: oneLock,
                phase: "broadcasting"
              }).then(postApi).then(function (mb) {
                if (!mb || !mb.ok) throw new Error((mb && mb.error) || "持久化退币广播状态失败");
                oneBcEntered = true;
                batchRfDrafts = batchRfDrafts.filter(function (d) { return d.lockToken !== oneLock; });
                batchRfDrafts.unshift({
                  refundTx: "",
                  entryIds: [one.id],
                  lockToken: oneLock,
                  tokenAddr: low(ae.tokenAddr),
                  tokenSym: ae.tokenSym,
                  totalNum: String(ae.amtNum || ""),
                  count: 1,
                  state: "broadcasting",
                  at: Date.now()
                });
                saveBatchRfDrafts();
                setBatchLog("💸 [" + idx + "/" + plan.chunks.length + "] 请在钱包确认退回 " + ae.amtNum + " " + ae.tokenSym + " → " + A.short(dest) + "（尾号 " + dest.slice(-4) + (useOneV2 ? " · V2 订单防重" : "") + "）…");
                return A.wallet.rpcOn("anubis", "eth_estimateGas", [{ from: account, to: toTgt, data: callD }]).then(function (g) { return "0x" + (BigInt(g) * 13n / 10n).toString(16); }, function () { return null; }).then(function (gasH) {
                  var txObj = { from: account, to: toTgt, data: callD };
                  if (gasH) txObj.gas = gasH;
                  return A.wallets.ask(A.wallet.get(), { method: "eth_sendTransaction", params: [txObj] });
                });
              });
            }).then(function (tx) {
              var txh = String(tx || "");
              if (!/^0x[0-9a-fA-F]{64}$/.test(txh)) throw new Error("未获取到交易哈希，但钱包可能已广播！已锁死保护请到账本查实后核销");
              oneBroadcasted = true;
              refundDraft[one.id] = { tx: txh, amt: ae.amtNum, sym: ae.tokenSym, user: dest, at: Date.now() };
              saveRefundDraft();
              batchRfDrafts = batchRfDrafts.filter(function (d) { return d.lockToken !== oneLock && low(d.refundTx) !== low(txh); });
              batchRfDrafts.unshift({
                refundTx: txh,
                entryIds: [one.id],
                lockToken: oneLock,
                tokenAddr: low(ae.tokenAddr),
                tokenSym: ae.tokenSym,
                totalNum: String(ae.amtNum || ""),
                count: 1,
                state: "broadcasted",
                at: Date.now()
              });
              saveBatchRfDrafts();
              return signAdminPayload("mark_refund_broadcast", txh.slice(0, 12), {
                entryIds: [one.id],
                lockToken: oneLock,
                phase: "broadcasted",
                refundTx: txh
              }).then(postApi).catch(function () { return null; }).then(function () {
                return A.wallet.waitOn("anubis", txh);
              }).then(function (rc) {
                var isOk = Boolean(rc && (rc.status === "0x1" || rc.status === 1 || rc.status === true));
                var isRev = Boolean(rc && (rc.status === "0x0" || rc.status === 0 || rc.status === false));
                if (isRev) {
                  return signAdminPayload("release_refund_locks", "RDR-" + one.id, { entryIds: [one.id], lockToken: oneLock }).then(postApi).then(function (rr) {
                    if (rr && rr.ok && rr.released > 0) {
                      delete refundDraft[one.id];
                      saveRefundDraft();
                      batchRfDrafts = batchRfDrafts.filter(function (d) { return low(d.refundTx) !== low(txh) && d.lockToken !== oneLock; });
                      saveBatchRfDrafts();
                    }
                    throw new Error("该笔退币在链上回滚（未扣币）");
                  });
                }
                if (!isOk) throw new Error("⏳ 等待退币回执超时，交易可能仍在打包或已上链！已保留草稿与锁保护，请点一键核销！");
                return signAdminPayload("refund_entry", one.id, { entryId: one.id, refundTx: txh, lockToken: oneLock }).then(postApi).then(function (res) {
                  if (!res || res.ok !== true || res.partialSync) throw new Error((res && res.error) || "单笔核销未确认，已保留草稿！");
                  return txh;
                });
              });
            });
          }).then(function (txh) {
            delete refundDraft[one.id];
            saveRefundDraft();
            batchRfDrafts = batchRfDrafts.filter(function (d) { return low(d.refundTx) !== low(txh) && d.lockToken !== oneLock; });
            saveBatchRfDrafts();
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
            if (oneLock && !oneBroadcasted) {
              if (!oneBcEntered) {
                signAdminPayload("release_refund_locks", one.id, { entryIds: [one.id], lockToken: oneLock }).then(postApi).catch(function () {});
              } else if (isWalletUserReject(err)) {
                signAdminPayload("release_refund_locks", "RDJ-" + one.id, { entryIds: [one.id], lockToken: oneLock, userRejected: true }).then(postApi).then(function (rr) {
                  if (rr && rr.ok && rr.released > 0) {
                    batchRfDrafts = batchRfDrafts.filter(function (d) { return d.lockToken !== oneLock; });
                    saveBatchRfDrafts();
                  }
                }).catch(function () {});
              }
            }
            throw err;
          });
      }

      return allowFirst().then(nextChunk);
    }).then(function () {
      busy = false;
      st.running = false;
      st.phase = st.paused ? "ready" : "done";
      if (!st.paused) {
        st.runLog = st.doneCount ? ("🎉 批量退款全部执行完成！本次成功退回并核销 " + st.doneCount + " 笔" + skipNote(st) + "。") : ("⚠️ 这次一笔都没退出去" + skipNote(st) + "。");
        if (st.doneCount) say("🎉 " + T("批量退款完成：已安全退回并核销") + " " + st.doneCount + " " + T("笔待退单！"), "ok");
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

  // ---------- 4.9 批量发放分红 & 到期本金（V2 防重合约一次最多 100 笔 + 逐笔独立权威状态机防重） ----------
  function doSettleBatchPayDraft(draftIdx, manualTxOverride) {
    if (busy) return;
    var drafts = allActivePayDrafts();
    var d = drafts[draftIdx];
    if (!d) return;
    var txToUse = String(manualTxOverride || d.payTx || "").trim();
    if (!/^0x[0-9a-fA-F]{64}$/.test(txToUse)) {
      say("请先到专户中文账本查实交易哈希并粘贴完整 0x 交易号后再核销！", "bad");
      return;
    }
    var targetIds = d.payoutIds || [];
    busy = true;
    paintBody();
    if (modalState) paintModal();
    say("🔗 " + T("正在核销已广播的打款交易（绝不重复发币）…"), "");
    signAdminPayload("batch_mark_paid", txToUse.slice(0, 12), {
      payTx: txToUse,
      payoutIds: targetIds,
      payLockToken: d.lockToken || ""
    }).then(postApi).then(function (res) {
      if (!isSettlementFullyConfirmed(res, targetIds, txToUse)) {
        var extraMsg = (res && res.reconciliationRequired)
          ? "🚨 账本已落盘但检测到份额分红对账差异（reconciliationRequired），已保留提示请立即人工核查账本！"
          : ((res && res.error) || "核销未覆盖全部目标订单或存在交易归属冲突，已保留草稿请立即核查账本！");
        throw new Error(extraMsg);
      }
      batchPayDrafts = batchPayDrafts.filter(function (x) {
        return !(low(x.payTx) === low(txToUse) || (d.payTx && low(x.payTx) === low(d.payTx)) || (d.lockToken && x.lockToken === d.lockToken));
      });
      saveBatchPayDrafts();
      // 草稿补核销后顺带复核旧 V1 合约剩余授权是否归零，非 0 或读取失败给出明确预警（V2 是长期授权，不看这个）
      var cfgNow = apiData && apiData.cfg;
      var sNow = activeSenderOf(cfgNow);
      var tokCheck = (d.tokenAddr && /^0x[0-9a-f]{40}$/i.test(d.tokenAddr)) ? low(d.tokenAddr) : low(AILGNS);
      var allowChkP = (cfgNow && cfgNow.vault && sNow.addr && !standsAllow(sNow.addr, sNow.isV2))
        ? K().read(tokCheck, SEL.allow + u(cfgNow.vault) + u(sNow.addr)).then(strictUint256).catch(function () { return null; })
        : Promise.resolve(0n);
      return allowChkP.then(function (remA) {
        busy = false;
        if (remA === null) {
          say("✅ 打款已核销（本次 " + ((res && res.settledCount) || 0) + " 笔），但复核批量合约残留授权失败，建议手动检查授权额度！", "bad", txToUse);
        } else if (remA > 0n) {
          say("✅ 打款已核销（本次 " + ((res && res.settledCount) || 0) + " 笔），⚠️ 检测到批量合约仍有残留授权额度，请勿重复发起并检查！", "bad", txToUse);
        } else {
          say("✅ " + T("打款已安全核销完成（本次核销") + " " + ((res && res.settledCount) || 0) + " " + (standsAllow(sNow.addr, sNow.isV2) ? T("笔）！") : T("笔，授权已归零）！")), "ok", txToUse);
        }
        return refreshAll().then(function () { if (modalState) paintModal(); });
      });
    }).catch(function (e) {
      busy = false;
      say(K().niceError(e), "bad");
      paintBody();
      if (modalState) paintModal();
    });
  }

  function doAuditUnlockPayDraft(draftIdx) {
    if (busy) return;
    var drafts = allActivePayDrafts();
    var d = drafts[draftIdx];
    if (!d || !d.lockToken || !Array.isArray(d.payoutIds) || !d.payoutIds.length) {
      say("缺少锁凭证，无法执行链上核验解锁，请核对中文账本后贴哈希核销。", "bad");
      return;
    }
    busy = true;
    paintBody();
    if (modalState) paintModal();
    say("🔍 " + T("正在链上核验专户 nonce 与转出流水，确认未发出/已回滚后才解锁…"), "");
    function runUnlockPay() {
      return signAdminPayload("release_payout_locks", "AUD-" + d.lockToken.slice(-6), {
        payoutIds: d.payoutIds,
        payLockToken: d.lockToken,
        forceNonceAudit: true
      }).then(postApi);
    }
    runUnlockPay().catch(function (e) {
      if (e && e.code === "ALLOWANCE_NONZERO" && e.data) {
        return zeroV2AllowanceForUnlock(e.data).then(runUnlockPay);
      }
      throw e;
    }).then(function (res) {
      if (!res || !res.ok || (!(res.released > 0) && !noLockLeft(res, d))) {
        throw new Error((res && res.error) || "链上未证实安全回滚，已拒绝解锁（请核对账本后贴哈希核销）");
      }
      batchPayDrafts = batchPayDrafts.filter(function (x) {
        return !(x.lockToken === d.lockToken || (d.payTx && low(x.payTx) === low(d.payTx)));
      });
      saveBatchPayDrafts();
      // Fable Fix #3：解锁后若为 V1 合约则强制归零残留授权防迟到交易双付；V2 订单级防重则无需担心迟到双付，但仍顺带检测残留授权
      var cfgNow = apiData && apiData.cfg;
      var sNow = activeSenderOf(cfgNow);
      var tokCheck = (d.tokenAddr && /^0x[0-9a-f]{40}$/i.test(d.tokenAddr)) ? low(d.tokenAddr) : low(AILGNS);
      var allowChkP = (cfgNow && cfgNow.vault && sNow.addr)
        ? K().read(tokCheck, SEL.allow + u(cfgNow.vault) + u(sNow.addr)).then(strictUint256).catch(function () { return null; })
        : Promise.resolve(0n);
      return allowChkP.then(function (remA) {
        if (sNow.isV2) {
          busy = false;
          say("✅ " + T("V2 链上订单防重合约已证实未执行，锁已安全解除！"), "ok");
          return refreshAll().then(function () { if (modalState) paintModal(); });
        }
        if (remA === null) {
          busy = false;
          say("⚠️ 锁已解除，但链上读取批量合约残留授权失败！重试前请务必确认批量合约授权为 0，防迟到交易双付！", "bad");
          return refreshAll().then(function () { if (modalState) paintModal(); });
        }
        if (remA > 0n) {
          say("🛡️ 锁已解除，检测到批量合约仍有残留授权！为防钱包队列旧交易迟到双付，请先确认将残留授权归零（approve 0）…", "bad");
          return K().ready().then(function () {
            account = low(K().account());
            if (account !== low(cfgNow.vault)) {
              throw new Error("请先切换至专户钱包将批量合约残留授权归零（approve 0）后再重发！");
            }
            return K().send(tokCheck, SEL.approve + u(sNow.addr) + u(0n), function (m) {
              say("🔑 正在归零残留授权：" + m, "");
            }, "归零残留授权");
          }).then(function () {
            return K().read(tokCheck, SEL.allow + u(cfgNow.vault) + u(sNow.addr)).then(strictUint256).catch(function () { return null; });
          }).then(function (afterA) {
            busy = false;
            if (afterA === 0n) {
              say("✅ " + T("链上 nonce 与流水已证实未扣币，锁已安全解除，且残留授权已归零！"), "ok");
            } else {
              say("⚠️ 锁已解除，但残留授权尚未归零，请确认归零后再重发！", "bad");
            }
            return refreshAll().then(function () { if (modalState) paintModal(); });
          }).catch(function (ae) {
            busy = false;
            say("⚠️ 锁已解除，但批量合约仍有残留授权未归零（" + K().niceError(ae) + "）！重发前请务必先将授权归零（approve 0）！", "bad");
            return refreshAll().then(function () { if (modalState) paintModal(); });
          });
        }
        busy = false;
        say("✅ " + T("链上 nonce 与流水已证实未扣币，锁已安全解除！"), "ok");
        return refreshAll().then(function () { if (modalState) paintModal(); });
      });
    }).catch(function (e) {
      busy = false;
      say(K().niceError(e), "bad");
      paintBody();
      if (modalState) paintModal();
    });
  }

  function maxPayN() { return Number((apiData && apiData.batchPayoutMaxChunk) || 10) || 10; }
  function batchPayPlanOf(st) {
    var cfg = apiData && apiData.cfg;
    var maxChunk = maxPayN();
    var sel = (st && st.items || []).filter(function (x) { return !x.blocked && !x.isSelfVault && x.selected && x.runState !== "done"; });
    var byTok = {};
    sel.forEach(function (it) {
      if (!byTok[it.tokenAddr]) byTok[it.tokenAddr] = { tokenAddr: it.tokenAddr, tokenSym: it.tokenSym, tokenDec: it.tokenDec, items: [], totalWei: 0n };
      byTok[it.tokenAddr].items.push(it);
      byTok[it.tokenAddr].totalWei += BigInt(it.amtWei || "0");
    });
    var senderInfoP = activeSenderOf(cfg);
    var hasContract = Boolean(senderInfoP.addr);
    var useV2 = senderInfoP.isV2;
    var balsReady = Boolean(st && st.vaultBals && typeof st.vaultBals === "object");
    var chunks = [];
    var summaries = [];
    Object.keys(byTok).forEach(function (ta) {
      var g = byTok[ta];
      var vb = balsReady ? st.vaultBals[ta] : null;
      var balState = !vb ? "loading" : (vb.wei >= g.totalWei ? "ok" : "low");
      var enough = balState === "ok";
      var sz = hasContract ? maxChunk : 1;
      var nChunks = Math.ceil(g.items.length / sz);
      summaries.push({
        tokenAddr: ta,
        tokenSym: g.tokenSym,
        tokenDec: g.tokenDec,
        count: g.items.length,
        totalWei: g.totalWei,
        totalStr: fmtBig(g.totalWei, g.tokenDec, g.tokenDec === 9 ? 2 : 6),
        vaultStr: vb ? fmtBig(vb.wei, g.tokenDec, g.tokenDec === 9 ? 2 : 6) : "读取中…",
        balState: balState,
        enough: enough,
        nChunks: nChunks
      });
      for (var i = 0; i < g.items.length; i += sz) {
        chunks.push(chunkOf(g, g.items.slice(i, i + sz)));
      }
    });
    var allEnough = balsReady && summaries.length > 0 && summaries.every(function (s) { return s.enough; });
    return { sel: sel, summaries: summaries, chunks: chunks, hasContract: hasContract, useV2: useV2, senderAddr: senderInfoP.addr, balsReady: balsReady, allEnough: allEnough };
  }

  function openAdminBatchPayModal() {
    if (busy) return;
    var cfg = apiData && apiData.cfg;
    if (!cfg || !cfg.vault) { say(T("请先绑定官方专户地址"), "bad"); return; }
    var allPay = (apiData && apiData.allPayouts) || [];
    var pend = allPay.filter(function (x) { return x && x.status === "requested"; });
    var activeDrafts = allActivePayDrafts();
    if (!pend.length && !activeDrafts.length) { say(T("当前没有待发放的分红或到期本金"), ""); return; }
    var items = pend.map(function (py) {
      var toL = low(py.to);
      var isSelf = toL === low(cfg.vault);
      var blk = !isSelf ? blockedInfoOf(toL) : null;
      var dec = Number(py.tokenDec) || 18;
      var w = py.amtWei ? BigInt(py.amtWei) : parseDec(String(py.amt || "0"), dec);
      return {
        id: py.id,
        kind: py.kind,
        to: toL,
        tokenAddr: low(py.tokenAddr || AILGNS),
        tokenSym: py.tokenSym || "AiLGNS",
        tokenDec: dec,
        amt: py.amt,
        amtWei: w.toString(),
        note: py.note || "",
        isSelfVault: isSelf,
        blocked: !!blk,
        staticBlocked: !!blk,
        blockReason: blk ? (blk.reason || T("防盗黑名单禁发")) : "",
        e7702State: "",
        e7702Delegate: "",
        e7702Label: "",
        customerWaiver: null,
        userUnchecked: false,
        selected: !isSelf && !blk && w > 0n,
        runState: "idle",
        runTx: "",
        runErr: ""
      };
    });
    var bpScanId = Date.now() + "-" + Math.random().toString(36).slice(2, 6);
    modalState = {
      kind: "admin_batch_pay",
      scanId: bpScanId,
      items: items,
      vaultBals: null,
      e7702Scanning: false,
      e7702ScanErr: "",
      confirm1: false,
      confirm2: false,
      running: false,
      paused: false,
      doneCount: 0,
      failCount: 0,
      curBatchIdx: 0,
      totalBatches: 0,
      runLog: "",
      detailsOpen: false
    };
    function runBatchPayPrecheck() {
      if (!modalState || modalState.kind !== "admin_batch_pay" || modalState.scanId !== bpScanId) return;
      var scanTargets = modalState.items.filter(function (x) { return !x.isSelfVault && !x.staticBlocked && x.runState !== "done"; });
      if (!scanTargets.length) { modalState.e7702Scanning = false; modalState.e7702ScanErr = ""; paintModal(); return; }
      modalState.e7702Scanning = true;
      modalState.e7702ScanErr = "";
      paintModal();
      var chunksP = [];
      for (var ci = 0; ci < scanTargets.length; ci += 60) chunksP.push(scanTargets.slice(ci, ci + 60));
      var byIdP = {};
      scanTargets.forEach(function (x) { byIdP[x.id] = x; });
      Promise.all(chunksP.map(function (ch) {
        var pids = ch.map(function (x) { return x.id; });
        return signAdminPayload("batch_precheck_payout", "PP-" + pids.length, { payoutIds: pids }).then(postApi);
      })).then(function (resArr) {
        if (!modalState || modalState.kind !== "admin_batch_pay" || modalState.scanId !== bpScanId) return;
        modalState.e7702Scanning = false;
        modalState.e7702ScanErr = "";
        var planChangedP = false;
        resArr.forEach(function (res) {
          if (res && res.policy7702 && apiData) apiData.policy7702 = res.policy7702;
          var arr = (res && Array.isArray(res.results)) ? res.results : [];
          arr.forEach(function (r) {
            var it = byIdP[r.id];
            if (!it) return;
            var prevBlk = !!it.blocked, prevSel = !!it.selected;
            var e7 = r.eip7702 || {};
            if (r.ok && !r.blocked) {
              it.blocked = false;
              it.blockReason = "";
              it.e7702State = e7.safe7702 ? "safe" : "";
              it.e7702Delegate = low(e7.delegate || "");
              it.e7702Label = String(e7.safeLabel || "");
              it.customerWaiver = null;
              if (it.runState !== "done" && !it.userUnchecked) {
                try { it.selected = BigInt(it.amtWei || "0") > 0n; } catch (e) { it.selected = false; }
              }
            } else {
              it.blocked = true;
              it.selected = false;
              it.blockReason = String(r.error || "链上核验未通过");
              it.e7702Delegate = low(e7.delegate || "");
              it.e7702State = r.code === "UNKNOWN_EIP7702" ? "unknown" : (r.code === "MALICIOUS_EIP7702" ? "malicious" : "");
              it.customerWaiver = r.customerWaiver || null;
            }
            if (!!it.blocked !== prevBlk || !!it.selected !== prevSel) planChangedP = true;
          });
        });
        if (planChangedP) { modalState.confirm1 = false; modalState.confirm2 = false; }
        paintModal();
      }).catch(function (e) {
        if (!modalState || modalState.kind !== "admin_batch_pay" || modalState.scanId !== bpScanId) return;
        modalState.e7702Scanning = false;
        modalState.e7702ScanErr = K().niceError(e);
        paintModal();
      });
    }
    modalState.rescan7702 = runBatchPayPrecheck;
    paintModal();
    loadBatchVaultBalances().then(function (vb) {
      if (modalState && modalState.kind === "admin_batch_pay" && modalState.scanId === bpScanId) {
        modalState.vaultBals = vb;
        paintModal();
      }
    });
    runBatchPayPrecheck();
  }

  function doRunBatchPay() {
    var st = modalState;
    if (!st || st.kind !== "admin_batch_pay" || busy || st.running) return;
    if (st.e7702Scanning || st.e7702ScanErr) { say("⏳ 请先等待收款地址 EIP-7702 链上预检完成再发币", "bad"); return; }
    var cfg = apiData && apiData.cfg;
    if (!cfg || !cfg.vault) return;
    var plan = batchPayPlanOf(st);
    if (!plan.sel.length) { say(T("请至少勾选 1 笔待打款单"), "bad"); return; }
    if (allActivePayDrafts().length > 0) {
      say("🚨 检测到未核销的已广播/待核实打款交易！严禁再次发币，请先点上方「🔗 一键核销（绝不重发）」处理完再继续！", "bad");
      paintModal();
      return;
    }
    if (!plan.balsReady) { say("⏳ 正在读取专户余额，请稍候 1 秒后再点确认", "bad"); return; }
    if (!plan.allEnough) { say("🚨 专户余额不足以支付本批总额，请先补足或取消勾选部分订单", "bad"); return; }
    if (!plan.hasContract) { say("请先点击一键部署零托管 V2 订单防重批量发送合约", "bad"); return; }

    var approvedBatchSender = plan.senderAddr;
    var approvedPayIsV2 = plan.useV2;
    busy = true;
    st.running = true;
    st.paused = false;
    st.totalBatches = plan.chunks.length;
    st.curBatchIdx = 0;
    st.runLog = "🔗 正在连接专户钱包 " + A.short(cfg.vault) + "…";
    paintModal();

    try { K().useMarket("ailgns"); } catch (e) {}
    K().ready().then(function () {
      account = low(K().account());
      if (account !== low(cfg.vault)) throw new Error(T("请先切换钱包为专户地址") + "（" + A.short(cfg.vault) + "）");

      var idx = 0;
      st.skipCount = 0; st.skipTail = [];
      function allowFirst() {
        var p = Promise.resolve();
        if (standsAllow(approvedBatchSender, approvedPayIsV2)) plan.summaries.forEach(function (s) { p = p.then(function () { return ensurePayAllow(s.tokenAddr, s.tokenSym, approvedBatchSender, true, s.totalWei, s.totalStr, setBatchLog); }); });
        return p;
      }
      function nextPayChunk() {
        if (!modalState || modalState.kind !== "admin_batch_pay") return Promise.resolve();
        if (st.paused) {
          st.runLog = "⏸ 已按你的要求暂停后续批次（已发出批次全部安全核销完成）。";
          return Promise.resolve();
        }
        if (idx >= plan.chunks.length) return Promise.resolve();
        var ch = plan.chunks[idx++];
        st.curBatchIdx = idx;

        // 不可变本批计划快照（用于与后端返回锁单严格逐项比对）
        var payoutIds = ch.items.map(function (x) { return x.id; });
        var snapById = {};
        ch.items.forEach(function (x) {
          snapById[x.id] = { to: low(x.to), amtWei: BigInt(x.amtWei || "0") };
        });
        var onSkipPay = function (out, rest, why) {
          out.forEach(function (x) { x.runState = "fail"; x.runErr = "已跳过，没发：" + why; x.selected = false; delete snapById[x.id]; });
          st.skipCount = (st.skipCount || 0) + out.length;
          st.skipTail = (st.skipTail || []).concat(out.map(function (x) { return low(x.to).slice(-4); }));
          ch = chunkOf(ch, rest);
          payoutIds = rest.map(function (x) { return x.id; });
          snapTotalWei = ch.totalWei;
          setBatchLog("⏭️ 跳过 " + out.length + " 笔有问题的，其余 " + rest.length + " 笔重新锁单…");
        };
        var snapTokenAddr = low(ch.tokenAddr);
        var snapTokenDec = Number(ch.tokenDec);
        var snapTotalWei = ch.totalWei;
        if (activeSenderOf(apiData && apiData.cfg).addr !== approvedBatchSender) {
          return Promise.reject(new Error("🚨 批量合约地址发生变化，已中止发币，请刷新页面核对！"));
        }

        ch.items.forEach(function (x) { x.runState = "sending"; x.runErr = ""; });
        paintModal();

        var lockTok = "";
        var broadcastingEntered = false;
        var broadcasted = false;
        var lockedItems = null;
        var lockedTokenAddr = "";
        var lockedTotalWei = 0n;
        var curDraftTx = "";
        setBatchLog("🔒 [" + idx + "/" + plan.chunks.length + "] 正在后端加逐笔独立锁、查黑名单/EIP-7702 并全量核对专户链上流水（" + ch.items.length + " 笔 " + ch.tokenSym + "）…");

        return lockBatch("acquire_payout_locks", "payoutIds", "P" + idx, ch.items, onSkipPay, ch.items.length)
          .then(function (lres) {
            if (!lres || !lres.ok || !lres.payLockToken || !Array.isArray(lres.items) || lres.items.length !== payoutIds.length) {
              throw new Error((lres && lres.error) || "批量打款锁单核验失败");
            }
            lockTok = String(lres.payLockToken);
            lockedTokenAddr = low(lres.tokenAddr || "");
            if (lockedTokenAddr !== snapTokenAddr || Number(lres.tokenDec) !== snapTokenDec) {
              throw new Error("🚨 计划一致性校验失败：后端返回币种/精度与前端计划不符，已中止！");
            }
            lockedItems = lres.items;
            lockedTotalWei = BigInt(lres.totalWei || "0");
            // Astra B7：前后端双向校验通道与合约地址
            var srvChPay = String(lres.channel || "").toLowerCase();
            var srvAddrPay = low(lres.contractAddr || lres.batchSenderV2 || "");
            if ((approvedPayIsV2 && (srvChPay !== "v2" || srvAddrPay !== approvedBatchSender)) || (!approvedPayIsV2 && (srvChPay === "v2" || (lres.batchSenderV2 && /^0x[0-9a-f]{40}$/i.test(lres.batchSenderV2))))) {
              throw new Error("🚨 前后端打款通道版本或合约地址不一致（请刷新同步最新 V2 合约配置），已中止发币！");
            }
            if (srvAddrPay && srvAddrPay !== approvedBatchSender) {
              throw new Error("🚨 服务端锁单合约地址与本地计划不符，已中止发币，请刷新核对！");
            }
            var seenIds = {};
            var sumW = 0n;
            for (var k = 0; k < lockedItems.length; k++) {
              var li = lockedItems[k];
              var lid = String((li && li.payoutId) || "");
              var ex = snapById[lid];
              if (!ex || seenIds[lid]) {
                throw new Error("🚨 计划一致性校验失败：返回订单集合与计划不一致，已中止！");
              }
              seenIds[lid] = true;
              var liTo = low(li.to || "");
              var liWei = BigInt(li.amtWei || "0");
              if (liTo !== ex.to || liWei !== ex.amtWei || liWei <= 0n) {
                throw new Error("🚨 计划一致性校验失败：订单 " + lid + " 收款人或整数金额与计划不一致，已中止！");
              }
              if (approvedPayIsV2 && !/^0x[0-9a-fA-F]{64}$/.test(String(li.orderId || ""))) {
                throw new Error("🚨 缺少合法 V2 订单防重 ID，已中止发币！");
              }
              if (blockedInfoOf(liTo)) {
                throw new Error("🚨 本地防线拦截：收款地址 " + liTo + " 在防盗黑名单中，已紧急中止！");
              }
              sumW += liWei;
            }
            if (sumW !== lockedTotalWei || sumW !== snapTotalWei) {
              throw new Error("🚨 计划一致性校验失败：逐笔金额合计与批次总额不符，已中止！");
            }
            return ensurePayAllow(lockedTokenAddr, ch.tokenSym, approvedBatchSender, approvedPayIsV2, lockedTotalWei, ch.totalStr, function (m) { setBatchLog("[" + idx + "/" + plan.chunks.length + "] " + m); });
          }).then(function () {
            var recs = lockedItems.map(function (x) { return low(x.to); });
            var amts = lockedItems.map(function (x) { return String(x.amtWei); });
            var callData = approvedPayIsV2
              ? encodeBatchTransferWithIds(lockedTokenAddr, lockedItems.map(function (x) { return x.orderId; }), recs, amts)
              : encodeBatchTransferFrom(lockedTokenAddr, recs, amts);
            setBatchLog("💸 [" + idx + "/" + plan.chunks.length + "] 正在模拟校验并持久化广播意图" + (approvedPayIsV2 ? "（V2 链上订单防重）" : "") + "（" + ch.items.length + " 笔 " + ch.tokenSym + "，共 " + ch.totalStr + "）…");
            return Promise.all([
              A.wallet.rpcOn("anubis", "eth_call", [{ from: account, to: approvedBatchSender, data: callData }, "latest"]).catch(function (e) { throw new Error(K().niceError(e)); }),
              A.wallet.rpcOn("anubis", "eth_estimateGas", [{ from: account, to: approvedBatchSender, data: callData }]).then(function (g) { return "0x" + (BigInt(g) * 13n / 10n).toString(16); }, function () { return null; })
            ]).then(function (sim) {
              // 广播前先持久化服务端 broadcasting 状态并钉住唯一 EVM nonce，同时立刻落本地草稿防断连丢锁！
              // 草稿要先记再登记：登记万一断在半路（服务器已标成「广播中」，却没回话或恢复清单没写进去），这条草稿是唯一能点「核验解锁」的地方；确认锁放掉了才删
              var drP = {
                payTx: "",
                payoutIds: payoutIds,
                lockToken: lockTok,
                tokenAddr: lockedTokenAddr,
                tokenSym: ch.tokenSym,
                totalNum: ch.totalStr,
                count: payoutIds.length,
                state: "broadcasting",
                at: Date.now()
              };
              batchPayDrafts = batchPayDrafts.filter(function (d) { return d.lockToken !== lockTok; });
              batchPayDrafts.unshift(drP);
              saveBatchPayDrafts();
              return signAdminPayload("mark_payout_broadcast", "PB" + idx + "-" + payoutIds.length, {
                payoutIds: payoutIds,
                payLockToken: lockTok,
                phase: "broadcasting"
              }).then(postApi).then(function (mbRes) {
                if (!mbRes || !mbRes.ok || !Number.isInteger(mbRes.pinnedNonce)) {
                  throw new Error((mbRes && mbRes.error) || "持久化广播意图或钉住 Nonce 失败，已中止发币");
                }
                broadcastingEntered = true;
                drP.pinnedNonce = mbRes.pinnedNonce;
                saveBatchPayDrafts();
                var txObj = { from: account, to: approvedBatchSender, data: callData, nonce: "0x" + Number(mbRes.pinnedNonce).toString(16) };
                if (sim[1]) txObj.gas = sim[1];
                setBatchLog("💸 [" + idx + "/" + plan.chunks.length + "] 请在钱包确认发放第 " + idx + " 批（" + ch.items.length + " 笔 " + ch.tokenSym + "，共 " + ch.totalStr + (approvedPayIsV2 ? " · V2 订单防重" : (" · Nonce #" + mbRes.pinnedNonce)) + "）…");
                return A.wallets.ask(A.wallet.get(), { method: "eth_sendTransaction", params: [txObj] });
              });
            });
          }).then(function (txh) {
            if (!/^0x[0-9a-fA-F]{64}$/.test(String(txh || ""))) {
              throw new Error("未获取到合法交易哈希，但钱包可能已广播！已锁定保护禁止重发，请到中文账本核实后再核销！");
            }
            var txHash = String(txh);
            curDraftTx = txHash;
            broadcasted = true;
            batchPayDrafts = batchPayDrafts.filter(function (d) { return d.lockToken !== lockTok && low(d.payTx) !== low(txHash); });
            batchPayDrafts.unshift({
              payTx: txHash,
              payoutIds: payoutIds,
              lockToken: lockTok,
              tokenAddr: lockedTokenAddr,
              tokenSym: ch.tokenSym,
              totalNum: ch.totalStr,
              count: payoutIds.length,
              state: "broadcasted",
              at: Date.now()
            });
            saveBatchPayDrafts();
            setBatchLog("⏳ [" + idx + "/" + plan.chunks.length + "] 批量发币已广播（" + txHash.slice(0, 12) + "…），正在登记服务端防丢锁并等待链上确认…");
            var nonceMismatchMsg = "";
            return signAdminPayload("mark_payout_broadcast", txHash.slice(0, 12), {
              payoutIds: payoutIds,
              payLockToken: lockTok,
              phase: "broadcasted",
              payTx: txHash
            }).then(postApi).then(function (mb2) {
              if (mb2 && mb2.nonceMismatch && !approvedPayIsV2) {
                st.paused = true;
                nonceMismatchMsg = "🚨 检测到钱包忽略 dApp 指定的 Nonce（预期 #" + mb2.expectedPinnedNonce + "，实际 #" + mb2.verifiedTxNonce + "），已自动暂停后续批次防双付，请先完成本批核销并核查账本！";
              }
              return null;
            }, function () { return null; }).then(function () {
              return A.wallet.waitOn("anubis", txHash);
            }).then(function (rc) {
              var isOk = Boolean(rc && (rc.status === "0x1" || rc.status === 1 || rc.status === true));
              var isExplicitRevert = Boolean(rc && (rc.status === "0x0" || rc.status === 0 || rc.status === false));
              if (isExplicitRevert) {
                // 仅当链上明确返回 status=0x0 回滚，且服务端独立读链确认回滚后才释放锁与草稿
                return signAdminPayload("release_payout_locks", "PREV" + idx, {
                  payoutIds: payoutIds,
                  payLockToken: lockTok
                }).then(postApi).then(function (relRes) {
                  if (relRes && relRes.ok && relRes.released > 0) {
                    batchPayDrafts = batchPayDrafts.filter(function (d) { return low(d.payTx) !== low(txHash) && d.lockToken !== lockTok; });
                    saveBatchPayDrafts();
                  }
                  throw new Error("该批链上交易执行失败（链上已证实回滚，未扣币）");
                });
              }
              if (!isOk) {
                // 回执超时/null 绝不能当作回滚！保持锁与草稿完整，强制防重发！
                throw new Error("⏳ 等待链上回执超时，交易可能仍在打包或已上链！已永久锁死防重发，请点「🔗 一键核销（绝不重发）」核验！");
              }
              // 旧 V1 合约：事后严格 uint256 复核授权额度是否已自动归零（非法返回值绝不误判为 0n，异常或非 0 立即暂停后续批次！）；V2 是长期授权，同一张单链上只能付一次，不看这个
              return (standsAllow(approvedBatchSender, approvedPayIsV2) ? Promise.resolve(0n) : K().read(lockedTokenAddr, SEL.allow + u(cfg.vault) + u(approvedBatchSender)).then(strictUint256).catch(function () { return null; })).then(function (remAllow) {
                var allowWarn = nonceMismatchMsg || (remAllow === 0n
                  ? ""
                  : (remAllow === null
                    ? "⚠️ 链上复核授权归零返回异常（未知状态），已自动暂停后续批次（本批已正常核销）！"
                    : ("⚠️ 检测到批量合约残留授权 " + fmtBig(remAllow, snapTokenDec, 6) + " " + ch.tokenSym + "，已自动暂停后续批次！")));
                var allowNote = standsAllow(approvedBatchSender, approvedPayIsV2) ? "" : (remAllow === 0n ? "（精确授权已核实归零 ✅）" : ("（" + allowWarn + "）"));
                setBatchLog("📝 [" + idx + "/" + plan.chunks.length + "] 链上已确认" + allowNote + "！正在一次性核销 " + payoutIds.length + " 笔并写入逐笔权威账本…");
                return signAdminPayload("batch_mark_paid", txHash.slice(0, 12), {
                  payTx: txHash,
                  payoutIds: payoutIds,
                  payLockToken: lockTok
                }).then(postApi).then(function (sres) {
                  if (!isSettlementFullyConfirmed(sres, payoutIds, txHash)) {
                    throw new Error((sres && sres.error) || "部分订单核销状态未完全确认（或存在份额差额/对账冲突），已保留草稿请核查链上账本！");
                  }
                  var finalWarn = allowWarn;
                  if (sres && sres.nonceMismatch && !approvedPayIsV2 && !finalWarn) {
                    st.paused = true;
                    finalWarn = "🚨 核销检测到钱包忽略指定 Nonce，已自动暂停后续批次防双付，请核查账本！";
                  }
                  return { txHash: txHash, allowNote: allowNote, allowWarn: finalWarn };
                });
              });
            });
          }).then(function (doneInfo) {
            batchPayDrafts = batchPayDrafts.filter(function (d) { return low(d.payTx) !== low(doneInfo.txHash) && d.lockToken !== lockTok; });
            saveBatchPayDrafts();
            ch.items.forEach(function (x) { x.runState = "done"; x.runTx = doneInfo.txHash; x.selected = false; });
            st.doneCount += ch.items.length;
            if (doneInfo.allowWarn) {
              st.paused = true;
              st.allowWarn = doneInfo.allowWarn;
              setBatchLog("⚠️ 第 " + idx + "/" + plan.chunks.length + " 批已核销，但触发授权安全暂停：" + doneInfo.allowWarn);
              say(doneInfo.allowWarn, "bad", doneInfo.txHash);
              return Promise.resolve();
            }
            setBatchLog("✅ 第 " + idx + "/" + plan.chunks.length + " 批完成（" + ch.items.length + " 笔 " + ch.tokenSym + " 已到账核销" + doneInfo.allowNote + "）！");
            return nextPayChunk();
          }).catch(function (err) {
            if (err && err.allSkipped) return nextPayChunk();
            var msg = K().niceError(err);
            ch.items.forEach(function (x) { if (x.runState !== "done") { x.runState = "fail"; x.runErr = msg; } });
            st.failCount += ch.items.length;
            if (lockTok && !broadcasted) {
              if (!broadcastingEntered) {
                signAdminPayload("release_payout_locks", "PREL" + idx, { payoutIds: payoutIds, payLockToken: lockTok }).then(postApi).then(function (rr) {
                  if (rr && rr.ok) { batchPayDrafts = batchPayDrafts.filter(function (d) { return d.lockToken !== lockTok; }); saveBatchPayDrafts(); if (modalState) paintModal(); }
                }).catch(function () {});
              } else if (isWalletUserReject(err)) {
                signAdminPayload("release_payout_locks", "PREJ" + idx, { payoutIds: payoutIds, payLockToken: lockTok, userRejected: true }).then(postApi).then(function (rr) {
                  if (rr && rr.ok && rr.released > 0) {
                    batchPayDrafts = batchPayDrafts.filter(function (d) { return d.lockToken !== lockTok; });
                    saveBatchPayDrafts();
                  }
                }).catch(function () {});
              }
            }
            throw err;
          });
      }

      return allowFirst().then(nextPayChunk);
    }).then(function () {
      busy = false;
      st.running = false;
      if (!st.paused) {
        st.runLog = st.doneCount ? ("🎉 批量发放全部完成！本次安全发放并核销 " + st.doneCount + " 笔" + skipNote(st) + "。") : ("⚠️ 这次一笔都没发出去" + skipNote(st) + "。");
        if (st.doneCount) say("🎉 " + T("批量发放完成：已安全打款并核销") + " " + st.doneCount + " " + T("笔分红/本金！"), "ok");
      }
      return refreshAll().then(function () {
        return loadBatchVaultBalances().then(function (vb) {
          if (modalState && modalState.kind === "admin_batch_pay") {
            modalState.vaultBals = vb;
            paintModal();
          }
        });
      });
    }).catch(function (e) {
      busy = false;
      st.running = false;
      var msg = K().niceError(e);
      st.runLog = "⚠️ 批量发放已中止（已成功 " + st.doneCount + " 笔）：" + msg;
      say(msg, "bad");
      refreshAll().then(function () { if (modalState) paintModal(); });
    });
  }

  function opClaimAllGauges() {
    if (busy) return;
    var cfg = apiData && apiData.cfg, vc = apiData && apiData.chain && apiData.chain.vault;
    if (!cfg || !cfg.vault || !vc) return;
    var pids = [];
    if ((vc.pendGlgns || 0) > 0) pids.push("glgns");
    if ((vc.pendLgns || 0) > 0) pids.push("lgns");
    if (!pids.length) { say(T("当前两池暂无可领排放"), ""); return; }
    busy = true; paintBody();
    try { K().useMarket("ailgns"); } catch (e) {}
    K().ready().then(function () {
      account = low(K().account());
      if (account !== low(cfg.vault)) throw new Error(T("请先切换钱包为专户地址") + "（" + A.short(cfg.vault) + "）");
      var lastTx = "";
      var i = 0;
      function claimNext() {
        if (i >= pids.length) return Promise.resolve(lastTx);
        var p = POOL_MAP[pids[i++]];
        say("🌾 [" + i + "/" + pids.length + "] 正在领取 " + p.name + " 官方排放…", "");
        return K().send(GAUGE_MGR, SEL.claim + u(p.pair), function (m) { say(m, ""); }, T("领取") + " " + p.name + " " + T("排放")).then(function (tx) {
          var th = (tx && (tx.transactionHash || (typeof tx === "string" ? tx : ""))) || "";
          if (th) {
            lastTx = th;
            pushTxCache(CLAIM_TX_CACHE_KEY, th);
            if (adminKeyInput) {
              signAdminPayload("record_gauge_claim", th.slice(0, 12), { claimTx: th }).then(postApi).catch(function () {});
            }
          }
          return claimNext();
        });
      }
      return claimNext();
    }).then(function (txh) {
      busy = false;
      say("✅ 已领完 " + pids.length + " 个池子的排放！现在直接再点一下「第 3 步：一键垫 DAI 激活涡轮」。", "ok", txh);
      return refreshAll();
    }).catch(function (e) {
      busy = false; say(K().niceError(e), "bad"); paintBody();
    });
  }

  function openLaunchSuccessModal(bt, res, addLpTx, stakeTx) {
    var b = (res && res.batch) || bt || {};
    var p = POOL_MAP[b.poolId || (bt && bt.poolId) || ""] || { name: b.poolName || "", tokSym: b.tokBSym || "", tokDp: 2 };
    var launchedAil = Number((res && res.launchedAil) != null ? res.launchedAil : (b.launchedAil || 0));
    var launchedTokB = Number((res && res.launchedTokB) != null ? res.launchedTokB : (b.launchedTokB || 0));
    var activeCount = Number((res && res.activeCount) != null ? res.activeCount : (b.activeCount || 0));
    var rolloverCount = (res && res.rolloverCount != null) ? Number(res.rolloverCount) : null;
    var nextBatchId = (res && res.nextBatch && res.nextBatch.id) || "";
    var initialLp = String((res && res.initialLp) || b.initialLp || "0");
    var addTx = String(addLpTx || (res && res.addLpTx) || b.addLpTx || "").trim();
    var stx = String(stakeTx || (res && res.stakeTx) || b.stakeTx || "").trim();
    modalState = {
      kind: "admin_launch_ok",
      batchId: b.id || (bt && bt.id) || "",
      num: b.num || (bt && bt.num) || 0,
      title: b.title || (bt && bt.title) || p.name || "",
      poolName: p.name || b.poolName || "",
      tokSym: p.tokSym || b.tokBSym || "",
      tokDp: p.tokDp || 2,
      launchedAil: launchedAil,
      launchedTokB: launchedTokB,
      activeCount: activeCount,
      rolloverCount: rolloverCount,
      nextBatchId: nextBatchId,
      initialLp: initialLp,
      addLpTx: addTx,
      stakeTx: stx,
      launchedAt: Number(b.launchedAt || Date.now()),
      resumed: Boolean(res && res.resumed),
      copied: false
    };
    paintModal();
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
        var canForce7702 = Boolean(canQuickBl && st.errCode === "UNKNOWN_EIP7702" && /^0x[0-9a-f]{40}$/i.test(st.errDelegate || ""));
        var custWaiverAud = st.errCustomerWaiver && low(st.errCustomerWaiver.delegate || "") === low(st.errDelegate || "") ? st.errCustomerWaiver : null;
        bodyHtml =
          '<div class="lm-m-note bad">🚫 ' + esc(st.err || T("链上核验未通过，已禁止打款！")) + "</div>" +
          (custWaiverAud
            ? '<div class="lm-bl-safe lm-mt8">✍️ <b>' + T("客户已 0 Gas 签署自担风险确认声明") + "</b>（" + fmtDateTime(custWaiverAud.at) + ' · 确认委托 <code class="mono">' + esc(A.short(custWaiverAud.delegate)) + "</code> 为本人使用，后果自负）<br><small>⚠️ " + T("注意：客户免责签名仅作留痕参考（若私钥泄露黑客也能签名），全局加白前务必先点地址 ↗ 核实合约字节码无后门！") + "</small></div>"
            : "") +
          (canForce7702
            ? '<div class="lm-m-note warn lm-mt8">⚠️ ' + T("如经核实该 EIP-7702 委托为正常钱包合约，可点「信任加白」以后同款钱包永久自动放行；或仅针对本单点「单笔强行放行」：") + ' <a class="mono" href="#/scan/' + esc(st.errDelegate) + '" target="_blank" rel="noopener">' + esc(st.errDelegate) + " ↗</a></div>"
            : "") +
          '<div class="lm-m-acts">' +
            (canForce7702 ? '<button type="button" class="en-un-btn ' + (st.armedTrust7702 === low(st.errDelegate) ? "bad" : "hi") + '" id="lm-m-trust7702"' + (busy ? " disabled" : "") + '>' + (st.armedTrust7702 === low(st.errDelegate) ? ("⚠️ " + T("确认已核验字节码 · 点此全局加白")) : ("✅ " + T("信任此 7702（加白）"))) + "</button>" : "") +
            (canForce7702 ? '<button type="button" class="en-un-btn bad" id="lm-m-bad7702"' + (busy ? " disabled" : "") + '>☠️ ' + T("拉黑扫币合约") + "</button>" : "") +
            (canForce7702 ? '<button type="button" class="en-un-btn" id="lm-m-force7702"' + (busy ? " disabled" : "") + '>⚠️ ' + T("仅单笔强行放行") + "</button>" : "") +
            (canQuickBl ? '<button type="button" class="en-un-btn bad" id="lm-m-blnow"' + (busy ? " disabled" : "") + '>🚫 ' + T("拉黑此钱包") + "</button>" : "") +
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
          ? (e7702.safe7702
              ? '<div class="lm-bl-safe lm-mt8">✅ <b>' + T("已认证安全 EIP-7702 智能钱包：") + '</b><code class="mono">' + esc(e7702.delegate || "") + "</code> · " + esc(e7702.safeLabel || T("安全白名单已自动放行")) + "</div>"
              : '<div class="lm-m-note warn">⚠️ <b>' + T("链上检测到 EIP-7702 智能委托合约：") + '</b><code class="mono">' + esc(e7702.delegate || "") + "</code><br>" + T("请确认该钱包是客户本人正常智能钱包，而非被盗植入的扫币合约！如有任何被盗嫌疑，严禁发币并点下方立即拉黑：") + '<div class="lm-mt8"><button type="button" class="lm-mini-btn bad" id="lm-m-blnow"' + (busy ? " disabled" : "") + '>🚫 ' + T("怀疑被盗 · 立即拉黑禁退") + "</button></div></div>")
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
        var needC4 = Boolean(st.allowUnknown7702Delegate && e7702 && e7702.is7702 && !e7702.malicious);
        var allChecked = Boolean(st.c1 && st.c2 && st.c3 && (!needC4 || st.c4));
        var confirmZone = canSend
          ? '<div class="lm-aud-box">' +
              '<div class="lm-m-note ok">🔒 ' + (needC4 ? T("已锁定 3 分钟防并发/防客户中途撤销 · 请逐项勾选 4 重确认后解锁发币：") : T("已锁定 3 分钟防并发/防客户中途撤销 · 请逐项勾选 3 重确认后解锁发币：")) + "</div>" +
              '<label class="lm-m-chk"><input type="checkbox" id="lm-m-c1"' + (st.c1 ? " checked" : "") + '><span>① ' + T("已核对入场链上实收") + "（" + esc(cap.onChainDepositAmt) + " " + esc(ae.tokenSym) + "），" + T("本次应退") + " " + esc(ae.amtNum) + " ≤ " + T("可退上限") + " " + esc(cap.maxRefundableAmt) + "</span></label>" +
              '<label class="lm-m-chk"><input type="checkbox" id="lm-m-c2"' + (st.c2 ? " checked" : "") + '><span>② ' + T("已核对下方用户链上历史转出流水，确认无重复/离线已退记录") + "</span></label>" +
              '<label class="lm-m-chk"><input type="checkbox" id="lm-m-c3"' + (st.c3 ? " checked" : "") + '><span>③ ' + (isRedirA ? T("已核对改派安全新钱包尾号") : T("已核对收款钱包尾号")) + ' <b class="lm-tail">' + esc(tail4) + "</b> " + T("与币种") + " <b>" + esc(ae.amtNum) + " " + esc(ae.tokenSym) + "</b> " + T("完全一致") + (isRedirA ? ("（" + T("绝非原被盗地址") + "）") : "") + "</span></label>" +
              (needC4 ? ('<label class="lm-m-chk"><input type="checkbox" id="lm-m-c4"' + (st.c4 ? " checked" : "") + '><span>④ ' + T("已确认客户本人坚持原路退回至含未知 EIP-7702 委托地址，且已告知风险") + "</span></label>") : "") +
              '<div class="lm-m-acts">' +
                '<button type="button" class="en-un-btn ghost" id="lm-m-cancel"' + (busy ? " disabled" : "") + ">" + T("取消并解锁") + "</button>" +
                '<button type="button" class="en-go" id="lm-m-send"' + (busy || !allChecked ? " disabled" : "") + ">" + (busy ? T("发币与核销中…") : ("💸 " + (isRedirA ? T("三重确认无误 · 退至核实新地址") : (needC4 ? T("四重确认无误 · 原路转出") : T("三重确认无误 · 原路转出"))) + " " + esc(ae.amtNum) + " " + esc(ae.tokenSym))) + "</button>" +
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
          '<div class="lm-m-note ok">🛡️ ' + T("原被盗地址仍保持永久防盗冻结（绝不退回原地址）。登记安全新地址后，后端会实时核验新地址不在黑名单中，仅允许专户改派退币至此新地址。") + "</div>" +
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
      var senderB = activeSenderOf(cfgB);
      var hasContract = Boolean(senderB.addr);
      var isV2B = senderB.isV2;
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

      var activeRfDraftsM = allActiveRfDrafts();
      var draftBannerHtml = renderRfDraftBoxHtml(activeRfDraftsM);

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
        ? '<div class="lm-bl-safe lm-mt8">🟢 <b>' + T("已自动放行") + " " + e7702Items.length + " " + T("笔已认证安全 EIP-7702 智能钱包（无需人工逐笔核验）：") + "</b>" +
            e7702Items.slice(0, 6).map(function (x) {
              return '<div class="lm-br-alert-row"><span>' + esc(x.amtNum) + " " + esc(x.tokenSym) + ' · <a class="mono" href="#/scan/' + esc(x.dest) + '" target="_blank" rel="noopener">' + esc(A.short(x.dest)) + " ↗</a> · 委托 " + esc(A.short(x.delegate7702)) + "</span></div>";
            }).join("") +
          "</div>"
        : "";

      var unk7702MapRf = {};
      blkItems.forEach(function (x) {
        if (x.errCode === "UNKNOWN_EIP7702" && /^0x[0-9a-f]{40}$/i.test(x.errDelegate || "")) {
          var dk = low(x.errDelegate);
          if (!unk7702MapRf[dk]) unk7702MapRf[dk] = { delegate: dk, count: 0, waivedCount: 0 };
          unk7702MapRf[dk].count++;
          if (x.customerWaiver) unk7702MapRf[dk].waivedCount++;
        }
      });
      var unk7702GroupsRf = Object.keys(unk7702MapRf).map(function (k) { return unk7702MapRf[k]; });
      var unk7702BoxRf = unk7702GroupsRf.length
        ? '<div class="lm-m-note warn lm-mt8">🧩 <b>' + T("自动隔离了") + " " + unk7702GroupsRf.reduce(function (s, g) { return s + g.count; }, 0) + " " + T("笔未知 EIP-7702 委托订单（不影响其余正常订单一键批量退款）：") + "</b>" +
            '<div class="lm-br-alert-row"><small>⚠️ ' + T("注意：客户免责签名仅作留痕参考（若私钥泄露黑客也能签名），全局加白前务必先点地址 ↗ 核实合约字节码无后门！") + "</small></div>" +
            unk7702GroupsRf.map(function (g) {
              var isArmedRf = st.armedTrust7702 === g.delegate;
              return '<div class="lm-7702-triage">' +
                '<span><a class="mono" href="#/scan/' + esc(g.delegate) + '" target="_blank" rel="noopener">' + esc(A.short(g.delegate)) + " ↗</a> · <b>" + g.count + " 笔</b>" + (g.waivedCount > 0 ? (' · <em class="ok">✍️ ' + g.waivedCount + " 笔客户已签免责自担</em>") : "") + "</span>" +
                '<span class="lm-rf-btns">' +
                  '<button type="button" class="lm-mini-btn ' + (isArmedRf ? "bad" : "hi") + '" data-brtrust7702="' + esc(g.delegate) + '"' + (busy || st.running ? " disabled" : "") + ">" + (isArmedRf ? ("⚠️ " + T("确认已核验字节码 · 点此全局加白")) : ("✅ " + T("信任加白并重扫"))) + "</button>" +
                  '<button type="button" class="lm-mini-btn bad" data-brbad7702="' + esc(g.delegate) + '"' + (busy || st.running ? " disabled" : "") + ">☠️ " + T("拉黑扫币") + "</button>" +
                "</span>" +
              "</div>";
            }).join("") +
          "</div>"
        : "";

      var blkHtml = blkItems.length
        ? unk7702BoxRf + '<div class="lm-m-note bad lm-mt8">🚫 <b>' + T("已自动拦截或瞬时超时") + " " + blkItems.length + " " + T("笔份额（禁止勾选发出）：") + '</b> <button type="button" class="lm-mini-btn" id="lm-br-rescan"' + (st.running ? " disabled" : "") + ">🔄 重试这 " + blkItems.length + " 笔</button>" +
            blkItems.slice(0, 6).map(function (x) {
              return '<div class="lm-br-alert-row"><span>' + esc(x.id) + " · " + esc(x.amtNum) + " " + esc(x.tokenSym) + (x.customerWaiver ? " · ✍️客户已签免责" : "") + " · " + esc(x.err) + "</span></div>";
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
            ? (isV2B
                ? '<div class="lm-br-cinfo ok">🛡️ <b>V2 链上订单级防重合约已就绪：</b><a class="mono" href="#/scan/' + esc(senderB.addr) + '" target="_blank" rel="noopener">' + esc(senderB.addr) + " ↗</a>（零托管、无管理员，同一订单链上永久只付 1 次）。" + (standsAllow(senderB.addr, senderB.isV2) ? "每个币第一次要多点一次「授权」，以后都不用。" : "每批点 2 次：先正好授权，再发币。") + "</div>"
                : hasContract
                  ? '<div class="lm-br-cinfo warn"><span>⚡ 当前使用 V1 批量合约：<a class="mono" href="#/scan/' + esc(senderB.addr) + '" target="_blank" rel="noopener">' + esc(senderB.addr) + ' ↗</a>。建议点右侧升级 V2 链上订单级永久防重合约（仅需 ~0.005 DAI Gas，一次部署永久防双付）：</span><button type="button" class="lm-mini-btn hi lm-mt8" id="lm-br-deploy"' + (busy || st.deploying || st.running ? " disabled" : "") + ">" + (st.deploying ? "正在部署 V2 合约…" : "🚀 一键升级 V2 防重合约") + "</button></div>"
                  : '<div class="lm-br-cinfo warn"><span>🚀 <b>首次使用打包模式：</b>需先 1 键部署零托管 <code>AilgnsBatchTransferV2</code> 防重合约（仅约 0.005 DAI Gas，无管理员不存币，部署一次永久复用；后端逐字节核验源码后自动绑定）。</span><button type="button" class="en-go sub lm-mt8" id="lm-br-deploy"' + (busy || st.deploying || st.running ? " disabled" : "") + ">" + (st.deploying ? "正在部署并核验字节码…" : "🚀 一键部署 V2 防重批量合约") + "</button></div>")
            : '<div class="lm-br-cinfo">🔁 直连逐笔模式：按队列逐笔核验并退回' + (isV2B ? "（已自动接入 V2 订单级防重）" : "") + "。</div>") +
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
                          ? ('<span class="lm-st ok">🟢 已认证7702</span>')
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
        activeRfDraftsM.length === 0 &&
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
                (activeRfDraftsM.length > 0
                  ? ("🚨 请先核销上方 " + activeRfDraftsM.length + " 笔已广播退币交易（防重复退币已锁死）")
                  : (planB.wantPack && !planB.hasContract
                    ? ("🚀 请先点上方部署 V2 防重合约（部署后仅 " + planB.chunks.length + " 批打包交易）")
                    : ("💸 一键批量退回（已选 " + planB.sel.length + " 笔 · 共 " + planB.chunks.length + (planB.usePack ? (planB.useV2 ? " 批 V2 防重打包" : " 批打包交易") : " 笔直连交易") + "）"))) +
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
    } else if (st.kind === "admin_batch_pay") {
      var cfgP = (apiData && apiData.cfg) || {};
      var senderP = activeSenderOf(cfgP);
      var hasCtrP = Boolean(senderP.addr);
      var isV2P = senderP.isV2;
      var planP = batchPayPlanOf(st);
      var normP = st.items.filter(function (x) { return !x.blocked && !x.isSelfVault; });
      var blkP = st.items.filter(function (x) { return x.blocked; });
      var selfP = st.items.filter(function (x) { return x.isSelfVault; });
      var activePayDrafts = allActivePayDrafts();
      var payDraftBox = renderPayDraftBoxHtml(activePayDrafts);
      var ctrBoxP = isV2P
        ? '<div class="lm-bp-v2bar">🛡️ <b>V2 链上订单级防重合约已就绪</b>（<code class="mono">' + esc(A.short(senderP.addr)) + "</code>）· 同一订单链上永久只能付 1 次，最多 " + maxPayN() + " 笔一起发。" + (standsAllow(senderP.addr, senderP.isV2) ? "一批只点 1 次；每个币第一次要多点一次「授权」，以后都不用。" : "每批点 2 次：先正好授权，再发币。") + "</div>"
        : hasCtrP
          ? '<div class="lm-m-note warn">⚡ 当前使用 V1 批量合约（<code class="mono">' + esc(A.short(senderP.addr)) + '</code>）· 强烈建议 1 键升级 V2 链上订单防重合约（永不锁死、永不双付）：<div class="lm-mt8"><button type="button" class="lm-mini-btn hi" id="lm-bp-deploy"' + (busy ? " disabled" : "") + ">🚀 1 键升级 V2 防重合约</button></div></div>"
          : '<div class="lm-m-note warn">⚙️ 尚未部署零托管 V2 防重批量发送合约，请先点下方 1 键部署：<div class="lm-mt8"><button type="button" class="en-go sub" id="lm-bp-deploy"' + (busy ? " disabled" : "") + ">🚀 1 键部署 V2 防重批量合约</button></div></div>";
      var sumBoxP = planP.summaries.length
        ? '<div class="lm-br-sums lm-bp-sums">' + planP.summaries.map(function (s) {
            var balTxt = s.balState === "loading" ? " ⏳ 读取中…" : (s.balState === "ok" ? " ✅" : " 🚨 不足");
            var clsB = s.balState === "low" ? " bad" : "";
            return '<div class="lm-bp-sum' + clsB + '">' +
              '<div class="lm-bp-sum-top">' +
                '<span class="lm-bp-sum-meta"><b>' + esc(s.tokenSym) + "</b> · " + s.count + " 笔（分 " + s.nChunks + " 批）</span>" +
                '<span class="lm-bp-sum-val"><strong>' + esc(s.totalStr) + "</strong><em>" + esc(s.tokenSym) + "</em></span>" +
              "</div>" +
              '<div class="lm-bp-sum-bal"><span>专户可用余额</span><b>' + esc(s.vaultStr) + " " + esc(s.tokenSym) + balTxt + "</b></div>" +
            "</div>";
          }).join("") + "</div>"
        : '<div class="lm-m-note warn">暂无勾选的客户待打款单。</div>';
      var selfBoxP = selfP.length
        ? '<div class="lm-m-note ok">🏦 有 ' + selfP.length + " 笔收款地址就是专户本人（无需链上转账，请返回列表点「已在专户直接核销」）。</div>"
        : "";
      var safe7702P = normP.filter(function (x) { return x.e7702State === "safe"; });
      var unk7702P = blkP.filter(function (x) { return x.e7702State === "unknown" && /^0x[0-9a-f]{40}$/i.test(x.e7702Delegate || ""); });
      var hardBlkP = blkP.filter(function (x) { return x.e7702State !== "unknown"; });
      var unk7702MapP = {};
      unk7702P.forEach(function (x) {
        var dk = low(x.e7702Delegate);
        if (!unk7702MapP[dk]) unk7702MapP[dk] = { delegate: dk, count: 0, waivedCount: 0 };
        unk7702MapP[dk].count++;
        if (x.customerWaiver) unk7702MapP[dk].waivedCount++;
      });
      var unk7702GroupsP = Object.keys(unk7702MapP).map(function (k) { return unk7702MapP[k]; });
      var scanStatusBoxP = st.e7702Scanning
        ? '<div class="lm-m-note warn">🔍 正在链上实时检测全部收款地址的 EIP-7702 委托状态（约 1 秒）…</div>'
        : (st.e7702ScanErr
            ? '<div class="lm-m-note bad">⚠️ 链上 7702 预检暂时超时（' + esc(st.e7702ScanErr) + '）<div class="lm-mt8"><button type="button" class="lm-mini-btn hi" id="lm-bp-rescan">🔄 重试链上预检</button></div></div>'
            : (safe7702P.length
                ? '<div class="lm-bl-safe">🟢 已自动放行 <b>' + safe7702P.length + " 笔</b> 已代码审计的安全 EIP-7702 智能钱包（无需人工核验）。</div>"
                : ""));
      var unkBoxP = unk7702GroupsP.length
        ? '<div class="lm-m-note warn">🧩 <b>已自动跳过 ' + unk7702P.length + " 笔未知 EIP-7702 委托订单（不影响其余 " + normP.length + " 笔正常订单一键批量发放）：</b>" +
            '<div class="lm-br-alert-row"><small>⚠️ ' + T("注意：客户免责签名仅作留痕参考（若私钥泄露黑客也能签名），全局加白前务必先点地址 ↗ 核实合约字节码无后门！") + "</small></div>" +
            unk7702GroupsP.map(function (g) {
              var isArmedP = st.armedTrust7702 === g.delegate;
              return '<div class="lm-7702-triage">' +
                '<span><a class="mono" href="#/scan/' + esc(g.delegate) + '" target="_blank" rel="noopener">' + esc(A.short(g.delegate)) + " ↗</a> · <b>" + g.count + " 笔</b>" + (g.waivedCount > 0 ? (' · <em class="ok">✍️ ' + g.waivedCount + " 笔客户已签免责自担</em>") : "") + "</span>" +
                '<span class="lm-rf-btns">' +
                  '<button type="button" class="lm-mini-btn ' + (isArmedP ? "bad" : "hi") + '" data-bptrust7702="' + esc(g.delegate) + '"' + (busy || st.running ? " disabled" : "") + ">" + (isArmedP ? ("⚠️ " + T("确认已核验字节码 · 点此全局加白")) : ("✅ " + T("信任加白并重扫"))) + "</button>" +
                  '<button type="button" class="lm-mini-btn bad" data-bpbad7702="' + esc(g.delegate) + '"' + (busy || st.running ? " disabled" : "") + ">☠️ " + T("拉黑扫币") + "</button>" +
                "</span>" +
              "</div>";
            }).join("") +
          "</div>"
        : "";
      var blkBoxP = hardBlkP.length
        ? '<div class="lm-m-note bad">🛡️ 已自动隔离拦截 ' + hardBlkP.length + " 笔防盗黑名单 / 恶意 7702 收款单，绝不混入本次发币！</div>"
        : "";
      var doneCntP = normP.filter(function (x) { return x.runState === "done"; }).length;
      var failCntP = normP.filter(function (x) { return x.runState === "fail"; }).length;
      var selAddrSetP = {};
      planP.sel.forEach(function (x) { if (x && x.to) selAddrSetP[x.to] = 1; });
      var selAddrCntP = Object.keys(selAddrSetP).length;
      var foldStatTail = (doneCntP > 0 ? (" · 已发 " + doneCntP) : "") + (failCntP > 0 ? (" · 失败 " + failCntP) : "");
      var listBoxP = normP.length
        ? '<details class="lm-adm-fold lm-bp-fold" id="lm-bp-fold"' + (st.detailsOpen ? " open" : "") + ">" +
            '<summary><span>📋 <b>发放明细</b>（已选 ' + planP.sel.length + " / " + normP.length + " 笔 · " + selAddrCntP + " 地址" + foldStatTail + '）</span><em><i class="lm-bp-open-t">展开查看 ▾</i><i class="lm-bp-close-t">收起明细 ▴</i></em></summary>' +
            '<div class="lm-bp-fold-body">' +
              '<div class="lm-bp-tools">' +
                '<button type="button" class="lm-mini-btn" id="lm-bp-all"' + (st.running ? " disabled" : "") + ">全选可发</button>" +
                '<button type="button" class="lm-mini-btn" id="lm-bp-none"' + (st.running ? " disabled" : "") + ">清空勾选</button>" +
              "</div>" +
              '<div class="lm-bp-list lm-br-scroll">' + normP.map(function (it) {
                var tag = it.runState === "done"
                  ? ('<span class="lm-st ok">✅ 已发 <a href="#/scan/' + esc(it.runTx) + '" target="_blank" rel="noopener">链上 ↗</a></span>')
                  : it.runState === "sending"
                    ? '<span class="lm-st warn">⏳ 发送中…</span>'
                    : it.runState === "fail"
                      ? ('<span class="lm-st bad">❌ ' + esc(it.runErr || "失败") + "</span>")
                      : (it.e7702State === "safe" ? '<span class="lm-st ok">🟢 已认证7702</span>' : '<span class="lm-st ok">✅ 可发</span>');
                var rowCls = it.runState === "done" ? " done" : (it.runState === "fail" ? " bad" : "");
                var kindLbl = it.kind === "reward" ? "分红" : "本金";
                return '<label class="lm-bp-row' + rowCls + '">' +
                  '<input type="checkbox" data-bpchk="' + esc(it.id) + '"' + (it.selected ? " checked" : "") + (st.running || it.runState === "done" ? " disabled" : "") + ">" +
                  '<span class="lm-bp-main">' +
                    '<span class="lm-bp-top">' +
                      '<span class="lm-bp-amt"><b>' + esc(it.amt) + "</b> <em>" + esc(it.tokenSym) + '</em><i class="lm-bp-kind">' + kindLbl + "</i></span>" +
                      '<span class="lm-bp-st">' + tag + "</span>" +
                    "</span>" +
                    '<span class="lm-bp-addr"><code class="mono">→ ' + esc(A.short(it.to)) + '</code><span class="lm-bp-tail">尾号 ' + esc(it.to.slice(-4)) + "</span></span>" +
                  "</span>" +
                "</label>";
              }).join("") + "</div>" +
            "</div>" +
          "</details>"
        : "";
      var logBoxP = (st.allowWarn ? ('<div class="lm-m-note bad">' + esc(st.allowWarn) + "</div>") : "") + (st.runLog ? ('<div class="lm-m-note ok" id="lm-br-log">' + esc(st.runLog) + "</div>") : "");
      var canGoP = Boolean(!st.running && !st.e7702Scanning && !st.e7702ScanErr && !busy && activePayDrafts.length === 0 && planP.sel.length > 0 && planP.balsReady && planP.allEnough && hasCtrP && st.confirm1 && st.confirm2);
      var actBoxP =
        '<div class="lm-aud-box lm-bp-actbox">' +
          '<label class="lm-m-chk"><input type="checkbox" id="lm-bp-c1"' + (st.confirm1 ? " checked" : "") + (st.running || st.e7702Scanning ? " disabled" : "") + '><span>① 已核对上方 ' + planP.sel.length + ' 笔发放总额与专户余额</span></label>' +
          '<label class="lm-m-chk"><input type="checkbox" id="lm-bp-c2"' + (st.confirm2 ? " checked" : "") + (st.running || st.e7702Scanning ? " disabled" : "") + '><span>② 确认启动链上三重安全熔断并分 ' + planP.chunks.length + ' 批发放</span></label>' +
          '<div class="lm-m-acts lm-bp-acts">' +
            (st.running
              ? '<button type="button" class="en-un-btn ghost lm-bp-cancel" id="lm-bp-pause">⏸ 完成本批后暂停</button>'
              : '<button type="button" class="en-un-btn ghost lm-bp-cancel" id="lm-m-cancel">关闭</button>') +
            '<button type="button" class="en-go lm-bp-go" id="lm-bp-go"' + (canGoP ? "" : " disabled") + ">" + (st.running ? ("⏳ 执行第 " + st.curBatchIdx + "/" + st.totalBatches + " 批…") : (st.e7702Scanning ? "⏳ 正在预检 7702 状态…" : ("💸 确认一键批量发放（" + planP.sel.length + " 笔）"))) + "</button>" +
          "</div>" +
        "</div>";
      var hdSubP = "每批最多 " + maxPayN() + " 笔，一批在钱包点 " + (standsAllow(planP.senderAddr, planP.useV2) ? 1 : 2) + " 次" + (planP.chunks.length ? (" · 这次共 " + planP.chunks.length + " 批") : "");
      html =
        '<div class="modal-box lm-m-box wide lm-bp-modal">' +
          '<div class="lm-m-hd lm-bp-hd"><div class="lm-bp-htxt"><b>💸 第 4 步 · 批量发放分红与到期本金</b><span>' + hdSubP + '</span></div><button type="button" class="lm-m-x" id="lm-m-close"' + (st.running ? " disabled" : "") + ' aria-label="关闭">✕</button></div>' +
          payDraftBox + (isV2P ? "" : ctrBoxP) + sumBoxP + scanStatusBoxP + unkBoxP + selfBoxP + blkBoxP + logBoxP + actBoxP + listBoxP + (isV2P ? ctrBoxP : "") +
        "</div>";
    } else if (st.kind === "user_7702_waiver") {
      html =
        '<div class="modal-box lm-m-box">' +
          '<div class="lm-m-hd"><b>✍️ ' + T("EIP-7702 委托合约 · 本人自担风险确认") + '</b><button type="button" class="lm-m-x" id="lm-m-close" aria-label="' + T("关闭") + '">✕</button></div>' +
          '<div class="lm-m-note warn">⚠️ ' + T("检测到你的钱包当前绑定了未知 EIP-7702 委托合约：") + '<br><a class="mono" href="#/scan/' + esc(st.delegate) + '" target="_blank" rel="noopener">' + esc(st.delegate) + " ↗</a></div>" +
          '<p class="muted en-sm lm-mt8">' + T("如果您不认识该合约或怀疑助记词/私钥已泄露，切勿签署！请立即点下方去「反馈工单」申请冻结并换安全新地址，或咨询平台「资产代抢」服务。") + "</p>" +
          '<label class="lm-m-chk lm-mt8"><input type="checkbox" id="lm-w7-chk"' + (st.checked ? " checked" : "") + '><span>' + T("我确认上述 EIP-7702 委托合约为本人知情授权使用（非黑客扫币合约），自愿向本钱包收款并自行承担由此产生的一切链上风险。") + "</span></label>" +
          '<div class="lm-m-acts lm-mt8">' +
            '<a class="en-un-btn ghost" href="#/feedback">🛡️ ' + T("怀疑被盗 · 去提交工单") + "</a>" +
            '<button type="button" class="en-go" id="lm-w7-go"' + (busy || !st.checked ? " disabled" : "") + ">" + (busy ? T("签名提交中…") : ("✍️ " + T("0 Gas 签名确认"))) + "</button>" +
          "</div>" +
        "</div>";
    } else if (st.kind === "admin_launch_ok") {
      var lpStrL = "0";
      try { lpStrL = fmtBig(BigInt(st.initialLp || "0"), 18, 6); } catch (e) {}
      var addLinkL = /^0x[0-9a-fA-F]{64}$/.test(st.addLpTx || "")
        ? '<a class="mono" href="#/scan/' + esc(st.addLpTx) + '" target="_blank" rel="noopener">' + esc(st.addLpTx.slice(0, 12) + "…" + st.addLpTx.slice(-6)) + " ↗</a>"
        : '<span class="muted">—</span>';
      var stxLinkL = /^0x[0-9a-fA-F]{64}$/.test(st.stakeTx || "")
        ? '<a class="mono" href="#/scan/' + esc(st.stakeTx) + '" target="_blank" rel="noopener">' + esc(st.stakeTx.slice(0, 12) + "…" + st.stakeTx.slice(-6)) + " ↗</a>"
        : '<span class="muted">—</span>';
      var rollRowL = st.rolloverCount !== null
        ? ('<div><span>未配满顺延</span><span>' + (st.rolloverCount > 0
            ? (esc(st.rolloverCount) + " 笔已自动顺延至" + (st.nextBatchId ? (" " + esc(st.nextBatchId)) : "下期") + "队首（0 损耗）")
            : "全部配满上池，0 笔顺延") + "</span></div>")
        : "";
      html =
        '<div class="modal-box lm-m-box">' +
          '<div class="lm-m-hd"><b>🎉 拼车发车并质押 LP 成功！</b><button type="button" class="lm-m-x" id="lm-m-close" aria-label="关闭">✕</button></div>' +
          '<div class="lm-m-note ok">✅ <b>链上合成 LP 与官方 Gauge 质押均已确认成功，现已正式起息产收益！</b>' + (st.resumed ? "（幂等续跑已完成封口）" : "") + "</div>" +
          '<div class="lm-m-kv">' +
            '<div><span>发车期次</span><b>' + (st.num ? ("#" + esc(st.num) + " · ") : "") + esc(st.title || st.poolName || st.batchId) + ' <code class="mono">' + esc(st.batchId) + "</code></b></div>" +
            '<div><span>起息时间</span><b>' + esc(fmtDateTime(st.launchedAt)) + "</b></div>" +
            '<div><span>实发配平额度</span><b class="hi">' + esc(fmtNum(st.launchedAil, 4)) + " AiLGNS + " + esc(fmtNum(st.launchedTokB, st.tokDp)) + " " + esc(st.tokSym) + "</b></div>" +
            '<div><span>质押 LP / 上池笔数</span><b class="ok">' + esc(lpStrL) + " LP" + (st.activeCount > 0 ? (" · " + esc(st.activeCount) + " 笔起息") : "") + "</b></div>" +
            rollRowL +
            '<div><span>合成 LP 交易</span>' + addLinkL + "</div>" +
            '<div><span>官方 Gauge 质押</span>' + stxLinkL + "</div>" +
          "</div>" +
          '<div class="lm-m-acts lm-mt8">' +
            '<button type="button" class="en-un-btn ghost" id="lm-lok-copy">' + (st.copied ? "✅ 已复制发车回执" : "📋 复制发车回执") + "</button>" +
            '<button type="button" class="en-go sub" id="lm-m-cancel">✅ 我知道了</button>' +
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
    // 资金退款/批量打款/争议锁单弹窗严禁点背景遮罩误触闪退，只允许点右上角 ✕ 或「关闭」按钮退出
    var allowBackdropClose = (st.kind !== "admin_batch_refund" && st.kind !== "admin_batch_pay" && st.kind !== "admin_audit" && st.kind !== "admin_hold");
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
        var need4 = Boolean(st.allowUnknown7702Delegate && st.res && st.res.audit && st.res.audit.eip7702 && st.res.audit.eip7702.is7702 && !st.res.audit.eip7702.malicious);
        if (bSend) bSend.disabled = busy || !(st.c1 && st.c2 && st.c3 && (!need4 || st.c4));
      };
      var k1 = document.getElementById("lm-m-c1"); if (k1) k1.onchange = function () { st.c1 = !!k1.checked; syncChecks(); };
      var k2 = document.getElementById("lm-m-c2"); if (k2) k2.onchange = function () { st.c2 = !!k2.checked; syncChecks(); };
      var k3 = document.getElementById("lm-m-c3"); if (k3) k3.onchange = function () { st.c3 = !!k3.checked; syncChecks(); };
      var k4 = document.getElementById("lm-m-c4"); if (k4) k4.onchange = function () { st.c4 = !!k4.checked; syncChecks(); };
      var bs = document.getElementById("lm-m-send");
      if (bs && st.res && st.res.audit) bs.onclick = function () {
        var need4 = Boolean(st.allowUnknown7702Delegate && st.res && st.res.audit && st.res.audit.eip7702 && st.res.audit.eip7702.is7702 && !st.res.audit.eip7702.malicious);
        if (st.c1 && st.c2 && st.c3 && (!need4 || st.c4)) doAdminSendRefund(st.res.audit, st.lockToken, st.orderId, st.channel, st.contractAddr, st.allowUnknown7702Delegate);
      };
      var bd = document.getElementById("lm-m-bind-draft");
      if (bd) bd.onclick = function () {
        var dr = refundDraft[st.entry.id];
        if (dr && dr.tx) doAdminBindRefundTx(st.entry, dr.tx, st.lockToken, st.allowUnknown7702Delegate);
      };
      Array.prototype.forEach.call(host.querySelectorAll("[data-bindtx]"), function (b) {
        b.onclick = function () { doAdminBindRefundTx(st.entry, b.getAttribute("data-bindtx"), st.lockToken, st.allowUnknown7702Delegate); };
      });
      var mtx = document.getElementById("lm-m-mtx");
      if (mtx) mtx.oninput = function () { st.manualTx = mtx.value; };
      var mgo = document.getElementById("lm-m-mgo");
      if (mgo) mgo.onclick = function () { doAdminBindRefundTx(st.entry, (mtx ? mtx.value : st.manualTx), st.lockToken, st.allowUnknown7702Delegate); };
      var bnow = document.getElementById("lm-m-blnow");
      if (bnow && st.entry) bnow.onclick = function () {
        var enB = st.entry;
        closeModal(true);
        openAdminBlacklistModal(enB.user, T("核验发现风险/疑似被盗，防盗冻结禁止原路退款"), "", "stolen");
      };
      var bf7 = document.getElementById("lm-m-force7702");
      if (bf7 && st.entry && st.errDelegate) bf7.onclick = function () {
        openAdminRefundAudit(st.entry, { allowUnknown7702: true, allowDelegate: st.errDelegate });
      };
      var bt7 = document.getElementById("lm-m-trust7702");
      if (bt7 && st.entry && st.errDelegate) bt7.onclick = function () {
        var enT = st.entry, delT = low(st.errDelegate);
        if (st.armedTrust7702 !== delT) {
          st.armedTrust7702 = delT;
          say("⚠️ " + T("请确认已点开地址核实该 7702 委托合约字节码无后门，再次点击按钮正式加白！"), "warn");
          paintModal();
          return;
        }
        st.armedTrust7702 = "";
        doSet7702Policy(delT, "safe", "站长核验安全 7702 智能钱包委托", function () { openAdminRefundAudit(enT); });
      };
      var bb7 = document.getElementById("lm-m-bad7702");
      if (bb7 && st.errDelegate) bb7.onclick = function () {
        doSet7702Policy(st.errDelegate, "bad", "站长标记恶意 EIP-7702 自动扫币合约", function () { closeModal(false); });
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
          allActiveRfDrafts().length === 0 &&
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
      Array.prototype.forEach.call(host.querySelectorAll("[data-brtrust7702]"), function (b) {
        b.onclick = function () {
          var d = low(b.getAttribute("data-brtrust7702") || "");
          if (st.armedTrust7702 !== d) {
            st.armedTrust7702 = d;
            say("⚠️ " + T("请确认已点开地址核实该 7702 委托合约字节码无后门，再次点击按钮正式加白！"), "warn");
            paintModal();
            return;
          }
          st.armedTrust7702 = "";
          doSet7702Policy(d, "safe", "站长核验安全 7702 智能钱包委托", function () { if (st.rescanFailed) st.rescanFailed(); });
        };
      });
      Array.prototype.forEach.call(host.querySelectorAll("[data-brbad7702]"), function (b) {
        b.onclick = function () {
          var d = b.getAttribute("data-brbad7702") || "";
          doSet7702Policy(d, "bad", "站长标记恶意 EIP-7702 自动扫币合约", function () { if (st.rescanFailed) st.rescanFailed(); });
        };
      });
      var bPause = document.getElementById("lm-br-pause");
      if (bPause) bPause.onclick = function () { st.paused = true; paintModal(); };
      Array.prototype.forEach.call(host.querySelectorAll("[data-settlebdr]"), function (b) {
        b.onclick = function () {
          var di = Number(b.getAttribute("data-settlebdr"));
          var txIn = host.querySelector('[data-bdrtxin="' + di + '"]');
          doSettleBatchDraft(di, txIn ? txIn.value : "");
        };
      });
      Array.prototype.forEach.call(host.querySelectorAll("[data-unlockbdr]"), function (b) {
        b.onclick = function () {
          doAuditUnlockRfDraft(Number(b.getAttribute("data-unlockbdr")));
        };
      });
    } else if (st.kind === "admin_hold") {
      var hdGo = document.getElementById("lm-m-hd-go");
      if (hdGo) hdGo.onclick = function () {
        var cEl = document.getElementById("lm-m-hd-cat");
        var tEl = document.getElementById("lm-m-hd-tk");
        var wEl = document.getElementById("lm-m-hd-why");
        doSetRefundHold(st.entry.id, true, cEl ? cEl.value : "other_hold", wEl ? wEl.value : "", tEl ? tEl.value : "");
      };
    } else if (st.kind === "admin_batch_pay") {
      var bpDep = document.getElementById("lm-bp-deploy");
      if (bpDep) bpDep.onclick = doDeployBatchSender;
      var bpRescan = document.getElementById("lm-bp-rescan");
      if (bpRescan && st.rescan7702) bpRescan.onclick = st.rescan7702;
      Array.prototype.forEach.call(host.querySelectorAll("[data-bptrust7702]"), function (b) {
        b.onclick = function () {
          var d = low(b.getAttribute("data-bptrust7702") || "");
          if (st.armedTrust7702 !== d) {
            st.armedTrust7702 = d;
            say("⚠️ " + T("请确认已点开地址核实该 7702 委托合约字节码无后门，再次点击按钮正式加白！"), "warn");
            paintModal();
            return;
          }
          st.armedTrust7702 = "";
          doSet7702Policy(d, "safe", "站长核验安全 7702 智能钱包委托", function () { if (st.rescan7702) st.rescan7702(); });
        };
      });
      Array.prototype.forEach.call(host.querySelectorAll("[data-bpbad7702]"), function (b) {
        b.onclick = function () {
          var d = b.getAttribute("data-bpbad7702") || "";
          doSet7702Policy(d, "bad", "站长标记恶意 EIP-7702 自动扫币合约", function () { if (st.rescan7702) st.rescan7702(); });
        };
      });
      var bpFold = document.getElementById("lm-bp-fold");
      if (bpFold) bpFold.ontoggle = function () { st.detailsOpen = !!bpFold.open; };
      var bpEligible = function (x) {
        if (!x || x.blocked || x.isSelfVault || x.runState === "done") return false;
        try { return BigInt(x.amtWei || "0") > 0n; } catch (e) { return false; }
      };
      var bpAll = document.getElementById("lm-bp-all");
      if (bpAll) bpAll.onclick = function () {
        if (st.running) return;
        st.items.forEach(function (x) { if (bpEligible(x)) { x.selected = true; x.userUnchecked = false; } });
        st.confirm1 = false; st.confirm2 = false;
        paintModal();
      };
      var bpNone = document.getElementById("lm-bp-none");
      if (bpNone) bpNone.onclick = function () {
        if (st.running) return;
        st.items.forEach(function (x) { if (bpEligible(x)) { x.selected = false; x.userUnchecked = true; } });
        st.confirm1 = false; st.confirm2 = false;
        paintModal();
      };
      Array.prototype.forEach.call(host.querySelectorAll("[data-bpchk]"), function (cb) {
        cb.onchange = function () {
          var id = cb.getAttribute("data-bpchk");
          var it = st.items.find(function (x) { return x.id === id; });
          if (it && bpEligible(it)) { it.selected = !!cb.checked; it.userUnchecked = !cb.checked; st.confirm1 = false; st.confirm2 = false; paintModal(); }
        };
      });
      var syncPayGo = function () {
        var btn = document.getElementById("lm-bp-go");
        if (!btn) return;
        var pNow = batchPayPlanOf(st);
        btn.disabled = !Boolean(!st.running && !st.e7702Scanning && !st.e7702ScanErr && !busy && allActivePayDrafts().length === 0 && pNow.sel.length > 0 && pNow.balsReady && pNow.allEnough && pNow.hasContract && st.confirm1 && st.confirm2);
      };
      var bpc1 = document.getElementById("lm-bp-c1");
      if (bpc1) bpc1.onchange = function () { st.confirm1 = !!bpc1.checked; syncPayGo(); };
      var bpc2 = document.getElementById("lm-bp-c2");
      if (bpc2) bpc2.onchange = function () { st.confirm2 = !!bpc2.checked; syncPayGo(); };
      var bpGo = document.getElementById("lm-bp-go");
      if (bpGo) bpGo.onclick = doRunBatchPay;
      var bpPause = document.getElementById("lm-bp-pause");
      if (bpPause) bpPause.onclick = function () { st.paused = true; paintModal(); };
      Array.prototype.forEach.call(host.querySelectorAll("[data-settlebp]"), function (b) {
        b.onclick = function () {
          var di = Number(b.getAttribute("data-settlebp"));
          var txIn = host.querySelector('[data-bptxin="' + di + '"]');
          doSettleBatchPayDraft(di, txIn ? txIn.value : "");
        };
      });
      Array.prototype.forEach.call(host.querySelectorAll("[data-unlockbp]"), function (b) {
        b.onclick = function () {
          doAuditUnlockPayDraft(Number(b.getAttribute("data-unlockbp")));
        };
      });
    } else if (st.kind === "user_7702_waiver") {
      var w7c = document.getElementById("lm-w7-chk");
      if (w7c) w7c.onchange = function () {
        st.checked = !!w7c.checked;
        var w7g = document.getElementById("lm-w7-go");
        if (w7g) w7g.disabled = Boolean(busy || !st.checked);
      };
      var w7go = document.getElementById("lm-w7-go");
      if (w7go) w7go.onclick = function () { if (st.checked) doConfirm7702Waiver(st.delegate); };
    } else if (st.kind === "admin_launch_ok") {
      var cpBtn = document.getElementById("lm-lok-copy");
      if (cpBtn) cpBtn.onclick = function () {
        var lpS = "0";
        try { lpS = fmtBig(BigInt(st.initialLp || "0"), 18, 6); } catch (e) {}
        var txt = "🎉 AiLGNS LP 拼车发车质押成功！\n" +
          "期次：" + (st.num ? ("#" + st.num + " ") : "") + (st.title || st.poolName || st.batchId) + "（" + st.batchId + "）\n" +
          "时间：" + fmtDateTime(st.launchedAt) + "\n" +
          "实发配平：" + fmtNum(st.launchedAil, 4) + " AiLGNS + " + fmtNum(st.launchedTokB, st.tokDp) + " " + st.tokSym + "\n" +
          "质押 LP：" + lpS + " LP" + (st.activeCount > 0 ? ("（" + st.activeCount + " 笔起息）") : "") + "\n" +
          (st.addLpTx ? ("合成 LP：https://ailgns.dev/#/scan/" + st.addLpTx + "\n") : "") +
          (st.stakeTx ? ("Gauge 质押：https://ailgns.dev/#/scan/" + st.stakeTx) : "");
        var doneCp = function () { st.copied = true; paintModal(); };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(txt).then(doneCp, function () { try { window.prompt("长按复制发车回执：", txt); } catch (e) {} });
        } else {
          try { window.prompt("长按复制发车回执：", txt); } catch (e) {}
        }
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
      recoupBps: Math.round(Number(rEl ? rEl.value : ((cur.recoupBps || 600) / 100)) * 100),
      lockDays: Math.round(Number(dEl ? dEl.value : (cur.lockDays || 30))),
      settleEveryDays: Math.round(Number(sEl ? sEl.value : (cur.settleEveryDays || 3))),
      paused: pEl ? !!pEl.checked : !!cur.paused,
      autoMatchVault: amEl ? !!amEl.checked : (cur.autoMatchVault === true),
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

  function loadLaunchDraft(batchId) {
    try {
      var d = JSON.parse(localStorage.getItem("lm_launch_draft_v1") || "null");
      if (d && d.batchId === batchId) return d;
    } catch (e) {}
    return null;
  }
  function saveLaunchDraft(d) {
    try {
      if (d) localStorage.setItem("lm_launch_draft_v1", JSON.stringify(d));
      else localStorage.removeItem("lm_launch_draft_v1");
    } catch (e) {}
  }
  function loadExitDraft(batchId) {
    try {
      var d = JSON.parse(localStorage.getItem("lm_exit_draft_v1") || "null");
      if (d && d.batchId === batchId) return d;
    } catch (e) {}
    return null;
  }
  function saveExitDraft(d) {
    try {
      if (d) localStorage.setItem("lm_exit_draft_v1", JSON.stringify(d));
      else localStorage.removeItem("lm_exit_draft_v1");
    } catch (e) {}
  }

  // Astra R10 B6 + Fable R10 W1：拆分发交易与等回执，拿到 txHash 瞬间立即持久化（本地草稿 + 服务端 executing），绝不因等待回执失败或链上回滚丢失首笔哈希！
  function sendVaultTxTrack(to, data, label, onBroadcastHash) {
    var txObj = { from: account, to: to, data: data };
    return A.wallet.rpcOn("anubis", "eth_estimateGas", [txObj]).then(function (gHex) {
      if (typeof gHex === "string" && /^0x[0-9a-fA-F]+$/.test(gHex)) {
        var gBi = BigInt(gHex);
        if (gBi > 0n) txObj.gas = "0x" + ((gBi * 125n) / 100n).toString(16);
      }
    }).catch(function () { return null; }).then(function () {
      say("🔐 " + T("请在钱包确认：") + " " + (label || ""), "");
      return A.wallets.ask(A.wallet.get(), { method: "eth_sendTransaction", params: [txObj] });
    }).then(function (txh) {
      var txHash = String(txh || "");
      if (!/^0x[0-9a-fA-F]{64}$/.test(txHash)) {
        throw new Error(T("未获取到链上交易哈希，请到账本查实后再操作！"));
      }
      var pSave = onBroadcastHash ? Promise.resolve().then(function () { return onBroadcastHash(txHash); }).catch(function () { return null; }) : Promise.resolve();
      return pSave.then(function () {
        say("⏳ " + (label || T("交易")) + " " + T("已广播，等待链上确认…"), "", txHash);
        return A.wallet.waitOn("anubis", txHash).catch(function () { return null; });
      }).then(function (rc) {
        var isOk = Boolean(rc && (rc.status === "0x1" || rc.status === 1 || rc.status === true));
        var isRev = Boolean(rc && (rc.status === "0x0" || rc.status === 0 || rc.status === false));
        return { txHash: txHash, receipt: rc, ok: isOk, reverted: isRev };
      });
    });
  }

  function parseProofTxsInput(raw) {
    if (!raw) return [];
    var parts = Array.isArray(raw) ? raw : String(raw).split(/[\s,;]+/);
    var out = [], seen = {};
    for (var i = 0; i < parts.length; i++) {
      var h = String(parts[i] || "").trim().toLowerCase();
      if (/^0x[0-9a-f]{64}$/.test(h) && !seen[h]) { seen[h] = true; out.push(h); }
    }
    return out;
  }

  function opAbortLaunchExecuting(batchId, planId, proofInputId) {
    if (busy || !batchId) return;
    var proofRaw = proofInputId ? ((document.getElementById(proofInputId) || {}).value || "") : "";
    var proofTxs = parseProofTxsInput(proofRaw);
    busy = true; paintBody();
    say("🔍 " + T("正在查链核验专户 Nonce 与 LP 余额确认未发币或首笔已回滚后安全解锁…"), "");
    var payL = { batchId: batchId, planId: planId || "" };
    if (proofTxs.length) payL.proofTxs = proofTxs;
    signAdminPayload("abort_launch_executing", batchId, payL)
      .then(postApi)
      .then(function () {
        saveLaunchDraft(null);
        busy = false;
        say("🔓 " + T("链上已实证未铸造 LP，发车执行锁已安全解除！"), "ok");
        return refreshAll();
      }).catch(function (e) {
        busy = false; say(K().niceError(e), "bad"); paintBody();
      });
  }

  function opAbortExitExecuting(batchId, planId, proofInputId) {
    if (busy || !batchId) return;
    var proofRaw = proofInputId ? ((document.getElementById(proofInputId) || {}).value || "") : "";
    var proofTxs = parseProofTxsInput(proofRaw);
    busy = true; paintBody();
    say("🔍 " + T("正在查链核验专户 Nonce 与 Gauge LP 确认未撤押或首笔已回滚后安全解锁…"), "");
    var payE = { batchId: batchId, planId: planId || "" };
    if (proofTxs.length) payE.proofTxs = proofTxs;
    signAdminPayload("abort_exit_executing", batchId, payE)
      .then(postApi)
      .then(function () {
        saveExitDraft(null);
        busy = false;
        say("🔓 " + T("链上已实证未撤出 LP，拆池执行锁已安全解除！"), "ok");
        return refreshAll();
      }).catch(function (e) {
        busy = false; say(K().niceError(e), "bad"); paintBody();
      });
  }

  // 手工贴交易号：只有撤押那一笔也行。号对不对由服务器去链上核，然后从那一步接着做
  function opManualExitTx(batchId) {
    if (busy || !batchId) return;
    var val = function (id) { var v = low(((document.getElementById(id + batchId) || {}).value || "").trim()); return /^0x[0-9a-f]{64}$/.test(v) ? v : ""; };
    var typed = { exitTx: val("lm-mex-e-"), removeTx: val("lm-mex-r-") };
    if (!typed.exitTx) { say("请先贴撤押那一笔的交易号（0x 开头，一共 66 位）", "bad"); return; }
    opProcessBatchExit(exitBatchOf(batchId), typed);
  }

  function opManualLaunchTx(batchId, inputId) {
    if (busy) return;
    var ld = loadLaunchDraft(batchId) || {};
    var btObj = ((apiData && apiData.batches) || []).find(function (x) { return x && x.id === batchId; });
    var addTx = ((document.getElementById("lm-mla-" + batchId) || {}).value || ld.addLpTx || "").trim();
    var tx = ((document.getElementById(inputId) || {}).value || ld.stakeTx || "").trim();
    if (!/^0x[0-9a-fA-F]{64}$/.test(addTx) || !/^0x[0-9a-fA-F]{64}$/.test(tx)) {
      say(T("发车核销需同时提供合法的加池交易号（addLpTx）与质押交易号（stakeTx）"), "bad");
      return;
    }
    // Astra B9：严禁在加池交易之后临时重建新计划，必须沿用加池前冻结的原 planId！
    var existingPlanId = String(ld.planId || (btObj && btObj.launchPlanId) || "").trim();
    if (!existingPlanId) {
      say("🚨 未找到加池前冻结的发车计划编号（planId），严禁在加池后临时重建计划，请先刷新核对原计划或联系技术人工对账！", "bad");
      return;
    }
    busy = true; paintBody();
    signAdminPayload("launch_batch", batchId, { batchId: batchId, planId: existingPlanId, addLpTx: addTx, stakeTx: tx })
      .then(postApi)
      .then(function (res) {
        saveLaunchDraft(null);
        busy = false;
        say("🚀 " + ((res && res.batch && res.batch.title) || batchId) + " " + T("双回执已链上核验登记起息！"), "ok", tx);
        openLaunchSuccessModal(btObj || { id: batchId, title: (res && res.batch && res.batch.title) || batchId }, res, addTx, tx);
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

  // Astra R8 B11 + R9 W4 + R10 B3 + Fable R8 W6：按「专户 + 期次 + 方向 + 规范化金额」独立字典持久化每个未确认专户计入的 opId，成功仅删对应意图键，并发/失联重试绝不互覆双计入！
  var VFILL_OPS_LS = "ailgns_lpmatch_vfill_ops";
  var VFILL_OP_LEGACY_LS = "ailgns_lpmatch_vfill_op";
  function normVfillAmt(val) {
    var n = Number(val);
    if (!(n > 0) || !isFinite(n)) return "";
    var s = String(val).trim();
    if (/^\d+(?:\.\d+)?$/.test(s)) {
      var parts = s.split(".");
      var ip = parts[0].replace(/^0+(?=\d)/, "");
      var fp = (parts[1] || "").replace(/0+$/, "");
      return fp ? (ip + "." + fp) : ip;
    }
    return String(n);
  }
  function vfillIntentKey(vaultAddr, batchId, side, normAmt) {
    return low(vaultAddr || "") + ":" + String(batchId || "") + ":" + String(side || "") + ":" + String(normAmt || "");
  }
  function saveVfillOpsMap(map) {
    try {
      var keys = Object.keys(map || {});
      if (!keys.length) {
        localStorage.removeItem(VFILL_OPS_LS);
        return true;
      }
      localStorage.setItem(VFILL_OPS_LS, JSON.stringify(map));
      return localStorage.getItem(VFILL_OPS_LS) !== null;
    } catch (e) {
      return false;
    }
  }
  function loadVfillOpsMap() {
    var map = {};
    var nowT = Date.now();
    try {
      var raw = JSON.parse(localStorage.getItem(VFILL_OPS_LS) || "{}");
      if (raw && typeof raw === "object" && !Array.isArray(raw)) {
        Object.keys(raw).forEach(function (k) {
          var v = raw[k];
          if (v && v.opId && (!v.at || (nowT - Number(v.at)) < 7 * 86400e3)) map[k] = v;
        });
      }
      var leg = JSON.parse(localStorage.getItem(VFILL_OP_LEGACY_LS) || "null");
      if (leg && leg.key && leg.opId) {
        var lk = String(leg.key);
        var partsL = lk.split(":");
        var vCur = leg.vault || (apiData && apiData.cfg && apiData.cfg.vault) || "";
        var canMigrate = true;
        if (partsL.length === 3 && !/^0x[0-9a-f]{40}$/i.test(partsL[0])) {
          if (!vCur) {
            canMigrate = false;
          } else {
            var nAmtL = normVfillAmt(partsL[2] || leg.amt) || partsL[2];
            lk = vfillIntentKey(vCur, partsL[0], partsL[1], nAmtL);
            leg = Object.assign({}, leg, { key: lk, vault: low(vCur), batchId: partsL[0], side: partsL[1], amt: nAmtL });
          }
        }
        if (canMigrate) {
          var rawExistingLk = (raw && typeof raw === "object" && !Array.isArray(raw)) ? raw[lk] : null;
          var existingOpId = (map[lk] && map[lk].opId) || (rawExistingLk && rawExistingLk.opId) || "";
          if (existingOpId && existingOpId !== leg.opId) {
            // Astra R14 B1：过期过滤前同时检查原始存储中的规范键，若存在不同 opId 严禁覆盖或删旧键，标记冲突阻断提交直至对账！
            map[lk] = Object.assign({}, map[lk] || rawExistingLk || {}, { key: lk, opId: existingOpId, conflictLegacyOpId: leg.opId });
          } else {
            if (!map[lk]) map[lk] = leg;
            // 先持久化并回读校验目标规范键与 leg.opId 完全一致后才删旧键！
            if (saveVfillOpsMap(map)) {
              var verifyRaw = JSON.parse(localStorage.getItem(VFILL_OPS_LS) || "{}");
              if (verifyRaw && verifyRaw[lk] && verifyRaw[lk].opId === leg.opId) {
                localStorage.removeItem(VFILL_OP_LEGACY_LS);
              }
            }
          }
        }
      }
    } catch (e) {}
    return map;
  }
  function clearVfillOpKey(intentKey) {
    if (!intentKey) return;
    var map = loadVfillOpsMap();
    if (map[intentKey]) {
      delete map[intentKey];
      saveVfillOpsMap(map);
      paintBody();
    }
  }
  function opVaultFillSide(batchId, side, inputId) {
    if (busy) return;
    var rawVal = ((document.getElementById(inputId) || {}).value || "").trim();
    var val = Number(rawVal || "0");
    var normAmt = normVfillAmt(rawVal || val);
    if (!(val > 0) || !normAmt) { say(T("请输入要计入本期的专户余额数量"), "bad"); return; }
    var vaultAddr = (apiData && apiData.cfg && apiData.cfg.vault) || "";
    var intentKey = vfillIntentKey(vaultAddr, batchId, side, normAmt);
    var opsMap = loadVfillOpsMap();
    var savedOp = opsMap[intentKey];
    if (savedOp && savedOp.conflictLegacyOpId) {
      say("🚨 " + T("检测到同一专户计入意图存在冲突的历史单号（") + savedOp.opId + " / " + savedOp.conflictLegacyOpId + T("），为防双计入已阻断提交，请先核对本期名单后再清理！"), "bad");
      return;
    }
    if (!savedOp || !savedOp.opId) {
      if (Object.keys(opsMap).length >= 50) {
        say("🚨 " + T("当前未确认的专户计入记录已达上限（50 笔），严禁自动淘汰未核实记录，请先对账清理后再发起新计入！"), "bad");
        return;
      }
      savedOp = {
        key: intentKey,
        vault: low(vaultAddr),
        batchId: String(batchId),
        side: String(side),
        amt: normAmt,
        opId: "VF-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10),
        at: Date.now()
      };
      opsMap[intentKey] = savedOp;
      var persisted = saveVfillOpsMap(opsMap);
      var verified = false;
      if (persisted) {
        try {
          var chkObj = JSON.parse(localStorage.getItem(VFILL_OPS_LS) || "{}");
          verified = Boolean(chkObj && chkObj[intentKey] && chkObj[intentKey].opId === savedOp.opId);
        } catch (e) { verified = false; }
      }
      if (!verified) {
        say("🚨 " + T("浏览器本地存储写入失败（空间不足或无痕模式），为防止断网重试双计入已拦截本次提交，请清理浏览器存储后重试！"), "bad");
        return;
      }
    }
    var curOpId = savedOp.opId;
    busy = true; paintBody();
    signAdminPayload("vault_fill_side", batchId, { batchId: batchId, side: side, amt: val, opId: curOpId })
      .then(postApi)
      .then(function () {
        var freshMap = loadVfillOpsMap();
        if (freshMap[intentKey] && freshMap[intentKey].opId === curOpId) {
          delete freshMap[intentKey];
          saveVfillOpsMap(freshMap);
        }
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

  // 一键整期统一发车：先冻结加池前配对快照（prepare_launch_plan）→ 官方 HelixRouter.addLiquidity (0%税) → GaugeLPManager.deposit → 双回执精确核验起息
  function opLaunchBatch(bt) {
    if (busy) return;
    var cfg = apiData && apiData.cfg, p = POOL_MAP[bt.poolId];
    if (!cfg || !cfg.vault || !p) return;
    busy = true; paintBody();
    try { K().useMarket("ailgns"); } catch (e) {}
    K().ready().then(function () {
      account = low(K().account());
      if (account !== low(cfg.vault)) throw new Error(T("请先切换钱包为专户地址") + "（" + A.short(cfg.vault) + "）再一键发车");
      say("🔒 第 1/3 步：正在服务端冻结本期加池前配对快照（核验主键唯一性与复投凭证）…", "");
      return signAdminPayload("prepare_launch_plan", bt.id, { batchId: bt.id }).then(postApi).then(function (pr) {
        if (!pr || !pr.ok || !pr.plan || !pr.plan.planId) {
          throw new Error((pr && pr.error) || "冻结发车配对快照失败");
        }
        var fPlan = pr.plan;
        var planId = String(fPlan.planId);
        var qAil = BigInt(fPlan.sumAilWei || "0"), qB = BigInt(fPlan.sumBWei || "0");
        if (qAil <= 0n || qB <= 0n) throw new Error(T("左右两端都需要有拼车资金才能发车"));
        saveLaunchDraft({ batchId: bt.id, planId: planId, addLpTx: "", stakeTx: "", at: Date.now() });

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

          var launchExecMarked = false;
          var launchAddTxHash = "";
          return ensureApprove(AILGNS, HELIX_ROUTER, ailSend, T("授权 AiLGNS 给官方路由"))
            .then(function () { return ensureApprove(p.tokAddr, HELIX_ROUTER, bSend, T("授权") + " " + p.tokSym + " " + T("给官方路由")); })
            .then(function () {
              // Astra R7 B7 + Fable R9 B1 + R10 W1 + Astra R10 B6：唤起钱包加池前登记 executing 并固化链上 Nonce 快照；拿到 addLpTx 立即双端持久化，仅 4001 拒签或链上确认回滚(0x0)自动解锁！
              return signAdminPayload("mark_launch_executing", bt.id, { batchId: bt.id, planId: planId }).then(postApi).then(function () { launchExecMarked = true; });
            })
            .then(function () {
              say("🌀 第 2/3 步：" + T("正在整期统一 0 税合成") + " " + p.name + " LP…", "");
              var data = SEL.addLp + u(AILGNS) + u(p.tokAddr) + u(ailSend) + u(bSend) + u(minA) + u(minB) + u(account) + u(dl);
              return sendVaultTxTrack(HELIX_ROUTER, data, T("整期 0 税合成 LP"), function (h) {
                launchAddTxHash = h;
                saveLaunchDraft({ batchId: bt.id, planId: planId, addLpTx: h, stakeTx: "", at: Date.now() });
                return signAdminPayload("mark_launch_executing", bt.id, { batchId: bt.id, planId: planId, addLpTx: h }).then(postApi);
              });
            })
            .catch(function (errPre) {
              if (launchExecMarked && !launchAddTxHash && isWalletUserReject(errPre)) {
                return signAdminPayload("abort_launch_executing", bt.id, { batchId: bt.id, planId: planId }).then(postApi).then(function () {
                  saveLaunchDraft(null);
                  throw new Error(K().niceError(errPre) + "（已链上核验零交易发出并自动解除发车锁，可直接重试）");
                }, function () {
                  throw errPre;
                });
              }
              throw errPre;
            })
            .then(function (lRes) {
              var addLpTx = lRes.txHash;
              if (lRes.reverted) {
                return signAdminPayload("abort_launch_executing", bt.id, { batchId: bt.id, planId: planId, proofTxs: [addLpTx] }).then(postApi).then(function () {
                  saveLaunchDraft(null);
                  throw new Error("首笔加池交易已在链上回滚（未扣币），发车执行锁已自动安全解除，可直接重试！");
                }, function () {
                  throw new Error("首笔加池交易（" + addLpTx.slice(0, 12) + "…）已在链上回滚，请点「🔓 查链确认未发出并解锁发车」释放锁！");
                });
              }
              if (!lRes.ok) {
                throw new Error("⏳ 加池交易（" + addLpTx.slice(0, 12) + "…）等待确认超时！哈希已保存，严禁重复加池，请刷新查链后继续质押并手工双哈希核销！");
              }
              return A.rpc("eth_call", [{ to: p.pair, data: SEL.bal + u(account) }, "latest"]).then(function (lpHex2) {
                var lpAfter = bi(lpHex2), lpGot = lpAfter > lpBefore ? lpAfter - lpBefore : 0n;
                if (lpGot <= 0n) throw new Error(T("未检测到新增 LP（禁止误用旧 LP 余额），请检查加池回执"));
                return ensureApprove(p.pair, GAUGE_MGR, lpGot, T("授权 LP 给官方 Gauge"))
                  .then(function () {
                    say("🚀 第 3/3 步：" + T("正在一次性押入官方 Gauge 开始产息…"), "");
                    return sendVaultTxTrack(GAUGE_MGR, SEL.deposit + u(p.pair) + u(lpGot), T("整期质押进官方 Gauge"), function (sh) {
                      saveLaunchDraft({ batchId: bt.id, planId: planId, addLpTx: addLpTx, stakeTx: sh, at: Date.now() });
                      return signAdminPayload("mark_launch_executing", bt.id, { batchId: bt.id, planId: planId, addLpTx: addLpTx, stakeTx: sh }).then(postApi);
                    });
                  })
                  .then(function (sRes) {
                    var stakeTx = sRes.txHash;
                    if (sRes.reverted) throw new Error("质押交易（" + stakeTx.slice(0, 12) + "…）已在链上回滚，但加池已完成！请在官方页重做质押后粘贴 addLpTx + 新 stakeTx 手工核销！");
                    if (!sRes.ok) throw new Error("⏳ 质押交易（" + stakeTx.slice(0, 12) + "…）等待确认超时！双哈希已自动保存，确认后点下方双回执核验起息！");
                    return signAdminPayload("launch_batch", bt.id, {
                      batchId: bt.id,
                      planId: planId,
                      addLpTx: addLpTx,
                      stakeTx: stakeTx
                    }).then(postApi).then(function (res) {
                      saveLaunchDraft(null);
                      return { addLpTx: addLpTx, stakeTx: stakeTx, res: res };
                    });
                  });
              });
            });
        });
      });
    }).then(function (r) {
      busy = false;
      var extra = r && r.res && r.res.rolloverCount > 0 ? (" " + T("多余未配满部分（") + r.res.rolloverCount + " " + T("笔）已自动顺延进下期队首！")) : "";
      say("🚀 " + bt.title + " " + T("已按配平额度") + " " + fmtNum((r && r.res && r.res.launchedAil) || 0, 4) + " AiLGNS " + T("发车起息！") + extra, "ok", r && r.stakeTx);
      openLaunchSuccessModal(bt, r && r.res, r && r.addLpTx, r && r.stakeTx);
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
      if (txh) {
        pushTxCache(CLAIM_TX_CACHE_KEY, txh);
        if (adminKeyInput) {
          signAdminPayload("record_gauge_claim", txh.slice(0, 12), { claimTx: txh }).then(postApi).catch(function () {});
        }
      }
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
      if (txh) {
        pushTxCache(ACT_TX_CACHE_KEY, txh);
        if (adminKeyInput) {
          signAdminPayload("record_turbine_activate", txh.slice(0, 12), { activateTx: txh }).then(postApi).catch(function () {});
        }
      }
      busy = false;
      say("✅ " + T("涡轮已激活！等量市价 AiLGNS 已回到专户（请在下方看板一键去 OTC 零税挂卖单回笼 DAI，切勿走分批队列砸 DEX），24h 后点「一键解锁并 541 分账」。"), "ok", txh);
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
      say(T("正在解锁") + " " + ids.length + " " + T("笔到期涡轮并自动按分池+在池时长 541 精确分账…"), "");
      return K().send(TURBINE, data, function (m) { say(m, ""); }, T("解锁涡轮并 541 分账"));
    }).then(function (tx) {
      var txh = (tx && (tx.transactionHash || (typeof tx === "string" ? tx : ""))) || "";
      var payload = {
        unlockTx: txh,
        claimTxs: loadTxCache(CLAIM_TX_CACHE_KEY),
        activateTxs: loadTxCache(ACT_TX_CACHE_KEY)
      };
      if (poolScope === "lgns" || poolScope === "glgns") payload.poolId = poolScope;
      return signAdminPayload("settle_unlock", txh.slice(0, 12), payload).then(postApi).then(function (res) { return { txh: txh, round: res.round }; });
    }).then(function (r) {
      var btNote = "";
      if (r && r.round && r.round.byBatch) {
        var parts = Object.keys(r.round.byBatch).map(function (bid) {
          var v = r.round.byBatch[bid];
          return bid + ": " + fmtNum(v.totalAil || 0, 4);
        });
        if (parts.length) btNote = "（按池与在池时长：" + parts.join(" · ") + "）";
      }
      var baseMsg = "🎉 " + T("本轮 541 精确分账完成！毛") + " " + fmtNum(r.round.grossAil, 4) + " → " + T("净分") + " " + fmtNum(r.round.netAil, 4) + " AiLGNS" + btNote;
      if (adminKeyInput) {
        return runAutoReinvestChunks({ silentEmpty: true, prefixMsg: baseMsg, prefixTx: r.txh, fromAutoChain: true });
      }
      busy = false;
      say(baseMsg + " · 如需为满 0.005 达标客户自动复投，请点下方「🔁 一键执行默认自动复投」。", "ok", r.txh);
      return refreshAll();
    }).catch(function (e) {
      busy = false; say(K().niceError(e), "bad"); paintBody();
    });
  }

  function runAutoReinvestChunks(opts) {
    var o = opts || {};
    var totProc = 0, totAil = 0, totOptOut = 0, totBusy = 0, totReadErr = 0, rounds = 0;
    var cursor = o.resetCursor ? "" : (o.startCursor || arResumeCursor || "");
    var lastTargetTitle = "";
    var hadPartial = false;
    var lastHasMore = false;
    var MAX_ROUNDS = 40;
    function waitMs(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
    function step() {
      if (rounds >= MAX_ROUNDS) return Promise.resolve({ stoppedByCap: true, hasMore: true });
      rounds++;
      var payload = cursor ? { limit: 12, cursor: cursor } : { limit: 12 };
      var refId = "ar-" + rounds + "-" + (cursor ? cursor.slice(2, 8) : "0");
      say((o.prefixMsg ? (o.prefixMsg + " ｜ ") : "") + "🔁 正在为满 0.005 AiLGNS 达标客户自动 0 Gas 复投（第 " + rounds + " 批，已复投 " + totProc + " 人）…", "", o.prefixTx || "");
      return signAdminPayload("run_auto_reinvest", refId, payload).then(postApi).then(function (res) {
        totProc += Number(res.processed) || 0;
        totAil += Number(res.totalReinvestedAil) || 0;
        totOptOut += Number(res.skippedOptOutCount) || 0;
        totBusy += Number(res.skippedBusyCount) || 0;
        totReadErr += Number(res.skippedReadErrCount) || 0;
        if (res.targetBatchTitle) lastTargetTitle = res.targetBatchTitle;
        if (res.partialSync) hadPartial = true;
        var nextC = String(res.nextCursor || "").trim().toLowerCase();
        lastHasMore = Boolean(res.hasMore && nextC && nextC !== cursor);
        if (lastHasMore) {
          cursor = nextC;
          arResumeCursor = nextC;
          if (!res.partialSync) {
            // 留出 1.2s 批间间隔，避开 Cloudflare KV 单键 1 次/秒写入限速
            return waitMs(1200).then(step);
          }
        } else if (!res.hasMore) {
          arResumeCursor = "";
        }
        return res;
      });
    }
    return step().then(function (lastRes) {
      busy = false;
      var tailParts = [];
      if (totOptOut > 0) tailParts.push("跳过主动关闭 " + totOptOut + " 人");
      if (totBusy > 0) tailParts.push("跳过在途/冷却 " + totBusy + " 人");
      if (totReadErr > 0) tailParts.push("跳过读超时 " + totReadErr + " 人");
      if ((lastRes && lastRes.stoppedByCap) || (hadPartial && lastHasMore)) tailParts.push("尚有剩余候选，已记住断点可再点一次续跑");
      var tailStr = tailParts.length ? ("（" + tailParts.join(" · ") + "）") : "";
      if (totProc > 0) {
        var arDone = "🔁 已自动 0 Gas 复投 " + totProc + " 位达标客户，合计 " + fmtNum(totAil, 4) + " AiLGNS" + (lastTargetTitle ? (" → " + lastTargetTitle) : "") + tailStr;
        say((o.prefixMsg ? (o.prefixMsg + " ｜ ") : "") + arDone + (hadPartial ? "（存在待修复准备单，请先看上方红框）" : "！"), hadPartial ? "bad" : "ok", o.prefixTx || "");
      } else if (o.silentEmpty) {
        say((o.prefixMsg || "✅ 分账完成") + (tailStr ? (" ｜ 自动复投检查完成" + tailStr) : "（本次无满 0.005 且开启自动复投的待入池余额）"), "ok", o.prefixTx || "");
      } else {
        say("✅ 自动复投扫描完成：当前暂无可立即复投的达标客户" + tailStr + "。", "ok");
      }
      return refreshAll();
    }).catch(function (e) {
      busy = false;
      var errTxt = K().niceError(e);
      if (cursor) arResumeCursor = cursor;
      if (o.fromAutoChain) {
        say((o.prefixMsg ? (o.prefixMsg + " ｜ ") : "") + "⚠️ 自动复投" + (totProc > 0 ? ("已先完成 " + totProc + " 人（" + fmtNum(totAil, 4) + " AiLGNS），后续中断/待核验：") : "中断/待核验：") + errTxt + "（请刷新查看红框是否有待核验单，切勿在未核对前盲目重复操作）", "bad", o.prefixTx || "");
        return refreshAll();
      }
      say("⚠️ 自动复投" + (totProc > 0 ? ("已完成 " + totProc + " 人（" + fmtNum(totAil, 4) + " AiLGNS），后续中断/待核验：") : "中断/待核验：") + errTxt + "（请先刷新确认红框状态后再决定是否续跑）", "bad");
      return refreshAll();
    });
  }

  function opRunAutoReinvestManual() {
    if (busy) return;
    busy = true; paintBody();
    runAutoReinvestChunks({ silentEmpty: false });
  }

  function opManualSettleTx() {
    if (busy) return;
    var tx = ((document.getElementById("lm-settle-tx") || {}).value || "").trim();
    var sc = (document.getElementById("lm-settle-pool") || {}).value || "auto";
    if (!/^0x[0-9a-fA-F]{64}$/.test(tx)) { say(T("请粘贴正确的 0x 开头 66 位交易哈希"), "bad"); return; }
    var extraClaims = (((document.getElementById("lm-settle-claims") || {}).value || "").match(/0x[0-9a-fA-F]{64}/g) || []);
    var extraActs = (((document.getElementById("lm-settle-acts") || {}).value || "").match(/0x[0-9a-fA-F]{64}/g) || []);
    var payload = {
      unlockTx: tx,
      claimTxs: loadTxCache(CLAIM_TX_CACHE_KEY).concat(extraClaims),
      activateTxs: loadTxCache(ACT_TX_CACHE_KEY).concat(extraActs)
    };
    if (sc === "lgns" || sc === "glgns") payload.poolId = sc;
    busy = true; paintBody();
    signAdminPayload("settle_unlock", tx.slice(0, 12), payload)
      .then(postApi)
      .then(function (res) {
        var baseMsg = "🎉 " + T("分池核验分账完成！净分") + " " + fmtNum(res.round.netAil, 4) + " AiLGNS";
        if (adminKeyInput) {
          return runAutoReinvestChunks({ silentEmpty: true, prefixMsg: baseMsg, prefixTx: tx, fromAutoChain: true });
        }
        busy = false;
        say(baseMsg + "。如需为满 0.005 达标客户自动复投，请点下方「🔁 一键执行默认自动复投」。", "ok", tx);
        return refreshAll();
      }).catch(function (e) {
        busy = false; say(K().niceError(e), "bad"); paintBody();
      });
  }

  function opPreviewResync(unlockTx) {
    if (busy || !unlockTx) return;
    busy = true; paintBody();
    say("🔍 正在链上实时拉取领息回执并试算校准明细（只读不改账）…", "");
    signAdminPayload("resync_settlement", unlockTx.slice(0, 12), { unlockTx: unlockTx, preview: true })
      .then(postApi)
      .then(function (res) {
        busy = false;
        resyncPreview = { unlockTx: unlockTx, summary: res.summary };
        say("✅ 校准试算完成！请核对下方红框中的「校准前 vs 校准后」明细，确认无误再点「第 2 步：确认一键冲正」。", "ok");
        paintBody();
      }).catch(function (e) {
        busy = false; say(K().niceError(e), "bad"); paintBody();
      });
  }

  function opRunResync(unlockTx) {
    if (busy || !unlockTx) return;
    if (allActiveRfDrafts().length > 0 || allActivePayDrafts().length > 0) {
      say("🚨 检测到有已广播未核销的打款/退款草稿！请先完成红色草稿框的「🔗 一键核销（绝不重发）」，再执行分账校准。", "bad");
      return;
    }
    if (!resyncPreview || low(resyncPreview.unlockTx) !== low(unlockTx)) {
      say("⚠️ 请先点击「🔍 第 1 步：预览校准明细（只读）」核对前后数字，再点「第 2 步：确认一键冲正」。", "bad");
      return;
    }
    busy = true; paintBody();
    say("⚙️ 正在执行 4 阶段原子分账校准（重算份额 + 作废超领未打款单 + 平台兜底冲平）…", "");
    signAdminPayload("resync_settlement", unlockTx.slice(0, 12), { unlockTx: unlockTx, preview: false })
      .then(postApi)
      .then(function (res) {
        busy = false;
        resyncPreview = null;
        var sm = res && res.summary;
        say(
          "🎉 分账校准完成！已按真实领息池子与在池时长精确归正" +
          (sm ? ("（平台垫付已发零头 " + fmtNum(sm.subsidyAil || 0, 6) + " AiLGNS，自动作废 " + (sm.cancelledPayoutCount || 0) + " 笔超领未打款单）") : "") +
          "，现在可以放心正常发放分红了！",
          "ok"
        );
        return refreshAll();
      }).catch(function (e) {
        busy = false; say(K().niceError(e), "bad"); paintBody();
      });
  }

  function opDisableVaultAutoMatch() {
    if (busy) return;
    busy = true; paintBody();
    say("🛑 正在关闭「专户自动参团」并撤回专户自动排队份额…", "");
    signAdminPayload("disable_vault_automatch", "automatch-off", {})
      .then(postApi)
      .then(function (res) {
        busy = false;
        var rel = (res && res.releasedAil) ? fmtNum(res.releasedAil, 4) : "0";
        say("✅ 已关闭专户自动参团并释放 " + rel + " AiLGNS 专户排队份额！现在可以直接去 OTC 按安全额度卖回 DAI 循环涡轮。", "ok");
        return refreshAll();
      }).catch(function (e) {
        busy = false; say(K().niceError(e), "bad"); paintBody();
      });
  }

  function opSyncClaimLedger() {
    if (busy) return;
    busy = true; paintBody();
    say("🔄 正在通过链上 RPC 同步 Gauge 领息与涡轮 lockId 归因总账…", "");
    signAdminPayload("sync_claim_ledger", "sync-claims", {
      claimTxs: loadTxCache(CLAIM_TX_CACHE_KEY),
      activateTxs: loadTxCache(ACT_TX_CACHE_KEY)
    }).then(postApi).then(function (res) {
      busy = false;
      say("✅ 领息归因总账同步完成：已核验 " + (res.claimCount || 0) + " 笔领息、" + (res.activateCount || 0) + " 笔涡轮激活（本次新增 " + (res.addedClaims || 0) + "/" + (res.addedActivates || 0) + "）。", "ok");
      return refreshAll();
    }).catch(function (e) {
      busy = false; say(K().niceError(e), "bad"); paintBody();
    });
  }

  // 满 30 天到期退出。点一下就往下做：没开始的从头做；做到一半的，先去链上看专户真正发过什么，照实接着做。
  // 不靠本机记的交易号：钱包里点过「加速 / 取消」、页面关了、换了设备，都从同一个按钮接着来
  function exitOpOf(batchId) {
    return ((apiData && apiData.activeExitOps) || []).find(function (x) { return x && x.batchId === batchId && x.status !== "committed"; }) || null;
  }
  function exitBatchOf(batchId) {
    return batches().find(function (x) { return x && x.id === batchId; }) || { id: batchId, title: batchId, poolId: (exitOpOf(batchId) || {}).poolId || "" };
  }

  function opProcessBatchExit(bt, typed) {
    if (busy || !bt) return;
    var cfg = apiData && apiData.cfg, p = POOL_MAP[bt.poolId], isTxh = /^0x[0-9a-f]{64}$/;
    if (!cfg || !cfg.vault || !p) return;
    var vault = low(cfg.vault), dr = loadExitDraft(bt.id) || {};
    busy = true; paintBody();
    try { K().useMarket("ailgns"); } catch (e) {}
    var admin = function (action, o) { return signAdminPayload(action, bt.id, Object.assign({ batchId: bt.id }, o || {})).then(postApi); };
    var note = function (planId, exitTx, removeTx) { saveExitDraft({ batchId: bt.id, planId: planId, exitTx: exitTx || "", removeTx: removeTx || "", at: Date.now() }); };
    // 要从专户发交易的时候，才要求钱包切到专户
    var needVault = function () {
      return K().ready().then(function () {
        account = low(K().account());
        if (account !== vault) throw new Error(T("请先切换钱包为专户地址") + "（" + A.short(cfg.vault) + "）");
      });
    };
    // 一笔都没发出去：把这次的锁解开，下次从头来
    var unlock = function (planId) {
      return admin("cancel_exit_plan", { planId: planId }).catch(function () { return admin("abort_exit_executing", { planId: planId, sure: 1 }); }).then(function () { saveExitDraft(null); });
    };
    // 等确认的工具把「链上回滚」也当成等不到：再读一次回执，分清楚是回滚了还是还没确认
    var sureOf = function (r) {
      if (!r || r.ok || r.reverted) return r;
      return A.wallet.rpcOn("anubis", "eth_getTransactionReceipt", [r.txHash]).then(function (rc) {
        r.receipt = rc || null; r.ok = Boolean(rc && rc.status === "0x1"); r.reverted = Boolean(rc && rc.status === "0x0");
        return r;
      }, function () { return r; });
    };
    // 撤押那笔的回执：官方一共放出多少 LP、其中多少真正回到专户（官方只还 95%，5% 是它的手续费）
    var lpOutOf = function (rc) {
      var o = { all: 0n, back: 0n }, tail = function (t) { return "0x" + low(t || "").slice(-40); };
      ((rc && rc.logs) || []).forEach(function (l) {
        var t = l.topics || [];
        if (low(l.address) !== low(p.pair) || low(t[0] || "") !== "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef" || tail(t[1]) !== low(GAUGE_MGR)) return;
        o.all += BigInt(l.data);
        if (tail(t[2]) === vault) o.back += BigInt(l.data);
      });
      return o;
    };

    // 最后一步：核销、开单。人多的一期服务器分几次开，这里自己接着点
    var settle = function (planId, exitTx, removeTx, round) {
      return admin("process_batch_exit", { planId: planId, exitTx: exitTx, removeTx: removeTx }).then(function (res) {
        saveExitDraft(null);
        return { removeTx: removeTx, res: res };
      }, function (e) {
        if (!(e && e.data && e.data.more) || (round || 0) >= 9) throw e;
        say("🧾 人多，分几次开单，已开好 " + e.data.done + " / " + e.data.total + " 张，别关页面…", "");
        return settle(planId, exitTx, removeTx, (round || 0) + 1);
      });
    };

    // 第 3 步：按撤押回执里真正回到专户的 LP 拆池（绝不重复撤押）
    var removeAndSettle = function (planId, exitLp, exitTx, exitRc) {
      var got = 0n;
      return (exitRc && exitRc.logs ? Promise.resolve(exitRc) : A.wallet.rpcOn("anubis", "eth_getTransactionReceipt", [exitTx])).then(function (erc) {
        var o = lpOutOf(erc);
        got = o.back;
        if (!erc || erc.status !== "0x1" || got <= 0n) throw new Error("没读到官方退回专户的 LP 数，先停下，还没拆池。请过 1 分钟再点一次，会从这一步接着做，不会重复撤押");
        if (exitLp > 0n && o.all !== exitLp) throw new Error("🚨 官方这次放出来的 LP 和计划的不一样（多半是把剩下的也一起退了）。先停下，还没拆池，LP 都在专户里，请联系技术对账");
        return A.rpc("eth_call", [{ to: p.pair, data: SEL.bal + u(vault) }, "latest"]);
      }).then(function (lpH) {
        if (bi(lpH) < got) throw new Error("🚨 专户里的 LP 比官方刚退回来的少，先停下，没有再发任何交易。请过几分钟再点一次；还是这样就联系技术对账");
        return ensureApprove(p.pair, HELIX_ROUTER, got, T("授权精确撤出 LP 给官方路由拆池"));
      }).then(function () {
        return admin("mark_exit_executing", { planId: planId, exitTx: exitTx });
      }).then(function () {
        return A.rpcMany([
          ["eth_call", [{ to: p.pair, data: SEL.reserves }, "latest"]],
          ["eth_call", [{ to: p.pair, data: SEL.totalSupply }, "latest"]],
          ["eth_call", [{ to: p.pair, data: "0x0dfe1681" }, "latest"]]
        ]);
      }).then(function (pr) {
        // 最低到手：按池子现在的比例算，少于 97% 就自动失败、LP 原样还在
        var r0 = bi("0x" + String(pr[0]).slice(2, 66)), r1 = bi("0x" + String(pr[0]).slice(66, 130)), sup = bi(pr[1]), ail0 = "0x" + low(pr[2]).slice(-40) === low(AILGNS);
        if (r0 <= 0n || r1 <= 0n || sup <= 0n) throw new Error("读池子失败，先停下，还没拆池。请过几秒再点一次，会从这一步接着做");
        var minOf = function (r) { return got * r * 97n / (sup * 100n); }, dl = BigInt(Math.floor(Date.now() / 1000) + 1200);
        say("💧 第 3/3 步：" + T("0 税精确拆回 AiLGNS + ") + p.tokSym + T(" 原单币并生成退币清单…"), "");
        var remData = SEL.remLp + u(AILGNS) + u(p.tokAddr) + u(got) + u(minOf(ail0 ? r0 : r1)) + u(minOf(ail0 ? r1 : r0)) + u(dl);
        return sendVaultTxTrack(HELIX_ROUTER, remData, T("官方 0 税拆池"), function (rh) {
          note(planId, exitTx, rh);
          return admin("mark_exit_executing", { planId: planId, exitTx: exitTx, removeTx: rh });
        });
      }).then(sureOf).then(function (r) {
        if (r.reverted) throw new Error("拆池那一笔在链上没成功，LP 原样还在专户里。再点一次会从拆池接着做，不会重复撤押");
        if (!r.ok) throw new Error("⏳ 拆池那一笔还没等到确认。过 1 分钟再点一次，会从这里接着做，不会重复拆");
        return settle(planId, exitTx, low(r.txHash));
      });
    };

    // 从头开始：冻结名单 → 上锁 → 撤押 → 拆池 → 核销
    var start = function (again) {
      if (!bt.exitPlan) { saveExitDraft(null); throw new Error("这一期现在没有要做的退出。已帮你刷新，请看最新的状态"); }
      return needVault().then(function () {
        say("🔒 第 1/3 步：正在服务端冻结本期精确退出计划并核验链上在押 LP…", "");
        return admin("prepare_exit_plan");
      }).then(function (ep) {
        var planId = String((ep.plan && ep.plan.planId) || ""), exitLp = BigInt((ep.plan && ep.plan.exitLp) || "0"), sent = "";
        if (!planId || exitLp <= 0n) throw new Error("冻结退出计划失败，没有动任何东西，请再点一次");
        note(planId);
        return admin("mark_exit_executing", { planId: planId }).catch(function (e) {
          return unlock(planId).catch(function () { return null; }).then(function () { throw e; });
        }).then(function () {
          say("📤 第 2/3 步：" + T("从官方 Gauge 精确撤出本轮申请份额（约") + " " + ((bt.exitPlan && bt.exitPlan.exitPct) || "") + "% LP）…", "");
          return sendVaultTxTrack(GAUGE_MGR, SEL.exit + u(p.pair) + u(exitLp), T("部分撤押官方 Gauge"), function (eh) {
            sent = eh; note(planId, eh);
            return admin("mark_exit_executing", { planId: planId, exitTx: eh });
          });
        }).catch(function (e) {
          if (sent || !isWalletUserReject(e)) throw e;
          return unlock(planId).then(function () { throw new Error("你在钱包里点了拒绝。什么都没发出去，已经解锁，可以直接再点"); }, function () { throw e; });
        }).then(sureOf).then(function (r) {
          if (r.reverted) {
            return unlock(planId).then(function () { throw new Error("撤押那一笔在链上没成功，LP 没动。已经解锁，可以直接再点"); }, function () { throw new Error("撤押那一笔在链上没成功，LP 没动。过 1 分钟再点一次就会解锁"); });
          }
          if (!r.ok) throw new Error("⏳ 撤押那一笔还没等到确认。过 1 分钟再点一次，会从这里接着做，不会重复撤押");
          return removeAndSettle(planId, exitLp, low(r.txHash), r.receipt);
        });
      }, function (e) {
        // 已经有一份在做（别的窗口、别的设备），或者卡在钱包里的那笔后来上了链：去链上看清楚再接着做
        if (e && (e.code === "EXIT_OP_IN_PROGRESS" || e.code === "STAKE_BEHIND_BOOK") && !again) return resume(e);
        throw e;
      });
    };

    // 做到一半的：服务器去链上把专户真正发过的交易找出来，从那一步接着做
    var resume = function (why) {
      var hint = {}, ex = (typed && typed.exitTx) || low(dr.exitTx || ""), rm = (typed && typed.removeTx) || low(dr.removeTx || "");
      if (isTxh.test(ex)) hint.exitTx = ex;
      if (isTxh.test(rm)) hint.removeTx = rm;
      say("🔍 先去链上看看上次做到哪一步…", "");
      return admin("find_exit_txs", hint).then(function (f) {
        if (f.state === "settle") return settle(f.planId, f.exitTx, f.removeTx);
        if (f.state === "remove") return needVault().then(function () { return removeAndSettle(f.planId, BigInt(f.exitLp || "0"), f.exitTx); });
        if (f.state === "wait") throw new Error("⏳ 专户还有一笔在路上。等 1 分钟再点一次，会接着做，不会重复发");
        if (typed) throw new Error("链上没找到这一期的撤押交易，没有动任何东西。请核对贴的交易号");
        if (f.state === "none") { if (why) throw why; return start(true); }
        return unlock(f.planId).then(function () {
          if (f.state === "prepared") return start(true);
          throw new Error("上次那笔没有发出去（或者被你取消了），链上什么都没动。已经解锁。要是钱包里还挂着那一笔，先在钱包里取消它，再点一次从头来");
        });
      });
    };

    Promise.resolve().then(function () { return typed || exitOpOf(bt.id) || dr.planId ? resume() : start(false); }).then(function (r) {
      busy = false;
      say("🔓 " + bt.title + " " + T("已完成撤池！拆回") + " " + fmtNum(r.res.ailOut, 4) + " AiLGNS + " + fmtNum(r.res.tokBOut, p.tokDp) + " " + p.tokSym + "，已自动生成 " + r.res.payoutsCreated + " 笔待打款单，点下方一键打回即可。", "ok", r.removeTx);
      return refreshAll();
    }).catch(function (e) {
      busy = false; say(K().niceError(e), "bad"); paintBody();
      // 停下来的时候把最新状态拉回来，按钮才对得上
      return Promise.resolve(refreshAll()).catch(function () { return null; });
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
    if (!keepInVault && allActivePayDrafts().length > 0) {
      say("🚨 检测到未核销的已广播发币交易！严禁发起新打款，请先点「🔗 一键核销（绝不重发）」！", "bad");
      return;
    }
    busy = true; paintBody();
    if (keepInVault) {
      signAdminPayload("mark_paid", py.id, { payoutId: py.id, keepInVault: true })
        .then(postApi)
        .then(function (mres) {
          busy = false;
          if (mres && (mres.reconciliationRequired || (Array.isArray(mres.reconcileConflicts) && mres.reconcileConflicts.length > 0))) {
            say("⚠️ 专户自留权威记录已落盘，但检测到份额分红对账差异（reconciliationRequired），请立即人工核查账本！", "bad");
          } else {
            say("✅ " + T("已核销（原币保留在专户，可直接用于下期拼车）。"), "ok");
          }
          return refreshAll();
        })
        .catch(function (e) { busy = false; say(K().niceError(e), "bad"); paintBody(); });
      return;
    }

    // Fable B1 硬安全铁律：单笔与批量统一走 AilgnsBatchTransferV2（订单级链上永久防重 + 精确授权；未部署 V2 时回退 V1 精确授权）
    var singleSender = activeSenderOf(cfg);
    if (!singleSender.addr) {
      busy = false;
      paintBody();
      say("请先点击一键部署零托管 V2 防重批量发送合约（单笔与批量统一走订单防重通道）！", "bad");
      return;
    }
    var approvedBatchSender = singleSender.addr;
    var approvedSingleIsV2 = singleSender.isV2;
    var snapTo = low(py.to || "");
    var snapTok = low(py.tokenAddr || AILGNS);
    var snapDec = Number(py.tokenDec) || 18;
    var snapWei = py.amtWei ? BigInt(py.amtWei) : parseDec(String(py.amt || "0"), snapDec);
    var lockTok = "";
    var broadcastingEntered = false;
    var broadcasted = false;
    var lockedTok = "";
    var lockedTo = "";
    var lockedWei = 0n;
    var lockedOrderId = "";
    var singleWarnMsg = "";

    try { K().useMarket("ailgns"); } catch (e) {}
    K().ready().then(function () {
      account = low(K().account());
      if (account !== low(cfg.vault)) throw new Error(T("请先切换钱包为专户地址") + "（" + A.short(cfg.vault) + "）");
      say("🔒 " + T("正在后端锁单、查黑名单并核对专户链上流水…"), "");
      return signAdminPayload("acquire_payout_locks", "ONE-" + py.id, { payoutIds: [py.id] }).then(postApi);
    }).then(function (lres) {
      if (!lres || !lres.ok || !lres.payLockToken || !Array.isArray(lres.items) || lres.items.length !== 1) {
        throw new Error((lres && lres.error) || "单笔打款锁单核验失败");
      }
      lockTok = String(lres.payLockToken);
      var li = lres.items[0];
      lockedTok = low(lres.tokenAddr || "");
      lockedTo = low((li && li.to) || "");
      lockedWei = BigInt((li && li.amtWei) || "0");
      lockedOrderId = String((li && li.orderId) || "");
      if (li.payoutId !== py.id || lockedTok !== snapTok || Number(lres.tokenDec) !== snapDec || lockedTo !== snapTo || lockedWei !== snapWei || lockedWei !== BigInt(lres.totalWei || "0")) {
        throw new Error("🚨 单笔打款计划与后端锁单数据不符，已中止！");
      }
      // Astra B7：前后端双向严格校验 V2 通道与合约地址
      var srvChS = String(lres.channel || "").toLowerCase();
      var srvAddrS = low(lres.contractAddr || lres.batchSenderV2 || "");
      if ((approvedSingleIsV2 && (srvChS !== "v2" || srvAddrS !== approvedBatchSender || !/^0x[0-9a-fA-F]{64}$/.test(lockedOrderId))) || (!approvedSingleIsV2 && (srvChS === "v2" || (lres.batchSenderV2 && /^0x[0-9a-f]{40}$/i.test(lres.batchSenderV2))))) {
        throw new Error("🚨 前后端单笔打款通道或 V2 合约地址不一致（请刷新同步配置），已中止发币！");
      }
      if (srvAddrS && srvAddrS !== approvedBatchSender) {
        throw new Error("🚨 服务端锁单合约地址与本地计划不符，已中止！");
      }
      if (blockedInfoOf(lockedTo)) throw new Error("🚨 本地防线拦截：收款地址在黑名单中，已中止！");
      if (activeSenderOf(apiData && apiData.cfg).addr !== approvedBatchSender) {
        throw new Error("🚨 批量合约地址发生变化，已中止发币，请刷新页面核对！");
      }
      return ensurePayAllow(lockedTok, py.tokenSym, approvedBatchSender, approvedSingleIsV2, lockedWei, String(py.amt), function (m) { say(m, ""); });
    }).then(function () {
      var callData = approvedSingleIsV2
        ? encodeBatchTransferWithIds(lockedTok, [lockedOrderId], [lockedTo], [String(lockedWei)])
        : encodeBatchTransferFrom(lockedTok, [lockedTo], [String(lockedWei)]);
      return Promise.all([
        A.wallet.rpcOn("anubis", "eth_call", [{ from: account, to: approvedBatchSender, data: callData }, "latest"]).catch(function (e) { throw new Error(K().niceError(e)); }),
        A.wallet.rpcOn("anubis", "eth_estimateGas", [{ from: account, to: approvedBatchSender, data: callData }]).then(function (g) { return "0x" + (BigInt(g) * 13n / 10n).toString(16); }, function () { return null; })
      ]).then(function (sim) {
        return signAdminPayload("mark_payout_broadcast", "PB1-" + py.id, {
          payoutIds: [py.id],
          payLockToken: lockTok,
          phase: "broadcasting"
        }).then(postApi).then(function (mbRes) {
          if (!mbRes || !mbRes.ok || !Number.isInteger(mbRes.pinnedNonce)) {
            throw new Error((mbRes && mbRes.error) || "持久化广播状态或钉住 Nonce 失败");
          }
          broadcastingEntered = true;
          batchPayDrafts = batchPayDrafts.filter(function (d) { return d.lockToken !== lockTok; });
          batchPayDrafts.unshift({
            payTx: "",
            payoutIds: [py.id],
            lockToken: lockTok,
            tokenAddr: lockedTok,
            tokenSym: py.tokenSym || "AiLGNS",
            totalNum: String(py.amt || ""),
            count: 1,
            pinnedNonce: mbRes.pinnedNonce,
            state: "broadcasting",
            at: Date.now()
          });
          saveBatchPayDrafts();
          var txObj = { from: account, to: approvedBatchSender, data: callData, nonce: "0x" + Number(mbRes.pinnedNonce).toString(16) };
          if (sim[1]) txObj.gas = sim[1];
          say(T("请在钱包确认打款") + " " + py.amt + " " + py.tokenSym + " → " + A.short(lockedTo) + (approvedSingleIsV2 ? "（V2 链上订单防重）" : ("（精确授权防双付 · Nonce #" + mbRes.pinnedNonce + "）")) + "…", "");
          return A.wallets.ask(A.wallet.get(), { method: "eth_sendTransaction", params: [txObj] });
        });
      });
    }).then(function (txh) {
      if (!/^0x[0-9a-fA-F]{64}$/.test(String(txh || ""))) {
        throw new Error("未获取到合法交易哈希，但钱包可能已广播！已锁定保护禁止重发，请到账本核实后点一键核销！");
      }
      var txHash = String(txh);
      broadcasted = true;
      batchPayDrafts = batchPayDrafts.filter(function (d) { return d.lockToken !== lockTok && low(d.payTx) !== low(txHash); });
      batchPayDrafts.unshift({
        payTx: txHash,
        payoutIds: [py.id],
        lockToken: lockTok,
        tokenAddr: lockedTok,
        tokenSym: py.tokenSym || "AiLGNS",
        totalNum: String(py.amt || ""),
        count: 1,
        state: "broadcasted",
        at: Date.now()
      });
      saveBatchPayDrafts();
      say("⏳ 打款已广播（" + txHash.slice(0, 12) + "…），等待链上确认…", "");
      return signAdminPayload("mark_payout_broadcast", txHash.slice(0, 12), {
        payoutIds: [py.id],
        payLockToken: lockTok,
        phase: "broadcasted",
        payTx: txHash
      }).then(postApi).then(function (mb2) {
        if (mb2 && mb2.nonceMismatch && !approvedSingleIsV2) {
          singleWarnMsg = "⚠️ 检测到钱包忽略指定 Nonce（预期 #" + mb2.expectedPinnedNonce + "，实际 #" + mb2.verifiedTxNonce + "），本笔受精确授权保护不会双付，但请核查账本！";
        }
        return null;
      }, function () { return null; }).then(function () {
        return A.wallet.waitOn("anubis", txHash);
      }).then(function (rc) {
        var isOk = Boolean(rc && (rc.status === "0x1" || rc.status === 1 || rc.status === true));
        var isExplicitRevert = Boolean(rc && (rc.status === "0x0" || rc.status === 0 || rc.status === false));
        if (isExplicitRevert) {
          return signAdminPayload("release_payout_locks", "OREV-" + py.id, {
            payoutIds: [py.id],
            payLockToken: lockTok
          }).then(postApi).then(function (relRes) {
            if (relRes && relRes.ok && relRes.released > 0) {
              batchPayDrafts = batchPayDrafts.filter(function (d) { return low(d.payTx) !== low(txHash) && d.lockToken !== lockTok; });
              saveBatchPayDrafts();
            }
            throw new Error("该笔打款在链上执行失败（链上已证实回滚，未扣币）");
          });
        }
        if (!isOk) {
          throw new Error("⏳ 等待链上回执超时，交易可能仍在打包或已上链！已自动锁死防重发，请点「🔗 一键核销（绝不重发）」核验！");
        }
        return (standsAllow(approvedBatchSender, approvedSingleIsV2) ? Promise.resolve(0n) : K().read(lockedTok, SEL.allow + u(cfg.vault) + u(approvedBatchSender)).then(strictUint256).catch(function () { return null; })).then(function (remAllow) {
          if (remAllow === null && !singleWarnMsg) {
            singleWarnMsg = "⚠️ 链上复核授权归零返回异常，请手动检查批量合约残留授权！";
          } else if (remAllow !== null && remAllow > 0n && !singleWarnMsg) {
            singleWarnMsg = "⚠️ 检测到批量合约残留授权 " + fmtBig(remAllow, snapDec, 6) + " " + py.tokenSym + "，请检查授权额度！";
          }
          return signAdminPayload("mark_paid", py.id, { payoutId: py.id, payTx: txHash, payLockToken: lockTok }).then(postApi).then(function (mres) {
            if (!isSettlementFullyConfirmed(mres, [py.id], txHash)) {
              throw new Error((mres && mres.error) || "单笔核销未完全确认（或存在账本对账差异），已保留草稿防重发！");
            }
            if (mres && mres.nonceMismatch && !approvedSingleIsV2 && !singleWarnMsg) {
              singleWarnMsg = "⚠️ 核销检测到钱包忽略指定 Nonce，请核查账本！";
            }
            batchPayDrafts = batchPayDrafts.filter(function (d) { return low(d.payTx) !== low(txHash) && d.lockToken !== lockTok; });
            saveBatchPayDrafts();
            return txHash;
          });
        });
      });
    }).then(function (txHash) {
      busy = false;
      if (singleWarnMsg) {
        say("✅ 打款已核销，" + singleWarnMsg, "bad", txHash);
      } else {
        say("💸 " + (standsAllow(approvedBatchSender, approvedSingleIsV2) ? T("打款已上链并自动核销！") : T("打款已上链并自动核销（精确授权已归零）！")), "ok", txHash);
      }
      return refreshAll();
    }).catch(function (e) {
      if (lockTok && !broadcasted) {
        if (!broadcastingEntered) {
          signAdminPayload("release_payout_locks", "OREL-" + py.id, { payoutIds: [py.id], payLockToken: lockTok }).then(postApi).catch(function () {});
        } else if (isWalletUserReject(e)) {
          signAdminPayload("release_payout_locks", "OREJ-" + py.id, { payoutIds: [py.id], payLockToken: lockTok, userRejected: true }).then(postApi).then(function (rr) {
            if (rr && rr.ok && rr.released > 0) {
              batchPayDrafts = batchPayDrafts.filter(function (d) { return d.lockToken !== lockTok; });
              saveBatchPayDrafts();
            }
          }).catch(function () {});
        }
      }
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
    var bestApr = 0, bestApy = 0;
    var sdDef = (cfg && Number(cfg.settleEveryDays)) || 3;
    if (poolInfo) POOLS.forEach(function (p) {
      var a = sideNetApr(poolInfo.pools[p.id].apr, "ail");
      var y = sideNetApy(poolInfo.pools[p.id].apr, "ail", sdDef);
      if (a > bestApr) bestApr = a;
      if (y > bestApy) bestApy = y;
    });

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
        var nowClock = srvNow();
        var leftMs = stageTarget - nowClock;
        var urg = !exp && leftMs > 0 && leftMs < 6 * 3600e3;
        var pctScale = (!inProc && exp) ? 0 : Math.max(0.03, Math.min(1, leftMs / totalMs));
        var isLaunching = !inProc && exp;
        var allAilOnly = opensAll.length > 0 && opensAll.every(function (b) { return !!b.ailOnly; });
        var lgnsAilOnly = opensAll.some(function (b) { return b && b.poolId === "lgns" && !!b.ailOnly; });
        var cdDaysNum = Math.round((Number(btNow.countdownDays) || 2) * 10) / 10;
        var stageCls = "lm-v3-stage" + (inProc ? " proc" : isLaunching ? " launching" : exp ? " expired" : urg ? " urgent" : "");
        var liveTxt = inProc
          ? (T("1 天处理期中 · 对账 & 可申请退回"))
          : isLaunching
            ? (T("统一发车中 · 0 税加池起息"))
            : urg
              ? (allAilOnly ? T("最后冲刺 · 本期仅收 AiLGNS") : lgnsAilOnly ? T("最后冲刺 · 本期优先收 AiLGNS") : T("最后冲刺 · 即将进入处理期"))
              : allAilOnly
                ? (T("本期专收 AiLGNS") + " · " + cdDaysNum + " " + T("天倒计时"))
                : lgnsAilOnly
                  ? (T("本期优先收 AiLGNS") + " · " + cdDaysNum + " " + T("天倒计时"))
                  : (cdDaysNum + " " + T("天拼车倒计时 · 满额即配平"));
        var footLeft = inProc
          ? (T("预计") + ' <b data-nolang>' + fmtDateTime(lAt) + "</b> " + T("统一发车 · 可在「我的份额」0 Gas 申请退回"))
          : isLaunching
            ? (T("退款已清，专户正在统一 0 税加池起息"))
            : (allAilOnly || lgnsAilOnly)
              ? ('<b data-nolang>' + fmtDateTime(cAt).slice(5) + "</b> " + T("截止") + " · " + T("AiLGNS 享 50% 净收益（0 抽成）"))
              : ('<b data-nolang>' + fmtDateTime(cAt).slice(5) + "</b> " + T("截止") + " · " + T("预计") + ' <b data-nolang>' + fmtDateTime(lAt).slice(5) + "</b> " + T("发车"));
        var step1Cls = (!inProc && !isLaunching) ? "on" : "done";
        var step2Cls = inProc ? "on" : isLaunching ? "done" : "";
        var step3Cls = isLaunching ? "on" : "";
        var stepLi = function (cls, n, txt) { return '<li class="lm-v3-step ' + cls + '"' + (cls === "on" ? ' aria-current="step"' : "") + '><i class="lm-v3-step-n">' + (cls === "done" ? "✓" : n) + "</i><span>" + txt + "</span></li>"; };
        var stepsHtml = stepLi(step1Cls, 1, T("拼车收单")) + stepLi(step2Cls, 2, T("处理") + " " + pDays + T("天")) + stepLi(step3Cls, 3, T("统一发车"));
        var structKey = [btNow.id, stageTarget, totalMs, inProc ? 1 : 0, isLaunching ? 1 : 0, curLangCode()].join("|");
        var existingSt = stageWrap.querySelector(".lm-v3-stage:not(.lm-v3-skel)");
        stageWrap.hidden = false;
        if (stageWrap._lmStageKey === structKey && existingSt) {
          // 后台静默同步完成时原地更新文案与进度，绝不销毁重建 3D 翻页时钟 DOM
          existingSt.className = stageCls;
          var lvSp = existingSt.querySelector(".lm-v3-live > span");
          if (lvSp && lvSp.innerHTML !== liveTxt) lvSp.innerHTML = liveTxt;
          var stOl = existingSt.querySelector(".lm-v3-steps");
          if (stOl && stOl.innerHTML !== stepsHtml) stOl.innerHTML = stepsHtml;
          var ntEl = existingSt.querySelector(".lm-v3-note");
          if (ntEl && ntEl.innerHTML !== footLeft) ntEl.innerHTML = footLeft;
          if (!isLaunching) updateFlipStage(existingSt, nowClock);
        } else {
          stageWrap._lmStageKey = structKey;
          stageWrap.innerHTML =
            '<div class="' + stageCls + '"' + (isLaunching ? "" : (' data-lm-stage="' + stageTarget + '" data-lm-total="' + totalMs + '" data-lm-proc="' + (inProc ? "1" : "0") + '"')) + ">" +
              '<div class="lm-v3-live"><i class="lm-v3-dot"></i><span>' + liveTxt + "</span></div>" +
              (isLaunching
                ? '<b class="lm-v3-cd-n">' + T("发车中") + "</b>"
                : '<div class="tkc lm-v3-flip" role="timer" aria-live="off"><div class="tkc-g"></div></div>' +
                  '<div class="lm-v3-track"><i class="lm-v3-track-i" data-lm-tbar style="transform:scaleX(' + pctScale.toFixed(4) + ')"></i></div>') +
              '<ol class="lm-v3-steps" aria-label="' + T("本期节奏") + '">' + stepsHtml + "</ol>" +
              '<p class="lm-v3-note">' + footLeft + "</p>" +
            "</div>";
          if (!isLaunching) updateFlipStage(stageWrap.querySelector("[data-lm-stage]"), nowClock);
        }
      } else if (!isAdminRoute() && !apiData) {
        stageWrap.hidden = false;
        if (!stageWrap.querySelector(".lm-v3-skel")) {
          stageWrap._lmStageKey = "skel";
          stageWrap.innerHTML = renderHeroSkeletonHtml();
        }
      } else {
        stageWrap._lmStageKey = "";
        stageWrap.hidden = true;
        stageWrap.innerHTML = "";
      }
    }

    var k1 = document.getElementById("lm-k-apr"), k2 = document.getElementById("lm-k-bt"), k3 = document.getElementById("lm-k-dist");
    var k1s = document.getElementById("lm-k-apr-s"), k2s = document.getElementById("lm-k-bt-s"), k3s = document.getElementById("lm-k-dist-s");
    if (k1) k1.textContent = bestApy > 0 ? (bestApy.toFixed(0) + "%") : (bestApr > 0 ? (bestApr.toFixed(1) + "%") : "…");
    if (k1s) k1s.textContent = !isAdminRoute() && bestApr > 0 ? T("不复投约 " + bestApr.toFixed(0) + "%") : T("AiLGNS 复利年化");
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
        k2.textContent = qCnt2 + " " + T("笔");
        if (k2s) k2s.textContent = mAil2 > 0 ? (T("配平") + " " + fmtNum(mAil2, 2)) : T("撮合中");
      } else {
        k2.className = "";
        k2.textContent = st ? (st.openBatches + " " + T("期")) : "—";
        if (k2s) k2s.textContent = st ? (st.activeBatches + " " + T("期生息中")) : "";
      }
    }
    if (k3) {
      if (st && Number(st.totalDistributedNetAil) > 0) {
        k3.textContent = fmtNum(st.totalDistributedNetAil, 2) + " AiLGNS";
        if (k3s) k3s.textContent = T("已链上 541 分红");
      } else if (st && Number(st.activeEntries) > 0) {
        k3.textContent = st.activeEntries + " " + T("份");
        if (k3s) k3s.textContent = T("生息中 · 3天结息");
      } else {
        k3.textContent = "—";
        if (k3s) k3s.textContent = T("每 3 天 541 结息");
      }
    }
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
      ["match",  "🤝 " + T("我要拼车")],
      ["mine",   mineLbl],
      ["thanks", "🏆 " + T("感谢榜")]
    ];
    bar.className = "en-tabs lm-tabs";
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

  function paintBody(skipWire) {
    var rootEl = document.getElementById("lm-root");
    if (rootEl) rootEl.classList.toggle("lm-on-thanks", tab === "thanks");
    paintBodyInner();
    var body = document.getElementById("lm-body");
    if (body && A.fillNames) {
      try { A.fillNames(body); } catch (e) {}
    }
    if (!skipWire) wire();
  }

  function paintBodyInner() {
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
    var cfg = (apiData && apiData.cfg) || { recoupBps: 600, lockDays: 30, settleEveryDays: 3, minEntryDai: 10, vault: "", paused: false };
    var recoupPct = (cfg.recoupBps / 100).toFixed(1).replace(/\.0$/, "") + "%";

    // ===== TAB 1: 客户三币任选拼车 =====
    if (tab === "match") {
      var opens = openBatches();
      var bt = curBatch();

      if (!opens.length || !bt) {
        var previewCards = POOLS.map(function (pl) {
          var d = poolInfo && poolInfo.pools[pl.id];
          var myApy = d ? sideNetApy(d.apr, "ail", cfg.settleEveryDays || 3) : 0;
          return '<div class="en-pcard live">' +
            '<div class="en-ptop">' +
              '<span class="en-picos"><img src="icons/tokens/ailgns.png?v=1" alt=""><img src="' + pl.ico + '" alt=""></span>' +
              '<span class="en-pnm"><b>' + esc(pl.name) + '</b><em class="on">' + T("出 AiLGNS 或") + " " + pl.tokSym + " " + T("任一单币") + "</em></span>" +
              '<span class="en-papr"><b>' + (myApy > 0 ? myApy.toFixed(0) + "%" : "…") + "</b><small>" + T("复利年化") + "</small></span>" +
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
          renderThanksPreview() +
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
        var apys = allList.map(function (b) { return poolInfo && poolInfo.pools[b.poolId] ? sideNetApy(poolInfo.pools[b.poolId].apr, cSide, b.settleEveryDays || cfg.settleEveryDays || 3) : 0; }).filter(function (v) { return v > 0; });
        var minApr = apys.length ? Math.min.apply(null, apys) : 0;
        var maxApr = apys.length ? Math.max.apply(null, apys) : 0;
        var apr = bestB ? (poolInfo && poolInfo.pools[bestB.poolId] ? sideNetApy(poolInfo.pools[bestB.poolId].apr, cSide, bestB.settleEveryDays || cfg.settleEveryDays || 3) : 0) : 0;
        var queuedTokSum = 0;
        var excessTokSum = 0;
        allList.forEach(function (b) {
          if (availList.length > 0 && isBatchExpired(b)) return;
          queuedTokSum += (c.key === "ailgns" ? (b.ailQueuedNum || 0) : (b.tokBQueuedNum || 0));
          if (c.key !== "ailgns" && b.excessSide === "tokB" && (b.excessAmt || 0) > 0) excessTokSum += b.excessAmt;
        });
        var isCoinAilOnlyClosed = (c.key !== "ailgns") && hasOpen && allList.every(function (b) { return !!b.ailOnly; }) && !allList.every(function (b) { return isBatchExpired(b); });
        var isCoinLaunching = isCoinFull && !isCoinAilOnlyClosed && allList.every(function (b) { return isBatchExpired(b) && !isBatchProcessing(b); });
        return { c: c, hasOpen: hasOpen, avail: availList.length > 0, isFull: isCoinFull, isAilOnlyClosed: isCoinAilOnlyClosed, isLaunching: isCoinLaunching, apr: apr, minApr: minApr, maxApr: maxApr, queuedTokSum: queuedTokSum, excessTokSum: excessTokSum };
      });
      var openCoinCnt = coinMetaList.filter(function (x) { return x.avail; }).length;
      var coinCardsHtml = '<div class="lm-v3-coins' + (openCoinCnt === 1 ? " one" : "") + '">' + coinMetaList.map(function (cm) {
        var c = cm.c, on = selCoin === c.key, isAil = c.key === "ailgns";
        var tag = cm.avail ? ["ok", T("开放拼车")] : !cm.hasOpen ? ["", T("暂未开期")] : cm.isAilOnlyClosed ? ["warn", T("本轮暂满")] : cm.isLaunching ? ["", T("发车中")] : ["", T("已截止")];
        var apy = isAil && cm.minApr > 0 && cm.maxApr > cm.minApr + 0.5 ? cm.minApr.toFixed(0) + "~" + cm.maxApr.toFixed(0) + "%" : cm.apr > 0 ? cm.apr.toFixed(0) + "%" : "—";
        return '<button type="button" class="lm-v3-coin' + (on ? " on" : "") + (cm.avail ? " open" : "") + '" data-lmcoin="' + c.key + '" aria-pressed="' + on + '"' + (cm.avail ? "" : " disabled") + ">" +
          '<span class="lm-v3-coin-t"><img class="lm-v3-ico" src="' + c.ico + '" alt=""><span data-nobrand>' + c.sym + "</span></span>" +
          '<span class="lm-v3-tag ' + tag[0] + '">' + tag[1] + "</span>" +
          '<b class="lm-v3-coin-p" data-nolang>' + apy + "</b>" +
          '<span class="lm-v3-note">' + T("复利年化") + " · " + (isAil ? T("拿 50% · 0 抽成") : T("占 40%")) + "</span>" +
          '<span class="lm-v3-note">' + (cm.excessTokSum > 0 ? T("待配") + " " + compactTokAmt(c.sym, cm.excessTokSum) : T("全池") + " " + compactTokAmt(c.sym, cm.queuedTokSum)) + "</span></button>";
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
      var lgnsOpenBt = orderedOpens.filter(function (b) { return b && b.poolId === "lgns"; })[0] || null;
      var lgnsAilOnlyOpen = !!(lgnsOpenBt && lgnsOpenBt.ailOnly);
      var cdDaysB = Math.round((Number(bt.countdownDays) || 2) * 10) / 10;
      var mcTagCls = "lm-mc-tag" + (isLaunchingNow ? " lch" : isExp ? " full" : isUrgent ? " urgent" : "");
      var mcTagTxt = isDualAilView
        ? (inProcNow ? ("🛠️ " + T("1 天处理期 · 受理退款")) : isLaunchingNow ? ("🚀 " + T("发车中 · 正在上池")) : btAilOnlyAll ? ("🔥 " + T("本期专收 AiLGNS · 存入即配平")) : lgnsAilOnlyOpen ? ("🔥 " + T("优先收 AiLGNS · LGNS 暂满")) : (prioFirst === "glgns" ? ("⚡ " + T("优先高息 gLGNS · 自动补 LGNS")) : ("⚡ " + T("优先配 LGNS · 自动补 gLGNS"))))
        : (isAilOnlyBlk ? ("🔥 " + T("本轮暂满 · 仅收 AiLGNS")) : inProcNow ? ("🛠️ " + T("1 天处理期 · 受理退款")) : isLaunchingNow ? ("🚀 " + T("发车中 · 正在上池")) : isUrgent ? ("🔥 " + T("即将截止")) : ("⏳ " + cdDaysB + " " + T("天拼车 + 1 天处理期")));
      var mcCdCls = "lm-mc-cd" + (isLaunchingNow ? " lch" : q.expired ? " full" : isUrgent ? " urgent" : "");
      var mcCdTarget = inProcNow ? launchAtNow : closeAt;
      var mcCdHtml = isLaunchingNow
        ? ('<b class="' + mcCdCls + '">🚀 ' + T("发车中") + "</b>")
        : ('<b class="' + mcCdCls + '">' + (inProcNow ? "🛠️ " : q.expired ? "⏰ " : "🔥 ") + '<span data-lm-cd="' + mcCdTarget + '"' + (q.expired && !inProcNow ? "" : " data-nolang") + ">" + fmtCountdown(leftMs) + "</span></b>");
      var lgnsExcessHtml = "";
      if (lgnsOpenBt && lgnsOpenBt.excessSide === "tokB" && (lgnsOpenBt.excessAmt || 0) > 0 && !(isBatchExpired(lgnsOpenBt) && !isBatchProcessing(lgnsOpenBt))) {
        var lRecAil = Number(lgnsOpenBt.ailQueuedNum) || 0;
        var lMatLgns = Number(lgnsOpenBt.matchableTokBNum) || 0;
        var lRemLgns = Number(lgnsOpenBt.excessAmt) || 0;
        var lNeedAil = Math.max(0, (Number(lgnsOpenBt.tokBQueuedAilEq) || 0) - (Number(lgnsOpenBt.matchableAilEq) || 0));
        lgnsExcessHtml = '<div class="lm-v3-line"><span>' + T("LGNS 还有") + " <b>" + compactTokAmt("LGNS", lRemLgns) + "</b> " + T("没配上") + "，" + T("约缺") + " " + fmtNum(lNeedAil, 1) + " AiLGNS。" + T("不想等，可以 0 Gas 退回。") +
          '</span><button type="button" class="lm-v3-lk" data-lmgomine="1">' + T("去退回") + " ›</button></div>";
      }
      var mtRow = function (ico, name, pct, got, side, warn) {
        return '<div class="lm-v3-mt-r"><div class="lm-v3-mt-t"><img class="lm-v3-ico" src="' + ico + '" alt=""><span>' + name + '</span><span class="lm-v3-mt-x' + (warn ? " warn" : "") + '">' + side + "</span></div>" +
          '<span class="lm-v3-bar"><i class="lm-v3-bar-i" style="width:' + (Number(pct) || 0) + '%"></i></span><p class="lm-v3-note">' + got + "</p></div>";
      };
      var gapTxt = function (n) { return T("约缺") + " " + fmtNum(n, n >= 10 ? 1 : 2) + " AiLGNS"; };
      var mtRows;
      if (isDualAilView) {
        mtRows = orderedOpens.slice(0, 2).map(function (ob) {
          var op = POOL_MAP[ob.poolId], eq = Number(ob.tokBQueuedAilEq) || 0, got = Number(ob.matchableAilEq) || 0, need = isBatchExpired(ob) ? 0 : batchRemainAilNeed(ob);
          return mtRow(op ? op.ico : "", ob.poolId === "lgns" ? T("LGNS 池") : T("gLGNS 池"), eq > 0 ? Math.min(100, Math.round(got / eq * 100)) : 0,
            T("已配平") + " <b>" + fmtNum(got, 2) + " AiLGNS</b> · " + T("共拼") + " " + compactTokAmt(ob.tokBSym, ob.tokBQueuedNum || 0),
            need > 0.001 ? gapTxt(need) : got > 0 ? T("当前已配满") : T("撮合中"), need > 0.001);
        }).join("");
      } else {
        var needA = isBatchExpired(bt) ? 0 : batchRemainAilNeed(bt), ex = Number(bt.excessAmt) || 0, okTxt = Number(bt.matchableAilEq) > 0 ? T("当前已配满") : T("撮合中");
        mtRows = mtRow("icons/tokens/ailgns.png?v=1", "AiLGNS", bt.ailFillPct, T("全池已拼") + " <b>" + fmtNum(bt.ailQueuedNum || 0, 2) + " AiLGNS</b>", needA > 0.001 ? gapTxt(needA) : okTxt, needA > 0.001) +
          mtRow(p ? p.ico : "", esc(bt.tokBSym), bt.tokBFillPct, T("全池已拼") + " <b>" + compactTokAmt(bt.tokBSym, bt.tokBQueuedNum || 0) + "</b>",
            bt.excessSide === "tokB" && ex > 0 ? T("剩余未配") + " " + compactTokAmt(bt.tokBSym, ex) : bt.excessSide === "ail" && ex > 0 ? gapTxt(ex) + " " + T("等值") : okTxt, Boolean(bt.excessSide) && ex > 0);
      }
      var matchCardHtml = '<div class="lm-v3-mt">' +
        '<div class="lm-v3-h"><b class="lm-v3-h-t">' + (isDualAilView ? T("AiLGNS 智能自动配池") : esc(p ? p.name : bt.poolName)) + '</b><span class="lm-v3-tag ' + (isExp ? "" : isUrgent ? "warn" : "ok") + '">' + mcTagTxt + "</span></div>" +
        '<div class="lm-v3-mt-g">' + mtRows + "</div>" + (isDualAilView || bt.poolId === "lgns" ? lgnsExcessHtml : "") +
        '<p class="lm-v3-note">' + cdDaysB + " " + T("天拼车 + 1 天处理期（发车前可申请退款）") + " · " + T("锁") + " " + bt.lockDays + " " + T("天自动续期") + " · " + T("分红默认满 0.005 AiLGNS 自动 0 Gas 复投（可随时在「我的份额」关闭改为手动领）") + "</p></div>";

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
      var availAilEst = selCoin === "ailgns" ? availBatchesForCoin("ailgns") : [];
      var ailPlan = (selCoin === "ailgns" && availAilEst.length > 1 && amtAilEq > 0 && sideDai > 0)
        ? planAilYield(amtAilEq, sideDai, availAilEst, ailPx, lockDaysNow, settleDaysNow)
        : null;
      var useDualPlan = Boolean(ailPlan && ailPlan.ready);
      var estNetApr = useDualPlan ? ailPlan.effNetApr : netApr;
      var estLockDays = useDualPlan ? ailPlan.effLockDays : lockDaysNow;
      var estSettleDays = useDualPlan ? ailPlan.effSettleDays : settleDaysNow;
      var estEvery3Ail = useDualPlan ? ailPlan.every3Ail : every3Ail;
      var estFullLockAil = useDualPlan ? ailPlan.fullLockAil : fullLockAil;
      var estFullLockDai = useDualPlan ? ailPlan.fullLockDai : fullLockDai;
      var estYrDai = useDualPlan ? ailPlan.yrDai : (sideDai > 0 && netApr > 0 ? (sideDai * (netApr / 100)) : 0);
      var estYrAil = useDualPlan ? ailPlan.yrAil : (ailPx > 0 ? estYrDai / ailPx : 0);
      var estYrCompPct = useDualPlan ? ailPlan.effCompPct : compoundPct(netApr, 365, settleDaysNow);
      var estYrCompDai = sideDai > 0 && estYrCompPct > 0 ? (sideDai * (estYrCompPct / 100)) : estYrDai;
      var estYrCompAil = ailPx > 0 ? estYrCompDai / ailPx : estYrAil;
      var minCompPct = (useDualPlan && ailPlan.mode === "range") ? compoundPct(ailPlan.minApr, 365, (ailPlan.minRow && ailPlan.minRow.settleDays) || settleDaysNow) : 0;
      var maxCompPct = (useDualPlan && ailPlan.mode === "range") ? compoundPct(ailPlan.maxApr, 365, (ailPlan.maxRow && ailPlan.maxRow.settleDays) || settleDaysNow) : 0;
      var minYrCompAil = (useDualPlan && ailPlan.mode === "range" && ailPx > 0) ? (sideDai * (minCompPct / 100) / ailPx) : 0;
      var maxYrCompAil = (useDualPlan && ailPlan.mode === "range" && ailPx > 0) ? (sideDai * (maxCompPct / 100) / ailPx) : 0;

      var rg = useDualPlan && ailPlan.mode === "range";
      var routeTxt = !useDualPlan ? "" : rg
        ? T("两个池子现在都没有缺口，先排队，新进来的对手币按先后配给你，所以下面是一个范围。")
        : !ailPlan.parts.length ? "" : T("预计配到") + " " + ailPlan.parts.map(function (pt) { return "<b>" + fmtAilEst(pt.amtAil) + " AiLGNS</b> → " + esc(pt.poolName); }).join("，") +
          (ailPlan.unmatchedAil > 0 ? "；" + T("另有") + " <b>" + fmtAilEst(ailPlan.unmatchedAil) + " AiLGNS</b> " + T("要等新的对手币，先按收益低的池子算") : "") + "。";
      var y = {
        side: selSide, sym: sm.sym, px: ailPx, cost: recoupPct, lock: estLockDays, settle: estSettleDays,
        per:  rg ? [ailPlan.minEvery3Ail, ailPlan.maxEvery3Ail] : estEvery3Ail,
        full: rg ? [ailPlan.minFullLockAil, ailPlan.maxFullLockAil] : estFullLockAil,
        yr:   rg ? [ailPlan.minYrAil, ailPlan.maxYrAil] : estYrAil,
        yc:   rg ? [minYrCompAil, maxYrCompAil] : estYrCompAil,
        apr:  rg ? [ailPlan.minApr, ailPlan.maxApr] : estNetApr,
        apy:  rg ? [minCompPct, maxCompPct] : estYrCompPct
      };
      y.k2 = T("满 " + y.lock + " 天约到手") + " · " + T("共 " + Math.max(1, Math.round(y.lock / y.settle)) + " 次");
      y.hd = T("到期不撤，续满 1 年，两种拿法");
      y.head = '<p class="lm-v3-note">' + T("按投入") + " <b>" + esc(amtStr) + " " + sm.sym + "</b> " + T("估算，约") + ' <b data-nolang>' + fmtUsdEst(sideDai) + "</b>。" + routeTxt + T("按今天的产出算，会变。") + "</p>";
      y.why = yieldWhy(y);
      var calcHtml = !isExp && !isOverQuota && amtW > 0n && sideDai > 0 && (rg ? y.apr[1] : y.apr) > 0 ? yieldCard(y) : "";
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

      var pctBtn = function (k, txt) { return '<button type="button" class="lm-v3-pct" data-lmpct="' + k + '"' + (isExp ? " disabled" : "") + ">" + txt + "</button>"; };
      body.innerHTML =
        myRfTip1 +
        vHead(T("选币种"), T("单币参与")) +
        coinCardsHtml +
        matchCardHtml +
        boostTip1 +
        vHead(T("投入数量"), (isLaunchingNow ? T("发车中") : isExp ? T("已截止") : T("不限额度")) + (account ? " · " + T("余额") + ' <b data-nolang>' + fmtBig(curBal, sm.dec, sm.dp) + "</b>" : "")) +
        '<label class="lm-v3-inp' + (isExp ? " off" : "") + '">' +
          '<input id="lm-amt" type="text" inputmode="decimal" autocomplete="off" aria-label="' + T("投入数量") + '" placeholder="' + esc(phTxt) + '" value="' + esc(isExp ? "" : amtStr) + '"' + (isExp ? " disabled" : "") + ">" +
          '<span class="lm-v3-unit">' + sm.sym + "</span>" +
        "</label>" +
        '<div class="lm-v3-pcts">' + pctBtn(25, "25%") + pctBtn(50, "50%") + pctBtn(75, "75%") + pctBtn(100, T("全部")) + "</div>" +
        overTipHtml +
        lowBalTip +
        calcHtml +
        verifyHtml +
        '<button type="button" class="en-go lm-v3-go" id="lm-join"' + (busy || !canSubmit ? " disabled" : "") + ">" + btnTxt + "</button>" +
        renderThanksPreview() +
        renderSettleList();
      return;
    }

    // ===== TAB 3: 🏆 AiLGNS 感谢排行榜 =====
    if (tab === "thanks") {
      body.innerHTML = renderThanksBoard();
      return;
    }

    // ===== TAB 2: 我的份额 & 收益 =====
    if (tab === "mine") {
      if (!account) {
        body.innerHTML = '<div class="en-empty"><p>' + T("连接钱包查看你的拼车份额、每 3 天分红与到期续期/撤出") + '</p><button type="button" class="en-go" id="lm-conn2">' + T("连接钱包查看") + "</button></div>";
        return;
      }
      if (!personalLoaded) {
        body.innerHTML = personalSyncFailed
          ? '<div class="en-empty"><p>' + T("个人份额同步超时，链上资产不受影响。") + '</p><button type="button" class="en-go" id="lm-retry-mine">🔄 ' + T("重新同步我的份额") + "</button></div>"
          : '<div class="en-loading">⏳ ' + T("正在同步你的个人份额与分红记录…") + "</div>";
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
      var estHeroHtml = !liveCount ? "" :
        '<div class="lm-v3-seg" role="group" aria-label="' + T("预计周期") + '">' + [[30, "30 天"], [90, "90 天"], [180, "180 天"], [365, "1 年"]].map(function (it) {
          return '<button type="button" class="lm-v3-seg-b' + (estDays === it[0] ? " on" : "") + '" data-lmhd="' + it[0] + '" aria-pressed="' + (estDays === it[0]) + '">' + T(it[1]) + "</button>";
        }).join("") + "</div>" +
        (!anyReady ? '<div class="en-loading">' + T("读取官方实时年化中…") + "</div>" : yieldCard({
          px: totSettleAil > 0 ? totSettleDai / totSettleAil : 0, settle: settleD, per: totSettleAil, full: totHorizonAil, k2: hTitle,
          yr: totHorizonAil, yc: totCompAil, hd: T("同样这段时间，两种拿法"),
          head: '<p class="lm-v3-note">' + T("在投") + " " + liveCount + " " + T("笔") + "，" + T("本金约") + ' <b data-nolang>' + fmtUsdEst(totPrincipalDai) + "</b> ≈ " + fmtAilEst(totPrincipalAil) + " AiLGNS</p>",
          why: '<p class="lm-v3-note">' + T("按今天的产出估算，会变；排队中的份额发车后才开始算。满 30 天不撤就自动续期，撤出时官方会扣 5% 的 LP。") + "</p>"
        }));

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
      // 2026-12-24：平台已全面放行 EIP-7702 智能钱包，不再在客户页展示 EIP-7702 拦截/自担横幅（保留 myBlkBanner 被盗冻结保护）
      var my7702Banner = "";
      var myAr = (apiData && apiData.myAutoReinvest) || { ok: true, enabled: true, explicit: false, minAil: 0.005 };
      var arOn = myAr.enabled !== false;
      var arBarHtml = myAr.ok === false
        ? '<div class="lm-ar-bar warn"><div class="lm-ar-info"><b>⚠️ ' + T("自动复投偏好读取超时") + '</b><p>' + T("暂时无法确认当前自动复投设置，请稍后刷新页面查看。") + "</p></div></div>"
        : arOn
          ? '<div class="lm-ar-bar on">' +
              '<div class="lm-ar-info">' +
                '<div class="lm-ar-hd"><b>🔁 ' + T("自动复投：已开启") + '</b><span class="lm-ar-pill on">' + (myAr.explicit ? T("已手动开启") : T("全员默认")) + "</span></div>" +
                '<p>' + T("每次 541 分账后，可领分红满 0.005 AiLGNS 将自动 0 Gas 复投进拼车排队滚雪球（不足 0.005 先留在余额累加；发车前随时可 0 Gas 申请退回）。") + "</p>" +
              "</div>" +
              (!myBlk ? '<button type="button" class="lm-mini-btn lm-ar-btn" id="lm-ar-toggle" data-ar-next="0"' + (busy ? " disabled" : "") + '>⏸️ ' + T("关闭自动复投（改为手动领取）") + "</button>" : "") +
            "</div>"
          : '<div class="lm-ar-bar off">' +
              '<div class="lm-ar-info">' +
                '<div class="lm-ar-hd"><b>⏸️ ' + T("自动复投：已关闭") + '</b><span class="lm-ar-pill off">' + T("手动领取模式") + "</span></div>" +
                '<p>' + T("每次 541 分账分红都会留在你的「可领取」余额里，不会自动复投，随时可点击下方手动领到钱包或手动一键复投。") + "</p>" +
              "</div>" +
              (!myBlk ? '<button type="button" class="lm-mini-btn hi lm-ar-btn" id="lm-ar-toggle" data-ar-next="1"' + (busy ? " disabled" : "") + '>🔁 ' + T("恢复自动复投（满 0.005 自动复投）") + "</button>" : "") +
            "</div>";
      var canReinvest = !myBlk && openBatches().some(function (b) { return !isBatchExpired(b); }) && sm2.claimableAil >= 0.001;
      var sumHtml =
        '<div class="lm-v3-cells three tint">' +
          vCell(T("可领取"), fmtNum(sm2.claimableAil, 6), "AiLGNS" + (sm2.reqLockedAil > 0 ? " · " + T("待打款") + " " + fmtNum(sm2.reqLockedAil, 4) : ""), "ok") +
          vCell(T("累计 541 分红"), fmtNum(sm2.earnedAil, 6), "AiLGNS") +
          vCell(T("已打款到钱包"), fmtNum(sm2.paidAil, 6), "AiLGNS") +
        "</div>" +
        arBarHtml +
        (sm2.claimableAil > 0
          ? (myBlk
              ? '<p class="lm-m-note bad lm-mt8">🔒 ' + T("防盗冻结保护中：暂不可自助领取或复投分红，真实失主请提交工单核实。") + "</p>"
              : '<div class="lm-claim-acts">' +
                  (canReinvest ? '<button type="button" class="en-go sub" id="lm-reinvest-me"' + (busy ? " disabled" : "") + '>🔁 ' + T("0 Gas 一键复投拼车") + "（" + fmtNum(sm2.claimableAil, 4) + " AiLGNS）</button>" : "") +
                  '<button type="button" class="en-go' + (canReinvest ? " ghost-btn" : " sub") + '" id="lm-claim-me"' + (busy ? " disabled" : "") + '>💸 ' + T("申请领取到钱包") + "（" + fmtNum(sm2.claimableAil, 4) + " AiLGNS）</button>" +
                "</div>")
          : '<p class="muted en-sm">' + T("每 3 天统一结算后，你的 541 分红会累加到这里；开启自动复投满 0.005 AiLGNS 自动 0 Gas 入池，关闭后随时可手动领到钱包。") + "</p>");

      var posHtml = estList.length ? estList.map(function (item) {
        var en = item.en, bt = item.bt, es = item.est;
        var unlocked = bt.unlockAt > 0 && now >= bt.unlockAt;
        var unlockCell = bt.unlockAt
          ? fmtDay(bt.unlockAt) + (unlocked ? (" (" + T("已到期") + ")") : (" (" + T("还剩 " + Math.ceil(es.remDays) + " 天") + ")"))
          : T("待倒计时发车起算");
        var nextSettleCell = (bt.nextSettleAt && bt.status === "active")
          ? fmtDay(bt.nextSettleAt)
          : (en.status === "queued" ? T("发车后每 " + es.settleDays + " 天") : "—");
        var isReinvTx = Boolean(en.reinvested || en.reinvestId || (en.depositTx && String(en.depositTx).indexOf("reinvest-") === 0));
        var srcTxHtml = isReinvTx
          ? ('<span>🔁 ' + (en.autoReinvested ? T("默认自动复投") : T("分红复投")) + "</span>")
          : (en.depositTx && en.depositTx !== "vault-balance" ? '<a href="#/scan/' + esc(en.depositTx) + '">' + T("入场转账") + "</a>" : '<span>' + T("专户直投") + "</span>");
        var vTag = function (t) { return '<span class="lm-v3-tag">' + t + "</span>"; };
        return '<div class="lm-v3-pos">' +
          '<div class="lm-v3-pos-h"><b class="lm-v3-h-t">' + esc(batchLabel(bt)) + " · " + T("出") + " " + esc(en.tokenSym) + "</b>" +
            (en.autoReinvested ? vTag(T("自动复投")) : (isReinvTx ? vTag(T("分红复投")) : "")) + (en.status === "queued" && en.side === "ail" ? vTag(T("自动配池")) : "") + (en.rolledFrom ? vTag(T("上期顺延队首")) : "") + (en.directTransfer ? vTag(T("链上自动同步")) : "") + statusTag(en.status) + "</div>" +
          queueCard(en, bt) + yieldStrip(es) +
          '<div class="lm-v3-cells">' +
            vCell(T("投入单币"), esc(en.amtNum) + " " + esc(en.tokenSym), es.principalDai > 0 ? "≈ " + fmtUsdEst(es.principalDai) : "") +
            vCell(T("已累计分红"), fmtNum(en.earnedAil, 6) + " AiLGNS", es.earnedDai > 0 ? "≈ " + fmtUsdEst(es.earnedDai) : "", "hi") +
            vCell(T("满 " + es.lockDays + " 天解锁日"), unlockCell) +
            vCell(T("下次结算日"), nextSettleCell) + "</div>" +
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
                  : (en.side === "tokB" && bt && bt.poolId === "lgns" && bt.excessSide === "tokB" && (bt.excessAmt || 0) > 0)
                    ? '<div class="lm-renew-bar warn"><span>↩️ ' + T("本期 LGNS 剩余未配") + " <b>" + compactTokAmt("LGNS", bt.excessAmt) + "</b>，" + T("不想等顺延可 0 Gas 免费申请原路退回") + '</span><button type="button" class="lm-mini-btn hi" data-reqrefund="' + esc(en.id) + '"' + (busy ? " disabled" : "") + '>↩️ ' + T("申请退回 LGNS") + "</button></div>"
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
                    ? '<span class="ok">✅ ' + (py.autoReinvest ? T("已自动复投进拼车") : T("已复投进拼车")) + "</span>"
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

      var myQueuedLgns = myE.filter(function (e) {
        if (!e || e.status !== "queued" || e.side !== "tokB" || e.depositTx === "vault-balance") return false;
        var bti = bMap[e.batchId];
        return bti && bti.status === "open" && bti.poolId === "lgns" && bti.excessSide === "tokB" && (bti.excessAmt || 0) > 0 && !(isBatchExpired(bti) && !isBatchProcessing(bti));
      });
      var myLgnsRfGuide = "";
      if (myQueuedLgns.length && !myBlk) {
        var lgnsB0 = bMap[myQueuedLgns[0].batchId] || {};
        var myQLgnsSum = myQueuedLgns.reduce(function (s, e) { return s + (Number(e.amtNum) || 0); }, 0);
        myLgnsRfGuide =
          '<div class="lm-lgns-rf-guide">' +
            '<div class="lm-lrg-hd"><b>↩️ ' + T("本期优先收 AiLGNS · 多余 LGNS 可继续 0 Gas 申请退回") + "</b></div>" +
            '<p>' + T("当前 LGNS 池已收") + " <b>" + fmtNum(lgnsB0.ailQueuedNum || 0, 2) + " AiLGNS</b>（" + T("已配") + " " + compactTokAmt("LGNS", lgnsB0.matchableTokBNum || 0) + "），" + T("仍剩余未配") + ' <b class="warn">' + compactTokAmt("LGNS", lgnsB0.excessAmt || 0) + "</b>。" + T("你当前有") + " <b>" + myQueuedLgns.length + " " + T("笔") + "（" + compactTokAmt("LGNS", myQLgnsSum) + "）</b> " + T("排队中。") + "</p>" +
            '<small>' + T("未配满的 LGNS 会按先到先得自动顺延下期；如暂时不想继续等待，可直接点下方份额上的「↩️ 申请退回 LGNS」（0 Gas 免费签名、不扣手续费），系统立即移出发车池并在处理期原路退回钱包。") + "</small>" +
          "</div>";
      }

      body.innerHTML =
        myBlkBanner +
        my7702Banner +
        estHeroHtml +
        myRfBanner +
        '<div class="en-sec-h"><b>💰 ' + T("我的 541 分红收益") + "</b></div>" + sumHtml +
        '<div class="en-sec-h en-mt"><b>📋 ' + T("我的拼车份额（") + myE.length + '）</b><button type="button" class="lm-mini-btn" id="lm-sync-me"' + (busy ? " disabled" : "") + '>🔄 ' + (busy ? T("同步中…") : T("链上同步我的转账")) + "</button></div>" + myLgnsRfGuide + boostTip2 + posHtml + payHtml;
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
        '<details class="lm-fold"><summary>⚙️ ' + T("高级规则（默认 6% 涡轮成本 · 锁 30 天 · 每 3 天结息）") + "</summary>" +
          '<div class="lm-fgrid lm-adv">' +
            '<div class="lm-frow3">' +
              '<label><span>' + T("涡轮成本 %") + '</span><input id="lm-cfg-recoup" type="text" inputmode="decimal" value="' + esc((cfg.recoupBps / 100).toFixed(2).replace(/0+$/, "").replace(/\.$/, "")) + '"></label>' +
              '<label><span>' + T("最少锁(天)") + '</span><input id="lm-cfg-lock" type="text" inputmode="numeric" value="' + esc(cfg.lockDays || 30) + '"></label>' +
              '<label><span>' + T("几日一结") + '</span><input id="lm-cfg-settle" type="text" inputmode="numeric" value="' + esc(cfg.settleEveryDays || 3) + '"></label>' +
            "</div>" +
            '<label><span>' + T("自动撮合优先顺序") + '</span><select id="lm-cfg-prio"><option value="lgns_first"' + (cfg.matchPriority !== "apr_first" ? " selected" : "") + '>优先配对 LGNS → 余量配 gLGNS（当前热门）</option><option value="apr_first"' + (cfg.matchPriority === "apr_first" ? " selected" : "") + '>优先配对高息 gLGNS → 余量配 LGNS</option></select></label>' +
            '<label class="lm-chk"><input id="lm-cfg-automatch" type="checkbox"' + (cfg.autoMatchVault === true ? " checked" : "") + '><span>' + T("自动用专户空闲 AiLGNS 匹配新客户单（不推荐开启，会锁住涡轮周转币）") + "</span></label>" +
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
    var activeRfDraftsTop = allActiveRfDrafts();
    var batchDraftTopHtml = renderRfDraftBoxHtml(activeRfDraftsTop);
    var pendRefundCard = (pendRefunds.length || activeRfDraftsTop.length)
      ? '<div class="en-pos lm-mt8">' +
          '<div class="en-pos-h"><b>↩️ ' + T("无争议待退回清单（可直接批量退）") + '</b><div class="lm-rf-btns">' +
            (blkRfCnt > 0 ? ('<span class="lm-st bad">🛡️ ' + T("已拦截") + " " + blkRfCnt + " " + T("笔被盗地址") + "</span>") : "") +
            '<span class="lm-st ok">' + pendRefunds.length + " " + T("笔可退") + "</span>" +
            (pendRefunds.length ? ('<button type="button" class="lm-mini-btn hi" id="lm-op-batchrf"' + (busy ? " disabled" : "") + '>⚡ ' + T("一键批量核验并退款") + "（" + pendRefunds.length + " 笔）</button>") : "") +
          "</div></div>" +
          '<div class="en-pos-sub">' + T("仅包含无争议订单（争议暂缓区订单已自动隔离不混入）。点右上角「⚡ 一键批量核验并退款」可按币种打包退回，每行也可随时点「⏸ 标争议」移入暂缓区。") + "</div>" +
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
      var vfillMapNow = loadVfillOpsMap();
      var pendVfForBt = Object.keys(vfillMapNow).map(function (k) { return vfillMapNow[k]; }).filter(function (v) { return v && v.batchId === bt.id && (!cfg.vault || !v.vault || low(v.vault) === low(cfg.vault)); });
      var pendVfHtml = pendVfForBt.length
        ? '<div class="lm-launch-prev warn lm-mt8">' + pendVfForBt.map(function (pv) {
            return '<div>⏳ ' + T("未确认专户计入") + ' <b>' + esc(pv.amt) + ' AiLGNS</b>（单号 ' + esc(pv.opId) + ' · ' + T("重填同额将自动幂等重试防双计") + '） <button type="button" class="lm-mini-btn" data-vfillclr="' + esc(pv.key) + '">' + T("清旧单号新建") + "</button></div>";
          }).join("") + "</div>"
        : "";
      var fillBar = ((freeAil > 0.0001)
        ? '<div class="lm-topup lm-mt8">' +
            '<input id="lm-vfill-' + esc(bt.id) + '" type="text" inputmode="decimal" value="' + esc(suggestAil > 0 ? suggestAil.toFixed(4).replace(/\.?0+$/, "") : "") + '" placeholder="专户余 ' + fmtNum(freeAil, 4) + ' AiLGNS">' +
            '<button type="button" class="lm-mini-btn" data-vfill="' + esc(bt.id) + '">🏦 ' + T("用专户 AiLGNS 计入左端") + "</button>" +
          "</div>"
        : "") + pendVfHtml;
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
        (bt.readyToLaunch || bt.launchPlanStatus === "executing"
          ? (function () {
              var ldB = loadLaunchDraft(bt.id) || {};
              var canAbortL = bt.launchPlanStatus === "executing" && !bt.pendingStakeTx && !ldB.stakeTx;
              return (canAbortL
                ? ('<div class="lm-act-row lm-mt8"><button type="button" class="lm-mini-btn hi" data-opabortl="' + esc(bt.id) + '" data-planid="' + esc(bt.launchPlanId || "") + '"' + (busy ? " disabled" : "") + '>🔓 ' + T("查链确认未发出/已回滚并解锁发车") + "</button></div>" +
                   '<details class="lm-fold lm-mt8"><summary>🧾 ' + T("若期间专户另有交易或首笔回滚：点此填 proofTxs 实证解锁") + "</summary>" +
                     '<div class="lm-manual-st lm-mt8"><input id="lm-abp-l-' + esc(bt.id) + '" type="text" placeholder="可选：逗号分隔的期间交易或回滚哈希 0x..." value="' + esc(ldB.addLpTx || bt.pendingAddLpTx || "") + '"><button type="button" class="lm-mini-btn hi" data-opabortl="' + esc(bt.id) + '" data-planid="' + esc(bt.launchPlanId || "") + '" data-proofid="lm-abp-l-' + esc(bt.id) + '"' + (busy ? " disabled" : "") + '>' + T("带哈希实证解锁") + "</button></div>" +
                   "</details>")
                : "") +
                '<details class="lm-fold lm-mt8"><summary>🔧 ' + T("若已在官方页手动加池并质押：点此贴加池 + 质押双交易号核验起息") + "</summary>" +
                '<div class="lm-manual-st lm-mt8"><input id="lm-mla-' + esc(bt.id) + '" type="text" placeholder="1. 加池交易号 addLpTx (0x...)" value="' + esc(ldB.addLpTx || bt.pendingAddLpTx || "") + '"><input id="lm-ml-' + esc(bt.id) + '" type="text" placeholder="2. 官方 Gauge 质押交易号 stakeTx (0x...)" value="' + esc(ldB.stakeTx || bt.pendingStakeTx || "") + '"><button type="button" class="lm-mini-btn" data-opml="' + esc(bt.id) + '">' + T("双回执核验起息") + "</button></div>" +
              "</details>";
            })()
          : "") +
      "</div>";
    }).join("");

    var batchMgmtCard =
      '<div class="lm-adm-sec">' +
        '<div class="en-sec-h"><b>🚗 ' + T("期次管理（2 天倒计时 + 1 天处理期 · 3 天一期）") + '</b><div class="lm-vh-r"><button type="button" class="lm-mini-btn" id="lm-auto-match"' + (busy ? " disabled" : "") + ">⚡ 一键跨池自动撮合</button><button type=\"button\" class=\"lm-mini-btn\" id=\"lm-tog-create\">" + (showCreate ? "收起" : "➕ 开新一期") + "</button></div></div>" +
        pendRefundCard + createForm + openBatchCards +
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
        '<button type="button" class="en-go sub" id="lm-op-claimall"' + (busy ? " disabled" : "") + '>🌾 ' + T("一键领取双池排放") + " (" + fmtNum(pendTotal, 4) + " AiLGNS)</button>" +
        (vc.pendGlgns > 0 && vc.pendLgns > 0 ? '<button type="button" class="lm-mini-btn" data-opclaim="glgns"' + (busy ? " disabled" : "") + '>仅领 gLGNS</button><button type="button" class="lm-mini-btn" data-opclaim="lgns"' + (busy ? " disabled" : "") + '>仅领 LGNS</button>' : "") +
      "</div>";
    } else if (vaultLocks && vaultLocks.lockedCount > 0) {
      smartBtn = '<p class="muted en-sm">⏳ ' + T("涡轮锁仓中") + "（" + fmtBig(vaultLocks.lockedAmt, 18, 5) + " AiLGNS）" + (vaultLocks.nextUnlockAt ? (' · 剩余 <b data-lm-cd="' + vaultLocks.nextUnlockAt + '" data-cd-done="已到期，请刷新" data-nolang>' + fmtCountdown(vaultLocks.nextUnlockAt - Date.now()) + "</b>（到期自动发通知）") : T("，满 24h 后自动出现「一键 541 分账」按钮。")) + "</p>";
    } else {
      smartBtn = '<p class="muted en-sm">' + T("发车生息后，每 3 天来点这里 1 次即可完成收割、涡轮与 541 分账。") + "</p>";
    }

    // Astra R10 W2：拆池恢复区独立纳入全部在途 activeExitOps（即使全额退出阶段 2 已将期次标为 closed，刷新后依然可见手工/续跑恢复入口！）
    var srvExitOpsList = (apiData && Array.isArray(apiData.activeExitOps)) ? apiData.activeExitOps : [];
    var allBatchesForEx = batches();
    var exitBatchMap = {};
    var exitBatches = [];
    activeBatches().forEach(function (b) {
      if ((b.exitReqCount > 0 && b.exitPlan) || srvExitOpsList.some(function (op) { return op && op.batchId === b.id; })) {
        exitBatchMap[b.id] = true;
        exitBatches.push(b);
      }
    });
    srvExitOpsList.forEach(function (op) {
      if (!op || !op.batchId || exitBatchMap[op.batchId]) return;
      var foundBt = allBatchesForEx.find(function (x) { return x && x.id === op.batchId; });
      exitBatchMap[op.batchId] = true;
      exitBatches.push(foundBt || { id: op.batchId, poolId: op.poolId || "glgns", title: op.batchId, status: "closed", exitReqCount: (op.exitEntryIds && op.exitEntryIds.length) || 0 });
    });
    var exitSection = exitBatches.length
      ? '<div class="lm-mt8" id="lm-exit-sec">' + exitBatches.map(function (bt) {
          var exOpB = srvExitOpsList.find(function (op) { return op && op.batchId === bt.id; }) || null;
          var drLoc = loadExitDraft(bt.id), drExB = (drLoc && exOpB && drLoc.planId === exOpB.planId) ? drLoc : {};
          var exHalf = Boolean(exOpB && exOpB.status !== "prepared"), exAlso = !exHalf && bt.exitPlan && bt.exitPlan.also;
          var canAbortE = Boolean(exOpB && exOpB.status === "executing" && !exOpB.removeTx && !drExB.removeTx);
          var exPctTxt = (bt.exitPlan && bt.exitPlan.exitPct) ? (bt.exitPlan.exitPct + "% LP") : "LP";
          return '<div class="en-pos">' +
            '<div class="en-pos-h"><b>🔓 ' + esc(batchLabel(bt)) + " · " + T("本轮到期撤出") + '</b><span class="lm-st warn">' + (exHalf ? "做到一半" : (bt.exitReqCount + " " + T("人申请"))) + "</span></div>" +
            (exHalf ? '<div class="en-pos-sub">⚠️ 这一期上次没做完。点下面的按钮，会先去链上看做到哪一步，再接着做，不会重复发。</div>'
              : bt.exitPlan ? ('<div class="en-pos-sub">' + T("本次仅撤出池子的") + " <b>" + exPctTxt + "</b>，" + (bt.exitPlan.fullExit ? T("本期全员撤清") : "其余的继续留在池子里") + "</div>" +
                (exAlso ? '<div class="en-pos-sub">两种币要一起拆：' + esc(exAlso.sym) + " 这边没申请的 " + exAlso.n + " 份，本金会跟着退回约 " + exAlso.pct + "%</div>" : "")) : "") +
            '<div class="lm-act-row lm-mt8">' +
              (bt.exitPlan || exHalf
                ? ('<button type="button" class="en-un-btn" data-opbexit="' + esc(bt.id) + '"' + (busy ? " disabled" : "") + '>' + (exHalf ? "▶️ 接着做完这次退出" : "🔓 " + T("一键只撤这") + " " + exPctTxt + " " + T("并 0 税拆回双币")) + "</button>")
                : "") +
              (canAbortE
                ? ('<button type="button" class="lm-mini-btn hi" data-opaborte="' + esc(bt.id) + '" data-planid="' + esc(exOpB.planId || "") + '"' + (busy ? " disabled" : "") + '>🔓 ' + T("查链确认未发出/已回滚并解锁") + "</button>")
                : "") +
            "</div>" +
            (canAbortE
              ? ('<details class="lm-fold lm-mt8"><summary>🧾 ' + T("若期间专户另有交易或撤押回滚：点此填 proofTxs 实证解锁") + "</summary>" +
                   '<div class="lm-manual-st lm-mt8"><input id="lm-abp-e-' + esc(bt.id) + '" type="text" placeholder="可选：逗号分隔的期间交易或回滚哈希 0x..." value="' + esc(drExB.exitTx || (exOpB && exOpB.exitTx) || "") + '"><button type="button" class="lm-mini-btn hi" data-opaborte="' + esc(bt.id) + '" data-planid="' + esc(exOpB.planId || "") + '" data-proofid="lm-abp-e-' + esc(bt.id) + '"' + (busy ? " disabled" : "") + '>' + T("带哈希实证解锁") + "</button></div>" +
                 "</details>")
              : "") +
            '<details class="lm-fold lm-mt8"><summary>🔧 按钮说找不到交易时：把交易号贴到这里</summary>' +
              '<div class="lm-manual-st lm-mt8"><input id="lm-mex-e-' + esc(bt.id) + '" type="text" placeholder="撤押那一笔的交易号（0x…）" value="' + esc(drExB.exitTx || (exOpB && exOpB.exitTx) || "") + '"><input id="lm-mex-r-' + esc(bt.id) + '" type="text" placeholder="拆池那一笔的交易号（还没拆就空着）" value="' + esc(drExB.removeTx || (exOpB && exOpB.removeTx) || "") + '"><button type="button" class="lm-mini-btn" data-opmex="' + esc(bt.id) + '"' + (busy ? " disabled" : "") + '>照这个号接着做</button></div>' +
            "</details>" +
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
        '<details class="lm-fold lm-mt8"><summary>🔧 ' + T("高级：手动粘贴解锁交易号补录分账 / 同步领息账本") + "</summary>" +
          '<div class="lm-manual-st">' +
            '<input id="lm-settle-tx" type="text" placeholder="' + T("粘贴解锁交易号 0x...") + '">' +
            '<select id="lm-settle-pool"><option value="auto">' + T("自动分池按在池时长精确结算（推荐）") + '</option><option value="glgns">仅限 AiLGNS/gLGNS 池核验</option><option value="lgns">仅限 AiLGNS/LGNS 池核验</option></select>' +
            '<button type="button" class="en-un-btn ghost" id="lm-settle-go"' + (busy ? " disabled" : "") + ">" + T("核验分账") + "</button>" +
          "</div>" +
          '<div class="lm-manual-st lm-mt8">' +
            '<input id="lm-settle-claims" type="text" placeholder="' + T("选填：补充 Gauge.claim 哈希（逗号分隔）") + '">' +
            '<input id="lm-settle-acts" type="text" placeholder="' + T("选填：补充 Turbine.activate 哈希（逗号分隔）") + '">' +
            '<button type="button" class="lm-mini-btn" id="lm-op-syncclaims"' + (busy ? " disabled" : "") + '>🔄 ' + T("同步领息账本") + "</button>" +
          "</div>" +
        "</details>" +
      "</div>";

    // 4) 待打款队列（分红 + 撤回原单币 · 全新升级一键批量发放）
    var pendPayNorm = pendPay.filter(function (py) {
      var toL = low(py.to);
      return toL !== low(cfg.vault) && !blockedInfoOf(toL);
    });
    var pendPaySelf = pendPay.filter(function (py) { return low(py.to) === low(cfg.vault); });
    var pendPayBlk = pendPay.filter(function (py) { var toL = low(py.to); return toL !== low(cfg.vault) && !!blockedInfoOf(toL); });
    var activePayDraftsTop = allActivePayDrafts();
    var payDraftTopHtml = renderPayDraftBoxHtml(activePayDraftsTop);
    var resyncCands = (apiData && Array.isArray(apiData.resyncCandidates)) ? apiData.resyncCandidates : [];
    var hasPendingResync = resyncCands.length > 0;
    var payCard =
      '<div class="lm-adm-sec">' +
        '<div class="en-sec-h"><b>💸 ' + T("待打款队列（分红 + 撤回原单币）") + '</b><div class="lm-rf-btns"><span class="lm-st ' + (pendPayNorm.length ? "ok" : "dim") + '">' + pendPayNorm.length + " " + T("笔可发") + "</span>" +
          (pendPayNorm.length || activePayDraftsTop.length ? ('<button type="button" class="lm-mini-btn hi" id="lm-op-batchpay"' + (busy || hasPendingResync ? " disabled" : "") + '>⚡ 一键批量打款（' + pendPayNorm.length + " 笔）</button>") : "") +
        "</div></div>" +
        (hasPendingResync ? '<div class="lm-m-note bad lm-mt8">🚨 <b>待校准锁定：</b>请先完成页面顶部的「历史跨池分账一键校准」，校准后再发放分红！</div>' : "") +
        (pendPay.length ? pendPay.map(function (py) {
          var isSelfVault = low(py.to) === low(cfg.vault);
          var blkP = !isSelfVault ? blockedInfoOf(py.to) : null;
          var disPayBtn = busy || (hasPendingResync && py.kind === "reward");
          return '<div class="en-pos' + (blkP ? " blocked" : "") + '">' +
            '<div class="en-pos-h"><b>' + (py.kind === "reward" ? "💰 分红" : "🔓 退回本金") + " · " + esc(py.amt) + " " + esc(py.tokenSym) + '</b><a class="mono" href="#/scan/' + esc(py.to) + '" target="_blank" rel="noopener">' + esc(A.short(py.to)) + "</a></div>" +
            (blkP ? ('<div class="lm-m-note bad lm-mt8">🚨 <b>' + T("被盗黑名单 · 严禁打款给黑客：") + "</b>" + esc(blkP.reason) + "</div>") : "") +
            (py.note ? '<div class="en-pos-sub">' + esc(py.note) + "</div>" : "") +
            '<div class="lm-act-row">' +
              (isSelfVault
                ? '<button type="button" class="en-un-btn" data-opkeep="' + esc(py.id) + '"' + (disPayBtn ? " disabled" : "") + '>✅ ' + T("已在专户，直接核销（可进下期）") + "</button>"
                : blkP
                  ? '<span class="lm-st bad">🔒 ' + T("防盗已冻结 · 禁止打款") + "</span>"
                  : '<button type="button" class="en-un-btn" data-oppay="' + esc(py.id) + '"' + (disPayBtn ? " disabled" : "") + '>💸 ' + T("单笔打款") + " " + esc(py.amt) + " " + esc(py.tokenSym) + '</button><button type="button" class="lm-mini-btn bad" data-opbl="' + esc(py.to) + '"' + (busy ? " disabled" : "") + '>🚫 ' + T("拉黑") + "</button>") +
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

    // 5b) 🧩 EIP-7702 委托合约分层策略（已审计安全白名单 / 已知恶意黑名单）
    var pol7702 = (apiData && apiData.policy7702) || { safeList: [], badList: [] };
    var safe7List = Array.isArray(pol7702.safeList) ? pol7702.safeList : [];
    var bad7List = Array.isArray(pol7702.badList) ? pol7702.badList : [];
    var p7702Card =
      '<div class="lm-adm-sec lm-mt8" id="lm-7702-card">' +
        '<div class="en-sec-h"><b>🧩 ' + T("EIP-7702 委托合约白名单 / 黑名单") + '</b><span class="lm-st ok">✅ ' + safe7List.length + " 白 · ☠️ " + bad7List.length + " 黑</span></div>" +
        '<p class="muted en-sm">' + T("优先级：静态/动态恶意黑名单 > 安全白名单 > 未知自动隔离。常见无后门智能钱包委托加入白名单后，同款钱包批量退款/分红将自动放行，不再重复拦截。") + "</p>" +
        '<div class="lm-fgrid lm-mt8">' +
          '<label><span>' + T("EIP-7702 委托合约地址（0x...）") + '</span><input id="lm-77-addr" type="text" class="mono" placeholder="0x..."></label>' +
          '<label><span>' + T("备注说明（如钱包名称或扫币特征）") + '</span><input id="lm-77-note" type="text" placeholder="' + T("如：已审计无 Gas 智能钱包 / 恶意自动扫币合约") + '"></label>' +
          '<div class="lm-act-row">' +
            '<button type="button" class="lm-mini-btn hi" id="lm-77-addsafe"' + (busy ? " disabled" : "") + '>✅ ' + T("核验并加入安全白名单") + "</button>" +
            '<button type="button" class="lm-mini-btn bad" id="lm-77-addbad"' + (busy ? " disabled" : "") + '>☠️ ' + T("永久拉黑（恶意扫币）") + "</button>" +
          "</div>" +
        "</div>" +
        '<div class="lm-bl-list lm-mt8">' +
          safe7List.map(function (it) {
            return '<div class="lm-bl-safe">' +
              '<span>✅ <b>' + T("安全白名单") + "</b>" + (it.source === "static" ? (" · 🔒 " + T("代码审计内置")) : (" · ⚡ " + T("动态加白"))) + ' · <a class="mono" href="#/scan/' + esc(it.delegate) + '" target="_blank" rel="noopener">' + esc(it.delegate) + " ↗</a>" + (it.label ? (" · " + esc(it.label)) : "") + "</span>" +
              ((it.source === "dynamic" || it.source === "both") ? ('<button type="button" class="lm-mini-btn" data-p77clr="' + esc(it.delegate) + '"' + (busy ? " disabled" : "") + ">🔓 移除动态</button>") : "") +
            "</div>";
          }).join("") +
          bad7List.map(function (it) {
            return '<div class="lm-bl-item">' +
              '<div class="lm-bl-top"><div class="lm-bl-l"><span class="lm-bl-tag hk">☠️ ' + T("恶意 7702 扫币") + '</span><span class="lm-bl-src">' + (it.source === "static" ? ("🔒 " + T("代码内置永久")) : ("⚡ " + T("动态拉黑"))) + "</span></div>" +
                ((it.source === "dynamic" || it.source === "both") ? ('<button type="button" class="lm-mini-btn" data-p77clr="' + esc(it.delegate) + '"' + (busy ? " disabled" : "") + ">🔓 移除动态</button>") : "") +
              "</div>" +
              '<div class="lm-bl-addr"><a class="mono" href="#/scan/' + esc(it.delegate) + '" target="_blank" rel="noopener">' + esc(it.delegate) + " ↗</a></div>" +
              '<div class="lm-bl-why">' + esc(it.reason || "") + "</div>" +
            "</div>";
          }).join("") +
        "</div>" +
      "</div>";

    // 🧭 站长小白 1·2·3·4 步数字指挥台（打开只看亮灯的数字点一下就行，系统每 5 分钟到点自动叫醒）
    var nowAdm = Date.now();
    var actionableRf = pendRefunds.filter(function (e) {
      var bl = blockedInfoOf(e.user);
      if (!bl) return true;
      return Boolean(bl.kind === "stolen" && bl.safeRefundTo && /^0x[0-9a-f]{40}$/i.test(bl.safeRefundTo));
    });
    var launchDueBt = opens2.find(function (b) { return b.readyToLaunch && isBatchExpired(b) && !isBatchProcessing(b); }) || null;
    var nextOpenBt = opens2[0] || null;
    var nextOpenTarget = nextOpenBt ? (isBatchProcessing(nextOpenBt) ? batchLaunchAt(nextOpenBt) : batchCloseAt(nextOpenBt)) : 0;
    var actList = activeBatches();
    var anySettleDue = actList.some(function (b) { return Number(b.nextSettleAt) > 0 && nowAdm >= Number(b.nextSettleAt); });
    var earliestSettleAt = 0;
    actList.forEach(function (b) {
      var ns = Number(b.nextSettleAt) || 0;
      if (ns > 0 && (!earliestSettleAt || ns < earliestSettleAt)) earliestSettleAt = ns;
    });

    // 第 1 步状态
    var s1 = {
      num: 1, title: "退回发车前退款", cardTitle: "发车前退款",
      heroTitle: actionableRf.length + " 笔退款待处理",
      heroSub: "已核验，可直接退回",
      state: actionableRf.length > 0 ? "active" : "idle",
      sub: actionableRf.length > 0
        ? (actionableRf.length + " 笔退款已核验，可直接退回")
        : (disputeHolds.length > 0 ? ("0 笔可退（" + disputeHolds.length + " 笔争议已隔离）") : "暂无待退单"),
      cardSub: actionableRf.length > 0
        ? "当前执行中"
        : (disputeHolds.length > 0 ? (disputeHolds.length + " 笔争议已隔离") : "无待退单"),
      idleTag: "暂无待退",
      cta: actionableRf.length > 0 ? ("⚡ 批量退款（" + actionableRf.length + " 笔）") : "",
      act: actionableRf.length > 0 ? "step1_refund" : ""
    };

    // 第 2 步状态
    var s2 = { num: 2, title: "统一发车上池", cardTitle: "统一发车上池", heroTitle: "", heroSub: "", state: "wait", sub: "", cardSub: "", idleTag: "未到点", cta: "", act: "", bid: "" };
    if (launchDueBt) {
      s2.state = "active";
      s2.heroTitle = launchDueBt.id + " 待统一发车";
      s2.heroSub = "处理期已结束，配平 " + fmtNum(launchDueBt.matchableAilEq || 0, 2) + " AiLGNS，可直接上池";
      s2.sub = s2.heroSub;
      s2.cardSub = "当前待发车";
      s2.cta = "🚀 一键发车（" + launchDueBt.id + "）";
      s2.act = "step2_launch";
      s2.bid = launchDueBt.id;
    } else if (nextOpenBt) {
      var isP2 = isBatchProcessing(nextOpenBt);
      var leftP2 = nextOpenTarget - nowAdm;
      if (leftP2 <= 0) {
        s2.sub = "倒计时已到点，待配平双边资金后即可发车";
        s2.cardSub = "已到点 · 待配平资金";
        s2.cta = "🚗 打开期次管理补仓/发车";
        s2.act = "step2_open_batches";
      } else {
        s2.sub = (isP2 ? "处理期剩余 " : "收单剩余 ") + '<b data-lm-cd="' + nextOpenTarget + '" data-cd-done="已到点，请刷新" data-nolang>' + fmtCountdown(leftP2) + "</b>";
        s2.cardSub = (isP2 ? "处理剩余 " : "收单剩余 ") + '<b class="lm-wc-cd" data-lm-cd="' + nextOpenTarget + '" data-cd-done="已到点" data-nolang>' + fmtCountdown(leftP2) + "</b>";
      }
    } else {
      s2.sub = "当前无进行中拼车期次";
      s2.cardSub = "暂无进行中期次";
      s2.cta = "➕ 开新一期";
      s2.act = "step2_create";
    }

    // 第 3 步状态（每 3 天领奖 + 激活涡轮 + 24h 后一键 541 分账）
    var s3 = { num: 3, title: "领奖与分账", cardTitle: "领奖与分账", heroTitle: "", heroSub: "", state: "wait", sub: "", cardSub: "", idleTag: "未到点", cta: "", act: "", stage: 0 };
    if (vaultLocks && vaultLocks.readyIds.length > 0) {
      s3.state = "active"; s3.stage = 3;
      s3.heroTitle = "涡轮已到期，可一键 541 分账";
      s3.heroSub = "本次可分 " + fmtBig(vaultLocks.readyAmt, 18, 4) + " AiLGNS，点下方按钮自动分给所有人";
      s3.sub = s3.heroSub;
      s3.cardSub = "当前待分账";
      s3.cta = "🎉 一键解锁并 541 分账";
      s3.act = "step3_unlock";
    } else if (vaultLocks && vaultLocks.waitAmt > 0n && vaultLocks.quote) {
      s3.state = "active"; s3.stage = 2;
      s3.heroTitle = "待垫 DAI 激活涡轮";
      s3.heroSub = "已领 " + fmtBig(vaultLocks.waitAmt, 18, 4) + " AiLGNS 进涡轮，需垫 " + fmtBig(vaultLocks.quote.total, 18, 2) + " DAI";
      s3.sub = s3.heroSub;
      s3.cardSub = "当前待激活";
      s3.cta = "🌀 一键垫 DAI 激活涡轮";
      s3.act = "step3_activate";
    } else if (anySettleDue && pendTotal > 0.0001) {
      s3.state = "active"; s3.stage = 1;
      s3.heroTitle = "已到结息日，可领双池排放";
      s3.heroSub = "两池累计待领 " + fmtNum(pendTotal, 4) + " AiLGNS";
      s3.sub = s3.heroSub;
      s3.cardSub = "当前待领排放";
      s3.cta = "🌾 一键领取双池排放";
      s3.act = "step3_claim";
    } else if (vaultLocks && vaultLocks.lockedCount > 0) {
      s3.state = "wait"; s3.stage = 2;
      s3.sub = "涡轮 24h 锁仓中" + (vaultLocks.nextUnlockAt ? (' · 剩 <b class="lm-wc-cd" data-lm-cd="' + vaultLocks.nextUnlockAt + '" data-cd-done="已到期" data-nolang>' + fmtCountdown(vaultLocks.nextUnlockAt - nowAdm) + "</b>") : "");
      s3.cardSub = "锁仓剩余 " + (vaultLocks.nextUnlockAt ? ('<b class="lm-wc-cd" data-lm-cd="' + vaultLocks.nextUnlockAt + '" data-cd-done="已到期" data-nolang>' + fmtCountdown(vaultLocks.nextUnlockAt - nowAdm) + "</b>") : "24h");
    } else if (earliestSettleAt > nowAdm) {
      s3.state = "idle"; s3.stage = 0; s3.idleTag = "未到点";
      s3.sub = "下次结息 " + fmtDateTime(earliestSettleAt).slice(5);
      s3.cardSub = s3.sub;
      if (pendTotal > 0.0001) { s3.cta = "提前领排放 (" + fmtNum(pendTotal, 4) + ")"; s3.act = "step3_claim"; }
    } else if (pendTotal > 0.0001) {
      s3.state = "wait"; s3.stage = 1;
      s3.sub = "池子已有待领 " + fmtNum(pendTotal, 4) + " AiLGNS";
      s3.cardSub = "待领 " + fmtNum(pendTotal, 4) + " AiLGNS";
      s3.cta = "🌾 领取双池排放";
      s3.act = "step3_claim";
    } else {
      s3.state = "idle"; s3.stage = 0; s3.idleTag = "未到点";
      s3.sub = "暂无需领息，到点自动提醒";
      s3.cardSub = "暂无需领息";
    }

    // 第 4 步状态（批量发放分红 & 到期本金 — 始终保留步骤编号 4，无待发时呈中性态，不误标绿色已完成；Fable R11 B1 严守 exitPlan 空安全！）
    var s4 = { num: 4, title: "发放分红 / 本金", cardTitle: "发放分红 / 本金", heroTitle: "", heroSub: "", state: "idle", sub: "", cardSub: "", idleTag: "暂无待发", cta: "", act: "", bid: "" };
    if (exitBatches.length > 0) {
      var exB0 = exitBatches[0];
      var exOp0 = srvExitOpsList.find(function (op) { return op && op.batchId === exB0.id; }) || null;
      s4.state = "active";
      s4.bid = exB0.id;
      if (exOp0 && exOp0.status !== "prepared") {
        s4.heroTitle = exB0.id + " 的退出做到一半";
        s4.heroSub = "点一下，会先去链上看做到哪一步，再接着做，不会重复发";
        s4.sub = s4.heroSub;
        s4.cardSub = "退出没做完";
        s4.cta = "▶️ 接着做完这次退出";
        s4.act = "step4_exit";
      } else if (exB0.exitPlan && exB0.exitPlan.exitPct !== undefined) {
        var exPct0 = exB0.exitPlan.exitPct + "% LP";
        s4.heroTitle = (exB0.exitReqCount || 0) + " 人满期申请撤出";
        s4.heroSub = exB0.id + " 仅拆 " + exPct0 + "，其余份额继续自动续期";
        s4.sub = s4.heroSub;
        s4.cardSub = "当前待撤出";
        s4.cta = "🔓 一键拆池撤出 " + exPct0;
        s4.act = "step4_exit";
      } else {
        s4.heroTitle = exB0.id + " 有一份没用上的退出计划";
        s4.heroSub = "申请的人都取消了，什么都没发出去，不用管它，30 分钟后自动作废";
        s4.sub = s4.heroSub;
        s4.cardSub = "不用管";
        s4.cta = "";
        s4.act = "";
      }
    } else if (pendPayNorm.length > 0 && !hasPendingResync) {
      s4.state = "active";
      s4.heroTitle = pendPayNorm.length + " 笔分红 / 本金待发放";
      s4.heroSub = "已核验就绪，最多 " + maxPayN() + " 笔一次签完";
      s4.sub = s4.heroSub;
      s4.cardSub = "当前待发放";
      s4.cta = "💸 一键批量发放（" + pendPayNorm.length + " 笔）";
      s4.act = "step4_batchpay";
    } else if (pendPayNorm.length > 0 && hasPendingResync) {
      s4.state = "wait";
      s4.sub = "请先完成上方分账校准后再发放（已锁定拦截）";
      s4.cardSub = "等待分账校准";
    } else if (pendPaySelf.length > 0) {
      s4.state = "active";
      s4.heroTitle = pendPaySelf.length + " 笔专户自留单待核销";
      s4.heroSub = "资金已在专户内，直接核销不发链上转账";
      s4.sub = s4.heroSub;
      s4.cardSub = "当前待核销";
      s4.cta = "✅ 核销专户自留单";
      s4.act = "step4_keepone";
      s4.bid = pendPaySelf[0].id;
    } else {
      s4.sub = pendPayBlk.length > 0 ? ("0 笔可发（" + pendPayBlk.length + " 笔黑名单已拦截）") : "暂无待发单";
      s4.cardSub = pendPayBlk.length > 0 ? (pendPayBlk.length + " 笔黑名单拦截") : "无待发单";
    }

    var wizSteps = [s1, s2, s3, s4];
    var activeStep = wizSteps.find(function (x) { return x.state === "active"; }) || null;
    var hasAnyDraft = activeRfDraftsTop.length > 0 || activePayDraftsTop.length > 0;
    var hasV2Deployed = activeSenderOf(cfg).isV2;
    var prepReinvList = (apiData && Array.isArray(apiData.preparedReinvests)) ? apiData.preparedReinvests : [];
    var v2UpgradeHtml = (!needBind && !hasV2Deployed)
      ? '<div class="lm-m-note warn lm-mt8">🛡️ <b>推荐 1 步安全升级：部署 V2 订单级永久防重合约</b>（仅首次点 1 下，约 0.005 DAI Gas · 零托管不存币 · 单笔与批量退款/分红在链上永久只执行 1 次，永不双付也不锁死）' +
          '<div class="lm-mt8"><button type="button" class="en-go sub" id="lm-deploy-v2"' + (busy ? " disabled" : "") + '>🚀 1 键部署 V2 防重合约</button></div>' +
        "</div>"
      : "";
    var prepReinvHtml = prepReinvList.length
      ? '<div class="lm-m-note bad lm-mt8" id="lm-prep-reinv-box">⚠️ <b>检测到 ' + prepReinvList.length + ' 笔未完成落账的复投单</b>（已自动隔离保护，请点右侧一键修复）：' +
          prepReinvList.map(function (pr) {
            var stTag = pr.subState === "paid"
              ? " · 权威已核销（份额待激活入池）"
              : (pr.subState === "rejected_overdraft"
                  ? " · 透支已作废（待清理占位）"
                  : (pr.subState === "prepared" ? " · 准备态待核验" : " · 状态待刷新核查（" + String(pr.subState || "unknown") + "）"));
            var btns = pr.subState === "paid"
              ? '<button type="button" class="lm-mini-btn hi" data-recreinv="' + esc(pr.payoutId) + '"' + (busy ? " disabled" : "") + '>✅ 一键激活入池</button>'
              : (pr.subState === "rejected_overdraft"
                  ? '<button type="button" class="lm-mini-btn" data-recreinv="' + esc(pr.payoutId) + '"' + (busy ? " disabled" : "") + '>🧹 清理残留占位</button>'
                  : (pr.subState === "prepared"
                      ? '<button type="button" class="lm-mini-btn hi" data-recreinv="' + esc(pr.payoutId) + '"' + (busy ? " disabled" : "") + '>✅ 核验完成入池</button><button type="button" class="lm-mini-btn" data-recreinv-rej="' + esc(pr.payoutId) + '"' + (busy ? " disabled" : "") + '>↩️ 回滚恢复可领</button>'
                      : '<button type="button" class="lm-mini-btn hi" data-recreinv="' + esc(pr.payoutId) + '"' + (busy ? " disabled" : "") + '>🔍 尝试核验同步</button>' + (pr.subState === "missing_state" ? '<button type="button" class="lm-mini-btn" data-recreinv-rej="' + esc(pr.payoutId) + '"' + (busy ? " disabled" : "") + '>🧹 清理孤立准备单</button>' : '')));
            return '<div class="lm-aud-txrow warn"><span><b>' + esc(pr.payoutId) + '</b> · ' + esc(A.short(pr.user || "")) + ' · ' + esc(pr.amt || "") + ' AiLGNS' + esc(stTag) + '</span><span class="lm-rf-btns">' + btns + '</span></div>';
          }).join("") +
        "</div>"
      : "";
    var nextWaitDesc = "";
    if (!activeStep) {
      var nextTimes = [];
      if (vaultLocks && vaultLocks.nextUnlockAt > nowAdm) nextTimes.push({ t: vaultLocks.nextUnlockAt, lbl: "第 3 步 · 涡轮解锁 541 分账" });
      if (earliestSettleAt > nowAdm) nextTimes.push({ t: earliestSettleAt, lbl: "第 3 步 · 3 天统一结息" });
      if (nextOpenTarget > nowAdm) nextTimes.push({ t: nextOpenTarget, lbl: isBatchProcessing(nextOpenBt) ? "第 2 步 · 统一发车" : "第 1 步 · 进处理期" });
      nextTimes.sort(function (a, b) { return a.t - b.t; });
      if (nextTimes.length) nextWaitDesc = "下次待办：<b>" + fmtDateTime(nextTimes[0].t) + "</b>（" + nextTimes[0].lbl + "）· 系统每 5 分钟自动巡检，到点发小铃铛叫您。";
      else nextWaitDesc = "系统每 5 分钟自动巡检，只要到点或有待办就会发站内通知叫您，完全不用记时间。";
    }

    var resyncCardHtml = hasPendingResync
      ? resyncCands.map(function (rc) {
          var pv = (resyncPreview && low(resyncPreview.unlockTx) === low(rc.unlockTx)) ? resyncPreview.summary : null;
          var pvHtml = "";
          if (pv) {
            var allBids = Array.from(new Set(Object.keys(pv.byBatchOld || {}).concat(Object.keys(pv.byBatchNew || {})))).sort();
            pvHtml =
              '<div class="lm-mt8" style="background:#fff;border:1px solid #fecaca;border-radius:10px;padding:10px;font-size:12.5px">' +
                '<div><b>📊 校准前后对比（总额严格守恒：毛 ' + fmtNum(pv.grossAil, 6) + ' = 回收 ' + fmtNum(pv.recoupAil, 6) + ' + 客户 + 新平台 ' + fmtNum(pv.newPlatAil, 6) + ' AiLGNS）</b></div>' +
                allBids.map(function (bid) {
                  var oA = (pv.byBatchOld && pv.byBatchOld[bid]) ? pv.byBatchOld[bid].ail : 0;
                  var nA = (pv.byBatchNew && pv.byBatchNew[bid]) ? pv.byBatchNew[bid].ail : 0;
                  var sA = (pv.byBatchSubsidy && pv.byBatchSubsidy[bid]) ? pv.byBatchSubsidy[bid].ail : 0;
                  return '<div class="lm-aud-txrow"><span><b>' + esc(bid) + '</b>：旧 <s>' + fmtNum(oA, 6) + '</s> → 新 <b class="ok">' + fmtNum(nA, 6) + ' AiLGNS</b>' + (sA > 0 ? ('（含已发零头平台兜底 ' + fmtNum(sA, 6) + '）') : "") + '</span></div>';
                }).join("") +
                '<div class="lm-mt8">🛡️ 平台收益垫付已发零头：<b>' + fmtNum(pv.subsidyAil || 0, 6) + ' AiLGNS</b>（平台本轮净留：' + fmtNum(pv.oldPlatAil, 6) + ' → <b>' + fmtNum(pv.newPlatAil, 6) + ' AiLGNS</b>）· 自动撤销超领未打款申请：<b>' + (pv.cancelledPayoutCount || 0) + ' 笔</b></div>' +
              '</div>';
          }
          return '<div class="lm-m-note bad lm-mt8">' +
            '<div>🚨 <b>检测到旧版跨池错账（' + esc(rc.id) + ' · 毛 ' + fmtNum(rc.grossAil, 4) + ' AiLGNS）— 校准前已自动暂停分红领取与打款！</b></div>' +
            '<div class="en-sm lm-mt8">系统将按链上真实 Gauge.claim 池子来源与在池时长 100% 归正给应得期次，自动撤销未打款的错账提现单，已发出的极小零头由平台收益全额兜底冲平（0 账本冲突）。</div>' +
            pvHtml +
            '<div class="lm-act-row lm-mt8">' +
              '<button type="button" class="lm-mini-btn" data-resync-prev="' + esc(rc.unlockTx) + '"' + (busy ? " disabled" : "") + '>🔍 第 1 步：预览校准明细（只读）</button>' +
              '<button type="button" class="en-go" data-resync-run="' + esc(rc.unlockTx) + '"' + (busy || hasAnyDraft || !pv ? " disabled" : "") + '>✅ 第 2 步：确认一键冲正分账（' + esc(rc.id) + '）</button>' +
            '</div>' +
            (hasAnyDraft ? '<div class="en-sm bad lm-mt8">⚠️ 存在未核销的已广播草稿：请先完成上方红色草稿框的一键核销，再启用第 2 步确认冲正。</div>' : (!pv ? '<div class="en-sm lm-mt8">💡 请先点「第 1 步：预览校准明细」，核对无误后第 2 步按钮自动亮起。</div>' : "")) +
          '</div>';
        }).join("")
      : "";

    var vcCash = (apiData && apiData.vaultCashflow) || null;
    var vaultCashflowHtml = "";
    if (!needBind && vcCash && vcCash.ok) {
      var paCf = pa || { earned: 0, paid: 0, recouped: 0 };
      var cfgCf = cfg || {};
      var ailPxCf = (poolInfo && Number(poolInfo.ailPx) > 0) ? Number(poolInfo.ailPx) : ((apiData && apiData.chain && Number(apiData.chain.ailPx) > 0) ? Number(apiData.chain.ailPx) : 0);
      var hasVaultDaiCf = Boolean(vc && !vc.rpcFailed && vc.daiBal !== undefined && vc.daiBal !== null && isFinite(Number(vc.daiBal)));
      var vaultDaiCf = hasVaultDaiCf ? Number(vc.daiBal) : 0;
      // 严格纯字符串向下截断至 4 位小数：拒绝布尔/科学计数/非规范格式，绝不回退 Math.floor 进位
      var safeSellStr = (function (v) {
        if (typeof v !== "string" && typeof v !== "number") return "";
        if (typeof v === "number" && (!isFinite(v) || v < 0)) return "";
        var s = String(v).trim();
        var m = /^(\d+)(?:\.(\d+))?$/.exec(s);
        if (!m) return "";
        var intP = m[1].replace(/^0+(?=\d)/, "");
        var decP = (m[2] || "").slice(0, 4).replace(/0+$/, "");
        var out = decP ? (intP + "." + decP) : intP;
        return Number(out) >= 0.0001 ? out : "";
      })(vcCash.safeSellNowAil);
      var safeSellNum = safeSellStr ? Number(safeSellStr) : 0;
      var curVaultL = low(cfgCf.vault || "");
      var locksCur = (vaultLocks && vaultLocks.ok === true && curVaultL && vaultLocks.vault === curVaultL) ? vaultLocks : null;
      var locksLoaded = Boolean(locksCur);
      var locksFailed = !locksLoaded && Boolean(curVaultL && vaultLocksFailedVault === curVaultL);
      var readyAilCf = (locksLoaded && locksCur.readyAmt > 0n) ? Number(locksCur.readyAmt) / 1e18 : 0;
      var lockedAilCf = (locksLoaded && locksCur.lockedAmt > 0n) ? Number(locksCur.lockedAmt) / 1e18 : 0;
      var totalLockAilCf = readyAilCf + lockedAilCf;
      var unitTurbDai = (locksLoaded && locksCur.unitQuote && locksCur.unitQuote.total > 0n)
        ? (Number(locksCur.unitQuote.total) / 1e18)
        : (ailPxCf > 0 ? ailPxCf * 1.0281 : 0);
      var rawPrem = (ailPxCf > 0 && unitTurbDai > 0) ? ((unitTurbDai / ailPxCf - 1) * 100) : 2.81;
      var turbPremPct = (rawPrem > 0 && rawPrem < 20) ? rawPrem : 2.81;
      var rawSettlesCf = (Array.isArray(apiData && apiData.settles) ? apiData.settles : []).filter(function (x) {
        return x && typeof x === "object" && !Array.isArray(x);
      });
      rawSettlesCf.sort(function (a, b) { return (Number(b.at) || 0) - (Number(a.at) || 0); });
      var recentSettlesCf = rawSettlesCf.slice(0, 6);
      var waitAilCf = (locksLoaded && locksCur.waitAmt > 0n) ? Number(locksCur.waitAmt) / 1e18 : 0;
      var refRoundAil = waitAilCf > 0
        ? waitAilCf
        : (readyAilCf > 0
            ? readyAilCf
            : (lockedAilCf > 0
                ? (locksCur.lockedCount > 1 ? lockedAilCf / locksCur.lockedCount : lockedAilCf)
                : (recentSettlesCf[0] ? (Number(recentSettlesCf[0].grossAil) || 0) : 0)));
      var estCycleDai = (locksLoaded && locksCur.quote && locksCur.quote.total > 0n)
        ? (Number(locksCur.quote.total) / 1e18)
        : (refRoundAil > 0 && unitTurbDai > 0 ? refRoundAil * unitTurbDai : 0);
      var daiRounds = (hasVaultDaiCf && estCycleDai > 0) ? (vaultDaiCf / estCycleDai) : 0;
      var targetBufDai = estCycleDai > 0 ? Math.ceil((estCycleDai * 2.5) / 1000) * 1000 : 15000;
      var parseBpsSafe = function (v) {
        var n = (typeof v === "number" || (typeof v === "string" && /^\d+$/.test(v.trim()))) ? Number(v) : NaN;
        return (Number.isInteger(n) && n >= 0 && n <= 10000) ? n : null;
      };
      var recoupBpsCur = parseBpsSafe(cfgCf.recoupBps);
      var recoupPctNow = (recoupBpsCur !== null ? recoupBpsCur : 600) / 100;
      var buyFactor = 1 + turbPremPct / 100;
      var otcLossMidPct = (1 - (0.978 / buyFactor)) * 100; // 涡轮 ~2.81% + OTC 挂单贴卖一折价 ~2.2%（0% DEX 税 + 0% 挂单费）
      var splitLossPct = (1 - ((0.97 * 0.997 * 0.99) / buyFactor)) * 100; // 涡轮 ~2.81% + 分批队列砸 DEX 3% 卖税 × 0.3% 池费 × 1% 队列费 ≈ 6.88%
      var bufLow = hasVaultDaiCf && estCycleDai > 0 && daiRounds < 1.8;
      var cfTone = (vcCash.autoMatchVault || vcCash.vaultAutoQueuedAil > 0) ? "warn" : "ok";
      var lockKpiVal = locksLoaded
        ? (fmtNum(totalLockAilCf, 4) + ' 币')
        : (locksFailed ? '读链失败' : '同步中…');
      var lockKpiSub = locksLoaded
        ? (readyAilCf > 0 ? ('🎉 已有 ' + fmtNum(readyAilCf, 4) + ' 到点待领') : (lockedAilCf > 0 ? ('24h 锁仓中 · 约 ' + fmtNum(lockedAilCf * ailPxCf, 0) + ' DAI') : '当前无在途锁仓'))
        : (locksFailed ? '请刷新页面重读链上锁仓' : '正在全量读取专户锁仓记录…');
      var settlesTblHtml = recentSettlesCf.length
        ? '<div class="lm-cf-tbl-wrap">' +
            '<div class="lm-cf-tbl-hd"><b>📊 近 ' + recentSettlesCf.length + ' 轮涡轮结算与周转回收明细</b><span class="muted">累计回收 ' + fmtNum(paCf.recouped || 0, 4) + ' · 累计纯利 ' + fmtNum(paCf.earned || 0, 4) + ' AiLGNS' + (ailPxCf > 0 ? ('（合计约 ' + fmtNum(((Number(paCf.recouped) || 0) + (Number(paCf.earned) || 0)) * ailPxCf, 0) + ' DAI）') : "") + '</span></div>' +
            '<div class="lm-cf-scroll"><table class="lm-cf-tbl"><thead><tr><th>时间</th><th>毛产 AiLGNS</th><th>回收率</th><th>已提回收</th><th>平台纯利</th><th>覆盖状态</th></tr></thead><tbody>' +
            recentSettlesCf.map(function (st) {
              var gA = Number(st.grossAil) || 0;
              var bpsN = parseBpsSafe(st.recoupBps);
              var rA = Number(st.recoupAil) || 0;
              var pA = Number(st.platTotal) || 0;
              var bpsTxt = bpsN !== null ? ((bpsN / 100).toFixed(1).replace(/\.0$/, "") + "%") : "—";
              var stTag = bpsN === null
                ? '<span class="lm-cf-tag">—</span>'
                : bpsN >= 700
                  ? '<span class="lm-cf-tag ok">✅ 盈余</span>'
                  : bpsN >= 500
                    ? '<span class="lm-cf-tag warn">🟡 OTC可平</span>'
                    : '<span class="lm-cf-tag bad">⚠️ 偏低曾倒贴</span>';
              return '<tr>' +
                '<td>' + esc(st.at ? fmtDateTime(st.at).slice(5) : "—") + '</td>' +
                '<td><b>' + fmtNum(gA, 4) + '</b></td>' +
                '<td>' + bpsTxt + '</td>' +
                '<td>' + fmtNum(rA, 4) + (ailPxCf > 0 ? ('<small>≈' + fmtNum(rA * ailPxCf, 0) + '</small>') : "") + '</td>' +
                '<td class="ok">+' + fmtNum(pA, 4) + (ailPxCf > 0 ? ('<small>≈' + fmtNum(pA * ailPxCf, 0) + '</small>') : "") + '</td>' +
                '<td>' + stTag + '</td>' +
              '</tr>';
            }).join("") +
            '</tbody></table></div>' +
          '</div>'
        : "";

      vaultCashflowHtml =
        '<div class="lm-m-note ' + cfTone + ' lm-mt8 lm-cf-box">' +
          '<div>💰 <b>专户涡轮周转与零税盈亏看板（绝不挪用客户 1 毫币）：</b>专户现有 <b>' + fmtNum(vcCash.vaultAil, 4) + ' AiLGNS</b> − 客户保留底线（排队本金+待领分红）<b>' + fmtNum(vcCash.customerReservedAil, 4) + ' AiLGNS</b> = ' +
            (vcCash.vaultAutoQueuedAil > 0
              ? ('撤回专户自动排队后可安全卖回 DAI <b>' + fmtNum(vcCash.safeSellAfterUnfillAil, 4) + ' AiLGNS</b>（当前有 <b>' + fmtNum(vcCash.vaultAutoQueuedAil, 4) + ' AiLGNS</b> 正被自动参团占坑！）')
              : ('立即可安全零税挂卖回 DAI <b>' + fmtNum(vcCash.safeSellNowAil, 4) + ' AiLGNS</b>' + (ailPxCf > 0 && safeSellNum > 0 ? ('（约 ' + fmtNum(safeSellNum * ailPxCf, 0) + ' DAI）') : ""))) +
          '</div>' +
          '<div class="lm-cf-grid">' +
            '<div class="lm-cf-kpi"><span>专户周转 DAI 缓冲</span><b class="' + (!hasVaultDaiCf ? "warn" : bufLow ? "warn" : "ok") + '">' + (hasVaultDaiCf ? (fmtNum(vaultDaiCf, 2) + ' DAI') : '读链中…') + '</b><small>' + (!hasVaultDaiCf ? '余额同步完成后自动测算' : estCycleDai > 0 ? ('够顶约 ' + daiRounds.toFixed(1) + ' 轮' + (bufLow ? (' · 建议补至 ~' + fmtNum(targetBufDai, 0) + ' 便于慢卖高价') : ' · 缓冲充足')) : '建议常备 ~15,000 DAI 缓冲') + '</small></div>' +
            '<div class="lm-cf-kpi"><span>在途涡轮锁仓（全量）</span><b class="' + (locksFailed ? "bad" : readyAilCf > 0 ? "ok" : "") + '">' + lockKpiVal + '</b><small>' + lockKpiSub + '</small></div>' +
            '<div class="lm-cf-kpi"><span>回收率 vs 真实损耗</span><b class="' + (recoupBpsCur === null ? "warn" : recoupPctNow >= splitLossPct ? "ok" : recoupPctNow >= otcLossMidPct ? "warn" : "bad") + '">' + (recoupBpsCur === null ? '默认 ' : '收 ') + recoupPctNow.toFixed(1).replace(/\.0$/, "") + '%</b><small>OTC零税约 ' + otcLossMidPct.toFixed(1) + '%（省3.3%税）· 队列砸盘约 ' + splitLossPct.toFixed(1) + '%</small></div>' +
            '<div class="lm-cf-kpi"><span>平台累计回收 + 纯利</span><b class="ok">' + fmtNum((Number(paCf.recouped) || 0) + (Number(paCf.earned) || 0), 4) + ' 币</b><small>回收 ' + fmtNum(paCf.recouped || 0, 2) + ' + 10%利 ' + fmtNum(paCf.earned || 0, 2) + '</small></div>' +
          '</div>' +
          '<div class="lm-act-row lm-mt8">' +
            ((vcCash.autoMatchVault || vcCash.vaultAutoQueuedAil > 0)
              ? ('<button type="button" class="lm-mini-btn hi" id="lm-op-disauto"' + (busy ? " disabled" : "") + '>🛑 一键关闭专户自动参团并撤回排队' + (vcCash.vaultAutoQueuedAil > 0 ? ('（释放 ' + fmtNum(vcCash.vaultAutoQueuedAil, 4) + ' AiLGNS）') : "") + '</button>')
              : "") +
            (locksLoaded && locksCur.readyAmt > 0n
              ? ('<button type="button" class="lm-mini-btn hi" id="lm-cf-unlock"' + (busy ? " disabled" : "") + '>🎉 先解锁到期涡轮（+' + fmtNum(readyAilCf, 4) + ' 币释平台收益）</button>')
              : "") +
            (safeSellNum >= 0.01 && !vcCash.autoMatchVault && /^0x[0-9a-fA-F]{40}$/.test(cfgCf.vault || "")
              ? ('<a class="lm-mini-btn hi" id="lm-cf-otc" href="#/otc/ailgns/sell" data-cf-qty="' + esc(safeSellStr) + '" data-cf-vault="' + esc(cfgCf.vault || "") + '">⚡ 去 OTC 零税挂卖单（预填 ' + esc(safeSellStr) + ' AiLGNS · 0税0挂单费）→</a>')
              : (vcCash.autoMatchVault
                  ? '<span class="lm-cf-empty">⚠️ 请先关闭上方「专户自动参团」再一键零税挂卖，防止额度并发占用</span>'
                  : '<span class="lm-cf-empty">⏳ 当前安全可卖不足 0.01 币，解锁到期涡轮或激活回币后即可一键零税挂卖</span>')) +
          '</div>' +
          '<div class="lm-cf-tip">💡 <b>省钱铁律：</b>回笼 DAI 优先走上方 <b>OTC 挂卖单（Maker 0% DEX 税 · 0% 挂单费，买家 1% 费回自家钱包）</b> 或由主账户按现价内部置换，<b>切勿走做市机器人分批卖出队列</b>（会直接砸 DEX 白交 3.3% 卖出税，每卖 6 币多亏 ~186 DAI）。</div>' +
          settlesTblHtml +
        '</div>';
    }

    var wizHeroHtml = needBind
      ? '<div class="lm-wiz-hero active"><div class="lm-wh-body"><b>先绑定官方普通专户钱包地址</b><p>绑定后，系统就会自动用 1 → 2 → 3 → 4 步骤引导您操作。</p></div></div>'
      : hasAnyDraft
        ? '<div class="lm-wiz-hero danger"><div class="lm-wh-tag">🚨 紧急优先 · 防断网重复发币保护</div><b>先核销刚才已广播到链上的交易（绝不要重发！）</b><p>请直接点下方红色框里的「🔗 一键核销（绝不重发）」补记完成，再做校准或后续步骤。</p></div>'
        : hasPendingResync
          ? '<div class="lm-wiz-hero danger"><div class="lm-wh-tag">🚨 最高优先 · 历史分账精准校准</div><b>先点下方「一键冲正分账（' + esc(resyncCands[0].id) + '）」，再发放分红</b><p>已自动锁止分红领取与打款，校准后立即恢复正常发放。</p></div>'
          : prepReinvList.length > 0
            ? '<div class="lm-wiz-hero danger"><div class="lm-wh-tag">🚨 优先恢复 · 复投份额待落账</div><b>检测到 ' + prepReinvList.length + ' 笔待激活/待核验复投单，请先点下方红色框内按钮一键修复</b><p>权威账本已防重保护，点击「✅ 一键激活入池」即可原地补齐份额表与账本索引。</p></div>'
            : activeStep
            ? '<div class="lm-wiz-hero active">' +
                '<div class="lm-wh-body"><b>' + esc(activeStep.heroTitle || activeStep.title) + '</b><p>' + (activeStep.heroSub || activeStep.sub) + "</p></div>" +
                '<button type="button" class="en-go lm-wiz-cta" data-wizact="' + esc(activeStep.act) + '" data-wizbid="' + esc(activeStep.bid || "") + '"' + (busy ? " disabled" : "") + ">" + esc(activeStep.cta) + "</button>" +
              "</div>"
            : '<div class="lm-wiz-hero calm">' +
                '<div class="lm-wh-body"><b>✅ 今天全部办完啦，可以去忙别的</b><p>' + nextWaitDesc + "</p></div>" +
              "</div>";

    var wizGridHtml = '<div class="lm-wiz-grid">' + wizSteps.map(function (stObj) {
      var isCur = activeStep && activeStep.num === stObj.num;
      var stCls = "lm-wiz-card " + stObj.state + (isCur ? " current" : "");
      var subActive = stObj.state === "active";
      var mini3 = stObj.num === 3
        ? '<div class="lm-w3-dots">' +
            '<span class="' + (subActive && stObj.stage === 1 ? "on" : "") + '">3a 领排放</span>' +
            '<span class="' + (subActive && stObj.stage === 2 ? "on" : "") + '">3b 激涡轮</span>' +
            '<span class="' + (subActive && stObj.stage === 3 ? "on" : "") + '">3c 24h分账</span>' +
          "</div>"
        : "";
      var footTag = isCur
        ? '<span class="lm-wc-tag cur">进行中</span>'
        : stObj.act
          ? ('<button type="button" class="lm-wc-lk" data-wizact="' + esc(stObj.act) + '" data-wizbid="' + esc(stObj.bid || "") + '"' + (busy ? " disabled" : "") + '>去处理 ›</button>')
          : ('<span class="lm-wc-tag wait">' + esc(stObj.idleTag || "未到点") + "</span>");
      return '<div class="' + stCls + '"' + (isCur ? ' aria-current="step"' : "") + ">" +
        '<span class="lm-wc-num">' + stObj.num + '</span>' +
        '<div class="lm-wc-mid"><b>' + esc(stObj.cardTitle || stObj.title) + '</b><div class="lm-wc-sub">' + (stObj.cardSub || stObj.sub) + "</div></div>" +
        '<div class="lm-wc-tail">' + footTag + "</div>" +
        mini3 +
      "</div>";
    }).join("") + "</div>";

    var recentLaunched = actList
      .filter(function (b) { return b && Number(b.launchedAt) > 0 && (nowAdm - Number(b.launchedAt)) <= 24 * 3600e3 && /^0x[0-9a-fA-F]{64}$/.test(b.stakeTx || ""); })
      .sort(function (a, b) { return Number(b.launchedAt || 0) - Number(a.launchedAt || 0); })[0] || null;
    var recentLaunchHtml = "";
    if (!needBind && recentLaunched) {
      var rp = POOL_MAP[recentLaunched.poolId] || { name: recentLaunched.poolName || "", tokSym: recentLaunched.tokBSym || "", tokDp: 2 };
      var rMin = Math.max(0, Math.floor((nowAdm - Number(recentLaunched.launchedAt || 0)) / 60000));
      var rAgo = rMin < 2 ? "刚刚" : (rMin < 60 ? (rMin + " 分钟前") : (Math.floor(rMin / 60) + " 小时前"));
      var rLpStr = "";
      try { if (BigInt(recentLaunched.initialLp || "0") > 0n) rLpStr = fmtBig(BigInt(recentLaunched.initialLp || "0"), 18, 4) + " LP"; } catch (e) {}
      recentLaunchHtml =
        '<div class="lm-m-note ok lm-mt8">' +
          '<div>🎉 <b>最近发车已质押起息（' + esc(rAgo) + " · " + esc(fmtDateTime(recentLaunched.launchedAt).slice(5)) + "）：</b>" +
            (recentLaunched.num ? ("#" + esc(recentLaunched.num) + " ") : "") + esc(rp.name || recentLaunched.title || recentLaunched.id) +
            " · 已配平 <b>" + esc(fmtNum(recentLaunched.launchedAil, 4)) + " AiLGNS + " + esc(fmtNum(recentLaunched.launchedTokB, rp.tokDp)) + " " + esc(rp.tokSym) + "</b>" +
            (recentLaunched.activeCount > 0 ? ("（" + esc(recentLaunched.activeCount) + " 笔起息" + (rLpStr ? (" · " + esc(rLpStr)) : "") + "）") : (rLpStr ? ("（" + esc(rLpStr) + "）") : "")) +
          "</div>" +
          '<div class="lm-act-row lm-mt8">' +
            '<button type="button" class="lm-mini-btn hi" data-oplaunchok="' + esc(recentLaunched.id) + '">📄 查看成功回执</button>' +
            (/^0x[0-9a-fA-F]{64}$/.test(recentLaunched.addLpTx || "") ? ('<a class="lm-mini-btn" href="#/scan/' + esc(recentLaunched.addLpTx) + '" target="_blank" rel="noopener">🔗 合成 LP ↗</a>') : "") +
            '<a class="lm-mini-btn" href="#/scan/' + esc(recentLaunched.stakeTx) + '" target="_blank" rel="noopener">🔗 Gauge 质押 ↗</a>' +
          "</div>" +
        "</div>";
    }

    var arSum = (apiData && apiData.autoReinvestSummary) || null;
    var autoReinvAdmHtml = "";
    if (!needBind && arSum) {
      if (!arSum.ok) {
        autoReinvAdmHtml = '<div class="lm-m-note bad lm-mt8">⚠️ <b>自动复投候选统计异常：</b>' + esc(arSum.error || "请先对账") + "</div>";
      } else if (arSum.candidateUsers > 0) {
        autoReinvAdmHtml =
          '<div class="lm-m-note ok lm-mt8 lm-ar-adm">' +
            '<div class="lm-ar-adm-txt">' +
              '<b>🔁 全员默认自动复投（门槛 ≥ ' + esc(arSum.minAil || 0.005) + ' AiLGNS）：</b>当前有 <b>' + esc(arSum.candidateUsers) + ' 位</b>达标客户待扫查入池（合计约 <b>' + fmtNum(arSum.candidateAil || 0, 4) + ' AiLGNS</b>；已主动关闭自动复投的客户将严格跳过）' +
              (arSum.belowThresholdUsers > 0 ? (' · 另有 ' + esc(arSum.belowThresholdUsers) + ' 位不足 0.005 门槛继续累加（共 ' + fmtNum(arSum.belowThresholdAil || 0, 4) + ' AiLGNS）') : "") +
              (!arSum.hasOpenBatch ? ' <span class="warn">· ⚠️ 当前无开放募集期次，请先新开一期再执行</span>' : "") +
            '</div>' +
            '<button type="button" class="lm-mini-btn hi" id="lm-op-autoreinv"' + (busy || hasPendingResync || !arSum.hasOpenBatch ? " disabled" : "") + '>🔁 ' + (arResumeCursor ? "继续执行默认自动复投（续跑）" : ("一键执行默认自动复投（最多 " + esc(arSum.candidateUsers) + " 人）")) + '</button>' +
          "</div>";
      } else {
        autoReinvAdmHtml =
          '<div class="lm-m-note lm-mt8 lm-ar-adm calm">' +
            '<div class="lm-ar-adm-txt">🔁 <b>全员默认自动复投（≥ 0.005 AiLGNS）：</b>当前无待归集达标客户' +
              (arSum.belowThresholdUsers > 0 ? (' · 另有 ' + esc(arSum.belowThresholdUsers) + ' 位未满 0.005 门槛自动累加中（共 ' + fmtNum(arSum.belowThresholdAil || 0, 4) + ' AiLGNS）') : "") +
            '</div>' +
          "</div>";
      }
    }

    var wizSection =
      '<div class="lm-wiz">' +
        wizHeroHtml +
        recentLaunchHtml +
        resyncCardHtml +
        vaultCashflowHtml +
        autoReinvAdmHtml +
        v2UpgradeHtml +
        prepReinvHtml +
        batchDraftTopHtml +
        payDraftTopHtml +
        wizGridHtml +
        '<div class="lm-wiz-foot">🛡️ <b>零私钥上网 + ' + (hasV2Deployed ? "V2 链上订单防重" : "多重防重") + ' + 分池按在池时长精确结算：</b>两池 LP 严禁混算，每笔领息按真实池子与毫秒在池权重精确归属，专户私钥永远留在您自己钱包里。</div>' +
      "</div>";

    // 先快照当前展开的折叠面板，避免重绘时闪退收起
    Array.prototype.forEach.call(body.querySelectorAll("details.lm-adm-fold[data-fold]"), function (el) {
      var fk = el.getAttribute("data-fold");
      if (fk) admFoldOpen[fk] = !!el.open;
    });
    var openBatchesFold = admFoldOpen.batches !== undefined ? !!admFoldOpen.batches : (!needBind && opens2.length === 0);
    var openPayHarvFold = admFoldOpen.payharv !== undefined ? !!admFoldOpen.payharv : !!hasAnyDraft;
    var openBlFold = !!admFoldOpen.bl;
    var openVaultFold = admFoldOpen.vault !== undefined ? !!admFoldOpen.vault : !!cfgEditOpen;

    var detailBatchesFold =
      '<details class="lm-adm-fold" data-fold="batches" id="lm-batches-fold"' + (openBatchesFold ? " open" : "") + '>' +
        '<summary><span>🚗 <b>期次管理（开新一期 / 调整倒计时 / 查看排队名单）</b></span><em>' + opens2.length + " 期募集中 ▾</em></summary>" +
        '<div class="lm-af-body">' + batchMgmtCard + "</div>" +
      "</details>";
    var detailPayHarvFold =
      '<details class="lm-adm-fold" data-fold="payharv"' + (openPayHarvFold ? " open" : "") + '>' +
        '<summary><span>💸 <b>收息明细、到期撤出 & 单笔打款队列</b></span><em>' + pendPay.length + " 笔待发 ▾</em></summary>" +
        '<div class="lm-af-body">' + harvCard + payCard + "</div>" +
      "</details>";
    var detailBlFold =
      '<details class="lm-adm-fold" data-fold="bl" id="lm-bl-fold"' + (openBlFold ? " open" : "") + '>' +
        '<summary><span>🛡️ <b>被盗地址黑名单 & EIP-7702 策略管理</b></span><em>' + blList.length + " 冻 · " + safe7List.length + " 白 / " + bad7List.length + " 黑 ▾</em></summary>" +
        '<div class="lm-af-body">' + blCard + p7702Card + "</div>" +
      "</details>";
    var detailVaultFold = needBind
      ? vaultCard
      : '<details class="lm-adm-fold" data-fold="vault"' + (openVaultFold ? " open" : "") + '>' +
          '<summary><span>⚙️ <b>专户钱包余额、链上对账补录与高级参数</b></span><em>' + (vc ? (fmtNum(vc.ailBal, 2) + " AiLGNS · " + fmtNum(vc.daiBal, 1) + " DAI ▾") : "展开 ▾") + "</em></summary>" +
          '<div class="lm-af-body">' + vaultCard + "</div>" +
        "</details>";

    body.innerHTML = wizSection + disputeHoldCard + detailBatchesFold + detailPayHarvFold + detailBlFold + detailVaultFold;
    Array.prototype.forEach.call(body.querySelectorAll("details.lm-adm-fold[data-fold]"), function (el) {
      el.addEventListener("toggle", function () {
        var fk = el.getAttribute("data-fold");
        if (fk) admFoldOpen[fk] = !!el.open;
      });
    });
  }

  function fmtThanksAil(v) {
    var n = Number(v) || 0;
    if (n >= 100) return fmtNum(n, 2);
    if (n >= 10) return fmtNum(n, 3);
    return fmtNum(n, 4);
  }

  function renderThanksWho(addr, isMe) {
    var safeA = low(addr);
    var tag = A.nameTag ? A.nameTag(safeA) : esc(A.short(safeA));
    return '<a class="lm-tk-who" href="#/scan/address/' + esc(safeA) + '" title="' + esc(safeA) + '">' + tag + "</a>" +
      (isMe ? '<i class="lm-tk-me-chip">' + T("本人") + "</i>" : "");
  }

  function vMedal(n) { return '<span class="lm-v3-medal' + (n <= 3 ? " top" : "") + '" data-nolang>' + n + "</span>"; }
  function vMine(it) { return Boolean(account && low(it.a) === low(account)); }
  function vThanksRow(it) {
    return '<div class="lm-v3-row' + (vMine(it) ? " me" : "") + '">' + vMedal(it.rank) + '<div class="lm-v3-row-w">' + renderThanksWho(it.a, vMine(it)) + "</div>" +
      '<div class="lm-v3-row-v"><b class="lm-v3-cell-v" data-nolang>' + fmtThanksAil(it.ail) + '</b><span class="lm-v3-note">' + T("在池") + " " + fmtThanksAil(it.activeAil) + " · " + it.count + " " + T("笔贡献") + "</span></div></div>";
  }

  function renderThanksPreview() {
    var tb = apiData && apiData.thanksBoard;
    if (!tb || !Array.isArray(tb.top) || !tb.top.length) return "";
    return "<section>" + vHead("🏆 " + T("AiLGNS 感谢排行榜"), '<button type="button" class="lm-v3-lk" data-lmthanks="1">' + T("查看完整榜单") + " ›</button>") +
      '<div class="lm-v3-rows">' + tb.top.slice(0, 3).map(vThanksRow).join("") + "</div></section>";
  }

  function renderThanksBoard() {
    var tb = (apiData && apiData.thanksBoard) || { totalAil: 0, activeAil: 0, contributorCount: 0, top: [], me: null };
    var top = Array.isArray(tb.top) ? tb.top : [], me = tb.me && vMine(tb.me) ? tb.me : null;
    var hero = '<section class="lm-v3-tk"><span class="lm-v3-tag warn">' + T("AiLGNS 社区致谢荣誉榜") + "</span>" +
      '<h3 class="lm-v3-tk-h">' + T("感谢每一位提供 AiLGNS 的伙伴") + "</h3>" +
      '<p class="lm-v3-note">' + T("正是你们源源不断提供单币 AiLGNS，帮助全站 LGNS / gLGNS 客户零滑点快速成团上池。") + "</p>" +
      '<div class="lm-v3-cells three">' + vCell(T("累计贡献总量"), fmtThanksAil(tb.totalAil), "AiLGNS", "gold") + vCell(T("当前在池 / 拼车"), fmtThanksAil(tb.activeAil), "AiLGNS") + vCell(T("累计致谢伙伴"), String(tb.contributorCount || 0), T("位贡献者")) + "</div>" +
      '<button type="button" class="en-go lm-v3-go" data-lmjoinail="1">' + T("我也要出 AiLGNS") + " · " + T("拿 50% · 0 抽成") + "</button></section>";
    if (!top.length) return hero + '<div class="en-empty"><b>' + T("首期感谢榜虚位以待") + "</b><p>" + T("转入单币 AiLGNS 参与拼车并通过链上核验后，将自动登上感谢排行榜。") + "</p></div>";
    var pod = top.slice(0, 3), rest = top.slice(3);
    return hero + (me ? vHead(T("你的排名"), T("感谢你的贡献！")) + '<div class="lm-v3-rows">' + vThanksRow(me) + "</div>" : "") +
      '<div class="lm-v3-podium n' + pod.length + '">' + pod.map(function (it, i) {
        return '<div class="lm-v3-pod r' + (i + 1) + (vMine(it) ? " me" : "") + '">' + vMedal(i + 1) + '<div class="lm-v3-row-w">' + renderThanksWho(it.a, vMine(it)) + "</div>" +
          '<b class="lm-v3-pod-v" data-nolang>' + fmtThanksAil(it.ail) + '</b><span class="lm-v3-note">AiLGNS · ' + T("在池") + " " + fmtThanksAil(it.activeAil) + " · " + it.count + " " + T("笔贡献") + "</span></div>";
      }).join("") + "</div>" +
      (rest.length ? vHead(T("排名 / 贡献伙伴"), "Top " + top.length + " / " + (tb.contributorCount || top.length)) + '<div class="lm-v3-rows">' + rest.map(vThanksRow).join("") + "</div>" : "") +
      '<p class="lm-v3-note">' + T("统计口径：仅计入链上核验通过的有效 AiLGNS 拼车份额（已自动剔除退款及撤销订单）；展示主域名或脱敏地址，点击即可在中文账本核验链上记录。") + "</p>";
  }

  function renderImpactHighlight(list) {
    var stStats = (apiData && apiData.stats) || {};
    var sumNet = 0;
    (list || []).forEach(function (s) { sumNet += Number(s && s.netAil) || 0; });
    var lpNetAil = Number(stStats.totalDistributedNetAil) || sumNet || 0;
    var ailPx = (poolInfo && poolInfo.ailPx) || (apiData && apiData.chain && apiData.chain.ailPx) || 0;
    var lpNetDai = lpNetAil > 0 && ailPx > 0 ? lpNetAil * ailPx : 0;
    var otcDai = otcSavedAll && otcSavedAll.dai > 0 ? otcSavedAll.dai : 0;
    var otcN = otcSavedAll && otcSavedAll.n > 0 ? otcSavedAll.n : 0;
    var totalDai = lpNetDai + otcDai;
    var activePos = Number(stStats.activePositions || stStats.activeEntries) || 0;
    var settleCnt = (list || []).length;
    if (!(lpNetAil > 0 || otcDai > 0)) return "";
    var totalHtml = totalDai > 0
      ? ('<b class="lm-imp-tot" data-nolang>' + fmtUsdEst(totalDai) + ' <small>DAI</small></b>')
      : ('<b class="lm-imp-tot" data-nolang>' + fmtNum(lpNetAil, 2) + ' <small>AiLGNS</small></b>');
    var otcValHtml = otcDai > 0
      ? ('<b data-nolang>' + fmtUsdEst(otcDai) + ' <small>DAI</small></b>')
      : ('<b class="muted">' + T("同步中…") + '</b>');
    var otcSubHtml = otcDai > 0
      ? ((otcN > 0 ? (fmtNum(otcN, 0) + " " + T("笔链上成交") + " · ") : "") + T("对比 DEX 实省滑点与卖税"))
      : T("正在读取全站 OTC 链上省费统计");
    return '<section class="lm-impact">' +
      '<div class="lm-imp-hd"><b>✨ ' + T("AiLGNS 生态客户真实价值看板") + '</b><span class="lm-imp-pill">' + T("链上可验 · 实时累计") + '</span></div>' +
      '<div class="lm-imp-hero">' +
        '<span class="lm-imp-lb">' + T("累计为生态客户创造总收益") + '</span>' +
        totalHtml +
        '<span class="lm-imp-sub">' + T("LP 拼车累计净分红折合 DAI + OTC 担保对比 DEX 实省总额") + '</span>' +
      '</div>' +
      '<div class="lm-imp-grid">' +
        '<div class="lm-imp-card lp">' +
          '<span class="lm-imp-clb">🚗 ' + T("LP 拼车累计净收益") + '</span>' +
          '<b data-nolang>' + fmtNum(lpNetAil, 2) + ' <small>AiLGNS</small></b>' +
          '<small>' + (lpNetDai > 0 ? ("≈ " + fmtUsdEst(lpNetDai) + " DAI · ") : "") + (settleCnt > 0 ? (T("已分账") + " " + settleCnt + " " + T("期")) : T("每 3 天链上分账")) + (activePos > 0 ? (" · " + fmtNum(activePos, 0) + " " + T("份在池")) : "") + '</small>' +
        '</div>' +
        '<div class="lm-imp-card otc">' +
          '<span class="lm-imp-clb">💚 ' + T("OTC 累计为客户多赚") + '</span>' +
          otcValHtml +
          '<small>' + otcSubHtml + '</small>' +
        '</div>' +
      '</div>' +
    '</section>';
  }

  function renderSettleList() {
    var list = (apiData && apiData.settles) || [];
    var impactHtml = renderImpactHighlight(list);
    if (!list.length) return impactHtml;
    var latest = list[0];
    var rows = list.slice(0, 12).map(function (st) {
      return '<div class="lm-st-row">' +
        '<div><b>' + fmtDateTime(st.at) + '</b><small>' + (st.poolId === "glgns" ? "AiLGNS/gLGNS" : st.poolId === "lgns" ? "AiLGNS/LGNS" : T("全部活跃池")) + " · " + (st.entryCount || st.posCount || 0) + " " + T("份") + "</small></div>" +
        '<div class="lm-st-r"><b>' + T("净分") + " " + fmtNum(st.netAil, 4) + ' AiLGNS</b><small>' + T("毛") + " " + fmtNum(st.grossAil, 4) + " · " + T("已扣除涡轮成本") + ' · <a href="#/scan/' + esc(st.unlockTx) + '">' + T("查链上") + "</a></small></div>" +
      "</div>";
    }).join("");
    var foldHtml = '<details class="lm-settles-fold">' +
      '<summary class="lm-settles-sum">' +
        '<div class="lm-settles-sum-l"><b>📢 ' + T("历期 541 分账公示") + '</b><small>' + T("共") + " " + list.length + " " + T("期") + (latest ? (' · ' + T("最新净分") + ' <span class="lm-nw" data-nolang>' + fmtNum(latest.netAil, 4) + " AiLGNS</span>") : "") + '</small></div>' +
        '<span class="lm-fold-act"><span class="lm-fold-open">' + T("展开明细") + '</span><span class="lm-fold-close">' + T("收起明细") + '</span><i>▾</i></span>' +
      '</summary>' +
      '<div class="lm-settles-body">' + rows + '</div>' +
    '</details>';
    return '<div class="lm-settles">' + impactHtml + foldHtml + "</div>";
  }

  function paintAll() { paintHero(); paintTabs(); paintBody(true); wire(); ensureCountdownTimer(); }

  function wire() {
    var root = document.getElementById("lm-root"); if (!root) return;
    var doConn = function () {
      try { K().useMarket("ailgns"); } catch (e) {}
      K().connect().then(function (a) {
        invalidateApiInFlight();
        account = low(a);
        if (apiData && !isAdminRoute()) stripPersonalFields(apiData);
        return refreshAll({ fresh: false });
      }, function (e) { say(K().niceError(e), "bad"); });
    };
    var c1 = document.getElementById("lm-conn"), c2 = document.getElementById("lm-conn2"), rf = document.getElementById("lm-ref"), rm = document.getElementById("lm-retry-mine");
    if (c1) c1.onclick = doConn;
    if (c2) c2.onclick = doConn;
    if (rf) rf.onclick = function () { refreshAll({ fresh: true }); };
    if (rm) rm.onclick = function () {
      personalSyncFailed = false;
      paintBody();
      refreshAll({ initial: false, fresh: false });
    };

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
    var arTog = document.getElementById("lm-ar-toggle");
    if (arTog) arTog.onclick = function () { doToggleAutoReinvest(arTog.getAttribute("data-ar-next") === "1"); };
    var smBtn1 = document.getElementById("lm-sync-me"); if (smBtn1) smBtn1.onclick = doSyncMyTransfers;
    var smBtn2 = document.getElementById("lm-sync-me2"); if (smBtn2) smBtn2.onclick = doSyncMyTransfers;
    var myW7Btn = document.getElementById("lm-my-w7702");
    if (myW7Btn) myW7Btn.onclick = function () { openUser7702WaiverModal(apiData && apiData.myEip7702); };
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
    Array.prototype.forEach.call(root.querySelectorAll("[data-lmthanks]"), function (b) {
      b.onclick = function () {
        tab = "thanks"; say("", ""); paintAll();
        var tbEl = document.getElementById("lm-tabs");
        if (tbEl && tbEl.scrollIntoView) try { tbEl.scrollIntoView({ behavior: "smooth", block: "nearest" }); } catch (e) {}
      };
    });
    Array.prototype.forEach.call(root.querySelectorAll("[data-lmjoinail]"), function (b) {
      b.onclick = function () {
        tab = "match"; pickCoin("ailgns"); amtStr = ""; say("", ""); paintAll();
        var tbEl = document.getElementById("lm-tabs");
        if (tbEl && tbEl.scrollIntoView) try { tbEl.scrollIntoView({ behavior: "smooth", block: "nearest" }); } catch (e) {}
      };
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
    Array.prototype.forEach.call(root.querySelectorAll("[data-vfillclr]"), function (b) {
      b.onclick = function () { clearVfillOpKey(b.getAttribute("data-vfillclr") || ""); };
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
    var bBatchPay = document.getElementById("lm-op-batchpay");
    if (bBatchPay) bBatchPay.onclick = openAdminBatchPayModal;
    var bClaimAll = document.getElementById("lm-op-claimall");
    if (bClaimAll) bClaimAll.onclick = opClaimAllGauges;
    Array.prototype.forEach.call(root.querySelectorAll("[data-settlebp]"), function (b) {
      b.onclick = function () {
        var di = Number(b.getAttribute("data-settlebp"));
        var txIn = root.querySelector('[data-bptxin="' + di + '"]');
        doSettleBatchPayDraft(di, txIn ? txIn.value : "");
      };
    });
    Array.prototype.forEach.call(root.querySelectorAll("[data-unlockbp]"), function (b) {
      b.onclick = function () {
        doAuditUnlockPayDraft(Number(b.getAttribute("data-unlockbp")));
      };
    });
    Array.prototype.forEach.call(root.querySelectorAll("[data-wizact]"), function (b) {
      b.onclick = function () {
        var act = b.getAttribute("data-wizact") || "";
        var bid = b.getAttribute("data-wizbid") || "";
        if (act === "step1_refund") { openAdminBatchRefundModal(); }
        else if (act === "step2_launch") { var bt = allB.find(function (x) { return x.id === bid; }); if (bt) opLaunchBatch(bt); }
        else if (act === "step2_open_batches") {
          admFoldOpen.batches = true;
          var bf = document.getElementById("lm-batches-fold");
          if (bf) { bf.open = true; if (bf.scrollIntoView) bf.scrollIntoView({ behavior: "smooth", block: "start" }); }
        }
        else if (act === "step2_create") { admFoldOpen.batches = true; createOpen = true; paintBody(); wire(); }
        else if (act === "step3_claim") { opClaimAllGauges(); }
        else if (act === "step3_activate") { opActivateTurbine(); }
        else if (act === "step3_unlock") { opUnlockAndSettle("auto"); }
        else if (act === "step4_batchpay") { openAdminBatchPayModal(); }
        else if (act === "step4_exit") { var btE = allB.find(function (x) { return x.id === bid; }); opProcessBatchExit(btE || exitBatchOf(bid)); }
        else if (act === "step4_manual_exit") { if (bid) opManualExitTx(bid); }
        else if (act === "step4_scroll_exit") {
          var exEl = document.getElementById("lm-exit-sec");
          if (exEl) {
            var pDet = exEl.closest ? exEl.closest("details") : null;
            if (pDet) pDet.open = true;
            if (exEl.scrollIntoView) exEl.scrollIntoView({ behavior: "smooth", block: "center" });
          }
        }
        else if (act === "step4_keepone") { var pyK = allPay.find(function (x) { return x.id === bid; }); if (pyK) opPayPayout(pyK, true); }
      };
    });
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
    var depV2Btn = document.getElementById("lm-deploy-v2");
    if (depV2Btn) depV2Btn.onclick = doDeployBatchSender;
    Array.prototype.forEach.call(root.querySelectorAll("[data-recreinv]"), function (b) {
      b.onclick = function () { doReconcilePreparedReinvest(b.getAttribute("data-recreinv"), false); };
    });
    Array.prototype.forEach.call(root.querySelectorAll("[data-recreinv-rej]"), function (b) {
      b.onclick = function () { doReconcilePreparedReinvest(b.getAttribute("data-recreinv-rej"), true); };
    });
    Array.prototype.forEach.call(root.querySelectorAll("[data-settlebdr]"), function (b) {
      b.onclick = function () {
        var di = Number(b.getAttribute("data-settlebdr"));
        var txIn = root.querySelector('[data-bdrtxin="' + di + '"]');
        doSettleBatchDraft(di, txIn ? txIn.value : "");
      };
    });
    Array.prototype.forEach.call(root.querySelectorAll("[data-unlockbdr]"), function (b) {
      b.onclick = function () {
        doAuditUnlockRfDraft(Number(b.getAttribute("data-unlockbdr")));
      };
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
    var ou = document.getElementById("lm-op-unlock"); if (ou) ou.onclick = function () { opUnlockAndSettle("auto"); };
    var sg = document.getElementById("lm-settle-go"); if (sg) sg.onclick = opManualSettleTx;
    var scBtn = document.getElementById("lm-op-syncclaims"); if (scBtn) scBtn.onclick = opSyncClaimLedger;
    var daBtn = document.getElementById("lm-op-disauto"); if (daBtn) daBtn.onclick = opDisableVaultAutoMatch;
    var arRunBtn = document.getElementById("lm-op-autoreinv"); if (arRunBtn) arRunBtn.onclick = opRunAutoReinvestManual;
    var cfUnBtn = document.getElementById("lm-cf-unlock"); if (cfUnBtn) cfUnBtn.onclick = function () { if (!busy) opUnlockAndSettle("auto"); };
    var cfOtcBtn = document.getElementById("lm-cf-otc");
    if (cfOtcBtn) cfOtcBtn.onclick = function (e) {
      e.preventDefault();
      var q = String(cfOtcBtn.getAttribute("data-cf-qty") || "").trim();
      var v = String(cfOtcBtn.getAttribute("data-cf-vault") || "").trim().toLowerCase();
      if (!/^\d+(?:\.\d{1,4})?$/.test(q) || !(Number(q) >= 0.01) || !/^0x[0-9a-f]{40}$/.test(v)) {
        location.hash = "#/otc/ailgns/sell";
        return;
      }
      var ts = Date.now();
      var nonce = ts.toString(36) + "_" + Math.random().toString(36).slice(2, 10);
      var ticketKey = "otc:lp_ticket:" + nonce;
      var stored = false;
      try {
        sessionStorage.setItem(ticketKey, JSON.stringify({
          nonce: nonce, qty: q, vault: v, market: "ailgns", side: "sell", ts: ts, used: false
        }));
        stored = sessionStorage.getItem(ticketKey) !== null;
      } catch (err) { stored = false; }
      if (!stored) {
        // 存储不可用时严格 fail-closed：仅跳转纯卖单页，绝不传递可重放预填参数
        location.hash = "#/otc/ailgns/sell";
        return;
      }
      location.hash = "#/otc/ailgns/sell?from=lpmatch&ts=" + ts + "&nonce=" + encodeURIComponent(nonce) + "&vault=" + encodeURIComponent(v) + "&qty=" + encodeURIComponent(q);
    };
    Array.prototype.forEach.call(root.querySelectorAll("[data-resync-prev]"), function (b) {
      b.onclick = function () { opPreviewResync(b.getAttribute("data-resync-prev")); };
    });
    Array.prototype.forEach.call(root.querySelectorAll("[data-resync-run]"), function (b) {
      b.onclick = function () { opRunResync(b.getAttribute("data-resync-run")); };
    });

    Array.prototype.forEach.call(root.querySelectorAll("[data-opbexit]"), function (b) {
      b.onclick = function () { var bt = allB.find(function (x) { return x.id === b.getAttribute("data-opbexit"); }); opProcessBatchExit(bt || exitBatchOf(b.getAttribute("data-opbexit"))); };
    });
    Array.prototype.forEach.call(root.querySelectorAll("[data-oplaunchok]"), function (b) {
      b.onclick = function () {
        var bt = allB.find(function (x) { return x.id === b.getAttribute("data-oplaunchok"); });
        if (bt) openLaunchSuccessModal(bt, null, bt.addLpTx, bt.stakeTx);
      };
    });
    Array.prototype.forEach.call(root.querySelectorAll("[data-opabortl]"), function (b) {
      b.onclick = function () { opAbortLaunchExecuting(b.getAttribute("data-opabortl"), b.getAttribute("data-planid") || "", b.getAttribute("data-proofid") || ""); };
    });
    Array.prototype.forEach.call(root.querySelectorAll("[data-opaborte]"), function (b) {
      b.onclick = function () { opAbortExitExecuting(b.getAttribute("data-opaborte"), b.getAttribute("data-planid") || "", b.getAttribute("data-proofid") || ""); };
    });
    Array.prototype.forEach.call(root.querySelectorAll("[data-opmex]"), function (b) {
      b.onclick = function () { opManualExitTx(b.getAttribute("data-opmex")); };
    });
    Array.prototype.forEach.call(root.querySelectorAll("[data-oppay]"), function (b) {
      b.onclick = function () { var py = allPay.find(function (x) { return x.id === b.getAttribute("data-oppay"); }); if (py) opPayPayout(py, false); };
    });
    Array.prototype.forEach.call(root.querySelectorAll("[data-opkeep]"), function (b) {
      b.onclick = function () { var py = allPay.find(function (x) { return x.id === b.getAttribute("data-opkeep"); }); if (py) opPayPayout(py, true); };
    });
    var jBl = document.getElementById("lm-jump-bl");
    if (jBl) jBl.onclick = function () {
      var fl = document.getElementById("lm-bl-fold");
      if (fl) fl.open = true;
      var c = document.getElementById("lm-bl-card");
      if (c && c.scrollIntoView) c.scrollIntoView({ behavior: "smooth", block: "start" });
    };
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
    var p77AddSafe = document.getElementById("lm-77-addsafe");
    if (p77AddSafe) p77AddSafe.onclick = function () {
      var aEl = document.getElementById("lm-77-addr"), nEl = document.getElementById("lm-77-note");
      doSet7702Policy(aEl ? aEl.value : "", "safe", nEl ? nEl.value : "");
    };
    var p77AddBad = document.getElementById("lm-77-addbad");
    if (p77AddBad) p77AddBad.onclick = function () {
      var aEl = document.getElementById("lm-77-addr"), nEl = document.getElementById("lm-77-note");
      doSet7702Policy(aEl ? aEl.value : "", "bad", nEl ? nEl.value : "");
    };
    Array.prototype.forEach.call(root.querySelectorAll("[data-p77clr]"), function (b) {
      b.onclick = function () { doSet7702Policy(b.getAttribute("data-p77clr") || "", "clear", ""); };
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
      if (location.hash.indexOf("#/lpmatch/thanks") === 0) tab = "thanks";
      else if (tab === "admin") tab = "match";
    }
    try { if (K() && K().M && K().M().chain !== "anubis") K().useMarket("ailgns"); } catch (e) {}
    if (!hooked && A.wallets && A.wallets.onAccounts) {
      hooked = true;
      try {
        A.wallets.onAccounts(function (a) {
          if (location.hash.indexOf("#/lpmatch") === 0) {
            var na = a && a[0] ? low(a[0]) : null;
            if (na !== account) {
              invalidateApiInFlight();
              account = na;
              if (apiData && !isAdminRoute()) {
                stripPersonalFields(apiData);
                personalLoaded = !account;
              }
              if (A.isCurrent(pageId) && !(modalState && (modalState.kind === "admin_batch_refund" || modalState.kind === "admin_batch_pay" || modalState.running || modalState.deploying))) refreshAll({ fresh: false });
            }
          }
        });
      } catch (e) {}
    }

    var rawNav = admRoute && A.adNav ? A.adNav("lpmatch") : "";
    var navHtml = rawNav
      ? ('<div class="lm-adnav-desk">' + rawNav + "</div>" +
         '<details class="lm-adnav-mob"><summary><span>🧭 后台模块 · <b>LP 拼车</b></span><em>切换页面 ▾</em></summary><div class="lm-adnav-in">' + rawNav + "</div></details>")
      : "";
    var heroHead = admRoute
      ? '<div><h2>' + T("LP 拼车 · 专户工作台") + ' <em class="en-pill">' + T("后台管理") + '</em></h2><p class="en-hsub">' + T("点亮灯数字即可 · 到点自动提醒") + "</p></div>"
      : '<div><h2>' + T("LP 拼车") + ' <em class="en-pill">' + T("541 分账") + "</em></h2></div>";
    var heroRulesRow = admRoute
      ? ""
      : '<div class="lm-hsub-split" aria-label="分账规则"><span class="lm-nw">' + T("AiLGNS 50%（0抽成）") + '</span><span class="lm-nw">' + T("对手币 40%") + '</span><span class="lm-nw">' + T("平台 10%") + '</span><span class="lm-nw">' + T("锁30天") + "</span></div>";
    var faqHtml = admRoute ? "" : (
        '<section class="card en-faq">' +
          '<details class="lm-fold"><summary class="lm-faq-sum"><b>❓ ' + T("规则与常见问题（5 条）") + '</b><span class="muted">›</span></summary>' +
            '<ol class="en-pl-ol lm-mt8">' +
              '<li><b>' + T("每期拼车节奏是怎么安排的？") + '</b><small>' + T("每期固定 3 天周期 = 2 天拼车倒计时（AiLGNS / gLGNS / LGNS 三币不限额参与）+ 1 天统一处理期（截止收单，专户对账核验并集中办理发车前退款）。处理期结束后按已配平量统一 0 税加池发车；未配满余量按先到先得自动顺延下期队首（0 损耗、无需重转）。") + "</small></li>" +
              '<li><b>' + T("误转或临时不想拼了，发车前可以退款或撤销退款吗？") + '</b><small>' + T("可以！无论是 2 天拼车期内还是截止后的 1 天处理期内，只要尚未发车上池，随时可在「我的份额」点「申请退回」（0 Gas 签名、不花钱），系统立即锁定不参与发车，经链上逐笔核验后原路退回钱包；若改变主意想继续拼车，在专户打款前随时可点「撤销退款，恢复拼车」一键重回队列。发车上池后则进入 30 天锁定期。") + "</small></li>" +
              '<li><b>' + T("收益怎么算？多久结一次？") + '</b><small>' + T("平台自有 DAI 垫付官方涡轮，每 3 天统一收割解锁一次；扣除涡轮成本后，余下净收益 50% 给 AiLGNS 端（0 平台抽成）、40% 给 gLGNS/LGNS 端、10% 给平台。") + "</small></li>" +
              '<li><b>' + T("满 30 天不想撤怎么办？") + '</b><small>' + T("满 30 天后默认自动续期继续吃息，完全不用操作、也不用被扣官方 5% POL；想撤出时点一下「我要撤出」，排入下一次 3 天结算日只撤申请撤出的那部分。") + "</small></li>" +
              '<li><b>' + T("撤回是单币吗？数量会变吗？") + '</b><small>' + T("撤回仍退回你当初投入的同一种单币（0 卖税）。因官方撤押扣 5% POL 及期间币价波动，退回的单币数量可能略多或略少于投入时，按实际拆池所得占比分配。") + "</small></li>" +
            "</ol>" +
          "</details>" +
          '<div class="lm-foot-adm"><a class="en-next-lk" href="#/earn">💧 ' + T("自建双币 LP → 流动性助手") + "</a></div>" +
        "</section>"
    );

    A.app.innerHTML =
      '<div class="u2d en lm' + (admRoute ? " lm-adm" : "") + '" id="lm-root">' +
        navHtml +
        '<section class="en-hero' + (admRoute ? " lm-hero-adm" : "") + '">' +
          '<div class="en-htop">' +
            '<div class="en-hl">' +
              '<span class="en-hico lm-hico"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 7m-4 0a4 4 0 1 0 8 0a4 4 0 1 0 -8 0"/><path d="M3 21v-2a4 4 0 0 1 4 -4h4a4 4 0 0 1 4 4v2"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/><path d="M21 21v-2a4 4 0 0 0 -3 -3.85"/></svg></span>' +
              heroHead +
            "</div>" +
            '<div class="en-wal" id="lm-wal"></div>' +
          "</div>" +
          heroRulesRow +
          '<div id="lm-hero-stage"' + (admRoute ? " hidden" : "") + ">" + (admRoute ? "" : renderHeroSkeletonHtml()) + "</div>" +
          '<div class="lm-stats' + (admRoute ? "" : " lm-v3-kpis") + '">' +
            '<div><span>' + (admRoute ? T("最高年化") : T("最高复利年化")) + '</span><b class="hi" id="lm-k-apr">…</b><small id="lm-k-apr-s">' + T("AiLGNS 复利年化") + "</small></div>" +
            '<div><span>' + T("本期已上车") + '</span><b id="lm-k-bt">—</b><small id="lm-k-bt-s"></small></div>' +
            '<div><span>' + (admRoute ? T("累计分红 / 在途") : T("累计 541 分红")) + '</span><b class="ok" id="lm-k-dist">—</b><small id="lm-k-dist-s"></small></div>' +
          "</div>" +
        "</section>" +
        '<section class="card en-card">' +
          '<div class="en-tabs lm-tabs" id="lm-tabs"' + (admRoute ? " hidden" : "") + "></div>" +
          '<div class="en-say" id="lm-say" hidden></div>' +
          '<div id="lm-body">' + (admRoute ? ('<div class="en-loading">' + T("正在读取专户工作台数据…") + "</div>") : renderBodySkeletonHtml()) + "</div>" +
        "</section>" +
        faqHtml +
        '<div class="modal" id="lm-modal" hidden></div>' +
      "</div>";

    syncSrvClock();
    if (!admRoute) paintTabs();
    apiAuthPid = 0;
    apiAuthAcct = "";
    personalLoaded = false;
    personalLoadedAcct = "";
    personalSyncFailed = false;

    // L0（0ms 秒开）：前台客户页优先按账户命中 sessionStorage，未命中时无论是否已连钱包都先用脱敏公开 localStorage 瞬间画出舞台与翻页时钟
    if (!admRoute) {
      try {
        var swrP = JSON.parse(sessionStorage.getItem(SWR_KEY + ":pool2") || "null");
        if (!(swrP && swrP.at && (Date.now() - swrP.at < 300000) && swrP.pools)) {
          swrP = JSON.parse(localStorage.getItem(SWR_POOL_KEY) || "null");
        }
        if (swrP && swrP.at && (Date.now() - swrP.at < 1800000) && swrP.pools && !poolInfo) {
          var hp0 = hydratePoolInfo(swrP);
          if (hp0) poolInfo = hp0;
        }
        var swrA = JSON.parse(sessionStorage.getItem(SWR_KEY) || "null");
        var swrHit = (swrA && swrA.at && (Date.now() - swrA.at < 300000) && swrA.api && swrA.api.ok && !swrA.api.isAdmin && String(swrA.a || "") === String(account || ""))
          ? swrA.api
          : null;
        var swrIsPersonal = !!swrHit;
        if (!swrHit) {
          var swrPub = JSON.parse(localStorage.getItem(SWR_PUB_KEY) || "null");
          if (swrPub && swrPub.at && (Date.now() - swrPub.at < 1800000) && swrPub.api && swrPub.api.ok && !swrPub.api.isAdmin) {
            swrHit = swrPub.api;
          }
        }
        if (swrHit) {
          apiData = applyGuardToApi(swrHit);
          if (!swrIsPersonal) stripPersonalFields(apiData);
          personalLoaded = swrIsPersonal || !account;
          personalLoadedAcct = swrIsPersonal ? (account || "") : "";
          personalSyncFailed = false;
          if (!poolInfo && apiData.poolInfo) {
            var hp1 = hydratePoolInfo(apiData.poolInfo);
            if (hp1) poolInfo = hp1;
          }
          autoPickDefaultCoin();
          paintAll();
        }
      } catch (e) {}
    }

    // L1（0ms 并行边缘热缓存）：客户页不等 silentAccount()，第 0 毫秒直打无参 /api/lpmatch 命中香港+CF 边缘缓存，~100ms 呈现完整翻页时钟与拼车期次
    var pubFastP = !admRoute ? loadPublicFast(id) : null;

    // L2（钱包探测 + 静默个人同步）：前台最多等 220ms；若未连钱包直接复用 L1 响应零重复请求；已连钱包在后台静默补齐个人份额
    var started = false;
    var kick = function () {
      if (started || !A.isCurrent(id)) return;
      started = true;
      if (!admRoute && !account && pubFastP) {
        pubFastP.then(function (pubRes) {
          if (!A.isCurrent(id)) return;
          if (account) {
            refreshAll({ initial: true, fresh: false });
            return;
          }
          if (pubRes && apiData) {
            var rp = function () { if (A.isCurrent(id) && apiData) paintAll(); };
            loadVaultTurbine().then(rp);
            loadDomainVerify().then(rp);
            loadOtcSaved().then(rp);
            if (!hasFreshServerPools(apiData)) loadPools().then(rp);
            return;
          }
          refreshAll({ initial: true, fresh: false });
        });
        return;
      }
      refreshAll({ initial: true, fresh: false });
    };
    var sa = K() && K().silentAccount ? K().silentAccount() : Promise.resolve();
    var fastT = setTimeout(kick, admRoute ? 650 : 220);
    sa.then(function () {
      clearTimeout(fastT);
      var na = low(K().account() || "") || null;
      var changed = na !== account;
      if (changed) {
        invalidateApiInFlight();
        account = na;
        if (apiData && !admRoute) {
          stripPersonalFields(apiData);
          personalLoaded = !account;
        }
      } else {
        account = na;
      }
      if (!started) kick();
      else if (changed && A.isCurrent(id)) refreshAll({ initial: true, fresh: false });
    }, function () {
      clearTimeout(fastT);
      kick();
    });
  }

  A.pages.lpmatch = renderPage;
})();
