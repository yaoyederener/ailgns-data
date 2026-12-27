// 🐲 创世十二生肖 · 星穹琉璃灵曜守护神视频 NFT 空投与独立交易市场（最终定版隐藏预览 #/zodiac-preview）
// 严格站长口令门禁（FEEDBACK_KEY / BACKUP_KEY），前端全站零公开入口，仅限站长验收。
(function () {
"use strict";
var A = window.AIL, D = document;
var esc = A.esc || function (s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
  });
};
var gid = function (id) { return D.getElementById(id); };
var qsa = function (sel, root) { return [].slice.call((root || A.app).querySelectorAll(sel)); };
var hit = function (e, sel) { return e && e.target && e.target.closest ? e.target.closest(sel) : null; };
var lc = function (s) { return String(s == null ? "" : s).trim().toLowerCase(); };
var isAddr = function (s) { return typeof s === "string" && /^0x[0-9a-f]{40}$/i.test(s.trim()); };
var sAddr = function (a) { a = String(a || ""); return a.length === 42 ? (a.slice(0, 6) + "…" + a.slice(-4)) : a; };
var fm = function (v, d) {
  var n = Number(v);
  return isFinite(n) ? n.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: d == null ? 2 : d }) : "—";
};
var tm = function (t) {
  if (!t) return "—";
  var x = new Date(Number(t) + 8 * 3600e3);
  return (x.getUTCMonth() + 1) + "/" + x.getUTCDate() + " " + String(x.getUTCHours()).padStart(2, "0") + ":" + String(x.getUTCMinutes()).padStart(2, "0");
};
var ownerKey = function () { try { return localStorage.getItem("fbKey") || localStorage.getItem("ptnKey") || ""; } catch (e) { return ""; } };
var saveOwnerKey = function (v) { try { if (v) { localStorage.setItem("fbKey", v); localStorage.setItem("ptnKey", v); } else { localStorage.removeItem("fbKey"); localStorage.removeItem("ptnKey"); } } catch (e) {} };
var mkReqId = function () { return "rq_" + Date.now() + "_" + Math.random().toString(36).slice(2, 10); };
var isTouch = function () { try { return window.matchMedia && (window.matchMedia("(pointer: coarse)").matches || window.matchMedia("(prefers-reduced-motion: reduce)").matches); } catch (e) { return false; } };
var copyText = function (txt) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(txt);
  } catch (e) {}
  try {
    var ta = D.createElement("textarea"); ta.value = txt; ta.style.position = "fixed"; ta.style.opacity = "0";
    D.body.appendChild(ta); ta.select(); D.execCommand("copy"); ta.remove();
  } catch (e) {}
};

var FINAL_ART = { key: "crystal", name: "星穹琉璃", desc: "全套 12 生肖 + 守护神 · 钻石切面光学水晶 × 五行光脉 × 星轨仪 · 10 秒零水印原生生肖音效", overrides: {} };

var SYNERGY_HIGH = {
  "帝金:火象": 1, "帝金:风象": 1, "阳火:火象": 1, "阳火:风象": 1, "雷木:火象": 1, "雷木:风象": 1,
  "锐金:土象": 1, "霞金:火象": 1, "幽火:水象": 1, "玄水:水象": 1, "厚土:土象": 1, "月木:水象": 1,
  "润土:土象": 1, "星土:风象": 1, "福水:水象": 1
};

function readHashParam(name) {
  try {
    var h = String(location.hash || "");
    var qi = h.indexOf("?");
    if (qi < 0) return "";
    var p = new URLSearchParams(h.slice(qi + 1));
    return lc(p.get(name) || "");
  } catch (e) { return ""; }
}

function initialVer() { return "l"; }
function initialArt() { return "crystal"; }

var MOUNT_SEQ = 0;
var ACTIVE_CLEANUP = null;

function isPlainObj(v) { return !!v && typeof v === "object" && !Array.isArray(v); }

function apiReq(method, path, body) {
  var opts = { method: method, cache: "no-store", headers: { "x-key": ownerKey() } };
  if (body != null) { opts.headers["content-type"] = "application/json"; opts.body = JSON.stringify(body); }
  var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
  var timer = null;
  var clearT = function () { if (timer) { clearTimeout(timer); timer = null; } };
  var toNetErr = function (err) {
    clearT();
    var aborted = err && (err.name === "AbortError" || err.name === "TimeoutError");
    return { status: 0, ok: false, parseErr: false, protoErr: false, netErr: true, data: { error: aborted ? "请求超时（25秒未响应）" : ("网络异常：" + ((err && err.message) || err)) } };
  };
  if (ctrl) opts.signal = ctrl.signal;
  var workP = Promise.resolve().then(function () {
    return fetch("/api/zodiac" + (path || ""), opts);
  }).then(function (r) {
    return r.text().then(function (txt) {
      clearT();
      try {
        var j = txt ? JSON.parse(txt) : null;
        if (!isPlainObj(j)) return { status: r.status, ok: false, parseErr: true, protoErr: true, netErr: false, data: { error: "服务响应格式异常（HTTP " + r.status + "）" } };
        if (r.ok && typeof j.ok !== "boolean") return { status: r.status, ok: false, parseErr: false, protoErr: true, netErr: false, data: { error: "服务响应协议字段异常（HTTP " + r.status + "）" } };
        if (!r.ok && j.ok !== undefined && j.ok !== false) return { status: r.status, ok: false, parseErr: false, protoErr: true, netErr: false, data: { error: "服务错误响应协议字段矛盾（HTTP " + r.status + "）" } };
        if (!r.ok || j.ok === false) {
          var hasErrStr = typeof j.error === "string" && j.error.trim().length > 0;
          var badErrType = j.error !== undefined && typeof j.error !== "string";
          if (badErrType || (!hasErrStr && j.conflict !== true)) {
            return { status: r.status, ok: false, parseErr: false, protoErr: true, netErr: false, data: { error: "服务错误响应缺少有效业务字段（HTTP " + r.status + "）" } };
          }
        }
        return { status: r.status, ok: r.ok && j.ok === true, parseErr: false, protoErr: false, netErr: false, data: j };
      } catch (e) {
        return { status: r.status, ok: false, parseErr: true, protoErr: true, netErr: false, data: { error: "服务响应解析异常（HTTP " + r.status + "）" } };
      }
    });
  }).catch(toNetErr);
  var timeoutP = new Promise(function (resolve) {
    timer = setTimeout(function () {
      timer = null;
      if (ctrl) { try { ctrl.abort(); } catch (e) {} }
      resolve({ status: 0, ok: false, parseErr: false, protoErr: false, netErr: true, data: { error: "请求超时（25秒未响应）" } });
    }, 25000);
  });
  return Promise.race([workP, timeoutP]);
}

function isUncertainRes(res) {
  if (!res || res.netErr || res.parseErr || res.protoErr) return true;
  var s = Number(res.status || 0);
  return s === 0 || s >= 500 || s === 408 || s === 429;
}

function safeErrText(res, fallback) {
  var e = res && res.data && res.data.error;
  return (typeof e === "string" && e.trim()) ? e.trim() : fallback;
}

function isValidConflict(res) {
  if (!res || res.netErr || res.parseErr || res.protoErr || res.status !== 409) return false;
  if (!isPlainObj(res.data)) return false;
  if (res.data.ok !== undefined && res.data.ok !== false) return false;
  if (res.data.error !== undefined && typeof res.data.error !== "string") return false;
  return res.data.conflict === true || (typeof res.data.error === "string" && res.data.error.trim().length > 0);
}

function isAuthExpired(res) {
  if (!res || res.parseErr || res.protoErr) return false;
  if (res.status === 401) return true;
  if (res.status === 403 && res.data && typeof res.data.error === "string" && /口令|门禁|预览/.test(res.data.error)) return true;
  return false;
}

var REQ_ID_RE = /^[A-Za-z0-9_.:-]{4,80}$/;

function isValidStats(s) {
  return isPlainObj(s) &&
    typeof s.totalClaimed === "number" && Number.isSafeInteger(s.totalClaimed) && s.totalClaimed >= 0 &&
    typeof s.totalVolumeDai === "number" && isFinite(s.totalVolumeDai) && s.totalVolumeDai >= 0 &&
    typeof s.totalFeeDai === "number" && isFinite(s.totalFeeDai) && s.totalFeeDai >= 0 &&
    (s.floorDai === undefined || s.floorDai === null || (typeof s.floorDai === "number" && isFinite(s.floorDai) && s.floorDai >= 0));
}

function isOptPosVer(v) {
  return v === undefined || v === null || (typeof v === "number" && Number.isSafeInteger(v) && v >= 1);
}

function normSign(v) { return (v === undefined || v === null) ? null : v; }
function isValidSignVal(v, sMap) {
  if (v === undefined || v === null) return true;
  return typeof v === "string" && v.length > 0 && (!sMap || !!sMap[v]);
}

function isValidCardElem(c, zMap, sMap) {
  return isPlainObj(c) &&
    typeof c.cardId === "number" && Number.isSafeInteger(c.cardId) && c.cardId > 0 &&
    isOptPosVer(c.ver) &&
    typeof c.zodiac === "string" && !!c.zodiac && (!zMap || !!zMap[c.zodiac]) &&
    isValidSignVal(c.sign, sMap) &&
    isAddr(c.owner) &&
    (c.genesisNo == null || (typeof c.genesisNo === "number" && Number.isSafeInteger(c.genesisNo) && c.genesisNo >= 1 && c.genesisNo <= 10000)) &&
    typeof c.renameUsed === "boolean" &&
    typeof c.renameCredits === "number" && Number.isSafeInteger(c.renameCredits) && c.renameCredits >= 0 &&
    (c.listedOrderId == null || (typeof c.listedOrderId === "number" && Number.isSafeInteger(c.listedOrderId) && c.listedOrderId >= 0));
}

function isValidListingElem(l, zMap, sMap) {
  return isPlainObj(l) &&
    typeof l.orderId === "number" && Number.isSafeInteger(l.orderId) && l.orderId > 0 &&
    typeof l.cardId === "number" && Number.isSafeInteger(l.cardId) && l.cardId > 0 &&
    isOptPosVer(l.cardVer) &&
    typeof l.zodiac === "string" && !!l.zodiac && (!zMap || !!zMap[l.zodiac]) &&
    isValidSignVal(l.sign, sMap) &&
    isAddr(l.seller) &&
    calcFee(l.priceDai).ok &&
    (l.isMine === undefined || typeof l.isMine === "boolean") &&
    typeof l.renameUsed === "boolean" &&
    typeof l.renameCredits === "number" && Number.isSafeInteger(l.renameCredits) && l.renameCredits >= 0;
}

function isValidTradeElem(t, zMap, sMap) {
  if (!isPlainObj(t)) return false;
  if (typeof t.cardId !== "number" || !Number.isSafeInteger(t.cardId) || t.cardId <= 0) return false;
  if (typeof t.zodiac !== "string" || !t.zodiac || !zMap || !zMap[t.zodiac]) return false;
  if (!isValidSignVal(t.sign, sMap)) return false;
  if (t.buyer != null && !isAddr(t.buyer)) return false;
  if (t.seller != null && !isAddr(t.seller)) return false;
  var hasOrd = t.orderId !== undefined && t.orderId !== null;
  if (hasOrd) {
    if (typeof t.orderId !== "number" || !Number.isSafeInteger(t.orderId) || t.orderId <= 0) return false;
    if (typeof t.id !== "string" || !t.id.trim() || !isAddr(t.buyer) || !isAddr(t.seller)) return false;
    var cf = calcFee(t.priceDai);
    if (!cf.ok) return false;
    var feeU = Math.round(cf.fee * 100000), totU = Math.round(cf.price * 100) * 1000 + feeU;
    if (typeof t.feeDai !== "number" || !isFinite(t.feeDai) || Math.round(t.feeDai * 100000) !== feeU) return false;
    if (typeof t.buyerTotalDai !== "number" || !isFinite(t.buyerTotalDai) || Math.round(t.buyerTotalDai * 100000) !== totU) return false;
    return true;
  }
  if (t.priceDai !== undefined && t.priceDai !== null) {
    var lf = calcFee(t.priceDai);
    if (!lf.ok) return false;
    var lFeeU = Math.round(lf.fee * 100000), lTotU = Math.round(lf.price * 100) * 1000 + lFeeU;
    if (t.feeDai != null && (typeof t.feeDai !== "number" || !isFinite(t.feeDai) || Math.round(t.feeDai * 100000) !== lFeeU)) return false;
    if (typeof t.buyerTotalDai !== "number" || !isFinite(t.buyerTotalDai) || Math.round(t.buyerTotalDai * 100000) !== lTotU) return false;
    return true;
  }
  if (t.feeDai != null) return false;
  return t.buyerTotalDai == null || (typeof t.buyerTotalDai === "number" && isFinite(t.buyerTotalDai) && t.buyerTotalDai > 0);
}

function hasUniqueCards(cards, zMap, sMap) {
  if (!Array.isArray(cards)) return false;
  var seen = Object.create(null);
  for (var i = 0; i < cards.length; i++) {
    var c = cards[i];
    if (!isValidCardElem(c, zMap, sMap) || seen[c.cardId]) return false;
    seen[c.cardId] = 1;
  }
  return true;
}

function hasUniqueListings(listings, zMap, sMap) {
  if (!Array.isArray(listings)) return false;
  var seenOrd = Object.create(null), seenCard = Object.create(null);
  for (var i = 0; i < listings.length; i++) {
    var l = listings[i];
    if (!isValidListingElem(l, zMap, sMap) || seenOrd[l.orderId] || seenCard[l.cardId]) return false;
    seenOrd[l.orderId] = 1;
    seenCard[l.cardId] = 1;
  }
  return true;
}

function listingMatchesCard(l, c) {
  return c.cardId === l.cardId &&
    c.listedOrderId === l.orderId &&
    lc(c.owner) === lc(l.seller) &&
    c.zodiac === l.zodiac &&
    normSign(c.sign) === normSign(l.sign) &&
    c.renameUsed === l.renameUsed &&
    c.renameCredits === l.renameCredits &&
    (c.ver == null ? 1 : c.ver) === (l.cardVer == null ? 1 : l.cardVer);
}

function cardsListingsConsistent(cards, listings) {
  var cById = Object.create(null), lByOrd = Object.create(null);
  for (var i = 0; i < cards.length; i++) cById[cards[i].cardId] = cards[i];
  for (var j = 0; j < listings.length; j++) {
    var l = listings[j];
    lByOrd[l.orderId] = l;
    var owned = cById[l.cardId];
    if (owned && !listingMatchesCard(l, owned)) return false;
  }
  for (var k = 0; k < cards.length; k++) {
    var c = cards[k];
    if ((c.listedOrderId || 0) > 0) {
      var ol = lByOrd[c.listedOrderId];
      if (!ol || !listingMatchesCard(ol, c)) return false;
    }
  }
  return true;
}

function isValidStateSnapshot(s, zMap, sMap) {
  return isPlainObj(s) &&
    hasUniqueCards(s.cards, zMap, sMap) &&
    hasUniqueListings(s.listings, zMap, sMap) &&
    cardsListingsConsistent(s.cards, s.listings) &&
    Array.isArray(s.trades) && s.trades.every(function (t) { return isValidTradeElem(t, zMap, sMap); }) &&
    isPlainObj(s.renames) && isValidStats(s.stats);
}

function isValidCatalog(d) {
  if (!isPlainObj(d) || d.ok !== true) return false;
  if (!Number.isSafeInteger(d.rev) || d.rev < 0) return false;
  if (typeof d.gen !== "string" || !d.gen) return false;
  if (!Array.isArray(d.zodiacs) || !d.zodiacs.length || !Array.isArray(d.signs) || !d.signs.length) return false;
  var zMap = Object.create(null), sMap = Object.create(null);
  for (var i = 0; i < d.zodiacs.length; i++) {
    var z = d.zodiacs[i];
    if (!isPlainObj(z) || typeof z.key !== "string" || !z.key || typeof z.title !== "string" || typeof z.rarity !== "string") return false;
    zMap[z.key] = z;
  }
  for (var j = 0; j < d.signs.length; j++) {
    var s = d.signs[j];
    if (!isPlainObj(s) || typeof s.key !== "string" || !s.key || typeof s.name !== "string" || typeof s.sym !== "string") return false;
    sMap[s.key] = s;
  }
  return isValidStateSnapshot(d.state, zMap, sMap);
}

function validateEligibilityPayload(d, expectedAddr) {
  if (!isPlainObj(d) || d.ok !== true || !isAddr(d.addr) || !Array.isArray(d.genesis) || !Array.isArray(d.normal)) return null;
  if (expectedAddr && lc(d.addr) !== lc(expectedAddr)) return null;
  var seenIds = Object.create(null), seenNos = Object.create(null);
  var cleanGen = [];
  for (var i = 0; i < d.genesis.length; i++) {
    var g = d.genesis[i];
    if (!isPlainObj(g)) return null;
    var gidStr = typeof g.id === "string" ? g.id.trim() : "";
    if (!gidStr || seenIds[gidStr]) return null;
    seenIds[gidStr] = 1;
    if (typeof g.no !== "number" || !Number.isSafeInteger(g.no) || g.no < 1 || g.no > 10000 || seenNos[g.no]) return null;
    seenNos[g.no] = 1;
    if (typeof g.claimed !== "boolean") return null;
    var lbl = typeof g.label === "string" ? g.label : "";
    var dlbl = typeof g.displayLabel === "string" && g.displayLabel ? g.displayLabel : lbl;
    var ccid = typeof g.claimedCardId === "number" && Number.isSafeInteger(g.claimedCardId) && g.claimedCardId >= 0 ? g.claimedCardId : 0;
    cleanGen.push(Object.assign({}, g, { id: gidStr, no: g.no, label: lbl, displayLabel: dlbl, claimedCardId: ccid }));
  }
  var cleanNorm = [];
  for (var j = 0; j < d.normal.length; j++) {
    var n = d.normal[j];
    if (!isPlainObj(n)) return null;
    cleanNorm.push({ label: typeof n.label === "string" ? n.label : "", reason: typeof n.reason === "string" ? n.reason : "普通域名无空投、无改名权" });
  }
  return Object.assign({}, d, {
    addr: lc(d.addr),
    genesis: cleanGen,
    normal: cleanNorm,
    genesisCount: cleanGen.length,
    unclaimedCount: cleanGen.filter(function (x) { return !x.claimed; }).length,
    claimedCount: cleanGen.filter(function (x) { return x.claimed; }).length,
    normalCount: cleanNorm.length
  });
}

function sameCardRepr(a, b) {
  return a.cardId === b.cardId &&
    lc(a.owner) === lc(b.owner) &&
    a.zodiac === b.zodiac &&
    normSign(a.sign) === normSign(b.sign) &&
    (a.genesisNo == null ? null : a.genesisNo) === (b.genesisNo == null ? null : b.genesisNo) &&
    a.renameUsed === b.renameUsed &&
    a.renameCredits === b.renameCredits &&
    (a.listedOrderId || 0) === (b.listedOrderId || 0) &&
    (a.ver || 1) === (b.ver || 1);
}

function sameListingRepr(a, b) {
  var pa = calcFee(a.priceDai), pb = calcFee(b.priceDai);
  return a.orderId === b.orderId &&
    a.cardId === b.cardId &&
    lc(a.seller) === lc(b.seller) &&
    a.zodiac === b.zodiac &&
    normSign(a.sign) === normSign(b.sign) &&
    a.renameUsed === b.renameUsed &&
    a.renameCredits === b.renameCredits &&
    (a.cardVer || 1) === (b.cardVer || 1) &&
    Boolean(a.isMine) === Boolean(b.isMine) &&
    pa.ok && pb.ok && Math.round(pa.price * 100) === Math.round(pb.price * 100);
}

function isValidReceipt(action, d, reqBody, meta) {
  var zMap = meta && meta.zMap, sMap = meta && meta.sMap;
  if (!isPlainObj(zMap) || !Object.keys(zMap).length || !isPlainObj(sMap) || !Object.keys(sMap).length) return false;
  if (!isPlainObj(d) || d.ok !== true) return false;
  if (!Number.isSafeInteger(d.rev) || d.rev < 0 || typeof d.gen !== "string" || !d.gen) return false;
  if (action !== "reset_demo" && reqBody && reqBody.gen && d.gen !== reqBody.gen) return false;
  if (d.cards !== undefined && !hasUniqueCards(d.cards, zMap, sMap)) return false;
  if (d.listings !== undefined && !hasUniqueListings(d.listings, zMap, sMap)) return false;
  if (d.cards !== undefined && d.listings !== undefined && !cardsListingsConsistent(d.cards, d.listings)) return false;
  if (d.trades !== undefined && (!Array.isArray(d.trades) || !d.trades.every(function (t) { return isValidTradeElem(t, zMap, sMap); }))) return false;
  if (d.stats !== undefined && !isValidStats(d.stats)) return false;
  if (action === "claim") {
    if (!Array.isArray(d.cards) || !isValidStats(d.stats) || !Array.isArray(d.minted) || !d.minted.length || !d.minted.every(function (c) { return isValidCardElem(c, zMap, sMap); })) return false;
    if (!reqBody || !Array.isArray(reqBody.genesisIds) || d.minted.length !== reqBody.genesisIds.length) return false;
    var seenCid = Object.create(null), gotNos = [];
    for (var i = 0; i < d.minted.length; i++) {
      var mc = d.minted[i];
      if (seenCid[mc.cardId] || lc(mc.owner) !== lc(reqBody.wallet) || typeof mc.genesisNo !== "number") return false;
      if (mc.sign != null || mc.renameUsed !== false || mc.renameCredits !== 1 || (mc.listedOrderId || 0) !== 0) return false;
      seenCid[mc.cardId] = 1;
      var matchedCards = d.cards.filter(function (cc) { return cc.cardId === mc.cardId; });
      if (matchedCards.length !== 1 || !sameCardRepr(matchedCards[0], mc)) return false;
      gotNos.push(mc.genesisNo);
    }
    if (!meta || !Array.isArray(meta.expectedGenNos)) return false;
    var a1 = gotNos.slice().sort(function (a, b) { return a - b; });
    var a2 = meta.expectedGenNos.slice().sort(function (a, b) { return a - b; });
    return a1.length === a2.length && !a1.some(function (v, idx) { return v !== a2[idx]; });
  }
  if (action === "awaken") {
    if (!Array.isArray(d.cards) || !isValidCardElem(d.card, zMap, sMap) || !reqBody) return false;
    if (typeof reqBody.expectedCardVer !== "number" || !Number.isSafeInteger(reqBody.expectedCardVer) || reqBody.expectedCardVer < 1) return false;
    if (typeof d.card.ver !== "number" || !Number.isSafeInteger(d.card.ver) || d.card.ver !== reqBody.expectedCardVer + 1) return false;
    if (d.card.cardId !== reqBody.cardId || d.card.sign !== reqBody.sign || lc(d.card.owner) !== lc(reqBody.expectedOwner)) return false;
    if (d.card.renameUsed !== false || d.card.renameCredits !== 1 || (d.card.listedOrderId || 0) !== 0) return false;
    if (meta && isPlainObj(meta.origCard)) {
      if (d.card.zodiac !== meta.origCard.zodiac || (d.card.genesisNo == null ? null : d.card.genesisNo) !== meta.origCard.genesisNo) return false;
    }
    var awM = d.cards.filter(function (cc) { return cc.cardId === reqBody.cardId; });
    return awM.length === 1 && sameCardRepr(awM[0], d.card);
  }
  if (action === "rename") {
    if (!Array.isArray(d.cards) || !isValidCardElem(d.card, zMap, sMap) || !isPlainObj(d.rename) || !isPlainObj(d.renames) || !reqBody) return false;
    if (typeof reqBody.expectedCardVer !== "number" || !Number.isSafeInteger(reqBody.expectedCardVer) || reqBody.expectedCardVer < 1) return false;
    if (typeof d.card.ver !== "number" || !Number.isSafeInteger(d.card.ver) || d.card.ver !== reqBody.expectedCardVer + 1) return false;
    if (!meta || !isPlainObj(meta.origCard) || typeof meta.origCard.sign !== "string" || !meta.origCard.sign || typeof meta.origCard.zodiac !== "string" || !meta.origCard.zodiac) return false;
    if (d.card.cardId !== reqBody.cardId || lc(d.card.owner) !== lc(reqBody.expectedOwner) || d.card.renameUsed !== true || d.card.renameCredits !== 0 || (d.card.listedOrderId || 0) !== 0) return false;
    if (d.card.sign !== meta.origCard.sign || d.card.zodiac !== meta.origCard.zodiac || (d.card.genesisNo == null ? null : d.card.genesisNo) !== meta.origCard.genesisNo) return false;
    if (d.rename.genesisNo !== reqBody.genesisNo || typeof d.rename.newLabel !== "string" || lc(d.rename.newLabel) !== lc(reqBody.newLabel)) return false;
    if (typeof d.rename.feeDai !== "number" || !Number.isSafeInteger(d.rename.feeDai) || d.rename.feeDai < 0 || d.rename.feeDai !== reqBody.expectedFeeDai) return false;
    var renRec = d.renames[String(reqBody.genesisNo)];
    if (!isPlainObj(renRec) || renRec.genesisNo !== reqBody.genesisNo || typeof renRec.newLabel !== "string" || lc(renRec.newLabel) !== lc(reqBody.newLabel)) return false;
    if (typeof renRec.feeDai !== "number" || !Number.isSafeInteger(renRec.feeDai) || renRec.feeDai !== d.rename.feeDai) return false;
    var rnM = d.cards.filter(function (cc) { return cc.cardId === reqBody.cardId; });
    return rnM.length === 1 && sameCardRepr(rnM[0], d.card);
  }
  if (action === "list") {
    if (!Array.isArray(d.cards) || !Array.isArray(d.listings) || !isValidStats(d.stats) || !isValidListingElem(d.listing, zMap, sMap) || !reqBody) return false;
    if (typeof reqBody.cardId !== "number" || !Number.isSafeInteger(reqBody.cardId) || reqBody.cardId <= 0) return false;
    if (typeof reqBody.expectedCardVer !== "number" || !Number.isSafeInteger(reqBody.expectedCardVer) || reqBody.expectedCardVer < 1) return false;
    if (typeof d.listing.cardVer !== "number" || !Number.isSafeInteger(d.listing.cardVer) || d.listing.cardVer !== reqBody.expectedCardVer + 1) return false;
    var rPx = calcFee(d.listing.priceDai), ePx = calcFee(reqBody.priceDai);
    if (d.listing.cardId !== reqBody.cardId || lc(d.listing.seller) !== lc(reqBody.expectedOwner) || !rPx.ok || !ePx.ok || Math.round(rPx.price * 100) !== Math.round(ePx.price * 100)) return false;
    var lM = d.listings.filter(function (x) { return x.orderId === d.listing.orderId; });
    if (lM.length !== 1 || !sameListingRepr(lM[0], d.listing)) return false;
    var cM = d.cards.filter(function (cc) { return cc.cardId === reqBody.cardId; });
    return cM.length === 1 && cM[0].ver === reqBody.expectedCardVer + 1 && listingMatchesCard(d.listing, cM[0]);
  }
  if (action === "cancel") {
    if (!Array.isArray(d.cards) || !Array.isArray(d.listings) || !isValidStats(d.stats) || !reqBody) return false;
    if (typeof reqBody.orderId !== "number" || !Number.isSafeInteger(reqBody.orderId) || reqBody.orderId <= 0) return false;
    if (!meta || typeof meta.expectedCardId !== "number" || !Number.isSafeInteger(meta.expectedCardId) || meta.expectedCardId <= 0) return false;
    if (typeof d.orderId !== "number" || !Number.isSafeInteger(d.orderId) || d.orderId !== reqBody.orderId) return false;
    if (d.cardId !== undefined && d.cardId !== meta.expectedCardId) return false;
    if (d.listings.some(function (x) { return x.orderId === reqBody.orderId; })) return false;
    if (d.cards.some(function (cc) { return cc.listedOrderId === reqBody.orderId; })) return false;
    var canCardM = d.cards.filter(function (cc) { return cc.cardId === meta.expectedCardId; });
    return canCardM.length === 1 && lc(canCardM[0].owner) === lc(reqBody.expectedSeller) && (canCardM[0].listedOrderId === 0 || canCardM[0].listedOrderId == null);
  }
  if (action === "buy") {
    if (!Array.isArray(d.cards) || !Array.isArray(d.listings) || !Array.isArray(d.trades) || !isValidStats(d.stats) || !isValidCardElem(d.card, zMap, sMap) || !isValidTradeElem(d.trade, zMap, sMap) || !reqBody) return false;
    if (typeof reqBody.orderId !== "number" || !Number.isSafeInteger(reqBody.orderId) || reqBody.orderId <= 0) return false;
    if (typeof reqBody.expectedCardVer !== "number" || !Number.isSafeInteger(reqBody.expectedCardVer) || reqBody.expectedCardVer < 1) return false;
    if (typeof d.card.ver !== "number" || !Number.isSafeInteger(d.card.ver) || d.card.ver !== reqBody.expectedCardVer + 1) return false;
    if (!meta || typeof meta.expectedTotalUnits !== "number" || !Number.isSafeInteger(meta.expectedTotalUnits) || meta.expectedTotalUnits <= 0) return false;
    var expFeeInfo = calcFee(reqBody.expectedPriceDai);
    if (!expFeeInfo.ok) return false;
    var expPxCents = Math.round(expFeeInfo.price * 100);
    var expFeeUnits = Math.round(expFeeInfo.fee * 100000);
    var expTotalUnits = expPxCents * 1000 + expFeeUnits;
    if (meta.expectedTotalUnits !== expTotalUnits) return false;
    if (typeof d.trade.id !== "string" || !d.trade.id.trim() || d.trade.orderId !== reqBody.orderId) return false;
    if (typeof d.trade.buyerTotalDai !== "number" || !isFinite(d.trade.buyerTotalDai) || Math.round(d.trade.buyerTotalDai * 100000) !== expTotalUnits) return false;
    if (typeof d.trade.priceDai !== "number" || !isFinite(d.trade.priceDai) || Math.round(d.trade.priceDai * 100) !== expPxCents) return false;
    if (typeof d.trade.feeDai !== "number" || !isFinite(d.trade.feeDai) || Math.round(d.trade.feeDai * 100000) !== expFeeUnits) return false;
    if (d.card.cardId !== reqBody.expectedCardId || lc(d.card.owner) !== lc(reqBody.buyer) || (d.card.listedOrderId !== 0 && d.card.listedOrderId != null)) return false;
    if (d.trade.cardId !== reqBody.expectedCardId || d.trade.zodiac !== d.card.zodiac || normSign(d.trade.sign) !== normSign(d.card.sign) ||
      !isAddr(d.trade.buyer) || lc(d.trade.buyer) !== lc(reqBody.buyer) || !isAddr(d.trade.seller) || lc(d.trade.seller) !== lc(reqBody.expectedSeller)) return false;
    if (d.listings.some(function (x) { return x.orderId === reqBody.orderId; })) return false;
    if (d.cards.some(function (cc) { return cc.listedOrderId === reqBody.orderId; })) return false;
    var bCardM = d.cards.filter(function (cc) { return cc.cardId === reqBody.expectedCardId; });
    if (bCardM.length !== 1 || !sameCardRepr(bCardM[0], d.card)) return false;
    var ordM = d.trades.filter(function (t) { return t.orderId === reqBody.orderId; });
    var idM = d.trades.filter(function (t) { return t.id === d.trade.id; });
    if (ordM.length !== 1 || idM.length !== 1 || ordM[0] !== idM[0]) return false;
    var trRec = ordM[0];
    return trRec.cardId === reqBody.expectedCardId && trRec.zodiac === d.card.zodiac && normSign(trRec.sign) === normSign(d.card.sign) &&
      isAddr(trRec.buyer) && lc(trRec.buyer) === lc(reqBody.buyer) &&
      isAddr(trRec.seller) && lc(trRec.seller) === lc(reqBody.expectedSeller) &&
      typeof trRec.buyerTotalDai === "number" && isFinite(trRec.buyerTotalDai) && Math.round(trRec.buyerTotalDai * 100000) === expTotalUnits &&
      typeof trRec.priceDai === "number" && isFinite(trRec.priceDai) && Math.round(trRec.priceDai * 100) === expPxCents &&
      typeof trRec.feeDai === "number" && isFinite(trRec.feeDai) && Math.round(trRec.feeDai * 100000) === expFeeUnits;
  }
  if (action === "reset_demo") return isValidStateSnapshot(d.state, zMap, sMap);
  return false;
}

function previewRenameCheck(raw) {
  var s = String(raw == null ? "" : raw).trim().toLowerCase().replace(/\.ailgns$/i, "");
  if (!s) return { ok: false, empty: true, msg: "普通名免费 · 2字中文 50 DAI · 4/3/2位英文 160/640/2,000 DAI" };
  if (s.charAt(0) === "-" || s.charAt(s.length - 1) === "-") return { ok: false, msg: "不能以连字符开头或结尾" };
  var len = 0, cn = false;
  for (var i = 0; i < s.length; i++) {
    var cp = s.charCodeAt(i);
    if ((cp >= 97 && cp <= 122) || (cp >= 48 && cp <= 57) || cp === 45) {
      // ok
    } else if (cp >= 0x4e00 && cp <= 0x9fff) {
      cn = true;
    } else {
      return { ok: false, msg: "仅支持小写字母、数字、连字符和常用汉字" };
    }
    len++;
    if (len > 32) return { ok: false, msg: "名称最多 32 个字符" };
  }
  if (len < 2) return { ok: false, msg: cn ? "中文新名称至少 2 个汉字" : "英文新名称至少 2 位字符" };
  var fee = 0, tier = "普通创世名 · 凭改名卡免费（免 5 DAI）", cls = "free";
  if (cn) {
    if (len === 2) { fee = 50; tier = "2 字中文稀有短名 · 按域名规则付费 50 DAI"; cls = "rare"; }
  } else {
    if (len === 2) { fee = 2000; tier = "2 位英文超级稀有短名 · 须付费 2,000 DAI"; cls = "super"; }
    else if (len === 3) { fee = 640; tier = "3 位英文稀有短名 · 按域名规则付费 640 DAI"; cls = "rare"; }
    else if (len === 4) { fee = 160; tier = "4 位英文稀有短名 · 按域名规则付费 160 DAI"; cls = "rare"; }
  }
  return { ok: true, label: s, full: s + ".ailgns", len: len, cn: cn, fee: fee, tier: tier, cls: cls };
}

function calcFee(price) {
  if (typeof price !== "number" && typeof price !== "string") return { ok: false, price: 0, fee: 0, total: 0 };
  var s = typeof price === "number" ? (isFinite(price) ? String(price) : "") : price.trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(s)) return { ok: false, price: 0, fee: 0, total: 0 };
  var parts = s.split("."), cents = Number(parts[0]) * 100 + Number((parts[1] || "").padEnd(2, "0"));
  if (!Number.isSafeInteger(cents) || cents < 1 || cents > 10000000000) return { ok: false, price: 0, fee: 0, total: 0 };
  var feeUnits = cents * 88, totalUnits = cents * 1088;
  return { ok: true, price: cents / 100, fee: feeUnits / 100000, total: totalUnits / 100000 };
}

function astrolabeSvg(color, sym, cls) {
  var c = /^#[0-9a-fA-F]{3,8}$/.test(String(color || "")) ? color : "#ACE2FF";
  return '<svg class="' + (cls || "zd-astro") + '" viewBox="0 0 240 240" aria-hidden="true">' +
    '<circle cx="120" cy="120" r="108" fill="none" stroke="' + c + '" stroke-width="0.9" stroke-dasharray="3 7" opacity="0.65"/>' +
    '<circle cx="120" cy="120" r="84" fill="none" stroke="' + c + '" stroke-width="0.7" opacity="0.45"/>' +
    '<polygon points="120,18 208,170 32,170" fill="none" stroke="' + c + '" stroke-width="0.7" opacity="0.35"/>' +
    '<polygon points="120,222 208,70 32,70" fill="none" stroke="#F1FBFF" stroke-width="0.6" opacity="0.3"/>' +
    '<circle cx="120" cy="18" r="2.6" fill="#F1FBFF"/><circle cx="208" cy="170" r="2.2" fill="' + c + '"/>' +
    '<circle cx="32" cy="170" r="2.2" fill="' + c + '"/><circle cx="120" cy="222" r="2.6" fill="#F1FBFF"/>' +
    (sym ? '<text x="120" y="42" text-anchor="middle" fill="#F1FBFF" font-size="16" opacity="0.88">' + esc(sym) + "</text>" : "") +
    "</svg>";
}

function renderLogin(rid, msg) {
  if (ACTIVE_CLEANUP) { try { ACTIVE_CLEANUP(); } catch (e) {} ACTIVE_CLEANUP = null; }
  MOUNT_SEQ++;
  A.app.innerHTML = '<section class="zd-login tea-card" data-nolang="1">' +
    '<div class="zd-lock-badge">内部隐藏预览通道 · 对外零入口</div>' +
    '<h2>创世十二生肖 · 星穹琉璃</h2>' +
    '<p class="muted">本功能尚未上线（最终定版隐藏验收台），请输入站长口令进入验收。</p>' +
    (msg ? '<p class="nm-bad">' + esc(msg) + "</p>" : "") +
    '<input id="zd-k" type="password" placeholder="输入站长口令" autocomplete="current-password">' +
    '<div class="zd-login-acts"><button type="button" class="tea-cta zd-cta" id="zd-go">进入隐藏预览台</button><a class="ghost" href="#/admin">返回后台总控台</a></div>' +
    "</section>";
  var go = gid("zd-go"), inp = gid("zd-k");
  if (go && inp) {
    go.onclick = function () { var v = inp.value.trim(); if (!v) return; saveOwnerKey(v); loadPage(rid); };
    inp.onkeydown = function (e) { if (e.key === "Enter") go.click(); };
  }
}

function loadPage(rid) {
  if (ACTIVE_CLEANUP) { try { ACTIVE_CLEANUP(); } catch (e) {} ACTIVE_CLEANUP = null; }
  MOUNT_SEQ++;
  if (!ownerKey()) return renderLogin(rid);
  var loadSeq = MOUNT_SEQ;
  A.app.innerHTML = '<section class="card" data-nolang="1" style="padding:26px"><p class="muted">正在加载创世十二生肖 · 星穹琉璃隐藏验收台…</p></section>';
  apiReq("GET", "").then(function (res) {
    if (!A.isCurrent(rid) || loadSeq !== MOUNT_SEQ) return;
    if (isAuthExpired(res)) { saveOwnerKey(""); return renderLogin(rid, safeErrText(res, "站长口令不对")); }
    if (!res.ok || !isValidCatalog(res.data)) {
      var errTxt = safeErrText(res, "初始化目录数据格式异常，请稍后重试");
      A.app.innerHTML = '<section class="card" data-nolang="1"><p class="nm-bad">' + esc(errTxt) + '</p><button type="button" class="ghost" id="zd-rt">重试</button></section>';
      var rt = gid("zd-rt"); if (rt) rt.onclick = function () { loadPage(rid); };
      return;
    }
    try {
      mount(rid, res.data);
    } catch (e) {
      A.app.innerHTML = '<section class="card" data-nolang="1"><p class="nm-bad">预览页面渲染异常：' + esc((e && e.message) || e) + '</p><button type="button" class="ghost" id="zd-rt">重试</button></section>';
      var rt2 = gid("zd-rt"); if (rt2) rt2.onclick = function () { loadPage(rid); };
    }
  });
}

function mount(rid, init) {
  if (ACTIVE_CLEANUP) { try { ACTIVE_CLEANUP(); } catch (e) {} ACTIVE_CLEANUP = null; }
  var mid = ++MOUNT_SEQ;
  var disposed = false;
  var vidObs = null;
  var audioUnlockArmed = false;
  var audioUnlockCleanup = null;

  function alive() {
    if (!disposed && A.isCurrent(rid) && mid === MOUNT_SEQ) return true;
    cleanupInstance();
    return false;
  }

  function cleanupInstance() {
    disposed = true;
    if (vidObs) { try { vidObs.disconnect(); } catch (e) {} vidObs = null; }
    if (audioUnlockCleanup) { try { audioUnlockCleanup(); } catch (e) {} audioUnlockCleanup = null; }
    var oldMod = gid("zd-modal");
    if (oldMod && oldMod.getAttribute("data-mid") === String(mid)) oldMod.remove();
  }
  ACTIVE_CLEANUP = cleanupInstance;

  var ZLIST = init.zodiacs, SLIST = init.signs, CFG = isPlainObj(init.config) ? init.config : {};
  var ARTS = [FINAL_ART];
  var ZMAP = Object.create(null), SMAP = Object.create(null), AMAP = Object.create(null);
  AMAP.crystal = FINAL_ART;
  ZLIST.forEach(function (z) { ZMAP[z.key] = z; });
  SLIST.forEach(function (s) { SMAP[s.key] = s; });

  function buildLocalPatronus(zk, sk) {
    var z = ZMAP[zk], s = SMAP[sk];
    if (!z || !s) return null;
    var res = !!SYNERGY_HIGH[z.element + ":" + s.el];
    var shortTitle = z.title.indexOf("·") >= 0 ? z.title.split("·")[1].trim() : z.title;
    return {
      guardianTitle: s.star + "·" + shortTitle + "守护神",
      badgeText: z.branch + z.name + " × " + s.sym + s.name,
      resonanceLabel: res ? "极曜共鸣 · 银蓝全盛体" : "星轨灵契 · 银雾守护体",
      spell: "Expecto Patronum · " + s.name + "星轨召唤",
      motto: s.motto,
      elementPair: z.element + " × " + s.el,
      auraColor: s.color,
      hasDedicatedArt: z.key === "dragon" || z.key === "horse",
      img: z.patronusImg,
      vid: z.patronusVid
    };
  }

  function loadPersistedReqs(genTag) {
    var out = Object.create(null);
    if (!genTag) return { ok: true, reason: "", map: out };
    var raw;
    try {
      raw = sessionStorage.getItem("zdPendingReqs:" + genTag);
    } catch (e) {
      return { ok: false, reason: "storage", map: out };
    }
    if (raw === null) return { ok: true, reason: "", map: out };
    var parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (e) {
      return { ok: false, reason: "corrupt", map: out };
    }
    if (!isPlainObj(parsed)) return { ok: false, reason: "corrupt", map: out };
    Object.keys(parsed).forEach(function (k) { out[k] = parsed[k]; });
    return { ok: true, reason: "", map: out };
  }
  function persistReqs() {
    if (!st.gen) return false;
    try {
      var plain = {};
      Object.keys(st.pendingReqs).forEach(function (k) { plain[k] = st.pendingReqs[k]; });
      sessionStorage.setItem("zdPendingReqs:" + st.gen, JSON.stringify(plain));
      return true;
    } catch (e) { return false; }
  }
  function clearPersistedReqs(oldGen) {
    try { if (oldGen) sessionStorage.removeItem("zdPendingReqs:" + oldGen); } catch (e) {}
  }
  var initPersisted = loadPersistedReqs(init.gen);

  var st = {
    ver: initialVer(),
    art: initialArt(),
    gen: typeof init.gen === "string" ? init.gen : "",
    appliedRev: Number.isSafeInteger(init.rev) ? init.rev : 0,
    tab: "airdrop",
    heroZodiac: "dragon",
    heroPatronus: false,
    heroMorphing: false,
    walletInput: (Array.isArray(init.demoWallets) && init.demoWallets[0] && init.demoWallets[0].addr) || "",
    connectedWallet: "",
    checking: false,
    eligSeq: 0,
    elig: null,
    eligErr: "",
    claiming: false,
    cards: Array.isArray(init.state.cards) ? init.state.cards : [],
    renames: isPlainObj(init.state.renames) ? init.state.renames : {},
    listings: Array.isArray(init.state.listings) ? init.state.listings : [],
    trades: Array.isArray(init.state.trades) ? init.state.trades : [],
    stats: isPlainObj(init.state.stats) ? init.state.stats : { totalClaimed: 0, totalVolumeDai: 0, totalFeeDai: 0, floorDai: 0 },
    selCardId: 0,
    selSign: "leo",
    signBurst: false,
    awakening: false,
    justAwakenedId: 0,
    renameGenNo: 0,
    renameInput: "",
    renaming: false,
    domListOpen: false,
    domSearch: "",
    pendingReqs: initPersisted.map,
    pendingLoadErr: !initPersisted.ok,
    pendingLoadReason: initPersisted.reason || "",
    quarantinedReqs: Object.create(null),
    inflight: {},
    refreshing: false,
    refreshDirty: false,
    staleRetries: 0,
    fZodiac: "all",
    fSign: "all",
    fStatus: "all",
    fSort: "price_asc",
    mobFilterOpen: false,
    audioPref: (function () { try { return sessionStorage.getItem("zdAudioPref") !== "0"; } catch (e) { return true; } })(),
    soundToken: 0,
    soundOwner: null,
    toast: "",
    errMsg: ""
  };

  function saveAudioPref(on) {
    st.audioPref = !!on;
    try { sessionStorage.setItem("zdAudioPref", st.audioPref ? "1" : "0"); } catch (e) {}
  }
  function showToast(msg) {
    if (!alive()) return;
    st.toast = msg || ""; st.errMsg = ""; paint();
    if (msg) setTimeout(function () { if (alive() && st.toast === msg) { st.toast = ""; paint(); } }, 3600);
  }
  function showErr(msg) { if (!alive()) return; st.errMsg = msg || ""; paint(); }

  function handleAuthExpired(res) {
    if (!isAuthExpired(res)) return false;
    disposed = true;
    MOUNT_SEQ++;
    cleanupInstance();
    ACTIVE_CLEANUP = null;
    saveOwnerKey("");
    renderLogin(rid, safeErrText(res, "站长口令已失效，请重新验证"));
    return true;
  }

  function hasOtherInflight() { return Object.keys(st.inflight).length > 0; }

  function closeMatchingModal(kind, targetId, reqGen) {
    var cur = gid("zd-modal");
    if (!cur || cur.getAttribute("data-mid") !== String(mid)) return;
    if (reqGen && cur.getAttribute("data-m-gen") !== String(reqGen)) return;
    if (kind && cur.getAttribute("data-m-kind") !== kind) return;
    if (targetId != null && cur.getAttribute("data-m-target") !== String(targetId)) return;
    [].forEach.call(cur.querySelectorAll("video.zd-vid"), function (mv) {
      if (st.soundOwner === mv) st.soundOwner = null;
      try { mv.muted = true; mv.pause(); } catch (e) {}
    });
    if (cur.parentNode) cur.remove();
  }

  function refreshState(msg, opts) {
    if (!alive()) return;
    var errText = typeof msg === "string" ? msg : "";
    var recheckElig = !!(opts && opts.recheckElig);
    var isStaleRetry = !!(opts && opts.staleRetry);
    if (!isStaleRetry) st.staleRetries = 0;
    if (errText) st.errMsg = errText;
    if (st.refreshing) {
      st.refreshDirty = true;
      if (recheckElig) st.refreshRecheck = true;
      paint();
      return;
    }
    st.refreshing = true;
    st.refreshDirty = false;
    st.refreshRecheck = recheckElig;
    paint();
    apiReq("GET", "").then(function (res) {
      if (!alive()) return;
      st.refreshing = false;
      var wantTrailing = st.refreshDirty;
      var wantElig = st.refreshRecheck;
      st.refreshDirty = false;
      st.refreshRecheck = false;
      if (handleAuthExpired(res)) return;
      if (!res.ok || !isValidCatalog(res.data)) {
        st.errMsg = safeErrText(res, "刷新最新状态失败，请稍后重试");
        paint();
        if (wantTrailing) refreshState("", { recheckElig: wantElig });
        return;
      }
      var d = res.data, s = d.state;
      var prevGen = st.gen;
      var applied = applyServerState({
        gen: d.gen, rev: d.rev, cards: s.cards, renames: s.renames, listings: s.listings, trades: s.trades, stats: s.stats
      }, { allowSameRev: true, fullSnapshot: true });
      if (applied) {
        st.staleRetries = 0;
        if (st.pendingLoadErr) {
          var reloaded = loadPersistedReqs(st.gen);
          if (reloaded.ok) {
            st.pendingReqs = reloaded.map;
            st.pendingLoadErr = false;
            st.pendingLoadReason = "";
          } else {
            st.pendingLoadReason = reloaded.reason || "storage";
          }
        }
        var qKeys = Object.keys(st.quarantinedReqs);
        if (qKeys.length && !st.pendingLoadErr) {
          var qPlan = [];
          qKeys.forEach(function (qk) {
            var qReqId = st.quarantinedReqs[qk];
            var cur = st.pendingReqs[qk];
            if (cur === undefined) {
              qPlan.push({ k: qk, had: false });
            } else {
              var curId = (isPlainObj(cur) && typeof cur.reqId === "string" && cur.reqId) ? cur.reqId : "*";
              if (qReqId === "*" || curId === qReqId) {
                qPlan.push({ k: qk, had: true, val: cur });
                delete st.pendingReqs[qk];
              }
            }
          });
          if (qPlan.length) {
            if (persistReqs()) {
              qPlan.forEach(function (item) { delete st.quarantinedReqs[item.k]; });
            } else {
              qPlan.forEach(function (item) { if (item.had) st.pendingReqs[item.k] = item.val; });
            }
          }
        }
        if (errText && errText.indexOf("正在同步") >= 0 && st.errMsg === errText) st.errMsg = "";
      }
      paint();
      var genChanged = !!(applied && prevGen && st.gen !== prevGen);
      if ((genChanged || wantElig) && isAddr(st.walletInput)) checkEligibility(st.walletInput);
      if (wantTrailing) {
        refreshState("", { recheckElig: wantElig });
      } else if (!applied) {
        if (st.staleRetries < 3) {
          var delay = 300 * Math.pow(2, st.staleRetries);
          st.staleRetries++;
          setTimeout(function () { if (alive()) refreshState("", { staleRetry: true, recheckElig: wantElig }); }, delay);
        } else {
          st.errMsg = "状态同步仍落后于最新提交，请稍后手动刷新页面";
          paint();
        }
      }
    });
  }

  function pickDefaultCard() {
    if (st.selCardId && st.cards.some(function (c) { return c.cardId === st.selCardId; })) return;
    st.selCardId = st.cards.length ? st.cards[0].cardId : 0;
  }

  function resolvePoster(zKey, isPatronus) {
    var z = ZMAP[zKey] || ZLIST[0];
    var art = AMAP[st.art] || ARTS[0];
    var ov = (art && art.overrides) || {};
    if (isPatronus) {
      if (z.key === "dragon" && ov.patronus_dragon) return { src: ov.patronus_dragon, ded: true };
      if (z.key === "horse" && ov.patronus_horse) return { src: ov.patronus_horse, ded: true };
      if (z.key === "dragon" || z.key === "horse") return { src: z.patronusImg, ded: true };
      return { src: ov[z.key] || z.img, ded: false };
    }
    return { src: ov[z.key] || z.img, ded: true };
  }

  // 纯净高级媒体容器：去除重复 VIDEO NFT 角标与遮挡主体的重度叠加层
  function mediaBlock(zKey, isPatronus, signKey, opts) {
    var o = opts || {}, z = ZMAP[zKey] || ZLIST[0], s = signKey ? SMAP[signKey] : null;
    var rp = resolvePoster(zKey, isPatronus);
    var vSrc = st.art === "crystal" ? ((isPatronus && rp.ded) ? z.patronusVid : z.vid) : "";
    var patFilter = isPatronus && !rp.ded;
    var sndLabel = isPatronus ? "守护神星穹共鸣" : (z.soundLabel || (z.name + "生肖原声"));
    var fullSnd = !!(o.large || o.showMotionTag);
    var cls = "zd-media" + (isPatronus ? " is-pat" : "") + (patFilter ? " pat-fx" : "") + (o.large ? " lg" : "") + (o.morphing ? " morphing" : "");
    return '<div class="' + cls + '" data-tilt="1">' +
      '<img class="zd-poster" src="' + esc(rp.src) + '" alt="' + esc(z.title) + '" loading="' + (o.eager ? "eager" : "lazy") + '">' +
      (vSrc ? ('<video class="zd-vid" data-src="' + esc(vSrc) + '" poster="' + esc(rp.src) + '" muted loop playsinline preload="none"' + (o.autoplay ? " autoplay" : "") + '></video>') : "") +
      (isPatronus ? '<div class="zd-pat-rim"></div>' : '<div class="zd-sheen"></div>') +
      (o.astrolabe ? astrolabeSvg(s ? s.color : "#ACE2FF", s ? s.sym : "", "zd-astro" + (o.burst ? " burst" : "")) : "") +
      '<div class="zd-holo"></div>' +
      (vSrc ? ('<button type="button" class="zd-snd-btn' + (fullSnd ? " full" : "") + '" data-snd-lbl="' + esc(sndLabel) + '" aria-pressed="false" aria-label="切换生肖原声" title="点击开启/关闭生肖原声"><span class="zd-snd-ic">🔇</span>' + (fullSnd ? ('<span class="zd-snd-txt">开启原声</span>') : "") + '</button>') : "") +
      (o.showMotionTag ? ('<div class="zd-live-chip"><i></i><span>' + (vSrc ? "1080P 有声视频 NFT" : "3D 视差动态预览") + '</span></div>') : "") +
      '</div>';
  }

  function getPendingReq(keyObj, targetGen, buildBody) {
    var genTag = targetGen || st.gen;
    if (st.pendingLoadErr) {
      return {
        err: st.pendingLoadReason === "storage"
          ? "浏览器存储读取异常，已锁定新提交以保护未决幂等单号，请恢复存储后刷新重试"
          : "本地幂等恢复存储数据已损坏，已暂停新提交以防误删未决单号，请清理会话存储后刷新重试",
        needRefresh: true
      };
    }
    var opKey = JSON.stringify(keyObj);
    if (st.quarantinedReqs[opKey] !== undefined) {
      return { err: "该操作存在待落盘清理的异常幂等记录，已暂停新建单号，正在刷新同步并重试清理", needRefresh: true };
    }
    var existing = st.pendingReqs[opKey];
    if (existing !== undefined) {
      var badId = (isPlainObj(existing) && typeof existing.reqId === "string" && existing.reqId) ? existing.reqId : "*";
      if (!isPlainObj(existing) || typeof existing.reqId !== "string" || !REQ_ID_RE.test(existing.reqId) || existing.gen !== genTag || existing.canonKey !== opKey || !isPlainObj(existing.body)) {
        st.quarantinedReqs[opKey] = badId;
        return { err: "本地未决请求记录异常，已中止重放并刷新对账后清理", needRefresh: true };
      }
      var expectedBody = buildBody(existing.reqId, genTag);
      if (JSON.stringify(existing.body) !== JSON.stringify(expectedBody)) {
        st.quarantinedReqs[opKey] = badId;
        return { err: "本地未决请求参数与当前提交不一致，已中止重放并刷新对账后清理", needRefresh: true };
      }
      return { ok: true, opKey: opKey, reqId: existing.reqId, gen: existing.gen, body: existing.body };
    }
    var reqId = mkReqId();
    var body = buildBody(reqId, genTag);
    var entry = { reqId: reqId, gen: genTag, canonKey: opKey, body: body };
    st.pendingReqs[opKey] = entry;
    if (!persistReqs()) {
      delete st.pendingReqs[opKey];
      return { err: "浏览器存储受限，无法安全持久化幂等单号，已阻止本次提交", needRefresh: false };
    }
    return { ok: true, opKey: opKey, reqId: reqId, gen: genTag, body: body };
  }
  function clearPendingReq(opKey) {
    var prev = st.pendingReqs[opKey];
    if (prev !== undefined) {
      var prevId = (isPlainObj(prev) && typeof prev.reqId === "string" && prev.reqId) ? prev.reqId : "*";
      delete st.pendingReqs[opKey];
      if (persistReqs()) {
        delete st.quarantinedReqs[opKey];
      } else {
        st.quarantinedReqs[opKey] = prevId;
      }
    }
  }
  function acquireLock(lockKey) {
    if (st.inflight[lockKey]) return "";
    var tok = mkReqId();
    st.inflight[lockKey] = tok;
    return tok;
  }
  function releaseLock(lockKey, tok) {
    if (st.inflight[lockKey] === tok) delete st.inflight[lockKey];
  }
  function canApplyServerState(data, opts) {
    if (!isPlainObj(data)) return "invalid";
    if (!Number.isSafeInteger(data.rev) || data.rev < 0) return "invalid";
    if (typeof data.gen !== "string" || !data.gen) return "invalid";
    if (data.cards !== undefined && !hasUniqueCards(data.cards, ZMAP, SMAP)) return "invalid";
    if (data.listings !== undefined && !hasUniqueListings(data.listings, ZMAP, SMAP)) return "invalid";
    if (data.cards !== undefined && data.listings !== undefined && !cardsListingsConsistent(data.cards, data.listings)) return "invalid";
    if (data.trades !== undefined && (!Array.isArray(data.trades) || !data.trades.every(function (t) { return isValidTradeElem(t, ZMAP, SMAP); }))) return "invalid";
    if (data.stats !== undefined && !isValidStats(data.stats)) return "invalid";
    var allowSame = !!(opts && opts.allowSameRev);
    var crossGen = !!(st.gen && data.gen !== st.gen);
    if (crossGen && (!Array.isArray(data.cards) || !Array.isArray(data.listings) || !Array.isArray(data.trades) || !isPlainObj(data.renames) || !isValidStats(data.stats))) return "invalid";
    if (data.rev < st.appliedRev) return "stale";
    if (data.rev === st.appliedRev && (!allowSame || crossGen)) return "stale";
    var nextCards = data.cards !== undefined ? data.cards : st.cards;
    var nextListings = data.listings !== undefined ? data.listings : st.listings;
    if ((data.cards !== undefined || data.listings !== undefined) && !cardsListingsConsistent(nextCards, nextListings)) return "invalid";
    return "ok";
  }
  function applyServerState(data, opts) {
    if (canApplyServerState(data, opts) !== "ok") return false;
    var crossGen = !!(st.gen && data.gen !== st.gen);
    if (crossGen) {
      clearPersistedReqs(st.gen);
      var loaded = loadPersistedReqs(data.gen);
      st.pendingReqs = loaded.map;
      st.pendingLoadErr = !loaded.ok;
      st.pendingLoadReason = loaded.reason || "";
      st.quarantinedReqs = Object.create(null);
      st.inflight = {};
      st.claiming = false; st.awakening = false; st.renaming = false;
      ++st.eligSeq;
      st.checking = false;
      st.elig = null;
      closeMatchingModal();
    }
    st.appliedRev = data.rev;
    st.gen = data.gen;
    if (Array.isArray(data.cards)) st.cards = data.cards;
    if (isPlainObj(data.renames)) st.renames = data.renames;
    if (Array.isArray(data.listings)) st.listings = data.listings;
    if (Array.isArray(data.trades)) st.trades = data.trades;
    if (isValidStats(data.stats)) st.stats = Object.assign({}, data.stats);
    return true;
  }

  function checkEligibility(addr) {
    var a = typeof addr === "string" ? lc(addr) : lc(st.walletInput);
    if (!isAddr(a)) {
      ++st.eligSeq;
      st.checking = false;
      st.elig = null;
      st.eligErr = "请输入有效的 0x 钱包地址";
      paint();
      return;
    }
    var prevAddr = lc((st.elig && st.elig.addr) || st.walletInput);
    if (a !== prevAddr) { st.domSearch = ""; st.renameGenNo = 0; }
    var seq = ++st.eligSeq;
    st.walletInput = a; st.checking = true; st.elig = null; st.eligErr = ""; paint();
    apiReq("GET", "?action=check&a=" + encodeURIComponent(a)).then(function (res) {
      if (!alive() || seq !== st.eligSeq) return;
      st.checking = false;
      if (handleAuthExpired(res)) return;
      var clean = res.ok ? validateEligibilityPayload(res.data, a) : null;
      if (!clean) {
        st.elig = null;
        st.eligErr = safeErrText(res, "创世资格数据格式异常，请稍后重试");
        paint();
        return;
      }
      st.elig = clean;
      if (st.elig.genesis.length && !st.elig.genesis.some(function (g) { return g.no === Number(st.renameGenNo); })) {
        st.renameGenNo = st.elig.genesis[0].no;
      }
      paint();
    });
  }

  function doClaim(genesisIds) {
    var snapGen = st.gen;
    var lockKey = snapGen + ":claim";
    if (st.claiming || st.inflight[lockKey]) return showErr("正在开启盲盒中，请稍候…");
    if (!st.elig || !st.elig.addr || lc(st.elig.addr) !== lc(st.walletInput)) return showErr("请先核验当前输入钱包的创世资格后再领盲盒");
    var claimAddr = lc(st.elig.addr);
    var unclaimedById = Object.create(null);
    (st.elig.genesis || []).forEach(function (g) { if (!g.claimed && typeof g.id === "string" && g.id) unclaimedById[g.id] = g; });
    var isExplicit = genesisIds !== null && genesisIds !== undefined;
    var rawBatch;
    if (isExplicit) {
      if (!Array.isArray(genesisIds) || !genesisIds.length || genesisIds.length > 20) return showErr("指定领取参数无效");
      rawBatch = genesisIds;
    } else {
      rawBatch = (st.elig.genesis || []).filter(function (g) { return !g.claimed; }).map(function (g) { return g.id; }).slice(0, 20);
    }
    var seen = Object.create(null), batch = [], expectedGenNos = [];
    for (var i = 0; i < rawBatch.length; i++) {
      var idStr = typeof rawBatch[i] === "string" ? rawBatch[i].trim() : "";
      if (!idStr || seen[idStr]) {
        if (isExplicit) return showErr("指定领取参数包含重复或无效域名标识");
        continue;
      }
      var gObj = unclaimedById[idStr];
      if (!gObj) return showErr("所选创世域名已领取或不属于当前钱包待领清单，请重新查资格");
      seen[idStr] = 1;
      batch.push(idStr);
      expectedGenNos.push(gObj.no);
    }
    if (!batch.length) return showErr("当前没有可领取的有效未领创世域名");
    var sortedIds = batch.slice().sort();
    var pending = getPendingReq(["claim", snapGen, claimAddr, sortedIds], snapGen, function (reqId, gen) {
      return { action: "claim", gen: gen, reqId: reqId, wallet: claimAddr, genesisIds: sortedIds };
    });
    if (!pending.ok) {
      if (pending.needRefresh) refreshState(pending.err, { recheckElig: true });
      else showErr(pending.err);
      return;
    }
    var lockTok = acquireLock(lockKey);
    if (!lockTok) return showErr("正在开启盲盒中，请稍候…");
    st.claiming = true; st.errMsg = ""; paint();
    apiReq("POST", "", pending.body).then(function (res) {
      releaseLock(lockKey, lockTok);
      if (st.gen === snapGen) st.claiming = false;
      if (!alive() || st.gen !== snapGen) return;
      if (handleAuthExpired(res)) return;
      if (isValidConflict(res)) {
        clearPendingReq(pending.opKey);
        return refreshState(safeErrText(res, "状态已更新，正在同步最新状态…"), { recheckElig: lc(st.walletInput) === claimAddr });
      }
      var validOk = res.ok && isValidReceipt("claim", res.data, pending.body, { expectedGenNos: expectedGenNos, zMap: ZMAP, sMap: SMAP });
      var applyChk = validOk ? canApplyServerState(res.data) : "invalid";
      if (!validOk || applyChk === "invalid") {
        var unc = isUncertainRes(res) || res.ok;
        if (!unc) clearPendingReq(pending.opKey);
        if (res.ok) refreshState("", { recheckElig: lc(st.walletInput) === claimAddr });
        return showErr(safeErrText(res, "开启盲盒回执与本地状态不一致") + (unc ? "（已保留原幂等单号，可安全重试）" : ""));
      }
      var applied = applyChk === "ok" && applyServerState(res.data);
      clearPendingReq(pending.opKey);
      if (st.elig && lc(st.elig.addr) === claimAddr) {
        ++st.eligSeq;
        st.elig = null;
        st.checking = false;
      }
      var minted = res.data.minted;
      if (applied && minted.length) st.selCardId = minted[0].cardId;
      showToast("已开启 " + minted.length + " 枚创世生肖视频盲盒");
      if (lc(st.walletInput) === claimAddr) checkEligibility(claimAddr);
      refreshState();
      if (applied && minted.length) openRevealModal(minted);
    });
  }

  function doAwaken() {
    var snapGen = st.gen;
    var card = st.cards.filter(function (c) { return c.cardId === st.selCardId; })[0];
    if (!card) return;
    if (card.listedOrderId) return showErr("挂单中的生肖卡请先撤单后再点亮星座");
    if (card.sign && SMAP[card.sign]) return showErr("该生肖卡已点亮星座，不可重复点亮");
    if (card.renameUsed === true || card.renameCredits !== 1) return showErr("该生肖卡改名权状态异常，请刷新状态后重试");
    var signKey = st.selSign;
    if (typeof signKey !== "string" || !SMAP[signKey]) return showErr("请选择有效的十二星座");
    var lockKey = snapGen + ":card:" + card.cardId;
    if (st.awakening || st.inflight[lockKey]) return showErr("正在唤醒守护神，请稍候…");
    if (card.ver !== undefined && card.ver !== null && !(typeof card.ver === "number" && Number.isSafeInteger(card.ver) && card.ver >= 1)) return showErr("卡牌版本异常，请刷新状态后重试");
    var cVer = card.ver == null ? 1 : card.ver;
    var ownerStr = lc(card.owner);
    var pending = getPendingReq(["awaken", snapGen, card.cardId, ownerStr, cVer, signKey], snapGen, function (reqId, gen) {
      return { action: "awaken", gen: gen, reqId: reqId, cardId: card.cardId, sign: signKey, expectedOwner: ownerStr, expectedCardVer: cVer };
    });
    if (!pending.ok) {
      if (pending.needRefresh) refreshState(pending.err);
      else showErr(pending.err);
      return;
    }
    var origAwCard = { zodiac: card.zodiac, genesisNo: card.genesisNo == null ? null : card.genesisNo };
    var lockTok = acquireLock(lockKey);
    if (!lockTok) return showErr("正在唤醒守护神，请稍候…");
    st.awakening = true; st.errMsg = ""; paint();
    apiReq("POST", "", pending.body).then(function (res) {
      releaseLock(lockKey, lockTok);
      if (st.gen === snapGen) st.awakening = false;
      if (!alive() || st.gen !== snapGen) return;
      if (handleAuthExpired(res)) return;
      if (isValidConflict(res)) {
        clearPendingReq(pending.opKey);
        return refreshState(safeErrText(res, "状态已更新，正在同步最新状态…"));
      }
      var validOk = res.ok && isValidReceipt("awaken", res.data, pending.body, { zMap: ZMAP, sMap: SMAP, origCard: origAwCard });
      var applyChk = validOk ? canApplyServerState(res.data) : "invalid";
      if (!validOk || applyChk === "invalid") {
        var unc = isUncertainRes(res) || res.ok;
        if (!unc) clearPendingReq(pending.opKey);
        if (res.ok) refreshState();
        return showErr(safeErrText(res, "点亮回执与本地状态不一致") + (unc ? "（已保留原幂等单号，可安全重试）" : ""));
      }
      var applied = applyChk === "ok" && applyServerState(res.data);
      clearPendingReq(pending.opKey);
      if (applied) st.justAwakenedId = card.cardId;
      var pat = (res.data.card && res.data.card.patronus) || buildLocalPatronus(card.zodiac, pending.body.sign);
      showToast("已唤醒「" + (pat ? pat.guardianTitle : "守护神") + "」，并解锁 1 次创世改名权");
      refreshState();
      if (applied) setTimeout(function () { if (alive() && st.gen === snapGen && st.justAwakenedId === card.cardId) { st.justAwakenedId = 0; paint(); } }, 1200);
    });
  }

  function doRename() {
    var snapGen = st.gen;
    var card = st.cards.filter(function (c) { return c.cardId === st.selCardId; })[0];
    if (!card) return;
    if (card.listedOrderId) return showErr("挂单中的生肖卡请先撤单后再更名");
    if (!card.sign || !SMAP[card.sign]) return showErr("请先点亮十二星座唤醒守护神后再改名");
    if (card.renameUsed === true || card.renameCredits !== 1) return showErr("该生肖卡改名权已使用或无剩余改名额度");
    var lockKey = snapGen + ":card:" + card.cardId;
    if (st.renaming || st.inflight[lockKey]) return showErr("正在提交创世更名，请稍候…");
    var ownerStr = lc(card.owner);
    var gen = st.elig && lc(st.elig.addr) === ownerStr && Array.isArray(st.elig.genesis) ? st.elig.genesis.filter(function (g) { return g.no === Number(st.renameGenNo); })[0] : null;
    if (!gen || !(gen.no >= 1 && gen.no <= 10000) || typeof gen.id !== "string" || !gen.id) return showErr("请先在「第一步 · 查资格」核验卡牌持有钱包的有效创世域名（普通域名无改名权）");
    var chk = previewRenameCheck(st.renameInput);
    if (!chk.ok) return showErr(chk.msg);
    if (chk.fee > 0 && !confirm("「" + chk.full + "」属于稀有短名，按规则需支付 " + fm(chk.fee, 0) + " DAI。\n\n确认在隐藏沙盒中预览改名效果？")) return;
    if (card.ver !== undefined && card.ver !== null && !(typeof card.ver === "number" && Number.isSafeInteger(card.ver) && card.ver >= 1)) return showErr("卡牌版本异常，请刷新状态后重试");
    var rnAddr = lc(st.elig.addr);
    var cVer = card.ver == null ? 1 : card.ver;
    var pending = getPendingReq(["rename", snapGen, card.cardId, ownerStr, cVer, gen.no, gen.id, chk.label, chk.fee], snapGen, function (reqId, genTag) {
      return {
        action: "rename", gen: genTag, reqId: reqId, cardId: card.cardId,
        expectedOwner: ownerStr, expectedCardVer: cVer, expectedFeeDai: chk.fee,
        genesisNo: gen.no, genesisId: gen.id, newLabel: chk.label
      };
    });
    if (!pending.ok) {
      if (pending.needRefresh) refreshState(pending.err, { recheckElig: lc(st.walletInput) === rnAddr });
      else showErr(pending.err);
      return;
    }
    var origRnCard = { zodiac: card.zodiac, sign: card.sign, genesisNo: card.genesisNo == null ? null : card.genesisNo };
    var lockTok = acquireLock(lockKey);
    if (!lockTok) return showErr("正在提交创世更名，请稍候…");
    st.renaming = true; st.errMsg = ""; paint();
    apiReq("POST", "", pending.body).then(function (res) {
      releaseLock(lockKey, lockTok);
      if (st.gen === snapGen) st.renaming = false;
      if (!alive() || st.gen !== snapGen) return;
      if (handleAuthExpired(res)) return;
      if (isValidConflict(res)) {
        clearPendingReq(pending.opKey);
        return refreshState(safeErrText(res, "状态已更新，正在同步最新状态…"), { recheckElig: lc(st.walletInput) === rnAddr });
      }
      var validOk = res.ok && isValidReceipt("rename", res.data, pending.body, { zMap: ZMAP, sMap: SMAP, origCard: origRnCard });
      var applyChk = validOk ? canApplyServerState(res.data) : "invalid";
      if (!validOk || applyChk === "invalid") {
        var unc = isUncertainRes(res) || res.ok;
        if (!unc) clearPendingReq(pending.opKey);
        if (res.ok) refreshState("", { recheckElig: lc(st.walletInput) === rnAddr });
        return showErr(safeErrText(res, "改名回执与本地状态不一致") + (unc ? "（已保留原幂等单号，可安全重试）" : ""));
      }
      if (applyChk === "ok") applyServerState(res.data);
      clearPendingReq(pending.opKey);
      st.renameInput = "";
      showToast("创世 #" + gen.no + " 已更名为「" + chk.full + "」，全站效果已更新");
      refreshState("", { recheckElig: lc(st.walletInput) === rnAddr });
    });
  }

  function activeBuyerAddr() {
    if (isAddr(st.connectedWallet)) return lc(st.connectedWallet);
    if (isAddr(st.walletInput)) return lc(st.walletInput);
    return "";
  }

  function mountModal(innerHtml, extraCls, meta) {
    var old = gid("zd-modal"); if (old) old.remove();
    var mod = D.createElement("div");
    mod.id = "zd-modal";
    mod.className = "modal zd-mod-bg";
    mod.setAttribute("data-zd-ver", st.ver);
    mod.setAttribute("data-mid", String(mid));
    mod.setAttribute("data-m-gen", String((meta && meta.gen) || st.gen));
    if (meta && meta.kind) mod.setAttribute("data-m-kind", String(meta.kind));
    if (meta && meta.target != null) mod.setAttribute("data-m-target", String(meta.target));
    mod.innerHTML = '<div class="modal-box zd-mod ' + (extraCls || "") + '">' + innerHtml + "</div>";
    var close = function () {
      [].forEach.call(mod.querySelectorAll("video.zd-vid"), function (mv) {
        if (st.soundOwner === mv) st.soundOwner = null;
        try { mv.muted = true; mv.pause(); } catch (e) {}
      });
      if (mod.parentNode) mod.remove();
    };
    mod.onclick = function (e) { if (e.target === mod) close(); };
    D.body.appendChild(mod);
    var mx = gid("zd-mx"); if (mx) mx.onclick = close;
    hydrateMediaAndTilt(mod);
    return { mod: mod, close: close };
  }

  function openRevealModal(minted) {
    var html = '<div class="zd-mod-hd"><h3>创世生肖盲盒已开启（' + esc(minted.length) + ' 枚）</h3><button type="button" class="zd-x" id="zd-mx" aria-label="关闭">✕</button></div>' +
      '<div class="zd-sandbox-strip">隐藏沙盒预览模式 · 不消耗真实资产，支持直接体验守护神觉醒与创世更名</div>' +
      '<div class="zd-rev-grid">' + minted.map(function (c) {
        var z = ZMAP[c.zodiac] || ZLIST[0];
        return '<div class="zd-rev-item">' + mediaBlock(c.zodiac, false, null, { eager: true, autoplay: true }) +
          '<div class="zd-rev-meta"><span class="zd-rar ' + esc(z.rarity.toLowerCase()) + '">' + esc(z.rarity) + '</span><b>' + esc(z.title) + '</b><small>创世 #' + esc(c.genesisNo) + ' · 含改名权</small></div></div>';
      }).join("") + '</div>' +
      '<div class="zd-mod-acts"><button type="button" class="ghost" id="zd-m-close">留在领卡页</button><button type="button" class="tea-cta zd-cta" id="zd-m-go-aw">去点亮星座</button></div>';
    var m = mountModal(html, "zd-rev-mod", { kind: "reveal", target: minted[0].cardId, gen: st.gen });
    gid("zd-m-close").onclick = m.close;
    gid("zd-m-go-aw").onclick = function () { m.close(); st.tab = "awaken"; st.selCardId = Number(minted[0].cardId) || 0; paint(); };
  }

  function openMarketTheater(order) {
    if (!order || !isValidListingElem(order, ZMAP, SMAP)) return showErr("该订单数据异常，请刷新市场后重试");
    var snapGen = st.gen;
    var z = ZMAP[order.zodiac] || ZLIST[0], s = order.sign ? SMAP[order.sign] : null;
    var pat = s ? buildLocalPatronus(order.zodiac, order.sign) : null;
    var bd = calcFee(order.priceDai);
    var validPx = !!(bd && bd.ok && bd.total > 0);
    var snapIsMine = order.isMine === true;
    var snapBuyer = lc(activeBuyerAddr());
    var buyerValid = isAddr(snapBuyer);
    var isSelfOrder = !snapIsMine && buyerValid && lc(order.seller) === snapBuyer;
    var ordLock = snapGen + ":ord:" + order.orderId;
    var busy = !!st.inflight[ordLock];
    var expCardVer = order.cardVer == null ? 1 : order.cardVer;
    var snapOrder = {
      orderId: order.orderId, cardId: order.cardId, seller: lc(order.seller), priceDai: order.priceDai,
      cardVer: expCardVer, sign: order.sign || null, renameUsed: !!order.renameUsed, renameCredits: order.renameCredits, isMine: snapIsMine
    };
    var totDisp = validPx ? bd.total.toFixed(5).replace(/(\.\d*?[1-9])0+$|\.0+$/, "$1") : "";
    var html = '<div class="zd-mod-hd"><h3>' + esc(pat ? pat.guardianTitle : z.title) + ' <span class="mono">#' + esc(order.cardId) + '</span></h3><button type="button" class="zd-x" id="zd-mx" aria-label="关闭">✕</button></div>' +
      '<div class="zd-sandbox-strip">隐藏沙盒演示成交 · 不消耗真实 DAI，用于体验购买入库全流程</div>' +
      '<div class="zd-th-grid">' +
        '<div class="zd-th-l">' + mediaBlock(order.zodiac, !!s, order.sign, { eager: true, autoplay: true, large: true, showMotionTag: true, astrolabe: !!s }) + '</div>' +
        '<div class="zd-th-r">' +
          '<div class="zd-th-badges">' +
            '<span class="zd-rar ' + esc(z.rarity.toLowerCase()) + '">' + esc(z.rarity) + ' · ' + esc(z.element) + '</span>' +
            (order.renameCredits > 0 && !order.renameUsed ? '<span class="zd-tag mint">含 1 次创世改名权</span>' : '<span class="zd-tag muted">改名权已用</span>') +
          '</div>' +
          '<p class="zd-th-lore">' + esc(pat ? (pat.spell + " — " + pat.motto) : z.lore) + '</p>' +
          '<div class="zd-th-traits">' +
            '<div><span>生肖本尊</span><b>' + esc(z.title) + '</b></div>' +
            '<div><span>守护星座</span><b>' + (s ? esc(s.sym + " " + s.name) : "未点亮（买后自选）") + '</b></div>' +
            '<div><span>源创世编号</span><b class="mono">创世 #' + esc(order.genesisNo) + '</b></div>' +
            '<div><span>卖家</span><b>' + esc(order.sellerName || sAddr(order.seller)) + '</b></div>' +
            (!snapIsMine ? ('<div><span>当前买家钱包</span><b class="mono">' + esc(snapBuyer ? sAddr(snapBuyer) : "未指定") + '</b></div>') : '') +
          '</div>' +
          '<div class="zd-price-box">' +
            (validPx
              ? ('<div class="zd-pb-head"><span>一口价总额</span><strong>' + esc(totDisp) + ' <small>DAI</small></strong></div>' +
                 '<div class="zd-pb-sub"><span>链上智能合约原子托管交割</span><span>购入后立即入库</span></div>')
              : ('<div class="zd-pb-head"><span>报价状态</span><strong>暂不可用</strong></div>' +
                 '<div class="zd-pb-sub"><span>该订单报价异常，请刷新市场后重试</span></div>')) +
          '</div>' +
          '<div class="zd-escrow-2row">' +
            '<div><span>NFT 托管合约</span><span class="zd-cp-wrap"><code class="mono">ZodiacNftMarket.sol · 无管理员原子交割（待部署）</code></span></div>' +
          '</div>' +
          '<div class="zd-th-acts">' +
            (snapIsMine
              ? ('<button type="button" class="ghost" id="zd-th-cancel" data-oid="' + esc(order.orderId) + '"' + (busy ? " disabled" : "") + '>' + (busy ? "处理中…" : "撤回挂单") + '</button>')
              : ('<button type="button" class="tea-cta zd-cta" id="zd-th-buy" data-oid="' + esc(order.orderId) + '"' + (!validPx || !buyerValid || busy || isSelfOrder ? " disabled" : "") + '>' + (busy ? "成交中…" : (!buyerValid ? "请先填写有效买家钱包" : (isSelfOrder ? "当前钱包即卖家 · 不可自买" : (validPx ? ("立即买入 · " + esc(totDisp) + " DAI") : "报价异常 · 请刷新")))) + '</button>')) +
          '</div>' +
        '</div>' +
      '</div>';
    var m = mountModal(html, "zd-theater", { kind: "order", target: order.orderId, gen: snapGen });
    qsa("[data-copy]", m.mod).forEach(function (b) {
      b.onclick = function () { copyText(b.getAttribute("data-copy")); b.textContent = "已复制"; setTimeout(function () { if (alive() && b.isConnected) b.textContent = "复制"; }, 1400); };
    });
    var syncOrderBtns = function (buyLabel, canLabel) {
      var curMod = gid("zd-modal");
      if (!curMod || curMod.getAttribute("data-m-gen") !== String(snapGen)) return;
      var curBuy = gid("zd-th-buy");
      if (curBuy && curBuy.getAttribute("data-oid") === String(snapOrder.orderId)) {
        var nowBuyer = lc(activeBuyerAddr()), nowValid = isAddr(nowBuyer), nowSelf = nowValid && nowBuyer === snapOrder.seller;
        curBuy.disabled = !validPx || !nowValid || nowSelf || !!st.inflight[ordLock];
        curBuy.textContent = !nowValid ? "请先填写有效买家钱包" : (nowSelf ? "当前钱包即卖家 · 不可自买" : (validPx ? buyLabel : "报价异常 · 请刷新"));
      }
      var curCan = gid("zd-th-cancel");
      if (curCan && curCan.getAttribute("data-oid") === String(snapOrder.orderId)) { curCan.disabled = !!st.inflight[ordLock]; curCan.textContent = canLabel; }
    };
    var findLiveOrder = function () {
      return st.listings.filter(function (x) { return x.orderId === snapOrder.orderId; })[0] || null;
    };
    var orderMatchesSnap = function (live) {
      if (!live || !isValidListingElem(live, ZMAP, SMAP)) return false;
      var lVer = live.cardVer == null ? 1 : live.cardVer;
      var lPx = calcFee(live.priceDai), sPx = calcFee(snapOrder.priceDai);
      return live.cardId === snapOrder.cardId && lc(live.seller) === snapOrder.seller &&
        lPx.ok && sPx.ok && Math.round(lPx.price * 100) === Math.round(sPx.price * 100) && lVer === snapOrder.cardVer &&
        (live.sign || null) === snapOrder.sign && !!live.renameUsed === snapOrder.renameUsed &&
        live.renameCredits === snapOrder.renameCredits && (live.isMine === true) === snapOrder.isMine;
    };
    var buyBtn = gid("zd-th-buy"), canBtn = gid("zd-th-cancel");
    if (buyBtn) buyBtn.onclick = function () {
      if (!alive()) return;
      var chkBd = calcFee(snapOrder.priceDai);
      if (!chkBd || !chkBd.ok || !(chkBd.total > 0)) { alert("该订单报价无效，请刷新市场后重试"); return; }
      if (st.inflight[ordLock]) return;
      var liveBuyer = lc(activeBuyerAddr());
      if (!isAddr(snapBuyer)) { alert("请先在「第一步 · 查资格」页输入或连接有效的买家 0x 钱包地址"); return; }
      if (st.gen !== snapGen || liveBuyer !== snapBuyer || !orderMatchesSnap(findLiveOrder())) {
        closeMatchingModal("order", snapOrder.orderId, snapGen);
        alert("订单状态、沙盒纪元或当前买家钱包已变更，请重新打开订单核对后再买");
        refreshState();
        return;
      }
      if (snapBuyer === snapOrder.seller) { alert("当前买家钱包与挂单卖家相同，不能买入自己的挂单"); return; }
      var pxStr = chkBd.price.toFixed(2).replace(/(\.\d*?[1-9])0+$|\.0+$/, "$1");
      var totStr = chkBd.total.toFixed(5).replace(/(\.\d*?[1-9])0+$|\.0+$/, "$1");
      var expTotalUnits = Math.round(chkBd.total * 100000);
      var pending = getPendingReq(["buy", snapGen, snapOrder.orderId, snapOrder.cardId, snapBuyer, pxStr, totStr, snapOrder.seller, snapOrder.cardVer], snapGen, function (reqId) {
        return {
          action: "buy", gen: snapGen, reqId: reqId, orderId: snapOrder.orderId, buyer: snapBuyer,
          expectedPriceDai: pxStr, expectedTotalDai: totStr, expectedSeller: snapOrder.seller,
          expectedCardId: snapOrder.cardId, expectedCardVer: snapOrder.cardVer
        };
      });
      if (!pending.ok) {
        if (pending.needRefresh) { closeMatchingModal("order", snapOrder.orderId, snapGen); refreshState(pending.err); }
        else alert(pending.err);
        return;
      }
      var lockTok = acquireLock(ordLock);
      if (!lockTok) return;
      buyBtn.disabled = true; buyBtn.textContent = "成交中…";
      apiReq("POST", "", pending.body).then(function (res) {
        releaseLock(ordLock, lockTok);
        if (!alive() || st.gen !== snapGen) return;
        if (handleAuthExpired(res)) { syncOrderBtns("重试买入", "撤回挂单"); return; }
        if (isValidConflict(res)) {
          clearPendingReq(pending.opKey);
          closeMatchingModal("order", snapOrder.orderId, snapGen);
          return refreshState(safeErrText(res, "订单报价或状态已更新，正在同步最新市场…"));
        }
        var validOk = res.ok && isValidReceipt("buy", res.data, pending.body, { expectedTotalUnits: expTotalUnits, zMap: ZMAP, sMap: SMAP });
        if (!validOk) {
          var unc = isUncertainRes(res) || (res.ok && !validOk);
          if (!unc) clearPendingReq(pending.opKey);
          if (res.status === 404 || (res.ok && !validOk)) {
            closeMatchingModal("order", snapOrder.orderId, snapGen);
            refreshState();
          } else {
            syncOrderBtns("重试买入", "撤回挂单");
          }
          alert(safeErrText(res, "买入回执格式异常") + (unc ? "（已保留原幂等单号，可安全重试）" : ""));
          return;
        }
        clearPendingReq(pending.opKey);
        var applied = applyServerState(res.data);
        if (applied) st.selCardId = res.data.card.cardId;
        var paidDai = Number(res.data.trade.buyerTotalDai);
        closeMatchingModal("order", snapOrder.orderId, snapGen);
        showToast("买入成功：#" + snapOrder.cardId + " 已入库（成交价 " + paidDai.toFixed(5).replace(/(\.\d*?[1-9])0+$|\.0+$/, "$1") + " DAI）");
        if (!applied || hasOtherInflight()) refreshState();
      });
    };
    if (canBtn) canBtn.onclick = function () {
      if (!alive()) return;
      if (st.inflight[ordLock]) return;
      var liveOrd = findLiveOrder();
      if (st.gen !== snapGen || lc(activeBuyerAddr()) !== snapBuyer || !liveOrd || liveOrd.isMine !== true || !orderMatchesSnap(liveOrd)) {
        closeMatchingModal("order", snapOrder.orderId, snapGen);
        alert("挂单状态、钱包上下文或沙盒纪元已变更，请刷新后重新核对");
        refreshState();
        return;
      }
      var pending = getPendingReq(["cancel", snapGen, snapOrder.orderId, snapOrder.seller], snapGen, function (reqId) {
        return { action: "cancel", gen: snapGen, reqId: reqId, orderId: snapOrder.orderId, expectedSeller: snapOrder.seller };
      });
      if (!pending.ok) {
        if (pending.needRefresh) { closeMatchingModal("order", snapOrder.orderId, snapGen); refreshState(pending.err); }
        else alert(pending.err);
        return;
      }
      var lockTok = acquireLock(ordLock);
      if (!lockTok) return;
      canBtn.disabled = true; canBtn.textContent = "撤单中…";
      apiReq("POST", "", pending.body).then(function (res) {
        releaseLock(ordLock, lockTok);
        if (!alive() || st.gen !== snapGen) return;
        if (handleAuthExpired(res)) { syncOrderBtns("重试买入", "撤回挂单"); return; }
        if (isValidConflict(res)) {
          clearPendingReq(pending.opKey);
          closeMatchingModal("order", snapOrder.orderId, snapGen);
          return refreshState(safeErrText(res, "状态已更新，正在同步最新市场…"));
        }
        var validOk = res.ok && isValidReceipt("cancel", res.data, pending.body, { expectedCardId: snapOrder.cardId, zMap: ZMAP, sMap: SMAP });
        if (!validOk) {
          var unc = isUncertainRes(res) || (res.ok && !validOk);
          if (!unc) clearPendingReq(pending.opKey);
          if (res.status === 404 || (res.ok && !validOk)) {
            closeMatchingModal("order", snapOrder.orderId, snapGen);
            refreshState();
          } else {
            syncOrderBtns("重试买入", "撤回挂单");
          }
          alert(safeErrText(res, "撤单回执格式异常") + (unc ? "（已保留原幂等单号，可安全重试）" : ""));
          return;
        }
        clearPendingReq(pending.opKey);
        var applied = applyServerState(res.data);
        closeMatchingModal("order", snapOrder.orderId, snapGen);
        showToast("已撤回挂单 #" + snapOrder.orderId);
        if (!applied || hasOtherInflight()) refreshState();
      });
    };
  }

  function openListModal(preCardId) {
    var avail = st.cards.filter(function (c) { return isValidCardElem(c, ZMAP, SMAP) && !c.listedOrderId; });
    if (!avail.length) return showErr("当前没有可挂单的生肖卡，请先开启盲盒或从市场买入");
    var snapGen = st.gen;
    var snapMap = Object.create(null);
    avail.forEach(function (c) {
      var v = c.ver == null ? 1 : c.ver;
      snapMap[c.cardId] = {
        gen: snapGen, cardId: c.cardId, owner: lc(c.owner), ver: v,
        sign: c.sign || null, renameCredits: c.renameCredits, renameUsed: !!c.renameUsed
      };
    });
    var preNum = Number(preCardId) || 0;
    var selId = (preNum && avail.some(function (c) { return c.cardId === preNum; })) ? preNum : avail[0].cardId;
    var html = '<div class="zd-mod-hd"><h3>挂单出售生肖守护神 NFT</h3><button type="button" class="zd-x" id="zd-mx" aria-label="关闭">✕</button></div>' +
      '<div class="zd-form">' +
      '<label class="zd-fld"><span>选择藏品</span><select id="zd-lm-card">' + avail.map(function (c) {
        var z = ZMAP[c.zodiac] || ZLIST[0], s = c.sign ? SMAP[c.sign] : null;
        return '<option value="' + esc(c.cardId) + '"' + (c.cardId === selId ? " selected" : "") + '>#' + esc(c.cardId) + ' ' + esc(z.title) + (s ? (" · " + esc(s.name)) : " · 未点亮") + (c.renameCredits > 0 && !c.renameUsed ? " [含改名权]" : " [已改名]") + "</option>";
      }).join("") + "</select></label>" +
      '<label class="zd-fld"><span>挂单售价（DAI · 最低 0.01 · 成交后按此金额全额实收）</span><input id="zd-lm-px" type="number" inputmode="decimal" min="0.01" step="0.01" value="300" placeholder="例如 300"></label>' +
      '<div class="zd-price-box" id="zd-lm-bd"></div>' +
      '<div class="zd-mod-acts"><button type="button" class="ghost" id="zd-lm-c">取消</button><button type="button" class="tea-cta zd-cta" id="zd-lm-go">确认挂单</button></div>' +
      "</div>";
    var m = mountModal(html, "zd-list-mod", { kind: "list", target: selId, gen: snapGen });
    gid("zd-lm-c").onclick = m.close;
    var cardSel = gid("zd-lm-card"), pxIn = gid("zd-lm-px"), goBtn = gid("zd-lm-go");
    var syncBd = function () {
      var curCard = gid("zd-lm-card"), curPx = gid("zd-lm-px"), curBd = gid("zd-lm-bd"), curGo = gid("zd-lm-go");
      if (!curCard || !curPx || !curBd || !curGo) return;
      var cid = Number(curCard.value), busy = !!st.inflight[snapGen + ":card:" + cid];
      var curMod = gid("zd-modal");
      if (curMod && curMod.getAttribute("data-m-kind") === "list") curMod.setAttribute("data-m-target", String(cid));
      var b = calcFee(curPx.value);
      curBd.innerHTML = b.ok
        ? ('<div class="zd-pb-head"><span>预计成交实收</span><strong>' + fm(b.price, 2) + ' <small>DAI</small></strong></div>' +
           '<div class="zd-pb-sub"><span>智能合约自动托管挂单</span><span>随时可免费撤回</span></div>')
        : '<div class="zd-pb-sub"><span>请输入有效挂单价格（最低 0.01 DAI，最多 2 位小数）</span></div>';
      curGo.disabled = busy || !b.ok;
      curGo.textContent = busy ? "上架中…" : "确认挂单";
    };
    cardSel.onchange = syncBd;
    pxIn.oninput = syncBd; syncBd();
    goBtn.onclick = function () {
      if (!alive()) return;
      var cid = Number(cardSel.value), b = calcFee(pxIn.value);
      var snap = snapMap[cid];
      var lockKey = snapGen + ":card:" + cid;
      if (st.inflight[lockKey]) return;
      if (!snap || !b.ok) return alert("请输入有效挂单价格（最低 0.01 DAI，最多 2 位小数）");
      var curCard = st.cards.filter(function (c) { return c.cardId === cid; })[0];
      if (!curCard || !isValidCardElem(curCard, ZMAP, SMAP)) {
        closeMatchingModal("list", cid, snapGen);
        alert("该卡牌数据已变更，请重新核对后再挂单");
        refreshState();
        return;
      }
      var curVer = curCard.ver == null ? 1 : curCard.ver;
      if (st.gen !== snap.gen || curCard.listedOrderId || lc(curCard.owner) !== snap.owner || curVer !== snap.ver || (curCard.sign || null) !== snap.sign || !!curCard.renameUsed !== snap.renameUsed || curCard.renameCredits !== snap.renameCredits) {
        closeMatchingModal("list", cid, snapGen);
        alert("该卡牌状态或权益已在后台更新，请重新确认后再挂单");
        openListModal(cid);
        return;
      }
      var pxStr = b.price.toFixed(2).replace(/(\.\d*?[1-9])0+$|\.0+$/, "$1");
      var pending = getPendingReq(["list", snap.gen, snap.cardId, snap.owner, snap.ver, pxStr], snap.gen, function (reqId) {
        return { action: "list", gen: snap.gen, reqId: reqId, cardId: snap.cardId, expectedOwner: snap.owner, expectedCardVer: snap.ver, priceDai: pxStr };
      });
      if (!pending.ok) {
        if (pending.needRefresh) { closeMatchingModal("list", snap.cardId, snapGen); refreshState(pending.err); }
        else alert(pending.err);
        return;
      }
      var lockTok = acquireLock(lockKey);
      if (!lockTok) return;
      goBtn.disabled = true; goBtn.textContent = "上架中…";
      apiReq("POST", "", pending.body).then(function (res) {
        releaseLock(lockKey, lockTok);
        if (!alive() || st.gen !== snapGen) return;
        if (handleAuthExpired(res)) { syncBd(); return; }
        if (isValidConflict(res)) {
          clearPendingReq(pending.opKey);
          closeMatchingModal("list", snap.cardId, snapGen);
          syncBd();
          return refreshState(safeErrText(res, "状态已更新，正在同步最新状态…"));
        }
        var validOk = res.ok && isValidReceipt("list", res.data, pending.body, { zMap: ZMAP, sMap: SMAP });
        if (!validOk) {
          var unc = isUncertainRes(res) || (res.ok && !validOk);
          if (!unc) clearPendingReq(pending.opKey);
          if (res.status === 404 || (res.ok && !validOk)) {
            closeMatchingModal("list", snap.cardId, snapGen);
            refreshState();
          }
          syncBd();
          return alert(safeErrText(res, "挂单回执格式异常") + (unc ? "（已保留原幂等单号，可安全重试）" : ""));
        }
        clearPendingReq(pending.opKey);
        var applied = applyServerState(res.data);
        closeMatchingModal("list", snap.cardId, snapGen);
        syncBd();
        st.tab = "market";
        showToast("已上架 NFT 交易市场");
        if (!applied || hasOtherInflight()) refreshState();
      });
    };
  }

  function hydrateMediaAndTilt(root) {
    var box = root || A.app;
    var coarse = isTouch();
    var setBtnState = function (btn, state) {
      if (!btn) return;
      var on = state === "on", wait = state === "wait";
      btn.classList.toggle("on", on);
      btn.classList.toggle("wait", wait);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
      var ic = btn.querySelector(".zd-snd-ic"); if (ic) ic.textContent = on ? "🔊" : (wait ? "🔊" : "🔇");
      var tx = btn.querySelector(".zd-snd-txt");
      if (tx) tx.textContent = on ? (btn.getAttribute("data-snd-lbl") || "原声播放中") : (wait ? "轻触任意处发声" : "开启原声");
    };
    var muteAllVideos = function (exceptV) {
      [].forEach.call(D.querySelectorAll("video.zd-vid"), function (ov) {
        if (ov === exceptV) return;
        if (st.soundOwner === ov) st.soundOwner = null;
        try { ov.muted = true; } catch (e) {}
        var p = ov.parentNode;
        var ob = p && p.querySelector ? p.querySelector(".zd-snd-btn") : null;
        setBtnState(ob, "off");
      });
    };
    var isElVisible = function (el) {
      if (!el || !el.isConnected || !el.getBoundingClientRect) return false;
      var r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < (window.innerHeight || D.documentElement.clientHeight || 900);
    };
    var tryPlay = function (v, sb, wantAudio, onSuccess) {
      if (!v || !v.isConnected || v.dataset.failed === "1") return;
      if (v.dataset.loaded !== "1") {
        var src = v.getAttribute("data-src");
        if (!src) return;
        v.dataset.loaded = "1";
        v.playsInline = true;
        v.onerror = function () { v.dataset.failed = "1"; v.classList.remove("ready"); };
        v.onloadeddata = function () { v.classList.add("ready"); };
        v.src = src;
        v.load();
      }
      if (wantAudio) {
        var tok = ++st.soundToken;
        muteAllVideos(v);
        st.soundOwner = v;
        v.muted = false;
        try { v.volume = 0.85; } catch (e) {}
        var pr = v.play();
        if (pr && pr.then) {
          pr.then(function () {
            if (!alive() || !v.isConnected || v.muted || !st.audioPref || tok !== st.soundToken) return;
            st.soundOwner = v;
            setBtnState(sb, "on");
            if (onSuccess) onSuccess();
          }).catch(function (err) {
            if (!alive() || !v.isConnected) return;
            if (tok !== st.soundToken) {
              // 已被更新的发声请求取代：仅当仍可见且自动播放时恢复静音流畅播放，绝不复活已被 IO 暂停的离屏视频
              if (v.hasAttribute("autoplay") && v.paused && isElVisible(v)) {
                try { v.muted = true; } catch (e) {}
                setBtnState(sb, "off");
                v.play().catch(function () {});
              }
              return;
            }
            if (st.soundOwner === v) st.soundOwner = null;
            if (!err || err.name !== "NotAllowedError") {
              setBtnState(sb, "off");
              return;
            }
            try { v.muted = true; } catch (e) {}
            setBtnState(sb, st.audioPref ? "wait" : "off");
            v.play().catch(function () {});
            armAudioUnlock();
          });
        } else {
          setBtnState(sb, "on");
          if (onSuccess) onSuccess();
        }
      } else {
        if (st.soundOwner === v) st.soundOwner = null;
        try { v.muted = true; } catch (e) {}
        setBtnState(sb, "off");
        v.play().catch(function () {});
      }
    };
    var armAudioUnlock = function () {
      if (audioUnlockArmed || !st.audioPref) return;
      audioUnlockArmed = true;
      var evs = ["click", "touchend", "pointerup", "keydown"];
      var cleanup = function () {
        audioUnlockArmed = false;
        audioUnlockCleanup = null;
        evs.forEach(function (evName) { D.removeEventListener(evName, unlockHandler, true); });
      };
      audioUnlockCleanup = cleanup;
      var unlockHandler = function (ev) {
        if (!alive() || !st.audioPref) { cleanup(); return; }
        if (st.soundOwner && st.soundOwner.isConnected && !st.soundOwner.muted && !st.soundOwner.paused) { cleanup(); return; }
        if (ev && ev.target && ev.target.closest && ev.target.closest(".zd-snd-btn")) return;
        var mod = gid("zd-modal");
        var scope = mod || gid("zd-root") || A.app;
        var vids = scope && scope.querySelectorAll ? [].slice.call(scope.querySelectorAll("video.zd-vid[autoplay]")) : [];
        var targetV = vids.filter(function (vv) { return vv.dataset.failed !== "1" && isElVisible(vv); })[0];
        if (!targetV) return;
        var tBtn = targetV.parentNode && targetV.parentNode.querySelector ? targetV.parentNode.querySelector(".zd-snd-btn") : null;
        tryPlay(targetV, tBtn, true, cleanup);
      };
      evs.forEach(function (evName) { D.addEventListener(evName, unlockHandler, { capture: true, passive: true }); });
    };
    if (!vidObs && typeof IntersectionObserver !== "undefined") {
      vidObs = new IntersectionObserver(function (entries) {
        if (!alive()) return;
        entries.forEach(function (en) {
          var v = en.target;
          var ob = v.parentNode && v.parentNode.querySelector ? v.parentNode.querySelector(".zd-snd-btn") : null;
          if (!en.isIntersecting) {
            if (st.soundOwner === v) st.soundOwner = null;
            try { v.muted = true; v.pause(); } catch (e) {}
            setBtnState(ob, "off");
          } else if (v.hasAttribute("autoplay") && v.dataset.loaded === "1") {
            var mod = gid("zd-modal");
            var allowedByModal = !mod || mod.contains(v);
            var hasActiveOwner = st.soundOwner && st.soundOwner !== v && st.soundOwner.isConnected && !st.soundOwner.muted && !st.soundOwner.paused;
            var wantAud = !!st.audioPref && !audioUnlockArmed && allowedByModal && !hasActiveOwner;
            tryPlay(v, ob, wantAud);
          }
        });
      }, { rootMargin: "120px" });
    }
    var primaryAutoClaimed = false;
    [].forEach.call(box.querySelectorAll(".zd-media"), function (el) {
      var v = el.querySelector("video.zd-vid");
      var sb = el.querySelector(".zd-snd-btn");
      if (v) {
        if (vidObs) vidObs.observe(v);
        if (v.hasAttribute("autoplay")) {
          var mod = gid("zd-modal");
          var allowedByModal = !mod || mod.contains(v);
          var wantSound = !!st.audioPref && allowedByModal && !primaryAutoClaimed;
          if (wantSound) primaryAutoClaimed = true;
          tryPlay(v, sb, wantSound);
        }
        if (sb) {
          sb.onclick = function (ev) {
            ev.stopPropagation();
            ev.preventDefault();
            var wantOn = v.muted || v.paused;
            if (wantOn) {
              saveAudioPref(true);
              tryPlay(v, sb, true);
            } else {
              saveAudioPref(false);
              st.soundToken++;
              if (st.soundOwner === v) st.soundOwner = null;
              try { v.muted = true; } catch (e) {}
              setBtnState(sb, "off");
            }
          };
        }
        var hoverT = 0;
        el.onmouseenter = function () { hoverT = setTimeout(function () { if (v.paused) tryPlay(v, sb, !v.muted); }, 120); };
        el.onmouseleave = function () { clearTimeout(hoverT); if (!v.hasAttribute("autoplay") && v.muted) { try { v.pause(); } catch (e) {} } };
      }
      if (!coarse && el.getAttribute("data-tilt") === "1") {
        el.onmousemove = function (ev) {
          var r = el.getBoundingClientRect(), x = (ev.clientX - r.left) / r.width, y = (ev.clientY - r.top) / r.height;
          var rx = (0.5 - y) * 9, ry = (x - 0.5) * 9;
          el.style.setProperty("--rx", rx.toFixed(2) + "deg");
          el.style.setProperty("--ry", ry.toFixed(2) + "deg");
          el.style.setProperty("--mx", (x * 100).toFixed(1) + "%");
          el.style.setProperty("--my", (y * 100).toFixed(1) + "%");
          el.classList.add("tilting");
        };
        el.addEventListener("mouseleave", function () {
          el.classList.remove("tilting");
          el.style.setProperty("--rx", "0deg"); el.style.setProperty("--ry", "0deg");
        });
      }
    });
  }

  function renderStudioBar() {
    return '<div class="zd-studio-bar">' +
      '<div class="zd-sb-left">' +
        '<div class="zd-sb-meta"><span class="zd-sb-dot"></span><span class="zd-sb-label">创世十二生肖 · 星穹琉璃</span><span class="zd-sb-sub">最终定版 · 隐藏验收台</span></div>' +
      '</div>' +
      '<div class="zd-sb-acts"><a class="zd-reset-btn" href="#/admin">← 返回后台</a><a class="zd-reset-btn" href="#/labs">🧪 开发进度</a><button type="button" class="zd-reset-btn" id="zd-reset" title="重置预览沙盒">重置沙盒</button></div>' +
    '</div>';
  }

  function renderStepper() {
    var hasCards = st.cards.length > 0;
    var hasLit = st.cards.some(function (c) { return !!c.sign; });
    var hasRenamed = st.cards.some(function (c) { return !!c.renameUsed; });
    var curStep = st.tab === "market" ? 4 : (st.tab === "rename" ? 3 : (st.tab === "awaken" ? 2 : 1));
    var steps = [
      { n: 1, tag: "第一步", title: "查资格 · 领盲盒", desc: "核验创世域名，1:1 免费开生肖卡", done: hasCards },
      { n: 2, tag: "第二步", title: "选星座 · 唤守护神", desc: "选专属星座，点亮银蓝守护神", done: hasLit },
      { n: 3, tag: "第三步", title: "免费改创世域名", desc: "解锁 1 次更名，全站实时生效", done: hasRenamed },
      { n: 4, tag: "第四步", title: "NFT 交易市场", desc: "稀有藏品自由挂单出售或淘卡", done: false }
    ];
    return '<section class="zd-card tea-card zd-stepper-card" aria-label="四步操作引导">' +
      '<div class="zd-step-hd"><b>操作指南 · 四步玩转创世生肖守护神</b><span>点任意一步直达对应操作区</span></div>' +
      '<div class="zd-stepper" id="zd-stepper">' + steps.map(function (sp) {
        var cls = "zd-step" + (curStep === sp.n ? " on" : "") + (sp.done ? " done" : "");
        return '<button type="button" class="' + cls + '" data-step-go="' + sp.n + '">' +
          '<div class="zd-step-top"><span class="zd-step-num">' + sp.tag + '</span>' +
            (sp.done ? '<em class="zd-step-st done">✓ 已完成</em>' : (curStep === sp.n ? '<em class="zd-step-st cur">进行中</em>' : '<em class="zd-step-st">前往 ›</em>')) +
          '</div>' +
          '<b>' + sp.title + '</b>' +
          '<p>' + sp.desc + '</p>' +
        '</button>';
      }).join("") + '</div>' +
    '</section>';
  }

  function renderGallerySection() {
    return '<section class="zd-card tea-card zd-gallery-top">' +
      '<div class="zd-sec-hd"><div><h2>十二生肖典藏图鉴 · 星穹琉璃</h2><p class="muted">' + esc(FINAL_ART.desc) + '（悬停或点击即可播放动态视频与原声）</p></div><span class="zd-tag gold">12 生肖 × 12 星座 = 144 守护神</span></div>' +
      '<div class="zd-grid zd-grid-4 tea-grid">' + ZLIST.map(function (z) {
        return '<div class="zd-nft-card showcase">' +
          '<div class="zd-card-top"><span class="zd-rar ' + esc(z.rarity.toLowerCase()) + '">' + esc(z.rarity) + '</span><span class="zd-tag dark">' + esc(z.element) + '</span></div>' +
          mediaBlock(z.key, false, null, {}) +
          '<div class="zd-nft-bd"><div class="zd-nft-r1"><b>' + esc(z.title) + '</b><span class="muted">' + esc(z.weight) + '%</span></div>' +
          '<p class="zd-nft-lore">' + esc(z.lore) + '</p></div></div>';
      }).join("") + '</div></section>';
  }

  function renderHero(activeGen, claimedN, claimPct, floorAllIn, grossVolDai) {
    var hz = ZMAP[st.heroZodiac] || ZLIST[0];
    var heroSign = st.heroZodiac === "horse" ? "sagittarius" : (st.heroZodiac === "tiger" ? "aries" : "leo");
    var heroPat = buildLocalPatronus(st.heroZodiac, heroSign);
    var stageHtml = '<div class="zd-hero-stage' + (st.heroPatronus ? " pat" : "") + '">' +
      mediaBlock(st.heroZodiac, st.heroPatronus, st.heroPatronus ? heroSign : null, {
        eager: true, autoplay: true, large: true, morphing: st.heroMorphing,
        showMotionTag: true, astrolabe: st.heroPatronus
      }) +
      '<div class="zd-hero-cap">' +
        '<div class="zd-hc-t"><span class="zd-rar ' + esc(hz.rarity.toLowerCase()) + '">' + esc(hz.rarity) + '</span><b>' + esc(st.heroPatronus ? heroPat.guardianTitle : hz.title) + '</b></div>' +
        '<small>' + esc(st.heroPatronus ? heroPat.spell : hz.lore) + '</small>' +
      '</div>' +
      '<div class="zd-stage-ctrl">' +
        '<div class="zd-morph-seg" id="zd-hero-morph">' +
          '<button type="button" data-hm="0"' + (!st.heroPatronus ? ' class="on"' : "") + '>生肖本尊</button>' +
          '<button type="button" data-hm="1"' + (st.heroPatronus ? ' class="on pat"' : "") + '>银蓝守护神</button>' +
        '</div>' +
        '<div class="zd-hero-pick" id="zd-hero-pick">' +
          '<button type="button" data-hz="dragon"' + (st.heroZodiac === "dragon" ? ' class="on"' : "") + '>辰龙</button>' +
          '<button type="button" data-hz="horse"' + (st.heroZodiac === "horse" ? ' class="on"' : "") + '>午马</button>' +
          '<button type="button" data-hz="tiger"' + (st.heroZodiac === "tiger" ? ' class="on"' : "") + '>寅虎</button>' +
        '</div>' +
      '</div>' +
    '</div>';

    var kpisHtml = '<div class="zd-kpis">' +
      '<div class="zd-kpi"><span>有效创世总量</span><b>' + fm(activeGen, 0) + '</b><small>已销毁 ' + fm(CFG.burnedGenesis || 1637, 0) + '</small></div>' +
      '<div class="zd-kpi"><span>沙盒已领盲盒</span><b>' + fm(claimedN, 0) + ' <em>/ ' + fm(activeGen, 0) + '</em></b><div class="zd-pbar"><i style="width:' + claimPct.toFixed(1) + '%"></i></div></div>' +
      '<div class="zd-kpi"><span>市场地板价</span><b>' + (floorAllIn > 0 ? (fm(floorAllIn, floorAllIn < 10 ? 2 : 0) + ' <em>DAI</em>') : "暂无挂单") + '</b><small>在售 ' + esc(st.listings.length) + ' 枚</small></div>' +
      '<div class="zd-kpi accent"><span>累计成交额</span><b>' + fm(grossVolDai, grossVolDai > 0 && grossVolDai < 10 ? 2 : 0) + ' <em>DAI</em></b><small>' + ((st.trades && st.trades.length > 0) ? ('已成交 ' + esc(st.trades.length) + ' 笔') : (grossVolDai > 0 ? '历史累计模拟成交' : '暂无成交记录')) + '</small></div>' +
    '</div>';

    var introHtml = '<div class="zd-eyebrow"><img class="zd-anubis-ic" src="icons/tokens/chain-anubis.png" alt="Anubis"><span>Anubis 创世域名专属空投 · 星穹琉璃典藏</span></div>' +
      '<h1>创世十二生肖<br><span>灵曜改名卡</span></h1>' +
      '<p class="zd-sub">每枚有效创世免费领一张，<span class="zd-nw">点亮星座唤醒银蓝守护神，</span><span class="zd-nw">解锁一次创世更名。</span></p>' +
      '<div class="zd-hero-acts">' +
        '<button type="button" class="tea-cta zd-cta" id="zd-go-airdrop">第一步：开启盲盒</button>' +
        '<button type="button" class="zd-sec-btn" id="zd-go-market">进入 NFT 交易市场</button>' +
      '</div>' +
      '<div class="zd-hero-path"><span>① 查资格开盲盒</span><i aria-hidden="true">→</i><span>② 选星座唤守护神</span><i aria-hidden="true">→</i><span>③ 免费改名</span><i aria-hidden="true">→</i><span>④ 市场流转</span></div>';

    return '<section class="zd-hero ver-l">' +
      '<div class="zd-hero-a-head">' + introHtml + '</div>' +
      '<div class="zd-hero-r zd-hero-a-art">' + stageHtml + '</div>' +
      '<div class="zd-hero-a-kpis">' + kpisHtml + '</div>' +
    '</section>';
  }

  function renderAirdropTab() {
    var demos = init.demoWallets || [];
    var eligHtml = "";
    if (st.checking) {
      eligHtml = '<div class="zd-loading">正在直连 Anubis 链上创世快照核验持仓…</div>';
    } else if (st.eligErr) {
      eligHtml = '<div class="zd-err">' + esc(st.eligErr) + '</div>';
    } else if (st.elig) {
      var e = st.elig;
      var q = lc(st.domSearch || "");
      var shownGen = q ? e.genesis.filter(function (g) {
        return String(g.no).indexOf(q) >= 0 || lc(g.displayLabel).indexOf(q) >= 0 || lc(g.label).indexOf(q) >= 0;
      }) : e.genesis;
      var genFoldHtml = e.genesis.length
        ? ('<details class="zd-dom-fold" id="zd-dom-fold"' + (st.domListOpen ? " open" : "") + '>' +
            '<summary class="zd-dom-sum">' +
              '<div class="zd-dom-sum-l">' +
                '<span class="zd-dom-ti">📜 名下创世域名清单</span>' +
                '<span class="zd-dom-cnt">共 <b>' + esc(e.genesis.length) + '</b> 枚</span>' +
                (e.unclaimedCount > 0 ? '<span class="zd-tag mint">待开 ' + esc(e.unclaimedCount) + ' 枚</span>' : '') +
                (e.claimedCount > 0 ? '<span class="zd-tag muted">已领 ' + esc(e.claimedCount) + ' 枚</span>' : '') +
              '</div>' +
              '<span class="zd-dom-act"><span class="zd-dom-open-t">展开全部域名 ▾</span><span class="zd-dom-close-t">收起清单 ▴</span></span>' +
            '</summary>' +
            '<div class="zd-dom-body">' +
              ((e.genesis.length > 6 || q) ? ('<div class="zd-dom-search"><input id="zd-dom-q" type="text" value="' + esc(st.domSearch || "") + '" placeholder="快速筛选创世编号或名称（如 888、龙）…" autocomplete="off" spellcheck="false">' + (q ? ('<span class="muted">匹配 ' + esc(shownGen.length) + ' / ' + esc(e.genesis.length) + ' 枚</span>') : '') + '</div>') : '') +
              (shownGen.length ? ('<div class="zd-gen-list">' + shownGen.map(function (g) {
                return '<div class="zd-gen-row' + (g.claimed ? " done" : "") + '">' +
                  '<div class="zd-gen-l"><span class="zd-gen-no">创世 #' + esc(g.no) + '</span><b>' + esc(g.displayLabel) + '.ailgns</b>' +
                  (g.renamed ? '<span class="zd-tag pat">原 ' + esc(g.label) + '</span>' : "") + '</div>' +
                  '<div class="zd-gen-r">' + (g.claimed
                    ? '<span class="zd-tag muted">已领 #' + esc(g.claimedCardId) + '</span>'
                    : '<button type="button" class="zd-sm-cta" data-claim-one="' + esc(g.id) + '"' + (st.claiming ? " disabled" : "") + '>开启盲盒</button>') + '</div></div>';
              }).join("") + '</div>') : '<div class="zd-empty">没有匹配到对应创世域名，请换个关键词试试。</div>') +
            '</div>' +
          '</details>')
        : '<div class="zd-empty">该钱包未持有有效创世域名。普通域名无空投资格，也不具备创世改名权。</div>';

      eligHtml = '<div class="zd-elig-sum">' +
        '<div><span>有效创世持仓</span><b class="gold">' + esc(e.genesisCount) + ' 枚</b></div>' +
        '<div><span>待领生肖盲盒</span><b class="mint">' + esc(e.unclaimedCount) + ' 枚</b></div>' +
        '<div><span>已领盲盒</span><b>' + esc(e.claimedCount) + ' 枚</b></div>' +
        '<div><span>普通域名（无资格）</span><b class="muted">' + esc(e.normalCount) + ' 枚</b></div>' +
      '</div>' +
      (e.unclaimedCount > 0 ? '<div class="zd-claim-bar"><p>每枚有效创世 1:1 免费抽取随机十二生肖视频卡，单批最多开启 20 枚、按创世编号终身防重复。</p><button type="button" class="tea-cta zd-cta" id="zd-claim-all"' + (st.claiming ? " disabled" : "") + '>' + (st.claiming ? "正在开启…" : (e.unclaimedCount > 20 ? ("开启本批 20 枚（共待领 " + esc(e.unclaimedCount) + " 枚）") : ("一键开启全部 " + esc(e.unclaimedCount) + " 枚盲盒"))) + '</button></div>' : "") +
      genFoldHtml +
      (e.normal.length ? '<details class="zd-norm-box"><summary>展开该钱包名下 ' + esc(e.normal.length) + ' 枚普通域名（无空投 · 无改名权）</summary><div class="zd-norm-tags">' +
        e.normal.slice(0, 30).map(function (x) { return '<span>' + esc(x.label) + '.ailgns · <i>' + esc(x.reason) + '</i></span>'; }).join("") + '</div></details>' : "");
    }

    var myCardsHtml = st.cards.length ? ('<section class="zd-card tea-card">' +
      '<div class="zd-sec-hd"><div><h2>我的生肖藏品 <small>(' + st.cards.length + ')</small></h2><p class="muted">点「第二步：点亮星座」立即唤醒银蓝守护神，并激活 1 次创世域名更名权</p></div></div>' +
      '<div class="zd-grid tea-grid">' + st.cards.map(function (c) {
        var z = ZMAP[c.zodiac] || ZLIST[0], s = c.sign ? SMAP[c.sign] : null, pat = s ? (c.patronus || buildLocalPatronus(c.zodiac, c.sign)) : null;
        return '<div class="zd-nft-card' + (s ? " awakened" : "") + '">' +
          '<div class="zd-card-top">' +
            '<span class="zd-rar ' + esc(z.rarity.toLowerCase()) + '">' + esc(z.rarity) + '</span>' +
            (c.listedOrderId ? '<span class="zd-tag gold">挂单中</span>' : (c.renameCredits > 0 && !c.renameUsed ? '<span class="zd-tag mint">含改名权</span>' : '<span class="zd-tag muted">已改名</span>')) +
          '</div>' +
          mediaBlock(c.zodiac, !!s, c.sign, {}) +
          '<div class="zd-nft-bd">' +
            '<div class="zd-nft-r1"><b>' + esc(pat ? pat.guardianTitle : z.title) + '</b><span class="mono">#' + esc(c.cardId) + '</span></div>' +
            '<div class="zd-nft-r2"><span>' + (s ? esc(s.sym + " " + s.name) : "待点亮星座") + '</span><span>创世 #' + esc(c.genesisNo) + '</span></div>' +
            '<div class="zd-nft-acts">' +
              (!c.listedOrderId ? (s
                ? ('<button type="button" class="zd-sm-cta" data-go-rn="' + esc(c.cardId) + '">' + (c.renameUsed ? "看守护神" : "第三步：去改名") + '</button>')
                : ('<button type="button" class="zd-sm-cta" data-go-aw="' + esc(c.cardId) + '">第二步：点亮星座</button>')) +
              '<button type="button" class="zd-sm-ghost" data-open-list="' + esc(c.cardId) + '">去挂单</button>' : '<button type="button" class="zd-sm-ghost" data-go-mkt="1">去市场</button>') +
            '</div></div></div>';
      }).join("") + '</div></section>') : "";

    return '<section class="zd-card tea-card" id="zd-step1">' +
      '<div class="zd-sec-hd"><div><div class="zd-step-pill">第一步</div><h2>查资格 · 领十二生肖盲盒</h2><p class="muted">直连链上有效创世表（8,363 枚有效创世；普通域名无空投、无改名权）</p></div>' +
      '<button type="button" class="zd-sm-ghost" id="zd-conn-w">' + (st.connectedWallet ? ("已连 " + sAddr(st.connectedWallet)) : "连接钱包") + '</button></div>' +
      '<div class="zd-chk-bar">' +
        '<input id="zd-w-in" type="text" value="' + esc(st.walletInput) + '" placeholder="输入 0x 钱包地址查询有效创世数量" autocomplete="off" spellcheck="false">' +
        '<button type="button" class="tea-cta zd-cta" id="zd-chk-go"' + (st.checking ? " disabled" : "") + '>' + (st.checking ? "核验中…" : "查资格") + '</button>' +
      '</div>' +
      '<div class="zd-demos"><span>一键实测：</span>' + demos.map(function (d) {
        return '<button type="button" class="zd-demo-chip" data-demo-w="' + esc(d.addr) + '">' + esc(d.label) + '</button>';
      }).join("") + '</div>' +
      eligHtml + '</section>' + myCardsHtml;
  }

  function renderCardStrip(card) {
    return '<div class="zd-card-strip">' + st.cards.map(function (c) {
      var cz = ZMAP[c.zodiac] || ZLIST[0];
      var cs = c.sign ? SMAP[c.sign] : null;
      return '<button type="button" class="zd-cchip' + (c.cardId === card.cardId ? " on" : "") + (cs ? " lit" : "") + '" data-pick-card="' + esc(c.cardId) + '">' +
        '<b>#' + esc(c.cardId) + ' ' + esc(cz.branch + cz.name) + '</b><small>' + (cs ? esc(cs.sym + cs.name) : "待点亮") + '</small></button>';
    }).join("") + '</div>';
  }

  function renderAwakenTab() {
    if (!st.cards.length) {
      return '<section class="zd-card tea-card zd-empty-big" id="zd-step2"><h3>还没有可点亮的生肖卡</h3><p class="muted">先完成「第一步 · 查资格开盲盒」免费领取生肖卡，或去「第四步 · NFT 交易市场」直接选购含改名权的生肖卡。</p>' +
        '<div class="zd-empty-acts"><button type="button" class="tea-cta zd-cta" id="zd-empty-air">去第一步开启盲盒</button><button type="button" class="zd-sec-btn" id="zd-empty-mkt">进入 NFT 交易市场</button></div></section>';
    }
    var card = st.cards.filter(function (c) { return c.cardId === st.selCardId; })[0] || st.cards[0];
    var z = ZMAP[card.zodiac] || ZLIST[0];
    var litSign = card.sign ? SMAP[card.sign] : null;
    var previewSign = litSign || SMAP[st.selSign] || SLIST[0];
    var pat = buildLocalPatronus(card.zodiac, previewSign.key);

    return '<section class="zd-card tea-card zd-step-single" id="zd-step2">' +
      '<div class="zd-sec-hd"><div><div class="zd-step-pill">第二步</div><h2>选星座 · 点亮唤醒银蓝守护神</h2><p class="muted">参照哈利波特守护神美学，自选星座立即唤醒银蓝守护神并激活创世改名权</p></div></div>' +
      renderCardStrip(card) +
      '<div class="zd-aw-stage' + (litSign ? " pat" : "") + (st.signBurst || st.justAwakenedId === card.cardId ? " burst" : "") + '">' +
        mediaBlock(card.zodiac, !!litSign, litSign ? litSign.key : previewSign.key, {
          eager: true, autoplay: true, large: true,
          morphing: st.justAwakenedId === card.cardId,
          astrolabe: !!litSign,
          burst: st.signBurst
        }) +
        '<div class="zd-aw-info">' +
          '<div class="zd-aw-title">' + (litSign ? ('<span class="zd-tag pat">已觉醒守护神</span><h3>' + esc(pat.guardianTitle) + '</h3>') : ('<span class="zd-tag gold">待点亮星座</span><h3>' + esc(z.title) + '</h3>')) + '</div>' +
          '<p class="zd-aw-spell">' + esc(litSign ? (pat.spell + " · " + pat.resonanceLabel) : ("点亮「" + previewSign.name + "」将召唤：" + pat.guardianTitle)) + '</p>' +
          '<p class="muted">' + esc(litSign ? pat.motto : "点亮后立即激活 1 次创世域名更名权，守护神印记永久随卡可交易。") + '</p>' +
        '</div>' +
      '</div>' +
      (!litSign ? ('<div class="zd-sign-grid" id="zd-sign-grid">' + SLIST.map(function (s) {
        return '<button type="button" class="zd-sign-btn' + (st.selSign === s.key ? " on" : "") + '" data-sign="' + s.key + '"><i>' + esc(s.sym) + '</i><b>' + esc(s.name) + '</b><small>' + esc(s.el) + '</small></button>';
      }).join("") + '</div>' +
      '<button type="button" class="tea-cta zd-cta zd-aw-go" id="zd-do-awaken"' + (st.awakening || st.inflight[st.gen + ":card:" + card.cardId] || card.listedOrderId ? " disabled" : "") + '>' + (card.listedOrderId ? "挂单中，请先撤单" : (st.awakening ? "正在唤醒守护神…" : ("点亮 " + previewSign.name + " · 唤醒守护神"))) + '</button>')
      : '<div class="zd-aw-done-bar"><span>已觉醒守护神（' + esc(pat.elementPair) + '）</span><div class="zd-sb-acts">' +
          (!card.renameUsed ? '<button type="button" class="tea-cta zd-sm-cta" id="zd-next-step3">前往第三步：免费改创世名 →</button>' : '') +
          (!card.listedOrderId ? '<button type="button" class="zd-sm-ghost" data-open-list="' + card.cardId + '">去交易市场挂单</button>' : '<span class="zd-tag gold">市场挂单中</span>') +
        '</div></div>') +
    '</section>';
  }

  function renderRenameTab() {
    if (!st.cards.length) {
      return '<section class="zd-card tea-card zd-empty-big" id="zd-step3"><h3>还没有可用于更名的生肖卡</h3><p class="muted">先完成「第一步 · 查资格开盲盒」领卡，并在「第二步 · 唤守护神」点亮星座即可解锁 1 次创世域名更名权。</p>' +
        '<div class="zd-empty-acts"><button type="button" class="tea-cta zd-cta" id="zd-empty-air">去第一步开启盲盒</button><button type="button" class="zd-sec-btn" id="zd-empty-mkt">进入 NFT 交易市场</button></div></section>';
    }
    var card = st.cards.filter(function (c) { return c.cardId === st.selCardId; })[0] || st.cards[0];
    var litSign = card.sign ? SMAP[card.sign] : null;
    var previewSign = litSign || SMAP[st.selSign] || SLIST[0];
    var pat = buildLocalPatronus(card.zodiac, previewSign.key);
    var eligMatch = st.elig && lc(st.elig.addr) === lc(card.owner) && Array.isArray(st.elig.genesis);
    var genList = eligMatch ? st.elig.genesis : [];
    if (genList.length && !genList.some(function (g) { return g.no === Number(st.renameGenNo); })) st.renameGenNo = genList[0].no;
    if (!genList.length) st.renameGenNo = 0;
    var curGen = genList.filter(function (g) { return g.no === Number(st.renameGenNo); })[0] || null;
    var rChk = previewRenameCheck(st.renameInput);
    var showName = rChk.ok ? rChk.full : (curGen ? (curGen.displayLabel + ".ailgns") : "待选有效创世域名.ailgns");

    return '<section class="zd-card tea-card zd-step-single" id="zd-step3">' +
      '<div class="zd-sec-hd"><div><div class="zd-step-pill">第三步</div><h2>创世更名与全站预览</h2><p class="muted">仅创世域名可改名；普通名免费，2/3/4 位稀有短名严格按域名规则付费</p></div>' +
      (litSign && card.renameCredits > 0 && !card.renameUsed ? '<span class="zd-tag mint">改名权已激活</span>' : (card.renameUsed || !(card.renameCredits > 0) ? '<span class="zd-tag muted">改名权已用</span>' : '<button type="button" class="zd-sm-cta" id="zd-back-step2">先去第二步点亮星座 →</button>')) + '</div>' +
      renderCardStrip(card) +
      '<div class="zd-aw-grid">' +
        '<div>' +
          '<div class="zd-pricing-table">' +
            '<div><span>普通名（中文 ≥ 3 字 / 英文 ≥ 5 位）</span><b class="mint">免费 0 DAI</b></div>' +
            '<div><span>2 字中文稀有短名</span><b class="gold">50 DAI</b></div>' +
            '<div><span>4 位英文稀有短名</span><b class="gold">160 DAI</b></div>' +
            '<div><span>3 位英文稀有短名</span><b class="warn">640 DAI</b></div>' +
            '<div><span>2 位英文超级稀有短名</span><b class="hot">2,000 DAI</b></div>' +
          '</div>' +
          '<div class="zd-form">' +
            '<label class="zd-fld"><span>选择要更名的创世域名（须归属当前卡牌钱包）</span><select id="zd-rn-gen"' + (!genList.length ? " disabled" : "") + '>' + (genList.length ? genList.map(function (g) {
              return '<option value="' + esc(g.no) + '"' + (g.no === Number(st.renameGenNo) ? " selected" : "") + '>创世 #' + esc(g.no) + ' · ' + esc(g.displayLabel) + '.ailgns</option>';
            }).join("") : '<option value="">请先在「第一步 · 查资格」核验卡牌持有钱包的有效创世域名</option>') + '</select></label>' +
            '<label class="zd-fld"><span>输入新的创世名称</span><div class="zd-rn-in"><input id="zd-rn-in" type="text" value="' + esc(st.renameInput) + '" placeholder="例如：九霄、金龙、dragon" autocomplete="off" spellcheck="false"><b>.ailgns</b></div></label>' +
            '<div class="zd-rn-quote ' + (rChk.ok ? rChk.cls : (rChk.empty ? "idle" : "bad")) + '"><span>' + esc(rChk.ok ? rChk.tier : rChk.msg) + '</span>' + (rChk.ok ? ('<b>' + (rChk.fee > 0 ? (fm(rChk.fee, 0) + " DAI") : "0 DAI") + '</b>') : "") + '</div>' +
            '<button type="button" class="tea-cta zd-cta" id="zd-do-rename"' + (!curGen || !litSign || card.renameUsed || !(card.renameCredits > 0) || !rChk.ok || st.renaming || st.inflight[st.gen + ":card:" + card.cardId] || card.listedOrderId ? " disabled" : "") + '>' + (st.renaming ? "提交中…" : (rChk.ok && rChk.fee > 0 ? ("确认更名 · " + fm(rChk.fee, 0) + " DAI") : "确认更名")) + '</button>' +
          '</div>' +
        '</div>' +
        '<div class="zd-site-prev">' +
          '<div class="zd-sp-hd"><b>全站新名称显示效果</b><small>更名后全站 OTC / 账本 / 榜单自动同步</small></div>' +
          '<div class="zd-sp-row"><span>OTC 挂单卖家名片</span><div class="zd-sp-val"><span class="zd-gold-name">' + esc(showName) + '</span><em class="zd-pat-chip">' + esc(pat.badgeText) + '</em></div></div>' +
          '<div class="zd-sp-row"><span>Anubis 账本反解</span><div class="zd-sp-val"><span class="mono">' + sAddr(st.walletInput || "0xae5a079ad9b76703d5e3950f3375b4d5fdd5f2ab") + '</span> → <b>' + esc(showName) + '</b></div></div>' +
          '<div class="zd-sp-row"><span>守护神荣誉称号</span><div class="zd-sp-val"><span class="zd-pat-chip">' + esc(pat.guardianTitle) + '</span></div></div>' +
        '</div>' +
      '</div>' +
    '</section>';
  }

  function renderMarketTab() {
    var list = st.listings.filter(function (o) {
      if (st.fZodiac !== "all" && o.zodiac !== st.fZodiac) return false;
      if (st.fSign !== "all" && o.sign !== st.fSign) return false;
      if (st.fStatus === "has_rename" && !(o.renameCredits > 0 && !o.renameUsed)) return false;
      if (st.fStatus === "unlit" && !!o.sign) return false;
      if (st.fStatus === "patronus" && !o.sign) return false;
      return true;
    }).slice();
    if (st.fSort === "price_asc") list.sort(function (a, b) { return a.priceDai - b.priceDai; });
    else if (st.fSort === "price_desc") list.sort(function (a, b) { return b.priceDai - a.priceDai; });
    else list.sort(function (a, b) { return (b.listedAt || 0) - (a.listedAt || 0); });

    var filterControls = '<div class="zd-flt-controls">' +
      '<select id="zd-f-z" aria-label="按生肖筛选"><option value="all">全部 12 生肖</option>' + ZLIST.map(function (z) { return '<option value="' + z.key + '"' + (st.fZodiac === z.key ? " selected" : "") + '>' + esc(z.title) + "</option>"; }).join("") + "</select>" +
      '<select id="zd-f-s" aria-label="按星座筛选"><option value="all">全部 12 星座</option>' + SLIST.map(function (s) { return '<option value="' + s.key + '"' + (st.fSign === s.key ? " selected" : "") + '>' + esc(s.sym + " " + s.name) + "</option>"; }).join("") + "</select>" +
      '<select id="zd-f-st" aria-label="按状态筛选">' +
        '<option value="all"' + (st.fStatus === "all" ? " selected" : "") + '>全部状态</option>' +
        '<option value="has_rename"' + (st.fStatus === "has_rename" ? " selected" : "") + '>仅看含改名权</option>' +
        '<option value="unlit"' + (st.fStatus === "unlit" ? " selected" : "") + '>未点亮盲卡</option>' +
        '<option value="patronus"' + (st.fStatus === "patronus" ? " selected" : "") + '>已觉醒守护神</option>' +
      '</select>' +
      '<select id="zd-f-sort" aria-label="排序">' +
        '<option value="price_asc"' + (st.fSort === "price_asc" ? " selected" : "") + '>价格：低 → 高</option>' +
        '<option value="price_desc"' + (st.fSort === "price_desc" ? " selected" : "") + '>价格：高 → 低</option>' +
        '<option value="newest"' + (st.fSort === "newest" ? " selected" : "") + '>最新上架</option>' +
      '</select>' +
    '</div>';

    return '<section class="zd-card tea-card" id="zd-step4">' +
      '<div class="zd-mkt-top">' +
        '<div class="zd-mkt-tl"><div><div class="zd-step-pill">第四步</div><h2>独立视频 NFT 交易市场</h2></div><span class="zd-fee-tag">智能合约原子托管 · 即买即得</span></div>' +
        '<div class="zd-mkt-tr"><button type="button" class="zd-sm-ghost zd-mob-flt-btn" id="zd-mob-flt">筛选 (' + list.length + ') ▾</button><button type="button" class="tea-cta zd-sm-cta" id="zd-mkt-list-btn">挂单卖卡</button></div>' +
      '</div>' +
      '<div class="zd-flt-bar' + (st.mobFilterOpen ? " open" : "") + '">' + filterControls + '</div>' +
      (list.length ? '<div class="zd-grid tea-grid">' + list.map(function (o) {
        var z = ZMAP[o.zodiac] || ZLIST[0], s = o.sign ? SMAP[o.sign] : null, pat = s ? buildLocalPatronus(o.zodiac, o.sign) : null;
        var bd = calcFee(o.priceDai);
        return '<article class="zd-nft-card mkt' + (s ? " awakened" : "") + '" data-open-ord="' + esc(o.orderId) + '">' +
          '<div class="zd-card-top">' +
            '<span class="zd-rar ' + esc(z.rarity.toLowerCase()) + '">' + esc(z.rarity) + '</span>' +
            (o.renameCredits > 0 && !o.renameUsed ? '<span class="zd-tag mint">含改名权</span>' : '<span class="zd-tag muted">已改名</span>') +
          '</div>' +
          mediaBlock(o.zodiac, !!s, o.sign, {}) +
          '<div class="zd-nft-bd">' +
            '<div class="zd-nft-r1"><b title="' + esc(pat ? pat.guardianTitle : z.title) + '">' + esc(pat ? pat.guardianTitle : z.title) + '</b><span class="mono">#' + esc(o.cardId) + '</span></div>' +
            '<div class="zd-nft-r2"><span>' + (s ? esc(s.sym + " " + s.name) : "星座自选") + '</span><span>创世 #' + esc(o.genesisNo) + '</span></div>' +
            '<div class="zd-mkt-px"><div><strong>' + (bd.ok ? (fm(bd.total, 2) + ' <small>DAI</small>') : '报价异常') + '</strong><span>' + (bd.ok ? '一口价 · 即买即得' : '请刷新重试') + '</span></div>' +
              '<button type="button" class="zd-buy-pill" data-open-ord="' + esc(o.orderId) + '"' + (!bd.ok && !o.isMine ? ' disabled' : '') + '>' + (o.isMine ? "管理" : "买入") + '</button></div>' +
          '</div></article>';
      }).join("") + '</div>' : (st.listings.length ? '<div class="zd-empty">当前筛选条件下暂无符合条件的藏品，请调整上方筛选条件。</div>' : '<div class="zd-empty">当前市场暂无在售藏品，可点击右上角「挂单卖卡」上架您的生肖守护神。</div>')) +
    '</section>' +
    '<section class="zd-card tea-card zd-escrow-card">' +
      '<div class="zd-sec-hd"><div><h3>最新成交记录与链上托管</h3><p class="muted">沙盒模拟数据 · 上链后由无管理员智能合约原子托管交割，钱卡同步到账</p></div>' +
      '<span class="zd-tag gold">沙盒成交额 ' + fm((Number(st.stats.totalVolumeDai || 0) + Number(st.stats.totalFeeDai || 0)), 0) + ' DAI</span></div>' +
      '<div class="zd-escrow-2row">' +
        '<div><span>独立市场托管合约</span><code class="mono">ZodiacNftMarket.sol · 无管理员防重入原子交割（待部署）</code></div>' +
      '</div>' +
      '<div class="zd-tr-list">' + (st.trades || []).slice(0, 8).map(function (t) {
        var z = ZMAP[t.zodiac] || ZLIST[0], s = t.sign ? SMAP[t.sign] : null;
        return '<div class="zd-tr-row"><span>' + tm(t.at) + '</span><b>#' + esc(t.cardId) + ' ' + esc(z.title) + (s ? (" · " + esc(s.sym + s.name)) : "") + '</b>' +
          '<span class="mono gold">成交 ' + fm(t.buyerTotalDai != null ? Number(t.buyerTotalDai) : (Number(t.priceDai || 0) + Number(t.feeDai || 0)), 2) + ' DAI</span></div>';
      }).join("") + '</div>' +
    '</section>';
  }

  function paint() {
    if (!alive()) return;
    pickDefaultCard();
    var activeEl = D.activeElement, focusId = activeEl && activeEl.id ? activeEl.id : "";
    var selStart = activeEl && typeof activeEl.selectionStart === "number" ? activeEl.selectionStart : null;

    var activeGen = Number(CFG.activeGenesis || 8363);
    var claimedN = Number((st.stats && st.stats.totalClaimed) || 0);
    var claimPct = Math.min(100, Math.max(2, (claimedN / Math.max(1, activeGen)) * 100));
    var validTotals = st.listings.map(function (x) { return calcFee(x.priceDai); }).filter(function (b) { return b.ok && b.total > 0; }).map(function (b) { return b.total; });
    var floorAllIn = validTotals.length ? Math.min.apply(null, validTotals) : 0;
    var grossVolDai = Number((st.stats && st.stats.totalVolumeDai) || 0) + Number((st.stats && st.stats.totalFeeDai) || 0);
    var litCardsN = st.cards.filter(function (c) { return !!c.sign && !c.renameUsed; }).length;

    var tabsHtml = '<div class="zd-tabs" id="zd-tabs">' +
      '<button type="button" data-t="airdrop"' + (st.tab === "airdrop" ? ' class="on"' : "") + '>第一步 · 查资格' + (st.elig && st.elig.unclaimedCount ? (' <em>' + st.elig.unclaimedCount + '</em>') : "") + '</button>' +
      '<button type="button" data-t="awaken"' + (st.tab === "awaken" ? ' class="on"' : "") + '>第二步 · 唤守护神' + (st.cards.length ? (' <em>' + st.cards.length + '</em>') : "") + '</button>' +
      '<button type="button" data-t="rename"' + (st.tab === "rename" ? ' class="on"' : "") + '>第三步 · 改创世名' + (litCardsN ? (' <em>' + litCardsN + '</em>') : "") + '</button>' +
      '<button type="button" data-t="market"' + (st.tab === "market" ? ' class="on"' : "") + '>第四步 · 交易市场 <em>' + st.listings.length + '</em></button>' +
    '</div>';

    var noticeHtml = (st.toast ? '<div class="zd-toast">' + esc(st.toast) + '</div>' : "") +
      (st.errMsg ? '<div class="zd-err">' + esc(st.errMsg) + '</div>' : "");

    var bodyHtml = st.tab === "airdrop" ? renderAirdropTab() : (st.tab === "awaken" ? renderAwakenTab() : (st.tab === "rename" ? renderRenameTab() : renderMarketTab()));

    A.app.innerHTML = '<div class="zd-page" id="zd-root" data-nolang="1" data-zd-ver="l" data-zd-art="crystal">' +
      renderStudioBar() +
      renderHero(activeGen, claimedN, claimPct, floorAllIn, grossVolDai) +
      renderStepper() +
      renderGallerySection() +
      '<div class="zd-workspace" id="zd-workspace">' + tabsHtml + noticeHtml + bodyHtml + '</div>' +
    '</div>';
    bindEvents();
    hydrateMediaAndTilt(A.app);
    if (focusId) {
      var el2 = gid(focusId);
      if (el2 && el2.focus) {
        el2.focus();
        if (selStart != null && el2.setSelectionRange) { try { el2.setSelectionRange(selStart, selStart); } catch (e) {} }
      }
    }
  }

  function scrollToId(id) {
    setTimeout(function () {
      var el = gid(id);
      if (el && el.scrollIntoView) el.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 40);
  }

  function bindEvents() {
    var on = function (id, fn) { var el = gid(id); if (el) el.onclick = fn; };
    var stepper = gid("zd-stepper");
    if (stepper) stepper.onclick = function (e) {
      var b = hit(e, "button[data-step-go]"); if (!b) return;
      var n = Number(b.getAttribute("data-step-go"));
      st.errMsg = "";
      if (n === 1) { st.tab = "airdrop"; paint(); scrollToId("zd-workspace"); }
      else if (n === 2) { st.tab = "awaken"; paint(); scrollToId("zd-workspace"); }
      else if (n === 3) { st.tab = "rename"; paint(); scrollToId("zd-workspace"); }
      else if (n === 4) { st.tab = "market"; paint(); scrollToId("zd-workspace"); }
    };
    on("zd-go-airdrop", function () { st.tab = "airdrop"; paint(); scrollToId("zd-workspace"); });
    on("zd-go-market", function () { st.tab = "market"; paint(); scrollToId("zd-workspace"); });
    on("zd-empty-air", function () { st.tab = "airdrop"; paint(); scrollToId("zd-workspace"); });
    on("zd-empty-mkt", function () { st.tab = "market"; paint(); scrollToId("zd-workspace"); });
    on("zd-next-step3", function () { st.tab = "rename"; paint(); scrollToId("zd-workspace"); });
    on("zd-back-step2", function () { st.tab = "awaken"; paint(); scrollToId("zd-workspace"); });
    var dfold = gid("zd-dom-fold");
    if (dfold) dfold.ontoggle = function () { st.domListOpen = !!dfold.open; };
    var dq = gid("zd-dom-q");
    if (dq) {
      dq.oninput = function (e) { st.domSearch = dq.value; st.domListOpen = true; if (e && e.isComposing) return; paint(); };
      dq.oncompositionend = function () { st.domSearch = dq.value; st.domListOpen = true; paint(); };
    }
    on("zd-reset", function () {
      var snapGen = st.gen;
      var lockKey = snapGen + ":reset";
      if (st.inflight[lockKey]) return;
      if (!confirm("重置隐藏预览沙盒演示数据（恢复初始 12 枚市场挂单）？")) return;
      var pending = getPendingReq(["reset_demo", snapGen], snapGen, function (reqId, genTag) {
        return { action: "reset_demo", gen: genTag, reqId: reqId };
      });
      if (!pending.ok) {
        if (pending.needRefresh) refreshState(pending.err, { recheckElig: true });
        else showErr(pending.err);
        return;
      }
      var lockTok = acquireLock(lockKey);
      if (!lockTok) return;
      apiReq("POST", "", pending.body).then(function (r) {
        releaseLock(lockKey, lockTok);
        if (!alive()) return;
        if (handleAuthExpired(r)) return;
        if (isValidConflict(r)) {
          clearPendingReq(pending.opKey);
          return refreshState((r.data && r.data.error) || "沙盒纪元已更新，正在同步最新状态…", { recheckElig: true });
        }
        var validOk = r.ok && isValidReceipt("reset_demo", r.data, pending.body, { zMap: ZMAP, sMap: SMAP });
        if (validOk) {
          clearPendingReq(pending.opKey);
          var s = r.data.state;
          var applied = applyServerState({ gen: r.data.gen, rev: r.data.rev, cards: s.cards, renames: s.renames, listings: s.listings, trades: s.trades, stats: s.stats }, { allowSameRev: true });
          st.selCardId = 0; showToast("隐藏预览沙盒已重置");
          if (!applied || hasOtherInflight()) refreshState("", { recheckElig: true });
          else if (isAddr(st.walletInput)) checkEligibility(st.walletInput);
        } else {
          var unc = isUncertainRes(r) || (r.ok && !validOk);
          if (!unc) clearPendingReq(pending.opKey);
          if (r.ok && !validOk) refreshState();
          showErr(((r.data && r.data.error) || "重置回执格式异常") + (unc ? "（已保留原幂等单号，可安全重试）" : ""));
        }
      });
    });
    var hm = gid("zd-hero-morph");
    if (hm) hm.onclick = function (e) {
      var b = hit(e, "button[data-hm]"); if (!b) return;
      var want = b.getAttribute("data-hm") === "1";
      if (want === st.heroPatronus) return;
      st.heroMorphing = true; st.heroPatronus = want; paint();
      setTimeout(function () { if (alive()) { st.heroMorphing = false; paint(); } }, 780);
    };
    var hp = gid("zd-hero-pick");
    if (hp) hp.onclick = function (e) {
      var b = hit(e, "button[data-hz]"); if (!b) return;
      st.heroZodiac = b.getAttribute("data-hz"); paint();
    };
    var tabs = gid("zd-tabs");
    if (tabs) tabs.onclick = function (e) {
      var b = hit(e, "button[data-t]"); if (!b) return;
      st.tab = b.getAttribute("data-t"); st.errMsg = ""; paint();
    };
    var wIn = gid("zd-w-in");
    if (wIn) {
      wIn.oninput = function () { st.walletInput = wIn.value; };
      wIn.onkeydown = function (e) { if (e.key === "Enter") checkEligibility(wIn.value); };
    }
    on("zd-chk-go", function () { checkEligibility(st.walletInput); });
    on("zd-conn-w", function () {
      if (!A.wallets || !A.wallets.choose) return showErr("未检测到浏览器钱包，可直接输入 0x 地址核验");
      A.wallets.choose().then(function (p) { return A.wallets.ask(p, { method: "eth_requestAccounts" }); }).then(function (ac) {
        var a = lc(ac && ac[0]);
        if (isAddr(a)) { st.connectedWallet = a; st.walletInput = a; checkEligibility(a); }
      }).catch(function (e) { showErr((e && e.message) || "钱包连接已取消"); });
    });
    qsa("[data-demo-w]").forEach(function (b) { b.onclick = function () { checkEligibility(b.getAttribute("data-demo-w")); }; });
    on("zd-claim-all", function () { doClaim(null); });
    qsa("[data-claim-one]").forEach(function (b) { b.onclick = function () { doClaim([b.getAttribute("data-claim-one")]); }; });
    qsa("[data-go-aw]").forEach(function (b) { b.onclick = function () { st.selCardId = Number(b.getAttribute("data-go-aw")); st.tab = "awaken"; paint(); scrollToId("zd-workspace"); }; });
    qsa("[data-go-rn]").forEach(function (b) { b.onclick = function () { st.selCardId = Number(b.getAttribute("data-go-rn")); st.tab = "rename"; paint(); scrollToId("zd-workspace"); }; });
    qsa("[data-go-mkt]").forEach(function (b) { b.onclick = function () { st.tab = "market"; paint(); scrollToId("zd-workspace"); }; });
    qsa("[data-open-list]").forEach(function (b) { b.onclick = function (e) { e.stopPropagation(); openListModal(Number(b.getAttribute("data-open-list"))); }; });
    qsa("[data-pick-card]").forEach(function (b) { b.onclick = function () { st.selCardId = Number(b.getAttribute("data-pick-card")); paint(); }; });
    var sg = gid("zd-sign-grid");
    if (sg) sg.onclick = function (e) {
      var b = hit(e, "[data-sign]"); if (!b) return;
      st.selSign = b.getAttribute("data-sign");
      st.signBurst = true; paint();
      setTimeout(function () { if (alive()) { st.signBurst = false; paint(); } }, 440);
    };
    on("zd-do-awaken", doAwaken);
    var rg = gid("zd-rn-gen"); if (rg) rg.onchange = function () { st.renameGenNo = Number(rg.value); paint(); };
    var ri = gid("zd-rn-in");
    if (ri) {
      ri.oninput = function (e) { st.renameInput = ri.value; if (e && e.isComposing) return; paint(); };
      ri.oncompositionend = function () { st.renameInput = ri.value; paint(); };
    }
    on("zd-do-rename", doRename);
    on("zd-mob-flt", function () { st.mobFilterOpen = !st.mobFilterOpen; paint(); });
    on("zd-mkt-list-btn", function () { openListModal(0); });
    var fz = gid("zd-f-z"); if (fz) fz.onchange = function () { st.fZodiac = fz.value; paint(); };
    var fs = gid("zd-f-s"); if (fs) fs.onchange = function () { st.fSign = fs.value; paint(); };
    var fst = gid("zd-f-st"); if (fst) fst.onchange = function () { st.fStatus = fst.value; paint(); };
    var fso = gid("zd-f-sort"); if (fso) fso.onchange = function () { st.fSort = fso.value; paint(); };
    qsa("[data-open-ord]").forEach(function (el) {
      el.onclick = function (e) {
        e.stopPropagation();
        var oid = Number(el.getAttribute("data-open-ord"));
        var ord = st.listings.filter(function (x) { return x.orderId === oid; })[0];
        if (ord) openMarketTheater(ord);
      };
    });
    qsa("[data-copy]").forEach(function (b) {
      b.onclick = function (e) {
        e.stopPropagation();
        copyText(b.getAttribute("data-copy"));
        b.textContent = "已复制";
        setTimeout(function () { if (alive() && b.isConnected) b.textContent = "复制"; }, 1400);
      };
    });
  }

  paint();
  if (st.walletInput) checkEligibility(st.walletInput);
}

A.pages["zodiac-preview"] = function (rid) { loadPage(rid); };
A.pages.zodiac = function (rid) { loadPage(rid); };
})();
