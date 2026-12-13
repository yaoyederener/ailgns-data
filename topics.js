// 🔥 热点话题轻预测盘口（#/topics · Anubis 链 6714 · AilgnsTopicMarkets · DAI / AiLGNS / LGNS 三币非托管 Pari-Mutuel）
(function () {
  "use strict";

  var A = window.AIL;
  var CONTRACT = "0xa5cadd70dca00c5a91631d4550b1ca6234019314";
  // 前端本地写死白名单代币地址与精度，绝不盲信接口返回值
  var TOKENS = {
    DAI: { addr: "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14", dec: 18, minStr: "1", maxStr: "2000", min: 1, max: 2000, quick: [1, 5, 10, 20, 50], icon: "icons/tokens/dai.png" },
    AiLGNS: { addr: "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb", dec: 18, minStr: "0.001", maxStr: "5", min: 0.001, max: 5, quick: [0.001, 0.005, 0.01, 0.05, 0.1], icon: "icons/tokens/ailgns.png" },
    LGNS: { addr: "0x4d1d808a081fdac440703b3765fc61f8028c06b8", dec: 9, minStr: "5", maxStr: "50000", min: 5, max: 50000, quick: [5, 20, 50, 200, 500], icon: "icons/tokens/lgns.png" }
  };
  var AIL_PAIR_ADDR = "0x0a1cce65d995c6c5100e6f5ba3c388ef34cecaf0";
  var LGNS_PAIR_ADDR = "0x32a4586797e3f561f41c0f47ca57ed08d64f3dc0";
  var CATS = [
    ["all", "进行中"],
    ["ailgns", "AiLGNS 盘口"],
    ["lgns", "LGNS 盘口"],
    ["resolved", "已揭晓"],
    ["mine", "我的持仓"]
  ];
  var CAT_NAME = { community: "社区原生", crypto: "社区原生", x: "社区原生" };

  var BJ_FMT = null;
  try {
    BJ_FMT = new Intl.DateTimeFormat("zh-CN", {
      timeZone: "Asia/Shanghai",
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    });
  } catch (e) { BJ_FMT = null; }

  var curRid = 0;
  var account = "";
  var eth = null;
  var state = null;
  var catFilter = "all";
  var tokFilter = "all";
  var cdTimer = 0;
  var pollTimer = 0;
  var sheetCtx = null; // { id, isYes, balWei }
  var txBusy = false;
  var loadingMore = false;
  var pendingMem = {};
  var myScanReachedEnd = false;
  var posFailedIds = {};
  var cbRaf = 0;
  var cbListenersBound = false;
  var idbPromise = null;
  var TAB_ID = "t-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
  var STALE_LEASE_MS = 30000;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function pad64(v) {
    return BigInt(v).toString(16).padStart(64, "0");
  }
  function padAddr(a) {
    return String(a || "").toLowerCase().replace(/^0x/, "").padStart(64, "0");
  }
  function fmtAmt(v, sym) {
    var n = Number(v || 0);
    if (!Number.isFinite(n) || n === 0) return "0";
    var d = sym === "AiLGNS" ? (n < 1 ? 4 : 3) : sym === "LGNS" ? (n < 10 ? 2 : 0) : (n < 100 ? 2 : 0);
    return n.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: d });
  }
  function fmtUsd(v) {
    var n = Number(v || 0);
    if (!Number.isFinite(n)) return "$0";
    return "$" + n.toLocaleString("en-US", { minimumFractionDigits: n < 100 ? 2 : 0, maximumFractionDigits: n < 100 ? 2 : 0 });
  }
  function fmtTimeBJ(sec) {
    if (!sec) return "—";
    if (BJ_FMT) {
      return BJ_FMT.format(new Date(sec * 1000)).replace("/", "月").replace(" ", "日 ");
    }
    var d = new Date(sec * 1000 + 8 * 3600e3);
    return (d.getUTCMonth() + 1) + "月" + d.getUTCDate() + "日 " +
      String(d.getUTCHours()).padStart(2, "0") + ":" + String(d.getUTCMinutes()).padStart(2, "0");
  }
  function fmtLeft(secLeft) {
    if (secLeft <= 0) return "已封盘";
    var d = Math.floor(secLeft / 86400);
    var h = Math.floor((secLeft % 86400) / 3600);
    var m = Math.floor((secLeft % 3600) / 60);
    var s = secLeft % 60;
    if (d > 0) return d + "天 " + h + "时" + String(m).padStart(2, "0") + "分";
    if (h > 0) return String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
    return String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
  }
  // 严格拒绝含逗号等歧义输入：全链路单一 BigInt 真相来源，杜绝预览与实扣偏差
  function parseUnitsStrict(str, dec) {
    var s = String(str == null ? "" : str).trim();
    if (!/^\d+(\.\d+)?$/.test(s)) return null;
    var parts = s.split(".");
    var whole = parts[0] || "0";
    var frac = parts[1] || "";
    if (frac.length > dec) return null;
    var padded = frac + "0".repeat(dec - frac.length);
    try {
      var val = BigInt(whole) * (10n ** BigInt(dec)) + BigInt(padded || "0");
      return val > 0n ? val : null;
    } catch (e) {
      return null;
    }
  }
  function fromUnitsNum(wei, dec) {
    var b = BigInt(wei || 0n);
    if (b <= 0n) return 0;
    var sc = dec === 9 ? 10n ** 3n : 10n ** 12n;
    return Number(b / sc) / 1e6;
  }
  function pickText(m, field) {
    var lg = window.AIL_LANG || "zh";
    if (lg === "en" && m[field + "En"]) return m[field + "En"];
    if (lg === "ko" && m[field + "Ko"]) return m[field + "Ko"];
    return m[field] || "";
  }
  function safeHref(url) {
    var s = String(url || "").trim();
    if (/^https:\/\/[^\s"'<>]+$/i.test(s) || /^#\/scan\/[0-9a-zA-Z/_-]+$/.test(s)) return s;
    return "#/scan/address/" + CONTRACT;
  }
  function findMarket(id) {
    if (!state || !Array.isArray(state.markets)) return null;
    for (var i = 0; i < state.markets.length; i++) {
      if (state.markets[i].id === id) return state.markets[i];
    }
    return null;
  }
  function tokenSpecOf(m) {
    if (!m) return null;
    var t = TOKENS[m.sym];
    if (!t || t.addr !== String(m.token || "").toLowerCase()) return null;
    return t;
  }
  function pendingKey(acc, mid, kind) {
    return "tm:pend:6714:" + String(acc || "").toLowerCase() + ":" + String(kind || "bet") + ":" + String(mid);
  }
  function newAttemptId() {
    return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
  }
  function formatUnitsExact(wei, dec) {
    var base = 10n ** BigInt(dec);
    var whole = wei / base;
    var frac = wei % base;
    if (frac === 0n) return whole.toString();
    var fs = frac.toString().padStart(dec, "0").replace(/0+$/, "");
    return whole.toString() + "." + fs;
  }
  function isUserRejectErr(e) {
    if (!e || typeof e !== "object") return false;
    return e.code === 4001 || (!!e.error && e.error.code === 4001);
  }
  function receiptStatusOf(rc, expectedHash, expectedTo) {
    if (!rc || typeof rc !== "object" || typeof rc.status !== "string") return -1;
    if (!/^0x[0-9a-f]{64}$/i.test(String(expectedHash || ""))) return -1;
    if (typeof rc.transactionHash !== "string" || rc.transactionHash.toLowerCase() !== String(expectedHash).toLowerCase()) {
      return -1;
    }
    if (expectedTo && (typeof rc.to !== "string" || rc.to.toLowerCase() !== String(expectedTo).toLowerCase())) {
      return -1;
    }
    var s = rc.status.toLowerCase();
    if (s === "0x1" || s === "0x01") return 1;
    if (s === "0x0" || s === "0x00") return 0;
    return -1;
  }
  function openLockDb() {
    if (idbPromise) return idbPromise;
    idbPromise = new Promise(function (resolve, reject) {
      if (typeof indexedDB === "undefined") {
        reject(new Error("浏览器不支持 IndexedDB 持久化防重锁"));
        return;
      }
      try {
        var req = indexedDB.open("ailgns_topics_lock_v1", 1);
        req.onupgradeneeded = function (ev) {
          var db = ev.target.result;
          if (!db.objectStoreNames.contains("pending")) {
            db.createObjectStore("pending", { keyPath: "key" });
          }
        };
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () {
          idbPromise = null;
          reject(req.error || new Error("打开 IndexedDB 失败"));
        };
      } catch (e) {
        idbPromise = null;
        reject(e);
      }
    });
    return idbPromise;
  }
  function readUserPositionWei(marketId, userAddr) {
    var data = "0x869da9db" + pad64(marketId) + padAddr(userAddr);
    return A.rpc("eth_call", [{ to: CONTRACT, data: data }, "latest"]).then(function (res) {
      if (!res || typeof res !== "string" || res.length < 258) {
        throw new Error("读取链上持仓失败");
      }
      var raw = res.slice(2);
      return {
        yesWei: BigInt("0x" + raw.slice(0, 64)),
        noWei: BigInt("0x" + raw.slice(64, 128)),
        claimed: BigInt("0x" + raw.slice(128, 192)) !== 0n,
        claimableWei: BigInt("0x" + raw.slice(192, 256))
      };
    });
  }
  function getPending(acc, mid, kind) {
    if (!acc || !mid) return null;
    var k = pendingKey(acc, mid, kind || "bet");
    if (pendingMem[k] && pendingMem[k].attemptId) return pendingMem[k];
    try {
      var raw = localStorage.getItem(k);
      if (!raw) return null;
      var o = JSON.parse(raw);
      if (!o || !o.attemptId) return null;
      pendingMem[k] = o;
      return o;
    } catch (e) { return pendingMem[k] || null; }
  }
  function hashMirrorKey(attemptId) {
    return "tm:pendhash:6714:" + String(attemptId || "");
  }
  function saveHashMirror(attemptId, hash) {
    if (!attemptId || !hash) return;
    try { localStorage.setItem(hashMirrorKey(attemptId), String(hash)); } catch (e) {}
  }
  function readHashMirror(attemptId) {
    if (!attemptId) return "";
    try { return String(localStorage.getItem(hashMirrorKey(attemptId)) || ""); } catch (e) { return ""; }
  }
  function clearHashMirror(attemptId) {
    if (!attemptId) return;
    try { localStorage.removeItem(hashMirrorKey(attemptId)); } catch (e) {}
  }
  function approveMirrorKey(attemptId) {
    return "tm:pendapp:6714:" + String(attemptId || "");
  }
  function saveApproveMirror(attemptId, hash) {
    if (!attemptId || !hash) return;
    try { localStorage.setItem(approveMirrorKey(attemptId), String(hash)); } catch (e) {}
  }
  function readApproveMirror(attemptId) {
    if (!attemptId) return "";
    try { return String(localStorage.getItem(approveMirrorKey(attemptId)) || ""); } catch (e) { return ""; }
  }
  function clearApproveMirror(attemptId) {
    if (!attemptId) return;
    try { localStorage.removeItem(approveMirrorKey(attemptId)); } catch (e) {}
  }
  function isTxHash(h) {
    return /^0x[0-9a-f]{64}$/i.test(String(h || ""));
  }
  function persistApproveHashWithRetry(acc, mid, kind, attemptId, approveHash) {
    saveApproveMirror(attemptId, approveHash);
    var k = pendingKey(acc, mid, kind || "bet");
    if (pendingMem[k] && pendingMem[k].attemptId === attemptId) {
      pendingMem[k] = Object.assign({}, pendingMem[k], { status: "approving", approveHash: approveHash, hbAt: Date.now() });
    }
    function attempt(n) {
      return updatePendingLock(acc, mid, kind, attemptId, { status: "approving", approveHash: approveHash }, "approving").then(function (u) {
        if (u && u.approveHash === approveHash) return u;
        if (n > 1) return attempt(n - 1);
        return null;
      }).catch(function () {
        if (n > 1) return attempt(n - 1);
        return null;
      });
    }
    return attempt(3);
  }
  function persistHashWithRetry(acc, mid, kind, attemptId, hash) {
    saveHashMirror(attemptId, hash);
    var k = pendingKey(acc, mid, kind || "bet");
    if (pendingMem[k] && pendingMem[k].attemptId === attemptId) {
      pendingMem[k] = Object.assign({}, pendingMem[k], { status: "broadcast", hash: hash });
    }
    function attempt(n) {
      return updatePendingLock(acc, mid, kind, attemptId, { status: "broadcast", hash: hash }).then(function (u) {
        if (u && u.hash === hash) return u;
        if (n > 1) return attempt(n - 1);
        return null;
      }).catch(function () {
        if (n > 1) return attempt(n - 1);
        return null;
      });
    }
    return attempt(3);
  }
  function loadPendingLock(acc, mid, kind) {
    if (!acc || !mid) return Promise.resolve(null);
    var k = pendingKey(acc, mid, kind || "bet");
    return openLockDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction("pending", "readonly");
        var req = tx.objectStore("pending").get(k);
        req.onsuccess = function () {
          var v = req.result || null;
          if (v && v.attemptId) {
            // 若此前广播后写回哈希到 IDB 失败，从内存或独立哈希备份按 attemptId 自动修复并重落盘
            if (!v.hash) {
              var recovered = (pendingMem[k] && pendingMem[k].attemptId === v.attemptId && pendingMem[k].hash) || readHashMirror(v.attemptId);
              if (recovered) {
                v = Object.assign({}, v, { status: "broadcast", hash: recovered });
                updatePendingLock(acc, mid, kind, v.attemptId, { status: "broadcast", hash: recovered }).catch(function () {});
              } else if (v.status === "approving" && !v.approveHash) {
                var recApp = (pendingMem[k] && pendingMem[k].attemptId === v.attemptId && pendingMem[k].approveHash) || readApproveMirror(v.attemptId);
                if (recApp) {
                  v = Object.assign({}, v, { approveHash: recApp });
                  updatePendingLock(acc, mid, kind, v.attemptId, { approveHash: recApp }, "approving").catch(function () {});
                }
              }
            }
            pendingMem[k] = v;
            try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {}
            resolve(v);
          } else {
            // IndexedDB 为权威真源：若 IDB 成功读取且无记录，清理陈旧本地镜像
            delete pendingMem[k];
            try { localStorage.removeItem(k); } catch (e) {}
            resolve(null);
          }
        };
        req.onerror = function () { reject(req.error || new Error("读取防重锁失败")); };
        tx.onabort = function () { reject(tx.error || new Error("读取防重锁事务中断")); };
      });
    }).catch(function () {
      return getPending(acc, mid, kind);
    });
  }
  // 跨标签页原子互斥抢占防重锁：必须在广播交易前成功落盘，存储失败直接阻断发交易
  function acquirePendingLock(acc, mid, kind, rec) {
    var k = pendingKey(acc, mid, kind || "bet");
    var row = Object.assign({}, rec, { key: k });
    return openLockDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction("pending", "readwrite");
        var st = tx.objectStore("pending");
        var getReq = st.get(k);
        var conflict = false;
        getReq.onsuccess = function () {
          if (getReq.result && getReq.result.attemptId) {
            conflict = true;
            pendingMem[k] = getReq.result;
            return;
          }
          st.put(row);
        };
        tx.oncomplete = function () {
          if (conflict) {
            reject(new Error("检测到本盘口已有待确认交易（含其他标签页），已拦截重复提交"));
            return;
          }
          pendingMem[k] = row;
          try { localStorage.setItem(k, JSON.stringify(row)); } catch (e) {}
          resolve(row);
        };
        tx.onerror = function () { reject(new Error("防重锁写入失败，已停止下注以防重复扣款")); };
        tx.onabort = function () { reject(new Error("防重锁事务中断，已停止下注以防重复扣款")); };
      });
    });
  }
  // 仅当 attemptId 与预期状态（若指定）完全匹配时原子更新待确认记录，并刷新租约心跳 hbAt
  function updatePendingLock(acc, mid, kind, attemptId, patch, expectedStatus) {
    var k = pendingKey(acc, mid, kind || "bet");
    return openLockDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction("pending", "readwrite");
        var st = tx.objectStore("pending");
        var getReq = st.get(k);
        var updated = null;
        getReq.onsuccess = function () {
          var cur = getReq.result;
          if (!cur || cur.attemptId !== attemptId) return;
          if (expectedStatus && cur.status !== expectedStatus) return;
          updated = Object.assign({}, cur, patch, { hbAt: Date.now() });
          st.put(updated);
        };
        tx.oncomplete = function () {
          if (updated) {
            pendingMem[k] = updated;
            try { localStorage.setItem(k, JSON.stringify(updated)); } catch (e) {}
          }
          resolve(updated);
        };
        tx.onerror = function () { reject(tx.error || new Error("更新防重锁失败")); };
        tx.onabort = function () { reject(tx.error || new Error("更新防重锁事务中断")); };
      });
    });
  }
  // 仅当 attemptId、状态、交易哈希与租约过期条件在同一个 IDB readwrite 事务内全部严格匹配时原子清除防重锁
  function clearPendingLock(acc, mid, kind, attemptId, expectedHash, expectedStatus, minStaleMs) {
    var k = pendingKey(acc, mid, kind || "bet");
    return openLockDb().then(function (db) {
      return new Promise(function (resolve) {
        var tx = db.transaction("pending", "readwrite");
        var st = tx.objectStore("pending");
        var getReq = st.get(k);
        var cleared = false;
        getReq.onsuccess = function () {
          var cur = getReq.result;
          if (!cur) {
            cleared = true;
            return;
          }
          if (cur.attemptId !== attemptId) return;
          if (expectedStatus && cur.status !== expectedStatus) return;
          if (minStaleMs > 0 && Date.now() - Number(cur.hbAt || cur.at || 0) < minStaleMs) return;
          if (expectedHash) {
            // 若 cur.hash 已写入则严格比对；若因 IDB 瞬时写入失败导致 cur.hash 仍为空但 attemptId 唯一匹配，允许安全核销
            if (cur.hash && cur.hash.toLowerCase() !== String(expectedHash).toLowerCase()) return;
          } else if (cur.hash) {
            return;
          }
          st.delete(k);
          cleared = true;
        };
        tx.oncomplete = function () {
          if (cleared) {
            delete pendingMem[k];
            clearHashMirror(attemptId);
            clearApproveMirror(attemptId);
            try { localStorage.removeItem(k); } catch (e) {}
          }
          resolve(cleared);
        };
        tx.onerror = function () { resolve(false); };
        tx.onabort = function () { resolve(false); };
      });
    }).catch(function () {
      return false;
    });
  }
  function formatTitleHtml(str) {
    var safe = esc(str || "");
    return safe.replace(/(\d+月\d+日|\d{2}:\d{2}|\$[\d,]+(?:\.\d+)?|\d[\d,.]*\s*(?:DAI|AiLGNS|LGNS|USD|USDT|BTC|ETH|SOL)|池价|站上|突破|站稳)/g, '<span class="tm-nw">$1</span>');
  }
  function avoidMobileCbOverlap() {
    if (cbRaf) cancelAnimationFrame(cbRaf);
    cbRaf = requestAnimationFrame(function () {
      cbRaf = 0;
      var cb = document.querySelector(".cb");
      if (!cb) return;
      if (!document.body.classList.contains("page-topics") || window.innerWidth > 760) {
        cb.style.transform = "";
        return;
      }
      cb.style.transform = "";
      var cr = cb.getBoundingClientRect();
      if (!cr.width || !cr.height) return;
      var targets = document.querySelectorAll("#tm-root .tm-cd, #tm-root .tm-btn-yes, #tm-root .tm-btn-no, #tm-root .tm-btn-claim, #tm-root .tm-btn-refund");
      function hits(shiftY) {
        var top = cr.top + shiftY - 6;
        var bot = cr.bottom + shiftY + 6;
        var left = cr.left - 8;
        var right = cr.right + 8;
        for (var i = 0; i < targets.length; i++) {
          var r = targets[i].getBoundingClientRect();
          if (!r.width || !r.height) continue;
          if (r.right > left && r.left < right && r.bottom > top && r.top < bot) return r;
        }
        return null;
      }
      if (!hits(0)) return;
      var offsets = [-46, -64, -84, -104, -124, -148, -172];
      for (var j = 0; j < offsets.length; j++) {
        if (cr.top + offsets[j] > 120 && !hits(offsets[j])) {
          cb.style.transform = "translateY(" + offsets[j] + "px)";
          return;
        }
      }
      cb.style.transform = "translateY(-64px)";
    });
  }
  function bindCbListeners() {
    if (cbListenersBound) return;
    cbListenersBound = true;
    window.addEventListener("scroll", avoidMobileCbOverlap, { passive: true });
    window.addEventListener("resize", avoidMobileCbOverlap, { passive: true });
    window.addEventListener("storage", function (ev) {
      if (!ev || !ev.key || ev.key.indexOf("tm:pend:6714:") !== 0) return;
      if (!ev.newValue) {
        delete pendingMem[ev.key];
      } else {
        try { pendingMem[ev.key] = JSON.parse(ev.newValue); } catch (e) {}
      }
      if (sheetCtx) syncSheetPendingUi();
    });
  }
  function updatePosFailedIds(markets, failedList) {
    (markets || []).forEach(function (m) {
      if (m && m.me && !m.me.error) delete posFailedIds[m.id];
    });
    (failedList || []).forEach(function (id) {
      if (id) posFailedIds[id] = true;
    });
  }
  function posFailedCount() {
    return Object.keys(posFailedIds).length;
  }
  function recomputeMyCounts() {
    if (!state || !Array.isArray(state.markets)) return;
    if (!state.my) state.my = { count: 0, claimableCount: 0, scanNext: 0, scanComplete: true, posErrors: 0 };
    if (!account) {
      state.my.count = 0;
      state.my.claimableCount = 0;
      state.my.posErrors = 0;
      return;
    }
    var cnt = 0, clm = 0;
    for (var i = 0; i < state.markets.length; i++) {
      var me = state.markets[i].me;
      if (!me || me.error) continue;
      if (me.yes > 0 || me.no > 0) cnt += 1;
      if (me.claimable > 0 && !me.claimed) clm += 1;
    }
    state.my.count = cnt;
    state.my.claimableCount = clm;
    state.my.posErrors = posFailedCount();
  }
  function mergeMarkets(incoming, preserveCursor) {
    if (incoming && incoming.my) {
      updatePosFailedIds(incoming.markets, incoming.my.failedIds);
    }
    if (!state || !Array.isArray(state.markets)) {
      state = incoming;
      if (state.my && state.my.scanComplete && Number(state.my.scanNext || 0) === 0 && posFailedCount() === 0) {
        myScanReachedEnd = true;
      }
      recomputeMyCounts();
      return;
    }
    var byId = {};
    state.markets.forEach(function (x) { byId[x.id] = x; });
    (incoming.markets || []).forEach(function (x) { byId[x.id] = x; });
    var merged = Object.keys(byId).map(function (k) { return byId[k]; }).sort(function (a, b) { return b.id - a.id; });
    var prevCursor = Number(state.nextCursor || 0);
    var prevScanNext = state.my ? Number(state.my.scanNext || 0) : 0;
    var prevScanDone = state.my ? !!state.my.scanComplete : true;
    state = Object.assign({}, state, incoming, { markets: merged });
    if (preserveCursor && prevCursor > 0 && (state.nextCursor === 0 || prevCursor < state.nextCursor)) {
      state.nextCursor = prevCursor;
    }
    if (preserveCursor && state.my) {
      if (myScanReachedEnd && posFailedCount() === 0) {
        state.my.scanNext = 0;
        state.my.scanComplete = true;
      } else if (prevScanNext > 0 && (Number(state.my.scanNext || 0) === 0 || prevScanNext < Number(state.my.scanNext || 0))) {
        state.my.scanNext = prevScanNext;
        state.my.scanComplete = prevScanDone && posFailedCount() === 0;
      }
    }
    if (state.my && state.my.scanComplete && Number(state.my.scanNext || 0) === 0 && posFailedCount() === 0) {
      myScanReachedEnd = true;
    }
    recomputeMyCounts();
  }

  function shortAddr(a) {
    return a ? a.slice(0, 6) + "…" + a.slice(-4) : "";
  }

  function calcEstPayout(m, isYes, amt) {
    if (!(amt > 0)) return { payout: 0, profit: 0, mult: 0, fee: 0, oneSided: false };
    var newYes = m.yesPool + (isYes ? amt : 0);
    var newNo = m.noPool + (isYes ? 0 : amt);
    var newTotal = newYes + newNo;
    var winPool = isYes ? newYes : newNo;
    var losePool = isYes ? newNo : newYes;
    if (losePool <= 0) {
      return { payout: amt, profit: 0, mult: 1, fee: 0, oneSided: true };
    }
    var fee = Math.min(newTotal * 0.05, losePool);
    var dist = newTotal - fee;
    var payout = (amt / winPool) * dist;
    var profit = Math.max(0, payout - amt);
    var mult = amt > 0 ? payout / amt : 0;
    return { payout: payout, profit: profit, mult: mult, fee: fee, oneSided: false };
  }

  function marketAssetKind(m) {
    if (!m) return "other";
    var src = String(m.sourceUrl || "").toLowerCase();
    if (src.indexOf(AIL_PAIR_ADDR) >= 0) return "ailgns";
    if (src.indexOf(LGNS_PAIR_ADDR) >= 0) return "lgns";
    var t = String(m.title || "") + " " + String(m.titleEn || "");
    if (/\bAiLGNS\b/i.test(t)) return "ailgns";
    if (/(^|[^A-Za-z])LGNS\b/i.test(t)) return "lgns";
    return "other";
  }

  function filteredMarkets() {
    if (!state || !Array.isArray(state.markets)) return [];
    return state.markets.filter(function (m) {
      if (tokFilter !== "all" && m.sym !== tokFilter) return false;
      if (catFilter === "mine") return !!(account && m.me && (m.me.yes > 0 || m.me.no > 0));
      if (catFilter === "resolved") {
        return m.status === 1 || m.status === 2 || m.statusKey === "expired" || (m.status === 3 && Number(m.bettors || 0) > 0);
      }
      if (m.status !== 0 || m.statusKey === "expired") return false;
      var ak = marketAssetKind(m);
      if (catFilter === "ailgns") return ak === "ailgns";
      if (catFilter === "lgns") return ak === "lgns";
      return ak === "ailgns" || ak === "lgns";
    }).sort(function (a, b) {
      var ao = a.status === 0 && a.statusKey !== "expired" ? 0 : 1;
      var bo = b.status === 0 && b.statusKey !== "expired" ? 0 : 1;
      if (ao !== bo) return ao - bo;
      if (ao === 0) return (b.usdPool - a.usdPool) || (a.betCloseTime - b.betCloseTime) || (b.id - a.id);
      return (b.resolvedAt - a.resolvedAt) || (b.id - a.id);
    });
  }

  function renderHero() {
    var openCount = state ? state.openCount : 0;
    var totalUsd = state ? state.totalUsd : 0;
    // 严格由当前已连接账户统一驱动持仓状态，未连钱包绝不显示矛盾的待领角标
    var myCnt = account && state && state.my ? state.my.count : 0;
    var claimCnt = account && state && state.my ? state.my.claimableCount : 0;
    var hasClaim = !!(account && claimCnt > 0);
    var posSub = !account
      ? "连接查看持仓与领奖"
      : (hasClaim ? "参与 " + myCnt + " 场 · 待领 " + claimCnt : (myCnt > 0 ? "已参与 " + myCnt + " 场" : "暂无持仓 · 随时下注"));

    return '<header class="tm-hero">' +
      '<div class="tm-hero-cell">' +
        '<div class="tm-hero-top"><span class="tm-k">进行中盘口</span><button type="button" class="tm-rf-ic" data-tm-act="refresh" aria-label="刷新链上数据" title="刷新链上数据">↻</button></div>' +
        '<strong class="tm-v">' + openCount + ' <small>场</small></strong>' +
        '<span class="tm-sub">DAI / AiLGNS / LGNS</span>' +
      '</div>' +
      '<div class="tm-hero-cell tm-hero-main">' +
        '<span class="tm-k">链上总奖池</span>' +
        '<strong class="tm-v tm-v-big">' + (state ? fmtUsd(totalUsd) : "—") + '</strong>' +
        '<span class="tm-sub">同币结算 · 零滑点</span>' +
      '</div>' +
      '<a class="tm-hero-cell tm-hero-link" href="#/scan/address/' + CONTRACT + '">' +
        '<span class="tm-k tm-k-chain"><img class="tm-chain-ic" src="icons/tokens/chain-anubis.png" alt="Anubis" width="16" height="16">Anubis · 合约托管 ↗</span>' +
        '<strong class="tm-v tm-v-mono">' + shortAddr(CONTRACT) + '</strong>' +
        '<span class="tm-sub">抽水≤5% · 单边0%退</span>' +
      '</a>' +
      '<button type="button" class="tm-hero-cell tm-hero-btn' + (hasClaim ? " has-claim" : "") + '" data-tm-act="my">' +
        '<span class="tm-k">' + (account ? "我的持仓 · " + shortAddr(account) : "我的持仓") + '</span>' +
        '<strong class="tm-v">' + (account ? (hasClaim ? "待领 " + claimCnt + " 笔" : myCnt + " 场") : "连接钱包") + '</strong>' +
        '<span class="tm-sub">' + esc(posSub) + '</span>' +
      '</button>' +
    '</header>';
  }

  function renderFilters() {
    var row1 = CATS.map(function (c) {
      var on = catFilter === c[0] ? " on" : "";
      var badge = "";
      if (c[0] === "mine" && account && state && state.my && state.my.claimableCount > 0) {
        badge = '<i class="tm-dot">' + state.my.claimableCount + '</i>';
      }
      return '<button type="button" class="tm-pill' + on + '" data-tm-cat="' + c[0] + '">' + esc(c[1]) + badge + '</button>';
    }).join("");

    var toks = [
      ["all", "全币种", ""],
      ["DAI", "DAI", TOKENS.DAI.icon],
      ["AiLGNS", "AiLGNS", TOKENS.AiLGNS.icon],
      ["LGNS", "LGNS", TOKENS.LGNS.icon]
    ];
    var row2 = toks.map(function (t) {
      var on = tokFilter === t[0] ? " on" : "";
      var ic = t[2] ? '<img class="tm-tk-ic" src="' + t[2] + '" alt="" width="16" height="16">' : "";
      return '<button type="button" class="tm-pill tm-pill-tok' + on + '" data-tm-tok="' + t[0] + '">' + ic + '<span>' + esc(t[1]) + '</span></button>';
    }).join("");

    return '<section class="tm-filters" aria-label="盘口筛选">' +
      '<div class="tm-frow tm-frow-cat">' + row1 + '</div>' +
      '<div class="tm-frow tm-frow-tok">' + row2 + '</div>' +
    '</section>';
  }

  function renderCard(m) {
    var nowSec = Math.floor(Date.now() / 1000);
    var cdText = "";
    var cdCls = "";
    if (m.statusKey === "open") {
      cdText = "封盘 " + fmtLeft(m.betCloseTime - nowSec);
      if (m.betCloseTime - nowSec < 1800) cdCls = " hot";
    } else if (m.statusKey === "locked") {
      cdText = "待揭晓 " + fmtTimeBJ(m.resolveTime);
      cdCls = " lock";
    } else if (m.statusKey === "expired") {
      cdText = "超 24h · 可退款";
      cdCls = " warn";
    } else if (m.statusKey === "cancelled") {
      cdText = "已流局 · 0% 退";
      cdCls = " done";
    } else {
      cdText = "已揭晓 · " + (m.status === 1 ? m.yesLabel : m.noLabel) + "胜出";
      cdCls = " done";
    }

    var title = pickText(m, "title");
    var rule = pickText(m, "rule");
    var catName = CAT_NAME[m.cat] || "社区原生";
    var srcUrl = safeHref(m.sourceUrl);
    var isExt = srcUrl.indexOf("https://") === 0;
    var poolStr = fmtAmt(m.totalPool, m.sym) + " " + m.sym + (m.sym !== "DAI" && m.usdPool > 0 ? " ≈ " + fmtUsd(m.usdPool) : "");
    var yesPctN = Math.max(0, Math.min(100, Math.round(Number(m.yesPct || 0))));
    var noPctN = Math.max(0, Math.min(100, Math.round(Number(m.noPct || 0))));
    var bettorsN = Math.max(0, Math.floor(Number(m.bettors || 0)));

    var myRow = "";
    if (account && m.me && (m.me.yes > 0 || m.me.no > 0)) {
      var parts = [];
      if (m.me.yes > 0) parts.push(esc(m.yesLabel) + " " + fmtAmt(m.me.yes, m.sym) + " " + m.sym);
      if (m.me.no > 0) parts.push(esc(m.noLabel) + " " + fmtAmt(m.me.no, m.sym) + " " + m.sym);
      myRow = '<div class="tm-my-bar"><span>我的持仓：<b>' + parts.join(" · ") + '</b></span>' +
        (m.me.claimed ? '<em class="tm-tag-ok">已到账</em>' : (m.me.claimable > 0 ? '<em class="tm-tag-win">可领 ' + fmtAmt(m.me.claimable, m.sym) + " " + m.sym + '</em>' : "")) +
      '</div>';
    }

    var foot = "";
    if (m.statusKey === "open") {
      if (m.metaVerified !== true) {
        foot = '<footer class="tm-status-bar"><span>🛡️ 链上题面哈希核验中，暂不支持新下注</span></footer>';
      } else {
        var yesSub = m.yesMult > 0 ? m.yesMult.toFixed(2) + "x" : "开仓";
        var noSub = m.noMult > 0 ? m.noMult.toFixed(2) + "x" : "开仓";
        foot = '<footer class="tm-actions">' +
          '<button type="button" class="tm-btn-yes" data-tm-bet="' + m.id + '" data-tm-side="1"><b>' + esc(m.yesLabel) + '</b><span>' + yesSub + '</span></button>' +
          '<button type="button" class="tm-btn-no" data-tm-bet="' + m.id + '" data-tm-side="0"><b>' + esc(m.noLabel) + '</b><span>' + noSub + '</span></button>' +
        '</footer>';
      }
    } else if (m.statusKey === "locked") {
      foot = '<footer class="tm-status-bar"><span>⏳ 已封盘停注 · 北京时间 ' + fmtTimeBJ(m.resolveTime) + ' 自动核验揭晓</span></footer>';
    } else if (m.statusKey === "expired") {
      foot = '<footer class="tm-actions tm-actions-1">' +
        '<button type="button" class="tm-btn-refund" data-tm-refund="' + m.id + '">⏰ 超 24 小时未揭晓 · 免许可触发 100% 全额退款</button>' +
      '</footer>';
    } else {
      var winLabel = m.status === 1
        ? ("✅ 「" + esc(m.yesLabel) + "」胜出")
        : m.status === 2
          ? ("✅ 「" + esc(m.noLabel) + "」胜出")
          : "↩️ 流局取消（0% 费全额退本金）";
      var claimBtn = "";
      if (account && m.me && m.me.claimable > 0 && !m.me.claimed) {
        claimBtn = '<button type="button" class="tm-btn-claim" data-tm-claim="' + m.id + '">🎁 领取 ' + fmtAmt(m.me.claimable, m.sym) + " " + m.sym + '</button>';
      } else if (account && m.me && m.me.claimed) {
        claimBtn = '<span class="tm-claimed-pill">✓ 已到账钱包</span>';
      }
      foot = '<footer class="tm-resolved-bar">' +
        '<div class="tm-res-left"><b>' + winLabel + '</b><button type="button" class="tm-proof-btn" data-tm-proof="' + m.id + '">查看依据 ↗</button></div>' +
        claimBtn +
      '</footer>';
    }

    return '<article class="tm-card" data-tm-id="' + m.id + '">' +
      '<header class="tm-ch">' +
        '<div class="tm-ch-l">' +
          '<span class="tm-tok-badge">' +
            '<span class="tm-tok-wrap"><img class="tm-tok-img" src="' + esc(m.icon) + '" alt="' + esc(m.sym) + '" width="22" height="22"><img class="tm-tok-sub" src="icons/tokens/chain-anubis.png" alt="Anubis" width="11" height="11"></span>' +
            '<b>' + esc(m.sym) + '</b>' +
          '</span>' +
          '<span class="tm-cat">' + esc(catName) + '</span>' +
        '</div>' +
        '<span class="tm-cd' + cdCls + '" data-tm-cd="' + m.id + '" data-tm-close="' + m.betCloseTime + '" data-tm-st="' + m.statusKey + '">' + esc(cdText) + '</span>' +
      '</header>' +
      '<h3 class="tm-title">' + formatTitleHtml(title) + '</h3>' +
      '<div class="tm-prob">' +
        '<div class="tm-prob-nums">' +
          '<span class="tm-p-yes">' + esc(m.yesLabel) + ' <b>' + yesPctN + '%</b></span>' +
          '<span class="tm-p-no"><b>' + noPctN + '%</b> ' + esc(m.noLabel) + '</span>' +
        '</div>' +
        '<div class="tm-bar"><i style="width:' + yesPctN + '%"></i></div>' +
      '</div>' +
      '<div class="tm-meta">' +
        '<span>奖池 <b>' + esc(poolStr) + '</b></span>' +
        '<span>' + bettorsN + ' 笔参与</span>' +
        '<a class="tm-src" href="' + esc(srcUrl) + '"' + (isExt ? ' target="_blank" rel="noopener noreferrer"' : "") + '>' + esc(m.sourceLabel) + ' ↗</a>' +
      '</div>' +
      '<details class="tm-rule"><summary>规则 · 封盘 ' + fmtTimeBJ(m.betCloseTime) + ' · 揭晓 ' + fmtTimeBJ(m.resolveTime) + '</summary><p>' + esc(rule) + '</p></details>' +
      myRow +
      foot +
    '</article>';
  }

  function renderGrid() {
    var list = filteredMarkets();
    if (!state) {
      return '<section class="tm-empty"><p class="muted">正在从 Anubis 链读取实时盘口…</p></section>';
    }
    var scanMore = account && state.my && state.my.scanNext > 0
      ? '<button type="button" class="tm-more-btn" data-tm-act="scanmore"' + (loadingMore ? " disabled" : "") + '>' + (loadingMore ? "正在扫描更早持仓…" : "继续扫描更早历史持仓（至 #1）") + '</button>'
      : "";
    var moreBtn = state.nextCursor > 0
      ? '<button type="button" class="tm-more-btn" data-tm-act="more"' + (loadingMore ? " disabled" : "") + '>' + (loadingMore ? "加载更多中…" : "加载更多历史盘口") + '</button>'
      : "";
    var footerBtns = (moreBtn || scanMore) ? '<div class="tm-more-wrap">' + scanMore + moreBtn + '</div>' : "";
    if (!list.length) {
      var msg = catFilter === "mine"
        ? (account ? (state.my && !state.my.scanComplete ? "最近 200 场暂无持仓，可点下方继续扫描更早历史盘口。" : "当前钱包还没有参与任何热点盘口，点「进行中」挑一场试试吧。") : "连接钱包后即可查看你的持仓与待领奖金。")
        : "当前筛选下暂无盘口，24×7 盘口工厂每日自动上新 AiLGNS 与 LGNS 生态盘口。";
      return '<section class="tm-empty"><b>暂无匹配盘口</b><p class="muted">' + esc(msg) + '</p>' +
        (catFilter !== "all" || tokFilter !== "all" ? '<button type="button" class="tm-reset" data-tm-act="reset">查看全部盘口</button>' : "") +
      '</section>' + footerBtns;
    }
    var posWarn = (account && state.my && state.my.posErrors > 0 && catFilter === "mine")
      ? '<div class="tm-warn-bar">⚠️ 有 ' + state.my.posErrors + ' 场历史盘口链上持仓读取超时，数据可能不完整，请点右上角 ↻ 刷新补齐。</div>'
      : "";
    return posWarn + '<section class="tm-grid">' + list.map(renderCard).join("") + '</section>' + footerBtns;
  }

  function renderTrust() {
    return '<section class="tm-trust" aria-label="链上合约与安全规则">' +
      '<div class="tm-trust-row">' +
        '<div><b>🛡️ 100% 链上非托管合约（AilgnsTopicMarkets）</b><span>白名单写死 DAI / AiLGNS / LGNS 三币单币专场，无管理员提款函数，中奖自动推送或随时自助领取</span></div>' +
        '<a class="tm-trust-addr" href="#/scan/address/' + CONTRACT + '">' + shortAddr(CONTRACT) + ' ↗</a>' +
      '</div>' +
      '<div class="tm-trust-row">' +
        '<div><b>⚖️ 5% 封顶抽水 · 赢家永不倒亏 · 超时 24h 免许可退本金</b><span>手续费严格封顶不超过输家池；单边无人对赌、零外部玩家、流局或超时 24h 未揭晓均 0% 手续费全额退本金</span></div>' +
        '<a class="tm-trust-addr" href="#/scan/address/0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6">收款账本 ↗</a>' +
      '</div>' +
    '</section>';
  }

  function render() {
    if (!A.isCurrent(curRid)) return;
    var root = document.getElementById("tm-root");
    if (!root) return;
    root.innerHTML = renderHero() + renderFilters() + renderGrid() + renderTrust();
    avoidMobileCbOverlap();
  }

  function refreshSingleMarket(marketId) {
    if (!marketId) return Promise.resolve();
    var reqAcc = account;
    var q = "?id=" + encodeURIComponent(String(marketId)) + (reqAcc ? "&a=" + encodeURIComponent(reqAcc) : "");
    return fetch("/api/topics" + q, { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (d) {
        if (reqAcc !== account) return;
        if (!d || !d.market || !state || !Array.isArray(state.markets)) return;
        var found = false;
        state.markets = state.markets.map(function (x) {
          if (x.id === d.market.id) { found = true; return d.market; }
          return x;
        });
        if (!found) state.markets.unshift(d.market);
        recomputeMyCounts();
        render();
      }).catch(function () {});
  }

  function tickCountdowns() {
    var nowSec = Math.floor(Date.now() / 1000);
    var nodes = document.querySelectorAll("[data-tm-cd]");
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (el.getAttribute("data-tm-st") !== "open") continue;
      var closeAt = Number(el.getAttribute("data-tm-close") || 0);
      var diff = closeAt - nowSec;
      el.textContent = diff > 0 ? ("封盘 " + fmtLeft(diff)) : "已封盘 · 待揭晓";
      el.classList.toggle("hot", diff > 0 && diff < 1800);
    }
  }

  function fetchState(rid, forceFresh) {
    var reqAcc = account;
    var qs = [];
    if (reqAcc) qs.push("a=" + encodeURIComponent(reqAcc));
    if (forceFresh) qs.push("fresh=1");
    var url = "/api/topics" + (qs.length ? "?" + qs.join("&") : "");
    return fetch(url, { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    }).then(function (d) {
      if (!A.isCurrent(rid) || reqAcc !== account) return;
      if (d && Array.isArray(d.markets)) {
        mergeMarkets(d, true);
        render();
      }
    }).catch(function () {
      if (!A.isCurrent(rid) || reqAcc !== account) return;
      if (!state) {
        var root = document.getElementById("tm-root");
        if (root) root.innerHTML = '<section class="tm-empty"><b>暂时读不到盘口数据</b><p class="muted">请稍后点刷新重试</p><button type="button" class="tm-reset" data-tm-act="refresh">↻ 重试</button></section>';
      }
    });
  }

  function loadMoreHistory() {
    if (!state || !state.nextCursor || loadingMore) return;
    var reqAcc = account;
    var reqRid = curRid;
    loadingMore = true;
    render();
    var qs = ["cursor=" + encodeURIComponent(String(state.nextCursor))];
    if (reqAcc) qs.push("a=" + encodeURIComponent(reqAcc));
    fetch("/api/topics?" + qs.join("&"), { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    }).then(function (d) {
      loadingMore = false;
      if (!A.isCurrent(reqRid) || reqAcc !== account || !state || !d || !Array.isArray(d.markets)) return;
      var seen = {};
      state.markets.forEach(function (x) { seen[x.id] = 1; });
      d.markets.forEach(function (x) { if (!seen[x.id]) { state.markets.push(x); seen[x.id] = 1; } });
      state.nextCursor = Number(d.nextCursor || 0);
      recomputeMyCounts();
      render();
    }).catch(function () {
      loadingMore = false;
      if (A.isCurrent(reqRid) && reqAcc === account) render();
    });
  }

  function scanMorePositions() {
    if (!account || !state || !state.my || !state.my.scanNext || loadingMore) return;
    var reqAcc = account;
    var reqRid = curRid;
    loadingMore = true;
    render();
    fetch("/api/topics?a=" + encodeURIComponent(reqAcc) + "&myCursor=" + encodeURIComponent(String(state.my.scanNext)), { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (d) {
        loadingMore = false;
        if (!A.isCurrent(reqRid) || reqAcc !== account || !state || !d) return;
        if (Array.isArray(d.markets)) {
          var byId = {};
          state.markets.forEach(function (x) { byId[x.id] = x; });
          d.markets.forEach(function (x) { byId[x.id] = x; });
          state.markets = Object.keys(byId).map(function (k) { return byId[k]; }).sort(function (a, b) { return b.id - a.id; });
        }
        updatePosFailedIds(d.markets, d.failedIds);
        state.my.scanNext = Number(d.myScanNext || 0);
        state.my.scanComplete = !!d.myScanComplete && posFailedCount() === 0;
        if (state.my.scanComplete && state.my.scanNext === 0 && posFailedCount() === 0) {
          myScanReachedEnd = true;
        }
        recomputeMyCounts();
        render();
      }).catch(function () {
        loadingMore = false;
        if (A.isCurrent(reqRid) && reqAcc === account) render();
      });
  }

  function connectWallet() {
    return A.wallets.choose().then(function (p) {
      eth = p;
      return A.wallets.ask(eth, { method: "eth_requestAccounts" });
    }).then(function (accs) {
      var a = Array.isArray(accs) && accs[0] ? String(accs[0]).toLowerCase() : "";
      if (!/^0x[0-9a-f]{40}$/.test(a)) throw new Error("未获取到钱包地址");
      if (a !== account) {
        myScanReachedEnd = false;
        posFailedIds = {};
        if (state && Array.isArray(state.markets)) {
          state.markets.forEach(function (x) { delete x.me; });
        }
      }
      account = a;
      return fetchState(curRid, true).then(function () { return a; });
    });
  }

  function readTokenBalance(tokenAddr, userAddr) {
    var data = "0x70a08231" + padAddr(userAddr);
    return A.call(tokenAddr, data).then(function (res) {
      return res && res !== "0x" ? BigInt(res) : 0n;
    }).catch(function () { return 0n; });
  }

  function readAllowance(tokenAddr, userAddr) {
    var data = "0xdd62ed3e" + padAddr(userAddr) + padAddr(CONTRACT);
    return A.call(tokenAddr, data).then(function (res) {
      return res && res !== "0x" ? BigInt(res) : 0n;
    }).catch(function () { return 0n; });
  }

  function closeSheet() {
    if (txBusy) return;
    sheetCtx = null;
    var el = document.getElementById("tm-sheet-bg");
    if (el) el.remove();
  }

  function syncSheetPendingUi() {
    if (!sheetCtx) return;
    var pend = account ? getPending(account, sheetCtx.id) : null;
    var submitBtn = document.getElementById("tm-submit");
    var checkBtn = document.getElementById("tm-check-pend");
    var inp = document.getElementById("tm-amt");
    var sws = document.querySelectorAll("[data-tm-sw], [data-tm-q], [data-tm-max]");
    if (pend) {
      if (submitBtn) { submitBtn.style.display = "none"; submitBtn.disabled = true; }
      if (checkBtn) { checkBtn.style.display = "block"; checkBtn.disabled = txBusy; }
      if (inp) inp.disabled = true;
      for (var i = 0; i < sws.length; i++) sws[i].disabled = true;
    } else {
      if (submitBtn) { submitBtn.style.display = "block"; submitBtn.disabled = txBusy; }
      if (checkBtn) { checkBtn.style.display = "none"; }
      if (inp) inp.disabled = txBusy;
      for (var j = 0; j < sws.length; j++) sws[j].disabled = txBusy;
    }
  }

  function updateSheetCalc() {
    if (!sheetCtx) return;
    var m = findMarket(sheetCtx.id);
    var ts = tokenSpecOf(m);
    if (!m || !ts) return;
    var inp = document.getElementById("tm-amt");
    var calcBox = document.getElementById("tm-calc");
    var btn = document.getElementById("tm-submit");
    if (!inp || !calcBox || !btn) return;

    var raw = String(inp.value || "").trim();
    var amtWei = parseUnitsStrict(raw, ts.dec);
    var amt = amtWei ? fromUnitsNum(amtWei, ts.dec) : 0;
    var sideLabel = sheetCtx.isYes ? m.yesLabel : m.noLabel;

    if (!amtWei && raw !== "") {
      calcBox.innerHTML =
        '<div class="tm-calc-r"><span>输入格式提示</span><b class="tm-calc-warn">请仅输入纯数字与小数点（不支持逗号）</b></div>' +
        '<div class="tm-calc-r"><span>下注区间</span><b>' + ts.minStr + ' ～ ' + ts.max.toLocaleString("en-US") + ' ' + m.sym + '</b></div>';
    } else if (!amtWei) {
      calcBox.innerHTML =
        '<div class="tm-calc-r"><span>下注区间</span><b>' + ts.minStr + ' ～ ' + ts.max.toLocaleString("en-US") + ' ' + m.sym + '</b></div>' +
        '<div class="tm-calc-r"><span>规则保障</span><b>赢时按同侧份额分 95% 总池 · 单边/流局 0% 费全退</b></div>';
    } else {
      var est = calcEstPayout(m, sheetCtx.isYes, amt);
      if (est.oneSided) {
        calcBox.innerHTML =
          '<div class="tm-calc-r"><span>当前对侧暂无资金</span><b>你是抢先开仓 · 若截止仍单边 0% 费全退</b></div>' +
          '<div class="tm-calc-r"><span>下注方向</span><b>「' + esc(sideLabel) + '」 ' + fmtAmt(amt, m.sym) + ' ' + m.sym + '</b></div>';
      } else {
        calcBox.innerHTML =
          '<div class="tm-calc-r"><span>若「' + esc(sideLabel) + '」胜出预计到手</span><b class="tm-calc-hi">' + fmtAmt(est.payout, m.sym) + ' ' + m.sym + '（' + est.mult.toFixed(2) + 'x）</b></div>' +
          '<div class="tm-calc-r"><span>预计净赚（已扣 5% 封顶抽水）</span><b class="tm-calc-up">+' + fmtAmt(est.profit, m.sym) + ' ' + m.sym + '</b></div>';
      }
    }

    if (!txBusy) {
      if (!account) {
        btn.textContent = "连接钱包并下注";
      } else {
        btn.textContent = "授权并下注「" + sideLabel + "」" + (amtWei ? " " + formatUnitsExact(amtWei, ts.dec) + " " + m.sym : "");
      }
    }
    var qbtns = document.querySelectorAll("[data-tm-q]");
    for (var qi = 0; qi < qbtns.length; qi++) {
      qbtns[qi].classList.toggle("on", String(qbtns[qi].getAttribute("data-tm-q")) === raw);
    }
    syncSheetPendingUi();
  }

  function openBetSheet(marketId, isYes) {
    if (txBusy) return;
    var m = findMarket(marketId);
    var ts = tokenSpecOf(m);
    if (!m || !ts || m.statusKey !== "open" || m.metaVerified !== true) return;
    closeSheet();
    sheetCtx = { id: marketId, isYes: !!isYes, balWei: 0n };

    var bg = document.createElement("div");
    bg.id = "tm-sheet-bg";
    bg.className = "modal tm-sheet-bg";
    var quickHtml = ts.quick.map(function (v) {
      return '<button type="button" class="tm-qbtn" data-tm-q="' + v + '">' + v + '</button>';
    }).join("");

    bg.innerHTML =
      '<div class="tm-sheet" role="dialog" aria-modal="true" aria-label="链上下注">' +
        '<div class="tm-handle" aria-hidden="true"></div>' +
        '<div class="tm-sh-head">' +
          '<div class="tm-sh-tok"><img src="' + esc(ts.icon) + '" alt="" width="24" height="24"><span>' + esc(m.sym) + ' 单币专场</span></div>' +
          '<button type="button" class="tm-sh-x" data-tm-close aria-label="关闭">×</button>' +
        '</div>' +
        '<h3 class="tm-sh-title">' + esc(pickText(m, "title")) + '</h3>' +
        '<div class="tm-side-sw">' +
          '<button type="button" class="tm-side-b yes' + (sheetCtx.isYes ? " on" : "") + '" data-tm-sw="1">' + esc(m.yesLabel) + ' · ' + m.yesPct + '%</button>' +
          '<button type="button" class="tm-side-b no' + (!sheetCtx.isYes ? " on" : "") + '" data-tm-sw="0">' + esc(m.noLabel) + ' · ' + m.noPct + '%</button>' +
        '</div>' +
        '<div class="tm-amt-wrap">' +
          '<div class="tm-amt-top"><span>下注金额（' + esc(m.sym) + '）</span><span id="tm-bal" class="muted">' + (account ? "余额读取中…" : "未连接钱包") + '</span></div>' +
          '<div class="tm-amt-box">' +
            '<input id="tm-amt" type="text" inputmode="decimal" autocomplete="off" placeholder="' + ts.minStr + ' ～ ' + ts.maxStr + '" value="' + ts.quick[1] + '">' +
            '<span class="tm-amt-sym">' + esc(m.sym) + '</span>' +
            '<button type="button" class="tm-max-btn" data-tm-max>最大</button>' +
          '</div>' +
          '<div class="tm-qrow">' + quickHtml + '</div>' +
        '</div>' +
        '<div class="tm-calc" id="tm-calc"></div>' +
        '<p class="tm-st" id="tm-st"></p>' +
        '<button type="button" class="tm-check-pend" id="tm-check-pend" data-tm-check-pend style="display:none">🔍 核对待确认交易状态（仅查询，不发新交易）</button>' +
        '<button type="button" class="tm-submit" id="tm-submit">授权并下注</button>' +
        '<p class="tm-note">首次或额度不足时需钱包确认 2 次（精准额度授权 + 链上下注）；Anubis 链 Gas 极低，DAI 场会自动保留 0.05 DAI 作手续费。</p>' +
      '</div>';

    document.body.appendChild(bg);
    updateSheetCalc();

    if (account) {
      var openAcc = account;
      loadPendingLock(openAcc, marketId, "bet").then(function (pend) {
        if (!sheetCtx || sheetCtx.id !== marketId || openAcc !== account || !pend) return;
        if (pend.hash) {
          setSheetStatus("⏳ 检测到本盘口存在待确认下注交易（" + shortAddr(pend.hash) + "），已跨标签页锁定下注按钮，请点击下方按钮只读核对链上状态。");
        } else if (pend.status === "approving") {
          setSheetStatus("⏳ 检测到本盘口存在待确认授权交易" + (pend.approveHash ? "（" + shortAddr(pend.approveHash) + "）" : "") + "，已跨标签页锁定下注按钮，请点击下方按钮只读核对授权状态。");
        } else if (pend.status === "preparing") {
          setSheetStatus("⏳ 检测到本盘口存在准备中记录，已跨标签页锁定下注按钮；若原标签页已关闭，可点击下方按钮核对清理。");
        } else {
          setSheetStatus("⏳ 检测到本盘口存在已提交待确认交易，已跨标签页锁定下注按钮，请点击下方按钮只读核对链上状态。");
        }
        syncSheetPendingUi();
      });
      readTokenBalance(ts.addr, openAcc).then(function (bal) {
        if (!sheetCtx || sheetCtx.id !== marketId || openAcc !== account) return;
        sheetCtx.balWei = bal;
        var bEl = document.getElementById("tm-bal");
        if (bEl) bEl.textContent = "可用余额：" + fmtAmt(fromUnitsNum(bal, ts.dec), m.sym) + " " + m.sym;
      });
    }
  }

  function openProofSheet(marketId) {
    if (txBusy) return;
    var m = findMarket(marketId);
    if (!m) return;
    closeSheet();
    var p = m.proof || {};
    var bg = document.createElement("div");
    bg.id = "tm-sheet-bg";
    bg.className = "modal tm-sheet-bg";
    var outcomeTxt = m.status === 1 ? ("「" + m.yesLabel + "」胜出") : m.status === 2 ? ("「" + m.noLabel + "」胜出") : "流局取消（0% 费全额退款）";
    var proofUrl = safeHref(p.sourceUrl || m.sourceUrl);
    var isExt = proofUrl.indexOf("https://") === 0;
    bg.innerHTML =
      '<div class="tm-sheet" role="dialog" aria-modal="true" aria-label="链上结算依据">' +
        '<div class="tm-handle" aria-hidden="true"></div>' +
        '<div class="tm-sh-head">' +
          '<div class="tm-sh-tok"><span>🔎 链上客观结算依据</span></div>' +
          '<button type="button" class="tm-sh-x" data-tm-close aria-label="关闭">×</button>' +
        '</div>' +
        '<h3 class="tm-sh-title">' + esc(pickText(m, "title")) + '</h3>' +
        '<div class="tm-proof-box">' +
          '<div class="tm-calc-r"><span>最终结果</span><b>' + esc(outcomeTxt) + '</b></div>' +
          (m.proofVerified && p.actualValue ? '<div class="tm-calc-r"><span>核验实测值</span><b>' + esc(p.actualValue) + '</b></div>' : '') +
          '<div class="tm-calc-r"><span>揭晓时间</span><b>' + fmtTimeBJ(m.resolvedAt || m.resolveTime) + '（北京时间）</b></div>' +
          '<div class="tm-calc-r"><span>奖池分配</span><b>可分 ' + fmtAmt(m.distributable, m.sym) + ' ' + m.sym + ' · 抽水 ' + fmtAmt(m.feeCollected, m.sym) + ' ' + m.sym + '</b></div>' +
          (m.proofVerified && p.summary ? '<p class="tm-proof-sum">' + esc(p.summary) + '</p>' : '<p class="tm-proof-sum">该盘口已由链上合约完成结算（点击下方按钮可直接核验链上交易与哈希）。</p>') +
          '<div class="tm-proof-links">' +
            '<a href="' + esc(proofUrl) + '"' + (isExt ? ' target="_blank" rel="noopener noreferrer"' : "") + '>查看原始数据源 ↗</a>' +
            (p.txHash ? '<a href="#/scan/tx/' + esc(p.txHash) + '">查看链上揭晓交易 ↗</a>' : '<a href="#/scan/address/' + CONTRACT + '">查看合约账本 ↗</a>') +
          '</div>' +
          '<p class="tm-hash">链上 proofHash：<span>' + esc(m.proofHash) + '</span></p>' +
        '</div>' +
      '</div>';
    document.body.appendChild(bg);
  }

  function setSheetStatus(msg, isErr) {
    var el = document.getElementById("tm-st");
    if (!el) return;
    el.textContent = msg || "";
    el.className = "tm-st" + (isErr ? " err" : msg ? " ok" : "");
  }

  // 独立只读核对函数：永远不发新交易。仅当原交易哈希回执严格匹配 transactionHash 且 status 为 0x1 / 0x0 时自动解锁；
  // 绝不凭持仓增量、nonce 变化或空回执提前解除防重锁，防止并发下注或钱包加速交易误判！
  function checkPendingTx() {
    if (!sheetCtx || txBusy || !account) return;
    var mid = sheetCtx.id;
    var chkAcc = account;
    txBusy = true;
    syncSheetPendingUi();
    setSheetStatus("正在向 Anubis 链只读核对原交易回执…");

    loadPendingLock(chkAcc, mid, "bet").then(function (pend) {
      if (!pend) {
        txBusy = false;
        syncSheetPendingUi();
        return;
      }
      if (!pend.hash) {
        // 授权阶段（已唤起授权 eth_sendTransaction，尚未发送下注交易）：
        // 严禁仅凭租约过期清理无 approveHash 记录（防止原标签页后台挂起时广播授权造成重复授权/残留额度）；
        // 仅当存在合法 approveHash 且链上回执严格确认终态（0x1 / 0x0）且未抢占活跃原标签页时才解除。
        if (pend.status === "approving") {
          if (pend.approveHash && isTxHash(pend.approveHash) && pend.token) {
            return A.rpc("eth_getTransactionReceipt", [pend.approveHash]).then(function (rcApp) {
              var stApp = receiptStatusOf(rcApp, pend.approveHash, pend.token);
              if (stApp === 1 || stApp === 0) {
                var appAge = Date.now() - Number(pend.hbAt || pend.at || 0);
                var otherLiveTab = !!(pend.ownerTab && pend.ownerTab !== TAB_ID && appAge < STALE_LEASE_MS);
                if (otherLiveTab) {
                  txBusy = false;
                  syncSheetPendingUi();
                  setSheetStatus(
                    (stApp === 1 ? "✅ 原授权交易已在链上确认，原标签页正在自动继续下注流程，请切回原标签页完成（或约 " : "原授权交易已在链上回滚，原标签页正在清理状态，请切回原标签页或约 ") +
                    Math.max(1, Math.ceil((STALE_LEASE_MS - appAge) / 1000)) + " 秒后再由此页接管解锁。",
                    stApp !== 1
                  );
                  return;
                }
                var reqStale = (pend.ownerTab && pend.ownerTab !== TAB_ID) ? STALE_LEASE_MS : 0;
                return clearPendingLock(chkAcc, mid, "bet", pend.attemptId, "", "approving", reqStale).then(function (ok) {
                  txBusy = false;
                  syncSheetPendingUi();
                  if (!ok) {
                    setSheetStatus("授权交易已出结果，但防重锁状态正在被原标签页更新，请稍后再核对。", true);
                    return;
                  }
                  setSheetStatus(stApp === 1 ? "✅ 原授权交易已在链上确认（未发出下注），防重锁已解除，现在可直接下注。" : "原授权交易已在链上回滚，防重锁已解除，现在可以重新操作。", stApp !== 1);
                  updateSheetCalc();
                });
              }
              txBusy = false;
              syncSheetPendingUi();
              setSheetStatus("⏳ 原授权交易（" + shortAddr(pend.approveHash) + "）仍在等待链上打包，防重锁已保持，请稍后再核对。", true);
            });
          }
          txBusy = false;
          syncSheetPendingUi();
          setSheetStatus("⏳ 上一笔授权提交尚未收到钱包返回有效哈希，为防止重复授权与残留额度已保持防重锁，请先在原标签页或链上账本核对授权状态。", true);
          return;
        }
        // 准备阶段（尚未调用授权/下注 eth_sendTransaction）：必须在同一 IDB 事务内校验仍为 preparing 且心跳租约已过期（>=30s），杜绝误删另一活跃标签页的锁
        if (pend.status === "preparing") {
          var prepAge = Date.now() - Number(pend.hbAt || pend.at || 0);
          if (prepAge < STALE_LEASE_MS) {
            txBusy = false;
            syncSheetPendingUi();
            setSheetStatus("⏳ 另一标签页正在准备提交本盘口下注，请先在原标签页完成，或约 " + Math.max(1, Math.ceil((STALE_LEASE_MS - prepAge) / 1000)) + " 秒后再核对。", true);
            return;
          }
          return clearPendingLock(chkAcc, mid, "bet", pend.attemptId, "", "preparing", STALE_LEASE_MS).then(function (ok) {
            txBusy = false;
            syncSheetPendingUi();
            setSheetStatus(ok ? "已清理超时的准备中记录，现在可以重新下注。" : "检测到锁状态已推进或正在活跃中，为防重复扣款未清理。", true);
            if (ok) updateSheetCalc();
          });
        }
        txBusy = false;
        syncSheetPendingUi();
        setSheetStatus("⏳ 上一笔提交尚未收到钱包返回交易哈希，为防止重复扣款已保持防重锁，请先前往链上账本核对记录。", true);
        return;
      }
      return A.rpc("eth_getTransactionReceipt", [pend.hash]).then(function (rc) {
        var st = receiptStatusOf(rc, pend.hash, CONTRACT);
        if (st === 1) {
          return clearPendingLock(chkAcc, mid, "bet", pend.attemptId, pend.hash, "", 0).then(function (ok) {
            txBusy = false;
            if (!ok) {
              syncSheetPendingUi();
              setSheetStatus("原交易已确认，但本地锁更新失败，请刷新页面后重试。", true);
              return;
            }
            setSheetStatus("✅ 原交易已链上成功确认！正在刷新赔率与持仓…");
            return Promise.all([refreshSingleMarket(mid), fetchState(curRid, true)]).then(function () {
              setTimeout(function () { closeSheet(); }, 1200);
            });
          });
        }
        if (st === 0) {
          return clearPendingLock(chkAcc, mid, "bet", pend.attemptId, pend.hash, "", 0).then(function (ok) {
            txBusy = false;
            if (!ok) {
              syncSheetPendingUi();
              setSheetStatus("原交易已回滚，但本地锁更新失败，请刷新页面后重试。", true);
              return;
            }
            setSheetStatus("原交易已确认在链上回滚（未扣款），防重锁已解除，现在可以重新下注。", true);
            updateSheetCalc();
          });
        }
        txBusy = false;
        syncSheetPendingUi();
        setSheetStatus("⏳ 暂未查到原交易确认回执（" + shortAddr(pend.hash) + "），防重锁已保持（切勿重复下注），请稍后再次点此按钮核对。", true);
      });
    }).catch(function () {
      txBusy = false;
      syncSheetPendingUi();
      setSheetStatus("暂时无法完成链上只读核对，防重锁已保持，请稍后重试（不会重复发交易）。", true);
    });
  }

  function submitBet() {
    if (!sheetCtx || txBusy) return;
    var m = findMarket(sheetCtx.id);
    var ts = tokenSpecOf(m);
    if (!m || !ts || m.metaVerified !== true) return;

    if (!account) {
      txBusy = true;
      setSheetStatus("请在钱包确认连接…");
      connectWallet().then(function () {
        txBusy = false;
        setSheetStatus("钱包已连接，读取余额中…");
        return readTokenBalance(ts.addr, account).then(function (bal) {
          if (!sheetCtx) return;
          sheetCtx.balWei = bal;
          var bEl = document.getElementById("tm-bal");
          if (bEl) bEl.textContent = "可用余额：" + fmtAmt(fromUnitsNum(bal, ts.dec), m.sym) + " " + m.sym;
          setSheetStatus("");
          updateSheetCalc();
        });
      }).catch(function (e) {
        txBusy = false;
        setSheetStatus(A.wallet.error(e), true);
      });
      return;
    }

    var inp = document.getElementById("tm-amt");
    var rawVal = inp ? inp.value : "";
    var amtWei = parseUnitsStrict(rawVal, ts.dec);
    var minWei = parseUnitsStrict(ts.minStr, ts.dec);
    var maxWei = parseUnitsStrict(ts.maxStr, ts.dec);
    if (!amtWei || !minWei || !maxWei || amtWei < minWei || amtWei > maxWei) {
      setSheetStatus("请输入有效纯数字金额（范围 " + ts.minStr + " ～ " + ts.maxStr + " " + m.sym + "，不支持逗号）", true);
      return;
    }
    if (Math.floor(Date.now() / 1000) >= m.betCloseTime) {
      setSheetStatus("本盘口已到封盘截止时间，无法继续下注", true);
      return;
    }

    // 在置位 txBusy 之前同步编码 calldata，防止非法参数同步抛错卡死按钮
    var betData = "";
    try {
      betData = "0x8decaec0" + pad64(m.id) + pad64(sheetCtx.isYes ? 1 : 0) + pad64(amtWei);
    } catch (encErr) {
      setSheetStatus("盘口参数异常，请刷新页面后重试", true);
      return;
    }

    // 冻结不可变交易快照 + 唯一 attemptId：钱包提示与链上提交全部使用 BigInt 精确金额
    var snap = {
      attemptId: newAttemptId(),
      id: m.id,
      isYes: !!sheetCtx.isYes,
      amtWei: amtWei,
      amtDisp: formatUnitsExact(amtWei, ts.dec),
      sym: m.sym,
      dec: ts.dec,
      token: ts.addr,
      account: account,
      betCloseTime: m.betCloseTime
    };

    txBusy = true;
    var btn = document.getElementById("tm-submit");
    if (btn) btn.disabled = true;
    if (inp) inp.disabled = true;
    setSheetStatus("正在写入跨标签页防重锁并核对余额…");

    var lockAcquired = false;
    var lockStatus = "";
    var approveSent = false;
    var approveHash = "";
    var betSent = false;
    var broadcastHash = "";
    var hbTimer = 0;
    var provWatch = null;
    var envMutated = false;
    function onProvMutated() { envMutated = true; }
    function watchProv(p) {
      if (!p || provWatch === p || typeof p.on !== "function") return;
      provWatch = p;
      try {
        p.on("chainChanged", onProvMutated);
        p.on("accountsChanged", onProvMutated);
      } catch (e) {}
    }
    function unwatchProv() {
      if (provWatch && typeof provWatch.removeListener === "function") {
        try {
          provWatch.removeListener("chainChanged", onProvMutated);
          provWatch.removeListener("accountsChanged", onProvMutated);
        } catch (e) {}
      }
      provWatch = null;
    }
    function assertWalletReady(prov, errPrefix) {
      if (envMutated) {
        return Promise.reject(new Error(errPrefix + "期间钱包网络或账户发生变化，已中止交易，请重新核对后再试"));
      }
      return Promise.all([
        A.wallets.ask(prov, { method: "eth_chainId" }),
        A.wallets.ask(prov, { method: "eth_accounts" })
      ]).then(function (arr) {
        if (envMutated) {
          throw new Error(errPrefix + "期间钱包网络或账户发生变化，已中止交易，请重新核对后再试");
        }
        var cid = String(arr[0] || "").toLowerCase();
        if (cid !== "0x1a3a" && Number(cid) !== 6714) {
          throw new Error("钱包当前网络不是 Anubis 主网（6714），请切回后重试");
        }
        var curAcc = Array.isArray(arr[1]) && arr[1][0] ? String(arr[1][0]).toLowerCase() : "";
        if (curAcc !== snap.account) {
          throw new Error("检测到钱包账户已切换或未授权，请关闭窗口重新核对后再下注");
        }
        return prov;
      });
    }
    function stopHb() {
      if (hbTimer) { clearInterval(hbTimer); hbTimer = 0; }
      unwatchProv();
    }

    // 第一项异步操作即原子占位（preparing + 心跳租约），完整覆盖授权、预演、下注与回执全生命周期，彻底杜绝双标签页并发授权/重复下注
    acquirePendingLock(snap.account, snap.id, "bet", {
      attemptId: snap.attemptId,
      status: "preparing",
      ownerTab: TAB_ID,
      hbAt: Date.now(),
      token: snap.token,
      approveHash: "",
      hash: "",
      side: snap.isYes,
      amtWei: snap.amtWei.toString(),
      amtDisp: snap.amtDisp,
      sym: snap.sym,
      calldata: betData,
      at: Date.now()
    }).then(function () {
      lockAcquired = true;
      lockStatus = "preparing";
      hbTimer = setInterval(function () {
        if (lockStatus === "preparing" || lockStatus === "approving") {
          updatePendingLock(snap.account, snap.id, "bet", snap.attemptId, { hbAt: Date.now() }, lockStatus).catch(function () {});
        }
      }, 5000);
      return eth ? Promise.resolve(eth) : A.wallets.choose().then(function (prov) { eth = prov; return prov; });
    }).then(function (prov) {
      return A.wallet.switchChain(prov).then(function () {
        watchProv(prov);
        return assertWalletReady(prov, "连接网络");
      });
    }).then(function (prov) {
      return Promise.all([readTokenBalance(snap.token, snap.account), readAllowance(snap.token, snap.account)]).then(function (arr) {
        var bal = arr[0], allow = arr[1];
        if (bal < snap.amtWei) {
          throw new Error(snap.sym + " 余额不足（当前 " + fmtAmt(fromUnitsNum(bal, snap.dec), snap.sym) + " " + snap.sym + "）");
        }
        if (snap.sym === "DAI" && bal - snap.amtWei < 50000000000000000n) {
          throw new Error("请至少预留 0.05 DAI 作为 Anubis 链 Gas 费");
        }
        if (allow >= snap.amtWei) return prov;
        // 先原子推进为 approving，再在最后一次异步写入完成后立即复核 chainId=0x1a3a 与账户，并在请求中显式绑定 chainId: "0x1a3a"
        return updatePendingLock(snap.account, snap.id, "bet", snap.attemptId, { status: "approving", approveHash: "" }, "preparing").then(function (updApp) {
          if (!updApp) throw new Error("防重锁状态校验失败，已停止授权以防并发冲突");
          lockStatus = "approving";
          return assertWalletReady(prov, "准备授权");
        }).then(function () {
          approveSent = true;
          setSheetStatus("第 1/2 步：请在钱包确认精准授权 " + snap.amtDisp + " " + snap.sym + "…");
          var appData = "0x095ea7b3" + padAddr(CONTRACT) + pad64(snap.amtWei);
          return A.wallets.ask(prov, {
            method: "eth_sendTransaction",
            params: [{ chainId: "0x1a3a", from: snap.account, to: snap.token, data: appData }]
          }).then(function (h1) {
            var hs1 = String(h1 || "");
            if (!isTxHash(hs1)) {
              throw new Error("钱包返回的授权交易哈希格式异常，已保持防重锁，请先核对链上账本");
            }
            approveHash = hs1;
            return persistApproveHashWithRetry(snap.account, snap.id, "bet", snap.attemptId, approveHash).then(function (savedApp) {
              if (!savedApp) {
                throw new Error("授权交易已广播（" + approveHash + "），但本地锁写入失败，已停止继续下注，请保留此哈希并点核对按钮同步状态");
              }
              setSheetStatus("授权交易已发出（" + shortAddr(approveHash) + "），等待链上确认…");
              return A.wallet.waitReceipt(approveHash).then(function () {
                return A.rpc("eth_getTransactionReceipt", [approveHash]).then(function (rc1) {
                  var st1 = receiptStatusOf(rc1, approveHash, snap.token);
                  if (st1 === 0) {
                    return updatePendingLock(snap.account, snap.id, "bet", snap.attemptId, { status: "preparing", approveHash: "" }, "approving").then(function (backFail) {
                      if (backFail) {
                        lockStatus = "preparing";
                        approveSent = false;
                        approveHash = "";
                        clearApproveMirror(snap.attemptId);
                      }
                      throw new Error("授权交易在链上回滚失败，请重试");
                    });
                  }
                  if (st1 !== 1) throw new Error("授权交易暂未确认上链，已保持防重锁，请点上方核对按钮查询");
                  return updatePendingLock(snap.account, snap.id, "bet", snap.attemptId, { status: "preparing", approveHash: "" }, "approving").then(function (backOk) {
                    if (!backOk) throw new Error("防重锁状态校验失败，已停止继续下注");
                    lockStatus = "preparing";
                    approveSent = false;
                    approveHash = "";
                    clearApproveMirror(snap.attemptId);
                    return prov;
                  });
                });
              });
            });
          });
        });
      });
    }).then(function (prov) {
      setSheetStatus("正在复核链 ID、账户与链上预演…");
      return A.rpc("eth_call", [{ from: snap.account, to: CONTRACT, data: betData }, "latest"]).then(function () {
        return updatePendingLock(snap.account, snap.id, "bet", snap.attemptId, { status: "submitting" }, "preparing");
      }).then(function (upd) {
        if (!upd) throw new Error("防重锁状态校验失败，已停止下注以防重复扣款");
        lockStatus = "submitting";
        // 在最后一次异步操作（IDB 锁推进）完成后立即复核 chainId=0x1a3a 与账户，杜绝异步窗口切链
        return assertWalletReady(prov, "准备下注");
      }).then(function () {
        if (hbTimer) { clearInterval(hbTimer); hbTimer = 0; }
        betSent = true;
        setSheetStatus("请在钱包确认链上下注（" + snap.amtDisp + " " + snap.sym + "）…");
        return A.wallets.ask(prov, {
          method: "eth_sendTransaction",
          params: [{ chainId: "0x1a3a", from: snap.account, to: CONTRACT, data: betData }]
        });
      });
    }).then(function (h2) {
      var hs2 = String(h2 || "");
      if (!isTxHash(hs2)) {
        throw new Error("钱包返回的下注交易哈希格式异常，为防止重复扣款已保持防重锁，请前往链上账本核对");
      }
      broadcastHash = hs2;
      lockStatus = "broadcast";
      return persistHashWithRetry(snap.account, snap.id, "bet", snap.attemptId, broadcastHash).then(function (savedBet) {
        if (!savedBet) {
          setSheetStatus("下注交易已广播（" + broadcastHash + "），本地锁写回受限，请保留此哈希等待链上确认…");
        } else {
          setSheetStatus("下注交易已广播（" + shortAddr(broadcastHash) + "），等待链上打包…");
        }
        return A.wallet.waitReceipt(broadcastHash).then(function () {
          return A.rpc("eth_getTransactionReceipt", [broadcastHash]);
        });
      });
    }).then(function (rc) {
      stopHb();
      var st = receiptStatusOf(rc, broadcastHash, CONTRACT);
      if (st === 1) {
        return clearPendingLock(snap.account, snap.id, "bet", snap.attemptId, broadcastHash, "", 0).then(function (ok) {
          txBusy = false;
          setSheetStatus(ok ? "✅ 下注成功！链上已确认，正在刷新赔率…" : "✅ 下注已链上确认，本地防重锁清除失败，请刷新页面同步状态。", !ok);
          return Promise.all([refreshSingleMarket(snap.id), fetchState(curRid, true)]).then(function () {
            if (ok) setTimeout(function () { closeSheet(); }, 1200);
          });
        });
      }
      if (st === 0) {
        return clearPendingLock(snap.account, snap.id, "bet", snap.attemptId, broadcastHash, "", 0).then(function (ok) {
          txBusy = false;
          syncSheetPendingUi();
          setSheetStatus(ok ? "下注交易已被链上回滚（未扣款），防重锁已解除，可检查盘口后重试。" : "下注交易已链上回滚，但本地锁清除失败，请刷新页面后点核对按钮解除。", true);
        });
      }
      txBusy = false;
      syncSheetPendingUi();
      setSheetStatus("⏳ 交易已广播（" + broadcastHash + "），暂未确认终态，防重锁已保持，请点上方按钮核对状态。", true);
    }).catch(function (e) {
      stopHb();
      if (!lockAcquired) {
        txBusy = false;
        syncSheetPendingUi();
        setSheetStatus(A.wallet.error(e), true);
        return;
      }
      // 已推进到 approving 但尚未调用授权 eth_sendTransaction（例如切链复核拦截）-> 确定未发交易，按 approving 安全释放
      if (!betSent && lockStatus === "approving" && !approveSent) {
        clearPendingLock(snap.account, snap.id, "bet", snap.attemptId, "", "approving", 0).then(function (ok) {
          txBusy = false;
          syncSheetPendingUi();
          setSheetStatus(ok ? A.wallet.error(e) : (A.wallet.error(e) + "（本地防重锁释放失败，请刷新后重试）"), true);
        });
        return;
      }
      // 已调用授权 eth_sendTransaction：仅当未拿到 approveHash 且明确 4001 拒签时释放；否则保持 approving 锁以便只读核对
      if (!betSent && lockStatus === "approving") {
        if (!approveHash && isUserRejectErr(e)) {
          clearPendingLock(snap.account, snap.id, "bet", snap.attemptId, "", "approving", 0).then(function (ok) {
            txBusy = false;
            syncSheetPendingUi();
            setSheetStatus(ok ? "你已在钱包取消授权签名（未扣款）。" : "你已取消授权，但本地防重锁释放失败，请点核对按钮清理。", true);
          });
          return;
        }
        var keepP = approveHash
          ? persistApproveHashWithRetry(snap.account, snap.id, "bet", snap.attemptId, approveHash).catch(function () {})
          : Promise.resolve();
        keepP.then(function () {
          txBusy = false;
          syncSheetPendingUi();
          setSheetStatus(
            approveHash
              ? ("⏳ 授权交易已广播（" + approveHash + "），暂未确认结果，防重锁已保持，请点上方按钮只读核对授权状态。")
              : "⏳ 授权提交结果不明确，为防并发冲突已保持防重锁，请先在链上账本核对授权状态。",
            true
          );
        });
        return;
      }
      // 已推进到 submitting 但尚未调用下注 eth_sendTransaction（例如最后一步切链/切号复核拦截）-> 确定未广播，按 submitting 安全释放
      if (!betSent && lockStatus === "submitting") {
        clearPendingLock(snap.account, snap.id, "bet", snap.attemptId, "", "submitting", 0).then(function (ok) {
          txBusy = false;
          syncSheetPendingUi();
          setSheetStatus(ok ? A.wallet.error(e) : (A.wallet.error(e) + "（本地防重锁释放失败，请刷新后重试）"), true);
        });
        return;
      }
      // 尚未调用授权/下注 eth_sendTransaction（在网络校验、余额检查或预演阶段中断）-> 按 preparing 状态原子释放锁
      if (!betSent) {
        clearPendingLock(snap.account, snap.id, "bet", snap.attemptId, "", "preparing", 0).then(function (ok) {
          txBusy = false;
          syncSheetPendingUi();
          setSheetStatus(ok ? A.wallet.error(e) : (A.wallet.error(e) + "（本地防重锁释放失败，请点核对按钮清理）"), true);
        });
        return;
      }
      // 已唤起钱包但未返回哈希且钱包明确返回 EIP-1193 数字错误码 4001 -> 确定广播前取消，按 submitting 状态原子清锁
      if (!broadcastHash && isUserRejectErr(e)) {
        clearPendingLock(snap.account, snap.id, "bet", snap.attemptId, "", "submitting", 0).then(function (ok) {
          txBusy = false;
          syncSheetPendingUi();
          setSheetStatus(ok ? "你已在钱包取消本次签名（未广播，未扣款）。" : "你已取消钱包签名，但本地防重锁清除失败，请刷新页面后重试。", true);
        });
        return;
      }
      if (broadcastHash) {
        persistHashWithRetry(snap.account, snap.id, "bet", snap.attemptId, broadcastHash).then(function () {
          return A.rpc("eth_getTransactionReceipt", [broadcastHash]);
        }).then(function (rc) {
          var st = receiptStatusOf(rc, broadcastHash, CONTRACT);
          if (st === 1) {
            return clearPendingLock(snap.account, snap.id, "bet", snap.attemptId, broadcastHash, "", 0).then(function (ok) {
              txBusy = false;
              setSheetStatus(ok ? "✅ 下注交易已在链上成功确认！正在刷新…" : "✅ 下注已确认，本地锁清除失败，请刷新页面同步状态。", !ok);
              return Promise.all([refreshSingleMarket(snap.id), fetchState(curRid, true)]).then(function () {
                if (ok) setTimeout(function () { closeSheet(); }, 1200);
              });
            });
          }
          if (st === 0) {
            return clearPendingLock(snap.account, snap.id, "bet", snap.attemptId, broadcastHash, "", 0).then(function (ok) {
              txBusy = false;
              syncSheetPendingUi();
              setSheetStatus(ok ? "下注交易已被链上回滚（未扣款），防重锁已解除，可重新尝试。" : "下注交易已回滚，但本地锁清除失败，请刷新后点核对按钮解除。", true);
            });
          }
          txBusy = false;
          syncSheetPendingUi();
          setSheetStatus("⏳ 交易已广播（" + broadcastHash + "），回执查询超时，防重锁已保持，请点上方只读核对按钮。", true);
        }).catch(function () {
          txBusy = false;
          syncSheetPendingUi();
          setSheetStatus("⏳ 交易已广播（" + broadcastHash + "），网络波动暂未查到回执，防重锁已保持，请稍后点核对。", true);
        });
      } else {
        txBusy = false;
        syncSheetPendingUi();
        setSheetStatus("⏳ 钱包提交结果不明确（可能已在后台广播），防重锁已保持，请先前往链上账本核对（切勿重复下注）。", true);
      }
    });
  }

  // claim() 与 refundExpired() 在链上合约本身具有严格幂等性（单用户每盘口仅可领一次），不写永久锁避免误锁领奖入口
  function runSingleAction(marketId, kind, btnEl) {
    if (txBusy) return;
    var m = findMarket(marketId);
    if (!m) return;
    txBusy = true;
    var orig = btnEl ? btnEl.textContent : "";
    if (btnEl) { btnEl.disabled = true; btnEl.textContent = "处理中…"; }

    var ensure = account && eth
      ? Promise.resolve(eth)
      : connectWallet().then(function () { return eth; });

    var sentHash = "";
    var actAcc = "";
    var actProv = null;
    var actMutated = false;
    function onActMutated() { actMutated = true; }
    function cleanupActWatch() {
      if (actProv && typeof actProv.removeListener === "function") {
        try {
          actProv.removeListener("chainChanged", onActMutated);
          actProv.removeListener("accountsChanged", onActMutated);
        } catch (e) {}
      }
      actProv = null;
    }
    ensure.then(function (prov) {
      actAcc = account;
      return A.wallet.switchChain(prov).then(function () {
        if (prov && typeof prov.on === "function") {
          actProv = prov;
          try {
            prov.on("chainChanged", onActMutated);
            prov.on("accountsChanged", onActMutated);
          } catch (e) {}
        }
        return prov;
      });
    }).then(function (prov) {
      var sel = kind === "refund" ? "0x1402b17a" : "0x379607f5";
      var data = sel + pad64(marketId);
      // 先完成链上预演，最后一步立即串行校验 chainId=0x1a3a 与账户，并在交易参数显式绑定 chainId: "0x1a3a"
      return A.rpc("eth_call", [{ from: actAcc, to: CONTRACT, data: data }, "latest"]).then(function () {
        if (actMutated) throw new Error("操作期间钱包网络或账户已切换，请重新核对后再试");
        return Promise.all([
          A.wallets.ask(prov, { method: "eth_chainId" }),
          A.wallets.ask(prov, { method: "eth_accounts" })
        ]);
      }).then(function (arr) {
        if (actMutated) throw new Error("操作期间钱包网络或账户已切换，请重新核对后再试");
        var cid = String(arr[0] || "").toLowerCase();
        if (cid !== "0x1a3a" && Number(cid) !== 6714) {
          throw new Error("钱包当前网络不是 Anubis 主网（6714），请切回后重试");
        }
        var curAcc = Array.isArray(arr[1]) && arr[1][0] ? String(arr[1][0]).toLowerCase() : "";
        if (curAcc !== actAcc) {
          throw new Error("检测到钱包账户已切换或未授权，请重新核对后再操作");
        }
        return A.wallets.ask(prov, {
          method: "eth_sendTransaction",
          params: [{ chainId: "0x1a3a", from: actAcc, to: CONTRACT, data: data }]
        });
      });
    }).then(function (h) {
      cleanupActWatch();
      var hs = String(h || "");
      if (!isTxHash(hs)) throw new Error("钱包返回的交易哈希格式异常，请稍后刷新查看链上状态");
      sentHash = hs;
      if (btnEl) btnEl.textContent = "等待链上确认…";
      return A.wallet.waitReceipt(sentHash).then(function () {
        return A.rpc("eth_getTransactionReceipt", [sentHash]);
      });
    }).then(function (rc) {
      txBusy = false;
      if (receiptStatusOf(rc, sentHash, CONTRACT) !== 1) {
        if (btnEl) { btnEl.disabled = false; btnEl.textContent = orig; }
        A.errTip("链上交易暂未确认成功，请稍后刷新查看领奖状态");
        return;
      }
      return Promise.all([refreshSingleMarket(marketId), fetchState(curRid, true)]);
    }).catch(function (e) {
      cleanupActWatch();
      txBusy = false;
      if (btnEl) { btnEl.disabled = false; btnEl.textContent = orig; }
      A.errTip(A.wallet.error(e));
    });
  }

  document.addEventListener("click", function (e) {
    var t = e.target;
    if (!t || !t.closest) return;

    var closeBtn = t.closest("[data-tm-close]");
    if (closeBtn || (t.id === "tm-sheet-bg")) {
      closeSheet();
      return;
    }

    var swBtn = t.closest("[data-tm-sw]");
    if (swBtn && sheetCtx && !txBusy) {
      sheetCtx.isYes = swBtn.getAttribute("data-tm-sw") === "1";
      var allSw = document.querySelectorAll("[data-tm-sw]");
      for (var i = 0; i < allSw.length; i++) {
        allSw[i].classList.toggle("on", allSw[i] === swBtn);
      }
      updateSheetCalc();
      return;
    }

    var qBtn = t.closest("[data-tm-q]");
    if (qBtn && sheetCtx && !txBusy) {
      var inp = document.getElementById("tm-amt");
      if (inp) {
        inp.value = qBtn.getAttribute("data-tm-q") || "";
        updateSheetCalc();
      }
      return;
    }

    var maxBtn = t.closest("[data-tm-max]");
    if (maxBtn && sheetCtx && !txBusy) {
      var m0 = findMarket(sheetCtx.id);
      var ts0 = tokenSpecOf(m0);
      var inp0 = document.getElementById("tm-amt");
      if (m0 && ts0 && inp0) {
        var avail = fromUnitsNum(sheetCtx.balWei, ts0.dec);
        if (m0.sym === "DAI") avail = Math.max(0, avail - 0.05);
        var cap = Math.min(avail, ts0.max);
        var d = m0.sym === "AiLGNS" ? 4 : 2;
        var floored = Math.floor(cap * Math.pow(10, d)) / Math.pow(10, d);
        inp0.value = floored > 0 ? String(floored) : ts0.minStr;
        updateSheetCalc();
      }
      return;
    }

    if (t.closest("[data-tm-check-pend]")) {
      checkPendingTx();
      return;
    }

    if (t.closest("#tm-submit")) {
      submitBet();
      return;
    }

    if (!document.getElementById("tm-root")) return;

    var catBtn = t.closest("[data-tm-cat]");
    if (catBtn) {
      catFilter = catBtn.getAttribute("data-tm-cat") || "all";
      render();
      var activeCat = document.querySelector('#tm-root [data-tm-cat="' + catFilter + '"]');
      if (activeCat && activeCat.scrollIntoView) {
        try { activeCat.scrollIntoView({ behavior: "smooth", inline: "nearest", block: "nearest" }); } catch (err) {}
      }
      return;
    }

    var tokBtn = t.closest("[data-tm-tok]");
    if (tokBtn) {
      tokFilter = tokBtn.getAttribute("data-tm-tok") || "all";
      render();
      return;
    }

    var actBtn = t.closest("[data-tm-act]");
    if (actBtn) {
      var act = actBtn.getAttribute("data-tm-act");
      if (act === "refresh") {
        fetchState(curRid, true);
      } else if (act === "reset") {
        catFilter = "all";
        tokFilter = "all";
        render();
      } else if (act === "more") {
        loadMoreHistory();
      } else if (act === "scanmore") {
        scanMorePositions();
      } else if (act === "my") {
        if (!account) {
          connectWallet().catch(function (err) { A.errTip(A.wallet.error(err)); });
        } else {
          catFilter = catFilter === "mine" ? "all" : "mine";
          render();
        }
      }
      return;
    }

    var betBtn = t.closest("[data-tm-bet]");
    if (betBtn) {
      var id = Number(betBtn.getAttribute("data-tm-bet"));
      var isYes = betBtn.getAttribute("data-tm-side") === "1";
      openBetSheet(id, isYes);
      return;
    }

    var proofBtn = t.closest("[data-tm-proof]");
    if (proofBtn) {
      openProofSheet(Number(proofBtn.getAttribute("data-tm-proof")));
      return;
    }

    var claimBtn = t.closest("[data-tm-claim]");
    if (claimBtn) {
      runSingleAction(Number(claimBtn.getAttribute("data-tm-claim")), "claim", claimBtn);
      return;
    }

    var refBtn = t.closest("[data-tm-refund]");
    if (refBtn) {
      runSingleAction(Number(refBtn.getAttribute("data-tm-refund")), "refund", refBtn);
      return;
    }
  });

  document.addEventListener("input", function (e) {
    if (e.target && e.target.id === "tm-amt") updateSheetCalc();
  });

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && sheetCtx) closeSheet();
  });

  window.addEventListener("hashchange", function () {
    var tab = location.hash.replace(/^#\/?/, "").split("/")[0];
    document.body.classList.toggle("page-topics", tab === "topics");
    avoidMobileCbOverlap();
  });

  function page(rid) {
    curRid = rid;
    clearInterval(cdTimer);
    clearInterval(pollTimer);
    closeSheet();
    document.body.classList.add("page-topics");
    bindCbListeners();
    A.app.innerHTML = '<div class="tm-page" id="tm-root">' + renderHero() + renderFilters() + '<section class="tm-empty"><p class="muted">正在从 Anubis 链读取实时盘口…</p></section></div>';

    var go = function () { fetchState(rid, false); };
    if (!account && A.wallets && A.wallets.silent) {
      A.wallets.silent().then(function (a) {
        if (a && /^0x[0-9a-f]{40}$/i.test(a)) {
          account = String(a).toLowerCase();
          eth = A.wallets.current ? A.wallets.current() : eth;
        }
        go();
      }, go);
    } else {
      go();
    }

    cdTimer = setInterval(function () {
      if (!A.isCurrent(rid)) return clearInterval(cdTimer);
      if (!document.hidden) tickCountdowns();
    }, 1000);

    pollTimer = setInterval(function () {
      if (!A.isCurrent(rid)) return clearInterval(pollTimer);
      if (!document.hidden && !sheetCtx && !txBusy) fetchState(rid, false);
    }, 15000);
  }

  A.pages.topics = page;
})();
