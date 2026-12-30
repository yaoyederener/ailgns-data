// 💸 站长独立结算与高频互转台（#/partner/settle、#/settle）
// 仅站长口令（FEEDBACK_KEY / BACKUP_KEY）可见；严禁向公开页面或合伙人只读口令暴露任何自定义账户与比例。
(function () {
"use strict";
var A = window.AIL, D = document, B = BigInt, Z = B(0);
var esc = A.esc || function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
var gid = function (id) { return D.getElementById(id); };
var qsa = function (sel) { return [].slice.call(A.app.querySelectorAll(sel)); };
var hit = function (e, sel) { return e && e.target && e.target.closest ? e.target.closest(sel) : null; };
var ga = function (el, k) { return el.getAttribute(k); };
var dv = function (c, h, a) { return '<div class="stl-' + c + '"' + (a || "") + ">" + h + "</div>"; };
var sp = function (c, h) { return '<span class="stl-' + c + '">' + h + "</span>"; };
var bt = function (cls, attr, txt) { return '<button type="button"' + (cls ? ' class="' + cls + '"' : "") + (attr ? " " + attr : "") + ">" + txt + "</button>"; };
var gd = function (cls, t, b, st) { return dv("guard " + cls, "<b>" + t + "</b><span>" + b + "</span>", st); };
var txLk = function (h, lbl) { return '<a href="#/scan/tx/' + esc(h) + '">' + (lbl || "中文账本 ›") + "</a>"; };
var adLk = function (a, lbl, cls) { return '<a' + (cls ? ' class="' + cls + '"' : "") + ' href="#/scan/' + esc(a) + '">' + (lbl || "账本 ›") + "</a>"; };
var wErr = function (e) { return (A.wallet && A.wallet.error ? A.wallet.error(e) : (e && e.message) || String(e)); };
var isHex = function (v) { return typeof v === "string" && /^0x[0-9a-fA-F]+$/.test(v); };
var lc = function (s) { return String(s == null ? "" : s).trim().toLowerCase(); };
var isAddr = function (s) { return /^0x[0-9a-f]{40}$/.test(lc(s)); };

var OWNER_SRC = "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6";
var TRANSIT_ADDR = "0x701876eb1b6cea82774f7041e092f7740624af81";
var TOK_ORDER = ["AiLGNS", "DAI", "LGNS", "gLGNS", "USDT"];
var TOKS = {
  AiLGNS: { sym: "AiLGNS", name: "AiLGNS", addr: "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb", dec: 18, showDec: 4, ico: "icons/tokens/ailgns.png?v=1" },
  DAI:    { sym: "DAI",    name: "DAI (含Gas)", addr: "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14", dec: 18, showDec: 2, ico: "icons/tokens/dai.png?v=1" },
  LGNS:   { sym: "LGNS",   name: "LGNS", addr: "0x4d1d808a081fdac440703b3765fc61f8028c06b8", dec: 9,  showDec: 2, ico: "icons/tokens/lgns.png?v=1" },
  gLGNS:  { sym: "gLGNS",  name: "gLGNS", addr: "0xf140a92c156e76f5a1d3d6f96284b250330f8f4c", dec: 18, showDec: 4, ico: "icons/tokens/glgns.png?v=1" },
  USDT:   { sym: "USDT",   name: "LZ-USDT", addr: "0xa0bd8b3d33718f623c5c1f1551b5b069f6a4f127", dec: 6,  showDec: 2, ico: "icons/tokens/usdt.png?v=1" }
};
var TOK_SET = { "0xdfb6a28bc6dc51fed17c27c880f2c66cdd040a3e": 1 };
TOK_ORDER.forEach(function (k) { TOK_SET[TOKS[k].addr.toLowerCase()] = 1; });
var REGS = { ailgns: "0xbc408e9d7350967e7247c917a086cb4ece0ed988", lgns: "0x93af23fe74e5180f54f0996fa6bb6c157775f7f3" };
var GROUP_META = { all: "全部", settlement: "分账结算", own: "自有专户", pool: "资金池", custom: "自定义" };
var PEND_KEY = "ailgns_settle_pending_v1";

function ownerKey() { try { return localStorage.getItem("fbKey") || localStorage.getItem("ptnKey") || ""; } catch (e) { return ""; } }
function saveOwnerKey(v) { try { localStorage.setItem("fbKey", v); localStorage.setItem("ptnKey", v); } catch (e) {} }
function isDummy(a) {
  a = lc(a);
  return !isAddr(a) || /^0x0{26,}[0-9a-f]{0,14}$/.test(a) || /^0x[0-9a-f]{1,6}0{26,}[0-9a-f]{0,13}$/.test(a) ||
    /^0x([0-9a-f])\1{39}$/.test(a) || /^0x([0-9a-f]{2})\1{19}$/.test(a) || /^0x(?:0123456789abcdef){2}|^0x(?:1234567890){4}/.test(a);
}
function pad64(h) { return String(h || "").replace(/^0x/i, "").toLowerCase().padStart(64, "0"); }
function sAddr(a) { a = String(a || ""); return a.length === 42 ? (a.slice(0, 6) + "…" + a.slice(-4)) : a; }
function fmtAddrHi(a) {
  a = String(a || "");
  if (a.length !== 42) return esc(a);
  return '<span class="stl-addr-l1"><b class="hi">' + esc(a.slice(0, 6)) + '</b><span class="mid">' + esc(a.slice(6, 22)) + '</span></span>' +
    '<span class="stl-addr-l2"><span class="mid">' + esc(a.slice(22, 38)) + '</span><b class="hi">' + esc(a.slice(38)) + "</b></span>";
}
function tokIc(sym, cls) {
  var t = TOKS[sym] || TOKS.AiLGNS;
  return '<span class="stl-tok-ic ' + cls + '"><img src="' + t.ico + '" alt="' + esc(sym) + '"><img class="an" src="icons/tokens/chain-anubis.png?v=4" alt=""></span>';
}
function fm(v, d) { var n = Number(v); return isFinite(n) ? n.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: d == null ? 2 : d }) : "—"; }
function tm(t) {
  if (!t) return "—";
  var x = new Date(Number(t) + 8 * 3600e3);
  return (x.getUTCMonth() + 1) + "/" + x.getUTCDate() + " " + String(x.getUTCHours()).padStart(2, "0") + ":" + String(x.getUTCMinutes()).padStart(2, "0");
}
function pow10(n) { var r = B(1), t = B(10); for (var i = 0; i < n; i++) r = r * t; return r; }
function cnhWei(n, p) { return B(Math.ceil(Number(n || 0) * 1e6)) * pow10(p); }
function parseU(str, dec) {
  var s = String(str == null ? "" : str).trim();
  if (!s) return { ok: false, error: "请输入有效正数金额" };
  if (s.indexOf(",") >= 0) return { ok: false, error: "金额请勿包含逗号，请直接输入纯数字与小数点" };
  if (!/^\d{1,36}(?:\.\d+)?$/.test(s)) return { ok: false, error: "请输入有效正数金额（仅支持纯数字与小数点）" };
  var p = s.split("."), intNorm = (p[0] || "0").replace(/^0+(?=\d)/, "") || "0", frac = p[1] || "";
  if (frac.length > dec) return { ok: false, error: "小数位超过该币种精度上限（最多 " + dec + " 位小数）" };
  var fTrim = frac.replace(/0+$/, ""), clean = fTrim ? (intNorm + "." + fTrim) : intNorm;
  var val = B(intNorm) * pow10(dec) + B((frac + "0".repeat(dec - frac.length)) || "0");
  if (val <= Z) return { ok: false, error: "转账金额必须大于 0" };
  if (val > ((B(1) << B(256)) - B(1))) return { ok: false, error: "转账金额超出链上 uint256 上限" };
  return { ok: true, value: val, clean: clean };
}
function loadPend() {
  try {
    var raw = localStorage.getItem(PEND_KEY), arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.filter(function (x) {
      return x && typeof x === "object" && /^0x[0-9a-f]{64}$/i.test(String(x.tx || "")) && isAddr(x.from) && isAddr(x.to) && TOKS[x.tok];
    }).slice(0, 20) : [];
  } catch (e) { return []; }
}
function savePend(list) { try { localStorage.setItem(PEND_KEY, JSON.stringify((list || []).slice(0, 20))); } catch (e) {} }
function fmtU(bi, dec, showDec) {
  if (bi == null) return "";
  var b = typeof bi === "bigint" ? bi : B(bi);
  if (b <= Z) return "0";
  var keep = Math.min(dec, showDec == null ? 4 : showDec), sc = b / pow10(dec - keep), base = pow10(keep);
  if (keep === 0) return (sc / base).toString();
  var fs = (sc % base).toString().padStart(keep, "0").replace(/0+$/, "");
  return fs ? ((sc / base).toString() + "." + fs) : (sc / base).toString();
}
function biToNum(bi, dec) {
  if (bi == null) return null;
  try { var b = typeof bi === "bigint" ? bi : B(bi); return dec <= 9 ? (Number(b) / Math.pow(10, dec)) : (Number(b / pow10(dec - 6)) / 1e6); } catch (e) { return null; }
}
function hexU(hex) {
  if (typeof hex !== "string" || !/^0x[0-9a-fA-F]{64,}$/.test(hex)) return null;
  try { return B("0x" + hex.slice(2, 66)); } catch (e) { return null; }
}
function eoaCode(code) {
  if (typeof code !== "string" || !/^0x[0-9a-fA-F]*$/.test(code)) return null;
  var s = code.toLowerCase();
  return s === "0x" || s === "0x0" || /^0xef0100[0-9a-f]{40}$/.test(s);
}
function decAbiStr(hex) {
  if (!hex || typeof hex !== "string" || hex.indexOf("0x") !== 0 || hex.length < 130) return "";
  try {
    var off = parseInt(hex.slice(2, 66), 16) * 2, len = parseInt(hex.slice(2 + off, 2 + off + 64), 16);
    if (!len || len > 256 || 2 + off + 64 + len * 2 > hex.length) return "";
    var body = hex.slice(2 + off + 64, 2 + off + 64 + len * 2), bytes = new Uint8Array(len);
    for (var i = 0; i < len; i++) bytes[i] = parseInt(body.slice(i * 2, i * 2 + 2), 16);
    return new TextDecoder().decode(bytes).replace(/\0+$/, "");
  } catch (e) { return ""; }
}
function encAbiOneStr(str) {
  var b = new TextEncoder().encode(str), h = "";
  for (var i = 0; i < b.length; i++) h += b[i].toString(16).padStart(2, "0");
  return "0000000000000000000000000000000000000000000000000000000000000020" + b.length.toString(16).padStart(64, "0") + h.padEnd(Math.ceil(h.length / 64) * 64, "0");
}
function raceTo(p, ms, fb) {
  return new Promise(function (res) {
    var done = false, t = setTimeout(function () { if (!done) { done = true; res(fb); } }, ms);
    Promise.resolve(p).then(function (v) { if (!done) { done = true; clearTimeout(t); res(v); } }, function () { if (!done) { done = true; clearTimeout(t); res(fb); } });
  });
}
function fwdDom(fullDom) {
  var m = String(fullDom || "").trim().toLowerCase().match(/^([^.\s]+)\.(ailgns|lgns)$/);
  if (!m) return Promise.resolve("");
  return raceTo(A.call(REGS[m[2]], "0x461a4478" + encAbiOneStr(m[1])).then(function (r) {
    if (!r || r.length < 66) return "";
    var a = "0x" + r.slice(26, 66).toLowerCase();
    return /^0x0{40}$/.test(a) ? "" : a;
  }, function () { return ""; }), 6000, "");
}
var domCache = {};
function revName(addr) {
  var la = lc(addr);
  if (!isAddr(la)) return Promise.resolve("");
  if (domCache[la] !== undefined) return Promise.resolve(domCache[la]);
  var ask = function (reg, tld) {
    return raceTo(A.call(reg, "0xf5c57382" + pad64(la)).then(function (h) { var s = decAbiStr(h); return s ? (s + "." + tld) : ""; }, function () { return ""; }), 5000, "");
  };
  return Promise.all([ask(REGS.ailgns, "ailgns"), ask(REGS.lgns, "lgns")]).then(function (rs) { return (domCache[la] = rs[0] || rs[1] || ""); });
}
function cpTxt(txt, btn, orig) {
  var done = function () { if (!btn) return; btn.textContent = "已复制"; setTimeout(function () { btn.textContent = orig || "复制"; }, 1800); };
  var fb = function () { prompt("长按复制：", txt); };
  if (A.copyText) { Promise.resolve(A.copyText(txt)).then(done, fb); return; }
  try { navigator.clipboard.writeText(txt).then(done, fb); } catch (e) { fb(); }
}
function apiFetch(method, body) {
  var opts = { method: method, cache: "no-store", headers: { "x-key": ownerKey() } };
  if (body != null) { opts.headers["content-type"] = "application/json"; opts.body = JSON.stringify(body); }
  return fetch("/api/settle", opts).then(function (r) {
    return r.json().catch(function () { return { error: "服务端响应异常（HTTP " + r.status + "）" }; }).then(function (j) { return { status: r.status, ok: r.ok, data: j || {} }; });
  });
}
function batchBals(addrs) {
  var uniq = [], seen = {};
  (addrs || []).forEach(function (a) { var la = lc(a); if (isAddr(la) && !seen[la]) { seen[la] = 1; uniq.push(la); } });
  if (!uniq.length) return Promise.resolve({});
  var calls = [], meta = [], out = {};
  uniq.forEach(function (a) {
    out[a] = { AiLGNS: null, DAI: null, LGNS: null, gLGNS: null, USDT: null, partial: false, ok: false };
    TOK_ORDER.forEach(function (sym) { calls.push(["eth_call", [{ to: TOKS[sym].addr, data: "0x70a08231" + pad64(a) }, "latest"]]); meta.push([a, sym]); });
  });
  var chunks = [];
  for (var i = 0; i < calls.length; i += 75) chunks.push({ calls: calls.slice(i, i + 75), meta: meta.slice(i, i + 75) });
  return Promise.all(chunks.map(function (ch) {
    var run = A.rpcMany ? A.rpcMany(ch.calls) : Promise.all(ch.calls.map(function (c) { return A.call(c[1][0].to, c[1][0].data).catch(function () { return null; }); }));
    return raceTo(run, 9000, null).then(function (rs) {
      if (!Array.isArray(rs)) return;
      for (var j = 0; j < ch.meta.length; j++) { var bi = hexU(rs[j]); if (bi != null) out[ch.meta[j][0]][ch.meta[j][1]] = bi; }
    }, function () {});
  })).then(function () {
    uniq.forEach(function (a) {
      var hits = 0;
      TOK_ORDER.forEach(function (sym) { if (out[a][sym] != null) hits++; });
      out[a].ok = hits === TOK_ORDER.length; out[a].partial = hits > 0 && hits < TOK_ORDER.length;
    });
    return out;
  });
}
var acctCb = null, acctBound = false;
function bindAccts(fn) {
  acctCb = fn;
  if (!acctBound && A.wallets && A.wallets.onAccounts) {
    acctBound = true;
    try { A.wallets.onAccounts(function (a) { if (acctCb) acctCb(a); }); } catch (e) {}
  }
}
function navBar(allOpen) {
  return '<div class="stl-adbar"><div class="stl-adbar-links"><a href="#/partner" class="stl-adlk">OTC总盘</a><a href="#/partner/settle" class="stl-adlk on">结算互转</a><a href="#/lpmatch/admin" class="stl-adlk">LP拼车</a><a href="#/cnh/admin" class="stl-adlk">CNY出金</a><a href="#/admin" class="stl-adlk">总控台</a></div>' +
    bt("stl-admore", 'id="stl-nav-tog" aria-expanded="' + (allOpen ? "true" : "false") + '"', allOpen ? "收起后台 ▴" : "全部后台 ▾") + "</div>" +
    (allOpen ? ('<div class="stl-adnav-full">' + A.adNav("settle") + "</div>") : "");
}
function renderLogin(rid, msg) {
  A.app.innerHTML = '<section class="stl-card stl-login" data-nolang="1"><h2>💸 独立结算与高频互转台</h2><p class="muted">仅限站长口令访问（保护自定义账户与分配比例隐私；合伙人只读口令不可进入）。</p>' +
    (msg ? '<p class="nm-bad">' + esc(msg) + "</p>" : "") + '<input id="stl-k" type="password" placeholder="输入站长口令" autocomplete="current-password">' +
    '<div class="stl-login-acts">' + bt("stl-cta", 'id="stl-go"', "进入独立结算台") + '<a class="ghost" href="#/partner">返回 OTC 总盘</a></div></section>';
  var go = gid("stl-go"), inp = gid("stl-k");
  if (go && inp) {
    go.onclick = function () { var v = inp.value.trim(); if (!v) return; saveOwnerKey(v); loadPage(rid); };
    inp.onkeydown = function (e) { if (e.key === "Enter") go.click(); };
  }
}
function loadPage(rid) {
  if (!ownerKey()) return renderLogin(rid);
  A.app.innerHTML = '<section class="stl-card stl-shell" data-nolang="1">' + navBar(false) + '<p class="muted" style="padding:18px 4px">⏳ 正在加载独立结算台与自定义账户簿…</p></section>';
  var showErr = function (m) {
    A.app.innerHTML = '<section class="stl-card stl-shell" data-nolang="1">' + navBar(false) + '<p class="nm-bad">' + esc(m) + "</p>" + bt("ghost", 'id="stl-retry"', "🔄 重试") + "</section>";
    var rt = gid("stl-retry");
    if (rt) rt.onclick = function () { loadPage(rid); };
  };
  apiFetch("GET").then(function (res) {
    if (!A.isCurrent(rid)) return;
    if (res.status === 403) return renderLogin(rid, (res.data && res.data.error) || "站长口令不对（合伙人只读口令不可进入本页）");
    if (!res.ok || !res.data || !res.data.ok) return showErr((res.data && res.data.error) || "结算台加载失败，请稍后重试");
    mountWorkbench(rid, res.data);
  }, function (e) { if (A.isCurrent(rid)) showErr("网络读取失败：" + ((e && e.message) || e)); });
}

function mountWorkbench(rid, initData) {
  var blkSet = {};
  (initData.blockedAddrs || []).forEach(function (a) { blkSet[lc(a)] = 1; });
  var st = {
    book: initData.book || { ver: 1, accounts: [] }, txlog: Array.isArray(initData.txlog) ? initData.txlog : [],
    meta: initData.meta || {}, readOnly: !!initData.readOnly, pendingTxs: loadPend(),
    navOpen: false, mobBalsOpen: false, menuAccId: "", eth: null, from: "", fromDom: "", bals: {},
    balLoading: false, balUpdatedAt: 0, mode: "book", to: "", toLabel: "", freeInput: "",
    tok: "AiLGNS", amt: "", note: "", sugAmt: "", sugTok: "", sugFrom: "", ver: null, checkingTo: false,
    verifySeq: 0, balSeq: 0, group: "all", q: "", bookDrawerOpen: false, splitMode: "transit",
    foldGrp: { settlement: false, custom: false, own: true, pool: true }, singleFolded: false,
    customSplitAil: "", lockedSplitWei: null, lockedSplitMode: "", allocBusy: false, allocMsg: "",
    sending: false, txStatus: "", txErr: "", lastTxHash: "", toast: ""
  };
  var actCfClose = null, alive = function () { return A.isCurrent(rid); };

  function syncPend() { return (st.pendingTxs = loadPend()); }
  function upPend(item) {
    var list = loadPend(), idx = -1;
    for (var i = 0; i < list.length; i++) if (lc(list[i].tx) === lc(item.tx)) { idx = i; break; }
    if (idx >= 0) list[idx] = Object.assign({}, list[idx], item);
    else list.unshift(item);
    st.pendingTxs = list.slice(0, 20); savePend(st.pendingTxs);
  }
  function rmPend(hash) {
    var lh = lc(hash);
    st.pendingTxs = loadPend().filter(function (x) { return lc(x.tx) !== lh; });
    savePend(st.pendingTxs);
  }
  function pendRc(addr) {
    var la = lc(addr), list = la ? syncPend() : [];
    for (var i = 0; i < list.length; i++) if (lc(list[i].from) === la && list[i].state === "pending_receipt") return list[i];
    return null;
  }
  function pendOut(addr, sym) {
    var la = lc(addr), sum = Z, list = la ? syncPend() : [];
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      if (lc(it.from) === la && it.tok === sym && it.state === "pending_receipt" && it.amtWei) { try { sum = sum + B(it.amtWei); } catch (e) {} }
    }
    return sum;
  }
  function refMeta() {
    return apiFetch("GET").then(function (res) {
      if (!alive() || !res.ok || !res.data || !res.data.ok) return false;
      st.meta = res.data.meta || st.meta; st.readOnly = !!res.data.readOnly;
      if (Array.isArray(res.data.txlog)) st.txlog = res.data.txlog;
      if (Array.isArray(res.data.blockedAddrs)) { blkSet = {}; res.data.blockedAddrs.forEach(function (a) { blkSet[lc(a)] = 1; }); }
      if (res.data.book && res.data.book.ver && (!st.book || res.data.book.ver > st.book.ver)) st.book = res.data.book;
      return true;
    }, function () { return false; });
  }
  function subLog(item) {
    if (!item || !item.tx) return Promise.resolve({ ok: false });
    return apiFetch("POST", {
      action: "log_tx",
      tx: {
        tx: item.tx, ts: item.ts || Date.now(), from: item.from, fromName: item.fromName || "",
        to: item.to, toName: item.toName || "", tok: item.tok, amt: item.amt,
        usd: item.usd != null && item.usd > 0 ? item.usd : null, note: item.note || ""
      }
    }).then(function (r) {
      if (!alive()) return { ok: false };
      if (r.ok && r.data && r.data.ok) {
        rmPend(item.tx);
        if (Array.isArray(r.data.txlog)) st.txlog = r.data.txlog;
        st.lastTxHash = item.tx; st.txErr = "";
        st.txStatus = "链上已确认且结算流水已保存（" + item.amt + " " + item.tok + " → " + (item.toName || sAddr(item.to)) + "）";
        paint(); return { ok: true };
      }
      var errMsg = (r.data && r.data.error) || ("入账接口异常（HTTP " + r.status + "）");
      var retryable = !!(r.data && r.data.retryable) || r.status >= 500 || r.status === 409;
      upPend(Object.assign({}, item, { state: "pending_log", logErr: errMsg, retryable: retryable }));
      paint(); return { ok: false, error: errMsg, retryable: retryable };
    }, function (e) {
      var errMsg = "网络异常，流水待补记：" + ((e && e.message) || e);
      upPend(Object.assign({}, item, { state: "pending_log", logErr: errMsg, retryable: true }));
      if (alive()) paint();
      return { ok: false, error: errMsg, retryable: true };
    });
  }
  function chkPend(item) {
    if (!item || !item.tx) return Promise.resolve({ state: "missing" });
    if (item.state === "pending_log") return subLog(item).then(function (r) { return { state: r.ok ? "logged" : "pending_log", error: r.error || "" }; });
    return raceTo(A.rpc("eth_getTransactionReceipt", [item.tx]), 7000, null).catch(function () { return null; }).then(function (rc) {
      if (!alive()) return { state: "aborted" };
      var sHex = rc ? lc(rc.status) : "";
      if (sHex === "0x1") {
        var next = Object.assign({}, item, { state: "pending_log", logErr: "" });
        upPend(next); st.lastTxHash = item.tx; st.txStatus = "链上已确认，正在保存至结算流水…";
        paint(); refBals([item.from, item.to]);
        return subLog(next).then(function (r) { return { state: r.ok ? "logged" : "pending_log", error: r.error || "" }; });
      }
      if (sHex === "0x0") {
        rmPend(item.tx); st.txErr = "链上回执已确认原交易回滚失败（未扣币），已安全解锁，可重新核对发起";
        paint(); refBals([item.from, item.to]); return { state: "reverted" };
      }
      if (item.nonce != null) {
        return raceTo(A.rpc("eth_getTransactionCount", [item.from, "latest"]), 5000, null).catch(function () { return null; }).then(function (hexN) {
          if (isHex(hexN) && parseInt(hexN, 16) > Number(item.nonce)) {
            upPend(Object.assign({}, item, { replacedWarn: "检测到付款钱包 nonce 已推进（可能被钱包加速或替换），请先在中文账本核实是否已转出，切勿盲目重发！" }));
            if (alive()) paint();
          }
          return { state: "pending_receipt" };
        });
      }
      return { state: "pending_receipt" };
    });
  }
  function isFlag(addr) { var a = lc(addr); return !!(blkSet[a] || (A.FLAG && A.FLAG[a]) || (A.STOLEN && A.STOLEN[a])); }
  function findAcc(pred) { var l = (st.book && st.book.accounts) || []; for (var i = 0; i < l.length; i++) if (pred(l[i])) return l[i]; return null; }
  function byAddr(addr) { var a = lc(addr); return findAcc(function (x) { return x.addr === a; }); }
  function byId(id) { return findAcc(function (x) { return x.id === id; }); }
  function sortAccs() {
    return ((st.book && st.book.accounts) || []).slice().sort(function (a, b) {
      return (!!a.pinned !== !!b.pinned) ? (a.pinned ? -1 : 1) : ((b.ratioBps || 0) !== (a.ratioBps || 0) ? ((b.ratioBps || 0) - (a.ratioBps || 0)) : ((a.createdAt || 0) - (b.createdAt || 0)));
    });
  }
  function tokPx(sym) {
    var px = (st.meta && st.meta.pxNow) || {};
    return (sym === "DAI" || sym === "USDT") ? 1 : Number(px[sym === "AiLGNS" ? "ail" : (sym === "LGNS" ? "lgns" : "glgns")] || 0);
  }
  function balOf(addr, sym) { var b = st.bals[lc(addr)]; return b ? b[sym] : null; }
  function balTxt(bi, sym) { return bi == null ? (st.balLoading ? "读取中" : "暂未读全") : fm(biToNum(bi, TOKS[sym].dec), TOKS[sym].showDec); }
  function showToast(msg) { st.toast = msg || ""; paint(); if (msg) setTimeout(function () { if (st.toast === msg && alive()) { st.toast = ""; paint(); } }, 3200); }

  function refBals(extra) {
    var seq = ++st.balSeq; st.balLoading = true; paint();
    var targets = [OWNER_SRC, TRANSIT_ADDR].concat(st.from ? [st.from] : [], st.to ? [st.to] : [], ((st.book && st.book.accounts) || []).map(function (x) { return x.addr; }), extra || []);
    return Promise.all([batchBals(targets), refMeta()]).then(function (rs) {
      if (!alive() || seq !== st.balSeq) return;
      var map = rs[0] || {};
      Object.keys(map).forEach(function (a) { st.bals[a] = map[a]; });
      st.balLoading = false; st.balUpdatedAt = Date.now();
      var trBi = balOf(TRANSIT_ADDR, "AiLGNS");
      if (!st._splitModeTouched && trBi != null) st.splitMode = trBi > pow10(14) ? "transit" : "src";
      paint();
    }, function () { if (alive() && seq === st.balSeq) { st.balLoading = false; paint(); } });
  }
  function resDoms() {
    var addrs = [OWNER_SRC, TRANSIT_ADDR].concat(st.from ? [st.from] : [], ((st.book && st.book.accounts) || []).map(function (x) { return x.addr; }));
    var uniq = [], seen = {};
    addrs.forEach(function (a) { var la = lc(a); if (isAddr(la) && !seen[la]) { seen[la] = 1; uniq.push(la); } });
    Promise.all(uniq.map(revName)).then(function () {
      if (!alive()) return;
      if (st.from) st.fromDom = domCache[st.from] || "";
      paint();
    });
  }
  function verTo(rawInput, opts) {
    var o = opts || {}, seq = ++st.verifySeq, raw = String(rawInput || "").trim();
    if (!raw) { st.to = ""; st.toLabel = ""; st.ver = null; st.checkingTo = false; paint(); return Promise.resolve(null); }
    st.ver = null; st.checkingTo = true; paint();
    var pAddr = isAddr(raw) ? Promise.resolve({ a: lc(raw), fromDom: "" })
      : (/\.(ailgns|lgns)$/i.test(raw) ? fwdDom(raw).then(function (a) { return { a: a, fromDom: raw.toLowerCase() }; }) : Promise.resolve({ a: "", fromDom: "", badFmt: true }));
    return pAddr.then(function (r) {
      if (!alive() || seq !== st.verifySeq) return null;
      if (!r.a) {
        st.checkingTo = false; st.to = "";
        st.ver = { valid: false, err: r.badFmt ? "请输入完整 0x 地址，或以 .ailgns / .lgns 结尾的域名" : ("域名 " + raw + " 尚未注册或未绑定地址") };
        paint(); return st.ver;
      }
      var la = r.a; st.to = la;
      var saved = byAddr(la);
      st.toLabel = o.label || (saved ? saved.name : (r.fromDom ? ("域名 · " + r.fromDom) : "临时外部地址"));
      return Promise.all([revName(la), raceTo(A.rpc("eth_getCode", [la, "latest"]), 6000, null).catch(function () { return null; }), batchBals([la])]).then(function (rs) {
        if (!alive() || seq !== st.verifySeq) return null;
        var revDom = String(rs[0] || "").trim(), isEoa = eoaCode(rs[1]);
        if (rs[2] && rs[2][la]) st.bals[la] = rs[2][la];
        var bv = {
          valid: true, addr: la, dom: revDom, inputDom: r.fromDom, fwd: "", bidirOk: false, mismatch: false,
          flagged: isFlag(la), dummy: isDummy(la), isTokContract: !!TOK_SET[la], isContract: isEoa === false, codeChecked: isEoa !== null
        };
        if (!revDom) { st.checkingTo = false; st.ver = bv; paint(); return bv; }
        return fwdDom(revDom).then(function (fwd) {
          if (!alive() || seq !== st.verifySeq) return null;
          bv.fwd = fwd; bv.bidirOk = !!fwd && fwd === la; bv.mismatch = !!fwd && fwd !== la;
          st.checkingTo = false; st.ver = bv; paint(); return bv;
        });
      });
    });
  }
  function pickAcc(acc, opts) {
    if (!acc) return;
    var o = opts || {};
    st.mode = "book"; st.to = acc.addr; st.toLabel = acc.name; st.freeInput = acc.addr; st.menuAccId = "";
    if (o.tok && TOKS[o.tok]) st.tok = o.tok;
    else if (acc.defaultTok && TOKS[acc.defaultTok] && !o.keepTok) st.tok = acc.defaultTok;
    if (o.amt != null) { st.amt = String(o.amt); st.sugAmt = String(o.amt); st.sugTok = st.tok; st.sugFrom = o.sugFrom ? lc(o.sugFrom) : ""; }
    else if (!o.keepAmt) { st.sugAmt = ""; st.sugTok = ""; st.sugFrom = ""; }
    if (o.note != null) st.note = String(o.note);
    st.txErr = ""; st.txStatus = ""; st.bookDrawerOpen = false;
    verTo(acc.addr, { label: acc.name });
    if (o.scrollToForm) setTimeout(function () { var el = gid("stl-tx-card"); if (el && el.scrollIntoView) el.scrollIntoView({ behavior: "smooth", block: "start" }); }, 60);
  }
  function connW(silent, reSel) {
    if (silent) {
      if (!A.wallets || !A.wallets.silent) return Promise.resolve("");
      return A.wallets.silent().then(function (a) {
        if (!a || !alive()) return "";
        st.from = lc(a); st.eth = A.wallets.current ? A.wallets.current() : null;
        revName(st.from).then(function (nm) { if (alive()) { st.fromDom = nm; paint(); } });
        return refBals([st.from]).then(function () { return st.from; });
      }, function () { return ""; });
    }
    var pReq = (reSel && A.wallets && A.wallets.reselect)
      ? A.wallets.reselect().then(function (accts) { st.eth = A.wallets.current ? A.wallets.current() : st.eth; return accts; })
      : (A.wallets && A.wallets.choose ? A.wallets.choose() : Promise.reject(new Error("未检测到浏览器钱包，请在 OKX / MetaMask / TokenPocket 中打开")))
        .then(function (p) { st.eth = p; return A.wallets.ask(p, { method: "eth_requestAccounts" }); });
    return pReq.then(function (accts) {
      var a = lc(accts && accts[0]);
      if (!isAddr(a)) throw new Error("未获取到有效钱包地址，请先解锁钱包");
      st.from = a;
      return A.wallet.switchTo(st.eth, "anubis").then(function () { return Promise.all([revName(a), refBals([a])]); }).then(function (rs) {
        if (alive()) { st.fromDom = rs[0] || ""; paint(); }
        return a;
      });
    });
  }
  bindAccts(function (accts) {
    if (!alive()) { bindAccts(null); return; }
    var a = lc(accts && accts[0]);
    if (a === st.from) return;
    st.from = isAddr(a) ? a : ""; st.fromDom = ""; st.txErr = "";
    if (st.from) {
      st.eth = A.wallets && A.wallets.current ? A.wallets.current() : st.eth;
      revName(st.from).then(function (nm) { if (alive()) { st.fromDom = nm; paint(); } });
      refBals([st.from]);
    } else paint();
  });

  function cnhOk() {
    var cg = (st.meta && st.meta.cnhGuard) || null;
    if (!cg || cg.pendingOk !== true) return false;
    var d = Number(cg.pendingDai), a = Number(cg.pendingAil), l = Number(cg.pendingLgns || 0), at = Number(cg.checkedAt || 0);
    return isFinite(d) && d >= 0 && isFinite(a) && a >= 0 && isFinite(l) && l >= 0 && at > 0 && (Date.now() - at) <= 300000;
  }
  function getSafeMax(sym) {
    var raw = st.from ? balOf(st.from, sym) : null;
    if (raw == null) return { ok: false, availWei: null, reserveReason: "" };
    var res = pendOut(st.from, sym), reasons = [], cg = (st.meta && st.meta.cnhGuard) || {}, isOwner = st.from === OWNER_SRC;
    if (res > Z) reasons.push("已扣在途待确认转出");
    if (isOwner && (sym === "DAI" || sym === "AiLGNS" || sym === "LGNS") && !cnhOk()) {
      return { ok: false, availWei: null, reserveReason: "主钱包 CNH 客户本金实时核验未就绪或已超时，已停用安全最大快捷填入" };
    }
    if (sym === "DAI") {
      var two = B(2) * pow10(18), mg = B(5) * pow10(16);
      res = res + (raw > two ? two : mg);
      reasons.push("自动保留 " + (raw > two ? "2" : "0.05") + " DAI 作 Gas");
      if (isOwner && Number(cg.pendingDai) > 0) { res = res + cnhWei(cg.pendingDai, 12); reasons.push("已扣待归集 CNH 本金 " + fm(cg.pendingDai, 2) + " DAI"); }
    } else if (sym === "AiLGNS" && isOwner && Number(cg.pendingAil) > 0) {
      res = res + cnhWei(cg.pendingAil, 12); reasons.push("已扣待归集 CNH 本金 " + fm(cg.pendingAil, 4) + " AiLGNS");
    } else if (sym === "LGNS" && isOwner && Number(cg.pendingLgns) > 0) {
      res = res + cnhWei(cg.pendingLgns, 3); reasons.push("已扣待归集 CNH 本金 " + fm(cg.pendingLgns, 2) + " LGNS");
    }
    return { ok: true, rawWei: raw, availWei: raw > res ? (raw - res) : Z, reserveWei: res, reserveReason: reasons.join(" · ") };
  }
  function chkCnh(fromAddr, sym, sendWei, balOverride) {
    if (lc(fromAddr) !== OWNER_SRC || (sym !== "DAI" && sym !== "AiLGNS" && sym !== "LGNS")) return null;
    var cg = (st.meta && st.meta.cnhGuard) || {};
    if (!cnhOk()) return { level: "bad", unknown: true, touchPrincipal: false, msg: "主钱包在途 CNH 客户本金实时核验未就绪或已超过 5 分钟，请先点「刷新余额」重新核验后再转出 " + sym + "！" };
    var rawBal = balOverride !== undefined ? balOverride : balOf(OWNER_SRC, sym);
    if (rawBal == null) return { level: "bad", unknown: true, touchPrincipal: false, msg: "主钱包 " + sym + " 链上实时余额暂未读全，禁止跳过 CNH 客户本金核验！" };
    var inf = pendOut(OWNER_SRC, sym);
    if (sym === "DAI" && Number(cg.pendingDai) > 0 && rawBal < sendWei + cnhWei(cg.pendingDai, 12) + B(5) * pow10(16) + inf) {
      return { level: "bad", unknown: false, touchPrincipal: true, msg: "本次转出将动用待归集 CNH 客户本金（主钱包需预留至少 " + fm(cg.pendingDai, 2) + " DAI + Gas，共 " + (cg.pendingN || 0) + " 笔）！" };
    }
    if (sym === "AiLGNS" && Number(cg.pendingAil) > 0 && rawBal < sendWei + cnhWei(cg.pendingAil, 12) + inf) {
      return { level: "bad", unknown: false, touchPrincipal: true, msg: "本次转出将动用待归集 CNH 客户 AiLGNS 本金（需预留 " + fm(cg.pendingAil, 4) + " AiLGNS）！" };
    }
    if (sym === "LGNS" && Number(cg.pendingLgns) > 0 && rawBal < sendWei + cnhWei(cg.pendingLgns, 3) + inf) {
      return { level: "bad", unknown: false, touchPrincipal: true, msg: "本次转出将动用待归集 CNH 客户 LGNS 本金（需预留 " + fm(cg.pendingLgns, 2) + " LGNS）！" };
    }
    return null;
  }
  function splitBase() {
    var cg = (st.meta && st.meta.cnhGuard) || {}, ailPx = tokPx("AiLGNS");
    if (st.splitMode === "custom") {
      var p = parseU(st.customSplitAil, 18);
      return { ok: p.ok, wei: p.ok ? p.value : Z, locked: false, label: "自定义总分配额", warn: p.ok ? "" : "在上方输入本次要分配的 AiLGNS 总枚数" };
    }
    if (st.lockedSplitWei != null && st.lockedSplitMode === st.splitMode) {
      return { ok: st.lockedSplitWei > Z, wei: st.lockedSplitWei, locked: true, label: st.splitMode === "transit" ? "已锁本轮中转基数" : "已锁本轮主钱包基数", warn: "" };
    }
    if (st.splitMode === "transit") {
      var trWei = balOf(TRANSIT_ADDR, "AiLGNS");
      if (trWei == null) return { ok: false, wei: Z, locked: false, label: "中转钱包 AiLGNS", warn: "中转钱包余额暂未读全，请点「刷新余额」" };
      return { ok: trWei > Z, wei: trWei, locked: false, label: "中转钱包实有 AiLGNS", warn: trWei > Z ? "" : "中转钱包当前 AiLGNS 为 0，可先主钱包转入中转或切换到「自定义」" };
    }
    if (!cnhOk()) return { ok: false, wei: Z, locked: false, label: "主钱包净待分配", warn: "CNH 客户本金实时核验未就绪或已超时，暂不生成主钱包分账参考（请点「刷新余额」或切换「按中转/自定义」）" };
    var srcAil = balOf(OWNER_SRC, "AiLGNS"), srcDai = balOf(OWNER_SRC, "DAI"), pxMic = Math.round(ailPx * 1e6);
    if (srcAil == null || srcDai == null) return { ok: false, wei: Z, locked: false, label: "主钱包净待分配", warn: "主钱包实时余额暂未读全，请点「刷新余额」" };
    if (!(pxMic > 0)) return { ok: false, wei: Z, locked: false, label: "主钱包净待分配", warn: "暂未获取到 AiLGNS 现价，无法折算 DAI" };
    var pDai = cnhWei(cg.pendingDai, 12), pAil = cnhWei(cg.pendingAil, 12);
    var totWei = (srcAil > pAil ? (srcAil - pAil) : Z) + ((srcDai > pDai ? (srcDai - pDai) : Z) * B(1000000)) / B(pxMic);
    return { ok: totWei > Z, wei: totWei, locked: false, label: "主钱包实时净待分配（已扣 CNH）", warn: "" };
  }

  function accMod(editAcc) {
    var old = gid("stl-acc-mod"); if (old) old.remove();
    var isEdit = !!editAcc;
    if (isEdit) { var latestAcc = byId(editAcc.id); if (latestAcc) editAcc = latestAcc; }
    // 打开弹窗即锁定 baseVer：即使后台静默刷新升级了 st.book.ver，提交更新仍携带 baseVer，强制触发 409 字段级合并
    var baseVer = st.book.ver;
    var cur = isEdit ? Object.assign({}, editAcc) : { name: "", addr: "", group: "custom", defaultTok: "AiLGNS", ratio: "", pinned: false, note: "" };
    var toMap = function (a) {
      return { name: String(a.name || ""), addr: lc(a.addr || ""), group: String(a.group || "custom"), defaultTok: String(a.defaultTok || "AiLGNS"), ratio: String(a.ratio ? a.ratio : "0"), pinned: !!a.pinned, note: String(a.note || "") };
    };
    var baseline = isEdit ? toMap(editAcc) : null;
    var mod = D.createElement("div");
    mod.id = "stl-acc-mod"; mod.className = "modal";
    var closeMod = function () { D.removeEventListener("keydown", onEsc); if (mod.parentNode) mod.remove(); };
    var onEsc = function (e) { if (e.key === "Escape") closeMod(); };
    D.addEventListener("keydown", onEsc);
    mod.onclick = function (e) { if (e.target === mod) closeMod(); };
    mod.innerHTML = '<div class="modal-box stl-mod">' + dv("mod-hd", "<h3>" + (isEdit ? "编辑账户" : "添加自定义账户") + "</h3>" + bt("stl-x", 'id="stl-am-x" aria-label="关闭"', "✕")) + dv("form",
      '<label class="stl-fld"><span>账户名称 <b>*</b></span><input id="stl-am-name" type="text" maxlength="40" value="' + esc(cur.name) + '" placeholder="如：冷钱包 A / 新合伙人 / 运营备用"></label>' +
      '<label class="stl-fld"><span>钱包地址（支持 0x 地址或 .ailgns 域名解析）<b>*</b></span>' + dv("addr-in", '<input id="stl-am-addr" type="text" value="' + esc(cur.addr) + '" placeholder="0x… 或 名字.ailgns" autocomplete="off" spellcheck="false">' + bt("ghost stl-res-btn", 'id="stl-am-res"', "解析域名")) + '<small class="stl-fld-hint" id="stl-am-addr-st">支持 Anubis 链个人钱包，自动拦截黑名单与代币合约地址</small></label>' +
      dv("form-2", '<label class="stl-fld"><span>账户分组</span><select id="stl-am-grp">' + ["settlement", "own", "pool", "custom"].map(function (g) { return '<option value="' + g + '"' + (cur.group === g ? " selected" : "") + ">" + GROUP_META[g] + "</option>"; }).join("") + '</select></label><label class="stl-fld"><span>常用币种</span><select id="stl-am-tok">' + TOK_ORDER.map(function (sym) { return '<option value="' + sym + '"' + (cur.defaultTok === sym ? " selected" : "") + ">" + sym + "</option>"; }).join("") + "</select></label>") +
      dv("form-2", '<label class="stl-fld"><span>分账比例 %（不参与分账填 0）</span><input id="stl-am-ratio" type="number" inputmode="decimal" min="0" max="100" step="0.01" value="' + esc(cur.ratio ? String(cur.ratio) : "0") + '" placeholder="0 ~ 100"></label><label class="stl-fld stl-chk-fld"><span>常用置顶</span>' + sp("chk-row", '<input id="stl-am-pin" type="checkbox"' + (cur.pinned ? " checked" : "") + "><b>置顶显示</b>") + "</label>") +
      '<label class="stl-fld"><span>备注说明（选填）</span><input id="stl-am-note" type="text" maxlength="80" value="' + esc(cur.note || "") + '" placeholder="例如：硬件冷钱包 / 仅收 AiLGNS"></label>' +
      dv("mod-err", "", ' id="stl-am-err"') + dv("mod-acts", bt("ghost", 'id="stl-am-cancel"', "取消") + bt("stl-cta", 'id="stl-am-save"', isEdit ? "保存修改" : "确认添加"))) + "</div>";
    D.body.appendChild(mod);
    var errEl = gid("stl-am-err"), addrIn = gid("stl-am-addr"), addrSt = gid("stl-am-addr-st"), nameIn = gid("stl-am-name"), resBtn = gid("stl-am-res"), saveBtn = gid("stl-am-save");
    var showErr = function (m) { if (errEl) errEl.textContent = m || ""; };
    var fldSpec = [["name", "名称", "stl-am-name"], ["addr", "钱包地址", "stl-am-addr"], ["group", "分组", "stl-am-grp"], ["defaultTok", "默认币种", "stl-am-tok"], ["ratio", "分账比例", "stl-am-ratio"], ["pinned", "置顶", "stl-am-pin", 1], ["note", "备注", "stl-am-note"]];
    gid("stl-am-x").onclick = closeMod; gid("stl-am-cancel").onclick = closeMod;
    resBtn.onclick = function () {
      var raw = String(addrIn.value || "").trim(); showErr("");
      if (isAddr(raw)) {
        addrSt.textContent = "正在反查 .ailgns 主域名…";
        revName(raw).then(function (nm) { addrSt.textContent = nm ? ("链上反查主域名：" + nm) : "地址格式有效（未设置 .ailgns 主域名）"; });
        return;
      }
      if (!/\.(ailgns|lgns)$/i.test(raw)) { addrSt.textContent = "请输入以 .ailgns 或 .lgns 结尾的域名，或直接粘贴 0x 地址"; return; }
      resBtn.disabled = true; addrSt.textContent = "正在解析域名 " + raw + "…";
      fwdDom(raw).then(function (a) {
        resBtn.disabled = false;
        if (!a) { addrSt.textContent = "域名 " + raw + " 尚未注册或未绑定地址"; return; }
        addrIn.value = a; if (!nameIn.value.trim()) nameIn.value = raw.replace(/\.(ailgns|lgns)$/i, "");
        addrSt.textContent = "已解析到 " + sAddr(a) + "（" + raw + "）";
      });
    };
    saveBtn.onclick = function () {
      showErr("");
      var name = String(nameIn.value || "").trim(), rawAddr = String(addrIn.value || "").trim();
      var grp = gid("stl-am-grp").value, tok = gid("stl-am-tok").value, ratio = String(gid("stl-am-ratio").value || "0").trim(), pinned = !!gid("stl-am-pin").checked, note = String(gid("stl-am-note").value || "").trim();
      var proceed = function (resAddr) {
        if (!name) return showErr("请填写账户名称");
        if (!isAddr(resAddr)) return showErr("请输入有效的 0x 钱包地址（或先点右侧解析域名）");
        saveBtn.disabled = true; saveBtn.textContent = "保存中…";
        apiFetch("POST", {
          action: isEdit ? "update" : "add", expectedVer: isEdit ? baseVer : st.book.ver,
          account: { id: isEdit ? editAcc.id : undefined, name: name, addr: lc(resAddr), group: grp, defaultTok: tok, ratio: ratio === "" ? 0 : ratio, pinned: pinned, note: note }
        }).then(function (res) {
          saveBtn.disabled = false; saveBtn.textContent = isEdit ? "保存修改" : "确认添加";
          if (res.status === 409 && res.data && res.data.book) {
            st.book = res.data.book; paint();
            if (isEdit && baseline) {
              var fresh = byId(editAcc.id);
              if (!fresh) return showErr("该账户已在其它设备被删除，请关闭弹窗核对最新列表");
              var fmMap = toMap(fresh), curMap = { name: name, addr: lc(resAddr), group: grp, defaultTok: tok, ratio: ratio === "" ? "0" : ratio, pinned: pinned, note: note }, conflicts = [];
              fldSpec.forEach(function (f) {
                var k = f[0], uChg = curMap[k] !== baseline[k], sChg = fmMap[k] !== baseline[k], el = gid(f[2]);
                if (sChg && !uChg && el) { if (f[3]) el.checked = fmMap[k]; else el.value = fmMap[k]; }
                else if (sChg && uChg && curMap[k] !== fmMap[k]) conflicts.push(f[1] + "（服务端最新：" + String(fmMap[k]) + "）");
              });
              baseline = fmMap; editAcc = fresh; baseVer = res.data.book.ver;
              return showErr(conflicts.length ? ("并发冲突！以下字段与其它设备同时修改，请核对后再点保存：" + conflicts.join("、")) : "其它设备修改的无关字段已为您自动同步合并，请核对表单后再点保存");
            }
            return showErr(res.data.error || "账户簿已同步最新版本，请核对后再试");
          }
          if (!res.ok || !res.data || !res.data.ok) return showErr((res.data && res.data.error) || "保存失败，请重试");
          st.book = res.data.book; st.menuAccId = "";
          if (st.foldGrp && grp) st.foldGrp[grp] = false;
          st.singleFolded = false;
          var savedAcc = res.data.account || null, reVer = false;
          if (isEdit && savedAcc && st.to === lc(editAcc.addr)) {
            st.toLabel = savedAcc.name;
            if (lc(savedAcc.addr) !== lc(editAcc.addr)) {
              st.to = lc(savedAcc.addr); st.freeInput = lc(savedAcc.addr); st.ver = null; reVer = true;
              if (actCfClose && !st.sending) actCfClose();
            }
          }
          closeMod(); showToast(isEdit ? ("已更新账户「" + name + "」") : ("已添加账户「" + name + "」"));
          resDoms(); refBals([lc(resAddr)]);
          if (reVer && savedAcc) verTo(savedAcc.addr, { label: savedAcc.name });
        }, function (e) { saveBtn.disabled = false; saveBtn.textContent = isEdit ? "保存修改" : "确认添加"; showErr("网络异常：" + ((e && e.message) || e)); });
      };
      if (!isAddr(rawAddr) && /\.(ailgns|lgns)$/i.test(rawAddr)) {
        saveBtn.disabled = true; saveBtn.textContent = "解析域名中…";
        fwdDom(rawAddr).then(function (a) {
          saveBtn.disabled = false; saveBtn.textContent = isEdit ? "保存修改" : "确认添加";
          if (!a) return showErr("域名 " + rawAddr + " 未绑定地址，无法添加");
          addrIn.value = a; proceed(a);
        });
      } else proceed(rawAddr);
    };
  }
  function delAcc(acc) {
    if (!acc || !confirm("确定从账户簿删除「" + acc.name + "」（" + sAddr(acc.addr) + "）？\n\n删除后不影响链上资产，后续随时可重新添加。")) return;
    apiFetch("POST", { action: "delete", expectedVer: st.book.ver, id: acc.id }).then(function (res) {
      if (!alive()) return;
      if (res.status === 409 && res.data && res.data.book) { st.book = res.data.book; paint(); alert(res.data.error || "账户簿发生并发变更，已刷新最新列表，请重新确认删除"); return; }
      if (!res.ok || !res.data || !res.data.ok) { alert((res.data && res.data.error) || "删除失败，请重试"); return; }
      st.book = res.data.book; st.menuAccId = "";
      if (st.to === acc.addr) { st.to = ""; st.toLabel = ""; st.ver = null; }
      showToast("已删除账户「" + acc.name + "」");
    }, function (e) { alert("删除请求失败：" + ((e && e.message) || e)); });
  }
  function togglePin(acc) {
    if (!acc) return;
    apiFetch("POST", { action: "pin", expectedVer: st.book.ver, id: acc.id, pinned: !acc.pinned }).then(function (res) {
      if (!alive()) return;
      if (res.status === 409 && res.data && res.data.book) { st.book = res.data.book; paint(); showToast("账户簿已同步最新版本，请再点一次"); return; }
      if (res.ok && res.data && res.data.ok) { st.book = res.data.book; st.menuAccId = ""; showToast(!acc.pinned ? ("已置顶「" + acc.name + "」") : ("已取消置顶「" + acc.name + "」")); }
    });
  }
  function rstDef() {
    if (!confirm("补回缺失的默认官方/分账账户？\n\n不会覆盖或删除你已添加或修改过的任何自定义账户。")) return;
    apiFetch("POST", { action: "restore_defaults", expectedVer: st.book.ver }).then(function (res) {
      if (!alive()) return;
      if (res.status === 409 && res.data && res.data.book) { st.book = res.data.book; paint(); showToast("已同步最新版本，请再试一次"); return; }
      if (res.ok && res.data && res.data.ok) {
        st.book = res.data.book; showToast(res.data.added > 0 ? ("已补回 " + res.data.added + " 个默认账户") : "所有默认账户都已在列表中");
        resDoms(); refBals();
      } else alert((res.data && res.data.error) || "恢复失败");
    });
  }

  function txMod() {
    if (st.sending) return;
    st.txErr = "";
    var t = TOKS[st.tok], fail = function (m) { st.txErr = m; paint(); };
    if (!st.to || !st.ver || !st.ver.valid || st.ver.addr !== st.to || st.checkingTo) return fail("收款地址尚未完成实时链上核验，请稍候或重新点选收款账户");
    if (st.ver.flagged || st.ver.dummy || st.ver.isTokContract || st.ver.mismatch) return fail("收款地址未通过安全校验，已禁止转账");
    if (st.from && st.from === st.to) return fail("当前付款钱包与收款地址相同，请先切换付款账户");
    if (st.from && pendRc(st.from)) return fail("当前付款钱包存在待确认交易，请先等待上链核验完成，切勿重复打款");
    var parsed = parseU(st.amt, t.dec);
    if (!parsed.ok) return fail(parsed.error);
    if (st.from === OWNER_SRC && (st.tok === "DAI" || st.tok === "AiLGNS" || st.tok === "LGNS") && balOf(OWNER_SRC, st.tok) == null) {
      return fail("主钱包实时余额暂未读全，请先点击「刷新余额」后再发起转账");
    }
    var sendWei = parsed.value, cnhRisk = st.from ? chkCnh(st.from, st.tok, sendWei) : null;
    var px = tokPx(st.tok), usdEst = px > 0 ? (Number(parsed.clean) * px) : 0;
    var fromAcc = st.from ? byAddr(st.from) : null, toAcc = byAddr(st.to);
    var snap = Object.freeze({
      expectedFrom: st.from, toAddr: st.to, toName: (toAcc ? toAcc.name : st.toLabel) || sAddr(st.to),
      verDom: String(st.ver.dom || ""), verIsContract: !!st.ver.isContract, verCodeChecked: !!st.ver.codeChecked,
      tokSym: st.tok, tokAddr: t.addr, dec: t.dec, showDec: t.showDec, sendWei: sendWei, cleanAmt: parsed.clean,
      note: String(st.note || ""), usdEst: usdEst, cnhRiskAtOpen: cnhRisk
    });
    var old = gid("stl-cf-mod"); if (old) old.remove();
    var mod = D.createElement("div"); mod.id = "stl-cf-mod"; mod.className = "modal";
    var closeMod = function () { if (st.sending) return; D.removeEventListener("keydown", onEsc); if (actCfClose === closeMod) actCfClose = null; if (mod.parentNode) mod.remove(); };
    actCfClose = closeMod;
    var onEsc = function (e) { if (e.key === "Escape") closeMod(); };
    D.addEventListener("keydown", onEsc); mod.onclick = function (e) { if (e.target === mod) closeMod(); };
    var needC = snap.verIsContract || !snap.verCodeChecked, needCnh = !!snap.cnhRiskAtOpen;
    mod.innerHTML = '<div class="modal-box stl-mod">' + dv("mod-hd", "<h3>核对转账信息（链上不可撤销）</h3>" + bt("stl-x", 'id="stl-cf-x" aria-label="关闭"', "✕")) +
      dv("cf-amt", tokIc(snap.tokSym, "lg") + "<div><b>" + esc(snap.cleanAmt) + ' <small class="unit">' + esc(snap.tokSym) + "</small></b><small>Anubis 公链 (6714)" + (snap.usdEst > 0 ? (" · 约 $" + fm(snap.usdEst, 2) + " USD") : "") + "</small></div>") +
      dv("cf-rows", "<div><span>转出账户</span><b>" + (snap.expectedFrom ? (esc(fromAcc ? fromAcc.name : (st.fromDom || "已连接钱包")) + ' · <code class="mono">' + sAddr(snap.expectedFrom) + "</code>") : "确认后拉起钱包连接") + "</b></div>" +
        "<div><span>转入账户</span><b>" + esc(snap.toName) + (snap.verDom ? (" · " + esc(snap.verDom)) : "") + "</b></div>" +
        '<div class="full"><span>收款完整地址（核对首 6 尾 4）</span>' + dv("addr-hi mono", fmtAddrHi(snap.toAddr)) + "</div>" + (snap.note ? ("<div><span>备注</span><b>" + esc(snap.note) + "</b></div>") : "")) +
      (needC ? ('<label class="stl-cf-warn"><input type="checkbox" id="stl-cf-ack-c"><span>' + (snap.verIsContract ? "检测到收款地址为智能合约而非个人钱包，向不支持提款的合约转币将永久锁死。" : ("链上合约类型暂未核验完成，请确认该地址可接收 " + esc(snap.tokSym) + "。")) + " 我已确认无误，继续转账。</span></label>") : "") +
      (needCnh ? ('<label class="stl-cf-warn"><input type="checkbox" id="stl-cf-ack-cnh"><span>' + esc(snap.cnhRiskAtOpen.msg) + " 我已明确知晓并确认继续转出。</span></label>") : "") +
      dv("cf-st", "", ' id="stl-cf-st"') + dv("mod-acts", bt("ghost", 'id="stl-cf-cancel"', "返回检查") + bt("stl-cta", 'id="stl-cf-go"', "确认并拉起钱包签名")) + "</div>";
    D.body.appendChild(mod);
    var cfSt = gid("stl-cf-st"), goBtn = gid("stl-cf-go"), cancelBtn = gid("stl-cf-cancel"), xBtn = gid("stl-cf-x"), ackC = gid("stl-cf-ack-c"), ackCnh = gid("stl-cf-ack-cnh"), bItem = null;
    var setBusy = function (b) { st.sending = b; goBtn.disabled = b; cancelBtn.disabled = b; if (xBtn) xBtn.disabled = b; };
    var syncGo = function () {
      if (st.sending) { goBtn.disabled = true; return; }
      if (bItem) { goBtn.disabled = false; goBtn.textContent = bItem.state === "pending_log" ? "重新保存结算流水" : "重新查询链上回执"; return; }
      goBtn.textContent = "确认并拉起钱包签名"; goBtn.disabled = !((!ackC || ackC.checked) && (!ackCnh || ackCnh.checked));
    };
    if (ackC) ackC.onchange = syncGo;
    if (ackCnh) ackCnh.onchange = syncGo;
    syncGo(); cancelBtn.onclick = closeMod; xBtn.onclick = closeMod;

    function pollModalItem() {
      if (!bItem || st.sending) return;
      setBusy(true); cfSt.className = "stl-cf-st info";
      cfSt.innerHTML = (bItem.state === "pending_log" ? "正在重试写入结算流水…" : "正在查询链上回执状态…") + " · " + txLk(bItem.tx);
      chkPend(bItem).then(function (r) {
        setBusy(false);
        if (r.state === "logged") { bItem = null; closeMod(); return; }
        if (r.state === "reverted") { bItem = null; cfSt.className = "stl-cf-st bad"; cfSt.textContent = "链上回执已确认交易回滚失败（未扣币），已安全解锁可重新发起。"; syncGo(); return; }
        var latest = syncPend().filter(function (x) { return lc(x.tx) === lc(bItem.tx); })[0];
        if (latest) bItem = latest;
        cfSt.className = "stl-cf-st " + (bItem.state === "pending_log" ? "info" : "bad");
        cfSt.innerHTML = (bItem.state === "pending_log" ? ("✅ 链上已确认，流水待补记：" + esc(r.error || bItem.logErr || "请点下方重试")) : (bItem.replacedWarn ? esc(bItem.replacedWarn) : "链上暂未返回最终回执，为防重复打款已锁定重发，可继续查询回执或关闭弹窗在页面顶部跟踪。")) + " · " + txLk(bItem.tx, "去中文账本核对 ›");
        syncGo();
      });
    }
    goBtn.onclick = function () {
      if (st.sending) return;
      if (bItem) return pollModalItem();
      if (st.to !== snap.toAddr || st.tok !== snap.tokSym || !st.ver || !st.ver.valid || st.ver.addr !== snap.toAddr) {
        cfSt.className = "stl-cf-st bad"; cfSt.textContent = "页面收款账户或币种已发生变化，为防误转已中止，请关闭弹窗重新核对！"; return;
      }
      setBusy(true); cfSt.className = "stl-cf-st info"; cfSt.textContent = "正在实时同步 CNH 本金护栏与链上余额…";
      var actFrom = "";
      connW(false, false).then(function (acct) {
        actFrom = lc(acct);
        if (!isAddr(actFrom)) throw new Error("未获取到付款钱包地址");
        if (snap.expectedFrom && actFrom !== snap.expectedFrom) throw new Error("检测到付款钱包已切换为 " + sAddr(actFrom) + "（与核对时 " + sAddr(snap.expectedFrom) + " 不一致），已中止本次转账以防误转，请重新核对！");
        if (actFrom === snap.toAddr) throw new Error("付款钱包与收款地址相同，禁止左手转右手");
        if (pendRc(actFrom)) throw new Error("当前付款钱包存在待确认交易，请先等待上链核验完成，切勿重复打款");
        return Promise.all([
          refMeta(), A.call(snap.tokAddr, "0x70a08231" + pad64(actFrom)),
          snap.tokSym === "DAI" ? Promise.resolve(null) : A.call(TOKS.DAI.addr, "0x70a08231" + pad64(actFrom)),
          snap.verDom ? fwdDom(snap.verDom) : Promise.resolve("")
        ]).then(function (hs) {
          if (isFlag(snap.toAddr) || isDummy(snap.toAddr) || TOK_SET[snap.toAddr]) throw new Error("收款地址命中安全黑名单，已拦截");
          if (actFrom === OWNER_SRC && (snap.tokSym === "DAI" || snap.tokSym === "AiLGNS" || snap.tokSym === "LGNS") && !hs[0]) throw new Error("签名前刷新主钱包 CNH 客户本金护栏失败，已安全中止，请稍后重试");
          var tokBal = hexU(hs[1]), daiBal = snap.tokSym === "DAI" ? tokBal : hexU(hs[2]), fwd = hs[3];
          if (tokBal == null || daiBal == null) throw new Error("链上实时余额重验失败，请稍后重试");
          if (snap.verDom && (!fwd || fwd !== snap.toAddr)) throw new Error("签名前重验域名「" + snap.verDom + "」未通过（解析超时或指向不一致），已紧急中止转账！");
          var liveCnh = chkCnh(actFrom, snap.tokSym, snap.sendWei, tokBal);
          if (liveCnh) {
            if (!needCnh || !(ackCnh && ackCnh.checked)) throw new Error(liveCnh.msg + "（实时核验触发本金保护，请关闭弹窗重新核对并勾选确认后再转）");
            if (snap.cnhRiskAtOpen && snap.cnhRiskAtOpen.unknown && liveCnh.touchPrincipal) throw new Error("最新实时核验确认本次转出将直接动用待归集 CNH 客户本金，风险已升级，请关闭弹窗重新核对！");
          }
          var gasBuf = B(5) * pow10(16), infTok = pendOut(actFrom, snap.tokSym), infDai = pendOut(actFrom, "DAI");
          if (snap.tokSym === "DAI") {
            if (tokBal < snap.sendWei + gasBuf + infTok) throw new Error("DAI 余额不足（需要 " + snap.cleanAmt + " DAI + 至少 0.05 DAI Gas，当前可用 " + fmtU(tokBal, 18, 4) + " DAI）");
          } else {
            if (tokBal < snap.sendWei + infTok) throw new Error(snap.tokSym + " 余额不足（需要 " + snap.cleanAmt + "，当前可用 " + fmtU(tokBal, snap.dec, snap.showDec) + "）");
            if (daiBal < gasBuf + infDai) throw new Error("Anubis 链 Gas（DAI）不足，请保留至少 0.05 DAI 付手续费");
          }
          if (st.to !== snap.toAddr || st.tok !== snap.tokSym) throw new Error("页面收款目标在校验期间发生变化，已安全中止");
          cfSt.textContent = "请在钱包确认向「" + snap.toName + "」转出 " + snap.cleanAmt + " " + snap.tokSym + "…";
          return A.wallets.ask(st.eth, { method: "eth_sendTransaction", params: [{ from: actFrom, to: snap.tokAddr, data: "0xa9059cbb" + pad64(snap.toAddr) + pad64(snap.sendWei.toString(16)) }] });
        });
      }).then(function (hash) {
        var txHash = lc(hash);
        if (!/^0x[0-9a-f]{64}$/.test(txHash)) throw new Error("钱包返回了无效的交易哈希，请先去中文账本核实交易记录后再操作");
        var fRec = byAddr(actFrom);
        bItem = {
          tx: txHash, from: actFrom, fromName: (fRec && fRec.name) || st.fromDom || "", to: snap.toAddr, toName: snap.toName,
          tok: snap.tokSym, tokAddr: snap.tokAddr, amt: snap.cleanAmt, amtWei: snap.sendWei.toString(),
          usd: snap.usdEst > 0 ? Math.round(snap.usdEst * 100) / 100 : null, note: snap.note, ts: Date.now(), nonce: null, state: "pending_receipt", logErr: "", replacedWarn: ""
        };
        upPend(bItem); paint();
        raceTo(A.rpc("eth_getTransactionByHash", [txHash]), 5000, null).then(function (txObj) {
          if (!bItem || bItem.tx !== txHash) return;
          if (txObj && isHex(txObj.nonce)) { bItem = Object.assign({}, bItem, { nonce: parseInt(txObj.nonce, 16) }); upPend(bItem); }
        }, function () {});
        cfSt.innerHTML = "交易已广播（" + esc(txHash.slice(0, 14)) + "…），正在等待 Anubis 链上确认… · " + txLk(txHash);
        return A.wallet.waitOn("anubis", txHash).then(function (rc) {
          if (!rc) throw { __pendingTimeout: true, message: "等待链上回执超时，原交易可能仍在打包中；已锁定防重复打款，请点击下方「重新查询链上回执」或去中文账本查看" };
          var sHex = lc(rc.status);
          if (sHex === "0x0") { rmPend(txHash); bItem = null; throw new Error("链上交易执行失败（回执 status=0x0 已回滚，未扣币），已安全解锁可重试"); }
          if (sHex !== "0x1") throw { __pendingTimeout: true, message: "链上回执状态异常（" + (sHex || "未知") + "），已保持待确认锁定，请先核实后再操作" };
          bItem = Object.assign({}, bItem, { state: "pending_log", logErr: "" });
          upPend(bItem); st.lastTxHash = txHash; st.txStatus = "链上已确认，正在保存至结算流水…"; st.txErr = "";
          cfSt.className = "stl-cf-st info"; cfSt.innerHTML = "✅ 链上已确认，正在写入结算流水… · " + txLk(txHash);
          return subLog(bItem).then(function (logRes) { refBals([actFrom, snap.toAddr]); return logRes; });
        });
      }).then(function (logRes) {
        setBusy(false);
        if (logRes && logRes.ok) { bItem = null; closeMod(); return; }
        cfSt.className = "stl-cf-st bad";
        cfSt.innerHTML = "✅ 链上转账已确认成功，但保存结算流水失败（" + esc((logRes && logRes.error) || "网络异常") + "）。已保存至待补记队列，请点击下方「重新保存结算流水」重试！ · " + txLk(bItem.tx);
        syncGo();
      }, function (e) {
        setBusy(false);
        var isRej = !!(e && (e.code === 4001 || /user\s*reject|user\s*denied|cancel/i.test(String(e.message || e))));
        var msg = (e && e.__pendingTimeout) ? e.message : wErr(e);
        cfSt.className = "stl-cf-st bad";
        if (bItem) { cfSt.innerHTML = esc(msg) + " · " + txLk(bItem.tx, "去中文账本核对 ›"); syncGo(); return; }
        if (!isRej && actFrom) {
          Promise.all([raceTo(A.rpc("eth_getTransactionCount", [actFrom, "pending"]), 4000, null).catch(function () { return null; }), raceTo(A.rpc("eth_getTransactionCount", [actFrom, "latest"]), 4000, null).catch(function () { return null; })]).then(function (ns) {
            if (isHex(ns[0]) && isHex(ns[1]) && parseInt(ns[0], 16) > parseInt(ns[1], 16)) {
              cfSt.innerHTML = esc(msg) + '（⚠️ 检测到钱包存在在途交易 pending nonce > latest nonce，请先点 <a href="#/scan/' + esc(actFrom) + '">中文账本 ›</a> 核对后再决定是否重试）';
            }
          });
        }
        cfSt.textContent = msg; syncGo();
      });
    };
  }
  function allocNote() {
    if (st.allocBusy || !confirm("确定已完成本次分账转账？\n\n确定后将向本次从中转地址收到 AiLGNS 的各收款钱包，分别发送一条简洁的「已分配」站内信（不含任何比例、金额或他人信息）。")) return;
    st.allocBusy = true; st.allocMsg = "正在扫描中转地址新转出并发送隐私通知…"; paint();
    fetch("/api/partner", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: ownerKey(), action: "allocDone" }) }).then(function (r) {
      return r.json().catch(function () { return { error: "服务响应异常（HTTP " + r.status + "）" }; }).then(function (d) { if (!r.ok || !d || d.ok !== true || d.error) throw new Error((d && d.error) || "发送失败"); return d; });
    }).then(function (d) {
      if (!alive()) return;
      st.allocBusy = false; if (Array.isArray(d.log)) st.meta.alloclog = d.log.slice(0, 20);
      st.allocMsg = "已向 " + (d.notifiedCount || 0) + " 个收款地址发送「已分配」隐私通知" + (d.failedCount ? ("（另有 " + d.failedCount + " 个失败已进补发队列）") : "");
      paint();
    }, function (e) { if (alive()) { st.allocBusy = false; st.allocMsg = "发送失败：" + ((e && e.message) || e); paint(); } });
  }

  function paint() {
    if (!alive()) return;
    syncPend();
    var fmt = fmtU, sa = sAddr, ba = byAddr, lb = balOf;
    var ae = D.activeElement, focusId = ae && ae.id ? ae.id : "", selStart = ae && typeof ae.selectionStart === "number" ? ae.selectionStart : null;
    var allAccs = sortAccs(), fromAcc = st.from ? ba(st.from) : null, toAcc = st.to ? ba(st.to) : null;
    var cg = (st.meta && st.meta.cnhGuard) || {}, ailPx = tokPx("AiLGNS"), tCur = TOKS[st.tok], v = st.ver;
    var isSelf = !!(st.from && st.to && st.from === st.to), pp = parseU(st.amt, tCur.dec);
    var pxCur = tokPx(st.tok), eqUsd = (pp.ok && pxCur > 0) ? (Number(pp.clean) * pxCur) : 0;
    var cnhRisk = (st.from && pp.ok) ? chkCnh(st.from, st.tok, pp.value) : null;
    var safeMax = getSafeMax(st.tok), fromBal = st.from ? lb(st.from, st.tok) : null;
    var fromDai = st.from ? lb(st.from, "DAI") : null, toBal = st.to ? lb(st.to, st.tok) : null;

    var balErr = "", gasBuf = B(5) * pow10(16), actPend = st.from ? pendRc(st.from) : null;
    var infCur = st.from ? pendOut(st.from, st.tok) : Z, infDai = st.from ? pendOut(st.from, "DAI") : Z;
    if (st.from === OWNER_SRC && (st.tok === "DAI" || st.tok === "AiLGNS" || st.tok === "LGNS") && fromBal == null) {
      balErr = "主钱包 " + tCur.sym + " 实时余额暂未读全，请先点击「刷新余额」";
    } else if (st.from && pp.ok) {
      if (fromBal != null && pp.value + infCur > fromBal) {
        balErr = "余额不足，当前付款钱包最多可转 " + fmt(fromBal > infCur ? (fromBal - infCur) : Z, tCur.dec, tCur.showDec) + " " + tCur.sym;
        if (st.sugFrom && st.sugFrom !== st.from) { var sf = ba(st.sugFrom); balErr += "（该分账来自「" + (sf ? sf.name : sa(st.sugFrom)) + "」，请先切换付款钱包）"; }
      } else if (st.tok === "DAI" && fromBal != null && fromBal < pp.value + gasBuf + infCur) {
        balErr = "DAI 余额不足（需保留至少 0.05 DAI 付 Gas，最多可转 " + fmt(fromBal > (gasBuf + infCur) ? (fromBal - gasBuf - infCur) : Z, 18, 4) + " DAI）";
      } else if (st.tok !== "DAI" && fromDai != null && fromDai < gasBuf + infDai) {
        balErr = "Anubis 链 Gas（DAI）不足 0.05 DAI，请先补足少量 DAI";
      }
    }

    var hardBlk = !!(v && v.valid && (v.flagged || v.dummy || v.isTokContract || v.mismatch || isSelf));
    var canGo = !st.sending && !st.checkingTo && !actPend && !!st.to && !!v && v.valid && v.addr === st.to && !hardBlk && pp.ok && !balErr;
    var toName = toAcc ? toAcc.name : (st.toLabel || (st.to ? sa(st.to) : "请选择收款账户"));
    var fromName = st.from ? (fromAcc ? fromAcc.name : (st.fromDom || "已连接钱包")) : "未连接钱包";
    var sugMismatch = !!(st.sugAmt && st.sugTok === st.tok && st.sugFrom && st.from && st.sugFrom !== st.from);
    var ctaLabel = st.sending ? "正在处理链上转账…" : actPend ? "存在待确认交易，请等待上链完成" : isSelf ? "请切换付款钱包" : balErr ? (fromBal == null ? "请先刷新主钱包余额" : ("余额不足（当前 " + fmt(fromBal, tCur.dec, tCur.showDec) + " " + tCur.sym + "）")) : ("核对并直转 " + (pp.ok ? (pp.clean + " ") : "") + tCur.sym);
    var spMems = allAccs.filter(function (a) { return (a.ratioBps || 0) > 0; });
    var totBps = spMems.reduce(function (s, a) { return s + (a.ratioBps || 0); }, 0), totPct = totBps / 100, spOver = totBps > 10000;
    var basis = splitBase(), cnhFresh = cnhOk();
    var srcAil = lb(OWNER_SRC, "AiLGNS"), srcDai = lb(OWNER_SRC, "DAI"), trAil = lb(TRANSIT_ADDR, "AiLGNS");
    var srcAilSug = (cnhFresh && srcAil != null && srcAil > pow10(14)) ? (function () { var netA = srcAil > cnhWei(cg.pendingAil, 12) ? (srcAil - cnhWei(cg.pendingAil, 12)) : Z; return netA > pow10(14) ? fmt(netA, 18, 4) : ""; })() : "";

    var cnhBar = "";
    if (st.from === OWNER_SRC) {
      if (!cnhFresh) cnhBar = gd("bad", "CNH 本金核验未就绪", "主钱包待归集 CNH 客户本金实时核验未读全或已超时，转出 DAI/AiLGNS/LGNS 前请先点「刷新余额」");
      else if (Number(cg.pendingDai) > 0 || Number(cg.pendingAil) > 0 || Number(cg.pendingLgns) > 0) {
        var sd = getSafeMax("DAI"), pts = [];
        if (Number(cg.pendingDai) > 0) pts.push(fm(cg.pendingDai, 2) + " DAI");
        if (Number(cg.pendingAil) > 0) pts.push(fm(cg.pendingAil, 4) + " AiLGNS");
        if (Number(cg.pendingLgns) > 0) pts.push(fm(cg.pendingLgns, 2) + " LGNS");
        cnhBar = gd("warn", "已保护 CNH 客户本金", "待归集 " + pts.join(" + ") + "（" + (cg.pendingN || 0) + " 笔）· 安全可转 DAI：" + (sd.ok ? ("<b>" + fmt(sd.availWei, 18, 2) + " DAI</b>") : "暂未读全"));
      }
    }
    var pendHtml = st.pendingTxs.length ? dv("pend-list", st.pendingTxs.map(function (it) {
      var isLog = it.state === "pending_log";
      return dv("guard " + (isLog ? "warn" : "bad") + " stl-pend-row", dv("pend-l", "<b>" + (isLog ? "链上已确认 · 流水待补记" : "在途待确认交易（已防重发）") + "</b><span>" + esc(it.amt) + " " + esc(it.tok) + " → " + esc(it.toName || sa(it.to)) + ' · <a href="#/scan/tx/' + esc(it.tx) + '" class="mono">' + esc(it.tx.slice(0, 12)) + "… ›</a>" + (it.replacedWarn ? (" · " + esc(it.replacedWarn)) : (it.logErr ? (" · " + esc(it.logErr)) : "")) + "</span>") + dv("pend-acts", bt("ghost stl-xs-btn", 'data-pend-chk="' + esc(it.tx) + '"', isLog ? "重试入账" : "查询回执") + ((it.replacedWarn || (isLog && it.retryable === false)) ? bt("ghost stl-xs-btn", 'data-pend-drop="' + esc(it.tx) + '"', "确认已核销") : "")));
    }).join("")) : "";

    var hdHtml = '<section class="stl-card stl-head-card">' + navBar(st.navOpen) +
      dv("hd-row", dv("hd-l", "<h2>独立结算与高频互转台</h2>" + sp("hd-meta", st.balUpdatedAt ? ("余额已同步 · " + tm(st.balUpdatedAt)) : "实时直连 Anubis 链")) + dv("hd-acts", bt("stl-sub-cta stl-sm-cta", 'id="stl-add-acc"', "＋ 添加账户") + bt("ghost stl-sm-btn", 'id="stl-ref-all"' + (st.balLoading ? " disabled" : ""), st.balLoading ? "刷新中…" : "刷新余额") + '<a class="ghost stl-sm-btn stl-desk-only" href="#/partner">返回 OTC</a>')) +
      dv("asset-strip", dv("ast-wal", sp("dot" + (st.from ? " on" : ""), "") + sp("ast-wn", st.from ? esc(fromAcc ? fromAcc.name : "当前钱包") : "未连接钱包") + (st.from ? sp("ast-wa mono", sa(st.from)) : "") + bt("ghost stl-tiny-btn", 'id="stl-conn"', st.from ? "切钱包" : "连接钱包") + (st.from ? bt("ghost stl-tiny-btn stl-mob-only", 'id="stl-mob-bals"', st.mobBalsOpen ? "收起五币 ▴" : "五币余额 ▾") : "")) + dv("ast-list" + (st.mobBalsOpen ? " open" : ""),
        TOK_ORDER.map(function (sym) { var bi = st.from ? lb(st.from, sym) : null; return bt("stl-ast-i" + (st.tok === sym ? " on" : "") + (st.from && bi == null && !st.balLoading ? " unk" : ""), 'data-stl-htok="' + sym + '"', tokIc(sym, "xs") + sp("ast-s", esc(sym)) + "<b>" + esc(!st.from ? "—" : balTxt(bi, sym)) + "</b>"); }).join(""))) +
      cnhBar + pendHtml + (st.readOnly ? gd("warn", "只读降级模式", "强一致数据库暂未就绪，账户簿修改与流水保存已暂停以防并发覆盖") : "") + (st.toast ? dv("toast", esc(st.toast)) : "") + "</section>";

    var toSt = "";
    if (st.checkingTo) toSt = dv("vbar info", "正在链上双向核验 .ailgns 域名与合约状态…");
    else if (v && !v.valid) toSt = dv("vbar bad", esc(v.err || "收款地址无效"));
    else if (st.to && v) {
      var tags = [v.mismatch ? sp("vtag bad", "域名正向解析不一致，已禁止转账") : (v.bidirOk ? sp("vtag ok", "域名双向核验：" + esc(v.dom)) : (v.inputDom ? sp("vtag ok", "域名解析命中：" + esc(v.inputDom)) : sp("vtag neut", "未设 .ailgns 域名")))];
      if (v.isContract) tags.push(sp("vtag warn", "智能合约地址"));
      else if (v.codeChecked) tags.push(sp("vtag ok", "个人 EOA 钱包"));
      if (!toAcc) tags.push(sp("vtag warn", "临时外部地址"));
      toSt = dv("vbar " + (hardBlk ? "bad" : (v.isContract || !toAcc ? "warn" : "ok")), dv("vtags", tags.join("")) + dv("addr-row", dv("addr-hi mono", fmtAddrHi(st.to)) + dv("addr-ops", bt("ghost stl-xs-btn", 'id="stl-to-cp"', "复制") + adLk(st.to, "账本 ›", "ghost stl-xs-btn"))) +
        (v.flagged ? dv("verr", "命中全站高危/被盗黑名单，系统强制禁止转账！") : "") + (v.isTokContract ? dv("verr", "目标为代币合约地址，转币将永久锁死，已拦截！") : "") + (v.dummy ? dv("verr", "禁止向黑洞/占位测试地址转账！") : "") + (isSelf ? dv("verr", "转出与转入为同一钱包，请切换付款钱包或更换收款方。") : ""));
    }
    var txHtml = '<section class="stl-card stl-tx-card" id="stl-tx-card">' + dv("sec-hd compact", "<h3>快捷互转</h3>" + dv("seg", bt(st.mode === "book" ? "on" : "", 'data-m="book"', "账户簿") + bt(st.mode === "free" ? "on" : "", 'data-m="free"', "临时地址 / 域名"), ' id="stl-mode-seg"')) +
      dv("mob-quick", dv("qchips", allAccs.slice(0, 4).map(function (a) { return bt("stl-qchip" + (st.to === a.addr ? " on" : ""), 'data-qpick="' + esc(a.id) + '"', esc(a.name)); }).join("")) + bt("ghost stl-mob-all-btn", 'id="stl-open-book-mob"', "全部(" + allAccs.length + ") ▾")) +
      dv("flow", dv("flow-box", sp("flow-k", "转出账户（付款）") + "<b>" + esc(fromName) + "</b>" + dv("flow-m", '<span class="mono">' + (st.from ? sa(st.from) : "请先连接") + "</span>" + sp("flow-bal", st.from ? (esc(balTxt(fromBal, st.tok)) + " <i>" + esc(tCur.sym) + "</i>") : "—"))) + '<span class="stl-flow-arr" aria-hidden="true">→</span>' + dv("flow-box" + (st.to ? " active" : " empty"), sp("flow-k", "转入账户（收款）") + "<b>" + esc(toName) + (toAcc && toAcc.ratio > 0 ? (' <em class="stl-gold">' + toAcc.ratio + "%</em>") : "") + "</b>" + dv("flow-m", '<span class="mono">' + (st.to ? sa(st.to) : "右侧点选或输地址") + "</span>" + sp("flow-bal", st.to ? ("现余 " + esc(balTxt(toBal, st.tok)) + " <i>" + esc(tCur.sym) + "</i>") : "")))) +
      (st.mode === "free" ? dv("free-bar", '<input id="stl-free-in" type="text" value="' + esc(st.freeInput) + '" placeholder="输入 .ailgns / .lgns 域名 或 0x 地址" autocomplete="off" spellcheck="false">' + bt("stl-cta stl-chk-btn", 'id="stl-free-chk"', "核验")) : "") +
      toSt + dv("tok-grid", TOK_ORDER.map(function (sym) { return bt("stl-tok-btn" + (st.tok === sym ? " on" : ""), 'data-tk="' + sym + '"', tokIc(sym, "sm") + sp("tok-txt", "<b>" + esc(sym) + "</b><small>" + esc(!st.from ? "—" : balTxt(lb(st.from, sym), sym)) + "</small>")); }).join(""), ' id="stl-tok-grid"') +
      dv("amt-box", dv("amt-hd", "<span>转出数量（Anubis 链）</span>" + sp("amt-hr", (st.sugAmt && st.sugTok === st.tok && !sugMismatch ? bt("stl-sug-pill", 'data-abs="' + esc(st.sugAmt) + '"', "分账建议 " + esc(st.sugAmt)) : "") + (sugMismatch ? sp("sug-warn", "请切至中转钱包付款") : "") + "<span>" + (eqUsd > 0 ? ("约 $" + fm(eqUsd, 2) + " USD") : (safeMax.ok ? ("安全可用 " + fmt(safeMax.availWei, tCur.dec, tCur.showDec) + " " + tCur.sym) : "")) + "</span>")) +
        dv("amt-in" + (balErr ? " invalid" : ""), '<input id="stl-amt-in" type="text" inputmode="decimal"' + (balErr ? ' aria-invalid="true"' : "") + ' value="' + esc(st.amt) + '" placeholder="0.00" autocomplete="off" spellcheck="false"><b>' + esc(tCur.sym) + "</b>") +
        (balErr ? dv("amt-err", esc(balErr)) : "") + dv("pcts", [25, 50, 75, 100].map(function (p) {
          var m = pp.ok && safeMax.ok && safeMax.availWei != null && safeMax.availWei > Z && pp.clean === fmt(p >= 100 ? safeMax.availWei : ((safeMax.availWei * B(p)) / B(100)), tCur.dec, tCur.showDec);
          return bt("", 'data-pct="' + p + '" aria-pressed="' + (m ? "true" : "false") + '"', p >= 100 ? (st.tok === "DAI" ? "安全最大" : "全部") : (p + "%"));
        }).join(""), ' id="stl-pcts"') + (safeMax.reserveReason ? dv("amt-sub", esc(safeMax.reserveReason)) : "")) +
      dv("note-row", '<input id="stl-note-in" type="text" maxlength="80" value="' + esc(st.note) + '" placeholder="备注（选填，如：12月运营分账 / 补做市资金）">') +
      (cnhRisk ? gd("bad", "本金保护提醒", esc(cnhRisk.msg), ' style="margin:0"') : "") +
      dv("summary", dv("sum-l", "<small>到账摘要</small><span>" + esc(fromName) + " → <b>" + esc(toName) + "</b>" + (st.to ? (' <code class="mono">' + sa(st.to) + "</code>") : "") + "</span>") + dv("sum-r", "<b>" + (pp.ok ? esc(pp.clean) : "0") + " <small>" + esc(tCur.sym) + "</small></b>" + (eqUsd > 0 ? ("<span>约 $" + fm(eqUsd, 2) + "</span>") : ""))) +
      dv("cta-wrap", dv("cta-ctx", sp("cta-to", "→ <b>" + esc(toName) + "</b>" + (st.to ? (' <code class="mono stl-cta-addr">' + sa(st.to) + "</code>") : "")) + sp("cta-val", "<b>" + (pp.ok ? esc(pp.clean) : "0") + " " + esc(tCur.sym) + "</b>")) + bt("stl-cta stl-go-main", 'id="stl-go-tx"' + (canGo ? "" : " disabled"), esc(ctaLabel))) +
      (st.txErr ? dv("tx-msg bad", esc(st.txErr)) : "") + (st.txStatus ? dv("tx-msg ok", esc(st.txStatus) + (st.lastTxHash ? (" · " + txLk(st.lastTxHash, "在中文账本查看 ›")) : "")) : "") + "</section>";

    var qLow = lc(st.q), gCnt = { all: allAccs.length, settlement: 0, own: 0, pool: 0, custom: 0 };
    allAccs.forEach(function (a) { if (gCnt[a.group] != null) gCnt[a.group]++; });
    var filt = allAccs.filter(function (acc) {
      return (st.group === "all" || acc.group === st.group) && (!qLow || lc(acc.name).indexOf(qLow) >= 0 || acc.addr.indexOf(qLow) >= 0 || lc(domCache[acc.addr] || "").indexOf(qLow) >= 0 || lc(acc.note).indexOf(qLow) >= 0);
    });
    var renderAccRow = function (acc) {
      var isSel = st.to === acc.addr, isFrom = st.from === acc.addr, mOpen = st.menuAccId === acc.id, dm = domCache[acc.addr] || "", b = st.bals[acc.addr];
      var pT = acc.defaultTok && TOKS[acc.defaultTok] ? acc.defaultTok : "AiLGNS", sT = pT === "DAI" ? "AiLGNS" : "DAI";
      var bdg = isFrom ? '<em class="stl-st-pill from">付款方</em>' : (isSel ? '<em class="stl-st-pill sel">已选收款</em>' : "");
      return dv("acc" + (isSel ? " on" : "") + (isFrom ? " is-from" : ""),
        dv("acc-r1", dv("acc-name", (acc.pinned ? '<span class="stl-pin-ic" title="置顶">★</span>' : "") + "<b>" + esc(acc.name) + "</b>" + (acc.ratio > 0 ? ('<em class="stl-gold">' + acc.ratio + "%</em>") : "") + bdg) + bt("stl-more-btn", 'data-acc-menu="' + esc(acc.id) + '" aria-label="更多操作" aria-expanded="' + (mOpen ? "true" : "false") + '"', "⋯")) +
        dv("acc-r2", sp("acc-id", (dm ? ('<i class="stl-dm-txt">' + esc(dm) + "</i> · ") : "") + '<code class="mono">' + sa(acc.addr) + "</code>") + sp("acc-bal", "<b>" + esc(balTxt(b ? b[pT] : null, pT)) + "</b> <i>" + esc(pT) + "</i> · <b>" + esc(balTxt(b ? b[sT] : null, sT)) + "</b> <i>" + esc(sT) + "</i>")) +
        (mOpen ? dv("acc-menu", bt("", 'data-acc-pin="' + esc(acc.id) + '"', acc.pinned ? "取消置顶" : "置顶常用") + bt("", 'data-acc-edit="' + esc(acc.id) + '"', "编辑账户") + bt("del", 'data-acc-del="' + esc(acc.id) + '"', "删除")) : ""),
        ' data-acc-pick="' + esc(acc.id) + '"');
    };
    var GRP_ORDER = ["settlement", "own", "pool", "custom"];
    var isGrpView = (st.group === "all" && !qLow && filt.length > 0);
    var anyFolded = false, hiddenCnt = 0, bkRows = "", expandBarHtml = "";
    if (!filt.length) {
      bkRows = dv("empty-book", "没有匹配的账户，可清空搜索或点「＋ 添加账户」新建。");
    } else if (isGrpView) {
      var byGrp = { settlement: [], own: [], pool: [], custom: [] };
      filt.forEach(function (a) { (byGrp[a.group] || byGrp.custom).push(a); });
      bkRows = GRP_ORDER.map(function (g) {
        var items = byGrp[g];
        if (!items || !items.length) return "";
        var folded = !!(st.foldGrp && st.foldGrp[g]);
        if (folded) { anyFolded = true; hiddenCnt += items.length; }
        var grpBps = items.reduce(function (s, x) { return s + (x.ratioBps || 0); }, 0);
        var pctTag = grpBps > 0 ? sp("grp-pct", "分账 " + (grpBps / 100) + "%") : "";
        return '<div class="stl-grp-sec' + (folded ? " folded" : "") + '">' +
          bt("stl-grp-hd", 'data-fold-g="' + g + '" aria-expanded="' + (!folded ? "true" : "false") + '"',
            sp("grp-hl", '<i class="stl-grp-chev" aria-hidden="true">' + (folded ? "▸" : "▾") + "</i><b>" + GROUP_META[g] + "</b><em>" + items.length + "</em>" + pctTag) +
            sp("grp-hr", folded ? "展开" : "收起")) +
          (folded ? "" : dv("grp-body", items.map(renderAccRow).join(""))) + "</div>";
      }).join("");
      if (anyFolded) expandBarHtml = bt("stl-expand-bar", 'id="stl-expand-all-bar"', "展开全部名单（另有 " + hiddenCnt + " 个已折叠 · 共 " + filt.length + " 个）▾");
    } else if (!qLow && st.singleFolded) {
      anyFolded = true; hiddenCnt = filt.length;
      bkRows = bt("stl-expand-bar single", 'id="stl-expand-all-bar"', "已折叠「" + (GROUP_META[st.group] || "当前分组") + "」全部 " + filt.length + " 个名单 · 点此展开 ▾");
    } else {
      bkRows = filt.map(renderAccRow).join("");
    }
    var foldAllBtn = (!qLow && filt.length > 0)
      ? bt("ghost stl-xs-btn stl-fold-btn", 'id="stl-fold-all" aria-expanded="' + (!anyFolded ? "true" : "false") + '"', anyFolded ? ("展开全部 (" + filt.length + ") ▾") : (isGrpView ? "全部折叠 ▴" : "收起名单 ▴"))
      : "";

    var bkHtml = (st.bookDrawerOpen ? dv("drawer-mask", "", ' id="stl-drawer-mask"') : "") +
      '<section class="stl-card stl-book-card' + (st.bookDrawerOpen ? " drawer-open" : "") + '" id="stl-book-card">' + dv("sec-hd compact", "<h3>自定义账户簿 <small>(" + allAccs.length + ")</small></h3>" + dv("book-hd-acts", foldAllBtn + bt("ghost stl-xs-btn", 'id="stl-restore-def"', "恢复默认") + bt("ghost stl-drawer-close", 'id="stl-close-book-mob"', "关闭"))) +
      dv("grp-tabs", ["all", "settlement", "own", "pool", "custom"].map(function (g) { return bt(st.group === g ? "on" : "", 'data-g="' + g + '"', GROUP_META[g] + " <em>" + (gCnt[g] || 0) + "</em>"); }).join(""), ' id="stl-grp-tabs"') +
      dv("search-row", '<input id="stl-book-q" type="text" value="' + esc(st.q) + '" placeholder="搜名称 / .ailgns / 地址尾号…" autocomplete="off" spellcheck="false">') + dv("book-wrap", dv("acc-list" + (isGrpView ? " grouped" : ""), bkRows, ' id="stl-acc-list"') + expandBarHtml) + "</section>";

    var srcNetDai = (srcDai != null && cnhFresh) ? Math.max(0, (biToNum(srcDai, 18) || 0) - Number(cg.pendingDai || 0)) : null;
    var srcNetUsd = (srcNetDai != null && srcAil != null && ailPx > 0) ? (srcNetDai + Math.max(0, (biToNum(srcAil, 18) || 0) - Number(cg.pendingAil || 0)) * ailPx) : null;
    var spRows = spMems.length ? spMems.map(function (acc) {
      var pw = (basis.ok && !spOver) ? (basis.wei * B(acc.ratioBps)) / B(10000) : null, aStr = pw != null ? fmt(pw, 18, 4) : "";
      var dEst = (pw != null && ailPx > 0) ? ((biToNum(pw, 18) || 0) * ailPx) : null, dm = domCache[acc.addr] || "";
      return dv("sp-row", dv("sp-l", dv("sp-t", "<b>" + esc(acc.name) + '</b><em class="stl-gold">' + acc.ratio + "%</em>" + (dm ? sp("dm-txt", esc(dm)) : "")) + dv("sp-m", adLk(acc.addr, sa(acc.addr), "mono") + (acc.note ? (" · " + esc(acc.note)) : ""))) +
        dv("sp-r", dv("sp-val", pw != null ? ("<b>" + esc(aStr) + " <i>AiLGNS</i></b><small>" + (dEst != null ? ("约 $" + fm(dEst, 0)) : "") + "</small>") : ('<b class="unk">' + (spOver ? "比例超 100%" : "暂未生成") + "</b><small>" + (spOver ? "请先调低比例" : "核查基准") + "</small>")) + bt("stl-fill-btn", 'data-sp-fill="' + esc(acc.id) + '" data-sp-amt="' + esc(aStr) + '"' + (spOver || pw == null ? " disabled" : ""), "填入互转")));
    }).join("") : dv("empty-book", "当前没有设置「分账比例 &gt; 0」的账户。点击账户右侧 ⋯ 编辑即可配置比例。");

    var aLogs = (st.meta && Array.isArray(st.meta.alloclog)) ? st.meta.alloclog : [], lastA = aLogs[0] || null;
    var spHtml = '<section class="stl-card stl-split-card">' + dv("sec-hd compact", '<div><h3>运营结算与比例分账</h3><p class="muted">按自定义账户簿比例实时重算，一键填入上方互转台</p></div>' + sp("ratio-sum " + (totBps === 10000 ? "ok" : "warn"), "比例合计 " + totPct + "%" + (totBps === 10000 ? " ✓" : (spOver ? "（超限已锁定）" : "（建议 100%）")))) +
      dv("dual", dv("dual-box" + (!cnhFresh ? " warn" : ""), dv("dual-k", '谷歌主钱包净待分配 · <code class="mono">0xedb9…1e6</code>') + dv("dual-v", !cnhFresh ? '<span class="unk">CNH 核验波动</span>' : (srcNetUsd != null ? ("≈ $" + fm(srcNetUsd, 0)) : '<span class="unk">暂未读全</span>')) + dv("dual-s", "AiLGNS <b>" + esc(balTxt(srcAil, "AiLGNS")) + "</b> · DAI <b>" + esc(balTxt(srcDai, "DAI")) + "</b>" + (cnhFresh && Number(cg.pendingDai) > 0 ? (" · 已扣 CNH " + fm(cg.pendingDai, 2) + " DAI") : "")) + dv("dual-a", bt("ghost stl-xs-btn", 'id="stl-to-transit"', "主钱包 AiLGNS → 填入转中转"))) +
        dv("dual-box" + (trAil != null && trAil > pow10(14) ? " hi" : ""), dv("dual-k", '分账中转钱包 · <code class="mono">0x7018…af81</code>') + dv("dual-v", esc(balTxt(trAil, "AiLGNS")) + " <small>AiLGNS</small>") + dv("dual-s", trAil != null && ailPx > 0 ? ("按现价 " + fm(ailPx, 0) + " 约 $" + fm((biToNum(trAil, 18) || 0) * ailPx, 0)) : "主钱包先转 AiLGNS 到此中转，再按比例分发") + dv("dual-a", adLk(TRANSIT_ADDR, "中转账本 ›", "ghost stl-xs-btn")))) +
      dv("sp-ctrl", dv("seg", bt(st.splitMode === "transit" ? "on" : "", 'data-sm="transit"', "按中转 AiLGNS") + bt(st.splitMode === "src" ? "on" : "", 'data-sm="src"', "按主钱包待分配") + bt(st.splitMode === "custom" ? "on" : "", 'data-sm="custom"', "自定义总额"), ' id="stl-sp-seg"') +
        (st.splitMode === "custom" ? dv("sp-cus", '<input id="stl-sp-cus-in" type="text" inputmode="decimal" value="' + esc(st.customSplitAil) + '" placeholder="总 AiLGNS，如 15"><span>AiLGNS</span>') : sp("sp-basis", "当前基准：<b>" + esc(basis.label) + "</b>" + (basis.ok ? ("（" + fmt(basis.wei, 18, 4) + " AiLGNS）") : "") + (basis.locked ? (" " + bt("ghost stl-xs-btn", 'id="stl-sp-lock"', "🔓 解锁实时")) : (basis.ok ? (" " + bt("ghost stl-xs-btn", 'id="stl-sp-lock"', "🔒 锁定本轮")) : ""))))) +
      '<div class="stl-rbar" aria-hidden="true"><i style="width:' + Math.min(100, totPct) + '%" class="' + (totBps === 10000 ? "ok" : "warn") + '"></i></div>' +
      (spOver ? gd("bad", "比例超限拦截", "当前账户分账比例合计为 " + totPct + "%（超过 100%），已暂停生成分配额与填入按钮，请先调整自定义账户比例。", ' style="margin:0"') : "") +
      (basis.warn ? gd("warn", "提示", esc(basis.warn), ' style="margin:0"') : "") + dv("sp-list", spRows) +
      dv("notify-bar", dv("notify-l", "<b>完成分账后发送隐私通知</b><small>" + (lastA ? ("上次通知 " + tm(lastA.t) + (lastA.count != null ? (" · 已通知 " + lastA.count + " 个地址") : "")) : "仅向本次从中转收到 AiLGNS 的钱包发送「已分配」，隐藏比例与金额") + "</small>" + (st.allocMsg ? dv("notify-st", esc(st.allocMsg)) : "")) + bt("stl-cta stl-sm-cta", 'id="stl-adone"' + (st.allocBusy ? " disabled" : ""), st.allocBusy ? "发送中…" : "我已分配，通知他们")) +
      (aLogs.length ? ('<details class="stl-ahist"><summary>查看历史分账通知记录（' + aLogs.length + " 次）</summary>" + aLogs.slice(0, 12).map(function (x) { return "<div><b>" + tm(x.t) + "</b> · " + (x.count != null ? ("通知 " + x.count + " 个地址") : "已通知") + (x.ail != null ? (" · 合计 " + fm(x.ail, 4) + " AiLGNS") : "") + "</div>"; }).join("") + "</details>") : "") + "</section>";

    var lgHtml = '<section class="stl-card stl-log-card">' + dv("sec-hd compact", '<div><h3>近期互转流水</h3><p class="muted">链上确认后自动归档，点击「再转一笔」快速复填</p></div><span class="muted">最近 ' + st.txlog.length + " 笔</span>") +
      (st.txlog.length ? dv("log-list", st.txlog.slice(0, 30).map(function (r, idx) {
        var fL = r.fromName || (ba(r.from) && ba(r.from).name) || sa(r.from), tL = r.toName || (ba(r.to) && ba(r.to).name) || sa(r.to);
        return dv("log-row", dv("log-l", dv("log-route", sp("log-t", tm(r.ts)) + "<b>" + esc(fL) + "</b>" + sp("arr", "→") + "<b>" + esc(tL) + "</b>") + dv("log-m", '<code class="mono">' + sa(r.from) + " → " + sa(r.to) + "</code>" + (r.note ? (" · " + esc(r.note)) : ""))) +
          dv("log-r", dv("log-amt", "<b>" + esc(r.amt) + " <i>" + esc(r.tok) + "</i></b>" + (r.usd > 0 ? ("<small>约 $" + fm(r.usd, 2) + "</small>") : "")) + dv("log-acts", '<a class="ghost stl-xs-btn" href="#/scan/tx/' + esc(r.tx) + '">账本 ›</a>' + bt("ghost stl-xs-btn", 'data-tx-again="' + idx + '"', "再转一笔"))));
      }).join("")) : dv("empty-book", "暂无互转记录，完成首笔链上直转后将自动记录在这里。")) + "</section>";

    A.app.innerHTML = dv("page", hdHtml + dv("grid", txHtml + bkHtml) + spHtml + lgHtml, ' data-nolang="1"');
    bindEv(srcAilSug);
    if (focusId) { var el2 = gid(focusId); if (el2 && el2.focus) { el2.focus(); if (selStart != null && el2.setSelectionRange) { try { el2.setSelectionRange(selStart, selStart); } catch (e) {} } } }
  }

  function bindEv(srcAilSug) {
    var on = function (id, fn) { var el = gid(id); if (el) el.onclick = fn; };
    var onInp = function (id, fn) { var el = gid(id); if (el) el.oninput = function () { fn(el.value); }; return el; };
    var onSel = function (sel, fn) { qsa(sel).forEach(function (el) { el.onclick = function () { fn(el); }; }); };
    var delg = function (id, sel, fn) { on(id, function (e) { var t = hit(e, sel); if (t) fn(t, e); }); };
    on("stl-nav-tog", function () { st.navOpen = !st.navOpen; paint(); });
    on("stl-mob-bals", function () { st.mobBalsOpen = !st.mobBalsOpen; paint(); });
    on("stl-add-acc", function () { accMod(null); });
    on("stl-ref-all", function () { refBals(); });
    on("stl-restore-def", rstDef);
    on("stl-adone", allocNote);
    on("stl-conn", function () { connW(false, !!st.from).catch(function (e) { st.txErr = wErr(e); paint(); }); });
    on("stl-to-cp", function () { if (st.to) cpTxt(st.to, gid("stl-to-cp"), "复制"); });
    on("stl-open-book-mob", function () { st.bookDrawerOpen = true; paint(); });
    on("stl-close-book-mob", function () { st.bookDrawerOpen = false; paint(); });
    on("stl-drawer-mask", function () { st.bookDrawerOpen = false; paint(); });
    on("stl-go-tx", txMod);
    onSel("[data-stl-htok]", function (el) { var sym = ga(el, "data-stl-htok"); if (TOKS[sym]) { st.tok = sym; paint(); } });
    onSel("[data-qpick]", function (el) { var acc = byId(ga(el, "data-qpick")); if (acc) pickAcc(acc); });
    onSel("[data-abs]", function (el) { st.amt = ga(el, "data-abs") || ""; st.txErr = ""; paint(); });
    delg("stl-mode-seg", "button[data-m]", function (b) { st.mode = ga(b, "data-m"); paint(); });
    var freeIn = onInp("stl-free-in", function (v) { st.freeInput = v; });
    if (freeIn) freeIn.onkeydown = function (e) { if (e.key === "Enter") { st.freeInput = freeIn.value.trim(); verTo(st.freeInput); } };
    on("stl-free-chk", function () { if (freeIn) { st.freeInput = freeIn.value.trim(); verTo(st.freeInput); } });
    delg("stl-tok-grid", "button[data-tk]", function (b) { var sym = ga(b, "data-tk"); if (TOKS[sym]) { st.tok = sym; st.txErr = ""; paint(); } });
    onInp("stl-amt-in", function (v) { st.amt = v; st.txErr = ""; paint(); });
    onInp("stl-note-in", function (v) { st.note = v; });
    onInp("stl-book-q", function (v) { st.q = v; paint(); });
    onInp("stl-sp-cus-in", function (v) { st.customSplitAil = v; paint(); });
    delg("stl-pcts", "button[data-pct]", function (b) {
      var pct = Number(ga(b, "data-pct") || 0); if (!(pct > 0)) return;
      var info = getSafeMax(st.tok);
      if (!info.ok || info.availWei == null) { st.txErr = st.from ? "当前币种余额暂未读全或主钱包本金护栏未就绪，请先刷新余额" : "请先连接付款钱包后再用快捷比例"; paint(); return; }
      var t = TOKS[st.tok];
      st.amt = fmtU(pct >= 100 ? info.availWei : ((info.availWei * B(pct)) / B(100)), t.dec, t.showDec); st.txErr = ""; paint();
    });
    delg("stl-grp-tabs", "button[data-g]", function (b) { st.group = ga(b, "data-g"); st.singleFolded = false; paint(); });
    on("stl-fold-all", function () {
      if (st.group === "all" && !lc(st.q)) {
        var accs = (st.book && st.book.accounts) || [], nonEmpty = {};
        accs.forEach(function (a) { nonEmpty[a.group || "custom"] = 1; });
        var grps = ["settlement", "own", "pool", "custom"].filter(function (g) { return nonEmpty[g]; });
        var hasFolded = grps.some(function (g) { return !!(st.foldGrp && st.foldGrp[g]); });
        ["settlement", "own", "pool", "custom"].forEach(function (g) { st.foldGrp[g] = !hasFolded; });
      } else {
        st.singleFolded = !st.singleFolded;
      }
      paint();
    });
    on("stl-expand-all-bar", function () {
      ["settlement", "own", "pool", "custom"].forEach(function (g) { st.foldGrp[g] = false; });
      st.singleFolded = false;
      paint();
    });
    on("stl-acc-list", function (e) {
      var x;
      if ((x = hit(e, "[data-fold-g]"))) { e.stopPropagation(); var fg = ga(x, "data-fold-g"); if (fg) { st.foldGrp[fg] = !st.foldGrp[fg]; paint(); } return; }
      if ((x = hit(e, "[data-acc-menu]"))) { e.stopPropagation(); var mid = ga(x, "data-acc-menu"); st.menuAccId = st.menuAccId === mid ? "" : mid; paint(); return; }
      if ((x = hit(e, "[data-acc-pin]"))) { e.stopPropagation(); togglePin(byId(ga(x, "data-acc-pin"))); return; }
      if ((x = hit(e, "[data-acc-edit]"))) { e.stopPropagation(); accMod(byId(ga(x, "data-acc-edit"))); return; }
      if ((x = hit(e, "[data-acc-del]"))) { e.stopPropagation(); delAcc(byId(ga(x, "data-acc-del"))); return; }
      if ((x = hit(e, "[data-acc-pick]"))) { var acc = byId(ga(x, "data-acc-pick")); if (acc) pickAcc(acc, { scrollToForm: window.innerWidth <= 760 }); }
    });
    delg("stl-sp-seg", "button[data-sm]", function (b) {
      st._splitModeTouched = true; st.splitMode = ga(b, "data-sm"); st.lockedSplitWei = null; st.lockedSplitMode = ""; paint();
    });
    on("stl-sp-lock", function () {
      if (st.lockedSplitWei != null && st.lockedSplitMode === st.splitMode) { st.lockedSplitWei = null; st.lockedSplitMode = ""; showToast("已解锁本轮分账基数，恢复实时余额计算"); return; }
      var b = splitBase();
      if (b.ok && b.wei > Z) { st.lockedSplitWei = b.wei; st.lockedSplitMode = st.splitMode; showToast("已锁定本轮分账总额 " + fmtU(b.wei, 18, 4) + " AiLGNS（逐笔付款不缩水）"); }
    });
    on("stl-to-transit", function () {
      var trAcc = byAddr(TRANSIT_ADDR) || { id: "transit", name: "分账中转钱包", addr: TRANSIT_ADDR, defaultTok: "AiLGNS" };
      pickAcc(trAcc, { tok: "AiLGNS", amt: srcAilSug || "", sugFrom: OWNER_SRC, note: "主钱包划转 AiLGNS 至分账中转", scrollToForm: true });
    });
    onSel("[data-sp-fill]", function (b) {
      var acc = byId(ga(b, "data-sp-fill")), amt = ga(b, "data-sp-amt") || "";
      var expectedSrc = st.splitMode === "transit" ? TRANSIT_ADDR : (st.splitMode === "src" ? OWNER_SRC : "");
      if ((st.splitMode === "transit" || st.splitMode === "src") && st.lockedSplitWei == null) {
        var curB = splitBase();
        if (curB.ok && curB.wei > Z) { st.lockedSplitWei = curB.wei; st.lockedSplitMode = st.splitMode; }
      }
      if (acc) pickAcc(acc, { tok: "AiLGNS", amt: amt, sugFrom: expectedSrc, note: "运营分账 " + acc.name + " (" + acc.ratio + "%)", scrollToForm: true });
    });
    onSel("[data-pend-chk]", function (b) {
      var h = lc(ga(b, "data-pend-chk")), it = syncPend().filter(function (x) { return lc(x.tx) === h; })[0];
      if (!it) return;
      b.disabled = true; b.textContent = "处理中…";
      chkPend(it).then(function () { if (alive()) paint(); });
    });
    onSel("[data-pend-drop]", function (b) {
      if (!confirm("确认你已在中文账本核实过该笔交易结果，需要清除这条提示？")) return;
      rmPend(lc(ga(b, "data-pend-drop"))); paint();
    });
    onSel("[data-tx-again]", function (b) {
      var rec = st.txlog[Number(ga(b, "data-tx-again"))]; if (!rec) return;
      var acc = byAddr(rec.to);
      if (acc) pickAcc(acc, { tok: rec.tok, amt: rec.amt, note: rec.note || "", scrollToForm: true });
      else {
        st.mode = "free"; st.freeInput = rec.to; st.tok = TOKS[rec.tok] ? rec.tok : "AiLGNS"; st.amt = rec.amt; st.note = rec.note || "";
        verTo(rec.to, { label: rec.toName || "" });
        var el = gid("stl-tx-card"); if (el && el.scrollIntoView) el.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    });
  }

  paint();
  connW(true, false).catch(function () {});
  refBals();
  resDoms();
  if (st.pendingTxs.length) st.pendingTxs.slice().forEach(function (it) { chkPend(it); });
}

A.pages.settle = function (rid) { loadPage(rid); };
})();
