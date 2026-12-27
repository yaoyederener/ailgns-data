// 📦 批量注册域名（站长 2026-11-08 定）：一次选一批名字，一次授权 DAI，然后注册。
// 四种选名字：🎲 随机（默认：选要几个 → 一键随机生成能注册的，给买极速票的人用）、🔢 挑号码（几位数 / 花样 / 开头结尾，按条件筛）、🤖 AI 起名（描述 → 候选）、✍️ 自己填（一行一个）。
// 付款：只用 DAI（批量只做最简单的一种币）。先查余额、一次授权总额，再逐个注册；钱包支持「一次确认发一串」（wallet_sendCalls）就只按一次，不支持就逐个确认，有进度。
// 便宜档：中文 ≥3 字 / 英文数字 ≥5 位 = 5 DAI/年；3 位英文 640、4 位 160、中文 2 字 50，列表里标清楚。
(function () {
  var A = window.AIL;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  var picked = Object.create(null), avail = Object.create(null), mode = "num", busy = false, simple = false, one = false;
  var activePend = [], activePendAcct = "", stackAuth = null, cancelBusy = false, watchMeta = null;
  var openSeq = 0, paneSeq = 0, candSeq = 0, botStatusSeq = 0; // 会话/模式/候选/拉取版本号
  var watchGaveUp = Object.create(null), finishedIds = Object.create(null);
  var slowPollTimer = null, lockRedrawTimer = null, provRetryTimer = null;
  var MAX_ROBOT_NAMES = 2000;
  var PROV_PEND_TTL = 1500000; // 25 分钟（大于服务端 20 分钟自动作废窗）
  var REAL_PEND_TTL = 86400000; // 24 小时（服务端明确终态即清）
  var TX_LOCK_TTL = 45000; // 跨标签页可视化锁 TTL（12 秒续期，最长持有 10 分钟）
  var TX_LOCK_MAX_MS = 600000;
  var KNOWN_PENDING = { pending: 1, queued: 1, working: 1 };
  var KNOWN_TERMINAL = { done: 1, cancelled: 1, expired: 1 };
  var activeLock = null, lockSeq = 0;
  function lowAddr(a) { return String(a || "").toLowerCase(); }
  function curWallet() { try { return lowAddr(H().account()); } catch (e) { return ""; } }
  function sameWallet(a) { var c = curWallet(); return !!c && c === lowAddr(a); }
  function pendPrefix(a) { return "nb:p:" + lowAddr(a) + ":"; }
  function pendItemKey(a, k) { return pendPrefix(a) + String(k || ""); }
  function txLockKey(a) { return "nb:txlock:" + lowAddr(a); }
  function isProvisionalItem(o) { return !!(o && (o._provisional || String(o.id || "").indexOf("prov:") === 0)); }
  function hasProvisionalPend(arr) {
    var xs = arr || activePend;
    for (var i = 0; i < xs.length; i++) if (isProvisionalItem(xs[i])) return true;
    return false;
  }
  function isPendingState(st) { return !!(st && KNOWN_PENDING[st]); }
  function isTerminalState(st) { return !!(st && KNOWN_TERMINAL[st]); }
  function parseRegOrderList(j) {
    if (!j || typeof j !== "object" || j.error || !Array.isArray(j.list)) return null;
    return j.list;
  }
  function normTs(ts) {
    var v = Number(ts);
    if (!(v > 0) || !isFinite(v)) return Date.now();
    if (v > 1e9 && v < 1e12) v = v * 1000;
    var now = Date.now();
    if (v < 1700000000000 || v > now + 300000) return now;
    return v;
  }
  function genNonce() {
    var s = Date.now().toString(36);
    try {
      var b = new Uint8Array(6); crypto.getRandomValues(b);
      for (var i = 0; i < b.length; i++) s += (b[i] % 36).toString(36);
    } catch (e) { s += Math.random().toString(36).slice(2, 8); }
    return s;
  }
  var TAB_ID = "t_" + genNonce();
  // ---------- 按单分键持久 pending（杜绝多标签整数组互相覆盖与先删后写空窗） ----------
  function loadLocalPend(a) {
    var addr = lowAddr(a); if (!addr) return [];
    var pfx = pendPrefix(addr), out = [], now = Date.now(), keys = [];
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf(pfx) === 0) keys.push(k);
      }
      keys.forEach(function (k) {
        try {
          var o = JSON.parse(localStorage.getItem(k) || "null");
          var ttl = isProvisionalItem(o) ? PROV_PEND_TTL : REAL_PEND_TTL;
          if (!o || !o.id || typeof o.t !== "number" || now - o.t >= ttl) {
            try { localStorage.removeItem(k); } catch (e2) {}
            return;
          }
          out.push(o);
        } catch (e1) {}
      });
    } catch (e) { return []; }
    out.sort(function (x, y) { return (y.t || 0) - (x.t || 0); });
    return out;
  }
  function saveOnePend(a, item) {
    var addr = lowAddr(a);
    if (!addr || !item || !item.id) return false;
    var k = pendItemKey(addr, item.nonce || item.id);
    try {
      localStorage.setItem(k, JSON.stringify(item));
      var back = JSON.parse(localStorage.getItem(k) || "null");
      return !!(back && back.id === item.id && (!item.nonce || back.nonce === item.nonce));
    } catch (e) { return false; }
  }
  function dropLocalPend(a, id, nonce) {
    var addr = lowAddr(a);
    if (!addr || (!id && !nonce)) return;
    var pfx = pendPrefix(addr), rm = [];
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!k || k.indexOf(pfx) !== 0) continue;
        try {
          var o = JSON.parse(localStorage.getItem(k) || "null");
          if (o && ((id && o.id === id) || (nonce && o.nonce === nonce))) rm.push(k);
        } catch (e1) {}
      }
      rm.forEach(function (k) { try { localStorage.removeItem(k); } catch (e2) {} });
    } catch (e) {}
  }
  // ---------- 原子跨标签页互斥锁（Web Locks 主锁 + IndexedDB 事务备锁 + localStorage 实时可视标记，绝无 noop 放行） ----------
  function readTxLock(a) {
    var addr = lowAddr(a); if (!addr) return null;
    try {
      var o = JSON.parse(localStorage.getItem(txLockKey(addr)) || "null");
      if (!o || !o.owner || typeof o.t !== "number" || Date.now() - o.t >= TX_LOCK_TTL || (typeof o.born === "number" && Date.now() - o.born >= TX_LOCK_MAX_MS)) {
        return null;
      }
      return o;
    } catch (e) { return null; }
  }
  function getOtherTabLock(a) {
    var o = readTxLock(a);
    return (o && o.owner !== TAB_ID) ? o : null;
  }
  function reconcileOrphanLock(a) {
    var addr = lowAddr(a); if (!addr) return;
    var o = getOtherTabLock(addr);
    if (!o || Date.now() - o.t < 2000) return;
    if (!(navigator.locks && typeof navigator.locks.query === "function")) return;
    navigator.locks.query().then(function (st) {
      var name = "ailgns:nb:tx:" + addr;
      var held = (st && st.held || []).some(function (x) { return x && x.name === name; });
      if (held) return;
      var cur = readTxLock(addr);
      if (cur && cur.owner === o.owner && cur.seq === o.seq) {
        try { localStorage.removeItem(txLockKey(addr)); } catch (e) {}
        if (box) sum();
      }
    }).catch(function () {});
  }
  function openLockDb() {
    return new Promise(function (resolve, reject) {
      if (typeof indexedDB === "undefined") return reject(new Error("no idb"));
      var req = indexedDB.open("ailgns_nb_locks", 1);
      req.onupgradeneeded = function () {
        if (!req.result.objectStoreNames.contains("locks")) req.result.createObjectStore("locks", { keyPath: "a" });
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onblocked = function () { reject(new Error("idb blocked")); };
      req.onerror = function () { reject(req.error || new Error("idb open fail")); };
    });
  }
  function acquireIdbLock(addr, kind, seq) {
    return openLockDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction("locks", "readwrite"), st = tx.objectStore("locks"), ok = false;
        var g = st.get(addr);
        g.onsuccess = function () {
          var cur = g.result, now = Date.now();
          if (cur && cur.owner !== TAB_ID && now - cur.t < TX_LOCK_TTL && (!cur.born || now - cur.born < TX_LOCK_MAX_MS)) {
            ok = false; return;
          }
          st.put({ a: addr, owner: TAB_ID, kind: kind, seq: seq, t: now, born: now });
          ok = true;
        };
        tx.oncomplete = function () { db.close(); resolve(ok); };
        tx.onerror = tx.onabort = function () { db.close(); reject(tx.error || new Error("idb tx fail")); };
      });
    });
  }
  function touchIdbLock(addr, seq) {
    openLockDb().then(function (db) {
      var tx = db.transaction("locks", "readwrite"), st = tx.objectStore("locks"), g = st.get(addr);
      g.onsuccess = function () {
        var cur = g.result;
        if (cur && cur.owner === TAB_ID && cur.seq === seq) { cur.t = Date.now(); st.put(cur); }
      };
      tx.oncomplete = tx.onerror = tx.onabort = function () { db.close(); };
    }).catch(function () {});
  }
  function releaseIdbLock(addr, seq) {
    openLockDb().then(function (db) {
      var tx = db.transaction("locks", "readwrite"), st = tx.objectStore("locks"), g = st.get(addr);
      g.onsuccess = function () {
        var cur = g.result;
        if (cur && cur.owner === TAB_ID && cur.seq === seq) st.delete(addr);
      };
      tx.oncomplete = tx.onerror = tx.onabort = function () { db.close(); };
    }).catch(function () {});
  }
  function markTxLock(addr, kind, seq, viaIdb) {
    var key = txLockKey(addr), now = Date.now();
    var rec = { owner: TAB_ID, kind: kind, seq: seq, t: now, born: now };
    try {
      localStorage.setItem(key, JSON.stringify(rec));
      var back = JSON.parse(localStorage.getItem(key) || "null");
      if (!back || back.owner !== TAB_ID || back.seq !== seq) return false;
    } catch (e) { return false; }
    releaseTxLock();
    var timer = setInterval(function () {
      if (!activeLock || activeLock.key !== key || activeLock.seq !== seq) { clearInterval(timer); return; }
      if (Date.now() - activeLock.born >= TX_LOCK_MAX_MS) { releaseTxLock(seq); return; }
      try {
        var cur = JSON.parse(localStorage.getItem(key) || "null");
        if (cur && cur.owner === TAB_ID && cur.seq === seq) {
          cur.t = Date.now();
          localStorage.setItem(key, JSON.stringify(cur));
          if (viaIdb) touchIdbLock(addr, seq);
        }
      } catch (e3) {}
    }, 12000);
    activeLock = { a: addr, key: key, seq: seq, born: now, timer: timer, viaIdb: !!viaIdb };
    return true;
  }
  function ownsTxLock(a, seq) {
    var addr = lowAddr(a);
    if (!activeLock || !seq || activeLock.seq !== seq || activeLock.a !== addr) return false;
    var now = Date.now();
    if (now - activeLock.born >= TX_LOCK_MAX_MS) { releaseTxLock(seq); return false; }
    try {
      var cur = JSON.parse(localStorage.getItem(txLockKey(addr)) || "null");
      if (!cur || cur.owner !== TAB_ID || cur.seq !== seq) return false;
      // Web Locks 主路径由浏览器原生独占持有，后台节流不误判失锁，同时顺手续期可视标记
      if (!activeLock.viaIdb) {
        if (now - cur.t >= 10000) { cur.t = now; localStorage.setItem(txLockKey(addr), JSON.stringify(cur)); }
        return true;
      }
      return now - cur.t < TX_LOCK_TTL;
    } catch (e) { return false; }
  }
  function touchActiveLock(a, seq) {
    if (!activeLock || !seq || activeLock.seq !== seq || activeLock.a !== lowAddr(a)) return;
    var now = Date.now();
    activeLock.born = now;
    try {
      var cur = JSON.parse(localStorage.getItem(activeLock.key) || "null");
      if (cur && cur.owner === TAB_ID && cur.seq === seq) {
        cur.t = now; cur.born = now;
        localStorage.setItem(activeLock.key, JSON.stringify(cur));
        if (activeLock.viaIdb) touchIdbLock(activeLock.a, seq);
      }
    } catch (e) {}
  }
  function assertAcctAndLock(a, seq) {
    if (!sameWallet(a)) throw new Error("检测到钱包账号已切换或断开，为防误扣已中止，请重新确认");
    if (!ownsTxLock(a, seq)) throw new Error("跨标签页防重复锁已失效，为防重复扣款已中止，请核对排队状态后重试");
  }
  function releaseTxLock(expectSeq) {
    if (!activeLock) return;
    if (expectSeq !== undefined && activeLock.seq !== expectSeq) return;
    var lk = activeLock;
    activeLock = null;
    if (lk.timer) clearInterval(lk.timer);
    try {
      var cur = JSON.parse(localStorage.getItem(lk.key) || "null");
      if (cur && cur.owner === TAB_ID && cur.seq === lk.seq) localStorage.removeItem(lk.key);
    } catch (e) {}
    if (lk.viaIdb) releaseIdbLock(lk.a, lk.seq);
  }
  function withTxLock(a, kind, fn) {
    var addr = lowAddr(a);
    if (!addr) return Promise.reject(new Error("请先连接钱包"));
    var seq = ++lockSeq;
    var runLocked = function (viaIdb) {
      if (!markTxLock(addr, kind, seq, viaIdb)) {
        if (viaIdb) releaseIdbLock(addr, seq);
        return Promise.reject(new Error("浏览器本地存储不可用，无法写入防重复扣款锁，请退出无痕模式或清理存储后重试（未扣款）"));
      }
      return Promise.resolve().then(function () { return fn(seq); }).then(
        function (v) { releaseTxLock(seq); return v; },
        function (e) { releaseTxLock(seq); throw e; }
      );
    };
    if (navigator.locks && typeof navigator.locks.request === "function") {
      return navigator.locks.request("ailgns:nb:tx:" + addr, { mode: "exclusive", ifAvailable: true }, function (lock) {
        if (!lock) return Promise.reject(new Error("当前钱包在另一标签页正在发起付款或机器人委托，请先完成该页操作，切勿重复扣款"));
        return runLocked(false);
      });
    }
    if (typeof indexedDB !== "undefined") {
      return acquireIdbLock(addr, kind, seq).then(function (ok) {
        if (!ok) throw new Error("当前钱包在另一标签页正在发起付款或机器人委托，请先完成该页操作，切勿重复扣款");
        return runLocked(true);
      }, function () {
        throw new Error("浏览器安全锁存储不可用，为防重复扣款已中止，请退出无痕模式后重试（未扣款）");
      });
    }
    return Promise.reject(new Error("当前浏览器不支持跨标签防重复锁，请换用常规浏览器后重试（未扣款）"));
  }
  function pendIdsKey(arr) {
    return (arr || []).map(function (o) { return o && o.id ? String(o.id) : ""; }).filter(Boolean).sort().join(",");
  }
  function isStackAllowed(a, arr) {
    var addr = lowAddr(a);
    if (!stackAuth || !addr || hasProvisionalPend(arr)) return false;
    return stackAuth.acct === addr && stackAuth.idsKey === pendIdsKey(arr);
  }
  function syncActiveWallet(a) {
    var addr = lowAddr(a);
    if (addr && activePendAcct && activePendAcct !== addr) {
      activePend = loadLocalPend(addr);
      stackAuth = null;
      watchGaveUp = Object.create(null);
      finishedIds = Object.create(null);
      jpNo = false; jpAsk = ""; jpAskAt = 0;
      watchId = ""; watchBox = null; watchMeta = null;
    }
    if (addr) activePendAcct = addr;
  }
  // ---------- 安全票数目标写入（R3-5）与 /api/batch-mark 持久化补报队列（R3-3） ----------
  function writeFxPend(addr, baseVal, addTk) {
    var me0 = lowAddr(addr);
    if (!me0 || !Number.isSafeInteger(baseVal) || baseVal < 0 || !Number.isSafeInteger(addTk) || addTk <= 0) return false;
    try {
      var old = JSON.parse(localStorage.getItem("fx:pend") || "null");
      var oldOk = old && old.a === me0 && typeof old.t === "number" && Date.now() - old.t < 180000 && Number.isSafeInteger(old.target) && old.target >= 0;
      var from = oldOk ? Math.max(old.target, baseVal) : baseVal;
      var target = from + addTk;
      if (!Number.isSafeInteger(target) || target < addTk) return false;
      localStorage.setItem("fx:pend", JSON.stringify({ a: me0, target: target, n: addTk, t: Date.now() }));
      var back = JSON.parse(localStorage.getItem("fx:pend") || "null");
      return !!(back && back.a === me0 && back.target === target);
    } catch (e) { return false; }
  }
  function bmQueueKey(a) { return "nb:bm:" + lowAddr(a); }
  function loadBmQueue(a) {
    var addr = lowAddr(a); if (!addr) return [];
    try {
      var arr = JSON.parse(localStorage.getItem(bmQueueKey(addr)) || "[]");
      if (!Array.isArray(arr)) return [];
      var now = Date.now();
      return arr.filter(function (x) { return x && x.k && Array.isArray(x.names) && x.names.length && typeof x.t === "number" && now - x.t < 86400000; }).slice(0, 20);
    } catch (e) { return []; }
  }
  function saveBmQueue(a, arr) {
    var addr = lowAddr(a); if (!addr) return;
    try {
      if (arr && arr.length) localStorage.setItem(bmQueueKey(addr), JSON.stringify(arr.slice(0, 20)));
      else localStorage.removeItem(bmQueueKey(addr));
    } catch (e) {}
  }
  function postBatchMarkOnce(addr, names, key) {
    return fetch("/api/batch-mark", {
      method: "POST",
      keepalive: true,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ a: addr, names: names }),
    }).then(function (r) {
      if (!r.ok) throw new Error("bm status " + r.status);
      var left = loadBmQueue(addr).filter(function (x) { return x.k !== key; });
      saveBmQueue(addr, left);
      return true;
    });
  }
  function reportBatchMark(a, names) {
    var addr = lowAddr(a);
    var clean = Array.isArray(names) ? names.filter(function (x) { return typeof x === "string" && x; }) : [];
    if (!addr || !clean.length) return Promise.resolve(false);
    var key = clean.slice().sort().join(",");
    var q = loadBmQueue(addr).filter(function (x) { return x.k !== key; });
    q.unshift({ k: key, names: clean, t: Date.now() });
    saveBmQueue(addr, q);
    return postBatchMarkOnce(addr, clean, key).catch(function () {
      return new Promise(function (resolve) {
        setTimeout(function () {
          postBatchMarkOnce(addr, clean, key).then(function () { resolve(true); }, function () { resolve(false); });
        }, 1800);
      });
    });
  }
  function flushBatchMarkQueue(a) {
    var addr = lowAddr(a || curWallet()); if (!addr) return;
    var q = loadBmQueue(addr);
    q.forEach(function (item) {
      postBatchMarkOnce(addr, item.names, item.k).catch(function () {});
    });
  }
  // 将已注册/已提交名字立即标记为不可再选并同步 DOM（不触发异步 drawCand 覆盖完成按钮）
  function markUsedNames(ns, targetBox) {
    if (!Array.isArray(ns) || !ns.length) return;
    var used = Object.create(null);
    ns.forEach(function (n) { if (typeof n === "string" && n) { delete picked[n]; avail[n] = 0; used[n] = 1; } });
    var root = targetBox || box;
    if (!root) return;
    try {
      root.querySelectorAll("input[data-n]").forEach(function (inp) {
        var nm = inp.getAttribute("data-n");
        if (!used[nm]) return;
        inp.checked = false;
        inp.disabled = true;
        var li = inp.closest ? inp.closest("li") : null;
        if (li) {
          li.classList.add("off");
          var tag = li.querySelector("i");
          if (tag) { tag.className = "nb-no"; tag.textContent = "已有人"; }
        }
      });
    } catch (e) {}
  }
  window.addEventListener("storage", function (ev) {
    if (!box) return;
    var k = ev && ev.key;
    if (k && k.indexOf("nb:p:") !== 0 && k.indexOf("nb:txlock:") !== 0) return;
    var acct = curWallet(); if (!acct) return;
    syncActiveWallet(acct);
    if (!k || k.indexOf(pendPrefix(acct)) === 0) {
      var loc = loadLocalPend(acct), byId = {}, byNonce = {};
      loc.forEach(function (o) { byId[o.id] = o; if (o.nonce) byNonce[o.nonce] = o; });
      activePend = loc.concat(activePend.filter(function (o) { return o && !o._local && !isProvisionalItem(o) && !byId[o.id] && !(o.nonce && byNonce[o.nonce]); }));
      if (hasProvisionalPend(activePend)) stackAuth = null;
      sum();
      botStatus();
    } else if (k === txLockKey(acct)) {
      sum();
    }
  });
  window.addEventListener("pagehide", function () { releaseTxLock(); });
  function H() { return A.nm; } // names.js 暴露的内部函数（yearPrice、valid、register 等）
  function price(n) { return H().yearPrice(n); }
  function list() {
    if (!cands.length) return [];
    var set = Object.create(null);
    cands.forEach(function (n) { set[n] = 1; });
    return Object.keys(picked).filter(function (n) { return picked[n] && set[n] && avail[n] === 1; });
  }
  function total() { return list().reduce(function (t, n) { return t + price(n); }, 0); }

  // ---------- 数字号码生成（站长 2026-11-14：不固定 5 位。f.len = 几位数，0 = 每个随机 5～10 位；5 位及以上都是便宜档 5 DAI） ----------
  function genNums(f) {
    var out = [], tries = 0, want = f.count || 20, head = f.head || "", tail = f.tail || "";
    var minL = Math.max(5, head.length + tail.length);
    var ok = function (s) {
      if (f.has8 && s.indexOf("8") < 0) return false;
      if (f.no4 && s.indexOf("4") >= 0) return false;
      if (f.kind === "aaa" && !/(\d)\1\1/.test(s)) return false; // 豹子（三连同）
      if (f.kind === "abc" && !/(?:012|123|234|345|456|567|678|789)/.test(s)) return false; // 顺子
      if (f.kind === "aabb" && !/(\d)\1(\d)\2/.test(s)) return false; // 对子
      return true;
    };
    if (f.kind === "seq") { // 顺序列出：开头 + 从 0 数起 + 结尾（没选几位数就按 5 位）
      var L = Math.max(f.len || 5, minL), mid = L - head.length - tail.length, lim = Math.pow(10, Math.min(mid, 7));
      for (var i = 0; out.length < want && i < lim && tries++ < 200000; i++) { var s0 = head + (mid ? String(i).padStart(mid, "0") : "") + tail; if (ok(s0)) out.push(s0); }
      return out;
    }
    var seen = {};
    while (out.length < want && tries++ < 20000) {
      var L2 = Math.max(f.len || 5 + Math.floor(Math.random() * 6), minL), s = head;
      for (var k = L2 - head.length - tail.length; k > 0; k--) s += Math.floor(Math.random() * 10);
      s += tail;
      if (!seen[s] && ok(s)) { seen[s] = 1; out.push(s); }
    }
    return out;
  }
  // ---------- 可用性批查（自动按 100 个分片 + 会话版本守卫 + 防双回调） ----------
  function check(names, cb) {
    var myOpen = openSeq, called = false;
    var done = function (err) { if (called) return; called = true; setTimeout(function () { cb(err); }, 0); };
    var need = names.filter(function (n, i) { return avail[n] === undefined && names.indexOf(n) === i; }).slice(0, MAX_ROBOT_NAMES);
    if (!need.length) return done();
    var idx = 0;
    (function nextChunk() {
      if (myOpen !== openSeq) return done();
      var slice = need.slice(idx, idx + 100);
      if (!slice.length) return done();
      idx += 100;
      fetch("/api/name-check?n=" + encodeURIComponent(slice.join(","))).then(function (r) {
        if (!r.ok) throw new Error("bad status");
        return r.json();
      }).then(function (j) {
        if (myOpen !== openSeq) return done();
        Object.keys((j && j.ok) || {}).forEach(function (n) { avail[n] = j.ok[n] ? 1 : 0; });
        ((j && j.bad) || []).forEach(function (n) { avail[n] = -1; });
        nextChunk();
      }).catch(function () { done("查询失败，稍后再试"); });
    })();
  }
  // ---------- 界面 ----------
  var box = null;
  // 随机挑 n 个「现在就能注册」的数字域名（5～10 位）：已经被注册的、不合规的直接不要，不够再补，最多补 4 轮
  function pickFree(n, done, onProg) {
    var got = [], seen = {}, h = H(), round = 0, maxRound = 4 + Math.ceil(n / 30); // 站长 2026-11-17：买票不设上限，要挑的名字多了就多挑几轮（一轮最多查 90 个）
    (function more() {
      var ns = genNums({ count: Math.min(90, Math.ceil((n - got.length) * 1.5) + 3), kind: "rand", len: 0, no4: true });
      check(ns, function (err) {
        if (err) return done(err, got);
        ns.forEach(function (x) { if (got.length < n && avail[x] === 1 && h.valid(x) && !seen[x]) { seen[x] = 1; got.push(x); } });
        if (onProg) onProg(got.length);
        if (got.length < n && ++round < maxRound) return more();
        done(null, got);
      });
    })();
  }
  /* 站长 2026-11-25：「点注册以后不要跳转到别的页面，极速的就在极速，每日预言家就在每日那里」。stay = 这个窗口是在预言家页 / 极速页原地弹出来的：
     注册完点按钮只关窗口、把当前页面刷新一下（票数、资格跟着变），不跳到域名页 */
  var stay = false;
  function backHome() { try { window.dispatchEvent(new Event("hashchange")); } catch (e) { /* 刷不了就等页面自己更新 */ } }
  function askSync(msg) {
    if (typeof A.sure === "function") {
      var r = A.sure(msg);
      if (typeof r === "boolean") return r;
    }
    return confirm(msg);
  }
  function clearSlowTimers() {
    if (slowPollTimer) { clearTimeout(slowPollTimer); slowPollTimer = null; }
    if (lockRedrawTimer) { clearTimeout(lockRedrawTimer); lockRedrawTimer = null; }
    if (provRetryTimer) { clearTimeout(provRetryTimer); provRetryTimer = null; }
  }
  function closeModal() {
    if (busy && !askSync("正在提交或注册，关了的话已注册的照样有效，没注册的不会扣钱。确定关闭？")) return;
    if (!busy && watchId && !askSync("机器人仍在处理当前委托，关闭窗口不会取消排队（请勿退出后再重复下单）。确定先关闭？")) return;
    openSeq++;
    clearSlowTimers();
    watchId = ""; watchBox = null; watchMeta = null;
    if (box) { box.remove(); box = null; }
  }
  function open(opt) {
    if (box) box.remove();
    clearSlowTimers();
    openSeq++; paneSeq++; candSeq++; botStatusSeq++;
    simple = !!(opt && opt.tickets); one = !simple && !!(opt && opt.one); stay = !!(opt && opt.stay);
    cands = []; picked = Object.create(null); avail = Object.create(null); mode = simple ? "tk" : "quick";
    var curAcct = curWallet();
    activePendAcct = curAcct;
    activePend = curAcct ? loadLocalPend(curAcct) : [];
    stackAuth = null; watchGaveUp = Object.create(null); cancelBusy = false; watchId = ""; watchBox = null; watchMeta = null;
    if (curAcct) flushBatchMarkQueue(curAcct);
    if (simple) {
      box = document.createElement("div"); box.className = "modal nb-modal";
      box.innerHTML = '<div class="modal-box nb-box"><div class="card-head"><h2>🎟 买极速预言家的票</h2><button type="button" class="ghost" id="nb-x" style="padding:4px 12px">关闭</button></div>' +
        '<div id="nb-pane"></div>' +
        '<div class="nb-cand" id="nb-cand"></div>' +
        '<div class="nb-foot"><div class="nb-sum" id="nb-sum"></div><button type="button" class="nm-go" id="nb-go" disabled>付款</button><button type="button" class="nm-go nb-bot" id="nb-bot" disabled>🤖 交给机器人代点</button></div><p class="muted nb-botst" id="nb-botst"></p>' +
        '<p class="muted nb-st" id="nb-st"></p>' +
        '<p class="muted nb-note">自己点付款：买完票马上能用。交给机器人代点：几个名字一般半分钟左右注册完（下面有实时进度条）；未开工可随时点取消排队，排队超 20 分钟自动作废不扣款。只用 DAI 付。</p></div>';
      document.body.appendChild(box);
      document.getElementById("nb-x").onclick = closeModal;
      pane(); drawCand();
      if (busy) say("⏳ 上一次钱包确认尚未结束，请先在钱包完成或取消后再操作");
      return;
    }
    box = document.createElement("div"); box.className = "modal nb-modal";
    box.innerHTML = '<div class="modal-box nb-box"><div class="card-head"><h2>' + (one ? "🔮 每日预言家通道 · 注册域名" : "📦 批量注册域名") + '</h2><button type="button" class="ghost" id="nb-x" style="padding:4px 12px">关闭</button></div>' +
      (one ? '<div class="seg nb-seg nb-seg3"><button type="button" data-m="quick" class="on">🎲 随机</button><button type="button" data-m="own">✍️ 自己填</button><button type="button" data-m="ai">🤖 AI 起名</button></div>' : '<div class="seg nb-seg"><button type="button" data-m="quick" class="on">🎲 随机</button><button type="button" data-m="num">🔢 挑号码</button><button type="button" data-m="ai">🤖 AI 起名</button><button type="button" data-m="own">✍️ 自己填</button></div>') +
      '<div id="nb-pane"></div>' +
      '<div class="nb-cand" id="nb-cand"></div>' +
      '<div class="nb-foot"><div class="nb-sum" id="nb-sum">还没选</div><button type="button" class="nm-go" id="nb-go" disabled>注册选中的</button>' + (one ? "" : '<button type="button" class="nm-go nb-bot" id="nb-bot" disabled>🤖 交给机器人代点</button>') + '</div><p class="muted nb-botst" id="nb-botst"></p>' +
      '<p class="muted nb-st" id="nb-st"></p>' +
      (one ? '<p class="muted nb-note">每注册 1 个给 5 次每日预言家预测。只用 DAI 付，钱包确认 2 次（授权 1 次 + 注册 1 次）。想拿极速票，请到「极速预言家」页买票。</p></div>' : '<p class="muted nb-note">便宜档 <b>5 DAI / 年</b>：中文 3 字及以上、英文数字 5 位及以上。3 位英文 640、4 位 160、中文 2 字 50。批量只用 DAI 付，中途停了已注册的照样有效。<br>🤖 <b>交给机器人代点</b>：你只确认 2 次，机器人替你逐个注册，名字直接归你；未开工可随时取消排队，超 20 分钟自动作废不扣钱。结果发到站内信。</p></div>');
    document.body.appendChild(box);
    document.getElementById("nb-x").onclick = closeModal;
    box.querySelectorAll(".nb-seg button").forEach(function (b) { b.onclick = function () { if (busy) return; paneSeq++; mode = b.getAttribute("data-m"); box.querySelectorAll(".nb-seg button").forEach(function (x) { x.classList.toggle("on", x === b); }); if (one) { candSeq++; cands = []; picked = Object.create(null); say(""); drawCand(); } /* 只注册 1 个：换一种挑法就清掉上一个 */ pane(); }; });
    pane(); drawCand();
    if (busy) say("⏳ 上一次钱包确认尚未结束，请先在钱包完成或取消后再操作");
  }
  function say(t, bad) { var el = document.getElementById("nb-st"); if (el) { el.textContent = t || ""; el.className = "muted nb-st" + (bad ? " nm-bad" : ""); } }
  function pane() {
    var p = document.getElementById("nb-pane"); if (!p) return;
    if (mode === "tk") {
      // 🎟 极简买票：只有一件事——选买多少票。1 张票 = 1 DAI；买票 = 注册域名（5 DAI 一个 = 5 张票），域名系统随机挑、归客户
      var TK = [10, 20, 50, 100], cur = 10, TK_MAX = 10000;
      p.innerHTML = '<div class="nb-f nb-q"><p class="nb-qt">花多少 DAI 买票？<b>1 DAI = 1 张票</b>。买票就是注册域名（5 DAI 一个 = 5 张票），域名归你。</p>' +
        '<div class="nb-qc">' + TK.map(function (k) { return '<button type="button" data-n="' + k + '"' + (k === cur ? ' class="on"' : "") + ">" + k + " DAI<small>" + k + " 张票</small></button>"; }).join("") + "</div>" +
        '<div class="nb-tkc"><span>或者自己填</span><input id="nb-tkn" type="number" min="10" step="5" inputmode="numeric" placeholder="比如 35"><span>DAI</span><button type="button" class="nm-go" id="nb-tkgo">确定</button></div>' +
        '<p class="muted nb-tkh" id="nb-tkh">一个域名 5 DAI，所以按 5 DAI 一档；最少 10 DAI，想买多少买多少。超过 250 DAI（50 个域名）请用下面的「🤖 交给机器人代点」。</p></div>';
      var roll = function () {
        if (busy) return;
        var myOpen = openSeq, myPane = ++paneSeq, myMode = mode; candSeq++;
        p.querySelectorAll(".nb-qc button").forEach(function (b) { b.classList.toggle("on", Number(b.getAttribute("data-n")) === cur); b.disabled = true; });
        cands = []; picked = Object.create(null); drawCand(); say("正在随机挑能注册的域名…");
        var want = cur / 5;
        pickFree(want, function (err, got) {
          if (myOpen !== openSeq || myPane !== paneSeq || myMode !== mode || !document.getElementById("nb-pane")) return;
          p.querySelectorAll(".nb-qc button").forEach(function (b) { b.disabled = false; });
          cands = got.slice(); picked = Object.create(null); got.forEach(function (x) { picked[x] = 1; });
          say(err ? err : got.length < cur / 5 ? "这次只挑到 " + got.length + " 个，点「换一批」再试" : "", !!err); drawCand();
        }, want > 60 ? function (k) { if (myOpen === openSeq && myPane === paneSeq && document.getElementById("nb-pane")) say("正在随机挑能注册的域名…已挑好 " + k + " / " + want + " 个"); } : null);
      };
      var tkn = document.getElementById("nb-tkn"), tkh = document.getElementById("nb-tkh");
      p.querySelectorAll(".nb-qc button").forEach(function (b) { b.onclick = function () { cur = Number(b.getAttribute("data-n")); tkn.value = ""; roll(); }; });
      var custom = function () {
        var v = Math.floor(Number(tkn.value));
        if (!(v > 0)) { tkh.textContent = "填一个数字，比如 35。"; return; }
        var k = Math.min(TK_MAX, Math.max(10, Math.ceil(v / 5) * 5)); // 一个域名 5 张：往上凑到 5 的倍数；最少 2 个域名。站长 2026-11-17：不设购买上限（单张委托技术上最多 2000 个域名 = 1 万 DAI，再多就再买一次）
        tkh.textContent = k === v ? "好，花 " + k + " DAI 买 " + k + " 张票。" + (k > 250 ? "名字比较多，挑名字要等一会儿；付款请用「🤖 交给机器人代点」。" : "") : v > TK_MAX ? "一次最多 " + TK_MAX + " DAI（一张委托装不下更多名字），先按 " + TK_MAX + " DAI 挑；还想买，买完再来一次。" : v < 10 ? "最少 10 DAI（2 个域名），按 10 DAI 挑。" : "一个域名 5 DAI，" + v + " DAI 凑成 " + k + " DAI。";
        tkn.value = k; cur = k; roll();
      };
      document.getElementById("nb-tkgo").onclick = custom;
      tkn.onkeydown = function (e) { if (e.key === "Enter") { e.preventDefault(); custom(); } };
      box.__roll = roll;
      roll(); /* 一打开就先按 10 张票挑好 */
    } else if (mode === "quick" && one) {
      // 🔮 只注册 1 个：一打开就随机挑好一个能注册的，不喜欢点一下换一个，下面直接付款
      p.innerHTML = '<div class="nb-f nb-q"><p class="nb-qt">每个域名 <b>5 DAI</b>，注册了就归你。这笔注册费的 <b>95% 进每日预言家奖池</b>，不送极速票。</p>' +
        '<button type="button" class="nm-go nb-gen" id="nb-gen">🎲 换一个名字</button>' +
        ONE_H + "</div>";
      var g1 = document.getElementById("nb-gen");
      g1.onclick = function () {
        if (busy) return;
        var myOpen = openSeq, myPane = ++paneSeq, myMode = mode;
        g1.disabled = true; say("正在挑能注册的域名…");
        pickFree(1, function (err, got) {
          if (myOpen !== openSeq || myPane !== paneSeq || myMode !== mode || !document.getElementById("nb-pane")) return;
          g1.disabled = false;
          if (err || !got.length) return say(err || "没挑到，再点一次", true);
          candSeq++; cands = got.slice(); picked = Object.create(null); picked[got[0]] = 1;
          say(""); drawCand();
        });
      };
      g1.onclick(); /* 一打开就先挑好一个 */
    } else if (mode === "quick") {
      // 🎲 大道至简（站长 2026-11-14）：从极速预言家「去买票」进来的人只想买票——选要几个，一键随机生成能注册的域名，下面直接付款
      var qn = 2, lab = function () { return "🎲 一键随机生成 " + qn + " 个可注册的域名"; };
      p.innerHTML = '<div class="nb-f nb-q"><p class="nb-qt">每个域名 <b>5 DAI</b>，注册了就归你，还送 <b>5 张极速预言家的票</b>。一次至少 2 个才有票。</p>' +
        '<div class="nb-qc">' + [2, 4, 10, 20].map(function (k) { return '<button type="button" data-n="' + k + '"' + (k === qn ? ' class="on"' : "") + ">" + k + " 个<small>" + k * 5 + " 票</small></button>"; }).join("") + "</div>" +
        '<label>或者自己填要几个 <input id="nb-cnt" type="number" min="2" max="50" value="' + qn + '" inputmode="numeric"></label>' +
        '<button type="button" class="nm-go nb-gen" id="nb-gen">' + lab() + "</button></div>";
      var cnt = document.getElementById("nb-cnt"), gen = document.getElementById("nb-gen");
      var setN = function (k) { qn = Math.min(50, Math.max(2, Math.floor(Number(k)) || 2)); gen.textContent = lab(); p.querySelectorAll(".nb-qc button").forEach(function (b) { b.classList.toggle("on", Number(b.getAttribute("data-n")) === qn); }); };
      p.querySelectorAll(".nb-qc button").forEach(function (b) { b.onclick = function () { cnt.value = b.getAttribute("data-n"); setN(cnt.value); }; });
      cnt.oninput = function () { setN(cnt.value); };
      gen.onclick = function () {
        var myOpen = openSeq, myPane = ++paneSeq, myMode = mode;
        setN(cnt.value); cnt.value = qn;
        gen.disabled = true; say("正在挑能注册的域名…");
        pickFree(qn, function (err, got) {
          if (myOpen !== openSeq || myPane !== paneSeq || myMode !== mode) return;
          gen.disabled = false;
          if (err) return say(err, true);
          candSeq++; cands = got.slice(); picked = Object.create(null); got.forEach(function (x) { picked[x] = 1; }); // 换成这一批，全部勾上
          say(got.length < qn ? "这次只挑到 " + got.length + " 个，再点一次换一批" : "挑好了，往下看：不喜欢就再点一次换一批，喜欢就在下面付款。"); drawCand();
        });
      };
    } else if (mode === "own" && one) {
      // ✍️ 只注册 1 个 · 自己填（站长 2026-11-24：「让客户自己手动选择」）：输一个名字，查能不能注册，能就直接在下面付款
      p.innerHTML = '<div class="nb-f nb-q"><p class="nb-qt">输入你想要的名字。中文 3 个字及以上、英文数字 5 位及以上是 <b>5 DAI</b>，更短的更贵，下面会显示价格。注册费的 <b>95% 进每日预言家奖池</b>。</p>' +
        '<div class="nb-own1"><input id="nb-own1" type="text" maxlength="32" placeholder="中文、英文都行，不用写 .ailgns" autocomplete="off" autocapitalize="none" spellcheck="false"><button type="button" class="nm-go nb-gen" id="nb-gen">查能不能注册</button></div>' + ONE_H + "</div>";
      var o1 = document.getElementById("nb-own1"), og = document.getElementById("nb-gen");
      og.onclick = function () {
        if (busy) return;
        var myOpen = openSeq, myPane = ++paneSeq, myMode = mode;
        var n = o1.value.trim().toLowerCase().replace(/\.(ailgns|lgns)$/, "");
        if (!n) return say("先输入一个名字", true);
        candSeq++; cands = []; picked = Object.create(null); drawCand();
        if (!H().valid(n)) return say("这个名字不合规：可以用中文、小写字母、数字、连字符；英文最少 3 位，中文最少 2 个字", true);
        og.disabled = true; say("查可用中…");
        check([n], function (err) {
          if (myOpen !== openSeq || myPane !== paneSeq || myMode !== mode || !document.getElementById("nb-own1")) return;
          og.disabled = false;
          if (err) return say(err, true);
          if (avail[n] !== 1) return say(avail[n] === 0 ? "这个名字已经有人注册了，换一个试试" : "这个名字不能注册，换一个试试", true);
          candSeq++; cands = [n]; picked = Object.create(null); picked[n] = 1; say(""); drawCand();
        });
      };
      o1.onkeydown = function (e) { if (e.key === "Enter") { e.preventDefault(); og.onclick(); } };
    } else if (mode === "ai" && one) {
      // 🤖 只注册 1 个 · AI 起名（站长 2026-11-24：「也加上 ai 选择」）：AI 出一批，只留能注册的，客户点一个
      p.innerHTML = '<div class="nb-f nb-q"><p class="nb-qt">写一句你想要什么样的名字，AI 出一批，你挑一个。不写就随机出。注册费的 <b>95% 进每日预言家奖池</b>。</p>' +
        '<textarea id="nb-desc" rows="2" maxlength="80" placeholder="比如「想要带 888 的发财名」"></textarea><button type="button" class="nm-go nb-gen" id="nb-gen">🤖 让 AI 出一批名字</button>' + ONE_H + "</div>";
      var ag = document.getElementById("nb-gen");
      ag.onclick = function () {
        if (busy) return;
        var myOpen = openSeq, myPane = ++paneSeq, myMode = mode;
        var d = document.getElementById("nb-desc").value.trim() || "随机生成：吉利、好记、口语化的中文名";
        ag.disabled = true; say("AI 想名字中…");
        fetch("/api/name-ideas", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ desc: d, n: 12 }) }).then(function (r) { return r.json(); }).then(function (j) {
          if (myOpen !== openSeq || myPane !== paneSeq || myMode !== mode || !document.getElementById("nb-desc")) return;
          if (j.error) { ag.disabled = false; return say(j.error, true); }
          var ns = (j.names || []).map(function (s) { return String(s).trim().toLowerCase(); }).filter(Boolean);
          if (!ns.length) { ag.disabled = false; return say("AI 没想出合规的名字，再点一次或换个说法", true); }
          say("查可用中…");
          check(ns, function (err) {
            if (myOpen !== openSeq || myPane !== paneSeq || myMode !== mode || !document.getElementById("nb-desc")) return;
            ag.disabled = false;
            if (err) return say(err, true);
            var ok = ns.filter(function (n, i) { return avail[n] === 1 && H().valid(n) && ns.indexOf(n) === i; });
            if (!ok.length) return say("这一批都被人注册了，再点一次换一批", true);
            candSeq++; cands = ok; picked = Object.create(null); picked[ok[0]] = 1; say(""); drawCand();
          });
        }).catch(function () { if (myOpen === openSeq && myPane === paneSeq) { ag.disabled = false; say("AI 现在没空，稍后再试", true); } });
      };
    } else if (mode === "num") {
      p.innerHTML = '<div class="nb-f"><label>要几个 <input id="nb-cnt" type="number" min="1" max="50" value="10" inputmode="numeric"></label>' +
        '<label>几位数 <select id="nb-len"><option value="0">随机（5～10 位）</option><option value="5">5 位</option><option value="6">6 位</option><option value="7">7 位</option><option value="8">8 位</option><option value="9">9 位</option><option value="10">10 位</option></select></label>' +
        '<label>花样 <select id="nb-kind"><option value="rand">随机</option><option value="seq">按顺序连号</option><option value="aaa">带豹子（111）</option><option value="abc">带顺子（123）</option><option value="aabb">带对子（1122）</option></select></label>' +
        '<label>开头 <input id="nb-head" placeholder="如 88" maxlength="4" inputmode="numeric"></label><label>结尾 <input id="nb-tail" placeholder="如 8" maxlength="4" inputmode="numeric"></label>' +
        '<label class="nb-chk"><input id="nb-has8" type="checkbox" checked> 要带 8</label><label class="nb-chk"><input id="nb-no4" type="checkbox" checked> 不要 4</label>' +
        '<button type="button" class="nm-go nb-gen" id="nb-gen">生成并查可用</button></div>';
      document.getElementById("nb-gen").onclick = function () {
        if (busy) return;
        var f = { count: Math.min(50, Math.max(1, Number(document.getElementById("nb-cnt").value) || 10)), kind: document.getElementById("nb-kind").value, len: Number(document.getElementById("nb-len").value) || 0, head: document.getElementById("nb-head").value.replace(/\D/g, ""), tail: document.getElementById("nb-tail").value.replace(/\D/g, ""), has8: document.getElementById("nb-has8").checked, no4: document.getElementById("nb-no4").checked };
        addCands(genNums(f));
      };
    } else if (mode === "ai") {
      p.innerHTML = '<div class="nb-f"><textarea id="nb-desc" rows="3" maxlength="80" placeholder="不填就随机出一批，多点几次，只勾喜欢的注册。想要特别的就写一句，比如「玩 AiLGNS 的，想要带 888 的发财名」"></textarea>' +
        '<label>要几个 <input id="nb-cnt" type="number" min="5" max="40" value="20" inputmode="numeric"></label><button type="button" class="nm-go nb-gen" id="nb-gen">🎲 随机生成能注册的名字</button></div>';
      document.getElementById("nb-desc").oninput = function () { var b = document.getElementById("nb-gen"); if (b) b.textContent = this.value.trim() ? "让 AI 按描述出主意" : "🎲 随机生成能注册的名字"; };
      document.getElementById("nb-gen").onclick = function () {
        if (busy) return;
        var myOpen = openSeq, myPane = ++paneSeq, myMode = mode;
        var d = document.getElementById("nb-desc").value.trim() || "随机生成：吉利、好记、口语化的中文名";
        var b = document.getElementById("nb-gen"); b.disabled = true; say("AI 想名字中…");
        fetch("/api/name-ideas", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ desc: d, n: Number(document.getElementById("nb-cnt").value) || 20 }) }).then(function (r) { return r.json(); }).then(function (j) {
          if (myOpen !== openSeq || myPane !== paneSeq || myMode !== mode) return;
          b.disabled = false; if (j.error) return say(j.error, true); if (!j.names || !j.names.length) return say("AI 没想出合规的名字，再点一次或换个说法", true);
          var norm = j.names.map(function (s) { return String(s || "").trim().toLowerCase(); }).filter(Boolean);
          if (!norm.length) return say("AI 没想出合规的名字，再点一次或换个说法", true);
          say(""); addCands(norm);
        }).catch(function () { if (myOpen === openSeq && myPane === paneSeq) { b.disabled = false; say("AI 现在没空，稍后再试", true); } });
      };
    } else {
      p.innerHTML = '<div class="nb-f"><textarea id="nb-own" rows="4" placeholder="一行一个名字，不用写 .ailgns"></textarea><button type="button" class="nm-go nb-gen" id="nb-gen">加入并查可用</button></div>';
      document.getElementById("nb-gen").onclick = function () {
        if (busy) return;
        var ns = document.getElementById("nb-own").value.split(/[\n,，\s]+/).map(function (s) { return s.trim().toLowerCase().replace(/\.(ailgns|lgns)$/, ""); }).filter(Boolean);
        if (!ns.length) return say("先填几个名字", true);
        addCands(ns);
      };
    }
  }
  var cands = [];
  var ONE_H = '<p class="muted nb-oneh">从这个通道注册的域名不算极速票，可以一个接一个注册；想要极速票请到「极速预言家」页买票。</p>'; /* 只注册 1 个：三种挑法下面都带这句 */
  function addCands(ns) {
    var h = H(), fresh = [], myOpen = openSeq, myMode = mode, myCand = candSeq;
    var room = Math.max(0, MAX_ROBOT_NAMES - cands.length);
    ns.forEach(function (n) { if (fresh.length < room && cands.indexOf(n) < 0) { cands.push(n); fresh.push(n); } });
    if (!fresh.length) return say(room <= 0 ? "列表已达上限（" + MAX_ROBOT_NAMES + " 个），请先提交或清空列表" : "这些名字已经在列表里了");
    say("查可用中…");
    check(fresh, function (err) {
      if (myOpen !== openSeq || myMode !== mode || myCand !== candSeq) return;
      if (err) {
        cands = cands.filter(function (x) { return fresh.indexOf(x) < 0; });
        return say(err, true);
      }
      fresh.forEach(function (n) { if (cands.indexOf(n) >= 0 && avail[n] === 1 && h.valid(n)) picked[n] = 1; }); // 仅勾选仍属当前候选集的可注册名
      say(""); drawCand();
    });
  }
  function drawCand() {
    var el = document.getElementById("nb-cand"); if (!el) return;
    if (simple) { // 极简买票：只列出挑好的名字（都是能注册的），不给勾选
      el.innerHTML = cands.length ? '<p class="nb-tkl">随机挑好 <b>' + cands.length + "</b> 个能注册的域名：" + cands.slice(0, 30).map(function (n) { return "<i>" + esc(n) + "</i>"; }).join("") + (cands.length > 30 ? " <small>…等 " + cands.length + " 个</small>" : "") + ' <button type="button" class="link" id="nb-re">🎲 换一批</button></p>' : "";
      var re = document.getElementById("nb-re"); if (re) re.onclick = function () { if (box && box.__roll) box.__roll(); };
      botStatus(); sum(); return;
    }
    if (one) { // 只注册 1 个：只列挑好的那一个，不给勾选
      el.innerHTML = !cands.length ? "" : cands.length === 1 ? '<p class="nb-tkl">挑好了：<i>' + esc(cands[0]) + ".ailgns</i></p>" :
        '<p class="muted nb-onep">都能注册，点一个你喜欢的：</p><ul class="nb-list">' + cands.map(function (n) { return '<li><label><input type="radio" name="nb-one1" data-n="' + esc(n) + '"' + (picked[n] ? " checked" : "") + '> <b>' + esc(n) + '</b><small>.ailgns</small></label><em>' + price(n) + ' DAI/年</em></li>'; }).join("") + "</ul>";
      el.querySelectorAll("input[data-n]").forEach(function (c) { c.onchange = function () { if (busy) return; picked = Object.create(null); picked[c.getAttribute("data-n")] = 1; sum(); }; });
      botStatus(); sum(); return;
    }
    if (!cands.length) { el.innerHTML = '<p class="muted">上面生成或填入名字，能注册的会自动勾上。</p>'; botStatus(); sum(); return; }
    el.innerHTML = '<div class="nb-tools"><button type="button" class="link" id="nb-all">全选能注册的</button> · <button type="button" class="link" id="nb-none">全不选</button> · <button type="button" class="link" id="nb-clear">清空列表</button></div>' +
      '<ul class="nb-list">' + cands.map(function (n) {
        var st = avail[n], p = price(n);
        var tag = st === 1 ? '<i class="nb-ok">可注册</i>' : st === 0 ? '<i class="nb-no">已有人</i>' : st === -1 ? '<i class="nb-no">不合规</i>' : '<i class="muted">查询中</i>';
        return '<li' + (st === 1 ? "" : ' class="off"') + '><label><input type="checkbox" data-n="' + esc(n) + '"' + (picked[n] ? " checked" : "") + (st === 1 ? "" : " disabled") + '> <b>' + esc(n) + '</b><small>.ailgns</small></label>' + tag + '<em>' + p + ' DAI/年</em></li>';
      }).join("") + "</ul>";
    el.querySelectorAll("input[data-n]").forEach(function (c) { c.onchange = function () { if (busy) { c.checked = !!picked[c.getAttribute("data-n")]; return; } var n = c.getAttribute("data-n"); if (c.checked && avail[n] === 1) picked[n] = 1; else delete picked[n]; sum(); }; });
    document.getElementById("nb-all").onclick = function () { if (busy) return; cands.forEach(function (n) { if (avail[n] === 1) picked[n] = 1; }); drawCand(); };
    botStatus();
    document.getElementById("nb-none").onclick = function () { if (busy) return; candSeq++; picked = Object.create(null); drawCand(); };
    document.getElementById("nb-clear").onclick = function () { if (busy) return; candSeq++; cands = []; picked = Object.create(null); drawCand(); };
    sum();
  }
  function sum() {
    var el = document.getElementById("nb-sum"), go = document.getElementById("nb-go"); if (!el || !go) return;
    var n = list().length, t = total();
    var curAcct = curWallet();
    syncActiveWallet(curAcct);
    el.innerHTML = n ? "选了 <b>" + n + "</b> 个 · 1 年 · 共 <b>" + t + " DAI</b>" + (jpNo ? " · <em>领奖用的名字，不算极速票</em>" : n >= 2 ? " · 送 <b>" + t + "</b> 张极速票" : pairing() ? " · 和刚注册的那个凑成一对，两个都算票" : " · <em>只选 1 个没有极速票，至少 2 个</em>") : "还没选";
    if (one) el.innerHTML = n ? "共 <b>" + t + " DAI</b> · 1 年" + (jpNo ? " · <em>领奖用的名字，注册费进每日大奖奖池</em>" : " · 注册费 95% 进每日预言家奖池") : "";
    if (simple) el.innerHTML = n ? (jpNo ? "共 <b>" + t + " DAI</b> · <em>领奖用的名字，不算极速票</em>" : n === 1 ? (pairing() ? "共 <b>" + t + " DAI</b>，和刚才那个凑成一对，两个都算票" : "共 <b>" + t + " DAI</b> · <em>只选 1 个没有极速票，至少 2 个</em>") : "共 <b>" + t + " DAI</b> = <b>" + t + "</b> 张票") : "";
    var tooMany = n > 50, tooManyBot = n > MAX_ROBOT_NAMES;
    var otherLock = curAcct ? getOtherTabLock(curAcct) : null;
    if (otherLock) {
      reconcileOrphanLock(curAcct);
      if (lockRedrawTimer) clearTimeout(lockRedrawTimer);
      lockRedrawTimer = setTimeout(function () { lockRedrawTimer = null; if (box) sum(); }, Math.max(500, TX_LOCK_TTL - (Date.now() - otherLock.t) + 250));
    } else if (lockRedrawTimer) {
      clearTimeout(lockRedrawTimer); lockRedrawTimer = null;
    }
    var hasProv = hasProvisionalPend(activePend);
    if (hasProv) stackAuth = null;
    var stackOk = isStackAllowed(curAcct, activePend);
    var goLocked = activePend.length > 0 || !!otherLock;
    var botLocked = (activePend.length > 0 && !stackOk) || hasProv || !!otherLock;
    if (n > 0 && go.dataset.fin) delete go.dataset.fin;
    if (!(n === 0 && go.dataset.fin === "1")) {
      go.disabled = !n || busy || tooMany || goLocked;
      var simplePayLabel = jpNo ? "付 " + t + " DAI 注册（领奖用）" : (n === 1 && !pairing() ? "付 " + t + " DAI 注册（1 个无票）" : "付 " + t + " DAI 买 " + t + " 张票");
      go.innerHTML = otherLock ? "⏳ 另一标签页正在发起付款或委托<small>请先完成另一页面的操作，避免重复扣款</small>" : goLocked ? "⏳ 请先等待或取消排队中的机器人委托<small>避免同时机器人扣款 + 手动付款造成重复扣款</small>" : tooMany ? "自己点付款<small>超过 50 个域名，钱包要确认 " + (n + 1) + " 次，太多了；请用下面的机器人代点</small>" : n ? (simple ? simplePayLabel : one ? "付 " + t + " DAI 注册这个域名" : "自己点：注册这 " + n + " 个（" + t + " DAI）") + "<small>钱包要确认 " + (n + 1) + " 次（授权 1 次 + 每个名字 1 次）</small>" : simple ? "付款" : "注册选中的";
      go.onclick = run;
    }
    var bt = document.getElementById("nb-bot");
    if (bt) {
      bt.disabled = !n || busy || tooManyBot || botLocked;
      if (tooManyBot) {
        bt.innerHTML = "🤖 一次最多委托 " + MAX_ROBOT_NAMES + " 个域名<small>当前已选 " + n + " 个，请减少勾选分批提交</small>";
      } else if (otherLock) {
        bt.innerHTML = "⏳ 另一标签页正在发起付款或委托<small>请先完成另一页面的操作，避免重复下单扣款</small>";
      } else if (hasProv) {
        bt.innerHTML = "⏳ 正在核对刚才提交的机器人委托<small>为防网络丢响应重复扣款，请稍候核对完成</small>";
      } else if (botLocked) {
        bt.innerHTML = "⏳ 已有 " + activePend.length + " 笔机器人委托排队中<small>请先等当前委托完成或取消，避免重复下单扣款</small>";
      } else {
        bt.innerHTML = n ? "🤖 交给机器人代点<small>钱包只确认 2 次（授权 1 次 + 签名 1 次），" + (n > 20 ? "机器人一分钟大约注册 10 个，" + n + " 个大约要 " + Math.ceil(n / 10) + " 分钟；注册好一批，票就先到一批" : "一般半分钟内替你注册完，有实时进度条") + "</small>" : "🤖 交给机器人代点";
      }
      bt.onclick = robot;
    }
    drawBotHint();
  }
  var pairAt = 0, pairAcct = "";
  var jpNo = false; /* 这个钱包正在领神算子大奖（/api/fast 的 me.jp）：现在注册的名字是领奖用的，不算极速票 */
  var JP_MSG = "这些是领奖用的名字，注册费进每日大奖奖池，不算极速票。回销毁页把它们烧掉就能领奖。";
  function pairing(a) { var who = lowAddr(a) || curWallet(); return pairAt > 0 && pairAcct && pairAcct === who && Date.now() - pairAt < 540000; }
  function oneLeft(a) {
    pairAt = Date.now(); pairAcct = lowAddr(a) || curWallet();
    var b = document.getElementById("nb-go"); if (!b) return;
    b.dataset.fin = "1";
    b.disabled = false; b.innerHTML = "再补 1 个，两个都算票<small>要在 10 分钟内注册上；点这里随机挑一个能注册的</small>";
    b.onclick = function () {
      if (busy) return;
      var myOpen = openSeq;
      b.disabled = true; say("正在挑一个能注册的域名…");
      pickFree(1, function (err, got) {
        if (myOpen !== openSeq) return;
        if (err || !got.length) { b.disabled = false; return say(err || "没挑到，再点一次", true); }
        delete b.dataset.fin;
        candSeq++; cands = got.slice(); picked = Object.create(null); picked[got[0]] = 1; drawCand();
        say("挑好了：" + got[0] + ".ailgns。点下面的按钮付款；10 分钟内注册上，两个的票一起到。");
      });
    };
  }
  // ---------- 🤖 机器人代点 ----------
  var REG = "0x21425f852a1e0fb798fb9ebeb288def27bc0f2d1";
  function botText(names, total, a, day, nonce) { return "AiLGNS 代注册委托\n请机器人帮我注册（各 1 年，DAI 付款）：" + names.join("、") + "\n共 " + total + " DAI\n我的地址：" + a + "\n日期：" + day + (nonce ? "\n委托编号：" + nonce : ""); }
  function cancelBotText(id, a, day) { return "AiLGNS 取消代注册委托\n我要取消尚未开工的代注册排队委托：" + id + "\n我的地址：" + a + "\n日期：" + day; }
  function bjDay() { return new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10); }
  var jpAsk = "", jpAskAt = 0;
  function jpProbe() {
    try {
      var a = curWallet(); if (!a) return;
      if (jpAsk === a && Date.now() - jpAskAt < 60000) return;
      if (jpAsk !== a) jpNo = false;
      jpAsk = a; jpAskAt = Date.now();
      fetch("/api/fast?a=" + a, { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
        if (!j || jpAsk !== a || !sameWallet(a)) return;
        var was = jpNo; jpNo = !!(j.me && j.me.jp); if (jpNo !== was && box) sum();
      }, function () {});
    } catch (e) {}
  }
  function drawBotHint() {
    var el = document.getElementById("nb-botst"); if (!el) return;
    var curAcct = curWallet();
    var otherLock = curAcct ? getOtherTabLock(curAcct) : null;
    if (otherLock) {
      el.innerHTML = '<span class="nb-stack-tip">⏳ 当前钱包在另一标签页正在发起' + (otherLock.kind === "manual" ? "手动付款" : "机器人委托") + '，已暂锁本页提交，请勿重复支付</span>';
      return;
    }
    if (!activePend.length) { el.innerHTML = ""; return; }
    var hasProv = hasProvisionalPend(activePend);
    var extra = activePend.length > 1 ? "（共 " + activePend.length + " 笔排队中，剩余 " + activePend.reduce(function (s, o) { return s + (Array.isArray(o.todo) ? o.todo.length : (o.names || []).length); }, 0) + " 个名字）" : "";
    if (hasProv) {
      el.innerHTML = '<span class="nb-stack-tip">⏳ 正在核对刚才的机器人委托提交结果，请稍候片刻，切勿重复下单 · <button type="button" class="link" id="nb-recheck-pend">刷新排队状态</button></span>';
      var rb = document.getElementById("nb-recheck-pend");
      if (rb) rb.onclick = function () { botStatus(); };
      return;
    }
    if (one) {
      el.innerHTML = '<span class="nb-stack-tip">⏳ 当前钱包有进行中的机器人委托' + esc(extra) + '，请先等完成或取消后再手动注册</span>';
      return;
    }
    if (!isStackAllowed(curAcct, activePend)) {
      el.innerHTML = '<span class="nb-stack-tip">为防止重复扣款，已锁定重复提交' + esc(extra) + ' · <button type="button" class="link" id="nb-unlock-stack">仍要额外叠加一笔新委托</button></span>';
      var ub = document.getElementById("nb-unlock-stack");
      if (ub) ub.onclick = function () {
        var acct = curWallet();
        if (!acct || hasProvisionalPend(activePend)) return;
        stackAuth = { acct: acct, idsKey: pendIdsKey(activePend) };
        sum();
      };
    } else {
      el.innerHTML = '<span class="nb-stack-tip">⚠️ 已解锁叠加机器人委托' + esc(extra) + '（将与现有委托一并授权扣款）</span>';
    }
  }
  function mergeServerPending(acct, serverList) {
    var addr = lowAddr(acct);
    if (!addr || !Array.isArray(serverList)) return;
    if (curWallet() && curWallet() !== addr) return;
    syncActiveWallet(addr);
    // 记录已知单调 started 标记，防止列表刷新丢失 working 态
    var prevStarted = {};
    if (activePendAcct === addr) {
      activePend.forEach(function (o) {
        if (o && o.id && (o._started || o.state === "working" || o.startedAt || (o.done && o.done.length) || (watchId && o.id === watchId && watchMeta && watchMeta.started))) prevStarted[o.id] = 1;
      });
    }
    var srvPend = [], srvById = Object.create(null), srvByNonce = Object.create(null), termIds = Object.create(null);
    serverList.forEach(function (o) {
      if (!o || typeof o !== "object" || typeof o.id !== "string" || !o.id) return;
      if (prevStarted[o.id] || o.state === "working" || o.startedAt || (o.done && o.done.length)) o._started = true;
      srvById[o.id] = o;
      if (o.nonce) srvByNonce[o.nonce] = o;
      if (finishedIds[o.id]) { termIds[o.id] = 1; return; }
      if (isPendingState(o.state)) srvPend.push(o);
      else if (isTerminalState(o.state)) { termIds[o.id] = 1; delete watchGaveUp[o.id]; }
    });
    // 本地持久记录：仅明确终态才删除；命中任何在途单（含真实单与暂存单）均同步回写最新进度与剩余明细到 localStorage（修复 R3-1）
    var stored = loadLocalPend(addr), keepLocal = [], seenId = Object.create(null);
    srvPend.forEach(function (o) { seenId[o.id] = 1; });
    stored.forEach(function (o) {
      if (finishedIds[o.id]) { dropLocalPend(addr, o.id, o.nonce); return; }
      var hit = srvById[o.id] || (o.nonce && srvByNonce[o.nonce]);
      if (!hit) { keepLocal.push(o); seenId[o.id] = 1; return; }
      if (isTerminalState(hit.state) || finishedIds[hit.id]) { dropLocalPend(addr, o.id, o.nonce); return; }
      if (isPendingState(hit.state)) {
        if (hit.id) {
          var synced = {
            id: hit.id, nonce: o.nonce || hit.nonce, a: addr,
            names: Array.isArray(hit.names) ? hit.names : (Array.isArray(o.names) ? o.names : null),
            todo: Array.isArray(hit.todo) ? hit.todo : undefined,
            done: Array.isArray(hit.done) ? hit.done : [],
            fail: Array.isArray(hit.fail) ? hit.fail : [],
            failn: Array.isArray(hit.failn) ? hit.failn : [],
            total: Number(hit.total) || o.total || 0,
            t: normTs(hit.t || o.t), state: hit.state, startedAt: hit.startedAt, _started: !!hit._started, _local: true,
          };
          if (!Array.isArray(synced.names) && !Array.isArray(synced.todo)) synced._detailUnknown = true;
          if (!saveOnePend(addr, synced) && isProvisionalItem(o)) {
            saveOnePend(addr, { id: hit.id, nonce: o.nonce || hit.nonce, a: addr, names: null, _detailUnknown: true, total: synced.total, t: synced.t, state: synced.state, _local: true });
          }
        }
        return; // 已在 srvPend 中体现
      }
      // 缺失或未知 state：不按终态删除，保守保留本地锁
      keepLocal.push(o); seenId[o.id] = 1;
    });
    // 保留当前钱包已监控或已开工但本次列表未出现且未确认终态的订单，防提前解锁
    var carry = [];
    if (activePendAcct === addr) {
      activePend.forEach(function (o) {
        if (!o || !o.id || seenId[o.id] || termIds[o.id] || finishedIds[o.id] || isProvisionalItem(o)) return;
        var isWatched = watchId && o.id === watchId && (Date.now() - normTs(o.t) <= 1260000 || (watchMeta && (watchMeta.started || watchMeta.s === "working")));
        var isKnownWork = o.state === "working" || o._started || o.startedAt || (o.done && o.done.length);
        if (isWatched || isKnownWork) { carry.push(o); seenId[o.id] = 1; }
      });
    }
    activePend = keepLocal.concat(srvPend).concat(carry);
    if (!activePend.length || !isStackAllowed(addr, activePend)) stackAuth = null;
  }
  function firstRealPending(arr) {
    var xs = arr || activePend;
    for (var i = 0; i < xs.length; i++) {
      if (xs[i] && xs[i].id && !isProvisionalItem(xs[i]) && !watchGaveUp[xs[i].id] && !finishedIds[xs[i].id]) return xs[i];
    }
    return null;
  }
  function scheduleSlowPoll(myOpen) {
    if (slowPollTimer) return;
    slowPollTimer = setTimeout(function () {
      slowPollTimer = null;
      if (!box || myOpen !== openSeq) return;
      if (!Object.keys(watchGaveUp).length) return;
      botStatus();
    }, 60000);
  }
  function scheduleProvRetry(myOpen, acct) {
    if (provRetryTimer) return;
    provRetryTimer = setTimeout(function () {
      provRetryTimer = null;
      if (box && myOpen === openSeq && !watchId && hasProvisionalPend(activePend) && sameWallet(acct)) botStatus();
    }, 4000);
  }
  function botStatus() {
    jpProbe();
    var acct = curWallet();
    if (!box || !acct) return;
    syncActiveWallet(acct);
    flushBatchMarkQueue(acct);
    var myOpen = openSeq, myStatusSeq = ++botStatusSeq;
    var loc = loadLocalPend(acct);
    if (loc.length && !activePend.length) { activePend = loc.slice(); sum(); }
    var first0 = firstRealPending();
    if (first0 && !watchId && box) {
      watchOrder(first0.id, acct, null, normTs(first0.t), (first0.names || []).length || first0.leftCount || 0, first0);
    }
    fetch("/api/reg-order?a=" + acct, { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error("status " + r.status);
      return r.json();
    }).then(function (j) {
      if (!box || myOpen !== openSeq || myStatusSeq !== botStatusSeq || !sameWallet(acct)) return;
      var l = parseRegOrderList(j);
      if (!l) {
        if (Object.keys(watchGaveUp).length && activePend.length) scheduleSlowPoll(myOpen);
        if (!watchId && hasProvisionalPend(activePend)) scheduleProvRetry(myOpen, acct);
        return;
      }
      mergeServerPending(acct, l);
      sum();
      if (Object.keys(watchGaveUp).length && activePend.length) scheduleSlowPoll(myOpen);
      if (watchId && watchBox === box) return;
      var first1 = firstRealPending();
      if (first1 && box) {
        watchOrder(first1.id, acct, null, normTs(first1.t), (first1.names || []).length || first1.leftCount || 0, first1);
      } else if (hasProvisionalPend(activePend)) {
        scheduleProvRetry(myOpen, acct);
      }
    }).catch(function () {
      if (box && myOpen === openSeq && myStatusSeq === botStatusSeq && sameWallet(acct)) {
        if (Object.keys(watchGaveUp).length && activePend.length) scheduleSlowPoll(myOpen);
        if (!watchId && hasProvisionalPend(activePend)) scheduleProvRetry(myOpen, acct);
      }
    });
  }
  var watchId = "", watchBox = null;
  function botEta(n) { return 4 + Math.ceil(n / 5) * 2 + n; }
  function removePendingId(a, id) {
    dropLocalPend(a, id);
    delete watchGaveUp[id];
    finishedIds[id] = Date.now();
    activePend = activePend.filter(function (o) { return o.id !== id; });
    if (!activePend.length || !isStackAllowed(a, activePend)) stackAuth = null;
    sum();
  }
  function cancelOrder(id, a, onDone) {
    if (cancelBusy) return;
    var h = H();
    cancelBusy = true;
    var btn = document.querySelector("#nb-prog .nb-cancel-btn");
    if (btn) { btn.disabled = true; btn.textContent = "⏳ 请在钱包签名取消…"; }
    say("✍️ 请在钱包确认签名取消排队（不扣钱、不花 Gas）");
    h.connect().then(function () {
      var curA = lowAddr(h.account());
      if (curA !== lowAddr(a)) throw new Error("请切回下单的钱包再取消排队");
      var day = bjDay();
      return h.sign(cancelBotText(id, curA, day)).then(function (sig) {
        return fetch("/api/reg-order", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "cancel", id: id, a: curA, day: day, sig: sig }),
        }).then(function (r) {
          return r.json().then(function (j) { return { status: r.status, ok: r.ok, data: j || {} }; });
        });
      });
    }).then(function (res) {
      if (res.ok && res.data.ok) {
        if (res.data.syncedBot !== true && res.data.already !== true) {
          say("⏳ 取消请求已登记，正在向机器人确认未开工状态，请稍候核对，切勿重复下单");
          botStatus();
          if (btn) { btn.textContent = "🛑 取消排队（未扣钱）"; btn.disabled = false; }
          return;
        }
        removePendingId(a, id);
        onDone(null, res.data);
      } else if (res.status === 409) {
        say(res.data.error || "🤖 机器人刚刚已开始为你上链注册，请等待几秒看实时进度");
        if (watchMeta) { watchMeta.s = res.data.state || "working"; watchMeta.started = true; }
        if (btn) { btn.textContent = "🛑 取消排队（未扣钱）"; btn.disabled = false; }
      } else {
        throw new Error(res.data.error || "取消失败，请稍后重试");
      }
    }).catch(function (e) {
      say(String((e && e.message) || e), true);
      if (btn) { btn.disabled = false; btn.textContent = "🛑 取消排队（未扣钱）"; }
    }).then(function () { cancelBusy = false; });
  }
  function progDraw(n, got, t0, fin, meta) {
    var st = document.getElementById("nb-st"), el = document.getElementById("nb-prog");
    if (!el && st) {
      el = document.createElement("div");
      el.id = "nb-prog";
      el.innerHTML = '<div class="nb-bar"><i></i></div><p class="nb-pt"></p><div class="nb-act-row" hidden><button type="button" class="nb-cancel-btn">🛑 取消排队（未扣钱）</button><span class="nb-act-tip"></span></div>';
      st.parentNode.insertBefore(el, st);
    }
    if (!el) return;
    var m = meta || {};
    var sec = Math.max(0, Math.round((Date.now() - t0) / 1000));
    var eta = botEta(n);
    var botDown = m.botAlive === false;
    var chainBad = m.chainOk === false;
    var isWorking = m.s === "working" || got > 0;
    var slowQueue = !fin && !isWorking && (sec >= 25 || botDown || chainBad);
    var p;
    if (fin) {
      p = fin.ok ? 1 : (n ? Math.min(1, got / n) : 0);
    } else if (isWorking) {
      // 真实开工进度：按已完成数 + 当前进行中的 1 笔柔和估算，绝不虚报 95%
      p = n ? Math.min((got + 0.85) / n, Math.max(got / n, Math.min(sec / eta, 0.92))) : 0.2;
    } else {
      // 排队中（尚未扣款）：保持诚实的低位排队脉冲，不假装马上跑满
      p = slowQueue ? 0.14 : Math.min(0.18, 0.06 + sec * 0.005);
    }
    el.className = "nb-prog" + (fin ? (fin.ok ? " ok" : " bad") : (slowQueue ? " warn" : ""));
    el.querySelector("i").style.width = (Math.max(fin && !fin.ok ? 0 : 0.06, p) * 100).toFixed(1) + "%";
    var txt;
    if (fin) {
      txt = fin.t;
    } else if (isWorking) {
      var stg = m.stage ? " · " + m.stage : "";
      txt = "🤖 机器人正在上链注册：已好 " + got + " / " + n + " 个 · 已等 " + sec + " 秒" + stg;
    } else if (botDown) {
      txt = "⚠️ " + (m.errHint || "机器人服务暂时无响应") + " · 已排队 " + sec + " 秒（尚未扣款，请勿重复提交）";
    } else if (chainBad) {
      txt = "⚠️ " + (m.errHint || "链上节点拥堵，正在切换官方节点") + " · 已排队 " + sec + " 秒（尚未扣款）";
    } else if (sec >= 25) {
      txt = "⏳ 排队较久（已等 " + sec + " 秒，尚未扣款）· 请勿退出重下！可继续等，或点下方取消排队改用自己点付款";
    } else {
      var qInfo = m.queueDepth > 1 ? "前面还有 " + (m.queueDepth - 1) + " 单，" : "";
      txt = "🤖 机器人已接单排队中：" + qInfo + "已等 " + sec + " 秒（未开工前可随时取消，20 分钟未开工自动作废）";
    }
    el.querySelector(".nb-pt").textContent = txt;
    var actRow = el.querySelector(".nb-act-row");
    var cbtn = el.querySelector(".nb-cancel-btn");
    var tip = el.querySelector(".nb-act-tip");
    if (actRow && cbtn && tip) {
      var canCancel = !fin && !isWorking && !m.started && (sec >= 8 || botDown || chainBad);
      actRow.hidden = !canCancel;
      if (canCancel && !cancelBusy) {
        cbtn.disabled = false;
        cbtn.textContent = "🛑 取消排队（未扣钱）";
        tip.textContent = slowQueue ? "取消后可直接点上方「自己点付款」马上到账" : "未开始上链前可免费撤单";
      }
    }
  }
  function watchOrder(id, a, base, t0, n, initOrder) {
    if (!id || String(id).indexOf("prov:") === 0 || !box || finishedIds[id]) return;
    if (watchId === id && watchBox === box) return; // 防同单重复启动双轮询
    t0 = normTs(t0);
    var myBox = box, myOpen = openSeq, wasSimple = simple, wasStay = stay, wasJpNo = jpNo;
    var got = (initOrder && Array.isArray(initOrder.done)) ? initOrder.done.length : 0;
    var n0 = (Number.isSafeInteger(n) && n > 0) ? n : 0, fin = false, k = 0, hintedLarge = false, reconcileTries = 0;
    var startedFlag = !!(initOrder && (initOrder.state === "working" || initOrder._started || (Array.isArray(initOrder.done) && initOrder.done.length) || (Array.isArray(initOrder.fail) && initOrder.fail.length) || initOrder.startedAt));
    var meta = { s: startedFlag ? "working" : "queued", stage: "", botAlive: true, chainOk: true, queueDepth: 0, activeOrder: false, errHint: "", started: startedFlag };
    if (Date.now() - t0 > 14400000) {
      watchGaveUp[id] = Date.now();
      progDraw(n0, got, t0, { ok: false, t: "⏳ 等待时间过长，请到站内信查看最终结果后再操作 📬" }, meta);
      scheduleSlowPoll(myOpen);
      return;
    }
    watchId = id; watchBox = box; watchMeta = meta;
    var live = function () { return box && box === myBox && myOpen === openSeq && watchId === id && sameWallet(a); };
    function resumeNextOrProv(delayMs) {
      if (box !== myBox || myOpen !== openSeq || !sameWallet(a)) return;
      setTimeout(function () {
        if (box !== myBox || myOpen !== openSeq || watchId || !sameWallet(a)) return;
        var nxt = firstRealPending();
        if (nxt) watchOrder(nxt.id, curWallet() || a, null, normTs(nxt.t), (nxt.names || []).length || nxt.leftCount || 0, nxt);
        else if (hasProvisionalPend(activePend)) botStatus();
      }, delayMs);
    }
    function bindCancel() {
      var cbtn = document.querySelector("#nb-prog .nb-cancel-btn");
      if (cbtn) {
        cbtn.onclick = function () {
          if (!live() || fin) return;
          cancelOrder(id, a, function (err, data) {
            if (!live() || fin) return;
            fin = true; watchId = ""; watchMeta = null;
            progDraw(n0, 0, t0, { ok: false, t: "🛑 已取消排队（未扣任何 DAI），现在可以重新下单或改用自己点付款" }, meta);
            say("✅ 已取消排队，未扣任何 DAI。现在可以直接重新挑名或改用自己点付款。");
            resumeNextOrProv(600);
          });
        };
      }
    }
    var anim = setInterval(function () { if (!live() || fin) { clearInterval(anim); return; } if (n0) { progDraw(n0, got, t0, null, meta); bindCancel(); } }, 1000);
    if (n0) { progDraw(n0, got, t0, null, meta); bindCancel(); }
    function prog(cnt, d) {
      n0 = (Number.isSafeInteger(cnt) && cnt > 0) ? cnt : n0;
      got = Math.max(got, Number.isSafeInteger(d) && d >= 0 ? d : 0);
      if (got > 0) meta.started = true;
      progDraw(n0, got, t0, null, meta); bindCancel();
      if (n0 > 20 && !hintedLarge) { hintedLarge = true; say("名字多，可以关掉这个窗口，注册好的票会自动到账，结果发站内信 📬"); }
    }
    function normStrArr(arr) {
      if (!Array.isArray(arr)) return [];
      var out = [], seen = Object.create(null);
      arr.forEach(function (x) { if (typeof x === "string" && x && !seen[x]) { seen[x] = 1; out.push(x); } });
      return out;
    }
    function stopNonDone(state, reason, doneIn, failIn) {
      if (fin) return;
      var done = normStrArr(doneIn), fail = normStrArr(failIn);
      if (done.length > 0) return finish(n0, done, fail);
      fin = true; watchId = ""; watchMeta = null;
      removePendingId(a, id);
      var msg;
      if (got > 0) {
        msg = "⚠️ 委托已终止（此前已观察到 " + got + " 个上链记录，最终结果与扣款明细请以站内信与链上账本为准）";
      } else {
        msg = state === "expired"
          ? "⏰ 排队超过 20 分钟已自动作废（未扣任何 DAI），请重新发起或改用自己点付款"
          : "🛑 委托已取消（未扣任何 DAI），可重新下单或改用自己点付款";
      }
      progDraw(n0, got, t0, { ok: false, t: msg }, meta);
      say(reason ? msg + "（" + reason + "）" : msg, state === "expired" || got > 0);
      resumeNextOrProv(600);
    }
    function finish(cnt, doneIn, failIn) {
      if (fin) return;
      var done = normStrArr(doneIn), fail = normStrArr(failIn);
      var totalCnt = (Number.isSafeInteger(cnt) && cnt > 0) ? cnt : Math.max(n0, done.length + fail.length);
      fin = true; watchId = ""; watchMeta = null; n0 = totalCnt;
      markUsedNames(done, myBox); // B-1-1: 已成功名永久标记为已占用且清除勾选，杜绝解封后重勾再付
      removePendingId(a, id);
      var allExact = n0 > 0 && done.length >= n0 && fail.length === 0;
      var barTxt = done.length
        ? (allExact ? "✅ 全部注册好了：" + done.length + " / " + n0 + " 个"
          : (fail.length ? "✅ 注册好 " + done.length + " 个，没成功 " + fail.length + " 个（原因见下面）"
            : "✅ 已注册 " + done.length + " / " + n0 + " 个（其余明细请以站内信核对为准）"))
        : "机器人没注册成，原因见下面";
      progDraw(n0, done.length, t0, { ok: done.length > 0, t: barTxt }, meta);
      var tk = !wasJpNo && done.length >= 2 ? done.reduce(function (x, nm) { var p0 = price(nm); return x + (Number.isSafeInteger(p0) && p0 > 0 ? p0 : 0); }, 0) : 0;
      var quick = tk > 0 && writeFxPend(a, base, tk);
      var wasPair = !wasJpNo && done.length === 1 && pairing(a);
      say((done.length ? "✅ 机器人注册好了 " + done.length + " 个" + (wasSimple ? "" : "：" + done.join("、")) + "。" : "机器人没注册成。") + (wasJpNo && done.length ? JP_MSG : tk ? tk + " 张极速票" + (quick ? "已到账，现在就能去押。" : "大约半分钟核对到账。") : done.length === 1 ? (wasPair ? "补上了，和刚才那个凑成一对，两个的票大约半分钟到账。" : "⚠️ 只成了 1 个，落单的不算票。10 分钟内再注册 1 个，两个的票一起到——点下面的按钮补一个。") : ""), !done.length);
      if (fail.length) { var stEl = document.getElementById("nb-st"), fs = document.createElement("span"); if (stEl) { fs.className = "nb-failt"; fs.textContent = "没成功 " + fail.length + " 个（没扣钱）：" + fail.join("、"); stEl.appendChild(document.createElement("br")); stEl.appendChild(fs); } }
      var b = document.getElementById("nb-go");
      if (b && done.length && box === myBox && myOpen === openSeq) {
        b.dataset.fin = "1";
        b.textContent = wasSimple && tk ? "去押注 →" : wasStay ? "完成 →" : "去看我的域名 →";
        b.disabled = false;
        b.onclick = function () { clearSlowTimers(); watchId = ""; box.remove(); box = null; if (wasStay) backHome(); else location.hash = wasSimple && tk ? "#/fast" : "#/names/" + a; };
      }
      if (!wasJpNo && done.length === 1 && !wasPair && box === myBox && myOpen === openSeq) oneLeft(a);
      else if (done.length) { pairAt = 0; pairAcct = ""; }
      resumeNextOrProv(1200);
    }
    function site() {
      return fetch("/api/reg-order?a=" + a, { cache: "no-store" }).then(function (r) {
        if (!r.ok) throw new Error("status " + r.status);
        return r.json();
      }).then(function (j) {
        if (!live() || fin) return;
        var l = parseRegOrderList(j);
        if (!l) return;
        var o = l.filter(function (x) { return x && x.id === id; })[0];
        if (o) {
          var oDone = normStrArr(o.done), oFail = normStrArr(o.fail);
          var oLen = Array.isArray(o.names) ? o.names.length : n0;
          if (o.state === "working" || oDone.length || oFail.length || o.startedAt) meta.started = true;
          if (o.state === "done") { mergeServerPending(a, l); return finish(oLen, oDone, oFail); }
          if (o.state === "cancelled" || o.state === "expired") { mergeServerPending(a, l); return stopNonDone(o.state, o.reason || "", oDone, oFail); }
          mergeServerPending(a, l);
          sum();
          prog(oLen, oDone.length);
          return;
        }
        mergeServerPending(a, l);
        sum();
        if (!meta.started && meta.s !== "working" && Date.now() - t0 > 1260000) {
          fin = true; watchId = ""; watchMeta = null;
          removePendingId(a, id);
          progDraw(n0, got, t0, { ok: false, t: "⏰ 排队超过 20 分钟已自动作废（未扣款），结果请看站内信 📬" }, meta);
        }
      });
    }
    (function tick() {
      if (!live() || fin) return;
      if (Date.now() - t0 > 14400000) {
        fin = true; watchId = ""; watchMeta = null;
        watchGaveUp[id] = Date.now();
        progDraw(n0, got, t0, { ok: false, t: "⏳ 等待时间过长，请到站内信查看最终结果后再操作 📬" }, meta);
        scheduleSlowPoll(myOpen);
        return;
      }
      var over20 = !meta.started && meta.s !== "working" && Date.now() - t0 > 1260000;
      k++;
      fetch("/api/reg-status?id=" + encodeURIComponent(id), { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).then(null, function () { return null; }).then(function (b) {
        if (!live() || fin) return;
        if (b && typeof b === "object") {
          if (typeof b.botAlive === "boolean") meta.botAlive = b.botAlive;
          if (typeof b.chainOk === "boolean") meta.chainOk = b.chainOk;
          meta.stage = b.stage || "";
          meta.queueDepth = Number(b.queueDepth) || 0;
          meta.activeOrder = !!b.activeOrder;
          meta.errHint = b.errHint || (over20 ? "已超 20 分钟，正在向服务端核对是否已自动作废，可点取消排队或稍候" : "");
          if (b.s && b.s !== "unknown") meta.s = b.s;
          var bDoneOk = Array.isArray(b.done), bFailOk = Array.isArray(b.fail);
          var bDone = normStrArr(b.done), bFail = normStrArr(b.fail);
          var bN = (Number.isSafeInteger(b.n) && b.n > 0) ? b.n : n0;
          if (b.s === "working" || bDone.length) meta.started = true;
          // R3-4: 终态前先校验数组明细与预期数量完整性；不完整或与已观察成功数冲突时，先回源 /api/reg-order 对账再结单
          if (b.s === "done") {
            var complete = bDoneOk && bFailOk && (bN === 0 || bDone.length + bFail.length >= bN) && bDone.length >= got;
            if (!complete && reconcileTries < 3) { reconcileTries++; return site(); }
            return finish(bN, bDone, bFail);
          }
          if (b.s === "cancelled" || b.s === "expired") {
            var consistent = got === 0 || (bDoneOk && bDone.length >= got);
            if (!consistent && reconcileTries < 3) { reconcileTries++; return site(); }
            return stopNonDone(b.s, b.stage || "", bDone, bFail);
          }
          prog(bN, bDone.length);
        } else {
          meta.botAlive = false;
          meta.errHint = over20 ? "已超 20 分钟，正在向服务端核对是否已自动作废，可点取消排队或稍候" : "机器人实时状态暂未返回";
          progDraw(n0, got, t0, null, meta); bindCancel();
        }
        var known = b && b.s === "working";
        if (hasProvisionalPend(activePend) ? k % 3 === 1 : (known ? k % 8 === 0 : k % 3 === 1)) return site();
      }).then(function () {
        if (live() && !fin) setTimeout(tick, Date.now() - t0 > 180000 ? 3000 : 1200);
      }, function () {
        if (live() && !fin) setTimeout(tick, 3000);
      });
    })();
  }
  function robot() {
    var h = H(), names = list();
    if (!names.length || busy) return;
    if (names.length > MAX_ROBOT_NAMES) return say("单张委托最多 " + MAX_ROBOT_NAMES + " 个域名，请减少勾选分批提交", true);
    var myOpen = openSeq, myBox = box;
    busy = true; sum();
    var t = total(), a = "", base = null;
    h.connect().then(function () {
      a = lowAddr(h.account());
      if (!a) throw new Error("请先连接钱包");
      syncActiveWallet(a);
      return withTxLock(a, "robot", function (lockId) {
        if (!Number.isSafeInteger(t) || t <= 0) throw new Error("金额计算异常，请刷新页面后重试");
        var wei = BigInt(t) * 10n ** 18n;
        try { fetch("/api/fast?a=" + a, { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) { if (!j || !sameWallet(a)) return; if (j.me) jpNo = !!j.me.jp; if (j.v2 && j.me && Number.isSafeInteger(j.me.left) && j.me.left >= 0) base = j.me.left; }, function () {}); } catch (e0) {}
        var pend = fetch("/api/reg-order?a=" + a, { cache: "no-store" }).then(function (r) {
          if (!r.ok) throw new Error("核对排队状态失败，请 3 秒后重试（未扣款）");
          return r.json();
        }).then(function (j) {
          var l = parseRegOrderList(j);
          if (!l) throw new Error("排队接口返回异常，为防重复扣款已中止，请 3 秒后重试（未扣款）");
          mergeServerPending(a, l);
          return activePend.slice();
        });
        return Promise.all([h.balance(h.DAI), h.allowance(h.DAI, REG), pend]).then(function (r) {
          assertAcctAndLock(a, lockId);
          var pList = r[2] || [];
          activePend = pList;
          if (hasProvisionalPend(pList)) {
            stackAuth = null;
            setTimeout(botStatus, 1200);
            throw new Error("刚才的机器人委托仍在核对提交结果，为防重复扣款已锁定提交，请稍候片刻刷新进度，切勿重复下单");
          }
          var stackOk = isStackAllowed(a, pList);
          if (pList.length > 0 && !stackOk) {
            var first = firstRealPending(pList);
            if (first && !watchId && box === myBox && openSeq === myOpen) watchOrder(first.id, a, base, normTs(first.t), (first.names || []).length || first.leftCount || 0, first);
            else setTimeout(botStatus, 1200);
            throw new Error("你已有正在排队的机器人委托，已为你切回实时进度；请先等它完成或点取消排队后再重下，避免重复扣款");
          }
          // R3-1 + 重名拦截：无法确定任一在途单剩余明细时严格 fail-closed；叠加批次不得包含已在途同名
          var inFlightNames = Object.create(null);
          var owe = 0;
          for (var pi = 0; pi < pList.length; pi++) {
            var o = pList[pi];
            if (o._detailUnknown || (!Array.isArray(o.todo) && !Array.isArray(o.names))) {
              setTimeout(botStatus, 1200);
              throw new Error("正在同步上一笔排队委托的剩余明细，暂无法确认叠加授权金额，请 3 秒后重试（未扣款）");
            }
            var left = Array.isArray(o.todo) ? o.todo : o.names.filter(function (nm) {
              return (o.done || []).indexOf(nm) < 0 && (o.failn || []).indexOf(nm) < 0 && !(o.fail || []).some(function (f) { return f === nm || String(f).indexOf(nm + "（") === 0; });
            });
            for (var li = 0; li < left.length; li++) {
              inFlightNames[left[li]] = 1;
              var pr = price(left[li]);
              if (!Number.isSafeInteger(pr) || pr < 0) throw new Error("排队金额核对异常，请刷新重试（未扣款）");
              owe += pr;
            }
          }
          if (names.some(function (nm) { return inFlightNames[nm]; })) {
            throw new Error("所选域名中已有正在排队委托的同名，请重新选名后再提交（未扣款）");
          }
          if (!Number.isSafeInteger(owe) || owe < 0) throw new Error("排队金额核对异常，请刷新重试（未扣款）");
          var need = wei + BigInt(owe) * 10n ** 18n, all = t + owe;
          if (r[0] < need) throw new Error("DAI 不够：要 " + all + " DAI" + (owe ? "（这次 " + t + " + 上一张还没注册完的 " + owe + "）" : "") + "，钱包只有 " + (Number(r[0] / 10n ** 16n) / 100));
          var doApprove = r[1] >= need ? Promise.resolve() : h.tx(h.DAI, "0x095ea7b3" + A.pad(REG) + need.toString(16).padStart(64, "0"), say, owe ? "🔒 第 1 步：授权机器人收 " + all + " DAI（这次 " + t + " + 上一张还没注册完的 " + owe + "，不扣钱）。请在钱包确认" : "🔒 第 1 步：授权机器人只能收这次的 " + t + " DAI（不扣钱）。请在钱包确认");
          return doApprove.then(function () {
            assertAcctAndLock(a, lockId);
            touchActiveLock(a, lockId);
            if (hasProvisionalPend(loadLocalPend(a))) {
              stackAuth = null; setTimeout(botStatus, 1200);
              throw new Error("刚才的机器人委托仍在核对提交结果，已中止重复签名");
            }
            if (activePend.length > 0 && !isStackAllowed(a, activePend)) {
              throw new Error("排队中的委托状态已变化，请先确认当前排队进度后再操作（未扣款）");
            }
            say("✍️ 第 2 步：签名委托（不扣钱、不花 Gas），请在钱包确认");
            var day = bjDay(), nonce = genNonce(), allowStackFlag = isStackAllowed(a, activePend);
            return h.sign(botText(names, t, a, day, nonce)).then(function (sig) {
              assertAcctAndLock(a, lockId);
              if (hasProvisionalPend(loadLocalPend(a))) {
                stackAuth = null; setTimeout(botStatus, 1200);
                throw new Error("当前钱包在另一标签页正在操作或已有暂存委托，为防重复扣款已中止提交");
              }
              stackAuth = null;
              var provId = "prov:" + nonce, provTs = Date.now();
              var provItem = { id: provId, nonce: nonce, a: a, names: names.slice(), total: t, t: provTs, state: "pending", done: [], fail: [], _local: true, _provisional: true };
              if (!saveOnePend(a, provItem)) {
                throw new Error("浏览器本地存储受限，无法写入防重复下单锁，请退出无痕模式或清理存储空间后再试（未提交）");
              }
              activePend = [provItem].concat(activePend.filter(function (x) { return x.id !== provId; }));
              sum();
              return fetch("/api/reg-order", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ a: a, names: names, day: day, sig: sig, nonce: nonce, allowStack: allowStackFlag }),
              }).then(function (r2) {
                return r2.json().then(function (j) { return { status: r2.status, data: j || {}, provId: provId, nonce: nonce }; }, function () {
                  setTimeout(botStatus, 1500);
                  throw new Error("⚠️ 网络中断，该委托可能已提交成功！为防重复扣款已暂锁提交，请等待几秒核对进度，切勿重复下单");
                });
              }, function () {
                setTimeout(botStatus, 1500);
                throw new Error("⚠️ 网络中断，该委托可能已提交成功！为防重复扣款已暂锁提交，请等待几秒核对进度，切勿重复下单");
              });
            });
          });
        }).then(function (res) {
          var j = res.data, provId = res.provId, nonce = res.nonce;
          var isAppReject = (res.status === 400 || res.status === 409 || res.status === 429) && j && typeof j.error === "string" && j.error.length > 0 && !j.id;
          if (isAppReject) {
            dropLocalPend(a, provId, nonce);
            activePend = activePend.filter(function (x) { return x.id !== provId; });
            if (res.status === 409 && j.conflict && j.active && j.active.id) {
              // R3-1: 409 汇总单不伪造空数组 names: []，明确标 _detailUnknown 等待权威列表回填
              var actItem = { id: j.active.id, a: a, names: null, _detailUnknown: true, total: Number(j.active.total) || 0, leftCount: Number(j.active.totalCount || j.active.left) || 0, t: normTs(j.active.t), state: j.active.state || "pending", done: [], fail: [], _local: true };
              saveOnePend(a, actItem);
              if (!activePend.some(function (x) { return x.id === actItem.id; })) activePend = [actItem].concat(activePend);
              sum();
              if (box === myBox && openSeq === myOpen) watchOrder(actItem.id, a, base, actItem.t, actItem.leftCount);
              botStatus();
              throw new Error(j.error || "你还有排队中的委托，请先等完成或取消排队");
            }
            throw new Error(j.error || "提交失败");
          }
          if (res.status >= 400 || !j || j.error || !j.id) {
            setTimeout(botStatus, 1500);
            throw new Error("⚠️ 网络波动，该委托可能已提交成功！为防重复扣款已暂锁提交，请等待几秒核对进度，切勿重复下单");
          }
          // 同 nonce 单键原子覆写替换 prov:<nonce>（若大单写满配额则降级存紧凑版确保持久替换成功）
          var nowMs = Date.now();
          var localItem = { id: j.id, nonce: nonce, a: a, names: names.slice(), total: t, t: nowMs, state: "pending", done: [], fail: [], _local: true };
          if (!saveOnePend(a, localItem)) {
            saveOnePend(a, { id: j.id, nonce: nonce, a: a, names: null, _detailUnknown: true, total: t, leftCount: names.length, t: nowMs, state: "pending", done: [], fail: [], _local: true });
          }
          activePend = [localItem].concat(activePend.filter(function (x) { return x.id !== provId && x.id !== j.id; }));
          // B-1-1: 委托提交成功立即把本批名字标记 avail=0 并清除勾选，防止终态解锁后对同批名重复勾选扣款
          markUsedNames(names, myBox);
          stackAuth = null;
          if (box === myBox && openSeq === myOpen) {
            watchOrder(j.id, a, base, nowMs, names.length, localItem);
            sum();
            say("✅ 已交给机器人：" + names.length + " 个名字，共 " + t + " DAI。名字直接到你钱包；被抢先的不扣钱。结果也会发站内信 📬");
          }
        });
      });
    }).catch(function (e) { if (box === myBox && openSeq === myOpen) say(String((e && e.message) || e), true); }).then(function () { busy = false; if (box === myBox && openSeq === myOpen) sum(); });
  }
  // ---------- 手动注册 ----------
  function run() {
    var h = H(), names = list(); if (!names.length || busy) return;
    if (names.length > 50) return say("超过 50 个域名请使用「🤖 交给机器人代点」", true);
    // R3-2: 启动时快照模式、窗口与领奖状态，防止关窗重开跨模式串扰 batch-mark 与界面
    var wasOne = one, wasSimple = simple, wasStay = stay, myOpen = openSeq, myBox = box, wasJpNo = jpNo;
    var sameModal = function () { return box && box === myBox && openSeq === myOpen; };
    busy = true; sum();
    var done = [], fail = [], t = total(), base = null, acct = "";
    h.connect().then(function () {
      acct = lowAddr(h.account());
      if (!acct) throw new Error("请先连接钱包");
      syncActiveWallet(acct);
      return withTxLock(acct, "manual", function (lockId) {
        if (!Number.isSafeInteger(t) || t <= 0) throw new Error("金额计算异常，请刷新页面后重试");
        try { fetch("/api/fast?a=" + acct, { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) { if (!j || !sameWallet(acct)) return; if (j.me) { jpNo = !!j.me.jp; wasJpNo = jpNo; } if (j.v2 && j.me && Number.isSafeInteger(j.me.left) && j.me.left >= 0) base = j.me.left; }, function () {}); } catch (e0) {}
        return fetch("/api/reg-order?a=" + acct, { cache: "no-store" }).then(function (r) {
          if (!r.ok) throw new Error("核对排队状态失败，请 3 秒后重试（未扣款）");
          return r.json();
        }).then(function (j) {
          var l = parseRegOrderList(j);
          if (!l) throw new Error("排队接口返回异常，为防重复扣款已中止，请 3 秒后重试（未扣款）");
          mergeServerPending(acct, l);
          if (activePend.length > 0) {
            var first = firstRealPending();
            if (first && !watchId && sameModal()) watchOrder(first.id, acct, null, normTs(first.t), (first.names || []).length || first.leftCount || 0, first);
            else if (hasProvisionalPend(activePend)) setTimeout(botStatus, 1200);
            throw new Error("你还有正在排队的机器人委托，请先等完成或点取消排队后再自己付款，避免重复扣款");
          }
          assertAcctAndLock(acct, lockId);
          return h.prepay(t, "DAI", function (m, bad) { if (sameModal()) say(m, bad); });
        }).then(function () {
          assertAcctAndLock(acct, lockId);
          touchActiveLock(acct, lockId);
          if (loadLocalPend(acct).length > 0) {
            throw new Error("当前钱包已有在途机器人委托，为防重复扣款已中止手动注册");
          }
          var calls = names.map(function (n) { return { to: h.NAMES(), data: h.regData(n, 1, "DAI", acct) }; });
          if (h.srcDaily && h.srcDaily()) return seq();
          return h.sendCalls(calls, function (m, bad) { if (sameModal()) say(m, bad); }).then(function (ok) {
            if (ok) {
              // R1-1: sendCalls 成功后立即清除已选并置 avail=0，与 seq 对齐，杜绝 sum 重新武装付款/机器人按钮
              done = names.slice();
              markUsedNames(done, myBox);
              return;
            }
            return seq();
          }, function (e) {
            var m = String((e && e.message) || e);
            if (/reject|denied|cancel|取消|拒绝签名|User/i.test(m)) { fail.push("批量确认（你取消了）"); throw new Error("stop"); }
            return seq();
          });
          function seq() {
            var i = 0;
            function next() {
              if (i >= names.length) return;
              assertAcctAndLock(acct, lockId);
              touchActiveLock(acct, lockId);
              var n = names[i++];
              if (sameModal()) say("第 " + i + " / " + names.length + " 个：" + n + ".ailgns，请在钱包确认");
              return h.register(n, 1, "DAI", function () {}, acct).then(function () {
                done.push(n);
                markUsedNames([n], myBox);
              }, function (e) {
                var m = String((e && e.message) || e);
                if (/reject|denied|cancel|取消|拒绝签名|User/i.test(m)) { fail.push(n + "（你取消了）"); throw new Error("stop"); }
                fail.push(n + "（" + m.slice(0, 40) + "）");
              }).then(next);
            }
            return next();
          }
        });
      });
    }).then(function () { finish(false, ""); }, function (e) { var msg = String((e && e.message) || e); if (msg !== "stop" && sameModal()) say(msg, true); finish(msg !== "stop", msg === "stop" ? "" : msg); });
    function finish(hadErr, errMsg) {
      if (done.length) markUsedNames(done, myBox); // R1-1: 任何路径进入 finish 前确保已注册名已从 picked 清除且 avail=0
      busy = false;
      if (sameModal()) sum();
      if (done.length) {
        var tk = !wasOne && !wasJpNo && done.length >= 2 ? done.reduce(function (x, n) { var p0 = price(n); return x + (Number.isSafeInteger(p0) && p0 > 0 ? p0 : 0); }, 0) : 0;
        var wasPair = !wasOne && !wasJpNo && done.length === 1 && pairing(acct);
        var unattempted = Math.max(0, names.length - done.length - fail.length);
        var tailInfo = (fail.length ? " 没成功 " + fail.length + " 个：" + fail.join("、") : "") + (errMsg ? "（后续中止：" + errMsg + (unattempted ? "，未尝试 " + unattempted + " 个" : "") + "）" : "");
        var renderDoneMsg = function (ticketTip) {
          if (!sameModal()) return;
          say("✅ " + (wasSimple ? "买好了：" : "注册成功 " + done.length + " 个：" + done.join("、") + "。") + (wasJpNo ? JP_MSG : tk ? (wasSimple ? "" : "送 ") + tk + " 张极速票" + ticketTip : wasPair ? "补上了，和刚才那个凑成一对，两个的票大约半分钟到账。" : wasOne ? "这笔注册费的 95% 进每日预言家奖池。" : "⚠️ 只注册成了 1 个，落单的不算票。10 分钟内再注册 1 个，两个的票一起到——点下面的按钮补一个。") + tailInfo);
        };
        if (A.just) done.forEach(function (n) { A.just.set("names", n + ".ailgns"); });
        if (sameModal()) {
          var b = document.getElementById("nb-go");
          if (b) {
            b.dataset.fin = "1";
            b.textContent = wasSimple && (tk || wasPair) ? "去押注 →" : wasStay ? "完成 →" : "去看我的域名 →";
            b.disabled = false;
            b.onclick = function () { clearSlowTimers(); box.remove(); box = null; if (wasStay) backHome(); else location.hash = wasSimple && (tk || wasPair) ? "#/fast" : "#/names/" + (acct || h.account()); };
          }
          if (wasOne) { pairAt = 0; pairAcct = ""; }
          else if (!wasJpNo && done.length === 1 && !wasPair) oneLeft(acct);
          else { pairAt = 0; pairAcct = ""; }
        }
        // R3-3 + R3-5: 持久化上报 /api/batch-mark（带重试），确认上报成功且安全整数校验通过后再提示「已到账」
        if (!wasOne) {
          renderDoneMsg("正在核对到账…");
          reportBatchMark(acct || h.account(), done).then(function (bmOk) {
            var quick = bmOk && tk > 0 && writeFxPend(acct || h.account(), base, tk);
            renderDoneMsg(quick ? "已到账，现在就能去押。" : (bmOk ? "大约半分钟核对到账。" : "待核对到账（系统将自动补报，请稍后刷新查看）。"));
          });
        } else {
          renderDoneMsg("");
        }
      } else if (!fail.length) {
        if (!hadErr && sameModal()) say("一个都没注册", true);
      } else if (sameModal()) {
        say("没成功：" + fail.join("、"), true);
      }
    }
  }
  A.namesBatch = { open: open };
})();
